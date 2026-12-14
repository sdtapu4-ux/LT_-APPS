const RAW_API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

function isValidApiBase(base: string): boolean {
  if (!base) return false;
  return /^https:\/\/[a-zA-Z0-9.-]+(:\d+)?$/.test(base) ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base);
}

export const API_BASE_URL = isValidApiBase(RAW_API_BASE) ? RAW_API_BASE : '';

/**
 * Resolves a backend API path against VITE_API_BASE_URL when the static frontend
 * is hosted separately (e.g., Cloudflare Pages), or returns the same-origin path
 * when served directly by the Express server.
 */
export function apiUrl(pathOrUrl: string): string {
  if (!pathOrUrl) return pathOrUrl;
  if (pathOrUrl.startsWith('https://') || pathOrUrl.startsWith('http://')) {
    return pathOrUrl;
  }
  const normalized = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return API_BASE_URL ? `${API_BASE_URL}${normalized}` : normalized;
}
