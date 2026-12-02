/**
 * Admin Module: Hikka Seasonal Parser
 * Modern ECMAScript module.
 */

import { Api } from '../../api.js';
import { escapeHtml } from '../detailsUtils.js';
import { escapeAttr } from '../../components/animeForm.js';
import { createCustomSelect } from '../../components/select.js';
import { confirmDialog } from '../../components/confirmModal.js';
import { openQuickViewModal } from '../../components/quickViewModal.js';

export function renderHikkaSeasonTab(container, { showAlert, switchTab }) {
  const currentYear = new Date().getFullYear();
  container.innerHTML = `
    <div class="admin-section-header">
      <h2 class="admin-section-title">Сезонний парсер Hikka</h2>
      <p class="admin-section-desc">Отримання всіх аніме-тайтлів за вказаний рік і сезон з Hikka API та додавання нових тайтлів у базу VOC-ALL.</p>
    </div>

    <div class="season-toolbar">
      <div class="season-toolbar-main">
        <div class="season-inputs-group">
          <input type="number" id="seasonYearInput" class="input-control mono-num season-year-input" min="1970" max="2035" value="${currentYear}">
          <div id="seasonSelectContainer" class="season-select-container"></div>
        </div>
        <button type="button" id="loadSeasonBtn" class="btn primary season-search-btn">
          <i class="bi bi-search"></i>
          <span>Знайти тайтли</span>
        </button>
      </div>
      <div class="season-batch-actions is-hidden" id="seasonBatchActions">
        <button type="button" id="batchImportNewBtn" class="btn success season-batch-btn">
          <i class="bi bi-cloud-arrow-down-fill"></i>
          <span id="batchImportBtnText">Імпортувати всі нові</span>
        </button>
      </div>
    </div>

    <div id="seasonFilterPills" class="season-filter-section is-hidden">
      <!-- Status Filters Row -->
      <div class="season-filter-row">
        <span class="season-filter-label">Статус:</span>
        <div class="admin-filter-pills status-pills" id="seasonStatusPills">
          <button type="button" class="admin-filter-pill active" data-filter="all">
            <span>Усі</span> <span class="admin-filter-pill-badge mono-num" id="countPillAll">0</span>
          </button>
          <button type="button" class="admin-filter-pill" data-filter="new">
            <span>Тільки нові</span> <span class="admin-filter-pill-badge mono-num" id="countPillNew">0</span>
          </button>
          <button type="button" class="admin-filter-pill" data-filter="existing">
            <span>Вже в базі</span> <span class="admin-filter-pill-badge mono-num" id="countPillExisting">0</span>
          </button>
        </div>
      </div>

      <!-- Format Filters Row -->
      <div class="season-filter-row">
        <span class="season-filter-label">Формат:</span>
        <div class="admin-filter-pills format-pills" id="seasonFormatPills">
          <button type="button" class="admin-filter-pill active" data-format="all">
            <span>Всі формати</span> <span class="admin-filter-pill-badge mono-num" id="countFormatAll">0</span>
          </button>
          <button type="button" class="admin-filter-pill" data-format="tv_ona">
            <span>ТБ, ОМА</span> <span class="admin-filter-pill-badge mono-num" id="countFormatTvOna">0</span>
          </button>
          <button type="button" class="admin-filter-pill" data-format="movie">
            <span>Фільми</span> <span class="admin-filter-pill-badge mono-num" id="countFormatMovie">0</span>
          </button>
          <button type="button" class="admin-filter-pill" data-format="other">
            <span>Інші</span> <span class="admin-filter-pill-badge mono-num" id="countFormatOther">0</span>
          </button>
        </div>
      </div>
    </div>

    <div id="seasonResultsContainer"></div>
  `;

  const seasonSelectContainer = document.getElementById('seasonSelectContainer');
  let selectedSeason = 'summer';
  const month = new Date().getMonth() + 1;
  if (month >= 1 && month <= 3) selectedSeason = 'winter';
  else if (month >= 4 && month <= 6) selectedSeason = 'spring';
  else if (month >= 7 && month <= 9) selectedSeason = 'summer';
  else selectedSeason = 'fall';

  createCustomSelect({
    container: seasonSelectContainer,
    id: 'seasonSelectDropdown',
    options: [
      { value: 'winter', label: 'Зима (Winter)' },
      { value: 'spring', label: 'Весна (Spring)' },
      { value: 'summer', label: 'Літо (Summer)' },
      { value: 'fall', label: 'Осінь (Fall)' },
    ],
    value: selectedSeason,
    onChange: (val) => { selectedSeason = val; }
  });

  const yearInput = document.getElementById('seasonYearInput');
  const loadBtn = document.getElementById('loadSeasonBtn');
  const resultsContainer = document.getElementById('seasonResultsContainer');
  const filterSection = document.getElementById('seasonFilterPills');
  const statusPillsContainer = document.getElementById('seasonStatusPills');
  const formatPillsContainer = document.getElementById('seasonFormatPills');
  const batchActions = document.getElementById('seasonBatchActions');
  const batchImportBtn = document.getElementById('batchImportNewBtn');
  const batchImportText = document.getElementById('batchImportBtnText');

  let allItems = [];
  let currentFilter = 'all'; // 'all', 'new', 'existing'
  let currentFormatFilter = 'all'; // 'all', 'tv_ona', 'movie', 'other'

  function getFormatCategory(it) {
    const fmt = (it.format || '').toLowerCase().trim();
    if (['тб', 'ома', 'ова', 'tv', 'ona', 'ova', 'tv_series'].includes(fmt)) return 'tv_ona';
    if (['фільм', 'фільми', 'movie'].includes(fmt)) return 'movie';
    return 'other';
  }

  const FORMAT_GROUPS = [
    { key: 'tv_ona', title: 'ТБ та ОМА', icon: 'bi-tv' },
    { key: 'movie', title: 'Фільми', icon: 'bi-film' },
    { key: 'other', title: 'Інші формати', icon: 'bi-collection' },
  ];

  function updateFilterBadges() {
    const newItems = allItems.filter(it => !it.existing);
    const existingItems = allItems.filter(it => !!it.existing);

    const pillAll = document.getElementById('countPillAll');
    if (pillAll) pillAll.textContent = allItems.length;
    const pillNew = document.getElementById('countPillNew');
    if (pillNew) pillNew.textContent = newItems.length;
    const pillEx = document.getElementById('countPillExisting');
    if (pillEx) pillEx.textContent = existingItems.length;

    // Format counts matching the current status filter
    let statusFiltered = allItems;
    if (currentFilter === 'new') statusFiltered = newItems;
    else if (currentFilter === 'existing') statusFiltered = existingItems;

    const countFormatAll = document.getElementById('countFormatAll');
    if (countFormatAll) countFormatAll.textContent = statusFiltered.length;

    const countTvOna = statusFiltered.filter(it => getFormatCategory(it) === 'tv_ona').length;
    const countMovie = statusFiltered.filter(it => getFormatCategory(it) === 'movie').length;
    const countOther = statusFiltered.filter(it => getFormatCategory(it) === 'other').length;

    const pillTvOna = document.getElementById('countFormatTvOna');
    if (pillTvOna) pillTvOna.textContent = countTvOna;
    const pillMovie = document.getElementById('countFormatMovie');
    if (pillMovie) pillMovie.textContent = countMovie;
    const pillOther = document.getElementById('countFormatOther');
    if (pillOther) pillOther.textContent = countOther;
  }

  async function loadSeasonData() {
    const year = parseInt(yearInput.value, 10);
    if (!year || isNaN(year)) {
      if (typeof showAlert === 'function') showAlert('Вкажіть коректний рік', 'error');
      return;
    }

    loadBtn.disabled = true;
    loadBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> <span>Пошук...</span>';
    resultsContainer.innerHTML = '<div class="spinner spinner-center season-loading-spinner"></div>';
    filterSection.classList.add('is-hidden');
    batchActions.classList.add('is-hidden');

    try {
      const res = await Api.adminGetHikkaSeason({ year, season: selectedSeason, size: 100 });
      // Filter out clips entirely
      allItems = (res.items || []).filter(it => !['кліп', 'clip', 'music'].includes(String(it.format || '').toLowerCase()));

      const newItems = allItems.filter(it => !it.existing);

      updateFilterBadges();
      filterSection.classList.remove('is-hidden');

      if (newItems.length > 0) {
        batchActions.classList.remove('is-hidden');
        if (batchImportText) batchImportText.textContent = `Імпортувати всі нові (${newItems.length})`;
      } else {
        batchActions.classList.add('is-hidden');
      }

      renderSeasonItems();
    } catch (err) {
      resultsContainer.innerHTML = `<div class="empty-state-container">Помилка: ${escapeHtml(err.message)}</div>`;
    } finally {
      loadBtn.disabled = false;
      loadBtn.innerHTML = '<i class="bi bi-search"></i> <span>Знайти тайтли</span>';
    }
  }

  function renderCardHtml(it) {
    const isNew = !it.existing;
    const existingTitle = it.existing;
    return `
      <div class="admin-season-card">
        <img src="${escapeHtml(it.poster || '/images/no-poster.svg')}" class="admin-season-thumb" alt="Poster" onerror="this.onerror=null; this.src='/images/no-poster.svg'">
        <div class="admin-season-info">
          <div class="admin-season-title truncate" title="${escapeHtml(it.title)}">${escapeHtml(it.title)}</div>
          ${it.romaji ? `<div class="admin-season-romaji truncate" title="${escapeHtml(it.romaji)}">${escapeHtml(it.romaji)}</div>` : ''}
          <div class="admin-season-meta">
            <span>${escapeHtml(it.format || 'ТБ')}</span> • 
            <span>${escapeHtml(it.episodes ? it.episodes + ' сер.' : 'Серії ?')}</span> • 
            <span>${it.status === 'ongoing' ? 'Онґоїнґ' : (it.status === 'finished' ? 'Завершено' : 'Анонс')}</span>
          </div>
          <div class="admin-season-status-pill">
            ${isNew 
              ? '<span class="badge blue">Новий для каталогу</span>' 
              : `<a href="#/anime/${existingTitle.id}" target="_blank" rel="noopener noreferrer" class="badge green" title="Відкрити сторінку тайтлу">В базі: <span class="mono-num">#${existingTitle.id}</span> <i class="bi bi-box-arrow-up-right"></i></a>`
            }
          </div>
          <div class="admin-season-actions">
            ${isNew ? `
              <button type="button" class="btn small primary import-single-btn" data-slug="${escapeAttr(it.slug)}">
                <i class="bi bi-plus-lg"></i> <span>Додати</span>
              </button>
              <button type="button" class="btn small prefill-form-btn" data-slug="${escapeAttr(it.slug)}" title="Відкрити форму з підставленими даними">
                <i class="bi bi-pencil-square"></i> <span>У формі</span>
              </button>
            ` : `
              <button type="button" class="btn small view-season-existing-btn" data-id="${existingTitle.id}" title="Переглянути тайтл у модальному вікні">
                <i class="bi bi-eye"></i> <span>Переглянути</span>
              </button>
              <a href="#/anime/${existingTitle.id}" target="_blank" rel="noopener noreferrer" class="btn small icon-only" title="Відкрити на окремій сторінці">
                <i class="bi bi-box-arrow-up-right"></i>
              </a>
            `}
          </div>
        </div>
      </div>
    `;
  }

  function renderSeasonItems() {
    // Filter by status
    let statusFiltered = allItems;
    if (currentFilter === 'new') statusFiltered = allItems.filter(it => !it.existing);
    else if (currentFilter === 'existing') statusFiltered = allItems.filter(it => !!it.existing);

    // Filter by format
    let finalFiltered = statusFiltered;
    if (currentFormatFilter !== 'all') {
      finalFiltered = statusFiltered.filter(it => getFormatCategory(it) === currentFormatFilter);
    }

    if (!finalFiltered.length) {
      resultsContainer.innerHTML = '<div class="empty-state-container">Не знайдено тайтлів за вибраними фільтрами</div>';
      return;
    }

    // Render grouped by format
    const groupsToRender = currentFormatFilter === 'all' 
      ? FORMAT_GROUPS 
      : FORMAT_GROUPS.filter(g => g.key === currentFormatFilter);

    const sectionsHtml = groupsToRender.map(grp => {
      const grpItems = finalFiltered.filter(it => getFormatCategory(it) === grp.key);
      if (!grpItems.length) return '';

      return `
        <div class="admin-season-group">
          <div class="admin-season-group-header">
            <div class="admin-season-group-title-wrap">
              <i class="bi ${grp.icon}"></i>
              <span class="admin-season-group-title">${escapeHtml(grp.title)}</span>
            </div>
            <span class="admin-season-group-count mono-num">${grpItems.length}</span>
          </div>
          <div class="admin-season-grid">
            ${grpItems.map(renderCardHtml).join('')}
          </div>
        </div>
      `;
    }).filter(Boolean).join('');

    resultsContainer.innerHTML = sectionsHtml || '<div class="empty-state-container">Не знайдено тайтлів за вибраними фільтрами</div>';

    // Attach card event listeners
    resultsContainer.querySelectorAll('.view-season-existing-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const animeId = parseInt(btn.dataset.id, 10);
        openQuickViewModal('anime', animeId);
      });
    });

    resultsContainer.querySelectorAll('.import-single-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const slug = btn.dataset.slug;
        const item = allItems.find(it => it.slug === slug);
        if (!item) return;

        btn.disabled = true;
        btn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i>';

        try {
          const res = await Api.adminBatchImportHikka([item]);
          if (res.created && res.created.length > 0) {
            item.existing = res.created[0];
            if (typeof showAlert === 'function') {
              showAlert(`Тайтл «${item.title}» успішно додано в каталог!`, 'success', {
                url: `#/anime/${res.created[0].id}`,
                text: 'Переглянути тайтл'
              });
            }
            updateFilterBadges();
            renderSeasonItems();
          }
        } catch (err) {
          if (typeof showAlert === 'function') {
            showAlert(`Помилка додавання: ${err.message}`, 'error');
          }
          btn.disabled = false;
          btn.innerHTML = '<i class="bi bi-plus-lg"></i> <span>Додати</span>';
        }
      });
    });

    resultsContainer.querySelectorAll('.prefill-form-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const slug = btn.dataset.slug;
        const item = allItems.find(it => it.slug === slug);
        if (item && typeof switchTab === 'function') {
          switchTab('anime', item);
        }
      });
    });
  }

  // Status Filter Pills Click
  statusPillsContainer.querySelectorAll('.admin-filter-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      statusPillsContainer.querySelectorAll('.admin-filter-pill').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentFilter = btn.dataset.filter;
      updateFilterBadges();
      renderSeasonItems();
    });
  });

  // Format Filter Pills Click
  formatPillsContainer.querySelectorAll('.admin-filter-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      formatPillsContainer.querySelectorAll('.admin-filter-pill').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentFormatFilter = btn.dataset.format;
      renderSeasonItems();
    });
  });

  // Batch Import Click
  batchImportBtn.addEventListener('click', async () => {
    const newItems = allItems.filter(it => !it.existing);
    if (!newItems.length) return;

    const confirmed = await confirmDialog({
      title: 'Пакетний імпорт тайтлів',
      message: `Ви впевнені, що хочете імпортувати всі ${newItems.length} нових тайтлів цього сезону?`,
      confirmText: `Імпортувати (${newItems.length})`,
      cancelText: 'Скасувати',
      type: 'primary'
    });
    if (!confirmed) return;

    batchImportBtn.disabled = true;
    batchImportBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> <span>Імпортування...</span>';

    try {
      const res = await Api.adminBatchImportHikka(newItems);
      if (typeof showAlert === 'function') {
        showAlert(`Успішно імпортовано ${res.created_count} нових тайтлів!`, 'success');
      }
      await loadSeasonData();
    } catch (err) {
      if (typeof showAlert === 'function') {
        showAlert(`Помилка пакетного імпорту: ${err.message}`, 'error');
      }
    } finally {
      batchImportBtn.disabled = false;
      batchImportBtn.innerHTML = '<i class="bi bi-cloud-arrow-down-fill"></i> <span>Імпортувати всі нові</span>';
    }
  });

  loadBtn.addEventListener('click', loadSeasonData);
}
