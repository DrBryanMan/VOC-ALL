/**
 * Person Detail View
 * Catalog-centric redesign for staff, dubbers, translators and creators with clean surface design.
 */

import { Api } from '../api.js';
import { openPersonEditModal } from '../components/personForm.js';
import { renderReleaseCard, renderReleaseCardList } from '../components/cards/releaseCard.js';
import { renderSkeletonGrid } from '../components/cards/skeletonCard.js';
import { renderPagination } from '../components/pagination.js';
import { createCustomSelect } from '../components/select.js';
import { getWorksWord, initCardImagesReveal } from '../components/cards/cardUtils.js';
import { mountDetailBookmarkControl } from '../components/bookmarkControl.js';
import {
  buildStatusFilterOptions,
  renderStatusProgressCard,
  bindStatusProgressCardListeners,
  updateStatusProgressCard,
} from '../components/statusProgressCard.js';
import { isOfflineMode } from '../helpers/fallbackClient.js';
import { escapeHtml, extractAverageColor } from './detailsUtils.js';

let isPersonSearchActive = false;
let personSearchDebounceTimer = null;
let currentPersonId = null;
let currentPersonData = null;
let currentPersonQuery = {};
let personRoleSelectInstance = null;
let personStatusSelectInstance = null;
let personSortSelectInstance = null;

export function invalidatePersonDetailCache() {
  currentPersonData = null;
}

if (typeof window !== 'undefined') {
  window.addEventListener('voc:release-updated', () => {
    invalidatePersonDetailCache();
  });
  window.addEventListener('voc:release-created', () => {
    invalidatePersonDetailCache();
  });
}

const MAX_VISIBLE_SYNONYMS = 3;

function normalizeSynonyms(rawSynonyms) {
  return Array.from(new Set(
    (Array.isArray(rawSynonyms) ? rawSynonyms : [])
      .map((s) => (s || '').trim())
      .filter(Boolean)
  ));
}

function renderSynonymsRow(synonyms) {
  if (!synonyms.length) return '';

  const hasOverflow = synonyms.length > MAX_VISIBLE_SYNONYMS;
  const chipsHtml = synonyms.map((synonym, index) => {
    const isExtra = index >= MAX_VISIBLE_SYNONYMS;
    const escaped = escapeHtml(synonym);
    return `
      <button
        type="button"
        class="person-synonym-chip${isExtra ? ' is-extra' : ''}"
        data-synonym="${escaped}"
        title="Натисніть, щоб скопіювати псевдонім «${escaped}»"
      >
        <span class="person-synonym-text">${escaped}</span>
        <i class="bi bi-check2 person-synonym-copied-icon" aria-hidden="true"></i>
      </button>
    `;
  }).join('');

  const extraCount = synonyms.length - MAX_VISIBLE_SYNONYMS;
  const moreBtnHtml = hasOverflow
    ? `
      <button
        type="button"
        class="person-synonym-more-btn"
        data-extra-count="${extraCount}"
        aria-expanded="false"
        title="Показати всі псевдоніми"
      >+<span class="mono-num">${extraCount}</span></button>
    `
    : '';

  return `
    <div class="person-synonyms-row" id="personSynonymsRow">
      <span class="person-synonyms-label">
        <i class="bi bi-person-badge" aria-hidden="true"></i>
        <span>Псевдоніми:</span>
      </span>
      <div class="person-synonyms-list">
        ${chipsHtml}
        ${moreBtnHtml}
      </div>
    </div>
  `;
}

function setupSynonymsRow(rowEl) {
  if (!rowEl) return;

  const moreBtn = rowEl.querySelector('.person-synonym-more-btn');
  if (moreBtn) {
    moreBtn.addEventListener('click', () => {
      const isExpanded = rowEl.classList.toggle('is-expanded');
      moreBtn.setAttribute('aria-expanded', String(isExpanded));
      if (isExpanded) {
        moreBtn.textContent = 'Згорнути';
        moreBtn.title = 'Згорнути зайві псевдоніми';
      } else {
        const extraCount = moreBtn.dataset.extraCount || '';
        moreBtn.innerHTML = `+<span class="mono-num">${escapeHtml(extraCount)}</span>`;
        moreBtn.title = 'Показати всі псевдоніми';
      }
    });
  }

  rowEl.addEventListener('click', async (e) => {
    const chip = e.target.closest('.person-synonym-chip');
    if (!chip) return;
    const value = chip.dataset.synonym;
    if (!value || !navigator.clipboard?.writeText) return;

    try {
      await navigator.clipboard.writeText(value);
      chip.classList.add('is-copied');
      clearTimeout(chip._copyTimer);
      chip._copyTimer = setTimeout(() => {
        chip.classList.remove('is-copied');
      }, 1400);
    } catch {
      // Clipboard write may fail in restricted contexts; ignore silently
    }
  });
}

function renderRoleBadges(roles) {
  if (!roles || !roles.length) {
    return '<span class="person-badge tag-role other"><i class="bi bi-person-fill"></i> <span>Учасник</span></span>';
  }

  return roles.map(r => {
    const norm = r.toLowerCase();
    let icon = 'bi-person-fill';
    let roleClass = 'other';

    if (norm.includes('дабер') || norm.includes('озвуч') || norm.includes('голос') || norm.includes('акт')) {
      icon = 'bi-mic-fill';
      roleClass = 'voice';
    } else if (norm.includes('переклад')) {
      icon = 'bi-translate';
      roleClass = 'translate';
    } else if (norm.includes('звук') || norm.includes('саунд')) {
      icon = 'bi-soundwave';
      roleClass = 'sound';
    } else if (norm.includes('тайм') || norm.includes('монтаж')) {
      icon = 'bi-stopwatch';
      roleClass = 'timing';
    } else if (norm.includes('редакт')) {
      icon = 'bi-pencil-square';
      roleClass = 'edit';
    }

    return `
      <span class="person-badge tag-role ${roleClass}" title="Роль: ${escapeHtml(r)}">
        <i class="bi ${icon}"></i>
        <span>${escapeHtml(r)}</span>
      </span>
    `;
  }).join('');
}

function renderSocialLinks(person) {
  const links = [];
  if (person.tg_channel) {
    links.push(`
      <a href="${escapeHtml(person.tg_channel)}" target="_blank" rel="noopener" class="person-social-link tg-channel" title="Telegram-канал">
        <i class="bi bi-telegram"></i>
        <span>TG Канал</span>
      </a>
    `);
  }
  if (person.tg) {
    links.push(`
      <a href="${escapeHtml(person.tg)}" target="_blank" rel="noopener" class="person-social-link telegram" title="Особистий Telegram">
        <i class="bi bi-send"></i>
        <span>Telegram</span>
      </a>
    `);
  }
  if (person.youtube) {
    links.push(`
      <a href="${escapeHtml(person.youtube)}" target="_blank" rel="noopener" class="person-social-link youtube" title="YouTube">
        <i class="bi bi-youtube"></i>
        <span>YouTube</span>
      </a>
    `);
  }
  if (person.tiktok) {
    links.push(`
      <a href="${escapeHtml(person.tiktok)}" target="_blank" rel="noopener" class="person-social-link tiktok" title="TikTok">
        <i class="bi bi-tiktok"></i>
        <span>TikTok</span>
      </a>
    `);
  }
  if (person.instagram) {
    links.push(`
      <a href="${escapeHtml(person.instagram)}" target="_blank" rel="noopener" class="person-social-link instagram" title="Instagram">
        <i class="bi bi-instagram"></i>
        <span>Instagram</span>
      </a>
    `);
  }

  if (!links.length) return '';
  return `<div class="person-social-strip">${links.join('')}</div>`;
}

function renderWorksList(items, viewMode) {
  if (!items || !items.length) {
    return '<div class="empty-state-container">Не знайдено жодного релізу за заданими фільтрами.</div>';
  }
  return items.map((item, idx) => viewMode === 'list' ? renderReleaseCardList(item, idx) : renderReleaseCard(item, idx)).join('');
}

function handlePersonStatusSelect(person, targetStatus) {
  const curStatus = currentPersonQuery.status || '';
  const newStatus = curStatus === targetStatus ? '' : targetStatus;
  updateRoute(person.id, { ...currentPersonQuery, status: newStatus, page: 1 });
}

function buildRoleSelectOptions(person) {
  const totalWorksCount = person.releases_count || 0;
  const voicedCount = person.voiced_count || 0;
  const translatedCount = person.translated_count || 0;
  const otherCount = Math.max(0, totalWorksCount - voicedCount - translatedCount) + (person.other_releases ? person.other_releases.length : 0);

  const roleOptions = [
    { value: 'all', label: totalWorksCount > 0 ? `Всі роботи (${Number(totalWorksCount).toLocaleString('uk-UA')})` : 'Всі роботи' },
  ];
  if (voicedCount > 0) {
    roleOptions.push({ value: 'voice', label: `Озвучення (${Number(voicedCount).toLocaleString('uk-UA')})` });
  }
  if (translatedCount > 0) {
    roleOptions.push({ value: 'translate', label: `Переклад (${Number(translatedCount).toLocaleString('uk-UA')})` });
  }
  if (otherCount > 0) {
    roleOptions.push({ value: 'other', label: `Інша участь (${Number(otherCount).toLocaleString('uk-UA')})` });
  }
  return roleOptions;
}

export async function renderPersonDetailView(params, query = {}, context = {}) {
  currentPersonQuery = { ...query };
  const app = document.getElementById('app');
  const personIdParam = params.id;

  // Determine if fresh page load of a different person or fresh navigation
  const isDifferentPerson = String(currentPersonId) !== String(personIdParam);
  const isFreshNavigation = context && context.isSamePath === false;
  const isAlreadyRendered = !isDifferentPerson && !isFreshNavigation && Boolean(document.getElementById('personReleasesContainer') && document.getElementById('personSearchInput'));

  if (isDifferentPerson || isFreshNavigation) {
    currentPersonData = null;
    app.innerHTML = '<div class="ui-spinner spinner-center"></div>';
  } else if (isAlreadyRendered) {
    const existingReleases = document.getElementById('personReleasesContainer');
    if (existingReleases) {
      existingReleases.innerHTML = renderSkeletonGrid(20);
    }
  }

  try {
    // 1. Parse query parameters for works catalog
    const page = parseInt(query.page || 1, 10);
    const limit = 20;
    const currentRole = query.role || 'all'; // 'all', 'voice', 'translate', 'other'
    const currentTeamId = query.team_id || '';
    const search = query.search || '';
    const status = query.status || '';
    const viewMode = query.view === 'list' ? 'list' : 'grid';

    // Sort field and direction
    const rawSort = query.sort_by || 'updated_desc';
    const [rawField, rawOrder] = rawSort.split('_');
    const validFields = ['updated', 'created', 'title', 'torrents'];
    const sortField = validFields.includes(rawField) ? rawField : 'updated';
    const sortDirection = rawOrder === 'asc' ? 'asc' : 'desc';
    const sort_by = `${sortField}_${sortDirection}`;

    const hasActiveFilters = Boolean(search || status || currentRole !== 'all' || currentTeamId || sort_by !== 'updated_desc');

    const apiRoleParam = currentRole !== 'all' ? currentRole : undefined;
    const releasesPromise = Api.getReleasesList({
      person_id: personIdParam,
      person_role: apiRoleParam,
      team_id: currentTeamId || undefined,
      team_main_only: true,
      page,
      limit,
      search,
      status,
      sort_by,
    });

    let releasesData;
    const isPersonRefetched = !currentPersonData;
    if (!currentPersonData) {
      const [personData, relData] = await Promise.all([
        Api.getPersonDetail(personIdParam),
        releasesPromise,
      ]);
      currentPersonData = personData;
      currentPersonId = currentPersonData.id;
      releasesData = relData;
    } else {
      releasesData = await releasesPromise;
    }
    if (context?.isStale?.()) return;
    const person = currentPersonData;

    // Counts from person profile
    const totalWorksCount = person.releases_count || 0;

    if (isAlreadyRendered) {
      // 1. Update counter
      const countEl = document.getElementById('personReleasesCount');
      if (countEl) {
        countEl.textContent = Number(releasesData.meta.total).toLocaleString('uk-UA');
      }

      // 2. Update works container
      const releasesContainer = document.getElementById('personReleasesContainer');
      if (releasesContainer) {
        releasesContainer.className = viewMode === 'grid' ? 'cards-grid' : 'cards-list';
        releasesContainer.innerHTML = renderWorksList(releasesData.items, viewMode);
        initCardImagesReveal(releasesContainer);
      }

      // 3. Update pagination
      const pagContainer = document.getElementById('personPaginationContainer');
      if (pagContainer) {
        pagContainer.innerHTML = '';
        if (releasesData.meta.total_pages > 1) {
          const pagEl = renderPagination(releasesData.meta, (newPage) => {
            updateRoute(person.id, { ...currentPersonQuery, page: newPage });
            scrollToWorks();
          });
          if (pagEl) pagContainer.appendChild(pagEl);
        }
      }

      // 4. Update search input & clear button
      const searchInput = document.getElementById('personSearchInput');
      const clearSearchBtn = document.getElementById('clearPersonSearchBtn');
      if (searchInput && document.activeElement !== searchInput) {
        searchInput.value = search;
      }
      if (clearSearchBtn) {
        const val = searchInput ? searchInput.value : search;
        clearSearchBtn.style.display = val ? 'flex' : 'none';
      }

      // 5. Update reset filters button
      const resetBtn = document.getElementById('personResetFiltersBtn');
      if (resetBtn) {
        resetBtn.style.display = hasActiveFilters ? 'inline-flex' : 'none';
      }

      // 6. Update team filter pills active state & counts
      const teamCountsMap = {};
      if (isPersonRefetched && person.release_teams) {
        person.release_teams.forEach(t => { teamCountsMap[String(t.id)] = t.count; });
      }
      app.querySelectorAll('.person-team-filter-pill').forEach((pill) => {
        const pillTeamId = pill.dataset.teamId || '';
        const isSelected = String(currentTeamId) === String(pillTeamId);
        pill.classList.toggle('active', isSelected);
        if (isPersonRefetched) {
          const countSpan = pill.querySelector('.team-filter-count');
          if (countSpan) {
            const c = !pillTeamId ? totalWorksCount : (teamCountsMap[String(pillTeamId)] ?? 0);
            countSpan.textContent = Number(c).toLocaleString('uk-UA');
          }
        }
      });

      // 7. Update view mode buttons
      const gridBtn = document.getElementById('personViewGridBtn');
      const listBtn = document.getElementById('personViewListBtn');
      if (gridBtn) gridBtn.classList.toggle('active', viewMode === 'grid');
      if (listBtn) listBtn.classList.toggle('active', viewMode === 'list');

      // 8. Update sort direction button
      const sortDirectionBtn = document.getElementById('personSortDirectionBtn');
      if (sortDirectionBtn) {
        sortDirectionBtn.title = sortDirection === 'asc' ? 'За зростанням (натисніть для зміни)' : 'За спаданням (натисніть для зміни)';
        const icon = sortDirectionBtn.querySelector('i');
        if (icon) icon.className = `bi ${sortDirection === 'asc' ? 'bi-sort-up' : 'bi-sort-down'}`;
      }

      // 9. If person data was refetched (e.g. after release quick-edit), update hero works badge & role options
      if (isPersonRefetched) {
        const heroWorksBadge = document.getElementById('personHeroWorksBadge');
        if (heroWorksBadge) {
          heroWorksBadge.innerHTML = `
            <i class="bi bi-film"></i>
            <span><span class="mono-num">${Number(totalWorksCount).toLocaleString('uk-UA')}</span> ${getWorksWord(totalWorksCount)}</span>
          `;
        }
        const roleContainer = document.getElementById('personRoleFilterContainer');
        if (roleContainer) {
          personRoleSelectInstance = createCustomSelect({
            container: roleContainer,
            id: 'personRoleSelect',
            options: buildRoleSelectOptions(person),
            value: currentRole,
            placeholder: 'Тип робіт',
            onChange: (newRole) => {
              updateRoute(person.id, { ...currentPersonQuery, role: newRole, page: 1 });
            },
          });
        }
      } else if (personRoleSelectInstance) {
        personRoleSelectInstance.setValue(currentRole, false);
      }

      // 10. Re-render status progress card (updates statistics and active status filter)
      updateStatusProgressCard({
        id: 'personStatusProgressCard',
        insertBeforeId: 'personReleasesContainer',
        statusStats: person.status_stats,
        activeStatus: status,
        onSelectStatus: (targetStatus) => handlePersonStatusSelect(person, targetStatus),
      });

      // 11. Sync status and sort custom selects
      if (isPersonRefetched) {
        const statusContainer = document.getElementById('personStatusFilterContainer');
        if (statusContainer) {
          personStatusSelectInstance = createCustomSelect({
            container: statusContainer,
            id: 'personStatusSelect',
            options: buildStatusFilterOptions(person.status_stats),
            value: status,
            onChange: (newStatus) => {
              updateRoute(person.id, { ...currentPersonQuery, status: newStatus, page: 1 });
            },
          });
        }
      } else if (personStatusSelectInstance) {
        personStatusSelectInstance.setValue(status, false);
      }
      if (personSortSelectInstance) personSortSelectInstance.setValue(sortField, false);

      return;
    }

    const coverUrl = person.cover || '';
    const hasTeams = person.teams && person.teams.length > 0;
    const synonyms = normalizeSynonyms(person.synonyms);

    // 4. Render main layout
    app.innerHTML = `
      <div class="details-container person-page">
        <!-- Person Hero Header -->
        <div class="person-hero">
          ${coverUrl ? `
            <div class="person-hero-cover">
              <img src="${escapeHtml(coverUrl)}" alt="${escapeHtml(person.name)}">
            </div>
          ` : ''}
          <div class="person-hero-banner-fallback"></div>

          <div class="person-hero-body">
            <!-- Person Avatar Column -->
            <div class="person-avatar-column">
              <div class="person-avatar-box">
                ${person.avatar 
                  ? `<img class="person-avatar-img" src="${escapeHtml(person.avatar)}" alt="${escapeHtml(person.name)}">`
                  : `<div class="person-avatar-placeholder"><i class="bi bi-person"></i></div>`
                }
              </div>
              ${!isOfflineMode() ? `
                <div class="person-avatar-actions">
                  <button type="button" id="editPersonBtn" class="person-action-btn" title="Редагувати дані та зображення">
                    <i class="bi bi-pencil-square" aria-hidden="true"></i>
                    <span>Редагувати</span>
                  </button>
                </div>
              ` : ''}
              <div class="person-bookmark-slot" id="personBookmarkSlot"></div>
            </div>

            <!-- Person Info & Metadata -->
            <div class="person-hero-info">
              <div class="person-header-group">
                <h1 class="person-title">${escapeHtml(person.name)}</h1>
                ${person.real_name ? `<p class="person-real-name">${escapeHtml(person.real_name)}</p>` : ''}
              </div>

              ${renderSynonymsRow(synonyms)}

              <!-- Metadata Badges Strip -->
              <div class="person-meta-strip">
                ${person.service_status === 'fallen' ? `
                  <span class="person-badge tag-honor-fallen" title="Алея слави — Вічна пошана">
                    <i class="bi bi-fire"></i>
                    <span>Вічна пошана${person.fallen_date ? ` • <span class="mono-num">${escapeHtml(person.fallen_date)}</span>` : ''}</span>
                  </span>
                ` : (person.service_status === 'serving' ? `
                  <span class="person-badge tag-honor-serving" title="Алея слави — Слава Героям України">
                    <i class="bi bi-shield-fill"></i>
                    <span>У лавах ЗСУ</span>
                  </span>
                ` : '')}
                ${person.service_note ? `
                  <span class="person-badge tag-honor-note" title="Примітка щодо служби">
                    <i class="bi bi-journal-text"></i>
                    <span>${escapeHtml(person.service_note)}</span>
                  </span>
                ` : ''}

                ${renderRoleBadges(person.roles)}

                ${person.birth_date ? `
                  <span class="person-badge tag-birthday" title="День народження">
                    <i class="bi bi-cake2"></i>
                    <span>День народження: <span class="mono-num">${escapeHtml(person.birth_date)}</span></span>
                  </span>
                ` : ''}

                <span class="person-badge tag-works" id="personHeroWorksBadge" title="Загальна кількість релізів">
                  <i class="bi bi-film"></i>
                  <span><span class="mono-num">${Number(totalWorksCount).toLocaleString('uk-UA')}</span> ${getWorksWord(totalWorksCount)}</span>
                </span>
              </div>

              <!-- Affiliated Teams in Hero Card -->
              ${hasTeams ? `
                <div class="person-hero-teams">
                  <span class="person-hero-teams-label">
                    <i class="bi bi-people-fill"></i>
                    <span>${person.teams.length > 1 ? 'Команди:' : 'Команда:'}</span>
                  </span>
                  <div class="person-hero-teams-list">
                    ${person.teams.map(t => {
                      const isFormer = t.is_current === false;
                      return `
                        <a href="#/team/${t.id}" class="person-hero-team-chip ${isFormer ? 'is-former' : ''}" title="${isFormer ? 'Колишня команда' : 'Поточна команда'}: ${escapeHtml(t.name)}">
                          <span class="person-hero-team-logo">
                            ${t.logo ? `<img src="${escapeHtml(t.logo)}" alt="${escapeHtml(t.name)}" loading="lazy">` : `<i class="bi bi-people"></i>`}
                          </span>
                          <span class="person-hero-team-name">${escapeHtml(t.name)}</span>
                          ${isFormer ? `<span class="person-hero-team-former-badge">колишня</span>` : ''}
                        </a>
                      `;
                    }).join('')}
                  </div>
                </div>
              ` : ''}

              <!-- Social Links Strip -->
              ${renderSocialLinks(person)}
            </div>
          </div>
        </div>

        <!-- Works Catalog Section -->
        <div class="person-works-section" id="personWorksSection">
          <div class="person-works-heading-wrap">
            <h2 class="person-works-heading">
              <i class="bi bi-collection-play-fill"></i>
              <span>Каталоґ робіт</span>
            </h2>
          </div>

          <!-- Controls Toolbar -->
          <div class="catalog-toolbar">
            <!-- Left Group: Counter + Search -->
            <div class="toolbar-group toolbar-group-search">
              <div class="catalog-count-badge" title="Знайдено релізів">
                <span class="counter-label">ЗНАЙДЕНО</span>
                <span class="counter-num mono-num" id="personReleasesCount">${Number(releasesData.meta.total).toLocaleString('uk-UA')}</span>
              </div>

              <div class="search-field-wrapper">
                <i class="bi bi-search search-field-icon"></i>
                <input type="text" id="personSearchInput" class="search-field-input" placeholder="Пошук серед робіт..." value="${escapeHtml(search)}">
                <button type="button" id="clearPersonSearchBtn" class="search-field-clear" title="Очистити" style="display: ${search ? 'flex' : 'none'};"><i class="bi bi-x-lg"></i></button>
              </div>
            </div>

            <!-- Right Group: Role, Status, Sort, View Toggle, Reset -->
            <div class="toolbar-group toolbar-group-filters">
              <div id="personRoleFilterContainer"></div>
              <div id="personStatusFilterContainer"></div>

              <div class="sort-control-group">
                <div id="personSortSelectContainer"></div>
                <button type="button" id="personSortDirectionBtn" class="sort-direction-btn" title="${sortDirection === 'asc' ? 'За зростанням (натисніть для зміни)' : 'За спаданням (натисніть для зміни)'}">
                  <i class="bi ${sortDirection === 'asc' ? 'bi-sort-up' : 'bi-sort-down'}"></i>
                </button>
              </div>

              <!-- View Mode Toggle -->
              <div class="view-mode-toggle" title="Режим відображення">
                <button type="button" id="personViewGridBtn" class="view-mode-btn ${viewMode === 'grid' ? 'active' : ''}" title="Сітка">
                  <i class="bi bi-grid-fill"></i>
                </button>
                <button type="button" id="personViewListBtn" class="view-mode-btn ${viewMode === 'list' ? 'active' : ''}" title="Список">
                  <i class="bi bi-view-list"></i>
                </button>
              </div>

              <button type="button" id="personResetFiltersBtn" class="reset-filters-btn" title="Скинути всі фільтри" style="display: ${hasActiveFilters ? 'inline-flex' : 'none'};">
                <i class="bi bi-arrow-counterclockwise"></i>
                <span>Скинути</span>
              </button>
            </div>
          </div>

          <!-- Release Teams Filter Bar (Participated Releases Main Teams) -->
          ${person.release_teams && person.release_teams.length > 0 ? `
            <div class="person-teams-filter-wrapper">
              <div class="person-teams-filter-bar" id="personTeamsFilterBar">
                <button type="button" class="person-team-filter-pill ${!currentTeamId ? 'active' : ''}" data-team-id="" title="Показати релізи всіх команд">
                  <span class="team-filter-name">Усі команди</span>
                  <span class="team-filter-count mono-num">${Number(totalWorksCount).toLocaleString('uk-UA')}</span>
                </button>
                ${person.release_teams.map(t => {
                  const isSelected = String(currentTeamId) === String(t.id);
                  return `
                    <button type="button" class="person-team-filter-pill ${isSelected ? 'active' : ''}" data-team-id="${t.id}" title="Фільтрувати за командою ${escapeHtml(t.name)}">
                      <span class="team-filter-logo">
                        ${t.logo ? `<img src="${escapeHtml(t.logo)}" alt="${escapeHtml(t.name)}" loading="lazy">` : `<i class="bi bi-people"></i>`}
                      </span>
                      <span class="team-filter-name">${escapeHtml(t.name)}</span>
                      <span class="team-filter-count mono-num">${Number(t.count).toLocaleString('uk-UA')}</span>
                    </button>
                  `;
                }).join('')}
                <button type="button" class="person-team-filter-toggle" id="personTeamsToggleBtn" aria-label="Показати більше команд">
                  <span class="toggle-text">Показати ще</span>
                  <i class="bi bi-chevron-down toggle-icon"></i>
                </button>
              </div>
            </div>
          ` : ''}

          <!-- Status Progress Breakdown -->
          ${renderStatusProgressCard({
            id: 'personStatusProgressCard',
            statusStats: person.status_stats,
            activeStatus: status,
          })}

          <!-- Works Cards Container -->
          <div id="personReleasesContainer" class="${viewMode === 'grid' ? 'cards-grid' : 'cards-list'}">
            ${renderWorksList(releasesData.items, viewMode)}
          </div>

          <!-- Pagination Container -->
          <div class="pagination-wrap" id="personPaginationContainer"></div>
        </div>
      </div>
    `;

    setupSynonymsRow(document.getElementById('personSynonymsRow'));
    initCardImagesReveal(document.getElementById('personReleasesContainer'));

    // 5. Dynamic gradient extraction from person avatar or cover
    const imageForTint = person.avatar || person.cover;
    if (imageForTint) {
      extractAverageColor(imageForTint).then((rgb) => {
        if (rgb) {
          const { r, g, b } = rgb;
          const r2 = Math.min(255, Math.round(r * 0.75 + 25));
          const g2 = Math.min(255, Math.round(g * 0.75 + 15));
          const b2 = Math.min(255, Math.round(b * 0.85 + 35));

          const gradient = `linear-gradient(135deg, rgba(${r}, ${g}, ${b}, 0.38) 0%, rgba(${r2}, ${g2}, ${b2}, 0.12) 100%)`;
          const fallbackEl = app.querySelector('.person-hero-banner-fallback');
          if (fallbackEl) {
            fallbackEl.style.background = gradient;
          }
          const heroEl = app.querySelector('.person-hero');
          if (heroEl) {
            heroEl.style.borderColor = `rgba(${r}, ${g}, ${b}, 0.35)`;
          }
        }
      });
    }

    // 6. Setup Pagination
    const pagContainer = document.getElementById('personPaginationContainer');
    if (pagContainer) {
      pagContainer.innerHTML = '';
      if (releasesData.meta.total_pages > 1) {
        const pagEl = renderPagination(releasesData.meta, (newPage) => {
          updateRoute(person.id, { ...currentPersonQuery, page: newPage });
          scrollToWorks();
        });
        if (pagEl) pagContainer.appendChild(pagEl);
      }
    }

    // 7. Interactive Controls Setup

    // Edit Person Action
    const editPersonBtn = document.getElementById('editPersonBtn');
    if (editPersonBtn) {
      editPersonBtn.addEventListener('click', () => {
        openPersonEditModal(currentPersonData || person, () => {
          currentPersonData = null;
          renderPersonDetailView(params, currentPersonQuery, { isSamePath: false });
        });
      });
    }

    mountDetailBookmarkControl(document.getElementById('personBookmarkSlot'), {
      type: 'person',
      id: person.id,
      title: person.name,
      subtitle: (person.roles || []).join(', ') || person.real_name || '',
      poster: person.avatar || '',
    }, 'person-action-btn');

    // Role Filter Select
    const roleContainer = document.getElementById('personRoleFilterContainer');
    if (roleContainer) {
      personRoleSelectInstance = createCustomSelect({
        container: roleContainer,
        id: 'personRoleSelect',
        options: buildRoleSelectOptions(person),
        value: currentRole,
        placeholder: 'Тип робіт',
        onChange: (newRole) => {
          updateRoute(person.id, { ...currentPersonQuery, role: newRole, page: 1 });
        },
      });
    }

    // Teams Filter Bar (participated releases teams)
    const teamFilterBar = document.getElementById('personTeamsFilterBar');
    if (teamFilterBar) {
      teamFilterBar.addEventListener('click', (e) => {
        const btn = e.target.closest('.person-team-filter-pill');
        if (!btn) return;
        const clickedTeamId = btn.dataset.teamId;
        const curTeamId = currentPersonQuery.team_id || '';
        const newTeamId = (clickedTeamId === curTeamId) ? '' : clickedTeamId;
        updateRoute(person.id, { ...currentPersonQuery, team_id: newTeamId, page: 1 });
      });

      setupDesktopTeamPillsOverflow(teamFilterBar);
    }


    // Search Input with Debounce
    const searchInput = document.getElementById('personSearchInput');
    const clearSearchBtn = document.getElementById('clearPersonSearchBtn');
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
          updateRoute(person.id, { ...currentPersonQuery, search: val.trim(), page: 1 });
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
        updateRoute(person.id, { ...currentPersonQuery, search: '', page: 1 });
        if (searchInput) searchInput.focus();
      });
    }

    // Status Filter Select
    const statusContainer = document.getElementById('personStatusFilterContainer');
    if (statusContainer) {
      const statusOptions = buildStatusFilterOptions(person.status_stats);

      personStatusSelectInstance = createCustomSelect({
        container: statusContainer,
        id: 'personStatusSelect',
        options: statusOptions,
        value: status,
        onChange: (newStatus) => {
          updateRoute(person.id, { ...currentPersonQuery, status: newStatus, page: 1 });
        },
      });
    }

    // Sort Select
    const sortContainer = document.getElementById('personSortSelectContainer');
    if (sortContainer) {
      const sortOptions = [
        { value: 'updated', label: 'За оновленням' },
        { value: 'created', label: 'За датою' },
        { value: 'title', label: 'За назвою' },
        { value: 'torrents', label: 'За торентами' },
      ];

      personSortSelectInstance = createCustomSelect({
        container: sortContainer,
        id: 'personSortSelect',
        options: sortOptions,
        value: sortField,
        onChange: (newField) => {
          const rawSortNow = currentPersonQuery.sort_by || 'updated_desc';
          const [, curDir] = rawSortNow.split('_');
          const targetDir = curDir === 'asc' ? 'asc' : 'desc';
          const newSortBy = `${newField}_${targetDir}`;
          updateRoute(person.id, { ...currentPersonQuery, sort_by: newSortBy, page: 1 });
        },
      });
    }

    // Sort Direction Button
    const sortDirectionBtn = document.getElementById('personSortDirectionBtn');
    if (sortDirectionBtn) {
      sortDirectionBtn.addEventListener('click', () => {
        const rawSortNow = currentPersonQuery.sort_by || 'updated_desc';
        const [curField, curDir] = rawSortNow.split('_');
        const nextDirection = curDir === 'asc' ? 'desc' : 'asc';
        const newSortBy = `${curField}_${nextDirection}`;
        updateRoute(person.id, { ...currentPersonQuery, sort_by: newSortBy, page: 1 });
      });
    }

    // View Mode Toggle (Grid vs List)
    const gridBtn = document.getElementById('personViewGridBtn');
    const listBtn = document.getElementById('personViewListBtn');
    if (gridBtn && listBtn) {
      gridBtn.addEventListener('click', () => {
        if ((currentPersonQuery.view || 'grid') !== 'grid') {
          updateRoute(person.id, { ...currentPersonQuery, view: 'grid' });
        }
      });
      listBtn.addEventListener('click', () => {
        if (currentPersonQuery.view !== 'list') {
          updateRoute(person.id, { ...currentPersonQuery, view: 'list' });
        }
      });
    }

    // Reset Filters Button
    const resetBtn = document.getElementById('personResetFiltersBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        isPersonSearchActive = false;
        updateRoute(person.id, { view: currentPersonQuery.view || viewMode });
      });
    }

    // Status Progress Card Click Navigation
    bindStatusProgressCardListeners('personStatusProgressCard', (targetStatus) => {
      handlePersonStatusSelect(person, targetStatus);
    });

  } catch (err) {
    if (context?.isStale?.() || err?.name === 'AbortError') return;
    app.innerHTML = `<div class="empty-state-container">Помилка: ${escapeHtml(err.message)}</div>`;
  }
}

function updateRoute(personId, newParams) {
  const q = new URLSearchParams();
  Object.entries(newParams).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      q.set(k, String(v).trim());
    }
  });
  window.location.hash = `#/person/${personId}${q.toString() ? '?' + q.toString() : ''}`;
}

function scrollToWorks() {
  const el = document.querySelector('.person-works-heading') || document.getElementById('personWorksSection');
  if (el) {
    const nav = document.querySelector('nav');
    const navHeight = nav ? nav.offsetHeight : 0;
    const y = el.getBoundingClientRect().top + window.pageYOffset - navHeight - 16;
    window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
  }
}

/**
 * Dynamically calculates how many team pills fit on a single desktop line,
 * reserving space for the toggle button ("Показати ще N" / "Згорнути").
 * On mobile/tablet (<= 768px), horizontal touch scroll is used instead.
 */
function setupDesktopTeamPillsOverflow(barEl) {
  if (!barEl) return;

  const toggleBtn = barEl.querySelector('#personTeamsToggleBtn');
  const pills = Array.from(barEl.querySelectorAll('.person-team-filter-pill'));
  if (!toggleBtn || pills.length <= 1) return;

  let isExpanded = false;

  const scrollToActivePillIfMobile = () => {
    if (window.innerWidth <= 768 && barEl.scrollWidth > barEl.clientWidth) {
      const activePill = barEl.querySelector('.person-team-filter-pill.active');
      if (activePill && activePill.dataset.teamId) {
        const targetLeft = activePill.offsetLeft - (barEl.clientWidth - activePill.offsetWidth) / 2;
        barEl.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
      }
    }
  };

  const calculateFit = () => {
    // On mobile screens (<= 768px), CSS handles horizontal scrollbar; reset any desktop hiding
    if (window.innerWidth <= 768) {
      pills.forEach((p) => p.classList.remove('is-overflow-hidden'));
      toggleBtn.classList.remove('is-visible', 'expanded');
      scrollToActivePillIfMobile();
      return;
    }

    if (isExpanded) {
      pills.forEach((p) => p.classList.remove('is-overflow-hidden'));
      toggleBtn.classList.add('is-visible', 'expanded');
      const toggleText = toggleBtn.querySelector('.toggle-text');
      if (toggleText) toggleText.textContent = 'Згорнути';
      return;
    }

    // Reset visibility to measure natural widths
    pills.forEach((p) => p.classList.remove('is-overflow-hidden'));
    toggleBtn.classList.remove('is-visible', 'expanded');

    const containerWidth = barEl.clientWidth;
    if (containerWidth <= 0) return;

    const gap = parseFloat(window.getComputedStyle(barEl).gap) || 8;

    // Temporarily show toggle button to measure its natural width
    toggleBtn.classList.add('is-visible');
    const toggleText = toggleBtn.querySelector('.toggle-text');
    if (toggleText) toggleText.textContent = `Показати ще ${pills.length}`;
    const toggleWidth = toggleBtn.offsetWidth || 130;
    toggleBtn.classList.remove('is-visible');

    const pillWidths = pills.map((p) => p.offsetWidth);
    const totalPillsWidth = pillWidths.reduce((sum, w, i) => sum + w + (i > 0 ? gap : 0), 0);

    // If all pills fit into the single line, no toggle button needed
    if (totalPillsWidth <= containerWidth) {
      pills.forEach((p) => p.classList.remove('is-overflow-hidden'));
      toggleBtn.classList.remove('is-visible', 'expanded');
      return;
    }

    // Find how many pills fit together with the toggle button
    let accumulatedWidth = 0;
    let fitCount = 0;

    for (let i = 0; i < pillWidths.length; i++) {
      const w = pillWidths[i];
      const spaceNeeded = accumulatedWidth + (i > 0 ? gap : 0) + w + gap + toggleWidth;
      if (spaceNeeded <= containerWidth) {
        accumulatedWidth += (i > 0 ? gap : 0) + w;
        fitCount = i + 1;
      } else {
        break;
      }
    }

    // Always keep at least 1 pill visible ("Усі команди")
    fitCount = Math.max(1, fitCount);

    const hiddenCount = pills.length - fitCount;
    if (hiddenCount > 0) {
      // Check if the currently active pill is beyond the cut
      const activeIndex = pills.findIndex((p) => p.classList.contains('active'));
      if (activeIndex >= fitCount) {
        // Auto-expand so active filter is visible
        isExpanded = true;
        pills.forEach((p) => p.classList.remove('is-overflow-hidden'));
        toggleBtn.classList.add('is-visible', 'expanded');
        if (toggleText) toggleText.textContent = 'Згорнути';
        return;
      }

      pills.forEach((p, idx) => {
        if (idx >= fitCount) {
          p.classList.add('is-overflow-hidden');
        } else {
          p.classList.remove('is-overflow-hidden');
        }
      });

      if (toggleText) {
        toggleText.textContent = `Показати ще ${hiddenCount}`;
      }
      toggleBtn.classList.add('is-visible');
      toggleBtn.classList.remove('expanded');
    } else {
      pills.forEach((p) => p.classList.remove('is-overflow-hidden'));
      toggleBtn.classList.remove('is-visible', 'expanded');
    }
  };

  toggleBtn.addEventListener('click', () => {
    isExpanded = !isExpanded;
    calculateFit();
  });

  // Calculate after layout paint
  requestAnimationFrame(calculateFit);

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      calculateFit();
    });
    ro.observe(barEl);
  }
}
