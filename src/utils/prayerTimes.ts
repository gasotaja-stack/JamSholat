import { CalculationMethod, Coordinates, Madhab, PrayerTimes } from 'adhan';
import {
  ActivePhaseState,
  CalcMethodId,
  FivePrayerKey,
  HijriDateInfo,
  IslamicHolidayCountdown,
  JwsConfig,
  PrayerKey,
  PrayerTimeEntry,
} from '../types/jws';

interface MethodMeta {
  fajrAngle: number;
  ishaAngle: number | null;
  ishaMinutes?: number;
  ihtiyat: number;
  label: string;
}

export const CALC_METHODS: Record<CalcMethodId, MethodMeta> = {
  kemenag: {
    fajrAngle: 20,
    ishaAngle: 18,
    ihtiyat: 2,
    label: 'Kemenag RI (Adhan Offline: Subuh 20°, Isya 18°, Ihtiyat +2 mnt)',
  },
  muhammadiyah: {
    fajrAngle: 18,
    ishaAngle: 18,
    ihtiyat: 2,
    label: 'Muhammadiyah (Adhan Offline: Subuh 18°, Isya 18°, Ihtiyat +2 mnt)',
  },
  mwl: {
    fajrAngle: 18,
    ishaAngle: 17,
    ihtiyat: 0,
    label: 'Muslim World League (Adhan Offline: Subuh 18°, Isya 17°)',
  },
  ummulqura: {
    fajrAngle: 18.5,
    ishaAngle: null,
    ishaMinutes: 90,
    ihtiyat: 0,
    label: 'Umm al-Qura Makkah (Adhan Offline: Subuh 18.5°, Isya +90 mnt)',
  },
};

function buildAdhanParams(
  calcMethod: CalcMethodId,
  corrections: JwsConfig['corrections']
) {
  let params;
  switch (calcMethod) {
    case 'muhammadiyah':
      params = CalculationMethod.Other();
      params.fajrAngle = 18;
      params.ishaAngle = 18;
      params.madhab = Madhab.Shafi;
      params.methodAdjustments = {
        fajr: 2,
        sunrise: 0,
        dhuhr: 2,
        asr: 2,
        maghrib: 2,
        isha: 2,
      };
      break;
    case 'mwl':
      params = CalculationMethod.MuslimWorldLeague();
      params.madhab = Madhab.Shafi;
      break;
    case 'ummulqura':
      params = CalculationMethod.UmmAlQura();
      params.madhab = Madhab.Shafi;
      break;
    case 'kemenag':
    default:
      params = CalculationMethod.Singapore();
      params.fajrAngle = 20;
      params.ishaAngle = 18;
      params.madhab = Madhab.Shafi;
      params.methodAdjustments = {
        fajr: 2,
        sunrise: 0,
        dhuhr: 2,
        asr: 2,
        maghrib: 2,
        isha: 2,
      };
      break;
  }

  params.adjustments = {
    fajr: corrections.subuh || 0,
    sunrise: corrections.syuruq || 0,
    dhuhr: corrections.dzuhur || 0,
    asr: corrections.ashar || 0,
    maghrib: corrections.maghrib || 0,
    isha: corrections.isya || 0,
  };

  return params;
}

/**
 * Converts an exact UTC Date returned by `adhan` into the mosque's configured
 * timezone wall clock (WIB UTC+7, WITA UTC+8, WIT UTC+9), aligned to `baseDate`.
 */
function adhanUtcToWallClock(
  utcDate: Date,
  baseDate: Date,
  tzOffsetHours: number,
  extraMinutes = 0
): Date {
  const shiftedMs = utcDate.getTime() + (tzOffsetHours * 60 + extraMinutes) * 60_000;
  const roundedMs = Math.round(shiftedMs / 60_000) * 60_000;
  const shifted = new Date(roundedMs);

  return new Date(
    baseDate.getFullYear(),
    baseDate.getMonth(),
    baseDate.getDate(),
    shifted.getUTCHours(),
    shifted.getUTCMinutes(),
    0,
    0
  );
}

export function formatTimeHHMM(date: Date): string {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

export function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Menerapkan ketentuan waktu sholat manual (batas minimal):
 * - Jika waktu sholat sebenarnya < waktu manual -> tampilkan waktu manual
 * - Jika waktu sholat sebenarnya >= waktu manual -> tampilkan waktu sholat sebenarnya
 */
export function resolveManualPrayerFloor(
  actualTime: Date,
  manualHHMM: string | undefined,
  baseDate: Date
): { time: Date; usedManual: boolean } {
  if (typeof manualHHMM !== 'string') {
    return { time: actualTime, usedManual: false };
  }
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(manualHHMM.trim());
  if (!match) {
    return { time: actualTime, usedManual: false };
  }
  const manualTime = new Date(
    baseDate.getFullYear(),
    baseDate.getMonth(),
    baseDate.getDate(),
    Number(match[1]),
    Number(match[2]),
    0,
    0
  );
  if (actualTime.getTime() < manualTime.getTime()) {
    return { time: manualTime, usedManual: true };
  }
  return { time: actualTime, usedManual: false };
}

/**
 * Menghitung jadwal sholat astronomis murni (termasuk ihtiyat/koreksi menit) tanpa override manual.
 */
export function calculateAutomaticPrayerTimesForDate(
  date: Date,
  config: Pick<JwsConfig, 'lat' | 'lng' | 'tz' | 'calcMethod' | 'corrections'>
): PrayerTimeEntry[] {
  const lat = Number.isFinite(config.lat) ? Math.max(-65, Math.min(65, config.lat)) : -6.1862;
  const lng = Number.isFinite(config.lng) ? Math.max(-180, Math.min(180, config.lng)) : 106.8341;
  const tz = Number.isFinite(config.tz) ? config.tz : 7;

  const coordinates = new Coordinates(lat, lng);
  const params = buildAdhanParams(config.calcMethod, config.corrections);
  const adhanTimes = new PrayerTimes(coordinates, date, params);

  const isFriday = date.getDay() === 5;

  const buildEntry = (
    key: PrayerKey,
    label: string,
    utcTime: Date,
    isFiveDaily: boolean,
    extraMinutes = 0
  ): PrayerTimeEntry => {
    const dt = adhanUtcToWallClock(utcTime, date, tz, extraMinutes);
    return {
      key,
      label,
      time: dt,
      formatted: formatTimeHHMM(dt),
      isFiveDaily,
    };
  };

  return [
    // Imsak = 10 menit sebelum Subuh (+ koreksi manual imsak)
    buildEntry('imsak', 'Imsak', adhanTimes.fajr, false, -10 + (config.corrections.imsak || 0)),
    buildEntry('subuh', 'Subuh', adhanTimes.fajr, true),
    buildEntry('syuruq', 'Syuruq', adhanTimes.sunrise, false),
    // Dhuha otomatis: ~20 menit setelah terbit/Syuruq (+ koreksi manual dhuha)
    buildEntry('dhuha', 'Dhuha', adhanTimes.sunrise, false, 20 + (config.corrections.dhuha || 0)),
    buildEntry('dzuhur', isFriday ? 'Jumat' : 'Dzuhur', adhanTimes.dhuhr, true),
    buildEntry('ashar', 'Ashar', adhanTimes.asr, true),
    buildEntry('maghrib', 'Maghrib', adhanTimes.maghrib, true),
    buildEntry('isya', 'Isya', adhanTimes.isha, true),
  ];
}

/**
 * Offline prayer time calculation powered by the `adhan` astronomical library.
 * Mendukung mode Otomatis & Manual (ketentuan batas minimal: jika waktu asli < manual pakai manual,
 * jika waktu asli > manual pakai waktu asli) untuk seluruh 8 waktu sholat.
 */
export function calculatePrayerTimesForDate(
  date: Date,
  config: Pick<JwsConfig, 'lat' | 'lng' | 'tz' | 'calcMethod' | 'corrections'> &
    Partial<Pick<JwsConfig, 'dhuhaMode' | 'dhuhaManualTime' | 'prayerTimeModes' | 'prayerManualTimes'>>
): PrayerTimeEntry[] {
  const automaticEntries = calculateAutomaticPrayerTimesForDate(date, config);

  return automaticEntries.map((entry) => {
    const mode =
      config.prayerTimeModes?.[entry.key] ??
      (entry.key === 'dhuha' ? config.dhuhaMode : 'auto') ??
      'auto';
    if (mode !== 'manual') {
      return entry;
    }
    const manualStr =
      config.prayerManualTimes?.[entry.key] ??
      (entry.key === 'dhuha' ? config.dhuhaManualTime : undefined);
    const resolved = resolveManualPrayerFloor(entry.time, manualStr, date);
    if (!resolved.usedManual) {
      return entry;
    }
    return {
      ...entry,
      time: resolved.time,
      formatted: formatTimeHHMM(resolved.time),
    };
  });
}

// Hijri calendar conversion (Tabular Kuwaiti Algorithm - offline, standard for Indonesia)
const HIJRI_MONTHS = [
  'Muharram',
  'Safar',
  'Rabiul Awal',
  'Rabiul Akhir',
  'Jumadil Awal',
  'Jumadil Akhir',
  'Rajab',
  'Syaban',
  'Ramadhan',
  'Syawal',
  'Dzulqaidah',
  'Dzulhijjah',
];

export function gregorianToHijri(date: Date, dayOffset = 0): HijriDateInfo {
  const adjusted = new Date(date.getFullYear(), date.getMonth(), date.getDate() + dayOffset);
  const d = adjusted.getDate();
  const m = adjusted.getMonth() + 1;
  const y = adjusted.getFullYear();

  const jd =
    Math.floor((1461 * (y + 4800 + Math.floor((m - 14) / 12))) / 4) +
    Math.floor((367 * (m - 2 - 12 * Math.floor((m - 14) / 12))) / 12) -
    Math.floor((3 * Math.floor((y + 4900 + Math.floor((m - 14) / 12)) / 100)) / 4) +
    d -
    32075;

  let l = jd - 1948440 + 10632;
  const n = Math.floor((l - 1) / 10631);
  l = l - 10631 * n + 354;
  const j =
    Math.floor((10985 - l) / 5316) * Math.floor((50 * l) / 17719) +
    Math.floor(l / 5670) * Math.floor((43 * l) / 15238);
  l =
    l -
    Math.floor((30 - j) / 15) * Math.floor((17719 * j) / 50) -
    Math.floor(j / 16) * Math.floor((15238 * j) / 43) +
    29;

  const hMonth = Math.floor((24 * l) / 709);
  const hDay = l - Math.floor((709 * hMonth) / 24);
  const hYear = 30 * n + j - 30;
  const monthName = HIJRI_MONTHS[Math.max(0, Math.min(11, hMonth - 1))];

  return {
    day: hDay,
    month: hMonth,
    monthName,
    year: hYear,
    formatted: `${hDay} ${monthName} ${hYear} H`,
  };
}

const INDONESIAN_DAYS = ['Ahad', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const INDONESIAN_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

export function formatIndonesianDate(date: Date): string {
  const dayName = INDONESIAN_DAYS[date.getDay()];
  const day = date.getDate();
  const monthName = INDONESIAN_MONTHS[date.getMonth()];
  const year = date.getFullYear();
  return `${dayName}, ${day} ${monthName} ${year}`;
}

export function getUpcomingIslamicHolidays(
  now: Date,
  hijriOffset = 0
): IslamicHolidayCountdown[] {
  const milestones = [
    { name: 'Awal Ramadhan', hMonth: 9, hDay: 1, label: '1 Ramadhan' },
    { name: 'Hari Raya Idul Fitri', hMonth: 10, hDay: 1, label: '1 Syawal' },
    { name: 'Hari Raya Idul Adha', hMonth: 12, hDay: 10, label: '10 Dzulhijjah' },
    { name: 'Tahun Baru Islam', hMonth: 1, hDay: 1, label: '1 Muharram' },
    { name: 'Maulid Nabi Muhammad SAW', hMonth: 3, hDay: 12, label: '12 Rabiul Awal' },
    { name: 'Isra Mi’raj Nabi SAW', hMonth: 7, hDay: 27, label: '27 Rajab' },
  ];

  const results: IslamicHolidayCountdown[] = [];
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  for (const milestone of milestones) {
    for (let delta = 0; delta <= 360; delta++) {
      const candidate = new Date(
        startOfToday.getFullYear(),
        startOfToday.getMonth(),
        startOfToday.getDate() + delta
      );
      const h = gregorianToHijri(candidate, hijriOffset);
      if (h.month === milestone.hMonth && h.day === milestone.hDay) {
        results.push({
          name: milestone.name,
          hijriLabel: `${milestone.label} ${h.year} H`,
          daysLeft: delta,
          targetDate: candidate,
        });
        break;
      }
    }
  }

  return results.sort((a, b) => a.daysLeft - b.daysLeft).slice(0, 4);
}

export function computeActivePhase(
  now: Date,
  todayPrayers: PrayerTimeEntry[],
  tomorrowPrayers: PrayerTimeEntry[],
  config: JwsConfig
): ActivePhaseState {
  const nowMs = now.getTime();
  const isFriday = now.getDay() === 5;
  const fiveDaily = todayPrayers.filter((p) => p.isFiveDaily);

  for (const prayer of fiveDaily) {
    const key = prayer.key as FivePrayerKey;
    const startMs = prayer.time.getTime();
    const adzanEndMs = startMs + config.adzanDurationMinutes * 60_000;

    // On Friday Dzuhur, after Adzan goes directly to Khutbah & Sholat Jumat
    const isJumat = isFriday && key === 'dzuhur';
    const iqomahDurationMs = isJumat ? 0 : (config.iqomahMinutes[key] ?? 10) * 60_000;
    const iqomahEndMs = adzanEndMs + iqomahDurationMs;
    const sholatDurationMs =
      (isJumat ? config.khutbahDurationMinutes : config.sholatDurationMinutes) * 60_000;
    const sholatEndMs = iqomahEndMs + sholatDurationMs;

    if (nowMs >= startMs && nowMs < adzanEndMs) {
      const next = findNextPrayer(now, todayPrayers, tomorrowPrayers, config);
      return {
        phase: 'adzan',
        activePrayer: key,
        activePrayerLabel: isJumat ? 'Sholat Jumat' : prayer.label,
        nextPrayer: next,
        secondsRemaining: Math.ceil((adzanEndMs - nowMs) / 1000),
        isFridayPrayer: isJumat,
        isSimulated: false,
      };
    }

    if (!isJumat && nowMs >= adzanEndMs && nowMs < iqomahEndMs) {
      const next = findNextPrayer(now, todayPrayers, tomorrowPrayers, config);
      return {
        phase: 'iqomah',
        activePrayer: key,
        activePrayerLabel: prayer.label,
        nextPrayer: next,
        secondsRemaining: Math.ceil((iqomahEndMs - nowMs) / 1000),
        isFridayPrayer: false,
        isSimulated: false,
      };
    }

    if (nowMs >= iqomahEndMs && nowMs < sholatEndMs) {
      const next = findNextPrayer(now, todayPrayers, tomorrowPrayers, config);
      return {
        phase: 'sholat',
        activePrayer: key,
        activePrayerLabel: isJumat ? 'Khutbah & Sholat Jumat' : prayer.label,
        nextPrayer: next,
        secondsRemaining: Math.ceil((sholatEndMs - nowMs) / 1000),
        isFridayPrayer: isJumat,
        isSimulated: false,
      };
    }
  }

  const next = findNextPrayer(now, todayPrayers, tomorrowPrayers, config);
  const diffSec = Math.max(0, Math.floor((next.time.getTime() - nowMs) / 1000));

  return {
    phase: 'normal',
    activePrayer: null,
    activePrayerLabel: '',
    nextPrayer: next,
    secondsRemaining: diffSec,
    isFridayPrayer: false,
    isSimulated: false,
  };
}

function findNextPrayer(
  now: Date,
  todayPrayers: PrayerTimeEntry[],
  tomorrowPrayers: PrayerTimeEntry[],
  config: JwsConfig
): PrayerTimeEntry {
  const isVisible = (key: PrayerKey): boolean => {
    if (config.visiblePrayers && typeof config.visiblePrayers[key] === 'boolean') {
      return config.visiblePrayers[key];
    }
    if (key === 'imsak') return config.showImsak;
    if (key === 'dhuha') return config.showDhuha;
    return true;
  };

  const visible = todayPrayers.filter((p) => {
    if (!isVisible(p.key)) return false;
    return p.isFiveDaily || p.key === 'imsak' || p.key === 'syuruq' || p.key === 'dhuha';
  });

  const upcoming = visible.find((p) => p.time.getTime() > now.getTime());
  if (upcoming) return upcoming;

  const tomorrowVisible = tomorrowPrayers.find((p) => isVisible(p.key));
  return (
    tomorrowVisible ||
    tomorrowPrayers.find((p) => p.key === (config.showImsak ? 'imsak' : 'subuh')) ||
    tomorrowPrayers[1]
  );
}
