import { Capacitor, PluginListenerHandle, registerPlugin } from '@capacitor/core';
import { JwsConfig } from '../types/jws';
import {
  AccountMutationPayload,
  AdminAccount,
  normalizeAccount,
} from '../types/accounts';
import { normalizeConfig, saveConfigToStorage } from './configStorage';
import {
  BLE_MSG,
  BleAssembledMessage,
  BlePacketAssembler,
  JASMA_BLE_RX_CHAR_UUID,
  JASMA_BLE_SERVICE_UUID,
  JASMA_BLE_TX_CHAR_UUID,
  base64ToBytes,
  bytesToBase64,
  bytesToUtf8,
  encodeBleChunks,
  isValidBlePin,
  usableBlePacketSizeForMtu,
  utf8ToBytes,
} from './bleProtocol';

export type BleTransportKind = 'native' | 'web' | 'unsupported';
export type AdminConnectionChannel = 'ble' | 'wifi';

export interface BleDiscoveredDevice {
  address: string;
  name: string;
  rssi: number;
}

export interface LanDiscoveredStb {
  ip: string;
  port: number;
  url: string;
  mosqueName: string;
  deviceName: string;
  via: string;
}

export interface NetworkInfoResult {
  ips: string[];
  port: number;
}

export interface BleServerStatus {
  enabledInConfig: boolean;
  bluetoothAvailable: boolean;
  bluetoothEnabled: boolean;
  peripheralSupported: boolean;
  permissionsGranted: boolean;
  advertising: boolean;
  deviceName: string;
  connectedCount: number;
  authenticatedCount: number;
  lastError: string;
}

export interface BleTransferProgress {
  direction: 'pull' | 'push';
  percent: number;
  label: string;
}

export interface BleAuthCredentials {
  username?: string;
  password: string;
}

export interface BleConnectionState {
  transport: BleTransportKind;
  connected: boolean;
  authenticated: boolean;
  authenticatedUser: AdminAccount | null;
  busy: boolean;
  deviceName: string | null;
  deviceAddress: string | null;
  mosqueName: string | null;
  mtu: number;
  transferProgress: BleTransferProgress | null;
  lastError: string | null;
}

interface BleAdminNativePlugin {
  requestBlePermissions(): Promise<{ granted: boolean }>;
  getServerStatus(): Promise<BleServerStatus>;
  restartServer(): Promise<BleServerStatus>;
  stopServer(): Promise<BleServerStatus>;
  getNetworkInfo(): Promise<NetworkInfoResult>;
  openWifiSettings(): Promise<{ opened: boolean }>;
  scanLanStbs(): Promise<{ devices: LanDiscoveredStb[]; localIps: string[] }>;
  startScan(): Promise<{ scanning: boolean }>;
  stopScan(): Promise<{ scanning: boolean }>;
  connect(options: { address: string }): Promise<{
    connected: boolean;
    mtu: number;
    address: string;
    name: string;
  }>;
  disconnect(): Promise<{ connected: boolean }>;
  writeChunk(options: { dataBase64: string }): Promise<{ ok: boolean }>;
  addListener(
    eventName: 'bleDeviceFound',
    listenerFunc: (device: BleDiscoveredDevice) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'bleScanError',
    listenerFunc: (data: { error: string }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'bleNotify',
    listenerFunc: (data: { dataBase64: string }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'bleDisconnected',
    listenerFunc: (data: { status?: number; reason?: string }) => void
  ): Promise<PluginListenerHandle>;
}

// Minimal Web Bluetooth API typings (no external @types/web-bluetooth required)
interface WebBleCharacteristic {
  value?: DataView;
  writeValueWithResponse?: (value: BufferSource) => Promise<void>;
  writeValue: (value: BufferSource) => Promise<void>;
  startNotifications: () => Promise<WebBleCharacteristic>;
  addEventListener: (type: string, listener: (ev: Event) => void) => void;
  removeEventListener: (type: string, listener: (ev: Event) => void) => void;
}

interface WebBleService {
  getCharacteristic: (uuid: string) => Promise<WebBleCharacteristic>;
}

interface WebBleGattServer {
  connected: boolean;
  connect: () => Promise<WebBleGattServer>;
  disconnect: () => void;
  getPrimaryService: (uuid: string) => Promise<WebBleService>;
}

interface WebBleDevice {
  id: string;
  name?: string;
  gatt?: WebBleGattServer;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
}

interface WebBleNavigator {
  bluetooth?: {
    requestDevice: (options: {
      filters: { services: string[] }[];
      optionalServices?: string[];
    }) => Promise<WebBleDevice>;
  };
}

const BleAdminNative = registerPlugin<BleAdminNativePlugin>('BleAdmin');

export function detectBleTransport(): BleTransportKind {
  try {
    if (Capacitor.isNativePlatform()) {
      return 'native';
    }
  } catch {
    // Ignore
  }
  if (typeof navigator !== 'undefined' && Boolean((navigator as unknown as WebBleNavigator).bluetooth)) {
    return 'web';
  }
  return 'unsupported';
}

interface PendingResponse {
  msgId: number;
  resolve: (msg: BleAssembledMessage) => void;
  reject: (err: Error) => void;
  timer: number;
}

class BleAdminSessionManager {
  private state: BleConnectionState = {
    transport: detectBleTransport(),
    connected: false,
    authenticated: false,
    authenticatedUser: null,
    busy: false,
    deviceName: null,
    deviceAddress: null,
    mosqueName: null,
    mtu: 23,
    transferProgress: null,
    lastError: null,
  };

  private listeners = new Set<(state: BleConnectionState) => void>();
  private assembler = new BlePacketAssembler();
  private pending: PendingResponse | null = null;
  private rollingMsgId = 1;

  // Native listeners
  private nativeListenersBound = false;
  private nativeNotifyHandle: PluginListenerHandle | null = null;
  private nativeDisconnectHandle: PluginListenerHandle | null = null;

  // Web Bluetooth session objects
  private webDevice: WebBleDevice | null = null;
  private webRxChar: WebBleCharacteristic | null = null;
  private webTxChar: WebBleCharacteristic | null = null;
  private webNotifyHandler: ((ev: Event) => void) | null = null;
  private webDisconnectHandler: (() => void) | null = null;

  getState(): BleConnectionState {
    return this.state;
  }

  subscribe(listener: (state: BleConnectionState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(partial: Partial<BleConnectionState>): void {
    this.state = {
      ...this.state,
      transport: detectBleTransport(),
      ...partial,
    };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  private nextMsgId(): number {
    this.rollingMsgId = (this.rollingMsgId % 254) + 1;
    return this.rollingMsgId;
  }

  private handleIncomingChunk(bytes: Uint8Array): void {
    try {
      const res = this.assembler.feed(bytes);
      if (res.msgType === BLE_MSG.RES_CONFIG && res.totalChunks > 1) {
        const percent = Math.min(100, Math.round((res.receivedChunks / res.totalChunks) * 100));
        this.emit({
          transferProgress: {
            direction: 'pull',
            percent,
            label: `Menerima pengaturan dari STB (${percent}%)...`,
          },
        });
      }
      if (res.completed && this.pending) {
        const active = this.pending;
        if (active.msgId === res.completed.msgId || res.completed.msgId === 0) {
          window.clearTimeout(active.timer);
          this.pending = null;
          active.resolve(res.completed);
        }
      }
    } catch (err) {
      const error = err instanceof Error ? err : new Error('Paket BLE rusak.');
      if (this.pending) {
        const active = this.pending;
        window.clearTimeout(active.timer);
        this.pending = null;
        active.reject(error);
      }
    }
  }

  private handleUnexpectedDisconnect(): void {
    this.assembler.reset();
    if (this.pending) {
      window.clearTimeout(this.pending.timer);
      this.pending.reject(new Error('Koneksi Bluetooth BLE ke STB terputus.'));
      this.pending = null;
    }
    this.webRxChar = null;
    this.webTxChar = null;
    this.webDevice = null;
    this.emit({
      connected: false,
      authenticated: false,
      authenticatedUser: null,
      busy: false,
      deviceName: null,
      deviceAddress: null,
      mosqueName: null,
      mtu: 23,
      transferProgress: null,
    });
  }

  private async ensureNativeListeners(): Promise<void> {
    if (this.nativeListenersBound || detectBleTransport() !== 'native') return;
    this.nativeListenersBound = true;

    this.nativeNotifyHandle = await BleAdminNative.addListener('bleNotify', ({ dataBase64 }) => {
      if (!dataBase64) return;
      this.handleIncomingChunk(base64ToBytes(dataBase64));
    });
    this.nativeDisconnectHandle = await BleAdminNative.addListener('bleDisconnected', () => {
      this.handleUnexpectedDisconnect();
    });
  }

  // --- STB Server Controls (Native Android APK only) ---

  async requestPermissions(): Promise<boolean> {
    if (detectBleTransport() !== 'native') return true;
    const res = await BleAdminNative.requestBlePermissions();
    return Boolean(res?.granted);
  }

  async getServerStatus(): Promise<BleServerStatus | null> {
    if (detectBleTransport() !== 'native') return null;
    try {
      return await BleAdminNative.getServerStatus();
    } catch {
      return null;
    }
  }

  async restartServer(): Promise<BleServerStatus> {
    if (detectBleTransport() !== 'native') {
      throw new Error('Server BLE hanya berjalan di aplikasi Android APK pada STB.');
    }
    const granted = await this.requestPermissions();
    if (!granted) {
      throw new Error('Izin Bluetooth ditolak. Aktifkan izin Bluetooth di pengaturan Android STB.');
    }
    return BleAdminNative.restartServer();
  }

  async stopServer(): Promise<BleServerStatus | null> {
    if (detectBleTransport() !== 'native') return null;
    return BleAdminNative.stopServer();
  }

  async getNetworkInfo(): Promise<NetworkInfoResult | null> {
    if (detectBleTransport() !== 'native') return null;
    try {
      return await BleAdminNative.getNetworkInfo();
    } catch {
      return null;
    }
  }

  async openWifiSettings(): Promise<boolean> {
    if (detectBleTransport() !== 'native') return false;
    try {
      const res = await BleAdminNative.openWifiSettings();
      return Boolean(res?.opened);
    } catch {
      return false;
    }
  }

  async scanLanStbs(): Promise<{ devices: LanDiscoveredStb[]; localIps: string[] }> {
    if (detectBleTransport() !== 'native') {
      return { devices: [], localIps: [] };
    }
    return BleAdminNative.scanLanStbs();
  }

  // --- HP Admin Scanning (Native Android APK) ---

  async startNativeScan(
    onDevice: (device: BleDiscoveredDevice) => void,
    onError?: (msg: string) => void
  ): Promise<() => Promise<void>> {
    if (detectBleTransport() !== 'native') {
      throw new Error('Pemindaian native hanya tersedia di aplikasi Android APK.');
    }
    const granted = await this.requestPermissions();
    if (!granted) {
      throw new Error('Izin Bluetooth diperlukan untuk memindai perangkat JASMA-STB.');
    }

    const foundHandle = await BleAdminNative.addListener('bleDeviceFound', onDevice);
    const errHandle = await BleAdminNative.addListener('bleScanError', ({ error }) => {
      if (onError) onError(error);
    });

    try {
      await BleAdminNative.startScan();
    } catch (err) {
      await foundHandle.remove();
      await errHandle.remove();
      throw err;
    }

    return async () => {
      try {
        await BleAdminNative.stopScan();
      } catch {
        // Ignore
      }
      await foundHandle.remove();
      await errHandle.remove();
    };
  }

  async stopNativeScan(): Promise<void> {
    if (detectBleTransport() !== 'native') return;
    try {
      await BleAdminNative.stopScan();
    } catch {
      // Ignore
    }
  }

  // --- Connect & Authenticate ---

  async connectNative(
    address: string,
    fallbackName: string,
    auth: string | BleAuthCredentials
  ): Promise<{ mosqueName: string; user: AdminAccount | null }> {
    const creds: BleAuthCredentials =
      typeof auth === 'string' ? { password: auth.trim() } : { username: auth.username?.trim(), password: auth.password.trim() };
    if (!creds.username && !isValidBlePin(creds.password)) {
      throw new Error('Masukkan Username & Password/PIN (min. 4 karakter) yang valid.');
    }
    if (creds.password.length < 4) {
      throw new Error('Password / PIN minimal 4 karakter.');
    }
    if (detectBleTransport() !== 'native') {
      throw new Error('Koneksi native hanya tersedia di aplikasi Android APK.');
    }

    await this.ensureNativeListeners();
    this.emit({ busy: true, lastError: null, transferProgress: null });

    try {
      const res = await BleAdminNative.connect({ address });
      this.emit({
        connected: true,
        authenticated: false,
        authenticatedUser: null,
        deviceName: res.name || fallbackName || 'JASMA-STB',
        deviceAddress: res.address || address,
        mtu: res.mtu || 23,
      });

      const authInfo = await this.authenticateWithCredentials(creds);
      this.emit({
        authenticated: true,
        authenticatedUser: authInfo.user,
        busy: false,
        mosqueName: authInfo.mosqueName,
        lastError: null,
      });
      return authInfo;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal terhubung ke STB via Bluetooth BLE.';
      await this.disconnect();
      this.emit({ busy: false, lastError: message });
      throw new Error(message);
    }
  }

  async connectWebBluetooth(
    auth: string | BleAuthCredentials
  ): Promise<{ mosqueName: string; user: AdminAccount | null }> {
    const creds: BleAuthCredentials =
      typeof auth === 'string' ? { password: auth.trim() } : { username: auth.username?.trim(), password: auth.password.trim() };
    if (creds.password.length < 4) {
      throw new Error('Password / PIN minimal 4 karakter.');
    }
    const nav = navigator as unknown as WebBleNavigator;
    if (!nav.bluetooth) {
      throw new Error(
        'Browser ini tidak mendukung Web Bluetooth. Gunakan Chrome di Android (HTTPS/PWA) atau instal APK Jasma Admin.'
      );
    }

    this.emit({ busy: true, lastError: null, transferProgress: null });

    try {
      const device = await nav.bluetooth.requestDevice({
        filters: [{ services: [JASMA_BLE_SERVICE_UUID] }],
        optionalServices: [JASMA_BLE_SERVICE_UUID],
      });

      await this.disconnect();

      if (!device.gatt) {
        throw new Error('Perangkat Bluetooth tidak menyediakan server GATT.');
      }

      const server = await device.gatt.connect();
      const service = await server.getPrimaryService(JASMA_BLE_SERVICE_UUID);
      const rxChar = await service.getCharacteristic(JASMA_BLE_RX_CHAR_UUID);
      const txChar = await service.getCharacteristic(JASMA_BLE_TX_CHAR_UUID);

      const onNotify = (ev: Event) => {
        const target = ev.target as unknown as WebBleCharacteristic | null;
        const dv = target?.value;
        if (!dv) return;
        const bytes = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
        this.handleIncomingChunk(new Uint8Array(bytes));
      };

      const onDisconnect = () => {
        this.handleUnexpectedDisconnect();
      };

      await txChar.startNotifications();
      txChar.addEventListener('characteristicvaluechanged', onNotify);
      device.addEventListener('gattserverdisconnected', onDisconnect);

      this.webDevice = device;
      this.webRxChar = rxChar;
      this.webTxChar = txChar;
      this.webNotifyHandler = onNotify;
      this.webDisconnectHandler = onDisconnect;

      this.emit({
        connected: true,
        authenticated: false,
        authenticatedUser: null,
        deviceName: device.name || 'JASMA-STB',
        deviceAddress: device.id,
        mtu: 183,
      });

      const authInfo = await this.authenticateWithCredentials(creds);
      this.emit({
        authenticated: true,
        authenticatedUser: authInfo.user,
        busy: false,
        mosqueName: authInfo.mosqueName,
        lastError: null,
      });
      return authInfo;
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Gagal menghubungkan Web Bluetooth.';
      const friendly =
        rawMsg.toLowerCase().includes('cancelled') || rawMsg.toLowerCase().includes('canceled')
          ? 'Pemilihan perangkat Bluetooth dibatalkan.'
          : rawMsg;
      await this.disconnect();
      this.emit({ busy: false, lastError: friendly });
      throw new Error(friendly);
    }
  }

  async disconnect(): Promise<void> {
    this.assembler.reset();
    if (this.pending) {
      window.clearTimeout(this.pending.timer);
      this.pending.reject(new Error('Koneksi BLE diputus.'));
      this.pending = null;
    }

    if (detectBleTransport() === 'native') {
      try {
        await BleAdminNative.disconnect();
      } catch {
        // Ignore
      }
    }

    if (this.webTxChar && this.webNotifyHandler) {
      try {
        this.webTxChar.removeEventListener('characteristicvaluechanged', this.webNotifyHandler);
      } catch {
        // Ignore
      }
    }
    if (this.webDevice && this.webDisconnectHandler) {
      try {
        this.webDevice.removeEventListener('gattserverdisconnected', this.webDisconnectHandler);
      } catch {
        // Ignore
      }
    }
    if (this.webDevice?.gatt?.connected) {
      try {
        this.webDevice.gatt.disconnect();
      } catch {
        // Ignore
      }
    }

    this.webDevice = null;
    this.webRxChar = null;
    this.webTxChar = null;
    this.webNotifyHandler = null;
    this.webDisconnectHandler = null;

    this.emit({
      connected: false,
      authenticated: false,
      authenticatedUser: null,
      busy: false,
      deviceName: null,
      deviceAddress: null,
      mosqueName: null,
      mtu: 23,
      transferProgress: null,
    });
  }

  private async writeSingleChunk(chunk: Uint8Array): Promise<void> {
    if (detectBleTransport() === 'native') {
      await BleAdminNative.writeChunk({ dataBase64: bytesToBase64(chunk) });
      return;
    }
    if (!this.webRxChar) {
      throw new Error('Koneksi Web Bluetooth tidak aktif.');
    }
    const bufferCopy = chunk.slice().buffer;
    if (typeof this.webRxChar.writeValueWithResponse === 'function') {
      await this.webRxChar.writeValueWithResponse(bufferCopy);
    } else {
      await this.webRxChar.writeValue(bufferCopy);
    }
  }

  private async sendRequest(
    msgType: number,
    payload: Uint8Array,
    timeoutMs: number,
    onProgress?: (percent: number) => void
  ): Promise<BleAssembledMessage> {
    if (!this.state.connected) {
      throw new Error('Belum terhubung ke STB via Bluetooth BLE.');
    }
    if (this.pending) {
      throw new Error('Transfer BLE lain sedang berlangsung. Tunggu sebentar.');
    }

    const msgId = this.nextMsgId();
    const packetSize = usableBlePacketSizeForMtu(this.state.mtu);
    const chunks = encodeBleChunks(msgType, msgId, payload, packetSize);

    const responsePromise = new Promise<BleAssembledMessage>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        if (this.pending?.msgId === msgId) {
          this.pending = null;
          this.assembler.reset();
          reject(new Error('Waktu tunggu respons Bluetooth BLE dari STB habis (timeout).'));
        }
      }, timeoutMs);

      this.pending = { msgId, resolve, reject, timer };
    });

    try {
      for (let i = 0; i < chunks.length; i++) {
        await this.writeSingleChunk(chunks[i]);
        if (onProgress) {
          onProgress(Math.round(((i + 1) / chunks.length) * 100));
        }
      }
      return await responsePromise;
    } catch (err) {
      const currentPending = this.pending as PendingResponse | null;
      if (currentPending && currentPending.msgId === msgId) {
        window.clearTimeout(currentPending.timer);
        this.pending = null;
      }
      throw err;
    }
  }

  private async authenticateWithCredentials(
    creds: BleAuthCredentials
  ): Promise<{ mosqueName: string; user: AdminAccount | null }> {
    const payloadStr = creds.username
      ? JSON.stringify({ username: creds.username.trim(), password: creds.password.trim() })
      : creds.password.trim();
    const res = await this.sendRequest(BLE_MSG.REQ_AUTH, utf8ToBytes(payloadStr), 10_000);
    if (res.msgType === BLE_MSG.RES_AUTH_OK) {
      let mosqueName = this.state.deviceName || 'JASMA-STB';
      let user: AdminAccount | null = null;
      try {
        const parsed = JSON.parse(bytesToUtf8(res.payload)) as {
          mosqueName?: string;
          user?: unknown;
        };
        if (parsed.mosqueName) mosqueName = parsed.mosqueName;
        if (parsed.user) user = normalizeAccount(parsed.user);
      } catch {
        // Ignore
      }
      return { mosqueName, user };
    }
    const errText = bytesToUtf8(res.payload) || 'Username atau Password/PIN ditolak oleh STB.';
    throw new Error(errText);
  }

  async listAccountsViaBle(): Promise<AdminAccount[]> {
    if (!this.state.connected || !this.state.authenticated) {
      throw new Error('Belum terhubung ke STB via Bluetooth BLE.');
    }
    const res = await this.sendRequest(BLE_MSG.REQ_ACCOUNTS_LIST, new Uint8Array(0), 15_000);
    if (res.msgType === BLE_MSG.RES_ERROR) {
      throw new Error(bytesToUtf8(res.payload) || 'Gagal mengambil daftar akun via BLE.');
    }
    if (res.msgType !== BLE_MSG.RES_ACCOUNTS) {
      throw new Error('Respons daftar akun BLE tidak valid.');
    }
    const parsed = JSON.parse(bytesToUtf8(res.payload)) as { accounts?: unknown[] };
    return Array.isArray(parsed.accounts)
      ? parsed.accounts.map(normalizeAccount).filter((a): a is AdminAccount => a !== null)
      : [];
  }

  async mutateAccountsViaBle(payload: AccountMutationPayload): Promise<AdminAccount[]> {
    if (!this.state.connected || !this.state.authenticated) {
      throw new Error('Belum terhubung ke STB via Bluetooth BLE.');
    }
    const res = await this.sendRequest(
      BLE_MSG.REQ_ACCOUNTS_MUTATE,
      utf8ToBytes(JSON.stringify(payload)),
      20_000
    );
    if (res.msgType === BLE_MSG.RES_ERROR) {
      throw new Error(bytesToUtf8(res.payload) || 'Gagal menyimpan perubahan akun via BLE.');
    }
    if (res.msgType !== BLE_MSG.RES_ACCOUNTS) {
      throw new Error('Respons pembaruan akun BLE tidak valid.');
    }
    const parsed = JSON.parse(bytesToUtf8(res.payload)) as { accounts?: unknown[] };
    return Array.isArray(parsed.accounts)
      ? parsed.accounts.map(normalizeAccount).filter((a): a is AdminAccount => a !== null)
      : [];
  }

  async pullConfigFromStb(): Promise<JwsConfig> {
    if (!this.state.connected || !this.state.authenticated) {
      throw new Error('Hubungkan dan verifikasi PIN STB terlebih dahulu.');
    }

    this.emit({
      busy: true,
      lastError: null,
      transferProgress: {
        direction: 'pull',
        percent: 5,
        label: 'Mengambil pengaturan dari STB via BLE...',
      },
    });

    try {
      const res = await this.sendRequest(BLE_MSG.REQ_GET_CONFIG, new Uint8Array(0), 45_000);
      if (res.msgType === BLE_MSG.RES_ERROR) {
        throw new Error(bytesToUtf8(res.payload) || 'STB menolak permintaan ambil pengaturan.');
      }
      if (res.msgType !== BLE_MSG.RES_CONFIG) {
        throw new Error('Respons konfigurasi BLE tidak dikenali.');
      }

      const jsonText = bytesToUtf8(res.payload).trim();
      const parsed = jsonText ? JSON.parse(jsonText) : {};
      const normalized = normalizeConfig(parsed);
      saveConfigToStorage(normalized, { broadcast: false });

      this.emit({ busy: false, transferProgress: null, lastError: null });
      return normalized;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengambil pengaturan via BLE.';
      this.emit({ busy: false, transferProgress: null, lastError: msg });
      throw new Error(msg);
    }
  }

  async pushConfigToStb(config: JwsConfig): Promise<void> {
    if (!this.state.connected || !this.state.authenticated) {
      throw new Error('Belum terhubung ke STB via Bluetooth BLE.');
    }

    const payloadBytes = utf8ToBytes(JSON.stringify(config));
    this.emit({
      busy: true,
      lastError: null,
      transferProgress: {
        direction: 'push',
        percent: 0,
        label: `Mengirim pengaturan (${Math.max(1, Math.ceil(payloadBytes.length / 1024))} KB) via BLE...`,
      },
    });

    try {
      const res = await this.sendRequest(
        BLE_MSG.REQ_SET_CONFIG,
        payloadBytes,
        60_000,
        (percent) => {
          this.emit({
            transferProgress: {
              direction: 'push',
              percent,
              label:
                percent >= 100
                  ? 'Menunggu konfirmasi simpan dari STB...'
                  : `Mengirim ke STB via BLE (${percent}%)...`,
            },
          });
        }
      );

      if (res.msgType === BLE_MSG.RES_ERROR) {
        throw new Error(bytesToUtf8(res.payload) || 'STB menolak pengaturan yang dikirim.');
      }
      if (res.msgType !== BLE_MSG.RES_SET_OK) {
        throw new Error('Respons konfirmasi simpan BLE tidak valid.');
      }

      this.emit({ busy: false, transferProgress: null, lastError: null });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengirim pengaturan ke STB via BLE.';
      this.emit({ busy: false, transferProgress: null, lastError: msg });
      throw new Error(msg);
    }
  }

  // Cleanup unused handles if ever needed
  async dispose(): Promise<void> {
    await this.disconnect();
    if (this.nativeNotifyHandle) {
      await this.nativeNotifyHandle.remove();
      this.nativeNotifyHandle = null;
    }
    if (this.nativeDisconnectHandle) {
      await this.nativeDisconnectHandle.remove();
      this.nativeDisconnectHandle = null;
    }
    this.nativeListenersBound = false;
  }
}

export const bleAdminSession = new BleAdminSessionManager();
