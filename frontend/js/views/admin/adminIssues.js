/**
 * Admin Module: Issue Tracking (Відстеження проблем)
 * Modern ECMAScript module.
 */

import { Api } from '../../api.js';
import { escapeHtml } from '../detailsUtils.js';
import { escapeAttr } from '../../components/animeForm.js';
import { renderPagination } from '../../components/pagination.js';
import { openReleaseEditModal } from '../../components/releaseForm.js';
import { openAnimeEditModal, syncAnimeWithHikka } from '../../components/animeForm.js';
import { openTeamEditModal } from '../../components/teamForm.js';
import { openQuickViewModal } from '../../components/quickViewModal.js';
import { confirmDialog } from '../../components/confirmModal.js';
import { createManagedModal, setupModalDismiss } from '../../helpers/modalUtils.js';

const STORAGE_KEY_ISSUES_SUBTAB = 'voc_admin_issues_subtab';
const VALID_SUBVIEWS = ['releases', 'titles', 'teams', 'linked'];

let issuesTabAbortController = null;
let activeListAbortController = null;

function isAbortError(err) {
  return err?.name === 'AbortError' || String(err?.message || '').toLowerCase().includes('abort');
}

export function renderIssuesTab(container, { showAlert, updateIssuesBadge }) {
  if (issuesTabAbortController) {
    issuesTabAbortController.abort();
  }
  if (activeListAbortController) {
    activeListAbortController.abort();
  }
  issuesTabAbortController = new AbortController();
  const tabSignal = issuesTabAbortController.signal;

  function createListSignal() {
    if (activeListAbortController) {
      activeListAbortController.abort();
    }
    activeListAbortController = new AbortController();
    return activeListAbortController.signal;
  }

  function getInitialSubView() {
    try {
      const hashQuery = window.location.hash.split('?')[1] || '';
      const params = new URLSearchParams(hashQuery);
      const fromUrl = params.get('sub');
      if (fromUrl && VALID_SUBVIEWS.includes(fromUrl)) {
        return fromUrl;
      }
      const fromStorage = sessionStorage.getItem(STORAGE_KEY_ISSUES_SUBTAB);
      if (fromStorage && VALID_SUBVIEWS.includes(fromStorage)) {
        return fromStorage;
      }
    } catch (_) {}
    return 'releases';
  }

  container.innerHTML = `
    <div class="admin-section-header">
      <h2 class="admin-section-title">Відстеження проблем каталогу</h2>
      <p class="admin-section-desc">Швидкий моніторинг неповних релізів без учасників, тайтлів з відсутніми метаданими та неактивних команд озвучення.</p>
    </div>

    <div class="issues-subnav" role="tablist" aria-label="Категорії проблем каталогу">
      <button type="button" class="issues-subnav-btn active" id="issuesTabReleasesBtn" data-target="releases" role="tab" aria-selected="true">
        <i class="bi bi-collection-play"></i>
        <span>Релізи без людей</span>
        <span class="issues-subnav-badge" id="issuesBadgeReleases">...</span>
      </button>
      <button type="button" class="issues-subnav-btn" id="issuesTabTitlesBtn" data-target="titles" role="tab" aria-selected="false">
        <i class="bi bi-card-heading"></i>
        <span>Проблеми тайтлів</span>
        <span class="issues-subnav-badge" id="issuesBadgeTitles">...</span>
      </button>
      <button type="button" class="issues-subnav-btn" id="issuesTabTeamsBtn" data-target="teams" role="tab" aria-selected="false">
        <i class="bi bi-people"></i>
        <span>Неактивні команди</span>
        <span class="issues-subnav-badge" id="issuesBadgeTeams">...</span>
      </button>
      <button type="button" class="issues-subnav-btn" id="issuesTabLinkedBtn" data-target="linked" role="tab" aria-selected="false">
        <i class="bi bi-link-45deg"></i>
        <span>Зв'язки релізів команди</span>
        <span class="issues-subnav-badge" id="issuesBadgeLinked">...</span>
      </button>
    </div>

    <!-- Sub-view 1: Releases Issues -->
    <div id="issuesReleasesView" class="issues-subview">
      <div class="issues-command-bar">
        <div class="issues-command-left">
          <div class="admin-filter-pills issues-filter-pills" id="releaseIssuePills">
            <button type="button" class="admin-filter-pill active" data-subtype="all">
              <span>Всі проблемні</span>
            </button>
            <button type="button" class="admin-filter-pill" data-subtype="sub_no_trans">
              <span>Субтитри без перекладача</span>
            </button>
            <button type="button" class="admin-filter-pill" data-subtype="dub_no_voice">
              <span>Озвучення без даберів</span>
            </button>
            <button type="button" class="admin-filter-pill" data-subtype="zero_people">
              <span>Повністю без людей</span>
            </button>
          </div>
        </div>
        <div class="issues-command-right">
          <div class="search-field-wrapper issues-search-box" id="issuesReleaseSearchBox">
            <i class="bi bi-search search-field-icon"></i>
            <input type="text" id="issuesReleaseSearch" class="search-field-input" placeholder="Пошук релізу...">
            <button type="button" class="issues-search-clear" id="issuesReleaseSearchClear" title="Очистити пошук" aria-label="Очистити пошук">&times;</button>
          </div>
        </div>
      </div>

      <div class="admin-table-wrapper issues-table-wrapper">
        <table class="admin-table issues-table" id="issuesReleasesTable">
          <thead>
            <tr>
              <th class="col-id">ID</th>
              <th>Реліз</th>
              <th>Команда</th>
              <th>Тип</th>
              <th>Серії</th>
              <th>Статус</th>
              <th>Проблема</th>
              <th class="col-actions-sm">Дії</th>
            </tr>
          </thead>
          <tbody id="issuesReleasesBody">
            <tr><td colspan="8" class="issue-table-state-cell"><div class="spinner"></div></td></tr>
          </tbody>
        </table>
      </div>
      <div id="issuesReleasesPagination" class="pagination-wrap"></div>
    </div>

    <!-- Sub-view 2: Titles Issues -->
    <div id="issuesTitlesView" class="issues-subview is-hidden">
      <div class="issues-command-bar">
        <div class="issues-command-left">
          <div class="admin-filter-pills issues-filter-pills" id="titleIssuePills">
            <button type="button" class="admin-filter-pill active" data-problem="no_releases">
              <span>Без релізів</span> <span class="admin-filter-pill-badge mono-num" id="pillTitleNoReleases">0</span>
            </button>
            <button type="button" class="admin-filter-pill" data-problem="no_poster">
              <span>Без постерів</span> <span class="admin-filter-pill-badge mono-num" id="pillTitleNoPoster">0</span>
            </button>
            <button type="button" class="admin-filter-pill" data-problem="no_hikka">
              <span>Без Hikka URL</span> <span class="admin-filter-pill-badge mono-num" id="pillTitleNoHikka">0</span>
            </button>
          </div>
        </div>
        <div class="issues-command-right">
          <div class="search-field-wrapper issues-search-box" id="issuesTitleSearchBox">
            <i class="bi bi-search search-field-icon"></i>
            <input type="text" id="issuesTitleSearch" class="search-field-input" placeholder="Пошук тайтлу...">
            <button type="button" class="issues-search-clear" id="issuesTitleSearchClear" title="Очистити пошук" aria-label="Очистити пошук">&times;</button>
          </div>
        </div>
      </div>

      <div class="admin-table-wrapper issues-table-wrapper">
        <table class="admin-table issues-table" id="issuesTitlesTable">
          <thead>
            <tr>
              <th class="col-id">ID</th>
              <th class="col-poster">Постер</th>
              <th>Тайтл</th>
              <th>Рік</th>
              <th>Формат</th>
              <th>Статус</th>
              <th>Релізи</th>
              <th class="col-actions-md">Дії</th>
            </tr>
          </thead>
          <tbody id="issuesTitlesBody">
            <tr><td colspan="8" class="issue-table-state-cell"><div class="spinner"></div></td></tr>
          </tbody>
        </table>
      </div>
      <div id="issuesTitlesPagination" class="pagination-wrap"></div>
    </div>

    <!-- Sub-view 3: Teams Issues -->
    <div id="issuesTeamsView" class="issues-subview is-hidden">
      <div class="issues-command-bar">
        <div class="issues-command-left">
          <div class="admin-filter-pills issues-filter-pills" id="teamIssuePills">
            <button type="button" class="admin-filter-pill active" data-category="all">
              <span>Всі</span>
            </button>
            <button type="button" class="admin-filter-pill" data-category="auto_inactive">
              <span>Автоматично неактивні</span> <span class="admin-filter-pill-badge mono-num" id="pillTeamAuto">0</span>
            </button>
            <button type="button" class="admin-filter-pill" data-category="explicit_inactive">
              <span>Явно неактивні</span> <span class="admin-filter-pill-badge mono-num" id="pillTeamExplicit">0</span>
            </button>
          </div>
          <label class="issues-checkbox-pill" for="issuesTeamHasUnfinished">
            <input type="checkbox" id="issuesTeamHasUnfinished">
            <span>Тільки з незавершеними релізами</span>
            <span class="admin-filter-pill-badge mono-num" id="pillTeamWithUnfinished">0</span>
          </label>
        </div>
        <div class="issues-command-right">
          <div class="search-field-wrapper issues-search-box" id="issuesTeamSearchBox">
            <i class="bi bi-search search-field-icon"></i>
            <input type="text" id="issuesTeamSearch" class="search-field-input" placeholder="Пошук команди...">
            <button type="button" class="issues-search-clear" id="issuesTeamSearchClear" title="Очистити пошук" aria-label="Очистити пошук">&times;</button>
          </div>
        </div>
      </div>

      <div class="admin-table-wrapper issues-table-wrapper">
        <table class="admin-table issues-table" id="issuesTeamsTable">
          <thead>
            <tr>
              <th class="col-id">ID</th>
              <th>Команда</th>
              <th>Поточний статус</th>
              <th>Остання активність</th>
              <th>Незавершені релізи</th>
              <th class="col-actions-lg">Дії</th>
            </tr>
          </thead>
          <tbody id="issuesTeamsBody">
            <tr><td colspan="6" class="issue-table-state-cell"><div class="spinner"></div></td></tr>
          </tbody>
        </table>
      </div>
      <div id="issuesTeamsPagination" class="pagination-wrap"></div>
    </div>

    <!-- Sub-view 4: Linked Releases Issues -->
    <div id="issuesLinkedView" class="issues-subview is-hidden">
      <div class="issues-command-bar">
        <div class="issues-command-left">
          <div class="admin-filter-pills issues-filter-pills" id="linkedIssuePills">
            <button type="button" class="admin-filter-pill active" data-subtype="all">
              <span>Всі зв'язані</span> <span class="admin-filter-pill-badge mono-num" id="pillLinkedAll">0</span>
            </button>
            <button type="button" class="admin-filter-pill" data-subtype="exact_team">
              <span>Однакова команда</span> <span class="admin-filter-pill-badge mono-num" id="pillLinkedExact">0</span>
            </button>
            <button type="button" class="admin-filter-pill" data-subtype="collab_shared">
              <span>Колаборації</span> <span class="admin-filter-pill-badge mono-num" id="pillLinkedCollab">0</span>
            </button>
            <button type="button" class="admin-filter-pill" data-subtype="unlinked_same_title">
              <span>Непов'язані на тайтлі</span> <span class="admin-filter-pill-badge mono-num" id="pillLinkedUnlinked">0</span>
            </button>
          </div>
        </div>
        <div class="issues-command-right">
          <div class="search-field-wrapper issues-search-box" id="issuesLinkedSearchBox">
            <i class="bi bi-search search-field-icon"></i>
            <input type="text" id="issuesLinkedSearch" class="search-field-input" placeholder="Пошук за назвою або командою...">
            <button type="button" class="issues-search-clear" id="issuesLinkedSearchClear" title="Очистити пошук" aria-label="Очистити пошук">&times;</button>
          </div>
        </div>
      </div>

      <div class="admin-table-wrapper issues-table-wrapper">
        <table class="admin-table issues-table" id="issuesLinkedTable">
          <thead>
            <tr>
              <th class="col-linked-title">Тайтл</th>
              <th class="col-linked-team">Спільна команда</th>
              <th>Основний / Озвучений реліз</th>
              <th>Пов'язаний / Субтитрований реліз</th>
              <th class="col-linked-type">Тип зв'язку</th>
            </tr>
          </thead>
          <tbody id="issuesLinkedBody">
            <tr><td colspan="5" class="issue-table-state-cell"><div class="spinner"></div></td></tr>
          </tbody>
        </table>
      </div>
      <div id="issuesLinkedPagination" class="pagination-wrap"></div>
    </div>
  `;

  let activeSubView = getInitialSubView();
  let currentRelSubType = 'all';
  let currentRelPage = 1;
  let relSearchQuery = '';

  let currentTitleProblem = 'no_releases';
  let currentTitlePage = 1;
  let titleSearchQuery = '';

  let currentTeamCategory = 'all';
  let currentTeamHasUnfinished = false;
  let currentTeamPage = 1;
  let teamSearchQuery = '';

  let currentLinkedSubType = 'all';
  let currentLinkedPage = 1;
  let linkedSearchQuery = '';

  const releasesView = document.getElementById('issuesReleasesView');
  const titlesView = document.getElementById('issuesTitlesView');
  const teamsView = document.getElementById('issuesTeamsView');
  const linkedView = document.getElementById('issuesLinkedView');
  const tabRelBtn = document.getElementById('issuesTabReleasesBtn');
  const tabTitleBtn = document.getElementById('issuesTabTitlesBtn');
  const tabTeamBtn = document.getElementById('issuesTabTeamsBtn');
  const tabLinkedBtn = document.getElementById('issuesTabLinkedBtn');

  function setActiveSubView(view, { syncUrl = true } = {}) {
    if (!VALID_SUBVIEWS.includes(view)) view = 'releases';
    activeSubView = view;

    try {
      sessionStorage.setItem(STORAGE_KEY_ISSUES_SUBTAB, view);
      if (syncUrl && window.location.hash.startsWith('#/admin')) {
        const hashQuery = window.location.hash.split('?')[1] || '';
        const params = new URLSearchParams(hashQuery);
        if (params.get('tab') === 'issues' || !params.get('tab')) {
          params.set('tab', 'issues');
          params.set('sub', view);
          history.replaceState(null, '', `#/admin?${params.toString()}`);
        }
      }
    } catch (_) {}

    const tabs = [
      { btn: tabRelBtn, panel: releasesView, key: 'releases' },
      { btn: tabTitleBtn, panel: titlesView, key: 'titles' },
      { btn: tabTeamBtn, panel: teamsView, key: 'teams' },
      { btn: tabLinkedBtn, panel: linkedView, key: 'linked' }
    ];

    tabs.forEach(({ btn, panel, key }) => {
      const isActive = view === key;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', String(isActive));
      panel.classList.toggle('is-hidden', !isActive);
    });

    if (view === 'releases') loadReleases();
    else if (view === 'titles') loadTitles();
    else if (view === 'teams') loadTeams();
    else if (view === 'linked') loadLinkedReleases();
  }

  [tabRelBtn, tabTitleBtn, tabTeamBtn, tabLinkedBtn].forEach(btn => {
    btn.addEventListener('click', () => {
      setActiveSubView(btn.dataset.target);
    });
  });

  async function loadSummary() {
    try {
      const sum = await Api.adminGetIssuesSummary({ signal: tabSignal });
      if (tabSignal.aborted || !sum) return;
      const bRel = document.getElementById('issuesBadgeReleases');
      if (bRel) bRel.textContent = Number(sum.releases?.total_problem_releases || 0).toLocaleString('uk-UA');
      
      const totalTitleIssues = (sum.titles?.no_releases || 0) + (sum.titles?.no_poster || 0) + (sum.titles?.no_hikka || 0);
      const bTit = document.getElementById('issuesBadgeTitles');
      if (bTit) bTit.textContent = Number(totalTitleIssues).toLocaleString('uk-UA');

      const bTeam = document.getElementById('issuesBadgeTeams');
      if (bTeam) bTeam.textContent = Number(sum.teams?.total_problematic || 0).toLocaleString('uk-UA');

      const pNoRel = document.getElementById('pillTitleNoReleases');
      if (pNoRel) pNoRel.textContent = sum.titles?.no_releases || 0;
      const pNoPost = document.getElementById('pillTitleNoPoster');
      if (pNoPost) pNoPost.textContent = sum.titles?.no_poster || 0;
      const pNoHik = document.getElementById('pillTitleNoHikka');
      if (pNoHik) pNoHik.textContent = sum.titles?.no_hikka || 0;

      const pTeamAuto = document.getElementById('pillTeamAuto');
      if (pTeamAuto) pTeamAuto.textContent = sum.teams?.auto_inactive || 0;
      const pTeamExplicit = document.getElementById('pillTeamExplicit');
      if (pTeamExplicit) pTeamExplicit.textContent = sum.teams?.explicit_inactive || 0;
      const pTeamWithUnf = document.getElementById('pillTeamWithUnfinished');
      if (pTeamWithUnf) {
        const totalWithUnf = (sum.teams?.auto_inactive_with_unfinished || 0) + (sum.teams?.explicit_inactive_with_unfinished || 0);
        pTeamWithUnf.textContent = totalWithUnf;
      }

      const bLinked = document.getElementById('issuesBadgeLinked');
      if (bLinked) bLinked.textContent = Number(sum.same_team_relations?.total || 0).toLocaleString('uk-UA');

      const pLinkAll = document.getElementById('pillLinkedAll');
      if (pLinkAll) pLinkAll.textContent = sum.same_team_relations?.linked_total || 0;
      const pLinkExact = document.getElementById('pillLinkedExact');
      if (pLinkExact) pLinkExact.textContent = sum.same_team_relations?.exact_team || 0;
      const pLinkCollab = document.getElementById('pillLinkedCollab');
      if (pLinkCollab) pLinkCollab.textContent = sum.same_team_relations?.collab_shared || 0;
      const pLinkUnlink = document.getElementById('pillLinkedUnlinked');
      if (pLinkUnlink) pLinkUnlink.textContent = sum.same_team_relations?.unlinked_same_title || 0;
    } catch (_) {}
  }
  loadSummary();

  function bindDebouncedSearch(inputId, boxId, clearId, onSearch) {
    const inputEl = document.getElementById(inputId);
    const boxEl = document.getElementById(boxId);
    const clearEl = document.getElementById(clearId);
    if (!inputEl) return;

    let timer = null;
    const syncClearBtn = () => {
      if (boxEl) boxEl.classList.toggle('has-value', inputEl.value.trim().length > 0);
    };

    inputEl.addEventListener('input', () => {
      syncClearBtn();
      clearTimeout(timer);
      timer = setTimeout(() => {
        onSearch(inputEl.value.trim());
      }, 350);
    });

    if (clearEl) {
      clearEl.addEventListener('click', () => {
        inputEl.value = '';
        syncClearBtn();
        clearTimeout(timer);
        onSearch('');
        inputEl.focus();
      });
    }
  }

  function bindFilterPills(containerId, attrName, onSelect) {
    const containerEl = document.getElementById(containerId);
    if (!containerEl) return;
    const pills = containerEl.querySelectorAll('.admin-filter-pill');
    pills.forEach(btn => {
      btn.addEventListener('click', () => {
        pills.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        onSelect(btn.dataset[attrName]);
      });
    });
  }

  async function loadReleases() {
    const signal = createListSignal();
    const tbody = document.getElementById('issuesReleasesBody');
    const pagWrap = document.getElementById('issuesReleasesPagination');
    if (!tbody || !pagWrap) return;
    tbody.innerHTML = '<tr><td colspan="8" class="issue-table-state-cell"><div class="spinner"></div></td></tr>';

    try {
      const res = await Api.adminGetReleasesIssues({
        sub_type: currentRelSubType,
        search: relSearchQuery,
        page: currentRelPage,
        limit: 20
      }, { signal });
      if (signal.aborted) return;

      const items = res.items || [];
      if (!items.length) {
        tbody.innerHTML = '<tr><td colspan="8" class="issue-table-state-cell">Проблемних релізів не знайдено!</td></tr>';
        pagWrap.innerHTML = '';
        return;
      }

      tbody.innerHTML = items.map(r => {
        let problemBadge = '';
        if (r.is_sub_release && r.trans_count === 0) {
          problemBadge = '<span class="badge yellow">Не вказано перекладача</span>';
        } else if (!r.is_sub_release && r.voice_count === 0) {
          problemBadge = '<span class="badge red">Озвучення без даберів</span>';
        } else if (r.total_people === 0) {
          problemBadge = '<span class="badge red">0 людей</span>';
        }

        return `
          <tr>
            <td class="issue-cell-id mono-num">#${r.id}</td>
            <td>
              <div class="issue-primary-title">${escapeHtml(r.title)}</div>
            </td>
            <td><span class="issue-secondary-text">${escapeHtml(r.teams_names || 'Невідомо')}</span></td>
            <td>
              <span class="badge ${r.is_sub_release ? 'purple' : 'blue'}">
                ${r.is_sub_release ? 'Субтитри' : 'Озвучення'}
              </span>
            </td>
            <td class="mono-num">${escapeHtml(r.episodes || '-')}</td>
            <td><span class="badge ${r.status === 'Завершено' ? 'green' : 'blue'}">${escapeHtml(r.status || '')}</span></td>
            <td>${problemBadge}</td>
            <td>
              <div class="issue-actions-group">
                <button type="button" class="btn small view-issue-rel-btn" data-id="${r.id}" title="Переглянути реліз у модальному вікні">
                  <i class="bi bi-eye"></i>
                </button>
                <a href="#/release/${r.id}" target="_blank" rel="noopener noreferrer" class="btn small" title="Відкрити сторінку релізу"><i class="bi bi-box-arrow-up-right"></i></a>
              </div>
            </td>
          </tr>
        `;
      }).join('');

      tbody.querySelectorAll('.view-issue-rel-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const relId = parseInt(btn.dataset.id, 10);
          openQuickViewModal('release', relId, {
            onSaved: () => {
              if (typeof showAlert === 'function') showAlert(`Реліз #${relId} оновлено!`, 'success');
              loadReleases();
              loadSummary();
              if (typeof updateIssuesBadge === 'function') updateIssuesBadge();
            }
          });
        });
      });

      pagWrap.innerHTML = '';
      if (res.meta && res.meta.total_pages > 1) {
        const pagEl = renderPagination(res.meta, (newPage) => {
          currentRelPage = newPage;
          loadReleases();
        });
        if (pagEl) pagWrap.appendChild(pagEl);
      }
    } catch (err) {
      if (isAbortError(err) || signal.aborted) return;
      tbody.innerHTML = `<tr><td colspan="8" class="issue-table-error-cell">Помилка: ${escapeHtml(err.message)}</td></tr>`;
    }
  }

  bindDebouncedSearch('issuesReleaseSearch', 'issuesReleaseSearchBox', 'issuesReleaseSearchClear', (val) => {
    relSearchQuery = val;
    currentRelPage = 1;
    loadReleases();
  });

  bindFilterPills('releaseIssuePills', 'subtype', (subtype) => {
    currentRelSubType = subtype;
    currentRelPage = 1;
    loadReleases();
  });

  async function loadTitles() {
    const signal = createListSignal();
    const tbody = document.getElementById('issuesTitlesBody');
    const pagWrap = document.getElementById('issuesTitlesPagination');
    if (!tbody || !pagWrap) return;
    tbody.innerHTML = '<tr><td colspan="8" class="issue-table-state-cell"><div class="spinner"></div></td></tr>';

    try {
      const res = await Api.adminGetTitlesIssues({
        problem_type: currentTitleProblem,
        search: titleSearchQuery,
        page: currentTitlePage,
        limit: 20
      }, { signal });
      if (signal.aborted) return;

      const items = res.items || [];
      if (!items.length) {
        tbody.innerHTML = '<tr><td colspan="8" class="issue-table-state-cell">Проблемних тайтлів не знайдено!</td></tr>';
        pagWrap.innerHTML = '';
        return;
      }

      tbody.innerHTML = items.map(t => {
        return `
          <tr>
            <td class="issue-cell-id mono-num">#${t.id}</td>
            <td>
              <img src="${escapeHtml(t.image || '/images/no-poster.svg')}" class="admin-poster-thumb" alt="Poster" onerror="this.onerror=null; this.src='/images/no-poster.svg'">
            </td>
            <td>
              <div class="issue-primary-title">${escapeHtml(t.title)}</div>
              ${t.romaji ? `<div class="issue-sub-romaji">${escapeHtml(t.romaji)}</div>` : ''}
            </td>
            <td class="mono-num">${escapeHtml(t.year || '-')}</td>
            <td><span class="issue-secondary-text">${escapeHtml(t.format || '-')}</span></td>
            <td>
              <span class="badge ${t.status === 'ongoing' ? 'blue' : (t.status === 'finished' ? 'green' : 'purple')}">
                ${t.status === 'ongoing' ? 'Онґоїнґ' : (t.status === 'finished' ? 'Завершено' : (t.status === 'announced' ? 'Анонс' : 'Невідомо'))}
              </span>
            </td>
            <td class="mono-num">${t.releases_count ?? 0}</td>
            <td>
              <div class="issue-actions-group">
                <button type="button" class="btn small view-issue-title-btn" data-id="${t.id}" title="Переглянути тайтл у модальному вікні">
                  <i class="bi bi-eye"></i>
                </button>
                <button type="button" class="btn small edit-issue-title-btn" data-id="${t.id}" title="Редагувати тайтл">
                  <i class="bi bi-pencil"></i>
                </button>
                <button type="button" class="btn small sync-issue-title-btn" data-id="${t.id}" title="Синхронізувати з Hikka">
                  <i class="bi bi-arrow-repeat"></i> <span>Hikka</span>
                </button>
                <a href="#/anime/${t.id}" target="_blank" rel="noopener noreferrer" class="btn small" title="Відкрити на окремій сторінці"><i class="bi bi-box-arrow-up-right"></i></a>
              </div>
            </td>
          </tr>
        `;
      }).join('');

      tbody.querySelectorAll('.view-issue-title-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const titleId = parseInt(btn.dataset.id, 10);
          openQuickViewModal('anime', titleId, {
            onSaved: () => {
              if (typeof showAlert === 'function') showAlert(`Тайтл #${titleId} оновлено!`, 'success');
              loadTitles();
              loadSummary();
              if (typeof updateIssuesBadge === 'function') updateIssuesBadge();
            }
          });
        });
      });

      tbody.querySelectorAll('.edit-issue-title-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
          const titleId = parseInt(btn.dataset.id, 10);
          try {
            const fullTitle = await Api.getAnimeDetail(titleId);
            openAnimeEditModal(fullTitle, () => {
              if (typeof showAlert === 'function') showAlert(`Тайтл #${titleId} оновлено!`, 'success');
              loadTitles();
              loadSummary();
              if (typeof updateIssuesBadge === 'function') updateIssuesBadge();
            });
          } catch (err) {
            if (typeof showAlert === 'function') showAlert(`Помилка відкриття тайтлу: ${err.message}`, 'error');
          }
        });
      });

      tbody.querySelectorAll('.sync-issue-title-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
          const titleId = parseInt(btn.dataset.id, 10);
          try {
            const fullTitle = await Api.getAnimeDetail(titleId);
            syncAnimeWithHikka(fullTitle, () => {
              if (typeof showAlert === 'function') showAlert(`Тайтл #${titleId} оновлено з Hikka!`, 'success');
              loadTitles();
              loadSummary();
              if (typeof updateIssuesBadge === 'function') updateIssuesBadge();
            }, btn);
          } catch (err) {
            if (typeof showAlert === 'function') showAlert(`Помилка синхронізації: ${err.message}`, 'error');
          }
        });
      });

      pagWrap.innerHTML = '';
      if (res.meta && res.meta.total_pages > 1) {
        const pagEl = renderPagination(res.meta, (newPage) => {
          currentTitlePage = newPage;
          loadTitles();
        });
        if (pagEl) pagWrap.appendChild(pagEl);
      }
    } catch (err) {
      if (isAbortError(err) || signal.aborted) return;
      tbody.innerHTML = `<tr><td colspan="8" class="issue-table-error-cell">Помилка: ${escapeHtml(err.message)}</td></tr>`;
    }
  }

  bindDebouncedSearch('issuesTitleSearch', 'issuesTitleSearchBox', 'issuesTitleSearchClear', (val) => {
    titleSearchQuery = val;
    currentTitlePage = 1;
    loadTitles();
  });

  bindFilterPills('titleIssuePills', 'problem', (problem) => {
    currentTitleProblem = problem;
    currentTitlePage = 1;
    loadTitles();
  });

  // --- Sub-view 3: Teams Monitoring ---
  async function loadTeams() {
    const signal = createListSignal();
    const tbody = document.getElementById('issuesTeamsBody');
    const pagWrap = document.getElementById('issuesTeamsPagination');
    if (!tbody || !pagWrap) return;
    tbody.innerHTML = '<tr><td colspan="6" class="issue-table-state-cell"><div class="spinner"></div></td></tr>';

    try {
      const res = await Api.adminGetTeamsIssues({
        category: currentTeamCategory,
        has_unfinished: currentTeamHasUnfinished,
        search: teamSearchQuery,
        page: currentTeamPage,
        limit: 20
      }, { signal });
      if (signal.aborted) return;

      const items = res.items || [];
      if (!items.length) {
        tbody.innerHTML = '<tr><td colspan="6" class="issue-table-state-cell">Неактивних команд за обраними фільтрами не знайдено!</td></tr>';
        pagWrap.innerHTML = '';
        return;
      }

      tbody.innerHTML = items.map(t => {
        const statusBadgeClass = t.is_explicit_inactive ? 'red' : 'blue';
        const hasUnfinished = (t.unfinished_releases_count || 0) > 0;
        const totalReleases = t.total_releases_count || 0;

        let statusHtml = `<div class="issue-status-stack"><span class="badge ${statusBadgeClass}">${escapeHtml(t.status || 'Активна')}</span>`;
        if (t.is_auto_inactive) {
          statusHtml += `<div class="issue-note-warning"><i class="bi bi-clock-history"></i> <span>Неактивна &gt; 1 року</span></div>`;
        }
        statusHtml += '</div>';

        let activityHtml = '<div class="issue-activity-stack">';
        activityHtml += t.last_activity_date
          ? `<span class="mono-num">${escapeHtml(t.last_activity_date)}</span>`
          : '<span class="issue-muted-text">Невідомо</span>';
        if (t.activity_reason) {
          activityHtml += `<div class="issue-note-reason">${escapeHtml(t.activity_reason)}</div>`;
        }
        if (t.stopped_at) {
          activityHtml += `<div class="issue-note-stopped"><i class="bi bi-stop-circle"></i> <span>Зупинено: <span class="mono-num">${escapeHtml(t.stopped_at)}</span></span></div>`;
        }
        activityHtml += '</div>';

        let unfinishedHtml = '';
        if (hasUnfinished) {
          unfinishedHtml = `
            <span class="badge yellow" title="${t.unfinished_releases_count} незавершених з ${totalReleases} релізів">
              <i class="bi bi-pause-circle"></i> <span class="mono-num">${t.unfinished_releases_count}</span> / <span class="mono-num">${totalReleases}</span>
            </span>
          `;
        } else {
          unfinishedHtml = `<span class="issue-muted-text"><span class="mono-num">0</span> / <span class="mono-num">${totalReleases}</span></span>`;
        }

        let actionsHtml = '<div class="issue-actions-group">';
        if (t.is_auto_inactive) {
          actionsHtml += `
            <button type="button" class="btn small primary change-team-status-btn" data-team="${escapeAttr(JSON.stringify(t))}" title="Змінити статус команди на неактивний">
              <i class="bi bi-arrow-repeat"></i> <span>Статус</span>
            </button>
          `;
        }
        if (t.is_explicit_inactive && hasUnfinished) {
          actionsHtml += `
            <button type="button" class="btn small danger drop-team-releases-btn" data-team="${escapeAttr(JSON.stringify(t))}" title="Перевести всі незавершені релізи команди в «Закинуто»">
              <i class="bi bi-x-circle"></i> <span>Списати</span>
            </button>
          `;
        }
        actionsHtml += `
            <button type="button" class="btn small edit-team-modal-btn" data-id="${t.id}" title="Редагувати команду">
              <i class="bi bi-pencil"></i>
            </button>
            <a href="#/team/${t.id}" target="_blank" rel="noopener noreferrer" class="btn small" title="Переглянути команду"><i class="bi bi-box-arrow-up-right"></i></a>
          </div>
        `;

        return `
          <tr>
            <td class="issue-cell-id mono-num">#${t.id}</td>
            <td>
              <a href="#/team/${t.id}" target="_blank" rel="noopener noreferrer" class="issue-team-row">
                ${t.logo ? `<img src="${escapeHtml(t.logo)}" class="issue-team-avatar" alt="Logo" onerror="this.remove()">` : '<span class="issue-team-avatar-fallback"><i class="bi bi-people"></i></span>'}
                <span>${escapeHtml(t.name)}</span>
              </a>
            </td>
            <td>${statusHtml}</td>
            <td>${activityHtml}</td>
            <td>${unfinishedHtml}</td>
            <td>${actionsHtml}</td>
          </tr>
        `;
      }).join('');

      tbody.querySelectorAll('.change-team-status-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          try {
            const team = JSON.parse(btn.dataset.team);
            openChangeTeamStatusModal(team);
          } catch (e) {
            console.error(e);
          }
        });
      });

      tbody.querySelectorAll('.drop-team-releases-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
          try {
            const team = JSON.parse(btn.dataset.team);
            const confirmed = await confirmDialog({
              title: 'Списання незавершених релізів',
              message: `Команда «${team.name}» має статус «${team.status}». Перевести всі її незавершені релізи (${team.unfinished_releases_count} шт.) у статус «Закинуто» з поточною датою?`,
              confirmText: 'Списати в «Закинуто»',
              cancelText: 'Скасувати',
              type: 'danger'
            });

            if (confirmed) {
              const resDrop = await Api.adminDropTeamUnfinishedReleases(team.id);
              if (typeof showAlert === 'function') {
                showAlert(`Успішно переведено ${resDrop.dropped_count || team.unfinished_releases_count} релізів у «Закинуто»!`, 'success');
              }
              loadTeams();
              loadSummary();
              if (typeof updateIssuesBadge === 'function') updateIssuesBadge();
            }
          } catch (err) {
            if (typeof showAlert === 'function') showAlert(`Помилка: ${err.message}`, 'error');
          }
        });
      });

      tbody.querySelectorAll('.edit-team-modal-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
          const teamId = parseInt(btn.dataset.id, 10);
          try {
            const fullTeam = await Api.getTeamDetail(teamId);
            openTeamEditModal(fullTeam, () => {
              if (typeof showAlert === 'function') showAlert(`Команду #${teamId} оновлено!`, 'success');
              loadTeams();
              loadSummary();
              if (typeof updateIssuesBadge === 'function') updateIssuesBadge();
            });
          } catch (err) {
            if (typeof showAlert === 'function') showAlert(`Помилка відкриття команди: ${err.message}`, 'error');
          }
        });
      });

      pagWrap.innerHTML = '';
      if (res.meta && res.meta.total_pages > 1) {
        const pagEl = renderPagination(res.meta, (newPage) => {
          currentTeamPage = newPage;
          loadTeams();
        });
        if (pagEl) pagWrap.appendChild(pagEl);
      }
    } catch (err) {
      if (isAbortError(err) || signal.aborted) return;
      tbody.innerHTML = `<tr><td colspan="6" class="issue-table-error-cell">Помилка: ${escapeHtml(err.message)}</td></tr>`;
    }
  }

  function openChangeTeamStatusModal(team) {
    const modal = createManagedModal('changeTeamStatusModal', 'dialog admin-edit-modal');
    const defaultStoppedAt = team.stopped_at || team.last_activity_date || '';

    modal.innerHTML = `
      <div class="edit-modal-content team-status-modal-content">
        <div class="edit-modal-header">
          <div class="edit-modal-title-box">
            <h2 class="edit-modal-title"><i class="bi bi-arrow-repeat"></i> Зміна статусу команди</h2>
            <span class="edit-modal-subtitle">ID: <span class="mono-num">#${team.id}</span> • ${escapeAttr(team.name)}</span>
          </div>
          <button type="button" id="closeTeamStatusModalBtn" class="edit-modal-close-btn">&times;</button>
        </div>

        <div class="edit-modal-body team-status-modal-body">
          <p class="team-status-modal-desc">
            Команда визначена автоматично неактивною, оскільки не мала релізів або оновлень понад рік.
            ${team.last_activity_date ? `<br>Остання активність: <strong class="mono-num">${escapeHtml(team.last_activity_date)}</strong> (${escapeHtml(team.activity_reason || '')})` : ''}
          </p>

          <div class="form-group team-status-field">
            <label class="form-label" for="changeTeamStatusSelect">Новий статус команди:</label>
            <select id="changeTeamStatusSelect" class="select-control">
              <option value="Неактивна" selected>Неактивна</option>
              <option value="Розформована">Розформована</option>
              <option value="Припинено">Припинено</option>
            </select>
          </div>

          <div class="form-group team-status-field">
            <label class="form-label" for="changeTeamStoppedAtInput">Дата припинення активності:</label>
            <input type="date" id="changeTeamStoppedAtInput" class="input-control" value="${escapeAttr(defaultStoppedAt)}">
            <div class="team-status-hint">Підставлено дату останньої активності. Можна змінити або очистити.</div>
          </div>

          ${(team.unfinished_releases_count || 0) > 0 ? `
            <div class="team-status-warning-box">
              <label class="team-status-checkbox-label" for="changeTeamDropReleasesCheck">
                <input type="checkbox" id="changeTeamDropReleasesCheck" checked>
                <span>Перевести всі незавершені релізи (<strong class="mono-num">${team.unfinished_releases_count}</strong> шт.) у статус <strong>«Закинуто»</strong></span>
              </label>
            </div>
          ` : ''}
        </div>

        <div class="edit-modal-footer team-status-modal-footer">
          <button type="button" class="btn secondary" id="cancelTeamStatusModalBtn">Скасувати</button>
          <button type="button" class="btn primary" id="saveTeamStatusBtn">
            <span>Зберегти зміни</span>
          </button>
        </div>
      </div>
    `;

    setupModalDismiss(modal, {
      closeButtons: ['#closeTeamStatusModalBtn', '#cancelTeamStatusModalBtn']
    });

    const saveBtn = modal.querySelector('#saveTeamStatusBtn');
    saveBtn.addEventListener('click', async () => {
      const status = modal.querySelector('#changeTeamStatusSelect').value;
      const stoppedAtRaw = modal.querySelector('#changeTeamStoppedAtInput').value.trim();
      const dropUnfinished = !!modal.querySelector('#changeTeamDropReleasesCheck')?.checked;

      saveBtn.disabled = true;
      saveBtn.innerHTML = '<div class="spinner spinner-inline-sm"></div> <span>Збереження...</span>';

      try {
        await Api.adminChangeTeamStatus(team.id, {
          status,
          stopped_at: stoppedAtRaw || null,
          drop_unfinished_releases: dropUnfinished
        });

        modal.close();
        modal.remove();

        if (typeof showAlert === 'function') {
          showAlert(`Статус команди «${team.name}» оновлено на «${status}»!`, 'success');
        }
        loadTeams();
        loadSummary();
        if (typeof updateIssuesBadge === 'function') updateIssuesBadge();
      } catch (err) {
        saveBtn.disabled = false;
        saveBtn.innerHTML = '<span>Зберегти зміни</span>';
        if (typeof showAlert === 'function') showAlert(`Помилка оновлення: ${err.message}`, 'error');
      }
    });

    modal.showModal();
  }

  bindDebouncedSearch('issuesTeamSearch', 'issuesTeamSearchBox', 'issuesTeamSearchClear', (val) => {
    teamSearchQuery = val;
    currentTeamPage = 1;
    loadTeams();
  });

  bindFilterPills('teamIssuePills', 'category', (category) => {
    currentTeamCategory = category;
    currentTeamPage = 1;
    loadTeams();
  });

  const teamHasUnfinishedCheck = document.getElementById('issuesTeamHasUnfinished');
  teamHasUnfinishedCheck.addEventListener('change', () => {
    currentTeamHasUnfinished = teamHasUnfinishedCheck.checked;
    currentTeamPage = 1;
    loadTeams();
  });

  // --- Sub-view 4: Linked Releases Monitoring ---
  async function loadLinkedReleases() {
    const signal = createListSignal();
    const tbody = document.getElementById('issuesLinkedBody');
    const pagWrap = document.getElementById('issuesLinkedPagination');
    if (!tbody || !pagWrap) return;
    tbody.innerHTML = '<tr><td colspan="5" class="issue-table-state-cell"><div class="spinner"></div></td></tr>';

    try {
      const res = await Api.adminGetLinkedReleasesIssues({
        sub_type: currentLinkedSubType,
        search: linkedSearchQuery,
        page: currentLinkedPage,
        limit: 20
      }, { signal });
      if (signal.aborted) return;

      const items = res.items || [];
      if (!items.length) {
        tbody.innerHTML = '<tr><td colspan="5" class="issue-table-state-cell">Пов\'язаних релізів однієї команди не знайдено!</td></tr>';
        pagWrap.innerHTML = '';
        return;
      }

      tbody.innerHTML = items.map(item => {
        const primaryTitle = (item.titles && item.titles.length > 0) ? item.titles[0] : null;
        const sharedTeams = item.shared_teams || [];

        let teamsHtml = '<span class="issue-muted-text">Невідомо</span>';
        if (sharedTeams.length > 0) {
          teamsHtml = sharedTeams.map(t => `
            <a href="#/team/${t.id}" target="_blank" rel="noopener noreferrer" class="issue-team-item">
              ${t.logo ? `<img src="${escapeHtml(t.logo)}" class="issue-team-logo" alt="Logo" onerror="this.remove()">` : '<i class="bi bi-people issue-team-icon-fallback"></i>'}
              <span>${escapeHtml(t.name)}</span>
            </a>
          `).join('');
        }

        let relationBadge = '';
        if (item.relation_type === 'unlinked_same_title') {
          relationBadge = '<span class="badge yellow" title="Релізи однієї команди на одному тайтлі без зв\'язку в базі"><i class="bi bi-exclamation-triangle"></i> Без зв\'язку</span>';
        } else if (item.is_exact_same_teams) {
          relationBadge = '<span class="badge blue" title="Зв\'язок субтитрів та озвучки однієї команди"><i class="bi bi-link-45deg"></i> Озвучення ↔ Суб</span>';
        } else {
          relationBadge = '<span class="badge purple" title="Колаборація: спільна участь у зв\'язаних релізах"><i class="bi bi-intersect"></i> Колаборація</span>';
        }

        return `
          <tr>
            <td>
              <div class="issue-title-cell">
                <img src="${escapeHtml(primaryTitle?.poster || '/images/no-poster.svg')}" class="issue-title-thumb" alt="Poster" onerror="this.onerror=null; this.src='/images/no-poster.svg'">
                <div class="issue-title-info">
                  <a href="#/anime/${primaryTitle?.id || ''}" target="_blank" rel="noopener noreferrer" class="issue-title-link" title="Відкрити тайтл">${escapeHtml(primaryTitle?.title || 'Без тайтлу')}</a>
                  <div class="issue-title-meta">
                    ${primaryTitle?.year ? `<span class="mono-num">${primaryTitle.year}</span>` : ''}
                    ${primaryTitle?.format ? `<span>${escapeHtml(primaryTitle.format)}</span>` : ''}
                  </div>
                </div>
              </div>
            </td>
            <td>
              <div class="issue-teams-cell">
                ${teamsHtml}
              </div>
            </td>
            <td>
              <div class="issue-rel-card dub-card">
                <div class="issue-rel-header">
                  <a href="#/release/${item.dub_id}" target="_blank" rel="noopener noreferrer" class="issue-rel-id mono-num" title="Переглянути реліз">#${item.dub_id}</a>
                  <span class="badge ${item.dub_status === 'Завершено' ? 'green' : 'blue'}">${escapeHtml(item.dub_status || '')}</span>
                  <button type="button" class="btn small icon-only issue-rel-edit-btn view-issue-linked-rel-btn" data-id="${item.dub_id}" title="Переглянути реліз у модальному вікні">
                    <i class="bi bi-eye"></i>
                  </button>
                  <button type="button" class="btn small icon-only issue-rel-edit-btn edit-issue-linked-rel-btn" data-id="${item.dub_id}" title="Редагувати озвучення">
                    <i class="bi bi-pencil"></i>
                  </button>
                </div>
                <div class="issue-rel-title">${escapeHtml(item.dub_title || '')}</div>
                <div class="issue-rel-meta">
                  <span><i class="bi bi-collection-play"></i> <span class="mono-num">${item.dub_episodes || '-'}</span> еп.</span>
                  <span><i class="bi bi-mic"></i> <span class="mono-num">${item.dub_voice_count || 0}</span> даб.</span>
                </div>
              </div>
            </td>
            <td>
              <div class="issue-rel-card sub-card">
                <div class="issue-rel-header">
                  <a href="#/release/${item.sub_id}" target="_blank" rel="noopener noreferrer" class="issue-rel-id mono-num" title="Переглянути реліз">#${item.sub_id}</a>
                  <span class="badge ${item.sub_status === 'Завершено' ? 'green' : 'blue'}">${escapeHtml(item.sub_status || '')}</span>
                  <button type="button" class="btn small icon-only issue-rel-edit-btn view-issue-linked-rel-btn" data-id="${item.sub_id}" title="Переглянути реліз у модальному вікні">
                    <i class="bi bi-eye"></i>
                  </button>
                  <button type="button" class="btn small icon-only issue-rel-edit-btn edit-issue-linked-rel-btn" data-id="${item.sub_id}" title="Редагувати субтитри">
                    <i class="bi bi-pencil"></i>
                  </button>
                </div>
                <div class="issue-rel-title">${escapeHtml(item.sub_title || '')}</div>
                <div class="issue-rel-meta">
                  <span><i class="bi bi-badge-cc"></i> <span class="mono-num">${item.sub_episodes || item.sub_episodes_sub || '-'}</span> еп.</span>
                  <span><i class="bi bi-translate"></i> <span class="mono-num">${item.sub_trans_count || 0}</span> перекл.</span>
                </div>
              </div>
            </td>
            <td>
              ${relationBadge}
            </td>
          </tr>
        `;
      }).join('');

      tbody.querySelectorAll('.view-issue-linked-rel-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const relId = parseInt(btn.dataset.id, 10);
          openQuickViewModal('release', relId, {
            onSaved: () => {
              if (typeof showAlert === 'function') showAlert(`Реліз #${relId} оновлено!`, 'success');
              loadLinkedReleases();
              loadSummary();
              if (typeof updateIssuesBadge === 'function') updateIssuesBadge();
            }
          });
        });
      });

      tbody.querySelectorAll('.edit-issue-linked-rel-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
          const relId = parseInt(btn.dataset.id, 10);
          try {
            const fullRel = await Api.getReleaseDetail(relId);
            openReleaseEditModal(fullRel, () => {
              if (typeof showAlert === 'function') showAlert(`Реліз #${relId} оновлено!`, 'success');
              loadLinkedReleases();
              loadSummary();
              if (typeof updateIssuesBadge === 'function') updateIssuesBadge();
            });
          } catch (err) {
            if (typeof showAlert === 'function') showAlert(`Помилка відкриття релізу: ${err.message}`, 'error');
          }
        });
      });

      pagWrap.innerHTML = '';
      if (res.meta && res.meta.total_pages > 1) {
        const pagEl = renderPagination(res.meta, (newPage) => {
          currentLinkedPage = newPage;
          loadLinkedReleases();
        });
        if (pagEl) pagWrap.appendChild(pagEl);
      }
    } catch (err) {
      if (isAbortError(err) || signal.aborted) return;
      tbody.innerHTML = `<tr><td colspan="5" class="issue-table-error-cell">Помилка: ${escapeHtml(err.message)}</td></tr>`;
    }
  }

  bindDebouncedSearch('issuesLinkedSearch', 'issuesLinkedSearchBox', 'issuesLinkedSearchClear', (val) => {
    linkedSearchQuery = val;
    currentLinkedPage = 1;
    loadLinkedReleases();
  });

  bindFilterPills('linkedIssuePills', 'subtype', (subtype) => {
    currentLinkedSubType = subtype;
    currentLinkedPage = 1;
    loadLinkedReleases();
  });

  setActiveSubView(activeSubView, { syncUrl: true });
}
