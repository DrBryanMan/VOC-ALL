/**
 * Releases Catalog View
 */

import { Api } from '../api.js';
import { renderReleaseCard } from '../components/cards/releaseCard.js';
import { renderSkeletonGrid } from '../components/cards/skeletonCard.js';
import { renderPagination } from '../components/pagination.js';
import { createCustomSelect } from '../components/select.js';
import { initCardImagesReveal } from '../components/cards/cardUtils.js';

import { escapeHtml } from '../helpers/html.js';

let isRelSearchActive = false;
let relSearchDebounceTimer = null;
let currentQuery = {};
let currentRelFiltersData = null;
let relSelectInstances = {};

function renderActiveReleaseFilterChips(state) {
  const chips = [];
  if (state.status) {
    state.status.split(',').map((s) => s.trim()).filter(Boolean).forEach((s) => {
      chips.push({ key: 'status', val: s, label: `Статус: ${s}` });
    });
  }
  if (state.dub_type) {
    state.dub_type.split(',').map((d) => d.trim()).filter(Boolean).forEach((d) => {
      chips.push({ key: 'dub_type', val: d, label: `Озвучення: ${d}` });
    });
  }
  if (state.team_id) {
    const teamObj = (currentRelFiltersData?.teams || []).find((t) => String(t.id) === String(state.team_id));
    chips.push({ key: 'team_id', val: '', label: `Команда: ${teamObj ? teamObj.name : `#${state.team_id}`}` });
  }
  if (state.sub_filter === 'has_subs') {
    chips.push({ key: 'sub_filter', val: '', label: 'З субтитрами' });
  } else if (state.sub_filter === 'only_subs') {
    chips.push({ key: 'sub_filter', val: '', label: 'Лише субтитри' });
  }
  if (state.has_torrents) {
    chips.push({ key: 'has_torrents', val: '', label: 'З торентами' });
  }
  if (state.has_online) {
    chips.push({ key: 'has_online', val: '', label: 'Онлайн' });
  }
  if (state.is_composite) {
    chips.push({ key: 'is_composite', val: '', label: 'Збірні' });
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
    <button type="button" id="relResetFiltersBtn" class="filter-reset-btn">
      <i class="bi bi-arrow-counterclockwise"></i>
      <span>Скинути все</span>
    </button>
  `;
}

export async function renderReleasesCatalogView(params, query, context = {}) {
  currentQuery = { ...query };
  const app = document.getElementById('app');
  const existingToolbar = app.querySelector('.catalog-toolbar');
  const isAlreadyRendered = Boolean(existingToolbar && document.getElementById('relSearchInput') && context.isSamePath !== false);

  const existingCards = app.querySelector('.cards-grid');
  if (existingCards) {
    existingCards.innerHTML = renderSkeletonGrid(20);
  } else if (!isAlreadyRendered) {
    app.innerHTML = '<div class="ui-spinner spinner-center"></div>';
  }

  try {
    if (!currentRelFiltersData) {
      currentRelFiltersData = await Api.getReleasesFilters();
      if (context?.isStale?.()) return;
    }

    const page = parseInt(query.page || 1, 10);
    const limit = 20;
    const search = query.search || '';
    const status = query.status || '';
    const dub_type = query.dub_type || '';
    const team_id = query.team_id || '';
    const sub_filter = query.sub_filter || '';
    const is_composite = query.is_composite === 'true' || query.is_composite === true || query.is_composite === '1';
    const has_torrents = query.has_torrents === 'true' || query.has_torrents === true || query.has_torrents === '1';
    const has_online = query.has_online === 'true' || query.has_online === true || query.has_online === '1';

    // Sort direction & field
    const rawSort = query.sort_by || 'updated_desc';
    const [rawField, rawOrder] = rawSort.split('_');
    const sortField = ['updated', 'created', 'episodes', 'torrents', 'title'].includes(rawField) ? rawField : 'updated';
    const sortDirection = rawOrder === 'asc' ? 'asc' : 'desc';
    const sort_by = `${sortField}_${sortDirection}`;

    const data = await Api.getReleasesList({
      page,
      limit,
      search,
      status,
      dub_type: dub_type || undefined,
      team_id: team_id || undefined,
      sort_by,
      sub_filter,
      has_torrents: has_torrents ? 'true' : undefined,
      has_online: has_online ? 'true' : undefined,
      is_composite: is_composite ? 'true' : undefined,
    });
    if (context?.isStale?.()) return;

    const filterState = { search, status, dub_type, team_id, sub_filter, has_torrents, has_online, is_composite };

    if (isAlreadyRendered) {
      // 1. Update counter
      const counterNum = app.querySelector('.catalog-count-badge .counter-num');
      if (counterNum) {
        counterNum.textContent = Number(data.meta.total).toLocaleString('uk-UA');
      }

      // 2. Update cards grid
      const cardsGrid = app.querySelector('.cards-grid');
      if (cardsGrid) {
        cardsGrid.innerHTML = data.items.length 
          ? data.items.map((item, idx) => renderReleaseCard(item, idx)).join('') 
          : '<div class="empty-state-container">Не знайдено жодного релізу.</div>';
        initCardImagesReveal(cardsGrid);
      }

      // 3. Update pagination
      const pagContainer = document.getElementById('paginationContainer');
      if (pagContainer) {
        pagContainer.innerHTML = '';
        if (data.meta.total_pages > 1) {
          const pagEl = renderPagination(data.meta, (newPage) => {
            updateRoute({ ...currentQuery, page: newPage });
          });
          if (pagEl) pagContainer.appendChild(pagEl);
        }
      }

      // 4. Update search input & clear button
      const searchInput = document.getElementById('relSearchInput');
      const clearSearchBtn = document.getElementById('clearSearchBtn');
      if (searchInput && document.activeElement !== searchInput) {
        searchInput.value = search;
      }
      if (clearSearchBtn) {
        const val = searchInput ? searchInput.value : search;
        clearSearchBtn.style.display = val ? 'flex' : 'none';
      }

      // Sync custom selects
      relSelectInstances.status?.setValue(status, false);
      relSelectInstances.dubType?.setValue(dub_type, false);
      relSelectInstances.team?.setValue(team_id, false);
      relSelectInstances.sort?.setValue(sortField, false);

      // 5. Update filter toggle buttons
      app.querySelectorAll('.segmented-control [data-sub]').forEach(btn => {
        const isActive = (btn.getAttribute('data-sub') || '') === (sub_filter || '');
        btn.classList.toggle('active', isActive);
        btn.setAttribute('aria-pressed', String(isActive));
      });

      const togglePairs = [
        ['relTorrentsToggleBtn', has_torrents],
        ['relOnlineToggleBtn', has_online],
        ['relCompositeToggleBtn', is_composite],
      ];
      togglePairs.forEach(([id, isActive]) => {
        const btn = document.getElementById(id);
        if (btn) {
          btn.classList.toggle('is-active', isActive);
          btn.setAttribute('aria-pressed', String(isActive));
        }
      });

      const sortDirBtn = document.getElementById('sortDirectionBtn');
      if (sortDirBtn) {
        sortDirBtn.title = sortDirection === 'asc' ? 'За зростанням (натисніть для зміни)' : 'За спаданням (натисніть для зміни)';
        const icon = sortDirBtn.querySelector('i');
        if (icon) icon.className = `bi ${sortDirection === 'asc' ? 'bi-sort-up' : 'bi-sort-down'}`;
      }

      const chipsBar = document.getElementById('relActiveFiltersBar');
      if (chipsBar) {
        const chipsHtml = renderActiveReleaseFilterChips(filterState);
        chipsBar.innerHTML = chipsHtml;
        chipsBar.hidden = !chipsHtml;
      }

      return;
    }

    const activeChipsHtml = renderActiveReleaseFilterChips(filterState);

    app.innerHTML = `
      <div class="view-header">
        <h1 class="view-title">Каталоґ релізів</h1>
      </div>

      <!-- Controls Toolbar -->
      <div class="catalog-toolbar">
        <!-- First row: Results counter + Search + Sort + Subtitles & Source toggles -->
        <div class="toolbar-group toolbar-group-search">
          <div class="catalog-count-badge" title="Знайдено результатів">
            <span class="counter-label">ЗНАЙДЕНО</span>
            <span class="counter-num mono-num">${Number(data.meta.total).toLocaleString('uk-UA')}</span>
          </div>
          <div class="search-field-wrapper">
            <i class="bi bi-search search-field-icon"></i>
            <input type="text" id="relSearchInput" class="search-field-input" placeholder="Пошук релізу..." value="${escapeHtml(search)}">
            <button type="button" id="clearSearchBtn" class="search-field-clear" title="Очистити" style="display: ${search ? 'flex' : 'none'};"><i class="bi bi-x-lg"></i></button>
          </div>

          <div class="sort-control-group">
            <div id="relSortSelectContainer"></div>
            <button type="button" id="sortDirectionBtn" class="sort-direction-btn" title="${sortDirection === 'asc' ? 'За зростанням (натисніть для зміни)' : 'За спаданням (натисніть для зміни)'}">
              <i class="bi ${sortDirection === 'asc' ? 'bi-sort-up' : 'bi-sort-down'}"></i>
            </button>
          </div>

          <div class="segmented-control" role="group" aria-label="Фільтр за субтитрами">
            <button type="button" class="segmented-btn ${!sub_filter ? 'active' : ''}" data-sub="" title="Усі релізи" aria-label="Усі релізи" aria-pressed="${!sub_filter}">
              <span>Всі</span>
            </button>
            <button type="button" class="segmented-btn icon-only ${sub_filter === 'has_subs' ? 'active' : ''}" data-sub="has_subs" title="Релізи з наявністю субтитрів" aria-label="Релізи з субтитрами" aria-pressed="${sub_filter === 'has_subs'}">
              <i class="bi bi-badge-cc" aria-hidden="true"></i>
            </button>
            <button type="button" class="segmented-btn icon-only ${sub_filter === 'only_subs' ? 'active' : ''}" data-sub="only_subs" title="Релізи лише з субтитрами (без озвучки)" aria-label="Релізи лише з субтитрами" aria-pressed="${sub_filter === 'only_subs'}">
              <i class="bi bi-chat-left-text" aria-hidden="true"></i>
            </button>
          </div>

          <button type="button" id="relTorrentsToggleBtn" class="catalog-filter-toggle-btn ${has_torrents ? 'is-active' : ''}" title="Релізи з торент-посиланнями" aria-pressed="${has_torrents}">
            <i class="bi bi-magnet"></i>
            <span>Торенти</span>
          </button>

          <button type="button" id="relOnlineToggleBtn" class="catalog-filter-toggle-btn ${has_online ? 'is-active' : ''}" title="Релізи з онлайн-переглядом" aria-pressed="${has_online}">
            <i class="bi bi-play-btn"></i>
            <span>Онлайн</span>
          </button>

          <button type="button" id="relCompositeToggleBtn" class="catalog-filter-toggle-btn ${is_composite ? 'is-active' : ''}" title="${is_composite ? 'Показати всі релізи' : 'Показати тільки збірні релізи (прив\'язані до 2+ тайтлів)'}" aria-pressed="${is_composite}">
            <i class="bi bi-collection"></i>
            <span>Збірні</span>
          </button>
        </div>

        <!-- Second row: Status multi-filter, Dub type, Team -->
        <div class="toolbar-group toolbar-group-filters">
          <div id="relStatusFilterContainer"></div>
          <div id="relDubTypeFilterContainer"></div>
          <div id="relTeamFilterContainer"></div>
        </div>
      </div>

      <div id="relActiveFiltersBar" class="active-filters-bar"${activeChipsHtml ? '' : ' hidden'}>${activeChipsHtml}</div>

      <!-- Catalog Results Layout -->
      <div class="catalog-results">
        <!-- Releases Cards Grid -->
        <div class="cards-grid">
          ${data.items.length 
            ? data.items.map((item, idx) => renderReleaseCard(item, idx)).join('') 
            : '<div class="empty-state-container">Не знайдено жодного релізу.</div>'
          }
        </div>

        <!-- Sticky Pagination Container -->
        <div class="pagination-wrap" id="paginationContainer"></div>
      </div>
    `;

    initCardImagesReveal(app.querySelector('.cards-grid'));

    const pagContainer = document.getElementById('paginationContainer');
    if (pagContainer) {
      pagContainer.innerHTML = '';
      if (data.meta.total_pages > 1) {
        const pagEl = renderPagination(data.meta, (newPage) => {
          updateRoute({ ...currentQuery, page: newPage });
        });
        if (pagEl) pagContainer.appendChild(pagEl);
      }
    }

    relSelectInstances = {};
    const searchInput = document.getElementById('relSearchInput');
    const clearSearchBtn = document.getElementById('clearSearchBtn');
    const statusContainer = document.getElementById('relStatusFilterContainer');
    const dubTypeContainer = document.getElementById('relDubTypeFilterContainer');
    const teamContainer = document.getElementById('relTeamFilterContainer');
    const sortContainer = document.getElementById('relSortSelectContainer');
    const sortDirectionBtn = document.getElementById('sortDirectionBtn');
    const chipsBar = document.getElementById('relActiveFiltersBar');

    if (searchInput) {
      if (isRelSearchActive) {
        searchInput.focus();
        const len = searchInput.value.length;
        searchInput.setSelectionRange(len, len);
      }

      searchInput.addEventListener('input', () => {
        isRelSearchActive = true;
        const val = searchInput.value;
        if (clearSearchBtn) {
          clearSearchBtn.style.display = val ? 'flex' : 'none';
        }
        clearTimeout(relSearchDebounceTimer);
        relSearchDebounceTimer = setTimeout(() => {
          updateRoute({ ...currentQuery, search: val.trim(), page: 1 });
        }, 600);
      });

      const handlePointerDown = (e) => {
        if (!e.target.closest('.search-field-wrapper')) {
          isRelSearchActive = false;
        }
      };
      document.addEventListener('pointerdown', handlePointerDown, { capture: true, once: true });
    }

    if (clearSearchBtn) {
      clearSearchBtn.addEventListener('click', () => {
        isRelSearchActive = false;
        if (searchInput) searchInput.value = '';
        clearSearchBtn.style.display = 'none';
        clearTimeout(relSearchDebounceTimer);
        updateRoute({ ...currentQuery, search: '', page: 1 });
        if (searchInput) searchInput.focus();
      });
    }

    if (statusContainer) {
      const statusList = currentRelFiltersData?.statuses?.length
        ? currentRelFiltersData.statuses
        : ['Завершено', 'В процесі', 'Відкладено', 'Закинуто'];
      const statusOptions = [
        { value: '', label: 'Усі статуси' },
        ...statusList.map((s) => ({ value: s, label: s }))
      ];

      relSelectInstances.status = createCustomSelect({
        container: statusContainer,
        id: 'relStatusSelect',
        options: statusOptions,
        value: status,
        multiple: true,
        multiLabel: 'Статуси',
        onChange: (newStatus) => {
          updateRoute({ ...currentQuery, status: newStatus, page: 1 });
        }
      });
    }

    if (dubTypeContainer && Array.isArray(currentRelFiltersData?.dub_types) && currentRelFiltersData.dub_types.length > 0) {
      const dubOptions = [
        { value: '', label: 'Усі озвучення' },
        ...currentRelFiltersData.dub_types.map((d) => ({ value: d, label: d }))
      ];
      relSelectInstances.dubType = createCustomSelect({
        container: dubTypeContainer,
        id: 'relDubTypeSelect',
        options: dubOptions,
        value: dub_type,
        multiple: true,
        multiLabel: 'Озвучення',
        searchable: true,
        searchPlaceholder: 'Пошук формату озвучення...',
        onChange: (newDub) => {
          updateRoute({ ...currentQuery, dub_type: newDub, page: 1 });
        }
      });
    }

    if (teamContainer && Array.isArray(currentRelFiltersData?.teams) && currentRelFiltersData.teams.length > 0) {
      const teamOptions = [
        { value: '', label: 'Усі команди' },
        ...currentRelFiltersData.teams.map((t) => ({ value: String(t.id), label: t.name }))
      ];
      relSelectInstances.team = createCustomSelect({
        container: teamContainer,
        id: 'relTeamSelect',
        options: teamOptions,
        value: team_id,
        searchable: true,
        searchPlaceholder: 'Пошук команди...',
        onChange: (newTeam) => {
          updateRoute({ ...currentQuery, team_id: newTeam, page: 1 });
        }
      });
    }

    if (sortContainer) {
      const sortOptions = [
        { value: 'updated', label: 'За датою оновлення', icon: 'bi-clock-history' },
        { value: 'created', label: 'За датою створення', icon: 'bi-calendar-plus' },
        { value: 'episodes', label: 'За оновленням епізодів', icon: 'bi-film' },
        { value: 'torrents', label: 'За торентами', icon: 'bi-magnet' },
        { value: 'title', label: 'За назвою', icon: 'bi-sort-alpha-down' }
      ];

      relSelectInstances.sort = createCustomSelect({
        container: sortContainer,
        id: 'relSortSelect',
        options: sortOptions,
        value: sortField,
        onChange: (newField) => {
          let targetDirection = sortDirection;
          if (newField === 'title' && sortField !== 'title') {
            targetDirection = 'asc';
          } else if (newField !== 'title' && sortField === 'title') {
            targetDirection = 'desc';
          }
          const newSortBy = `${newField}_${targetDirection}`;
          updateRoute({ ...currentQuery, sort_by: newSortBy, page: 1 });
        }
      });
    }

    const subFilterBtns = app.querySelectorAll('.segmented-control [data-sub]');
    subFilterBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const targetSub = btn.getAttribute('data-sub');
        const activeSub = currentQuery.sub_filter || '';
        // Toggle behavior: clicking active filter deactivates it
        if (targetSub && targetSub === activeSub) {
          updateRoute({ ...currentQuery, sub_filter: '', page: 1 });
        } else {
          updateRoute({ ...currentQuery, sub_filter: targetSub, page: 1 });
        }
      });
    });

    if (sortDirectionBtn) {
      sortDirectionBtn.addEventListener('click', () => {
        const rawSortNow = currentQuery.sort_by || 'updated_desc';
        const [rawFieldNow, rawOrderNow] = rawSortNow.split('_');
        const curField = ['updated', 'created', 'episodes', 'torrents', 'title'].includes(rawFieldNow) ? rawFieldNow : 'updated';
        const nextDirection = rawOrderNow === 'asc' ? 'desc' : 'asc';
        const newSortBy = `${curField}_${nextDirection}`;
        updateRoute({ ...currentQuery, sort_by: newSortBy, page: 1 });
      });
    }

    const torrentsToggleBtn = document.getElementById('relTorrentsToggleBtn');
    if (torrentsToggleBtn) {
      torrentsToggleBtn.addEventListener('click', () => {
        const isT = currentQuery.has_torrents === 'true' || currentQuery.has_torrents === true || currentQuery.has_torrents === '1';
        updateRoute({ ...currentQuery, has_torrents: isT ? '' : 'true', page: 1 });
      });
    }

    const onlineToggleBtn = document.getElementById('relOnlineToggleBtn');
    if (onlineToggleBtn) {
      onlineToggleBtn.addEventListener('click', () => {
        const isO = currentQuery.has_online === 'true' || currentQuery.has_online === true || currentQuery.has_online === '1';
        updateRoute({ ...currentQuery, has_online: isO ? '' : 'true', page: 1 });
      });
    }

    const compositeToggleBtn = document.getElementById('relCompositeToggleBtn');
    if (compositeToggleBtn) {
      compositeToggleBtn.addEventListener('click', () => {
        const isComp = currentQuery.is_composite === 'true' || currentQuery.is_composite === true || currentQuery.is_composite === '1';
        updateRoute({ ...currentQuery, is_composite: isComp ? '' : 'true', page: 1 });
      });
    }

    if (chipsBar) {
      chipsBar.addEventListener('click', (e) => {
        if (e.target.closest('#relResetFiltersBtn')) {
          updateRoute({ sort_by: currentQuery.sort_by || 'updated_desc', page: 1 });
          return;
        }
        const chip = e.target.closest('.active-filter-chip');
        if (!chip) return;
        const key = chip.dataset.filterKey;
        const val = chip.dataset.filterVal;
        if (key === 'status' || key === 'dub_type') {
          const nextList = (currentQuery[key] || '')
            .split(',')
            .map((s) => s.trim())
            .filter((s) => s && s !== val);
          updateRoute({ ...currentQuery, [key]: nextList.join(','), page: 1 });
        } else {
          updateRoute({ ...currentQuery, [key]: '', page: 1 });
        }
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
  window.location.hash = `#/releases${q.toString() ? '?' + q.toString() : ''}`;
}
