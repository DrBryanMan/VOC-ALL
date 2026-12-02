/**
 * Teams Catalog View
 * Supports two view modes:
 * 1. 'mini' (default thumbnails in .cards-grid)
 * 2. 'large' (CPRcatalog style 2 large cards per row in .teams-large-grid)
 */

import { Api } from '../api.js';
import { renderTeamCard, renderTeamCardLarge } from '../components/cards/teamCard.js';
import { renderSkeletonGrid, renderTeamLargeSkeletonGrid } from '../components/cards/skeletonCard.js';
import { renderPagination } from '../components/pagination.js';
import { createCustomSelect } from '../components/select.js';
import { initCardImagesReveal } from '../components/cards/cardUtils.js';

import { escapeHtml } from '../helpers/html.js';

const VIEW_STORAGE_KEY = 'team_catalog_view';
let currentViewMode = localStorage.getItem(VIEW_STORAGE_KEY) || 'mini';
let isTeamSearchActive = false;
let teamSearchDebounceTimer = null;
let currentTeamsQuery = {};

function renderTeamsList(items, mode) {
  if (!items || !items.length) {
    return '<div class="empty-state-container">Не знайдено жодної команди.</div>';
  }
  return mode === 'large' 
    ? items.map(renderTeamCardLarge).join('') 
    : items.map(renderTeamCard).join('');
}

export async function renderTeamsCatalogView(params, query, context = {}) {
  currentTeamsQuery = { ...query };
  const app = document.getElementById('app');
  const existingToolbar = app.querySelector('.catalog-toolbar');
  const isAlreadyRendered = Boolean(existingToolbar && document.getElementById('teamSearchInput') && context.isSamePath !== false);

  const existingCards = app.querySelector('.cards-grid, .teams-large-grid');
  if (existingCards) {
    existingCards.innerHTML = currentViewMode === 'large'
      ? renderTeamLargeSkeletonGrid(10)
      : renderSkeletonGrid(20, false);
  } else if (!isAlreadyRendered) {
    app.innerHTML = '<div class="ui-spinner spinner-center"></div>';
  }

  try {
    const page = parseInt(query.page || 1, 10);
    const limit = 20;
    const search = query.search || '';
    const status = query.status || '';
    const type_team = query.type_team || '';

    // Sort direction & field
    const rawSort = query.sort_by || 'releases_desc';
    const [rawField, rawOrder] = rawSort.split('_');
    const sortField = ['releases', 'titles', 'name', 'founded', 'created'].includes(rawField) ? rawField : 'releases';
    const sortDirection = rawOrder === 'asc' ? 'asc' : 'desc';
    const sort_by = `${sortField}_${sortDirection}`;

    const data = await Api.getTeamsList({ page, limit, search, status, type_team, sort_by });
    if (context?.isStale?.()) return;

    if (isAlreadyRendered) {
      // 1. Update counter
      const counterNum = app.querySelector('.catalog-count-badge .counter-num');
      if (counterNum) {
        counterNum.textContent = Number(data.meta.total).toLocaleString('uk-UA');
      }

      // 2. Update teams cards container
      const container = document.getElementById('teamsContainer');
      if (container) {
        container.className = currentViewMode === 'large' ? 'teams-large-grid' : 'cards-grid';
        container.innerHTML = renderTeamsList(data.items, currentViewMode);
        initCardImagesReveal(container);
      }

      // 3. Update pagination
      const pagContainer = document.getElementById('paginationContainer');
      if (pagContainer) {
        pagContainer.innerHTML = '';
        if (data.meta.total_pages > 1) {
          const pagEl = renderPagination(data.meta, (newPage) => {
            updateRoute({ ...currentTeamsQuery, page: newPage });
          });
          if (pagEl) pagContainer.appendChild(pagEl);
        }
      }

      // 4. Update search input & clear button
      const searchInput = document.getElementById('teamSearchInput');
      const clearSearchBtn = document.getElementById('clearSearchBtn');
      if (searchInput && document.activeElement !== searchInput) {
        searchInput.value = search;
      }
      if (clearSearchBtn) {
        const val = searchInput ? searchInput.value : search;
        clearSearchBtn.style.display = val ? 'flex' : 'none';
      }

      // 5. Update sort direction button
      const sortDirectionBtn = document.getElementById('sortDirectionBtn');
      if (sortDirectionBtn) {
        sortDirectionBtn.title = sortDirection === 'asc' ? 'За зростанням (натисніть для зміни)' : 'За спаданням (натисніть для зміни)';
        const icon = sortDirectionBtn.querySelector('i');
        if (icon) icon.className = `bi ${sortDirection === 'asc' ? 'bi-sort-up' : 'bi-sort-down'}`;
      }

      return;
    }

    app.innerHTML = `
      <div class="view-header">
        <h1 class="view-title">Фандаб команди</h1>
      </div>

      <!-- Controls Toolbar -->
      <div class="catalog-toolbar">
        <!-- First group: Results counter + Search -->
        <div class="toolbar-group toolbar-group-search">
          <div class="catalog-count-badge" title="Знайдено результатів">
            <span class="counter-label">ЗНАЙДЕНО</span>
            <span class="counter-num mono-num">${Number(data.meta.total).toLocaleString('uk-UA')}</span>
          </div>
          <div class="search-field-wrapper">
            <i class="bi bi-search search-field-icon"></i>
            <input type="text" id="teamSearchInput" class="search-field-input" placeholder="Пошук команди..." value="${escapeHtml(search)}">
            <button type="button" id="clearSearchBtn" class="search-field-clear" title="Очистити" style="display: ${search ? 'flex' : 'none'};"><i class="bi bi-x-lg"></i></button>
          </div>
        </div>

        <!-- Second group: Status, Type, Sort + Direction, View Mode Switcher -->
        <div class="toolbar-group toolbar-group-filters">
          <div id="teamStatusFilterContainer"></div>
          <div id="teamTypeFilterContainer"></div>

          <div class="sort-control-group">
            <div id="teamSortSelectContainer"></div>
            <button type="button" id="sortDirectionBtn" class="sort-direction-btn" title="${sortDirection === 'asc' ? 'За зростанням (натисніть для зміни)' : 'За спаданням (натисніть для зміни)'}">
              <i class="bi ${sortDirection === 'asc' ? 'bi-sort-up' : 'bi-sort-down'}"></i>
            </button>
          </div>

          <div class="segmented-control">
            <button id="viewMiniBtn" class="segmented-btn ${currentViewMode === 'mini' ? 'active' : ''}" title="Мініатюри"><i class="bi bi-grid-3x3-gap"></i></button>
            <button id="viewLargeBtn" class="segmented-btn ${currentViewMode === 'large' ? 'active' : ''}" title="Великі картки"><i class="bi bi-grid-1x2"></i></button>
          </div>
        </div>
      </div>

      <!-- Catalog Results Layout -->
      <div class="catalog-results">
        <!-- Teams Cards Container -->
        <div id="teamsContainer" class="${currentViewMode === 'large' ? 'teams-large-grid' : 'cards-grid'}">
          ${renderTeamsList(data.items, currentViewMode)}
        </div>

        <!-- Sticky Pagination Container -->
        <div class="pagination-wrap" id="paginationContainer"></div>
      </div>
    `;

    initCardImagesReveal(document.getElementById('teamsContainer'));

    const pagContainer = document.getElementById('paginationContainer');
    if (pagContainer) {
      pagContainer.innerHTML = '';
      if (data.meta.total_pages > 1) {
        const pagEl = renderPagination(data.meta, (newPage) => {
          updateRoute({ ...currentTeamsQuery, page: newPage });
        });
        if (pagEl) pagContainer.appendChild(pagEl);
      }
    }

    const searchInput = document.getElementById('teamSearchInput');
    const clearSearchBtn = document.getElementById('clearSearchBtn');
    const statusContainer = document.getElementById('teamStatusFilterContainer');
    const typeContainer = document.getElementById('teamTypeFilterContainer');
    const sortContainer = document.getElementById('teamSortSelectContainer');
    const sortDirectionBtn = document.getElementById('sortDirectionBtn');
    const viewMiniBtn = document.getElementById('viewMiniBtn');
    const viewLargeBtn = document.getElementById('viewLargeBtn');

    // View mode switchers
    if (viewMiniBtn) {
      viewMiniBtn.addEventListener('click', () => {
        if (currentViewMode === 'mini') return;
        currentViewMode = 'mini';
        localStorage.setItem(VIEW_STORAGE_KEY, 'mini');
        viewMiniBtn.classList.add('active');
        if (viewLargeBtn) viewLargeBtn.classList.remove('active');
        const container = document.getElementById('teamsContainer');
        if (container) {
          container.className = 'cards-grid';
          container.innerHTML = renderTeamsList(data.items, 'mini');
          initCardImagesReveal(container);
        }
      });
    }

    if (viewLargeBtn) {
      viewLargeBtn.addEventListener('click', () => {
        if (currentViewMode === 'large') return;
        currentViewMode = 'large';
        localStorage.setItem(VIEW_STORAGE_KEY, 'large');
        viewLargeBtn.classList.add('active');
        if (viewMiniBtn) viewMiniBtn.classList.remove('active');
        const container = document.getElementById('teamsContainer');
        if (container) {
          container.className = 'teams-large-grid';
          container.innerHTML = renderTeamsList(data.items, 'large');
          initCardImagesReveal(container);
        }
      });
    }

    if (searchInput) {
      if (isTeamSearchActive) {
        searchInput.focus();
        const len = searchInput.value.length;
        searchInput.setSelectionRange(len, len);
      }

      searchInput.addEventListener('input', () => {
        isTeamSearchActive = true;
        const val = searchInput.value;
        if (clearSearchBtn) {
          clearSearchBtn.style.display = val ? 'flex' : 'none';
        }
        clearTimeout(teamSearchDebounceTimer);
        teamSearchDebounceTimer = setTimeout(() => {
          updateRoute({ ...currentTeamsQuery, search: val.trim(), page: 1 });
        }, 600);
      });

      const handlePointerDown = (e) => {
        if (!e.target.closest('.search-field-wrapper')) {
          isTeamSearchActive = false;
        }
      };
      document.addEventListener('pointerdown', handlePointerDown, { capture: true, once: true });
    }

    if (clearSearchBtn) {
      clearSearchBtn.addEventListener('click', () => {
        isTeamSearchActive = false;
        if (searchInput) searchInput.value = '';
        clearSearchBtn.style.display = 'none';
        clearTimeout(teamSearchDebounceTimer);
        updateRoute({ ...currentTeamsQuery, search: '', page: 1 });
        if (searchInput) searchInput.focus();
      });
    }

    if (statusContainer) {
      const statusOptions = [
        { value: '', label: 'Усі статуси' },
        { value: 'Активна', label: 'Активна' },
        { value: 'Малоактивна', label: 'Малоактивна' },
        { value: 'Припинено', label: 'Припинено' },
        { value: 'Розформована', label: 'Розформована' }
      ];

      createCustomSelect({
        container: statusContainer,
        id: 'teamStatusSelect',
        options: statusOptions,
        value: status,
        onChange: (newStatus) => {
          updateRoute({ ...currentTeamsQuery, status: newStatus, page: 1 });
        }
      });
    }

    if (typeContainer) {
      const typeOptions = [
        { value: '', label: 'Усі типи' },
        { value: 'Фандаб', label: 'Фандаб' },
        { value: 'Фансаб', label: 'Фансаб' },
        { value: 'Сканлейт', label: 'Сканлейт' }
      ];

      createCustomSelect({
        container: typeContainer,
        id: 'teamTypeSelect',
        options: typeOptions,
        value: type_team,
        onChange: (newType) => {
          updateRoute({ ...currentTeamsQuery, type_team: newType, page: 1 });
        }
      });
    }

    if (sortContainer) {
      const sortOptions = [
        { value: 'releases', label: 'За релізами' },
        { value: 'titles', label: 'За тайтлами' },
        { value: 'name', label: 'За назвою' },
        { value: 'founded', label: 'За заснуванням' },
        { value: 'created', label: 'За датою' }
      ];

      createCustomSelect({
        container: sortContainer,
        id: 'teamSortSelect',
        options: sortOptions,
        value: sortField,
        onChange: (newField) => {
          const rawSortNow = currentTeamsQuery.sort_by || 'releases_desc';
          const [, curDir] = rawSortNow.split('_');
          const targetDir = curDir === 'asc' ? 'asc' : 'desc';
          const newSortBy = `${newField}_${targetDir}`;
          updateRoute({ ...currentTeamsQuery, sort_by: newSortBy, page: 1 });
        }
      });
    }

    if (sortDirectionBtn) {
      sortDirectionBtn.addEventListener('click', () => {
        const rawSortNow = currentTeamsQuery.sort_by || 'releases_desc';
        const [rawFieldNow, rawOrderNow] = rawSortNow.split('_');
        const curField = ['releases', 'titles', 'name', 'founded', 'created'].includes(rawFieldNow) ? rawFieldNow : 'releases';
        const nextDirection = rawOrderNow === 'asc' ? 'desc' : 'asc';
        const newSortBy = `${curField}_${nextDirection}`;
        updateRoute({ ...currentTeamsQuery, sort_by: newSortBy, page: 1 });
      });
    }

  } catch (err) {
    if (context?.isStale?.() || err?.name === 'AbortError') return;
    app.innerHTML = `<div class="empty-state-container">Помилка: ${escapeHtml(err.message)}</div>`;
  }
}

function updateRoute(newParams) {
  const q = new URLSearchParams();
  Object.entries(newParams).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      q.set(k, String(v).trim());
    }
  });
  window.location.hash = `#/teams${q.toString() ? '?' + q.toString() : ''}`;
}
