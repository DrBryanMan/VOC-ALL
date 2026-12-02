/**
 * Admin Module: External Sites Aggregator (AniTube, UaKino, Toloka Dub & Sub)
 * Modern ECMAScript module.
 */

import { Api } from '../../api.js';
import { escapeHtml } from '../detailsUtils.js';
import { escapeAttr } from '../../components/animeForm.js';

export function renderAggregatorTab(container, { showAlert, switchTab, updateAggregatorBadge }) {
  let currentSite = 'all';
  let currentStatus = 'pending';
  let isDeletedFilter = false;
  let currentSearch = '';
  let currentPage = 1;
  const itemsPerPage = 24;
  let currentViewMode = localStorage.getItem('agg_view_mode') || 'grid';
  let statusPollTimer = null;

  container.innerHTML = `
    <div class="agg-container">
      <!-- Header & Stats Panel -->
      <div class="agg-header-panel">
        <div class="agg-title-row">
          <div>
            <h2 class="admin-section-title">Аґреґатор аніме-сайтів</h2>
            <p class="admin-section-desc">Моніторинг нових релізів з AniTube, UaKino та Толоки. Знаходження відсутніх тайтлів та напівручне додавання в каталог VOC-ALL.</p>
          </div>
          <div class="agg-header-actions">
            <button type="button" id="aggOpenScrapeModalBtn" class="btn primary">
              <i class="bi bi-cloud-arrow-down-fill"></i>
              <span>Спарсити оновлення</span>
            </button>
            <button type="button" id="aggMatchAllBtn" class="btn secondary">
              <i class="bi bi-magic"></i>
              <span>Зіставити з базою</span>
            </button>
          </div>
        <!-- Scheduled Run & Last Run Summary Bar -->
        <div id="aggScheduleBarHost" class="agg-schedule-bar-container"></div>

        <!-- Site Selector Tabs -->
        <div class="agg-site-tabs" id="aggSiteTabs">
          <button type="button" class="agg-site-tab active" data-site="all">
            <i class="bi bi-collection-fill"></i>
            <span>Всі сайти</span>
            <span class="agg-site-tab-badge" id="aggBadgeAll">0</span>
          </button>
          <button type="button" class="agg-site-tab" data-site="anitube">
            <i class="bi bi-play-circle-fill" style="color: #e65100;"></i>
            <span>AniTube</span>
            <span class="agg-site-tab-badge" id="aggBadgeAnitube">0</span>
          </button>
          <button type="button" class="agg-site-tab" data-site="uakino">
            <i class="bi bi-film" style="color: #0288d1;"></i>
            <span>UaKino</span>
            <span class="agg-site-tab-badge" id="aggBadgeUakino">0</span>
          </button>
          <button type="button" class="agg-site-tab" data-site="toloka">
            <i class="bi bi-soundwave" style="color: #388e3c;"></i>
            <span>Toloka Dub</span>
            <span class="agg-site-tab-badge" id="aggBadgeToloka">0</span>
          </button>
          <button type="button" class="agg-site-tab" data-site="toloka-sub">
            <i class="bi bi-chat-square-text" style="color: #7b1fa2;"></i>
            <span>Toloka Sub</span>
            <span class="agg-site-tab-badge" id="aggBadgeTolokaSub">0</span>
          </button>
        </div>
      </div>

      <!-- Live Scraping Progress (Hidden by default, shows when running) -->
      <div id="aggProgressContainer" style="display: none;"></div>

      <!-- Command Bar (Search, Status Filter Pills, View Mode Toggle) -->
      <div class="agg-command-bar">
        <div class="agg-command-left">
          <div class="agg-search-box">
            <i class="bi bi-search agg-search-icon"></i>
            <input type="text" id="aggSearchInput" class="input-control agg-search-input" placeholder="Пошук за назвою або ID...">
            <button type="button" id="aggSearchClearBtn" class="agg-search-clear" title="Очистити">
              <i class="bi bi-x-lg"></i>
            </button>
          </div>

          <div class="agg-filter-pills" id="aggFilterPills">
            <button type="button" class="agg-filter-pill active" data-status="pending">
              <i class="bi bi-clock-history"></i>
              <span>Відсутні в базі</span>
              <span class="agg-filter-pill-badge" id="countPending">0</span>
            </button>
            <button type="button" class="agg-filter-pill" data-status="no_rel" title="Тайтли з каталогу, що мають посилання, але не мають релізів">
              <i class="bi bi-file-earmark-x"></i>
              <span>Без релізів (noRel)</span>
              <span class="agg-filter-pill-badge" id="countNoRel">0</span>
            </button>
            <button type="button" class="agg-filter-pill" data-status="processed">
              <i class="bi bi-check-circle"></i>
              <span>Вже в базі</span>
              <span class="agg-filter-pill-badge" id="countProcessed">0</span>
            </button>
            <button type="button" class="agg-filter-pill" data-status="deleted_on_site">
              <i class="bi bi-trash3"></i>
              <span>Видалені з сайту</span>
              <span class="agg-filter-pill-badge" id="countDeleted">0</span>
            </button>
            <button type="button" class="agg-filter-pill" data-status="ignored">
              <i class="bi bi-eye-slash"></i>
              <span>Приховані</span>
              <span class="agg-filter-pill-badge" id="countIgnored">0</span>
            </button>
            <button type="button" class="agg-filter-pill" data-status="all">
              <span>Всі записи</span>
              <span class="agg-filter-pill-badge" id="countAll">0</span>
            </button>
          </div>
        </div>

        <div class="agg-command-right">
          <div class="agg-view-toggle">
            <button type="button" class="agg-view-btn ${currentViewMode === 'grid' ? 'active' : ''}" data-view="grid" title="Сітка карток">
              <i class="bi bi-grid-3x3-gap-fill"></i>
            </button>
            <button type="button" class="agg-view-btn ${currentViewMode === 'list' ? 'active' : ''}" data-view="list" title="Список">
              <i class="bi bi-list-ul"></i>
            </button>
          </div>
        </div>
      </div>

      <!-- Items Grid / List Container -->
      <div id="aggItemsContainer">
        <div class="spinner spinner-center" style="margin: 40px auto;"></div>
      </div>

      <!-- Pagination -->
      <div id="aggPaginationContainer" class="pagination agg-pagination-sticky"></div>
    </div>

    <!-- Modals Container -->
    <div id="aggModalsHost"></div>
  `;

  const siteTabs = document.getElementById('aggSiteTabs');
  const searchInput = document.getElementById('aggSearchInput');
  const searchClearBtn = document.getElementById('aggSearchClearBtn');
  const filterPills = document.getElementById('aggFilterPills');
  const itemsContainer = document.getElementById('aggItemsContainer');
  const paginationContainer = document.getElementById('aggPaginationContainer');
  const progressContainer = document.getElementById('aggProgressContainer');
  const modalsHost = document.getElementById('aggModalsHost');

  // Toast Notification helper
  function showToast(message, icon = 'bi-clipboard-check') {
    const existing = document.querySelector('.agg-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.className = 'agg-toast';
    toast.innerHTML = `<i class="bi ${icon}" style="color:var(--accent-primary); font-size:16px;"></i><span>${escapeHtml(message)}</span>`;
    document.body.appendChild(toast);

    setTimeout(() => {
      toast.style.transition = 'opacity 0.25s ease, transform 0.25s ease';
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(12px)';
      setTimeout(() => toast.remove(), 250);
    }, 2200);
  }

  // Load Data
  async function loadItems() {
    itemsContainer.innerHTML = '<div class="spinner spinner-center" style="margin: 40px auto;"></div>';
    paginationContainer.style.display = 'none';

    try {
      const isNoRel = currentStatus === 'no_rel';
      const params = {
        site: isNoRel ? 'all' : currentSite,
        status: isDeletedFilter ? 'all' : currentStatus,
        deleted_on_site: isDeletedFilter,
        search: currentSearch,
        page: currentPage,
        limit: itemsPerPage,
      };

      const res = await Api.adminGetAggregatorItems(params);
      updateBadges(res.counts || {});
      renderItems(res.items || []);
      renderPagination(res.page || 1, res.pages || 1, res.total || 0);
    } catch (err) {
      itemsContainer.innerHTML = `<div class="empty-state-container">Помилка завантаження: ${escapeHtml(err.message)}</div>`;
    }
  }

  function updateBadges(counts) {
    const bySite = counts.by_site || {};
    const totalSite = (s) => (bySite[s]?.pending || 0);

    const bAll = document.getElementById('aggBadgeAll');
    if (bAll) bAll.textContent = (counts.pending || 0).toLocaleString('uk-UA');

    const bAnitube = document.getElementById('aggBadgeAnitube');
    if (bAnitube) bAnitube.textContent = totalSite('anitube').toLocaleString('uk-UA');

    const bUakino = document.getElementById('aggBadgeUakino');
    if (bUakino) bUakino.textContent = totalSite('uakino').toLocaleString('uk-UA');

    const bToloka = document.getElementById('aggBadgeToloka');
    if (bToloka) bToloka.textContent = totalSite('toloka').toLocaleString('uk-UA');

    const bTolokaSub = document.getElementById('aggBadgeTolokaSub');
    if (bTolokaSub) bTolokaSub.textContent = totalSite('toloka-sub').toLocaleString('uk-UA');

    // Filter pills badges
    const cPending = document.getElementById('countPending');
    if (cPending) cPending.textContent = (counts.pending || 0).toLocaleString('uk-UA');

    const cNoRel = document.getElementById('countNoRel');
    if (cNoRel) cNoRel.textContent = (counts.no_rel || 0).toLocaleString('uk-UA');

    const cProcessed = document.getElementById('countProcessed');
    if (cProcessed) cProcessed.textContent = (counts.processed || 0).toLocaleString('uk-UA');

    const cDeleted = document.getElementById('countDeleted');
    if (cDeleted) cDeleted.textContent = (counts.deleted_on_site || 0).toLocaleString('uk-UA');

    const cIgnored = document.getElementById('countIgnored');
    if (cIgnored) cIgnored.textContent = (counts.ignored || 0).toLocaleString('uk-UA');

    const cAll = document.getElementById('countAll');
    if (cAll) cAll.textContent = (counts.total || 0).toLocaleString('uk-UA');

    // Notify sidebar badge
    if (typeof updateAggregatorBadge === 'function') {
      updateAggregatorBadge(counts.pending || 0);
    }
  }

  function renderItems(items) {
    if (!items || items.length === 0) {
      itemsContainer.innerHTML = `
        <div class="empty-state-container">
          <i class="bi bi-inbox" style="font-size: 36px; color: var(--text-tertiary);"></i>
          <p style="margin-top: 10px;">За вибраними фільтрами записів не знайдено</p>
        </div>
      `;
      return;
    }

    if (currentViewMode === 'grid') {
      renderGridView(items);
    } else {
      renderListView(items);
    }

    bindItemActions();
  }

  function renderNoRelGrid(items) {
    itemsContainer.innerHTML = `
      <div class="agg-grid">
        ${items.map(it => {
          const posterUrl = it.poster_url || '/images/no-poster.svg';
          const primarySourceLink = it.anitube || it.uakino || it.uaserial || '';

          return `
            <div class="agg-card norel-card" data-id="${it.id}">
              <div class="agg-card-top">
                <img src="${escapeHtml(posterUrl)}" class="agg-card-poster" alt="${escapeAttr(it.title)}" referrerpolicy="no-referrer" onerror="this.onerror=null; this.src='/images/no-poster.svg'">
                <div class="aggregator-card-badges">
                  ${it.anitube ? '<span class="agg-site-badge anitube">AniTube</span>' : ''}
                  ${it.uakino ? '<span class="agg-site-badge uakino">UaKino</span>' : ''}
                  ${it.uaserial ? '<span class="agg-site-badge uaserial">UASerial</span>' : ''}
                </div>
                <span class="agg-status-badge norel" title="Тайтл у каталозі, але не має релізів">0 релізів</span>
              </div>

              <div class="agg-card-body">
                <div class="agg-card-title" title="${escapeAttr(it.title)}">${escapeHtml(it.title)}</div>
                ${it.romaji ? `<div class="agg-card-romaji" title="${escapeAttr(it.romaji)}">${escapeHtml(it.romaji)}</div>` : ''}

                <div class="agg-matched-box">
                  <i class="bi bi-box-arrow-up-right" style="color:var(--accent-primary);"></i>
                  <a href="#/anime/${it.id}" target="_blank" rel="noopener noreferrer" title="Відкрити тайтл в каталозі">
                    #${it.id} ${escapeHtml(it.title)}
                  </a>
                </div>

                <div class="agg-card-actions">
                  <button type="button" class="btn small primary btn-add-release-norel" data-id="${it.id}" data-title="${escapeAttr(it.title)}" data-link="${escapeAttr(primarySourceLink)}" title="Створити реліз для цього тайтлу">
                    <i class="bi bi-collection-play"></i> + Реліз
                  </button>
                  <a href="#/anime/${it.id}" target="_blank" rel="noopener noreferrer" class="btn small" title="Переглянути тайтл">
                    <i class="bi bi-eye"></i> Тайтл
                  </a>
                  ${it.hikka_url ? `
                    <a href="${escapeAttr(it.hikka_url)}" target="_blank" rel="noopener noreferrer" class="btn small icon-only" title="Відкрити на Hikka">
                      <i class="bi bi-compass"></i>
                    </a>
                  ` : `
                    <a href="https://hikka.io/anime?search=${encodeURIComponent(it.title)}" target="_blank" rel="noopener noreferrer" class="btn small icon-only" title="Шукати на Hikka">
                      <i class="bi bi-search"></i>
                    </a>
                  `}
                  ${it.anitube ? `
                    <a href="${escapeAttr(it.anitube)}" target="_blank" rel="noopener noreferrer" class="btn small icon-only" title="AniTube">
                      <i class="bi bi-play-circle" style="color:#e65100;"></i>
                    </a>
                  ` : ''}
                  ${it.uakino ? `
                    <a href="${escapeAttr(it.uakino)}" target="_blank" rel="noopener noreferrer" class="btn small icon-only" title="UaKino">
                      <i class="bi bi-film" style="color:#0288d1;"></i>
                    </a>
                  ` : ''}
                  ${it.uaserial ? `
                    <a href="${escapeAttr(it.uaserial)}" target="_blank" rel="noopener noreferrer" class="btn small icon-only" title="UASerial">
                      <i class="bi bi-tv" style="color:#00897b;"></i>
                    </a>
                  ` : ''}
                  ${primarySourceLink ? `
                    <button type="button" class="btn small icon-only btn-copy-link" data-url="${escapeAttr(primarySourceLink)}" title="Копіювати посилання джерела">
                      <i class="bi bi-clipboard"></i>
                    </button>
                  ` : ''}
                </div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderNoRelList(items) {
    itemsContainer.innerHTML = `
      <div class="agg-list">
        ${items.map(it => {
          const posterUrl = it.poster_url || '/images/no-poster.svg';
          const primarySourceLink = it.anitube || it.uakino || it.uaserial || '';

          return `
            <div class="agg-list-item norel-item" data-id="${it.id}">
              <img src="${escapeHtml(posterUrl)}" class="agg-list-thumb" alt="Poster" referrerpolicy="no-referrer" onerror="this.onerror=null; this.src='/images/no-poster.svg'">
              <div class="agg-list-info">
                <div class="agg-list-title" title="${escapeAttr(it.title)}">${escapeHtml(it.title)}</div>
                <div class="agg-list-sub">
                  <span class="agg-status-badge norel agg-status-pill-inline">0 релізів</span>
                  ${it.romaji ? `<span>${escapeHtml(it.romaji)}</span> • ` : ''}
                  <a href="#/anime/${it.id}" target="_blank" rel="noopener noreferrer" style="color:var(--accent-primary);"><i class="bi bi-check2"></i> #${it.id} Тайтл</a>
                </div>
              </div>
              <div class="agg-list-actions">
                <button type="button" class="btn small primary btn-add-release-norel" data-id="${it.id}" data-title="${escapeAttr(it.title)}" data-link="${escapeAttr(primarySourceLink)}">
                  <i class="bi bi-collection-play"></i> + Реліз
                </button>
                <a href="#/anime/${it.id}" target="_blank" rel="noopener noreferrer" class="btn small">
                  <i class="bi bi-eye"></i> Тайтл
                </a>
                ${it.hikka_url ? `
                  <a href="${escapeAttr(it.hikka_url)}" target="_blank" rel="noopener noreferrer" class="btn small icon-only" title="Hikka">
                    <i class="bi bi-compass"></i>
                  </a>
                ` : ''}
                ${primarySourceLink ? `
                  <a href="${escapeAttr(primarySourceLink)}" target="_blank" rel="noopener noreferrer" class="btn small icon-only" title="Відкрити джерело">
                    <i class="bi bi-box-arrow-up-right"></i>
                  </a>
                  <button type="button" class="btn small icon-only btn-copy-link" data-url="${escapeAttr(primarySourceLink)}" title="Копіювати">
                    <i class="bi bi-clipboard"></i>
                  </button>
                ` : ''}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderGridView(items) {
    if (currentStatus === 'no_rel') {
      renderNoRelGrid(items);
      return;
    }

    itemsContainer.innerHTML = `
      <div class="agg-grid">
        ${items.map(it => {
          const posterUrl = it.poster_url || '/images/no-poster.svg';
          const isPending = it.status === 'pending';
          const isProcessed = it.status === 'processed';
          const isIgnored = it.status === 'ignored';
          const isDeleted = it.is_in_legacy_json && !it.is_live_on_site;
          const hikkaLink = it.hikka_url || `https://hikka.io/anime?search=${encodeURIComponent(it.clean_title || it.title)}`;

          return `
            <div class="agg-card" data-id="${it.id}">
              <div class="agg-card-top">
                <img src="${escapeHtml(posterUrl)}" class="agg-card-poster" alt="${escapeAttr(it.clean_title || it.title)}" referrerpolicy="no-referrer" onerror="this.onerror=null; this.src='/images/no-poster.svg'">
                <span class="agg-site-badge ${escapeAttr(it.site)}">${escapeHtml(it.site)}</span>
                ${isDeleted ? '<span class="agg-status-badge deleted" title="Було у старій базі, але видалено з сайту">Видалено</span>' : ''}
                ${!isDeleted && isPending ? '<span class="agg-status-badge pending">Відсутній</span>' : ''}
                ${!isDeleted && isProcessed ? '<span class="agg-status-badge processed">В базі</span>' : ''}
                ${!isDeleted && isIgnored ? '<span class="agg-status-badge ignored">Приховано</span>' : ''}
              </div>

              <div class="agg-card-body">
                <div class="agg-card-title" title="${escapeAttr(it.title)}">${escapeHtml(it.clean_title || it.title)}</div>
                ${it.romaji_title ? `<div class="agg-card-romaji" title="${escapeAttr(it.romaji_title)}">${escapeHtml(it.romaji_title)}</div>` : ''}

                ${it.matched_anime_id ? `
                  <div class="agg-matched-box">
                    <i class="bi bi-link-45deg" style="color:var(--accent-primary);"></i>
                    <a href="#/anime/${it.matched_anime_id}" target="_blank" rel="noopener noreferrer" title="Відкрити тайтл в каталозі">
                      #${it.matched_anime_id} ${escapeHtml(it.matched_anime_title || 'Тайтл')}
                    </a>
                  </div>
                ` : ''}

                ${it.matched_release_id ? `
                  <div class="agg-matched-box">
                    <i class="bi bi-collection-play" style="color:#2e7d32;"></i>
                    <a href="#/release/${it.matched_release_id}" target="_blank" rel="noopener noreferrer" title="Відкрити реліз">
                      Реліз #${it.matched_release_id} ${escapeHtml(it.matched_release_title || '')}
                    </a>
                  </div>
                ` : ''}

                <div class="agg-card-actions">
                  <button type="button" class="btn small primary btn-add-title" data-id="${it.id}" title="Створити аніме-тайтл з цим посиланням">
                    <i class="bi bi-plus-lg"></i> Тайтл
                  </button>
                  <button type="button" class="btn small btn-link-modal" data-id="${it.id}" title="Прив'язати до існуючого тайтлу в базі">
                    <i class="bi bi-link"></i> Прив'язати
                  </button>
                  <button type="button" class="btn small btn-add-release" data-id="${it.id}" title="Створити реліз з цим лінком">
                    <i class="bi bi-collection-play"></i> Реліз
                  </button>
                  <a href="${escapeAttr(hikkaLink)}" target="_blank" rel="noopener noreferrer" class="btn small icon-only" title="${it.hikka_url ? 'Відкрити на Hikka' : 'Шукати на Hikka'}">
                    <i class="bi bi-compass"></i>
                  </a>
                  <a href="${escapeAttr(it.url)}" target="_blank" rel="noopener noreferrer" class="btn small icon-only" title="Відкрити на сайті-джерелі">
                    <i class="bi bi-box-arrow-up-right"></i>
                  </a>
                  <button type="button" class="btn small icon-only btn-copy-link" data-url="${escapeAttr(it.url)}" title="Копіювати посилання">
                    <i class="bi bi-clipboard"></i>
                  </button>
                  <button type="button" class="btn small icon-only btn-toggle-ignore" data-id="${it.id}" data-ignored="${isIgnored ? 'true' : 'false'}" title="${isIgnored ? 'Відновити' : 'Приховати'}">
                    <i class="bi ${isIgnored ? 'bi-eye' : 'bi-eye-slash'}"></i>
                  </button>
                </div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderListView(items) {
    if (currentStatus === 'no_rel') {
      renderNoRelList(items);
      return;
    }

    itemsContainer.innerHTML = `
      <div class="agg-list">
        ${items.map(it => {
          const posterUrl = it.poster_url || '/images/no-poster.svg';
          const isPending = it.status === 'pending';
          const isProcessed = it.status === 'processed';
          const isIgnored = it.status === 'ignored';
          const hikkaLink = it.hikka_url || `https://hikka.io/anime?search=${encodeURIComponent(it.clean_title || it.title)}`;

          return `
            <div class="agg-list-item" data-id="${it.id}">
              <img src="${escapeHtml(posterUrl)}" class="agg-list-thumb" alt="Poster" referrerpolicy="no-referrer" onerror="this.onerror=null; this.src='/images/no-poster.svg'">
              <div class="agg-list-info">
                <div class="agg-list-title" title="${escapeAttr(it.title)}">${escapeHtml(it.clean_title || it.title)}</div>
                <div class="agg-list-sub">
                  <span class="agg-site-badge ${escapeAttr(it.site)} agg-status-pill-inline">${escapeHtml(it.site)}</span>
                  ${it.romaji_title ? `<span>${escapeHtml(it.romaji_title)}</span> • ` : ''}
                  ${it.matched_anime_id ? `<a href="#/anime/${it.matched_anime_id}" target="_blank" rel="noopener noreferrer" style="color:var(--accent-primary);"><i class="bi bi-check2"></i> #${it.matched_anime_id} ${escapeHtml(it.matched_anime_title || '')}</a>` : '<span style="color:var(--text-tertiary);">Не в базі</span>'}
                </div>
              </div>
              <div class="agg-list-actions">
                <button type="button" class="btn small primary btn-add-title" data-id="${it.id}"><i class="bi bi-plus-lg"></i> Тайтл</button>
                <button type="button" class="btn small btn-link-modal" data-id="${it.id}"><i class="bi bi-link"></i> Прив'язати</button>
                <a href="${escapeAttr(hikkaLink)}" target="_blank" rel="noopener noreferrer" class="btn small icon-only" title="Hikka"><i class="bi bi-compass"></i></a>
                <a href="${escapeAttr(it.url)}" target="_blank" rel="noopener noreferrer" class="btn small icon-only" title="Відкрити"><i class="bi bi-box-arrow-up-right"></i></a>
                <button type="button" class="btn small icon-only btn-copy-link" data-url="${escapeAttr(it.url)}" title="Копіювати"><i class="bi bi-clipboard"></i></button>
                <button type="button" class="btn small icon-only btn-toggle-ignore" data-id="${it.id}" data-ignored="${isIgnored ? 'true' : 'false'}" title="${isIgnored ? 'Відновити' : 'Приховати'}">
                  <i class="bi ${isIgnored ? 'bi-eye' : 'bi-eye-slash'}"></i>
                </button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function bindItemActions() {
    // Copy link buttons
    itemsContainer.querySelectorAll('.btn-copy-link').forEach(btn => {
      btn.addEventListener('click', () => {
        const url = btn.dataset.url;
        if (url) {
          navigator.clipboard.writeText(url).then(() => {
            showToast('Посилання скопійовано');
          }).catch(() => {
            showToast('Посилання скопійовано');
          });
        }
      });
    });

    // Add Release for NoRel items
    itemsContainer.querySelectorAll('.btn-add-release-norel').forEach(btn => {
      btn.addEventListener('click', () => {
        const animeId = parseInt(btn.dataset.id, 10);
        const title = btn.dataset.title || '';
        const link = btn.dataset.link || '';
        const prefill = {
          anime_id: animeId,
          title: title,
          sitelink: link,
          were_watch: link ? [{ name: 'Джерело', url: link }] : [],
        };
        if (typeof switchTab === 'function') {
          switchTab('release', prefill);
        }
      });
    });

    // Toggle ignore / restore
    itemsContainer.querySelectorAll('.btn-toggle-ignore').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = parseInt(btn.dataset.id, 10);
        const isIgnored = btn.dataset.ignored === 'true';
        const nextStatus = isIgnored ? 'pending' : 'ignored';
        try {
          await Api.adminUpdateAggregatorItemStatus(id, nextStatus);
          showToast(isIgnored ? 'Запис відновлено' : 'Запис приховано', isIgnored ? 'bi-eye' : 'bi-eye-slash');
          loadItems();
        } catch (err) {
          if (typeof showAlert === 'function') showAlert(`Помилка: ${err.message}`, 'error');
        }
      });
    });

    // Add Title ("У формі")
    itemsContainer.querySelectorAll('.btn-add-title').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = parseInt(btn.dataset.id, 10);
        const card = btn.closest('[data-id]');
        const rawTitle = card?.querySelector('.agg-card-title, .agg-list-title')?.textContent || '';
        const rawRomaji = card?.querySelector('.agg-card-romaji')?.textContent || '';
        const rawPoster = card?.querySelector('img')?.getAttribute('src') || '';
        const siteBadge = card?.querySelector('.agg-site-badge')?.textContent || '';
        const siteLink = card?.querySelector('a[href^="http"]')?.getAttribute('href') || '';

        const prefill = {
          title: rawTitle,
          romaji: rawRomaji || null,
          poster: rawPoster && !rawPoster.includes('no-poster') ? rawPoster : null,
          anitube: siteBadge.includes('anitube') ? siteLink : null,
          uakino: siteBadge.includes('uakino') ? siteLink : null,
        };

        if (typeof switchTab === 'function') {
          switchTab('anime', prefill);
        }
      });
    });

    // Add Release ("У формі релізу")
    itemsContainer.querySelectorAll('.btn-add-release').forEach(btn => {
      btn.addEventListener('click', () => {
        const card = btn.closest('[data-id]');
        const rawTitle = card?.querySelector('.agg-card-title, .agg-list-title')?.textContent || '';
        const siteBadge = card?.querySelector('.agg-site-badge')?.textContent || '';
        const siteLink = card?.querySelector('a[href^="http"]')?.getAttribute('href') || '';

        const prefillRelease = {
          title: rawTitle,
          sitelink: siteLink,
          were_watch: siteBadge.includes('anitube') || siteBadge.includes('uakino') ? [
            { name: siteBadge.includes('anitube') ? 'AniTube' : 'UaKino', url: siteLink }
          ] : [],
          torrent_links: siteBadge.includes('toloka') ? [
            { href: siteLink, text: 'Толока' }
          ] : [],
        };

        if (typeof switchTab === 'function') {
          switchTab('release', prefillRelease);
        }
      });
    });

    // Link Modal
    itemsContainer.querySelectorAll('.btn-link-modal').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = parseInt(btn.dataset.id, 10);
        openLinkModal(id);
      });
    });
  }

  // Link Modal Dialog
  async function openLinkModal(itemId) {
    modalsHost.innerHTML = `
      <div class="agg-modal-backdrop" id="aggLinkModalBackdrop">
        <div class="agg-modal">
          <div class="agg-modal-header">
            <div class="agg-modal-title">Прив'язати до тайтлу в базі</div>
            <button type="button" class="toast-close" id="aggCloseLinkModal">&times;</button>
          </div>
          <div class="agg-modal-body">
            <div class="form-group">
              <label class="form-label">Пошук тайтлу в VOC-ALL:</label>
              <input type="text" id="aggCandidateSearch" class="input-control" placeholder="Введіть назву тайтлу...">
            </div>
            <div class="aggregator-detail-label">Рекомендовані збіги:</div>
            <div class="agg-candidate-list" id="aggCandidatesList">
              <div class="spinner spinner-center" style="margin:20px auto;"></div>
            </div>
          </div>
          <div class="agg-modal-footer">
            <button type="button" class="btn secondary" id="aggCancelLinkModal">Скасувати</button>
          </div>
        </div>
      </div>
    `;

    const backdrop = document.getElementById('aggLinkModalBackdrop');
    const closeBtn = document.getElementById('aggCloseLinkModal');
    const cancelBtn = document.getElementById('aggCancelLinkModal');
    const searchInp = document.getElementById('aggCandidateSearch');
    const listEl = document.getElementById('aggCandidatesList');

    function closeModal() {
      modalsHost.innerHTML = '';
    }

    closeBtn.addEventListener('click', closeModal);
    cancelBtn.addEventListener('click', closeModal);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModal();
    });

    async function loadCandidates(query = '') {
      try {
        let results = [];
        if (!query) {
          const res = await Api.adminGetAggregatorCandidates(itemId);
          results = res.candidates || [];
        } else {
          const res = await Api.search(query, 'anime', 10);
          results = res.anime || [];
        }

        if (results.length === 0) {
          listEl.innerHTML = '<div class="aggregator-empty-state">Збігів не знайдено</div>';
          return;
        }

        listEl.innerHTML = results.map(c => `
          <div class="agg-candidate-item">
            ${c.image
              ? `<img src="${escapeHtml(c.image)}" class="agg-candidate-poster" alt="" loading="lazy">`
              : `<div class="agg-candidate-poster agg-candidate-poster--empty"><i class="bi bi-film"></i></div>`
            }
            <div class="agg-candidate-info">
              <div class="agg-candidate-title">#${c.id} ${escapeHtml(c.title)}</div>
              <div class="agg-candidate-meta">${escapeHtml(c.romaji || '')} • ${c.year || ''} • ${c.format || ''}</div>
            </div>
            <div class="agg-candidate-actions">
              <a href="#/anime/${c.id}" target="_blank" rel="noopener noreferrer" class="btn small icon-only" title="Відкрити тайтл">
                <i class="bi bi-box-arrow-up-right"></i>
              </a>
              <button type="button" class="btn small primary icon-only btn-confirm-link" data-anime-id="${c.id}" title="Прив'язати">
                <i class="bi bi-link-45deg"></i>
              </button>
            </div>
          </div>
        `).join('');

        listEl.querySelectorAll('.btn-confirm-link').forEach(linkBtn => {
          linkBtn.addEventListener('click', async () => {
            const animeId = parseInt(linkBtn.dataset.animeId, 10);
            linkBtn.disabled = true;
            linkBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i>';
            try {
              await Api.adminLinkAggregatorToAnime(itemId, animeId, true);
              if (typeof showAlert === 'function') showAlert(`Успішно прив'язано до тайтлу #${animeId}!`, 'success');
              closeModal();
              loadItems();
            } catch (err) {
              if (typeof showAlert === 'function') showAlert(`Помилка прив'язки: ${err.message}`, 'error');
              linkBtn.disabled = false;
              linkBtn.innerHTML = '<i class="bi bi-link-45deg"></i> Прив\'язати';
            }
          });
        });
      } catch (err) {
        listEl.innerHTML = `<div class="agg-candidates-error">Помилка: ${escapeHtml(err.message)}</div>`;
      }
    }

    let searchTimer = null;
    searchInp.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        loadCandidates(searchInp.value.trim());
      }, 300);
    });

    loadCandidates();
  }

  function renderPagination(page, totalPages, totalItems) {
    if (totalPages <= 1) {
      paginationContainer.style.display = 'none';
      return;
    }

    paginationContainer.style.display = 'flex';
    paginationContainer.innerHTML = `
      <div class="pagination-info">
        Загалом: <span style="font-family:var(--font-family-mono); font-weight:600;">${totalItems.toLocaleString('uk-UA')}</span>
      </div>
      <div class="pagination-controls">
        <button type="button" class="pagination-btn" id="aggPrevPage" ${page <= 1 ? 'disabled' : ''}>
          <i class="bi bi-chevron-left"></i>
        </button>
        <span class="pagination-current" style="font-family:var(--font-family-mono); margin: 0 6px;">${page} / ${totalPages}</span>
        <button type="button" class="pagination-btn" id="aggNextPage" ${page >= totalPages ? 'disabled' : ''}>
          <i class="bi bi-chevron-right"></i>
        </button>
      </div>
    `;

    const prevBtn = document.getElementById('aggPrevPage');
    const nextBtn = document.getElementById('aggNextPage');

    if (prevBtn) {
      prevBtn.addEventListener('click', () => {
        if (currentPage > 1) {
          currentPage--;
          loadItems();
        }
      });
    }

    if (nextBtn) {
      nextBtn.addEventListener('click', () => {
        if (currentPage < totalPages) {
          currentPage++;
          loadItems();
        }
      });
    }
  }

  // Scrape Modal Dialog
  const openScrapeBtn = document.getElementById('aggOpenScrapeModalBtn');
  if (openScrapeBtn) {
    openScrapeBtn.addEventListener('click', () => {
      openScrapeDialog();
    });
  }

  function openScrapeDialog() {
    modalsHost.innerHTML = `
      <div class="agg-modal-backdrop" id="aggScrapeModalBackdrop">
        <div class="agg-modal">
          <div class="agg-modal-header">
            <div class="agg-modal-title">Запуск парсингу оновлень</div>
            <button type="button" class="toast-close" id="aggCloseScrapeModal">&times;</button>
          </div>
          <div class="agg-modal-body agg-scrape-dialog">
            <div class="form-group">
              <label class="form-label">Виберіть сайт для сканування:</label>
              <select id="scrapeSiteSelect" class="select-control">
                <option value="anitube" ${currentSite === 'anitube' ? 'selected' : ''}>AniTube (anitube.in.ua)</option>
                <option value="uakino" ${currentSite === 'uakino' ? 'selected' : ''}>UaKino (uakino.best)</option>
                <option value="toloka" ${currentSite === 'toloka' ? 'selected' : ''}>Toloka Dub (toloka.to/f127)</option>
                <option value="toloka-sub" ${currentSite === 'toloka-sub' ? 'selected' : ''}>Toloka Sub (toloka.to/f194)</option>
                <option value="all" ${currentSite === 'all' ? 'selected' : ''}>Усі сайти послідовно</option>
              </select>
            </div>

            <div class="form-group">
              <label class="form-label">Режим парсингу:</label>
              
              <label class="agg-mode-option selected" data-mode="smart_incremental">
                <input type="radio" name="scrapeMode" value="smart_incremental" checked class="agg-mode-radio">
                <div class="agg-mode-content">
                  <div class="agg-mode-title">⚡ Швидке оновлення (Розумна зупинка)</div>
                  <div class="agg-mode-desc">Парсить свіжі сторінки (1, 2, 3...) та автоматично зупиняється, щойно зустріне 2 сторінки, де всі релізи вже є в базі.</div>
                </div>
              </label>

              <label class="agg-mode-option" data-mode="fixed_pages" style="margin-top: 8px;">
                <input type="radio" name="scrapeMode" value="fixed_pages" class="agg-mode-radio">
                <div class="agg-mode-content">
                  <div class="agg-mode-title">🔢 Вказана кількість сторінок</div>
                  <div class="agg-mode-desc">Парсить фіксовану кількість перших сторінок.</div>
                  <div id="fixedPagesInputBox" style="margin-top: 6px; display: none;">
                    <select id="scrapeFixedPagesCount" class="select-control" style="width: 140px;">
                      <option value="1">1 сторінка</option>
                      <option value="3">3 сторінки</option>
                      <option value="5" selected>5 сторінок</option>
                      <option value="10">10 сторінок</option>
                      <option value="20">20 сторінок</option>
                    </select>
                  </div>
                </div>
              </label>

              <label class="agg-mode-option" data-mode="full" style="margin-top: 8px;">
                <input type="radio" name="scrapeMode" value="full" class="agg-mode-radio">
                <div class="agg-mode-content">
                  <div class="agg-mode-title">🔄 Повний повторний парсинг</div>
                  <div class="agg-mode-desc">Обхід усіх сторінок сайту з 1-ї до останньої. Необхідний для першого запуску та виявлення посилань, які зникли з сайту.</div>
                </div>
              </label>
            </div>
          </div>
          <div class="agg-modal-footer">
            <button type="button" class="btn secondary" id="aggCancelScrapeModal">Скасувати</button>
            <button type="button" class="btn primary" id="aggStartScrapeConfirmBtn">
              <i class="bi bi-play-fill"></i> Запустити процес
            </button>
          </div>
        </div>
      </div>
    `;

    const backdrop = document.getElementById('aggScrapeModalBackdrop');
    const closeBtn = document.getElementById('aggCloseScrapeModal');
    const cancelBtn = document.getElementById('aggCancelScrapeModal');
    const confirmBtn = document.getElementById('aggStartScrapeConfirmBtn');
    const fixedBox = document.getElementById('fixedPagesInputBox');

    function closeModal() {
      modalsHost.innerHTML = '';
    }

    closeBtn.addEventListener('click', closeModal);
    cancelBtn.addEventListener('click', closeModal);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModal();
    });

    document.querySelectorAll('.agg-mode-option').forEach(opt => {
      opt.addEventListener('click', () => {
        document.querySelectorAll('.agg-mode-option').forEach(o => o.classList.remove('selected'));
        opt.classList.add('selected');
        const radio = opt.querySelector('input[type="radio"]');
        if (radio) radio.checked = true;
        if (fixedBox) {
          fixedBox.style.display = opt.dataset.mode === 'fixed_pages' ? 'block' : 'none';
        }
      });
    });

    confirmBtn.addEventListener('click', async () => {
      const site = document.getElementById('scrapeSiteSelect').value;
      const selectedRadio = document.querySelector('input[name="scrapeMode"]:checked');
      const mode = selectedRadio ? selectedRadio.value : 'smart_incremental';
      const pages = parseInt(document.getElementById('scrapeFixedPagesCount')?.value || '5', 10);

      confirmBtn.disabled = true;
      confirmBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> Запуск...';

      try {
        await Api.adminStartAggregatorScrape({ site, mode, pages });
        if (typeof showAlert === 'function') showAlert('Процес парсингу успішно розпочато!', 'success');
        closeModal();
        startProgressPolling();
      } catch (err) {
        if (typeof showAlert === 'function') showAlert(`Помилка запуску: ${err.message}`, 'error');
        confirmBtn.disabled = false;
        confirmBtn.innerHTML = '<i class="bi bi-play-fill"></i> Запустити процес';
      }
    });
  }

  // Live Progress Polling & Scrape Completion Report
  let reportDismissTimer = null;
  let scheduleRefreshTimer = null;
  let isReportExpanded = false;
  let lastScheduleData = null;
  let lastRunData = null;

  function renderScheduleBar(schedule, lastRun, isRunning) {
    const host = document.getElementById('aggScheduleBarHost');
    if (!host) return;

    if (schedule) lastScheduleData = schedule;
    if (lastRun) lastRunData = lastRun;

    const sched = lastScheduleData;
    const run = lastRunData;

    if (!sched && !run) {
      host.innerHTML = '';
      return;
    }

    const targetTime = sched?.target_time || '20:00';
    let nextRunHtml = `щодня о <span class="agg-schedule-target-time">${escapeHtml(targetTime)}</span>`;

    if (sched && sched.next_run_in_seconds !== undefined) {
      const secs = sched.next_run_in_seconds;
      const hrs = Math.floor(secs / 3600);
      const mins = Math.floor((secs % 3600) / 60);
      const timePart = hrs > 0 ? `${hrs} год ${mins} хв` : `${mins} хв`;
      const isToday = hrs < 24 && (!sched.next_run_at || new Date().toISOString().slice(0, 10) === sched.next_run_at.slice(0, 10));
      nextRunHtml = `${isToday ? 'сьогодні' : 'завтра'} о <span class="agg-schedule-target-time">${escapeHtml(targetTime)}</span> <span class="agg-schedule-timer" title="Час до наступного автозапуску">через ${timePart}</span>`;
    }

    let lastRunHtml = '<span class="agg-schedule-last-time">Попередніх запусків ще не було</span>';
    if (run) {
      const isAuto = run.trigger === 'scheduled';
      const triggerBadge = isAuto
        ? '<span class="agg-sched-badge agg-sched-badge-auto" title="Запущено автоматично о 20:00">авто</span>'
        : '<span class="agg-sched-badge agg-sched-badge-manual" title="Запущено вручну">вручну</span>';

      const timeStr = run.finished_at || run.started_at || '';
      const formattedTime = timeStr ? escapeHtml(timeStr) : '';

      let statusBadge = '';
      if (run.status === 'error') {
        statusBadge = '<span class="agg-sched-badge-error"><i class="bi bi-exclamation-triangle-fill"></i> Помилка</span>';
      } else if (run.new_items > 0) {
        statusBadge = `
          <span class="agg-sched-badge-new">+${run.new_items} нових</span>
          <button type="button" class="agg-sched-toggle-btn" id="aggToggleLastReportBtn" title="${isReportExpanded ? 'Згорнути список' : 'Показати нові надходження'}">
            <i class="bi ${isReportExpanded ? 'bi-chevron-up' : 'bi-chevron-down'}"></i>
            <span>${isReportExpanded ? 'Згорнути' : 'Звіт'}</span>
          </button>
        `;
      } else {
        statusBadge = `<span class="agg-sched-badge-zero" title="Усі свіжі релізи вже були в базі"><i class="bi bi-check2-circle" style="color:#2e7d32;"></i> 0 нових (база актуальна)</span>`;
      }

      lastRunHtml = `
        <span class="agg-schedule-last-time">${formattedTime}</span>
        ${triggerBadge}
        ${statusBadge}
      `;
    }

    const itemsList = run?.new_items_list || [];

    host.innerHTML = `
      <div class="agg-schedule-bar">
        <div class="agg-schedule-left">
          <span class="agg-schedule-pulse-dot" title="Планувальник активний"></span>
          <span><span class="agg-schedule-target">Щоденний запуск:</span> ${nextRunHtml}</span>
          ${isRunning ? '<span class="agg-sched-badge agg-sched-badge-auto"><i class="bi bi-arrow-repeat spin"></i> парсинг триває</span>' : `
            <button type="button" class="agg-sched-toggle-btn" id="aggRunScheduledNowBtn" title="Запустити щоденний парсер прямо зараз">
              <i class="bi bi-play-fill"></i> Запустити зараз
            </button>
          `}
        </div>

        <div class="agg-schedule-right">
          <div class="agg-schedule-last">
            <span>Останній запуск:</span>
            ${lastRunHtml}
          </div>
        </div>

        ${isReportExpanded && run && run.new_items > 0 ? `
          <div class="agg-sched-details-panel">
            <div class="agg-sched-details-header">
              <div class="agg-sched-details-title">
                <i class="bi bi-stars" style="color:var(--accent-primary);"></i>
                <span>Нові надходження за останній запуск:</span>
                <span class="agg-sched-details-count">+${run.new_items}</span>
              </div>
              <button type="button" class="btn small primary" id="aggViewNewFromSchedBtn">
                <i class="bi bi-funnel"></i> Відсутні в базі
              </button>
            </div>
            <div class="agg-sched-details-list">
              ${itemsList.length > 0 ? itemsList.map(it => `
                <div class="agg-sched-item-row">
                  <span class="agg-site-badge ${escapeAttr(it.site || '')}">${escapeHtml(it.site || '')}</span>
                  <a href="${escapeAttr(it.url || '')}" target="_blank" rel="noopener noreferrer" class="agg-sched-item-link" title="${escapeAttr(it.title || '')}">
                    ${escapeHtml(it.title || '')}
                  </a>
                  <i class="bi bi-box-arrow-up-right agg-sched-item-ext"></i>
                </div>
              `).join('') : '<div class="aggregator-empty-state">Список нових релізів порожній</div>'}
            </div>
          </div>
        ` : ''}
      </div>
    `;

    const toggleBtn = document.getElementById('aggToggleLastReportBtn');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        isReportExpanded = !isReportExpanded;
        renderScheduleBar(sched, run, isRunning);
      });
    }

    const runNowBtn = document.getElementById('aggRunScheduledNowBtn');
    if (runNowBtn) {
      runNowBtn.addEventListener('click', async () => {
        runNowBtn.disabled = true;
        runNowBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> Запуск...';
        try {
          await Api.adminStartAggregatorScrape({ site: 'all', mode: 'smart_incremental', pages: 5, trigger: 'scheduled' });
          showToast('Парсинг за розкладом запущено!', 'bi-play-fill');
          startProgressPolling();
        } catch (err) {
          showToast(`Помилка: ${err.message}`, 'bi-exclamation-triangle');
          runNowBtn.disabled = false;
          runNowBtn.innerHTML = '<i class="bi bi-play-fill"></i> Запустити зараз';
        }
      });
    }

    const viewNewBtn = document.getElementById('aggViewNewFromSchedBtn');
    if (viewNewBtn) {
      viewNewBtn.addEventListener('click', () => {
        currentStatus = 'pending';
        filterPills.querySelectorAll('.agg-filter-pill').forEach(p => {
          p.classList.toggle('active', p.dataset.status === 'pending');
        });
        currentPage = 1;
        loadItems();
        showToast('Фільтр: Відсутні в базі', 'bi-funnel');
      });
    }
  }

  function startProgressPolling() {
    if (statusPollTimer) clearInterval(statusPollTimer);
    progressContainer.dataset.activeScrape = 'true';
    checkScrapeStatus();
    statusPollTimer = setInterval(checkScrapeStatus, 1500);
  }

  async function checkScrapeStatus() {
    if (!container || !container.isConnected) {
      if (statusPollTimer) {
        clearInterval(statusPollTimer);
        statusPollTimer = null;
      }
      if (scheduleRefreshTimer) {
        clearInterval(scheduleRefreshTimer);
        scheduleRefreshTimer = null;
      }
      return;
    }

    try {
      const st = await Api.adminGetAggregatorScrapeStatus();
      if (!st) return;

      renderScheduleBar(st.schedule, st.last_run, st.is_running);

      if (st.is_running) {
        progressContainer.dataset.activeScrape = 'true';
        progressContainer.style.display = 'block';
        if (!statusPollTimer) {
          statusPollTimer = setInterval(checkScrapeStatus, 1500);
        }
        if (reportDismissTimer) {
          clearTimeout(reportDismissTimer);
          reportDismissTimer = null;
        }

        const isSmart = st.mode === 'smart_incremental';
        const percent = (!isSmart && st.max_pages > 0) ? Math.min(100, Math.round((st.current_page / st.max_pages) * 100)) : 0;

        progressContainer.innerHTML = `
          <div class="agg-progress-card">
            <div class="agg-progress-header">
              <div class="agg-progress-title">
                <i class="bi bi-arrow-repeat spin" style="color:var(--accent-primary);"></i>
                <span>${escapeHtml(st.message || 'Виконується парсинг...')}</span>
              </div>
              <button type="button" class="btn small danger" id="aggStopScrapeBtn">
                <i class="bi bi-stop-circle"></i> Зупинити
              </button>
            </div>
            <div class="agg-progress-bar-bg">
              <div class="agg-progress-bar-fill" style="${isSmart ? 'width: 100%;' : `width: ${percent}%;`}"></div>
            </div>
            <div class="agg-progress-stats">
              <span>Сторінка: <span class="agg-progress-stat-val">${st.current_page}</span>${!isSmart && st.max_pages ? ` / ${st.max_pages}` : ' (авто-зупинка)'}</span>
              <span>Опрацьовано: <span class="agg-progress-stat-val">${st.total_scraped}</span></span>
              <span>Нових до опрацювання: <span class="agg-progress-stat-val agg-report-stat-new">+${st.new_items}</span></span>
              <span>Оновлено: <span class="agg-progress-stat-val">${st.updated_items}</span></span>
            </div>
          </div>
        `;

        const stopBtn = document.getElementById('aggStopScrapeBtn');
        if (stopBtn) {
          stopBtn.addEventListener('click', async () => {
            stopBtn.disabled = true;
            stopBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i>';
            await Api.adminStopAggregatorScrape();
          });
        }
      } else {
        const wasActive = progressContainer.dataset.activeScrape === 'true';
        if (statusPollTimer) {
          clearInterval(statusPollTimer);
          statusPollTimer = null;
        }

        if (wasActive) {
          delete progressContainer.dataset.activeScrape;

          // 1. Immediately reload catalog and badges with fresh data
          currentPage = 1;
          await loadItems();
          renderScheduleBar(st.schedule, st.last_run, false);

          // 2. Render summary report card
          const isError = st.status === 'error';
          const isStopped = st.status === 'stopped';
          const statusClass = isError ? 'report-error' : isStopped ? 'report-stopped' : 'report-success';
          const statusIcon = isError ? 'bi-exclamation-triangle-fill' : isStopped ? 'bi-info-circle-fill' : 'bi-check-circle-fill';
          const siteLabel = (st.site || 'all').toUpperCase();
          const newItemsList = Array.isArray(st.new_items_list) ? st.new_items_list : [];

          progressContainer.style.display = 'block';
          progressContainer.innerHTML = `
            <div class="agg-progress-card agg-report-card ${statusClass}">
              <div class="agg-progress-header">
                <div class="agg-progress-title">
                  <i class="bi ${statusIcon}"></i>
                  <span>Звіт про результати парсингу [${escapeHtml(siteLabel)}]</span>
                </div>
                <button type="button" class="btn small icon-only" id="aggCloseReportBtn" title="Закрити звіт">
                  <i class="bi bi-x-lg"></i>
                </button>
              </div>

              <div class="agg-report-desc">
                ${escapeHtml(st.message || 'Парсинг успішно завершено.')}
              </div>

              <div class="agg-progress-stats agg-report-stats">
                <span>Перевірено посилань: <span class="agg-progress-stat-val">${st.total_scraped || 0}</span></span>
                <span>Нових до опрацювання: <span class="agg-progress-stat-val agg-report-stat-new">+${st.new_items || 0}</span></span>
                <span>Оновлено в базі: <span class="agg-progress-stat-val">${st.updated_items || 0}</span></span>
                ${st.finished_at ? `<span>Час: <span class="agg-progress-stat-val">${st.finished_at}</span></span>` : ''}
              </div>

              ${newItemsList.length > 0 ? `
                <div class="agg-report-new-box">
                  <div class="agg-report-new-heading">
                    Щойно знайдені релізи (${newItemsList.length}):
                  </div>
                  <div class="agg-report-new-scroll">
                    ${newItemsList.map(it => `
                      <div class="agg-report-item-row">
                        <span class="agg-site-badge ${escapeAttr(it.site)} agg-report-item-badge">${escapeHtml(it.site)}</span>
                        <a href="${escapeAttr(it.url)}" target="_blank" rel="noopener noreferrer" class="agg-report-item-link" title="${escapeAttr(it.title)}">
                          ${escapeHtml(it.title)}
                        </a>
                      </div>
                    `).join('')}
                  </div>
                </div>
              ` : ''}

              <div class="agg-report-actions">
                ${st.new_items > 0 ? `
                  <button type="button" class="btn small primary" id="aggViewNewOnlyBtn">
                    <i class="bi bi-funnel"></i> Переглянути нові (+${st.new_items})
                  </button>
                ` : ''}
                <button type="button" class="btn small" id="aggDismissReportBtn">
                  Закрити звіт
                </button>
              </div>
            </div>
          `;

          const closeReport = () => {
            progressContainer.style.display = 'none';
            if (reportDismissTimer) {
              clearTimeout(reportDismissTimer);
              reportDismissTimer = null;
            }
          };

          const closeBtn = document.getElementById('aggCloseReportBtn');
          if (closeBtn) closeBtn.addEventListener('click', closeReport);
          const dismissBtn = document.getElementById('aggDismissReportBtn');
          if (dismissBtn) dismissBtn.addEventListener('click', closeReport);

          const viewNewBtn = document.getElementById('aggViewNewOnlyBtn');
          if (viewNewBtn) {
            viewNewBtn.addEventListener('click', () => {
              currentStatus = 'pending';
              filterPills.querySelectorAll('.agg-filter-pill').forEach(p => {
                p.classList.toggle('active', p.dataset.status === 'pending');
              });
              currentPage = 1;
              loadItems();
              closeReport();
              if (typeof showToast === 'function') showToast('Фільтр: Відсутні в базі', 'bi-funnel');
            });
          }

          // Show Toast notification
          if (typeof showToast === 'function') {
            showToast(st.message || 'Парсинг завершено', st.new_items > 0 ? 'bi-cloud-arrow-down-fill' : 'bi-check2-circle');
          }

          // Auto-dismiss after 25s if user does not interact
          reportDismissTimer = setTimeout(() => {
            progressContainer.style.display = 'none';
            reportDismissTimer = null;
          }, 25000);
        }
      }
    } catch (_) {}
  }

  // Check on initial load if scraping is currently running and refresh schedule
  checkScrapeStatus();
  if (scheduleRefreshTimer) clearInterval(scheduleRefreshTimer);
  scheduleRefreshTimer = setInterval(checkScrapeStatus, 60000);

  // Match All Button
  const matchAllBtn = document.getElementById('aggMatchAllBtn');
  if (matchAllBtn) {
    matchAllBtn.addEventListener('click', async () => {
      matchAllBtn.disabled = true;
      matchAllBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> Зіставлення...';
      try {
        const res = await Api.adminMatchAllAggregator();
        if (typeof showAlert === 'function') showAlert(res.message || 'Зіставлення завершено!', 'success');
        loadItems();
      } catch (err) {
        if (typeof showAlert === 'function') showAlert(`Помилка: ${err.message}`, 'error');
      } finally {
        matchAllBtn.disabled = false;
        matchAllBtn.innerHTML = '<i class="bi bi-magic"></i> <span>Зіставити з базою</span>';
      }
    });
  }

  // Site Tabs Switching
  siteTabs.querySelectorAll('.agg-site-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      siteTabs.querySelectorAll('.agg-site-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      currentSite = tab.dataset.site;
      currentPage = 1;
      loadItems();
    });
  });

  // Filter Pills Switching
  filterPills.querySelectorAll('.agg-filter-pill').forEach(pill => {
    pill.addEventListener('click', () => {
      filterPills.querySelectorAll('.agg-filter-pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      const st = pill.dataset.status;
      if (st === 'deleted_on_site') {
        isDeletedFilter = true;
        currentStatus = 'all';
      } else {
        isDeletedFilter = false;
        currentStatus = st;
      }
      currentPage = 1;
      loadItems();
    });
  });

  // Search input
  let searchDebounce = null;
  searchInput.addEventListener('input', () => {
    const val = searchInput.value.trim();
    searchClearBtn.style.display = val ? 'block' : 'none';
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => {
      currentSearch = val;
      currentPage = 1;
      loadItems();
    }, 300);
  });

  searchClearBtn.addEventListener('click', () => {
    searchInput.value = '';
    searchClearBtn.style.display = 'none';
    currentSearch = '';
    currentPage = 1;
    loadItems();
  });

  // View Mode Toggle (Grid vs List)
  container.querySelectorAll('.agg-view-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      container.querySelectorAll('.agg-view-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentViewMode = btn.dataset.view;
      localStorage.setItem('agg_view_mode', currentViewMode);
      loadItems();
    });
  });

  // Initial Load
  loadItems();
}
