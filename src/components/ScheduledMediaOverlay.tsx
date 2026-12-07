import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Film, Music, Play, Volume2, VolumeX, X } from 'lucide-react';
import { ScheduledMediaItem } from '../types/jws';
import { formatCountdown } from '../utils/prayerTimes';
import {
  extractYoutubeEmbedUrl,
  getLocalMediaBlob,
  isSafeHttpUrl,
  resolvePlayableMediaUrl,
} from '../utils/videoStore';
import { isNativeStreamUrl, nativeStreamPlayer } from '../utils/nativeStreamPlayer';
import { NativeStreamViewport } from './NativeStreamViewport';

interface ScheduledMediaOverlayProps {
  item: ScheduledMediaItem;
  triggerSource: 'scheduled' | 'manual';
  mosqueName: string;
  onFinish: () => void;
}

export const ScheduledMediaOverlay: React.FC<ScheduledMediaOverlayProps> = ({
  item,
  triggerSource,
  mosqueName,
  onFinish,
}) => {
  const mediaRef = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const isNativeStream =
    item.mediaKind === 'video' && item.sourceType === 'url' && isNativeStreamUrl(item.url);
  const useTransparentNativeLayer = isNativeStream && nativeStreamPlayer.isAvailable();

  const [resolvedSrc, setResolvedSrc] = useState<string | null>(
    item.sourceType === 'url' && !isNativeStream && isSafeHttpUrl(item.url)
      ? resolvePlayableMediaUrl(item.url)
      : null
  );
  const [muted, setMuted] = useState(item.volume === 0);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [mediaDuration, setMediaDuration] = useState<number>(0);
  const [controlsVisible, setControlsVisible] = useState(true);
  const hideControlsTimerRef = useRef<number | null>(null);

  const pokeControls = useCallback(() => {
    setControlsVisible(true);
    if (hideControlsTimerRef.current) {
      window.clearTimeout(hideControlsTimerRef.current);
      hideControlsTimerRef.current = null;
    }
    hideControlsTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, 6000);
  }, []);

  // Auto-hide judul & tombol Tutup Video (Esc) setelah 6 detik tidak ada interaksi (sama seperti menu admin layar utama)
  useEffect(() => {
    if (item.mediaKind !== 'video') return;
    pokeControls();
    const onKeyActivity = () => pokeControls();
    window.addEventListener('keydown', onKeyActivity);
    return () => {
      window.removeEventListener('keydown', onKeyActivity);
      if (hideControlsTimerRef.current) {
        window.clearTimeout(hideControlsTimerRef.current);
        hideControlsTimerRef.current = null;
      }
    };
  }, [item.id, item.mediaKind, pokeControls]);

  // Resolve local IndexedDB media blob, STB uploaded media path, or remote URL
  useEffect(() => {
    setErrorMessage(null);
    setAutoplayBlocked(false);
    setElapsedSeconds(0);
    setMediaDuration(0);

    if (item.sourceType === 'youtube' || isNativeStream) {
      setResolvedSrc(null);
      return;
    }

    if (item.sourceType === 'url') {
      if (isSafeHttpUrl(item.url)) {
        setResolvedSrc(resolvePlayableMediaUrl(item.url));
      } else {
        setResolvedSrc(null);
        setErrorMessage('Tautan media tidak valid.');
      }
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;

    getLocalMediaBlob(item.url)
      .then((blob) => {
        if (cancelled) return;
        if (!blob) {
          setErrorMessage(
            'File media lokal tidak ditemukan di perangkat ini. Unggah ulang di perangkat TV/STB atau gunakan tautan URL.'
          );
          return;
        }
        objectUrl = URL.createObjectURL(blob);
        setResolvedSrc(objectUrl);
      })
      .catch(() => {
        if (!cancelled) {
          setErrorMessage('Gagal memuat file media lokal.');
        }
      });

    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [item.id, item.sourceType, item.url]);

  // Apply volume & attempt autoplay when resolvedSrc is ready
  useEffect(() => {
    const el = mediaRef.current;
    if (!el || !resolvedSrc) return;

    el.volume = Math.max(0, Math.min(1, item.volume / 100));
    el.muted = muted;

    const playPromise = el.play();
    if (playPromise) {
      playPromise
        .then(() => {
          setAutoplayBlocked(false);
        })
        .catch(() => {
          setAutoplayBlocked(true);
        });
    }
  }, [resolvedSrc, item.volume, muted]);

  // Track elapsed time & enforce maxDurationSeconds (and YouTube / live RTSP-HLS timer)
  useEffect(() => {
    const interval = window.setInterval(() => {
      setElapsedSeconds((prev) => {
        const next = prev + 1;
        const shouldStopByCap =
          item.sourceType === 'youtube' ||
          isNativeStream ||
          !item.playUntilEnd ||
          (item.maxDurationSeconds > 0 && next >= item.maxDurationSeconds);
        if (shouldStopByCap && next >= Math.max(5, item.maxDurationSeconds)) {
          window.setTimeout(onFinish, 0);
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [item.id, item.sourceType, isNativeStream, item.playUntilEnd, item.maxDurationSeconds, onFinish]);

  const handleManualResume = () => {
    const el = mediaRef.current;
    if (!el) return;
    el.muted = muted;
    el.volume = Math.max(0, Math.min(1, item.volume / 100));
    el.play()
      .then(() => setAutoplayBlocked(false))
      .catch(() => {
        el.muted = true;
        setMuted(true);
        el.play().catch(() => {});
      });
  };

  const badgeLabel = triggerSource === 'manual' ? 'Putar Sekarang' : 'Jadwal Otomatis';

  // AUDIO OVERLAY (Floating bar above footer so clock & prayer schedule stay visible)
  if (item.mediaKind === 'audio') {
    const progressPct =
      mediaDuration > 0
        ? Math.min(100, (elapsedSeconds / mediaDuration) * 100)
        : item.maxDurationSeconds > 0
          ? Math.min(100, (elapsedSeconds / item.maxDurationSeconds) * 100)
          : 0;

    return (
      <div
        role="region"
        aria-label={`Pemutaran suara: ${item.title}`}
        className="fixed bottom-16 left-1/2 -translate-x-1/2 z-40 w-[min(92vw,36rem)] rounded-2xl bg-[#071814]/95 backdrop-blur-lg border border-amber-400/50 shadow-2xl text-white overflow-hidden"
      >
        {resolvedSrc && (
          <audio
            ref={mediaRef as React.RefObject<HTMLAudioElement>}
            src={resolvedSrc}
            playsInline
            onLoadedMetadata={(e) => {
              const dur = e.currentTarget.duration;
              if (Number.isFinite(dur) && dur > 0) setMediaDuration(dur);
            }}
            onEnded={onFinish}
            onError={() => setErrorMessage('Gagal memutar file suara ini.')}
          />
        )}

        <div className="px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-400/15 border border-amber-400/40 flex items-center justify-center shrink-0">
              <Music className="w-5 h-5 text-amber-300 animate-pulse" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-800/90 text-emerald-200">
                  {badgeLabel}
                </span>
                <span className="text-[11px] tabular-clock text-stone-300">
                  {formatCountdown(elapsedSeconds)}
                  {mediaDuration > 0 ? ` / ${formatCountdown(Math.ceil(mediaDuration))}` : ''}
                </span>
              </div>
              <p className="text-sm font-semibold text-white truncate mt-0.5">{item.title}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {autoplayBlocked && (
              <button
                type="button"
                onClick={handleManualResume}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-stone-950 text-xs font-bold cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Nyalakan
              </button>
            )}
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              aria-label={muted ? 'Aktifkan suara' : 'Bisukan suara'}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/15 text-stone-100 cursor-pointer"
            >
              {muted ? <VolumeX className="w-4 h-4 text-stone-400" /> : <Volume2 className="w-4 h-4 text-emerald-300" />}
            </button>
            <button
              type="button"
              onClick={onFinish}
              aria-label="Hentikan pemutaran suara"
              title="Hentikan (Esc)"
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-900/75 hover:bg-rose-800 text-rose-100 text-xs font-medium cursor-pointer"
            >
              <X className="w-4 h-4" />
              Stop
            </button>
          </div>
        </div>

        {errorMessage && (
          <div className="px-4 pb-3 text-xs text-rose-300">{errorMessage}</div>
        )}

        <div className="h-1 w-full bg-white/10">
          <div
            className="h-full bg-amber-400 transition-all duration-500"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>
    );
  }

  // VIDEO OVERLAY (Fullscreen cinema overlay, below PhaseOverlay z-50)
  const ytEmbedUrl =
    item.sourceType === 'youtube' ? extractYoutubeEmbedUrl(item.url, muted) : null;

  const showTopChrome = controlsVisible || Boolean(errorMessage) || autoplayBlocked;

  return (
    <div
      role="dialog"
      aria-label={`Pemutaran video: ${item.title}`}
      onMouseMove={pokeControls}
      onClick={pokeControls}
      onTouchStart={pokeControls}
      className={`fixed inset-0 z-40 text-white flex flex-col ${
        useTransparentNativeLayer ? 'bg-transparent' : 'bg-black'
      }`}
    >
      {/* Zona sentuh/hover tipis di tepi atas agar tetap membangunkan kontrol saat iframe YouTube aktif */}
      {!showTopChrome && (
        <div
          aria-hidden="true"
          onMouseEnter={pokeControls}
          onMouseMove={pokeControls}
          onTouchStart={pokeControls}
          onClick={pokeControls}
          className="absolute top-0 inset-x-0 h-16 z-20"
        />
      )}

      {/* Top Floating Info & Controls (Auto-Hide setelah 6 detik tanpa interaksi) */}
      <div
        className={`absolute top-4 left-4 right-4 z-30 flex flex-wrap items-center justify-between gap-2 transition-opacity duration-500 ${
          showTopChrome
            ? 'opacity-100 pointer-events-none'
            : 'opacity-0 pointer-events-none'
        }`}
      >
        <div
          className={`flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-black/70 backdrop-blur-md border border-white/15 max-w-[70%] ${
            showTopChrome ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
          <Film className="w-4 h-4 text-amber-300 shrink-0" />
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-semibold text-white truncate">{item.title}</p>
            <p className="text-[11px] text-stone-300 truncate">
              {mosqueName} · {badgeLabel} · {formatCountdown(elapsedSeconds)}
            </p>
          </div>
        </div>

        <div
          className={`flex items-center gap-2 ${
            showTopChrome ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
          {item.sourceType !== 'youtube' && (
            <button
              type="button"
              onClick={() => {
                pokeControls();
                setMuted((m) => !m);
              }}
              aria-label={muted ? 'Aktifkan suara video' : 'Bisukan suara video'}
              className="p-2.5 rounded-xl bg-black/70 hover:bg-black/85 backdrop-blur-md border border-white/15 text-white cursor-pointer"
            >
              {muted ? (
                <VolumeX className="w-4 h-4 text-stone-400" />
              ) : (
                <Volume2 className="w-4 h-4 text-emerald-300" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onFinish}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-black/75 hover:bg-rose-900/90 backdrop-blur-md border border-white/20 text-xs sm:text-sm font-medium text-white cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
            Tutup Video (Esc)
          </button>
        </div>
      </div>

      {/* Main Video Surface */}
      <div
        className={`relative flex-1 w-full h-full flex items-center justify-center ${
          useTransparentNativeLayer ? 'bg-transparent' : 'bg-black'
        }`}
      >
        {errorMessage ? (
          <div className="max-w-md text-center space-y-3 p-6 rounded-xl bg-stone-950/90 border border-rose-800/60">
            <p className="text-sm font-semibold text-rose-300">{errorMessage}</p>
            <button
              type="button"
              onClick={onFinish}
              className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium text-white cursor-pointer"
            >
              Kembali ke Layar Utama
            </button>
          </div>
        ) : item.sourceType === 'youtube' ? (
          ytEmbedUrl ? (
            <iframe
              src={ytEmbedUrl}
              title={item.title}
              allow="autoplay; encrypted-media; picture-in-picture"
              allowFullScreen
              className="w-full h-full border-0"
            />
          ) : (
            <p className="text-sm text-rose-300">Tautan YouTube tidak valid.</p>
          )
        ) : isNativeStream ? (
          <NativeStreamViewport
            url={item.url}
            title={item.title}
            muted={muted}
            fullscreen
            onEnded={onFinish}
          />
        ) : resolvedSrc ? (
          <>
            <video
              ref={mediaRef as React.RefObject<HTMLVideoElement>}
              src={resolvedSrc}
              playsInline
              autoPlay
              onEnded={onFinish}
              onError={() => setErrorMessage('Video tidak dapat diputar. Periksa format atau tautan video.')}
              className="w-full h-full object-contain bg-black"
            />
            {autoplayBlocked && (
              <button
                type="button"
                onClick={handleManualResume}
                className="absolute inset-0 m-auto w-fit h-fit flex items-center gap-2 px-6 py-3.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-stone-950 text-base font-bold shadow-2xl cursor-pointer"
              >
                <Play className="w-5 h-5 fill-current" />
                Klik untuk Memutar Video
              </button>
            )}
          </>
        ) : (
          <p className="text-sm text-stone-300">Memuat video...</p>
        )}
      </div>
    </div>
  );
};
