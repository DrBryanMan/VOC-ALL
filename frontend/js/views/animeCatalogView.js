/**
 * Anime Catalog View
 * Handles server-side filtering, sorting, pagination, and view mode toggle.
 */

import { Api } from '../api.js';
import { renderAnimeCard } from '../components/cards/animeCard.js';
import { renderSkeletonGrid } from '../components/cards/skeletonCard.js';
import { renderPagination } from '../components/pagination.js';
import { createCustomSelect } from '../components/select.js';
import { initCardImagesReveal } from '../components/cards/cardUtils.js';

import { escapeHtml } from '../helpers/html.js';

let currentFiltersData = null;
let currentAnimeQuery = {};
let selectInstances = {};

function renderActiveAnimeFilterChips(state) {
  const chips = [];
  if (state.genre) {
    state.genre.split(',').map((g) => g.trim()).filter(Boolean).forEach((g) => {
      chips.push({ key: 'genre', val: g, label: `Жанр: ${g}` });
    });
  }
  if (state.format) {
    state.format.split(',').map((f) => f.trim()).filter(Boolean).forEach((f) => {
      chips.push({ key: 'format', val: f, label: `Формат: ${f}` });
    });
  }
  if (state.status) {
    const statusLabels = { ongoing: 'Онґоїнґ', announced: 'Анонс', finished: 'Завершено' };
    state.status.split(',').map((s) => s.trim()).filter(Boolean).forEach((s) => {
      chips.push({ key: 'status', val: s, label: `Статус: ${statusLabels[s] || s}` });
    });
  }
  if (state.year) {
    chips.push({ key: 'year', val: '', label: `Рік: ${state.year}` });
  }
  if (state.year_from || state.year_to) {
    chips.push({ key: 'year_range', val: '', label: `Роки: ${state.year_from || '...'}–${state.year_to || '...'}` });
  }
  if (state.team_id) {
    const teamObj = (currentFiltersData?.teams || []).find((t) => String(t.id) === String(state.team_id));
    chips.push({ key: 'team_id', val: '', label: `Команда: ${teamObj ? teamObj.name : `#${state.team_id}`}` });
  }
  if (state.has_releases === false) {
    chips.push({ key: 'has_releases', val: '', label: 'Усі тайтли (без фільтра релізів)' });
  }
  if (state.search) {
    chips.push({ key: 'search', val: '', label: `Пошук: «${state.search}»` });
  }
  if (!chips.length) return '';

  return `
    ${chips.map((c) => `
      <button type="button" class="active-filter-chip" data-filter-key="${escapeHtml(c.key)}" data-filter-val="${escapeHtml(c.val)}" title="Прибрати фільтр">
        <span>${escapeHtml(c.label)}</span>
        <i class="bi bi-x-lg" aria-hidden="true"></i>
      </button>
    `).join('')}
    <button type="button" id="animeResetFiltersBtn" class="filter-reset-btn">
      <i class="bi bi-arrow-counterclockwise"></i>
      <span>Скинути все</span>
    </button>
  `;
}

export async function renderAnimeCatalogView(params, query, context = {}) {
  currentAnimeQuery = { ...query };
  const app = document.getElementById('app');
  const existingToolbar = app.querySelector('.catalog-toolbar');
  const isAlreadyRendered = Boolean(existingToolbar && document.getElementById('catalogSearchInput') && context.isSamePath !== false);
  const existingCards = document.getElementById('cardsContainer');

  // If already in catalog view, show skeleton placeholders in cards container
  if (existingCards) {
    existingCards.className = 'cards-grid';
    existingCards.innerHTML = renderSkeletonGrid(20);
  } else if (!isAlreadyRendered) {
    app.innerHTML = '<div class="ui-spinner spinner-center"></div>';
  }

  try {
    if (!currentFiltersData) {
      currentFiltersData = await Api.getAnimeFilters();
      if (context?.isStale?.()) return;
    }

    const page = parseInt(query.page || 1, 10);
    const limit = 20;
    const search = query.search || '';
    const year = query.year || '';
    const year_from = query.year_from || '';
    const year_to = query.year_to || '';
    const genre = query.genre || '';
    const format = query.format || '';
    const status = query.status || '';
    const team_id = query.team_id || '';
    const has_releases = (query.has_releases === undefined || query.has_releases === '')
      ? true
      : (query.has_releases === 'true' || query.has_releases === true || query.has_releases === '1');
    const sort_by = query.sort_by || 'updated_desc';

    // Parse sort field and direction
    const [rawField, rawOrder] = sort_by.includes('_') ? sort_by.split('_') : ['updated', 'desc'];
    const validFields = ['updated', 'created', 'score', 'year', 'title'];
    const sortField = validFields.includes(rawField) ? rawField : 'updated';
    const sortDirection = rawOrder === 'asc' ? 'asc' : 'desc';

    const data = await Api.getAnimeList({ 
      page, 
      limit, 
      search, 
      year, 
      year_from: year_from || undefined,
      year_to: year_to || undefined,
      genre: genre || undefined,
      format, 
      status, 
      team_id: team_id || undefined,
      has_releases: has_releases ? true : undefined, 
      sort_by 
    });
    if (context?.isStale?.()) return;

    const filterState = { search, year, year_from, year_to, genre, format, status, team_id, has_releases };

    if (isAlreadyRendered) {
      // 1. Update counter
      const counterNum = app.querySelector('.catalog-count-badge .counter-num');
      if (counterNum) {
        counterNum.textContent = Number(data.meta.total).toLocaleString('uk-UA');
      }

      // 2. Update cards grid
      const cardsCont = document.getElementById('cardsContainer');
      if (cardsCont) {
        cardsCont.className = 'cards-grid';
        cardsCont.innerHTML = data.items.length 
          ? data.items.map(renderAnimeCard).join('') 
          : '<div class="empty-state-container">Не знайдено жодного тайтлу за заданими фільтрами.</div>';
        initCardImagesReveal(cardsCont);
      }

      // 3. Update pagination
      const pagContainer = document.getElementById('paginationContainer');
      if (pagContainer) {
        pagContainer.innerHTML = '';
        if (data.meta.total_pages > 1) {
          const pagEl = renderPagination(data.meta, (newPage) => {
            updateCatalogRoute({ ...currentAnimeQuery, page: newPage });
          });
          if (pagEl) pagContainer.appendChild(pagEl);
        }
      }

      // 4. Update search input & clear button
      const searchInput = document.getElementById('catalogSearchInput');
      const clearSearchBtn = document.getElementById('clearSearchBtn');
      if (searchInput && document.activeElement !== searchInput) {
        searchInput.value = search;
      }
      if (clearSearchBtn) {
        const val = searchInput ? searchInput.value : search;
        clearSearchBtn.hidden = !val;
      }

      // 5. Update year range / legacy year inputs
      const yearFromEl = document.getElementById('yearFromFilter');
      if (yearFromEl && document.activeElement !== yearFromEl) {
        yearFromEl.value = year_from || year || '';
      }
      const yearToEl = document.getElementById('yearToFilter');
      if (yearToEl && document.activeElement !== yearToEl) {
        yearToEl.value = year_to || year || '';
      }

      // Sync custom selects
      selectInstances.genre?.setValue(genre, false);
      selectInstances.format?.setValue(format, false);
      selectInstances.status?.setValue(status, false);
      selectInstances.team?.setValue(team_id, false);
      selectInstances.sort?.setValue(sortField, false);

      // 6. Update sort direction button
      const sortDirectionBtn = document.getElementById('sortDirectionBtn');
      if (sortDirectionBtn) {
        sortDirectionBtn.title = sortDirection === 'asc' ? 'За зростанням (натисніть для зміни)' : 'За спаданням (натисніть для зміни)';
        const icon = sortDirectionBtn.querySelector('i');
        if (icon) icon.className = `bi ${sortDirection === 'asc' ? 'bi-sort-up' : 'bi-sort-down'}`;
      }

      // 7. Update has_releases toggle button
      const hasReleasesBtn = app.querySelector('#animeHasReleasesToggleBtn');
      if (hasReleasesBtn) {
        hasReleasesBtn.className = `catalog-filter-toggle-btn ${has_releases ? 'is-active' : ''}`;
        hasReleasesBtn.setAttribute('aria-pressed', String(has_releases));
        hasReleasesBtn.title = has_releases ? 'Показати всі тайтли' : 'Показати тільки тайтли з наявними релізами';
        hasReleasesBtn.innerHTML = `
          <i class="bi bi-collection-play"></i>
          <span>З релізами</span>
          ${has_releases ? '<i class="bi bi-check-lg"></i>' : ''}
        `;
      }

      // 8. Update active filter chips bar
      const chipsBar = document.getElementById('animeActiveFiltersBar');
      if (chipsBar) {
        const chipsHtml = renderActiveAnimeFilterChips(filterState);
        chipsBar.innerHTML = chipsHtml;
        chipsBar.hidden = !chipsHtml;
      }

      return;
    }

    const activeChipsHtml = renderActiveAnimeFilterChips(filterState);

    app.innerHTML = `
      <div class="view-header">
        <h1 class="view-title">Каталоґ аніме</h1>
      </div>

      <!-- Controls Toolbar -->
      <div class="catalog-toolbar">
        <!-- First row: Results counter + Search + Sort + Has Releases toggle -->
        <div class="toolbar-group toolbar-group-search">
          <div class="catalog-count-badge" title="Знайдено результатів">
            <span class="counter-label">ЗНАЙДЕНО</span>
            <span class="counter-num mono-num">${Number(data.meta.total).toLocaleString('uk-UA')}</span>
          </div>
          <div class="search-field-wrapper">
            <i class="bi bi-search search-field-icon"></i>
            <input type="text" id="catalogSearchInput" class="search-field-input" placeholder="Пошук тайтлу..." value="${escapeHtml(search)}">
            <button type="button" id="clearSearchBtn" class="search-field-clear" title="Очистити"${search ? '' : ' hidden'}><i class="bi bi-x-lg"></i></button>
          </div>
          <div class="sort-control-group">
            <div id="sortSelectContainer"></div>
            <button type="button" id="sortDirectionBtn" class="sort-direction-btn" title="${sortDirection === 'asc' ? 'За зростанням (натисніть для зміни)' : 'За спаданням (натисніть для зміни)'}">
              <i class="bi ${sortDirection === 'asc' ? 'bi-sort-up' : 'bi-sort-down'}"></i>
            </button>
          </div>
          <button type="button" id="animeHasReleasesToggleBtn" class="catalog-filter-toggle-btn ${has_releases ? 'is-active' : ''}" title="${has_releases ? 'Показати всі тайтли' : 'Показати тільки тайтли з наявними релізами'}" aria-pressed="${has_releases}">
            <i class="bi bi-collection-play"></i>
            <span>З релізами</span>
            ${has_releases ? '<i class="bi bi-check-lg"></i>' : ''}
          </button>
        </div>

        <!-- Second row: Primary Filters -->
        <div class="toolbar-group toolbar-group-filters">
          <div class="year-range-group" role="group" aria-label="Діапазон років випуску" title="Діапазон років випуску">
            <i class="bi bi-calendar-range year-range-icon" aria-hidden="true"></i>
            <input type="text" inputmode="numeric" maxlength="4" pattern="(19\\d{2}|20\\d{2}|2100)" autocomplete="off" id="yearFromFilter" class="year-range-input" placeholder="Від" aria-label="Рік випуску від" aria-invalid="false" value="${escapeHtml(year_from || year)}">
            <span class="year-range-sep" aria-hidden="true">–</span>
            <input type="text" inputmode="numeric" maxlength="4" pattern="(19\\d{2}|20\\d{2}|2100)" autocomplete="off" id="yearToFilter" class="year-range-input" placeholder="До" aria-label="Рік випуску до" aria-invalid="false" value="${escapeHtml(year_to || year)}">
          </div>

          <div id="genreFilterContainer"></div>
          <div id="formatFilterContainer"></div>
          <div id="statusFilterContainer"></div>
          <div id="animeTeamFilterContainer"></div>
        </div>
      </div>

      <div id="animeActiveFiltersBar" class="active-filters-bar"${activeChipsHtml ? '' : ' hidden'}>${activeChipsHtml}</div>

      <!-- Catalog Results Layout -->
      <div class="catalog-results">
        ${data.items.length 
          ? `<div id="cardsContainer" class="cards-grid">${data.items.map(renderAnimeCard).join('')}</div>`
          : '<div id="cardsContainer" class="empty-state-container">Не знайдено жодного тайтлу за заданими фільтрами.</div>'
        }

        <!-- Sticky Pagination Container -->
        <div class="pagination-wrap" id="paginationContainer"></div>
      </div>
    `;

    initCardImagesReveal(document.getElementById('cardsContainer'));

    // Render pagination
    const pagContainer = document.getElementById('paginationContainer');
    if (pagContainer) {
      pagContainer.innerHTML = '';
      if (data.meta.total_pages > 1) {
        const pagEl = renderPagination(data.meta, (newPage) => {
          updateCatalogRoute({ ...currentAnimeQuery, page: newPage });
        });
        if (pagEl) pagContainer.appendChild(pagEl);
      }
    }

    // Attach Event Listeners and Initialize Custom Selects
    setupCatalogEventListeners(query, { sortField, sortDirection, year, year_from, year_to, genre, format, status, team_id });

  } catch (err) {
    if (context?.isStale?.() || err?.name === 'AbortError') return;
    app.innerHTML = `<div class="empty-state-container">Помилка завантаження каталогу: ${escapeHtml(err.message)}</div>`;
  }
}

function updateCatalogRoute(newParams) {
  const q = new URLSearchParams();
  Object.entries(newParams).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      q.set(k, String(v).trim());
    }
  });
  window.location.hash = `#/animes${q.toString() ? '?' + q.toString() : ''}`;
}

let isSearchActive = false;
let searchDebounceTimer = null;
let searchOutsideClickHandler = null;

const isValidYearParam = (val) => {
  if (!val) return true;
  if (!/^\d{4}$/.test(val)) return false;
  const num = Number(val);
  return num >= 1900 && num <= 2100;
};

function setupCatalogEventListeners(query, currentValues) {
  selectInstances = {};
  const searchInput = document.getElementById('catalogSearchInput');
  const clearSearchBtn = document.getElementById('clearSearchBtn');
  const yearFromEl = document.getElementById('yearFromFilter');
  const yearToEl = document.getElementById('yearToFilter');
  const genreContainer = document.getElementById('genreFilterContainer');
  const formatContainer = document.getElementById('formatFilterContainer');
  const statusContainer = document.getElementById('statusFilterContainer');
  const teamContainer = document.getElementById('animeTeamFilterContainer');
  const sortContainer = document.getElementById('sortSelectContainer');
  const sortDirectionBtn = document.getElementById('sortDirectionBtn');
  const chipsBar = document.getElementById('animeActiveFiltersBar');

  // Search input with live debounced search and focus preservation
  if (searchInput) {
    if (isSearchActive) {
      searchInput.focus();
      const len = searchInput.value.length;
      searchInput.setSelectionRange(len, len);
    }

    searchInput.addEventListener('input', () => {
      isSearchActive = true;
      const val = searchInput.value;
      if (clearSearchBtn) {
        clearSearchBtn.hidden = !val;
      }
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = setTimeout(() => {
        updateCatalogRoute({ ...currentAnimeQuery, search: val.trim(), page: 1 });
      }, 600);
    });

    if (searchOutsideClickHandler) {
      document.removeEventListener('pointerdown', searchOutsideClickHandler, true);
    }
    searchOutsideClickHandler = (e) => {
      if (!document.getElementById('catalogSearchInput')) {
        isSearchActive = false;
        document.removeEventListener('pointerdown', searchOutsideClickHandler, true);
        searchOutsideClickHandler = null;
        return;
      }
      if (!e.target.closest('.search-field-wrapper')) {
        isSearchActive = false;
      }
    };
    document.addEventListener('pointerdown', searchOutsideClickHandler, true);
  }

  // Clear search button
  if (clearSearchBtn) {
    clearSearchBtn.addEventListener('click', () => {
      isSearchActive = false;
      if (searchInput) searchInput.value = '';
      clearSearchBtn.hidden = true;
      clearTimeout(searchDebounceTimer);
      updateCatalogRoute({ ...currentAnimeQuery, search: '', page: 1 });
      if (searchInput) searchInput.focus();
    });
  }

  // Year range filter (validates 1900..2100, auto-swaps reversed range, clears legacy `year`)
  const handleYearRangeChange = () => {
    let vf = yearFromEl ? yearFromEl.value.trim() : '';
    let vt = yearToEl ? yearToEl.value.trim() : '';
    const fromValid = isValidYearParam(vf);
    const toValid = isValidYearParam(vt);

    if (yearFromEl) yearFromEl.setAttribute('aria-invalid', String(!fromValid));
    if (yearToEl) yearToEl.setAttribute('aria-invalid', String(!toValid));
    if (!fromValid || !toValid) return;

    if (vf && vt && Number(vf) > Number(vt)) {
      [vf, vt] = [vt, vf];
      if (yearFromEl) yearFromEl.value = vf;
      if (yearToEl) yearToEl.value = vt;
    }

    if (vf !== (currentAnimeQuery.year_from || '') || vt !== (currentAnimeQuery.year_to || '')) {
      updateCatalogRoute({ ...currentAnimeQuery, year: '', year_from: vf, year_to: vt, page: 1 });
    }
  };

  [yearFromEl, yearToEl].forEach((el) => {
    if (!el) return;
    el.addEventListener('input', () => {
      const cleaned = el.value.replace(/\D/g, '').slice(0, 4);
      if (el.value !== cleaned) el.value = cleaned;
      if (isValidYearParam(cleaned)) {
        el.setAttribute('aria-invalid', 'false');
      }
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) handleYearRangeChange();
    });
    el.addEventListener('change', handleYearRangeChange);
  });

  // Genre multi-select (searchable)
  if (genreContainer && currentFiltersData?.genres) {
    const genreOptions = [
      { value: '', label: 'Усі жанри' },
      ...currentFiltersData.genres.map((g) => ({ value: g, label: g }))
    ];
    selectInstances.genre = createCustomSelect({
      container: genreContainer,
      id: 'genreSelect',
      options: genreOptions,
      value: currentValues.genre || '',
      multiple: true,
      multiLabel: 'Жанри',
      searchable: true,
      searchPlaceholder: 'Пошук жанру...',
      onChange: (newGenre) => {
        updateCatalogRoute({ ...currentAnimeQuery, genre: newGenre, page: 1 });
      }
    });
  }

  // Format multi-select
  if (formatContainer && currentFiltersData?.formats) {
    const formatOptions = [
      { value: '', label: 'Усі формати' },
      ...currentFiltersData.formats.map((f) => ({ value: f, label: f }))
    ];

    selectInstances.format = createCustomSelect({
      container: formatContainer,
      id: 'formatSelect',
      options: formatOptions,
      value: currentValues.format || '',
      multiple: true,
      multiLabel: 'Формати',
      onChange: (newFormat) => {
        updateCatalogRoute({ ...currentAnimeQuery, format: newFormat, page: 1 });
      }
    });
  }

  // Status multi-select
  if (statusContainer) {
    const statusOptions = [
      { value: '', label: 'Усі статуси' },
      { value: 'ongoing', label: 'Онґоїнґи' },
      { value: 'announced', label: 'Анонси' },
      { value: 'finished', label: 'Завершено' }
    ];

    selectInstances.status = createCustomSelect({
      container: statusContainer,
      id: 'statusSelect',
      options: statusOptions,
      value: currentValues.status || '',
      multiple: true,
      multiLabel: 'Статуси',
      onChange: (newStatus) => {
        updateCatalogRoute({ ...currentAnimeQuery, status: newStatus, page: 1 });
      }
    });
  }

  // Team searchable select
  if (teamContainer && Array.isArray(currentFiltersData?.teams) && currentFiltersData.teams.length > 0) {
    const teamOptions = [
      { value: '', label: 'Усі команди' },
      ...currentFiltersData.teams.map((t) => ({ value: String(t.id), label: t.name }))
    ];
    selectInstances.team = createCustomSelect({
      container: teamContainer,
      id: 'animeTeamSelect',
      options: teamOptions,
      value: currentValues.team_id || '',
      searchable: true,
      searchPlaceholder: 'Пошук команди...',
      onChange: (newTeam) => {
        updateCatalogRoute({ ...currentAnimeQuery, team_id: newTeam, page: 1 });
      }
    });
  }

  // Sort field custom select
  if (sortContainer) {
    const sortOptions = [
      { value: 'updated', label: 'За датою оновлення', icon: 'bi-clock-history' },
      { value: 'created', label: 'За датою створення', icon: 'bi-calendar-plus' },
      { value: 'score', label: 'За рейтингом', icon: 'bi-star' },
      { value: 'year', label: 'За роком', icon: 'bi-calendar-event' },
      { value: 'title', label: 'За назвою', icon: 'bi-sort-alpha-down' }
    ];

    selectInstances.sort = createCustomSelect({
      container: sortContainer,
      id: 'sortSelect',
      options: sortOptions,
      value: currentValues.sortField,
      onChange: (newField) => {
        const rawSortNow = currentAnimeQuery.sort_by || 'updated_desc';
        const [, curDir] = rawSortNow.split('_');
        const targetDir = curDir === 'asc' ? 'asc' : 'desc';
        const newSortBy = `${newField}_${targetDir}`;
        updateCatalogRoute({ ...currentAnimeQuery, sort_by: newSortBy, page: 1 });
      }
    });
  }

  // Sort direction toggle button
  if (sortDirectionBtn) {
    sortDirectionBtn.addEventListener('click', () => {
      const rawSortNow = currentAnimeQuery.sort_by || 'updated_desc';
      const [curField, curDir] = rawSortNow.split('_');
      const nextDirection = curDir === 'asc' ? 'desc' : 'asc';
      const newSortBy = `${curField}_${nextDirection}`;
      updateCatalogRoute({ ...currentAnimeQuery, sort_by: newSortBy, page: 1 });
    });
  }

  // Has releases toggle button
  const hasReleasesBtn = document.getElementById('animeHasReleasesToggleBtn');
  if (hasReleasesBtn) {
    hasReleasesBtn.addEventListener('click', () => {
      const isHasRel = (currentAnimeQuery.has_releases === undefined || currentAnimeQuery.has_releases === '')
        ? true
        : (currentAnimeQuery.has_releases === 'true' || currentAnimeQuery.has_releases === true || currentAnimeQuery.has_releases === '1');
      updateCatalogRoute({ ...currentAnimeQuery, has_releases: isHasRel ? 'false' : '', page: 1 });
    });
  }

  // Active filter chips & reset-all delegation
  if (chipsBar) {
    chipsBar.addEventListener('click', (e) => {
      if (e.target.closest('#animeResetFiltersBtn')) {
        updateCatalogRoute({ sort_by: currentAnimeQuery.sort_by || 'updated_desc', page: 1 });
        return;
      }
      const chip = e.target.closest('.active-filter-chip');
      if (!chip) return;
      const key = chip.dataset.filterKey;
      const val = chip.dataset.filterVal;
      if (key === 'year_range') {
        updateCatalogRoute({ ...currentAnimeQuery, year_from: '', year_to: '', page: 1 });
      } else if (key === 'genre' || key === 'format' || key === 'status') {
        const nextList = (currentAnimeQuery[key] || '')
          .split(',')
          .map((s) => s.trim())
          .filter((s) => s && s !== val);
        updateCatalogRoute({ ...currentAnimeQuery, [key]: nextList.join(','), page: 1 });
      } else {
        updateCatalogRoute({ ...currentAnimeQuery, [key]: '', page: 1 });
      }
    });
  }
}
