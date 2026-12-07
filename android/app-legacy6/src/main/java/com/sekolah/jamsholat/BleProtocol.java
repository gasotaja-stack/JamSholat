package com.sekolah.jamsholat;

import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Protokol framing biner chunked untuk komunikasi Bluetooth BLE antara HP Admin dan STB Jasma.
 * Bebas dependensi Android agar mudah diuji dengan unit test JUnit.
 */
public final class BleProtocol {
    public static final UUID SERVICE_UUID = UUID.fromString("6a736d61-0001-4000-8000-00805f9b34fb");
    public static final UUID RX_CHAR_UUID = UUID.fromString("6a736d61-0002-4000-8000-00805f9b34fb");
    public static final UUID TX_CHAR_UUID = UUID.fromString("6a736d61-0003-4000-8000-00805f9b34fb");
    public static final UUID INFO_CHAR_UUID = UUID.fromString("6a736d61-0004-4000-8000-00805f9b34fb");
    public static final UUID CCCD_UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");

    public static final int HEADER_SIZE = 6;
    public static final int DEFAULT_ATT_PAYLOAD = 20;
    public static final int MAX_PAYLOAD_BYTES = 512 * 1024; // 512 KB cap
    public static final int MAX_CHUNKS = 40000;
    public static final long ASSEMBLY_TIMEOUT_MS = 30_000L;

    public static final String DEFAULT_DEVICE_NAME = "JASMA-STB";
    public static final String DEFAULT_ADMIN_PIN = "1234";

    // Request opcodes (HP -> STB)
    public static final byte MSG_REQ_AUTH = 0x01;
    public static final byte MSG_REQ_GET_CONFIG = 0x02;
    public static final byte MSG_REQ_SET_CONFIG = 0x03;
    public static final byte MSG_REQ_PING = 0x04;
    public static final byte MSG_REQ_ACCOUNTS_LIST = 0x05;
    public static final byte MSG_REQ_ACCOUNTS_MUTATE = 0x06;

    // Response opcodes (STB -> HP)
    public static final byte MSG_RES_AUTH_OK = (byte) 0x81;
    public static final byte MSG_RES_AUTH_FAIL = (byte) 0x82;
    public static final byte MSG_RES_CONFIG = (byte) 0x83;
    public static final byte MSG_RES_SET_OK = (byte) 0x84;
    public static final byte MSG_RES_PONG = (byte) 0x85;
    public static final byte MSG_RES_ACCOUNTS = (byte) 0x86;
    public static final byte MSG_RES_ERROR = (byte) 0x8F;

    private BleProtocol() {}

    public static final class BleSettings {
        public final boolean enabled;
        public final String deviceName;
        public final String pin;
        public final String mosqueName;

        public BleSettings(boolean enabled, String deviceName, String pin, String mosqueName) {
            this.enabled = enabled;
            this.deviceName = deviceName;
            this.pin = pin;
            this.mosqueName = mosqueName;
        }
    }

    public static BleSettings normalizeBleSettings(
            boolean enabled,
            String rawName,
            String rawPin,
            String rawMosque
    ) {
        String deviceName = DEFAULT_DEVICE_NAME;
        if (rawName != null) {
            String trimmed = rawName.trim();
            if (!trimmed.isEmpty()) {
                deviceName = trimmed.length() > 20 ? trimmed.substring(0, 20) : trimmed;
            }
        }
        String pin = DEFAULT_ADMIN_PIN;
        if (rawPin != null) {
            String trimmed = rawPin.trim();
            if (trimmed.matches("^\\d{4,6}$")) {
                pin = trimmed;
            }
        }
        String mosqueName = "Jam Sholat Digital";
        if (rawMosque != null) {
            String trimmed = rawMosque.trim();
            if (!trimmed.isEmpty()) {
                mosqueName = trimmed;
            }
        }
        return new BleSettings(enabled, deviceName, pin, mosqueName);
    }

    public static BleSettings extractBleSettings(String configJson) {
        if (configJson == null || configJson.trim().isEmpty()) {
            return normalizeBleSettings(true, null, null, null);
        }
        try {
            JSONObject obj = new JSONObject(configJson);
            boolean enabled = !obj.has("bleAdminEnabled") || obj.optBoolean("bleAdminEnabled", true);
            String rawName = obj.optString("bleDeviceName", "");
            String rawPin = obj.optString("bleAdminPin", "");
            String rawMosque = obj.optString("mosqueName", "");
            return normalizeBleSettings(enabled, rawName, rawPin, rawMosque);
        } catch (Exception ignored) {
            return normalizeBleSettings(true, null, null, null);
        }
    }

    public static int usableChunkSizeForMtu(int mtu) {
        int attPayload = Math.max(DEFAULT_ATT_PAYLOAD, Math.min(512, mtu - 3));
        return Math.max(DEFAULT_ATT_PAYLOAD, attPayload);
    }

    public static List<byte[]> encodeChunks(byte msgType, byte msgId, byte[] payload, int maxPacketBytes) {
        byte[] safePayload = payload != null ? payload : new byte[0];
        if (safePayload.length > MAX_PAYLOAD_BYTES) {
            throw new IllegalArgumentException("Payload melebihi batas maksimum BLE (" + MAX_PAYLOAD_BYTES + " byte).");
        }
        int packetSize = Math.max(HEADER_SIZE + 1, Math.min(512, maxPacketBytes));
        int dataPerChunk = packetSize - HEADER_SIZE;
        int totalChunks = safePayload.length == 0
                ? 1
                : (safePayload.length + dataPerChunk - 1) / dataPerChunk;

        if (totalChunks > MAX_CHUNKS) {
            throw new IllegalArgumentException("Jumlah paket terlalu besar untuk ukuran MTU saat ini.");
        }

        List<byte[]> chunks = new ArrayList<>(totalChunks);
        for (int seq = 0; seq < totalChunks; seq++) {
            int offset = seq * dataPerChunk;
            int len = Math.min(dataPerChunk, Math.max(0, safePayload.length - offset));
            byte[] packet = new byte[HEADER_SIZE + len];
            packet[0] = msgType;
            packet[1] = msgId;
            packet[2] = (byte) ((seq >> 8) & 0xFF);
            packet[3] = (byte) (seq & 0xFF);
            packet[4] = (byte) ((totalChunks >> 8) & 0xFF);
            packet[5] = (byte) (totalChunks & 0xFF);
            if (len > 0) {
                System.arraycopy(safePayload, offset, packet, HEADER_SIZE, len);
            }
            chunks.add(packet);
        }
        return chunks;
    }

    public static final class Message {
        public final byte msgType;
        public final byte msgId;
        public final byte[] payload;

        public Message(byte msgType, byte msgId, byte[] payload) {
            this.msgType = msgType;
            this.msgId = msgId;
            this.payload = payload;
        }
    }

    public static final class PacketAssembler {
        private static final class InFlight {
            final byte msgType;
            final byte msgId;
            final int totalChunks;
            final byte[][] parts;
            int receivedCount;
            int totalBytes;
            long updatedAt;

            InFlight(byte msgType, byte msgId, int totalChunks, long nowMs) {
                this.msgType = msgType;
                this.msgId = msgId;
                this.totalChunks = totalChunks;
                this.parts = new byte[totalChunks][];
                this.updatedAt = nowMs;
            }
        }

        private final Map<String, InFlight> states = new HashMap<>();

        public synchronized void clear(String deviceKey) {
            states.remove(deviceKey);
        }

        public synchronized void clearAll() {
            states.clear();
        }

        public synchronized Message feed(String deviceKey, byte[] packet) {
            return feed(deviceKey, packet, System.currentTimeMillis());
        }

        public synchronized Message feed(String deviceKey, byte[] packet, long nowMs) {
            if (packet == null || packet.length < HEADER_SIZE) {
                throw new IllegalArgumentException("Paket BLE terlalu pendek.");
            }
            byte msgType = packet[0];
            byte msgId = packet[1];
            int seq = ((packet[2] & 0xFF) << 8) | (packet[3] & 0xFF);
            int totalChunks = ((packet[4] & 0xFF) << 8) | (packet[5] & 0xFF);

            if (totalChunks < 1 || totalChunks > MAX_CHUNKS || seq >= totalChunks) {
                states.remove(deviceKey);
                throw new IllegalArgumentException("Header urutan paket BLE tidak valid.");
            }

            InFlight current = states.get(deviceKey);
            if (current == null
                    || current.msgId != msgId
                    || current.msgType != msgType
                    || current.totalChunks != totalChunks
                    || (nowMs - current.updatedAt) > ASSEMBLY_TIMEOUT_MS) {
                current = new InFlight(msgType, msgId, totalChunks, nowMs);
                states.put(deviceKey, current);
            }

            int dataLen = packet.length - HEADER_SIZE;
            if (current.parts[seq] == null) {
                if (current.totalBytes + dataLen > MAX_PAYLOAD_BYTES) {
                    states.remove(deviceKey);
                    throw new IllegalArgumentException("PAYLOAD_TOO_LARGE");
                }
                byte[] part = new byte[dataLen];
                if (dataLen > 0) {
                    System.arraycopy(packet, HEADER_SIZE, part, 0, dataLen);
                }
                current.parts[seq] = part;
                current.receivedCount++;
                current.totalBytes += dataLen;
            }
            current.updatedAt = nowMs;

            if (current.receivedCount < current.totalChunks) {
                return null;
            }

            states.remove(deviceKey);
            ByteArrayOutputStream out = new ByteArrayOutputStream(current.totalBytes);
            for (int i = 0; i < current.totalChunks; i++) {
                byte[] part = current.parts[i];
                if (part == null) {
                    throw new IllegalArgumentException("Paket BLE tidak lengkap.");
                }
                out.write(part, 0, part.length);
            }
            return new Message(msgType, msgId, out.toByteArray());
        }
    }
}
