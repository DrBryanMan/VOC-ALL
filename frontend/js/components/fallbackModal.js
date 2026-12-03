/**
 * Fallback JSON Management Modal Component for VOC-ALL
 * Displays backup status per section, generation triggers, and JSON downloads.
 */

import { Api } from '../api.js';
import { isAdminAuthenticated, promptAdminLogin } from './adminAuth.js';
import {
  downloadSectionAsJson,
  getFallbackCacheStatus,
  getFallbackManifest,
  getFallbackSnapshotDate,
  isOfflineMode,
  syncFallbackCache,
} from '../helpers/fallbackClient.js';
import { isStaticFallbackHost } from '../helpers/basePath.js';

let modalEl = null;
let isGenerating = false;
let selectedSection = 'all'; // 'all' | 'releases' | 'anime' | 'teams' | 'people' | 'posters' | 'stats'

const SECTION_LABELS = {
  all: 'Всі розділи',
  releases: 'Релізи',
  anime: 'Аніме',
  teams: 'Команди',
  people: 'Люди',
  posters: 'Постери',
  stats: 'Статистика',
  search_index: 'Пошуковий індекс',
  hikka_tiny: 'Hikka Plus (Tiny)',
};

const SECTION_ICONS = {
  releases: 'bi-collection-play',
  anime: 'bi-card-heading',
  teams: 'bi-people',
  people: 'bi-person',
  posters: 'bi-images',
  stats: 'bi-bar-chart-line',
  search_index: 'bi-search',
  hikka_tiny: 'bi-puzzle',
};

const EXTERNAL_SECTIONS = new Set(['hikka_tiny']);

export function getOrCreateFallbackModal() {
  if (modalEl) return modalEl;

  modalEl = document.createElement('dialog');
  modalEl.id = 'fallbackModal';
  modalEl.className = 'ui-dialog fallback-modal-dialog';
  modalEl.innerHTML = `
    <div class="fallback-modal-header">
      <div class="fallback-modal-title-row">
        <div class="fallback-modal-icon"><i class="bi bi-database-check"></i></div>
        <div>
          <h2 class="fallback-modal-title">JSON фолбек бази даних</h2>
          <span class="fallback-modal-subtitle">Автономні резервні копії розділів для роботи без доступу до PostgreSQL</span>
        </div>
      </div>
      <button type="button" id="closeFallbackModalBtn" class="ui-btn icon-only" title="Закрити (Esc)">
        <i class="bi bi-x-lg"></i>
      </button>
    </div>

    <div class="fallback-modal-body">
      <!-- Database Connection Status Bar -->
      <div class="fallback-db-banner" id="fallbackDbBanner">
        <div class="fallback-db-status-pill" id="fallbackDbStatusPill">
          <span class="db-status-dot"></span>
          <span id="fallbackDbStatusText">Перевірка зв'язку з БД...</span>
        </div>
        <div class="fallback-db-info-text">
          Окремі JSON файли дозволяють каталогу функціонувати навіть при вимкненому сервері PostgreSQL.
        </div>
        <button type="button" id="fallbackCheckConnBtn" class="ui-btn small">
          <i class="bi bi-arrow-clockwise"></i>
          <span>Перевірити з'єднання</span>
        </button>
      </div>

      <!-- Browser Offline Cache Status Bar -->
      <div class="fallback-cache-banner" id="fallbackCacheBanner">
        <div class="fallback-cache-status-pill" id="fallbackCacheStatusPill">
          <i class="bi bi-hdd-stack"></i>
          <span id="fallbackCacheStatusText">Кеш браузера: перевірка...</span>
        </div>
        <div class="fallback-db-info-text">
          Локальний кеш браузера дозволяє відкривати каталоґ навіть без запущеного сервера.
        </div>
        <button type="button" id="fallbackSyncCacheBtn" class="ui-btn small">
          <i class="bi bi-cloud-arrow-down"></i>
          <span>Оновити кеш</span>
        </button>
      </div>

      <!-- Section Cards Grid -->
      <div class="fallback-sections-grid" id="fallbackSectionsGrid">
        ${renderSectionCardSkeleton('releases', 'Релізи')}
        ${renderSectionCardSkeleton('anime', 'Аніме')}
        ${renderSectionCardSkeleton('teams', 'Команди')}
        ${renderSectionCardSkeleton('people', 'Люди')}
        ${renderSectionCardSkeleton('posters', 'Постери')}
        ${renderSectionCardSkeleton('stats', 'Статистика')}
        ${renderSectionCardSkeleton('search_index', 'Пошуковий індекс')}
        ${renderSectionCardSkeleton('hikka_tiny', 'Hikka Plus (Tiny)')}
      </div>

      <!-- Generation Section Controls -->
      <div class="fallback-controls-card">
        <div class="fallback-controls-header">
          <span class="fallback-controls-title"><i class="bi bi-gear-wide-connected"></i> Сформувати резервну копію</span>
          <div class="fallback-section-pills" id="fallbackSectionPills">
            <button type="button" class="fallback-format-pill is-active" data-sec="all">Всі розділи</button>
            <button type="button" class="fallback-format-pill" data-sec="releases">Релізи</button>
            <button type="button" class="fallback-format-pill" data-sec="anime">Аніме</button>
            <button type="button" class="fallback-format-pill" data-sec="teams">Команди</button>
            <button type="button" class="fallback-format-pill" data-sec="people">Люди</button>
            <button type="button" class="fallback-format-pill" data-sec="posters">Постери</button>
            <button type="button" class="fallback-format-pill" data-sec="stats">Статистика</button>
            <button type="button" class="fallback-format-pill" data-sec="search_index">Пошук</button>
            <button type="button" class="fallback-format-pill" data-sec="hikka_tiny">Hikka Tiny</button>
          </div>
        </div>

        <div class="fallback-action-row">
          <button type="button" id="btnGenerateFallback" class="ui-btn primary-btn fallback-gen-btn">
            <i class="bi bi-play-circle-fill"></i>
            <span id="btnGenerateFallbackLabel">Сформувати всі розділи</span>
          </button>
          <span class="fallback-hint">Дані зчитуються з PostgreSQL та оптимізовано зберігаються в data/fallback/</span>
        </div>

        <!-- Terminal Log Box -->
        <pre class="fallback-log-box" id="fallbackLogBox">Завантаження інформації про статус файлів...</pre>
      </div>
    </div>

    <div class="fallback-modal-footer">
      <button type="button" id="closeFallbackModalBtnBottom" class="ui-btn">
        Закрити
      </button>
    </div>
  `;

  document.body.appendChild(modalEl);

  // Close handlers
  const closeBtn = modalEl.querySelector('#closeFallbackModalBtn');
  const closeBtnBottom = modalEl.querySelector('#closeFallbackModalBtnBottom');
  if (closeBtn) closeBtn.addEventListener('click', closeFallbackModal);
  if (closeBtnBottom) closeBtnBottom.addEventListener('click', closeFallbackModal);

  modalEl.addEventListener('click', (e) => {
    if (e.target === modalEl && !isGenerating) {
      closeFallbackModal();
    }
  });

  modalEl.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !isGenerating) {
      closeFallbackModal();
    }
  });

  modalEl.addEventListener('cancel', (e) => {
    if (isGenerating) {
      e.preventDefault();
    } else {
      closeFallbackModal();
    }
  });

  // Section Selector Pills
  const pillsWrap = modalEl.querySelector('#fallbackSectionPills');
  if (pillsWrap) {
    pillsWrap.querySelectorAll('.fallback-format-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        pillsWrap.querySelectorAll('.fallback-format-pill').forEach((p) => p.classList.remove('is-active'));
        pill.classList.add('is-active');
        selectedSection = pill.dataset.sec || 'all';
        updateGenerateButtonLabel();
      });
    });
  }

  // Generate Button
  const btnGen = modalEl.querySelector('#btnGenerateFallback');
  if (btnGen) {
    btnGen.addEventListener('click', handleGenerateFallback);
  }

  // Reconnect Check Button
  const checkConnBtn = modalEl.querySelector('#fallbackCheckConnBtn');
  if (checkConnBtn) {
    checkConnBtn.addEventListener('click', async () => {
      const icon = checkConnBtn.querySelector('i');
      checkConnBtn.disabled = true;
      if (icon) icon.className = 'bi bi-arrow-repeat spin';
      try {
        await Api.checkServerHealth();
        await refreshFallbackStatus();
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      } catch {
        await refreshFallbackStatus();
      } finally {
        if (checkConnBtn.isConnected) checkConnBtn.disabled = false;
        if (icon && icon.isConnected) icon.className = 'bi bi-arrow-clockwise';
      }
    });
  }

  // Sync Browser Offline Cache Button
  const syncCacheBtn = modalEl.querySelector('#fallbackSyncCacheBtn');
  if (syncCacheBtn) {
    syncCacheBtn.addEventListener('click', async () => {
      const icon = syncCacheBtn.querySelector('i');
      const logBox = document.getElementById('fallbackLogBox');
      syncCacheBtn.disabled = true;
      if (icon) icon.className = 'bi bi-arrow-repeat spin';
      try {
        const res = await syncFallbackCache('all', { force: true });
        await refreshBrowserCacheStatus();
        if (logBox && !isGenerating) {
          logBox.textContent = res.synced.length > 0
            ? `Кеш браузера оновлено: збережено ${res.synced.length} розділів (${res.synced.join(', ')}).`
            : 'Не вдалося оновити кеш браузера (перевірте, чи запущений сервер і чи згенеровані файли).';
        }
      } finally {
        if (syncCacheBtn.isConnected) syncCacheBtn.disabled = false;
        if (icon && icon.isConnected) icon.className = 'bi bi-cloud-arrow-down';
      }
    });
  }

  // Client-side decompressed .json download for static host or offline mode
  const sectionsGrid = modalEl.querySelector('#fallbackSectionsGrid');
  if (sectionsGrid) {
    sectionsGrid.addEventListener('click', async (e) => {
      const btn = e.target.closest('.fallback-download-btn');
      if (!btn || btn.classList.contains('is-disabled')) return;
      if (!isStaticFallbackHost() && !isOfflineMode()) return;

      e.preventDefault();
      const secKey = btn.dataset.section;
      if (!secKey) return;
      const icon = btn.querySelector('i');
      btn.classList.add('is-disabled');
      if (icon) icon.className = 'bi bi-arrow-repeat spin';
      try {
        await downloadSectionAsJson(secKey);
      } catch (err) {
        const logBox = document.getElementById('fallbackLogBox');
        if (logBox) {
          logBox.textContent = `Помилка завантаження «${SECTION_LABELS[secKey] || secKey}»: ${err.message}`;
        }
      } finally {
        if (btn.isConnected) btn.classList.remove('is-disabled');
        if (icon && icon.isConnected) icon.className = 'bi bi-download';
      }
    });
  }

  return modalEl;
}

function formatFallbackSize(sizeKb, sizeMb) {
  if (sizeMb >= 1) return `${sizeMb.toFixed(2)} МБ`;
  if (sizeKb > 0) return `${sizeKb.toFixed(1)} КБ`;
  return '—';
}

function renderSectionCardSkeleton(secKey, secLabel) {
  const icon = SECTION_ICONS[secKey] || 'bi-folder2';
  const downloadFile = secKey === 'hikka_tiny' ? 'hikka_tiny.json' : `${secKey}_fallback.json`;
  return `
    <div class="fallback-section-card" id="fallbackCard_${secKey}">
      <div class="fallback-card-header">
        <div class="fallback-card-title-group">
          <i class="bi ${icon} fallback-card-icon"></i>
          <span class="fallback-card-title">${secLabel}</span>
        </div>
        <span class="fallback-status-badge badge-missing" id="fallbackBadge_${secKey}">Перевірка...</span>
      </div>
      <div class="fallback-card-body">
        <div class="fallback-stat-row">
          <span class="stat-label">Кількість:</span>
          <span class="stat-value num-font" id="fallbackCount_${secKey}">—</span>
        </div>
        <div class="fallback-stat-row">
          <span class="stat-label">Розмір:</span>
          <span class="stat-value num-font" id="fallbackSize_${secKey}">—</span>
        </div>
        <div class="fallback-stat-row">
          <span class="stat-label">Оновлено:</span>
          <span class="stat-value date-val" id="fallbackUpdated_${secKey}">—</span>
        </div>
      </div>
      <div class="fallback-card-footer">
        <a href="/api/v1/fallback/download/${secKey}" data-section="${secKey}" download="${downloadFile}" class="ui-btn fallback-download-btn" id="fallbackDownload_${secKey}">
          <i class="bi bi-download"></i> <span>Завантажити</span>
        </a>
      </div>
    </div>
  `;
}

function updateGenerateButtonLabel() {
  const labelEl = document.getElementById('btnGenerateFallbackLabel');
  if (!labelEl) return;
  if (selectedSection === 'all') {
    labelEl.textContent = 'Сформувати всі розділи';
  } else {
    const label = SECTION_LABELS[selectedSection] || selectedSection;
    labelEl.textContent = `Сформувати «${label}»`;
  }
}

export async function openFallbackModal() {
  getOrCreateFallbackModal();
  if (typeof modalEl.showModal === 'function') {
    modalEl.showModal();
  } else {
    modalEl.setAttribute('open', '');
  }
  updateGenerateButtonLabel();
  await refreshFallbackStatus();
}

export function closeFallbackModal() {
  if (!modalEl || isGenerating) return;
  try {
    if (typeof modalEl.close === 'function' && modalEl.open) {
      modalEl.close();
    } else {
      modalEl.removeAttribute('open');
    }
  } catch { /* ignore */ }
  modalEl.remove();
  modalEl = null;
}

async function refreshBrowserCacheStatus({ updateMissingBadges = false } = {}) {
  const pill = document.getElementById('fallbackCacheStatusPill');
  const textEl = document.getElementById('fallbackCacheStatusText');
  const syncBtn = document.getElementById('fallbackSyncCacheBtn');
  const status = await getFallbackCacheStatus();

  if (pill && textEl) {
    if (!status.supported) {
      pill.className = 'fallback-cache-status-pill is-empty';
      textEl.textContent = 'Кеш браузера недоступний';
      if (syncBtn) syncBtn.disabled = true;
    } else if (status.count === status.total) {
      pill.className = 'fallback-cache-status-pill is-full';
      textEl.innerHTML = `Кеш браузера: <span class="num-font">${status.count}/${status.total}</span>`;
    } else if (status.count > 0) {
      pill.className = 'fallback-cache-status-pill is-partial';
      textEl.innerHTML = `Кеш браузера: <span class="num-font">${status.count}/${status.total}</span>`;
    } else {
      pill.className = 'fallback-cache-status-pill is-empty';
      textEl.innerHTML = `Кеш браузера: <span class="num-font">0/${status.total}</span>`;
    }
  }

  if (updateMissingBadges && status.supported) {
    const cachedSet = new Set(status.cachedSections);
    Object.keys(SECTION_ICONS).forEach((secKey) => {
      const badge = document.getElementById(`fallbackBadge_${secKey}`);
      if (badge) {
        if (EXTERNAL_SECTIONS.has(secKey)) {
          badge.textContent = 'Індекс Hikka';
          badge.className = 'fallback-status-badge badge-ready';
        } else if (cachedSet.has(secKey)) {
          badge.textContent = 'У кеші';
          badge.className = 'fallback-status-badge badge-ready';
        } else {
          badge.textContent = 'Не в кеші';
          badge.className = 'fallback-status-badge badge-missing';
        }
      }
    });
  }
}

async function refreshFallbackStatus() {
  const logBox = document.getElementById('fallbackLogBox');
  const dbStatusPill = document.getElementById('fallbackDbStatusPill');
  const dbStatusText = document.getElementById('fallbackDbStatusText');

  if (isStaticFallbackHost()) {
    if (dbStatusPill && dbStatusText) {
      dbStatusPill.className = 'fallback-db-status-pill online';
      dbStatusText.textContent = 'Автономний режим • Статичні JSON файли';
    }
    const [cacheStatus, manifest, snapshotIso] = await Promise.all([
      getFallbackCacheStatus(),
      getFallbackManifest().catch(() => null),
      getFallbackSnapshotDate(),
    ]);
    const cachedSet = new Set(cacheStatus.cachedSections || []);
    const manifestSections = manifest?.sections || {};
    const formattedDate = snapshotIso
      ? new Date(snapshotIso).toLocaleString('uk-UA', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
      : '—';

    Object.keys(SECTION_ICONS).forEach((secKey) => {
      const badge = document.getElementById(`fallbackBadge_${secKey}`);
      const countEl = document.getElementById(`fallbackCount_${secKey}`);
      const sizeEl = document.getElementById(`fallbackSize_${secKey}`);
      const updatedEl = document.getElementById(`fallbackUpdated_${secKey}`);
      const downloadBtn = document.getElementById(`fallbackDownload_${secKey}`);
      const secMeta = manifestSections[secKey];
      if (badge) {
        if (EXTERNAL_SECTIONS.has(secKey)) {
          badge.textContent = secMeta ? 'Індекс Hikka' : 'Відсутній';
          badge.className = secMeta ? 'fallback-status-badge badge-ready' : 'fallback-status-badge badge-missing';
        } else {
          badge.textContent = cachedSet.has(secKey) ? 'У кеші' : 'Доступний';
          badge.className = 'fallback-status-badge badge-ready';
        }
      }
      if (countEl && secMeta?.count != null) {
        countEl.textContent = Number(secMeta.count).toLocaleString('uk-UA');
      }
      if (sizeEl && secMeta?.size_bytes) {
        const kb = secMeta.size_bytes / 1024;
        sizeEl.textContent = formatFallbackSize(kb, kb / 1024);
      }
      if (updatedEl) {
        updatedEl.textContent = secMeta?.updated_at || formattedDate;
      }
      if (downloadBtn) {
        downloadBtn.classList.remove('is-disabled');
        downloadBtn.removeAttribute('tabindex');
      }
    });

    await refreshBrowserCacheStatus();
    if (logBox) {
      logBox.textContent = `Статична фолбек-версія каталоґу (зріз від ${formattedDate}).\nВи можете завантажити будь-який JSON розділ або оновити офлайн-кеш браузера.`;
    }
    return;
  }

  try {
    const data = await Api.getFallbackStatus();

    // DB Status
    if (dbStatusPill && dbStatusText) {
      if (data.db_connected) {
        dbStatusPill.className = 'fallback-db-status-pill online';
        dbStatusText.textContent = 'PostgreSQL: Підключено';
      } else {
        dbStatusPill.className = 'fallback-db-status-pill offline';
        dbStatusText.textContent = 'PostgreSQL: Недоступно (працює JSON фолбек)';
      }
    }

    // Populate each section
    const sections = data.sections || {};
    Object.entries(sections).forEach(([secKey, info]) => {
      const badge = document.getElementById(`fallbackBadge_${secKey}`);
      const countEl = document.getElementById(`fallbackCount_${secKey}`);
      const sizeEl = document.getElementById(`fallbackSize_${secKey}`);
      const updatedEl = document.getElementById(`fallbackUpdated_${secKey}`);
      const downloadBtn = document.getElementById(`fallbackDownload_${secKey}`);

      if (badge) {
        if (info.exists) {
          badge.textContent = 'Готовий';
          badge.className = 'fallback-status-badge badge-ready';
        } else {
          badge.textContent = 'Відсутній';
          badge.className = 'fallback-status-badge badge-missing';
        }
      }

      if (countEl) {
        if (info.count !== undefined && info.count !== null && info.exists) {
          const dbStr = info.db_count ? ` / БД: ${Number(info.db_count).toLocaleString('uk-UA')}` : '';
          countEl.textContent = `${Number(info.count).toLocaleString('uk-UA')}${dbStr}`;
        } else {
          countEl.textContent = '—';
        }
      }

      if (sizeEl) {
        if (info.exists) {
          sizeEl.textContent = formatFallbackSize(Number(info.size_kb || 0), Number(info.size_mb || 0));
        } else {
          sizeEl.textContent = '—';
        }
      }

      if (updatedEl) {
        updatedEl.textContent = info.updated_at || '—';
      }

      if (downloadBtn) {
        if (!info.exists) {
          downloadBtn.classList.add('is-disabled');
          downloadBtn.setAttribute('tabindex', '-1');
        } else {
          downloadBtn.classList.remove('is-disabled');
          downloadBtn.removeAttribute('tabindex');
        }
      }
    });

    if (logBox && !isGenerating) {
      if (data.all_exist) {
        logBox.textContent = `Усі розділи фолбеку готові до автономної роботи.\nВиберіть розділ і натисніть «Сформувати...» для перегенерації.`;
      } else if (data.any_exist) {
        logBox.textContent = `Частина розділів готова, деякі файли відсутні.\nРекомендується сформувати всі розділи для повноцінного офлайн-доступу.`;
      } else {
        logBox.textContent = `Файли фолбеку ще не сформовано.\nНатисніть «Сформувати всі розділи» для створення першої резервної копії.`;
      }
    }
    await refreshBrowserCacheStatus();
  } catch (err) {
    console.error('Failed to get fallback status:', err);
    if (logBox && !isGenerating) {
      logBox.textContent = `Помилка отримання статусу: ${err.message}\nКаталог може працювати з локальних статичних JSON файлів або кешу браузера.`;
    }
    if (dbStatusPill && dbStatusText) {
      dbStatusPill.className = 'fallback-db-status-pill offline';
      dbStatusText.textContent = 'Сервер або БД недоступні (режим клієнтського фолбеку)';
    }
    await refreshBrowserCacheStatus({ updateMissingBadges: true });
  }
}

async function handleGenerateFallback() {
  if (isGenerating) return;

  if (!isAdminAuthenticated()) {
    const authed = await promptAdminLogin();
    if (!authed) return;
  }

  const btnGen = document.getElementById('btnGenerateFallback');
  const btnLabel = document.getElementById('btnGenerateFallbackLabel');
  const logBox = document.getElementById('fallbackLogBox');

  isGenerating = true;
  if (btnGen) {
    btnGen.disabled = true;
    btnGen.classList.add('is-loading');
  }
  if (btnLabel) {
    btnLabel.textContent = `Генерація (${SECTION_LABELS[selectedSection] || selectedSection})...`;
  }
  if (logBox) {
    logBox.textContent = `Зчитування даних та генерація фолбеку [розділ: ${selectedSection}]...\nБудь ласка, зачекайте.`;
  }

  try {
    let res;
    try {
      res = await Api.generateFallback(selectedSection);
    } catch (err) {
      if (err?.status === 401 || err?.status === 403) {
        const authed = await promptAdminLogin();
        if (!authed) throw err;
        res = await Api.generateFallback(selectedSection);
      } else {
        throw err;
      }
    }
    if (res && res.output) {
      if (logBox) logBox.textContent = res.output;
    }
    await refreshFallbackStatus();
    if (!EXTERNAL_SECTIONS.has(selectedSection)) {
      await syncFallbackCache(selectedSection, { force: true }).catch(() => undefined);
    }
    await refreshBrowserCacheStatus();
  } catch (err) {
    console.error('Fallback generation error:', err);
    if (logBox) {
      logBox.textContent = `Помилка генерації: ${err.message}\nПереконайтеся, що ви авторизовані та PostgreSQL запущений на сервері.`;
    }
  } finally {
    isGenerating = false;
    if (btnGen) {
      btnGen.disabled = false;
      btnGen.classList.remove('is-loading');
    }
    updateGenerateButtonLabel();
  }
}

export function initFallbackModal() {
  const triggerBtn = document.getElementById('fallbackModalBtn');
  if (triggerBtn) {
    triggerBtn.addEventListener('click', openFallbackModal);
  }
  const mobileTrigger = document.getElementById('mobileFallbackBtn');
  if (mobileTrigger) {
    mobileTrigger.addEventListener('click', () => {
      openFallbackModal();
      // Close mobile drawer if open
      const drawer = document.getElementById('mobileNavDrawer');
      const backdrop = document.getElementById('mobileNavBackdrop');
      if (drawer) drawer.classList.remove('is-open');
      if (backdrop) backdrop.classList.remove('is-open');
    });
  }
}
