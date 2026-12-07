import { Capacitor } from '@capacitor/core';
import {
  buildAdminAuthHeaders,
  isAdminOnlyApp,
  resolveStbApiUrl,
} from './configStorage';
import { isNativeStreamUrl, isRtspUrl } from './nativeStreamPlayer';

const DB_NAME = 'jws_video_media_db';
const DB_VERSION = 1;
const STORE_NAME = 'videos';
export const UPLOAD_MEDIA_API_ENDPOINT = '/api/upload-media';
export const STB_MEDIA_PATH_PREFIX = '/api/media/';

function openVideoDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB tidak didukung di browser ini.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Gagal membuka penyimpanan video.'));
  });
}

export async function saveLocalVideo(id: string, blob: Blob): Promise<void> {
  const db = await openVideoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(blob, id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Gagal menyimpan file video.'));
    };
  });
}

export async function getLocalVideoBlob(id: string): Promise<Blob | null> {
  const db = await openVideoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(id);
    req.onsuccess = () => {
      db.close();
      resolve(req.result instanceof Blob ? req.result : null);
    };
    req.onerror = () => {
      db.close();
      reject(req.error || new Error('Gagal membaca file video.'));
    };
  });
}

export async function deleteLocalVideo(id: string): Promise<void> {
  try {
    const db = await openVideoDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // Ignore cleanup errors
  }
}

export const saveLocalMedia = saveLocalVideo;
export const getLocalMediaBlob = getLocalVideoBlob;
export const deleteLocalMedia = deleteLocalVideo;

export function isStbUploadedMediaPath(rawUrl: string): boolean {
  return rawUrl.trim().startsWith(STB_MEDIA_PATH_PREFIX);
}

export function resolvePlayableMediaUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (isStbUploadedMediaPath(trimmed)) {
    return resolveStbApiUrl(trimmed) || trimmed;
  }
  return trimmed;
}

export async function deleteStbUploadedMedia(mediaPath: string): Promise<void> {
  if (!isStbUploadedMediaPath(mediaPath)) return;
  const targetUrl = resolveStbApiUrl(mediaPath.trim());
  if (!targetUrl) return;
  try {
    await fetch(targetUrl, {
      method: 'DELETE',
      headers: buildAdminAuthHeaders(),
    });
  } catch {
    // Ignore cleanup errors
  }
}

export interface MediaUploadResult {
  sourceType: 'url' | 'local';
  url: string;
  storedOnStb: boolean;
}

/**
 * Mengunggah file video/suara langsung ke penyimpanan internal STB lewat Wi-Fi (POST /api/upload-media)
 * dengan pelacakan progres. Jika dijalankan di pratinjau web biasa tanpa server STB, fallback ke IndexedDB.
 */
export async function uploadOrStoreMediaFile(
  file: File,
  fallbackLocalKey: string,
  onProgress?: (percent: number) => void
): Promise<MediaUploadResult> {
  const adminOnly = isAdminOnlyApp();
  const baseUploadUrl = resolveStbApiUrl(UPLOAD_MEDIA_API_ENDPOINT);

  if (adminOnly && !baseUploadUrl) {
    throw new Error(
      'Hubungkan alamat IP Wi-Fi / LAN STB di tab Koneksi & Remote terlebih dahulu untuk mengirim file video/suara ke STB.'
    );
  }

  if (baseUploadUrl) {
    const uploadUrl = `${baseUploadUrl}?name=${encodeURIComponent(file.name)}`;
    try {
      const mediaPath = await new Promise<string>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', uploadUrl, true);
        xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
        const authHeaders = buildAdminAuthHeaders();
        for (const [key, val] of Object.entries(authHeaders)) {
          xhr.setRequestHeader(key, val);
        }
        xhr.timeout = 10 * 60 * 1000; // 10 menit untuk video HD besar

        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && ev.total > 0 && onProgress) {
            onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
          }
        };

        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            try {
              const parsed = JSON.parse(xhr.responseText) as { ok?: boolean; mediaPath?: string; error?: string };
              if (parsed.ok && parsed.mediaPath) {
                onProgress?.(100);
                resolve(parsed.mediaPath);
                return;
              }
              reject(new Error(parsed.error || 'Respons upload media STB tidak valid.'));
            } catch {
              reject(new Error('Respons server STB bukan JSON valid.'));
            }
          } else {
            let errMsg = `Gagal mengunggah media ke STB (HTTP ${xhr.status}).`;
            try {
              const parsed = JSON.parse(xhr.responseText) as { error?: string };
              if (parsed.error) errMsg = parsed.error;
            } catch {
              // Ignore
            }
            reject(new Error(errMsg));
          }
        };

        xhr.onerror = () => {
          reject(
            new Error(
              'Koneksi ke STB terputus saat mengunggah media. Pastikan HP & STB satu Wi-Fi dan APK STB versi terbaru sudah terpasang.'
            )
          );
        };

        xhr.ontimeout = () => {
          reject(new Error('Waktu unggah media ke STB habis (timeout).'));
        };

        xhr.send(file);
      });

      return {
        sourceType: 'url',
        url: mediaPath,
        storedOnStb: true,
      };
    } catch (err) {
      // Pada Jasma Admin (HP remote), JANGAN diam-diam simpan ke IndexedDB HP karena STB tidak bisa membacanya!
      if (adminOnly || Capacitor.isNativePlatform()) {
        throw err instanceof Error
          ? err
          : new Error('Gagal mengunggah file media ke STB via Wi-Fi.');
      }
      // Pada pratinjau browser desktop tanpa server STB, fallback mulus ke IndexedDB
    }
  }

  await saveLocalVideo(fallbackLocalKey, file);
  onProgress?.(100);
  return {
    sourceType: 'local',
    url: fallbackLocalKey,
    storedOnStb: false,
  };
}

export function isSafeHttpUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (isStbUploadedMediaPath(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isSafeMediaStreamUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (isSafeHttpUrl(trimmed)) return true;
  return isRtspUrl(trimmed);
}

export function isLiveStreamUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  return Boolean(extractYoutubeEmbedUrl(trimmed, true)) || isNativeStreamUrl(trimmed);
}

export function extractYoutubeEmbedUrl(rawUrl: string, muted = true): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    const host = url.hostname.toLowerCase();
    const isYoutubeHost =
      host === 'youtu.be' ||
      host === 'youtube.com' ||
      host.endsWith('.youtube.com');
    if (!isYoutubeHost) return null;

    let videoId = '';
    if (host === 'youtu.be') {
      videoId = url.pathname.replace('/', '').split('/')[0] || '';
    } else if (url.pathname.includes('/embed/')) {
      videoId = url.pathname.split('/embed/')[1]?.split('/')[0] || '';
    } else if (url.pathname.includes('/live/')) {
      videoId = url.pathname.split('/live/')[1]?.split('/')[0] || '';
    } else if (url.pathname.includes('/shorts/')) {
      videoId = url.pathname.split('/shorts/')[1]?.split('/')[0] || '';
    } else {
      videoId = url.searchParams.get('v') || '';
    }

    if (!videoId || !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) return null;
    const muteFlag = muted ? '1' : '0';
    return `https://www.youtube.com/embed/${videoId}?autoplay=1&mute=${muteFlag}&rel=0&modestbranding=1&playsinline=1&enablejsapi=1`;
  } catch {
    return null;
  }
}
