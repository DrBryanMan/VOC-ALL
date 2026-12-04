/**
 * Admin Panel View
 * Modern ECMAScript standard module.
 */

import { Api } from '../api.js';
import { clearAdminToken } from '../components/adminAuth.js';
import { renderAnimeFormHtml, initAnimeForm, initImageDropZone, showToast } from '../components/animeForm.js';
import {
  renderReleaseFormHtml,
  renderReleaseParticipantsHtml,
  renderReleaseRelationsHtml,
  initReleaseForm,
} from '../components/releaseForm.js';
import { renderTeamTab } from './admin/adminTeamTab.js';
import { renderPersonTab } from './admin/adminPersonTab.js';
import { renderHikkaTab } from './admin/adminHikkaTab.js';
import { renderHikkaSyncTab } from './admin/adminHikkaSync.js';
import { renderHikkaSeasonTab } from './admin/adminHikkaSeason.js';
import { renderIssuesTab } from './admin/adminIssues.js';
import { renderAggregatorTab } from './admin/adminAggregator.js';
import { renderTextCleanerTab } from './admin/adminTextCleaner.js';
import { renderReleasesTableTab } from './admin/adminReleasesTable.js';
import { escapeAttr } from '../helpers/formUtils.js';
import { RELATION_BADGE_CLASSES, escapeHtml } from './detailsUtils.js';

export { RELATION_BADGE_CLASSES };

let adminAbortController = null;

export function renderAdminView(params = {}, query = {}) {
  const app = document.getElementById('app');
  if (!app) return;

  if (adminAbortController) {
    adminAbortController.abort();
  }
  adminAbortController = new AbortController();

  app.innerHTML = `
    <div class="content-container">
      <div class="admin-layout" id="adminLayout">
        <!-- Sidebar Navigation -->
        <aside class="admin-sidebar" id="adminSidebar">
          <div class="admin-sidebar-header" id="adminSidebarHeader" title="Панель керування">
            <i class="bi bi-shield-lock-fill"></i>
            <span>Панель керування</span>
            <span class="admin-sidebar-active-tab-badge" id="adminSidebarActiveTabBadge">Аніме-тайтли</span>
            <button type="button" class="admin-sidebar-toggle-btn" id="adminSidebarToggleBtn" aria-label="Перемкнути навігацію">
              <i class="bi bi-chevron-down"></i>
            </button>
          </div>

          <div class="admin-sidebar-content" id="adminSidebarContent">
            <div class="admin-nav-group">
              <div class="admin-nav-group-title">Створення контенту</div>
              <button type="button" class="admin-nav-item active" data-tab="anime">
                <i class="bi bi-card-heading"></i>
                <span>Аніме-тайтли</span>
              </button>
              <button type="button" class="admin-nav-item" data-tab="release">
                <i class="bi bi-collection-play"></i>
                <span>Релізи</span>
              </button>
              <button type="button" class="admin-nav-item" data-tab="team">
                <i class="bi bi-people-fill"></i>
                <span>Команди</span>
              </button>
              <button type="button" class="admin-nav-item" data-tab="person">
                <i class="bi bi-person-plus-fill"></i>
                <span>Люди</span>
              </button>
            </div>

            <div class="admin-nav-group">
              <div class="admin-nav-group-title">База даних</div>
              <button type="button" class="admin-nav-item" data-tab="releases-table">
                <i class="bi bi-table"></i>
                <span>Таблиця релізів</span>
              </button>
            </div>

            <div class="admin-nav-group">
              <div class="admin-nav-group-title">Інструменти</div>
              <button type="button" class="admin-nav-item" data-tab="aggregator">
                <i class="bi bi-collection-play-fill"></i>
                <span>Аґреґатор сайтів</span>
                <span class="admin-nav-badge" id="aggregatorNavBadge" style="display:none;"></span>
              </button>
              <a href="/mikai-aggregator/" class="admin-nav-item" target="_blank" rel="noopener noreferrer" title="Відкрити односторінковий аґреґатор Mikai.me">
                <i class="bi bi-broadcast-pin"></i>
                <span>Аґреґатор Mikai</span>
                <i class="bi bi-box-arrow-up-right admin-nav-ext-icon" aria-hidden="true"></i>
              </a>
              <button type="button" class="admin-nav-item" data-tab="hikka">
                <i class="bi bi-cloud-arrow-down-fill"></i>
                <span>Hikka парсер</span>
              </button>
              <button type="button" class="admin-nav-item" data-tab="hikka-sync">
                <i class="bi bi-arrow-repeat"></i>
                <span>Оновлення онґоїнґів</span>
              </button>
              <button type="button" class="admin-nav-item" data-tab="hikka-season">
                <i class="bi bi-calendar3-range"></i>
                <span>Сезонний парсер Hikka</span>
              </button>
              <button type="button" class="admin-nav-item" data-tab="text-cleaner">
                <i class="bi bi-person-lines-fill"></i>
                <span>Очищення нікнеймів</span>
              </button>
            </div>

            <div class="admin-nav-group">
              <div class="admin-nav-group-title">Моніторинг</div>
              <button type="button" class="admin-nav-item" data-tab="issues">
                <i class="bi bi-exclamation-octagon-fill"></i>
                <span>Відстеження проблем</span>
                <span class="admin-nav-badge" id="issuesNavBadge" style="display:none;"></span>
              </button>
            </div>

            <div class="admin-nav-group">
              <button type="button" class="admin-nav-item danger" data-tab="logout">
                <i class="bi bi-box-arrow-right"></i>
                <span>Вийти з сесії</span>
              </button>
            </div>
          </div>
        </aside>

        <!-- Main Workspace -->
        <main class="admin-workspace">
          <div class="admin-health-strip" id="adminSystemHealthBar">
            <div class="admin-health-pills">
              <span class="admin-health-pill" id="healthDbPill" title="Стан підключення до PostgreSQL">
                <i class="bi bi-database"></i>
                <span>БД: —</span>
              </span>
              <span class="admin-health-pill" id="healthCachePill" title="Кількість активних записів у серверному кеші">
                <i class="bi bi-lightning-charge"></i>
                <span>Кеш: —</span>
              </span>
              <span class="admin-health-pill" id="healthFallbackPill" title="Готовність JSON-розділів автономного фолбеку">
                <i class="bi bi-hdd"></i>
                <span>Фолбек: —</span>
              </span>
              <span class="admin-health-pill" id="healthSchedulerPill" title="Щоденний планувальник аґреґатора">
                <i class="bi bi-clock"></i>
                <span>Планувальник: —</span>
              </span>
            </div>
            <div class="admin-health-actions">
              <button type="button" class="ui-btn secondary small" id="adminClearCacheBtn" title="Очистити серверний кеш метаданих та фільтрів">
                <i class="bi bi-trash3"></i>
                <span>Очистити кеш</span>
              </button>
              <button type="button" class="ui-btn secondary small" id="adminRefreshHealthBtn" title="Оновити статус системи" aria-label="Оновити статус системи">
                <i class="bi bi-arrow-clockwise"></i>
              </button>
            </div>
          </div>
          <div id="adminTabContent"></div>
        </main>
      </div>
    </div>
  `;

  let currentTab = 'anime';

  const sidebarEl = document.getElementById('adminSidebar');
  const sidebarHeaderEl = document.getElementById('adminSidebarHeader');
  const layoutEl = document.getElementById('adminLayout');

  const STORAGE_KEY_SIDEBAR_COLLAPSED = 'voc_admin_sidebar_collapsed';

  function applySidebarState(isCollapsed) {
    if (!layoutEl) return;
    if (isCollapsed) {
      document.body.classList.add('admin-sidebar-collapsed');
      layoutEl.classList.add('sidebar-collapsed');
    } else {
      document.body.classList.remove('admin-sidebar-collapsed');
      layoutEl.classList.remove('sidebar-collapsed');
    }
    try {
      localStorage.setItem(STORAGE_KEY_SIDEBAR_COLLAPSED, isCollapsed ? '1' : '0');
    } catch (_) {}
  }

  // Restore saved state
  try {
    const isInitiallyCollapsed = localStorage.getItem(STORAGE_KEY_SIDEBAR_COLLAPSED) === '1';
    applySidebarState(isInitiallyCollapsed);
  } catch (_) {}

  // Global toggle function for child tabs (e.g. releases-table toolbar)
  window.__toggleAdminSidebar = function() {
    const isCurrentlyCollapsed = document.body.classList.contains('admin-sidebar-collapsed');
    applySidebarState(!isCurrentlyCollapsed);
  };

  // Global keyboard shortcut to toggle admin sidebar (Ctrl + B or Alt + S)
  const onGlobalKeydown = (e) => {
    if (!document.getElementById('adminLayout')) {
      adminAbortController?.abort();
      return;
    }
    const isCtrlB = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b';
    const isAltS = e.altKey && e.key.toLowerCase() === 's';

    if (isCtrlB || isAltS) {
      const activeEl = document.activeElement;
      const isInput = activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.isContentEditable);
      // If user is inside an input, only allow Alt+S so Ctrl+B doesn't conflict
      if (isInput && !isAltS) return;

      e.preventDefault();
      window.__toggleAdminSidebar();
    }
  };
  document.addEventListener('keydown', onGlobalKeydown, { signal: adminAbortController.signal });

  if (sidebarHeaderEl && sidebarEl) {
    sidebarHeaderEl.addEventListener('click', () => {
      if (window.innerWidth <= 900) {
        sidebarEl.classList.toggle('is-open');
      }
    });
  }

  function showAlert(message, type = 'success', link = null) {
    showToast(message, type, link);
  }

  function clearAlert() {
    // Toasts manage their own lifecycle and dismiss cleanly
  }

  const VALID_TABS = [
    'anime',
    'release',
    'releases-table',
    'team',
    'person',
    'aggregator',
    'hikka',
    'hikka-sync',
    'hikka-season',
    'text-cleaner',
    'issues',
  ];

  function switchTab(tabName, prefilledData = null) {
    if (!VALID_TABS.includes(tabName) && tabName !== 'logout') {
      tabName = 'anime';
    }
    currentTab = tabName;
    clearAlert();

    if (VALID_TABS.includes(tabName)) {
      localStorage.setItem('admin_active_tab', tabName);
      try {
        const currentHashParams = new URLSearchParams(window.location.hash.split('?')[1] || '');
        const subParam = tabName === 'issues' ? (currentHashParams.get('sub') || query?.sub || '') : '';
        const nextHash = subParam
          ? `#/admin?tab=${encodeURIComponent(tabName)}&sub=${encodeURIComponent(subParam)}`
          : `#/admin?tab=${encodeURIComponent(tabName)}`;
        history.replaceState(null, '', nextHash);
      } catch (_) {}
    }

    document.querySelectorAll('.admin-nav-item[data-tab]').forEach((btn) => {
      if (btn.getAttribute('data-tab') === tabName) {
        btn.classList.add('active');
        const spanText = btn.querySelector('span')?.textContent;
        const activeBadge = document.getElementById('adminSidebarActiveTabBadge');
        if (activeBadge && spanText) {
          activeBadge.textContent = spanText;
        }
      } else {
        btn.classList.remove('active');
      }
    });

    if (sidebarEl && window.innerWidth <= 900) {
      sidebarEl.classList.remove('is-open');
    }

    const contentArea = document.getElementById('adminTabContent');
    if (!contentArea) return;

    if (tabName === 'anime') {
      renderAnimeTab(contentArea, prefilledData);
    } else if (tabName === 'release') {
      renderReleaseTab(contentArea, prefilledData);
    } else if (tabName === 'releases-table') {
      renderReleasesTableTab(contentArea);
    } else if (tabName === 'team') {
      renderTeamTab(contentArea);
    } else if (tabName === 'person') {
      renderPersonTab(contentArea);
    } else if (tabName === 'aggregator') {
      renderAggregatorTab(contentArea, { showAlert, switchTab, updateAggregatorBadge });
    } else if (tabName === 'hikka') {
      renderHikkaTab(contentArea, { showAlert, clearAlert, renderAnimeTab });
    } else if (tabName === 'hikka-sync') {
      renderHikkaSyncTab(contentArea, { showAlert });
    } else if (tabName === 'hikka-season') {
      renderHikkaSeasonTab(contentArea, { showAlert, switchTab });
    } else if (tabName === 'text-cleaner') {
      renderTextCleanerTab(contentArea, { showAlert });
    } else if (tabName === 'issues') {
      renderIssuesTab(contentArea, { showAlert, updateIssuesBadge });
    } else if (tabName === 'logout') {
      clearAdminToken();
      window.location.hash = '#/';
    }
  }

  async function updateAggregatorBadge(count) {
    const badge = document.getElementById('aggregatorNavBadge');
    if (!badge) return;
    if (count !== undefined) {
      if (count > 0) {
        badge.textContent = Number(count).toLocaleString('uk-UA');
        badge.style.display = 'inline-flex';
      } else {
        badge.style.display = 'none';
      }
      return;
    }
    try {
      const res = await Api.adminGetAggregatorItems({ limit: 1 });
      const pending = res.counts?.pending || 0;
      if (pending > 0) {
        badge.textContent = Number(pending).toLocaleString('uk-UA');
        badge.style.display = 'inline-flex';
      } else {
        badge.style.display = 'none';
      }
    } catch (_) {}
  }
  updateAggregatorBadge();

  async function updateIssuesBadge() {
    try {
      const summary = await Api.adminGetIssuesSummary();
      const badge = document.getElementById('issuesNavBadge');
      if (badge && summary) {
        const totalIssues = (summary.releases?.total_problem_releases || 0) + 
                            (summary.titles?.no_releases || 0) + 
                            (summary.titles?.no_poster || 0) + 
                            (summary.teams?.total_problematic || 0) +
                            (summary.same_team_relations?.total || 0);
        if (totalIssues > 0) {
          badge.textContent = Number(totalIssues).toLocaleString('uk-UA');
          badge.style.display = 'inline-flex';
        } else {
          badge.style.display = 'none';
        }
      }
    } catch (_) {}
  }
  updateIssuesBadge();

  // System Health & Cache Invalidation Strip
  async function refreshAdminHealth() {
    const dbPill = document.getElementById('healthDbPill');
    const cachePill = document.getElementById('healthCachePill');
    const fbPill = document.getElementById('healthFallbackPill');
    const schedPill = document.getElementById('healthSchedulerPill');
    if (!dbPill) return;

    try {
      const data = await Api.adminGetHealth();
      if (!document.getElementById('adminSystemHealthBar')) return;

      const dbOk = Boolean(data?.db?.connected);
      const latency = data?.db?.latency_ms ?? '—';
      dbPill.className = `admin-health-pill ${dbOk ? 'is-ok' : 'is-err'}`;
      dbPill.innerHTML = `<i class="bi ${dbOk ? 'bi-database-check' : 'bi-database-x'}"></i><span>БД: ${dbOk ? 'Онлайн' : 'Офлайн'}</span><span class="mono-num">${escapeHtml(String(latency))}ms</span>`;

      const entries = data?.cache?.entries ?? 0;
      cachePill.className = 'admin-health-pill is-info';
      cachePill.innerHTML = `<i class="bi bi-lightning-charge"></i><span>Кеш: <span class="mono-num">${Number(entries).toLocaleString('uk-UA')}</span></span>`;

      const ready = data?.fallback?.sections_ready ?? 0;
      const total = data?.fallback?.sections_total ?? 0;
      const sizeMb = data?.fallback?.total_size_mb ?? 0;
      fbPill.className = `admin-health-pill ${total > 0 && ready === total ? 'is-ok' : 'is-warn'}`;
      fbPill.innerHTML = `<i class="bi bi-hdd"></i><span>Фолбек: <span class="mono-num">${ready}/${total}</span> (<span class="mono-num">${escapeHtml(String(sizeMb))}</span> МБ)</span>`;

      const schedActive = Boolean(data?.scheduler?.is_active);
      const targetTime = data?.scheduler?.target_time || '20:00';
      schedPill.className = `admin-health-pill ${schedActive ? 'is-ok' : 'is-warn'}`;
      schedPill.innerHTML = `<i class="bi bi-clock"></i><span>Планувальник: <span class="mono-num">${escapeHtml(targetTime)}</span></span>`;
    } catch (_) {
      dbPill.className = 'admin-health-pill is-err';
      dbPill.innerHTML = '<i class="bi bi-database-x"></i><span>Статус недоступний</span>';
    }
  }
  refreshAdminHealth();

  document.getElementById('adminRefreshHealthBtn')?.addEventListener('click', () => {
    refreshAdminHealth();
  }, { signal: adminAbortController.signal });

  document.getElementById('adminClearCacheBtn')?.addEventListener('click', async () => {
    const btn = document.getElementById('adminClearCacheBtn');
    if (!btn) return;
    btn.disabled = true;
    try {
      const res = await Api.adminInvalidateCache();
      showToast(res?.message || 'Кеш успішно очищено', 'success');
      await refreshAdminHealth();
    } catch (err) {
      showToast(`Помилка очищення кешу: ${err.message}`, 'error');
    } finally {
      btn.disabled = false;
    }
  }, { signal: adminAbortController.signal });

  // Bind sidebar tab click listeners
  document.querySelectorAll('.admin-nav-item[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.getAttribute('data-tab');
      switchTab(tab);
    });
  });

  // Ctrl+Enter keyboard shortcut to submit active admin form
  const workspace = app.querySelector('.admin-workspace');
  if (workspace) {
    workspace.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        const form = workspace.querySelector('form');
        if (form) {
          e.preventDefault();
          form.requestSubmit();
        }
      }
    });
  }

  // Determine initial active tab from URL query param, Mikai handoff prefill, or localStorage
  const hashParams = new URLSearchParams(window.location.hash.split('?')[1] || '');
  const urlTab = query?.tab || hashParams.get('tab');
  const hasMikaiPrefill = (query?.mikai_prefill === '1') || (hashParams.get('mikai_prefill') === '1');
  let mikaiPrefillPayload = null;
  if (hasMikaiPrefill) {
    try {
      const rawPrefill = localStorage.getItem('voc_mikai_prefill');
      if (rawPrefill) {
        mikaiPrefillPayload = JSON.parse(rawPrefill);
        localStorage.removeItem('voc_mikai_prefill');
      }
    } catch (_) {
      localStorage.removeItem('voc_mikai_prefill');
    }
  }

  const savedTab = localStorage.getItem('admin_active_tab');
  const requestedTab = mikaiPrefillPayload?.targetTab || urlTab;
  const initialTab = (requestedTab && VALID_TABS.includes(requestedTab))
    ? requestedTab
    : (savedTab && VALID_TABS.includes(savedTab))
      ? savedTab
      : 'anime';

  switchTab(initialTab, mikaiPrefillPayload?.data || null);


  // ══════════════════════════════════════════════════════
  // TAB: ANIME TITLE FORM
  // ══════════════════════════════════════════════════════
  function renderAnimeTab(container, prefilled = {}, options = {}) {
    const data = prefilled || {};
    const existing = data.existing || null;

    let existingWarningHtml = '';
    if (existing && !options?.hideDuplicateAlert) {
      existingWarningHtml = `
        <div class="admin-alert warning admin-dup-alert">
          <i class="bi bi-exclamation-triangle-fill admin-dup-alert-icon"></i>
          <div class="admin-dup-alert-body">
            <div class="admin-dup-alert-title">Цей тайтл уже є в каталозі VOC-ALL!</div>
            <div class="admin-dup-desc">
              Знайдено: <strong>«${escapeAttr(existing.title)}»</strong> (${escapeAttr(existing.match_reason || '')}).<br>
              ID в базі: <code class="mono-num">#${existing.id}</code>${existing.year ? ` • Рік: <span class="mono-num">${existing.year}</span>` : ''}${existing.format ? ` • Формат: ${existing.format}` : ''}
            </div>
            <div class="admin-dup-actions">
              <a href="#/anime/${existing.id}" class="ui-btn small" target="_blank" rel="noopener noreferrer">
                <i class="bi bi-box-arrow-up-right"></i> Відкрити тайтл
              </a>
              <button type="button" id="updateExistingAnimeBtn" class="ui-btn primary small" title="Оновити існуючий тайтл даними з цієї форми">
                <i class="bi bi-arrow-repeat"></i> Оновити існуючий (<span class="mono-num">#${existing.id}</span>)
              </button>
            </div>
          </div>
        </div>
      `;
    }

    container.innerHTML = `
      <div class="admin-section-header">
        <h2 class="admin-section-title">${existing ? 'Перевірка та оновлення аніме' : 'Створення аніме-тайтлу'}</h2>
        <p class="admin-section-desc">${existing ? 'Тайтл знайдено в базі даних. Ви можете оновити його або створити як новий' : 'Додайте новий аніме-тайтл до глобального каталогу VOC-ALL'}</p>
      </div>

      ${existingWarningHtml}

      <form id="animeCreateForm" class="admin-form">
        ${renderAnimeFormHtml(data, { prefix: 'anime' })}

        <div class="form-actions">
          <button type="reset" class="ui-btn">Очистити</button>
          ${existing ? `
            <button type="button" id="updateExistingFormBtn" class="ui-btn primary" title="Оновити існуючий тайтл даними з форми">
              <i class="bi bi-arrow-repeat"></i>
              <span>Оновити тайтл (#${existing.id})</span>
            </button>
            <button type="submit" id="saveAnimeBtn" class="ui-btn" title="Створити як новий (дублікат)">
              <i class="bi bi-plus-lg"></i>
              <span>Створити як новий</span>
            </button>
          ` : `
            <button type="submit" id="saveAnimeBtn" class="ui-btn primary" title="Зберегти тайтл (Ctrl+Enter)">
              <i class="bi bi-check-lg"></i>
              <span>Зберегти тайтл</span>
            </button>
          `}
        </div>

      </form>
    `;

    const form = document.getElementById('animeCreateForm');
    const { getFormData: getAnimeFormData, synonymsTagInput } = initAnimeForm(form, data, { prefix: 'anime' });

    // Handler for updating existing anime
    if (existing) {
      const triggerUpdate = async () => {
        const updateBtn = document.getElementById('updateExistingFormBtn') || document.getElementById('updateExistingAnimeBtn');
        const alertUpdateBtn = document.getElementById('hikkaAlertUpdateBtn');
        if (updateBtn) {
          updateBtn.disabled = true;
          updateBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> Оновлення...';
        }
        if (alertUpdateBtn) alertUpdateBtn.disabled = true;

        const payload = getAnimeFormData();
        try {
          const res = await Api.adminUpdateAnime(existing.id, payload);
          if (typeof options?.onUpdated === 'function') {
            options.onUpdated(res.anime);
            return;
          }
          showAlert(
            `Аніме-тайтл «${res.anime.title}» (#${res.anime.id}) успішно оновлено новими даними!`,
            'success',
            { text: 'Відкрити сторінку', url: `#/anime/${res.anime.id}` }
          );
        } catch (err) {
          showAlert(`Помилка оновлення аніме: ${err.message}`, 'error');
        } finally {
          if (updateBtn) {
            updateBtn.disabled = false;
            updateBtn.innerHTML = `<i class="bi bi-arrow-repeat"></i> <span>Оновити тайтл (#${existing.id})</span>`;
          }
          if (alertUpdateBtn) alertUpdateBtn.disabled = false;
        }
      };

      document.getElementById('updateExistingAnimeBtn')?.addEventListener('click', triggerUpdate);
      document.getElementById('updateExistingFormBtn')?.addEventListener('click', triggerUpdate);
    }

    // Handler for creating new anime
    form.addEventListener('reset', () => {
      synonymsTagInput.setTags([]);
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const saveBtn = document.getElementById('saveAnimeBtn');
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> Збереження...';
      }

      const payload = getAnimeFormData();

      try {
        const res = await Api.adminCreateAnime(payload);
        if (typeof options?.onCreated === 'function') {
          options.onCreated(res.anime);
          return;
        }
        showAlert(
          `Аніме-тайтл «${res.anime.title}» успішно створено!`,
          'success',
          { text: 'Відкрити сторінку', url: `#/anime/${res.anime.id}` }
        );
        form.reset();
        synonymsTagInput.setTags([]);
      } catch (err) {
        showAlert(`Помилка збереження аніме: ${err.message}`, 'error');
      } finally {
        if (saveBtn) {
          saveBtn.disabled = false;
          saveBtn.innerHTML = '<i class="bi bi-check-lg"></i> <span>Зберегти тайтл</span>';
        }
      }
    });

  }


  // ══════════════════════════════════════════════════════
  // TAB: RELEASE FORM
  // ══════════════════════════════════════════════════════
  function renderReleaseTab(container, prefilled = {}) {
    const data = { status: 'В процесі', ...(prefilled || {}) };
    container.innerHTML = `
      <div class="admin-section-header">
        <h2 class="admin-section-title">Створення релізу</h2>
        <p class="admin-section-desc">Додайте озвучення чи субтитри до існуючого тайтлу, прив'яжіть команди та учасників</p>
      </div>

      <form id="releaseCreateForm" class="admin-form">
        ${renderReleaseFormHtml(data, { prefix: 'adminRel', isModal: true })}
        ${renderReleaseParticipantsHtml(data, { prefix: 'adminRel' })}
        ${renderReleaseRelationsHtml(data, { prefix: 'adminRel' })}

        <div class="form-actions">
          <button type="reset" class="btn">Очистити</button>
          <button type="submit" id="saveReleaseBtn" class="btn primary" title="Створити реліз (Ctrl+Enter)">
            <i class="bi bi-check-lg"></i>
            <span>Створити реліз</span>
          </button>
        </div>
      </form>
    `;

    const releaseForm = document.getElementById('releaseCreateForm');
    const { getFormData } = initReleaseForm(releaseForm, data, { prefix: 'adminRel' });

    releaseForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const saveBtn = document.getElementById('saveReleaseBtn');
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> Збереження...';
      }

      const payload = getFormData();
      if (!payload.title) {
        showAlert('Назва релізу є обов\'язковою', 'error');
        if (saveBtn) {
          saveBtn.disabled = false;
          saveBtn.innerHTML = '<i class="bi bi-check-lg"></i> <span>Створити реліз</span>';
        }
        return;
      }

      try {
        const res = await Api.adminCreateRelease(payload);
        showAlert(
          `Реліз «${res.release.title}» успішно створено!`,
          'success',
          { text: 'Відкрити реліз', url: `#/release/${res.release.id}` }
        );
        renderReleaseTab(container);
      } catch (err) {
        showAlert(`Помилка створення релізу: ${err.message}`, 'error');
      } finally {
        if (saveBtn) {
          saveBtn.disabled = false;
          saveBtn.innerHTML = '<i class="bi bi-check-lg"></i> <span>Створити реліз</span>';
        }
      }
    });
  }

}
