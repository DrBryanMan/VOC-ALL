/**
 * Release Episodes Helper
 * Shared client-side episode increment formatting, status checks, and quick +1 action.
 */

import { Api } from '../api.js';
import { showToast } from './toast.js';
import { isAdminAuthenticated, promptAdminLogin } from '../components/adminAuth.js';
import { isSubtitledRelease } from './metaOptions.js';

const PURE_INT_RE = /^\d+$/;
const FRACTION_RE = /^(\d+)(\s*\/\s*)(\d+)$/;
const PLUS_RE = /^(\d+)(\s*\+\s*)(\d+)$/;
const RANGE_RE = /^(\d+)(\s*-\s*)(\d+)$/;

/**
 * Increments a release episode string by +1 across supported formats.
 * @param {string|number|null|undefined} rawValue
 * @returns {{ ok: boolean, value: string, count: number|null, explicitTotal: number|null }}
 */
export function incrementEpisodeString(rawValue) {
  const s = String(rawValue ?? '').trim();
  if (!s) {
    return { ok: true, value: '1', count: 1, explicitTotal: null };
  }

  if (PURE_INT_RE.test(s)) {
    const n = parseInt(s, 10) + 1;
    return { ok: true, value: String(n), count: n, explicitTotal: null };
  }

  const fracMatch = s.match(FRACTION_RE);
  if (fracMatch) {
    const n = parseInt(fracMatch[1], 10) + 1;
    const total = parseInt(fracMatch[3], 10);
    return { ok: true, value: `${n}${fracMatch[2]}${total}`, count: n, explicitTotal: total };
  }

  const plusMatch = s.match(PLUS_RE);
  if (plusMatch) {
    const n = parseInt(plusMatch[1], 10) + 1;
    return { ok: true, value: `${n}${plusMatch[2]}${plusMatch[3]}`, count: n, explicitTotal: null };
  }

  const rangeMatch = s.match(RANGE_RE);
  if (rangeMatch) {
    const end = parseInt(rangeMatch[3], 10) + 1;
    return { ok: true, value: `${rangeMatch[1]}${rangeMatch[2]}${end}`, count: end, explicitTotal: null };
  }

  return { ok: false, value: s, count: null, explicitTotal: null };
}

/**
 * Parses a positive integer total from an anime title's episodes string.
 * @param {string|number|null|undefined} rawValue
 * @returns {number|null}
 */
export function parseTotalEpisodes(rawValue) {
  const s = String(rawValue ?? '').trim();
  if (!PURE_INT_RE.test(s)) return null;
  const val = parseInt(s, 10);
  return val > 0 ? val : null;
}

/**
 * Checks whether a release status is considered unfinished for quick +1 actions.
 * @param {string|null|undefined} status
 * @returns {boolean}
 */
export function isUnfinishedReleaseStatus(status) {
  const norm = String(status || '').trim().toLowerCase();
  return norm !== 'завершено' && norm !== 'субтитровано';
}

/**
 * Returns true if the quick +1 button should be rendered on a card or detail view.
 * @param {object|null|undefined} release
 * @param {boolean} isAdmin
 * @returns {boolean}
 */
export function canShowQuickIncrement(release, isAdmin) {
  return Boolean(isAdmin && release && release.id && isUnfinishedReleaseStatus(release.status));
}

/**
 * Checks whether a release is currently ongoing (and not pseudo-dropped).
 * @param {object|null|undefined} release
 * @returns {boolean}
 */
export function isOngoingRelease(release) {
  if (!release || release.is_pseudo_dropped) return false;
  return String(release.status || '').trim().toLowerCase() === 'в процесі';
}

function parseCurrentEpisodes(rawValue) {
  const s = String(rawValue ?? '').trim();
  if (!s) {
    return { current: 0, explicitTotal: null };
  }
  if (PURE_INT_RE.test(s)) {
    return { current: parseInt(s, 10), explicitTotal: null };
  }
  const fracMatch = s.match(FRACTION_RE);
  if (fracMatch) {
    return {
      current: parseInt(fracMatch[1], 10),
      explicitTotal: parseInt(fracMatch[3], 10),
    };
  }
  const plusMatch = s.match(PLUS_RE);
  if (plusMatch) {
    return { current: parseInt(plusMatch[1], 10), explicitTotal: null };
  }
  const rangeMatch = s.match(RANGE_RE);
  if (rangeMatch) {
    const start = parseInt(rangeMatch[1], 10);
    const end = parseInt(rangeMatch[3], 10);
    const current = start >= 1 && end >= start ? (end - start + 1) : end;
    return { current, explicitTotal: null };
  }
  return { current: null, explicitTotal: null };
}

/**
 * Computes determinate progress bar metrics for an ongoing release.
 * Returns null if the release is not ongoing or lacks a known positive integer total.
 * @param {object|null|undefined} release
 * @param {string|number|null|undefined} [fallbackTotalEpisodes=null]
 * @returns {{ current: number, clampedCurrent: number, total: number, percent: number, isSubOnly: boolean } | null}
 */
export function computeReleaseProgress(release, fallbackTotalEpisodes = null) {
  if (!isOngoingRelease(release)) return null;

  const subOnly = isSubtitledRelease(release);
  const rawEp = subOnly
    ? (release.episodes_sub || release.episodes)
    : (release.episodes || release.episodes_sub);
  const { current, explicitTotal } = parseCurrentEpisodes(rawEp);
  if (current === null || current < 0) return null;

  let total = null;
  if (explicitTotal && explicitTotal > 0) {
    total = explicitTotal;
  } else if (fallbackTotalEpisodes !== null && fallbackTotalEpisodes !== undefined) {
    total = parseTotalEpisodes(fallbackTotalEpisodes);
  } else if (Array.isArray(release.anime_titles) && release.anime_titles.length > 0) {
    if (release.anime_titles.length === 1) {
      total = parseTotalEpisodes(release.anime_titles[0]?.episodes);
    } else {
      const totals = release.anime_titles.map(t => parseTotalEpisodes(t?.episodes));
      if (totals.every(t => t !== null && t > 0)) {
        total = totals.reduce((sum, t) => sum + t, 0);
      }
    }
  } else if (release.anime_title?.episodes) {
    total = parseTotalEpisodes(release.anime_title.episodes);
  } else if (release.anime_episodes) {
    total = parseTotalEpisodes(release.anime_episodes);
  }

  if (!total || total <= 0) return null;

  const clampedCurrent = Math.min(current, total);
  const percent = Math.round((clampedCurrent / total) * 100);
  return {
    current,
    clampedCurrent,
    total,
    percent,
    isSubOnly: subOnly,
  };
}

/**
 * Calls the backend quick-increment endpoint, shows a toast, and notifies listeners.
 * @param {number} releaseId
 * @param {object} [options]
 * @param {HTMLButtonElement|null} [options.buttonEl]
 * @param {'episodes'|'episodes_sub'|null} [options.field]
 * @param {Function|null} [options.onUpdated]
 * @returns {Promise<object|null>}
 */
export async function quickIncrementReleaseEpisode(releaseId, { buttonEl = null, field = null, onUpdated = null } = {}) {
  if (!isAdminAuthenticated()) {
    const ok = await promptAdminLogin();
    if (!ok) return null;
  }

  let originalHtml = '';
  if (buttonEl) {
    if (buttonEl.disabled) return null;
    originalHtml = buttonEl.innerHTML;
    buttonEl.disabled = true;
    buttonEl.classList.add('is-loading');
    buttonEl.innerHTML = '<i class="bi bi-arrow-repeat spin" aria-hidden="true"></i>';
  }

  try {
    const res = await Api.adminIncrementReleaseEpisode(releaseId, field);
    const label = res.field === 'episodes_sub' ? 'Субтитри' : 'Епізоди';
    const relTitle = res.release?.title || `Реліз #${releaseId}`;
    const transition = res.old_value ? `${res.old_value} → ${res.new_value}` : res.new_value;
    const statusNote = res.status_changed ? ` • Статус: «${res.new_status}»` : '';

    showToast(`«${relTitle}»: ${label} ${transition}${statusNote}`, 'success');

    if (res.release) {
      window.dispatchEvent(new CustomEvent('voc:release-updated', { detail: res.release }));
    }
    if (typeof onUpdated === 'function') {
      await onUpdated(res);
    }
    return res;
  } catch (err) {
    showToast(err.message || 'Не вдалося додати епізод', 'warning');
    return null;
  } finally {
    if (buttonEl && buttonEl.isConnected) {
      buttonEl.disabled = false;
      buttonEl.classList.remove('is-loading');
      buttonEl.innerHTML = originalHtml;
    }
  }
}
