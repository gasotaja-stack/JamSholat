import React, { useEffect, useRef, useState } from 'react';
import {
  Bluetooth,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Lock,
  LogIn,
  RefreshCw,
  Search,
  ShieldCheck,
  User,
  Wifi,
} from 'lucide-react';
import { JwsConfig } from '../types/jws';
import { AdminAccount } from '../types/accounts';
import {
  AdminConnectionChannel,
  BleDiscoveredDevice,
  LanDiscoveredStb,
  bleAdminSession,
  detectBleTransport,
} from '../utils/bleAdmin';
import {
  fetchSettingsWithStatus,
  loadSavedStbWifiHost,
  loginWifiAdmin,
  normalizeStbWifiHost,
  saveAdminSession,
  saveStbWifiHost,
} from '../utils/configStorage';

export type StbSyncState = 'synced' | 'stb-empty' | 'syncing' | 'failed';

interface AdminLoginScreenProps {
  adminOnlyApp: boolean;
  onLoginSuccess: (result: {
    user: AdminAccount;
    channel: AdminConnectionChannel;
    wifiHost?: string;
    config?: JwsConfig | null;
    syncState: StbSyncState;
    syncError?: string;
    mosqueName?: string;
  }) => void;
}

export const AdminLoginScreen: React.FC<AdminLoginScreenProps> = ({
  adminOnlyApp,
  onLoginSuccess,
}) => {
  const transport = detectBleTransport();
  const [channel, setChannel] = useState<AdminConnectionChannel>(() =>
    adminOnlyApp ? (loadSavedStbWifiHost() ? 'wifi' : 'ble') : 'wifi'
  );

  // Target STB (Wi-Fi)
  const [wifiInput, setWifiInput] = useState<string>(() => loadSavedStbWifiHost());
  const [scanningLan, setScanningLan] = useState(false);
  const [lanDevices, setLanDevices] = useState<LanDiscoveredStb[]>([]);

  // Target STB (Bluetooth BLE)
  const [scanningBle, setScanningBle] = useState(false);
  const [bleDevices, setBleDevices] = useState<BleDiscoveredDevice[]>([]);
  const [selectedBle, setSelectedBle] = useState<BleDiscoveredDevice | null>(null);
  const stopBleScanRef = useRef<(() => Promise<void>) | null>(null);

  // Login Credentials
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusInfo, setStatusInfo] = useState('');
  const [errorText, setErrorText] = useState('');

  useEffect(() => {
    return () => {
      if (stopBleScanRef.current) {
        stopBleScanRef.current().catch(() => {});
        stopBleScanRef.current = null;
      }
    };
  }, []);

  const handleScanBle = async () => {
    setErrorText('');
    setBleDevices([]);
    try {
      const stopFn = await bleAdminSession.startNativeScan(
        (dev) => {
          setBleDevices((prev) => {
            const idx = prev.findIndex((d) => d.address === dev.address);
            const next = idx >= 0 ? prev.map((d, i) => (i === idx ? dev : d)) : [...prev, dev];
            const sorted = next.sort((a, b) => b.rssi - a.rssi);
            if (!selectedBle && sorted.length === 1) {
              setSelectedBle(sorted[0]);
            }
            return sorted;
          });
        },
        (err) => {
          setErrorText(err);
          setScanningBle(false);
        }
      );
      stopBleScanRef.current = stopFn;
      setScanningBle(true);
      window.setTimeout(() => setScanningBle(false), 15_200);
    } catch (err) {
      setScanningBle(false);
      setErrorText(err instanceof Error ? err.message : 'Gagal memulai scan Bluetooth BLE.');
    }
  };

  const handleStopBleScan = async () => {
    if (stopBleScanRef.current) {
      await stopBleScanRef.current();
      stopBleScanRef.current = null;
    } else {
      await bleAdminSession.stopNativeScan();
    }
    setScanningBle(false);
  };

  const handleScanLan = async () => {
    setErrorText('');
    setScanningLan(true);
    setLanDevices([]);
    try {
      const res = await bleAdminSession.scanLanStbs();
      const found = res.devices || [];
      setLanDevices(found);
      if (found.length === 1) {
        setWifiInput(found[0].url);
      } else if (found.length === 0) {
        setErrorText(
          'Tidak ditemukan STB otomatis di jaringan Wi-Fi / Wi-Fi Direct. Pastikan satu jaringan atau ketik IP STB manual.'
        );
      }
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Gagal memindai jaringan Wi-Fi.');
    } finally {
      setScanningLan(false);
    }
  };

  const handleSubmitLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorText('');
    setStatusInfo('');

    const cleanUser = username.trim().toLowerCase();
    const cleanPass = password.trim();
    if (!cleanUser) {
      setErrorText('Masukkan Username akun pengurus terlebih dahulu.');
      return;
    }
    if (cleanPass.length < 4) {
      setErrorText('Masukkan Password / PIN (minimal 4 karakter).');
      return;
    }

    // MODE WI-FI / LAN / WI-FI DIRECT (atau Browser Remote #/admin)
    if (!adminOnlyApp || channel === 'wifi') {
      const targetHost = adminOnlyApp ? normalizeStbWifiHost(wifiInput) : undefined;
      if (adminOnlyApp && !targetHost) {
        setErrorText(
          'Pilih STB dari hasil scan Wi-Fi atau masukkan alamat IP STB terlebih dahulu (contoh: 192.168.1.25).'
        );
        return;
      }

      setBusy(true);
      setStatusInfo('Memverifikasi akun ke database STB via Wi-Fi...');
      try {
        const res = await loginWifiAdmin(cleanUser, cleanPass, targetHost, 12000);
        if (!res.ok || !res.user) {
          setErrorText(res.error || 'Login gagal. Periksa Username & Password/PIN.');
          return;
        }
        const savedHost = targetHost ? saveStbWifiHost(targetHost) : loadSavedStbWifiHost();

        let pulledConfig: JwsConfig | null = res.config || null;
        let syncState: StbSyncState = pulledConfig ? 'synced' : 'failed';
        let syncError: string | undefined;

        if (!pulledConfig) {
          setStatusInfo('Menyinkronkan pengaturan dari STB ke HP...');
          let fetched = await fetchSettingsWithStatus(15000, targetHost, undefined, res.token);
          if (!fetched.ok && !fetched.unauthorized) {
            setStatusInfo('Mencoba ulang tarik pengaturan dari STB...');
            fetched = await fetchSettingsWithStatus(15000, targetHost, undefined, res.token);
          }
          if (fetched.config) {
            pulledConfig = fetched.config;
            syncState = 'synced';
          } else if (fetched.ok && fetched.empty) {
            pulledConfig = null;
            syncState = 'stb-empty';
          } else {
            pulledConfig = null;
            syncState = 'failed';
            syncError = fetched.error || 'Gagal menarik pengaturan terkini dari STB.';
          }
        }

        onLoginSuccess({
          user: res.user,
          channel: 'wifi',
          wifiHost: savedHost || undefined,
          config: pulledConfig,
          syncState,
          syncError,
          mosqueName: res.mosqueName,
        });
      } finally {
        setBusy(false);
        setStatusInfo('');
      }
      return;
    }

    // MODE BLUETOOTH BLE
    if (transport === 'native' && !selectedBle) {
      setErrorText('Scan dan pilih perangkat JASMA-STB terlebih dahulu.');
      return;
    }

    setBusy(true);
    setStatusInfo('Menghubungkan & memverifikasi akun via Bluetooth BLE...');
    await handleStopBleScan();
    try {
      const authRes =
        transport === 'native' && selectedBle
          ? await bleAdminSession.connectNative(selectedBle.address, selectedBle.name, {
              username: cleanUser,
              password: cleanPass,
            })
          : await bleAdminSession.connectWebBluetooth({
              username: cleanUser,
              password: cleanPass,
            });

      if (!authRes.user) {
        throw new Error(
          'STB menjalankan versi lama yang belum mendukung multi-akun. Perbarui APK STB ke Jasma v4 terbaru.'
        );
      }

      saveAdminSession({
        token: '',
        user: authRes.user,
        via: 'ble',
      });

      setStatusInfo('Menyinkronkan pengaturan dari STB via BLE...');
      let pulled: JwsConfig | null = null;
      let syncState: StbSyncState = 'failed';
      let syncError: string | undefined;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          if (attempt > 0) {
            setStatusInfo('Mencoba ulang tarik pengaturan STB via BLE...');
          }
          pulled = await bleAdminSession.pullConfigFromStb();
          syncState = 'synced';
          syncError = undefined;
          break;
        } catch (pullErr) {
          syncError =
            pullErr instanceof Error
              ? pullErr.message
              : 'Gagal menarik pengaturan dari STB via BLE.';
        }
      }

      onLoginSuccess({
        user: authRes.user,
        channel: 'ble',
        config: pulled,
        syncState,
        syncError,
        mosqueName: authRes.mosqueName,
      });
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Gagal login ke STB via Bluetooth BLE.');
    } finally {
      setBusy(false);
      setStatusInfo('');
    }
  };

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-[#050E0B] text-stone-100 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md rounded-2xl bg-[#0B1714] border border-emerald-800/70 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 pt-6 pb-5 bg-gradient-to-b from-emerald-950/70 to-transparent border-b border-emerald-900/50 text-center space-y-2">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-900/70 border border-emerald-500/50 flex items-center justify-center text-amber-300 shadow-lg">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-white">
            {adminOnlyApp ? 'Login Jasma Admin' : 'Login Panel Admin STB'}
          </h1>
          <p className="text-xs text-stone-400 leading-relaxed">
            Masuk menggunakan akun pengurus masjid yang terdaftar di database STB. Hak akses menu
            menyesuaikan role akun Anda.
          </p>
        </div>

        <form onSubmit={handleSubmitLogin} className="p-6 space-y-5">
          {/* STEP 1: PILIH STB (KHUSUS APK JASMA ADMIN) */}
          {adminOnlyApp && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                  1. Pilih Koneksi STB
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setChannel('ble');
                    setErrorText('');
                  }}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                    channel === 'ble'
                      ? 'bg-sky-950/80 border-sky-400 text-sky-100'
                      : 'bg-[#07110E] border-emerald-900/60 text-stone-400 hover:text-stone-200'
                  }`}
                >
                  <Bluetooth className="w-4 h-4 text-sky-400" />
                  Bluetooth BLE
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setChannel('wifi');
                    setErrorText('');
                  }}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                    channel === 'wifi'
                      ? 'bg-emerald-950/80 border-emerald-400 text-emerald-100'
                      : 'bg-[#07110E] border-emerald-900/60 text-stone-400 hover:text-stone-200'
                  }`}
                >
                  <Wifi className="w-4 h-4 text-emerald-400" />
                  Wi-Fi / Direct
                </button>
              </div>

              {channel === 'ble' ? (
                <div className="p-3 rounded-xl bg-[#07110E] border border-sky-900/60 space-y-2.5">
                  {transport === 'native' ? (
                    <>
                      <button
                        type="button"
                        onClick={scanningBle ? handleStopBleScan : handleScanBle}
                        disabled={busy}
                        className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-sky-800/80 hover:bg-sky-700 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
                      >
                        {scanningBle ? (
                          <>
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            Memindai STB Bluetooth... (Stop)
                          </>
                        ) : (
                          <>
                            <Search className="w-3.5 h-3.5" />
                            Scan Perangkat JASMA-STB
                          </>
                        )}
                      </button>

                      {bleDevices.length > 0 && (
                        <div className="space-y-1.5 max-h-36 overflow-y-auto jws-scroll">
                          {bleDevices.map((dev) => {
                            const active = selectedBle?.address === dev.address;
                            return (
                              <button
                                key={dev.address}
                                type="button"
                                onClick={() => setSelectedBle(dev)}
                                className={`w-full flex items-center justify-between gap-2 p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-sky-900/60 border-sky-400 text-white'
                                    : 'bg-[#0B1714] border-emerald-900/60 text-stone-300 hover:border-sky-700'
                                }`}
                              >
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold truncate">{dev.name}</p>
                                  <p className="text-[10px] text-stone-400 tabular-clock">
                                    {dev.address} · {dev.rssi} dBm
                                  </p>
                                </div>
                                {active && <CheckCircle2 className="w-4 h-4 text-sky-300 shrink-0" />}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {selectedBle && (
                        <p className="text-[11px] text-sky-300">
                          Target BLE terpilih: <strong>{selectedBle.name}</strong>
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="text-[11px] text-stone-400 leading-relaxed">
                      Klik <strong>Masuk ke Panel Admin</strong> di bawah untuk memilih perangkat
                      STB lewat Web Bluetooth browser.
                    </p>
                  )}
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-[#07110E] border border-emerald-900/60 space-y-2.5">
                  {transport === 'native' && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={handleScanLan}
                        disabled={scanningLan || busy}
                        className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-emerald-800/80 hover:bg-emerald-700 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
                      >
                        {scanningLan ? (
                          <>
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            Memindai...
                          </>
                        ) : (
                          <>
                            <Search className="w-3.5 h-3.5" />
                            Scan STB Wi-Fi
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => bleAdminSession.openWifiSettings()}
                        className="flex items-center gap-1 py-2 px-2.5 rounded-lg bg-[#0B1714] hover:bg-white/10 border border-emerald-900/70 text-[11px] text-stone-200 whitespace-nowrap cursor-pointer"
                      >
                        <ExternalLink className="w-3 h-3 text-emerald-400" />
                        Wi-Fi
                      </button>
                    </div>
                  )}

                  {lanDevices.length > 0 && (
                    <div className="space-y-1.5 max-h-36 overflow-y-auto jws-scroll">
                      {lanDevices.map((dev) => {
                        const active = normalizeStbWifiHost(wifiInput) === dev.url;
                        return (
                          <button
                            key={dev.url}
                            type="button"
                            onClick={() => setWifiInput(dev.url)}
                            className={`w-full flex items-center justify-between gap-2 p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                              active
                                ? 'bg-emerald-900/60 border-emerald-400 text-white'
                                : 'bg-[#0B1714] border-emerald-900/60 text-stone-300 hover:border-emerald-700'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold truncate">{dev.mosqueName}</p>
                              <p className="text-[10px] text-stone-400 tabular-clock">
                                {dev.ip}:{dev.port} · {dev.via}
                              </p>
                            </div>
                            {active && <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <input
                    type="text"
                    value={wifiInput}
                    onChange={(e) => setWifiInput(e.target.value)}
                    placeholder="IP STB (mis. 192.168.1.25 atau 192.168.49.1)"
                    className="w-full px-3 py-2 rounded-lg bg-[#0B1714] border border-emerald-900/70 text-xs text-white tabular-clock focus:outline-none focus:border-emerald-400"
                  />
                </div>
              )}
            </div>
          )}

          {/* STEP 2: FORM AKUN PENGURUS */}
          <div className="space-y-3">
            {adminOnlyApp && (
              <span className="block text-xs font-semibold uppercase tracking-wider text-amber-300">
                2. Akun Pengurus Masjid
              </span>
            )}

            <label className="block space-y-1">
              <span className="text-xs font-medium text-stone-300 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-emerald-400" />
                Username
              </span>
              <input
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  setErrorText('');
                }}
                placeholder="Contoh: admin, bendahara, takmir"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#07110E] border border-emerald-900/70 text-sm text-white focus:outline-none focus:border-emerald-400"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-stone-300 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-amber-300" />
                Password / PIN
              </span>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setErrorText('');
                  }}
                  placeholder="Masukkan Password atau PIN..."
                  className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-[#07110E] border border-emerald-900/70 text-sm text-white focus:outline-none focus:border-emerald-400"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-200 cursor-pointer"
                  aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </label>
          </div>

          {statusInfo && (
            <div className="p-3 rounded-xl bg-sky-950/60 border border-sky-700/60 text-xs text-sky-200 text-center">
              {statusInfo}
            </div>
          )}

          {errorText && (
            <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-800/60 text-xs text-rose-200 text-center leading-relaxed">
              {errorText}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-sm font-semibold text-white shadow-lg transition-colors cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            {busy ? 'Memverifikasi...' : 'Masuk ke Panel Admin'}
          </button>

          <p className="text-[11px] text-center text-stone-400 leading-relaxed">
            Akun bawaan pertama kali: <code className="text-amber-300">admin</code> · Password:{' '}
            <code className="text-amber-300">1234</code> (Super Admin).
          </p>
        </form>
      </div>
    </div>
  );
};
