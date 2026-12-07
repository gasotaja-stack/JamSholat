import { Capacitor } from '@capacitor/core';
import {
  AccentColorId,
  AdminBarMode,
  ArabicFontId,
  ClockFontId,
  ColorMode,
  CustomThemeColors,
  DailyImamEntries,
  DayOfWeekKey,
  DisplaySizeOption,
  FivePrayerKey,
  JwsConfig,
  LayoutId,
  PrayerKey,
  PrayerTimeMode,
  RemotePlayCommand,
  ScheduledMediaItem,
  ThemeId,
  UiFontId,
} from '../types/jws';
import {
  AccountMutationPayload,
  AdminAccount,
  normalizeAccount,
} from '../types/accounts';
import { DEFAULT_CONFIG, STORAGE_KEY } from '../data/defaultConfig';
import {
  normalizeSlideDurations,
  normalizeSlideOrder,
  normalizeSlideTransition,
} from './slideBuilder';

const SYNC_CHANNEL_NAME = 'jam_sholat_digital_sync_v1';
export const DEFAULT_STB_HTTP_PORT = 18573;
export const DEFAULT_STB_DISCOVERY_PORT = 18574;
const STB_WIFI_HOST_STORAGE_KEY = 'jasma_admin_stb_wifi_host_v1';

declare global {
  interface Window {
    __JASMA_STB_PORT__?: number;
  }
}

export function getStbLocalServerOrigin(): string {
  try {
    if (typeof window !== 'undefined') {
      const livePort = window.__JASMA_STB_PORT__;
      if (typeof livePort === 'number' && livePort >= 1024 && livePort <= 65535) {
        return `http://127.0.0.1:${livePort}`;
      }
    }
    if (typeof navigator !== 'undefined' && navigator.userAgent) {
      const match = navigator.userAgent.match(/JasmaStbPort\/(\d{4,5})/);
      if (match) {
        const parsed = Number(match[1]);
        if (parsed >= 1024 && parsed <= 65535) {
          return `http://127.0.0.1:${parsed}`;
        }
      }
    }
  } catch {
    // Ignore
  }
  return `http://127.0.0.1:${DEFAULT_STB_HTTP_PORT}`;
}
const STB_ADMIN_PIN_STORAGE_KEY = 'jasma_admin_pin_v1';
const STB_ADMIN_SESSION_STORAGE_KEY = 'jasma_admin_session_v1';
export const SETTINGS_API_ENDPOINT = '/api/settings';
export const AUTH_API_ENDPOINT = '/api/auth';
export const LOGIN_API_ENDPOINT = '/api/login';
export const LOGOUT_API_ENDPOINT = '/api/logout';
export const ME_API_ENDPOINT = '/api/me';
export const ACCOUNTS_API_ENDPOINT = '/api/accounts';
export const UPLOAD_UPDATE_API_ENDPOINT = '/api/upload-update';
export const STB_SETTINGS_UPDATED_EVENT = 'stb-settings-updated';

/**
 * Returns true when running inside the dedicated standalone `Jasma Admin` Android APK
 * (or previewed with `?mode=admin-app` in a desktop browser).
 */
export function isAdminOnlyApp(): boolean {
  try {
    if (typeof navigator !== 'undefined' && /JasmaAdminApp/i.test(navigator.userAgent)) {
      return true;
    }
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('mode') === 'admin-app') {
        return true;
      }
    }
  } catch {
    // Ignore when running in non-browser environment
  }
  return false;
}

/**
 * Normalizes a user-entered STB Wi-Fi host/IP (e.g. "192.168.1.25" -> "http://192.168.1.25:18573").
 * Returns empty string if input is blank or invalid.
 */
export function normalizeStbWifiHost(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    const defaultPort = parsed.protocol === 'http:' && !parsed.port ? `:${DEFAULT_STB_HTTP_PORT}` : '';
    return `${parsed.protocol}//${parsed.hostname}${parsed.port ? `:${parsed.port}` : defaultPort}`;
  } catch {
    return '';
  }
}

export function loadSavedStbWifiHost(): string {
  try {
    const raw = localStorage.getItem(STB_WIFI_HOST_STORAGE_KEY) || '';
    return normalizeStbWifiHost(raw);
  } catch {
    return '';
  }
}

export function saveStbWifiHost(rawHost: string): string {
  const normalized = normalizeStbWifiHost(rawHost);
  try {
    if (normalized) {
      localStorage.setItem(STB_WIFI_HOST_STORAGE_KEY, normalized);
    } else {
      localStorage.removeItem(STB_WIFI_HOST_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
  return normalized;
}

export function loadSavedAdminPin(): string {
  try {
    const raw = localStorage.getItem(STB_ADMIN_PIN_STORAGE_KEY) || '';
    return raw.replace(/\D/g, '').slice(0, 6);
  } catch {
    return '';
  }
}

export function saveAdminPin(rawPin: string): string {
  const cleaned = rawPin.replace(/\D/g, '').slice(0, 6);
  try {
    if (cleaned) {
      localStorage.setItem(STB_ADMIN_PIN_STORAGE_KEY, cleaned);
    } else {
      localStorage.removeItem(STB_ADMIN_PIN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
  return cleaned;
}

export interface SavedAdminSession {
  token: string;
  user: AdminAccount;
  via: 'wifi' | 'ble';
  wifiHost?: string;
}

export function loadSavedAdminSession(): SavedAdminSession | null {
  try {
    const raw = localStorage.getItem(STB_ADMIN_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const user = normalizeAccount(parsed.user);
    if (!user) return null;
    return {
      token: typeof parsed.token === 'string' ? parsed.token : '',
      user,
      via: parsed.via === 'ble' ? 'ble' : 'wifi',
      wifiHost: typeof parsed.wifiHost === 'string' ? parsed.wifiHost : undefined,
    };
  } catch {
    return null;
  }
}

export function saveAdminSession(session: SavedAdminSession | null): void {
  try {
    if (!session) {
      localStorage.removeItem(STB_ADMIN_SESSION_STORAGE_KEY);
    } else {
      localStorage.setItem(STB_ADMIN_SESSION_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore
  }
}

export function clearAdminSession(): void {
  saveAdminSession(null);
}

export function hasLocalSavedConfig(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw || !raw.trim()) return false;
    const parsed = JSON.parse(raw);
    return isPlainObject(parsed) && Object.keys(parsed).length > 0;
  } catch {
    return false;
  }
}

export function buildAdminAuthHeaders(
  explicitPin?: string,
  explicitToken?: string
): Record<string, string> {
  const headers: Record<string, string> = {};
  const session = loadSavedAdminSession();
  const token = (explicitToken !== undefined ? explicitToken : session?.token || '').trim();
  if (token) {
    headers['X-Admin-Token'] = token;
  }
  const pin = (explicitPin !== undefined ? explicitPin : loadSavedAdminPin()).trim();
  if (pin) {
    headers['X-Admin-Pin'] = pin;
  }
  return headers;
}

/**
 * Resolves the embedded LocalAdminServer API URL.
 * - Inside dedicated Jasma Admin APK: targets the configured STB Wi-Fi host (http://<IP-STB>:18573),
 *   or returns empty string if no Wi-Fi IP is configured yet.
 * - Inside native STB Capacitor WebView (TV/STB): targets http://127.0.0.1:<activePort> directly
 *   so TV settings sync bi-directionally with LocalAdminServer's SharedPreferences.
 * - In remote browsers (HP accessing http://<STB-IP>:<port>/#/admin) or web preview:
 *   uses relative paths on the current origin.
 */
export function resolveStbApiUrl(endpoint: string, explicitHost?: string): string {
  if (explicitHost !== undefined) {
    const normalized = normalizeStbWifiHost(explicitHost);
    return normalized ? `${normalized}${endpoint}` : '';
  }
  if (isAdminOnlyApp()) {
    const wifiHost = loadSavedStbWifiHost();
    return wifiHost ? `${wifiHost}${endpoint}` : '';
  }
  try {
    if (Capacitor.isNativePlatform()) {
      return `${getStbLocalServerOrigin()}${endpoint}`;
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
  if (/^rtsps?:\/\/[^\s/]+/i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:' ||
      parsed.protocol === 'rtsp:' ||
      parsed.protocol === 'rtsps:'
    );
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

function normalizeHexColor(value: unknown, fallback: string): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(trimmed) || /^#[0-9a-fA-F]{3}$/.test(trimmed)) {
      return trimmed;
    }
  }
  return fallback;
}

export function normalizeCustomColors(value: unknown): CustomThemeColors {
  const def = DEFAULT_CONFIG.customColors;
  if (!isPlainObject(value)) {
    return { ...def };
  }
  const clean = stripUnsafeKeys(value);
  return {
    enabled: clean.enabled === true,
    bgColor: normalizeHexColor(clean.bgColor, def.bgColor),
    surfaceColor: normalizeHexColor(clean.surfaceColor, def.surfaceColor),
    textColor: normalizeHexColor(clean.textColor, def.textColor),
    mutedTextColor: normalizeHexColor(clean.mutedTextColor, def.mutedTextColor),
    accentColor: normalizeHexColor(clean.accentColor, def.accentColor),
    marqueeBgColor: normalizeHexColor(clean.marqueeBgColor, def.marqueeBgColor),
    marqueeTextColor: normalizeHexColor(clean.marqueeTextColor, def.marqueeTextColor),
    phaseBgColor: normalizeHexColor(clean.phaseBgColor, def.phaseBgColor),
    phaseTextColor: normalizeHexColor(clean.phaseTextColor, def.phaseTextColor),
    phaseAccentColor: normalizeHexColor(clean.phaseAccentColor, def.phaseAccentColor),
  };
}

export function normalizeUiFont(value: unknown): UiFontId {
  if (
    value === 'jakarta' ||
    value === 'inter' ||
    value === 'poppins' ||
    value === 'serif' ||
    value === 'playfair' ||
    value === 'mono'
  ) {
    return value;
  }
  return DEFAULT_CONFIG.uiFont;
}

export function normalizeClockFont(value: unknown): ClockFontId {
  if (value === 'mono' || value === 'orbitron' || value === 'jakarta' || value === 'serif') {
    return value;
  }
  return DEFAULT_CONFIG.clockFont;
}

const ALL_PRAYER_KEYS: PrayerKey[] = [
  'imsak',
  'subuh',
  'syuruq',
  'dhuha',
  'dzuhur',
  'ashar',
  'maghrib',
  'isya',
];

function normalizeHHMM(value: unknown, fallback: string): string {
  if (typeof value === 'string' && /^([01]?\d|2[0-3]):[0-5]\d$/.test(value.trim())) {
    return value
      .trim()
      .split(':')
      .map((part) => part.padStart(2, '0'))
      .join(':');
  }
  return fallback;
}

export function normalizePrayerTimeModes(
  rawModes: unknown,
  legacyDhuhaMode: unknown
): Record<PrayerKey, PrayerTimeMode> {
  const clean = isPlainObject(rawModes) ? stripUnsafeKeys(rawModes) : {};
  const result = { ...DEFAULT_CONFIG.prayerTimeModes };
  for (const key of ALL_PRAYER_KEYS) {
    if (clean[key] === 'manual' || clean[key] === 'auto') {
      result[key] = clean[key] as PrayerTimeMode;
    } else if (key === 'dhuha' && legacyDhuhaMode === 'manual') {
      result.dhuha = 'manual';
    }
  }
  return result;
}

export function normalizePrayerManualTimes(
  rawTimes: unknown,
  legacyDhuhaManualTime: unknown
): Record<PrayerKey, string> {
  const clean = isPlainObject(rawTimes) ? stripUnsafeKeys(rawTimes) : {};
  const result = { ...DEFAULT_CONFIG.prayerManualTimes };
  for (const key of ALL_PRAYER_KEYS) {
    if (typeof clean[key] === 'string') {
      result[key] = normalizeHHMM(clean[key], DEFAULT_CONFIG.prayerManualTimes[key]);
    } else if (key === 'dhuha' && typeof legacyDhuhaManualTime === 'string') {
      result.dhuha = normalizeHHMM(legacyDhuhaManualTime, DEFAULT_CONFIG.dhuhaManualTime);
    }
  }
  return result;
}

export function normalizeArabicFont(value: unknown): ArabicFontId {
  if (
    value === 'amiri' ||
    value === 'scheherazade' ||
    value === 'noto-naskh' ||
    value === 'traditional'
  ) {
    return value;
  }
  return DEFAULT_CONFIG.arabicFont;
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
  const prayerTimeModes = normalizePrayerTimeModes(parsed.prayerTimeModes, parsed.dhuhaMode);
  const prayerManualTimes = normalizePrayerManualTimes(
    parsed.prayerManualTimes,
    parsed.dhuhaManualTime
  );

  // Pulihkan otomatis teks Arab yang sebelumnya rusak (U+FFFD '') akibat bug charset NanoHTTPD
  const defaultQuotesById = new Map(DEFAULT_CONFIG.quotes.map((q) => [q.id, q]));
  const normalizedQuotes = Array.isArray(parsed.quotes)
    ? parsed.quotes.map((item) => {
        if (!isPlainObject(item)) return item;
        const cleanItem = stripUnsafeKeys(item);
        const arabic = typeof cleanItem.arabic === 'string' ? cleanItem.arabic : '';
        if (arabic.includes('\uFFFD')) {
          const id = typeof cleanItem.id === 'string' ? cleanItem.id : '';
          const translation = typeof cleanItem.translation === 'string' ? cleanItem.translation.trim() : '';
          const matchedDefault =
            defaultQuotesById.get(id) ||
            DEFAULT_CONFIG.quotes.find((dq) => dq.translation.trim() === translation);
          return {
            ...cleanItem,
            arabic: matchedDefault ? matchedDefault.arabic : arabic.replace(/\uFFFD+/g, '').trim(),
          };
        }
        return cleanItem;
      })
    : DEFAULT_CONFIG.quotes;

  return {
    ...DEFAULT_CONFIG,
    ...parsed,
    quotes: normalizedQuotes as JwsConfig['quotes'],
    showImsak: resolvedShowImsak,
    showDhuha: resolvedShowDhuha,
    adminBarMode: normalizeAdminBarMode(parsed.adminBarMode),
    visiblePrayers,
    theme: normalizedTheme,
    colorMode: normalizeColorMode(parsed.colorMode, normalizedTheme),
    glassOpacity: normalizeGlassOpacity(parsed.glassOpacity),
    layout: normalizeLayout(parsed.layout),
    accentColor: normalizeAccentColor(parsed.accentColor),
    customColors: normalizeCustomColors(parsed.customColors),
    uiFont: normalizeUiFont(parsed.uiFont),
    clockFont: normalizeClockFont(parsed.clockFont),
    arabicFont: normalizeArabicFont(parsed.arabicFont),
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
    dhuhaMode: prayerTimeModes.dhuha,
    dhuhaManualTime: prayerManualTimes.dhuha,
    prayerTimeModes,
    prayerManualTimes,
    youtubeLiveEnabled,
    youtubeLiveMuted: parsed.youtubeLiveMuted === true,
    youtubeLiveUrl: safeYoutubeLiveUrl,
    bleAdminEnabled: parsed.bleAdminEnabled !== false,
    bleDeviceName:
      typeof parsed.bleDeviceName === 'string' && parsed.bleDeviceName.trim()
        ? parsed.bleDeviceName.trim().slice(0, 20)
        : DEFAULT_CONFIG.bleDeviceName,
    bleAdminPin:
      typeof parsed.bleAdminPin === 'string' && /^\d{4,6}$/.test(parsed.bleAdminPin.trim())
        ? parsed.bleAdminPin.trim()
        : DEFAULT_CONFIG.bleAdminPin,
    customServerPortEnabled: parsed.customServerPortEnabled === true,
    customServerPort: (() => {
      const p = Number(parsed.customServerPort);
      if (Number.isInteger(p) && p >= 1024 && p <= 65535 && p !== DEFAULT_STB_DISCOVERY_PORT) {
        return p;
      }
      return DEFAULT_STB_HTTP_PORT;
    })(),
    restrictWebBrowserAccess: parsed.restrictWebBrowserAccess === true,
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
export async function loginWifiAdmin(
  username: string,
  password: string,
  explicitHost?: string,
  timeoutMs = 10000
): Promise<{
  ok: boolean;
  status?: number;
  token?: string;
  user?: AdminAccount;
  config?: JwsConfig | null;
  mosqueName?: string;
  deviceName?: string;
  error?: string;
}> {
  const url = resolveStbApiUrl(LOGIN_API_ENDPOINT, explicitHost);
  if (!url) {
    return { ok: false, error: 'Alamat IP Wi-Fi STB belum diatur.' };
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        username: username.trim().toLowerCase(),
        password: password.trim(),
      }),
      cache: 'no-store',
      signal: controller.signal,
    });

    let data: {
      ok?: boolean;
      token?: string;
      user?: unknown;
      config?: unknown;
      mosqueName?: string;
      deviceName?: string;
      error?: string;
    } = {};
    try {
      data = (await res.json()) as typeof data;
    } catch {
      // Ignore
    }

    const user = normalizeAccount(data.user);
    if (res.ok && data.ok !== false && user) {
      const normalizedHost = explicitHost ? normalizeStbWifiHost(explicitHost) : loadSavedStbWifiHost();
      const tokenStr = typeof data.token === 'string' ? data.token : '';
      saveAdminSession({
        token: tokenStr,
        user,
        via: 'wifi',
        wifiHost: normalizedHost || undefined,
      });
      let syncedConfig: JwsConfig | null = null;
      if (isPlainObject(data.config) && Object.keys(data.config).length > 0) {
        syncedConfig = normalizeConfig(data.config);
        saveConfigToStorage(syncedConfig, { broadcast: false });
      }
      return {
        ok: true,
        status: res.status,
        token: tokenStr,
        user,
        config: syncedConfig,
        mosqueName: data.mosqueName,
        deviceName: data.deviceName,
      };
    }

    return {
      ok: false,
      status: res.status,
      error:
        data.error ||
        (res.status === 401
          ? 'Username atau Password/PIN salah.'
          : res.status === 429
            ? 'Terlalu banyak percobaan login salah. Tunggu 30 detik.'
            : `Login ditolak oleh STB (HTTP ${res.status}).`),
    };
  } catch {
    return {
      ok: false,
      error: 'STB tidak merespons. Pastikan HP & STB satu jaringan Wi-Fi / Wi-Fi Direct.',
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function logoutWifiAdmin(explicitHost?: string): Promise<void> {
  const url = resolveStbApiUrl(LOGOUT_API_ENDPOINT, explicitHost);
  const headers = buildAdminAuthHeaders();
  clearAdminSession();
  if (!url) return;
  try {
    await fetch(url, { method: 'POST', headers });
  } catch {
    // Ignore
  }
}

export async function fetchWifiMe(
  explicitHost?: string,
  timeoutMs = 4500
): Promise<{ user: AdminAccount | null; unauthorized: boolean }> {
  const url = resolveStbApiUrl(ME_API_ENDPOINT, explicitHost);
  if (!url) return { user: null, unauthorized: false };
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json', ...buildAdminAuthHeaders() },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (res.status === 401 || res.status === 429) {
      return { user: null, unauthorized: true };
    }
    if (!res.ok) return { user: null, unauthorized: false };
    const data = (await res.json()) as { user?: unknown };
    return { user: normalizeAccount(data.user), unauthorized: false };
  } catch {
    return { user: null, unauthorized: false };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function listAccountsViaWifi(explicitHost?: string): Promise<AdminAccount[]> {
  const url = resolveStbApiUrl(ACCOUNTS_API_ENDPOINT, explicitHost);
  if (!url) {
    throw new Error('Alamat IP Wi-Fi STB belum terhubung.');
  }
  const res = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json', ...buildAdminAuthHeaders() },
    cache: 'no-store',
  });
  let data: { accounts?: unknown[]; error?: string } = {};
  try {
    data = (await res.json()) as typeof data;
  } catch {
    // Ignore
  }
  if (!res.ok) {
    throw new Error(data.error || `Gagal mengambil daftar akun (HTTP ${res.status}).`);
  }
  return Array.isArray(data.accounts)
    ? data.accounts.map(normalizeAccount).filter((a): a is AdminAccount => a !== null)
    : [];
}

export async function mutateAccountsViaWifi(
  payload: AccountMutationPayload,
  explicitHost?: string
): Promise<AdminAccount[]> {
  const url = resolveStbApiUrl(ACCOUNTS_API_ENDPOINT, explicitHost);
  if (!url) {
    throw new Error('Alamat IP Wi-Fi STB belum terhubung.');
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      Accept: 'application/json',
      ...buildAdminAuthHeaders(),
    },
    body: JSON.stringify(payload),
  });
  let data: { accounts?: unknown[]; error?: string } = {};
  try {
    data = (await res.json()) as typeof data;
  } catch {
    // Ignore
  }
  if (!res.ok) {
    throw new Error(data.error || `Gagal memperbarui database akun STB (HTTP ${res.status}).`);
  }
  return Array.isArray(data.accounts)
    ? data.accounts.map(normalizeAccount).filter((a): a is AdminAccount => a !== null)
    : [];
}

export async function verifyWifiAdminPin(
  pin: string,
  explicitHost?: string,
  timeoutMs = 10000
): Promise<{
  ok: boolean;
  status?: number;
  token?: string;
  user?: AdminAccount | null;
  config?: JwsConfig | null;
  mosqueName?: string;
  deviceName?: string;
  error?: string;
}> {
  const url = resolveStbApiUrl(AUTH_API_ENDPOINT, explicitHost);
  if (!url) {
    return { ok: false, error: 'Alamat IP Wi-Fi STB belum diatur.' };
  }
  const cleanPin = pin.replace(/\D/g, '').slice(0, 6);
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        Accept: 'application/json',
        ...(cleanPin ? { 'X-Admin-Pin': cleanPin } : {}),
      },
      body: JSON.stringify({ pin: cleanPin }),
      cache: 'no-store',
      signal: controller.signal,
    });

    let data: {
      ok?: boolean;
      token?: string;
      user?: unknown;
      config?: unknown;
      mosqueName?: string;
      deviceName?: string;
      error?: string;
    } = {};
    try {
      data = (await res.json()) as typeof data;
    } catch {
      // Ignore non-JSON body
    }

    if (res.ok && data.ok !== false) {
      if (cleanPin) {
        saveAdminPin(cleanPin);
      }
      const user = normalizeAccount(data.user);
      const tokenStr = typeof data.token === 'string' ? data.token : '';
      if (user) {
        const normalizedHost = explicitHost ? normalizeStbWifiHost(explicitHost) : loadSavedStbWifiHost();
        saveAdminSession({
          token: tokenStr,
          user,
          via: 'wifi',
          wifiHost: normalizedHost || undefined,
        });
      }
      let syncedConfig: JwsConfig | null = null;
      if (isPlainObject(data.config) && Object.keys(data.config).length > 0) {
        syncedConfig = normalizeConfig(data.config);
        saveConfigToStorage(syncedConfig, { broadcast: false });
      }
      return {
        ok: true,
        status: res.status,
        token: tokenStr || undefined,
        user,
        config: syncedConfig,
        mosqueName: data.mosqueName,
        deviceName: data.deviceName,
      };
    }

    return {
      ok: false,
      status: res.status,
      error:
        data.error ||
        (res.status === 401
          ? 'PIN Admin salah.'
          : res.status === 429
            ? 'Terlalu banyak percobaan PIN salah. Tunggu 30 detik.'
            : `Server STB menolak autentikasi (HTTP ${res.status}).`),
    };
  } catch {
    return {
      ok: false,
      error: 'STB tidak merespons. Pastikan HP & STB satu jaringan Wi-Fi / Wi-Fi Direct.',
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchSettingsWithStatus(
  timeoutMs = 15000,
  explicitHost?: string,
  explicitPin?: string,
  explicitToken?: string
): Promise<{
  config: JwsConfig | null;
  ok: boolean;
  empty: boolean;
  status?: number;
  unauthorized: boolean;
  error?: string;
}> {
  const url = resolveStbApiUrl(SETTINGS_API_ENDPOINT, explicitHost);
  if (!url) {
    return {
      config: null,
      ok: false,
      empty: false,
      unauthorized: false,
      error: 'Alamat IP Wi-Fi STB belum diatur.',
    };
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...buildAdminAuthHeaders(explicitPin, explicitToken),
      },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (res.status === 401 || res.status === 429) {
      return {
        config: null,
        ok: false,
        empty: false,
        status: res.status,
        unauthorized: true,
        error: 'Sesi ditolak atau kedaluwarsa oleh STB.',
      };
    }
    if (!res.ok) {
      return {
        config: null,
        ok: false,
        empty: false,
        status: res.status,
        unauthorized: false,
        error: `STB merespons error HTTP ${res.status}.`,
      };
    }

    const contentType = res.headers.get('content-type') || '';
    if (contentType && !contentType.toLowerCase().includes('application/json')) {
      return {
        config: null,
        ok: false,
        empty: false,
        status: res.status,
        unauthorized: false,
        error: 'Respons STB bukan JSON yang valid.',
      };
    }

    const data: unknown = await res.json();
    if (!isPlainObject(data) || Object.keys(data).length === 0) {
      return {
        config: null,
        ok: true,
        empty: true,
        status: res.status,
        unauthorized: false,
      };
    }

    const normalized = normalizeConfig(data);
    saveConfigToStorage(normalized, { broadcast: false });
    return {
      config: normalized,
      ok: true,
      empty: false,
      status: res.status,
      unauthorized: false,
    };
  } catch (err) {
    return {
      config: null,
      ok: false,
      empty: false,
      unauthorized: false,
      error:
        err instanceof DOMException && err.name === 'AbortError'
          ? 'Waktu tunggu tarik pengaturan dari STB habis (timeout).'
          : 'Gagal terhubung ke STB untuk menarik pengaturan.',
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchSettingsFromApi(
  timeoutMs = 15000,
  explicitHost?: string,
  explicitPin?: string,
  explicitToken?: string
): Promise<JwsConfig | null> {
  const result = await fetchSettingsWithStatus(timeoutMs, explicitHost, explicitPin, explicitToken);
  return result.config;
}

/**
 * Sends settings to POST /api/settings alongside localStorage persistence.
 */
export async function postSettingsToApi(
  settings: JwsConfig,
  timeoutMs = 15000,
  explicitHost?: string,
  explicitPin?: string,
  explicitToken?: string
): Promise<{ ok: boolean; status?: number; unauthorized?: boolean; error?: string }> {
  const url = resolveStbApiUrl(SETTINGS_API_ENDPOINT, explicitHost);
  if (!url) return { ok: false };
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        ...buildAdminAuthHeaders(explicitPin, explicitToken),
      },
      body: JSON.stringify(settings),
      signal: controller.signal,
    });
    if (res.ok) {
      try {
        const okData = (await res.json()) as { portChanged?: boolean; newPort?: number };
        if (okData?.portChanged && typeof okData.newPort === 'number' && okData.newPort >= 1024 && okData.newPort <= 65535) {
          if (isAdminOnlyApp()) {
            const currentHost = explicitHost ? normalizeStbWifiHost(explicitHost) : loadSavedStbWifiHost();
            if (currentHost) {
              try {
                const parsedHost = new URL(currentHost);
                const updatedHost = `${parsedHost.protocol}//${parsedHost.hostname}:${okData.newPort}`;
                saveStbWifiHost(updatedHost);
                const sess = loadSavedAdminSession();
                if (sess && sess.via === 'wifi') {
                  saveAdminSession({ ...sess, wifiHost: updatedHost });
                }
              } catch {
                // Ignore host rewrite errors
              }
            }
          } else {
            window.__JASMA_STB_PORT__ = okData.newPort;
          }
        }
      } catch {
        // Ignore empty/non-JSON OK response
      }
      return { ok: true, status: res.status };
    }
    let error: string | undefined;
    try {
      const parsed = (await res.json()) as { error?: string };
      error = parsed.error;
    } catch {
      // Ignore
    }
    return {
      ok: false,
      status: res.status,
      unauthorized: res.status === 401 || res.status === 429,
      error,
    };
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
