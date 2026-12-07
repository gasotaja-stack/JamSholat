import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Radio, WifiOff } from 'lucide-react';
import {
  NativeStreamStatus,
  isRtspUrl,
  maskStreamCredentials,
  nativeStreamPlayer,
  subscribeNativeStreamState,
} from '../utils/nativeStreamPlayer';

interface NativeStreamViewportProps {
  url: string;
  title?: string;
  muted: boolean;
  fullscreen?: boolean;
  suspended?: boolean;
  onEnded?: () => void;
}

/**
 * Viewport transparan yang menghubungkan area video di React ke layer TextureView
 * Media3 ExoPlayer (RTSP/HLS) native di balik WebView STB Android 6+ & Android 7+.
 */
export const NativeStreamViewport: React.FC<NativeStreamViewportProps> = ({
  url,
  title,
  muted,
  fullscreen = false,
  suspended = false,
  onEnded,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const nativeAvailable = nativeStreamPlayer.isAvailable();
  const [status, setStatus] = useState<NativeStreamStatus>(
    nativeAvailable ? 'buffering' : 'idle'
  );
  const [errorMsg, setErrorMsg] = useState<string>('');
  const maskedUrl = maskStreamCredentials(url);
  const kindLabel = isRtspUrl(url) ? 'RTSP Live Stream' : 'HLS (.m3u8) Stream';

  useEffect(() => {
    if (!nativeAvailable) return;
    return subscribeNativeStreamState((ev) => {
      setStatus(ev.status);
      if (ev.status === 'error') {
        setErrorMsg(ev.message || 'Koneksi stream terputus. Mencoba menghubungkan ulang...');
      } else {
        setErrorMsg('');
      }
      if (ev.status === 'ended' && onEnded) {
        onEnded();
      }
    });
  }, [nativeAvailable, onEnded]);

  useEffect(() => {
    if (!nativeAvailable) return;
    if (suspended || !url.trim()) {
      nativeStreamPlayer.stop();
      return;
    }

    const measureRect = () => {
      const el = containerRef.current;
      const vw = window.innerWidth || 1;
      const vh = window.innerHeight || 1;
      if (!el || fullscreen) return { x: 0, y: 0, w: 1, h: 1 };
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) return { x: 0, y: 0, w: 1, h: 1 };
      // Kirim rasio ternormalisasi (0..1) agar posisi TextureView akurat di segala DPI & zoom TV STB
      return {
        x: Math.max(0, Math.min(1, r.left / vw)),
        y: Math.max(0, Math.min(1, r.top / vh)),
        w: Math.max(0.01, Math.min(1, r.width / vw)),
        h: Math.max(0.01, Math.min(1, r.height / vh)),
      };
    };

    nativeStreamPlayer.play(url, muted, measureRect(), fullscreen);

    const handleResize = () => {
      nativeStreamPlayer.updateBounds(measureRect(), fullscreen);
    };

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      ro = new ResizeObserver(handleResize);
      ro.observe(containerRef.current);
    }
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      if (ro) ro.disconnect();
      nativeStreamPlayer.stop();
    };
  }, [nativeAvailable, url, fullscreen, suspended]);

  useEffect(() => {
    if (!nativeAvailable || suspended) return;
    nativeStreamPlayer.setMuted(muted);
  }, [nativeAvailable, muted, suspended]);

  // Di browser desktop atau HP Admin (tanpa player native STB), tampilkan kartu informasi
  if (!nativeAvailable) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-[#06120F] text-stone-200 p-6 text-center gap-3">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-900/70 border border-emerald-500/50 text-emerald-200 text-xs font-semibold">
          <Radio className="w-3.5 h-3.5 text-rose-400 animate-pulse" />
          <span>{kindLabel}</span>
        </div>
        <p className="text-base sm:text-lg font-semibold text-white">
          {title || 'Siaran Langsung Kamera / RTSP'}
        </p>
        <p className="text-xs text-stone-400 max-w-md break-all tabular-clock">{maskedUrl}</p>
        <p className="text-xs text-amber-200/90 max-w-md leading-relaxed">
          Protokol RTSP diputar secara langsung melalui mesin video native (Media3 ExoPlayer) pada <strong>APK STB v5.3+</strong> (Android 6 &amp; Android 7+). Browser desktop/HP tidak mendukung pemutaran RTSP secara langsung; pastikan juga STB sudah terpasang <strong>APK v5.3</strong> (bukan hanya update dist.zip).
        </p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full bg-transparent flex items-center justify-center pointer-events-none"
    >
      {status === 'buffering' && !suspended && (
        <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-black/70 border border-white/15 text-xs sm:text-sm text-stone-100 shadow-xl">
          <Loader2 className="w-4 h-4 text-amber-300 animate-spin shrink-0" />
          <span>Menghubungkan {kindLabel}...</span>
        </div>
      )}

      {status === 'error' && !suspended && (
        <div className="max-w-md px-5 py-4 rounded-xl bg-black/80 border border-rose-500/50 text-center space-y-1.5 shadow-xl">
          <div className="flex items-center justify-center gap-2 text-rose-300 text-xs sm:text-sm font-semibold">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>Menunggu Sinyal {kindLabel}</span>
          </div>
          <p className="text-[11px] text-stone-300 break-words">
            {errorMsg || 'Mencoba menghubungkan ulang secara otomatis...'}
          </p>
          <p className="text-[10px] text-stone-400 truncate tabular-clock">{maskedUrl}</p>
        </div>
      )}
    </div>
  );
};
