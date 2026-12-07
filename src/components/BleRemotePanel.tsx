import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bluetooth,
  BluetoothConnected,
  BluetoothOff,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Lock,
  Network,
  Radio,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Smartphone,
  Tv,
  Unplug,
  Wifi,
} from 'lucide-react';
import { JwsConfig } from '../types/jws';
import {
  AdminConnectionChannel,
  BleConnectionState,
  BleDiscoveredDevice,
  BleServerStatus,
  LanDiscoveredStb,
  NetworkInfoResult,
  bleAdminSession,
} from '../utils/bleAdmin';
import {
  BLE_MAX_PAYLOAD_BYTES,
  isValidBlePin,
  sanitizeBleDeviceName,
  sanitizeBlePin,
  utf8ToBytes,
} from '../utils/bleProtocol';
import {
  fetchSettingsWithStatus,
  loadSavedAdminPin,
  loadSavedAdminSession,
  normalizeStbWifiHost,
  postSettingsToApi,
  saveAdminPin,
  saveStbWifiHost,
  verifyWifiAdminPin,
} from '../utils/configStorage';
import { StbSyncState } from './AdminLoginScreen';
import { DEFAULT_CONFIG } from '../data/defaultConfig';

interface BleRemotePanelProps {
  config: JwsConfig;
  bleState: BleConnectionState;
  adminOnlyApp?: boolean;
  activeChannel: AdminConnectionChannel;
  onActiveChannelChange: (channel: AdminConnectionChannel) => void;
  wifiHost?: string;
  onWifiHostChange?: (host: string) => void;
  onPatchConfig: (partial: Partial<JwsConfig>) => void;
  onApplyPulledConfig: (nextConfig: JwsConfig, syncState?: StbSyncState) => void;
  onSyncFailed?: (error: string) => void;
  onNotice: (message: string) => void;
}

export const BleRemotePanel: React.FC<BleRemotePanelProps> = ({
  config,
  bleState,
  adminOnlyApp = false,
  activeChannel,
  onActiveChannelChange,
  wifiHost = '',
  onWifiHostChange,
  onPatchConfig,
  onApplyPulledConfig,
  onSyncFailed,
  onNotice,
}) => {
  // Shared Admin PIN for both Bluetooth BLE & Wi-Fi / LAN / Wi-Fi Direct
  const [connectPin, setConnectPin] = useState<string>(() => loadSavedAdminPin());
  const [showConnectPin, setShowConnectPin] = useState(false);
  const [showServerPin, setShowServerPin] = useState(false);
  const [scanningBle, setScanningBle] = useState(false);
  const [bleDevices, setBleDevices] = useState<BleDiscoveredDevice[]>([]);
  const [bleError, setBleError] = useState<string>('');
  const [connectingBleAddr, setConnectingBleAddr] = useState<string | null>(null);

  // Wi-Fi / LAN / Wi-Fi Direct client state
  const [wifiInput, setWifiInput] = useState<string>(wifiHost);
  const [wifiBusy, setWifiBusy] = useState(false);
  const [scanningLan, setScanningLan] = useState(false);
  const [lanDevices, setLanDevices] = useState<LanDiscoveredStb[]>([]);
  const [lanLocalIps, setLanLocalIps] = useState<string[]>([]);
  const [wifiStatus, setWifiStatus] = useState<{ ok: boolean; text: string } | null>(null);

  // STB server status & IP addresses
  const [serverStatus, setServerStatus] = useState<BleServerStatus | null>(null);
  const [stbNetworkInfo, setStbNetworkInfo] = useState<NetworkInfoResult | null>(null);
  const [loadingServerStatus, setLoadingServerStatus] = useState(false);

  const stopScanRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    setWifiInput(wifiHost);
  }, [wifiHost]);

  const payloadSizeBytes = useMemo(() => {
    try {
      return utf8ToBytes(JSON.stringify(config)).length;
    } catch {
      return 0;
    }
  }, [config]);

  const payloadSizeKb = Math.max(1, Math.ceil(payloadSizeBytes / 1024));
  const payloadTooLargeForBle = payloadSizeBytes > BLE_MAX_PAYLOAD_BYTES;
  const payloadLargeWarning = payloadSizeBytes > 200 * 1024 && !payloadTooLargeForBle;

  const refreshServerStatus = async () => {
    if (bleState.transport !== 'native') return;
    setLoadingServerStatus(true);
    try {
      const [status, netInfo] = await Promise.all([
        adminOnlyApp ? Promise.resolve(null) : bleAdminSession.getServerStatus(),
        bleAdminSession.getNetworkInfo(),
      ]);
      if (status) setServerStatus(status);
      if (netInfo) {
        setStbNetworkInfo(netInfo);
        setLanLocalIps(netInfo.ips || []);
      }
    } finally {
      setLoadingServerStatus(false);
    }
  };

  useEffect(() => {
    refreshServerStatus();
    return () => {
      if (stopScanRef.current) {
        stopScanRef.current().catch(() => {});
        stopScanRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bleState.transport, adminOnlyApp]);

  // --- BLE Actions ---

  const handleStartNativeBleScan = async () => {
    setBleError('');
    setBleDevices([]);
    try {
      const stopFn = await bleAdminSession.startNativeScan(
        (dev) => {
          setBleDevices((prev) => {
            const idx = prev.findIndex((d) => d.address === dev.address);
            if (idx >= 0) {
              const next = [...prev];
              next[idx] = dev;
              return next;
            }
            return [...prev, dev].sort((a, b) => b.rssi - a.rssi);
          });
        },
        (err) => {
          setBleError(err);
          setScanningBle(false);
        }
      );
      stopScanRef.current = stopFn;
      setScanningBle(true);
      window.setTimeout(() => setScanningBle(false), 15_200);
    } catch (err) {
      setScanningBle(false);
      setBleError(err instanceof Error ? err.message : 'Gagal memulai pemindaian BLE.');
    }
  };

  const handleStopNativeBleScan = async () => {
    if (stopScanRef.current) {
      await stopScanRef.current();
      stopScanRef.current = null;
    } else {
      await bleAdminSession.stopNativeScan();
    }
    setScanningBle(false);
  };

  const handleConnectNativeBle = async (device: BleDiscoveredDevice) => {
    if (!isValidBlePin(connectPin)) {
      setBleError('Masukkan PIN Admin STB (4–6 digit angka) terlebih dahulu.');
      return;
    }
    setBleError('');
    setConnectingBleAddr(device.address);
    await handleStopNativeBleScan();
    try {
      const auth = await bleAdminSession.connectNative(device.address, device.name, connectPin);
      saveAdminPin(connectPin);
      onActiveChannelChange('ble');
      onNotice(
        `Terhubung via Bluetooth BLE ke "${device.name}" (${auth.mosqueName}). Mengambil pengaturan STB...`
      );
      try {
        const pulled = await bleAdminSession.pullConfigFromStb();
        onApplyPulledConfig(pulled, 'synced');
        onNotice(
          `Terhubung via BLE ke "${device.name}" & pengaturan STB berhasil disinkronkan ke HP. Klik Simpan jika ingin mengirim perubahan ke STB.`
        );
      } catch (pullErr) {
        const errMsg = pullErr instanceof Error ? pullErr.message : 'kesalahan BLE';
        onSyncFailed?.(errMsg);
        onNotice(
          `Terhubung ke "${device.name}", namun gagal menarik pengaturan awal: ${errMsg}.`
        );
      }
    } catch (err) {
      setBleError(err instanceof Error ? err.message : 'Gagal terhubung via BLE.');
    } finally {
      setConnectingBleAddr(null);
    }
  };

  const handleConnectWebBluetooth = async () => {
    if (!isValidBlePin(connectPin)) {
      setBleError('Masukkan PIN Admin STB (4–6 digit angka) terlebih dahulu.');
      return;
    }
    setBleError('');
    try {
      const auth = await bleAdminSession.connectWebBluetooth(connectPin);
      saveAdminPin(connectPin);
      onActiveChannelChange('ble');
      onNotice(`Terhubung via Web Bluetooth ke "${auth.mosqueName}". Mengambil pengaturan STB...`);
      try {
        const pulled = await bleAdminSession.pullConfigFromStb();
        onApplyPulledConfig(pulled, 'synced');
        onNotice(
          `Terhubung via Web Bluetooth (${auth.mosqueName}) & pengaturan STB berhasil disinkronkan ke HP.`
        );
      } catch (pullErr) {
        const errMsg = pullErr instanceof Error ? pullErr.message : 'kesalahan BLE';
        onSyncFailed?.(errMsg);
        onNotice(
          `Terhubung via Web Bluetooth, namun gagal menarik pengaturan awal: ${errMsg}.`
        );
      }
    } catch (err) {
      setBleError(err instanceof Error ? err.message : 'Gagal menghubungkan Web Bluetooth.');
    }
  };

  const handlePullFromBle = async () => {
    setBleError('');
    try {
      const pulled = await bleAdminSession.pullConfigFromStb();
      onApplyPulledConfig(pulled);
      onNotice('Pengaturan terbaru dari STB berhasil ditarik via Bluetooth BLE.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menarik pengaturan dari STB.';
      setBleError(msg);
      onNotice(msg);
    }
  };

  const handlePushNowToBle = async () => {
    setBleError('');
    try {
      await bleAdminSession.pushConfigToStb(config);
      onNotice('Seluruh pengaturan saat ini berhasil dikirim ke STB via Bluetooth BLE!');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengirim pengaturan via BLE.';
      setBleError(msg);
      onNotice(msg);
    }
  };

  const handleDisconnectBle = async () => {
    await bleAdminSession.disconnect();
    if (wifiHost) {
      onActiveChannelChange('wifi');
    }
    onNotice('Koneksi Bluetooth BLE ke STB diputus.');
  };

  // --- Wi-Fi / LAN / Wi-Fi Direct Actions ---

  const handleScanLanStbs = async () => {
    setScanningLan(true);
    setWifiStatus(null);
    setLanDevices([]);
    try {
      const res = await bleAdminSession.scanLanStbs();
      setLanDevices(res.devices || []);
      setLanLocalIps(res.localIps || []);
      if (!res.devices || res.devices.length === 0) {
        setWifiStatus({
          ok: false,
          text:
            res.localIps && res.localIps.length > 0
              ? `Tidak ditemukan STB otomatis di jaringan (${res.localIps.join(', ')}). Pastikan aplikasi Jasma aktif di STB & satu jaringan Wi-Fi/Wi-Fi Direct, atau ketik IP STB secara manual.`
              : 'HP belum terhubung ke jaringan Wi-Fi / Hotspot / Wi-Fi Direct. Sambungkan Wi-Fi terlebih dahulu atau gunakan mode Bluetooth BLE.',
        });
      }
    } catch (err) {
      setWifiStatus({
        ok: false,
        text: err instanceof Error ? err.message : 'Gagal memindai jaringan Wi-Fi.',
      });
    } finally {
      setScanningLan(false);
    }
  };

  const handlePullWifiStb = async (rawTarget?: string) => {
    const normalized = normalizeStbWifiHost(rawTarget !== undefined ? rawTarget : wifiHost || wifiInput);
    if (!normalized) {
      setWifiStatus({ ok: false, text: 'Alamat IP STB belum diatur.' });
      return;
    }
    setWifiBusy(true);
    setWifiStatus(null);
    try {
      const res = await fetchSettingsWithStatus(
        15000,
        normalized,
        isValidBlePin(connectPin) ? connectPin : undefined
      );
      if (res.config) {
        onApplyPulledConfig(res.config, 'synced');
        const msg = `Pengaturan terbaru dari STB (${normalized.replace(/^https?:\/\//, '')}) berhasil disinkronkan ke HP.`;
        setWifiStatus({ ok: true, text: msg });
        onNotice(msg);
      } else if (res.ok && res.empty) {
        onApplyPulledConfig(DEFAULT_CONFIG, 'stb-empty');
        const msg = `STB (${normalized.replace(/^https?:\/\//, '')}) masih memakai pengaturan default (belum pernah diubah).`;
        setWifiStatus({ ok: true, text: msg });
        onNotice(msg);
      } else {
        const errMsg = res.error || 'Gagal menarik pengaturan dari STB via Wi-Fi.';
        onSyncFailed?.(errMsg);
        setWifiStatus({ ok: false, text: errMsg });
        onNotice(errMsg);
      }
    } finally {
      setWifiBusy(false);
    }
  };

  const handleConnectWifiStb = async (rawTarget?: string) => {
    const targetInput = rawTarget !== undefined ? rawTarget : wifiInput;
    const normalized = normalizeStbWifiHost(targetInput);
    if (!normalized) {
      setWifiStatus({
        ok: false,
        text: 'Masukkan alamat IP STB yang valid (contoh: 192.168.1.25 atau 192.168.49.1:18573).',
      });
      return;
    }
    const existingSession = loadSavedAdminSession();
    const canTryExistingToken =
      Boolean(existingSession?.token) &&
      normalizeStbWifiHost(existingSession?.wifiHost || '') === normalized;

    if (!isValidBlePin(connectPin) && !canTryExistingToken) {
      setWifiStatus({
        ok: false,
        text: 'Masukkan PIN Keamanan Admin STB (4–6 digit angka, default 1234) terlebih dahulu, atau gunakan tombol Keluar untuk login ulang dengan Username & Password.',
      });
      return;
    }
    setWifiBusy(true);
    setWifiStatus(null);
    try {
      let mosqueLabel = normalized;
      let directConfig: JwsConfig | null = null;
      let freshToken: string | undefined = existingSession?.token;

      if (isValidBlePin(connectPin)) {
        // Verifikasi PIN Admin ke STB terlebih dahulu (POST /api/auth)
        const authRes = await verifyWifiAdminPin(connectPin, normalized, 12000);
        if (!authRes.ok) {
          setWifiStatus({
            ok: false,
            text: authRes.error || 'Autentikasi PIN Admin Wi-Fi ditolak oleh STB.',
          });
          return;
        }
        saveAdminPin(connectPin);
        mosqueLabel = authRes.mosqueName || normalized;
        directConfig = authRes.config || null;
        if (authRes.token) {
          freshToken = authRes.token;
        }
      }

      const saved = saveStbWifiHost(normalized);
      onWifiHostChange?.(saved);
      setWifiInput(saved);
      onActiveChannelChange('wifi');

      if (directConfig) {
        onApplyPulledConfig(directConfig, 'synced');
        const msg = `Terhubung ke "${mosqueLabel}" via Wi-Fi & pengaturan STB berhasil disinkronkan ke HP. Klik Simpan jika ingin mengirim perubahan ke STB.`;
        setWifiStatus({ ok: true, text: msg });
        onNotice(msg);
        return;
      }

      const pulled = await fetchSettingsWithStatus(
        15000,
        saved,
        isValidBlePin(connectPin) ? connectPin : undefined,
        freshToken
      );
      if (pulled.config) {
        onApplyPulledConfig(pulled.config, 'synced');
        const msg = `Terhubung ke "${mosqueLabel}" via Wi-Fi & pengaturan STB berhasil disinkronkan ke HP. Klik Simpan jika ingin mengirim perubahan ke STB.`;
        setWifiStatus({ ok: true, text: msg });
        onNotice(msg);
      } else if (pulled.ok && pulled.empty) {
        onApplyPulledConfig(DEFAULT_CONFIG, 'stb-empty');
        const msg = `Terhubung ke "${mosqueLabel}" (STB masih menggunakan pengaturan awal).`;
        setWifiStatus({ ok: true, text: msg });
        onNotice(msg);
      } else {
        const errMsg = pulled.error || `Gagal menarik pengaturan terkini dari ${saved}.`;
        onSyncFailed?.(errMsg);
        setWifiStatus({ ok: false, text: errMsg });
        onNotice(errMsg);
      }
    } finally {
      setWifiBusy(false);
    }
  };

  const handlePushWifiStb = async () => {
    const normalized = normalizeStbWifiHost(wifiInput || wifiHost);
    if (!normalized) {
      setWifiStatus({ ok: false, text: 'Masukkan alamat IP STB terlebih dahulu.' });
      return;
    }
    const existingSession = loadSavedAdminSession();
    const hasAuth = isValidBlePin(connectPin) || Boolean(existingSession?.token);
    if (!hasAuth) {
      setWifiStatus({
        ok: false,
        text: 'Masukkan PIN Keamanan Admin STB (4–6 digit angka) atau login akun terlebih dahulu.',
      });
      return;
    }
    setWifiBusy(true);
    setWifiStatus(null);
    try {
      const saved = saveStbWifiHost(normalized);
      if (isValidBlePin(connectPin)) {
        saveAdminPin(connectPin);
      }
      onWifiHostChange?.(saved);
      onActiveChannelChange('wifi');
      const res = await postSettingsToApi(
        config,
        15000,
        saved,
        isValidBlePin(connectPin) ? connectPin : undefined
      );
      if (res.ok) {
        if (isValidBlePin(config.bleAdminPin)) {
          saveAdminPin(config.bleAdminPin);
          setConnectPin(config.bleAdminPin);
        }
        const msg = `Pengaturan berhasil dikirim ke STB via Wi-Fi (${saved}).`;
        setWifiStatus({ ok: true, text: msg });
        onNotice(msg);
      } else if (res.unauthorized) {
        setWifiStatus({
          ok: false,
          text: res.error || 'Sesi/PIN Admin ditolak oleh STB. Periksa kembali autentikasi Anda lalu coba lagi.',
        });
      } else {
        setWifiStatus({
          ok: false,
          text: `Gagal mengirim ke ${saved}. Pastikan HP & STB berada di segmen jaringan Wi-Fi / Wi-Fi Direct yang sama.`,
        });
      }
    } finally {
      setWifiBusy(false);
    }
  };

  const handleClearWifiHost = () => {
    saveStbWifiHost('');
    onWifiHostChange?.('');
    setWifiInput('');
    setWifiStatus(null);
    if (bleState.connected && bleState.authenticated) {
      onActiveChannelChange('ble');
    }
    onNotice('Koneksi IP Wi-Fi STB diputus.');
  };

  const handleOpenWifiSettings = async () => {
    const opened = await bleAdminSession.openWifiSettings();
    if (!opened) {
      onNotice('Buka menu Pengaturan → Wi-Fi / Wi-Fi Direct di Android Anda secara manual.');
    }
  };

  // --- STB Server Actions ---

  const handleRestartServer = async () => {
    setLoadingServerStatus(true);
    try {
      const status = await bleAdminSession.restartServer();
      setServerStatus(status);
      const netInfo = await bleAdminSession.getNetworkInfo();
      if (netInfo) setStbNetworkInfo(netInfo);
      onNotice(
        status.advertising
          ? `Server BLE STB aktif (${status.deviceName}) dan siap dihubungkan dari HP Admin.`
          : status.lastError || 'Status server BLE diperbarui.'
      );
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Gagal memulai ulang server BLE.');
    } finally {
      setLoadingServerStatus(false);
    }
  };

  const handleRequestPermissions = async () => {
    setLoadingServerStatus(true);
    try {
      const granted = await bleAdminSession.requestPermissions();
      const status = await bleAdminSession.getServerStatus();
      setServerStatus(status);
      onNotice(
        granted
          ? 'Izin Bluetooth berhasil diberikan.'
          : 'Izin Bluetooth belum diizinkan. Aktifkan lewat Pengaturan Aplikasi Android.'
      );
    } finally {
      setLoadingServerStatus(false);
    }
  };

  const bleReady = bleState.connected && bleState.authenticated;
  const wifiReady = Boolean(wifiHost);

  return (
    <section className="space-y-6 max-w-2xl">
      {/* PEMILIH METODE KONEKSI UTAMA (BLUETOOTH BLE vs WI-FI / LAN / WI-FI DIRECT) */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-amber-300">
            Pilih Jalur Koneksi ke STB Jam Sholat
          </h3>
          <span className="text-[11px] text-stone-400">
            Jalur aktif saat Simpan:{' '}
            <strong className={activeChannel === 'ble' ? 'text-sky-300' : 'text-emerald-300'}>
              {activeChannel === 'ble' ? 'Bluetooth BLE' : 'Wi-Fi / IP Jaringan'}
            </strong>
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onActiveChannelChange('ble')}
            className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
              activeChannel === 'ble'
                ? 'bg-sky-950/70 border-sky-400/80 ring-1 ring-sky-400/50'
                : 'bg-[#07110E] border-emerald-900/60 hover:border-sky-700/60'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Bluetooth className="w-4 h-4 text-sky-400 shrink-0" />
                <span>Bluetooth BLE</span>
              </div>
              {bleReady && (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-sky-500/25 text-sky-200 border border-sky-400/50">
                  Terhubung
                </span>
              )}
            </div>
            <p className="text-xs text-stone-400 mt-1 leading-relaxed">
              Tanpa Wi-Fi &amp; tanpa router. Cocok untuk pengaturan cepat langsung di dekat TV/STB.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onActiveChannelChange('wifi')}
            className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
              activeChannel === 'wifi'
                ? 'bg-emerald-950/70 border-emerald-400/80 ring-1 ring-emerald-400/50'
                : 'bg-[#07110E] border-emerald-900/60 hover:border-emerald-700/60'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Wifi className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Wi-Fi / LAN / Wi-Fi Direct</span>
              </div>
              {wifiReady && (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/25 text-emerald-200 border border-emerald-400/50">
                  IP Tersimpan
                </span>
              )}
            </div>
            <p className="text-xs text-stone-400 mt-1 leading-relaxed">
              Satu segmen Wi-Fi, Hotspot HP, atau Wi-Fi Direct. Cepat untuk kirim gambar/audio &amp; update ZIP.
            </p>
          </button>
        </div>
      </div>

      {/* PANEL 1: MODE BLUETOOTH BLE */}
      {activeChannel === 'ble' && (
        <div className="p-4 sm:p-5 rounded-xl bg-[#07110E] border border-sky-800/60 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-sky-400" />
              <h3 className="text-sm font-semibold text-white">
                Hubungkan ke STB via Bluetooth BLE
              </h3>
            </div>
            <span
              className={`text-[11px] font-medium px-2.5 py-0.5 rounded-full border ${
                bleState.transport === 'native'
                  ? 'bg-emerald-950/80 text-emerald-300 border-emerald-700/60'
                  : bleState.transport === 'web'
                    ? 'bg-sky-950/80 text-sky-300 border-sky-700/60'
                    : 'bg-stone-900 text-stone-400 border-stone-700'
              }`}
            >
              {bleState.transport === 'native'
                ? 'APK Native BLE (Offline)'
                : bleState.transport === 'web'
                  ? 'Web Bluetooth Chrome'
                  : 'Browser Non-BLE'}
            </span>
          </div>

          {bleReady ? (
            <div className="space-y-3">
              <div className="p-3.5 rounded-xl bg-sky-950/50 border border-sky-500/50 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="p-2 rounded-lg bg-sky-500/20 text-sky-300 shrink-0">
                    <BluetoothConnected className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">
                      Terhubung: {bleState.deviceName || 'JASMA-STB'}
                    </p>
                    <p className="text-xs text-sky-200/80 truncate">
                      {bleState.mosqueName ? `${bleState.mosqueName} · ` : ''}
                      MTU {bleState.mtu} byte · Simpan Otomatis BLE Aktif
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleDisconnectBle}
                  disabled={bleState.busy}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-950/70 hover:bg-rose-900/80 border border-rose-700/60 text-xs font-medium text-rose-200 disabled:opacity-50 cursor-pointer"
                >
                  <Unplug className="w-3.5 h-3.5" />
                  Putuskan
                </button>
              </div>

              {bleState.transferProgress && (
                <div className="p-3 rounded-lg bg-[#0B1714] border border-sky-800/60 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-sky-200">
                    <span>{bleState.transferProgress.label}</span>
                    <span className="tabular-clock font-semibold">
                      {bleState.transferProgress.percent}%
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-stone-900 overflow-hidden">
                    <div
                      className="h-full bg-sky-400 transition-all duration-150"
                      style={{ width: `${bleState.transferProgress.percent}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={handlePullFromBle}
                  disabled={bleState.busy}
                  className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#0B1714] hover:bg-white/10 border border-emerald-800/70 text-xs font-medium text-stone-100 disabled:opacity-50 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-400" />
                  Tarik Pengaturan dari STB
                </button>
                <button
                  type="button"
                  onClick={handlePushNowToBle}
                  disabled={bleState.busy || payloadTooLargeForBle}
                  className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-sky-700 hover:bg-sky-600 text-xs font-medium text-white disabled:opacity-50 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  Kirim Sekarang via BLE ({payloadSizeKb} KB)
                </button>
              </div>

              {payloadTooLargeForBle && (
                <div className="p-3 rounded-lg bg-rose-950/60 border border-rose-700/60 flex items-start gap-2 text-xs text-rose-200">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                  <span>
                    Ukuran konfigurasi saat ini <strong>{payloadSizeKb} KB</strong> melebihi batas
                    transfer BLE (512 KB). Pindahkan ke mode <strong>Wi-Fi / LAN / Wi-Fi Direct</strong>{' '}
                    di atas untuk mengirim data berukuran besar.
                  </span>
                </div>
              )}

              {payloadLargeWarning && (
                <div className="p-3 rounded-lg bg-amber-950/40 border border-amber-700/50 flex items-start gap-2 text-xs text-amber-200">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                  <span>
                    Ukuran konfigurasi cukup besar ({payloadSizeKb} KB). Transfer BLE butuh beberapa
                    detik — untuk lebih cepat, Anda juga bisa memakai mode Wi-Fi / Wi-Fi Direct.
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <label className="block space-y-1.5">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-stone-300">
                    <Lock className="w-3.5 h-3.5 text-amber-300" />
                    PIN Admin STB (4–6 digit)
                  </span>
                  <div className="relative">
                    <input
                      type={showConnectPin ? 'text' : 'password'}
                      inputMode="numeric"
                      maxLength={6}
                      value={connectPin}
                      onChange={(e) => setConnectPin(sanitizeBlePin(e.target.value))}
                      placeholder="1234"
                      className="w-full px-3 py-2 pr-9 rounded-lg bg-[#0B1714] border border-emerald-900/70 text-sm text-white tabular-clock tracking-widest focus:outline-none focus:border-sky-400"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConnectPin((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-200 cursor-pointer"
                      aria-label={showConnectPin ? 'Sembunyikan PIN' : 'Tampilkan PIN'}
                    >
                      {showConnectPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </label>

                {bleState.transport === 'native' && (
                  <div className="flex gap-2">
                    {!scanningBle ? (
                      <button
                        type="button"
                        onClick={handleStartNativeBleScan}
                        disabled={bleState.busy}
                        className="flex-1 flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-600 disabled:opacity-50 text-xs sm:text-sm font-medium text-white cursor-pointer"
                      >
                        <Search className="w-4 h-4" />
                        Scan STB Bluetooth
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleStopNativeBleScan}
                        className="flex-1 flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-amber-700 hover:bg-amber-600 text-xs sm:text-sm font-medium text-white cursor-pointer"
                      >
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        Memindai... (Stop)
                      </button>
                    )}
                  </div>
                )}

                {bleState.transport === 'web' && (
                  <button
                    type="button"
                    onClick={handleConnectWebBluetooth}
                    disabled={bleState.busy}
                    className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-600 disabled:opacity-50 text-xs sm:text-sm font-medium text-white cursor-pointer"
                  >
                    <Bluetooth className="w-4 h-4" />
                    {bleState.busy ? 'Menghubungkan...' : 'Hubungkan STB (Web BLE)'}
                  </button>
                )}
              </div>

              {bleState.transport === 'native' && (scanningBle || bleDevices.length > 0) && (
                <div className="space-y-2">
                  <p className="text-xs text-stone-400">
                    {bleDevices.length > 0
                      ? `Ditemukan ${bleDevices.length} perangkat STB Jasma:`
                      : 'Mencari perangkat JASMA-STB di sekitar (pastikan Bluetooth STB aktif)...'}
                  </p>
                  <div className="space-y-2">
                    {bleDevices.map((dev) => {
                      const isConnecting = connectingBleAddr === dev.address;
                      return (
                        <div
                          key={dev.address}
                          className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[#0B1714] border border-emerald-900/70"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-white truncate">{dev.name}</p>
                            <p className="text-[11px] text-stone-400 tabular-clock">
                              {dev.address} · Sinyal {dev.rssi} dBm
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleConnectNativeBle(dev)}
                            disabled={bleState.busy || isConnecting}
                            className="px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-xs font-medium text-white whitespace-nowrap cursor-pointer"
                          >
                            {isConnecting ? 'Menghubungkan...' : 'Hubungkan'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {bleState.transport === 'unsupported' && (
                <div className="p-3 rounded-lg bg-stone-900/80 border border-stone-700/70 flex items-start gap-2.5 text-xs text-stone-300">
                  <BluetoothOff className="w-4 h-4 shrink-0 mt-0.5 text-stone-400" />
                  <p className="leading-relaxed text-stone-400">
                    Browser ini tidak mendukung Web Bluetooth. Gunakan aplikasi{' '}
                    <strong className="text-stone-200">Jasma Admin (APK)</strong> di HP Android atau
                    pindah ke mode <strong className="text-emerald-300">Wi-Fi / LAN</strong> di atas.
                  </p>
                </div>
              )}
            </div>
          )}

          {(bleError || bleState.lastError) && (
            <div className="p-3 rounded-lg bg-rose-950/60 border border-rose-800/60 text-xs text-rose-200">
              {bleError || bleState.lastError}
            </div>
          )}
        </div>
      )}

      {/* PANEL 2: MODE WI-FI / LAN / WI-FI DIRECT */}
      {activeChannel === 'wifi' && (
        <div className="p-4 sm:p-5 rounded-xl bg-[#07110E] border border-emerald-700/60 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Network className="w-4 h-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-white">
                Hubungkan ke STB via IP Jaringan (Wi-Fi / LAN / Wi-Fi Direct)
              </h3>
            </div>
            {lanLocalIps.length > 0 && (
              <span className="text-[11px] text-stone-400 tabular-clock">
                IP HP: {lanLocalIps[0]}
              </span>
            )}
          </div>

          <div className="p-3 rounded-lg bg-emerald-950/35 border border-emerald-800/50 text-xs text-stone-300 leading-relaxed space-y-1">
            <p>
              <strong>Mendukung 3 jenis koneksi Wi-Fi:</strong>
            </p>
            <ul className="list-disc list-inside text-stone-400 space-y-0.5">
              <li>
                <strong>Satu segmen Wi-Fi / LAN:</strong> HP &amp; STB tersambung ke router Wi-Fi yang sama.
              </li>
              <li>
                <strong>Hotspot HP:</strong> nyalakan Hotspot HP lalu sambungkan Wi-Fi STB ke HP Anda.
              </li>
              <li>
                <strong>Wi-Fi Direct (P2P):</strong> hubungkan langsung HP ↔ STB lewat menu Wi-Fi Direct Android (biasanya IP <code className="text-emerald-300">192.168.49.1</code>).
              </li>
            </ul>
          </div>

          {/* STATUS TERHUBUNG WI-FI */}
          {wifiReady && (
            <div className="p-3.5 rounded-xl bg-emerald-950/50 border border-emerald-500/50 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 rounded-lg bg-emerald-500/20 text-emerald-300 shrink-0">
                  <Wifi className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white truncate tabular-clock">
                    Target Wi-Fi STB: {wifiHost.replace(/^https?:\/\//, '')}
                  </p>
                  <p className="text-xs text-emerald-200/80">
                    Simpan &amp; Upload ZIP otomatis dikirim ke alamat STB ini
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleClearWifiHost}
                disabled={wifiBusy}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-950/70 hover:bg-rose-900/80 border border-rose-700/60 text-xs font-medium text-rose-200 cursor-pointer"
              >
                <Unplug className="w-3.5 h-3.5" />
                Putuskan
              </button>
            </div>
          )}

          {/* INPUT PIN KEAMANAN ADMIN UNTUK KONEKSI WI-FI */}
          <label className="block space-y-1.5 max-w-xs">
            <span className="flex items-center gap-1.5 text-xs font-medium text-stone-300">
              <Lock className="w-3.5 h-3.5 text-amber-300" />
              PIN Keamanan Admin STB (4–6 digit)
            </span>
            <div className="relative">
              <input
                type={showConnectPin ? 'text' : 'password'}
                inputMode="numeric"
                maxLength={6}
                value={connectPin}
                onChange={(e) => setConnectPin(sanitizeBlePin(e.target.value))}
                placeholder="Default: 1234"
                className="w-full px-3 py-2 pr-9 rounded-lg bg-[#0B1714] border border-emerald-900/70 text-sm text-white tabular-clock tracking-widest focus:outline-none focus:border-emerald-400"
              />
              <button
                type="button"
                onClick={() => setShowConnectPin((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-200 cursor-pointer"
                aria-label={showConnectPin ? 'Sembunyikan PIN' : 'Tampilkan PIN'}
              >
                {showConnectPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </label>

          {/* SCAN OTOMATIS STB DI JARINGAN (KHUSUS APK NATIVE) */}
          {bleState.transport === 'native' && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleScanLanStbs}
                  disabled={scanningLan || wifiBusy}
                  className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-xs sm:text-sm font-medium text-white cursor-pointer"
                >
                  {scanningLan ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      Memindai STB di Wi-Fi / LAN...
                    </>
                  ) : (
                    <>
                      <Search className="w-4 h-4" />
                      Scan Otomatis STB di Wi-Fi / Wi-Fi Direct
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleOpenWifiSettings}
                  className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-[#0B1714] hover:bg-white/10 border border-emerald-900/70 text-xs font-medium text-stone-200 whitespace-nowrap cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-emerald-400" />
                  Buka Wi-Fi / Direct
                </button>
              </div>

              {lanDevices.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs text-emerald-300 font-medium">
                    Ditemukan {lanDevices.length} STB Jasma di jaringan:
                  </p>
                  {lanDevices.map((dev) => (
                    <div
                      key={dev.url}
                      className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[#0B1714] border border-emerald-800/70"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-semibold text-white truncate">
                            {dev.mosqueName}
                          </p>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-700/60 shrink-0">
                            {dev.via}
                          </span>
                        </div>
                        <p className="text-[11px] text-stone-400 tabular-clock">
                          {dev.ip}:{dev.port} · {dev.deviceName}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleConnectWifiStb(dev.url)}
                        disabled={wifiBusy}
                        className="px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-xs font-medium text-white whitespace-nowrap cursor-pointer"
                      >
                        {wifiBusy ? 'Menarik...' : 'Hubungkan'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* INPUT IP MANUAL */}
          <div className="space-y-2 pt-1 border-t border-emerald-900/50">
            <label className="block text-xs font-medium text-stone-300">
              Atau Masukkan Alamat IP STB Secara Manual
            </label>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={wifiInput}
                onChange={(e) => setWifiInput(e.target.value)}
                placeholder="Contoh: 192.168.1.25 atau 192.168.49.1:18573"
                className="flex-1 px-3 py-2 rounded-lg bg-[#0B1714] border border-emerald-900/70 text-sm text-white tabular-clock focus:outline-none focus:border-emerald-400"
              />
              <button
                type="button"
                onClick={() => handleConnectWifiStb()}
                disabled={wifiBusy}
                className="flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-xs sm:text-sm font-medium text-white whitespace-nowrap cursor-pointer"
              >
                <Download className="w-4 h-4" />
                {wifiBusy ? 'Menghubungkan...' : 'Hubungkan & Tarik'}
              </button>
            </div>

            {wifiReady && (
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handlePullWifiStb(wifiHost)}
                  disabled={wifiBusy}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B1714] hover:bg-white/10 border border-emerald-800/70 text-xs font-medium text-stone-100 disabled:opacity-50 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-400" />
                  Tarik Pengaturan via Wi-Fi
                </button>
                <button
                  type="button"
                  onClick={handlePushWifiStb}
                  disabled={wifiBusy}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-800/80 hover:bg-emerald-700 border border-emerald-600/60 text-xs font-medium text-white disabled:opacity-50 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  Kirim Pengaturan Sekarang via Wi-Fi
                </button>
              </div>
            )}
          </div>

          {wifiStatus && (
            <div
              className={`p-3 rounded-lg text-xs border ${
                wifiStatus.ok
                  ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-200'
                  : 'bg-amber-950/50 border-amber-700/60 text-amber-200'
              }`}
            >
              {wifiStatus.text}
            </div>
          )}
        </div>
      )}

      {/* BAGIAN 2: PENGATURAN IDENTITAS & KEAMANAN SERVER STB */}
      <div className="p-4 sm:p-5 rounded-xl bg-[#07110E] border border-emerald-900/70 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Tv className="w-4 h-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-white">
              Pengaturan Server STB (Bluetooth BLE &amp; Wi-Fi)
            </h3>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-stone-200 cursor-pointer">
            <input
              type="checkbox"
              checked={config.bleAdminEnabled !== false}
              onChange={(e) => onPatchConfig({ bleAdminEnabled: e.target.checked })}
              className="w-4 h-4 rounded accent-emerald-500 cursor-pointer"
            />
            Aktifkan Server BLE
          </label>
        </div>

        <p className="text-xs text-stone-400 leading-relaxed">
          Atur nama perangkat BLE dan <strong>PIN Keamanan Admin (4–6 digit)</strong>. PIN ini
          melindungi koneksi <strong>Bluetooth BLE sekaligus Wi-Fi / LAN / Wi-Fi Direct</strong>{' '}
          (blokir otomatis 30 detik setelah 5 kali salah).
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-stone-300">
              Nama Perangkat BLE (maks. 20 karakter)
            </span>
            <input
              type="text"
              maxLength={20}
              value={config.bleDeviceName}
              onChange={(e) =>
                onPatchConfig({
                  bleDeviceName: sanitizeBleDeviceName(e.target.value) || '',
                })
              }
              onBlur={() => {
                if (!config.bleDeviceName.trim()) {
                  onPatchConfig({ bleDeviceName: 'JASMA-STB' });
                }
              }}
              placeholder="JASMA-STB"
              className="w-full px-3 py-2 rounded-lg bg-[#0B1714] border border-emerald-900/70 text-sm text-white focus:outline-none focus:border-emerald-400"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="flex items-center gap-1.5 text-xs font-medium text-stone-300">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              PIN Keamanan Admin (BLE &amp; Wi-Fi)
            </span>
            <div className="relative">
              <input
                type={showServerPin ? 'text' : 'password'}
                inputMode="numeric"
                maxLength={6}
                value={config.bleAdminPin}
                onChange={(e) =>
                  onPatchConfig({ bleAdminPin: sanitizeBlePin(e.target.value) })
                }
                onBlur={() => {
                  if (!isValidBlePin(config.bleAdminPin)) {
                    onPatchConfig({ bleAdminPin: '1234' });
                    onNotice('PIN Admin BLE harus 4–6 digit angka. Dikembalikan ke default 1234.');
                  }
                }}
                placeholder="1234"
                className="w-full px-3 py-2 pr-9 rounded-lg bg-[#0B1714] border border-emerald-900/70 text-sm text-white tabular-clock tracking-widest focus:outline-none focus:border-emerald-400"
              />
              <button
                type="button"
                onClick={() => setShowServerPin((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-200 cursor-pointer"
                aria-label={showServerPin ? 'Sembunyikan PIN Server' : 'Tampilkan PIN Server'}
              >
                {showServerPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </label>
        </div>

        {/* KEAMANAN PORT SERVER & PEMBATASAN BROWSER PUBLIK */}
        <div className="p-3.5 rounded-xl bg-[#0B1714] border border-emerald-900/60 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Keamanan Port Server &amp; Akses Browser STB</span>
          </div>

          {/* 1. Opsi Port Default (18573) / Port Manual */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-stone-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.customServerPortEnabled === true}
                  onChange={(e) =>
                    onPatchConfig({
                      customServerPortEnabled: e.target.checked,
                      customServerPort: config.customServerPort || 18573,
                    })
                  }
                  className="w-4 h-4 rounded accent-amber-400 cursor-pointer"
                />
                <span>Gunakan Port Server Manual (Opsional)</span>
              </label>
              <span className="text-[11px] text-emerald-300 tabular-clock">
                Port Aktif:{' '}
                <strong>
                  {config.customServerPortEnabled ? config.customServerPort || 18573 : 18573}
                </strong>
              </span>
            </div>

            {config.customServerPortEnabled ? (
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                <input
                  type="number"
                  min={1024}
                  max={65535}
                  value={config.customServerPort || 18573}
                  onChange={(e) => {
                    const num = Math.round(Number(e.target.value));
                    if (Number.isFinite(num)) {
                      onPatchConfig({ customServerPort: num });
                    }
                  }}
                  onBlur={() => {
                    const p = Number(config.customServerPort);
                    if (!Number.isInteger(p) || p < 1024 || p > 65535 || p === 18574) {
                      onPatchConfig({ customServerPort: 18573 });
                      onNotice(
                        'Port server harus di rentang 1024–65535 (selain 18574 untuk Discovery). Dikembalikan ke 18573.'
                      );
                    }
                  }}
                  className="sm:col-span-4 px-3 py-1.5 rounded-lg bg-[#07110E] border border-emerald-900/70 text-sm text-white tabular-clock focus:outline-none focus:border-amber-400"
                />
                <p className="sm:col-span-8 text-[11px] text-stone-400 leading-relaxed">
                  Rentang <code className="text-stone-200">1024–65535</code> (selain{' '}
                  <code className="text-stone-200">18574</code>). Setelah klik{' '}
                  <strong className="text-stone-200">Simpan</strong>, STB otomatis berpindah ke port
                  baru dan HP Admin tetap menemukannya otomatis lewat{' '}
                  <strong className="text-stone-200">Scan Otomatis STB</strong>.
                </p>
              </div>
            ) : (
              <p className="text-[11px] text-stone-400 leading-relaxed">
                Memakai port non-standar bawaan <code className="text-emerald-300">18573</code>{' '}
                (HTTP) &amp; <code className="text-emerald-300">18574</code> (Scan Otomatis) agar
                tidak bentrok dengan port umum 8080. Centang opsi di atas kapan saja jika ingin
                mengganti port manual.
              </p>
            )}
          </div>

          {/* 2. Pembatasan Akses dari Browser Publik */}
          <div className="pt-2.5 border-t border-emerald-900/50 space-y-1.5">
            <label className="inline-flex items-start gap-2 text-xs font-medium text-stone-200 cursor-pointer">
              <input
                type="checkbox"
                checked={config.restrictWebBrowserAccess === true}
                onChange={(e) => onPatchConfig({ restrictWebBrowserAccess: e.target.checked })}
                className="w-4 h-4 mt-0.5 rounded accent-amber-400 cursor-pointer shrink-0"
              />
              <span>
                Batasi Akses dari Browser Biasa (Hanya Izinkan Aplikasi Jasma Admin &amp; Layar TV STB)
              </span>
            </label>
            <p className="text-[11px] text-stone-400 leading-relaxed pl-6">
              Jika dicentang, browser biasa (Chrome/Safari di HP atau laptop di Wi-Fi masjid) akan
              ditolak (HTTP 403) saat mencoba membuka alamat IP STB. Kontrol tetap berjalan penuh
              lewat <strong className="text-stone-200">Aplikasi Jasma Admin</strong> maupun
              langsung di <strong className="text-stone-200">Layar TV STB</strong>.
            </p>
          </div>
        </div>

        {/* STATUS LIVE SERVER STB (KHUSUS KETIKA DIBUKA DI APK STB, BUKAN APK ADMIN) */}
        {!adminOnlyApp && bleState.transport === 'native' && (
          <div className="p-3.5 rounded-xl bg-[#0B1714] border border-emerald-900/60 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-stone-200">
                <Radio
                  className={`w-4 h-4 ${
                    serverStatus?.advertising ? 'text-emerald-400 animate-pulse' : 'text-stone-500'
                  }`}
                />
                <span>Status Server STB Perangkat Ini</span>
              </div>
              <span
                className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full ${
                  serverStatus?.advertising
                    ? 'bg-emerald-900/70 text-emerald-200'
                    : 'bg-stone-800 text-stone-300'
                }`}
              >
                {serverStatus?.advertising && <CheckCircle2 className="w-3 h-3" />}
                {serverStatus?.advertising ? 'BLE Aktif' : 'BLE Tidak Aktif'}
              </span>
            </div>

            {/* ALAMAT IP WI-FI / LAN / WI-FI DIRECT STB */}
            <div className="p-2.5 rounded-lg bg-[#07110E] border border-emerald-900/60 space-y-1">
              <span className="text-[11px] text-stone-400 block">
                Alamat IP Jaringan STB (Wi-Fi / LAN / Wi-Fi Direct):
              </span>
              {stbNetworkInfo && stbNetworkInfo.ips.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {stbNetworkInfo.ips.map((ip) => (
                    <code
                      key={ip}
                      className="text-xs font-semibold text-amber-300 bg-black/40 px-2 py-0.5 rounded tabular-clock"
                    >
                      http://{ip}:{stbNetworkInfo.port}
                    </code>
                  ))}
                </div>
              ) : (
                <span className="text-xs text-stone-500">
                  Belum terhubung ke jaringan Wi-Fi / LAN (mode Bluetooth BLE tetap bisa dipakai).
                </span>
              )}
            </div>

            {serverStatus && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                <div className="p-2 rounded-lg bg-[#07110E] border border-emerald-900/50">
                  <span className="text-stone-400 block">Bluetooth</span>
                  <span className="font-semibold text-stone-100">
                    {!serverStatus.bluetoothAvailable
                      ? 'Tidak Ada'
                      : serverStatus.bluetoothEnabled
                        ? 'Menyala'
                        : 'Mati'}
                  </span>
                </div>
                <div className="p-2 rounded-lg bg-[#07110E] border border-emerald-900/50">
                  <span className="text-stone-400 block">Mode BLE Server</span>
                  <span className="font-semibold text-stone-100">
                    {serverStatus.peripheralSupported ? 'Didukung' : 'Tidak Didukung'}
                  </span>
                </div>
                <div className="p-2 rounded-lg bg-[#07110E] border border-emerald-900/50">
                  <span className="text-stone-400 block">HP BLE Terhubung</span>
                  <span className="font-semibold text-stone-100">
                    {serverStatus.authenticatedCount} / {serverStatus.connectedCount} perangkat
                  </span>
                </div>
              </div>
            )}

            {serverStatus?.lastError && (
              <p className="text-xs text-amber-300 leading-relaxed">{serverStatus.lastError}</p>
            )}

            <div className="flex flex-wrap gap-2">
              {serverStatus && !serverStatus.permissionsGranted && (
                <button
                  type="button"
                  onClick={handleRequestPermissions}
                  disabled={loadingServerStatus}
                  className="px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-600 text-xs font-medium text-white cursor-pointer"
                >
                  Izinkan Akses Bluetooth
                </button>
              )}
              <button
                type="button"
                onClick={handleRestartServer}
                disabled={loadingServerStatus}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-800/80 hover:bg-emerald-700 text-xs font-medium text-white cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingServerStatus ? 'animate-spin' : ''}`} />
                Mulai Ulang Server BLE
              </button>
              <button
                type="button"
                onClick={refreshServerStatus}
                disabled={loadingServerStatus}
                className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-stone-200 cursor-pointer"
              >
                Refresh IP &amp; Status
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
