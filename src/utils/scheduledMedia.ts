import {
  DayOfWeekKey,
  FivePrayerKey,
  JwsPhase,
  PrayerTimeEntry,
  ScheduledMediaItem,
} from '../types/jws';
import { formatTimeHHMM } from './prayerTimes';

export const ALL_WEEK_DAYS: DayOfWeekKey[] = ['1', '2', '3', '4', '5', '6', '0'];

export const DAY_SHORT_LABELS: Record<DayOfWeekKey, string> = {
  '1': 'Sen',
  '2': 'Sel',
  '3': 'Rab',
  '4': 'Kam',
  '5': 'Jum',
  '6': 'Sab',
  '0': 'Aha',
};

export const PRAYER_TRIGGER_LABELS: Record<FivePrayerKey, string> = {
  subuh: 'Subuh',
  dzuhur: 'Dzuhur / Jumat',
  ashar: 'Ashar',
  maghrib: 'Maghrib',
  isya: 'Isya',
};

/**
 * Parses an HH:MM string and returns [hours, minutes], or null if invalid.
 */
export function parseTimeHHMM(value: string): [number, number] | null {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2])];
}

/**
 * Computes the scheduled trigger Date for `item` on `baseDate`, or null if
 * the item is not active on `baseDate`'s day of week or has invalid configuration.
 */
export function computeScheduledTriggerTime(
  item: ScheduledMediaItem,
  baseDate: Date,
  prayersForDate: PrayerTimeEntry[]
): Date | null {
  const dayKey = String(baseDate.getDay()) as DayOfWeekKey;
  if (!Array.isArray(item.days) || !item.days.includes(dayKey)) {
    return null;
  }

  if (item.triggerMode === 'fixed-time') {
    const parsed = parseTimeHHMM(item.timeHHMM);
    if (!parsed) return null;
    const [hours, minutes] = parsed;
    return new Date(
      baseDate.getFullYear(),
      baseDate.getMonth(),
      baseDate.getDate(),
      hours,
      minutes,
      0,
      0
    );
  }

  const prayer = prayersForDate.find((p) => p.key === item.prayerKey);
  if (!prayer) return null;

  const offsetMin = Math.max(0, Math.min(180, Math.round(item.offsetMinutes || 0)));
  const deltaMs = (item.triggerMode === 'before-prayer' ? -offsetMin : offsetMin) * 60_000;
  return new Date(prayer.time.getTime() + deltaMs);
}

/**
 * Finds the first enabled scheduled media item whose trigger time falls within
 * the active fire window (0..15s after scheduled timestamp) and has not yet fired.
 * Never triggers while an Adzan, Iqomah, or Sholat phase is active.
 */
export function findTriggeredScheduledMedia(
  now: Date,
  items: ScheduledMediaItem[],
  todayPrayers: PrayerTimeEntry[],
  firedKeys: Set<string>,
  currentPhase: JwsPhase
): { item: ScheduledMediaItem; fireKey: string } | null {
  if (currentPhase !== 'normal' || !Array.isArray(items) || items.length === 0) {
    return null;
  }

  const nowMs = now.getTime();
  const baseDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  for (const item of items) {
    if (!item.enabled || !item.url.trim()) continue;
    const triggerTime = computeScheduledTriggerTime(item, baseDate, todayPrayers);
    if (!triggerTime) continue;

    const diffMs = nowMs - triggerTime.getTime();
    if (diffMs >= 0 && diffMs < 15_000) {
      const dateStamp = `${triggerTime.getFullYear()}-${triggerTime.getMonth() + 1}-${triggerTime.getDate()}`;
      const fireKey = `${item.id}@${dateStamp}@${formatTimeHHMM(triggerTime)}`;
      if (!firedKeys.has(fireKey)) {
        return { item, fireKey };
      }
    }
  }

  return null;
}

export function formatDaysSummary(days: DayOfWeekKey[]): string {
  if (!Array.isArray(days) || days.length === 0) return 'Tidak ada hari dipilih';
  if (days.length === 7) return 'Setiap hari';
  const weekdays: DayOfWeekKey[] = ['1', '2', '3', '4', '5'];
  if (days.length === 5 && weekdays.every((d) => days.includes(d))) {
    return 'Senin–Jumat';
  }
  if (days.length === 1 && days[0] === '5') {
    return 'Khusus Jumat';
  }
  return ALL_WEEK_DAYS.filter((d) => days.includes(d))
    .map((d) => DAY_SHORT_LABELS[d])
    .join(', ');
}

export function formatScheduleSummary(item: ScheduledMediaItem): string {
  const daysLabel = formatDaysSummary(item.days);
  if (item.triggerMode === 'fixed-time') {
    return `${daysLabel} · Pukul ${item.timeHHMM}`;
  }
  const rel = item.triggerMode === 'before-prayer' ? 'sebelum' : 'sesudah';
  const prayerLabel = PRAYER_TRIGGER_LABELS[item.prayerKey] || item.prayerKey;
  return `${daysLabel} · ${item.offsetMinutes} mnt ${rel} ${prayerLabel}`;
}

export function getNextTriggerPreview(
  item: ScheduledMediaItem,
  now: Date,
  todayPrayers: PrayerTimeEntry[],
  tomorrowPrayers: PrayerTimeEntry[]
): string {
  if (!item.enabled) return 'Nonaktif';
  if (!item.days || item.days.length === 0) return 'Pilih minimal 1 hari';

  const todayBase = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayTrigger = computeScheduledTriggerTime(item, todayBase, todayPrayers);
  if (todayTrigger && todayTrigger.getTime() > now.getTime()) {
    return `Hari ini ${formatTimeHHMM(todayTrigger)}`;
  }

  const tomorrowBase = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const tomorrowTrigger = computeScheduledTriggerTime(item, tomorrowBase, tomorrowPrayers);
  if (tomorrowTrigger) {
    return `Besok ${formatTimeHHMM(tomorrowTrigger)}`;
  }

  return 'Menunggu hari terjadwal';
}
