/**
 * Base path and static hosting detection helpers.
 * Works identically on root deployments (FastAPI localhost / custom domain)
 * and subpath deployments (e.g. GitHub Pages /VOC-ALL/).
 */

const BASE_URL = new URL('../../', import.meta.url);
export const APP_BASE_PATH = BASE_URL.pathname.endsWith('/')
  ? BASE_URL.pathname
  : `${BASE_URL.pathname}/`;

export function withBase(path) {
  if (!path || typeof path !== 'string') return path;
  const trimmed = path.trim();
  if (!trimmed) return trimmed;
  if (
    trimmed.startsWith('http://')
    || trimmed.startsWith('https://')
    || trimmed.startsWith('data:')
    || trimmed.startsWith('blob:')
    || trimmed.startsWith('#')
  ) {
    return trimmed;
  }
  if (APP_BASE_PATH !== '/' && trimmed.startsWith(APP_BASE_PATH)) {
    return trimmed;
  }
  const clean = trimmed.replace(/^\/+/, '');
  return `${APP_BASE_PATH}${clean}`;
}

export function isStaticFallbackHost() {
  if (typeof window === 'undefined') return false;
  if (window.__VOC_STATIC_FALLBACK__ === true) return true;
  if (typeof document !== 'undefined' && document.querySelector('meta[name="voc-static-fallback"][content="1"]')) {
    return true;
  }
  const host = (window.location.hostname || '').toLowerCase();
  return host.endsWith('.github.io');
}

export function isExcludedLocalPoster(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return false;
  const normalized = rawPath.trim();
  return (
    normalized.startsWith('/images/Постери/Невідсортовані/')
    || normalized.startsWith('images/Постери/Невідсортовані/')
    || normalized.startsWith('Постери/Невідсортовані/')
  );
}
