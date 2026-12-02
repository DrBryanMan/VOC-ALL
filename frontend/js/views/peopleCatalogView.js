/**
 * People Catalog View
 */

import { Api } from '../api.js';
import { renderPersonCard } from '../components/cards/personCard.js';
import { renderSkeletonGrid } from '../components/cards/skeletonCard.js';
import { renderPagination } from '../components/pagination.js';
import { createCustomSelect } from '../components/select.js';
import { initCardImagesReveal } from '../components/cards/cardUtils.js';

import { escapeHtml } from '../helpers/html.js';

let isPersonSearchActive = false;
let personSearchDebounceTimer = null;

export async function renderPeopleCatalogView(params, query, context = {}) {
  const app = document.getElementById('app');
  const existingCards = app.querySelector('.cards-grid');

  if (existingCards) {
    existingCards.innerHTML = renderSkeletonGrid(20, false);
  } else {
    app.innerHTML = '<div class="ui-spinner spinner-center"></div>';
  }

  try {
    const page = parseInt(query.page || 1, 10);
    const limit = 20;
    const search = query.search || '';
    const role = query.role || '';
    const team_id = query.team_id || '';
    const service_status = query.service_status || '';

    // Sort direction & field
    const rawSort = query.sort_by || 'releases_desc';
    const [rawField, rawOrder] = rawSort.split('_');
    const sortField = ['releases', 'name', 'created'].includes(rawField) ? rawField : 'releases';
    const sortDirection = rawOrder === 'asc' ? 'asc' : 'desc';
    const sort_by = `${sortField}_${sortDirection}`;

    // Parallel fetch of people and filters
    const [data, filters] = await Promise.all([
      Api.getPeopleList({ page, limit, search, role, team_id, service_status, sort_by }),
      Api.getPeopleFilters().catch(() => ({ roles: [], teams: [] })),
    ]);
    if (context?.isStale?.()) return;

    app.innerHTML = `
      <div class="view-header">
        <h1 class="view-title">Учасники та командири</h1>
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
            <input type="text" id="personSearchInput" class="search-field-input" placeholder="Пошук людини чи псевдоніма..." value="${escapeHtml(search)}">
            <button type="button" id="clearSearchBtn" class="search-field-clear" title="Очистити" style="display: ${search ? 'flex' : 'none'};"><i class="bi bi-x-lg"></i></button>
          </div>
        </div>

        <!-- Second group: Role, Team, Service Status, Sort + Direction -->
        <div class="toolbar-group toolbar-group-filters">
          <div id="personRoleFilterContainer"></div>
          <div id="personTeamFilterContainer"></div>
          <div id="personServiceStatusFilterContainer"></div>

          <div class="sort-control-group">
            <div id="personSortSelectContainer"></div>
            <button type="button" id="sortDirectionBtn" class="sort-direction-btn" title="${sortDirection === 'asc' ? 'За зростанням (натисніть для зміни)' : 'За спаданням (натисніть для зміни)'}">
              <i class="bi ${sortDirection === 'asc' ? 'bi-sort-up' : 'bi-sort-down'}"></i>
            </button>
          </div>
        </div>
      </div>

      <!-- Catalog Results Layout -->
      <div class="catalog-results">
        <!-- People Cards Grid -->
        <div class="cards-grid">
          ${data.items.length 
            ? data.items.map(renderPersonCard).join('') 
            : '<div class="empty-state-container">Не знайдено жодної людини за вказаними критеріями.</div>'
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
          updateRoute({ ...query, page: newPage });
        });
        if (pagEl) pagContainer.appendChild(pagEl);
      }
    }

    const searchInput = document.getElementById('personSearchInput');
    const clearSearchBtn = document.getElementById('clearSearchBtn');
    const roleContainer = document.getElementById('personRoleFilterContainer');
    const teamContainer = document.getElementById('personTeamFilterContainer');
    const serviceStatusContainer = document.getElementById('personServiceStatusFilterContainer');
    const sortContainer = document.getElementById('personSortSelectContainer');
    const sortDirectionBtn = document.getElementById('sortDirectionBtn');

    if (searchInput) {
      if (isPersonSearchActive) {
        searchInput.focus();
        const len = searchInput.value.length;
        searchInput.setSelectionRange(len, len);
      }

      searchInput.addEventListener('input', () => {
        isPersonSearchActive = true;
        const val = searchInput.value;
        if (clearSearchBtn) clearSearchBtn.style.display = val ? 'flex' : 'none';
        clearTimeout(personSearchDebounceTimer);
        personSearchDebounceTimer = setTimeout(() => {
          updateRoute({ ...query, search: val.trim(), page: 1 });
        }, 600);
      });

      const handlePointerDown = (e) => {
        if (!e.target.closest('.search-field-wrapper')) {
          isPersonSearchActive = false;
        }
      };
      document.addEventListener('pointerdown', handlePointerDown, { capture: true, once: true });
    }

    if (clearSearchBtn) {
      clearSearchBtn.addEventListener('click', () => {
        isPersonSearchActive = false;
        if (searchInput) searchInput.value = '';
        clearSearchBtn.style.display = 'none';
        clearTimeout(personSearchDebounceTimer);
        updateRoute({ ...query, search: '', page: 1 });
        if (searchInput) searchInput.focus();
      });
    }

    if (roleContainer) {
      const roleOptions = [
        { value: '', label: 'Усі ролі' },
        ...(filters.roles || []).map(r => ({ value: r, label: r }))
      ];

      createCustomSelect({
        container: roleContainer,
        id: 'personRoleSelect',
        options: roleOptions,
        value: role,
        onChange: (newRole) => {
          updateRoute({ ...query, role: newRole, page: 1 });
        }
      });
    }

    if (teamContainer) {
      const teamOptions = [
        { value: '', label: 'Усі команди' },
        ...(filters.teams || []).map(t => ({ value: String(t.id), label: t.name }))
      ];

      createCustomSelect({
        container: teamContainer,
        id: 'personTeamSelect',
        options: teamOptions,
        value: team_id,
        onChange: (newTeamId) => {
          updateRoute({ ...query, team_id: newTeamId, page: 1 });
        }
      });
    }

    if (serviceStatusContainer) {
      createCustomSelect({
        container: serviceStatusContainer,
        id: 'personServiceStatusSelect',
        options: [
          { value: '', label: 'Всі учасники' },
          { value: 'serving', label: 'У лавах ЗСУ' },
          { value: 'fallen', label: 'Вічна пошана' },
        ],
        value: service_status,
        onChange: (newStatus) => {
          updateRoute({ ...query, service_status: newStatus, page: 1 });
        }
      });
    }

    if (sortContainer) {
      const sortOptions = [
        { value: 'releases', label: 'За кількістю робіт' },
        { value: 'name', label: 'За іменем' },
        { value: 'created', label: 'За датою' }
      ];

      createCustomSelect({
        container: sortContainer,
        id: 'personSortSelect',
        options: sortOptions,
        value: sortField,
        onChange: (newField) => {
          const newSortBy = `${newField}_${sortDirection}`;
          updateRoute({ ...query, sort_by: newSortBy, page: 1 });
        }
      });
    }

    if (sortDirectionBtn) {
      sortDirectionBtn.addEventListener('click', () => {
        const nextDirection = sortDirection === 'asc' ? 'desc' : 'asc';
        const newSortBy = `${sortField}_${nextDirection}`;
        updateRoute({ ...query, sort_by: newSortBy, page: 1 });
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
  window.location.hash = `#/people${q.toString() ? '?' + q.toString() : ''}`;
}
