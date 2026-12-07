export type PrayerKey =
  | 'imsak'
  | 'subuh'
  | 'syuruq'
  | 'dhuha'
  | 'dzuhur'
  | 'ashar'
  | 'maghrib'
  | 'isya';

export type FivePrayerKey = 'subuh' | 'dzuhur' | 'ashar' | 'maghrib' | 'isya';

export type ThemeId =
  | 'emerald'
  | 'midnight'
  | 'alabaster'
  | 'kaabah'
  | 'andalusia'
  | 'aqsa'
  | 'madinah'
  | 'forest'
  | 'glass-dark'
  | 'glass-light'
  | 'glass-clear'
  | 'transparent';

export type ColorMode = 'dark' | 'light' | 'auto';

export type AdminBarMode = 'auto-hide' | 'always' | 'hidden';

export type AccentColorId =
  | 'default'
  | 'gold'
  | 'emerald'
  | 'sky'
  | 'cyan'
  | 'amber'
  | 'rose'
  | 'violet';

export type LayoutId =
  | 'classic'
  | 'sidebar'
  | 'sidebar-right'
  | 'top-strip'
  | 'floating-glass'
  | 'clock-focus';

export type DisplaySizeOption = 'sm' | 'md' | 'lg' | 'xl';

export type UiFontId = 'jakarta' | 'inter' | 'poppins' | 'serif' | 'playfair' | 'mono';

export type ClockFontId = 'mono' | 'orbitron' | 'jakarta' | 'serif';

export type ArabicFontId = 'amiri' | 'scheherazade' | 'noto-naskh' | 'traditional';

export interface CustomThemeColors {
  enabled: boolean;
  bgColor: string;
  surfaceColor: string;
  textColor: string;
  mutedTextColor: string;
  accentColor: string;
  marqueeBgColor: string;
  marqueeTextColor: string;
  phaseBgColor: string;
  phaseTextColor: string;
  phaseAccentColor: string;
}

export type CalcMethodId = 'kemenag' | 'muhammadiyah' | 'mwl' | 'ummulqura';

export type PrayerTimeMode = 'auto' | 'manual';

export type JwsPhase = 'normal' | 'adzan' | 'iqomah' | 'sholat';

export type SlideType = 'quote' | 'finance' | 'friday' | 'imam' | 'holidays' | 'photo' | 'video';

export type SlideDurationMode = 'uniform' | 'per-slide';

export type SlideTransitionId =
  | 'fade-up'
  | 'fade'
  | 'slide-left'
  | 'slide-right'
  | 'zoom'
  | 'blur'
  | 'flip'
  | 'none';

export type DayOfWeekKey = '0' | '1' | '2' | '3' | '4' | '5' | '6';

export type ImamPrayerKey = 'subuh' | 'dhuha' | 'dzuhur' | 'ashar' | 'maghrib' | 'isya';

export interface ImamEntry {
  enabled: boolean;
  imam: string;
}

export type DailyImamEntries = Record<ImamPrayerKey, ImamEntry>;

export interface ImamSchedule {
  enabled: boolean;
  title: string;
  byDay: Record<DayOfWeekKey, DailyImamEntries>;
}

export type ScheduledMediaKind = 'audio' | 'video';

export type ScheduledMediaSourceType = 'local' | 'url' | 'youtube';

export type ScheduleTriggerMode = 'fixed-time' | 'before-prayer' | 'after-prayer';

export interface ScheduledMediaItem {
  id: string;
  title: string;
  mediaKind: ScheduledMediaKind;
  sourceType: ScheduledMediaSourceType;
  url: string; // direct URL, YouTube URL, or local IndexedDB key
  fileName?: string;
  enabled: boolean;
  triggerMode: ScheduleTriggerMode;
  timeHHMM: string; // HH:MM for fixed-time
  prayerKey: FivePrayerKey; // for before-prayer / after-prayer
  offsetMinutes: number; // 1..180 minutes before/after prayer
  days: DayOfWeekKey[]; // active days of week ('0'..'6')
  volume: number; // 0..100
  playUntilEnd: boolean;
  maxDurationSeconds: number; // fallback / cap duration
}

export interface RemotePlayCommand {
  id: string;
  action: 'play' | 'stop';
  itemId?: string;
  requestedAt: number;
}

export interface VideoSlideItem {
  id: string;
  title: string;
  sourceType: 'local' | 'url' | 'youtube';
  url: string; // direct URL, YouTube URL, or local IndexedDB key
  muted: boolean;
  playUntilEnd: boolean;
  durationSeconds: number;
  enabled: boolean;
}

export interface CityInfo {
  id: string;
  name: string;
  province: string;
  lat: number;
  lng: number;
  tz: number; // 7 (WIB), 8 (WITA), 9 (WIT)
}

export interface QuoteItem {
  id: string;
  arabic: string;
  translation: string;
  source: string;
  enabled?: boolean;
  durationSeconds?: number;
}

export interface FinanceReport {
  enabled: boolean;
  periodLabel: string;
  saldoAwal: number;
  pemasukan: number;
  pengeluaran: number;
  catatan: string;
}

export interface FridaySchedule {
  enabled: boolean;
  tanggal: string;
  khatib: string;
  imam: string;
  muadzin: string;
  bilal: string;
  tema: string;
}

export interface JwsConfig {
  mosqueName: string;
  mosqueSubtitle: string;
  mosqueAddress: string;
  theme: ThemeId;
  colorMode: ColorMode;
  glassOpacity: number; // 0..100 for glass & transparent themes
  accentColor: AccentColorId;
  customColors: CustomThemeColors;
  uiFont: UiFontId;
  clockFont: ClockFontId;
  arabicFont: ArabicFontId;
  layout: LayoutId;
  showSeconds: boolean;
  showImsak: boolean;
  showDhuha: boolean;
  adminBarMode: AdminBarMode;
  visiblePrayers: Record<PrayerKey, boolean>;
  clockScale: 'normal' | 'large';
  headerSize: DisplaySizeOption;
  prayerTimeSize: DisplaySizeOption;
  runningTextSize: DisplaySizeOption;
  // Location & Calculation
  cityId: string;
  locationName: string;
  lat: number;
  lng: number;
  tz: number;
  calcMethod: CalcMethodId;
  hijriOffset: number; // -2 to +2 days
  dhuhaMode: PrayerTimeMode;
  dhuhaManualTime: string; // HH:MM when dhuhaMode === 'manual'
  prayerTimeModes: Record<PrayerKey, PrayerTimeMode>;
  prayerManualTimes: Record<PrayerKey, string>; // HH:MM batas minimal manual per waktu sholat
  corrections: Record<PrayerKey, number>; // manual minute offsets
  // Adzan, Iqomah & Sholat timings
  adzanDurationMinutes: number;
  iqomahMinutes: Record<FivePrayerKey, number>;
  sholatDurationMinutes: number;
  khutbahDurationMinutes: number;
  soundEnabled: boolean;
  customAudioDataUrl: string | null;
  customAudioName: string | null;
  // Running text
  runningTexts: string[];
  runningTextSpeed: number; // seconds per cycle (lower = faster)
  // Slides & Multimedia
  slideDurationMode: SlideDurationMode;
  slideDurationSeconds: number;
  slideDurations: Record<SlideType, number>;
  slideTransition: SlideTransitionId;
  slideOrder: SlideType[];
  showQuotesSlide: boolean;
  showVideosSlide: boolean;
  showWeatherWidget: boolean;
  showHolidaysSlide: boolean;
  showPhotoOnlySlide: boolean;
  wallpapers: string[]; // image URLs or base64 data URLs
  videoSlides: VideoSlideItem[];
  scheduledMedia: ScheduledMediaItem[];
  remotePlayCommand?: RemotePlayCommand | null;
  youtubeLiveEnabled: boolean;
  youtubeLiveMuted: boolean;
  youtubeLiveUrl: string;
  // Bluetooth BLE Admin Server & Keamanan Jaringan (STB)
  bleAdminEnabled: boolean;
  bleDeviceName: string;
  bleAdminPin: string;
  customServerPortEnabled: boolean;
  customServerPort: number; // 1024..65535 (default 18573, bukan 18574)
  restrictWebBrowserAccess: boolean; // jika true, hanya TV lokal & Aplikasi Jasma Admin yang diizinkan
  quotes: QuoteItem[];
  finance: FinanceReport;
  friday: FridaySchedule;
  imamSchedule: ImamSchedule;
}

export interface PrayerTimeEntry {
  key: PrayerKey;
  label: string;
  time: Date;
  formatted: string;
  isFiveDaily: boolean;
}

export interface HijriDateInfo {
  day: number;
  month: number; // 1..12
  monthName: string;
  year: number;
  formatted: string;
}

export interface IslamicHolidayCountdown {
  name: string;
  hijriLabel: string;
  daysLeft: number;
  targetDate: Date;
}

export interface ActivePhaseState {
  phase: JwsPhase;
  activePrayer: FivePrayerKey | null;
  activePrayerLabel: string;
  nextPrayer: PrayerTimeEntry;
  secondsRemaining: number; // countdown to next prayer OR remaining in current phase
  isFridayPrayer: boolean;
  isSimulated: boolean;
}
