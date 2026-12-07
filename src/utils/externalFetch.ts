/**
 * Builds an encoded URL query string from a plain key/value object without relying
 * on `new URLSearchParams(object)` (which is ignored in Chrome 49-60 on Android 6 WebView).
 */
export function buildQueryString(params: Record<string, string | number | undefined | null>): string {
  const parts: string[] = [];
  for (const key of Object.keys(params)) {
    const val = params[key];
    if (val === undefined || val === null) continue;
    parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(val))}`);
  }
  return parts.join('&');
}

function canUseLocalStbNetProxy(): boolean {
  if (typeof window === 'undefined' || !window.location) return false;
  const proto = window.location.protocol;
  const host = window.location.hostname;
  const port = window.location.port;
  // Android 6 legacy STB serves UI from http://127.0.0.1:<port> (default 18573, or manual port / LAN remote)
  return proto === 'http:' && (host === '127.0.0.1' || host === 'localhost' || port === '18573' || port === '8080' || Boolean(port));
}

/**
 * Fetches JSON from a public HTTPS API, automatically falling back to the STB's local
 * allowlisted `/api/net-proxy` on Android 6 when the system WebView rejects modern
 * Let's Encrypt (ISRG Root X1) certificates or blocks CORS/User-Agent.
 */
export async function fetchExternalJson<T>(
  url: string,
  options?: { signal?: AbortSignal; headers?: Record<string, string> }
): Promise<T> {
  const signal = options?.signal;
  const headers = options?.headers;
  let directError: unknown = null;

  try {
    const res = await fetch(url, { signal, headers });
    if (res.ok) {
      return (await res.json()) as T;
    }
    directError = new Error(`HTTP ${res.status}`);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    directError = err;
  }

  if (canUseLocalStbNetProxy()) {
    const proxyUrl = `/api/net-proxy?url=${encodeURIComponent(url)}`;
    const proxyRes = await fetch(proxyUrl, { signal });
    if (proxyRes.ok) {
      return (await proxyRes.json()) as T;
    }
    throw new Error(`Proxy HTTP ${proxyRes.status}`);
  }

  throw directError || new Error('Gagal mengambil data dari server publik');
}
