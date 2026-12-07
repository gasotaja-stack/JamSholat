package com.sekolah.jamsholat;

import org.junit.Test;
import java.nio.charset.StandardCharsets;
import java.util.List;
import static org.junit.Assert.*;

public class BleProtocolTest {

    @Test
    public void encodeAndReassemble_smallMtuAndLargePayload() {
        StringBuilder sb = new StringBuilder("{\"mosqueName\":\"Masjid Darul Fikri\",\"items\":[");
        for (int i = 0; i < 400; i++) {
            if (i > 0) sb.append(",");
            sb.append("{\"id\":").append(i).append(",\"text\":\"Pengumuman ke-").append(i).append("\"}");
        }
        sb.append("]}");
        byte[] payload = sb.toString().getBytes(StandardCharsets.UTF_8);

        // Uji pada MTU default paling kecil (23 -> paket 20 byte)
        int packetSize = BleProtocol.usableChunkSizeForMtu(23);
        assertEquals(20, packetSize);

        List<byte[]> chunks = BleProtocol.encodeChunks(
                BleProtocol.MSG_REQ_SET_CONFIG,
                (byte) 7,
                payload,
                packetSize
        );
        assertTrue("Payload harus terpecah menjadi banyak paket", chunks.size() > 100);

        BleProtocol.PacketAssembler assembler = new BleProtocol.PacketAssembler();
        BleProtocol.Message result = null;
        for (int i = 0; i < chunks.size(); i++) {
            assertTrue(chunks.get(i).length <= packetSize);
            result = assembler.feed("AA:BB:CC:DD:EE:FF", chunks.get(i), 1000L + i);
            if (i < chunks.size() - 1) {
                assertNull("Belum boleh selesai sebelum paket terakhir", result);
            }
        }

        assertNotNull(result);
        assertEquals(BleProtocol.MSG_REQ_SET_CONFIG, result.msgType);
        assertEquals((byte) 7, result.msgId);
        assertArrayEquals(payload, result.payload);
    }

    @Test
    public void encodeAndReassemble_emptyPayloadSingleChunk() {
        List<byte[]> chunks = BleProtocol.encodeChunks(
                BleProtocol.MSG_REQ_GET_CONFIG,
                (byte) 3,
                new byte[0],
                244
        );
        assertEquals(1, chunks.size());
        assertEquals(BleProtocol.HEADER_SIZE, chunks.get(0).length);

        BleProtocol.PacketAssembler assembler = new BleProtocol.PacketAssembler();
        BleProtocol.Message msg = assembler.feed("DEV-1", chunks.get(0), 5000L);
        assertNotNull(msg);
        assertEquals(BleProtocol.MSG_REQ_GET_CONFIG, msg.msgType);
        assertEquals((byte) 3, msg.msgId);
        assertEquals(0, msg.payload.length);
    }

    @Test
    public void normalizeBleSettings_defaultsAndValidation() {
        BleProtocol.BleSettings defaults = BleProtocol.normalizeBleSettings(true, null, null, null);
        assertTrue(defaults.enabled);
        assertEquals("JASMA-STB", defaults.deviceName);
        assertEquals("1234", defaults.pin);

        BleProtocol.BleSettings custom = BleProtocol.normalizeBleSettings(
                false,
                "  MASJID-AL-IKHLAS  ",
                "567890",
                "Masjid Al-Ikhlas"
        );
        assertFalse(custom.enabled);
        assertEquals("MASJID-AL-IKHLAS", custom.deviceName);
        assertEquals("567890", custom.pin);
        assertEquals("Masjid Al-Ikhlas", custom.mosqueName);

        // Nama terlalu panjang dipotong 20 karakter & PIN tidak valid kembali ke default 1234
        BleProtocol.BleSettings invalidPin = BleProtocol.normalizeBleSettings(
                true,
                "MASJID-DARUL-FIKRI-LAMPUNG-TENGAH",
                "abc",
                ""
        );
        assertEquals(20, invalidPin.deviceName.length());
        assertEquals("1234", invalidPin.pin);
        assertEquals("Jam Sholat Digital", invalidPin.mosqueName);
    }
}
