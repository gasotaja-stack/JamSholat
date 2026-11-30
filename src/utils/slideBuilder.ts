import {
  DayOfWeekKey,
  IslamicHolidayCountdown,
  JwsConfig,
  QuoteItem,
  SlideTransitionId,
  SlideType,
  VideoSlideItem,
} from '../types/jws';

export const DEFAULT_SLIDE_ORDER: SlideType[] = [
  'quote',
  'video',
  'imam',
  'finance',
  'friday',
  'holidays',
  'photo',
];

export const DEFAULT_SLIDE_DURATIONS: Record<SlideType, number> = {
  quote: 14,
  video: 30,
  imam: 14,
  finance: 16,
  friday: 16,
  holidays: 14,
  photo: 10,
};

export function normalizeSlideDurations(
  raw: unknown,
  fallbackSeconds = 14
): Record<SlideType, number> {
  const base = Math.max(5, Math.min(300, Math.round(fallbackSeconds) || 14));
  const input =
    typeof raw === 'object' && raw !== null && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const result = {} as Record<SlideType, number>;
  for (const key of DEFAULT_SLIDE_ORDER) {
    const val = Number(input[key]);
    result[key] = Number.isFinite(val)
      ? Math.max(5, Math.min(300, Math.round(val)))
      : DEFAULT_SLIDE_DURATIONS[key] || base;
  }
  return result;
}

export function getEffectiveSlideDurationSeconds(
  config: Pick<JwsConfig, 'slideDurationMode' | 'slideDurationSeconds' | 'slideDurations'>,
  slide: BuiltSlide
): number {
  const globalSec = Math.max(5, Math.min(300, config.slideDurationSeconds || 14));

  if (config.slideDurationMode !== 'per-slide') {
    if (slide.kind === 'video') {
      return Math.max(5, slide.video.durationSeconds || globalSec);
    }
    return globalSec;
  }

  if (slide.kind === 'video') {
    return Math.max(
      5,
      slide.video.durationSeconds || config.slideDurations?.video || globalSec
    );
  }
  if (slide.kind === 'quote' && typeof slide.quote.durationSeconds === 'number' && slide.quote.durationSeconds >= 5) {
    return Math.max(5, Math.min(300, Math.round(slide.quote.durationSeconds)));
  }
  return Math.max(5, Math.min(300, config.slideDurations?.[slide.kind] || globalSec));
}

export interface SlideTypeMeta {
  id: SlideType;
  label: string;
  description: string;
}

export const SLIDE_TYPE_META: Record<SlideType, SlideTypeMeta> = {
  quote: {
    id: 'quote',
    label: 'Ayat Al-Qur’an & Hadits',
    description: 'Menampilkan daftar slide kutipan ayat, hadits, atau nasihat dakwah yang dicentang.',
  },
  video: {
    id: 'video',
    label: 'Slide Video (MP4 / YouTube)',
    description: 'Memutar video slide yang aktif secara bergantian di jumbotron.',
  },
  imam: {
    id: 'imam',
    label: 'Petugas Imam Sholat',
    description: 'Daftar imam harian (Subuh, Dhuha, Dzuhur, Ashar, Maghrib, Isya) sesuai hari berjalan.',
  },
  finance: {
    id: 'finance',
    label: 'Laporan Kas & Infak Masjid',
    description: 'Ringkasan saldo awal, pemasukan, pengeluaran, dan saldo akhir kas masjid.',
  },
  friday: {
    id: 'friday',
    label: 'Petugas Sholat Jumat',
    description: 'Khatib, imam, muadzin, bilal, dan tema khutbah (otomatis tampil di hari Jumat).',
  },
  holidays: {
    id: 'holidays',
    label: 'Hitung Mundur Hari Besar Islam',
    description: 'Menampilkan hitung mundur Ramadhan, Idul Fitri, Idul Adha, dan hari besar Islam lainnya.',
  },
  photo: {
    id: 'photo',
    label: 'Slide Foto Tenang (Arsitektur)',
    description: 'Menampilkan foto latar masjid bersih tanpa teks padat untuk jeda visual.',
  },
};

export interface SlideTransitionMeta {
  id: SlideTransitionId;
  label: string;
  description: string;
}

export const SLIDE_TRANSITIONS: SlideTransitionMeta[] = [
  {
    id: 'fade-up',
    label: 'Halus ke Atas',
    description: 'Cross-fade lembut dengan geseran vertikal halus (bawaan).',
  },
  {
    id: 'fade',
    label: 'Fade Tenang',
    description: 'Transisi pudar murni yang kalem tanpa pergerakan posisi.',
  },
  {
    id: 'slide-left',
    label: 'Geser Kiri',
    description: 'Slide masuk dari kanan dan bergeser keluar ke kiri.',
  },
  {
    id: 'slide-right',
    label: 'Geser Kanan',
    description: 'Slide masuk dari kiri dan bergeser keluar ke kanan.',
  },
  {
    id: 'zoom',
    label: 'Zoom Sinematik',
    description: 'Efek pembesaran halus bergaya presentasi modern.',
  },
  {
    id: 'blur',
    label: 'Fokus Kabur (Blur)',
    description: 'Transisi blur lembut ke fokus tajam yang elegan.',
  },
  {
    id: 'flip',
    label: 'Putar Kartu 3D',
    description: 'Efek rotasi perspektif halus seperti papan jadwal digital.',
  },
  {
    id: 'none',
    label: 'Instan (Tanpa Efek)',
    description: 'Berpindah langsung tanpa animasi (paling ringan untuk STB lama).',
  },
];

export type BuiltSlide =
  | { id: string; kind: 'quote'; quote: QuoteItem }
  | { id: string; kind: 'imam' }
  | { id: string; kind: 'finance' }
  | { id: string; kind: 'friday' }
  | { id: string; kind: 'holidays' }
  | { id: string; kind: 'photo' }
  | { id: string; kind: 'video'; video: VideoSlideItem };

export function normalizeSlideOrder(rawOrder: unknown): SlideType[] {
  const validSet = new Set<SlideType>(DEFAULT_SLIDE_ORDER);
  const seen = new Set<SlideType>();
  const result: SlideType[] = [];

  if (Array.isArray(rawOrder)) {
    for (const item of rawOrder) {
      if (validSet.has(item as SlideType) && !seen.has(item as SlideType)) {
        seen.add(item as SlideType);
        result.push(item as SlideType);
      }
    }
  }

  for (const fallback of DEFAULT_SLIDE_ORDER) {
    if (!seen.has(fallback)) {
      result.push(fallback);
    }
  }

  return result;
}

export function normalizeSlideTransition(value: unknown): SlideTransitionId {
  if (
    value === 'fade-up' ||
    value === 'fade' ||
    value === 'slide-left' ||
    value === 'slide-right' ||
    value === 'zoom' ||
    value === 'blur' ||
    value === 'flip' ||
    value === 'none'
  ) {
    return value;
  }
  return 'fade-up';
}

export function isSlideTypeEnabled(config: JwsConfig, type: SlideType): boolean {
  switch (type) {
    case 'quote':
      return config.showQuotesSlide !== false;
    case 'video':
      return config.showVideosSlide !== false;
    case 'imam':
      return Boolean(config.imamSchedule?.enabled);
    case 'finance':
      return Boolean(config.finance?.enabled);
    case 'friday':
      return Boolean(config.friday?.enabled);
    case 'holidays':
      return Boolean(config.showHolidaysSlide);
    case 'photo':
      return Boolean(config.showPhotoOnlySlide);
  }
}

export function buildOrderedSlides(
  config: JwsConfig,
  options: {
    activeDayKey: DayOfWeekKey;
    isFriday: boolean;
    checkedImamsCount: number;
    holidays: IslamicHolidayCountdown[];
  }
): BuiltSlide[] {
  const order = normalizeSlideOrder(config.slideOrder);
  const list: BuiltSlide[] = [];

  for (const slideType of order) {
    if (!isSlideTypeEnabled(config, slideType)) continue;

    switch (slideType) {
      case 'quote': {
        for (const q of config.quotes || []) {
          if (q.enabled === false) continue;
          if (q.translation.trim() || q.arabic.trim()) {
            list.push({ id: `quote-${q.id}`, kind: 'quote', quote: q });
          }
        }
        break;
      }
      case 'video': {
        const activeVideos = (config.videoSlides || []).filter((v) => v.enabled);
        for (const v of activeVideos) {
          list.push({ id: `video-${v.id}`, kind: 'video', video: v });
        }
        break;
      }
      case 'imam': {
        if (options.checkedImamsCount > 0) {
          list.push({ id: `imam-${options.activeDayKey}`, kind: 'imam' });
        }
        break;
      }
      case 'finance': {
        list.push({ id: 'finance', kind: 'finance' });
        break;
      }
      case 'friday': {
        if (options.isFriday) {
          list.push({ id: 'friday', kind: 'friday' });
        }
        break;
      }
      case 'holidays': {
        if (options.holidays.length > 0) {
          list.push({ id: 'holidays', kind: 'holidays' });
        }
        break;
      }
      case 'photo': {
        list.push({ id: 'photo-calm', kind: 'photo' });
        break;
      }
    }
  }

  if (list.length === 0) {
    list.push({ id: 'photo-fallback', kind: 'photo' });
  }

  return list;
}

export function getSlideMotionSpec(
  transitionId: SlideTransitionId,
  disabled: boolean
): {
  initial: Record<string, string | number>;
  animate: Record<string, string | number>;
  exit: Record<string, string | number>;
  duration: number;
} {
  if (disabled || transitionId === 'none') {
    return {
      initial: { opacity: 1 },
      animate: { opacity: 1 },
      exit: { opacity: 1 },
      duration: 0.01,
    };
  }

  switch (transitionId) {
    case 'fade':
      return {
        initial: { opacity: 0 },
        animate: { opacity: 1 },
        exit: { opacity: 0 },
        duration: 0.5,
      };
    case 'slide-left':
      return {
        initial: { opacity: 0, x: 56 },
        animate: { opacity: 1, x: 0 },
        exit: { opacity: 0, x: -56 },
        duration: 0.45,
      };
    case 'slide-right':
      return {
        initial: { opacity: 0, x: -56 },
        animate: { opacity: 1, x: 0 },
        exit: { opacity: 0, x: 56 },
        duration: 0.45,
      };
    case 'zoom':
      return {
        initial: { opacity: 0, scale: 0.92 },
        animate: { opacity: 1, scale: 1 },
        exit: { opacity: 0, scale: 1.05 },
        duration: 0.5,
      };
    case 'blur':
      return {
        initial: { opacity: 0, filter: 'blur(8px)' },
        animate: { opacity: 1, filter: 'blur(0px)' },
        exit: { opacity: 0, filter: 'blur(6px)' },
        duration: 0.5,
      };
    case 'flip':
      return {
        initial: { opacity: 0, rotateY: 18, scale: 0.96 },
        animate: { opacity: 1, rotateY: 0, scale: 1 },
        exit: { opacity: 0, rotateY: -18, scale: 0.96 },
        duration: 0.5,
      };
    case 'fade-up':
    default:
      return {
        initial: { opacity: 0, y: 14 },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 0, y: -12 },
        duration: 0.45,
      };
  }
}
