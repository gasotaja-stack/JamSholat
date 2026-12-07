import React from 'react';
import {
  ClockFontId,
  CustomThemeColors,
  DisplaySizeOption,
  PrayerKey,
  PrayerTimeEntry,
} from '../types/jws';
import {
  ThemeTokens,
  getCustomColorStyles,
  getGlassSurfaceStyles,
  resolveClockFontFamily,
} from '../utils/themes';

export type PrayerStripLayout = 'classic' | 'sidebar' | 'sidebar-right' | 'top-strip' | 'floating';

interface PrayerStripProps {
  prayers: PrayerTimeEntry[];
  nextPrayerKey: string;
  now: Date;
  showImsak: boolean;
  showDhuha: boolean;
  visiblePrayers?: Record<PrayerKey, boolean>;
  glassOpacity?: number;
  customColors?: CustomThemeColors;
  clockFont?: ClockFontId;
  layout: PrayerStripLayout;
  size: DisplaySizeOption;
  theme: ThemeTokens;
}

const SIDEBAR_SCALE: Record<
  DisplaySizeOption,
  { cardPad: string; label: string; time: string; nextTag: string }
> = {
  sm: {
    cardPad: 'px-4 py-2',
    label: 'text-sm sm:text-base',
    time: 'text-xl sm:text-2xl',
    nextTag: 'text-[11px]',
  },
  md: {
    cardPad: 'px-4 sm:px-5 py-2.5',
    label: 'text-base sm:text-lg',
    time: 'text-2xl sm:text-3xl',
    nextTag: 'text-xs',
  },
  lg: {
    cardPad: 'px-5 py-3',
    label: 'text-lg sm:text-xl',
    time: 'text-3xl sm:text-4xl',
    nextTag: 'text-xs',
  },
  xl: {
    cardPad: 'px-5 sm:px-6 py-3.5',
    label: 'text-xl sm:text-2xl',
    time: 'text-4xl sm:text-5xl',
    nextTag: 'text-xs sm:text-sm',
  },
};

const CLASSIC_SCALE: Record<
  DisplaySizeOption,
  { sectionPad: string; cardPad: string; label: string; time: string; nextTag: string }
> = {
  sm: {
    sectionPad: 'px-3 sm:px-4 lg:px-6 py-2',
    cardPad: 'py-2 px-1.5',
    label: 'text-[11px] sm:text-xs',
    time: 'text-lg sm:text-xl xl:text-2xl',
    nextTag: 'text-[10px] mt-1 h-3',
  },
  md: {
    sectionPad: 'px-3 sm:px-4 lg:px-6 py-2.5 sm:py-3',
    cardPad: 'py-3 px-2',
    label: 'text-xs sm:text-sm',
    time: 'text-xl sm:text-2xl xl:text-3xl',
    nextTag: 'text-[11px] mt-1.5 h-3.5',
  },
  lg: {
    sectionPad: 'px-3 sm:px-4 lg:px-6 py-3 sm:py-3.5',
    cardPad: 'py-3.5 px-2.5',
    label: 'text-xs sm:text-base',
    time: 'text-2xl sm:text-3xl xl:text-4xl',
    nextTag: 'text-xs mt-1.5 h-4',
  },
  xl: {
    sectionPad: 'px-3 sm:px-4 lg:px-6 py-3.5 sm:py-4',
    cardPad: 'py-4 px-3',
    label: 'text-sm sm:text-base xl:text-lg',
    time: 'text-3xl sm:text-4xl xl:text-5xl',
    nextTag: 'text-xs mt-2 h-4',
  },
};

export const PrayerStrip: React.FC<PrayerStripProps> = ({
  prayers,
  nextPrayerKey,
  now,
  showImsak,
  showDhuha,
  visiblePrayers: visiblePrayersMap,
  glassOpacity,
  customColors,
  clockFont,
  layout,
  size,
  theme,
}) => {
  const visiblePrayers = prayers.filter((p) => {
    if (visiblePrayersMap && typeof visiblePrayersMap[p.key] === 'boolean') {
      return visiblePrayersMap[p.key];
    }
    if (p.key === 'imsak' && !showImsak) return false;
    if (p.key === 'dhuha' && !showDhuha) return false;
    return true;
  });

  if (visiblePrayers.length === 0) return null;

  const nowMs = now.getTime();
  const isLight = theme.isLight;
  const glassStyles = getGlassSurfaceStyles(theme, glassOpacity);
  const cs = getCustomColorStyles(customColors, Boolean(theme.isGlass), glassOpacity);
  const clockFontStyle = clockFont ? { fontFamily: resolveClockFontFamily(clockFont) } : undefined;
  const surfaceStyle = cs.enabled ? cs.surface : glassStyles.surface;

  if (layout === 'sidebar' || layout === 'sidebar-right') {
    const scale = SIDEBAR_SCALE[size] || SIDEBAR_SCALE.md;
    const borderSide = layout === 'sidebar-right' ? 'border-l' : 'border-r';
    const count = visiblePrayers.length;
    const listGapClass = count <= 5 ? 'gap-3.5' : count <= 6 ? 'gap-3' : 'gap-2';
    const cardMaxHeightClass = count <= 3 ? 'max-h-40' : '';

    return (
      <aside
        aria-label="Jadwal Waktu Sholat"
        style={surfaceStyle}
        className={`pointer-events-auto flex flex-col h-full ${borderSide} ${theme.surfaceBg} ${theme.surfaceBorder} px-4 py-3.5 gap-3`}
      >
        <div className="shrink-0 flex items-center justify-between px-1.5 pb-2 border-b border-current/10">
          <span
            style={cs.enabled ? cs.mutedText : undefined}
            className={`text-xs font-semibold tracking-wider ${theme.mutedText}`}
          >
            Jadwal Sholat Hari Ini
          </span>
          <span
            style={{ ...clockFontStyle, ...(cs.enabled ? cs.mutedText : undefined) }}
            className={`text-xs tabular-clock ${theme.mutedText}`}
          >
            {count} Waktu
          </span>
        </div>

        <div
          className={`flex-1 min-h-0 flex flex-col ${
            count <= 3 ? 'justify-center' : ''
          } ${listGapClass}`}
        >
          {visiblePrayers.map((entry) => {
            const isNext = entry.key === nextPrayerKey;
            const isPassed = entry.time.getTime() < nowMs && !isNext;

            return (
              <div
                key={entry.key}
                style={cs.enabled ? (isNext ? cs.activeCard : cs.card) : !isNext ? glassStyles.card : undefined}
                className={`flex-1 min-h-0 ${cardMaxHeightClass} flex items-center justify-between ${scale.cardPad} ${
                  theme.isGlass ? 'rounded-2xl' : 'rounded-xl'
                } border transition-colors ${isNext
                  ? theme.accentActiveCard
                  : theme.cardBg
                    ? theme.cardBg
                    : isLight
                      ? 'bg-stone-50/80 border-stone-200/80'
                      : 'bg-white/[0.025] border-white/[0.06]'
                  }`}
              >
                <div className="flex flex-col min-w-0">
                  <span
                    style={
                      cs.enabled
                        ? isNext
                          ? cs.primaryText
                          : isPassed
                            ? { ...cs.mutedText, opacity: 0.6 }
                            : cs.primaryText
                        : undefined
                    }
                    className={`${scale.label} font-semibold tracking-wide truncate ${isNext
                      ? isLight
                        ? 'text-white'
                        : theme.primaryText
                      : isPassed
                        ? theme.passedText
                        : theme.primaryText
                      }`}
                  >
                    {entry.label}
                  </span>
                  {isNext && (
                    <span
                      style={cs.enabled ? cs.accentText : undefined}
                      className={`${scale.nextTag} font-medium ${theme.accentActiveSub}`}
                    >
                      Waktu Berikutnya
                    </span>
                  )}
                </div>

                <span
                  style={{
                    ...clockFontStyle,
                    ...(cs.enabled
                      ? isNext
                        ? cs.accentText
                        : isPassed
                          ? { ...cs.mutedText, opacity: 0.6 }
                          : cs.primaryText
                      : undefined),
                  }}
                  className={`tabular-clock ${scale.time} font-bold tracking-tight ${isNext
                    ? theme.accentActiveText
                    : isPassed
                      ? theme.passedText
                      : theme.primaryText
                    }`}
                >
                  {entry.formatted}
                </span>
              </div>
            );
          })}
        </div>
      </aside>
    );
  }

  const gridColsClass =
    visiblePrayers.length >= 8
      ? 'grid-cols-4 lg:grid-cols-8'
      : visiblePrayers.length === 7
        ? 'grid-cols-4 lg:grid-cols-7'
        : visiblePrayers.length === 6
          ? 'grid-cols-3 lg:grid-cols-6'
          : visiblePrayers.length === 5
            ? 'grid-cols-2 sm:grid-cols-5'
            : visiblePrayers.length === 4
              ? 'grid-cols-2 sm:grid-cols-4'
              : visiblePrayers.length === 3
                ? 'grid-cols-3'
                : visiblePrayers.length === 2
                  ? 'grid-cols-2'
                  : 'grid-cols-1 max-w-xs mx-auto';

  const scale = CLASSIC_SCALE[size] || CLASSIC_SCALE.md;
  const isFloating = layout === 'floating';
  const isTopStrip = layout === 'top-strip';

  const sectionContainerClass = isFloating
    ? theme.isGlass
      ? `w-full ${theme.surfaceBg} border-t ${theme.surfaceBorder} ${scale.sectionPad}`
      : `w-full bg-black/55 backdrop-blur-md border-t border-white/15 ${scale.sectionPad}`
    : `w-full ${isTopStrip ? 'border-b' : 'border-t'} ${theme.surfaceBg} ${theme.surfaceBorder} ${scale.sectionPad}`;

  return (
    <section
      aria-label="Jadwal Waktu Sholat"
      style={surfaceStyle}
      className={`pointer-events-auto ${sectionContainerClass}`}
    >
      <div className={`grid gap-2 sm:gap-2.5 ${gridColsClass}`}>
        {visiblePrayers.map((entry) => {
          const isNext = entry.key === nextPrayerKey;
          const isPassed = entry.time.getTime() < nowMs && !isNext;

          const cardClass = isFloating
            ? isNext
              ? `${theme.accentActiveCard} shadow-lg`
              : theme.cardBg || 'bg-black/45 border-white/15 backdrop-blur-sm'
            : isNext
              ? theme.accentActiveCard
              : theme.cardBg
                ? theme.cardBg
                : isLight
                  ? 'bg-stone-50/85 border-stone-200/90'
                  : 'bg-white/[0.03] border-white/[0.07]';

          const labelColorClass = isFloating && !theme.isLight
            ? isNext
              ? theme.accentActiveSub
              : isPassed
                ? 'text-stone-400/75'
                : 'text-stone-200'
            : isNext
              ? isLight
                ? 'text-white/90'
                : theme.accentActiveSub
              : isPassed
                ? theme.passedText
                : theme.secondaryText;

          const timeColorClass = isFloating && !theme.isLight
            ? isNext
              ? theme.accentActiveText
              : isPassed
                ? 'text-stone-400/75'
                : 'text-white'
            : isNext
              ? theme.accentActiveText
              : isPassed
                ? theme.passedText
                : theme.primaryText;

          return (
            <div
              key={entry.key}
              style={cs.enabled ? (isNext ? cs.activeCard : cs.card) : !isNext ? glassStyles.card : undefined}
              className={`relative flex flex-col items-center justify-center ${scale.cardPad} ${
                theme.isGlass ? 'rounded-2xl' : 'rounded-lg'
              } border transition-colors ${cardClass}`}
            >
              <div className="flex items-center gap-1.5 mb-1">
                <span
                  style={
                    cs.enabled
                      ? isNext
                        ? cs.primaryText
                        : isPassed
                          ? { ...cs.mutedText, opacity: 0.6 }
                          : cs.mutedText
                      : undefined
                  }
                  className={`${scale.label} font-semibold tracking-wide whitespace-nowrap ${labelColorClass}`}
                >
                  {entry.label}
                </span>
              </div>

              <span
                style={{
                  ...clockFontStyle,
                  ...(cs.enabled
                    ? isNext
                      ? cs.accentText
                      : isPassed
                        ? { ...cs.mutedText, opacity: 0.6 }
                        : cs.primaryText
                    : undefined),
                }}
                className={`tabular-clock ${scale.time} font-bold tracking-tight leading-none ${timeColorClass}`}
              >
                {entry.formatted}
              </span>

              <span
                style={cs.enabled && isNext ? cs.accentText : undefined}
                className={`${scale.nextTag} font-medium leading-none ${isNext ? theme.accentActiveSub : 'opacity-0 select-none'
                  }`}
              >
                Berikutnya
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
};
