/**
 * Quick View Modal Component
 * Fast modal preview and direct edit for Anime Titles and Releases.
 */

import { Api } from '../api.js';
import { openAnimeEditModal, escapeAttr } from './animeForm.js';
import { openReleaseEditModal } from './releaseForm.js';
import { invalidateTeamDetailCache, invalidatePersonDetailCache } from '../views/detailsView.js';
import { toggleBookmark } from '../helpers/bookmarksStore.js';
import { showToast } from '../helpers/toast.js';
import { quickIncrementReleaseEpisode } from '../helpers/releaseEpisodesHelper.js';
import { isOfflineMode } from '../helpers/fallbackClient.js';
import {
  escapeHtml,
  formatReadableDate,
  formatDroppedDate,
  SEASON_TRANSLATIONS,
  SOURCE_TRANSLATIONS,
  STATUS_TRANSLATIONS,
  getSeasonKey,
  getSeasonIcon,
  getTitleStatusInfo,
  getReleaseStatusIcon,
  getReleaseStatusClass,
  getDubInfoBadge,
  getSubInfoBadge,
  renderWatchSourceIcons,
} from '../views/detailsUtils.js';
import { resolvePosterUrl, resolveReleasePosterUrl, BLANK_PIXEL } from './cards/cardUtils.js';
import { withBase } from '../helpers/basePath.js';

const NO_POSTER_URL = withBase('images/no-poster.svg');

let quickViewModalInstance = null;

function getOrCreateQuickViewModal() {
  if (quickViewModalInstance && document.body.contains(quickViewModalInstance)) {
    return quickViewModalInstance;
  }

  let modal = document.getElementById('quickViewModal');
  if (!modal) {
    modal = document.createElement('dialog');
    modal.id = 'quickViewModal';
    modal.className = 'modal-dialog quick-view-dialog';
    document.body.appendChild(modal);
  }

  quickViewModalInstance = modal;

  modal.addEventListener('cancel', (e) => {
    e.preventDefault();
    closeQuickViewModal();
  });

  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      closeQuickViewModal();
    }
  });

  return modal;
}

export function closeQuickViewModal() {
  const modal = quickViewModalInstance || document.getElementById('quickViewModal');
  if (!modal || !modal.open) return;

  modal.classList.add('is-closing');
  setTimeout(() => {
    if (modal.open) modal.close();
    modal.classList.remove('is-closing');
  }, 180);
}

function refreshCurrentView() {
  invalidateTeamDetailCache();
  invalidatePersonDetailCache();
  window.dispatchEvent(new Event('hashchange'));
}

export function openQuickEdit(type, id, options = {}) {
  if (isOfflineMode()) return;
  const numId = Number(id);
  const handleSaved = () => {
    if (typeof options.onSaved === 'function') {
      options.onSaved();
    } else {
      refreshCurrentView();
    }
  };
  if (type === 'anime') {
    openAnimeEditModal({ id: numId }, handleSaved);
  } else if (type === 'release') {
    openReleaseEditModal({ id: numId }, handleSaved);
  }
}

// Global direct action trigger for maximum reliability
window.vocQuickAction = function(e, action, type, id) {
  if (e) {
    if (typeof e.preventDefault === 'function') e.preventDefault();
    if (typeof e.stopPropagation === 'function') e.stopPropagation();
    if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
  }
  const cleanId = typeof id === 'object' && id !== null ? (id.id || id) : id;
  if (!cleanId) return;

  if (action === 'quick-view') {
    openQuickViewModal(type, cleanId);
  } else if (action === 'quick-edit') {
    openQuickEdit(type, cleanId);
  }
};

export async function openQuickViewModal(type, id, options = {}) {
  const modal = getOrCreateQuickViewModal();

  modal.classList.remove('is-closing');

  modal.innerHTML = `
    <div class="quick-view-header">
      <div class="quick-view-title-box">
        <div class="quick-view-title-top">
          <span class="quick-view-cat-badge">
            <i class="bi ${type === 'anime' ? 'bi-film' : 'bi-collection-play'}"></i>
            ${type === 'anime' ? 'Тайтл' : 'Реліз'}
          </span>
        </div>
        <h2 class="quick-view-main-title">Завантаження...</h2>
      </div>
      <button type="button" class="quick-view-close-btn" id="closeQuickViewBtn" title="Закрити (Esc)">&times;</button>
    </div>
    <div class="quick-view-body is-loading">
      <div class="spinner spinner-center"></div>
    </div>
  `;

  modal.querySelector('#closeQuickViewBtn')?.addEventListener('click', closeQuickViewModal);

  if (typeof modal.showModal === 'function') {
    if (!modal.open) {
      try {
        modal.showModal();
      } catch (err) {
        modal.setAttribute('open', '');
      }
    }
  } else {
    modal.setAttribute('open', '');
  }

  try {
    if (type === 'anime') {
      const anime = await Api.getAnimeDetail(id);
      renderAnimeQuickView(modal, anime, options);
    } else {
      const release = await Api.getReleaseDetail(id);
      renderReleaseQuickView(modal, release, options);
    }
  } catch (err) {
    modal.innerHTML = `
      <div class="quick-view-header">
        <h2 class="quick-view-main-title">Помилка</h2>
        <button type="button" class="quick-view-close-btn" id="closeQuickViewBtn">&times;</button>
      </div>
      <div class="quick-view-body">
        <div class="empty-state-container" style="padding: 24px; width: 100%;">
          Не вдалося завантажити дані: ${escapeHtml(err.message)}
        </div>
      </div>
      <div class="quick-view-footer">
        <div></div>
        <button type="button" class="btn secondary" id="quickViewFooterCloseBtn">Закрити</button>
      </div>
    `;
    modal.querySelector('#closeQuickViewBtn')?.addEventListener('click', closeQuickViewModal);
    modal.querySelector('#quickViewFooterCloseBtn')?.addEventListener('click', closeQuickViewModal);
  }
}

function renderAnimeQuickView(modal, anime, options = {}) {
  const posterUrl = resolvePosterUrl(anime);
  const seasonLabel = SEASON_TRANSLATIONS[anime.season?.toLowerCase()] || anime.season || '';
  const sourceLabel = SOURCE_TRANSLATIONS[anime.source?.toLowerCase()] || anime.source || '';
  const statusLabel = STATUS_TRANSLATIONS[anime.status?.toLowerCase()] || anime.status || '';

  const metaPills = [];
  if (anime.format) {
    metaPills.push(`<span class="quick-view-meta-pill" title="Формат"><i class="bi bi-film"></i> <span>${escapeHtml(anime.format)}</span></span>`);
  }
  const seasonYearText = (seasonLabel && anime.year && seasonLabel.includes(String(anime.year)))
    ? escapeHtml(seasonLabel)
    : `${escapeHtml(seasonLabel)} ${anime.year ? `<span class="mono-num">${escapeHtml(anime.year)}</span>` : ''}`.trim();

  if (seasonYearText) {
    const seasonKey = getSeasonKey(anime.season);
    const seasonIcon = getSeasonIcon(anime.season);
    metaPills.push(`<span class="quick-view-meta-pill season-badge ${seasonKey ? `season-${seasonKey}` : ''}" title="Сезон та рік">${seasonIcon} <span>${seasonYearText}</span></span>`);
  }
  if (anime.episodes) {
    metaPills.push(`<span class="quick-view-meta-pill" title="Серії"><i class="bi bi-list-ol"></i> <span><span class="mono-num">${escapeHtml(anime.episodes)}</span> еп.</span></span>`);
  }
  if (anime.duration) {
    metaPills.push(`<span class="quick-view-meta-pill" title="Тривалість"><i class="bi bi-clock-history"></i> <span><span class="mono-num">${anime.duration}</span> хв.</span></span>`);
  }
  if (sourceLabel) {
    metaPills.push(`<span class="quick-view-meta-pill" title="Першоджерело"><i class="bi bi-asterisk"></i> <span>${escapeHtml(sourceLabel)}</span></span>`);
  }
  if (statusLabel) {
    const { statusClass, icon: statusIcon } = getTitleStatusInfo(anime.status || statusLabel);
    metaPills.push(`<span class="quick-view-meta-pill title-status-badge ${statusClass}" title="Статус"><i class="bi ${statusIcon}"></i> <span>${escapeHtml(statusLabel)}</span></span>`);
  }

  // Genres
  const genresList = (anime.genre || '').split(',').map(g => g.trim()).filter(Boolean);
  const genresHtml = genresList.length
    ? `<div class="quick-view-genres">${genresList.map(g => `<span class="quick-view-genre-tag">${escapeHtml(g)}</span>`).join('')}</div>`
    : '';

  // Releases
  const releases = anime.releases || [];
  const releasesHtml = releases.length
    ? `
      <div class="quick-view-section">
        <h4 class="quick-view-section-title">
          <i class="bi bi-collection-play"></i>
          <span>Релізи цього тайтлу (<span class="mono-num">${releases.length}</span>)</span>
        </h4>
        <div class="quick-view-releases-list">
          ${releases.map(rel => {
            const relTeams = (rel.teams || []).map(t => escapeHtml(t.name)).join(', ') || 'Невідомо';
            const isPseudo = !!rel.is_pseudo_dropped;
            const statusClass = isPseudo ? 'red pseudo-dropped' : getReleaseStatusClass(rel.status);
            const statusLabel = isPseudo ? 'Закинуто' : (rel.status || 'Невідомо');
            const statusTitleAttr = isPseudo
              ? ` title="Команда неактивна більше року (фактичний статус: ${escapeAttr(rel.status || 'В процесі')})"`
              : '';
            const epText = rel.episodes
              ? `<span class="mono-num">${escapeHtml(rel.episodes)}</span> еп.`
              : (rel.episodes_sub ? `<span class="mono-num">${escapeHtml(rel.episodes_sub)}</span> суб.` : '');
            return `
              <div class="quick-view-release-item">
                <div class="quick-view-release-info">
                  <span class="quick-view-release-title" title="${escapeHtml(rel.title)}">${escapeHtml(rel.title)}</span>
                  <div class="quick-view-release-meta">
                    <span class="status-badge ${statusClass}"${statusTitleAttr}>${isPseudo ? '<i class="bi bi-clock-history"></i> ' : ''}${escapeHtml(statusLabel)}</span>
                    <span><i class="bi bi-people"></i> ${relTeams}</span>
                    ${epText ? `<span><i class="bi bi-film"></i> ${epText}</span>` : ''}
                  </div>
                </div>
                <button type="button" class="btn small quick-view-switch-rel-btn" data-rel-id="${rel.id}" title="Переглянути реліз">
                  <i class="bi bi-eye"></i>
                </button>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `
    : '';

  modal.innerHTML = `
    <div class="quick-view-header">
      <div class="quick-view-title-box">
        <div class="quick-view-title-top">
          <span class="quick-view-cat-badge"><i class="bi bi-film"></i> Тайтл</span>
          ${anime.franchise ? `<span class="quick-view-meta-pill" title="Франшиза"><i class="bi bi-diagram-3"></i> ${escapeHtml(anime.franchise.name)}</span>` : ''}
        </div>
        <h2 class="quick-view-main-title">${escapeHtml(anime.title)}</h2>
        ${anime.romaji ? `<span class="quick-view-romaji">${escapeHtml(anime.romaji)}</span>` : ''}
      </div>
      <button type="button" class="quick-view-close-btn" id="closeQuickViewBtn" title="Закрити (Esc)">&times;</button>
    </div>

    <div class="quick-view-body">
      <div class="quick-view-poster-col">
        <div class="quick-view-poster-wrap">
          ${posterUrl 
            ? `<img src="${escapeHtml(posterUrl)}" class="quick-view-poster-img" alt="${escapeHtml(anime.title)}" onerror="this.onerror=null; this.src='${escapeHtml(NO_POSTER_URL)}';">`
            : `<div class="quick-view-poster-placeholder"><i class="bi bi-film"></i></div>`
          }
        </div>

        <div class="quick-view-scores-box">
          ${anime.score_mal ? `
            <div class="quick-view-score-item">
              <span class="quick-view-score-label"><i class="bi bi-star-fill" style="color: #5c87ff;"></i> MAL</span>
              <span class="quick-view-score-val mono-num">★ ${Number(anime.score_mal).toFixed(2)}</span>
            </div>
          ` : ''}
          ${anime.score_hikka ? `
            <div class="quick-view-score-item">
              <span class="quick-view-score-label"><i class="bi bi-star-fill" style="color: #e83bff;"></i> Hikka</span>
              <span class="quick-view-score-val mono-num">★ ${Number(anime.score_hikka).toFixed(2)}</span>
            </div>
          ` : ''}
        </div>
      </div>

      <div class="quick-view-info-col">
        ${metaPills.length ? `<div class="quick-view-meta-row">${metaPills.join('')}</div>` : ''}
        ${genresHtml}

        ${anime.description ? `
          <div class="quick-view-section">
            <h4 class="quick-view-section-title"><i class="bi bi-card-text"></i> Опис</h4>
            <div class="quick-view-description">${escapeHtml(anime.description)}</div>
          </div>
        ` : ''}

        ${releasesHtml}
      </div>
    </div>

    <div class="quick-view-footer">
      <div class="quick-view-footer-left">
        ${!isOfflineMode() ? `
          <button type="button" class="btn" id="quickViewEditBtn" title="Редагувати тайтл">
            <i class="bi bi-pencil"></i>
            <span>Редагувати</span>
          </button>
        ` : ''}
      </div>
      <div class="quick-view-footer-right">
        <a href="#/anime/${anime.id}" class="btn primary" id="quickViewFullBtn">
          <span>Повна сторінка</span>
          <i class="bi bi-arrow-right"></i>
        </a>
        <button type="button" class="btn secondary" id="quickViewFooterCloseBtn">Закрити</button>
      </div>
    </div>
  `;

  // Attach event handlers
  modal.querySelector('#closeQuickViewBtn')?.addEventListener('click', closeQuickViewModal);
  modal.querySelector('#quickViewFooterCloseBtn')?.addEventListener('click', closeQuickViewModal);

  modal.querySelector('#quickViewFullBtn')?.addEventListener('click', () => {
    closeQuickViewModal();
  });

  modal.querySelector('#quickViewEditBtn')?.addEventListener('click', () => {
    closeQuickViewModal();
    openAnimeEditModal(anime, () => {
      if (typeof options.onSaved === 'function') {
        options.onSaved();
      } else {
        refreshCurrentView();
      }
    });
  });

  // Switch to release quick view
  modal.querySelectorAll('.quick-view-switch-rel-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const relId = btn.getAttribute('data-rel-id');
      if (relId) openQuickViewModal('release', relId, options);
    });
  });
}

function renderReleaseQuickView(modal, release, options = {}) {
  const anime = release.anime_title || null;
  const posterUrl = resolveReleasePosterUrl(release);
  const isPseudo = !!release.is_pseudo_dropped;
  const statusClass = getReleaseStatusClass(release.status, isPseudo);
  const statusLabel = isPseudo ? 'Закинуто' : (release.status || 'Невідомо');
  const statusTitle = isPseudo
    ? `Команда неактивна більше року (фактичний статус: ${escapeAttr(release.status || 'В процесі')})`
    : 'Статус релізу';

  // Meta Badges
  const metaPills = [];
  metaPills.push(`
    <span class="quick-view-meta-pill ${statusClass}" title="${statusTitle}">
      ${getReleaseStatusIcon(release.status, isPseudo)}
      <span>${escapeHtml(statusLabel)}</span>
    </span>
  `);

  if (release.episodes) {
    metaPills.push(`
      <span class="quick-view-meta-pill" title="Озвучених серій">
        <i class="bi bi-mic"></i>
        <span>Озвучка: <span class="mono-num">${escapeHtml(release.episodes)}</span> еп.</span>
      </span>
    `);
  }

  if (release.episodes_sub) {
    metaPills.push(`
      <span class="quick-view-meta-pill" title="Субтитрованих серій">
        <i class="bi bi-badge-cc"></i>
        <span>Субтитри: <span class="mono-num">${escapeHtml(release.episodes_sub)}</span> еп.</span>
      </span>
    `);
  }

  const dubBadge = getDubInfoBadge(release.dub_info);
  if (dubBadge) metaPills.push(dubBadge);

  const subBadge = getSubInfoBadge(release.sub_info);
  if (subBadge) metaPills.push(subBadge);

  // Teams
  const teams = release.teams || [];
  const teamsHtml = teams.length
    ? `
      <div class="quick-view-section">
        <h4 class="quick-view-section-title"><i class="bi bi-people"></i> Команди озвучення</h4>
        <div class="quick-view-teams-wrap">
          ${teams.map(t => `
            <a href="#/team/${t.id}" class="quick-view-team-chip" title="${escapeHtml(t.name)}">
              ${t.logo ? `<img src="${escapeHtml(t.logo)}" class="quick-view-team-logo" alt="${escapeHtml(t.name)}">` : '<i class="bi bi-people"></i>'}
              <span>${escapeHtml(t.name)}</span>
              ${t.is_collab ? '<span class="status-badge yellow" style="font-size: 10px; padding: 1px 4px;">Колаб</span>' : ''}
            </a>
          `).join('')}
        </div>
      </div>
    `
    : '';

  // People / Roles
  const people = release.people || [];
  const peopleHtml = people.length
    ? `
      <div class="quick-view-section">
        <h4 class="quick-view-section-title"><i class="bi bi-person-badge"></i> Учасники релізу (<span class="mono-num">${people.length}</span>)</h4>
        <div class="quick-view-people-grid">
          ${people.slice(0, 10).map(p => `
            <a href="#/person/${p.id}" class="quick-view-person-badge" style="text-decoration: none;" title="${escapeHtml(p.role)}: ${escapeHtml(p.name)}${p.extra_info ? ` (${escapeHtml(p.extra_info)})` : ''}">
              <strong>${escapeHtml(p.name)}</strong>
              ${p.extra_info ? `<span class="quick-view-person-extra mono-num">(${escapeHtml(p.extra_info)})</span>` : ''}
              <span>(${escapeHtml(p.role)})</span>
            </a>
          `).join('')}
          ${people.length > 10 ? `<span class="quick-view-person-badge">+ще <span class="mono-num">${people.length - 10}</span></span>` : ''}
        </div>
      </div>
    `
    : '';

  // Dates
  const dates = [];
  if (release.start_date) {
    dates.push(`<span class="quick-view-date-item"><i class="bi bi-calendar-event"></i> Початок: <span class="mono-num">${formatReadableDate(release.start_date)}</span></span>`);
  }
  if (release.end_date) {
    dates.push(`<span class="quick-view-date-item"><i class="bi bi-calendar-check"></i> Завершення: <span class="mono-num">${formatReadableDate(release.end_date)}</span></span>`);
  }
  if (release.dropped_date) {
    dates.push(`<span class="quick-view-date-item" style="color: #ff6b6b;"><i class="bi bi-x-circle"></i> Закинуто: ${formatDroppedDate(release.dropped_date)}</span>`);
  }

  // Where to watch & torrents
  const watchIconsHtml = renderWatchSourceIcons(release);

  modal.innerHTML = `
    <div class="quick-view-header">
      <div class="quick-view-title-box">
        <div class="quick-view-title-top">
          <span class="quick-view-cat-badge"><i class="bi bi-collection-play"></i> Реліз</span>
          ${anime ? `
            <a href="#/anime/${anime.id}" class="quick-view-anime-link" title="Перейти до тайтлу">
              <i class="bi bi-film"></i>
              <span>${escapeHtml(anime.title)}</span>
            </a>
          ` : ''}
        </div>
        <h2 class="quick-view-main-title">${escapeHtml(release.title)}</h2>
        ${anime?.romaji ? `<span class="quick-view-romaji">${escapeHtml(anime.romaji)}</span>` : ''}
      </div>
      <button type="button" class="quick-view-close-btn" id="closeQuickViewBtn" title="Закрити (Esc)">&times;</button>
    </div>

    <div class="quick-view-body">
      <div class="quick-view-poster-col">
        <div class="quick-view-poster-wrap">
          ${posterUrl 
            ? `<img src="${escapeHtml(posterUrl)}" class="quick-view-poster-img" alt="${escapeHtml(release.title)}" onerror="this.onerror=null; this.src='${escapeHtml(NO_POSTER_URL)}';">`
            : `<div class="quick-view-poster-placeholder"><i class="bi bi-collection-play"></i></div>`
          }
        </div>
      </div>

      <div class="quick-view-info-col">
        <div class="quick-view-meta-row">${metaPills.join('')}</div>

        ${dates.length ? `<div class="quick-view-dates-row">${dates.join('')}</div>` : ''}

        ${teamsHtml}
        ${peopleHtml}

        ${watchIconsHtml ? `
          <div class="quick-view-section">
            <h4 class="quick-view-section-title"><i class="bi bi-play-circle"></i> Де дивитись онлайн та завантажити</h4>
            <div class="quick-view-sources-grid">
              ${watchIconsHtml}
            </div>
          </div>
        ` : ''}
      </div>
    </div>

    <div class="quick-view-footer">
      <div class="quick-view-footer-left">
        ${!isOfflineMode() ? `
          <button type="button" class="btn" id="quickViewEditBtn" title="Редагувати реліз">
            <i class="bi bi-pencil"></i>
            <span>Редагувати</span>
          </button>
        ` : ''}
      </div>
      <div class="quick-view-footer-right">
        <a href="#/release/${release.id}" class="btn primary" id="quickViewFullBtn">
          <span>Повна сторінка</span>
          <i class="bi bi-arrow-right"></i>
        </a>
        <button type="button" class="btn secondary" id="quickViewFooterCloseBtn">Закрити</button>
      </div>
    </div>
  `;

  // Attach event handlers
  modal.querySelector('#closeQuickViewBtn')?.addEventListener('click', closeQuickViewModal);
  modal.querySelector('#quickViewFooterCloseBtn')?.addEventListener('click', closeQuickViewModal);

  modal.querySelector('#quickViewFullBtn')?.addEventListener('click', () => {
    closeQuickViewModal();
  });

  // If clicking on any link inside the modal (e.g. to team or person or anime), close modal
  modal.querySelectorAll('a[href]').forEach(link => {
    link.addEventListener('click', (e) => {
      if (!link.target && !e.defaultPrevented) {
        closeQuickViewModal();
      }
    });
  });

  modal.querySelector('#quickViewEditBtn')?.addEventListener('click', () => {
    closeQuickViewModal();
    openReleaseEditModal(release, () => {
      if (typeof options.onSaved === 'function') {
        options.onSaved();
      } else {
        refreshCurrentView();
      }
    });
  });
}

/**
 * Global delegated click handler for card quick actions
 */
let isQuickActionsInitialized = false;

export function initQuickActions() {
  if (isQuickActionsInitialized) return;
  isQuickActionsInitialized = true;

  const handleActionClick = (e) => {
    const btn = e.target.closest('.card-action-btn');
    if (!btn) return;

    e.preventDefault();
    e.stopPropagation();
    if (e.stopImmediatePropagation) {
      e.stopImmediatePropagation();
    }

    const action = btn.dataset.action;
    const type = btn.dataset.type; // 'anime' | 'release'
    const id = btn.dataset.id;
    if (!type || !id) return;

    if (action === 'quick-view') {
      openQuickViewModal(type, id);
    } else if (action === 'quick-increment' && type === 'release') {
      if (isOfflineMode()) return;
      quickIncrementReleaseEpisode(Number(id), {
        buttonEl: btn,
        onUpdated: () => refreshCurrentView(),
      });
    } else if (action === 'quick-edit') {
      openQuickEdit(type, id);
    } else if (action === 'bookmark') {
      const card = btn.closest('.ui-card, .card-list-row');
      const cardTitle = card?.querySelector('.card-title, .card-list-title')?.textContent?.trim() || `#${id}`;
      const cardSubtitle = card?.querySelector('.card-subtitle, .card-list-subtitle')?.textContent?.trim() || '';
      const imgEl = card?.querySelector('.card-poster, .card-list-thumb img');
      const cardPoster = imgEl?.dataset?.src || (imgEl?.src && !imgEl.src.startsWith('data:') ? imgEl.getAttribute('src') : '') || '';
      const { active } = toggleBookmark({
        type,
        id: Number(id),
        title: cardTitle,
        subtitle: cardSubtitle,
        poster: cardPoster,
      });
      document.querySelectorAll(`.card-action-btn[data-action="bookmark"][data-type="${type}"][data-id="${id}"]`).forEach((b) => {
        b.classList.toggle('is-bookmarked', active);
        b.setAttribute('aria-pressed', String(active));
        b.title = active ? 'Видалити із закладок' : 'Додати в закладки';
        const icon = b.querySelector('i');
        if (icon) icon.className = `bi ${active ? 'bi-bookmark-fill' : 'bi-bookmark'}`;
      });
      showToast(active ? 'Додано в закладки' : 'Видалено із закладок', active ? 'success' : 'info', { url: '#/bookmarks', text: 'Закладки' }, 2800);
    }
  };

  // Intercept capture phase
  document.addEventListener('click', handleActionClick, true);
}

// Auto-initialize on module load
initQuickActions();
