package com.sekolah.jamsholat;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;
import org.json.JSONArray;
import org.json.JSONObject;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.SocketException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * Layanan UDP Discovery ringan di port 18574 untuk STB Jasma agar aplikasi Jasma Admin
 * di HP dapat menemukan STB secara otomatis pada satu segmen jaringan Wi-Fi/LAN,
 * Hotspot HP, maupun koneksi Wi-Fi Direct (P2P), termasuk saat STB memakai port HTTP manual.
 */
public class LanDiscoveryServer {
    private static final String TAG = "LanDiscoveryServer";
    public static final int DISCOVERY_PORT = 18574;
    public static final int HTTP_PORT = 18573;
    public static final String PROBE_MESSAGE = "DISCOVER_JASMA_STB_V1";
    private static final String PREFS_NAME = "JamSholatPrefs";
    private static final String KEY_CONFIG_JSON = "config_json";

    public static int resolveConfiguredHttpPort(Context context) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String savedJson = prefs.getString(KEY_CONFIG_JSON, "{}");
            JSONObject obj = new JSONObject(savedJson != null && !savedJson.trim().isEmpty() ? savedJson : "{}");
            if (obj.optBoolean("customServerPortEnabled", false)) {
                int port = obj.optInt("customServerPort", HTTP_PORT);
                if (port >= 1024 && port <= 65535 && port != DISCOVERY_PORT) {
                    return port;
                }
            }
        } catch (Exception ignored) {
        }
        return HTTP_PORT;
    }

    public static boolean isWebBrowserRestricted(Context context) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String savedJson = prefs.getString(KEY_CONFIG_JSON, "{}");
            JSONObject obj = new JSONObject(savedJson != null && !savedJson.trim().isEmpty() ? savedJson : "{}");
            return obj.optBoolean("restrictWebBrowserAccess", false);
        } catch (Exception ignored) {
            return false;
        }
    }

    private final Context context;
    private volatile boolean running = false;
    private DatagramSocket socket;
    private Thread workerThread;

    public LanDiscoveryServer(Context context) {
        this.context = context.getApplicationContext();
    }

    public synchronized void start() {
        if (running) return;
        running = true;
        workerThread = new Thread(this::listenLoop, "Jasma-LAN-Discovery");
        workerThread.setDaemon(true);
        workerThread.start();
    }

    public synchronized void stop() {
        running = false;
        if (socket != null) {
            try {
                socket.close();
            } catch (Exception ignored) {
            }
            socket = null;
        }
        if (workerThread != null) {
            workerThread.interrupt();
            workerThread = null;
        }
    }

    private void listenLoop() {
        try {
            socket = new DatagramSocket(null);
            socket.setReuseAddress(true);
            socket.setBroadcast(true);
            socket.bind(new java.net.InetSocketAddress(DISCOVERY_PORT));
            Log.i(TAG, "LAN/Wi-Fi Direct discovery aktif di UDP port " + DISCOVERY_PORT);

            byte[] buf = new byte[512];
            while (running && socket != null && !socket.isClosed()) {
                DatagramPacket packet = new DatagramPacket(buf, buf.length);
                socket.receive(packet);
                String msg = new String(packet.getData(), packet.getOffset(), packet.getLength(), StandardCharsets.UTF_8).trim();
                if (!PROBE_MESSAGE.equals(msg)) {
                    continue;
                }

                byte[] replyBytes = buildInfoJson(context).toString().getBytes(StandardCharsets.UTF_8);
                DatagramPacket reply = new DatagramPacket(
                        replyBytes,
                        replyBytes.length,
                        packet.getAddress(),
                        packet.getPort()
                );
                socket.send(reply);
            }
        } catch (SocketException se) {
            if (running) {
                Log.w(TAG, "Socket UDP discovery ditutup/error: " + se.getMessage());
            }
        } catch (Exception e) {
            if (running) {
                Log.e(TAG, "Error pada LanDiscoveryServer", e);
            }
        }
    }

    public static JSONObject buildInfoJson(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String savedJson = prefs.getString(KEY_CONFIG_JSON, "{}");
        BleProtocol.BleSettings settings = BleProtocol.extractBleSettings(savedJson);

        JSONObject info = new JSONObject();
        try {
            info.put("app", "JASMA_STB");
            info.put("mosqueName", settings.mosqueName);
            info.put("deviceName", settings.deviceName);
            info.put("port", resolveConfiguredHttpPort(context));
            info.put("restrictWebBrowserAccess", isWebBrowserRestricted(context));
            info.put("version", BuildConfig.VERSION_NAME);
            JSONArray ipsArr = new JSONArray();
            for (String ip : getLocalIpv4Addresses()) {
                ipsArr.put(ip);
            }
            info.put("ips", ipsArr);
        } catch (Exception e) {
            Log.e(TAG, "Gagal menyusun info jaringan STB", e);
        }
        return info;
    }

    /**
     * Mengambil semua alamat IPv4 non-loopback aktif pada perangkat (Wi-Fi, Ethernet, Hotspot, Wi-Fi Direct p2p).
     */
    public static List<String> getLocalIpv4Addresses() {
        Set<String> ips = new LinkedHashSet<>();
        try {
            Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
            if (interfaces != null) {
                for (NetworkInterface nif : Collections.list(interfaces)) {
                    if (!nif.isUp() || nif.isLoopback() || nif.isVirtual()) continue;
                    String ifaceName = nif.getName() != null ? nif.getName().toLowerCase() : "";
                    // Utamakan interface jaringan lokal (wlan, eth, p2p Wi-Fi Direct, ap/swlan hotspot)
                    if (ifaceName.startsWith("rmnet") || ifaceName.startsWith("ccmni") || ifaceName.startsWith("tun")) {
                        continue;
                    }
                    Enumeration<InetAddress> addrs = nif.getInetAddresses();
                    while (addrs.hasMoreElements()) {
                        InetAddress addr = addrs.nextElement();
                        if (addr instanceof Inet4Address && !addr.isLoopbackAddress() && !addr.isLinkLocalAddress()) {
                            String hostAddr = addr.getHostAddress();
                            if (hostAddr != null && !hostAddr.isEmpty()) {
                                ips.add(hostAddr);
                            }
                        }
                    }
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "Gagal membaca daftar IP lokal", e);
        }
        return new ArrayList<>(ips);
    }

    /**
     * Mengambil daftar alamat broadcast IPv4 untuk semua interface jaringan lokal (Wi-Fi, Hotspot, Wi-Fi Direct).
     */
    public static List<InetAddress> getLocalBroadcastAddresses() {
        Set<InetAddress> broadcasts = new LinkedHashSet<>();
        try {
            broadcasts.add(InetAddress.getByName("255.255.255.255"));
            Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
            if (interfaces != null) {
                for (NetworkInterface nif : Collections.list(interfaces)) {
                    if (!nif.isUp() || nif.isLoopback() || nif.isVirtual()) continue;
                    String ifaceName = nif.getName() != null ? nif.getName().toLowerCase() : "";
                    if (ifaceName.startsWith("rmnet") || ifaceName.startsWith("ccmni") || ifaceName.startsWith("tun")) {
                        continue;
                    }
                    for (InterfaceAddress ia : nif.getInterfaceAddresses()) {
                        InetAddress bcast = ia.getBroadcast();
                        if (bcast instanceof Inet4Address) {
                            broadcasts.add(bcast);
                        }
                    }
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "Gagal membaca alamat broadcast lokal", e);
        }
        return new ArrayList<>(broadcasts);
    }
}
