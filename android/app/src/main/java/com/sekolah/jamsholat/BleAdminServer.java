package com.sekolah.jamsholat;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattServer;
import android.bluetooth.BluetoothGattServerCallback;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.le.AdvertiseCallback;
import android.bluetooth.le.AdvertiseData;
import android.bluetooth.le.AdvertiseSettings;
import android.bluetooth.le.BluetoothLeAdvertiser;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.ParcelUuid;
import android.util.Log;
import androidx.core.content.ContextCompat;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Queue;
import java.util.Set;

/**
 * BLE GATT Server bawaan STB Jasma agar HP Android Admin dapat terhubung
 * secara langsung lewat Bluetooth Low Energy tanpa memerlukan Wi-Fi/LAN.
 */
public class BleAdminServer {
    private static final String TAG = "BleAdminServer";
    private static final String PREFS_NAME = "JamSholatPrefs";
    private static final String KEY_CONFIG_JSON = "config_json";

    private static final int MAX_FAILED_PIN_ATTEMPTS = 5;
    private static final long PIN_LOCKOUT_MS = 30_000L;

    public interface ConfigListener {
        void onBleConfigSaved(String configJson);
    }

    private static final class TxItem {
        final BluetoothDevice device;
        final byte[] payload;

        TxItem(BluetoothDevice device, byte[] payload) {
            this.device = device;
            this.payload = payload;
        }
    }

    private static final class AuthLockState {
        int failedAttempts;
        long lockedUntilMs;
    }

    private final Context context;
    private final ConfigListener configListener;
    private final BleProtocol.PacketAssembler assembler = new BleProtocol.PacketAssembler();
    private final Set<String> connectedAddresses = new HashSet<>();
    private final Map<String, AccountStore.Account> authenticatedAccounts = new HashMap<>();
    private final Map<String, Integer> deviceMtus = new HashMap<>();
    private final Map<String, AuthLockState> pinLockStates = new HashMap<>();
    private final Queue<TxItem> txQueue = new ArrayDeque<>();

    private BluetoothManager bluetoothManager;
    private BluetoothAdapter bluetoothAdapter;
    private BluetoothGattServer gattServer;
    private BluetoothLeAdvertiser advertiser;
    private BluetoothGattCharacteristic txCharacteristic;

    private volatile boolean advertising = false;
    private volatile boolean txInFlight = false;
    private volatile String lastError = "";
    private volatile String activeDeviceName = BleProtocol.DEFAULT_DEVICE_NAME;

    public BleAdminServer(Context context, ConfigListener configListener) {
        this.context = context.getApplicationContext();
        this.configListener = configListener;
    }

    public boolean hasServerPermissions() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return ContextCompat.checkSelfPermission(context, Manifest.permission.BLUETOOTH_ADVERTISE)
                    == PackageManager.PERMISSION_GRANTED
                    && ContextCompat.checkSelfPermission(context, Manifest.permission.BLUETOOTH_CONNECT)
                    == PackageManager.PERMISSION_GRANTED;
        }
        return true;
    }

    public synchronized void syncWithSavedConfig() {
        BleProtocol.BleSettings settings = loadBleSettings();
        if (!settings.enabled) {
            this.activeDeviceName = settings.deviceName;
            stop();
            lastError = "";
            return;
        }
        // Hindari restart server jika sudah aktif dengan nama perangkat yang sama
        // agar koneksi BLE HP Admin tidak terputus saat ada simpanan dari Wi-Fi
        if (advertising && gattServer != null && settings.deviceName.equals(this.activeDeviceName)) {
            return;
        }
        this.activeDeviceName = settings.deviceName;
        start();
    }

    @SuppressLint("MissingPermission")
    public synchronized boolean start() {
        BleProtocol.BleSettings settings = loadBleSettings();
        this.activeDeviceName = settings.deviceName;

        if (!settings.enabled) {
            stop();
            lastError = "Server BLE dinonaktifkan di pengaturan.";
            return false;
        }

        if (!hasServerPermissions()) {
            lastError = "Izin Bluetooth (BLUETOOTH_ADVERTISE & BLUETOOTH_CONNECT) belum diberikan.";
            return false;
        }

        bluetoothManager = (BluetoothManager) context.getSystemService(Context.BLUETOOTH_SERVICE);
        if (bluetoothManager == null) {
            lastError = "Layanan Bluetooth tidak tersedia di perangkat ini.";
            return false;
        }

        bluetoothAdapter = bluetoothManager.getAdapter();
        if (bluetoothAdapter == null) {
            lastError = "Perangkat ini tidak memiliki adaptor Bluetooth.";
            return false;
        }

        if (!bluetoothAdapter.isEnabled()) {
            lastError = "Bluetooth STB sedang mati. Aktifkan Bluetooth di pengaturan Android STB.";
            return false;
        }

        if (!bluetoothAdapter.isMultipleAdvertisementSupported()) {
            lastError = "Chip Bluetooth STB ini tidak mendukung mode BLE Peripheral (Advertising). Gunakan mode Wi-Fi LAN.";
            return false;
        }

        advertiser = bluetoothAdapter.getBluetoothLeAdvertiser();
        if (advertiser == null) {
            lastError = "BLE Advertiser tidak tersedia pada perangkat STB ini.";
            return false;
        }

        // Restart cleanly if already running
        stopInternal(false);

        try {
            if (settings.deviceName != null && !settings.deviceName.isEmpty()) {
                String currentName = bluetoothAdapter.getName();
                if (!settings.deviceName.equals(currentName)) {
                    bluetoothAdapter.setName(settings.deviceName);
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "Tidak dapat mengubah nama Bluetooth sistem, tetap melanjutkan advertising", e);
        }

        try {
            gattServer = bluetoothManager.openGattServer(context, gattServerCallback);
            if (gattServer == null) {
                lastError = "Gagal membuka Bluetooth GATT Server.";
                return false;
            }

            BluetoothGattService service = new BluetoothGattService(
                    BleProtocol.SERVICE_UUID,
                    BluetoothGattService.SERVICE_TYPE_PRIMARY
            );

            BluetoothGattCharacteristic rxChar = new BluetoothGattCharacteristic(
                    BleProtocol.RX_CHAR_UUID,
                    BluetoothGattCharacteristic.PROPERTY_WRITE | BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE,
                    BluetoothGattCharacteristic.PERMISSION_WRITE
            );

            txCharacteristic = new BluetoothGattCharacteristic(
                    BleProtocol.TX_CHAR_UUID,
                    BluetoothGattCharacteristic.PROPERTY_NOTIFY,
                    BluetoothGattCharacteristic.PERMISSION_READ
            );
            BluetoothGattDescriptor cccd = new BluetoothGattDescriptor(
                    BleProtocol.CCCD_UUID,
                    BluetoothGattDescriptor.PERMISSION_READ | BluetoothGattDescriptor.PERMISSION_WRITE
            );
            txCharacteristic.addDescriptor(cccd);

            BluetoothGattCharacteristic infoChar = new BluetoothGattCharacteristic(
                    BleProtocol.INFO_CHAR_UUID,
                    BluetoothGattCharacteristic.PROPERTY_READ,
                    BluetoothGattCharacteristic.PERMISSION_READ
            );

            service.addCharacteristic(rxChar);
            service.addCharacteristic(txCharacteristic);
            service.addCharacteristic(infoChar);

            gattServer.addService(service);

            AdvertiseSettings advSettings = new AdvertiseSettings.Builder()
                    .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY)
                    .setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_HIGH)
                    .setConnectable(true)
                    .build();

            // Service UUID 128-bit masuk paket utama; nama perangkat masuk scanResponse agar tidak melebihi batas 31 byte!
            AdvertiseData advData = new AdvertiseData.Builder()
                    .setIncludeDeviceName(false)
                    .setIncludeTxPowerLevel(false)
                    .addServiceUuid(new ParcelUuid(BleProtocol.SERVICE_UUID))
                    .build();

            AdvertiseData scanResponse = new AdvertiseData.Builder()
                    .setIncludeDeviceName(true)
                    .build();

            advertiser.startAdvertising(advSettings, advData, scanResponse, advertiseCallback);
            lastError = "";
            return true;
        } catch (Exception e) {
            Log.e(TAG, "Gagal memulai BleAdminServer", e);
            lastError = e.getMessage() != null ? e.getMessage() : "Gagal memulai BLE GATT Server.";
            stopInternal(true);
            return false;
        }
    }

    public synchronized void stop() {
        stopInternal(true);
    }

    @SuppressLint("MissingPermission")
    private void stopInternal(boolean clearAdvertisingFlag) {
        if (clearAdvertisingFlag) {
            advertising = false;
        }
        try {
            if (advertiser != null && hasServerPermissions()) {
                advertiser.stopAdvertising(advertiseCallback);
            }
        } catch (Exception e) {
            Log.w(TAG, "Error saat menghentikan advertising", e);
        }
        try {
            if (gattServer != null && hasServerPermissions()) {
                gattServer.close();
            }
        } catch (Exception e) {
            Log.w(TAG, "Error saat menutup GATT server", e);
        }
        gattServer = null;
        txCharacteristic = null;
        txInFlight = false;
        synchronized (txQueue) {
            txQueue.clear();
        }
        connectedAddresses.clear();
        authenticatedAccounts.clear();
        deviceMtus.clear();
        assembler.clearAll();
    }

    public JSONObject getStatusJson() {
        JSONObject status = new JSONObject();
        try {
            BluetoothManager bm = (BluetoothManager) context.getSystemService(Context.BLUETOOTH_SERVICE);
            BluetoothAdapter adapter = bm != null ? bm.getAdapter() : null;
            BleProtocol.BleSettings settings = loadBleSettings();
            boolean btAvailable = adapter != null;
            boolean btEnabled = adapter != null && adapter.isEnabled();
            boolean peripheralSupported = adapter != null && adapter.isMultipleAdvertisementSupported();

            status.put("enabledInConfig", settings.enabled);
            status.put("bluetoothAvailable", btAvailable);
            status.put("bluetoothEnabled", btEnabled);
            status.put("peripheralSupported", peripheralSupported);
            status.put("permissionsGranted", hasServerPermissions());
            status.put("advertising", advertising);
            status.put("deviceName", activeDeviceName);
            status.put("connectedCount", connectedAddresses.size());
            status.put("authenticatedCount", authenticatedAccounts.size());
            status.put("lastError", lastError != null ? lastError : "");
        } catch (Exception e) {
            Log.e(TAG, "Gagal menyusun status BLE", e);
        }
        return status;
    }

    private BleProtocol.BleSettings loadBleSettings() {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String savedJson = prefs.getString(KEY_CONFIG_JSON, "{}");
        return BleProtocol.extractBleSettings(savedJson);
    }

    private String loadSavedConfigJson() {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getString(KEY_CONFIG_JSON, "{}");
    }

    private final AdvertiseCallback advertiseCallback = new AdvertiseCallback() {
        @Override
        public void onStartSuccess(AdvertiseSettings settingsInEffect) {
            advertising = true;
            lastError = "";
            Log.i(TAG, "BLE Admin Server aktif dan mengiklankan layanan: " + activeDeviceName);
        }

        @Override
        public void onStartFailure(int errorCode) {
            advertising = false;
            lastError = "Gagal memulai BLE Advertising (kode error: " + errorCode + ").";
            Log.e(TAG, lastError);
        }
    };

    private final BluetoothGattServerCallback gattServerCallback = new BluetoothGattServerCallback() {
        @Override
        public void onConnectionStateChange(BluetoothDevice device, int status, int newState) {
            String addr = device.getAddress();
            if (newState == BluetoothProfile.STATE_CONNECTED) {
                connectedAddresses.add(addr);
                deviceMtus.put(addr, 23);
                Log.i(TAG, "HP Admin terhubung via BLE: " + addr);
            } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                connectedAddresses.remove(addr);
                authenticatedAccounts.remove(addr);
                deviceMtus.remove(addr);
                assembler.clear(addr);
                Log.i(TAG, "HP Admin terputus dari BLE: " + addr);
            }
        }

        @Override
        public void onMtuChanged(BluetoothDevice device, int mtu) {
            deviceMtus.put(device.getAddress(), mtu);
            Log.d(TAG, "BLE MTU diperbarui untuk " + device.getAddress() + ": " + mtu);
        }

        @SuppressLint("MissingPermission")
        @Override
        public void onCharacteristicReadRequest(
                BluetoothDevice device,
                int requestId,
                int offset,
                BluetoothGattCharacteristic characteristic
        ) {
            if (gattServer == null || !hasServerPermissions()) return;
            if (BleProtocol.INFO_CHAR_UUID.equals(characteristic.getUuid())) {
                BleProtocol.BleSettings settings = loadBleSettings();
                JSONObject info = new JSONObject();
                try {
                    info.put("deviceName", settings.deviceName);
                    info.put("mosqueName", settings.mosqueName);
                    info.put("pinRequired", true);
                    info.put("version", "1.0");
                } catch (Exception ignored) {
                }
                byte[] full = info.toString().getBytes(StandardCharsets.UTF_8);
                byte[] slice;
                if (offset >= full.length) {
                    slice = new byte[0];
                } else {
                    slice = new byte[full.length - offset];
                    System.arraycopy(full, offset, slice, 0, slice.length);
                }
                gattServer.sendResponse(device, requestId, BluetoothGatt.GATT_SUCCESS, offset, slice);
                return;
            }
            gattServer.sendResponse(device, requestId, BluetoothGatt.GATT_READ_NOT_PERMITTED, offset, null);
        }

        @SuppressLint("MissingPermission")
        @Override
        public void onDescriptorWriteRequest(
                BluetoothDevice device,
                int requestId,
                BluetoothGattDescriptor descriptor,
                boolean preparedWrite,
                boolean responseNeeded,
                int offset,
                byte[] value
        ) {
            if (gattServer == null || !hasServerPermissions()) return;
            if (BleProtocol.CCCD_UUID.equals(descriptor.getUuid())) {
                if (responseNeeded) {
                    gattServer.sendResponse(device, requestId, BluetoothGatt.GATT_SUCCESS, offset, value);
                }
                return;
            }
            if (responseNeeded) {
                gattServer.sendResponse(device, requestId, BluetoothGatt.GATT_FAILURE, offset, null);
            }
        }

        @SuppressLint("MissingPermission")
        @Override
        public void onCharacteristicWriteRequest(
                BluetoothDevice device,
                int requestId,
                BluetoothGattCharacteristic characteristic,
                boolean preparedWrite,
                boolean responseNeeded,
                int offset,
                byte[] value
        ) {
            if (gattServer == null || !hasServerPermissions()) return;

            if (!BleProtocol.RX_CHAR_UUID.equals(characteristic.getUuid())) {
                if (responseNeeded) {
                    gattServer.sendResponse(device, requestId, BluetoothGatt.GATT_WRITE_NOT_PERMITTED, offset, null);
                }
                return;
            }

            if (responseNeeded) {
                gattServer.sendResponse(device, requestId, BluetoothGatt.GATT_SUCCESS, offset, value);
            }

            String addr = device.getAddress();
            byte msgId = (value != null && value.length >= 2) ? value[1] : 0;
            try {
                BleProtocol.Message msg = assembler.feed(addr, value);
                if (msg != null) {
                    handleCompleteMessage(device, msg);
                }
            } catch (Exception e) {
                String errMsg = e.getMessage() != null ? e.getMessage() : "Paket BLE tidak valid.";
                Log.w(TAG, "Gagal merakit paket BLE dari " + addr + ": " + errMsg);
                sendResponseMessage(device, BleProtocol.MSG_RES_ERROR, msgId, errMsg.getBytes(StandardCharsets.UTF_8));
            }
        }

        @Override
        public void onNotificationSent(BluetoothDevice device, int status) {
            synchronized (txQueue) {
                txInFlight = false;
            }
            pumpTxQueue();
        }
    };

    private void handleCompleteMessage(BluetoothDevice device, BleProtocol.Message msg) {
        String addr = device.getAddress();
        BleProtocol.BleSettings settings = loadBleSettings();

        switch (msg.msgType) {
            case BleProtocol.MSG_REQ_PING: {
                byte[] ok = "{\"ok\":true}".getBytes(StandardCharsets.UTF_8);
                sendResponseMessage(device, BleProtocol.MSG_RES_PONG, msg.msgId, ok);
                break;
            }

            case BleProtocol.MSG_REQ_AUTH: {
                long now = System.currentTimeMillis();
                AuthLockState lockState = pinLockStates.get(addr);
                if (lockState != null && lockState.lockedUntilMs > now) {
                    long waitSec = Math.max(1, (lockState.lockedUntilMs - now + 999) / 1000);
                    String err = "Terlalu banyak percobaan login salah. Coba lagi dalam " + waitSec + " detik.";
                    sendResponseMessage(device, BleProtocol.MSG_RES_AUTH_FAIL, msg.msgId, err.getBytes(StandardCharsets.UTF_8));
                    return;
                }

                String rawAuth = new String(msg.payload, StandardCharsets.UTF_8).trim();
                AccountStore.Account authed = null;
                if (rawAuth.startsWith("{")) {
                    try {
                        JSONObject authObj = new JSONObject(rawAuth);
                        String username = authObj.optString("username", "").trim();
                        String password = authObj.optString("password", "").trim();
                        if (!username.isEmpty()) {
                            authed = AccountStore.authenticateCredentials(context, username, password);
                        } else if (!password.isEmpty()) {
                            authed = AccountStore.authenticateLegacyPin(context, password);
                        }
                    } catch (Exception ignored) {
                    }
                } else {
                    authed = AccountStore.authenticateLegacyPin(context, rawAuth);
                }

                if (authed != null) {
                    authenticatedAccounts.put(addr, authed);
                    pinLockStates.remove(addr);
                    JSONObject ok = new JSONObject();
                    try {
                        ok.put("ok", true);
                        ok.put("mosqueName", settings.mosqueName);
                        ok.put("deviceName", settings.deviceName);
                        ok.put("user", authed.toPublicJson());
                    } catch (Exception ignored) {
                    }
                    sendResponseMessage(
                            device,
                            BleProtocol.MSG_RES_AUTH_OK,
                            msg.msgId,
                            ok.toString().getBytes(StandardCharsets.UTF_8)
                    );
                } else {
                    authenticatedAccounts.remove(addr);
                    if (lockState == null) {
                        lockState = new AuthLockState();
                        pinLockStates.put(addr, lockState);
                    }
                    lockState.failedAttempts++;
                    if (lockState.failedAttempts >= MAX_FAILED_PIN_ATTEMPTS) {
                        lockState.lockedUntilMs = now + PIN_LOCKOUT_MS;
                        lockState.failedAttempts = 0;
                    }
                    String err = "Username atau Password/PIN salah, atau akun dinonaktifkan.";
                    sendResponseMessage(device, BleProtocol.MSG_RES_AUTH_FAIL, msg.msgId, err.getBytes(StandardCharsets.UTF_8));
                }
                break;
            }

            case BleProtocol.MSG_REQ_GET_CONFIG: {
                AccountStore.Account authed = authenticatedAccounts.get(addr);
                if (authed == null) {
                    sendResponseMessage(
                            device,
                            BleProtocol.MSG_RES_ERROR,
                            msg.msgId,
                            "AUTH_REQUIRED".getBytes(StandardCharsets.UTF_8)
                    );
                    return;
                }
                String savedJson = loadSavedConfigJson();
                sendResponseMessage(
                        device,
                        BleProtocol.MSG_RES_CONFIG,
                        msg.msgId,
                        savedJson.getBytes(StandardCharsets.UTF_8)
                );
                break;
            }

            case BleProtocol.MSG_REQ_SET_CONFIG: {
                AccountStore.Account authed = authenticatedAccounts.get(addr);
                if (authed == null) {
                    sendResponseMessage(
                            device,
                            BleProtocol.MSG_RES_ERROR,
                            msg.msgId,
                            "AUTH_REQUIRED".getBytes(StandardCharsets.UTF_8)
                    );
                    return;
                }
                try {
                    String jsonBody = new String(msg.payload, StandardCharsets.UTF_8).trim();
                    if (jsonBody.isEmpty()) {
                        throw new IllegalArgumentException("Payload kosong.");
                    }
                    // Terapkan RBAC di sisi server STB: hanya field sesuai hak akses akun yang boleh diubah
                    String currentJson = loadSavedConfigJson();
                    String mergedJson = AccountStore.mergeAllowedConfig(currentJson, jsonBody, authed.permissions);

                    SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                    prefs.edit().putString(KEY_CONFIG_JSON, mergedJson).apply();

                    if (configListener != null) {
                        configListener.onBleConfigSaved(mergedJson);
                    }

                    sendResponseMessage(
                            device,
                            BleProtocol.MSG_RES_SET_OK,
                            msg.msgId,
                            "{\"ok\":true}".getBytes(StandardCharsets.UTF_8)
                    );
                } catch (Exception e) {
                    String err = "INVALID_JSON: " + (e.getMessage() != null ? e.getMessage() : "Format pengaturan rusak.");
                    sendResponseMessage(device, BleProtocol.MSG_RES_ERROR, msg.msgId, err.getBytes(StandardCharsets.UTF_8));
                }
                break;
            }

            case BleProtocol.MSG_REQ_ACCOUNTS_LIST: {
                AccountStore.Account authed = authenticatedAccounts.get(addr);
                if (authed == null) {
                    sendResponseMessage(device, BleProtocol.MSG_RES_ERROR, msg.msgId, "AUTH_REQUIRED".getBytes(StandardCharsets.UTF_8));
                    return;
                }
                if (!authed.permissions.accounts) {
                    sendResponseMessage(device, BleProtocol.MSG_RES_ERROR, msg.msgId, "Akses ditolak: hanya Super Admin yang dapat mengelola akun.".getBytes(StandardCharsets.UTF_8));
                    return;
                }
                JSONObject res = new JSONObject();
                try {
                    res.put("ok", true);
                    res.put("accounts", AccountStore.listAccountsPublicJson(context));
                } catch (Exception ignored) {
                }
                sendResponseMessage(device, BleProtocol.MSG_RES_ACCOUNTS, msg.msgId, res.toString().getBytes(StandardCharsets.UTF_8));
                break;
            }

            case BleProtocol.MSG_REQ_ACCOUNTS_MUTATE: {
                AccountStore.Account authed = authenticatedAccounts.get(addr);
                if (authed == null) {
                    sendResponseMessage(device, BleProtocol.MSG_RES_ERROR, msg.msgId, "AUTH_REQUIRED".getBytes(StandardCharsets.UTF_8));
                    return;
                }
                if (!authed.permissions.accounts) {
                    sendResponseMessage(device, BleProtocol.MSG_RES_ERROR, msg.msgId, "Akses ditolak: hanya Super Admin yang dapat mengelola akun.".getBytes(StandardCharsets.UTF_8));
                    return;
                }
                try {
                    String reqStr = new String(msg.payload, StandardCharsets.UTF_8).trim();
                    JSONObject reqObj = new JSONObject(reqStr);
                    org.json.JSONArray updatedList = AccountStore.mutateAccounts(context, reqObj);
                    JSONObject res = new JSONObject();
                    res.put("ok", true);
                    res.put("accounts", updatedList);
                    sendResponseMessage(device, BleProtocol.MSG_RES_ACCOUNTS, msg.msgId, res.toString().getBytes(StandardCharsets.UTF_8));
                } catch (Exception e) {
                    String err = e.getMessage() != null ? e.getMessage() : "Gagal memperbarui akun STB.";
                    sendResponseMessage(device, BleProtocol.MSG_RES_ERROR, msg.msgId, err.getBytes(StandardCharsets.UTF_8));
                }
                break;
            }

            default:
                sendResponseMessage(
                        device,
                        BleProtocol.MSG_RES_ERROR,
                        msg.msgId,
                        "UNKNOWN_COMMAND".getBytes(StandardCharsets.UTF_8)
                );
                break;
        }
    }

    private void sendResponseMessage(BluetoothDevice device, byte msgType, byte msgId, byte[] payload) {
        int mtu = deviceMtus.containsKey(device.getAddress()) ? deviceMtus.get(device.getAddress()) : 23;
        int packetSize = BleProtocol.usableChunkSizeForMtu(mtu);
        List<byte[]> chunks = BleProtocol.encodeChunks(msgType, msgId, payload, packetSize);
        synchronized (txQueue) {
            for (byte[] chunk : chunks) {
                txQueue.offer(new TxItem(device, chunk));
            }
        }
        pumpTxQueue();
    }

    @SuppressLint("MissingPermission")
    private void pumpTxQueue() {
        TxItem next;
        synchronized (txQueue) {
            if (txInFlight || txQueue.isEmpty()) {
                return;
            }
            next = txQueue.poll();
            txInFlight = true;
        }

        if (next == null || gattServer == null || txCharacteristic == null || !hasServerPermissions()) {
            synchronized (txQueue) {
                txInFlight = false;
            }
            return;
        }

        try {
            boolean sent;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                int code = gattServer.notifyCharacteristicChanged(next.device, txCharacteristic, false, next.payload);
                sent = (code == android.bluetooth.BluetoothStatusCodes.SUCCESS);
            } else {
                txCharacteristic.setValue(next.payload);
                sent = gattServer.notifyCharacteristicChanged(next.device, txCharacteristic, false);
            }
            if (!sent) {
                Log.w(TAG, "Gagal mengirim notifikasi BLE ke " + next.device.getAddress());
                synchronized (txQueue) {
                    txInFlight = false;
                }
            }
        } catch (Exception e) {
            Log.e(TAG, "Exception saat mengirim notifikasi BLE", e);
            synchronized (txQueue) {
                txInFlight = false;
            }
        }
    }
}
