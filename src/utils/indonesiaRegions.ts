import { INDONESIAN_CITIES } from '../data/indonesianCities';
import { buildQueryString, fetchExternalJson } from './externalFetch';

export type AdminLevel = 'all' | 'kota' | 'kecamatan' | 'desa';

export interface WilayahOption {
  id: string;
  name: string;
}

export interface RegionSearchResult {
  id: string;
  name: string;
  level: Exclude<AdminLevel, 'all'>;
  levelLabel: string;
  sublabel: string;
  fullName: string;
  lat: number;
  lng: number;
  tz: number;
}

const WITA_PROVINCES = [
  'kalimantan selatan',
  'kalimantan timur',
  'kalimantan utara',
  'bali',
  'nusa tenggara barat',
  'nusa tenggara timur',
  'sulawesi utara',
  'gorontalo',
  'sulawesi tengah',
  'sulawesi barat',
  'sulawesi selatan',
  'sulawesi tenggara',
];

const WIT_PROVINCES = [
  'maluku',
  'maluku utara',
  'papua',
  'papua barat',
  'papua barat daya',
  'papua tengah',
  'papua pegunungan',
  'papua selatan',
];

export function resolveIndonesianTimezone(province: string, lng: number): number {
  const norm = province.toLowerCase();
  if (WIT_PROVINCES.some((p) => norm.includes(p))) return 9;
  if (WITA_PROVINCES.some((p) => norm.includes(p))) return 8;
  if (norm.trim().length > 0) {
    // Check known WIB provinces explicitly before falling back to longitude
    const wibKeywords = [
      'aceh',
      'sumatera',
      'sumatra',
      'riau',
      'jambi',
      'bengkulu',
      'lampung',
      'bangka',
      'jakarta',
      'banten',
      'jawa',
      'yogyakarta',
      'kalimantan barat',
      'kalimantan tengah',
    ];
    if (wibKeywords.some((k) => norm.includes(k))) return 7;
  }
  if (lng >= 126.5) return 9;
  if (lng >= 114.5) return 8;
  return 7;
}

function toTitleCase(input: string): string {
  const lowerWords = new Set(['di', 'dan', 'ke', 'dari']);
  const upperWords = new Set(['dki', 'diy', 'ntb', 'ntt']);
  return input
    .toLowerCase()
    .split(/\s+/)
    .map((word, idx) => {
      if (upperWords.has(word)) return word.toUpperCase();
      if (idx > 0 && lowerWords.has(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

interface NominatimAddress {
  village?: string;
  hamlet?: string;
  suburb?: string;
  neighbourhood?: string;
  quarter?: string;
  city_district?: string;
  district?: string;
  subdistrict?: string;
  municipality?: string;
  town?: string;
  city?: string;
  county?: string;
  regency?: string;
  state?: string;
}

interface NominatimItem {
  place_id: number;
  lat: string;
  lon: string;
  name?: string;
  display_name: string;
  type?: string;
  addresstype?: string;
  address?: NominatimAddress;
}

function classifyNominatimItem(item: NominatimItem): {
  level: Exclude<AdminLevel, 'all'>;
  levelLabel: string;
  primaryName: string;
  sublabel: string;
  province: string;
} {
  const addr = item.address || {};
  const province = addr.state || '';
  const cityOrRegency = addr.city || addr.regency || addr.county || addr.town || '';
  const kecamatan = addr.city_district || addr.district || addr.subdistrict || addr.municipality || '';
  const desa = addr.village || addr.hamlet || addr.suburb || addr.quarter || addr.neighbourhood || '';

  const addrType = (item.addresstype || item.type || '').toLowerCase();

  let level: Exclude<AdminLevel, 'all'> = 'kota';
  let levelLabel = 'Kota / Kab';

  if (
    ['village', 'hamlet', 'suburb', 'neighbourhood', 'quarter', 'isolated_dwelling'].includes(addrType) ||
    (desa && item.name && desa.toLowerCase() === item.name.toLowerCase())
  ) {
    level = 'desa';
    levelLabel = 'Kampung / Desa';
  } else if (
    ['city_district', 'district', 'subdistrict', 'municipality'].includes(addrType) ||
    (kecamatan && item.name && kecamatan.toLowerCase() === item.name.toLowerCase())
  ) {
    level = 'kecamatan';
    levelLabel = 'Kecamatan';
  } else {
    level = 'kota';
    levelLabel = 'Kota / Kab';
  }

  const primaryName =
    item.name ||
    (level === 'desa' ? desa : level === 'kecamatan' ? kecamatan : cityOrRegency) ||
    item.display_name.split(',')[0];

  const parts: string[] = [];
  if (level === 'desa' && kecamatan && kecamatan.toLowerCase() !== primaryName.toLowerCase()) {
    parts.push(`Kec. ${kecamatan.replace(/^Kecamatan\s+/i, '')}`);
  }
  if (cityOrRegency && cityOrRegency.toLowerCase() !== primaryName.toLowerCase()) {
    parts.push(cityOrRegency);
  }
  if (province && province.toLowerCase() !== primaryName.toLowerCase()) {
    parts.push(province);
  }

  return {
    level,
    levelLabel,
    primaryName,
    sublabel: parts.join(', ') || 'Indonesia',
    province,
  };
}

interface OpenMeteoGeoItem {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  admin1?: string;
  admin2?: string;
  admin3?: string;
  country_code?: string;
}

interface OpenMeteoGeoResponse {
  results?: OpenMeteoGeoItem[];
}

function normalizeRegionToken(input: string): string {
  return input
    .toLowerCase()
    .replace(/^(kabupaten|kab\.?|kota|administrasi|kecamatan|kec\.?|desa|kelurahan|provinsi)\s+/gi, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveOfflineCityFallback(parts: {
  province?: string;
  regency?: string;
}): { lat: number; lng: number; tz: number; matchedLevel: string } | null {
  const regNorm = normalizeRegionToken(parts.regency || '');
  const provNorm = normalizeRegionToken(parts.province || '');

  if (regNorm) {
    const exactReg = INDONESIAN_CITIES.find((c) => {
      const cn = normalizeRegionToken(c.name);
      return cn === regNorm || cn.includes(regNorm) || regNorm.includes(cn);
    });
    if (exactReg) {
      return {
        lat: exactReg.lat,
        lng: exactReg.lng,
        tz: exactReg.tz,
        matchedLevel: `${exactReg.name} (offline)`,
      };
    }
  }

  if (provNorm) {
    const byProv = INDONESIAN_CITIES.find((c) => {
      const pn = normalizeRegionToken(c.province);
      return pn === provNorm || pn.includes(provNorm) || provNorm.includes(pn);
    });
    if (byProv) {
      return {
        lat: byProv.lat,
        lng: byProv.lng,
        tz: byProv.tz,
        matchedLevel: `${byProv.province} (offline)`,
      };
    }
  }

  return null;
}

export async function searchIndonesianLocations(
  query: string,
  levelFilter: AdminLevel = 'all',
  signal?: AbortSignal
): Promise<RegionSearchResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const qs = buildQueryString({
    q: trimmed,
    format: 'jsonv2',
    addressdetails: '1',
    countrycodes: 'id',
    'accept-language': 'id',
    limit: '15',
  });

  let data: NominatimItem[] = [];
  let nomFailed = false;
  try {
    data = await fetchExternalJson<NominatimItem[]>(
      `https://nominatim.openstreetmap.org/search?${qs}`,
      {
        signal,
        headers: {
          Accept: 'application/json',
        },
      }
    );
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    nomFailed = true;
  }

  const seen = new Set<string>();
  const results: RegionSearchResult[] = [];

  for (const item of data) {
    const lat = Number(parseFloat(item.lat).toFixed(4));
    const lng = Number(parseFloat(item.lon).toFixed(4));
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

    const info = classifyNominatimItem(item);
    if (levelFilter !== 'all' && info.level !== levelFilter) {
      continue;
    }

    const dedupeKey = `${info.primaryName.toLowerCase()}|${info.sublabel.toLowerCase()}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const tz = resolveIndonesianTimezone(info.province, lng);
    const fullName = info.sublabel && info.sublabel !== 'Indonesia'
      ? `${info.primaryName}, ${info.sublabel}`
      : info.primaryName;

    results.push({
      id: `nom-${item.place_id}`,
      name: info.primaryName,
      level: info.level,
      levelLabel: info.levelLabel,
      sublabel: info.sublabel,
      fullName,
      lat,
      lng,
      tz,
    });
  }

  // Fallback ke Open-Meteo Geocoding API jika Nominatim gagal atau kosong
  if (results.length === 0) {
    try {
      const omQs = buildQueryString({
        name: trimmed,
        count: '12',
        language: 'id',
        format: 'json',
        countryCode: 'ID',
      });
      const omRes = await fetchExternalJson<OpenMeteoGeoResponse>(
        `https://geocoding-api.open-meteo.com/v1/search?${omQs}`,
        { signal }
      );
      for (const item of omRes.results || []) {
        const lat = Number(Number(item.latitude).toFixed(4));
        const lng = Number(Number(item.longitude).toFixed(4));
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        const province = item.admin1 || '';
        const subParts = [item.admin2, province].filter(
          (p): p is string => Boolean(p && p.toLowerCase() !== item.name.toLowerCase())
        );
        const sublabel = subParts.join(', ') || 'Indonesia';
        const dedupeKey = `${item.name.toLowerCase()}|${sublabel.toLowerCase()}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        const tz = resolveIndonesianTimezone(province, lng);
        results.push({
          id: `om-${item.id}`,
          name: item.name,
          level: levelFilter === 'all' ? 'kota' : levelFilter,
          levelLabel: 'Wilayah',
          sublabel,
          fullName: sublabel !== 'Indonesia' ? `${item.name}, ${sublabel}` : item.name,
          lat,
          lng,
          tz,
        });
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      if (nomFailed) {
        throw err;
      }
    }
  }

  return results;
}

// Official Indonesian Administrative Hierarchy API (38 Provinces -> Regencies -> Districts -> Villages)
const WILAYAH_BASES = [
  'https://emsifa.github.io/api-wilayah-indonesia/api',
  'https://www.emsifa.com/api-wilayah-indonesia/api',
];

const wilayahCache = new Map<string, WilayahOption[]>();

async function fetchWilayahJson(endpoint: string, signal?: AbortSignal): Promise<WilayahOption[]> {
  const cached = wilayahCache.get(endpoint);
  if (cached) return cached;

  let lastError: unknown = null;
  for (const base of WILAYAH_BASES) {
    try {
      const raw = await fetchExternalJson<{ id: string; name: string }[]>(`${base}/${endpoint}`, {
        signal,
      });
      const formatted = raw.map((item) => ({
        id: String(item.id),
        name: toTitleCase(item.name),
      }));
      wilayahCache.set(endpoint, formatted);
      return formatted;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      lastError = err;
    }
  }
  throw lastError || new Error('Gagal memuat data wilayah Indonesia');
}

export function fetchProvinces(signal?: AbortSignal): Promise<WilayahOption[]> {
  return fetchWilayahJson('provinces.json', signal);
}

export function fetchRegencies(provinceId: string, signal?: AbortSignal): Promise<WilayahOption[]> {
  return fetchWilayahJson(`regencies/${provinceId}.json`, signal);
}

export function fetchDistricts(regencyId: string, signal?: AbortSignal): Promise<WilayahOption[]> {
  return fetchWilayahJson(`districts/${regencyId}.json`, signal);
}

export function fetchVillages(districtId: string, signal?: AbortSignal): Promise<WilayahOption[]> {
  return fetchWilayahJson(`villages/${districtId}.json`, signal);
}

/**
 * Resolves exact coordinates for a cascading selection (Provinsi -> Kota/Kab -> Kecamatan -> Desa/Kampung),
 * automatically falling back from Nominatim -> Open-Meteo Geocoding -> Built-in Indonesian Cities
 * so regional selection works reliably even on older Android 6 WebViews or offline STBs.
 */
export async function geocodeIndonesianHierarchy(parts: {
  province?: string;
  regency?: string;
  district?: string;
  village?: string;
}): Promise<{ lat: number; lng: number; tz: number; matchedLevel: string } | null> {
  const cleanRegency = (parts.regency || '').replace(/^(Kabupaten|Kota)\s+/i, '');
  const candidates: { query: string; shortName: string; label: string }[] = [];

  if (parts.village && parts.district && cleanRegency) {
    candidates.push({
      query: `${parts.village}, ${parts.district}, ${cleanRegency}, Indonesia`,
      shortName: parts.village,
      label: `Desa/Kampung ${parts.village}`,
    });
  }
  if (parts.district && cleanRegency) {
    candidates.push({
      query: `${parts.district}, ${cleanRegency}, ${parts.province || ''}, Indonesia`,
      shortName: parts.district,
      label: `Kecamatan ${parts.district}`,
    });
  }
  if (cleanRegency) {
    candidates.push({
      query: `${parts.regency || cleanRegency}, ${parts.province || ''}, Indonesia`,
      shortName: cleanRegency,
      label: parts.regency || cleanRegency,
    });
  }
  if (parts.province) {
    candidates.push({
      query: `${parts.province}, Indonesia`,
      shortName: parts.province,
      label: parts.province,
    });
  }

  // 1. Coba Nominatim (dengan auto-proxy pada STB Android 6)
  for (const cand of candidates) {
    try {
      const qs = buildQueryString({
        q: cand.query,
        format: 'jsonv2',
        countrycodes: 'id',
        limit: '1',
      });
      const items = await fetchExternalJson<NominatimItem[]>(
        `https://nominatim.openstreetmap.org/search?${qs}`
      );
      if (Array.isArray(items) && items.length > 0) {
        const lat = Number(parseFloat(items[0].lat).toFixed(4));
        const lng = Number(parseFloat(items[0].lon).toFixed(4));
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          return {
            lat,
            lng,
            tz: resolveIndonesianTimezone(parts.province || '', lng),
            matchedLevel: cand.label,
          };
        }
      }
    } catch {
      // Lanjut ke kandidat berikutnya
    }
  }

  // 2. Fallback ke Open-Meteo Geocoding API (cepat & jarang rate-limit)
  const provNorm = normalizeRegionToken(parts.province || '');
  for (const cand of candidates) {
    try {
      const omQs = buildQueryString({
        name: cand.shortName,
        count: '5',
        language: 'id',
        format: 'json',
        countryCode: 'ID',
      });
      const omRes = await fetchExternalJson<OpenMeteoGeoResponse>(
        `https://geocoding-api.open-meteo.com/v1/search?${omQs}`
      );
      const list = omRes.results || [];
      if (list.length > 0) {
        const best =
          (provNorm
            ? list.find((it) => normalizeRegionToken(it.admin1 || '').includes(provNorm))
            : undefined) || list[0];
        const lat = Number(Number(best.latitude).toFixed(4));
        const lng = Number(Number(best.longitude).toFixed(4));
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          return {
            lat,
            lng,
            tz: resolveIndonesianTimezone(parts.province || best.admin1 || '', lng),
            matchedLevel: cand.label,
          };
        }
      }
    } catch {
      // Lanjut ke kandidat berikutnya
    }
  }

  // 3. Fallback offline ke daftar kota Indonesia bawaan agar selalu bisa diterapkan
  return resolveOfflineCityFallback({
    province: parts.province,
    regency: parts.regency,
  });
}
