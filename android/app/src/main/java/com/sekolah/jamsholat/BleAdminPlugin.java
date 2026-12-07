package com.sekolah.jamsholat;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanFilter;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;
import android.provider.Settings;
import android.util.Base64;
import android.util.Log;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Capacitor Plugin native untuk:
 * 1) Mengelola BleAdminServer saat aplikasi berjalan di STB/TV
 * 2) Menjadi BLE Central Client (Scan, Connect, Write Chunk, Notify) saat APK yang sama
 *    dijalankan di HP Android Admin untuk mengontrol STB secara offline via Bluetooth BLE.
 */
@CapacitorPlugin(
        name = "BleAdmin",
        permissions = {
                @Permission(
                        alias = "bleModern",
                        strings = {
                                Manifest.permission.BLUETOOTH_SCAN,
                                Manifest.permission.BLUETOOTH_CONNECT,
                                Manifest.permission.BLUETOOTH_ADVERTISE
                        }
                ),
                @Permission(
                        alias = "bleModernAdmin",
                        strings = {
                                Manifest.permission.BLUETOOTH_SCAN,
                                Manifest.permission.BLUETOOTH_CONNECT
                        }
                ),
                @Permission(
                        alias = "bleLegacy",
                        strings = {
                                Manifest.permission.ACCESS_FINE_LOCATION
                        }
                )
        }
)
public class BleAdminPlugin extends Plugin {
    private static final String TAG = "BleAdminPlugin";
    private static final long SCAN_TIMEOUT_MS = 15_000L;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService lanScanExecutor = Executors.newSingleThreadExecutor();
    private final Set<String> seenScanAddresses = new HashSet<>();

    private BluetoothLeScanner activeScanner;
    private boolean isScanning = false;

    private BluetoothGatt activeGatt;
    private BluetoothGattCharacteristic activeRxChar;
    private BluetoothGattCharacteristic activeTxChar;
    private int negotiatedMtu = 23;
    private String connectedAddress = null;
    private String connectedName = null;

    private PluginCall pendingConnectCall;
    private PluginCall pendingWriteCall;

    private final Runnable stopScanRunnable = this::stopScanInternal;

    private String resolvePermissionAlias() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return BuildConfig.IS_ADMIN_ONLY_APP ? "bleModernAdmin" : "bleModern";
        }
        return "bleLegacy";
    }

    private boolean hasBlePermissions() {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            boolean scanAndConnect = ContextCompat.checkSelfPermission(ctx, Manifest.permission.BLUETOOTH_SCAN)
                    == PackageManager.PERMISSION_GRANTED
                    && ContextCompat.checkSelfPermission(ctx, Manifest.permission.BLUETOOTH_CONNECT)
                    == PackageManager.PERMISSION_GRANTED;
            if (BuildConfig.IS_ADMIN_ONLY_APP) {
                return scanAndConnect;
            }
            return scanAndConnect
                    && ContextCompat.checkSelfPermission(ctx, Manifest.permission.BLUETOOTH_ADVERTISE)
                    == PackageManager.PERMISSION_GRANTED;
        }
        return ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
    }

    private BluetoothAdapter getBluetoothAdapter() {
        BluetoothManager bm = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return bm != null ? bm.getAdapter() : null;
    }

    @PluginMethod
    public void requestBlePermissions(PluginCall call) {
        if (hasBlePermissions()) {
            JSObject res = new JSObject();
            res.put("granted", true);
            call.resolve(res);
            return;
        }
        requestPermissionForAlias(resolvePermissionAlias(), call, "blePermissionsCallback");
    }

    @PermissionCallback
    private void blePermissionsCallback(PluginCall call) {
        String alias = resolvePermissionAlias();
        boolean granted = getPermissionState(alias) == PermissionState.GRANTED || hasBlePermissions();
        if (granted && !BuildConfig.IS_ADMIN_ONLY_APP && getActivity() instanceof MainActivity) {
            ((MainActivity) getActivity()).refreshBleAdminServer();
        }
        JSObject res = new JSObject();
        res.put("granted", granted);
        call.resolve(res);
    }

    @PluginMethod
    public void getServerStatus(PluginCall call) {
        if (getActivity() instanceof MainActivity) {
            JSONObject status = ((MainActivity) getActivity()).getBleServerStatusJson();
            try {
                call.resolve(JSObject.fromJSONObject(status));
                return;
            } catch (Exception e) {
                call.reject("Gagal membaca status BLE Server: " + e.getMessage());
                return;
            }
        }
        JSObject fallback = new JSObject();
        fallback.put("advertising", false);
        fallback.put("lastError", "MainActivity tidak aktif.");
        call.resolve(fallback);
    }

    @PluginMethod
    public void restartServer(PluginCall call) {
        if (!hasBlePermissions()) {
            call.reject("Izin Bluetooth belum diberikan. Mohon izinkan akses Bluetooth terlebih dahulu.");
            return;
        }
        if (getActivity() instanceof MainActivity) {
            MainActivity activity = (MainActivity) getActivity();
            activity.refreshBleAdminServer();
            try {
                call.resolve(JSObject.fromJSONObject(activity.getBleServerStatusJson()));
                return;
            } catch (Exception e) {
                call.reject("Gagal memulai ulang BLE Server: " + e.getMessage());
                return;
            }
        }
        call.reject("MainActivity tidak tersedia.");
    }

    @PluginMethod
    public void stopServer(PluginCall call) {
        if (getActivity() instanceof MainActivity) {
            MainActivity activity = (MainActivity) getActivity();
            activity.stopBleAdminServer();
            try {
                call.resolve(JSObject.fromJSONObject(activity.getBleServerStatusJson()));
                return;
            } catch (Exception e) {
                call.reject("Gagal menghentikan BLE Server: " + e.getMessage());
                return;
            }
        }
        call.resolve(new JSObject());
    }

    @SuppressLint("MissingPermission")
    @PluginMethod
    public void startScan(PluginCall call) {
        if (!hasBlePermissions()) {
            call.reject("Izin Bluetooth belum diberikan.");
            return;
        }
        BluetoothAdapter adapter = getBluetoothAdapter();
        if (adapter == null) {
            call.reject("Perangkat ini tidak memiliki adaptor Bluetooth.");
            return;
        }
        if (!adapter.isEnabled()) {
            call.reject("Bluetooth sedang mati. Silakan aktifkan Bluetooth HP Anda terlebih dahulu.");
            return;
        }
        BluetoothLeScanner scanner = adapter.getBluetoothLeScanner();
        if (scanner == null) {
            call.reject("BLE Scanner tidak tersedia pada perangkat ini.");
            return;
        }

        stopScanInternal();
        seenScanAddresses.clear();
        activeScanner = scanner;

        ScanFilter filter = new ScanFilter.Builder()
                .setServiceUuid(new ParcelUuid(BleProtocol.SERVICE_UUID))
                .build();
        ScanSettings settings = new ScanSettings.Builder()
                .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
                .build();

        try {
            activeScanner.startScan(Collections.singletonList(filter), settings, scanCallback);
            isScanning = true;
            mainHandler.postDelayed(stopScanRunnable, SCAN_TIMEOUT_MS);
            JSObject res = new JSObject();
            res.put("scanning", true);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Gagal memulai pemindaian BLE: " + e.getMessage());
        }
    }

    @PluginMethod
    public void stopScan(PluginCall call) {
        stopScanInternal();
        JSObject res = new JSObject();
        res.put("scanning", false);
        call.resolve(res);
    }

    @SuppressLint("MissingPermission")
    private void stopScanInternal() {
        mainHandler.removeCallbacks(stopScanRunnable);
        if (isScanning && activeScanner != null && hasBlePermissions()) {
            try {
                activeScanner.stopScan(scanCallback);
            } catch (Exception e) {
                Log.w(TAG, "Error saat menghentikan BLE scan", e);
            }
        }
        isScanning = false;
    }

    private final ScanCallback scanCallback = new ScanCallback() {
        @SuppressLint("MissingPermission")
        @Override
        public void onScanResult(int callbackType, ScanResult result) {
            BluetoothDevice device = result.getDevice();
            if (device == null) return;
            String address = device.getAddress();
            String name = null;
            if (result.getScanRecord() != null) {
                name = result.getScanRecord().getDeviceName();
            }
            if ((name == null || name.isEmpty()) && hasBlePermissions()) {
                name = device.getName();
            }
            if (name == null || name.isEmpty()) {
                name = "JASMA-STB";
            }

            JSObject payload = new JSObject();
            payload.put("address", address);
            payload.put("name", name);
            payload.put("rssi", result.getRssi());
            seenScanAddresses.add(address);
            notifyListeners("bleDeviceFound", payload);
        }

        @Override
        public void onScanFailed(int errorCode) {
            isScanning = false;
            JSObject payload = new JSObject();
            payload.put("error", "Pemindaian BLE gagal (kode: " + errorCode + ")");
            notifyListeners("bleScanError", payload);
        }
    };

    @SuppressLint("MissingPermission")
    @PluginMethod
    public void connect(PluginCall call) {
        String address = call.getString("address", "").trim();
        if (address.isEmpty()) {
            call.reject("Alamat perangkat BLE kosong.");
            return;
        }
        if (!hasBlePermissions()) {
            call.reject("Izin Bluetooth belum diberikan.");
            return;
        }
        BluetoothAdapter adapter = getBluetoothAdapter();
        if (adapter == null || !adapter.isEnabled()) {
            call.reject("Bluetooth tidak aktif.");
            return;
        }

        stopScanInternal();
        disconnectInternal(false);

        try {
            BluetoothDevice device = adapter.getRemoteDevice(address);
            pendingConnectCall = call;
            connectedAddress = address;
            String devName = device.getName();
            connectedName = (devName != null && !devName.isEmpty()) ? devName : "JASMA-STB";
            negotiatedMtu = 23;

            activeGatt = device.connectGatt(getContext(), false, gattCallback, BluetoothDevice.TRANSPORT_LE);
            if (activeGatt == null) {
                pendingConnectCall = null;
                call.reject("Gagal membuat koneksi GATT ke perangkat STB.");
            }
        } catch (Exception e) {
            pendingConnectCall = null;
            call.reject("Gagal menghubungkan BLE: " + e.getMessage());
        }
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        disconnectInternal(true);
        JSObject res = new JSObject();
        res.put("connected", false);
        call.resolve(res);
    }

    @SuppressLint("MissingPermission")
    private void disconnectInternal(boolean emitEvent) {
        if (pendingWriteCall != null) {
            pendingWriteCall.reject("Koneksi BLE terputus saat mengirim data.");
            pendingWriteCall = null;
        }
        if (pendingConnectCall != null) {
            pendingConnectCall.reject("Koneksi BLE dibatalkan.");
            pendingConnectCall = null;
        }
        if (activeGatt != null && hasBlePermissions()) {
            try {
                activeGatt.disconnect();
                activeGatt.close();
            } catch (Exception e) {
                Log.w(TAG, "Error saat menutup activeGatt", e);
            }
        }
        activeGatt = null;
        activeRxChar = null;
        activeTxChar = null;
        connectedAddress = null;
        connectedName = null;
        negotiatedMtu = 23;

        if (emitEvent) {
            JSObject payload = new JSObject();
            payload.put("reason", "disconnected");
            notifyListeners("bleDisconnected", payload);
        }
    }

    @SuppressLint("MissingPermission")
    @PluginMethod
    public void writeChunk(PluginCall call) {
        String base64 = call.getString("dataBase64", "");
        if (base64.isEmpty()) {
            call.reject("Data chunk kosong.");
            return;
        }
        if (activeGatt == null || activeRxChar == null) {
            call.reject("Tidak ada koneksi BLE aktif ke STB.");
            return;
        }
        if (!hasBlePermissions()) {
            call.reject("Izin Bluetooth tidak tersedia.");
            return;
        }
        if (pendingWriteCall != null) {
            call.reject("Pengiriman chunk sebelumnya masih berlangsung.");
            return;
        }

        byte[] data = Base64.decode(base64, Base64.DEFAULT);
        pendingWriteCall = call;

        try {
            boolean started;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                int code = activeGatt.writeCharacteristic(
                        activeRxChar,
                        data,
                        BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
                );
                started = (code == android.bluetooth.BluetoothStatusCodes.SUCCESS);
            } else {
                activeRxChar.setWriteType(BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT);
                activeRxChar.setValue(data);
                started = activeGatt.writeCharacteristic(activeRxChar);
            }

            if (!started) {
                pendingWriteCall = null;
                call.reject("Gagal memulai penulisan karakteristik BLE.");
            }
        } catch (Exception e) {
            pendingWriteCall = null;
            call.reject("Error saat menulis data BLE: " + e.getMessage());
        }
    }

    private final BluetoothGattCallback gattCallback = new BluetoothGattCallback() {
        @SuppressLint("MissingPermission")
        @Override
        public void onConnectionStateChange(BluetoothGatt gatt, int status, int newState) {
            if (newState == BluetoothProfile.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS) {
                Log.i(TAG, "Terhubung ke GATT STB, meminta MTU 512...");
                boolean requested = gatt.requestMtu(512);
                if (!requested) {
                    gatt.discoverServices();
                }
                return;
            }

            if (newState == BluetoothProfile.STATE_DISCONNECTED || status != BluetoothGatt.GATT_SUCCESS) {
                Log.i(TAG, "Koneksi GATT STB terputus (status=" + status + ")");
                PluginCall connectCall = pendingConnectCall;
                pendingConnectCall = null;
                PluginCall writeCall = pendingWriteCall;
                pendingWriteCall = null;

                if (activeGatt != null && hasBlePermissions()) {
                    try {
                        activeGatt.close();
                    } catch (Exception ignored) {
                    }
                }
                activeGatt = null;
                activeRxChar = null;
                activeTxChar = null;

                if (connectCall != null) {
                    connectCall.reject("Gagal terhubung ke STB via BLE (status GATT: " + status + ").");
                }
                if (writeCall != null) {
                    writeCall.reject("Koneksi BLE terputus saat mengirim data.");
                }

                JSObject payload = new JSObject();
                payload.put("status", status);
                notifyListeners("bleDisconnected", payload);
            }
        }

        @SuppressLint("MissingPermission")
        @Override
        public void onMtuChanged(BluetoothGatt gatt, int mtu, int status) {
            if (status == BluetoothGatt.GATT_SUCCESS && mtu >= 23) {
                negotiatedMtu = mtu;
            }
            Log.i(TAG, "MTU ternegosiasi: " + negotiatedMtu + ", memindai layanan GATT...");
            gatt.discoverServices();
        }

        @SuppressLint("MissingPermission")
        @Override
        public void onServicesDiscovered(BluetoothGatt gatt, int status) {
            if (status != BluetoothGatt.GATT_SUCCESS) {
                failPendingConnect("Gagal menemukan layanan GATT pada STB (status: " + status + ").");
                return;
            }
            BluetoothGattService service = gatt.getService(BleProtocol.SERVICE_UUID);
            if (service == null) {
                failPendingConnect("Perangkat ini bukan server BLE Jasma (Service UUID tidak ditemukan).");
                return;
            }
            activeRxChar = service.getCharacteristic(BleProtocol.RX_CHAR_UUID);
            activeTxChar = service.getCharacteristic(BleProtocol.TX_CHAR_UUID);
            if (activeRxChar == null || activeTxChar == null) {
                failPendingConnect("Karakteristik RX/TX BLE Jasma tidak lengkap.");
                return;
            }

            gatt.setCharacteristicNotification(activeTxChar, true);
            BluetoothGattDescriptor cccd = activeTxChar.getDescriptor(BleProtocol.CCCD_UUID);
            if (cccd == null) {
                resolvePendingConnect();
                return;
            }

            boolean started;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                int code = gatt.writeDescriptor(cccd, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
                started = (code == android.bluetooth.BluetoothStatusCodes.SUCCESS);
            } else {
                cccd.setValue(BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
                started = gatt.writeDescriptor(cccd);
            }
            if (!started) {
                failPendingConnect("Gagal mengaktifkan notifikasi BLE (CCCD).");
            }
        }

        @Override
        public void onDescriptorWrite(BluetoothGatt gatt, BluetoothGattDescriptor descriptor, int status) {
            if (BleProtocol.CCCD_UUID.equals(descriptor.getUuid())) {
                if (status == BluetoothGatt.GATT_SUCCESS) {
                    resolvePendingConnect();
                } else {
                    failPendingConnect("Gagal mengaktifkan notifikasi TX BLE (status: " + status + ").");
                }
            }
        }

        @Override
        public void onCharacteristicWrite(BluetoothGatt gatt, BluetoothGattCharacteristic characteristic, int status) {
            PluginCall writeCall = pendingWriteCall;
            pendingWriteCall = null;
            if (writeCall == null) return;
            if (status == BluetoothGatt.GATT_SUCCESS) {
                JSObject res = new JSObject();
                res.put("ok", true);
                writeCall.resolve(res);
            } else {
                writeCall.reject("Gagal menulis paket BLE (status GATT: " + status + ").");
            }
        }

        @Override
        public void onCharacteristicChanged(
                BluetoothGatt gatt,
                BluetoothGattCharacteristic characteristic,
                byte[] value
        ) {
            emitBleNotify(value);
        }

        @SuppressWarnings("deprecation")
        @Override
        public void onCharacteristicChanged(BluetoothGatt gatt, BluetoothGattCharacteristic characteristic) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
                emitBleNotify(characteristic.getValue());
            }
        }
    };

    private void emitBleNotify(byte[] value) {
        if (value == null || value.length == 0) return;
        JSObject payload = new JSObject();
        payload.put("dataBase64", Base64.encodeToString(value, Base64.NO_WRAP));
        notifyListeners("bleNotify", payload);
    }

    private void resolvePendingConnect() {
        PluginCall call = pendingConnectCall;
        pendingConnectCall = null;
        if (call == null) return;
        JSObject res = new JSObject();
        res.put("connected", true);
        res.put("mtu", negotiatedMtu);
        res.put("address", connectedAddress != null ? connectedAddress : "");
        res.put("name", connectedName != null ? connectedName : "JASMA-STB");
        call.resolve(res);
    }

    private void failPendingConnect(String message) {
        PluginCall call = pendingConnectCall;
        pendingConnectCall = null;
        disconnectInternal(false);
        if (call != null) {
            call.reject(message);
        }
    }

    @PluginMethod
    public void getNetworkInfo(PluginCall call) {
        List<String> ips = LanDiscoveryServer.getLocalIpv4Addresses();
        JSArray arr = new JSArray();
        for (String ip : ips) {
            arr.put(ip);
        }
        JSObject res = new JSObject();
        res.put("ips", arr);
        res.put("port", LanDiscoveryServer.resolveConfiguredHttpPort(getContext()));
        call.resolve(res);
    }

    @PluginMethod
    public void openWifiSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_WIFI_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject res = new JSObject();
            res.put("opened", true);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Tidak dapat membuka pengaturan Wi-Fi Android: " + e.getMessage());
        }
    }

    @PluginMethod
    public void scanLanStbs(PluginCall call) {
        lanScanExecutor.execute(() -> {
            Map<String, JSObject> foundByIp = new LinkedHashMap<>();
            List<String> myIps = LanDiscoveryServer.getLocalIpv4Addresses();

            // 1. UDP Broadcast Discovery (Wi-Fi satu segmen, Hotspot, & Wi-Fi Direct p2p)
            DatagramSocket udpSocket = null;
            try {
                udpSocket = new DatagramSocket();
                udpSocket.setBroadcast(true);
                udpSocket.setSoTimeout(350);

                byte[] probeBytes = LanDiscoveryServer.PROBE_MESSAGE.getBytes(StandardCharsets.UTF_8);
                List<InetAddress> broadcasts = LanDiscoveryServer.getLocalBroadcastAddresses();

                // Kirim 2 kali (awal & tengah) ke port discovery v5.4+ (18574) dan legacy v5.3 (8081)
                // agar aplikasi Jasma Admin tetap bisa menemukan STB versi baru maupun lama!
                int[] discoveryPorts = new int[]{LanDiscoveryServer.DISCOVERY_PORT, 8081};
                long deadline = System.currentTimeMillis() + 1800L;
                for (int round = 0; round < 2; round++) {
                    for (InetAddress bcast : broadcasts) {
                        for (int discPort : discoveryPorts) {
                            try {
                                DatagramPacket pkt = new DatagramPacket(
                                        probeBytes,
                                        probeBytes.length,
                                        bcast,
                                        discPort
                                );
                                udpSocket.send(pkt);
                            } catch (Exception ignored) {
                            }
                        }
                    }

                    long roundUntil = Math.min(deadline, System.currentTimeMillis() + 850L);
                    byte[] rxBuf = new byte[2048];
                    while (System.currentTimeMillis() < roundUntil) {
                        try {
                            DatagramPacket rx = new DatagramPacket(rxBuf, rxBuf.length);
                            udpSocket.receive(rx);
                            String senderIp = rx.getAddress() != null ? rx.getAddress().getHostAddress() : "";
                            if (senderIp == null || senderIp.isEmpty() || myIps.contains(senderIp)) {
                                continue;
                            }
                            String body = new String(rx.getData(), rx.getOffset(), rx.getLength(), StandardCharsets.UTF_8).trim();
                            JSONObject obj = new JSONObject(body);
                            if (!"JASMA_STB".equals(obj.optString("app", ""))) {
                                continue;
                            }
                            int port = obj.optInt("port", LanDiscoveryServer.HTTP_PORT);
                            JSObject item = new JSObject();
                            item.put("ip", senderIp);
                            item.put("port", port);
                            item.put("url", "http://" + senderIp + ":" + port);
                            item.put("mosqueName", obj.optString("mosqueName", "Jam Sholat Digital"));
                            item.put("deviceName", obj.optString("deviceName", "JASMA-STB"));
                            item.put("via", senderIp.startsWith("192.168.49.") ? "Wi-Fi Direct" : "Wi-Fi / LAN");
                            foundByIp.put(senderIp, item);
                        } catch (SocketTimeoutException ignored) {
                            // Normal saat menunggu balasan
                        } catch (Exception ignored) {
                        }
                    }
                }
            } catch (Exception e) {
                Log.w(TAG, "Gagal melakukan UDP LAN scan: " + e.getMessage());
            } finally {
                if (udpSocket != null) {
                    try {
                        udpSocket.close();
                    } catch (Exception ignored) {
                    }
                }
            }

            // 2. Fallback cepat HTTP /api/info pada gateway Wi-Fi Direct & Hotspot (jika UDP broadcast diblokir)
            Set<String> probeIps = new LinkedHashSet<>();
            probeIps.add("192.168.49.1"); // Default Wi-Fi Direct Group Owner Android
            probeIps.add("192.168.43.1"); // Default Android Wi-Fi Hotspot
            for (String myIp : myIps) {
                int lastDot = myIp.lastIndexOf('.');
                if (lastDot > 0) {
                    probeIps.add(myIp.substring(0, lastDot) + ".1");
                }
            }

            for (String candidateIp : probeIps) {
                if (foundByIp.containsKey(candidateIp) || myIps.contains(candidateIp)) {
                    continue;
                }
                JSObject probed = probeHttpStbInfo(candidateIp, LanDiscoveryServer.HTTP_PORT);
                if (probed == null) {
                    probed = probeHttpStbInfo(candidateIp, 8080);
                }
                if (probed != null) {
                    foundByIp.put(candidateIp, probed);
                }
            }

            JSArray devicesArr = new JSArray();
            for (JSObject dev : foundByIp.values()) {
                devicesArr.put(dev);
            }
            JSObject result = new JSObject();
            result.put("devices", devicesArr);
            JSArray myIpsArr = new JSArray();
            for (String ip : myIps) {
                myIpsArr.put(ip);
            }
            result.put("localIps", myIpsArr);
            call.resolve(result);
        });
    }

    private JSObject probeHttpStbInfo(String ip, int port) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL("http://" + ip + ":" + port + "/api/info");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(450);
            conn.setReadTimeout(450);
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("User-Agent", "JasmaAdminApp/" + BuildConfig.VERSION_NAME);
            conn.setRequestProperty("X-Jasma-Client", "jasma-admin-app");
            if (conn.getResponseCode() != 200) {
                return null;
            }
            InputStream in = conn.getInputStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[1024];
            int n;
            while ((n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
            }
            JSONObject obj = new JSONObject(new String(out.toByteArray(), StandardCharsets.UTF_8));
            if (!"JASMA_STB".equals(obj.optString("app", ""))) {
                return null;
            }
            JSObject item = new JSObject();
            item.put("ip", ip);
            item.put("port", port);
            item.put("url", "http://" + ip + ":" + port);
            item.put("mosqueName", obj.optString("mosqueName", "Jam Sholat Digital"));
            item.put("deviceName", obj.optString("deviceName", "JASMA-STB"));
            item.put("via", ip.startsWith("192.168.49.") ? "Wi-Fi Direct" : "Wi-Fi / Hotspot");
            return item;
        } catch (Exception ignored) {
            return null;
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    @Override
    protected void handleOnDestroy() {
        stopScanInternal();
        disconnectInternal(false);
        lanScanExecutor.shutdownNow();
        super.handleOnDestroy();
    }
}
