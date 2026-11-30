import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Printer, X } from 'lucide-react';
import { JwsConfig } from '../types/jws';
import { CALC_METHODS, calculatePrayerTimesForDate, gregorianToHijri } from '../utils/prayerTimes';
import { getTimezoneLabel } from '../data/indonesianCities';

interface MonthlyScheduleModalProps {
  config: JwsConfig;
  onClose: () => void;
}

const MONTH_NAMES = [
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

const SHORT_DAYS = ['Ahd', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

export const MonthlyScheduleModal: React.FC<MonthlyScheduleModalProps> = ({
  config,
  onClose,
}) => {
  const today = new Date();
  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth()); // 0..11

  const rows = useMemo(() => {
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const list = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const dt = new Date(year, month, d);
      const prayers = calculatePrayerTimesForDate(dt, config);
      const hijri = gregorianToHijri(dt, config.hijriOffset);
      const map: Record<string, string> = {};
      prayers.forEach((p) => {
        map[p.key] = p.formatted;
      });
      const isToday =
        dt.getDate() === today.getDate() &&
        dt.getMonth() === today.getMonth() &&
        dt.getFullYear() === today.getFullYear();
      list.push({
        day: d,
        dayName: SHORT_DAYS[dt.getDay()],
        isFriday: dt.getDay() === 5,
        isToday,
        hijriShort: `${hijri.day} ${hijri.monthName.slice(0, 3)}`,
        map,
      });
    }
    return list;
  }, [year, month, config]);

  const prevMonth = () => {
    if (month === 0) {
      setMonth(11);
      setYear((y) => y - 1);
    } else {
      setMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (month === 11) {
      setMonth(0);
      setYear((y) => y + 1);
    } else {
      setMonth((m) => m + 1);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Jadwal Sholat Bulanan"
    >
      <div className="w-full max-w-5xl max-h-[90vh] bg-[#0B1714] text-stone-100 border border-emerald-900/60 rounded-xl flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 border-b border-emerald-900/60 bg-[#08120F]">
          <div>
            <h2 className="text-lg font-semibold text-white">
              Jadwal Sholat Bulanan — {MONTH_NAMES[month]} {year}
            </h2>
            <p className="text-xs text-emerald-200/70 mt-0.5">
              {config.locationName} ({getTimezoneLabel(config.tz)}) ·{' '}
              {CALC_METHODS[config.calcMethod].label}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={prevMonth}
              aria-label="Bulan sebelumnya"
              className="p-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-stone-200 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setYear(today.getFullYear());
                setMonth(today.getMonth());
              }}
              className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-stone-200 whitespace-nowrap cursor-pointer"
            >
              Bulan Ini
            </button>
            <button
              type="button"
              onClick={nextMonth}
              aria-label="Bulan berikutnya"
              className="p-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-stone-200 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-800 hover:bg-emerald-700 text-xs font-medium text-white whitespace-nowrap cursor-pointer ml-2"
            >
              <Printer className="w-3.5 h-3.5" />
              Cetak
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup"
              className="p-2 rounded-lg hover:bg-white/10 text-stone-300 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Table */}
        <div className="flex-1 overflow-auto jws-scroll p-4 sm:p-6">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-emerald-900/60 text-emerald-200/70 text-xs">
                <th className="py-2.5 px-2 text-left font-medium">Tgl</th>
                <th className="py-2.5 px-2 text-left font-medium">Hijriah</th>
                <th className="py-2.5 px-2 text-right font-medium">Imsak</th>
                <th className="py-2.5 px-2 text-right font-medium">Subuh</th>
                <th className="py-2.5 px-2 text-right font-medium">Syuruq</th>
                <th className="py-2.5 px-2 text-right font-medium">Dhuha</th>
                <th className="py-2.5 px-2 text-right font-medium">Dzuhur</th>
                <th className="py-2.5 px-2 text-right font-medium">Ashar</th>
                <th className="py-2.5 px-2 text-right font-medium">Maghrib</th>
                <th className="py-2.5 px-2 text-right font-medium">Isya</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {rows.map((r) => (
                <tr
                  key={r.day}
                  className={
                    r.isToday
                      ? 'bg-emerald-800/45 text-amber-200 font-semibold'
                      : r.isFriday
                        ? 'bg-white/[0.025] text-emerald-100'
                        : 'hover:bg-white/[0.03]'
                  }
                >
                  <td className="py-2 px-2 tabular-clock whitespace-nowrap">
                    {String(r.day).padStart(2, '0')} {r.dayName}
                  </td>
                  <td className="py-2 px-2 text-xs text-stone-400 whitespace-nowrap">
                    {r.hijriShort}
                  </td>
                  <td className="py-2 px-2 text-right tabular-clock">{r.map.imsak}</td>
                  <td className="py-2 px-2 text-right tabular-clock">{r.map.subuh}</td>
                  <td className="py-2 px-2 text-right tabular-clock text-stone-400">
                    {r.map.syuruq}
                  </td>
                  <td className="py-2 px-2 text-right tabular-clock text-stone-400">
                    {r.map.dhuha}
                  </td>
                  <td className="py-2 px-2 text-right tabular-clock">{r.map.dzuhur}</td>
                  <td className="py-2 px-2 text-right tabular-clock">{r.map.ashar}</td>
                  <td className="py-2 px-2 text-right tabular-clock">{r.map.maghrib}</td>
                  <td className="py-2 px-2 text-right tabular-clock">{r.map.isya}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
