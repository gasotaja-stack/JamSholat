import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  DayOfWeekKey,
  ImamPrayerKey,
  IslamicHolidayCountdown,
  JwsConfig,
  PrayerTimeEntry,
  VideoSlideItem,
} from '../types/jws';
import { formatIndonesianDate } from '../utils/prayerTimes';
import { DEFAULT_WALLPAPERS } from '../data/defaultConfig';
import { WeatherWidget } from './WeatherWidget';
import {
  extractYoutubeEmbedUrl,
  getLocalVideoBlob,
  isSafeHttpUrl,
  resolvePlayableMediaUrl,
} from '../utils/videoStore';
import {
  BuiltSlide,
  buildOrderedSlides,
  getEffectiveSlideDurationSeconds,
  getSlideMotionSpec,
} from '../utils/slideBuilder';
import { ThemeTokens, getQuoteSlideStyles } from '../utils/themes';
import { isNativeStreamUrl, nativeStreamPlayer } from '../utils/nativeStreamPlayer';
import { NativeStreamViewport } from './NativeStreamViewport';

interface JumbotronShowcaseProps {
  config: JwsConfig;
  holidays: IslamicHolidayCountdown[];
  prayers: PrayerTimeEntry[];
  dayOfWeek: number; // 0 = Ahad ... 5 = Jumat ... 6 = Sabtu
  theme?: ThemeTokens;
  isGlassTheme?: boolean;
  glassBackdropEl?: HTMLDivElement | null;
  suspendNativeStream?: boolean;
  onActiveBgChange?: (bgUrl: string) => void;
  onNativeStreamActiveChange?: (active: boolean) => void;
  onToggleYoutubeLiveMute?: () => void;
}

const DAY_NAMES_ID: Record<DayOfWeekKey, string> = {
  '0': 'Ahad',
  '1': 'Senin',
  '2': 'Selasa',
  '3': 'Rabu',
  '4': 'Kamis',
  '5': 'Jumat',
  '6': 'Sabtu',
};

const IMAM_DISPLAY_ORDER: { key: ImamPrayerKey; label: string; isSunnah?: boolean }[] = [
  { key: 'subuh', label: 'Subuh' },
  { key: 'dzuhur', label: 'Dzuhur' },
  { key: 'ashar', label: 'Ashar' },
  { key: 'maghrib', label: 'Maghrib' },
  { key: 'isya', label: 'Isya' },
  { key: 'dhuha', label: 'Dhuha (Sunnah)', isSunnah: true },
];

function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
}

interface VideoSlidePlayerProps {
  video: VideoSlideItem;
  paused: boolean;
  mutedOverride: boolean;
  fullscreenNative?: boolean;
  suspendedNative?: boolean;
  hideTitleOverlay?: boolean;
  onEnded: () => void;
  onErrorFallback: () => void;
}

const VideoSlidePlayer: React.FC<VideoSlidePlayerProps> = ({
  video,
  paused,
  mutedOverride,
  fullscreenNative = false,
  suspendedNative = false,
  hideTitleOverlay = false,
  onEnded,
  onErrorFallback,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const isNativeStream = video.sourceType === 'url' && isNativeStreamUrl(video.url);
  const useTransparentNativeLayer = isNativeStream && nativeStreamPlayer.isAvailable();
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(
    video.sourceType === 'url' && !isNativeStream && isSafeHttpUrl(video.url)
      ? resolvePlayableMediaUrl(video.url)
      : null
  );
  const [loadError, setLoadError] = useState(false);

  // Resolve local IndexedDB video blob or STB uploaded media path / remote URL
  useEffect(() => {
    setLoadError(false);
    if (isNativeStream) {
      setResolvedSrc(null);
      return;
    }
    if (video.sourceType === 'url') {
      if (isSafeHttpUrl(video.url)) {
        setResolvedSrc(resolvePlayableMediaUrl(video.url));
      } else {
        setResolvedSrc(null);
        setLoadError(true);
        onErrorFallback();
      }
      return;
    }

    if (video.sourceType !== 'local') {
      setResolvedSrc(null);
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;

    getLocalVideoBlob(video.url)
      .then((blob) => {
        if (cancelled) return;
        if (!blob) {
          setLoadError(true);
          onErrorFallback();
          return;
        }
        objectUrl = URL.createObjectURL(blob);
        setResolvedSrc(objectUrl);
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError(true);
          onErrorFallback();
        }
      });

    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [video.id, video.sourceType, video.url, onErrorFallback]);

  // Sync play/pause state with slideshow pause control
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (paused) {
      el.pause();
    } else {
      el.play().catch(() => {});
    }
  }, [paused, resolvedSrc]);

  if (isNativeStream) {
    return (
      <div
        className={`relative w-full h-full ${
          useTransparentNativeLayer ? 'bg-transparent' : 'bg-black'
        }`}
      >
        <NativeStreamViewport
          url={video.url}
          title={video.title || 'Slide Live Stream'}
          muted={mutedOverride}
          fullscreen={fullscreenNative}
          suspended={suspendedNative || paused}
          onEnded={video.playUntilEnd ? onEnded : undefined}
        />
        {!hideTitleOverlay && video.title && (
          <div className="pointer-events-none absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent px-6 sm:px-10 py-5">
            <p className="text-lg sm:text-2xl font-semibold text-white drop-shadow">
              {video.title}
            </p>
          </div>
        )}
      </div>
    );
  }

  if (video.sourceType === 'youtube') {
    const embedUrl = extractYoutubeEmbedUrl(video.url, mutedOverride);
    if (!embedUrl) {
      return (
        <div className="w-full h-full flex items-center justify-center bg-black/80 text-stone-300 text-sm">
          Tautan video YouTube tidak valid.
        </div>
      );
    }
    return (
      <div className="relative w-full h-full bg-black">
        <iframe
          src={embedUrl}
          title={video.title || 'Slide Video YouTube'}
          className="w-full h-full border-0"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
        {!hideTitleOverlay && video.title && (
          <div className="pointer-events-none absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent px-6 sm:px-10 py-5">
            <p className="text-lg sm:text-xl font-semibold text-white drop-shadow">
              {video.title}
            </p>
          </div>
        )}
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-[#06120F] text-stone-300 text-center px-6 gap-2">
        <p className="text-base font-medium text-white">
          Video tidak dapat diputar
        </p>
        <p className="text-xs text-stone-400">
          {video.title || 'Periksa tautan atau unggah ulang file video di Pengaturan.'}
        </p>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full bg-black">
      {resolvedSrc && (
        <video
          ref={videoRef}
          key={resolvedSrc}
          src={resolvedSrc}
          autoPlay
          playsInline
          muted={mutedOverride}
          loop={!video.playUntilEnd}
          onEnded={() => {
            if (video.playUntilEnd) {
              onEnded();
            }
          }}
          onError={() => {
            setLoadError(true);
            onErrorFallback();
          }}
          className="w-full h-full object-cover"
        />
      )}
      {!hideTitleOverlay && video.title && (
        <div className="pointer-events-none absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent px-6 sm:px-10 py-5">
          <p className="text-lg sm:text-2xl font-semibold text-white drop-shadow">
            {video.title}
          </p>
        </div>
      )}
    </div>
  );
};

export const JumbotronShowcase: React.FC<JumbotronShowcaseProps> = ({
  config,
  holidays,
  prayers,
  dayOfWeek,
  theme,
  isGlassTheme = false,
  glassBackdropEl = null,
  suspendNativeStream = false,
  onActiveBgChange,
  onNativeStreamActiveChange,
  onToggleYoutubeLiveMute,
}) => {
  const [slideIndex, setSlideIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [imgFailed, setImgFailed] = useState<Record<string, boolean>>({});
  const [videoMutedMap, setVideoMutedMap] = useState<Record<string, boolean>>({});
  const [videoErrorKey, setVideoErrorKey] = useState<string | null>(null);
  const prefersReducedMotion = useReducedMotion();

  const quoteStyles = useMemo(
    () => getQuoteSlideStyles(theme, config.customColors),
    [theme, config.customColors]
  );

  const activeDayKey = String(dayOfWeek) as DayOfWeekKey;
  const activeDayName = DAY_NAMES_ID[activeDayKey] || 'Hari Ini';
  const isFriday = dayOfWeek === 5;

  const checkedImams = useMemo(() => {
    const entries = config.imamSchedule?.byDay?.[activeDayKey];
    if (!entries) return [];
    const prayerMap = new Map(prayers.map((p) => [p.key, p]));
    return IMAM_DISPLAY_ORDER.filter((item) => entries[item.key]?.enabled).map((item) => {
      const prayerObj = prayerMap.get(item.key);
      return {
        key: item.key,
        label: item.key === 'dzuhur' && isFriday ? 'Jumat / Dzuhur' : item.label,
        isSunnah: Boolean(item.isSunnah),
        time: prayerObj?.formatted || '',
        imam: entries[item.key]?.imam?.trim() || '-',
      };
    });
  }, [config.imamSchedule, activeDayKey, prayers, isFriday]);

  const slides: BuiltSlide[] = useMemo(
    () =>
      buildOrderedSlides(config, {
        activeDayKey,
        isFriday,
        checkedImamsCount: checkedImams.length,
        holidays,
      }),
    [config, activeDayKey, isFriday, checkedImams.length, holidays]
  );

  const wallpapers = config.wallpapers.length > 0 ? config.wallpapers : DEFAULT_WALLPAPERS;
  const safeIndex = slideIndex % slides.length;
  const currentSlide = slides[safeIndex];
  const currentBg = wallpapers[safeIndex % wallpapers.length];
  const youtubeLiveEmbed = useMemo(() => {
    if (!config.youtubeLiveEnabled) return null;
    return extractYoutubeEmbedUrl(config.youtubeLiveUrl, Boolean(config.youtubeLiveMuted));
  }, [config.youtubeLiveEnabled, config.youtubeLiveMuted, config.youtubeLiveUrl]);

  const nativeLiveStreamUrl = useMemo(() => {
    if (!config.youtubeLiveEnabled) return null;
    const trimmed = (config.youtubeLiveUrl || '').trim();
    return isNativeStreamUrl(trimmed) ? trimmed : null;
  }, [config.youtubeLiveEnabled, config.youtubeLiveUrl]);

  const isNativeLiveActive = Boolean(nativeLiveStreamUrl) && !suspendNativeStream;
  const isNativeVideoSlideActive =
    !youtubeLiveEmbed &&
    !nativeLiveStreamUrl &&
    currentSlide.kind === 'video' &&
    currentSlide.video.sourceType === 'url' &&
    isNativeStreamUrl(currentSlide.video.url) &&
    !suspendNativeStream &&
    !paused;

  useEffect(() => {
    const active =
      (isNativeLiveActive || isNativeVideoSlideActive) && nativeStreamPlayer.isAvailable();
    onNativeStreamActiveChange?.(active);
    return () => {
      onNativeStreamActiveChange?.(false);
    };
  }, [isNativeLiveActive, isNativeVideoSlideActive, onNativeStreamActiveChange]);

  const goPrev = useCallback(
    () => setSlideIndex((prev) => (prev - 1 + slides.length) % slides.length),
    [slides.length]
  );

  const goNext = useCallback(
    () => setSlideIndex((prev) => (prev + 1) % slides.length),
    [slides.length]
  );

  // Sync active slide wallpaper to parent App so glass/transparent header, strip & footer seamlessly match every slide
  useEffect(() => {
    onActiveBgChange?.(currentBg);
  }, [currentBg, onActiveBgChange]);

  // Reset per-slide video error flag when slide changes
  useEffect(() => {
    setVideoErrorKey(null);
  }, [currentSlide.id]);

  // Automatic slide advancement (waits for <video onEnded> when playUntilEnd is active)
  useEffect(() => {
    if (paused || youtubeLiveEmbed || nativeLiveStreamUrl || slides.length <= 1) return;

    if (currentSlide.kind === 'video') {
      const vid = currentSlide.video;
      const shouldWaitForEnd =
        vid.sourceType !== 'youtube' &&
        !isNativeStreamUrl(vid.url) &&
        vid.playUntilEnd &&
        videoErrorKey !== currentSlide.id;

      if (shouldWaitForEnd) {
        return;
      }
    }

    const ms = getEffectiveSlideDurationSeconds(config, currentSlide) * 1000;
    const timer = window.setTimeout(goNext, ms);
    return () => window.clearTimeout(timer);
  }, [
    paused,
    youtubeLiveEmbed,
    nativeLiveStreamUrl,
    slides.length,
    currentSlide,
    videoErrorKey,
    config.slideDurationMode,
    config.slideDurationSeconds,
    config.slideDurations,
    goNext,
  ]);

  const handleVideoErrorFallback = useCallback(() => {
    setVideoErrorKey(currentSlide.id);
  }, [currentSlide.id]);

  if (youtubeLiveEmbed || nativeLiveStreamUrl) {
    const isLiveMuted = Boolean(config.youtubeLiveMuted);
    const portalLiveToBackdrop = isGlassTheme && Boolean(glassBackdropEl);
    const useNativeTransparentLive =
      Boolean(nativeLiveStreamUrl) && nativeStreamPlayer.isAvailable();

    const livePlayerNode = nativeLiveStreamUrl ? (
      <div
        className={`relative w-full h-full ${
          useNativeTransparentLive ? 'bg-transparent' : 'bg-black'
        }`}
      >
        <NativeStreamViewport
          url={nativeLiveStreamUrl}
          title="Siaran Langsung Masjid"
          muted={isLiveMuted}
          fullscreen={portalLiveToBackdrop}
          suspended={suspendNativeStream}
        />
      </div>
    ) : (
      <div className="relative w-full h-full bg-black">
        <iframe
          key={youtubeLiveEmbed!}
          src={youtubeLiveEmbed!}
          title="Siaran Langsung Masjid"
          className="w-full h-full border-0"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
      </div>
    );

    return (
      <div
        className={`group relative w-full h-full overflow-hidden ${
          portalLiveToBackdrop || useNativeTransparentLive
            ? 'bg-transparent'
            : 'bg-black'
        } ${portalLiveToBackdrop ? 'pointer-events-none' : ''}`}
      >
        {portalLiveToBackdrop && glassBackdropEl
          ? createPortal(livePlayerNode, glassBackdropEl)
          : livePlayerNode}
        {config.showWeatherWidget && (
          <div className="pointer-events-auto absolute top-3 left-4 z-20">
            <WeatherWidget
              lat={config.lat}
              lng={config.lng}
              locationName={config.locationName}
            />
          </div>
        )}
        {onToggleYoutubeLiveMute && (
          <div
            className={`pointer-events-auto absolute ${
              config.layout === 'floating-glass' ? 'bottom-32' : 'bottom-3'
            } right-4 z-20 flex items-center gap-1.5 opacity-80 group-hover:opacity-100 transition-opacity`}
          >
            <button
              type="button"
              onClick={onToggleYoutubeLiveMute}
              title={
                isLiveMuted
                  ? 'Aktifkan suara siaran langsung'
                  : 'Matikan suara siaran langsung (Bisu)'
              }
              aria-label={
                isLiveMuted
                  ? 'Aktifkan suara siaran langsung'
                  : 'Matikan suara siaran langsung'
              }
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-black/75 hover:bg-black/90 backdrop-blur-md text-white border border-white/20 text-xs font-semibold shadow-lg transition-colors cursor-pointer"
            >
              {isLiveMuted ? (
                <>
                  <VolumeX className="w-4 h-4 text-stone-300" />
                  <span>Live Bisu</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-4 h-4 text-emerald-300" />
                  <span>Live Bersuara</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    );
  }

  const saldoAkhir =
    config.finance.saldoAwal + config.finance.pemasukan - config.finance.pengeluaran;

  const isVideoSlide = currentSlide.kind === 'video';
  const currentVideoMuted = isVideoSlide
    ? (videoMutedMap[currentSlide.video.id] ?? currentSlide.video.muted)
    : true;
  const portalVideoToBackdrop = isGlassTheme && isVideoSlide && Boolean(glassBackdropEl);
  const useTransparentVideoContainer =
    isGlassTheme || (isNativeVideoSlideActive && nativeStreamPlayer.isAvailable());

  return (
    <div
      className={`group relative w-full h-full overflow-hidden ${
        useTransparentVideoContainer ? 'bg-transparent' : 'bg-[#06120F]'
      } ${portalVideoToBackdrop ? 'pointer-events-none' : ''}`}
    >
      {/* Full-screen Video Slide Portal into App Glass Backdrop (so header, prayer strip, and footer frost over the live playing video!) */}
      {portalVideoToBackdrop &&
        glassBackdropEl &&
        currentSlide.kind === 'video' &&
        createPortal(
          <VideoSlidePlayer
            video={currentSlide.video}
            paused={paused}
            mutedOverride={currentVideoMuted}
            fullscreenNative
            suspendedNative={suspendNativeStream}
            hideTitleOverlay
            onEnded={goNext}
            onErrorFallback={handleVideoErrorFallback}
          />,
          glassBackdropEl
        )}
      {/* Architectural Wallpaper Layer with Seamless Cross-Fade (when glass theme is active, full-screen wallpaper is rendered by App behind header/body/footer) */}
      {!isGlassTheme && (
        <AnimatePresence initial={false} mode="sync">
          {!isVideoSlide &&
            (!imgFailed[currentBg] ? (
              <motion.img
                key={currentBg}
                src={currentBg}
                alt="Latar arsitektur masjid"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed((prev) => ({ ...prev, [currentBg]: true }))}
                initial={{ opacity: 0, scale: prefersReducedMotion ? 1 : 1.03 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{
                  duration: prefersReducedMotion ? 0.15 : 0.9,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className="absolute inset-0 w-full h-full object-cover"
              />
            ) : (
              <motion.div
                key={`fallback-${currentBg}`}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: prefersReducedMotion ? 0.15 : 0.6 }}
                className="absolute inset-0"
                style={{
                  background:
                    'radial-gradient(circle at 30% 25%, #123c31 0%, #081c17 55%, #040d0b 100%)',
                }}
              />
            ))}
        </AnimatePresence>
      )}

      {/* Measured contrast scrim for 4.5:1+ text readability on image slides */}
      {!isVideoSlide && (
        <div
          className={`absolute inset-0 transition-opacity duration-500 ${
            isGlassTheme
              ? currentSlide.kind === 'photo'
                ? 'bg-gradient-to-t from-black/45 via-transparent to-transparent'
                : 'bg-gradient-to-t from-black/55 via-black/35 to-black/25'
              : currentSlide.kind === 'photo'
                ? 'bg-gradient-to-t from-black/75 via-black/20 to-black/30'
                : 'bg-gradient-to-t from-black/85 via-black/55 to-black/45'
          }`}
        />
      )}

      {/* Local Weather Forecast Widget (Top-Left of Jumbotron) */}
      {config.showWeatherWidget && (
        <div className="pointer-events-auto absolute top-3 left-4 z-20">
          <WeatherWidget
            lat={config.lat}
            lng={config.lng}
            locationName={config.locationName}
          />
        </div>
      )}

      {/* Slide Content Container with Configurable Transition Effect */}
      <div
        className={`relative z-10 w-full h-full text-white ${
          isVideoSlide
            ? 'p-0'
            : config.layout === 'floating-glass'
              ? 'px-6 sm:px-12 lg:px-16 pt-6 pb-28 sm:pb-32'
              : 'px-6 sm:px-12 lg:px-16 py-6'
        }`}
        style={config.slideTransition === 'flip' ? { perspective: '1200px' } : undefined}
      >
        <AnimatePresence mode="wait" initial={false}>
          {(() => {
            const motionSpec = getSlideMotionSpec(
              config.slideTransition || 'fade-up',
              Boolean(prefersReducedMotion || isVideoSlide)
            );
            return (
              <motion.div
                key={currentSlide.id}
                initial={motionSpec.initial}
                animate={motionSpec.animate}
                exit={motionSpec.exit}
                transition={{
                  duration: motionSpec.duration,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className="w-full h-full flex flex-col justify-center items-center"
              >
            {currentSlide.kind === 'video' &&
              (portalVideoToBackdrop ? (
                currentSlide.video.title ? (
                  <div
                    className={`pointer-events-none mt-auto w-full flex items-end justify-between px-6 sm:px-10 ${
                      config.layout === 'floating-glass' ? 'pb-32' : 'pb-5'
                    }`}
                  >
                    <p className="text-lg sm:text-2xl font-semibold text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">
                      {currentSlide.video.title}
                    </p>
                  </div>
                ) : null
              ) : (
                <VideoSlidePlayer
                  video={currentSlide.video}
                  paused={paused}
                  mutedOverride={currentVideoMuted}
                  fullscreenNative={false}
                  suspendedNative={suspendNativeStream}
                  onEnded={goNext}
                  onErrorFallback={handleVideoErrorFallback}
                />
              ))}

            {currentSlide.kind === 'quote' && (
              <div className="max-w-4xl w-full text-center space-y-5">
                {currentSlide.quote.arabic && (
                  <p
                    dir="rtl"
                    style={quoteStyles.arabic}
                    className={`font-arabic text-2xl sm:text-3xl lg:text-5xl leading-[1.8] break-words ${
                      quoteStyles.useDarkText ? 'text-emerald-900' : 'text-amber-200'
                    }`}
                  >
                    {currentSlide.quote.arabic}
                  </p>
                )}
                <p
                  className={`text-lg sm:text-xl lg:text-2xl font-medium leading-relaxed max-w-3xl mx-auto ${
                    quoteStyles.useDarkText ? 'text-stone-900' : 'text-stone-100'
                  }`}
                  style={{ ...quoteStyles.translation, textWrap: 'balance' }}
                >
                  “{currentSlide.quote.translation}”
                </p>
                {currentSlide.quote.source && (
                  <p
                    style={quoteStyles.source}
                    className={`text-sm sm:text-base font-semibold tracking-wide ${
                      quoteStyles.useDarkText ? 'text-amber-800' : 'text-amber-300'
                    }`}
                  >
                    {currentSlide.quote.source}
                  </p>
                )}
              </div>
            )}

            {currentSlide.kind === 'imam' && (() => {
              const fardhuImams = checkedImams.filter((item) => !item.isSunnah);
              const sunnahImams = checkedImams.filter((item) => item.isSunnah);
              return (
              <div className="max-w-4xl w-full bg-black/55 backdrop-blur-md border border-white/15 rounded-xl p-6 sm:p-8 space-y-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-white/15">
                  <h2 className="text-xl sm:text-2xl font-semibold text-white">
                    {config.imamSchedule.title || 'Petugas Imam Sholat'}
                  </h2>
                  <span className="text-xs sm:text-sm text-amber-300 font-medium">
                    Hari {activeDayName} · {config.mosqueName}
                  </span>
                </div>

                {fardhuImams.length > 0 && (
                  <div className="space-y-2.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-300/85">
                      Sholat Fardhu
                    </p>
                    <div
                      className={`grid gap-3 ${
                        fardhuImams.length >= 4
                          ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                          : fardhuImams.length === 1
                            ? 'grid-cols-1 max-w-md mx-auto'
                            : 'grid-cols-1 sm:grid-cols-2'
                      }`}
                    >
                      {fardhuImams.map((item) => (
                        <div
                          key={item.key}
                          className="py-3.5 px-4 rounded-lg bg-white/[0.05] border border-white/10"
                        >
                          <div className="flex items-baseline justify-between gap-2 mb-1">
                            <span className="text-xs font-medium text-amber-300/90">
                              {item.label}
                            </span>
                            {item.time && (
                              <span className="tabular-clock text-xs text-stone-300">
                                {item.time}
                              </span>
                            )}
                          </div>
                          <p className="text-base sm:text-lg font-semibold text-white truncate">
                            {item.imam}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {sunnahImams.length > 0 && (
                  <div className="space-y-2.5 pt-1 border-t border-white/10">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300/90">
                      Sholat Sunnah
                    </p>
                    <div
                      className={`grid gap-3 ${
                        sunnahImams.length === 1
                          ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                          : 'grid-cols-1 sm:grid-cols-2'
                      }`}
                    >
                      {sunnahImams.map((item) => (
                        <div
                          key={item.key}
                          className="py-3.5 px-4 rounded-lg bg-emerald-950/35 border border-emerald-400/25"
                        >
                          <div className="flex items-baseline justify-between gap-2 mb-1">
                            <span className="text-xs font-medium text-emerald-300">
                              {item.label}
                            </span>
                            {item.time && (
                              <span className="tabular-clock text-xs text-stone-300">
                                {item.time}
                              </span>
                            )}
                          </div>
                          <p className="text-base sm:text-lg font-semibold text-white truncate">
                            {item.imam}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              );
            })()}

            {currentSlide.kind === 'finance' && (
              <div className="max-w-3xl w-full bg-black/55 backdrop-blur-md border border-white/15 rounded-xl p-6 sm:p-8">
                <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 mb-5 border-b border-white/15">
                  <h2 className="text-xl sm:text-2xl font-semibold text-white">
                    {config.finance.periodLabel || 'Laporan Kas & Infak Masjid'}
                  </h2>
                  <span className="text-xs sm:text-sm text-amber-300 font-medium">
                    {config.mosqueName}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-5">
                  <div className="py-3 px-4 rounded-lg bg-white/[0.05] border border-white/10">
                    <p className="text-xs text-stone-300 mb-1">Saldo Awal</p>
                    <p className="tabular-clock text-lg sm:text-xl font-semibold text-white">
                      {formatRupiah(config.finance.saldoAwal)}
                    </p>
                  </div>
                  <div className="py-3 px-4 rounded-lg bg-white/[0.05] border border-white/10">
                    <p className="text-xs text-emerald-300 mb-1">Pemasukan Infak</p>
                    <p className="tabular-clock text-lg sm:text-xl font-semibold text-emerald-300">
                      + {formatRupiah(config.finance.pemasukan)}
                    </p>
                  </div>
                  <div className="py-3 px-4 rounded-lg bg-white/[0.05] border border-white/10">
                    <p className="text-xs text-rose-300 mb-1">Pengeluaran</p>
                    <p className="tabular-clock text-lg sm:text-xl font-semibold text-rose-300">
                      - {formatRupiah(config.finance.pengeluaran)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-white/15">
                  <div>
                    <p className="text-xs text-stone-300">Saldo Akhir Kas Masjid</p>
                    <p className="tabular-clock text-2xl sm:text-3xl font-bold text-amber-300 mt-0.5">
                      {formatRupiah(saldoAkhir)}
                    </p>
                  </div>
                  {config.finance.catatan && (
                    <p className="text-xs sm:text-sm text-stone-300 max-w-sm sm:text-right">
                      {config.finance.catatan}
                    </p>
                  )}
                </div>
              </div>
            )}

            {currentSlide.kind === 'friday' && (
              <div className="max-w-3xl w-full bg-black/55 backdrop-blur-md border border-white/15 rounded-xl p-6 sm:p-8">
                <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 mb-5 border-b border-white/15">
                  <h2 className="text-xl sm:text-2xl font-semibold text-white">
                    Petugas Sholat Jumat
                  </h2>
                  <span className="text-xs sm:text-sm text-amber-300 font-medium">
                    {config.friday.tanggal}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5">
                  <div className="py-3 px-4 rounded-lg bg-white/[0.05] border border-white/10">
                    <p className="text-xs text-stone-300 mb-1">Khatib</p>
                    <p className="text-base sm:text-lg font-semibold text-white">
                      {config.friday.khatib || '-'}
                    </p>
                  </div>
                  <div className="py-3 px-4 rounded-lg bg-white/[0.05] border border-white/10">
                    <p className="text-xs text-stone-300 mb-1">Imam</p>
                    <p className="text-base sm:text-lg font-semibold text-white">
                      {config.friday.imam || '-'}
                    </p>
                  </div>
                  <div className="py-3 px-4 rounded-lg bg-white/[0.05] border border-white/10">
                    <p className="text-xs text-stone-300 mb-1">Muadzin</p>
                    <p className="text-base sm:text-lg font-semibold text-white">
                      {config.friday.muadzin || '-'}
                    </p>
                  </div>
                  <div className="py-3 px-4 rounded-lg bg-white/[0.05] border border-white/10">
                    <p className="text-xs text-stone-300 mb-1">Bilal / Muroqi</p>
                    <p className="text-base sm:text-lg font-semibold text-white">
                      {config.friday.bilal || '-'}
                    </p>
                  </div>
                </div>

                {config.friday.tema && (
                  <div className="pt-3 border-t border-white/15">
                    <p className="text-xs text-stone-300 mb-0.5">Tema Khutbah</p>
                    <p className="text-sm sm:text-base font-medium text-amber-200">
                      “{config.friday.tema}”
                    </p>
                  </div>
                )}
              </div>
            )}

            {currentSlide.kind === 'holidays' && (
              <div className="max-w-3xl w-full bg-black/55 backdrop-blur-md border border-white/15 rounded-xl p-6 sm:p-8">
                <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 mb-5 border-b border-white/15">
                  <h2 className="text-xl sm:text-2xl font-semibold text-white">
                    Menuju Hari Besar Islam
                  </h2>
                  <span className="text-xs sm:text-sm text-amber-300 font-medium">
                    Perkiraan Kalender Hijriah
                  </span>
                </div>

                <div className="divide-y divide-white/10">
                  {holidays.map((item) => (
                    <div
                      key={item.name}
                      className="py-3 flex items-center justify-between gap-4"
                    >
                      <div>
                        <p className="text-base sm:text-lg font-semibold text-white">
                          {item.name}
                        </p>
                        <p className="text-xs sm:text-sm text-stone-300">
                          {item.hijriLabel} · {formatIndonesianDate(item.targetDate)}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="tabular-clock text-xl sm:text-2xl font-bold text-amber-300">
                          {item.daysLeft === 0 ? 'Hari Ini' : `${item.daysLeft}`}
                        </span>
                        {item.daysLeft > 0 && (
                          <span className="block text-xs text-stone-300">hari lagi</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {currentSlide.kind === 'photo' && (
              <div className="mt-auto w-full flex items-end justify-between pb-2">
                <div>
                  <p className="text-2xl sm:text-3xl font-semibold text-white drop-shadow">
                    {config.mosqueName}
                  </p>
                  <p className="text-sm sm:text-base text-stone-200/90 mt-1">
                    {config.mosqueAddress}
                  </p>
                </div>
              </div>
            )}
              </motion.div>
            );
          })()}
        </AnimatePresence>
      </div>

      {/* Subtle Hover Slide Controls */}
      {(slides.length > 1 || isVideoSlide) && (
        <div
          className={`pointer-events-auto absolute ${
            config.layout === 'floating-glass' ? 'bottom-32' : 'bottom-3'
          } right-4 z-20 flex items-center gap-1.5 ${
            portalVideoToBackdrop
              ? 'opacity-75 hover:opacity-100'
              : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
          } transition-opacity duration-200`}
        >
          <span className="text-xs tabular-clock text-white/80 mr-1.5 drop-shadow">
            {safeIndex + 1} / {slides.length}
          </span>
          {isVideoSlide && (
            <button
              type="button"
              onClick={() =>
                setVideoMutedMap((prev) => ({
                  ...prev,
                  [currentSlide.video.id]: !currentVideoMuted,
                }))
              }
              aria-label={currentVideoMuted ? 'Aktifkan suara video' : 'Bisukan suara video'}
              className="p-2 rounded-lg bg-black/65 hover:bg-black/85 text-white border border-white/15 transition-colors cursor-pointer"
            >
              {currentVideoMuted ? (
                <VolumeX className="w-4 h-4 text-stone-300" />
              ) : (
                <Volume2 className="w-4 h-4 text-emerald-300" />
              )}
            </button>
          )}
          {slides.length > 1 && (
            <>
              <button
                type="button"
                onClick={goPrev}
                aria-label="Slide sebelumnya"
                className="p-2 rounded-lg bg-black/65 hover:bg-black/85 text-white border border-white/15 transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                aria-label={paused ? 'Lanjutkan slide' : 'Jeda slide'}
                className="p-2 rounded-lg bg-black/65 hover:bg-black/85 text-white border border-white/15 transition-colors cursor-pointer"
              >
                {paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={goNext}
                aria-label="Slide berikutnya"
                className="p-2 rounded-lg bg-black/65 hover:bg-black/85 text-white border border-white/15 transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
