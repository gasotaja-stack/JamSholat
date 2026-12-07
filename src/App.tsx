import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CalendarDays,
  Maximize2,
  Minimize2,
  Radio,
  Settings,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ActivePhaseState, JwsConfig, JwsPhase, ScheduledMediaItem } from './types/jws';
import {
  calculatePrayerTimesForDate,
  computeActivePhase,
  formatCountdown,
  formatIndonesianDate,
  getUpcomingIslamicHolidays,
  gregorianToHijri,
} from './utils/prayerTimes';
import { getTimezoneLabel } from './data/indonesianCities';
import { DEFAULT_WALLPAPERS } from './data/defaultConfig';
import {
  HEADER_SCALE,
  RUNNING_TEXT_SCALE,
  SIDEBAR_WIDTH_SCALE,
  getCustomColorStyles,
  getGlassSurfaceStyles,
  getTypographyStyleVars,
  isDaytimeForAutoMode,
  resolveClockFontFamily,
  resolveTheme,
} from './utils/themes';
import {
  STB_SETTINGS_UPDATED_EVENT,
  fetchSettingsFromApi,
  fetchSettingsWithStatus,
  hasLocalSavedConfig,
  isAdminOnlyApp,
  loadSavedConfig,
  parseStbEventDetail,
  postSettingsToApi,
  saveConfigToStorage,
  subscribeConfigSync,
} from './utils/configStorage';
import { soundEngine } from './utils/soundEngine';
import { findTriggeredScheduledMedia } from './utils/scheduledMedia';
import { isLiveStreamUrl } from './utils/videoStore';
import {
  isNativeStreamPlayerAvailable,
  isNativeStreamUrl,
} from './utils/nativeStreamPlayer';
import { PrayerStrip } from './components/PrayerStrip';
import { JumbotronShowcase } from './components/JumbotronShowcase';
import { PhaseOverlay } from './components/PhaseOverlay';
import { ScheduledMediaOverlay } from './components/ScheduledMediaOverlay';
import { SettingsModal } from './components/SettingsModal';
import { MonthlyScheduleModal } from './components/MonthlyScheduleModal';

type AppRoute = 'display' | 'admin';

function getRouteFromHash(hash: string): AppRoute {
  if (isAdminOnlyApp()) {
    return 'admin';
  }
  const cleaned = hash.replace(/^#/, '').trim().toLowerCase();
  if (
    cleaned === '/admin' ||
    cleaned === 'admin' ||
    cleaned.startsWith('/admin/') ||
    cleaned.startsWith('/admin?')
  ) {
    return 'admin';
  }
  return 'display';
}

interface SimulationState {
  phase: Exclude<JwsPhase, 'normal'>;
  endsAt: number;
  prayerLabel: string;
}

interface ActiveMediaPlayback {
  item: ScheduledMediaItem;
  triggerSource: 'scheduled' | 'manual';
  playNonce: number;
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() => getRouteFromHash(window.location.hash));
  const [config, setConfig] = useState<JwsConfig>(loadSavedConfig);
  const [now, setNow] = useState<Date>(() => new Date());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [monthlyOpen, setMonthlyOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [simulation, setSimulation] = useState<SimulationState | null>(null);
  const [activeMedia, setActiveMedia] = useState<ActiveMediaPlayback | null>(null);
  const [activeSlideBg, setActiveSlideBg] = useState<string>(
    () => config.wallpapers[0] || DEFAULT_WALLPAPERS[0]
  );
  const [glassBgFailed, setGlassBgFailed] = useState<Record<string, boolean>>({});
  const [glassBackdropEl, setGlassBackdropEl] = useState<HTMLDivElement | null>(null);
  const [jumbotronNativeStreamActive, setJumbotronNativeStreamActive] = useState(false);

  const prevPhaseRef = useRef<JwsPhase>('normal');
  const hideTimerRef = useRef<number | null>(null);
  const firedScheduleKeysRef = useRef<Set<string>>(new Set());
  const lastRemoteCmdIdRef = useRef<string | null>(null);

  const adminOnlyApp = isAdminOnlyApp();

  // Hash-based routing (#/ for main display, #/admin for remote settings page)
  useEffect(() => {
    if (adminOnlyApp) {
      if (window.location.hash !== '#/admin') {
        window.history.replaceState(null, '', '#/admin');
      }
      setRoute('admin');
      return;
    }

    if (!window.location.hash || window.location.hash === '#') {
      window.history.replaceState(null, '', '#/');
    }

    const handleHashChange = () => {
      const nextRoute = getRouteFromHash(window.location.hash);
      setRoute(nextRoute);
      // Always reload latest saved config from localStorage when switching routes
      setConfig(loadSavedConfig());
      if (nextRoute === 'admin') {
        setSettingsOpen(false);
        setMonthlyOpen(false);
      }
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [adminOnlyApp]);

  // Initial load from GET /api/settings on STB / web display.
  // If STB SharedPreferences is still empty ({}) while localStorage already has user settings,
  // seed POST /api/settings immediately so new Admin phones always pull the STB's real settings.
  useEffect(() => {
    if (adminOnlyApp) return;
    let active = true;
    fetchSettingsWithStatus(10000).then((res) => {
      if (!active) return;
      if (res.config) {
        setConfig(res.config);
      } else if (res.ok && res.empty && hasLocalSavedConfig()) {
        const localCfg = loadSavedConfig();
        postSettingsToApi(localCfg, 15000).catch(() => {});
      }
    });
    return () => {
      active = false;
    };
  }, [adminOnlyApp]);

  // Listen to native Android STB / WebView live update events ('stb-settings-updated')
  // Supports both CustomEvent with settings payload in `event.detail` AND signal-only events
  useEffect(() => {
    let cancelled = false;
    const handleStbSettingsUpdated = (event: Event) => {
      const customEvent = event as CustomEvent<unknown>;
      const payloadConfig = parseStbEventDetail(customEvent.detail);
      if (payloadConfig) {
        saveConfigToStorage(payloadConfig, { broadcast: false });
        setConfig(payloadConfig);
        return;
      }

      // Signal-only event: re-fetch fresh settings from GET /api/settings (fallback to localStorage)
      fetchSettingsFromApi().then((remoteConfig) => {
        if (cancelled) return;
        setConfig(remoteConfig || loadSavedConfig());
      });
    };

    window.addEventListener(STB_SETTINGS_UPDATED_EVENT, handleStbSettingsUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener(STB_SETTINGS_UPDATED_EVENT, handleStbSettingsUpdated);
    };
  }, []);

  // Automatic real-time sync across tabs/windows via localStorage storage event + BroadcastChannel
  useEffect(() => {
    return subscribeConfigSync((nextConfig) => {
      setConfig(nextConfig);
    });
  }, []);

  // Persist updates to localStorage and broadcast to other open tabs
  const commitConfig = useCallback((next: JwsConfig | ((prev: JwsConfig) => JwsConfig)) => {
    setConfig((prev) => {
      const resolved = typeof next === 'function' ? next(prev) : next;
      saveConfigToStorage(resolved);
      return resolved;
    });
  }, []);

  // Master 1-second clock tick
  useEffect(() => {
    const interval = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);

  // Keep screen awake (Wake Lock API) when running on TV / tablet / desktop main display
  useEffect(() => {
    if (route !== 'display') return;
    let wakeLock: { release: () => Promise<void> } | null = null;
    const requestWakeLock = async () => {
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
        };
        if (nav.wakeLock) {
          wakeLock = await nav.wakeLock.request('screen');
        }
      } catch {
        // Wake lock optional
      }
    };
    requestWakeLock();
    const onVisChange = () => {
      if (document.visibilityState === 'visible') {
        requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisChange);
      wakeLock?.release().catch(() => {});
    };
  }, [route]);

  // Fullscreen change sync
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen restriction inside sandboxed iframe
    }
  }, []);

  // Auto-hide top-right utility toolbar after 6 seconds of mouse inactivity (respects adminBarMode)
  const adminBarMode = config.adminBarMode || 'auto-hide';

  const pokeControls = useCallback(() => {
    if (adminBarMode === 'hidden') {
      setControlsVisible(false);
      return;
    }
    setControlsVisible(true);
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (adminBarMode === 'auto-hide') {
      hideTimerRef.current = window.setTimeout(() => {
        if (!settingsOpen && !monthlyOpen) {
          setControlsVisible(false);
        }
      }, 6000);
    }
  }, [adminBarMode, settingsOpen, monthlyOpen]);

  useEffect(() => {
    if (route !== 'display') return;
    pokeControls();
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, [pokeControls, route]);

  // Keyboard shortcuts on main display: Escape closes modals/simulation, F toggles fullscreen, S opens Settings
  useEffect(() => {
    if (route !== 'display') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (simulation) {
          setSimulation(null);
          soundEngine.stopCustomAudio();
        } else if (activeMedia) {
          setActiveMedia(null);
        } else if (settingsOpen) {
          setSettingsOpen(false);
        } else if (monthlyOpen) {
          setMonthlyOpen(false);
        }
      } else if (
        (e.key === 'f' || e.key === 'F') &&
        !settingsOpen &&
        !monthlyOpen &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        toggleFullscreen();
      } else if (
        (e.key === 's' || e.key === 'S') &&
        !settingsOpen &&
        !monthlyOpen &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        setSettingsOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [route, simulation, activeMedia, settingsOpen, monthlyOpen, toggleFullscreen]);

  // Offline prayer calculation powered by `adhan` library (no internet API required)
  const dateKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;

  const { todayPrayers, tomorrowPrayers, hijriInfo, gregorianLabel, holidays } = useMemo(() => {
    const baseToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const baseTomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);

    return {
      todayPrayers: calculatePrayerTimesForDate(baseToday, config),
      tomorrowPrayers: calculatePrayerTimesForDate(baseTomorrow, config),
      hijriInfo: gregorianToHijri(baseToday, config.hijriOffset),
      gregorianLabel: formatIndonesianDate(baseToday),
      holidays: getUpcomingIslamicHolidays(baseToday, config.hijriOffset),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    dateKey,
    config.lat,
    config.lng,
    config.tz,
    config.calcMethod,
    config.corrections,
    config.hijriOffset,
    config.dhuhaMode,
    config.dhuhaManualTime,
    config.prayerTimeModes,
    config.prayerManualTimes,
  ]);

  // Compute live or simulated phase
  const phaseState: ActivePhaseState = useMemo(() => {
    const realState = computeActivePhase(now, todayPrayers, tomorrowPrayers, config);
    if (simulation) {
      const rem = Math.ceil((simulation.endsAt - now.getTime()) / 1000);
      if (rem > 0) {
        return {
          ...realState,
          phase: simulation.phase,
          activePrayer: 'maghrib',
          activePrayerLabel: simulation.prayerLabel,
          secondsRemaining: rem,
          isFridayPrayer: false,
          isSimulated: true,
        };
      }
    }
    return realState;
  }, [now, todayPrayers, tomorrowPrayers, config, simulation]);

  // Clear expired simulation
  useEffect(() => {
    if (simulation && now.getTime() >= simulation.endsAt) {
      setSimulation(null);
      soundEngine.stopCustomAudio();
    }
  }, [simulation, now]);

  // Audio cue transitions only play on the main display route (#/)
  useEffect(() => {
    if (route !== 'display') return;
    const prev = prevPhaseRef.current;
    const curr = phaseState.phase;

    if (config.soundEnabled) {
      if (curr === 'adzan' && prev !== 'adzan') {
        soundEngine.playAdzanAlert(config.customAudioDataUrl);
      } else if (
        curr === 'iqomah' &&
        phaseState.secondsRemaining <= 5 &&
        phaseState.secondsRemaining > 0
      ) {
        soundEngine.playIqomahTick();
      } else if (curr === 'sholat' && prev === 'iqomah') {
        soundEngine.playIqomahFinal();
      }
    }

    prevPhaseRef.current = curr;
  }, [
    route,
    phaseState.phase,
    phaseState.secondsRemaining,
    config.soundEnabled,
    config.customAudioDataUrl,
  ]);

  // Automatic scheduled video/audio playback check on main display (#/)
  useEffect(() => {
    if (route !== 'display') return;

    // Never interrupt live Adzan, Iqomah, or Sholat phases
    if (phaseState.phase !== 'normal') {
      if (activeMedia) {
        setActiveMedia(null);
      }
      return;
    }

    const match = findTriggeredScheduledMedia(
      now,
      config.scheduledMedia || [],
      todayPrayers,
      firedScheduleKeysRef.current,
      phaseState.phase
    );
    if (match) {
      firedScheduleKeysRef.current.add(match.fireKey);
      setActiveMedia({
        item: match.item,
        triggerSource: 'scheduled',
        playNonce: Date.now(),
      });
    }
  }, [route, now, config.scheduledMedia, todayPrayers, phaseState.phase, activeMedia]);

  // Execute live remote "Putar Sekarang" / "Hentikan" commands sent from #/admin (HP or another tab)
  useEffect(() => {
    if (route !== 'display') return;
    const cmd = config.remotePlayCommand;
    if (!cmd || cmd.id === lastRemoteCmdIdRef.current) return;

    // Ignore stale commands older than 30 seconds (e.g. after app cold restart)
    if (Date.now() - cmd.requestedAt > 30_000) {
      lastRemoteCmdIdRef.current = cmd.id;
      return;
    }

    lastRemoteCmdIdRef.current = cmd.id;
    if (cmd.action === 'stop') {
      setActiveMedia(null);
      soundEngine.stopCustomAudio();
      return;
    }

    if (cmd.action === 'play' && cmd.itemId) {
      const target = (config.scheduledMedia || []).find((m) => m.id === cmd.itemId);
      if (target && phaseState.phase === 'normal') {
        setActiveMedia({
          item: target,
          triggerSource: 'manual',
          playNonce: Date.now(),
        });
      }
    }
  }, [route, config.remotePlayCommand, config.scheduledMedia, phaseState.phase]);

  const handlePlayScheduledMediaNow = useCallback((item: ScheduledMediaItem) => {
    setActiveMedia({
      item,
      triggerSource: 'manual',
      playNonce: Date.now(),
    });
  }, []);

  const handleStopScheduledMedia = useCallback(() => {
    setActiveMedia(null);
  }, []);

  const handleActiveSlideBgChange = useCallback((bgUrl: string) => {
    setActiveSlideBg(bgUrl);
  }, []);

  const handleToggleYoutubeLiveMute = useCallback(() => {
    commitConfig((prev) => ({
      ...prev,
      youtubeLiveMuted: !prev.youtubeLiveMuted,
    }));
  }, [commitConfig]);

  const handleTriggerSimulation = (phase: Exclude<JwsPhase, 'normal'>) => {
    const nextFive =
      todayPrayers.find((p) => p.isFiveDaily && p.time.getTime() > now.getTime())?.label ||
      'Maghrib';
    setSimulation({
      phase,
      endsAt: Date.now() + 15_000,
      prayerLabel: nextFive,
    });
    if (route === 'admin') {
      window.location.hash = '#/';
    }
  };

  const suspendJumbotronNativeStream =
    route === 'admin' ||
    settingsOpen ||
    monthlyOpen ||
    phaseState.phase !== 'normal' ||
    Boolean(activeMedia);
  const activeMediaIsNativeStream = Boolean(
    route !== 'admin' &&
      activeMedia &&
      phaseState.phase === 'normal' &&
      activeMedia.item.mediaKind === 'video' &&
      activeMedia.item.sourceType === 'url' &&
      isNativeStreamUrl(activeMedia.item.url)
  );
  const nativeBackdropActive =
    route !== 'admin' &&
    isNativeStreamPlayerAvailable() &&
    (activeMediaIsNativeStream || (!suspendJumbotronNativeStream && jumbotronNativeStreamActive));

  useEffect(() => {
    document.documentElement.classList.toggle('jasma-native-stream-active', nativeBackdropActive);
    return () => {
      document.documentElement.classList.remove('jasma-native-stream-active');
    };
  }, [nativeBackdropActive]);

  // ROUTE 2: #/admin — Dedicated Remote Settings Page (or standalone Jasma Admin app)
  if (route === 'admin') {
    return (
      <SettingsModal
        mode="page"
        adminOnlyApp={adminOnlyApp}
        config={config}
        now={now}
        todayPrayers={todayPrayers}
        phaseState={phaseState}
        gregorianLabel={gregorianLabel}
        hijriInfo={hijriInfo}
        activeMediaId={activeMedia?.item.id ?? null}
        onUpdate={commitConfig}
        onClose={() => {
          if (!adminOnlyApp) {
            window.location.hash = '#/';
          }
        }}
        onTriggerSimulation={handleTriggerSimulation}
        onPlayScheduledMedia={handlePlayScheduledMediaNow}
        onStopScheduledMedia={handleStopScheduledMedia}
      />
    );
  }

  // ROUTE 1: #/ — Main Full-Screen Jam Sholat Digital Display
  const isDaytime = isDaytimeForAutoMode(now, todayPrayers);
  const theme = resolveTheme(config.theme, config.accentColor, config.colorMode, isDaytime);
  const glassStyles = getGlassSurfaceStyles(theme, config.glassOpacity);
  const customStyle = getCustomColorStyles(
    config.customColors,
    Boolean(theme.isGlass),
    config.glassOpacity
  );
  const typographyVars = getTypographyStyleVars(
    config.uiFont,
    config.clockFont,
    config.arabicFont
  );
  const clockFontStyle = { fontFamily: resolveClockFontFamily(config.clockFont) };
  const headerBarStyle = customStyle.enabled ? customStyle.header : glassStyles.header;
  const surfacePanelStyle = customStyle.enabled ? customStyle.surface : glassStyles.surface;
  const marqueeBarStyle = customStyle.enabled ? customStyle.marquee : glassStyles.marquee;
  const headerScale = HEADER_SCALE[config.headerSize] || HEADER_SCALE.lg;
  const sidebarWidthClass = SIDEBAR_WIDTH_SCALE[config.prayerTimeSize] || SIDEBAR_WIDTH_SCALE.md;
  const runningTextScale = RUNNING_TEXT_SCALE[config.runningTextSize] || RUNNING_TEXT_SCALE.md;
  const hoursStr = String(now.getHours()).padStart(2, '0');
  const minsStr = String(now.getMinutes()).padStart(2, '0');
  const secsStr = String(now.getSeconds()).padStart(2, '0');

  const marqueeText =
    config.runningTexts.filter((t) => t.trim().length > 0).join('   ◆   ') ||
    `${config.mosqueName} — ${config.mosqueAddress}`;

  const fallbackWallpapers =
    config.wallpapers.length > 0 ? config.wallpapers : DEFAULT_WALLPAPERS;
  const ambientGlassBg = fallbackWallpapers.includes(activeSlideBg)
    ? activeSlideBg
    : fallbackWallpapers[0];

  const rootInlineStyle = nativeBackdropActive
    ? {
        ...typographyVars,
        ...(customStyle.enabled && customStyle.root
          ? { color: customStyle.root.color, backgroundColor: 'transparent' }
          : { backgroundColor: 'transparent' }),
      }
    : { ...typographyVars, ...(customStyle.enabled ? customStyle.root : undefined) };

  return (
    <div
      onMouseMove={pokeControls}
      onClick={pokeControls}
      style={rootInlineStyle}
      className={`relative h-screen w-screen overflow-hidden flex flex-col select-none ${
        nativeBackdropActive ? 'bg-transparent' : theme.rootBg
      }`}
    >
      {/* Seamless Full-Screen Slide Wallpaper & Video/Live Portal Backdrop for Glass & Transparent Themes */}
      {theme.isGlass && (
        <div
          className={`absolute inset-0 z-0 overflow-hidden ${
            nativeBackdropActive ? 'bg-transparent' : 'bg-[#06120F]'
          }`}
        >
          {!nativeBackdropActive && (
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
              <AnimatePresence initial={false} mode="sync">
                {!glassBgFailed[ambientGlassBg] ? (
                  <motion.img
                    key={ambientGlassBg}
                    src={ambientGlassBg}
                    alt=""
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setGlassBgFailed((prev) => ({ ...prev, [ambientGlassBg]: true }))
                    }
                    initial={{ opacity: 0, scale: 1.03 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                ) : (
                  <motion.div
                    key={`glass-fallback-${ambientGlassBg}`}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.6 }}
                    className="absolute inset-0"
                    style={{
                      background:
                        'radial-gradient(circle at 30% 25%, #123c31 0%, #081c17 55%, #040d0b 100%)',
                    }}
                  />
                )}
              </AnimatePresence>
            </div>
          )}
          {/* Portal target: Video Slides & YouTube Live render full-screen right here behind Header, Strip & Footer */}
          <div ref={setGlassBackdropEl} className="absolute inset-0 z-10 overflow-hidden" />
        </div>
      )}

      {/* TOP HEADER BAR — Clock | Mosque Identity | Date & Next Prayer Countdown */}
      {config.layout === 'clock-focus' ? (
        <header
          style={headerBarStyle}
          className={`relative z-20 shrink-0 border-b ${theme.headerBg} ${theme.headerBorder} px-4 sm:px-6 lg:px-8 py-2.5 sm:py-3`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
            <div className="min-w-0">
              <h1
                style={customStyle.enabled ? customStyle.primaryText : undefined}
                className={`${headerScale.title} font-bold tracking-tight truncate ${theme.primaryText}`}
              >
                {config.mosqueName}
              </h1>
              <p
                style={customStyle.enabled ? customStyle.mutedText : undefined}
                className={`${headerScale.address} truncate ${theme.secondaryText}`}
              >
                {config.mosqueAddress}
              </p>
            </div>
            <div className="sm:text-right flex flex-col sm:items-end justify-center shrink-0 leading-tight gap-0.5">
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
                Menuju {phaseState.nextPrayer.label} -{formatCountdown(phaseState.secondsRemaining)}
              </p>
            </div>
          </div>
        </header>
      ) : (
        <header
          style={headerBarStyle}
          className={`relative z-20 shrink-0 border-b ${theme.headerBg} ${theme.headerBorder} px-4 sm:px-6 lg:px-8 ${headerScale.headerPad}`}
        >
          <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-3 md:gap-4">
            {/* Left: Digital Clock */}
            <div className="md:col-span-4 flex items-baseline gap-2.5">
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
                {config.showSeconds && (
                  <span className={`${headerScale.seconds} opacity-75 ml-1.5 font-semibold`}>
                    {secsStr}
                  </span>
                )}
              </div>
              <span
                style={customStyle.enabled ? customStyle.mutedText : undefined}
                className={`${headerScale.tz} font-semibold ${theme.mutedText}`}
              >
                {getTimezoneLabel(config.tz)}
              </span>
            </div>

            {/* Center: Mosque Identity */}
            <div className="md:col-span-4 md:text-center min-w-0">
              <h1
                style={customStyle.enabled ? customStyle.primaryText : undefined}
                className={`${headerScale.title} font-bold tracking-tight truncate ${theme.primaryText}`}
              >
                {config.mosqueName}
              </h1>
              <p
                style={customStyle.enabled ? customStyle.mutedText : undefined}
                className={`${headerScale.address} truncate mt-0.5 ${theme.secondaryText}`}
              >
                {config.mosqueAddress}
              </p>
            </div>

            {/* Right: Dual Calendar + Countdown to Next Prayer (Selalu 3 Baris) */}
            <div className="md:col-span-4 md:text-right flex flex-col md:items-end justify-center min-w-0 leading-tight gap-0.5">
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
                Menuju {phaseState.nextPrayer.label} -{formatCountdown(phaseState.secondsRemaining)}
              </p>
            </div>
          </div>
        </header>
      )}

      {/* MAIN BODY AREA */}
      <div
        className={`relative z-10 flex-1 min-h-0 flex flex-col overflow-hidden ${
          theme.isGlass && config.youtubeLiveEnabled ? 'pointer-events-none' : ''
        }`}
      >
        {/* Utility / Admin Bar (Top-Right of Display Area — Always, Auto-Hide, or Hidden) */}
        {adminBarMode !== 'hidden' && (
          <div
            className={`absolute top-3 right-4 z-30 flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-black/75 backdrop-blur-md border border-white/15 text-stone-100 shadow-lg transition-opacity duration-300 ${
              adminBarMode === 'always' || controlsVisible || settingsOpen || monthlyOpen
                ? 'opacity-100 pointer-events-auto'
                : 'opacity-0 pointer-events-none'
            }`}
          >
          <button
            type="button"
            onClick={() => commitConfig((prev) => ({ ...prev, soundEnabled: !prev.soundEnabled }))}
            title={config.soundEnabled ? 'Matikan suara alarm' : 'Aktifkan suara alarm'}
            aria-label={config.soundEnabled ? 'Matikan suara alarm' : 'Aktifkan suara alarm'}
            className="p-2 rounded-md hover:bg-white/15 transition-colors cursor-pointer"
          >
            {config.soundEnabled ? (
              <Volume2 className="w-4 h-4 text-emerald-300" />
            ) : (
              <VolumeX className="w-4 h-4 text-stone-400" />
            )}
          </button>
          {(() => {
            const hasLiveUrl = isLiveStreamUrl(config.youtubeLiveUrl);
            const isLiveOn = hasLiveUrl && config.youtubeLiveEnabled;
            return (
              <button
                type="button"
                onClick={() => {
                  if (hasLiveUrl) {
                    commitConfig((prev) => ({
                      ...prev,
                      youtubeLiveEnabled: !prev.youtubeLiveEnabled,
                    }));
                  } else {
                    setSettingsOpen(true);
                  }
                }}
                title={
                  !hasLiveUrl
                    ? 'Siaran Langsung (atur tautan YouTube / RTSP / HLS di Pengaturan)'
                    : isLiveOn
                      ? 'Matikan Mode Siaran Langsung Penuh (kembali ke slideshow)'
                      : 'Aktifkan Mode Siaran Langsung Penuh'
                }
                aria-label={isLiveOn ? 'Matikan Siaran Langsung' : 'Siaran Langsung'}
                className={`p-2 rounded-md transition-colors cursor-pointer ${
                  isLiveOn
                    ? 'bg-rose-600 hover:bg-rose-500 text-white'
                    : 'hover:bg-white/15 text-stone-200'
                }`}
              >
                <Radio
                  className={`w-4 h-4 ${
                    isLiveOn
                      ? 'text-white animate-pulse'
                      : hasLiveUrl
                        ? 'text-rose-400'
                        : 'text-stone-400'
                  }`}
                />
              </button>
            );
          })()}
          <button
            type="button"
            onClick={() => setMonthlyOpen(true)}
            title="Jadwal Sholat Bulanan"
            aria-label="Jadwal Sholat Bulanan"
            className="p-2 rounded-md hover:bg-white/15 transition-colors cursor-pointer"
          >
            <CalendarDays className="w-4 h-4 text-amber-300" />
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title="Pengaturan Lengkap (Tampilan, Jadwal, Konten, Koneksi & Akun)"
            aria-label="Pengaturan"
            className="p-2 rounded-md hover:bg-white/15 transition-colors cursor-pointer"
          >
            <Settings className="w-4 h-4 text-emerald-300" />
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            title={isFullscreen ? 'Keluar Layar Penuh (F)' : 'Layar Penuh TV (F)'}
            aria-label={isFullscreen ? 'Keluar Layar Penuh' : 'Layar Penuh'}
            className="p-2 rounded-md hover:bg-white/15 transition-colors cursor-pointer"
          >
            {isFullscreen ? (
              <Minimize2 className="w-4 h-4" />
            ) : (
              <Maximize2 className="w-4 h-4" />
            )}
          </button>
          </div>
        )}

        {config.layout === 'sidebar' ? (
          <main className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
            <div
              className={`${sidebarWidthClass} shrink-0 max-h-64 lg:max-h-none lg:h-full overflow-y-auto jws-scroll`}
            >
              <PrayerStrip
                prayers={todayPrayers}
                nextPrayerKey={phaseState.nextPrayer.key}
                now={now}
                showImsak={config.showImsak}
                showDhuha={config.showDhuha}
                visiblePrayers={config.visiblePrayers}
                glassOpacity={config.glassOpacity}
                customColors={config.customColors}
                clockFont={config.clockFont}
                layout="sidebar"
                size={config.prayerTimeSize}
                theme={theme}
              />
            </div>
            <div className="flex-1 min-h-0">
              <JumbotronShowcase
                config={config}
                holidays={holidays}
                prayers={todayPrayers}
                dayOfWeek={now.getDay()}
                theme={theme}
                isGlassTheme={Boolean(theme.isGlass)}
                glassBackdropEl={glassBackdropEl}
                suspendNativeStream={suspendJumbotronNativeStream}
                onActiveBgChange={handleActiveSlideBgChange}
                onNativeStreamActiveChange={setJumbotronNativeStreamActive}
                onToggleYoutubeLiveMute={handleToggleYoutubeLiveMute}
              />
            </div>
          </main>
        ) : config.layout === 'sidebar-right' ? (
          <main className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
            <div className="flex-1 min-h-0">
              <JumbotronShowcase
                config={config}
                holidays={holidays}
                prayers={todayPrayers}
                dayOfWeek={now.getDay()}
                theme={theme}
                isGlassTheme={Boolean(theme.isGlass)}
                glassBackdropEl={glassBackdropEl}
                suspendNativeStream={suspendJumbotronNativeStream}
                onActiveBgChange={handleActiveSlideBgChange}
                onNativeStreamActiveChange={setJumbotronNativeStreamActive}
                onToggleYoutubeLiveMute={handleToggleYoutubeLiveMute}
              />
            </div>
            <div
              className={`${sidebarWidthClass} shrink-0 max-h-64 lg:max-h-none lg:h-full overflow-y-auto jws-scroll`}
            >
              <PrayerStrip
                prayers={todayPrayers}
                nextPrayerKey={phaseState.nextPrayer.key}
                now={now}
                showImsak={config.showImsak}
                showDhuha={config.showDhuha}
                visiblePrayers={config.visiblePrayers}
                glassOpacity={config.glassOpacity}
                customColors={config.customColors}
                clockFont={config.clockFont}
                layout="sidebar-right"
                size={config.prayerTimeSize}
                theme={theme}
              />
            </div>
          </main>
        ) : config.layout === 'top-strip' ? (
          <main className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <div className="shrink-0">
              <PrayerStrip
                prayers={todayPrayers}
                nextPrayerKey={phaseState.nextPrayer.key}
                now={now}
                showImsak={config.showImsak}
                showDhuha={config.showDhuha}
                visiblePrayers={config.visiblePrayers}
                glassOpacity={config.glassOpacity}
                customColors={config.customColors}
                clockFont={config.clockFont}
                layout="top-strip"
                size={config.prayerTimeSize}
                theme={theme}
              />
            </div>
            <div className="flex-1 min-h-0">
              <JumbotronShowcase
                config={config}
                holidays={holidays}
                prayers={todayPrayers}
                dayOfWeek={now.getDay()}
                theme={theme}
                isGlassTheme={Boolean(theme.isGlass)}
                glassBackdropEl={glassBackdropEl}
                suspendNativeStream={suspendJumbotronNativeStream}
                onActiveBgChange={handleActiveSlideBgChange}
                onNativeStreamActiveChange={setJumbotronNativeStreamActive}
                onToggleYoutubeLiveMute={handleToggleYoutubeLiveMute}
              />
            </div>
          </main>
        ) : config.layout === 'floating-glass' ? (
          <main className="relative flex-1 min-h-0 overflow-hidden">
            <div className="absolute inset-0">
              <JumbotronShowcase
                config={config}
                holidays={holidays}
                prayers={todayPrayers}
                dayOfWeek={now.getDay()}
                theme={theme}
                isGlassTheme={Boolean(theme.isGlass)}
                glassBackdropEl={glassBackdropEl}
                suspendNativeStream={suspendJumbotronNativeStream}
                onActiveBgChange={handleActiveSlideBgChange}
                onNativeStreamActiveChange={setJumbotronNativeStreamActive}
                onToggleYoutubeLiveMute={handleToggleYoutubeLiveMute}
              />
            </div>
            <div className="absolute inset-x-0 bottom-0 z-20">
              <PrayerStrip
                prayers={todayPrayers}
                nextPrayerKey={phaseState.nextPrayer.key}
                now={now}
                showImsak={config.showImsak}
                showDhuha={config.showDhuha}
                visiblePrayers={config.visiblePrayers}
                glassOpacity={config.glassOpacity}
                customColors={config.customColors}
                clockFont={config.clockFont}
                layout="floating"
                size={config.prayerTimeSize}
                theme={theme}
              />
            </div>
          </main>
        ) : config.layout === 'clock-focus' ? (
          <main className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
              <aside
                aria-label="Jam Utama dan Hitung Mundur"
                style={surfacePanelStyle}
                className={`pointer-events-auto lg:w-[36%] xl:w-[38%] shrink-0 border-b lg:border-b-0 lg:border-r ${theme.surfaceBg} ${theme.surfaceBorder} px-6 py-5 lg:py-8 flex flex-col items-center justify-center text-center gap-4 lg:gap-6`}
              >
                <div className="space-y-1">
                  <div
                    style={{
                      ...clockFontStyle,
                      ...(customStyle.enabled ? customStyle.clockText : undefined),
                    }}
                    className={`tabular-clock font-bold tracking-tight leading-none ${theme.clockText} text-5xl sm:text-6xl lg:text-7xl xl:text-8xl`}
                  >
                    <span>{hoursStr}</span>
                    <span className="opacity-70 mx-0.5">:</span>
                    <span>{minsStr}</span>
                  </div>
                  <div className="flex items-center justify-center gap-2">
                    {config.showSeconds && (
                      <span
                        style={{
                          ...clockFontStyle,
                          ...(customStyle.enabled ? customStyle.mutedText : undefined),
                        }}
                        className={`tabular-clock text-xl sm:text-2xl xl:text-3xl font-semibold ${theme.secondaryText}`}
                      >
                        :{secsStr}
                      </span>
                    )}
                    <span
                      style={customStyle.enabled ? customStyle.mutedText : undefined}
                      className={`text-sm sm:text-base font-semibold ${theme.mutedText}`}
                    >
                      {getTimezoneLabel(config.tz)}
                    </span>
                  </div>
                </div>

                <div
                  style={customStyle.enabled ? customStyle.activeCard : undefined}
                  className={`w-full max-w-sm rounded-xl border px-5 py-4 ${theme.accentActiveCard}`}
                >
                  <p
                    style={customStyle.enabled ? customStyle.primaryText : undefined}
                    className={`text-xs sm:text-sm font-medium tracking-wide ${theme.accentActiveSub}`}
                  >
                    Menuju Waktu {phaseState.nextPrayer.label}
                  </p>
                  <p
                    style={{
                      ...clockFontStyle,
                      ...(customStyle.enabled ? customStyle.accentText : undefined),
                    }}
                    className={`tabular-clock text-3xl sm:text-4xl xl:text-5xl font-bold mt-1 leading-none ${theme.accentActiveText}`}
                  >
                    -{formatCountdown(phaseState.secondsRemaining)}
                  </p>
                  <p
                    style={customStyle.enabled ? customStyle.mutedText : undefined}
                    className={`text-xs mt-2 opacity-85 ${theme.accentActiveSub}`}
                  >
                    Jadwal {phaseState.nextPrayer.label}: {phaseState.nextPrayer.formatted}{' '}
                    {getTimezoneLabel(config.tz)}
                  </p>
                </div>

                <p
                  style={customStyle.enabled ? customStyle.mutedText : undefined}
                  className={`text-xs sm:text-sm truncate max-w-full ${theme.mutedText}`}
                >
                  {config.locationName}
                </p>
              </aside>

              <div className="flex-1 min-h-0">
                <JumbotronShowcase
                  config={config}
                  holidays={holidays}
                  prayers={todayPrayers}
                  dayOfWeek={now.getDay()}
                  theme={theme}
                  isGlassTheme={Boolean(theme.isGlass)}
                  glassBackdropEl={glassBackdropEl}
                  suspendNativeStream={suspendJumbotronNativeStream}
                  onActiveBgChange={handleActiveSlideBgChange}
                  onNativeStreamActiveChange={setJumbotronNativeStreamActive}
                  onToggleYoutubeLiveMute={handleToggleYoutubeLiveMute}
                />
              </div>
            </div>

            <div className="shrink-0">
              <PrayerStrip
                prayers={todayPrayers}
                nextPrayerKey={phaseState.nextPrayer.key}
                now={now}
                showImsak={config.showImsak}
                showDhuha={config.showDhuha}
                visiblePrayers={config.visiblePrayers}
                glassOpacity={config.glassOpacity}
                customColors={config.customColors}
                clockFont={config.clockFont}
                layout="classic"
                size={config.prayerTimeSize}
                theme={theme}
              />
            </div>
          </main>
        ) : (
          <main className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <div className="flex-1 min-h-0">
              <JumbotronShowcase
                config={config}
                holidays={holidays}
                prayers={todayPrayers}
                dayOfWeek={now.getDay()}
                theme={theme}
                isGlassTheme={Boolean(theme.isGlass)}
                glassBackdropEl={glassBackdropEl}
                suspendNativeStream={suspendJumbotronNativeStream}
                onActiveBgChange={handleActiveSlideBgChange}
                onNativeStreamActiveChange={setJumbotronNativeStreamActive}
                onToggleYoutubeLiveMute={handleToggleYoutubeLiveMute}
              />
            </div>
            <div className="shrink-0">
              <PrayerStrip
                prayers={todayPrayers}
                nextPrayerKey={phaseState.nextPrayer.key}
                now={now}
                showImsak={config.showImsak}
                showDhuha={config.showDhuha}
                visiblePrayers={config.visiblePrayers}
                glassOpacity={config.glassOpacity}
                customColors={config.customColors}
                clockFont={config.clockFont}
                layout="classic"
                size={config.prayerTimeSize}
                theme={theme}
              />
            </div>
          </main>
        )}
      </div>

      {/* RUNNING TEXT FOOTER BAR */}
      <footer
        aria-label="Informasi Berjalan"
        style={{ ...marqueeBarStyle, ...(customStyle.enabled ? customStyle.marqueeText : undefined) }}
        className={`relative z-20 shrink-0 ${runningTextScale.bar} border-t ${theme.marqueeBg} ${theme.marqueeBorder} ${theme.marqueeText} flex items-center overflow-hidden`}
      >
        <div
          className={`animate-jws-marquee items-center ${runningTextScale.text} tracking-wide`}
          style={{ animationDuration: `${config.runningTextSpeed}s` }}
        >
          <span className="pr-16">{marqueeText}</span>
          <span className="pr-16" aria-hidden="true">
            {marqueeText}
          </span>
        </div>
      </footer>

      {/* SCHEDULED / PLAY-NOW VIDEO OR AUDIO OVERLAY */}
      {activeMedia && phaseState.phase === 'normal' && (
        <ScheduledMediaOverlay
          key={`${activeMedia.item.id}-${activeMedia.playNonce}`}
          item={activeMedia.item}
          triggerSource={activeMedia.triggerSource}
          mosqueName={config.mosqueName}
          onFinish={handleStopScheduledMedia}
        />
      )}

      {/* AUTOMATED ADZAN / IQOMAH / SHOLAT FULLSCREEN OVERLAY */}
      <PhaseOverlay
        phaseState={phaseState}
        mosqueName={config.mosqueName}
        now={now}
        customColors={config.customColors}
        uiFont={config.uiFont}
        clockFont={config.clockFont}
        arabicFont={config.arabicFont}
        onExitSimulation={() => {
          setSimulation(null);
          soundEngine.stopCustomAudio();
        }}
      />

      {/* QUICK SETTINGS MODAL (WITH LIVE PREVIEW) */}
      {settingsOpen && (
        <SettingsModal
          mode="modal"
          config={config}
          now={now}
          todayPrayers={todayPrayers}
          phaseState={phaseState}
          gregorianLabel={gregorianLabel}
          hijriInfo={hijriInfo}
          activeMediaId={activeMedia?.item.id ?? null}
          onUpdate={commitConfig}
          onClose={() => setSettingsOpen(false)}
          onTriggerSimulation={handleTriggerSimulation}
          onPlayScheduledMedia={handlePlayScheduledMediaNow}
          onStopScheduledMedia={handleStopScheduledMedia}
        />
      )}

      {/* MONTHLY SCHEDULE MODAL */}
      {monthlyOpen && (
        <MonthlyScheduleModal config={config} onClose={() => setMonthlyOpen(false)} />
      )}
    </div>
  );
}
