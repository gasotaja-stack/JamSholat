import { Capacitor } from '@capacitor/core';
import {
  AccentColorId,
  AdminBarMode,
  ColorMode,
  DailyImamEntries,
  DayOfWeekKey,
  DisplaySizeOption,
  FivePrayerKey,
  JwsConfig,
  LayoutId,
  RemotePlayCommand,
  ScheduledMediaItem,
  ThemeId,
} from '../types/jws';
import { DEFAULT_CONFIG, STORAGE_KEY } from '../data/defaultConfig';
import {
  normalizeSlideDurations,
  normalizeSlideOrder,
  normalizeSlideTransition,
} from './slideBuilder';

const SYNC_CHANNEL_NAME = 'jam_sholat_digital_sync_v1';
const STB_LOCAL_SERVER_ORIGIN = 'http://127.0.0.1:8080';
export const SETTINGS_API_ENDPOINT = '/api/settings';
export const UPLOAD_UPDATE_API_ENDPOINT = '/api/upload-update';
export const STB_SETTINGS_UPDATED_EVENT = 'stb-settings-updated';

/**
 * Resolves the embedded LocalAdminServer API URL.
 * - Inside native Capacitor WebView (TV/STB), targets http://127.0.0.1:8080 directly
 *   so TV settings sync bi-directionally with LocalAdminServer's SharedPreferences.
 * - In remote browsers (HP accessing http://<STB-IP>:8080/#/admin) or web preview,
 *   uses relative paths on the current origin.
 */
export function resolveStbApiUrl(endpoint: string): string {
  try {
    if (Capacitor.isNativePlatform()) {
      return `${STB_LOCAL_SERVER_ORIGIN}${endpoint}`;
    }
  } catch {
    // Fallback to relative path when Capacitor runtime is unavailable (e.g. SSR/Node)
  }
  return endpoint;
}

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stripUnsafeKeys(obj: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!UNSAFE_KEYS.has(k)) {
      clean[k] = v;
    }
  }
  return clean;
}

function isSafeMediaOrLink(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/')) return true;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function normalizeDisplaySize(
  value: unknown,
  fallback: DisplaySizeOption
): DisplaySizeOption {
  if (value === 'sm' || value === 'md' || value === 'lg' || value === 'xl') {
    return value;
  }
  return fallback;
}

export function normalizeTheme(value: unknown): ThemeId {
  if (
    value === 'emerald' ||
    value === 'midnight' ||
    value === 'alabaster' ||
    value === 'kaabah' ||
    value === 'andalusia' ||
    value === 'aqsa' ||
    value === 'madinah' ||
    value === 'forest' ||
    value === 'glass-dark' ||
    value === 'glass-light' ||
    value === 'glass-clear' ||
    value === 'transparent'
  ) {
    return value;
  }
  return DEFAULT_CONFIG.theme;
}

export function normalizeColorMode(value: unknown, fallbackTheme: ThemeId): ColorMode {
  if (value === 'dark' || value === 'light' || value === 'auto') {
    return value;
  }
  if (fallbackTheme === 'alabaster' || fallbackTheme === 'madinah' || fallbackTheme === 'glass-light') {
    return 'light';
  }
  return DEFAULT_CONFIG.colorMode;
}

export function normalizeAdminBarMode(value: unknown): AdminBarMode {
  if (value === 'always' || value === 'hidden' || value === 'auto-hide') {
    return value;
  }
  return DEFAULT_CONFIG.adminBarMode;
}

export function normalizeGlassOpacity(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_CONFIG.glassOpacity;
  return Math.max(0, Math.min(100, Math.round(num)));
}

export function normalizeLayout(value: unknown): LayoutId {
  if (
    value === 'classic' ||
    value === 'sidebar' ||
    value === 'sidebar-right' ||
    value === 'top-strip' ||
    value === 'floating-glass' ||
    value === 'clock-focus'
  ) {
    return value;
  }
  return DEFAULT_CONFIG.layout;
}

export function normalizeAccentColor(value: unknown): AccentColorId {
  if (
    value === 'default' ||
    value === 'gold' ||
    value === 'emerald' ||
    value === 'sky' ||
    value === 'cyan' ||
    value === 'amber' ||
    value === 'rose' ||
    value === 'violet'
  ) {
    return value;
  }
  return DEFAULT_CONFIG.accentColor;
}

const VALID_DAY_KEYS = new Set<DayOfWeekKey>(['0', '1', '2', '3', '4', '5', '6']);
const VALID_FIVE_PRAYERS = new Set<FivePrayerKey>(['subuh', 'dzuhur', 'ashar', 'maghrib', 'isya']);

function normalizeScheduledMediaItem(raw: unknown): ScheduledMediaItem | null {
  if (!isPlainObject(raw)) return null;
  const clean = stripUnsafeKeys(raw);
  const id = typeof clean.id === 'string' && clean.id.trim() ? clean.id.trim() : '';
  const url = typeof clean.url === 'string' ? clean.url.trim() : '';
  if (!id || !url) return null;

  const mediaKind = clean.mediaKind === 'video' ? 'video' : 'audio';
  const sourceType =
    clean.sourceType === 'local' || clean.sourceType === 'youtube' || clean.sourceType === 'url'
      ? clean.sourceType
      : 'url';

  if (sourceType !== 'local' && !isSafeMediaOrLink(url)) {
    return null;
  }

  const triggerMode =
    clean.triggerMode === 'before-prayer' ||
      clean.triggerMode === 'after-prayer' ||
      clean.triggerMode === 'fixed-time'
      ? clean.triggerMode
      : 'fixed-time';

  const prayerKey = VALID_FIVE_PRAYERS.has(clean.prayerKey as FivePrayerKey)
    ? (clean.prayerKey as FivePrayerKey)
    : 'maghrib';

  const days = Array.isArray(clean.days)
    ? clean.days.filter((d): d is DayOfWeekKey => VALID_DAY_KEYS.has(d as DayOfWeekKey))
    : (['1', '2', '3', '4', '5', '6', '0'] as DayOfWeekKey[]);

  const rawVolume = Number(clean.volume);
  const volume = Number.isFinite(rawVolume) ? Math.max(0, Math.min(100, Math.round(rawVolume))) : 100;
  const rawOffset = Number(clean.offsetMinutes);
  const offsetMinutes = Number.isFinite(rawOffset)
    ? Math.max(1, Math.min(180, Math.round(rawOffset)))
    : 10;
  const rawMaxDur = Number(clean.maxDurationSeconds);
  const maxDurationSeconds = Number.isFinite(rawMaxDur)
    ? Math.max(5, Math.min(7200, Math.round(rawMaxDur)))
    : 300;

  return {
    id,
    title:
      typeof clean.title === 'string' && clean.title.trim()
        ? clean.title.trim()
        : mediaKind === 'video'
          ? 'Video Terjadwal'
          : 'Suara Terjadwal',
    mediaKind,
    sourceType,
    url,
    fileName: typeof clean.fileName === 'string' ? clean.fileName : undefined,
    enabled: clean.enabled !== false,
    triggerMode,
    timeHHMM:
      typeof clean.timeHHMM === 'string' && /^([01]?\d|2[0-3]):[0-5]\d$/.test(clean.timeHHMM.trim())
        ? clean.timeHHMM.trim()
        : '06:00',
    prayerKey,
    offsetMinutes,
    days,
    volume,
    playUntilEnd: sourceType === 'youtube' ? false : clean.playUntilEnd !== false,
    maxDurationSeconds,
  };
}

function normalizeRemotePlayCommand(raw: unknown): RemotePlayCommand | null {
  if (!isPlainObject(raw)) return null;
  const clean = stripUnsafeKeys(raw);
  if (typeof clean.id !== 'string' || !clean.id.trim()) return null;
  if (clean.action !== 'play' && clean.action !== 'stop') return null;
  const requestedAt = Number(clean.requestedAt);
  if (!Number.isFinite(requestedAt)) return null;
  return {
    id: clean.id,
    action: clean.action,
    itemId: typeof clean.itemId === 'string' ? clean.itemId : undefined,
    requestedAt,
  };
}

export function normalizeConfig(rawInput: Partial<JwsConfig> & Record<string, unknown>): JwsConfig {
  const parsed = stripUnsafeKeys(rawInput) as Partial<JwsConfig> & Record<string, unknown>;
  const fallbackHeaderSize: DisplaySizeOption =
    parsed.clockScale === 'normal' ? 'md' : DEFAULT_CONFIG.headerSize;

  const savedImam = parsed.imamSchedule as
    | (JwsConfig['imamSchedule'] & { entries?: Partial<DailyImamEntries> })
    | undefined;
  const dayKeys: DayOfWeekKey[] = ['0', '1', '2', '3', '4', '5', '6'];
  const byDay = {} as Record<DayOfWeekKey, DailyImamEntries>;

  for (const dk of dayKeys) {
    const fallbackDay = DEFAULT_CONFIG.imamSchedule.byDay[dk];
    const savedDay = savedImam?.byDay?.[dk] || savedImam?.entries || {};
    byDay[dk] = {
      ...fallbackDay,
      ...savedDay,
    };
  }

  const safeWallpapers = Array.isArray(parsed.wallpapers)
    ? parsed.wallpapers.filter(isSafeMediaOrLink)
    : DEFAULT_CONFIG.wallpapers;

  const safeYoutubeLiveUrl =
    typeof parsed.youtubeLiveUrl === 'string' && isSafeMediaOrLink(parsed.youtubeLiveUrl)
      ? parsed.youtubeLiveUrl
      : DEFAULT_CONFIG.youtubeLiveUrl;

  const youtubeLiveEnabled =
    typeof parsed.youtubeLiveEnabled === 'boolean'
      ? parsed.youtubeLiveEnabled
      : Boolean(safeYoutubeLiveUrl.trim());

  const rawVisible = isPlainObject(parsed.visiblePrayers)
    ? stripUnsafeKeys(parsed.visiblePrayers)
    : {};
  const resolvedShowImsak =
    typeof rawVisible.imsak === 'boolean'
      ? rawVisible.imsak
      : typeof parsed.showImsak === 'boolean'
        ? parsed.showImsak
        : DEFAULT_CONFIG.showImsak;
  const resolvedShowDhuha =
    typeof rawVisible.dhuha === 'boolean'
      ? rawVisible.dhuha
      : typeof parsed.showDhuha === 'boolean'
        ? parsed.showDhuha
        : DEFAULT_CONFIG.showDhuha;

  const visiblePrayers: JwsConfig['visiblePrayers'] = {
    imsak: resolvedShowImsak,
    subuh: typeof rawVisible.subuh === 'boolean' ? rawVisible.subuh : true,
    syuruq: typeof rawVisible.syuruq === 'boolean' ? rawVisible.syuruq : true,
    dhuha: resolvedShowDhuha,
    dzuhur: typeof rawVisible.dzuhur === 'boolean' ? rawVisible.dzuhur : true,
    ashar: typeof rawVisible.ashar === 'boolean' ? rawVisible.ashar : true,
    maghrib: typeof rawVisible.maghrib === 'boolean' ? rawVisible.maghrib : true,
    isya: typeof rawVisible.isya === 'boolean' ? rawVisible.isya : true,
  };

  const normalizedTheme = normalizeTheme(parsed.theme);

  return {
    ...DEFAULT_CONFIG,
    ...parsed,
    showImsak: resolvedShowImsak,
    showDhuha: resolvedShowDhuha,
    adminBarMode: normalizeAdminBarMode(parsed.adminBarMode),
    visiblePrayers,
    theme: normalizedTheme,
    colorMode: normalizeColorMode(parsed.colorMode, normalizedTheme),
    glassOpacity: normalizeGlassOpacity(parsed.glassOpacity),
    layout: normalizeLayout(parsed.layout),
    accentColor: normalizeAccentColor(parsed.accentColor),
    headerSize: normalizeDisplaySize(parsed.headerSize, fallbackHeaderSize),
    prayerTimeSize: normalizeDisplaySize(parsed.prayerTimeSize, DEFAULT_CONFIG.prayerTimeSize),
    runningTextSize: normalizeDisplaySize(parsed.runningTextSize, DEFAULT_CONFIG.runningTextSize),
    slideDurationMode: parsed.slideDurationMode === 'per-slide' ? 'per-slide' : 'uniform',
    slideDurations: normalizeSlideDurations(
      parsed.slideDurations,
      typeof parsed.slideDurationSeconds === 'number'
        ? parsed.slideDurationSeconds
        : DEFAULT_CONFIG.slideDurationSeconds
    ),
    slideTransition: normalizeSlideTransition(parsed.slideTransition),
    slideOrder: normalizeSlideOrder(parsed.slideOrder),
    showQuotesSlide: parsed.showQuotesSlide !== false,
    showVideosSlide: parsed.showVideosSlide !== false,
    wallpapers: safeWallpapers.length > 0 ? safeWallpapers : DEFAULT_CONFIG.wallpapers,
    dhuhaMode: parsed.dhuhaMode === 'manual' ? 'manual' : 'auto',
    dhuhaManualTime:
      typeof parsed.dhuhaManualTime === 'string' &&
        /^([01]?\d|2[0-3]):[0-5]\d$/.test(parsed.dhuhaManualTime.trim())
        ? parsed.dhuhaManualTime
          .trim()
          .split(':')
          .map((part) => part.padStart(2, '0'))
          .join(':')
        : DEFAULT_CONFIG.dhuhaManualTime,
    youtubeLiveEnabled,
    youtubeLiveMuted: parsed.youtubeLiveMuted === true,
    youtubeLiveUrl: safeYoutubeLiveUrl,
    corrections: {
      ...DEFAULT_CONFIG.corrections,
      ...(isPlainObject(parsed.corrections)
        ? (stripUnsafeKeys(parsed.corrections) as Partial<JwsConfig['corrections']>)
        : {}),
    },
    iqomahMinutes: {
      ...DEFAULT_CONFIG.iqomahMinutes,
      ...(isPlainObject(parsed.iqomahMinutes)
        ? (stripUnsafeKeys(parsed.iqomahMinutes) as Partial<JwsConfig['iqomahMinutes']>)
        : {}),
    },
    finance: {
      ...DEFAULT_CONFIG.finance,
      ...(isPlainObject(parsed.finance)
        ? (stripUnsafeKeys(parsed.finance) as Partial<JwsConfig['finance']>)
        : {}),
    },
    friday: {
      ...DEFAULT_CONFIG.friday,
      ...(isPlainObject(parsed.friday)
        ? (stripUnsafeKeys(parsed.friday) as Partial<JwsConfig['friday']>)
        : {}),
    },
    imamSchedule: {
      enabled: savedImam?.enabled ?? DEFAULT_CONFIG.imamSchedule.enabled,
      title: savedImam?.title ?? DEFAULT_CONFIG.imamSchedule.title,
      byDay,
    },
    videoSlides: Array.isArray(parsed.videoSlides) ? parsed.videoSlides : [],
    scheduledMedia: Array.isArray(parsed.scheduledMedia)
      ? parsed.scheduledMedia
        .map(normalizeScheduledMediaItem)
        .filter((item): item is ScheduledMediaItem => item !== null)
      : [],
    remotePlayCommand: normalizeRemotePlayCommand(parsed.remotePlayCommand),
  };
}

export function loadSavedConfig(): JwsConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw);
    if (!isPlainObject(parsed)) return DEFAULT_CONFIG;
    return normalizeConfig(parsed);
  } catch {
    return DEFAULT_CONFIG;
  }
}

export function saveConfigToStorage(
  config: JwsConfig,
  options?: { broadcast?: boolean }
): boolean {
  const shouldBroadcast = options?.broadcast ?? true;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    if (shouldBroadcast && typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
      channel.postMessage({ type: 'CONFIG_UPDATED', timestamp: Date.now() });
      channel.close();
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Fetches settings from GET /api/settings (e.g. Android STB embedded server).
 * Returns null if the endpoint is unavailable, returns non-JSON, or returns an empty object,
 * allowing callers to cleanly fall back to localStorage.
 */
export async function fetchSettingsFromApi(timeoutMs = 5000): Promise<JwsConfig | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(resolveStbApiUrl(SETTINGS_API_ENDPOINT), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return null;

    const contentType = res.headers.get('content-type') || '';
    if (contentType && !contentType.toLowerCase().includes('application/json')) {
      return null;
    }

    const data: unknown = await res.json();
    if (!isPlainObject(data) || Object.keys(data).length === 0) {
      return null;
    }

    const normalized = normalizeConfig(data);
    saveConfigToStorage(normalized, { broadcast: false });
    return normalized;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Sends settings to POST /api/settings alongside localStorage persistence.
 */
export async function postSettingsToApi(
  settings: JwsConfig,
  timeoutMs = 6000
): Promise<{ ok: boolean; status?: number }> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(resolveStbApiUrl(SETTINGS_API_ENDPOINT), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings),
      signal: controller.signal,
    });
    return { ok: res.ok, status: res.status };
  } catch {
    return { ok: false };
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Parses an optional payload carried by CustomEvent('stb-settings-updated', { detail }).
 * Returns null when the event is a signal-only trigger with no payload.
 */
export function parseStbEventDetail(detail: unknown): JwsConfig | null {
  try {
    let raw: unknown = detail;
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (!trimmed) return null;
      raw = JSON.parse(trimmed);
    }
    if (!isPlainObject(raw) || Object.keys(raw).length === 0) {
      return null;
    }
    return normalizeConfig(raw);
  } catch {
    return null;
  }
}

export function subscribeConfigSync(onSync: (nextConfig: JwsConfig) => void): () => void {
  const handleStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY || e.key === null) {
      onSync(loadSavedConfig());
    }
  };

  window.addEventListener('storage', handleStorage);

  let channel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
      channel.onmessage = (event) => {
        if (event.data?.type === 'CONFIG_UPDATED') {
          onSync(loadSavedConfig());
        }
      };
    } catch {
      channel = null;
    }
  }

  return () => {
    window.removeEventListener('storage', handleStorage);
    if (channel) {
      channel.close();
    }
  };
}
