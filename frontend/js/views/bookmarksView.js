/**
 * Personal Bookmarks View (#/bookmarks)
 * Manages locally saved anime, releases, teams, and people with JSON export/import.
 */

import {
  BOOKMARK_STATUSES,
  getBookmarks,
  updateBookmarkStatus,
  removeBookmark,
  clearBookmarks,
  exportBookmarksJson,
  importBookmarksJson,
} from '../helpers/bookmarksStore.js';
import { escapeHtml } from '../helpers/html.js';
import { escapeAttr } from '../helpers/formUtils.js';
import { resolvePosterUrl } from '../views/detailsUtils.js';
import { showToast } from '../helpers/toast.js';

const TYPE_META = {
  all: { label: 'Усі', icon: 'bi-bookmarks-fill' },
  anime: { label: 'Аніме', icon: 'bi-card-heading' },
  release: { label: 'Релізи', icon: 'bi-collection-play' },
  team: { label: 'Команди', icon: 'bi-people-fill' },
  person: { label: 'Люди', icon: 'bi-person-fill' },
};

const FILTER_STATE = {
  type: 'all',
  status: 'all',
  search: '',
};

export async function renderBookmarksView(params, query) {
  const app = document.getElementById('app');
  if (!app) return;

  if (query?.type && TYPE_META[query.type]) {
    FILTER_STATE.type = query.type;
  }

  function renderContent() {
    const allItems = getBookmarks();
    const filtered = getBookmarks({
      type: FILTER_STATE.type,
      status: FILTER_STATE.status,
      search: FILTER_STATE.search,
    });

    const typeCounts = { all: allItems.length, anime: 0, release: 0, team: 0, person: 0 };
    allItems.forEach((item) => {
      if (typeCounts[item.type] !== undefined) {
        typeCounts[item.type] += 1;
      }
    });

    app.innerHTML = `
      <div class="view-header">
        <div>
          <h1 class="view-title">Мої закладки</h1>
          <p class="view-subtitle">Особисті списки перегляду та обране. Зберігаються локально у браузері.</p>
        </div>
        <div class="bookmarks-header-actions">
          <button type="button" id="exportBookmarksBtn" class="ui-btn" ${allItems.length === 0 ? 'disabled' : ''}>
            <i class="bi bi-download"></i>
            <span>Експорт JSON</span>
          </button>
          <button type="button" id="importBookmarksBtn" class="ui-btn">
            <i class="bi bi-upload"></i>
            <span>Імпорт JSON</span>
          </button>
          <input type="file" id="importBookmarksFile" accept="application/json,.json" hidden>
          ${allItems.length > 0 ? `
            <button type="button" id="clearBookmarksBtn" class="ui-btn danger">
              <i class="bi bi-trash"></i>
              <span>Очистити</span>
            </button>
          ` : ''}
        </div>
      </div>

      <div class="catalog-toolbar">
        <div class="toolbar-group toolbar-group-search">
          <div class="catalog-count-badge" title="Закладок у поточному фільтрі">
            <span class="counter-label">ЗБЕРЕЖЕНО</span>
            <span class="counter-num mono-num">${filtered.length}</span>
          </div>
          <div class="search-field-wrapper">
            <i class="bi bi-search search-field-icon"></i>
            <input type="text" id="bookmarksSearchInput" class="search-field-input" placeholder="Фільтр за назвою..." value="${escapeAttr(FILTER_STATE.search)}">
            <button type="button" id="clearBookmarksSearchBtn" class="search-field-clear" title="Очистити" style="display: ${FILTER_STATE.search ? 'flex' : 'none'};"><i class="bi bi-x-lg"></i></button>
          </div>
        </div>

        <div class="toolbar-group toolbar-group-filters">
          <select id="bookmarksStatusFilter" class="bookmarks-detail-status-select" aria-label="Фільтр за статусом">
            <option value="all" ${FILTER_STATE.status === 'all' ? 'selected' : ''}>Усі статуси</option>
            ${Object.values(BOOKMARK_STATUSES).map((st) => `
              <option value="${st.key}" ${FILTER_STATE.status === st.key ? 'selected' : ''}>${escapeHtml(st.label)}</option>
            `).join('')}
          </select>
        </div>
      </div>

      <div class="bookmarks-tabs-row">
        <div class="bookmarks-type-tabs" role="tablist" aria-label="Тип закладок">
          ${Object.entries(TYPE_META).map(([key, meta]) => `
            <button type="button" class="bookmarks-tab-btn ${FILTER_STATE.type === key ? 'is-active' : ''}" data-bookmark-type="${key}" role="tab" aria-selected="${FILTER_STATE.type === key}">
              <i class="bi ${meta.icon}"></i>
              <span>${escapeHtml(meta.label)}</span>
              <span class="bookmarks-tab-count mono-num">(${typeCounts[key]})</span>
            </button>
          `).join('')}
        </div>
      </div>

      ${filtered.length > 0 ? `
        <div class="bookmarks-grid" id="bookmarksGrid">
          ${filtered.map((item) => {
            const typeInfo = TYPE_META[item.type] || TYPE_META.anime;
            const statusInfo = BOOKMARK_STATUSES[item.status] || BOOKMARK_STATUSES.favorite;
            const imgUrl = item.poster ? resolvePosterUrl(item.poster, '') : '';
            const isSquare = item.type === 'team' || item.type === 'person';
            const supportsLists = item.type === 'anime' || item.type === 'release';

            return `
              <div class="bookmark-card" data-b-type="${escapeAttr(item.type)}" data-b-id="${item.id}">
                <a href="${escapeAttr(item.url)}" class="bookmark-poster-link ${isSquare ? 'bookmark-poster-link--square' : ''}">
                  ${imgUrl
                    ? `<img src="${escapeAttr(imgUrl)}" alt="${escapeAttr(item.title)}" loading="lazy">`
                    : `<i class="bi ${typeInfo.icon}"></i>`
                  }
                </a>
                <div class="bookmark-card-body">
                  <div class="bookmark-card-top">
                    <div class="bookmark-card-badges">
                      <span class="bookmark-type-pill"><i class="bi ${typeInfo.icon}"></i> ${escapeHtml(typeInfo.label)}</span>
                    </div>
                    <a href="${escapeAttr(item.url)}" class="bookmark-title-link" title="${escapeAttr(item.title)}">${escapeHtml(item.title)}</a>
                    ${item.subtitle ? `<span class="bookmark-subtitle">${escapeHtml(item.subtitle)}</span>` : ''}
                  </div>
                  <div class="bookmark-card-controls">
                    ${supportsLists ? `
                      <select class="bookmarks-detail-status-select js-bookmark-status-select" aria-label="Статус перегляду">
                        ${Object.values(BOOKMARK_STATUSES).map((st) => `
                          <option value="${st.key}" ${item.status === st.key ? 'selected' : ''}>${escapeHtml(st.label)}</option>
                        `).join('')}
                      </select>
                    ` : `
                      <span class="bookmark-type-pill"><i class="bi ${statusInfo.icon}"></i> ${escapeHtml(statusInfo.label)}</span>
                    `}
                    <button type="button" class="bookmark-remove-btn js-bookmark-remove" title="Видалити із закладок" aria-label="Видалити із закладок">
                      <i class="bi bi-trash"></i>
                    </button>
                  </div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      ` : `
        <div class="bookmarks-empty-box">
          <div class="bookmarks-empty-icon"><i class="bi bi-bookmarks"></i></div>
          <h3 class="bookmarks-empty-title">${allItems.length === 0 ? 'Список закладок порожній' : 'Нічого не знайдено'}</h3>
          <p class="bookmarks-empty-desc">
            ${allItems.length === 0
              ? 'Додавайте тайтли, релізи, команди або людей через іконку закладки на картках чи сторінках.'
              : 'Спробуйте змінити фільтр типу, статусу або пошуковий запит.'}
          </p>
          ${allItems.length === 0 ? `<a href="#/animes" class="ui-btn primary"><i class="bi bi-grid-fill"></i> До каталоґу аніме</a>` : ''}
        </div>
      `}
    `;

    bindEvents();
  }

  function bindEvents() {
    app.querySelectorAll('.bookmarks-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        FILTER_STATE.type = btn.dataset.bookmarkType || 'all';
        renderContent();
      });
    });

    const searchInput = document.getElementById('bookmarksSearchInput');
    const clearSearchBtn = document.getElementById('clearBookmarksSearchBtn');
    if (searchInput) {
      searchInput.addEventListener('input', () => {
        FILTER_STATE.search = searchInput.value;
        const caret = searchInput.selectionStart;
        renderContent();
        const nextInput = document.getElementById('bookmarksSearchInput');
        if (nextInput) {
          nextInput.focus();
          if (typeof caret === 'number') {
            nextInput.setSelectionRange(caret, caret);
          }
        }
      });
    }
    if (clearSearchBtn) {
      clearSearchBtn.addEventListener('click', () => {
        FILTER_STATE.search = '';
        renderContent();
      });
    }

    const statusSelect = document.getElementById('bookmarksStatusFilter');
    if (statusSelect) {
      statusSelect.addEventListener('change', () => {
        FILTER_STATE.status = statusSelect.value || 'all';
        renderContent();
      });
    }

    const grid = document.getElementById('bookmarksGrid');
    if (grid) {
      grid.addEventListener('change', (e) => {
        const sel = e.target.closest('.js-bookmark-status-select');
        if (!sel) return;
        const card = sel.closest('.bookmark-card');
        if (!card) return;
        updateBookmarkStatus(card.dataset.bType, Number(card.dataset.bId), sel.value);
        showToast('Статус закладки оновлено', 'success', null, 2500);
        renderContent();
      });

      grid.addEventListener('click', (e) => {
        const rmBtn = e.target.closest('.js-bookmark-remove');
        if (!rmBtn) return;
        const card = rmBtn.closest('.bookmark-card');
        if (!card) return;
        removeBookmark(card.dataset.bType, Number(card.dataset.bId));
        showToast('Видалено із закладок', 'info', null, 2500);
        renderContent();
      });
    }

    document.getElementById('exportBookmarksBtn')?.addEventListener('click', () => {
      const jsonStr = exportBookmarksJson();
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const today = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `voc-all-bookmarks-${today}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Закладки експортовано у JSON', 'success');
    });

    const fileInput = document.getElementById('importBookmarksFile');
    document.getElementById('importBookmarksBtn')?.addEventListener('click', () => {
      fileInput?.click();
    });
    fileInput?.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const res = importBookmarksJson(text, 'merge');
        showToast(`Імпорт завершено: +${res.added} нових, оновлено ${res.updated} (всього ${res.total})`, 'success');
        renderContent();
      } catch (err) {
        showToast(`Помилка імпорту: ${err.message}`, 'error');
      } finally {
        fileInput.value = '';
      }
    });

    const clearBtn = document.getElementById('clearBookmarksBtn');
    clearBtn?.addEventListener('click', () => {
      if (clearBtn.dataset.confirming === '1') {
        clearBookmarks();
        showToast('Усі закладки очищено', 'info');
        renderContent();
        return;
      }
      clearBtn.dataset.confirming = '1';
      clearBtn.innerHTML = '<i class="bi bi-exclamation-triangle"></i><span>Точно очистити?</span>';
      setTimeout(() => {
        if (clearBtn.isConnected) {
          delete clearBtn.dataset.confirming;
          clearBtn.innerHTML = '<i class="bi bi-trash"></i><span>Очистити</span>';
        }
      }, 3000);
    });
  }

  renderContent();
}
