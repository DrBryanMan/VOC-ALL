/**
 * Admin Releases Table View (Notion Database style)
 * Modern ECMAScript module.
 */

import { Api } from '../../api.js';
import { escapeHtml } from '../detailsUtils.js';
import { escapeAttr, showToast } from '../../components/animeForm.js';
import { openReleaseEditModal } from '../../components/releaseForm.js';
import { openPosterPreviewModal } from '../../components/posterModals.js';
import {
  WERE_WATCH_PLATFORMS,
  getParticipantRoleMeta,
  getWebsiteLabelFromUrl,
  formatVoiceCount,
  formatVoiceCountHtml,
  filterLegacyDubInfo,
} from '../../helpers/metaOptions.js';

let tableAbortController = null;

function normalizeWatchItem(item) {
  if (!item) return null;
  const name = typeof item === 'object' ? (item.name || '') : String(item);
  if (!name.trim()) return null;
  let color = typeof item === 'object' && item.color ? item.color : null;
  if (!color) {
    const found = WERE_WATCH_PLATFORMS.find(p => p.name.toLowerCase() === name.trim().toLowerCase());
    color = found ? found.color : 'blue';
  }
  return { name: name.trim(), color };
}

const STORAGE_KEY_COLUMNS = 'voc_notion_releases_columns_v3';
const STORAGE_KEY_WIDTHS = 'voc_notion_releases_col_widths_v3';
const STORAGE_KEY_CALCS = 'voc_notion_releases_calcs_v3';
const STORAGE_KEY_SORT = 'voc_notion_releases_sort_v3';
const STORAGE_KEY_FILTERS = 'voc_notion_releases_filters_v1';
const STORAGE_KEY_PRESETS = 'voc_notion_releases_presets_v1';
const STORAGE_KEY_ACTIVE_PRESET = 'voc_notion_releases_active_preset_v1';

// Default built-in presets
const SYSTEM_PRESETS = [
  {
    id: 'sys_all',
    name: 'Всі релізи',
    icon: 'bi-grid',
    isSystem: true,
    filters: [],
    sortField: 'id',
    sortOrder: 'desc',
  },
  {
    id: 'sys_inprogress',
    name: 'Онґоїнґи (В процесі)',
    icon: 'bi-play-circle',
    isSystem: true,
    filters: [{ field: 'status', operator: 'equals', value: 'В процесі' }],
    sortField: 'last_edited',
    sortOrder: 'desc',
  },
  {
    id: 'sys_completed',
    name: 'Завершені релізи',
    icon: 'bi-check-circle',
    isSystem: true,
    filters: [{ field: 'status', operator: 'equals', value: 'Завершено' }],
    sortField: 'end_date',
    sortOrder: 'desc',
  },
  {
    id: 'sys_problems',
    name: 'З проблемами',
    icon: 'bi-exclamation-triangle',
    isSystem: true,
    filters: [{ field: 'problems', operator: 'is_not_empty' }],
    sortField: 'id',
    sortOrder: 'desc',
  },
  {
    id: 'sys_subs_only',
    name: 'Тільки субтитри',
    icon: 'bi-chat-dots',
    isSystem: true,
    filters: [
      { field: 'dub_info', operator: 'is_empty' },
      { field: 'sub_info', operator: 'is_not_empty' },
    ],
    sortField: 'id',
    sortOrder: 'desc',
  },
];

// Default column widths in pixels
const DEFAULT_COL_WIDTHS = {
  poster: 50,
  title: 280,
  team: 180,
  episodes: 90,
  episodes_sub: 100,
  total_episodes: 90,
  status: 120,
  start_date: 110,
  end_date: 110,
  period: 170,
  dub_info: 150,
  sub_info: 120,
  title_rel: 220,
  voices: 180,
  translators: 160,
  other_participants: 200,
  problems: 150,
  torrents: 120,
  were_watch: 160,
  sitelink: 135,
  fexlink: 135,
  is_composite: 100,
  id: 70,
  created_time: 120,
  last_edited: 120,
};

// Standard properties catalogue
const ALL_PROPERTIES = [
  { id: 'poster', label: 'Постер', icon: 'bi-paperclip', defaultVisible: true, defaultPinned: false, type: 'poster' },
  { id: 'title', label: 'Назва релізу', icon: 'bi-type', defaultVisible: true, defaultPinned: true, primary: true, type: 'title' },
  { id: 'team', label: 'Команда', icon: 'bi-people', defaultVisible: true, defaultPinned: false, type: 'team' },
  { id: 'episodes', label: 'Кількість', icon: 'bi-list-ol', defaultVisible: true, defaultPinned: false, type: 'episodes' },
  { id: 'episodes_sub', label: 'Кількість суб', icon: 'bi-pencil', defaultVisible: true, defaultPinned: false, type: 'episodes_sub' },
  { id: 'total_episodes', label: 'Загально', icon: 'bi-list-check', defaultVisible: true, defaultPinned: false, type: 'total_episodes' },
  { id: 'status', label: 'Статус', icon: 'bi-brightness-high', defaultVisible: true, defaultPinned: false, type: 'status' },
  { id: 'start_date', label: 'Початок', icon: 'bi-calendar-event', defaultVisible: true, defaultPinned: false, type: 'start_date' },
  { id: 'end_date', label: 'Кінець', icon: 'bi-calendar-check', defaultVisible: true, defaultPinned: false, type: 'end_date' },
  { id: 'period', label: 'Період', icon: 'bi-calendar3', defaultVisible: false, defaultPinned: false, type: 'period' },
  { id: 'dub_info', label: 'Озвучка', icon: 'bi-mic', defaultVisible: true, defaultPinned: false, type: 'dub_info' },
  { id: 'sub_info', label: 'Саби', icon: 'bi-chat-dots', defaultVisible: true, defaultPinned: false, type: 'sub_info' },
  { id: 'title_rel', label: 'Тайтл', icon: 'bi-arrow-up-right', defaultVisible: true, defaultPinned: false, type: 'title_rel' },
  { id: 'voices', label: 'Озвучення', icon: 'bi-mic-fill', defaultVisible: true, defaultPinned: false, type: 'voices' },
  { id: 'translators', label: 'Переклад', icon: 'bi-pencil-square', defaultVisible: false, defaultPinned: false, type: 'translators' },
  { id: 'other_participants', label: 'Інші учасники', icon: 'bi-person-gear', defaultVisible: false, defaultPinned: false, type: 'other_participants' },
  { id: 'problems', label: 'Проблеми', icon: 'bi-exclamation-triangle', defaultVisible: false, defaultPinned: false, type: 'problems' },
  { id: 'torrents', label: 'Торренти', icon: 'bi-magnet', defaultVisible: false, defaultPinned: false, type: 'torrents' },
  { id: 'were_watch', label: 'Де дивитись', icon: 'bi-globe', defaultVisible: false, defaultPinned: false, type: 'were_watch' },
  { id: 'sitelink', label: 'Сайт релізу', icon: 'bi-link-45deg', defaultVisible: false, defaultPinned: false, type: 'sitelink' },
  { id: 'fexlink', label: 'FEX / Толока', icon: 'bi-cloud-arrow-down', defaultVisible: false, defaultPinned: false, type: 'fexlink' },
  { id: 'is_composite', label: 'Збірний', icon: 'bi-collection', defaultVisible: false, defaultPinned: false, type: 'is_composite' },
  { id: 'id', label: 'ID', icon: 'bi-hash', defaultVisible: false, defaultPinned: false, type: 'id' },
  { id: 'created_time', label: 'Створено', icon: 'bi-clock', defaultVisible: false, defaultPinned: false, type: 'created_time' },
  { id: 'last_edited', label: 'Оновлено', icon: 'bi-clock-history', defaultVisible: false, defaultPinned: false, type: 'last_edited' },
];

export function renderReleasesTableTab(container) {
  if (tableAbortController) {
    tableAbortController.abort();
  }
  tableAbortController = new AbortController();
  const { signal: tableSignal } = tableAbortController;
  document.getElementById('dbCalcMenu')?.remove();
  document.getElementById('dbCellOverflowPopover')?.remove();

  // State initialization
  let columns = loadColumnsConfig();
  let colWidths = loadColWidths();
  const initialSort = loadSortConfig();
  let sortField = initialSort.field;
  let sortOrder = initialSort.order;
  let searchQuery = '';
  let activeFilters = loadSavedFilters();
  let customPresets = loadPresetsConfig();
  let activePresetId = loadActivePresetId();
  let tableData = { items: [], meta: { total: 0, total_pages: 1 } };
  let metaOptions = { teams: [], dub_options: [], sub_options: [], watch_options: [], statuses: [] };
  let calculationModes = loadCalculationModes();
  let isPropsPopoverOpen = false;
  let isFilterPopoverOpen = false;
  let isPresetsPopoverOpen = false;

  function normalizeColumnsOrder() {
    const visiblePinned = columns.filter(c => c.visible && c.pinned);
    const visibleUnpinned = columns.filter(c => c.visible && !c.pinned);
    const hidden = columns.filter(c => !c.visible);
    columns = [...visiblePinned, ...visibleUnpinned, ...hidden];
  }
  normalizeColumnsOrder();

  function getColWidth(colId) {
    return colWidths[colId] || DEFAULT_COL_WIDTHS[colId] || 120;
  }

  function getOrderedVisibleCols() {
    const visible = columns.filter(c => c.visible);
    const pinned = visible.filter(c => c.pinned);
    const unpinned = visible.filter(c => !c.pinned);
    return [...pinned, ...unpinned];
  }

  function computePinnedOffsets(visibleCols) {
    let left = 0;
    const offsets = {};
    let lastPinnedId = null;
    visibleCols.forEach(col => {
      if (col.pinned) {
        offsets[col.id] = left;
        left += getColWidth(col.id);
        lastPinnedId = col.id;
      }
    });
    return { offsets, lastPinnedId, totalPinnedWidth: left };
  }

  // Render initial base structure
  container.innerHTML = `
    <div class="admin-section-header">
      <div class="db-header-row">
        <div>
          <h2 class="admin-section-title">Таблиця релізів</h2>
          <p class="admin-section-desc">База даних релізів VOC-ALL у форматі Notion з налаштуванням полів, закріпленням колонок, зміною ширини та гнучкою фільтрацією.</p>
        </div>
      </div>
    </div>

    <div class="releases-db-container" id="releasesDbContainer">
      <!-- Toolbar -->
      <div class="db-toolbar">
        <div class="db-toolbar-left">
          <button type="button" id="dbSidebarToggleBtn" class="db-action-btn" title="Згорнути/розгорнути бічну панель (Ctrl+B / Alt+S)">
            <i class="bi bi-layout-sidebar"></i>
          </button>

          <div class="db-count-badge" id="dbTotalBadge" title="Загальна кількість релізів">
            <span>COUNT</span>
            <span class="mono-num" id="dbTotalCount">...</span>
          </div>

          <div class="db-search-box">
            <i class="bi bi-search db-search-icon"></i>
            <input type="text" id="dbSearchInput" class="db-search-input" placeholder="Пошук релізу, команди, тайтлу...">
            <button type="button" id="dbSearchClear" class="db-search-clear" style="display:none;" title="Очистити"><i class="bi bi-x-lg"></i></button>
          </div>

          <div style="position: relative;">
            <button type="button" id="dbPresetsBtn" class="db-action-btn" title="Пресети збережених фільтрів">
              <i class="bi bi-bookmark-star"></i>
              <span id="dbActivePresetLabel">Всі релізи</span>
              <i class="bi bi-chevron-down" style="font-size: 10px; margin-left: 2px;"></i>
            </button>
            <div id="dbPresetsPopoverSlot"></div>
          </div>

          <div style="position: relative;">
            <button type="button" id="dbFilterToggleBtn" class="db-action-btn" title="Фільтрація релізів">
              <i class="bi bi-funnel"></i>
              <span>Фільтри</span>
              <span class="db-btn-badge" id="dbFilterCountBadge" style="display:none;">0</span>
            </button>
            <div id="dbFilterPopoverSlot"></div>
          </div>

          <div style="position: relative;">
            <button type="button" id="dbPropertiesBtn" class="db-action-btn" title="Налаштування видимості полів">
              <i class="bi bi-sliders"></i>
              <span>Властивості</span>
            </button>
            <div id="dbPropertiesPopoverSlot"></div>
          </div>

          <button type="button" id="dbResetColWidthsBtn" class="db-action-btn" title="Скинути ширину всіх колонок до стандартної">
            <i class="bi bi-arrow-counterclockwise"></i>
          </button>
        </div>

        <div class="db-toolbar-right">
          <button type="button" id="dbExportBtn" class="db-action-btn" title="Експортувати поточні видимі дані у CSV">
            <i class="bi bi-download"></i>
            <span>Експорт</span>
          </button>
          <button type="button" id="dbNewReleaseBtn" class="db-action-btn db-action-btn-primary" title="Створити новий реліз">
            <i class="bi bi-plus-lg"></i>
            <span>Новий реліз</span>
          </button>
        </div>
      </div>

      <!-- Active Filters Pills Bar -->
      <div class="db-filters-bar" id="dbFiltersBar" style="display:none;"></div>

      <!-- Table Scrollable Area -->
      <div class="db-table-wrapper" id="dbTableWrapper">
        <table class="db-table" id="dbTable">
          <colgroup id="dbColGroup"></colgroup>
          <thead id="dbTableHead"></thead>
          <tbody id="dbTableBody">
            <tr><td colspan="15" style="text-align: center; padding: 48px;"><div class="ui-spinner"></div></td></tr>
          </tbody>
          <tfoot id="dbTableFoot"></tfoot>
        </table>
      </div>
    </div>
  `;

  // Load metadata options asynchronously
  Api.adminGetReleasesTableMeta().then((meta) => {
    if (meta) metaOptions = meta;
  }).catch((err) => console.warn('Could not load table meta:', err));

  // Fetch and render data
  async function loadData() {
    const tbody = document.getElementById('dbTableBody');
    if (tbody && tableData.items.length === 0) {
      tbody.innerHTML = '<tr><td colspan="20" style="text-align: center; padding: 48px;"><div class="ui-spinner"></div></td></tr>';
    }

    try {
      const payload = {
        sort_field: sortField,
        sort_order: sortOrder,
        search: searchQuery || undefined,
        filters: activeFilters,
      };

      const res = await Api.adminGetReleasesTable(payload);
      tableData = res;
      renderTable();
      renderCalculations();
      updateTotalBadge(res.meta.total);
      updatePresetsUI();
    } catch (err) {
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="20" class="db-table-error-cell"><i class="bi bi-exclamation-triangle"></i> Помилка: ${escapeHtml(err.message)}</td></tr>`;
      }
    }
  }

  function updateTotalBadge(total) {
    const el = document.getElementById('dbTotalCount');
    if (el) {
      el.textContent = Number(total).toLocaleString('uk-UA');
    }
  }

  // Render Table Grid
  function renderTable() {
    const table = document.getElementById('dbTable');
    const thead = document.getElementById('dbTableHead');
    const tbody = document.getElementById('dbTableBody');
    const colGroup = document.getElementById('dbColGroup');
    if (!table || !thead || !tbody) return;

    const visibleCols = getOrderedVisibleCols();
    const { offsets, lastPinnedId } = computePinnedOffsets(visibleCols);

    const totalTableWidth = visibleCols.reduce((sum, col) => sum + getColWidth(col.id), 0);
    table.style.width = `${totalTableWidth}px`;
    table.style.minWidth = '100%';

    // Render ColGroup for exact column widths
    if (colGroup) {
      colGroup.innerHTML = visibleCols.map(col => `
        <col data-col-id="${col.id}" style="width: ${getColWidth(col.id)}px;">
      `).join('');
    }

    // Table Header
    thead.innerHTML = `
      <tr>
        ${visibleCols.map(col => {
          const isPinned = !!col.pinned;
          const isLastPinned = isPinned && col.id === lastPinnedId;
          const pinnedClass = isPinned ? (isLastPinned ? 'db-col-pinned db-col-pinned-last' : 'db-col-pinned') : '';
          const stickyStyle = isPinned ? `left: ${offsets[col.id]}px;` : '';
          const colW = getColWidth(col.id);
          const isSorted = sortField === col.id;
          const sortIcon = isSorted
            ? (sortOrder === 'asc' ? 'bi-sort-up' : 'bi-sort-down')
            : 'bi-arrow-down-up';
          const sortTitle = isSorted
            ? (sortOrder === 'asc' ? 'Сортування: за зростанням (клацніть для зворотного сортування)' : 'Сортування: за спаданням (клацніть для зворотного сортування)')
            : `Сортувати за «${escapeHtml(col.label)}»`;

          return `
            <th data-col-id="${col.id}" class="${pinnedClass}" style="width: ${colW}px; min-width: ${colW}px; max-width: ${colW}px; ${stickyStyle}">
              <div class="db-th-content" data-sort-trigger="${col.id}" title="${sortTitle}">
                <div class="db-th-left">
                  <i class="bi ${col.icon} db-th-icon"></i>
                  <span>${escapeHtml(col.label)}</span>
                </div>
                <div class="db-th-right">
                  <button type="button" class="db-th-pin-btn ${isPinned ? 'is-pinned' : ''}" data-pin-id="${col.id}" title="${isPinned ? 'Відкріпити стовпець' : 'Закріпити стовпець'}">
                    <i class="bi ${isPinned ? 'bi-pin-fill' : 'bi-pin-angle'}"></i>
                  </button>
                  <i class="bi ${sortIcon} db-th-sort-icon ${isSorted ? 'is-active' : ''}"></i>
                </div>
              </div>
              <div class="db-col-resizer" data-resizer-col="${col.id}" title="Потягніть для зміни ширини або двічі клацніть для автопідбору"></div>
            </th>
          `;
        }).join('')}
      </tr>
    `;

    // Bind sort clicks
    thead.querySelectorAll('[data-sort-trigger]').forEach(trigger => {
      trigger.addEventListener('click', (e) => {
        if (e.target.closest('.db-th-pin-btn') || e.target.closest('.db-col-resizer')) {
          return;
        }
        e.stopPropagation();
        const colId = trigger.getAttribute('data-sort-trigger');
        if (sortField === colId) {
          sortOrder = sortOrder === 'asc' ? 'desc' : 'asc';
        } else {
          sortField = colId;
          const descFirstCols = ['id', 'created_time', 'last_edited', 'start_date', 'end_date', 'period', 'episodes', 'episodes_sub', 'total_episodes', 'torrents', 'were_watch', 'problems'];
          sortOrder = descFirstCols.includes(colId) ? 'desc' : 'asc';
        }
        saveSortConfig(sortField, sortOrder);
        updateFilterUI();
        loadData();
      });
    });

    // Bind header pin button clicks
    thead.querySelectorAll('.db-th-pin-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const colId = btn.getAttribute('data-pin-id');
        const targetCol = columns.find(c => c.id === colId);
        if (targetCol) {
          targetCol.pinned = !targetCol.pinned;
          normalizeColumnsOrder();
          saveColumnsConfig(columns);
          renderTable();
          renderCalculations();
          if (isPropsPopoverOpen) renderPropertiesPopover();
        }
      });
    });

    // Bind column resizers
    setupColumnResizers(thead);

    // Table Body
    if (!tableData.items || tableData.items.length === 0) {
      tbody.innerHTML = `<tr><td colspan="${visibleCols.length}" class="db-table-empty-cell">Не знайдено жодного релізу за заданими параметрами</td></tr>`;
      return;
    }

    tbody.innerHTML = tableData.items.map(rel => `
      <tr data-release-id="${rel.id}">
        ${visibleCols.map(col => {
          const isPinned = !!col.pinned;
          const isLastPinned = isPinned && col.id === lastPinnedId;
          return renderCellHtml(rel, col, isPinned, isLastPinned, offsets[col.id]);
        }).join('')}
      </tr>
    `).join('');

    // Bind [OPEN] edit button click
    tbody.querySelectorAll('.db-open-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const relId = parseInt(btn.getAttribute('data-id'), 10);
        const relItem = tableData.items.find(r => r.id === relId);
        if (relItem) {
          openReleaseEditModal(relItem, () => {
            loadData();
          });
        }
      });
    });

    // Bind poster thumbnail click for full preview lightbox
    tbody.querySelectorAll('.db-poster-cell-thumb').forEach(thumb => {
      thumb.addEventListener('click', (e) => {
        e.stopPropagation();
        const relId = parseInt(thumb.getAttribute('data-poster-id'), 10);
        const rel = tableData.items.find(r => r.id === relId);
        if (rel && rel.poster) {
          openPosterPreviewModal({
            file_path: rel.poster,
            filename: rel.poster.split('/').pop() || 'poster',
            anime_title: rel.title,
            release_title: rel.title,
            release_id: rel.id,
            anime_id: (rel.anime_titles && rel.anime_titles[0]) ? rel.anime_titles[0].id : null,
            team: (rel.teams || []).map(t => t.name).join(', '),
          }, { isAdmin: true });
        }
      });
    });

    requestAnimationFrame(() => {
      updateCellOverflowStates();
    });
  }

  function updateCellOverflowStates(onlyColId = null) {
    const tbody = document.getElementById('dbTableBody');
    if (!tbody) return;
    const selector = onlyColId
      ? `td[data-cell-col="${onlyColId}"] .db-tags-wrap`
      : 'td .db-tags-wrap';
    tbody.querySelectorAll(selector).forEach(wrap => {
      const td = wrap.closest('td');
      if (!td) return;
      const isOverflowing = wrap.scrollHeight > wrap.clientHeight + 2;
      td.classList.toggle('has-cell-overflow', isOverflowing);
    });
  }

  let activeOverflowTd = null;
  let overflowOpenTimer = null;
  let overflowCloseTimer = null;
  let isOverflowPinned = false;

  function closeCellOverflowPopover() {
    clearTimeout(overflowOpenTimer);
    clearTimeout(overflowCloseTimer);
    const existing = document.getElementById('dbCellOverflowPopover');
    if (existing) existing.remove();
    if (activeOverflowTd) {
      activeOverflowTd.classList.remove('is-overflow-open');
      activeOverflowTd = null;
    }
    isOverflowPinned = false;
  }

  function openCellOverflowPopover(td, pinned = false) {
    if (!td || !td.classList.contains('has-cell-overflow')) return;
    const wrap = td.querySelector('.db-tags-wrap');
    if (!wrap) return;

    clearTimeout(overflowOpenTimer);
    clearTimeout(overflowCloseTimer);

    if (activeOverflowTd === td && document.getElementById('dbCellOverflowPopover')) {
      if (pinned) isOverflowPinned = true;
      return;
    }

    closeCellOverflowPopover();
    activeOverflowTd = td;
    isOverflowPinned = pinned;
    td.classList.add('is-overflow-open');

    const colId = td.getAttribute('data-cell-col');
    const colDef = ALL_PROPERTIES.find(p => p.id === colId) || { label: colId, icon: 'bi-list-ul' };
    const itemCount = wrap.children.length;

    const pop = document.createElement('div');
    pop.id = 'dbCellOverflowPopover';
    pop.className = 'db-cell-overflow-popover';
    pop.innerHTML = `
      <div class="db-cell-overflow-header">
        <div class="db-cell-overflow-title">
          <i class="bi ${escapeAttr(colDef.icon)}"></i>
          <span>${escapeHtml(colDef.label)}</span>
        </div>
        <span class="db-cell-overflow-count">${itemCount}</span>
      </div>
      <div class="db-cell-overflow-body">
        ${wrap.innerHTML}
      </div>
    `;

    document.body.appendChild(pop);

    const tdRect = td.getBoundingClientRect();
    const popRect = pop.getBoundingClientRect();

    let top = tdRect.bottom + 4;
    let left = tdRect.left;

    if (top + popRect.height > window.innerHeight - 12) {
      top = Math.max(12, tdRect.top - popRect.height - 4);
    }
    if (left + popRect.width > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - popRect.width - 12);
    }

    pop.style.top = `${Math.round(top)}px`;
    pop.style.left = `${Math.round(left)}px`;
    pop.style.minWidth = `${Math.min(Math.max(tdRect.width, 190), 360)}px`;

    pop.addEventListener('mouseenter', () => {
      clearTimeout(overflowCloseTimer);
    });
    pop.addEventListener('mouseleave', () => {
      if (!isOverflowPinned) {
        overflowCloseTimer = setTimeout(closeCellOverflowPopover, 180);
      }
    });
  }

  let lastResizerClick = { colId: null, time: 0 };
  let measureCanvas = null;

  function measureTextWidth(text, font) {
    if (!text) return 0;
    if (!measureCanvas) {
      measureCanvas = document.createElement('canvas');
    }
    const ctx = measureCanvas.getContext('2d');
    ctx.font = font || '13px Montserrat, sans-serif';
    return ctx.measureText(String(text)).width;
  }

  function calculateFittedColWidth(colId) {
    const colDef = ALL_PROPERTIES.find(p => p.id === colId);
    if (!colDef) return 120;

    // Minimum width based on header title + icon + sort + pin + resizer padding
    const headerTextWidth = measureTextWidth(colDef.label, '500 12px Montserrat, sans-serif');
    let maxContentWidth = Math.ceil(headerTextWidth + 88);

    if (colId === 'poster') {
      return 56;
    }

    const items = tableData.items || [];
    for (const rel of items) {
      let rowWidth = 60;
      switch (colId) {
        case 'title': {
          const tWidth = measureTextWidth(rel.title || '', '500 13px Montserrat, sans-serif');
          rowWidth = Math.ceil(tWidth + 100);
          break;
        }
        case 'team': {
          const teams = rel.teams || [];
          if (teams.length === 0) {
            rowWidth = 50;
          } else {
            let tTotal = 0;
            teams.forEach((t, i) => {
              const nameW = measureTextWidth(t.name || '', '500 12px Montserrat, sans-serif');
              tTotal += 18 + 6 + nameW + 8 + (i > 0 ? 6 : 0);
            });
            rowWidth = Math.ceil(tTotal + 24);
          }
          break;
        }
        case 'episodes':
        case 'episodes_sub':
        case 'total_episodes': {
          const val = rel[colId] || '';
          rowWidth = Math.ceil(measureTextWidth(String(val), "12px 'DM Mono', monospace") + 32);
          break;
        }
        case 'status': {
          const st = rel.status || 'Невідомо';
          const stW = measureTextWidth(st, '500 11px Montserrat, sans-serif');
          rowWidth = Math.ceil(stW + 52);
          break;
        }
        case 'start_date':
        case 'end_date': {
          const dStr = rel[colId] ? String(rel[colId]).slice(0, 10) : '-';
          rowWidth = Math.ceil(measureTextWidth(dStr, "12px 'DM Mono', monospace") + 28);
          break;
        }
        case 'period': {
          const parts = [];
          if (rel.start_date) parts.push(String(rel.start_date).slice(0, 10));
          if (rel.end_date) parts.push(String(rel.end_date).slice(0, 10));
          const pStr = parts.join(' – ');
          rowWidth = Math.ceil(measureTextWidth(pStr || '-', "12px 'DM Mono', monospace") + 28);
          break;
        }
        case 'dub_info': {
          const vc = typeof rel.voice_count === 'number' ? rel.voice_count : (rel.voices || []).length;
          const tags = filterLegacyDubInfo(rel.dub_info || []);
          const allLabels = vc > 0 ? [formatVoiceCount(vc), ...tags] : tags;
          if (allLabels.length === 0) {
            rowWidth = 50;
          } else {
            let tagTotal = 0;
            allLabels.forEach((tag, i) => {
              const extraIcon = (i === 0 && vc > 0) ? 16 : 0;
              const tagW = measureTextWidth(tag, '500 11px Montserrat, sans-serif') + extraIcon;
              tagTotal += tagW + 16 + (i > 0 ? 6 : 0);
            });
            rowWidth = Math.ceil(tagTotal + 24);
          }
          break;
        }
        case 'sub_info': {
          const tags = rel[colId] || [];
          if (tags.length === 0) {
            rowWidth = 50;
          } else {
            let tagTotal = 0;
            tags.forEach((tag, i) => {
              const tagW = measureTextWidth(tag, '500 11px Montserrat, sans-serif');
              tagTotal += tagW + 16 + (i > 0 ? 6 : 0);
            });
            rowWidth = Math.ceil(tagTotal + 24);
          }
          break;
        }
        case 'title_rel': {
          const titles = rel.anime_titles || [];
          if (titles.length === 0) {
            rowWidth = 50;
          } else {
            let maxT = 0;
            titles.forEach(t => {
              const tw = measureTextWidth(t.title || '', '500 12px Montserrat, sans-serif') + 38;
              if (tw > maxT) maxT = tw;
            });
            rowWidth = Math.ceil(maxT + 24);
          }
          break;
        }
        case 'voices':
        case 'translators': {
          const list = rel[colId] || [];
          if (list.length === 0) {
            rowWidth = 50;
          } else {
            let maxV = 0;
            list.forEach(v => {
              const label = v.extra_info ? `${v.name || ''} (${v.extra_info})` : (v.name || '');
              const vw = measureTextWidth(label, '500 12px Montserrat, sans-serif') + 38;
              if (vw > maxV) maxV = vw;
            });
            rowWidth = Math.ceil(maxV + 24);
          }
          break;
        }
        case 'other_participants': {
          const list = rel.other_participants || [];
          if (list.length === 0) {
            rowWidth = 50;
          } else {
            let maxP = 0;
            list.forEach(p => {
              const roleMeta = getParticipantRoleMeta(p.role);
              const label = `${p.name || ''} ${roleMeta.label}${p.extra_info ? ` · ${p.extra_info}` : ''}`;
              const pw = measureTextWidth(label, '500 12px Montserrat, sans-serif') + 44;
              if (pw > maxP) maxP = pw;
            });
            rowWidth = Math.ceil(maxP + 24);
          }
          break;
        }
        case 'problems': {
          const probs = rel.problems || [];
          if (probs.length === 0) {
            rowWidth = 50;
          } else {
            let pTotal = 0;
            probs.forEach((p, i) => {
              const pw = measureTextWidth(p, '500 11px Montserrat, sans-serif') + 30;
              pTotal += pw + (i > 0 ? 6 : 0);
            });
            rowWidth = Math.ceil(pTotal + 24);
          }
          break;
        }
        case 'torrents': {
          const str = rel.torrents_count ? `${rel.torrents_count} торент(ів)` : '-';
          rowWidth = Math.ceil(measureTextWidth(str, '500 11px Montserrat, sans-serif') + 40);
          break;
        }
        case 'were_watch': {
          const rawList = Array.isArray(rel.were_watch) ? rel.were_watch : [];
          const platforms = rawList.map(normalizeWatchItem).filter(Boolean);
          if (platforms.length === 0) {
            rowWidth = 50;
          } else {
            let wTotal = 0;
            platforms.forEach((p, i) => {
              const pw = measureTextWidth(p.name, '500 11px Montserrat, sans-serif');
              wTotal += pw + 16 + (i > 0 ? 6 : 0);
            });
            rowWidth = Math.ceil(Math.min(wTotal + 24, 340));
          }
          break;
        }
        case 'sitelink':
        case 'fexlink': {
          const rawUrl = (rel[colId] || '').trim();
          if (!rawUrl) {
            rowWidth = 50;
          } else {
            const label = getWebsiteLabelFromUrl(rawUrl) || 'Сайт';
            rowWidth = Math.ceil(measureTextWidth(label, '500 12px Montserrat, sans-serif') + 48);
          }
          break;
        }
        case 'is_composite': {
          const str = rel.is_composite ? `Збірний (${(rel.anime_titles || []).length})` : '-';
          rowWidth = Math.ceil(measureTextWidth(str, '500 11px Montserrat, sans-serif') + 40);
          break;
        }
        case 'id': {
          rowWidth = Math.ceil(measureTextWidth(`#${rel.id}`, "12px 'DM Mono', monospace") + 32);
          break;
        }
        case 'created_time':
        case 'last_edited': {
          const dStr = rel[colId] ? String(rel[colId]).slice(0, 10) : '-';
          rowWidth = Math.ceil(measureTextWidth(dStr, "12px 'DM Mono', monospace") + 28);
          break;
        }
        default:
          rowWidth = 100;
          break;
      }
      if (rowWidth > maxContentWidth) {
        maxContentWidth = rowWidth;
      }
    }

    // Check calculation footer for this column
    const calcMode = calculationModes[colId] || 'none';
    if (calcMode !== 'none') {
      const calc = getCalculationDisplay(colId, calcMode);
      if (calc && calc.val) {
        const calcValW = Math.ceil(measureTextWidth(`${calc.label} ${calc.val}`, "11px 'DM Mono', monospace") + 40);
        if (calcValW > maxContentWidth) {
          maxContentWidth = calcValW;
        }
      }
    }

    // Clamp width (min 50px, max 650px)
    return Math.min(Math.max(50, Math.ceil(maxContentWidth)), 650);
  }

  function autoFitColumn(colId) {
    const fitted = calculateFittedColWidth(colId);
    colWidths[colId] = fitted;
    saveColWidths(colWidths);
    renderTable();
    renderCalculations();
  }

  // Setup column resizers
  function setupColumnResizers(thead) {
    const table = document.getElementById('dbTable');
    if (!table) return;

    thead.querySelectorAll('.db-col-resizer').forEach(resizer => {
      resizer.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return; // Only left click
        e.stopPropagation();
        e.preventDefault();

        const colId = resizer.getAttribute('data-resizer-col');
        const now = Date.now();

        // Check for double click manually (survives click/preventDefault issues)
        if (lastResizerClick.colId === colId && (now - lastResizerClick.time) < 400) {
          lastResizerClick = { colId: null, time: 0 };
          autoFitColumn(colId);
          return;
        }
        lastResizerClick = { colId, time: now };

        const startX = e.clientX;
        const startWidth = getColWidth(colId);
        const visibleCols = getOrderedVisibleCols();
        const startTotalWidth = visibleCols.reduce((sum, c) => sum + getColWidth(c.id), 0);

        const colTag = document.querySelector(`col[data-col-id="${colId}"]`);
        const thEl = thead.querySelector(`th[data-col-id="${colId}"]`);
        const calcThEl = document.querySelector(`th[data-calc-col="${colId}"]`);
        const cellEls = document.querySelectorAll(`td[data-cell-col="${colId}"]`);

        let currentWidth = startWidth;
        let isDragging = false;
        let hasMoved = false;

        const onMouseMove = (moveEvent) => {
          const delta = moveEvent.clientX - startX;
          if (!hasMoved && Math.abs(delta) < 3) return;

          if (!hasMoved) {
            hasMoved = true;
            isDragging = true;
            lastResizerClick = { colId: null, time: 0 };
            closeCellOverflowPopover();
            document.body.classList.add('db-is-resizing');
            resizer.classList.add('is-active');
          }

          moveEvent.preventDefault();
          currentWidth = Math.max(50, startWidth + delta);
          colWidths[colId] = currentWidth;

          const px = `${currentWidth}px`;
          if (colTag) colTag.style.width = px;
          if (thEl) {
            thEl.style.width = px;
            thEl.style.minWidth = px;
            thEl.style.maxWidth = px;
          }
          if (calcThEl) {
            calcThEl.style.width = px;
            calcThEl.style.minWidth = px;
            calcThEl.style.maxWidth = px;
          }
          cellEls.forEach(td => {
            td.style.width = px;
            td.style.minWidth = px;
            td.style.maxWidth = px;
          });

          // Update total table width
          const deltaWidth = currentWidth - startWidth;
          table.style.width = `${Math.max(100, startTotalWidth + deltaWidth)}px`;

          // Recalculate sticky left offsets if any pinned columns exist
          const { offsets } = computePinnedOffsets(visibleCols);
          visibleCols.forEach(c => {
            if (c.pinned) {
              const leftVal = `${offsets[c.id]}px`;
              thead.querySelectorAll(`th[data-col-id="${c.id}"]`).forEach(el => { el.style.left = leftVal; });
              document.querySelectorAll(`td[data-cell-col="${c.id}"]`).forEach(el => { el.style.left = leftVal; });
              document.querySelectorAll(`th[data-calc-col="${c.id}"]`).forEach(el => { el.style.left = leftVal; });
            }
          });

          updateCellOverflowStates(colId);
        };

        const onMouseUp = () => {
          window.removeEventListener('mousemove', onMouseMove);
          window.removeEventListener('mouseup', onMouseUp);

          if (isDragging) {
            document.body.classList.remove('db-is-resizing');
            resizer.classList.remove('is-active');
            saveColWidths(colWidths);
            renderTable();
            renderCalculations();
          }
        };

        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onMouseUp);
      });

      // Double-click to auto-fit column width to content (native dblclick event fallback)
      resizer.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        e.preventDefault();
        const colId = resizer.getAttribute('data-resizer-col');
        autoFitColumn(colId);
      });
    });
  }

  // Render individual cell content
  function renderCellHtml(rel, col, isPinned, isLastPinned, leftOffset) {
    const pinnedClass = isPinned ? (isLastPinned ? 'db-col-pinned db-col-pinned-last' : 'db-col-pinned') : '';
    const stickyStyle = isPinned ? `left: ${leftOffset}px;` : '';
    const colW = getColWidth(col.id);
    const baseAttrs = `class="${pinnedClass}" style="${stickyStyle} width: ${colW}px; min-width: ${colW}px; max-width: ${colW}px;" data-cell-col="${col.id}"`;

    switch (col.id) {
      case 'poster':
        if (rel.poster) {
          return `
            <td ${baseAttrs}>
              <div class="db-poster-cell-thumb" data-poster-id="${rel.id}" title="Переглянути постер: ${escapeAttr(rel.title)}">
                <img src="${escapeAttr(rel.poster)}" alt="" class="db-poster-img" loading="lazy" onerror="this.style.display='none'; if(this.nextElementSibling) this.nextElementSibling.style.display='flex';">
                <div class="db-poster-fallback-icon" style="display:none;"><i class="bi bi-image"></i></div>
                <div class="db-poster-overlay"><i class="bi bi-arrows-fullscreen"></i></div>
              </div>
            </td>
          `;
        }
        return `<td ${baseAttrs}><i class="bi bi-paperclip" style="color: var(--text-tertiary); opacity: 0.4;"></i></td>`;

      case 'title':
        return `
          <td ${baseAttrs}>
            <div class="db-cell-title">
              <div class="db-title-content" title="${escapeAttr(rel.title)}">
                <i class="bi bi-file-earmark-text db-title-icon"></i>
                <span class="db-title-text">${escapeHtml(rel.title)}</span>
              </div>
              <button type="button" class="db-open-btn" data-id="${rel.id}" title="Редагувати реліз">
                <i class="bi bi-box-arrow-up-right"></i>
                <span>OPEN</span>
              </button>
            </div>
          </td>
        `;

      case 'team': {
        const teams = rel.teams || [];
        if (teams.length === 0) return `<td ${baseAttrs}><span class="db-empty-dash">-</span></td>`;
        return `
          <td ${baseAttrs}>
            <div class="db-tags-wrap">
              ${teams.map(t => `
                <div class="db-cell-team" title="${escapeAttr(t.name)}">
                  ${t.logo ? `<img src="${escapeAttr(t.logo)}" class="db-team-logo" alt="">` : `<i class="bi bi-people db-team-fallback-icon"></i>`}
                  <span class="db-team-name">${escapeHtml(t.name)}</span>
                </div>
              `).join('')}
            </div>
            <span class="db-cell-overflow-badge" title="Показати всі команди"><i class="bi bi-three-dots"></i></span>
          </td>
        `;
      }

      case 'episodes':
        return `<td ${baseAttrs} class="db-cell-mono ${pinnedClass}">${rel.episodes ? escapeHtml(rel.episodes) : '<span class="db-empty-dash">-</span>'}</td>`;

      case 'episodes_sub':
        return `<td ${baseAttrs} class="db-cell-mono ${pinnedClass}">${rel.episodes_sub ? escapeHtml(rel.episodes_sub) : '<span class="db-empty-dash">-</span>'}</td>`;

      case 'total_episodes':
        return `<td ${baseAttrs} class="db-cell-mono ${pinnedClass}">${rel.total_episodes ? escapeHtml(rel.total_episodes) : '<span class="db-empty-dash">-</span>'}</td>`;

      case 'status': {
        const st = (rel.status || 'Невідомо').trim();
        let statusClass = 'db-status-unknown';
        if (st === 'Завершено' || st === 'Субтитровано') statusClass = 'db-status-completed';
        else if (st === 'В процесі') statusClass = 'db-status-inprogress';
        else if (st === 'Відкладено') statusClass = 'db-status-postponed';
        else if (st === 'Закинуто' || st === 'Втрачено') statusClass = 'db-status-dropped';
        return `
          <td ${baseAttrs}>
            <span class="db-status-pill ${statusClass}">
              <span class="db-status-dot"></span>
              <span>${escapeHtml(st)}</span>
            </span>
          </td>
        `;
      }

      case 'start_date': {
        const dStr = rel.start_date ? String(rel.start_date).slice(0, 10) : '';
        return `<td ${baseAttrs} class="db-cell-mono ${pinnedClass}">${dStr ? escapeHtml(dStr) : '<span class="db-empty-dash">-</span>'}</td>`;
      }

      case 'end_date': {
        const dStr = rel.end_date ? String(rel.end_date).slice(0, 10) : '';
        return `<td ${baseAttrs} class="db-cell-mono ${pinnedClass}">${dStr ? escapeHtml(dStr) : '<span class="db-empty-dash">-</span>'}</td>`;
      }

      case 'period': {
        const parts = [];
        if (rel.start_date) parts.push(String(rel.start_date).slice(0, 10));
        if (rel.end_date) parts.push(String(rel.end_date).slice(0, 10));
        const periodStr = parts.join(' – ');
        return `<td ${baseAttrs} class="db-cell-mono ${pinnedClass}">${periodStr ? escapeHtml(periodStr) : '<span class="db-empty-dash">-</span>'}</td>`;
      }

      case 'dub_info': {
        const vc = typeof rel.voice_count === 'number' ? rel.voice_count : (rel.voices || []).length;
        const tags = filterLegacyDubInfo(rel.dub_info || []);
        if (vc <= 0 && tags.length === 0) return `<td ${baseAttrs}><span class="db-empty-dash">-</span></td>`;
        const pills = [];
        if (vc > 0) {
          pills.push(`<span class="db-tag-pill db-tag-blue" title="Визначається автоматично з акторів озвучення"><i class="bi bi-mic" aria-hidden="true"></i>${formatVoiceCountHtml(vc)}</span>`);
        }
        tags.forEach((tag, idx) => {
          const colorClass = idx % 3 === 0 ? 'db-tag-green' : idx % 3 === 1 ? 'db-tag-orange' : 'db-tag-blue';
          pills.push(`<span class="db-tag-pill ${colorClass}">${escapeHtml(tag)}</span>`);
        });
        return `
          <td ${baseAttrs}>
            <div class="db-tags-wrap">
              ${pills.join('')}
            </div>
            <span class="db-cell-overflow-badge" title="Показати всі теґи"><i class="bi bi-three-dots"></i></span>
          </td>
        `;
      }

      case 'sub_info': {
        const tags = rel.sub_info || [];
        if (tags.length === 0) return `<td ${baseAttrs}><span class="db-empty-dash">-</span></td>`;
        return `
          <td ${baseAttrs}>
            <div class="db-tags-wrap">
              ${tags.map(tag => `<span class="db-tag-pill db-tag-purple">${escapeHtml(tag)}</span>`).join('')}
            </div>
            <span class="db-cell-overflow-badge" title="Показати всі теґи"><i class="bi bi-three-dots"></i></span>
          </td>
        `;
      }

      case 'title_rel': {
        const titles = rel.anime_titles || [];
        if (titles.length === 0) return `<td ${baseAttrs}><span class="db-empty-dash">-</span></td>`;
        return `
          <td ${baseAttrs}>
            <div class="db-tags-wrap">
              ${titles.map(t => `
                <div class="db-cell-relation" title="${escapeAttr(t.title)}">
                  <i class="bi bi-file-earmark-text db-relation-icon"></i>
                  <a href="#/anime/${t.id}" target="_blank" rel="noopener noreferrer">${escapeHtml(t.title)}</a>
                </div>
              `).join('')}
            </div>
            <span class="db-cell-overflow-badge" title="Показати всі тайтли"><i class="bi bi-three-dots"></i></span>
          </td>
        `;
      }

      case 'voices': {
        const voices = rel.voices || [];
        if (voices.length === 0) return `<td ${baseAttrs}><span class="db-empty-dash">-</span></td>`;
        return `
          <td ${baseAttrs}>
            <div class="db-tags-wrap">
              ${voices.map(v => {
                const fullTitle = v.extra_info ? `${v.name} (${v.extra_info})` : v.name;
                return `
                  <div class="db-cell-relation" title="${escapeAttr(fullTitle)}">
                    <i class="bi bi-person db-relation-icon"></i>
                    <span>${escapeHtml(v.name)}</span>
                    ${v.extra_info ? `<span class="db-person-extra">(${escapeHtml(v.extra_info)})</span>` : ''}
                  </div>
                `;
              }).join('')}
            </div>
            <span class="db-cell-overflow-badge" title="Показати всіх акторів озвучення"><i class="bi bi-three-dots"></i></span>
          </td>
        `;
      }

      case 'translators': {
        const trans = rel.translators || [];
        if (trans.length === 0) return `<td ${baseAttrs}><span class="db-empty-dash">-</span></td>`;
        return `
          <td ${baseAttrs}>
            <div class="db-tags-wrap">
              ${trans.map(t => {
                const fullTitle = t.extra_info ? `${t.name} (${t.extra_info})` : t.name;
                return `
                  <div class="db-cell-relation" title="${escapeAttr(fullTitle)}">
                    <i class="bi bi-pencil db-relation-icon"></i>
                    <span>${escapeHtml(t.name)}</span>
                    ${t.extra_info ? `<span class="db-person-extra">(${escapeHtml(t.extra_info)})</span>` : ''}
                  </div>
                `;
              }).join('')}
            </div>
            <span class="db-cell-overflow-badge" title="Показати всіх перекладачів"><i class="bi bi-three-dots"></i></span>
          </td>
        `;
      }

      case 'other_participants': {
        const others = rel.other_participants || [];
        if (others.length === 0) return `<td ${baseAttrs}><span class="db-empty-dash">-</span></td>`;
        return `
          <td ${baseAttrs}>
            <div class="db-tags-wrap">
              ${others.map(p => {
                const roleMeta = getParticipantRoleMeta(p.role);
                const extraStr = p.extra_info ? ` (${p.extra_info})` : '';
                const fullTitle = `${p.name} — ${roleMeta.label}${extraStr}`;
                return `
                  <div class="db-cell-relation" title="${escapeAttr(fullTitle)}">
                    <i class="bi ${escapeAttr(roleMeta.icon)} db-relation-icon"></i>
                    <span>${escapeHtml(p.name)}</span>
                    <span class="db-person-role-hint">${escapeHtml(roleMeta.label)}${p.extra_info ? ` · ${escapeHtml(p.extra_info)}` : ''}</span>
                  </div>
                `;
              }).join('')}
            </div>
            <span class="db-cell-overflow-badge" title="Показати всіх учасників"><i class="bi bi-three-dots"></i></span>
          </td>
        `;
      }

      case 'problems': {
        const probs = rel.problems || [];
        if (probs.length === 0) return `<td ${baseAttrs}><span class="db-empty-dash">-</span></td>`;
        return `
          <td ${baseAttrs}>
            <div class="db-tags-wrap">
              ${probs.map(p => `<span class="db-tag-pill db-tag-orange"><i class="bi bi-exclamation-triangle" style="margin-right:3px;"></i>${escapeHtml(p)}</span>`).join('')}
            </div>
            <span class="db-cell-overflow-badge" title="Показати всі проблеми"><i class="bi bi-three-dots"></i></span>
          </td>
        `;
      }

      case 'torrents':
        return `<td ${baseAttrs} class="db-cell-mono ${pinnedClass}">${rel.torrents_count ? `<span class="db-tag-pill db-tag-teal">${rel.torrents_count} торент(ів)</span>` : '<span class="db-empty-dash">-</span>'}</td>`;

      case 'were_watch': {
        const rawList = Array.isArray(rel.were_watch) ? rel.were_watch : [];
        const platforms = rawList.map(normalizeWatchItem).filter(Boolean);
        if (platforms.length === 0) return `<td ${baseAttrs}><span class="db-empty-dash">-</span></td>`;
        return `
          <td ${baseAttrs}>
            <div class="db-tags-wrap">
              ${platforms.map(p => `<span class="db-tag-pill db-tag-${escapeAttr(p.color)}">${escapeHtml(p.name)}</span>`).join('')}
            </div>
            <span class="db-cell-overflow-badge" title="Показати всі платформи"><i class="bi bi-three-dots"></i></span>
          </td>
        `;
      }

      case 'sitelink':
      case 'fexlink': {
        const rawUrl = (rel[col.id] || '').trim();
        if (!rawUrl) return `<td ${baseAttrs}><span class="db-empty-dash">-</span></td>`;
        const href = rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`;
        const label = getWebsiteLabelFromUrl(rawUrl) || (col.id === 'fexlink' ? 'FEX / Толока' : 'Сайт');
        const icon = col.id === 'fexlink' ? 'bi-cloud-arrow-down' : 'bi-box-arrow-up-right';
        return `
          <td ${baseAttrs}>
            <a href="${escapeAttr(href)}" target="_blank" rel="noopener noreferrer" class="db-cell-link-pill" title="${escapeAttr(rawUrl)}">
              <i class="bi ${icon}"></i>
              <span>${escapeHtml(label)}</span>
            </a>
          </td>
        `;
      }

      case 'is_composite':
        return `<td ${baseAttrs}>${rel.is_composite ? `<span class="db-tag-pill db-tag-orange">Збірний (${(rel.anime_titles || []).length})</span>` : '<span class="db-empty-dash">-</span>'}</td>`;

      case 'id':
        return `<td ${baseAttrs} class="db-cell-mono ${pinnedClass}">#${rel.id}</td>`;

      case 'created_time':
        return `<td ${baseAttrs} class="db-cell-mono ${pinnedClass}">${rel.created_time ? String(rel.created_time).slice(0, 10) : '-'}</td>`;

      case 'last_edited':
        return `<td ${baseAttrs} class="db-cell-mono ${pinnedClass}">${rel.last_edited ? String(rel.last_edited).slice(0, 10) : '-'}</td>`;

      default:
        return `<td ${baseAttrs}>-</td>`;
    }
  }

  // Calculation formatting helper based on backend summaries
  function getCalculationDisplay(colId, rawMode) {
    const summaries = tableData.summaries || {};
    const total = summaries.total !== undefined ? summaries.total : (tableData.meta?.total || 0);
    const valuesCount = summaries.values?.[colId] ?? (colId === 'id' ? total : 0);
    const uniqueCount = summaries.unique?.[colId] ?? valuesCount;

    // Normalize legacy saved modes
    let mode = rawMode;
    if (mode === 'count') mode = 'count_all';
    if (mode === 'values') mode = 'count_values';

    let label = '';
    let val = '';
    let tooltip = '';

    switch (mode) {
      case 'count_all':
        label = 'COUNT';
        val = Number(total).toLocaleString('uk-UA');
        tooltip = `Всього релізів: ${val}`;
        break;
      case 'count_values':
        label = 'VALUES';
        val = Number(valuesCount).toLocaleString('uk-UA');
        tooltip = `Кількість заповнених: ${val} з ${Number(total).toLocaleString('uk-UA')}`;
        break;
      case 'count_unique':
        label = 'UNIQUE';
        val = Number(uniqueCount).toLocaleString('uk-UA');
        tooltip = `Унікальних значень: ${val}`;
        break;
      case 'count_empty': {
        label = 'EMPTY';
        const emptyCount = Math.max(0, total - valuesCount);
        val = Number(emptyCount).toLocaleString('uk-UA');
        tooltip = `Порожніх значень: ${val} з ${Number(total).toLocaleString('uk-UA')}`;
        break;
      }
      case 'count_not_empty':
        label = 'NOT EMPTY';
        val = Number(valuesCount).toLocaleString('uk-UA');
        tooltip = `Непорожніх значень: ${val} з ${Number(total).toLocaleString('uk-UA')}`;
        break;
      case 'percent_empty': {
        label = '% EMPTY';
        const emptyCount = Math.max(0, total - valuesCount);
        const pct = total > 0 ? ((emptyCount / total) * 100) : 0;
        val = `${pct.toFixed(pct % 1 === 0 ? 0 : 1)}%`;
        tooltip = `Порожніх: ${Number(emptyCount).toLocaleString('uk-UA')} з ${Number(total).toLocaleString('uk-UA')} (${val})`;
        break;
      }
      case 'percent_not_empty': {
        label = '% NOT EMPTY';
        const pct = total > 0 ? ((valuesCount / total) * 100) : 0;
        val = `${pct.toFixed(pct % 1 === 0 ? 0 : 1)}%`;
        tooltip = `Непорожніх: ${Number(valuesCount).toLocaleString('uk-UA')} з ${Number(total).toLocaleString('uk-UA')} (${val})`;
        break;
      }
      default:
        // 'none'
        break;
    }

    return { label, val, tooltip, mode };
  }

  let activeCalcColId = null;
  let activeCalcDocListener = null;

  function closeCalcMenu() {
    const existing = document.getElementById('dbCalcMenu');
    if (existing) existing.remove();
    activeCalcColId = null;
    if (activeCalcDocListener) {
      document.removeEventListener('click', activeCalcDocListener);
      document.removeEventListener('keydown', activeCalcDocListener);
      activeCalcDocListener = null;
    }
  }

  function openCalcMenu(colId, triggerBtn) {
    if (activeCalcColId === colId) {
      closeCalcMenu();
      return;
    }
    closeCalcMenu();
    activeCalcColId = colId;

    let currentMode = calculationModes[colId] || 'none';
    if (currentMode === 'count') currentMode = 'count_all';
    if (currentMode === 'values') currentMode = 'count_values';

    const isCountGroupActive = ['count_all', 'count_values', 'count_unique', 'count_empty', 'count_not_empty'].includes(currentMode);
    const isPercentGroupActive = ['percent_empty', 'percent_not_empty'].includes(currentMode);

    const menu = document.createElement('div');
    menu.id = 'dbCalcMenu';
    menu.className = 'db-calc-menu';

    menu.innerHTML = `
      <div class="db-calc-menu-item ${currentMode === 'none' ? 'is-selected' : ''}" data-calc-action="none">
        <span class="db-calc-item-text">None</span>
        ${currentMode === 'none' ? '<i class="bi bi-check2 db-calc-check"></i>' : ''}
      </div>

      <div class="db-calc-menu-divider"></div>

      <div class="db-calc-menu-item db-calc-has-submenu ${isCountGroupActive ? 'is-parent-active' : ''}">
        <span class="db-calc-item-text">Count</span>
        <i class="bi bi-chevron-right db-calc-chevron"></i>
        <div class="db-calc-submenu">
          <div class="db-calc-menu-item ${currentMode === 'count_all' ? 'is-selected' : ''}" data-calc-action="count_all">
            <span class="db-calc-item-text">Count all</span>
            ${currentMode === 'count_all' ? '<i class="bi bi-check2 db-calc-check"></i>' : ''}
          </div>
          <div class="db-calc-menu-item ${currentMode === 'count_values' ? 'is-selected' : ''}" data-calc-action="count_values">
            <span class="db-calc-item-text">Count values</span>
            ${currentMode === 'count_values' ? '<i class="bi bi-check2 db-calc-check"></i>' : ''}
          </div>
          <div class="db-calc-menu-item ${currentMode === 'count_unique' ? 'is-selected' : ''}" data-calc-action="count_unique">
            <span class="db-calc-item-text">Count unique values</span>
            ${currentMode === 'count_unique' ? '<i class="bi bi-check2 db-calc-check"></i>' : ''}
          </div>
          <div class="db-calc-menu-item ${currentMode === 'count_empty' ? 'is-selected' : ''}" data-calc-action="count_empty">
            <span class="db-calc-item-text">Count empty</span>
            ${currentMode === 'count_empty' ? '<i class="bi bi-check2 db-calc-check"></i>' : ''}
          </div>
          <div class="db-calc-menu-item ${currentMode === 'count_not_empty' ? 'is-selected' : ''}" data-calc-action="count_not_empty">
            <span class="db-calc-item-text">Count not empty</span>
            ${currentMode === 'count_not_empty' ? '<i class="bi bi-check2 db-calc-check"></i>' : ''}
          </div>
        </div>
      </div>

      <div class="db-calc-menu-item db-calc-has-submenu ${isPercentGroupActive ? 'is-parent-active' : ''}">
        <span class="db-calc-item-text">Percent</span>
        <i class="bi bi-chevron-right db-calc-chevron"></i>
        <div class="db-calc-submenu">
          <div class="db-calc-menu-item ${currentMode === 'percent_empty' ? 'is-selected' : ''}" data-calc-action="percent_empty">
            <span class="db-calc-item-text">Percent empty</span>
            ${currentMode === 'percent_empty' ? '<i class="bi bi-check2 db-calc-check"></i>' : ''}
          </div>
          <div class="db-calc-menu-item ${currentMode === 'percent_not_empty' ? 'is-selected' : ''}" data-calc-action="percent_not_empty">
            <span class="db-calc-item-text">Percent not empty</span>
            ${currentMode === 'percent_not_empty' ? '<i class="bi bi-check2 db-calc-check"></i>' : ''}
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(menu);

    // Position menu directly above or below trigger
    const btnRect = triggerBtn.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();

    let top = btnRect.top - menuRect.height - 4;
    let left = btnRect.left;

    if (top < 10) {
      top = btnRect.bottom + 4;
    }
    if (left + menuRect.width > window.innerWidth - 10) {
      left = window.innerWidth - menuRect.width - 10;
    }
    if (left < 10) left = 10;

    menu.style.top = `${Math.round(top)}px`;
    menu.style.left = `${Math.round(left)}px`;

    // Handle submenu orientation (flyout left if too close to right edge)
    menu.querySelectorAll('.db-calc-has-submenu').forEach(parent => {
      parent.addEventListener('mouseenter', () => {
        const sub = parent.querySelector('.db-calc-submenu');
        if (!sub) return;
        const pRect = parent.getBoundingClientRect();
        if (pRect.right + 185 > window.innerWidth) {
          sub.classList.add('flyout-left');
        } else {
          sub.classList.remove('flyout-left');
        }
      });
    });

    // Action clicks
    menu.querySelectorAll('[data-calc-action]').forEach(item => {
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        const action = item.getAttribute('data-calc-action');
        calculationModes[colId] = action;
        saveCalculationModes(calculationModes);
        closeCalcMenu();
        renderCalculations();
      });
    });

    // Outside click & Escape key listener
    activeCalcDocListener = (e) => {
      if (e.type === 'keydown' && e.key === 'Escape') {
        closeCalcMenu();
        return;
      }
      if (e.type === 'click' && !menu.contains(e.target) && !triggerBtn.contains(e.target)) {
        closeCalcMenu();
      }
    };
    setTimeout(() => {
      document.addEventListener('click', activeCalcDocListener);
      document.addEventListener('keydown', activeCalcDocListener);
    }, 10);
  }

  // Render Notion Bottom Calculation Bar
  function renderCalculations() {
    const tfoot = document.getElementById('dbTableFoot');
    if (!tfoot) return;

    const visibleCols = getOrderedVisibleCols();
    const { offsets, lastPinnedId } = computePinnedOffsets(visibleCols);

    tfoot.innerHTML = `
      <tr>
        ${visibleCols.map(col => {
          const isPinned = !!col.pinned;
          const isLastPinned = isPinned && col.id === lastPinnedId;
          const pinnedClass = isPinned ? (isLastPinned ? 'db-col-pinned db-col-pinned-last' : 'db-col-pinned') : '';
          const stickyStyle = isPinned ? `left: ${offsets[col.id]}px;` : '';
          const currentMode = calculationModes[col.id] || 'none';
          const calc = getCalculationDisplay(col.id, currentMode);
          const colW = getColWidth(col.id);
          return `
            <th data-calc-col="${col.id}" class="${pinnedClass}" style="${stickyStyle} width: ${colW}px; min-width: ${colW}px; max-width: ${colW}px;">
              <button type="button" class="db-calc-btn ${calc.label ? 'has-value' : 'is-empty'}" data-calc-trigger="${col.id}" title="${escapeAttr(calc.tooltip || 'Розрахунок для стовпця')}">
                ${calc.label ? `
                  <span class="db-calc-label">${calc.label}</span>
                  <span class="db-calc-val">${calc.val}</span>
                ` : `
                  <span class="db-calc-placeholder">Calculate</span>
                `}
              </button>
            </th>
          `;
        }).join('')}
      </tr>
    `;

    // Bind calculation button click to open Notion calculation popup
    tfoot.querySelectorAll('[data-calc-trigger]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const colId = btn.getAttribute('data-calc-trigger');
        openCalcMenu(colId, btn);
      });
    });
  }

  // ══════════════════════════════════════════════════════
  // FILTER PRESETS SYSTEM
  // ══════════════════════════════════════════════════════
  const presetsBtn = document.getElementById('dbPresetsBtn');
  const presetsSlot = document.getElementById('dbPresetsPopoverSlot');

  function getAllPresets() {
    return [...SYSTEM_PRESETS, ...customPresets];
  }

  function getActivePreset() {
    if (!activePresetId) return null;
    return getAllPresets().find(p => p.id === activePresetId) || null;
  }

  function checkPresetMatch() {
    if (activePresetId) {
      const preset = getAllPresets().find(p => p.id === activePresetId);
      if (preset) {
        const isMatch = JSON.stringify(preset.filters || []) === JSON.stringify(activeFilters || []);
        if (!isMatch) {
          activePresetId = null;
          saveActivePresetId(null);
        }
      } else {
        activePresetId = null;
        saveActivePresetId(null);
      }
    } else {
      const match = getAllPresets().find(p => JSON.stringify(p.filters || []) === JSON.stringify(activeFilters || []));
      if (match) {
        activePresetId = match.id;
        saveActivePresetId(activePresetId);
      }
    }
  }

  function updatePresetsUI() {
    const labelEl = document.getElementById('dbActivePresetLabel');
    const activePreset = getActivePreset();
    if (labelEl) {
      if (activePreset) {
        labelEl.textContent = activePreset.name;
      } else if (activeFilters.length > 0) {
        labelEl.textContent = 'Власний фільтр';
      } else {
        labelEl.textContent = 'Всі релізи';
      }
    }
    const btnEl = document.getElementById('dbPresetsBtn');
    if (btnEl) {
      const isFiltered = (activePreset && activePreset.id !== 'sys_all') || (!activePreset && activeFilters.length > 0);
      btnEl.classList.toggle('active', isFiltered);
    }
  }

  function applyPreset(presetId) {
    const preset = getAllPresets().find(p => p.id === presetId);
    if (!preset) return;

    activePresetId = preset.id;
    activeFilters = JSON.parse(JSON.stringify(preset.filters || []));
    if (preset.sortField && preset.sortOrder) {
      sortField = preset.sortField;
      sortOrder = preset.sortOrder;
      saveSortConfig(sortField, sortOrder);
    }

    saveFiltersConfig(activeFilters);
    saveActivePresetId(activePresetId);

    isPresetsPopoverOpen = false;
    renderPresetsPopover();
    updateFilterUI();
    updatePresetsUI();
    if (isFilterPopoverOpen) updateFilterRows();
    renderTable();
    loadData();
    showToast(`Застосовано пресет «${preset.name}»`, 'info');
  }

  function saveCurrentAsPreset(name) {
    const trimmed = (name || '').trim();
    if (!trimmed) {
      showToast('Вкажіть назву для пресету', 'warning');
      return;
    }
    const newPreset = {
      id: 'custom_' + Date.now(),
      name: trimmed,
      icon: 'bi-bookmark-check',
      isSystem: false,
      filters: JSON.parse(JSON.stringify(activeFilters)),
      sortField,
      sortOrder,
    };
    customPresets.push(newPreset);
    savePresetsConfig(customPresets);
    activePresetId = newPreset.id;
    saveActivePresetId(activePresetId);

    updatePresetsUI();
    renderPresetsPopover();
    updateFilterUI();
    showToast(`Пресет «${trimmed}» збережено!`, 'success');
  }

  function deletePreset(presetId) {
    const idx = customPresets.findIndex(p => p.id === presetId);
    if (idx === -1) return;
    const removed = customPresets.splice(idx, 1)[0];
    savePresetsConfig(customPresets);
    if (activePresetId === presetId) {
      checkPresetMatch();
    }
    updatePresetsUI();
    renderPresetsPopover();
    updateFilterUI();
    showToast(`Пресет «${removed.name}» видалено`, 'info');
  }

  function renderPresetItemHtml(p) {
    const isActive = activePresetId === p.id;
    const filterCount = p.filters?.length || 0;
    return `
      <div class="db-preset-item ${isActive ? 'is-active' : ''}" data-preset-id="${p.id}">
        <div class="db-preset-item-main">
          <i class="bi ${p.icon || 'bi-bookmark'} db-preset-icon"></i>
          <span class="db-preset-name">${escapeHtml(p.name)}</span>
          ${filterCount > 0 ? `<span class="db-preset-badge">${filterCount} філ.</span>` : ''}
        </div>
        <div class="db-preset-item-actions">
          ${isActive ? '<i class="bi bi-check2 db-preset-active-indicator" title="Активний пресет"></i>' : ''}
          ${!p.isSystem ? `
            <button type="button" class="db-preset-del-btn" data-del-preset-id="${p.id}" title="Видалити пресет">
              <i class="bi bi-trash"></i>
            </button>
          ` : ''}
        </div>
      </div>
    `;
  }

  function renderPresetsPopover() {
    if (!isPresetsPopoverOpen) {
      if (presetsSlot) presetsSlot.innerHTML = '';
      return;
    }

    if (!presetsSlot) return;

    presetsSlot.innerHTML = `
      <div class="db-popover db-popover-presets" id="dbPresetsPopover">
        <div class="db-popover-header">
          <div class="db-popover-title">
            <i class="bi bi-bookmark-star"></i>
            <span>Пресети фільтрів</span>
          </div>
          <button type="button" class="db-popover-close" id="dbPresetsCloseBtn">&times;</button>
        </div>

        <div class="db-presets-container">
          <div class="db-popover-section-header">
            <span>Системні пресети</span>
          </div>
          <div class="db-popover-list">
            ${SYSTEM_PRESETS.map(p => renderPresetItemHtml(p)).join('')}
          </div>

          <div class="db-popover-section-header" style="margin-top: 10px;">
            <span>Мої пресети</span>
            ${customPresets.length > 0 ? `<span class="db-presets-count">(${customPresets.length})</span>` : ''}
          </div>
          <div class="db-popover-list" id="dbCustomPresetsList">
            ${customPresets.length > 0
              ? customPresets.map(p => renderPresetItemHtml(p)).join('')
              : '<div class="db-preset-empty-msg">Немає збережених власних пресетів</div>'
            }
          </div>
        </div>

        <div class="db-preset-save-box">
          <input type="text" id="dbPresetNameInput" class="db-preset-name-input" placeholder="Назва нового пресету...">
          <button type="button" id="dbSavePresetBtn" class="db-action-btn db-action-btn-primary" style="padding: 4px 10px; font-size: 12px;" title="Зберегти поточні фільтри як пресет">
            <i class="bi bi-plus-lg"></i>
            <span>Зберегти</span>
          </button>
        </div>
      </div>
    `;

    // Item click (apply preset)
    presetsSlot.querySelectorAll('.db-preset-item').forEach(item => {
      item.addEventListener('click', (e) => {
        if (e.target.closest('.db-preset-del-btn')) return;
        const pId = item.getAttribute('data-preset-id');
        applyPreset(pId);
      });
    });

    // Delete custom preset button
    presetsSlot.querySelectorAll('[data-del-preset-id]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const pId = btn.getAttribute('data-del-preset-id');
        deletePreset(pId);
      });
    });

    // Close button
    document.getElementById('dbPresetsCloseBtn')?.addEventListener('click', () => {
      isPresetsPopoverOpen = false;
      renderPresetsPopover();
    });

    // Save preset button & Enter key
    const nameInput = document.getElementById('dbPresetNameInput');
    const saveBtn = document.getElementById('dbSavePresetBtn');

    const doSave = () => {
      if (nameInput && nameInput.value.trim()) {
        saveCurrentAsPreset(nameInput.value.trim());
        nameInput.value = '';
      } else {
        showToast('Введіть назву для нового пресету', 'warning');
      }
    };

    saveBtn?.addEventListener('click', doSave);
    nameInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        doSave();
      }
    });
  }

  presetsBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    isPropsPopoverOpen = false;
    renderPropertiesPopover();
    isFilterPopoverOpen = false;
    renderFilterPopover();
    isPresetsPopoverOpen = !isPresetsPopoverOpen;
    renderPresetsPopover();
  });

  // Search Input Handler
  const searchInput = document.getElementById('dbSearchInput');
  const searchClear = document.getElementById('dbSearchClear');
  let searchTimer = null;

  if (searchInput && searchClear) {
    searchInput.addEventListener('input', (e) => {
      const val = e.target.value;
      searchClear.style.display = val ? 'flex' : 'none';
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        searchQuery = val.trim();
        loadData();
      }, 300);
    });

    searchClear.addEventListener('click', () => {
      searchInput.value = '';
      searchClear.style.display = 'none';
      searchQuery = '';
      loadData();
    });
  }

  // ══════════════════════════════════════════════════════
  // PROPERTY VISIBILITY POPOVER (Screenshot 1)
  // ══════════════════════════════════════════════════════
  const propertiesBtn = document.getElementById('dbPropertiesBtn');
  const popoverSlot = document.getElementById('dbPropertiesPopoverSlot');

  function renderPropertiesPopover() {
    if (!isPropsPopoverOpen) {
      popoverSlot.innerHTML = '';
      return;
    }

    let searchPropTerm = '';

    popoverSlot.innerHTML = `
      <div class="db-popover" id="dbPropertiesPopover">
        <div class="db-popover-header">
          <div class="db-popover-title">
            <i class="bi bi-arrow-left" style="cursor: pointer;" id="dbPropBackBtn"></i>
            <span>Властивості колонок</span>
          </div>
          <button type="button" class="db-popover-close" id="dbPropCloseBtn">&times;</button>
        </div>

        <div class="db-popover-search-wrap">
          <input type="text" id="dbPropSearchInput" class="db-popover-search-input" placeholder="Пошук властивості...">
        </div>

        <div class="db-prop-list-container" id="dbPropListContainer"></div>

        <div class="db-popover-footer">
          <button type="button" class="db-popover-reset-btn" id="dbResetPropsDefaultBtn" title="Повернути стандартний набір та порядок стовпців">
            <i class="bi bi-arrow-counterclockwise"></i>
            <span>За замовчуванням</span>
          </button>
        </div>
      </div>
    `;

    function updatePropList() {
      const listContainer = document.getElementById('dbPropListContainer');
      if (!listContainer) return;

      normalizeColumnsOrder();
      const filteredCols = columns.filter(c => !searchPropTerm || c.label.toLowerCase().includes(searchPropTerm));
      const shownCols = filteredCols.filter(c => c.visible);
      const hiddenCols = filteredCols.filter(c => !c.visible);

      listContainer.innerHTML = `
        <!-- Shown in table -->
        <div class="db-popover-section-header">
          <span>Показані в таблиці (${shownCols.length})</span>
          <button type="button" class="db-popover-action-link" id="dbHideAllBtn">Сховати всі</button>
        </div>
        <div class="db-popover-list" id="dbShownList" data-section="shown">
          ${shownCols.map(c => renderPropItemHtml(c)).join('')}
        </div>

        <!-- Hidden in table -->
        <div class="db-popover-section-header" style="margin-top: 6px;">
          <span>Приховані в таблиці (${hiddenCols.length})</span>
          ${hiddenCols.length > 0 ? '<button type="button" class="db-popover-action-link" id="dbShowAllBtn">Показати всі</button>' : ''}
        </div>
        <div class="db-popover-list db-popover-list-hidden" id="dbHiddenList" data-section="hidden">
          ${hiddenCols.length > 0
            ? hiddenCols.map(c => renderPropItemHtml(c)).join('')
            : '<div class="db-prop-empty-drop-hint">Перетягніть сюди стовпець, щоб приховати</div>'
          }
        </div>
      `;

      // Eye toggle listener
      listContainer.querySelectorAll('.db-prop-eye').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const propId = btn.getAttribute('data-prop-id');
          const targetCol = columns.find(c => c.id === propId);
          if (targetCol && !targetCol.primary) {
            targetCol.visible = !targetCol.visible;
            if (!targetCol.visible) {
              targetCol.pinned = false;
            }
            normalizeColumnsOrder();
            saveColumnsConfig(columns);
            renderTable();
            renderCalculations();
            updatePropList();
          }
        });
      });

      // Pin toggle listener in popover
      listContainer.querySelectorAll('.db-prop-pin').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const propId = btn.getAttribute('data-pin-id');
          const targetCol = columns.find(c => c.id === propId);
          if (targetCol) {
            targetCol.pinned = !targetCol.pinned;
            if (targetCol.pinned && !targetCol.visible) {
              targetCol.visible = true;
            }
            normalizeColumnsOrder();
            saveColumnsConfig(columns);
            renderTable();
            renderCalculations();
            updatePropList();
          }
        });
      });

      // Hide all button
      document.getElementById('dbHideAllBtn')?.addEventListener('click', () => {
        columns.forEach(c => {
          if (!c.primary) {
            c.visible = false;
            c.pinned = false;
          }
        });
        normalizeColumnsOrder();
        saveColumnsConfig(columns);
        renderTable();
        renderCalculations();
        updatePropList();
      });

      // Show all button
      document.getElementById('dbShowAllBtn')?.addEventListener('click', () => {
        columns.forEach(c => { c.visible = true; });
        normalizeColumnsOrder();
        saveColumnsConfig(columns);
        renderTable();
        renderCalculations();
        updatePropList();
      });

      // Drag and drop reordering
      setupPropDragAndDrop(listContainer);
    }

    function renderPropItemHtml(col) {
      return `
        <div class="db-prop-item" data-prop-id="${col.id}" data-prop-section="${col.visible ? 'shown' : 'hidden'}" draggable="true">
          <div class="db-prop-drag-handle" title="Перетягніть для зміни порядку"><i class="bi bi-grip-vertical"></i></div>
          <div class="db-prop-icon"><i class="bi ${col.icon}"></i></div>
          <span class="db-prop-label">${escapeHtml(col.label)}</span>
          <button type="button" class="db-prop-pin ${col.pinned ? 'is-pinned' : ''}" data-pin-id="${col.id}" title="${col.pinned ? 'Відкріпити стовпець' : 'Закріпити стовпець'}">
            <i class="bi ${col.pinned ? 'bi-pin-fill' : 'bi-pin-angle'}"></i>
          </button>
          <button type="button" class="db-prop-eye ${col.visible ? '' : 'is-col-hidden'} ${col.primary ? 'disabled' : ''}" data-prop-id="${col.id}" title="${col.primary ? 'Основне поле не можна приховати' : (col.visible ? 'Приховати стовпець' : 'Показати стовпець')}">
            <i class="bi ${col.visible ? 'bi-eye' : 'bi-eye-slash'}"></i>
          </button>
        </div>
      `;
    }

    function setupPropDragAndDrop(containerEl) {
      let draggedId = null;
      let currentTargetId = null;
      let currentDropPos = null;
      let currentTargetSection = null;
      let autoScrollRaf = null;
      let autoScrollSpeed = 0;

      function clearDropIndicators() {
        containerEl.querySelectorAll('.drop-target-before, .drop-target-after').forEach(el => {
          el.classList.remove('drop-target-before', 'drop-target-after');
        });
        containerEl.querySelectorAll('.db-popover-list.is-drop-zone-active').forEach(el => {
          el.classList.remove('is-drop-zone-active');
        });
      }

      function stepAutoScroll() {
        if (autoScrollSpeed !== 0) {
          containerEl.scrollTop += autoScrollSpeed;
          autoScrollRaf = requestAnimationFrame(stepAutoScroll);
        } else {
          autoScrollRaf = null;
        }
      }

      function updateAutoScroll(clientY) {
        const rect = containerEl.getBoundingClientRect();
        const edgeZone = 38;
        if (clientY < rect.top + edgeZone) {
          const ratio = Math.min(1, (rect.top + edgeZone - clientY) / edgeZone);
          autoScrollSpeed = -Math.max(2, Math.round(ratio * 8));
        } else if (clientY > rect.bottom - edgeZone) {
          const ratio = Math.min(1, (clientY - (rect.bottom - edgeZone)) / edgeZone);
          autoScrollSpeed = Math.max(2, Math.round(ratio * 8));
        } else {
          autoScrollSpeed = 0;
        }
        if (autoScrollSpeed !== 0 && !autoScrollRaf) {
          autoScrollRaf = requestAnimationFrame(stepAutoScroll);
        }
      }

      function stopAutoScroll() {
        autoScrollSpeed = 0;
        if (autoScrollRaf) {
          cancelAnimationFrame(autoScrollRaf);
          autoScrollRaf = null;
        }
      }

      containerEl.querySelectorAll('.db-prop-item').forEach(item => {
        item.addEventListener('dragstart', (e) => {
          draggedId = item.getAttribute('data-prop-id');
          currentTargetId = null;
          currentDropPos = null;
          currentTargetSection = null;
          e.dataTransfer.effectAllowed = 'move';
          try {
            e.dataTransfer.setData('text/plain', draggedId);
          } catch (_) {}
          requestAnimationFrame(() => {
            item.classList.add('dragging');
          });
        });

        item.addEventListener('dragend', () => {
          stopAutoScroll();
          clearDropIndicators();
          item.classList.remove('dragging');
          draggedId = null;
          currentTargetId = null;
          currentDropPos = null;
          currentTargetSection = null;
        });
      });

      containerEl.addEventListener('dragover', (e) => {
        if (!draggedId) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        updateAutoScroll(e.clientY);

        const draggedCol = columns.find(c => c.id === draggedId);
        if (!draggedCol) return;

        const overItem = e.target.closest('.db-prop-item');
        if (overItem) {
          const targetId = overItem.getAttribute('data-prop-id');
          const section = overItem.getAttribute('data-prop-section') || 'shown';

          if (draggedCol.primary && section === 'hidden') {
            clearDropIndicators();
            currentTargetId = null;
            currentTargetSection = null;
            return;
          }

          if (targetId === draggedId) {
            clearDropIndicators();
            currentTargetId = null;
            currentTargetSection = null;
            return;
          }

          const itemRect = overItem.getBoundingClientRect();
          const dropPos = e.clientY < (itemRect.top + itemRect.height / 2) ? 'before' : 'after';

          if (currentTargetId !== targetId || currentDropPos !== dropPos) {
            clearDropIndicators();
            currentTargetId = targetId;
            currentDropPos = dropPos;
            currentTargetSection = section;
            overItem.classList.add(dropPos === 'before' ? 'drop-target-before' : 'drop-target-after');
          }
          return;
        }

        const overList = e.target.closest('.db-popover-list');
        if (overList) {
          const section = overList.getAttribute('data-section') || 'shown';
          if (draggedCol.primary && section === 'hidden') {
            clearDropIndicators();
            currentTargetId = null;
            currentTargetSection = null;
            return;
          }

          const itemsInList = [...overList.querySelectorAll('.db-prop-item')].filter(
            el => el.getAttribute('data-prop-id') !== draggedId
          );

          clearDropIndicators();
          currentTargetSection = section;

          if (itemsInList.length === 0) {
            currentTargetId = null;
            currentDropPos = 'after';
            overList.classList.add('is-drop-zone-active');
          } else {
            const lastItem = itemsInList[itemsInList.length - 1];
            currentTargetId = lastItem.getAttribute('data-prop-id');
            currentDropPos = 'after';
            lastItem.classList.add('drop-target-after');
          }
        }
      });

      containerEl.addEventListener('dragleave', (e) => {
        if (!containerEl.contains(e.relatedTarget)) {
          stopAutoScroll();
        }
      });

      containerEl.addEventListener('drop', (e) => {
        if (!draggedId) return;
        e.preventDefault();
        stopAutoScroll();

        const fromIndex = columns.findIndex(c => c.id === draggedId);
        if (fromIndex === -1 || (!currentTargetId && !currentTargetSection)) {
          clearDropIndicators();
          return;
        }

        const [moved] = columns.splice(fromIndex, 1);

        if (currentTargetSection === 'shown') {
          moved.visible = true;
        } else if (currentTargetSection === 'hidden' && !moved.primary) {
          moved.visible = false;
          moved.pinned = false;
        }

        if (currentTargetId) {
          const targetCol = columns.find(c => c.id === currentTargetId);
          if (targetCol && moved.visible) {
            if (targetCol.pinned && currentDropPos === 'before') {
              moved.pinned = true;
            } else if (!targetCol.pinned && currentDropPos === 'after') {
              moved.pinned = false;
            } else if (!targetCol.pinned && currentDropPos === 'before' && moved.pinned) {
              moved.pinned = false;
            }
          }
          const toIndex = columns.findIndex(c => c.id === currentTargetId);
          if (toIndex !== -1) {
            const insertAt = currentDropPos === 'after' ? toIndex + 1 : toIndex;
            columns.splice(insertAt, 0, moved);
          } else {
            columns.push(moved);
          }
        } else {
          columns.push(moved);
        }

        clearDropIndicators();
        normalizeColumnsOrder();
        saveColumnsConfig(columns);
        renderTable();
        renderCalculations();
        updatePropList();
      });
    }

    updatePropList();

    // Property Search Input
    document.getElementById('dbPropSearchInput')?.addEventListener('input', (e) => {
      searchPropTerm = e.target.value.trim().toLowerCase();
      updatePropList();
    });

    // Reset columns to default configuration
    document.getElementById('dbResetPropsDefaultBtn')?.addEventListener('click', () => {
      columns = ALL_PROPERTIES.map(p => ({
        ...p,
        visible: p.defaultVisible,
        pinned: !!p.defaultPinned,
      }));
      normalizeColumnsOrder();
      saveColumnsConfig(columns);
      renderTable();
      renderCalculations();
      updatePropList();
      showToast('Налаштування колонок скинуто за замовчуванням', 'info');
    });

    document.getElementById('dbPropCloseBtn')?.addEventListener('click', () => {
      isPropsPopoverOpen = false;
      renderPropertiesPopover();
    });

    document.getElementById('dbPropBackBtn')?.addEventListener('click', () => {
      isPropsPopoverOpen = false;
      renderPropertiesPopover();
    });
  }

  propertiesBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    isFilterPopoverOpen = false;
    renderFilterPopover();
    isPresetsPopoverOpen = false;
    renderPresetsPopover();
    isPropsPopoverOpen = !isPropsPopoverOpen;
    renderPropertiesPopover();
  });

  // ══════════════════════════════════════════════════════
  // FILTER BUILDER POPOVER & ACTIVE PILLS
  // ══════════════════════════════════════════════════════
  const filterBtn = document.getElementById('dbFilterToggleBtn');
  const filterSlot = document.getElementById('dbFilterPopoverSlot');

  function renderFilterPopover() {
    if (!isFilterPopoverOpen) {
      filterSlot.innerHTML = '';
      return;
    }

    filterSlot.innerHTML = `
      <div class="db-popover db-popover-wide db-popover-left" id="dbFilterPopover">
        <div class="db-popover-header">
          <div class="db-popover-title">
            <i class="bi bi-funnel"></i>
            <span>Фільтри релізів</span>
          </div>
          <button type="button" class="db-popover-close" id="dbFilterCloseBtn">&times;</button>
        </div>

        <div class="db-filter-builder-body" id="dbFilterRowsList"></div>

        <div class="db-filter-builder-footer">
          <button type="button" class="db-filter-add-btn" id="dbAddFilterRowBtn">
            <i class="bi bi-plus-lg"></i>
            <span>Додати фільтр</span>
          </button>
          <div class="db-filter-footer-actions">
            <button type="button" class="db-popover-action-link" id="dbSaveFilterAsPresetBtn" title="Зберегти поточні умови фільтрації як новий пресет">
              <i class="bi bi-bookmark-plus"></i> Зберегти як пресет
            </button>
            <button type="button" class="db-popover-action-link" id="dbClearAllFiltersBtn" style="color: #ff5c5c;">
              Очистити всі
            </button>
          </div>
        </div>
      </div>
    `;

    updateFilterRows();

    document.getElementById('dbFilterCloseBtn')?.addEventListener('click', () => {
      isFilterPopoverOpen = false;
      renderFilterPopover();
    });

    document.getElementById('dbSaveFilterAsPresetBtn')?.addEventListener('click', () => {
      const name = prompt('Введіть назву для нового пресету фільтрів:');
      if (name && name.trim()) {
        saveCurrentAsPreset(name.trim());
      }
    });

    document.getElementById('dbAddFilterRowBtn')?.addEventListener('click', () => {
      activeFilters.push({ field: 'status', operator: 'equals', value: 'Завершено' });
      checkPresetMatch();
      saveFiltersConfig(activeFilters);
      updateFilterRows();
      updateFilterUI();
      updatePresetsUI();
      loadData();
    });

    document.getElementById('dbClearAllFiltersBtn')?.addEventListener('click', () => {
      activeFilters = [];
      activePresetId = 'sys_all';
      saveActivePresetId(activePresetId);
      saveFiltersConfig(activeFilters);
      updateFilterRows();
      updateFilterUI();
      updatePresetsUI();
      loadData();
    });
  }

  function updateFilterRows() {
    const containerEl = document.getElementById('dbFilterRowsList');
    if (!containerEl) return;

    if (activeFilters.length === 0) {
      containerEl.innerHTML = `
        <div class="db-filter-empty-state">
          Немає активних фільтрів.<br>Натисніть «Додати фільтр», щоб обрати критерії пошуку.
        </div>
      `;
      return;
    }

    containerEl.innerHTML = activeFilters.map((f, idx) => `
      <div class="db-filter-row" data-idx="${idx}">
        <select class="db-filter-select db-filter-prop-select" data-type="field">
          ${ALL_PROPERTIES.map(p => `
            <option value="${p.id}" ${f.field === p.id ? 'selected' : ''}>${escapeHtml(p.label)}</option>
          `).join('')}
        </select>

        <select class="db-filter-select db-filter-op-select" data-type="op">
          ${getOperatorsForField(f.field).map(op => `
            <option value="${op.id}" ${f.operator === op.id ? 'selected' : ''}>${escapeHtml(op.label)}</option>
          `).join('')}
        </select>

        ${renderFilterValueInput(f, idx)}

        <button type="button" class="db-filter-delete-btn" data-delete-idx="${idx}" title="Видалити фільтр">&times;</button>
      </div>
    `).join('');

    // Bind row change listeners
    containerEl.querySelectorAll('.db-filter-row').forEach(row => {
      const idx = parseInt(row.getAttribute('data-idx'), 10);
      const fieldSelect = row.querySelector('[data-type="field"]');
      const opSelect = row.querySelector('[data-type="op"]');
      const valInput = row.querySelector('[data-type="val"]');

      fieldSelect?.addEventListener('change', (e) => {
        activeFilters[idx].field = e.target.value;
        const availableOps = getOperatorsForField(e.target.value);
        activeFilters[idx].operator = availableOps[0].id;
        activeFilters[idx].value = getDefaultValueForField(e.target.value);
        checkPresetMatch();
        saveFiltersConfig(activeFilters);
        updateFilterRows();
        updateFilterUI();
        updatePresetsUI();
        loadData();
      });

      opSelect?.addEventListener('change', (e) => {
        activeFilters[idx].operator = e.target.value;
        checkPresetMatch();
        saveFiltersConfig(activeFilters);
        updateFilterRows();
        updateFilterUI();
        updatePresetsUI();
        loadData();
      });

      valInput?.addEventListener('input', (e) => {
        activeFilters[idx].value = e.target.value;
        checkPresetMatch();
        saveFiltersConfig(activeFilters);
        updateFilterUI();
        updatePresetsUI();
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => {
          loadData();
        }, 300);
      });

      valInput?.addEventListener('change', (e) => {
        activeFilters[idx].value = e.target.value;
        checkPresetMatch();
        saveFiltersConfig(activeFilters);
        updateFilterUI();
        updatePresetsUI();
        loadData();
      });
    });

    // Delete single filter
    containerEl.querySelectorAll('[data-delete-idx]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.getAttribute('data-delete-idx'), 10);
        activeFilters.splice(idx, 1);
        checkPresetMatch();
        saveFiltersConfig(activeFilters);
        updateFilterRows();
        updateFilterUI();
        updatePresetsUI();
        loadData();
      });
    });
  }

  function getOperatorsForField(field) {
    if (field === 'status') {
      return [
        { id: 'equals', label: 'дорівнює' },
        { id: 'not_equals', label: 'не дорівнює' },
        { id: 'is_empty', label: 'порожньо' },
        { id: 'is_not_empty', label: 'не порожньо' },
      ];
    }
    if (['dub_info', 'sub_info', 'problems', 'were_watch'].includes(field)) {
      return [
        { id: 'contains', label: 'містить' },
        { id: 'not_contains', label: 'не містить' },
        { id: 'is_empty', label: 'порожньо' },
        { id: 'is_not_empty', label: 'не порожньо' },
      ];
    }
    if (['start_date', 'end_date', 'period', 'created_time', 'last_edited'].includes(field)) {
      return [
        { id: 'after', label: 'пізніше або в' },
        { id: 'before', label: 'раніше або в' },
        { id: 'year', label: 'у році' },
        { id: 'is_empty', label: 'порожньо' },
        { id: 'is_not_empty', label: 'не порожньо' },
      ];
    }
    if (field === 'id') {
      return [
        { id: 'equals', label: 'дорівнює' },
        { id: 'greater', label: '>=' },
        { id: 'less', label: '<=' },
      ];
    }
    if (field === 'is_composite') {
      return [
        { id: 'equals', label: 'є' },
      ];
    }
    // Standard text / relation
    return [
      { id: 'contains', label: 'містить' },
      { id: 'not_contains', label: 'не містить' },
      { id: 'equals', label: 'дорівнює' },
      { id: 'starts_with', label: 'починається з' },
      { id: 'is_empty', label: 'порожньо' },
      { id: 'is_not_empty', label: 'не порожньо' },
    ];
  }

  function getDefaultValueForField(field) {
    if (field === 'status') return 'Завершено';
    if (field === 'dub_info') return 'Малоголоска (1-4)';
    if (field === 'sub_info') return 'Софтсаб';
    if (field === 'were_watch') return 'Анітюб';
    if (field === 'is_composite') return 'true';
    return '';
  }

  function renderFilterValueInput(f, idx) {
    if (f.operator === 'is_empty' || f.operator === 'is_not_empty') {
      return '<div class="db-filter-val-input db-filter-empty-val">(без значення)</div>';
    }

    if (f.field === 'status') {
      const statuses = metaOptions.statuses || ['Завершено', 'В процесі', 'Відкладено', 'Закинуто', 'Невідомо'];
      return `
        <select class="db-filter-select db-filter-val-input" data-type="val">
          ${statuses.map(st => `<option value="${escapeAttr(st)}" ${f.value === st ? 'selected' : ''}>${escapeHtml(st)}</option>`).join('')}
        </select>
      `;
    }

    if (f.field === 'dub_info' && metaOptions.dub_options?.length > 0) {
      return `
        <input type="text" list="dubOptionsList_${idx}" class="db-filter-input db-filter-val-input" data-type="val" value="${escapeAttr(f.value || '')}" placeholder="Тип озвучки...">
        <datalist id="dubOptionsList_${idx}">
          ${metaOptions.dub_options.map(opt => `<option value="${escapeAttr(opt)}"></option>`).join('')}
        </datalist>
      `;
    }

    if (f.field === 'sub_info' && metaOptions.sub_options?.length > 0) {
      return `
        <input type="text" list="subOptionsList_${idx}" class="db-filter-input db-filter-val-input" data-type="val" value="${escapeAttr(f.value || '')}" placeholder="Тип субтитрів...">
        <datalist id="subOptionsList_${idx}">
          ${metaOptions.sub_options.map(opt => `<option value="${escapeAttr(opt)}"></option>`).join('')}
        </datalist>
      `;
    }

    if (f.field === 'were_watch') {
      const watchList = metaOptions.watch_options?.length > 0
        ? metaOptions.watch_options
        : WERE_WATCH_PLATFORMS.map(p => p.name);
      return `
        <input type="text" list="watchOptionsList_${idx}" class="db-filter-input db-filter-val-input" data-type="val" value="${escapeAttr(f.value || '')}" placeholder="Платформа...">
        <datalist id="watchOptionsList_${idx}">
          ${watchList.map(opt => `<option value="${escapeAttr(opt)}"></option>`).join('')}
        </datalist>
      `;
    }

    if (f.field === 'is_composite') {
      return `
        <select class="db-filter-select db-filter-val-input" data-type="val">
          <option value="true" ${f.value === 'true' ? 'selected' : ''}>Так (збірний)</option>
          <option value="false" ${f.value === 'false' ? 'selected' : ''}>Ні (звичайний)</option>
        </select>
      `;
    }

    if (['start_date', 'end_date', 'period', 'created_time', 'last_edited'].includes(f.field) && f.operator !== 'year') {
      return `<input type="date" class="db-filter-input db-filter-val-input" data-type="val" value="${escapeAttr(f.value || '')}">`;
    }

    return `<input type="text" class="db-filter-input db-filter-val-input" data-type="val" value="${escapeAttr(f.value || '')}" placeholder="Значення...">`;
  }

  // Update Filter pills bar and count badge
  function updateFilterUI() {
    const countBadge = document.getElementById('dbFilterCountBadge');
    const filterBtnEl = document.getElementById('dbFilterToggleBtn');
    const pillsBar = document.getElementById('dbFiltersBar');

    const count = activeFilters.length;
    if (countBadge) {
      countBadge.textContent = String(count);
      countBadge.style.display = count > 0 ? 'inline-flex' : 'none';
    }
    if (filterBtnEl) {
      filterBtnEl.classList.toggle('active', count > 0);
    }

    if (pillsBar) {
      const isCustomSort = sortField !== 'id' || sortOrder !== 'desc';
      const activePreset = getActivePreset();
      const hasPresetPill = activePreset && activePreset.id !== 'sys_all';
      if (count === 0 && !isCustomSort && !hasPresetPill) {
        pillsBar.style.display = 'none';
        pillsBar.innerHTML = '';
      } else {
        pillsBar.style.display = 'flex';

        let presetPillHtml = '';
        if (hasPresetPill) {
          presetPillHtml = `
            <div class="db-filter-preset-pill" id="dbPresetPill" title="Активний пресет: ${escapeHtml(activePreset.name)}. Клікніть для вибору іншого пресету">
              <i class="bi ${activePreset.icon || 'bi-bookmark-star'}"></i>
              <span>${escapeHtml(activePreset.name)}</span>
            </div>
          `;
        }

        let sortPillHtml = '';
        if (isCustomSort) {
          const sortProp = ALL_PROPERTIES.find(p => p.id === sortField) || { label: sortField };
          const sortDirText = sortOrder === 'asc' ? 'зростання' : 'спадання';
          const sortIcon = sortOrder === 'asc' ? 'bi-sort-up' : 'bi-sort-down';
          sortPillHtml = `
            <div class="db-filter-pill db-sort-pill" id="dbSortResetPill" title="Сортування: ${escapeHtml(sortProp.label)} (${sortDirText}). Клікніть для повернення до стандартного сортування (ID за спаданням)">
              <i class="bi ${sortIcon}"></i>
              <span class="db-filter-pill-label">Сортування:</span>
              <span class="db-filter-pill-val">${escapeHtml(sortProp.label)} (${sortDirText})</span>
              <span class="db-filter-pill-remove" id="dbSortResetBtn" title="Скинути сортування">&times;</span>
            </div>
          `;
        }

        const filterPillsHtml = activeFilters.map((f, idx) => {
          const prop = ALL_PROPERTIES.find(p => p.id === f.field) || { label: f.field };
          const opList = getOperatorsForField(f.field);
          const op = opList.find(o => o.id === f.operator) || { label: f.operator };
          const valDisplay = (f.operator === 'is_empty' || f.operator === 'is_not_empty') ? '' : `: «${escapeHtml(String(f.value || ''))}»`;
          return `
            <div class="db-filter-pill" data-pill-idx="${idx}" title="Клікніть для редагування">
              <span class="db-filter-pill-label">${escapeHtml(prop.label)}</span>
              <span class="db-filter-pill-op">${escapeHtml(op.label)}</span>
              ${valDisplay ? `<span class="db-filter-pill-val">${valDisplay}</span>` : ''}
              <span class="db-filter-pill-remove" data-remove-idx="${idx}" title="Видалити">&times;</span>
            </div>
          `;
        }).join('');

        const clearBtnHtml = (count > 0 || hasPresetPill) ? `
          <button type="button" class="db-filters-clear-all" id="dbClearAllPillsBtn" title="Очистити всі фільтри та скинути пресет">
            <i class="bi bi-trash3"></i>
            <span>Очистити фільтри</span>
          </button>
        ` : '';

        pillsBar.innerHTML = presetPillHtml + sortPillHtml + filterPillsHtml + clearBtnHtml;

        // Preset pill click -> toggle presets popover
        pillsBar.querySelector('#dbPresetPill')?.addEventListener('click', (e) => {
          e.stopPropagation();
          isFilterPopoverOpen = false;
          renderFilterPopover();
          isPropsPopoverOpen = false;
          renderPropertiesPopover();
          isPresetsPopoverOpen = !isPresetsPopoverOpen;
          renderPresetsPopover();
        });

        // Reset sort click handler
        if (isCustomSort) {
          const sortResetEl = pillsBar.querySelector('#dbSortResetPill');
          if (sortResetEl) {
            sortResetEl.addEventListener('click', (e) => {
              e.stopPropagation();
              sortField = 'id';
              sortOrder = 'desc';
              saveSortConfig(sortField, sortOrder);
              updateFilterUI();
              renderTable();
              loadData();
            });
          }
        }

        pillsBar.querySelectorAll('[data-remove-idx]').forEach(btn => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const idx = parseInt(btn.getAttribute('data-remove-idx'), 10);
            activeFilters.splice(idx, 1);
            checkPresetMatch();
            saveFiltersConfig(activeFilters);
            updateFilterUI();
            updateFilterRows();
            updatePresetsUI();
            loadData();
          });
        });

        pillsBar.querySelectorAll('.db-filter-pill:not(.db-sort-pill)').forEach(pill => {
          pill.addEventListener('click', () => {
            isFilterPopoverOpen = true;
            renderFilterPopover();
          });
        });

        document.getElementById('dbClearAllPillsBtn')?.addEventListener('click', () => {
          activeFilters = [];
          activePresetId = 'sys_all';
          saveActivePresetId(activePresetId);
          saveFiltersConfig(activeFilters);
          updateFilterUI();
          updateFilterRows();
          updatePresetsUI();
          loadData();
        });
      }
    }
  }

  filterBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    isPropsPopoverOpen = false;
    renderPropertiesPopover();
    isPresetsPopoverOpen = false;
    renderPresetsPopover();
    isFilterPopoverOpen = !isFilterPopoverOpen;
    renderFilterPopover();
  });

  // Delegated listeners for 2-line cell overflow popover (hover & click)
  const tableBodyEl = document.getElementById('dbTableBody');
  const tableWrapperEl = document.getElementById('dbTableWrapper');

  tableBodyEl?.addEventListener('mouseover', (e) => {
    const td = e.target.closest('td.has-cell-overflow');
    if (!td) return;
    clearTimeout(overflowCloseTimer);
    if (activeOverflowTd === td) return;
    if (isOverflowPinned) return;
    clearTimeout(overflowOpenTimer);
    overflowOpenTimer = setTimeout(() => {
      openCellOverflowPopover(td, false);
    }, 180);
  });

  tableBodyEl?.addEventListener('mouseout', (e) => {
    const td = e.target.closest('td.has-cell-overflow');
    if (!td) return;
    const related = e.relatedTarget;
    if (related && (td.contains(related) || related.closest('#dbCellOverflowPopover'))) {
      return;
    }
    clearTimeout(overflowOpenTimer);
    if (!isOverflowPinned) {
      overflowCloseTimer = setTimeout(closeCellOverflowPopover, 180);
    }
  });

  tableBodyEl?.addEventListener('click', (e) => {
    const badge = e.target.closest('.db-cell-overflow-badge');
    const td = e.target.closest('td.has-cell-overflow');
    if (!td) return;
    if (badge || (!e.target.closest('a') && !e.target.closest('button'))) {
      e.stopPropagation();
      if (activeOverflowTd === td && isOverflowPinned) {
        closeCellOverflowPopover();
      } else {
        openCellOverflowPopover(td, true);
      }
    }
  });

  tableWrapperEl?.addEventListener('scroll', () => {
    if (activeOverflowTd) {
      closeCellOverflowPopover();
    }
  }, { passive: true });

  // Close popovers on click outside
  document.addEventListener('click', (e) => {
    if (isPropsPopoverOpen && !e.target.closest('#dbPropertiesPopover') && !e.target.closest('#dbPropertiesBtn')) {
      isPropsPopoverOpen = false;
      renderPropertiesPopover();
    }
    if (isFilterPopoverOpen && !e.target.closest('#dbFilterPopover') && !e.target.closest('#dbFilterToggleBtn')) {
      isFilterPopoverOpen = false;
      renderFilterPopover();
    }
    if (isPresetsPopoverOpen && !e.target.closest('#dbPresetsPopover') && !e.target.closest('#dbPresetsBtn')) {
      isPresetsPopoverOpen = false;
      renderPresetsPopover();
    }
    if (activeOverflowTd && !e.target.closest('#dbCellOverflowPopover') && !e.target.closest('td.has-cell-overflow')) {
      closeCellOverflowPopover();
    }
  }, { signal: tableSignal });

  // Sidebar Toggle Button (Full Width mode)
  const sidebarToggleBtn = document.getElementById('dbSidebarToggleBtn');
  const updateSidebarToggleBtnState = () => {
    if (!sidebarToggleBtn) return;
    const isCollapsed = document.body.classList.contains('admin-sidebar-collapsed');
    sidebarToggleBtn.classList.toggle('active', isCollapsed);
    sidebarToggleBtn.title = isCollapsed
      ? 'Показати бічну панель (Ctrl+B / Alt+S)'
      : 'Сховати бічну панель (Ctrl+B / Alt+S)';
  };

  sidebarToggleBtn?.addEventListener('click', () => {
    if (typeof window.__toggleAdminSidebar === 'function') {
      window.__toggleAdminSidebar();
      updateSidebarToggleBtnState();
    }
  });
  updateSidebarToggleBtnState();

  const onKeydownSidebarUpdate = (e) => {
    if (e.key === 'Escape' && activeOverflowTd) {
      closeCellOverflowPopover();
    }
    setTimeout(updateSidebarToggleBtnState, 60);
  };
  document.addEventListener('keydown', onKeydownSidebarUpdate, { signal: tableSignal });

  // Reset Column Widths Button in Toolbar
  document.getElementById('dbResetColWidthsBtn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    colWidths = { ...DEFAULT_COL_WIDTHS };
    saveColWidths(colWidths);
    renderTable();
    renderCalculations();
    const resetBtn = document.getElementById('dbResetColWidthsBtn');
    if (resetBtn) {
      const origHtml = resetBtn.innerHTML;
      resetBtn.innerHTML = '<i class="bi bi-check2"></i>';
      resetBtn.classList.add('is-success');
      setTimeout(() => {
        const btn = document.getElementById('dbResetColWidthsBtn');
        if (btn) {
          btn.innerHTML = origHtml;
          btn.classList.remove('is-success');
        }
      }, 1200);
    }
  });

  // CSV Export Button
  document.getElementById('dbExportBtn')?.addEventListener('click', () => {
    exportToCsv(tableData.items, getOrderedVisibleCols());
  });

  // New Release Button
  document.getElementById('dbNewReleaseBtn')?.addEventListener('click', () => {
    const releaseNavBtn = document.querySelector('.admin-nav-item[data-tab="release"]');
    if (releaseNavBtn) {
      releaseNavBtn.click();
    }
  });

  // Helper: Export current visible items to CSV
  function exportToCsv(items, visibleCols) {
    if (!items || items.length === 0) {
      showToast('Немає даних для експорту', 'warning');
      return;
    }

    const headers = visibleCols.map(c => `"${c.label.replace(/"/g, '""')}"`);
    const rows = items.map(rel => {
      return visibleCols.map(c => {
        let val = '';
        if (c.id === 'team') {
          val = (rel.teams || []).map(t => t.name).join(', ');
        } else if (c.id === 'title_rel') {
          val = (rel.anime_titles || []).map(t => t.title).join(', ');
        } else if (c.id === 'voices') {
          val = (rel.voices || []).map(v => v.extra_info ? `${v.name} (${v.extra_info})` : v.name).join(', ');
        } else if (c.id === 'translators') {
          val = (rel.translators || []).map(t => t.extra_info ? `${t.name} (${t.extra_info})` : t.name).join(', ');
        } else if (c.id === 'other_participants') {
          val = (rel.other_participants || []).map(p => {
            const roleMeta = getParticipantRoleMeta(p.role);
            return `${p.name} (${roleMeta.label}${p.extra_info ? `: ${p.extra_info}` : ''})`;
          }).join(', ');
        } else if (c.id === 'dub_info') {
          const vc = typeof rel.voice_count === 'number' ? rel.voice_count : (rel.voices || []).length;
          const parts = [];
          if (vc > 0) parts.push(formatVoiceCount(vc));
          parts.push(...filterLegacyDubInfo(rel.dub_info || []));
          val = parts.join(', ');
        } else if (c.id === 'sub_info') {
          val = (rel.sub_info || []).join(', ');
        } else if (c.id === 'start_date') {
          val = rel.start_date ? String(rel.start_date).slice(0, 10) : '';
        } else if (c.id === 'end_date') {
          val = rel.end_date ? String(rel.end_date).slice(0, 10) : '';
        } else if (c.id === 'period') {
          val = [rel.start_date, rel.end_date].filter(Boolean).map(d => String(d).slice(0, 10)).join(' – ');
        } else if (c.id === 'is_composite') {
          val = rel.is_composite ? `Так (${(rel.anime_titles || []).length})` : 'Ні';
        } else if (c.id === 'torrents') {
          val = rel.torrents_count !== undefined ? String(rel.torrents_count) : '0';
        } else if (c.id === 'were_watch') {
          const platforms = (Array.isArray(rel.were_watch) ? rel.were_watch : []).map(normalizeWatchItem).filter(Boolean);
          val = platforms.map(p => p.name).join(', ');
        } else if (c.id === 'sitelink' || c.id === 'fexlink') {
          val = rel[c.id] || '';
        } else if (c.id === 'problems') {
          val = Array.isArray(rel.problems) ? rel.problems.join(', ') : (rel.problems || '');
        } else if (c.id === 'total_episodes') {
          val = rel.total_episodes || (rel.anime_titles?.[0]?.episodes || '');
        } else if (c.id === 'created_time') {
          val = rel.created_time ? String(rel.created_time).slice(0, 10) : '';
        } else if (c.id === 'last_edited') {
          val = rel.last_edited ? String(rel.last_edited).slice(0, 10) : '';
        } else if (c.id === 'poster') {
          val = rel.poster || '';
        } else {
          val = rel[c.id] !== undefined && rel[c.id] !== null ? String(rel[c.id]) : '';
        }

        return `"${val.replace(/"/g, '""')}"`;
      }).join(';');
    });

    const csvContent = '\uFEFF' + [headers.join(';'), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `voc_all_releases_export_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Експортовано ${rows.length} релізів у CSV`, 'success');
  }

  // Load Initial Data
  updateFilterUI();
  loadData();
}

// ══════════════════════════════════════════════════════
// PERSISTENCE HELPERS (localStorage)
// ══════════════════════════════════════════════════════
function loadColumnsConfig() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_COLUMNS);
    if (saved) {
      const parsed = JSON.parse(saved);
      const idMap = new Map(parsed.map(c => [c.id, c]));
      const merged = [];
      parsed.forEach(c => {
        const found = ALL_PROPERTIES.find(p => p.id === c.id);
        if (found) {
          let isVisible = c.visible !== undefined ? c.visible : found.defaultVisible;
          if (c.id === 'period' && !idMap.has('start_date')) {
            isVisible = false;
          }
          merged.push({
            ...found,
            visible: isVisible,
            pinned: c.pinned !== undefined ? c.pinned : (found.defaultPinned || false),
          });
        }
      });
      ALL_PROPERTIES.forEach((p, idx) => {
        if (!idMap.has(p.id)) {
          const newEntry = {
            ...p,
            visible: p.defaultVisible,
            pinned: !!p.defaultPinned,
          };
          let inserted = false;
          if (idx > 0) {
            const prevId = ALL_PROPERTIES[idx - 1].id;
            const prevIdx = merged.findIndex(m => m.id === prevId);
            if (prevIdx !== -1) {
              merged.splice(prevIdx + 1, 0, newEntry);
              inserted = true;
            }
          }
          if (!inserted) {
            merged.push(newEntry);
          }
        }
      });
      return merged;
    }
  } catch (_) {}

  return ALL_PROPERTIES.map(p => ({
    ...p,
    visible: p.defaultVisible,
    pinned: !!p.defaultPinned,
  }));
}

function saveColumnsConfig(columns) {
  try {
    const toSave = columns.map(c => ({ id: c.id, visible: c.visible, pinned: !!c.pinned }));
    localStorage.setItem(STORAGE_KEY_COLUMNS, JSON.stringify(toSave));
  } catch (_) {}
}

function loadColWidths() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_WIDTHS);
    if (saved) return JSON.parse(saved);
  } catch (_) {}
  return { ...DEFAULT_COL_WIDTHS };
}

function saveColWidths(widths) {
  try {
    localStorage.setItem(STORAGE_KEY_WIDTHS, JSON.stringify(widths));
  } catch (_) {}
}

function loadCalculationModes() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_CALCS);
    if (saved) return JSON.parse(saved);
  } catch (_) {}
  return {
    status: 'count_all',
    team: 'count_values',
  };
}

function saveCalculationModes(modes) {
  try {
    localStorage.setItem(STORAGE_KEY_CALCS, JSON.stringify(modes));
  } catch (_) {}
}

function loadSortConfig() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_SORT);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && parsed.field && (parsed.order === 'asc' || parsed.order === 'desc')) {
        return { field: parsed.field, order: parsed.order };
      }
    }
  } catch (_) {}
  return { field: 'id', order: 'desc' };
}

function saveSortConfig(field, order) {
  try {
    localStorage.setItem(STORAGE_KEY_SORT, JSON.stringify({ field, order }));
  } catch (_) {}
}

function loadSavedFilters() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_FILTERS);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (_) {}
  return [];
}

function saveFiltersConfig(filters) {
  try {
    localStorage.setItem(STORAGE_KEY_FILTERS, JSON.stringify(filters || []));
  } catch (_) {}
}

function loadPresetsConfig() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_PRESETS);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (_) {}
  return [];
}

function savePresetsConfig(presets) {
  try {
    localStorage.setItem(STORAGE_KEY_PRESETS, JSON.stringify(presets || []));
  } catch (_) {}
}

function loadActivePresetId() {
  try {
    return localStorage.getItem(STORAGE_KEY_ACTIVE_PRESET) || 'sys_all';
  } catch (_) {}
  return 'sys_all';
}

function saveActivePresetId(id) {
  try {
    if (id) {
      localStorage.setItem(STORAGE_KEY_ACTIVE_PRESET, id);
    } else {
      localStorage.removeItem(STORAGE_KEY_ACTIVE_PRESET);
    }
  } catch (_) {}
}

