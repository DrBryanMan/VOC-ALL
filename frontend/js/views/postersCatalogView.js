/**
 * Public Posters Catalog View
 * Handles search, category/subcategory filtering, sorting with direction toggle,
 * responsive grid/table views, full-resolution preview, and integrated admin management if logged in.
 */

import { Api } from '../api.js';
import { isAdminAuthenticated } from '../components/adminAuth.js';
import { renderPagination } from '../components/pagination.js';
import { createCustomSelect } from '../components/select.js';
import {
  openPosterPreviewModal,
  openPosterEditModal,
  openPosterUploadModal,
  openTitlePostersModal,
} from '../components/posterModals.js';
import { openPosterActionsMenu } from '../components/posterActionsMenu.js';
import {
  initCardImagesReveal,
  BLANK_PIXEL,
  normalizeImagePath,
} from '../components/cards/cardUtils.js';
import { withBase } from '../helpers/basePath.js';

const NO_POSTER_URL = withBase('images/no-poster.svg');

import { escapeHtml } from '../helpers/html.js';

const STORAGE_PREFIX = 'posters_meta_';
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

function getStorageCached(key) {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && Date.now() - parsed.timestamp < CACHE_TTL_MS && parsed.data) {
      return parsed.data;
    }
  } catch (e) {
    // Ignore storage parse errors
  }
  return null;
}

function setStorageCached(key, data) {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify({
      data,
      timestamp: Date.now()
    }));
  } catch (e) {
    // Ignore storage quota errors
  }
}

function clearStorageCache() {
  ['authors', 'teams', 'categories', 'folders'].forEach(k => {
    try {
      localStorage.removeItem(`${STORAGE_PREFIX}${k}`);
    } catch (e) {}
  });
}

let cachedCategories = getStorageCached('categories');
let cachedFoldersTree = getStorageCached('folders');
let cachedAuthors = getStorageCached('authors');
let cachedTeams = getStorageCached('teams');
let isSearchActive = false;
let searchDebounceTimer = null;

export async function renderPostersCatalogView(params, query = {}, context = {}) {
  const app = document.getElementById('app');
  if (!app) return;

  const isAdmin = isAdminAuthenticated();

  const currentMode = query.mode === 'titles' ? 'titles' : 'posters';
  const isTitlesMode = currentMode === 'titles';

  // Parse query parameters
  const page = parseInt(query.page || 1, 10);
  const limit = 24;
  const searchVal = query.search || '';
  const categoryVal = query.category || '';
  const subcategoryVal = query.subcategory || '';
  const authorVal = query.author || '';
  const teamVal = query.team || '';
  const releasesParam = query.releases;
  const releasesFilter = (releasesParam === '1' || releasesParam === 'only')
    ? 'only'
    : (releasesParam === '0' || releasesParam === 'without')
      ? 'without'
      : 'all';
  const titlesFilter = query.filter === 'without_posters' ? 'without_posters' : 'all';

  // Parse sort field and direction
  let sortField = 'id';
  let sortDirection = 'desc';

  if (isTitlesMode) {
    const sortParam = query.sort || 'title_asc';
    if (sortParam.includes('_')) {
      const parts = sortParam.split('_');
      sortDirection = parts.pop() === 'desc' ? 'desc' : 'asc';
      sortField = parts.join('_');
    } else {
      sortField = sortParam;
      sortDirection = 'asc';
    }
    if (sortField === 'newest') sortField = 'date';
    const validTitleSorts = ['title', 'posters', 'year', 'date'];
    if (!validTitleSorts.includes(sortField)) {
      sortField = 'title';
      sortDirection = 'asc';
    }
  } else {
    const sortParam = query.sort || 'id_desc';
    if (sortParam.includes('_')) {
      const parts = sortParam.split('_');
      sortDirection = parts.pop() === 'asc' ? 'asc' : 'desc';
      sortField = parts.join('_');
    } else if (sortParam === 'newest') {
      sortField = 'id';
      sortDirection = 'desc';
    } else if (sortParam === 'oldest') {
      sortField = 'id';
      sortDirection = 'asc';
    }

    if (sortField === 'name') sortField = 'filename';
    const validSortFields = ['id', 'filename', 'title'];
    if (!validSortFields.includes(sortField)) sortField = 'id';
  }

  let currentViewMode = localStorage.getItem('posters_catalog_view_mode') || 'grid';

  app.innerHTML = `
    <div class="posters-catalog-view">
      <div id="postersAlertArea"></div>

      <div class="posters-header">
        <div class="posters-title-group">
          <h1 class="posters-header-title">Каталоґ постерів</h1>
        </div>

        <div class="segmented-control posters-mode-toggle" role="group" aria-label="Режим каталогу">
          <button type="button" id="postersModeFilesBtn" class="segmented-btn ${!isTitlesMode ? 'active' : ''}" title="Режим окремих постерів (файли)">
            <i class="bi bi-images"></i>
            <span>Постери</span>
          </button>
          <button type="button" id="postersModeTitlesBtn" class="segmented-btn ${isTitlesMode ? 'active' : ''}" title="Режим тайтлів (як у UAPosters)">
            <i class="bi bi-collection-play"></i>
            <span>Тайтли</span>
          </button>
        </div>
      </div>

      <!-- Controls Toolbar (Single Row with flex-wrap) -->
      <div class="catalog-toolbar">
        <!-- First group: Results counter + Search -->
        <div class="toolbar-group toolbar-group-search">
          <div class="catalog-count-badge" id="postersCountBadge" title="${isTitlesMode ? 'Знайдено тайтлів' : 'Знайдено постерів'}">
            <span class="counter-label">ЗНАЙДЕНО</span>
            <span class="counter-num mono-num" id="postersTotalCount">—</span>
          </div>

          <div class="search-field-wrapper">
            <i class="bi bi-search search-field-icon"></i>
            <input type="text" id="catalogSearchInput" class="search-field-input" placeholder="${isTitlesMode ? 'Пошук за назвою, Romaji, автором постера...' : 'Пошук за тайтлом, Romaji, автором, назвою файлу...'}" value="${escapeHtml(searchVal)}">
            ${searchVal ? '<button type="button" id="clearSearchBtn" class="search-field-clear" title="Очистити"><i class="bi bi-x-lg"></i></button>' : ''}
          </div>
        </div>

        <!-- Second group: Filters, Sort + Direction, View Toggle, and Admin Actions -->
        <div class="toolbar-group toolbar-group-filters">
          ${isTitlesMode ? `
            <div class="segmented-control" id="titlesFilterSegmented" role="group" aria-label="Фільтр тайтлів">
              <button type="button" class="segmented-btn ${titlesFilter === 'all' ? 'active' : ''}" data-filter="all" title="Всі тайтли">
                <span>Всі</span>
              </button>
              <button type="button" class="segmented-btn ${titlesFilter === 'without_posters' ? 'active' : ''}" data-filter="without_posters" title="Тайтли без локалізованих постерів">
                <i class="bi bi-exclamation-circle"></i>
                <span>Без постерів</span>
              </button>
            </div>

            ${!isAdmin ? `
              <div id="authorFilterContainer"></div>
              <div id="teamFilterContainer"></div>
            ` : ''}

            <div class="segmented-control releases-filter-segmented" id="titlesReleasesSegmented" role="group" aria-label="Фільтр релізів">
              <button type="button" class="segmented-btn icon-only ${releasesFilter === 'only' ? 'active' : ''}" id="releaseOnlyToggleBtn" data-filter="only" title="Показувати тільки тайтли з постерами релізів" aria-label="Лише релізи">
                <i class="bi bi-disc"></i>
              </button>
              <button type="button" class="segmented-btn icon-only ${releasesFilter === 'without' ? 'active' : ''}" id="releaseWithoutToggleBtn" data-filter="without" title="Показувати тільки тайтли без постерів релізів" aria-label="Без релізів">
                <span class="icon-disc-slash"><i class="bi bi-disc"></i></span>
              </button>
            </div>

            <div class="sort-control-group">
              <div id="sortSelectContainer"></div>
              <button type="button" id="sortDirectionBtn" class="sort-direction-btn" title="${sortDirection === 'asc' ? 'За зростанням (натисніть для зміни)' : 'За спаданням (натисніть для зміни)'}">
                <i class="bi ${sortDirection === 'asc' ? 'bi-sort-up' : 'bi-sort-down'}"></i>
              </button>
            </div>

            ${isAdmin ? `
              <button type="button" id="postersUploadBtn" class="ui-btn primary" title="Завантажити новий постер">
                <i class="bi bi-cloud-arrow-up-fill"></i>
                <span>Завантажити</span>
              </button>
            ` : ''}
          ` : `
            ${isAdmin ? `
              <div id="categoryFilterContainer"></div>
              <div id="subcategoryFilterContainer"></div>
            ` : `
              <div id="authorFilterContainer"></div>
              <div id="teamFilterContainer"></div>
            `}

            <div class="segmented-control releases-filter-segmented" id="postersReleasesSegmented" role="group" aria-label="Фільтр релізів">
              <button type="button" class="segmented-btn icon-only ${releasesFilter === 'only' ? 'active' : ''}" id="releaseOnlyToggleBtn" data-filter="only" title="Показувати тільки постери, прив'язані до релізів" aria-label="Лише релізи">
                <i class="bi bi-disc"></i>
              </button>
              <button type="button" class="segmented-btn icon-only ${releasesFilter === 'without' ? 'active' : ''}" id="releaseWithoutToggleBtn" data-filter="without" title="Показувати тільки постери, не прив'язані до релізів" aria-label="Без релізів">
                <span class="icon-disc-slash"><i class="bi bi-disc"></i></span>
              </button>
            </div>

            <div class="sort-control-group">
              <div id="sortSelectContainer"></div>
              <button type="button" id="sortDirectionBtn" class="sort-direction-btn" title="${sortDirection === 'asc' ? 'За зростанням (натисніть для зміни)' : 'За спаданням (натисніть для зміни)'}">
                <i class="bi ${sortDirection === 'asc' ? 'bi-sort-up' : 'bi-sort-down'}"></i>
              </button>
            </div>

            <div class="segmented-control" role="group" aria-label="Вигляд каталогу">
              <button type="button" id="postersViewGridBtn" class="segmented-btn ${currentViewMode === 'grid' ? 'active' : ''}" title="Сітка">
                <i class="bi bi-grid-fill"></i>
              </button>
              <button type="button" id="postersViewTableBtn" class="segmented-btn ${currentViewMode === 'table' ? 'active' : ''}" title="Таблиця">
                <i class="bi bi-table"></i>
              </button>
            </div>

            ${isAdmin ? `
              <button type="button" id="postersRefreshBtn" class="ui-btn icon-only" title="Синхронізувати файли на диску та оновити список">
                <i class="bi bi-arrow-clockwise"></i>
              </button>
              <button type="button" id="postersUploadBtn" class="ui-btn primary" title="Завантажити новий постер">
                <i class="bi bi-cloud-arrow-up-fill"></i>
                <span>Завантажити</span>
              </button>
            ` : ''}
          `}
        </div>
      </div>

      <!-- Posters Content Container -->
      <div id="postersContentArea">
        <div class="ui-spinner spinner-center posters-spinner"></div>
      </div>

      <!-- Pagination Container -->
      <div id="postersPaginationContainer" class="pagination-wrap admin-pagination-wrapper"></div>
    </div>
  `;

  // Helper: update URL query
  function updateRoute(newParams) {
    const q = new URLSearchParams();
    Object.entries(newParams).forEach(([k, v]) => {
      if (v !== undefined && v !== null && String(v).trim() !== '') {
        q.set(k, String(v).trim());
      }
    });
    window.location.hash = `#/posters${q.toString() ? '?' + q.toString() : ''}`;
  }

  function showAlert(message, type = 'success', action = null) {
    const alertArea = document.getElementById('postersAlertArea');
    if (!alertArea) return;
    alertArea.innerHTML = `
      <div class="admin-alert ${type} posters-alert-item">
        <div class="posters-alert-content">
          <i class="bi ${type === 'success' ? 'bi-check-circle-fill' : 'bi-exclamation-triangle-fill'}"></i>
          <span>${escapeHtml(message)}</span>
        </div>
        ${action ? `
          <button type="button" class="ui-btn small posters-alert-action" id="alertActionBtn">
            <span>${escapeHtml(action.text)}</span>
          </button>
        ` : ''}
      </div>
    `;
    if (action && action.onClick) {
      alertArea.querySelector('#alertActionBtn')?.addEventListener('click', action.onClick);
    }
    setTimeout(() => {
      if (alertArea.innerHTML.includes(message)) {
        alertArea.innerHTML = '';
      }
    }, action ? 12000 : 6000);
  }

  // Load categories and folders tree (for admin) and authors/teams (for filters)
  try {
    const promises = [];
    if (isAdmin) {
      if (!cachedCategories) {
        promises.push(
          Api.getPosterCategories()
            .then(c => {
              cachedCategories = Array.isArray(c) ? c.filter(Boolean) : [];
              setStorageCached('categories', cachedCategories);
            })
            .catch(() => { cachedCategories = []; })
        );
      }
      if (!cachedFoldersTree) {
        promises.push(
          Api.getPosterFolders()
            .then(f => {
              cachedFoldersTree = f && typeof f === 'object' ? f : {};
              setStorageCached('folders', cachedFoldersTree);
            })
            .catch(() => { cachedFoldersTree = {}; })
        );
      }
    }
    if (!cachedAuthors) {
      promises.push(
        Api.getPosterAuthors()
          .then(a => {
            cachedAuthors = Array.isArray(a) ? a.filter(Boolean) : [];
            setStorageCached('authors', cachedAuthors);
          })
          .catch(() => { cachedAuthors = []; })
      );
    }
    if (!cachedTeams) {
      promises.push(
        Api.getPosterTeams()
          .then(t => {
            cachedTeams = Array.isArray(t) ? t.filter(Boolean) : [];
            setStorageCached('teams', cachedTeams);
          })
          .catch(() => { cachedTeams = []; })
      );
    }
    if (promises.length > 0) {
      await Promise.all(promises);
      if (cachedCategories && cachedFoldersTree) {
        Object.keys(cachedFoldersTree).forEach(c => {
          if (!cachedCategories.includes(c)) cachedCategories.push(c);
        });
        cachedCategories.sort((a, b) => a.localeCompare('uk', { sensitivity: 'base' }));
      }
    }
  } catch (e) {
    console.error('Failed to load poster filter datasets:', e);
  }

  // Initialize Custom Selects
  const categoryContainer = document.getElementById('categoryFilterContainer');
  if (categoryContainer && cachedCategories) {
    const categoryOptions = [
      { value: '', label: 'Всі категорії' },
      ...cachedCategories.map(c => ({ value: c, label: c }))
    ];

    createCustomSelect({
      container: categoryContainer,
      id: 'categorySelect',
      options: categoryOptions,
      value: categoryVal,
      placeholder: 'Всі категорії',
      onChange: (newCat) => {
        isSearchActive = false;
        updateRoute({ ...query, category: newCat, subcategory: '', page: 1 });
      }
    });
  }

  const subcategoryContainer = document.getElementById('subcategoryFilterContainer');
  if (subcategoryContainer && cachedFoldersTree) {
    let subOptions = [{ value: '', label: 'Всі підпапки' }];
    if (categoryVal) {
      const subs = cachedFoldersTree[categoryVal] || [];
      subs.forEach(s => subOptions.push({ value: s, label: s }));
    } else {
      // All subcategories
      const allSubs = new Set();
      Object.values(cachedFoldersTree).forEach(list => {
        if (Array.isArray(list)) list.forEach(s => allSubs.add(s));
      });
      [...allSubs].sort((a, b) => a.localeCompare('uk', { sensitivity: 'base' })).forEach(s => {
        subOptions.push({ value: s, label: s });
      });
    }

    createCustomSelect({
      container: subcategoryContainer,
      id: 'subcategorySelect',
      options: subOptions,
      value: subcategoryVal,
      placeholder: 'Всі підпапки',
      onChange: (newSub) => {
        isSearchActive = false;
        updateRoute({ ...query, subcategory: newSub, page: 1 });
      }
    });
  }

  const authorContainer = document.getElementById('authorFilterContainer');
  if (authorContainer && cachedAuthors) {
    const authorOptions = [
      { value: '', label: 'Усі автори' },
      ...cachedAuthors.map(a => ({ value: a, label: a }))
    ];

    createCustomSelect({
      container: authorContainer,
      id: 'authorSelect',
      options: authorOptions,
      value: authorVal,
      placeholder: 'Усі автори',
      onChange: (newAuthor) => {
        isSearchActive = false;
        updateRoute({ ...query, author: newAuthor, page: 1 });
      }
    });
  }

  const teamContainer = document.getElementById('teamFilterContainer');
  if (teamContainer && cachedTeams) {
    const teamOptions = [
      { value: '', label: 'Усі команди' },
      ...cachedTeams.map(t => ({ value: t, label: t }))
    ];

    createCustomSelect({
      container: teamContainer,
      id: 'teamSelect',
      options: teamOptions,
      value: teamVal,
      placeholder: 'Усі команди',
      onChange: (newTeam) => {
        isSearchActive = false;
        updateRoute({ ...query, team: newTeam, page: 1 });
      }
    });
  }

  // Releases Filter Toggle Buttons (Only releases vs Without releases)
  const releaseOnlyToggleBtn = document.getElementById('releaseOnlyToggleBtn');
  if (releaseOnlyToggleBtn) {
    releaseOnlyToggleBtn.addEventListener('click', () => {
      isSearchActive = false;
      const nextReleases = releasesFilter === 'only' ? null : '1';
      updateRoute({ ...query, releases: nextReleases, page: 1 });
    });
  }

  const releaseWithoutToggleBtn = document.getElementById('releaseWithoutToggleBtn');
  if (releaseWithoutToggleBtn) {
    releaseWithoutToggleBtn.addEventListener('click', () => {
      isSearchActive = false;
      const nextReleases = releasesFilter === 'without' ? null : '0';
      updateRoute({ ...query, releases: nextReleases, page: 1 });
    });
  }

  // Sort Custom Select
  const sortContainer = document.getElementById('sortSelectContainer');
  if (sortContainer) {
    const sortOptions = isTitlesMode ? [
      { value: 'title', label: 'За назвою' },
      { value: 'posters', label: 'За кількістю постерів' },
      { value: 'year', label: 'За роком' },
      { value: 'date', label: 'За датою' }
    ] : [
      { value: 'id', label: 'За датою' },
      { value: 'filename', label: 'За назвою файлу' },
      { value: 'title', label: 'За назвою тайтлу' }
    ];

    createCustomSelect({
      container: sortContainer,
      id: 'sortSelect',
      options: sortOptions,
      value: sortField,
      placeholder: 'Сортування',
      onChange: (newField) => {
        isSearchActive = false;
        const newSort = `${newField}_${sortDirection}`;
        updateRoute({ ...query, sort: newSort, page: 1 });
      }
    });
  }

  // Sort direction toggle button
  const sortDirectionBtn = document.getElementById('sortDirectionBtn');
  if (sortDirectionBtn) {
    sortDirectionBtn.addEventListener('click', () => {
      isSearchActive = false;
      const nextDir = sortDirection === 'asc' ? 'desc' : 'asc';
      const newSort = `${sortField}_${nextDir}`;
      updateRoute({ ...query, sort: newSort, page: 1 });
    });
  }

  // Elements for content and search
  const searchInput = document.getElementById('catalogSearchInput');
  const clearSearchBtn = document.getElementById('clearSearchBtn');
  const contentArea = document.getElementById('postersContentArea');
  const paginationContainer = document.getElementById('postersPaginationContainer');
  const totalCountEl = document.getElementById('postersTotalCount');
  const viewGridBtn = document.getElementById('postersViewGridBtn');
  const viewTableBtn = document.getElementById('postersViewTableBtn');

  // Load Posters or Titles Data
  const effectiveSort = `${sortField}_${sortDirection}`;
  try {
    let items = [];
    let meta = { total: 0, page: 1, limit, total_pages: 1 };

    if (isTitlesMode) {
      const data = await Api.getPostersTitles({
        page,
        limit,
        search: searchVal,
        filter_mode: titlesFilter,
        sort: effectiveSort,
        author: authorVal || undefined,
        team: teamVal || undefined,
        only_releases: releasesFilter === 'only' ? true : (releasesFilter === 'without' ? false : undefined),
      });
      if (context?.isStale?.()) return;
      items = data.items || [];
      meta = data.meta || meta;
    } else {
      const data = await Api.getPostersList({
        page,
        limit,
        search: searchVal,
        category: isAdmin ? (categoryVal || undefined) : undefined,
        subcategory: isAdmin ? (subcategoryVal || undefined) : undefined,
        author: authorVal || undefined,
        team: teamVal || undefined,
        only_releases: releasesFilter === 'only' ? true : (releasesFilter === 'without' ? false : undefined),
        sort: effectiveSort,
      });
      if (context?.isStale?.()) return;
      items = data.items || [];
      meta = data.meta || meta;
    }

    if (totalCountEl) {
      totalCountEl.textContent = Number(meta.total).toLocaleString('uk-UA');
    }

    paginationContainer.innerHTML = '';

    if (items.length === 0) {
      contentArea.innerHTML = `
        <div class="empty-state-container posters-empty-state">
          <i class="bi ${isTitlesMode ? 'bi-collection-play' : 'bi-images'} posters-empty-icon"></i>
          <h3 class="posters-empty-title">
            ${(() => {
              if (isTitlesMode) {
                if (titlesFilter === 'without_posters') return 'Тайтлів без постерів не знайдено';
                if (releasesFilter === 'only') return 'Тайтлів з постерами релізів не знайдено';
                if (releasesFilter === 'without') return 'Тайтлів без постерів релізів не знайдено';
                return 'Тайтлів не знайдено';
              }
              if (releasesFilter === 'only') return 'Постерів, прив’язаних до релізів, не знайдено';
              if (releasesFilter === 'without') return 'Постерів без релізів не знайдено';
              return 'Постерів не знайдено';
            })()}
          </h3>
          <p class="posters-empty-desc">Спробуйте змінити фільтри або пошуковий запит</p>
        </div>
      `;
    } else {
      if (isTitlesMode) {
        renderTitlesGridMode(items, contentArea, isAdmin, {
          onTitleClick: (titleItem) => {
            openTitlePostersModal(titleItem, {
              isAdmin,
              availableCategories: cachedCategories,
              cachedFoldersTree,
              onRefresh: () => renderPostersCatalogView(params, query),
              showAlert,
            });
          },
          onQuickUpload: (titleItem) => {
            openPosterUploadModal({
              availableCategories: cachedCategories,
              cachedFoldersTree,
              initialAnime: { id: titleItem.id, title: titleItem.title },
              autoFillTitleFilename: true,
              onSaved: () => {
                showAlert(`Постер успішно завантажено до "${titleItem.title}"!`, 'success');
                renderPostersCatalogView(params, query);
              },
              showAlert,
            });
          }
        });
      } else {
        if (currentViewMode === 'table') {
          renderTableMode(items, contentArea, isAdmin);
        } else {
          renderGridMode(items, contentArea, isAdmin);
        }

        // Bind preview click on images
        contentArea.querySelectorAll('.poster-preview-trigger').forEach(trigger => {
          trigger.addEventListener('click', (e) => {
            e.stopPropagation();
            const posterId = parseInt(trigger.dataset.posterId, 10);
            const poster = items.find(x => x.id === posterId);
            if (poster) {
              openPosterPreviewModal(poster, {
                isAdmin,
                onEdit: (p) => {
                  openPosterEditModal(p, {
                    availableCategories: cachedCategories,
                    cachedFoldersTree,
                    onSaved: () => renderPostersCatalogView(params, query),
                    onDeleted: () => renderPostersCatalogView(params, query),
                    showAlert,
                  });
                },
                onDeleted: () => renderPostersCatalogView(params, query),
                showAlert,
              });
            }
          });
        });

        // Bind actions menu buttons for admin
        if (isAdmin) {
          contentArea.querySelectorAll('.poster-actions-trigger').forEach(btn => {
            btn.addEventListener('click', (e) => {
              e.stopPropagation();
              const posterId = parseInt(btn.dataset.posterId, 10);
              const poster = items.find(x => x.id === posterId);
              if (poster) {
                openPosterActionsMenu(btn, poster, {
                  onEdit: (p) => {
                    openPosterEditModal(p, {
                      availableCategories: cachedCategories,
                      cachedFoldersTree,
                      onSaved: () => {
                        showAlert(`Постер #${poster.id} успішно оновлено!`, 'success');
                        renderPostersCatalogView(params, query);
                      },
                      onDeleted: () => {
                        renderPostersCatalogView(params, query);
                      },
                      showAlert,
                    });
                  },
                  onDeleted: () => {
                    renderPostersCatalogView(params, query);
                  },
                  showAlert,
                });
              }
            });
          });
        }
      }

      // Pagination
      if (meta.total_pages > 1) {
        const pagEl = renderPagination(meta, (newPage) => {
          updateRoute({ ...query, page: newPage });
        });
        if (pagEl) {
          paginationContainer.appendChild(pagEl);
        }
      }
    }
  } catch (err) {
    if (context?.isStale?.() || err?.name === 'AbortError') return;
    contentArea.innerHTML = `
      <div class="admin-alert error posters-error-alert">
        <i class="bi bi-exclamation-triangle-fill"></i>
        <span>Помилка завантаження: ${escapeHtml(err.message)}</span>
      </div>
    `;
  }

  // Live search setup with focus preservation
  if (searchInput) {
    if (isSearchActive) {
      searchInput.focus();
      const len = searchInput.value.length;
      searchInput.setSelectionRange(len, len);
    }

    searchInput.addEventListener('input', () => {
      isSearchActive = true;
      const val = searchInput.value;
      if (clearSearchBtn) clearSearchBtn.style.display = val ? 'flex' : 'none';
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = setTimeout(() => {
        updateRoute({ ...query, search: val.trim(), page: 1 });
      }, 600);
    });

    const handlePointerDown = (e) => {
      if (!e.target.closest('.search-field-wrapper')) {
        isSearchActive = false;
      }
    };
    document.addEventListener('pointerdown', handlePointerDown, { capture: true, once: true });
  }

  if (clearSearchBtn) {
    clearSearchBtn.addEventListener('click', () => {
      isSearchActive = false;
      searchInput.value = '';
      clearSearchBtn.style.display = 'none';
      updateRoute({ ...query, search: '', page: 1 });
    });
  }

  // Catalog Mode Switcher (Posters vs Titles)
  const modeFilesBtn = document.getElementById('postersModeFilesBtn');
  const modeTitlesBtn = document.getElementById('postersModeTitlesBtn');
  if (modeFilesBtn && modeTitlesBtn) {
    const currentReleasesParam = releasesFilter === 'only' ? '1' : (releasesFilter === 'without' ? '0' : null);
    modeFilesBtn.addEventListener('click', () => {
      if (!isTitlesMode) return;
      isSearchActive = false;
      updateRoute({
        mode: 'posters',
        search: searchVal,
        author: authorVal,
        team: teamVal,
        releases: currentReleasesParam,
        page: 1
      });
    });
    modeTitlesBtn.addEventListener('click', () => {
      if (isTitlesMode) return;
      isSearchActive = false;
      updateRoute({
        mode: 'titles',
        search: searchVal,
        author: authorVal,
        team: teamVal,
        releases: currentReleasesParam,
        filter: 'all',
        page: 1
      });
    });
  }

  // Titles Filter Segmented (All vs Without Posters)
  const titlesFilterSegmented = document.getElementById('titlesFilterSegmented');
  if (titlesFilterSegmented) {
    titlesFilterSegmented.querySelectorAll('.segmented-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextFilter = btn.dataset.filter;
        if (nextFilter && nextFilter !== titlesFilter) {
          isSearchActive = false;
          updateRoute({ ...query, filter: nextFilter, page: 1 });
        }
      });
    });
  }

  // View mode toggles (for posters mode)
  if (viewGridBtn && viewTableBtn) {
    viewGridBtn.addEventListener('click', () => {
      if (currentViewMode === 'grid') return;
      currentViewMode = 'grid';
      localStorage.setItem('posters_catalog_view_mode', 'grid');
      viewGridBtn.classList.add('active');
      viewTableBtn.classList.remove('active');
      renderPostersCatalogView(params, query);
    });

    viewTableBtn.addEventListener('click', () => {
      if (currentViewMode === 'table') return;
      currentViewMode = 'table';
      localStorage.setItem('posters_catalog_view_mode', 'table');
      viewTableBtn.classList.add('active');
      viewGridBtn.classList.remove('active');
      renderPostersCatalogView(params, query);
    });
  }

  // Admin Buttons (Upload & Refresh/Sync)
  if (isAdmin) {
    const uploadBtn = document.getElementById('postersUploadBtn');
    if (uploadBtn) {
      uploadBtn.addEventListener('click', () => {
        openPosterUploadModal({
          availableCategories: cachedCategories,
          cachedFoldersTree,
          autoFillTitleFilename: false,
          onSaved: (newPoster) => {
            showAlert(`Постер "${newPoster?.filename || ''}" успішно завантажено!`, 'success');
            renderPostersCatalogView(params, query);
          },
          showAlert,
        });
      });
    }

    const refreshBtn = document.getElementById('postersRefreshBtn');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', async () => {
        const icon = refreshBtn.querySelector('i');
        if (icon) icon.classList.add('spin');
        refreshBtn.disabled = true;

        try {
          const [res, folders] = await Promise.all([
            Api.syncPosters(false),
            Api.getPosterFolders().catch(() => null),
          ]);
          clearStorageCache();
          cachedCategories = null;
          cachedAuthors = null;
          cachedTeams = null;
          if (folders && typeof folders === 'object') {
            cachedFoldersTree = folders;
            setStorageCached('folders', folders);
          } else {
            cachedFoldersTree = null;
          }

          let msg = `Синхронізацію завершено: проскановано ${res.scanned_files} файлів, виправлено ${res.fixed_paths} шляхів, додано ${res.added_posters} нових.`;
          if (res.orphaned_posters > 0) {
            msg += ` Знайдено ${res.orphaned_posters} записів без файлів на диску.`;
          }
          if (res.cleaned_orphaned > 0) {
            msg += ` Очищено ${res.cleaned_orphaned} відсутніх записів.`;
          }
          msg += ` Всього в базі: ${res.total_in_db}.`;

          let alertAction = null;
          if (res.orphaned_posters > 0 && !res.cleaned_orphaned) {
            alertAction = {
              text: 'Очистити відсутні з БД',
              onClick: async () => {
                try {
                  const cleanRes = await Api.syncPosters(true);
                  clearStorageCache();
                  cachedCategories = null;
                  cachedFoldersTree = null;
                  cachedAuthors = null;
                  cachedTeams = null;
                  showAlert(`Очищено ${cleanRes.cleaned_orphaned} відсутніх записів з бази даних! Всього в базі: ${cleanRes.total_in_db}`, 'success');
                  renderPostersCatalogView(params, query);
                } catch (e) {
                  showAlert(`Помилка очищення: ${e.message}`, 'error');
                }
              }
            };
          }

          showAlert(msg, res.orphaned_posters > 0 && !res.cleaned_orphaned ? 'warning' : 'success', alertAction);
          renderPostersCatalogView(params, query);
        } catch (err) {
          showAlert(`Помилка синхронізації: ${err.message}`, 'error');
        } finally {
          if (icon) icon.classList.remove('spin');
          refreshBtn.disabled = false;
        }

      });
    }
  }
}

function renderTitlesGridMode(items, container, isAdmin, { onTitleClick, onQuickUpload } = {}) {
  container.innerHTML = `
    <div class="posters-grid titles-posters-grid">
      ${items.map((t, idx) => {
        const hasPosters = t.posters_count > 0;
        const mainLocalized = hasPosters && t.posters && t.posters.length > 0 ? t.posters[0] : null;
        const mainLocalizedSrc = mainLocalized ? normalizeImagePath(mainLocalized.file_path) : '';

        // In Titles mode (like UAPosters), primary displayed cover is original Japanese/Hikka poster
        const displaySrc = normalizeImagePath(t.hikka_poster) || normalizeImagePath(t.cover) || mainLocalizedSrc || NO_POSTER_URL;
        const delaySec = Math.min(idx * 0.02, 0.25).toFixed(2);
        const imgDelaySec = (Math.min(idx * 0.02, 0.25) + 0.04).toFixed(2);

        const formatYear = [t.format, t.year].filter(Boolean).join(' • ');

        let creditsHtml = '';
        if (hasPosters && t.posters) {
          const authors = [...new Set(t.posters.map(p => p.author).filter(Boolean))];
          const teams = [...new Set(t.posters.map(p => p.team).filter(Boolean))];
          if (teams.length || authors.length) {
            creditsHtml = `
              <div class="poster-card-credits">
                ${teams.length ? `<span class="poster-credit-item team" title="Команда: ${escapeHtml(teams.join(', '))}"><i class="bi bi-people-fill"></i> ${escapeHtml(teams[0])}${teams.length > 1 ? ` +${teams.length - 1}` : ''}</span>` : ''}
                ${authors.length ? `<span class="poster-credit-item author" title="Автор: ${escapeHtml(authors.join(', '))}"><i class="bi bi-brush-fill"></i> ${escapeHtml(authors[0])}${authors.length > 1 ? ` +${authors.length - 1}` : ''}</span>` : ''}
              </div>
            `;
          }
        } else {
          creditsHtml = `
            <div class="title-card-empty-note">
              <i class="bi bi-exclamation-circle"></i> Потрібен постер
            </div>
          `;
        }

        return `
          <div class="poster-card title-poster-card ${hasPosters ? '' : 'is-without-posters'}" data-title-id="${t.id}" style="--poster-delay: ${delaySec}s; --img-delay: ${imgDelaySec}s;">
            <div class="poster-card-thumb-wrap title-preview-trigger" data-title-id="${t.id}" title="Клікніть для перегляду постерів">
              <img src="${BLANK_PIXEL}"
                   data-src="${escapeHtml(displaySrc)}"
                   class="poster-card-img"
                   loading="lazy"
                   decoding="async"
                   alt="${escapeHtml(t.title)}"
                   onload="if(this.src&&!this.src.startsWith('data:'))this.classList.add('loaded')"
                   onerror="if(!this.src.startsWith('data:')){this.onerror=null;this.src='${escapeHtml(NO_POSTER_URL)}';this.classList.add('loaded');}">

              <div class="poster-card-top-left">
                ${formatYear ? `<span class="poster-overlay-badge category">${escapeHtml(formatYear)}</span>` : ''}
              </div>

              <div class="poster-card-top-right">
                ${hasPosters ? `
                  <span class="poster-overlay-badge count-badge" title="Кількість українських постерів: ${t.posters_count}">
                    <i class="bi bi-images"></i> <span class="mono-num">${t.posters_count}</span>
                  </span>
                ` : ''}
              </div>

              ${isAdmin && !hasPosters ? `
                <div class="poster-card-bottom-right">
                  <button type="button" class="poster-card-action-btn title-quick-upload-trigger" data-title-id="${t.id}" title="Швидко завантажити постер до цього тайтлу">
                    <i class="bi bi-plus-lg"></i>
                  </button>
                </div>
              ` : ''}

              <div class="poster-card-zoom-hint">
                <i class="bi bi-arrows-fullscreen"></i>
              </div>
            </div>

            <div class="poster-card-body">
              <a href="#/anime/${t.id}" class="poster-card-title" title="${escapeHtml(t.title)}">
                ${escapeHtml(t.title)}
              </a>
              ${t.romaji ? `<div class="poster-card-romaji" title="${escapeHtml(t.romaji)}">${escapeHtml(t.romaji)}</div>` : ''}
              ${creditsHtml}
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;

  initCardImagesReveal(container);

  container.querySelectorAll('.title-preview-trigger').forEach(trigger => {
    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const titleId = parseInt(trigger.dataset.titleId, 10);
      const titleItem = items.find(x => x.id === titleId);
      if (titleItem && onTitleClick) onTitleClick(titleItem);
    });
  });

  if (isAdmin && onQuickUpload) {
    container.querySelectorAll('.title-quick-upload-trigger').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const titleId = parseInt(btn.dataset.titleId, 10);
        const titleItem = items.find(x => x.id === titleId);
        if (titleItem) onQuickUpload(titleItem);
      });
    });
  }
}

function renderGridMode(items, container, isAdmin) {
  container.innerHTML = `
    <div class="posters-grid">
      ${items.map((p, idx) => {
        const fileSrc = normalizeImagePath(p.file_path) || NO_POSTER_URL;
        const cleanAuthor = p.author && p.author !== p.filename && !p.author.match(/\.(webp|png|jpg|jpeg|avif)$/i) ? p.author : null;
        const cleanTeam = p.team && p.team !== p.filename && !p.team.match(/\.(webp|png|jpg|jpeg|avif)$/i) ? p.team : null;
        const delaySec = Math.min(idx * 0.02, 0.25).toFixed(2);
        const imgDelaySec = (Math.min(idx * 0.02, 0.25) + 0.04).toFixed(2);

        let titleHtml = '';
        if (p.anime_id && p.anime_title) {
          titleHtml = `
            <a href="#/anime/${p.anime_id}" class="poster-card-title" title="${escapeHtml(p.anime_title)}">
              ${escapeHtml(p.anime_title)}
            </a>
            ${p.anime_romaji ? `<div class="poster-card-romaji" title="${escapeHtml(p.anime_romaji)}">${escapeHtml(p.anime_romaji)}</div>` : ''}
          `;
        } else if (isAdmin) {
          titleHtml = `<div class="posters-unlinked-wrapper"><span class="admin-badge warning">Не прив'язано</span></div>`;
        }

        // Show filename ONLY for admin
        let filenameHtml = '';
        if (isAdmin) {
          filenameHtml = `
            <div class="poster-card-filename admin-only" title="${escapeHtml(p.filename)}">
              <i class="bi bi-file-earmark-image"></i> ${escapeHtml(p.filename)}
            </div>
          `;
        }

        // Credits: separated team and author
        let creditsHtml = '';
        if (cleanTeam || cleanAuthor || p.release_title) {
          creditsHtml = `
            <div class="poster-card-credits">
              ${cleanTeam ? `<span class="poster-credit-item team" title="Команда: ${escapeHtml(cleanTeam)}"><i class="bi bi-people-fill"></i> ${escapeHtml(cleanTeam)}</span>` : ''}
              ${cleanAuthor ? `<span class="poster-credit-item author" title="Автор: ${escapeHtml(cleanAuthor)}"><i class="bi bi-brush-fill"></i> ${escapeHtml(cleanAuthor)}</span>` : ''}
              ${p.release_title ? `<span class="poster-credit-item release" title="Реліз: ${escapeHtml(p.release_title)}"><i class="bi bi-disc"></i> ${escapeHtml(p.release_title)}</span>` : ''}
            </div>
          `;
        }

        return `
          <div class="poster-card" data-poster-id="${p.id}" style="--poster-delay: ${delaySec}s; --img-delay: ${imgDelaySec}s;">
            <div class="poster-card-thumb-wrap poster-preview-trigger" data-poster-id="${p.id}" title="Клікніть для перегляду">
              <img src="${BLANK_PIXEL}"
                   data-src="${escapeHtml(fileSrc)}"
                   class="poster-card-img"
                   loading="lazy"
                   decoding="async"
                   alt="${escapeHtml(p.filename)}"
                   onload="if(this.src&&!this.src.startsWith('data:'))this.classList.add('loaded')"
                   onerror="if(!this.src.startsWith('data:')){this.onerror=null;this.src='${escapeHtml(NO_POSTER_URL)}';this.classList.add('loaded');}">

              <div class="poster-card-top-left">
                <span class="poster-overlay-badge category" title="${escapeHtml([p.category, p.subcategory].filter(Boolean).join(' / '))}">
                  ${escapeHtml(p.category || 'Без категорії')}${p.subcategory ? `<span class="poster-category-sub"> / ${escapeHtml(p.subcategory)}</span>` : ''}
                </span>
                ${cleanTeam ? `
                  <span class="poster-overlay-badge team-badge" title="Команда: ${escapeHtml(cleanTeam)}">
                    <i class="bi bi-people-fill"></i> ${escapeHtml(cleanTeam)}
                  </span>
                ` : ''}
                ${cleanAuthor ? `
                  <span class="poster-overlay-badge author-badge" title="Автор: ${escapeHtml(cleanAuthor)}">
                    <i class="bi bi-brush-fill"></i> ${escapeHtml(cleanAuthor)}
                  </span>
                ` : ''}
              </div>

              <div class="poster-card-top-right">
                ${p.is_main ? `
                  <span class="poster-overlay-badge main-star" title="Головний постер тайтлу"><i class="bi bi-star-fill"></i></span>
                ` : ''}
                ${p.is_release_main ? `
                  <span class="poster-overlay-badge warning" title="Основний фолбек-постер для тайтлу"><i class="bi bi-star-half"></i></span>
                ` : ''}
              </div>

              ${isAdmin ? `
                <div class="poster-card-bottom-right">
                  <button type="button" class="poster-card-action-btn poster-actions-trigger" data-poster-id="${p.id}" title="Дії з постером">
                    <i class="bi bi-three-dots-vertical"></i>
                  </button>
                </div>
              ` : ''}

              <div class="poster-card-zoom-hint">
                <i class="bi bi-arrows-fullscreen"></i>
              </div>
            </div>

            <div class="poster-card-body">
              ${titleHtml}
              ${filenameHtml}
              ${creditsHtml}
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;

  // Ensure cached images fade in smoothly
  initCardImagesReveal(container);
}

function renderTableMode(items, container, isAdmin) {
  container.innerHTML = `
    <div class="posters-table-wrap">
      <table class="posters-table">
        <thead>
          <tr>
            <th class="posters-col-thumb">Постер</th>
            ${isAdmin ? '<th>Назва файлу</th>' : ''}
            <th>Прив'язаний тайтл</th>
            <th>Категорія / Підпапка</th>
            <th>Команда</th>
            <th>Автор</th>
            ${isAdmin ? '<th class="posters-col-actions">Дія</th>' : ''}
          </tr>
        </thead>
        <tbody>
          ${items.map(p => {
            const fileSrc = normalizeImagePath(p.file_path) || NO_POSTER_URL;
            const cleanAuthor = p.author && p.author !== p.filename && !p.author.match(/\.(webp|png|jpg|jpeg|avif)$/i) ? p.author : null;
            const cleanTeam = p.team && p.team !== p.filename && !p.team.match(/\.(webp|png|jpg|jpeg|avif)$/i) ? p.team : null;

            return `
              <tr>
                <td>
                  <img src="${BLANK_PIXEL}"
                       data-src="${escapeHtml(fileSrc)}"
                       class="poster-table-thumb poster-preview-trigger"
                       data-poster-id="${p.id}"
                       loading="lazy"
                       decoding="async"
                       alt="${escapeHtml(p.filename)}"
                       title="Клікніть для перегляду"
                       onload="if(this.src&&!this.src.startsWith('data:'))this.classList.add('loaded')"
                       onerror="if(!this.src.startsWith('data:')){this.onerror=null;this.src='${escapeHtml(NO_POSTER_URL)}';this.classList.add('loaded');}">
                </td>
                ${isAdmin ? `
                  <td>
                    <div class="poster-table-filename" title="${escapeHtml(p.filename)}">${escapeHtml(p.filename)}</div>
                  </td>
                ` : ''}
                <td>
                  ${p.anime_id && p.anime_title ? `
                    <div>
                      <a href="#/anime/${p.anime_id}" class="poster-table-title-link">
                        ${escapeHtml(p.anime_title)}
                      </a>
                      ${p.anime_romaji ? `<div class="poster-table-romaji">${escapeHtml(p.anime_romaji)}</div>` : ''}
                      ${p.release_title ? `<div class="poster-table-release"><i class="bi bi-disc"></i> ${escapeHtml(p.release_title)}</div>` : ''}
                    </div>
                  ` : (isAdmin ? `<span class="admin-badge warning">Не прив'язано</span>` : '<span class="poster-table-empty">—</span>')}
                </td>
                <td>
                  <span class="poster-table-badge category">
                    ${escapeHtml(p.category || 'Без категорії')}${p.subcategory ? ` / ${escapeHtml(p.subcategory)}` : ''}
                  </span>
                </td>
                <td>
                  ${cleanTeam ? `<span class="poster-table-badge team"><i class="bi bi-people-fill"></i> ${escapeHtml(cleanTeam)}</span>` : '<span class="poster-table-empty">—</span>'}
                </td>
                <td>
                  ${cleanAuthor ? `<span class="poster-table-badge author"><i class="bi bi-brush-fill"></i> ${escapeHtml(cleanAuthor)}</span>` : '<span class="poster-table-empty">—</span>'}
                </td>
                ${isAdmin ? `
                  <td class="posters-col-actions-td">
                    <button type="button" class="poster-table-action-btn poster-actions-trigger" data-poster-id="${p.id}" title="Дії з постером">
                      <i class="bi bi-three-dots-vertical"></i>
                    </button>
                  </td>
                ` : ''}
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;

  // Ensure cached images fade in smoothly
  initCardImagesReveal(container);
}
