export const JASMA_BLE_SERVICE_UUID = '6a736d61-0001-4000-8000-00805f9b34fb';
export const JASMA_BLE_RX_CHAR_UUID = '6a736d61-0002-4000-8000-00805f9b34fb';
export const JASMA_BLE_TX_CHAR_UUID = '6a736d61-0003-4000-8000-00805f9b34fb';
export const JASMA_BLE_INFO_CHAR_UUID = '6a736d61-0004-4000-8000-00805f9b34fb';

export const BLE_HEADER_SIZE = 6;
export const BLE_DEFAULT_ATT_PAYLOAD = 20;
export const BLE_MAX_PAYLOAD_BYTES = 512 * 1024; // 512 KB
export const BLE_MAX_CHUNKS = 40000;
export const BLE_ASSEMBLY_TIMEOUT_MS = 30_000;

export const BLE_MSG = {
  REQ_AUTH: 0x01,
  REQ_GET_CONFIG: 0x02,
  REQ_SET_CONFIG: 0x03,
  REQ_PING: 0x04,
  REQ_ACCOUNTS_LIST: 0x05,
  REQ_ACCOUNTS_MUTATE: 0x06,
  RES_AUTH_OK: 0x81,
  RES_AUTH_FAIL: 0x82,
  RES_CONFIG: 0x83,
  RES_SET_OK: 0x84,
  RES_PONG: 0x85,
  RES_ACCOUNTS: 0x86,
  RES_ERROR: 0x8f,
} as const;

export type BleMsgType = (typeof BLE_MSG)[keyof typeof BLE_MSG];

export interface BleAssembledMessage {
  msgType: number;
  msgId: number;
  payload: Uint8Array;
}

export function usableBlePacketSizeForMtu(mtu: number): number {
  const safeMtu = Number.isFinite(mtu) ? Math.floor(mtu) : 23;
  return Math.max(BLE_DEFAULT_ATT_PAYLOAD, Math.min(512, safeMtu - 3));
}

export function encodeBleChunks(
  msgType: number,
  msgId: number,
  payload: Uint8Array,
  maxPacketBytes: number
): Uint8Array[] {
  if (payload.length > BLE_MAX_PAYLOAD_BYTES) {
    throw new Error(
      `Ukuran pengaturan (${Math.ceil(payload.length / 1024)} KB) melebihi batas transfer BLE (${BLE_MAX_PAYLOAD_BYTES / 1024} KB). Hapus gambar/audio berukuran besar atau gunakan Wi-Fi.`
    );
  }

  const packetSize = Math.max(BLE_HEADER_SIZE + 1, Math.min(512, Math.floor(maxPacketBytes)));
  const dataPerChunk = packetSize - BLE_HEADER_SIZE;
  const totalChunks = payload.length === 0 ? 1 : Math.ceil(payload.length / dataPerChunk);

  if (totalChunks > BLE_MAX_CHUNKS) {
    throw new Error('Jumlah paket BLE terlalu besar untuk ukuran MTU saat ini.');
  }

  const chunks: Uint8Array[] = [];
  for (let seq = 0; seq < totalChunks; seq++) {
    const offset = seq * dataPerChunk;
    const slice = payload.subarray(offset, Math.min(payload.length, offset + dataPerChunk));
    const packet = new Uint8Array(BLE_HEADER_SIZE + slice.length);
    packet[0] = msgType & 0xff;
    packet[1] = msgId & 0xff;
    packet[2] = (seq >> 8) & 0xff;
    packet[3] = seq & 0xff;
    packet[4] = (totalChunks >> 8) & 0xff;
    packet[5] = totalChunks & 0xff;
    if (slice.length > 0) {
      packet.set(slice, BLE_HEADER_SIZE);
    }
    chunks.push(packet);
  }
  return chunks;
}

export class BlePacketAssembler {
  private msgType = -1;
  private msgId = -1;
  private totalChunks = 0;
  private parts: (Uint8Array | null)[] = [];
  private receivedCount = 0;
  private totalBytes = 0;
  private updatedAt = 0;

  reset(): void {
    this.msgType = -1;
    this.msgId = -1;
    this.totalChunks = 0;
    this.parts = [];
    this.receivedCount = 0;
    this.totalBytes = 0;
    this.updatedAt = 0;
  }

  feed(
    packet: Uint8Array,
    nowMs = Date.now()
  ): {
    completed: BleAssembledMessage | null;
    receivedChunks: number;
    totalChunks: number;
    msgType: number;
  } {
    if (packet.length < BLE_HEADER_SIZE) {
      throw new Error('Paket BLE terlalu pendek.');
    }

    const msgType = packet[0];
    const msgId = packet[1];
    const seq = (packet[2] << 8) | packet[3];
    const totalChunks = (packet[4] << 8) | packet[5];

    if (totalChunks < 1 || totalChunks > BLE_MAX_CHUNKS || seq >= totalChunks) {
      this.reset();
      throw new Error('Header paket BLE tidak valid.');
    }

    if (
      this.totalChunks === 0 ||
      this.msgId !== msgId ||
      this.msgType !== msgType ||
      this.totalChunks !== totalChunks ||
      nowMs - this.updatedAt > BLE_ASSEMBLY_TIMEOUT_MS
    ) {
      this.msgType = msgType;
      this.msgId = msgId;
      this.totalChunks = totalChunks;
      this.parts = new Array<Uint8Array | null>(totalChunks).fill(null);
      this.receivedCount = 0;
      this.totalBytes = 0;
    }

    const data = packet.slice(BLE_HEADER_SIZE);
    if (this.parts[seq] === null) {
      if (this.totalBytes + data.length > BLE_MAX_PAYLOAD_BYTES) {
        this.reset();
        throw new Error('Payload respons BLE melebihi batas maksimum.');
      }
      this.parts[seq] = data;
      this.receivedCount++;
      this.totalBytes += data.length;
    }
    this.updatedAt = nowMs;

    const receivedChunks = this.receivedCount;
    const expectedChunks = this.totalChunks;

    if (receivedChunks < expectedChunks) {
      return {
        completed: null,
        receivedChunks,
        totalChunks: expectedChunks,
        msgType,
      };
    }

    const out = new Uint8Array(this.totalBytes);
    let offset = 0;
    for (let i = 0; i < expectedChunks; i++) {
      const part = this.parts[i];
      if (!part) {
        this.reset();
        throw new Error('Paket BLE tidak lengkap.');
      }
      out.set(part, offset);
      offset += part.length;
    }

    const completed: BleAssembledMessage = {
      msgType,
      msgId,
      payload: out,
    };
    this.reset();
    return {
      completed,
      receivedChunks,
      totalChunks: expectedChunks,
      msgType,
    };
  }
}

export function utf8ToBytes(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

export function bytesToUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8').decode(bytes);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + chunkSize));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function sanitizeBlePin(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 6);
}

export function isValidBlePin(pin: string): boolean {
  return /^\d{4,6}$/.test(pin.trim());
}

export function sanitizeBleDeviceName(raw: string): string {
  const cleaned = raw.replace(/[^\x20-\x7E]/g, '').trim();
  return cleaned.slice(0, 20);
}
