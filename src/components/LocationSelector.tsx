import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, LocateFixed, MapPin, Search } from 'lucide-react';
import { JwsConfig } from '../types/jws';
import { INDONESIAN_CITIES, getTimezoneLabel } from '../data/indonesianCities';
import {
  AdminLevel,
  RegionSearchResult,
  WilayahOption,
  fetchDistricts,
  fetchProvinces,
  fetchRegencies,
  fetchVillages,
  geocodeIndonesianHierarchy,
  searchIndonesianLocations,
} from '../utils/indonesiaRegions';

interface LocationSelectorProps {
  config: JwsConfig;
  onPatch: (partial: Partial<JwsConfig>) => void;
}

type SelectorMode = 'search' | 'hierarchy' | 'manual';

export const LocationSelector: React.FC<LocationSelectorProps> = ({ config, onPatch }) => {
  const [mode, setMode] = useState<SelectorMode>('search');

  // GPS state
  const [gpsLoading, setGpsLoading] = useState(false);
  const [statusNote, setStatusNote] = useState('');

  // Mode 1: Unified search (Offline cities + Online Kota / Kecamatan / Kampung / Desa)
  const [query, setQuery] = useState('');
  const [levelFilter, setLevelFilter] = useState<AdminLevel>('all');
  const [onlineResults, setOnlineResults] = useState<RegionSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');

  // Mode 2: 4-level Cascading Indonesian Hierarchy (Provinsi -> Kota/Kab -> Kecamatan -> Desa/Kampung)
  const [provinces, setProvinces] = useState<WilayahOption[]>([]);
  const [regencies, setRegencies] = useState<WilayahOption[]>([]);
  const [districts, setDistricts] = useState<WilayahOption[]>([]);
  const [villages, setVillages] = useState<WilayahOption[]>([]);

  const [selectedProvId, setSelectedProvId] = useState('');
  const [selectedRegId, setSelectedRegId] = useState('');
  const [selectedDistId, setSelectedDistId] = useState('');
  const [selectedVillId, setSelectedVillId] = useState('');

  const [loadingLevel, setLoadingLevel] = useState<string>('');
  const [hierarchyError, setHierarchyError] = useState('');
  const [applyingHierarchy, setApplyingHierarchy] = useState(false);

  // Filter offline cities
  const filteredOfflineCities = useMemo(() => {
    if (levelFilter === 'kecamatan' || levelFilter === 'desa') return [];
    const q = query.trim().toLowerCase();
    if (!q) return INDONESIAN_CITIES;
    return INDONESIAN_CITIES.filter(
      (c) => c.name.toLowerCase().includes(q) || c.province.toLowerCase().includes(q)
    );
  }, [query, levelFilter]);

  // Debounced online search across Kota / Kecamatan / Kampung / Desa
  useEffect(() => {
    const trimmed = query.trim();
    if (mode !== 'search' || trimmed.length < 3) {
      setOnlineResults([]);
      setSearching(false);
      setSearchError('');
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setSearchError('');
      try {
        const res = await searchIndonesianLocations(trimmed, levelFilter, controller.signal);
        setOnlineResults(res);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setSearchError('Pencarian online sedang tidak tersedia. Menampilkan daftar kota bawaan.');
        setOnlineResults([]);
      } finally {
        setSearching(false);
      }
    }, 450);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, levelFilter, mode]);

  // Load provinces when switching to Hierarchy mode
  useEffect(() => {
    if (mode !== 'hierarchy' || provinces.length > 0) return;
    const controller = new AbortController();
    setLoadingLevel('provinsi');
    setHierarchyError('');
    fetchProvinces(controller.signal)
      .then((list) => setProvinces(list))
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setHierarchyError('Gagal memuat daftar provinsi. Periksa koneksi internet Anda.');
      })
      .finally(() => setLoadingLevel(''));
    return () => controller.abort();
  }, [mode, provinces.length]);

  // Load regencies on province change
  useEffect(() => {
    setRegencies([]);
    setDistricts([]);
    setVillages([]);
    setSelectedRegId('');
    setSelectedDistId('');
    setSelectedVillId('');
    if (!selectedProvId) return;

    const controller = new AbortController();
    setLoadingLevel('kota');
    setHierarchyError('');
    fetchRegencies(selectedProvId, controller.signal)
      .then((list) => setRegencies(list))
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setHierarchyError('Gagal memuat daftar kota/kabupaten.');
      })
      .finally(() => setLoadingLevel(''));
    return () => controller.abort();
  }, [selectedProvId]);

  // Load districts on regency change
  useEffect(() => {
    setDistricts([]);
    setVillages([]);
    setSelectedDistId('');
    setSelectedVillId('');
    if (!selectedRegId) return;

    const controller = new AbortController();
    setLoadingLevel('kecamatan');
    setHierarchyError('');
    fetchDistricts(selectedRegId, controller.signal)
      .then((list) => setDistricts(list))
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setHierarchyError('Gagal memuat daftar kecamatan.');
      })
      .finally(() => setLoadingLevel(''));
    return () => controller.abort();
  }, [selectedRegId]);

  // Load villages on district change
  useEffect(() => {
    setVillages([]);
    setSelectedVillId('');
    if (!selectedDistId) return;

    const controller = new AbortController();
    setLoadingLevel('desa');
    setHierarchyError('');
    fetchVillages(selectedDistId, controller.signal)
      .then((list) => setVillages(list))
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setHierarchyError('Gagal memuat daftar kampung/desa/kelurahan.');
      })
      .finally(() => setLoadingLevel(''));
    return () => controller.abort();
  }, [selectedDistId]);

  const handleDetectGps = () => {
    if (!navigator.geolocation) {
      setStatusNote('Perangkat ini tidak mendukung deteksi lokasi GPS.');
      return;
    }
    setGpsLoading(true);
    setStatusNote('Mencari koordinat GPS...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(4));
        const lng = Number(pos.coords.longitude.toFixed(4));
        const tzOffsetHours = Math.round(-new Date().getTimezoneOffset() / 60);
        const tz = tzOffsetHours >= 7 && tzOffsetHours <= 9 ? tzOffsetHours : 7;
        onPatch({
          cityId: 'custom-gps',
          locationName: `Lokasi GPS (${lat}, ${lng})`,
          lat,
          lng,
          tz,
        });
        setGpsLoading(false);
        setStatusNote(`Koordinat ditemukan: ${lat}, ${lng} (${getTimezoneLabel(tz)})`);
      },
      () => {
        setGpsLoading(false);
        setStatusNote('Gagal mengakses GPS. Pastikan izin lokasi aktif atau pilih wilayah di bawah.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleApplyHierarchy = async () => {
    const prov = provinces.find((p) => p.id === selectedProvId)?.name;
    const reg = regencies.find((r) => r.id === selectedRegId)?.name;
    const dist = districts.find((d) => d.id === selectedDistId)?.name;
    const vill = villages.find((v) => v.id === selectedVillId)?.name;

    if (!reg && !prov) return;

    setApplyingHierarchy(true);
    setHierarchyError('');
    setStatusNote('');

    const resolved = await geocodeIndonesianHierarchy({
      province: prov,
      regency: reg,
      district: dist,
      village: vill,
    });

    setApplyingHierarchy(false);

    if (!resolved) {
      setHierarchyError(
        'Koordinat wilayah belum ditemukan otomatis. Anda dapat menggunakan tab Input Manual / GPS.'
      );
      return;
    }

    const displayParts: string[] = [];
    if (vill) displayParts.push(vill);
    if (dist) displayParts.push(`Kec. ${dist}`);
    if (reg) displayParts.push(reg);
    if (!vill && !dist && prov) displayParts.push(prov);

    const locationName = displayParts.join(', ');
    const cityId = `wilayah-${selectedVillId || selectedDistId || selectedRegId || selectedProvId}`;

    onPatch({
      cityId,
      locationName,
      lat: resolved.lat,
      lng: resolved.lng,
      tz: resolved.tz,
    });
    setStatusNote(
      `Lokasi diterapkan: ${locationName} (${resolved.lat}, ${resolved.lng} · ${getTimezoneLabel(resolved.tz)})`
    );
  };

  const levelTabs: { id: AdminLevel; label: string }[] = [
    { id: 'all', label: 'Semua Tingkat' },
    { id: 'kota', label: 'Kota / Kab' },
    { id: 'kecamatan', label: 'Kecamatan' },
    { id: 'desa', label: 'Kampung / Desa' },
  ];

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-amber-300">
            Lokasi Wilayah (Kota, Kecamatan & Kampung/Desa)
          </h3>
          <p className="text-xs text-stone-400 mt-0.5">
            Aktif: <span className="text-white font-medium">{config.locationName}</span> (
            {config.lat}, {config.lng} · {getTimezoneLabel(config.tz)})
          </p>
        </div>
        <button
          type="button"
          onClick={handleDetectGps}
          disabled={gpsLoading}
          className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-emerald-800 hover:bg-emerald-700 disabled:opacity-60 text-xs font-medium text-white transition-colors whitespace-nowrap cursor-pointer"
        >
          <LocateFixed className="w-4 h-4" />
          {gpsLoading ? 'Mendeteksi...' : 'Deteksi GPS Otomatis'}
        </button>
      </div>

      {statusNote && <p className="text-xs text-emerald-300">{statusNote}</p>}

      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#07110E] border border-emerald-900/60 w-fit">
        {[
          { id: 'search' as SelectorMode, label: 'Cari Wilayah' },
          { id: 'hierarchy' as SelectorMode, label: 'Pilih Provinsi → Desa' },
          { id: 'manual' as SelectorMode, label: 'Lainnya / Manual' },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setMode(item.id)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              mode === item.id
                ? 'bg-emerald-800 text-white'
                : 'text-stone-400 hover:text-stone-100'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* MODE 1: SEARCH ANY KOTA / KECAMATAN / KAMPUNG / DESA */}
      {mode === 'search' && (
        <div className="space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ketik nama kota, kabupaten, kecamatan, atau kampung/desa (misal: Lembang, Cibodas, Ciputat)..."
              className="w-full pl-10 pr-10 py-2.5 rounded-lg bg-[#07110E] border border-emerald-900/70 text-sm text-white focus:outline-none focus:border-amber-400"
            />
            {searching && (
              <Loader2 className="w-4 h-4 text-amber-300 animate-spin absolute right-3.5 top-1/2 -translate-y-1/2" />
            )}
          </div>

          {/* Level Filter */}
          <div className="flex flex-wrap items-center gap-1.5">
            {levelTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setLevelFilter(tab.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                  levelFilter === tab.id
                    ? 'bg-emerald-900/60 border-amber-400/80 text-amber-200'
                    : 'bg-[#07110E] border-emerald-900/50 text-stone-400 hover:text-stone-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {searchError && <p className="text-xs text-amber-300">{searchError}</p>}

          {/* Online Search Results (Kecamatan, Kampung, Desa, Kota Lainnya) */}
          {query.trim().length >= 3 && onlineResults.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] font-medium text-emerald-300/90">
                Hasil Pencarian Wilayah Indonesia ({onlineResults.length} lokasi ditemukan)
              </p>
              <div className="max-h-52 overflow-y-auto jws-scroll grid grid-cols-1 sm:grid-cols-2 gap-2 pr-1">
                {onlineResults.map((item) => {
                  const isSelected = config.cityId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onPatch({
                          cityId: item.id,
                          locationName: item.fullName,
                          lat: item.lat,
                          lng: item.lng,
                          tz: item.tz,
                        });
                        setStatusNote(
                          `Lokasi dipilih: ${item.fullName} (${item.lat}, ${item.lng} · ${getTimezoneLabel(item.tz)})`
                        );
                      }}
                      className={`px-3 py-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-emerald-800/60 border-amber-400/80 text-white'
                          : 'bg-[#07110E] border-emerald-900/50 text-stone-200 hover:border-emerald-700'
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="text-xs font-semibold truncate">{item.name}</p>
                        <span className="text-[10px] text-amber-300/90 shrink-0">
                          {item.levelLabel} · {getTimezoneLabel(item.tz)}
                        </span>
                      </div>
                      <p className="text-[11px] text-stone-400 truncate mt-0.5">{item.sublabel}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Built-in Offline Indonesian Cities List */}
          {filteredOfflineCities.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] font-medium text-stone-400">
                Daftar Cepat Kota & Kabupaten Utama (Tersedia Offline)
              </p>
              <div className="max-h-48 overflow-y-auto jws-scroll grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pr-1">
                {filteredOfflineCities.map((city) => {
                  const isSelected = config.cityId === city.id;
                  return (
                    <button
                      key={city.id}
                      type="button"
                      onClick={() => {
                        onPatch({
                          cityId: city.id,
                          locationName: `${city.name}, ${city.province}`,
                          lat: city.lat,
                          lng: city.lng,
                          tz: city.tz,
                        });
                        setStatusNote('');
                      }}
                      className={`px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-emerald-800/60 border-amber-400/80 text-white'
                          : 'bg-[#07110E] border-emerald-900/50 text-stone-300 hover:border-emerald-700'
                      }`}
                    >
                      <p className="text-xs font-semibold truncate">{city.name}</p>
                      <p className="text-[11px] text-stone-400 truncate">
                        {city.province} · {getTimezoneLabel(city.tz)}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Empty state guidance */}
          {!searching &&
            filteredOfflineCities.length === 0 &&
            onlineResults.length === 0 && (
              <div className="p-4 rounded-lg bg-[#07110E] border border-emerald-900/50 text-xs text-stone-400 text-center space-y-2">
                {query.trim().length < 3 ? (
                  <p>
                    Ketik minimal 3 huruf nama kecamatan atau kampung/desa untuk mencari di seluruh Indonesia, atau gunakan tab{' '}
                    <button
                      type="button"
                      onClick={() => setMode('hierarchy')}
                      className="text-amber-300 underline cursor-pointer"
                    >
                      Pilih Provinsi → Desa
                    </button>
                    .
                  </p>
                ) : (
                  <p>
                    Wilayah &ldquo;{query}&rdquo; tidak ditemukan pada filter ini. Coba pilih filter{' '}
                    <button
                      type="button"
                      onClick={() => setLevelFilter('all')}
                      className="text-amber-300 underline cursor-pointer"
                    >
                      Semua Tingkat
                    </button>{' '}
                    atau gunakan tab{' '}
                    <button
                      type="button"
                      onClick={() => setMode('hierarchy')}
                      className="text-amber-300 underline cursor-pointer"
                    >
                      Pilih Provinsi → Desa
                    </button>
                    .
                  </p>
                )}
              </div>
            )}
        </div>
      )}

      {/* MODE 2: 4-LEVEL CASCADING INDONESIAN ADMINISTRATIVE PICKER */}
      {mode === 'hierarchy' && (
        <div className="p-4 rounded-lg bg-[#07110E] border border-emerald-900/60 space-y-4">
          <p className="text-xs text-stone-400">
            Pilih wilayah administratif Indonesia secara bertingkat dari Provinsi hingga tingkat Kota/Kabupaten, Kecamatan, atau Kampung/Desa/Kelurahan.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* 1. Provinsi */}
            <label className="block space-y-1">
              <span className="text-xs text-stone-300">
                1. Provinsi {loadingLevel === 'provinsi' ? '(memuat...)' : ''}
              </span>
              <select
                value={selectedProvId}
                onChange={(e) => setSelectedProvId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#0B1714] border border-emerald-900/70 text-sm text-white"
              >
                <option value="">-- Pilih Provinsi --</option>
                {provinces.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>

            {/* 2. Kota / Kabupaten */}
            <label className="block space-y-1">
              <span className="text-xs text-stone-300">
                2. Kota / Kabupaten {loadingLevel === 'kota' ? '(memuat...)' : ''}
              </span>
              <select
                value={selectedRegId}
                disabled={!selectedProvId || loadingLevel === 'kota'}
                onChange={(e) => setSelectedRegId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#0B1714] border border-emerald-900/70 text-sm text-white disabled:opacity-50"
              >
                <option value="">-- Pilih Kota / Kabupaten --</option>
                {regencies.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>

            {/* 3. Kecamatan */}
            <label className="block space-y-1">
              <span className="text-xs text-stone-300">
                3. Kecamatan (Opsional) {loadingLevel === 'kecamatan' ? '(memuat...)' : ''}
              </span>
              <select
                value={selectedDistId}
                disabled={!selectedRegId || loadingLevel === 'kecamatan'}
                onChange={(e) => setSelectedDistId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#0B1714] border border-emerald-900/70 text-sm text-white disabled:opacity-50"
              >
                <option value="">-- Semua / Pilih Kecamatan --</option>
                {districts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>

            {/* 4. Kampung / Desa / Kelurahan */}
            <label className="block space-y-1">
              <span className="text-xs text-stone-300">
                4. Kampung / Desa / Kelurahan (Opsional){' '}
                {loadingLevel === 'desa' ? '(memuat...)' : ''}
              </span>
              <select
                value={selectedVillId}
                disabled={!selectedDistId || loadingLevel === 'desa'}
                onChange={(e) => setSelectedVillId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#0B1714] border border-emerald-900/70 text-sm text-white disabled:opacity-50"
              >
                <option value="">-- Semua / Pilih Kampung / Desa --</option>
                {villages.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {hierarchyError && <p className="text-xs text-rose-300">{hierarchyError}</p>}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-xs text-stone-400">
              Koordinat dan zona waktu (WIB/WITA/WIT) akan disesuaikan otomatis.
            </p>
            <button
              type="button"
              disabled={!selectedRegId || applyingHierarchy}
              onClick={handleApplyHierarchy}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-800 hover:bg-emerald-700 disabled:opacity-50 text-xs font-medium text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              {applyingHierarchy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <MapPin className="w-3.5 h-3.5" />
              )}
              {applyingHierarchy ? 'Mencari Koordinat...' : 'Terapkan Wilayah Ini'}
            </button>
          </div>
        </div>
      )}

      {/* MODE 3: CUSTOM LOCATION NAME & MANUAL COORDINATES */}
      {mode === 'manual' && (
        <div className="p-4 rounded-lg bg-[#07110E] border border-emerald-900/60 space-y-3">
          <p className="text-xs text-stone-400">
            Masukkan nama kampung, desa, kecamatan, atau kota pilihan Anda sendiri beserta titik koordinatnya.
          </p>
          <label className="block space-y-1">
            <span className="text-xs text-stone-300">
              Nama Wilayah Tampilan (Kampung / Desa / Kecamatan / Kota)
            </span>
            <input
              type="text"
              value={config.locationName}
              onChange={(e) =>
                onPatch({
                  cityId: 'manual',
                  locationName: e.target.value,
                })
              }
              placeholder="Contoh: Kp. Sukamaju, Desa Cibiru, Kec. Cileunyi"
              className="w-full px-3 py-2 rounded-lg bg-[#0B1714] border border-emerald-900/60 text-sm text-white focus:outline-none focus:border-amber-400"
            />
          </label>
        </div>
      )}

      {/* Always-accessible Coordinate & Timezone Fine-Tuning */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
        <label className="block space-y-1">
          <span className="text-xs text-stone-400">Lintang (Latitude)</span>
          <input
            type="number"
            step="0.0001"
            value={config.lat}
            onChange={(e) =>
              onPatch({
                cityId: 'manual',
                lat: Number(e.target.value) || 0,
              })
            }
            className="w-full px-3 py-2 rounded-lg bg-[#07110E] border border-emerald-900/60 text-sm tabular-clock text-white"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-xs text-stone-400">Bujur (Longitude)</span>
          <input
            type="number"
            step="0.0001"
            value={config.lng}
            onChange={(e) =>
              onPatch({
                cityId: 'manual',
                lng: Number(e.target.value) || 0,
              })
            }
            className="w-full px-3 py-2 rounded-lg bg-[#07110E] border border-emerald-900/60 text-sm tabular-clock text-white"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-xs text-stone-400">Zona Waktu</span>
          <select
            value={config.tz}
            onChange={(e) => onPatch({ tz: Number(e.target.value) })}
            className="w-full px-3 py-2 rounded-lg bg-[#07110E] border border-emerald-900/60 text-sm text-white"
          >
            <option value={7}>WIB (UTC+7)</option>
            <option value={8}>WITA (UTC+8)</option>
            <option value={9}>WIT (UTC+9)</option>
          </select>
        </label>
      </div>
    </section>
  );
};
