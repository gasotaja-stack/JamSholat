import React from 'react';
import { X } from 'lucide-react';
import {
  ActivePhaseState,
  ArabicFontId,
  ClockFontId,
  CustomThemeColors,
  UiFontId,
} from '../types/jws';
import { formatCountdown, formatTimeHHMM } from '../utils/prayerTimes';
import {
  getCustomColorStyles,
  getTypographyStyleVars,
  resolveArabicFontFamily,
  resolveClockFontFamily,
} from '../utils/themes';

interface PhaseOverlayProps {
  phaseState: ActivePhaseState;
  mosqueName: string;
  now: Date;
  customColors?: CustomThemeColors;
  uiFont?: UiFontId;
  clockFont?: ClockFontId;
  arabicFont?: ArabicFontId;
  onExitSimulation?: () => void;
}

export const PhaseOverlay: React.FC<PhaseOverlayProps> = ({
  phaseState,
  mosqueName,
  now,
  customColors,
  uiFont,
  clockFont,
  arabicFont,
  onExitSimulation,
}) => {
  if (phaseState.phase === 'normal') return null;

  const countdown = formatCountdown(phaseState.secondsRemaining);
  const currentTime = formatTimeHHMM(now);
  const typographyVars = getTypographyStyleVars(uiFont, clockFont, arabicFont);
  const clockStyle = { fontFamily: resolveClockFontFamily(clockFont) };
  const arabicStyle = { fontFamily: resolveArabicFontFamily(arabicFont) };
  const cs = getCustomColorStyles(customColors, false, 100);

  // Mode Layar Hening / Sedang Sholat (ultra-dimmed sanctuary display)
  if (phaseState.phase === 'sholat') {
    return (
      <div
        style={{ ...typographyVars, ...(cs.enabled ? cs.phaseRoot : undefined) }}
        className="fixed inset-0 z-50 bg-[#030706] text-stone-300 flex flex-col items-center justify-center p-8 text-center select-none"
      >
        <div className="max-w-2xl space-y-6">
          <p
            style={cs.enabled ? cs.phaseAccent : undefined}
            className="text-sm sm:text-base tracking-widest text-emerald-500/70 font-medium"
          >
            {mosqueName}
          </p>
          <h1
            style={cs.enabled ? cs.phaseText : undefined}
            className="text-3xl sm:text-5xl font-semibold text-stone-200 tracking-tight"
          >
            {phaseState.isFridayPrayer
              ? 'Sedang Melaksanakan Khutbah & Sholat Jumat'
              : `Sedang Melaksanakan Sholat ${phaseState.activePrayerLabel}`}
          </h1>
          <p
            style={cs.enabled ? cs.phaseMutedText : undefined}
            className="text-base sm:text-xl text-stone-400 leading-relaxed"
          >
            Mohon menjaga kekhusyukan · Heningkan atau matikan nada dering telepon genggam
          </p>
          <div
            style={{ ...clockStyle, ...(cs.enabled ? cs.phaseMutedText : undefined) }}
            className="pt-8 flex items-center justify-center gap-6 text-stone-500 tabular-clock text-xl"
          >
            <span>{currentTime}</span>
            <span aria-hidden="true">·</span>
            <span>Sisa {countdown}</span>
          </div>
        </div>

        {phaseState.isSimulated && onExitSimulation && (
          <button
            type="button"
            onClick={onExitSimulation}
            className="fixed bottom-6 right-6 flex items-center gap-2 px-4 py-2.5 rounded-lg bg-stone-900 hover:bg-stone-800 text-stone-200 border border-stone-700 text-sm font-medium transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
            Akhiri Simulasi (Esc)
          </button>
        )}
      </div>
    );
  }

  // Mode Adzan
  if (phaseState.phase === 'adzan') {
    return (
      <div
        style={{ ...typographyVars, ...(cs.enabled ? cs.phaseRoot : undefined) }}
        className="fixed inset-0 z-50 bg-[#061814] text-white flex flex-col items-center justify-center p-8 text-center"
      >
        <div
          className="absolute inset-0 pointer-events-none opacity-35"
          style={{
            background: cs.enabled && cs.phaseGlow
              ? cs.phaseGlow
              : 'radial-gradient(circle at 50% 40%, #115e4b 0%, #061814 68%)',
          }}
        />
        <div className="relative z-10 max-w-3xl space-y-6">
          <p
            style={cs.enabled ? cs.phaseAccent : undefined}
            className="text-base sm:text-lg font-medium text-amber-300 tracking-wide"
          >
            {mosqueName}
          </p>
          <p
            style={{ ...arabicStyle, ...(cs.enabled ? cs.phaseAccent : undefined) }}
            className="font-arabic text-3xl sm:text-5xl text-amber-200 leading-relaxed"
            dir="rtl"
          >
            حَيَّ عَلَى الصَّلَاةِ · حَيَّ عَلَى الْفَلَاحِ
          </p>
          <h1
            style={cs.enabled ? cs.phaseText : undefined}
            className="text-4xl sm:text-6xl font-bold tracking-tight text-white"
          >
            Memasuki Waktu Adzan {phaseState.activePrayerLabel}
          </h1>
          <p
            style={cs.enabled ? cs.phaseMutedText : undefined}
            className="text-lg sm:text-xl text-emerald-100/80"
          >
            Mari bersegera mengambil wudhu dan menjawab seruan adzan
          </p>
          <div className="pt-4">
            <p
              style={cs.enabled ? cs.phaseMutedText : undefined}
              className="text-xs sm:text-sm text-emerald-200/70 mb-1"
            >
              {phaseState.isFridayPrayer ? 'Menuju Khutbah Jumat' : 'Menuju Hitung Mundur Iqomah'}
            </p>
            <p
              style={{ ...clockStyle, ...(cs.enabled ? cs.phaseAccent : undefined) }}
              className="tabular-clock text-4xl sm:text-6xl font-bold text-amber-300"
            >
              {countdown}
            </p>
          </div>
        </div>

        {phaseState.isSimulated && onExitSimulation && (
          <button
            type="button"
            onClick={onExitSimulation}
            className="fixed bottom-6 right-6 z-20 flex items-center gap-2 px-4 py-2.5 rounded-lg bg-black/60 hover:bg-black/80 text-white border border-white/20 text-sm font-medium transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
            Akhiri Simulasi (Esc)
          </button>
        )}
      </div>
    );
  }

  // Mode Hitung Mundur Iqomah
  const isFinalCountdown = phaseState.secondsRemaining <= 10;

  return (
    <div
      style={{ ...typographyVars, ...(cs.enabled ? cs.phaseRoot : undefined) }}
      className="fixed inset-0 z-50 bg-[#071512] text-white flex flex-col items-center justify-center p-8 text-center"
    >
      <div
        className="absolute inset-0 pointer-events-none opacity-30"
        style={{
          background: cs.enabled && cs.phaseGlow
            ? cs.phaseGlow
            : isFinalCountdown
              ? 'radial-gradient(circle at 50% 45%, #78350f 0%, #071512 68%)'
              : 'radial-gradient(circle at 50% 45%, #065f46 0%, #071512 68%)',
        }}
      />

      <div className="relative z-10 max-w-4xl space-y-6">
        <p
          style={cs.enabled ? cs.phaseMutedText : undefined}
          className="text-base sm:text-lg font-medium text-emerald-200/80"
        >
          {mosqueName} · Waktu {phaseState.activePrayerLabel}
        </p>

        <h1
          style={cs.enabled ? cs.phaseText : undefined}
          className="text-2xl sm:text-4xl font-semibold text-white tracking-wide"
        >
          Menuju Iqomah {phaseState.activePrayerLabel}
        </h1>

        <div className="py-4">
          <p
            style={{ ...clockStyle, ...(cs.enabled ? cs.phaseAccent : undefined) }}
            className={`tabular-clock text-[6rem] sm:text-[9rem] lg:text-[11rem] font-bold leading-none tracking-tight ${
              isFinalCountdown ? 'text-amber-400' : 'text-amber-300'
            }`}
          >
            {countdown}
          </p>
        </div>

        <div className="space-y-2 pt-2">
          <p
            style={cs.enabled ? cs.phaseText : undefined}
            className="text-lg sm:text-2xl font-medium text-stone-100"
          >
            Luruskan dan rapatkan shaf sebelum sholat dimulai
          </p>
          <p
            style={cs.enabled ? cs.phaseMutedText : undefined}
            className="text-sm sm:text-base text-emerald-200/75"
          >
            Mohon heningkan nada dering telepon genggam Anda
          </p>
        </div>
      </div>

      {phaseState.isSimulated && onExitSimulation && (
        <button
          type="button"
          onClick={onExitSimulation}
          className="fixed bottom-6 right-6 z-20 flex items-center gap-2 px-4 py-2.5 rounded-lg bg-black/60 hover:bg-black/80 text-white border border-white/20 text-sm font-medium transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
          Akhiri Simulasi (Esc)
        </button>
      )}
    </div>
  );
};
