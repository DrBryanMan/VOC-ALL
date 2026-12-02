/**
 * Link Release Modal Component
 * Allows linking existing anime releases to a title.
 */

import { Api } from '../api.js';
import { isAdminAuthenticated, promptAdminLogin } from './adminAuth.js';
import { showToast, escapeAttr, escapeHtml } from './animeForm.js';
import { getReleaseStatusIcon, getReleaseStatusClass } from '../views/detailsUtils.js';

let activeLinkModal = null;

export async function openLinkReleaseModal(anime, onLinked) {
  if (!isAdminAuthenticated()) {
    const authed = await promptAdminLogin();
    if (!authed) return;
  }

  // Remove existing modal if any
  if (activeLinkModal) {
    try { activeLinkModal.close(); } catch { /* ignore */ }
    activeLinkModal.remove();
    activeLinkModal = null;
  }

  const modal = document.createElement('dialog');
  modal.id = 'linkReleaseModal';
  modal.className = 'ui-dialog link-release-modal';

  const alreadyLinkedIds = new Set((anime.releases || []).map(r => Number(r.id)));

  modal.innerHTML = `
    <div class="link-release-container">
      <div class="link-release-header">
        <div class="link-release-title-row">
          <div class="link-release-icon"><i class="bi bi-link-45deg"></i></div>
          <div>
            <h2 class="link-release-title">Прив'язка існуючого релізу</h2>
            <div class="link-release-subtitle">
              Тайтл: <strong>${escapeHtml(anime.title)}</strong> ${anime.year ? `(${escapeHtml(anime.year)})` : ''}
            </div>
          </div>
        </div>
        <button type="button" class="ui-btn icon-only link-release-close-btn" id="closeLinkReleaseModalBtn" title="Закрити (Esc)">
          <i class="bi bi-x-lg"></i>
        </button>
      </div>

      <div class="link-release-search-bar">
        <div class="link-release-search-input-wrap">
          <i class="bi bi-search link-release-search-icon"></i>
          <input type="text" id="linkReleaseSearchInput" class="ui-input link-release-input" placeholder="Пошук релізу за назвою, озвучкою або командою..." autocomplete="off" autofocus>
          <button type="button" id="linkReleaseClearSearch" class="link-release-clear-btn" style="display:none;" title="Очистити">
            <i class="bi bi-x-circle-fill"></i>
          </button>
        </div>
      </div>

      <div class="link-release-content" id="linkReleaseResults">
        <div class="link-release-loading"><div class="ui-spinner"></div> Завантаження релізів...</div>
      </div>
    </div>
  `;

  document.body.appendChild(modal);
  activeLinkModal = modal;

  if (typeof modal.showModal === 'function') {
    modal.showModal();
  } else {
    modal.setAttribute('open', '');
  }

  const closeBtn = modal.querySelector('#closeLinkReleaseModalBtn');
  closeBtn.addEventListener('click', () => {
    modal.close();
    modal.remove();
    activeLinkModal = null;
  });

  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      modal.close();
      modal.remove();
      activeLinkModal = null;
    }
  });

  const searchInput = modal.querySelector('#linkReleaseSearchInput');
  const clearBtn = modal.querySelector('#linkReleaseClearSearch');
  const resultsContainer = modal.querySelector('#linkReleaseResults');

  let debounceTimer = null;

  async function performSearch(query = '') {
    resultsContainer.innerHTML = '<div class="link-release-loading"><div class="ui-spinner"></div> Пошук...</div>';

    try {
      const trimmed = query.trim();
      const params = { limit: 20 };
      if (trimmed) {
        params.search = trimmed;
      } else {
        params.sort_by = 'updated_desc';
      }

      const res = await Api.getReleasesList(params);
      const items = res?.items || [];

      if (items.length === 0) {
        resultsContainer.innerHTML = `
          <div class="link-release-empty">
            <i class="bi bi-search"></i>
            <p>Релізів за запитом <strong>${escapeHtml(trimmed)}</strong> не знайдено.</p>
          </div>
        `;
        return;
      }

      resultsContainer.innerHTML = items.map(rel => {
        const isLinked = alreadyLinkedIds.has(Number(rel.id));
        const statusClass = getReleaseStatusClass(rel.status);
        const statusIcon = getReleaseStatusIcon(rel.status);
        const posterUrl = rel.poster
          ? (rel.poster.startsWith('http') || rel.poster.startsWith('/') ? rel.poster : `/images/${rel.poster}`)
          : (rel.anime_title?.poster ? (rel.anime_title.poster.startsWith('http') || rel.anime_title.poster.startsWith('/') ? rel.anime_title.poster : `/images/${rel.anime_title.poster}`) : '');

        const teamsStr = (rel.teams || []).map(t => escapeHtml(t.name)).join(', ') || 'Невідомо';
        const epStr = rel.episodes ? `${escapeHtml(rel.episodes)} сер.` : (rel.episodes_sub ? `${escapeHtml(rel.episodes_sub)} суб.` : '');

        return `
          <div class="link-release-row ${isLinked ? 'is-linked' : ''}" data-release-id="${rel.id}">
            <div class="link-release-row-poster">
              ${posterUrl
                ? `<img src="${escapeHtml(posterUrl)}" alt="${escapeAttr(rel.title)}" loading="lazy">`
                : `<div class="link-release-no-poster"><i class="bi bi-collection-play"></i></div>`
              }
            </div>
            <div class="link-release-row-info">
              <div class="link-release-row-title-bar">
                <span class="link-release-row-title" title="${escapeAttr(rel.title)}">${escapeHtml(rel.title)}</span>
                <span class="release-meta-badge small ${statusClass}">
                  ${statusIcon}
                  <span>${escapeHtml(rel.status || 'Невідомо')}</span>
                </span>
              </div>
              <div class="link-release-row-meta">
                <span class="link-release-row-teams"><i class="bi bi-people"></i> ${teamsStr}</span>
                ${epStr ? `<span class="link-release-row-ep"><i class="bi bi-film"></i> <span class="mono-num">${epStr}</span></span>` : ''}
                ${rel.anime_title ? `<span class="link-release-row-parent" title="Основний тайтл: ${escapeAttr(rel.anime_title.title)}"><i class="bi bi-film"></i> ${escapeHtml(rel.anime_title.title)}</span>` : ''}
              </div>
            </div>
            <div class="link-release-row-action">
              ${isLinked
                ? `<span class="link-release-status-badge linked"><i class="bi bi-check2-circle"></i> Прив'язано</span>`
                : `<button type="button" class="ui-btn small primary link-release-btn" data-id="${rel.id}" title="Прив'язати цей реліз до ${escapeAttr(anime.title)}">
                     <i class="bi bi-link-45deg"></i>
                     <span>Прив'язати</span>
                   </button>`
              }
            </div>
          </div>
        `;
      }).join('');

      // Attach button click listeners
      resultsContainer.querySelectorAll('.link-release-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const relId = parseInt(btn.dataset.id, 10);
          btn.disabled = true;
          btn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> <span>...</span>';

          try {
            await Api.adminLinkReleaseToAnime(anime.id, relId);
            alreadyLinkedIds.add(relId);
            showToast('Реліз успішно прив\'язано до тайтлу!', 'success');

            // Update UI to linked state
            const actionContainer = btn.closest('.link-release-row-action');
            if (actionContainer) {
              actionContainer.innerHTML = '<span class="link-release-status-badge linked"><i class="bi bi-check2-circle"></i> Прив\'язано</span>';
            }
            const row = btn.closest('.link-release-row');
            if (row) {
              row.classList.add('is-linked');
            }

            if (typeof onLinked === 'function') {
              onLinked();
            }
          } catch (err) {
            btn.disabled = false;
            btn.innerHTML = '<i class="bi bi-link-45deg"></i> <span>Прив\'язати</span>';
            showToast(`Помилка прив'язки: ${err.message}`, 'error');
          }
        });
      });

    } catch (err) {
      resultsContainer.innerHTML = `
        <div class="link-release-error">
          <i class="bi bi-exclamation-triangle"></i>
          <p>Помилка завантаження: ${escapeHtml(err.message)}</p>
        </div>
      `;
    }
  }

  // Initial load
  performSearch('');

  searchInput.addEventListener('input', () => {
    const val = searchInput.value;
    clearBtn.style.display = val ? 'inline-flex' : 'none';

    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      performSearch(val);
    }, 280);
  });

  clearBtn.addEventListener('click', () => {
    searchInput.value = '';
    clearBtn.style.display = 'none';
    searchInput.focus();
    performSearch('');
  });
}
