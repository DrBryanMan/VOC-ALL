/**
 * Shared Utilities for Card Components
 */

import { escapeHtml } from '../../helpers/html.js';
import { isBookmarked } from '../../helpers/bookmarksStore.js';
import { isExcludedLocalPoster, isStaticFallbackHost, withBase } from '../../helpers/basePath.js';
import { isOfflineMode } from '../../helpers/fallbackClient.js';
export { escapeHtml };

export function normalizeImagePath(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return '';
  const trimmed = rawPath.trim();
  if (!trimmed) return '';
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:')
  ) {
    return trimmed;
  }
  if (isStaticFallbackHost() && isExcludedLocalPoster(trimmed)) {
    return '';
  }
  if (trimmed.startsWith('/')) {
    return withBase(trimmed);
  }
  return withBase(`images/${trimmed}`);
}

export function resolvePosterUrl(anime) {
  if (!anime || typeof anime !== 'object') return '';
  return (
    normalizeImagePath(anime.poster) ||
    normalizeImagePath(anime.hikka_poster) ||
    normalizeImagePath(anime.cover)
  );
}

export function resolveReleasePosterUrl(release) {
  if (!release) return '';
  const own = normalizeImagePath(release.poster);
  if (own) return own;

  if (Array.isArray(release.posters) && release.posters.length > 0) {
    const ownAttached = normalizeImagePath(release.posters[0]?.file_path);
    if (ownAttached) return ownAttached;
  }

  const nestedAnime =
    (release.anime_title && typeof release.anime_title === 'object' ? release.anime_title : null) ||
    (release.anime && typeof release.anime === 'object' ? release.anime : null) ||
    (Array.isArray(release.anime_titles) && release.anime_titles.length > 0 ? release.anime_titles[0] : null);

  return (
    normalizeImagePath(release.anime_hikka_poster) ||
    normalizeImagePath(nestedAnime?.hikka_poster) ||
    normalizeImagePath(release.anime_cover) ||
    normalizeImagePath(nestedAnime?.cover) ||
    normalizeImagePath(release.anime_poster) ||
    normalizeImagePath(nestedAnime?.poster)
  );
}

export function getWorksWord(count) {
  const n = typeof count === 'number' ? count : (parseInt(count, 10) || 0);
  const mod10 = Math.abs(n) % 10;
  const mod100 = Math.abs(n) % 100;
  if (mod10 === 1 && mod100 !== 11) {
    return 'робота';
  }
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) {
    return 'роботи';
  }
  return 'робіт';
}

export function getTeamsWord(count) {
  const n = typeof count === 'number' ? count : (parseInt(count, 10) || 0);
  const mod10 = Math.abs(n) % 10;
  const mod100 = Math.abs(n) % 100;
  if (mod10 === 1 && mod100 !== 11) {
    return 'команда';
  }
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) {
    return 'команди';
  }
  return 'команд';
}

export function getTitlesWord(count) {
  const n = typeof count === 'number' ? count : (parseInt(count, 10) || 0);
  const mod10 = Math.abs(n) % 10;
  const mod100 = Math.abs(n) % 100;
  if (mod10 === 1 && mod100 !== 11) {
    return 'тайтл';
  }
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) {
    return 'тайтли';
  }
  return 'тайтлів';
}

export function getCollaborationsWord(count) {
  const n = typeof count === 'number' ? count : (parseInt(count, 10) || 0);
  const mod10 = Math.abs(n) % 10;
  const mod100 = Math.abs(n) % 100;
  if (mod10 === 1 && mod100 !== 11) {
    return 'співпраця';
  }
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) {
    return 'співпраці';
  }
  return 'співпраць';
}

/**
 * Render quick action buttons (Quick View and Quick Edit) for cards
 * @param {'anime' | 'release'} type
 * @param {number|string} id
 * @param {object} [options]
 * @param {boolean} [options.showQuickIncrement=false]
 * @returns {string}
 */
export function renderCardQuickActionButtons(type, id, options = {}) {
  const saved = isBookmarked(type, id);
  const canEdit = !isOfflineMode();
  const showQuickInc = canEdit && type === 'release' && Boolean(options?.showQuickIncrement);
  return `
    <button type="button" class="card-action-btn ${saved ? 'is-bookmarked' : ''}" data-action="bookmark" data-type="${escapeHtml(type)}" data-id="${id}" title="${saved ? 'Видалити із закладок' : 'Додати в закладки'}" aria-label="Закладка" aria-pressed="${saved}">
      <i class="bi ${saved ? 'bi-bookmark-fill' : 'bi-bookmark'}"></i>
    </button>
    <button type="button" class="card-action-btn" data-action="quick-view" data-type="${escapeHtml(type)}" data-id="${id}" title="Швидкий перегляд" aria-label="Швидкий перегляд">
      <i class="bi bi-eye"></i>
    </button>
    ${showQuickInc ? `
      <button type="button" class="card-action-btn card-action-increment-btn mono-num" data-action="quick-increment" data-type="release" data-id="${id}" title="Додати +1 серію" aria-label="Додати +1 серію">+1</button>
    ` : ''}
    ${canEdit ? `
      <button type="button" class="card-action-btn" data-action="quick-edit" data-type="${escapeHtml(type)}" data-id="${id}" title="Редагувати" aria-label="Редагувати">
        <i class="bi bi-pencil"></i>
      </button>
    ` : ''}
  `;
}

/**
 * Render quick actions wrapper containing Quick View and Quick Edit buttons
 * @param {'anime' | 'release'} type
 * @param {number|string} id
 * @param {object} [options]
 * @returns {string}
 */
export function renderCardQuickActions(type, id, options = {}) {
  return `<div class="card-quick-actions">${renderCardQuickActionButtons(type, id, options)}</div>`;
}

export function renderCardTeamsLogos(teams) {
  if (!teams || !teams.length) return '';

  const total = teams.length;

  if (total <= 2) {
    return `
      <div class="card-teams-logos">
        ${teams.map(t => {
          const logoUrl = normalizeImagePath(t.logo);
          return `
          <div class="card-team-logo-item" title="${escapeHtml(t.name)}">
            ${logoUrl 
              ? `<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(t.name)}" loading="lazy">` 
              : `<span class="card-team-logo-placeholder"><i class="bi bi-people-fill"></i></span>`
            }
          </div>
        `;
        }).join('')}
      </div>
    `;
  }

  const visibleTeams = teams.slice(0, 2);
  const remainingCount = total - 2;

  return `
    <div class="card-teams-logos">
      ${visibleTeams.map(t => {
        const logoUrl = normalizeImagePath(t.logo);
        return `
        <div class="card-team-logo-item" title="${escapeHtml(t.name)}">
          ${logoUrl 
            ? `<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(t.name)}" loading="lazy">` 
            : `<span class="card-team-logo-placeholder"><i class="bi bi-people-fill"></i></span>`
          }
        </div>
      `;
      }).join('')}

      <div class="card-teams-more-wrap" tabindex="0">
        <div class="card-team-more-badge" title="Ще ${remainingCount} ${getTeamsWord(remainingCount)}">
          +<span class="mono-num">${remainingCount}</span>
        </div>
        <div class="card-teams-popup">
          <div class="card-teams-popup-header">
            <i class="bi bi-people-fill"></i>
            <span>Команди (<span class="mono-num">${total}</span>)</span>
          </div>
          <div class="card-teams-popup-list">
            ${teams.map(t => {
              const logoUrl = normalizeImagePath(t.logo);
              return `
              <div class="card-teams-popup-item" onclick="event.preventDefault(); event.stopPropagation(); window.location.hash = '#/team/${t.id}';" title="Перейти до команди ${escapeHtml(t.name)}">
                <div class="card-teams-popup-logo">
                  ${logoUrl 
                    ? `<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(t.name)}" loading="lazy">` 
                    : `<i class="bi bi-people-fill"></i>`
                  }
                </div>
                <span class="card-teams-popup-name">${escapeHtml(t.name)}</span>
                <i class="bi bi-chevron-right card-teams-popup-arrow"></i>
              </div>
            `;
            }).join('')}
          </div>
        </div>
      </div>
    </div>
  `;
}

export const BLANK_PIXEL = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1 1'%3E%3C/svg%3E";
export const NO_POSTER_URL = withBase('images/no-poster.svg');

let cardImageObserver = null;

function loadImage(img) {
  if (img.classList.contains('loaded')) return;

  const markLoaded = () => {
    if (img.src && !img.src.startsWith('data:')) {
      img.classList.add('loaded');
    }
  };

  const handleError = () => {
    img.onerror = null;
    if (!img.src || !img.src.includes('no-poster.svg')) {
      img.src = NO_POSTER_URL;
    }
    img.classList.add('loaded');
  };

  if (img.dataset.src) {
    const realSrc = img.dataset.src;
    delete img.dataset.src;

    img.addEventListener('load', markLoaded, { once: true });
    img.addEventListener('error', handleError, { once: true });
    img.src = realSrc;

    if (img.complete && img.naturalWidth > 0) {
      requestAnimationFrame(markLoaded);
    }
  } else if (img.src && !img.src.startsWith('data:')) {
    if (img.complete && img.naturalWidth > 0) {
      markLoaded();
    } else {
      img.addEventListener('load', markLoaded, { once: true });
      img.addEventListener('error', handleError, { once: true });
    }
  }
}

function getCardImageObserver() {
  if (cardImageObserver) return cardImageObserver;
  if (typeof IntersectionObserver === 'undefined') return null;

  cardImageObserver = new IntersectionObserver((entries, observer) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        const img = entry.target;
        observer.unobserve(img);
        loadImage(img);
      }
    });
  }, {
    rootMargin: '200px 0px',
    threshold: 0
  });

  return cardImageObserver;
}

/**
 * Ensures card images reveal smoothly with IntersectionObserver (200px early loading)
 * and graceful fallback.
 * @param {HTMLElement} container - The container holding cards.
 */
export function initCardImagesReveal(container) {
  if (!container) return;
  const selector = '.card-poster, .poster-card-img, .poster-table-thumb, .person-avatar, .team-logo, .team-large-logo, .team-large-release-poster img';
  const imgs = container.querySelectorAll(selector);
  if (!imgs.length) return;

  const observer = getCardImageObserver();

  imgs.forEach((img) => {
    if (img.classList.contains('loaded')) return;

    if (observer && (img.dataset.src || !img.complete)) {
      observer.observe(img);
    } else {
      loadImage(img);
    }
  });
}

