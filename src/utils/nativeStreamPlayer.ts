export type NativeStreamStatus = 'idle' | 'buffering' | 'playing' | 'error' | 'ended' | 'stopped';

export interface NativeStreamStateEvent {
  status: NativeStreamStatus;
  message?: string;
  url?: string;
}

interface JasmaNativePlayerBridge {
  isAvailable(): boolean;
  play(
    url: string,
    muted: boolean,
    x: number,
    y: number,
    w: number,
    h: number,
    fullscreen: boolean
  ): void;
  updateBounds(x: number, y: number, w: number, h: number, fullscreen: boolean): void;
  setMuted(muted: boolean): void;
  stop(): void;
}

declare global {
  interface Window {
    JasmaNativePlayer?: JasmaNativePlayerBridge;
  }
}

export function isRtspUrl(rawUrl: string): boolean {
  const trimmed = (rawUrl || '').trim();
  // Jangan gunakan `new URL(trimmed).hostname`: pada WebView Android 6/7 (Chrome 44-68),
  // skema non-spesial `rtsp:` mengembalikan hostname = "" sehingga deteksi RTSP gagal!
  return /^rtsps?:\/\/[^\s/]+/i.test(trimmed);
}

export function isHlsUrl(rawUrl: string): boolean {
  const trimmed = (rawUrl || '').trim();
  if (!/^https?:\/\/[^\s/]+/i.test(trimmed)) return false;
  return /\.m3u8(\?|#|$)/i.test(trimmed);
}

export function isNativeStreamUrl(rawUrl: string): boolean {
  return isRtspUrl(rawUrl) || isHlsUrl(rawUrl);
}

export function maskStreamCredentials(rawUrl: string): string {
  return (rawUrl || '').replace(/(rtsps?:\/\/[^:/@]+):([^/@]+)@/i, '$1:****@');
}

export function isNativeStreamPlayerAvailable(): boolean {
  try {
    return Boolean(
      typeof window !== 'undefined' &&
        window.JasmaNativePlayer &&
        typeof window.JasmaNativePlayer.play === 'function' &&
        window.JasmaNativePlayer.isAvailable()
    );
  } catch {
    return false;
  }
}

export interface StreamViewportRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const nativeStreamPlayer = {
  isAvailable: isNativeStreamPlayerAvailable,
  play(url: string, muted: boolean, rect: StreamViewportRect, fullscreen: boolean): boolean {
    if (!isNativeStreamPlayerAvailable()) return false;
    try {
      window.JasmaNativePlayer!.play(
        url.trim(),
        Boolean(muted),
        Math.max(0, rect.x),
        Math.max(0, rect.y),
        Math.max(0, rect.w),
        Math.max(0, rect.h),
        Boolean(fullscreen)
      );
      return true;
    } catch {
      return false;
    }
  },
  updateBounds(rect: StreamViewportRect, fullscreen: boolean): void {
    if (!isNativeStreamPlayerAvailable()) return;
    try {
      window.JasmaNativePlayer!.updateBounds(
        Math.max(0, rect.x),
        Math.max(0, rect.y),
        Math.max(0, rect.w),
        Math.max(0, rect.h),
        Boolean(fullscreen)
      );
    } catch {
      // Ignore
    }
  },
  setMuted(muted: boolean): void {
    if (!isNativeStreamPlayerAvailable()) return;
    try {
      window.JasmaNativePlayer!.setMuted(Boolean(muted));
    } catch {
      // Ignore
    }
  },
  stop(): void {
    if (!isNativeStreamPlayerAvailable()) return;
    try {
      window.JasmaNativePlayer!.stop();
    } catch {
      // Ignore
    }
  },
};

export function subscribeNativeStreamState(
  listener: (ev: NativeStreamStateEvent) => void
): () => void {
  const handler = (event: Event) => {
    const custom = event as CustomEvent<NativeStreamStateEvent>;
    if (custom?.detail && typeof custom.detail.status === 'string') {
      listener(custom.detail);
    }
  };
  window.addEventListener('jasma-native-player-state', handler);
  return () => {
    window.removeEventListener('jasma-native-player-state', handler);
  };
}
