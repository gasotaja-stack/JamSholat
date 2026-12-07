import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Monitor } from 'lucide-react';
import {
  ActivePhaseState,
  DisplaySizeOption,
  HijriDateInfo,
  JwsConfig,
  PrayerTimeEntry,
} from '../types/jws';
import { DEFAULT_WALLPAPERS } from '../data/defaultConfig';
import { getTimezoneLabel } from '../data/indonesianCities';
import { formatCountdown } from '../utils/prayerTimes';
import {
  ACCENT_PRESETS,
  getCustomColorStyles,
  getGlassSurfaceStyles,
  getLayoutLabel,
  getQuoteSlideStyles,
  getTypographyStyleVars,
  isDaytimeForAutoMode,
  resolveArabicFontFamily,
  resolveClockFontFamily,
  resolveTheme,
} from '../utils/themes';
import { isHlsUrl, isRtspUrl, maskStreamCredentials } from '../utils/nativeStreamPlayer';

interface AppMiniPreviewProps {
  draftConfig: JwsConfig;
  savedConfig: JwsConfig;
  hasUnsavedChanges: boolean;
  now: Date;
  todayPrayers: PrayerTimeEntry[];
  phaseState: ActivePhaseState;
  gregorianLabel: string;
  hijriInfo: HijriDateInfo;
}

const VIRTUAL_WIDTH = 1280;
const VIRTUAL_HEIGHT = 720;

const TV_HEADER_SCALE: Record<
  DisplaySizeOption,
  {
    headerPad: string;
    clock: string;
    seconds: string;
    tz: string;
    title: string;
    address: string;
    date: string;
    subdate: string;
  }
> = {
  sm: {
    headerPad: 'py-2.5',
    clock: 'text-4xl',
    seconds: 'text-xl',
    tz: 'text-xs',
    title: 'text-xl',
    address: 'text-xs',
    date: 'text-sm',
    subdate: 'text-xs',
  },
  md: {
    headerPad: 'py-3',
    clock: 'text-5xl',
    seconds: 'text-2xl',
    tz: 'text-sm',
    title: 'text-2xl',
    address: 'text-sm',
    date: 'text-sm',
    subdate: 'text-xs',
  },
  lg: {
    headerPad: 'py-4',
    clock: 'text-6xl',
    seconds: 'text-3xl',
    tz: 'text-sm',
    title: 'text-3xl',
    address: 'text-sm',
    date: 'text-base',
    subdate: 'text-sm',
  },
  xl: {
    headerPad: 'py-5',
    clock: 'text-7xl',
    seconds: 'text-4xl',
    tz: 'text-base',
    title: 'text-4xl',
    address: 'text-base',
    date: 'text-lg',
    subdate: 'text-base',
  },
};

const TV_SIDEBAR_WIDTH: Record<DisplaySizeOption, string> = {
  sm: 'w-80',
  md: 'w-96',
  lg: 'w-[26rem]',
  xl: 'w-[30rem]',
};

const TV_SIDEBAR_SCALE: Record<
  DisplaySizeOption,
  { cardPad: string; label: string; time: string; nextTag: string }
> = {
  sm: { cardPad: 'px-4 py-2', label: 'text-sm', time: 'text-2xl', nextTag: 'text-[11px]' },
  md: { cardPad: 'px-5 py-2.5', label: 'text-lg', time: 'text-3xl', nextTag: 'text-xs' },
  lg: { cardPad: 'px-5 py-3', label: 'text-xl', time: 'text-4xl', nextTag: 'text-xs' },
  xl: { cardPad: 'px-6 py-3.5', label: 'text-2xl', time: 'text-5xl', nextTag: 'text-sm' },
};

const TV_CLASSIC_SCALE: Record<
  DisplaySizeOption,
  { sectionPad: string; cardPad: string; label: string; time: string; nextTag: string }
> = {
  sm: {
    sectionPad: 'px-6 py-2',
    cardPad: 'py-2 px-1.5',
    label: 'text-xs',
    time: 'text-2xl',
    nextTag: 'text-[10px] mt-1 h-3',
  },
  md: {
    sectionPad: 'px-6 py-3',
    cardPad: 'py-3 px-2',
    label: 'text-sm',
    time: 'text-3xl',
    nextTag: 'text-[11px] mt-1.5 h-3.5',
  },
  lg: {
    sectionPad: 'px-6 py-3.5',
    cardPad: 'py-3.5 px-2.5',
    label: 'text-base',
    time: 'text-4xl',
    nextTag: 'text-xs mt-1.5 h-4',
  },
  xl: {
    sectionPad: 'px-6 py-4',
    cardPad: 'py-4 px-3',
    label: 'text-lg',
    time: 'text-5xl',
    nextTag: 'text-xs mt-2 h-4',
  },
};

const TV_MARQUEE_SCALE: Record<DisplaySizeOption, { bar: string; text: string }> = {
  sm: { bar: 'h-10', text: 'text-sm font-medium' },
  md: { bar: 'h-12', text: 'text-base font-medium' },
  lg: { bar: 'h-14', text: 'text-xl font-medium' },
  xl: { bar: 'h-18', text: 'text-2xl font-semibold' },
};

export const AppMiniPreview: React.FC<AppMiniPreviewProps> = ({
  draftConfig,
  savedConfig,
  hasUnsavedChanges,
  now,
  todayPrayers,
  phaseState,
  gregorianLabel,
  hijriInfo,
}) => {
  const frameRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);
  const [compareMode, setCompareMode] = useState<'draft' | 'saved'>('draft');
  const [bgFailed, setBgFailed] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!hasUnsavedChanges && compareMode === 'saved') {
      setCompareMode('draft');
    }
  }, [hasUnsavedChanges, compareMode]);

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;

    const updateScale = () => {
      const width = el.clientWidth;
      if (width > 0) {
        setScale(width / VIRTUAL_WIDTH);
      }
    };

    updateScale();
    const observer = new ResizeObserver(updateScale);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const previewConfig = compareMode === 'saved' && hasUnsavedChanges ? savedConfig : draftConfig;
  const isDaytime = useMemo(
    () => isDaytimeForAutoMode(now, todayPrayers),
    [now, todayPrayers]
  );
  const theme = useMemo(
    () =>
      resolveTheme(
        previewConfig.theme,
        previewConfig.accentColor,
        previewConfig.colorMode,
        isDaytime
      ),
    [previewConfig.theme, previewConfig.accentColor, previewConfig.colorMode, isDaytime]
  );
  const glassStyles = useMemo(
    () => getGlassSurfaceStyles(theme, previewConfig.glassOpacity),
    [theme, previewConfig.glassOpacity]
  );
  const customStyle = useMemo(
    () =>
      getCustomColorStyles(
        previewConfig.customColors,
        Boolean(theme.isGlass),
        previewConfig.glassOpacity
      ),
    [previewConfig.customColors, theme.isGlass, previewConfig.glassOpacity]
  );
  const typographyVars = useMemo(
    () =>
      getTypographyStyleVars(
        previewConfig.uiFont,
        previewConfig.clockFont,
        previewConfig.arabicFont
      ),
    [previewConfig.uiFont, previewConfig.clockFont, previewConfig.arabicFont]
  );
  const clockFontStyle = useMemo(
    () => ({ fontFamily: resolveClockFontFamily(previewConfig.clockFont) }),
    [previewConfig.clockFont]
  );
  const arabicFontStyle = useMemo(
    () => ({ fontFamily: resolveArabicFontFamily(previewConfig.arabicFont) }),
    [previewConfig.arabicFont]
  );
  const quoteStyles = useMemo(
    () => getQuoteSlideStyles(theme, previewConfig.customColors),
    [theme, previewConfig.customColors]
  );
  const headerBarStyle = customStyle.enabled ? customStyle.header : glassStyles.header;
  const surfacePanelStyle = customStyle.enabled ? customStyle.surface : glassStyles.surface;
  const marqueeBarStyle = customStyle.enabled ? customStyle.marquee : glassStyles.marquee;

  const headerScale = TV_HEADER_SCALE[previewConfig.headerSize] || TV_HEADER_SCALE.lg;
  const sidebarWidth = TV_SIDEBAR_WIDTH[previewConfig.prayerTimeSize] || TV_SIDEBAR_WIDTH.md;
  const sidebarScale = TV_SIDEBAR_SCALE[previewConfig.prayerTimeSize] || TV_SIDEBAR_SCALE.md;
  const classicScale = TV_CLASSIC_SCALE[previewConfig.prayerTimeSize] || TV_CLASSIC_SCALE.md;
  const marqueeScale = TV_MARQUEE_SCALE[previewConfig.runningTextSize] || TV_MARQUEE_SCALE.md;

  const visiblePrayers = useMemo(
    () =>
      todayPrayers.filter((p) => {
        if (previewConfig.visiblePrayers && typeof previewConfig.visiblePrayers[p.key] === 'boolean') {
          return previewConfig.visiblePrayers[p.key];
        }
        if (p.key === 'imsak' && !previewConfig.showImsak) return false;
        if (p.key === 'dhuha' && !previewConfig.showDhuha) return false;
        return true;
      }),
    [todayPrayers, previewConfig.visiblePrayers, previewConfig.showImsak, previewConfig.showDhuha]
  );

  const hoursStr = String(now.getHours()).padStart(2, '0');
  const minsStr = String(now.getMinutes()).padStart(2, '0');
  const secsStr = String(now.getSeconds()).padStart(2, '0');
  const nowMs = now.getTime();
  const isLight = theme.isLight;

  const wallpaper =
    previewConfig.wallpapers.length > 0 ? previewConfig.wallpapers[0] : DEFAULT_WALLPAPERS[0];
  const sampleQuote = previewConfig.quotes.find(
    (q) =>
      q.enabled !== false &&
      (q.translation.trim().length > 0 || q.arabic.trim().length > 0)
  );
  const marqueeText =
    previewConfig.runningTexts.filter((t) => t.trim().length > 0).join('   ◆   ') ||
    `${previewConfig.mosqueName} — ${previewConfig.mosqueAddress}`;

  const accentLabel =
    ACCENT_PRESETS.find((a) => a.id === (previewConfig.accentColor || 'default'))?.label ||
    'Ikuti Tema';

  const classicGridCols =
    visiblePrayers.length >= 8
      ? 'grid-cols-8'
      : visiblePrayers.length === 7
        ? 'grid-cols-7'
        : visiblePrayers.length === 6
          ? 'grid-cols-6'
          : visiblePrayers.length === 5
            ? 'grid-cols-5'
            : visiblePrayers.length === 4
              ? 'grid-cols-4'
              : visiblePrayers.length === 3
                ? 'grid-cols-3'
                : visiblePrayers.length === 2
                  ? 'grid-cols-2'
                  : 'grid-cols-1';

  const renderMiniJumbotron = (extraBottomPad = false) => (
    <div
      className={`relative flex-1 min-h-0 h-full overflow-hidden ${
        theme.isGlass ? 'bg-transparent' : 'bg-[#06120F]'
      }`}
    >
      {!theme.isGlass &&
        (!bgFailed[wallpaper] ? (
          <img
            src={wallpaper}
            alt="Pratinjau latar masjid"
            referrerPolicy="no-referrer"
            onError={() => setBgFailed((prev) => ({ ...prev, [wallpaper]: true }))}
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-emerald-950 via-[#081c17] to-black" />
        ))}
      <div
        className={`absolute inset-0 ${
          theme.isGlass
            ? 'bg-gradient-to-t from-black/55 via-black/35 to-black/25'
            : 'bg-gradient-to-t from-black/85 via-black/55 to-black/45'
        }`}
      />
      <div
        className={`relative z-10 w-full h-full flex flex-col justify-center items-center px-12 text-center text-white space-y-4 ${extraBottomPad ? 'pb-28' : ''
          }`}
      >
        {previewConfig.youtubeLiveEnabled && previewConfig.youtubeLiveUrl.trim() ? (
          <div className="px-6 py-4 rounded-2xl bg-black/75 border border-rose-500/60 space-y-2 max-w-xl">
            <span className="inline-block px-2.5 py-1 rounded bg-rose-600 text-xs font-bold uppercase tracking-wider text-white">
              Siaran Langsung Penuh Aktif
            </span>
            <p className="text-lg font-semibold text-white">
              {isRtspUrl(previewConfig.youtubeLiveUrl)
                ? 'RTSP Live Stream (Native STB)'
                : isHlsUrl(previewConfig.youtubeLiveUrl)
                  ? 'HLS (.m3u8) Live Stream'
                  : 'YouTube Live Stream'}
            </p>
            <p className="text-xs text-stone-300 truncate">
              {maskStreamCredentials(previewConfig.youtubeLiveUrl)}
            </p>
          </div>
        ) : (
          <div className="max-w-3xl w-full space-y-4">
            {sampleQuote?.arabic && (
              <p
                dir="rtl"
                style={{ ...arabicFontStyle, ...quoteStyles.arabic }}
                className={`font-arabic text-4xl leading-[1.8] ${
                  quoteStyles.useDarkText ? 'text-emerald-900' : 'text-amber-200'
                }`}
              >
                {sampleQuote.arabic}
              </p>
            )}
            <p
              style={quoteStyles.translation}
              className={`text-xl font-medium leading-relaxed max-w-2xl mx-auto ${
                quoteStyles.useDarkText ? 'text-stone-900' : 'text-stone-100'
              }`}
            >
              “
              {sampleQuote?.translation ||
                'Luruskan dan rapatkan shaf untuk kesempurnaan sholat berjamaah.'}
              ”
            </p>
            {sampleQuote?.source && (
              <p
                style={quoteStyles.source}
                className={`text-sm font-semibold ${
                  quoteStyles.useDarkText ? 'text-amber-800' : 'text-amber-300'
                }`}
              >
                {sampleQuote.source}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );

  const renderMiniSidebar = (side: 'left' | 'right') => {
    const count = visiblePrayers.length;
    const listGapClass = count <= 5 ? 'gap-3.5' : count <= 6 ? 'gap-3' : 'gap-2';
    const cardMaxHeightClass = count <= 3 ? 'max-h-40' : '';
    return (
    <div className={`${sidebarWidth} shrink-0 h-full`}>
      <div
        style={surfacePanelStyle}
        className={`flex flex-col h-full ${side === 'right' ? 'border-l' : 'border-r'
          } ${theme.surfaceBg} ${theme.surfaceBorder} px-4 py-3.5 gap-3`}
      >
        <div className="shrink-0 flex items-center justify-between px-1.5 pb-2 border-b border-current/10">
          <span
            style={customStyle.enabled ? customStyle.mutedText : undefined}
            className={`text-xs font-semibold tracking-wider ${theme.mutedText}`}
          >
            Jadwal Sholat Hari Ini
          </span>
          <span
            style={{ ...clockFontStyle, ...(customStyle.enabled ? customStyle.mutedText : undefined) }}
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
            const isNext = entry.key === phaseState.nextPrayer.key;
            const isPassed = entry.time.getTime() < nowMs && !isNext;
            return (
              <div
                key={entry.key}
                style={
                  customStyle.enabled
                    ? isNext
                      ? customStyle.activeCard
                      : customStyle.card
                    : !isNext
                      ? glassStyles.card
                      : undefined
                }
                className={`flex-1 min-h-0 ${cardMaxHeightClass} flex items-center justify-between ${sidebarScale.cardPad} ${
                  theme.isGlass ? 'rounded-2xl' : 'rounded-xl'
                } border ${isNext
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
                    style={customStyle.enabled ? (isPassed ? { ...customStyle.mutedText, opacity: 0.6 } : customStyle.primaryText) : undefined}
                    className={`${sidebarScale.label} font-semibold tracking-wide truncate ${isNext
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
                      style={customStyle.enabled ? customStyle.accentText : undefined}
                      className={`${sidebarScale.nextTag} font-medium ${theme.accentActiveSub}`}
                    >
                      Waktu Berikutnya
                    </span>
                  )}
                </div>
                <span
                  style={{
                    ...clockFontStyle,
                    ...(customStyle.enabled
                      ? isNext
                        ? customStyle.accentText
                        : isPassed
                          ? { ...customStyle.mutedText, opacity: 0.6 }
                          : customStyle.primaryText
                      : undefined),
                  }}
                  className={`tabular-clock ${sidebarScale.time} font-bold tracking-tight ${isNext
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
      </div>
    </div>
    );
  };

  const renderMiniHorizontalStrip = (variant: 'bottom' | 'top' | 'floating') => {
    if (visiblePrayers.length === 0) return null;
    const isFloating = variant === 'floating';
    const wrapperClass = isFloating
      ? theme.isGlass
        ? `w-full ${theme.surfaceBg} border-t ${theme.surfaceBorder} ${classicScale.sectionPad}`
        : `w-full bg-black/55 backdrop-blur-md border-t border-white/15 ${classicScale.sectionPad}`
      : `shrink-0 w-full ${variant === 'top' ? 'border-b' : 'border-t'} ${theme.surfaceBg} ${theme.surfaceBorder} ${classicScale.sectionPad}`;

    return (
      <div style={surfacePanelStyle} className={wrapperClass}>
        <div className={`grid gap-2.5 ${classicGridCols}`}>
          {visiblePrayers.map((entry) => {
            const isNext = entry.key === phaseState.nextPrayer.key;
            const isPassed = entry.time.getTime() < nowMs && !isNext;

            const cardClass = isFloating
              ? isNext
                ? theme.accentActiveCard
                : theme.cardBg || 'bg-black/45 border-white/15'
              : isNext
                ? theme.accentActiveCard
                : theme.cardBg
                  ? theme.cardBg
                  : isLight
                    ? 'bg-stone-50/85 border-stone-200/90'
                    : 'bg-white/[0.03] border-white/[0.07]';

            const labelClass = isFloating && !theme.isLight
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

            const timeClass = isFloating && !theme.isLight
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
                style={
                  customStyle.enabled
                    ? isNext
                      ? customStyle.activeCard
                      : customStyle.card
                    : !isNext
                      ? glassStyles.card
                      : undefined
                }
                className={`relative flex flex-col items-center justify-center ${classicScale.cardPad} ${
                  theme.isGlass ? 'rounded-2xl' : 'rounded-lg'
                } border ${cardClass}`}
              >
                <span
                  style={
                    customStyle.enabled
                      ? isNext
                        ? customStyle.primaryText
                        : isPassed
                          ? { ...customStyle.mutedText, opacity: 0.6 }
                          : customStyle.mutedText
                      : undefined
                  }
                  className={`${classicScale.label} font-semibold tracking-wide whitespace-nowrap mb-1 ${labelClass}`}
                >
                  {entry.label}
                </span>
                <span
                  style={{
                    ...clockFontStyle,
                    ...(customStyle.enabled
                      ? isNext
                        ? customStyle.accentText
                        : isPassed
                          ? { ...customStyle.mutedText, opacity: 0.6 }
                          : customStyle.primaryText
                      : undefined),
                  }}
                  className={`tabular-clock ${classicScale.time} font-bold tracking-tight leading-none ${timeClass}`}
                >
                  {entry.formatted}
                </span>
                <span
                  style={customStyle.enabled && isNext ? customStyle.accentText : undefined}
                  className={`${classicScale.nextTag} font-medium leading-none ${isNext ? theme.accentActiveSub : 'opacity-0'
                    }`}
                >
                  Berikutnya
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="w-full flex flex-col gap-3">
      {/* Top Preview Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2 min-w-0">
          <Monitor className="w-4 h-4 text-emerald-300 shrink-0" />
          <span className="text-xs font-semibold text-white whitespace-nowrap">
            Live Preview
          </span>
          <span aria-hidden="true" className="text-stone-500 text-xs">
            ·
          </span>
          <span className="text-xs text-stone-300 truncate">
            {theme.name} / {accentLabel} / {getLayoutLabel(previewConfig.layout)}
          </span>
        </div>

        {hasUnsavedChanges && (
          <div
            className="flex items-center gap-1 p-0.5 rounded-lg bg-black/60 border border-white/15 shrink-0"
            role="group"
            aria-label="Bandingkan pratinjau"
          >
            <button
              type="button"
              onClick={() => setCompareMode('draft')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${compareMode === 'draft'
                ? 'bg-emerald-700 text-white'
                : 'text-stone-300 hover:text-white'
                }`}
            >
              Draft Baru
            </button>
            <button
              type="button"
              onClick={() => setCompareMode('saved')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${compareMode === 'saved'
                ? 'bg-white/15 text-white'
                : 'text-stone-300 hover:text-white'
                }`}
            >
              Saat Ini
            </button>
          </div>
        )}
      </div>

      {/* Miniature 16:9 TV Display Frame */}
      <div className="relative rounded-xl border border-white/15 bg-black shadow-2xl overflow-hidden">
        <div ref={frameRef} className="relative w-full aspect-video overflow-hidden">
          <div
            className={`absolute top-0 left-0 flex flex-col overflow-hidden select-none pointer-events-none ${theme.rootBg}`}
            style={{
              ...typographyVars,
              ...(customStyle.enabled ? customStyle.root : undefined),
              width: `${VIRTUAL_WIDTH}px`,
              height: `${VIRTUAL_HEIGHT}px`,
              transform: `scale(${scale})`,
              transformOrigin: 'top left',
            }}
          >
            {theme.isGlass && (
              <div aria-hidden="true" className="absolute inset-0 z-0 overflow-hidden bg-[#06120F]">
                {!bgFailed[wallpaper] ? (
                  <img
                    src={wallpaper}
                    alt=""
                    referrerPolicy="no-referrer"
                    onError={() => setBgFailed((prev) => ({ ...prev, [wallpaper]: true }))}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-emerald-950 via-[#081c17] to-black" />
                )}
              </div>
            )}
            {/* MINI HEADER */}
            {previewConfig.layout === 'clock-focus' ? (
              <div
                style={headerBarStyle}
                className={`relative z-10 shrink-0 border-b ${theme.headerBg} ${theme.headerBorder} px-8 py-3 flex items-center justify-between gap-4`}
              >
                <div className="min-w-0">
                  <p
                    style={customStyle.enabled ? customStyle.primaryText : undefined}
                    className={`${headerScale.title} font-bold tracking-tight truncate ${theme.primaryText}`}
                  >
                    {previewConfig.mosqueName || 'Nama Masjid'}
                  </p>
                  <p
                    style={customStyle.enabled ? customStyle.mutedText : undefined}
                    className={`${headerScale.address} truncate ${theme.secondaryText}`}
                  >
                    {previewConfig.mosqueAddress || 'Alamat Masjid'}
                  </p>
                </div>
                <div className="text-right shrink-0 flex flex-col items-end justify-center leading-tight gap-0.5">
                  <p
                    style={customStyle.enabled ? customStyle.primaryText : undefined}
                    className={`${headerScale.date} font-semibold ${theme.primaryText}`}
                  >
                    {gregorianLabel}
                  </p>
                  <p
                    style={customStyle.enabled ? customStyle.mutedText : undefined}
                    className={`${headerScale.subdate} ${theme.secondaryText}`}
                  >
                    {hijriInfo.formatted}
                  </p>
                  <p
                    style={{
                      ...clockFontStyle,
                      ...(customStyle.enabled ? customStyle.accentText : undefined),
                    }}
                    className={`tabular-clock font-semibold ${headerScale.subdate} ${theme.accentText}`}
                  >
                    Menuju {phaseState.nextPrayer.label} -
                    {formatCountdown(phaseState.secondsRemaining)}
                  </p>
                </div>
              </div>
            ) : (
              <div
                style={headerBarStyle}
                className={`relative z-10 shrink-0 border-b ${theme.headerBg} ${theme.headerBorder} px-8 ${headerScale.headerPad}`}
              >
                <div className="grid grid-cols-12 items-center gap-4">
                  <div className="col-span-4 flex items-baseline gap-2.5">
                    <div
                      style={{
                        ...clockFontStyle,
                        ...(customStyle.enabled ? customStyle.clockText : undefined),
                      }}
                      className={`tabular-clock font-bold tracking-tight leading-none ${theme.clockText} ${headerScale.clock}`}
                    >
                      <span>{hoursStr}</span>
                      <span className="opacity-70 mx-0.5">:</span>
                      <span>{minsStr}</span>
                      {previewConfig.showSeconds && (
                        <span className={`${headerScale.seconds} opacity-75 ml-1.5 font-semibold`}>
                          {secsStr}
                        </span>
                      )}
                    </div>
                    <span
                      style={customStyle.enabled ? customStyle.mutedText : undefined}
                      className={`${headerScale.tz} font-semibold ${theme.mutedText}`}
                    >
                      {getTimezoneLabel(previewConfig.tz)}
                    </span>
                  </div>

                  <div className="col-span-4 text-center min-w-0">
                    <p
                      style={customStyle.enabled ? customStyle.primaryText : undefined}
                      className={`${headerScale.title} font-bold tracking-tight truncate ${theme.primaryText}`}
                    >
                      {previewConfig.mosqueName || 'Nama Masjid'}
                    </p>
                    <p
                      style={customStyle.enabled ? customStyle.mutedText : undefined}
                      className={`${headerScale.address} truncate mt-0.5 ${theme.secondaryText}`}
                    >
                      {previewConfig.mosqueAddress || 'Alamat Masjid'}
                    </p>
                  </div>

                  <div className="col-span-4 text-right flex flex-col items-end justify-center min-w-0 leading-tight gap-0.5">
                    <p
                      style={customStyle.enabled ? customStyle.primaryText : undefined}
                      className={`${headerScale.date} font-semibold truncate ${theme.primaryText}`}
                    >
                      {gregorianLabel}
                    </p>
                    <p
                      style={customStyle.enabled ? customStyle.mutedText : undefined}
                      className={`${headerScale.subdate} truncate ${theme.secondaryText}`}
                    >
                      {hijriInfo.formatted}
                    </p>
                    <p
                      style={{
                        ...clockFontStyle,
                        ...(customStyle.enabled ? customStyle.accentText : undefined),
                      }}
                      className={`tabular-clock font-semibold truncate ${headerScale.subdate} ${theme.accentText}`}
                    >
                      Menuju {phaseState.nextPrayer.label} -
                      {formatCountdown(phaseState.secondsRemaining)}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* MINI BODY */}
            <div className="relative z-10 flex-1 min-h-0 flex flex-col overflow-hidden">
            {previewConfig.layout === 'sidebar' ? (
              <div className="flex-1 min-h-0 flex flex-row overflow-hidden">
                {renderMiniSidebar('left')}
                {renderMiniJumbotron()}
              </div>
            ) : previewConfig.layout === 'sidebar-right' ? (
              <div className="flex-1 min-h-0 flex flex-row overflow-hidden">
                {renderMiniJumbotron()}
                {renderMiniSidebar('right')}
              </div>
            ) : previewConfig.layout === 'top-strip' ? (
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                {renderMiniHorizontalStrip('top')}
                {renderMiniJumbotron()}
              </div>
            ) : previewConfig.layout === 'floating-glass' ? (
              <div className="relative flex-1 min-h-0 overflow-hidden">
                {renderMiniJumbotron(true)}
                <div className="absolute inset-x-0 bottom-0 z-20">
                  {renderMiniHorizontalStrip('floating')}
                </div>
              </div>
            ) : previewConfig.layout === 'clock-focus' ? (
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                <div className="flex-1 min-h-0 flex flex-row overflow-hidden">
                  <div
                    style={glassStyles.surface}
                    className={`w-[38%] shrink-0 border-r ${theme.surfaceBg} ${theme.surfaceBorder} px-6 py-6 flex flex-col items-center justify-center text-center gap-5`}
                  >
                    <div className="space-y-1">
                      <div
                        className={`tabular-clock font-bold tracking-tight leading-none ${theme.clockText} text-8xl`}
                      >
                        <span>{hoursStr}</span>
                        <span className="opacity-70 mx-0.5">:</span>
                        <span>{minsStr}</span>
                      </div>
                      <div className="flex items-center justify-center gap-2">
                        {previewConfig.showSeconds && (
                          <span className={`tabular-clock text-2xl font-semibold ${theme.secondaryText}`}>
                            :{secsStr}
                          </span>
                        )}
                        <span className={`text-base font-semibold ${theme.mutedText}`}>
                          {getTimezoneLabel(previewConfig.tz)}
                        </span>
                      </div>
                    </div>

                    <div className={`w-full max-w-sm rounded-xl border px-5 py-4 ${theme.accentActiveCard}`}>
                      <p className={`text-sm font-medium ${theme.accentActiveSub}`}>
                        Menuju Waktu {phaseState.nextPrayer.label}
                      </p>
                      <p className={`tabular-clock text-5xl font-bold mt-1 leading-none ${theme.accentActiveText}`}>
                        -{formatCountdown(phaseState.secondsRemaining)}
                      </p>
                      <p className={`text-xs mt-2 opacity-85 ${theme.accentActiveSub}`}>
                        Jadwal {phaseState.nextPrayer.label}: {phaseState.nextPrayer.formatted}{' '}
                        {getTimezoneLabel(previewConfig.tz)}
                      </p>
                    </div>

                    <p className={`text-sm truncate max-w-full ${theme.mutedText}`}>
                      {previewConfig.locationName}
                    </p>
                  </div>
                  {renderMiniJumbotron()}
                </div>
                {renderMiniHorizontalStrip('bottom')}
              </div>
            ) : (
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                {renderMiniJumbotron()}
                {renderMiniHorizontalStrip('bottom')}
              </div>
            )}
            </div>

            {/* MINI RUNNING TEXT FOOTER */}
            <div
              style={{
                ...marqueeBarStyle,
                ...(customStyle.enabled ? customStyle.marqueeText : undefined),
              }}
              className={`relative z-10 shrink-0 ${marqueeScale.bar} border-t ${theme.marqueeBg} ${theme.marqueeBorder} ${theme.marqueeText} flex items-center overflow-hidden px-6`}
            >
              <div className={`whitespace-nowrap truncate ${marqueeScale.text} tracking-wide`}>
                {marqueeText}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Quiet caption below preview */}
      <p className="text-xs text-stone-400 px-1">
        {compareMode === 'saved' && hasUnsavedChanges
          ? 'Menampilkan tampilan tersimpan saat ini sebagai pembanding.'
          : 'Perubahan warna, tema, tata letak, dan ukuran tampil langsung di sini sebelum Anda menyimpannya.'}
      </p>
    </div>
  );
};
