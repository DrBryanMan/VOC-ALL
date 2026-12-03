/**
 * Team Detail View
 * Catalog-centric redesign inspired by CPRcatalog with clean surface design.
 */

import { Api } from '../api.js';
import { openTeamEditModal } from '../components/teamForm.js';
import { renderReleaseCard, renderReleaseCardList } from '../components/cards/releaseCard.js';
import { renderSkeletonGrid } from '../components/cards/skeletonCard.js';
import { renderPagination } from '../components/pagination.js';
import { createCustomSelect } from '../components/select.js';
import { getWorksWord, getTitlesWord, getCollaborationsWord, initCardImagesReveal } from '../components/cards/cardUtils.js';
import { mountDetailBookmarkControl } from '../components/bookmarkControl.js';
import { isOfflineMode } from '../helpers/fallbackClient.js';
import { escapeHtml, extractAverageColor, formatDroppedDate } from './detailsUtils.js';

let isTeamSearchActive = false;
let teamSearchDebounceTimer = null;
let currentTeamId = null;
let currentTeamData = null;
let showAllMembers = false;
let showAllFormerMembers = false;
let showAllCollaborators = false;
let currentTeamQuery = {};
let teamStatusSelectInstance = null;
let teamSortSelectInstance = null;

const MEMBERS_INITIAL_LIMIT = 10;
const COLLABORATORS_INITIAL_LIMIT = 10;

export function invalidateTeamDetailCache() {
  currentTeamData = null;
}

if (typeof window !== 'undefined') {
  window.addEventListener('voc:release-updated', () => {
    invalidateTeamDetailCache();
  });
  window.addEventListener('voc:release-created', () => {
    invalidateTeamDetailCache();
  });
}

function formatTeamDate(val) {
  if (!val) return '';
  const s = String(val).trim();
  if (/^\d{4}$/.test(s)) {
    return `<span class="mono-num">${s}</span>`;
  }
  return formatDroppedDate(s);
}

function renderFormerNamesTimeline(formerNames) {
  if (!formerNames || !formerNames.length) return '';
  const sorted = [...formerNames].sort((a, b) => {
    const da = a.renamed_at || '9999';
    const db = b.renamed_at || '9999';
    return da.localeCompare(db);
  });
  const chips = sorted.map(fn => {
    const dateStr = formatTeamDate(fn.renamed_at);
    return `
      <button type="button" class="team-former-name-chip" data-era="${escapeHtml(fn.name)}" title="Переглянути релізи періоду «${escapeHtml(fn.name)}» (до ${escapeHtml(fn.renamed_at || '')})">
        ${fn.logo 
          ? `<img src="${escapeHtml(fn.logo)}" class="former-name-chip-logo" alt="${escapeHtml(fn.name)}" loading="lazy">` 
          : `<i class="bi bi-clock-history"></i>`
        }
        <span class="former-name-text">${escapeHtml(fn.name)}</span>
        ${dateStr ? `<span class="former-name-date">до ${dateStr}</span>` : ''}
      </button>
    `;
  }).join('');
  return `<div class="team-former-names-timeline">${chips}</div>`;
}

function getRelationTypeLabel(type, isParent) {
  const mapParent = {
    'spin_off': 'Відокремилась від',
    'split': 'Утворилась після розколу',
    'successor': 'Правонаступниця команди',
    'merge': 'Об\'єдналась із',
  };
  const mapChild = {
    'spin_off': 'Відгалужена команда',
    'split': 'Команда після розколу',
    'successor': 'Правонаступниця',
    'merge': 'Об\'єднана команда',
  };
  if (isParent) {
    return mapParent[type] || 'Походить від';
  }
  return mapChild[type] || 'Споріднена команда';
}

function renderRelationItem(rel, isParent) {
  const label = getRelationTypeLabel(rel.relation_type, isParent);
  const icon = isParent ? 'bi-arrow-90deg-up' : 'bi-diagram-3-fill';
  const dateStr = rel.relation_date ? formatTeamDate(rel.relation_date) : '';
  return `
    <div class="team-relation-item">
      <a href="#/team/${rel.related_team_id}" class="team-relation-chip ${isParent ? 'is-parent' : 'is-child'}" title="${escapeHtml(rel.related_team_name)}">
        <div class="team-relation-avatar">
          ${rel.related_team_logo 
            ? `<img src="${escapeHtml(rel.related_team_logo)}" alt="${escapeHtml(rel.related_team_name)}" loading="lazy">`
            : `<i class="bi bi-people"></i>`
          }
        </div>
        <div class="team-relation-info">
          <div class="team-relation-header">
            <span class="team-relation-role-badge">
              <i class="bi ${icon}"></i>
              <span>${label}</span>
            </span>
            ${dateStr ? `<span class="team-relation-date-badge"><i class="bi bi-calendar3"></i> ${dateStr}</span>` : ''}
          </div>
          <span class="team-relation-name">${escapeHtml(rel.related_team_name)}</span>
          ${rel.description ? `<p class="team-relation-desc">${escapeHtml(rel.description)}</p>` : ''}
        </div>
      </a>
    </div>
  `;
}

function renderTeamRelations(parents, children) {
  const pList = parents || [];
  const cList = children || [];
  if (!pList.length && !cList.length) return '';

  return `
    <div class="team-hero-relations" id="teamHeroRelations">
      ${pList.map(r => renderRelationItem(r, true)).join('')}
      ${cList.map(r => renderRelationItem(r, false)).join('')}
    </div>
  `;
}

const STATUS_CONFIG = {
  'Завершено': { key: 'completed', label: 'Завершено', order: 1 },
  'В процесі': { key: 'in-progress', label: 'В процесі', order: 2 },
  'Анонс': { key: 'announced', label: 'Анонс', order: 3 },
  'Відкладено': { key: 'on-hold', label: 'Відкладено', order: 4 },
  'Закинуто': { key: 'dropped', label: 'Закинуто', order: 5 },
  'На перевірку': { key: 'review', label: 'На перевірку', order: 6 },
  'Субтитровано': { key: 'subs', label: 'Субтитровано', order: 7 },
  'Втрачено': { key: 'lost', label: 'Втрачено', order: 8 },
};

function getStatusKey(status) {
  const cfg = STATUS_CONFIG[status];
  return cfg ? cfg.key : 'default';
}

function renderStatusProgressCardInner(team, activeStatus) {
  const stats = team.status_stats || {};
  const entries = Object.entries(stats).filter(([_, count]) => count > 0);
  if (!entries.length) return '';

  const total = entries.reduce((acc, [_, count]) => acc + count, 0);
  if (total === 0) return '';

  entries.sort(([aStatus, aCount], [bStatus, bCount]) => {
    const aOrder = STATUS_CONFIG[aStatus]?.order ?? 99;
    const bOrder = STATUS_CONFIG[bStatus]?.order ?? 99;
    if (aOrder !== bOrder) return aOrder - bOrder;
    return bCount - aCount;
  });

  const segmentsHtml = entries.map(([st, count]) => {
    const key = getStatusKey(st);
    const pct = (count / total) * 100;
    const pctText = pct >= 1 ? `${Math.round(pct)}%` : `${pct.toFixed(1)}%`;
    const isActive = activeStatus === st;
    return `
      <div 
        class="team-status-bar-seg team-status-seg--${key} ${isActive ? 'is-active' : ''}" 
        data-status="${escapeHtml(st)}"
        style="flex: ${count}; min-width: 4px;"
        title="${escapeHtml(st)}: ${Number(count).toLocaleString('uk-UA')} (${pctText})"
        role="button"
        tabindex="0"
        aria-label="${escapeHtml(st)}: ${count} (${pctText})"
      ></div>
    `;
  }).join('');

  const legendHtml = entries.map(([st, count]) => {
    const key = getStatusKey(st);
    const pct = (count / total) * 100;
    const pctText = pct >= 1 ? `${Math.round(pct)}%` : `${pct.toFixed(1)}%`;
    const isActive = activeStatus === st;
    return `
      <div 
        class="team-status-legend-item ${isActive ? 'is-active' : ''}" 
        data-status="${escapeHtml(st)}"
        role="button"
        tabindex="0"
        title="Фільтрувати за статусом: ${escapeHtml(st)}"
      >
        <span class="team-status-dot team-status-dot--${key}"></span>
        <span class="team-status-name">${escapeHtml(st)}</span>
        <span class="team-status-count mono-num">${Number(count).toLocaleString('uk-UA')}</span>
        <span class="team-status-pct mono-num">(${pctText})</span>
      </div>
    `;
  }).join('');

  return `
    <div class="team-status-bar" role="progressbar" aria-label="Розподіл релізів за статусами">
      ${segmentsHtml}
    </div>
    <div class="team-status-legend">
      ${legendHtml}
    </div>
  `;
}

function renderStatusProgressCard(team, activeStatus) {
  const inner = renderStatusProgressCardInner(team, activeStatus);
  if (!inner) return '';
  return `
    <div class="team-status-progress-card" id="teamStatusProgressCard">
      ${inner}
    </div>
  `;
}

function bindStatusProgressCardListeners(team) {
  const progressCard = document.getElementById('teamStatusProgressCard');
  if (!progressCard) return;
  progressCard.querySelectorAll('[data-status]').forEach((el) => {
    const handleStatusClick = () => {
      const targetStatus = el.dataset.status;
      const curStatus = currentTeamQuery.status || '';
      const newStatus = curStatus === targetStatus ? '' : targetStatus;
      updateRoute(team.id, { ...currentTeamQuery, status: newStatus, page: 1 });
    };

    el.addEventListener('click', handleStatusClick);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleStatusClick();
      }
    });
  });
}

function updateStatusProgressCard(team, activeStatus) {
  const inner = renderStatusProgressCardInner(team, activeStatus);
  const progressCard = document.getElementById('teamStatusProgressCard');
  if (progressCard) {
    if (inner) {
      progressCard.innerHTML = inner;
      bindStatusProgressCardListeners(team);
    } else if (typeof progressCard.remove === 'function') {
      progressCard.remove();
    }
  } else if (inner) {
    const releasesContainer = document.getElementById('teamReleasesContainer');
    if (releasesContainer && typeof releasesContainer.insertAdjacentHTML === 'function') {
      releasesContainer.insertAdjacentHTML('beforebegin', `<div class="team-status-progress-card" id="teamStatusProgressCard">${inner}</div>`);
      bindStatusProgressCardListeners(team);
    }
  }
}

function getTeamStatusClass(status) {
  const norm = (status || '').toLowerCase().trim();
  if (norm === 'активна') return 'status-active';
  if (norm.includes('неактив') || norm.includes('розпал') || norm.includes('закрит')) return 'status-inactive';
  if (norm.includes('призупин') || norm.includes('відклад')) return 'status-paused';
  return 'status-active';
}

function renderSocialLinks(team) {
  const links = [];
  if (team.anitube) {
    links.push(`<a href="${escapeHtml(team.anitube)}" target="_blank" rel="noopener" class="team-social-link anitube" title="AniTube"><i class="bi bi-box-arrow-up-right"></i> <span>AniTube</span></a>`);
  }
  if (team.tg) {
    links.push(`<a href="${escapeHtml(team.tg)}" target="_blank" rel="noopener" class="team-social-link telegram" title="Telegram"><i class="bi bi-telegram"></i> <span>Telegram</span></a>`);
  }
  if (team.site) {
    links.push(`<a href="${escapeHtml(team.site)}" target="_blank" rel="noopener" class="team-social-link site" title="Офіційний сайт"><i class="bi bi-globe"></i> <span>Сайт</span></a>`);
  }
  if (team.youtube) {
    links.push(`<a href="${escapeHtml(team.youtube)}" target="_blank" rel="noopener" class="team-social-link youtube" title="YouTube"><i class="bi bi-youtube"></i> <span>YouTube</span></a>`);
  }
  if (team.tiktok) {
    links.push(`<a href="${escapeHtml(team.tiktok)}" target="_blank" rel="noopener" class="team-social-link tiktok" title="TikTok"><i class="bi bi-tiktok"></i> <span>TikTok</span></a>`);
  }
  if (team.insta) {
    links.push(`<a href="${escapeHtml(team.insta)}" target="_blank" rel="noopener" class="team-social-link instagram" title="Instagram"><i class="bi bi-instagram"></i> <span>Instagram</span></a>`);
  }
  if (!links.length) return '';
  return `<div class="team-social-strip">${links.join('')}</div>`;
}

function getTeamRosterGroups(team) {
  const allMembers = Array.isArray(team?.members) ? team.members : [];
  const activeMembers = allMembers.filter((m) => m.is_current !== false);
  const formerMembers = allMembers.filter((m) => m.is_current === false);
  const collaborators = Array.isArray(team?.collaborators) ? team.collaborators : [];

  return {
    activeMembers,
    formerMembers,
    collaborators,
  };
}

function buildRosterPersonHref(personId, worksCount, teamId) {
  if (teamId != null && Number(worksCount || 0) > 0) {
    return `#/person/${personId}?team_id=${encodeURIComponent(teamId)}`;
  }
  return `#/person/${personId}`;
}

function formatExternalTeamSubtitle(person, fallbackLabel) {
  const personNameNorm = (person.name || '').trim().toLowerCase();
  const externalTeams = (person.current_teams || []).filter(
    (t) => t && t.trim().toLowerCase() !== personNameNorm
  );
  const originTeam = externalTeams[0] || '';
  const rolesText = person.roles?.length ? person.roles.slice(0, 2).join(', ') : '';

  const subtitleParts = [];
  if (originTeam) {
    subtitleParts.push(`<span class="team-collaborator-origin">${escapeHtml(originTeam)}</span>`);
  }
  if (rolesText) {
    subtitleParts.push(escapeHtml(rolesText));
  }
  return {
    subtitleHtml: subtitleParts.length
      ? subtitleParts.join(' <span class="team-collaborator-sep" aria-hidden="true">·</span> ')
      : fallbackLabel,
    externalTeams,
  };
}

function renderMembersGrid(members, showAll, teamId) {
  if (!members || !members.length) return '';
  const displayMembers = showAll ? members : members.slice(0, MEMBERS_INITIAL_LIMIT);
  return displayMembers.map((m) => {
    const worksCount = Number(m.works_count || 0);
    const href = buildRosterPersonHref(m.id, worksCount, teamId);
    return `
      <a href="${href}" class="team-member-chip" title="Учасник команди: ${escapeHtml(m.name)}">
        <div class="team-member-avatar">
          ${m.avatar ? `<img src="${escapeHtml(m.avatar)}" alt="${escapeHtml(m.name)}" loading="lazy">` : `<i class="bi bi-person" aria-hidden="true"></i>`}
        </div>
        <div class="team-member-info">
          <span class="team-member-name">${escapeHtml(m.name)}</span>
          <div class="team-member-meta">
            <span class="team-member-roles">${m.roles?.length ? escapeHtml(m.roles.slice(0, 2).join(', ')) : 'Учасник'}</span>
            <span class="team-member-works-count" title="Кількість робіт у команді">
              <i class="bi bi-film" aria-hidden="true"></i>
              <span class="mono-num">${worksCount.toLocaleString('uk-UA')}</span> ${getWorksWord(worksCount)}
            </span>
          </div>
        </div>
      </a>
    `;
  }).join('');
}

function renderFormerMembersGrid(formerMembers, showAll, teamId) {
  if (!formerMembers || !formerMembers.length) return '';
  const displayMembers = showAll ? formerMembers : formerMembers.slice(0, MEMBERS_INITIAL_LIMIT);
  return displayMembers.map((m) => {
    const worksCount = Number(m.works_count || 0);
    const countWord = getWorksWord(worksCount);
    const { subtitleHtml, externalTeams } = formatExternalTeamSubtitle(m, 'Колишній учасник');
    const tooltipTeam = externalTeams.length ? ` (зараз: ${externalTeams.join(', ')})` : '';
    const tooltip = `Колишній учасник команди${tooltipTeam}: ${m.name} — ${worksCount} ${countWord}`;
    const href = buildRosterPersonHref(m.id, worksCount, teamId);

    return `
      <a href="${href}" class="team-member-chip is-former" title="${escapeHtml(tooltip)}">
        <div class="team-member-avatar">
          ${m.avatar ? `<img src="${escapeHtml(m.avatar)}" alt="${escapeHtml(m.name)}" loading="lazy">` : `<i class="bi bi-person" aria-hidden="true"></i>`}
        </div>
        <div class="team-member-info">
          <span class="team-member-name">${escapeHtml(m.name)}</span>
          <div class="team-member-meta">
            <span class="team-member-roles">${subtitleHtml}</span>
            <span class="team-member-works-count" title="Кількість робіт у команді">
              <i class="bi bi-film" aria-hidden="true"></i>
              <span class="mono-num">${worksCount.toLocaleString('uk-UA')}</span> ${countWord}
            </span>
          </div>
        </div>
      </a>
    `;
  }).join('');
}

function renderCollaboratorsGrid(collaborators, showAll, teamId) {
  if (!collaborators || !collaborators.length) return '';
  const displayCollaborators = showAll ? collaborators : collaborators.slice(0, COLLABORATORS_INITIAL_LIMIT);
  return displayCollaborators.map((c) => {
    const count = Number(c.works_count || 0);
    const countWord = getCollaborationsWord(count);
    const { subtitleHtml, externalTeams } = formatExternalTeamSubtitle(c, 'Співпраця');
    const tooltipTeam = externalTeams.length ? ` (${externalTeams.join(', ')})` : '';
    const tooltip = `Співпрацює з командою${tooltipTeam}: ${c.name} — ${count} ${countWord}`;
    const href = buildRosterPersonHref(c.id, count, teamId);

    return `
      <a href="${href}" class="team-member-chip is-collaborator" title="${escapeHtml(tooltip)}">
        <div class="team-member-avatar">
          ${c.avatar ? `<img src="${escapeHtml(c.avatar)}" alt="${escapeHtml(c.name)}" loading="lazy">` : `<i class="bi bi-person" aria-hidden="true"></i>`}
        </div>
        <div class="team-member-info">
          <span class="team-member-name">${escapeHtml(c.name)}</span>
          <div class="team-member-meta">
            <span class="team-member-roles">${subtitleHtml}</span>
            <span class="team-member-works-count team-collaborator-count" title="Кількість співпраць з командою">
              <i class="bi bi-arrow-left-right" aria-hidden="true"></i>
              <span class="mono-num">${count.toLocaleString('uk-UA')}</span> ${countWord}
            </span>
          </div>
        </div>
      </a>
    `;
  }).join('');
}

function renderRosterToggleButton({ id, controlsId, expanded, total, sectionLabel }) {
  const formattedTotal = Number(total).toLocaleString('uk-UA');
  const labelHtml = expanded
    ? 'Згорнути'
    : `Показати всіх (<span class="mono-num">${formattedTotal}</span>)`;
  const ariaLabel = expanded
    ? `Згорнути — ${sectionLabel}`
    : `Показати всіх (${formattedTotal}) — ${sectionLabel}`;

  return `
    <div class="team-members-toggle-wrap">
      <button
        type="button"
        class="team-members-toggle-btn"
        id="${id}"
        aria-expanded="${expanded ? 'true' : 'false'}"
        aria-controls="${controlsId}"
        aria-label="${escapeHtml(ariaLabel)}"
      >
        <span>${labelHtml}</span>
        <i class="bi ${expanded ? 'bi-chevron-up' : 'bi-chevron-down'}" aria-hidden="true"></i>
      </button>
    </div>
  `;
}

function renderTeamRosterSectionsInner(team) {
  const { activeMembers, formerMembers, collaborators } = getTeamRosterGroups(team);
  const hasActive = activeMembers.length > 0;
  const hasFormer = formerMembers.length > 0;
  const hasRoster = hasActive || hasFormer;
  const hasCollaborators = collaborators.length > 0;
  if (!hasRoster && !hasCollaborators) return '';

  const rosterCardHtml = hasRoster ? `
    <section class="team-members-card" id="teamMembersCard">
      <div class="team-members-header">
        <h3 class="team-members-title">
          <i class="bi bi-people-fill" aria-hidden="true"></i>
          <span>${hasActive && !hasFormer
            ? `Склад команди (<span class="mono-num">${activeMembers.length.toLocaleString('uk-UA')}</span>)`
            : 'Склад команди'}</span>
        </h3>
      </div>

      ${hasActive ? `
        <div class="team-roster-group">
          ${hasFormer ? `
            <h4 class="team-roster-subtitle">
              <i class="bi bi-person-check-fill" aria-hidden="true"></i>
              <span>Актуальний склад (<span class="mono-num">${activeMembers.length.toLocaleString('uk-UA')}</span>)</span>
            </h4>
          ` : ''}
          <div class="team-members-grid" id="teamMembersGrid">
            ${renderMembersGrid(activeMembers, showAllMembers, team.id)}
          </div>
          ${activeMembers.length > MEMBERS_INITIAL_LIMIT ? renderRosterToggleButton({
            id: 'toggleMembersBtn',
            controlsId: 'teamMembersGrid',
            expanded: showAllMembers,
            total: activeMembers.length,
            sectionLabel: hasFormer ? 'актуальний склад' : 'склад команди',
          }) : ''}
        </div>
      ` : ''}

      ${hasFormer ? `
        <div class="team-roster-group ${hasActive ? 'team-former-members-section' : ''}">
          <h4 class="team-roster-subtitle is-former">
            <i class="bi bi-clock-history" aria-hidden="true"></i>
            <span>Колишні учасники (<span class="mono-num">${formerMembers.length.toLocaleString('uk-UA')}</span>)</span>
          </h4>
          <div class="team-members-grid" id="teamFormerMembersGrid">
            ${renderFormerMembersGrid(formerMembers, showAllFormerMembers, team.id)}
          </div>
          ${formerMembers.length > MEMBERS_INITIAL_LIMIT ? renderRosterToggleButton({
            id: 'toggleFormerMembersBtn',
            controlsId: 'teamFormerMembersGrid',
            expanded: showAllFormerMembers,
            total: formerMembers.length,
            sectionLabel: 'колишні учасники',
          }) : ''}
        </div>
      ` : ''}
    </section>
  ` : '';

  const collaboratorsCardHtml = hasCollaborators ? `
    <section class="team-members-card" id="teamCollaboratorsCard">
      <div class="team-members-header">
        <h3 class="team-members-title">
          <i class="bi bi-person-plus-fill" aria-hidden="true"></i>
          <span>Співпрацюють з командою (<span class="mono-num">${collaborators.length.toLocaleString('uk-UA')}</span>)</span>
        </h3>
      </div>
      <div class="team-members-grid" id="teamCollaboratorsGrid">
        ${renderCollaboratorsGrid(collaborators, showAllCollaborators, team.id)}
      </div>
      ${collaborators.length > COLLABORATORS_INITIAL_LIMIT ? renderRosterToggleButton({
        id: 'toggleCollaboratorsBtn',
        controlsId: 'teamCollaboratorsGrid',
        expanded: showAllCollaborators,
        total: collaborators.length,
        sectionLabel: 'співпрацюють з командою',
      }) : ''}
    </section>
  ` : '';

  return `${rosterCardHtml}${collaboratorsCardHtml}`;
}

function renderTeamRosterCard(team) {
  const inner = renderTeamRosterSectionsInner(team);
  if (!inner) return '';
  return `<div class="team-roster-sections" id="teamRosterSections">${inner}</div>`;
}

function bindRosterToggle({ btnId, gridId, items, getExpanded, setExpanded, renderFn, sectionLabel, teamId }) {
  const btn = document.getElementById(btnId);
  const grid = document.getElementById(gridId);
  if (!btn || !grid || !items.length) return;

  btn.addEventListener('click', () => {
    const nextExpanded = !getExpanded();
    setExpanded(nextExpanded);
    grid.innerHTML = renderFn(items, nextExpanded, teamId);
    const formattedTotal = Number(items.length).toLocaleString('uk-UA');
    btn.setAttribute('aria-expanded', String(nextExpanded));
    btn.setAttribute(
      'aria-label',
      nextExpanded ? `Згорнути — ${sectionLabel}` : `Показати всіх (${formattedTotal}) — ${sectionLabel}`
    );
    btn.innerHTML = `
      <span>${nextExpanded ? 'Згорнути' : `Показати всіх (<span class="mono-num">${formattedTotal}</span>)`}</span>
      <i class="bi ${nextExpanded ? 'bi-chevron-up' : 'bi-chevron-down'}" aria-hidden="true"></i>
    `;
  });
}

function bindTeamRosterListeners(team) {
  const { activeMembers, formerMembers, collaborators } = getTeamRosterGroups(team);
  const hasFormer = formerMembers.length > 0;

  bindRosterToggle({
    btnId: 'toggleMembersBtn',
    gridId: 'teamMembersGrid',
    items: activeMembers,
    getExpanded: () => showAllMembers,
    setExpanded: (v) => { showAllMembers = v; },
    renderFn: renderMembersGrid,
    sectionLabel: hasFormer ? 'актуальний склад' : 'склад команди',
    teamId: team.id,
  });

  bindRosterToggle({
    btnId: 'toggleFormerMembersBtn',
    gridId: 'teamFormerMembersGrid',
    items: formerMembers,
    getExpanded: () => showAllFormerMembers,
    setExpanded: (v) => { showAllFormerMembers = v; },
    renderFn: renderFormerMembersGrid,
    sectionLabel: 'колишні учасники',
    teamId: team.id,
  });

  bindRosterToggle({
    btnId: 'toggleCollaboratorsBtn',
    gridId: 'teamCollaboratorsGrid',
    items: collaborators,
    getExpanded: () => showAllCollaborators,
    setExpanded: (v) => { showAllCollaborators = v; },
    renderFn: renderCollaboratorsGrid,
    sectionLabel: 'співпрацюють з командою',
    teamId: team.id,
  });
}

function updateTeamRosterCard(team) {
  const inner = renderTeamRosterSectionsInner(team);
  const existingWrap = document.getElementById('teamRosterSections');
  if (existingWrap) {
    if (inner) {
      existingWrap.innerHTML = inner;
      bindTeamRosterListeners(team);
    } else if (typeof existingWrap.remove === 'function') {
      existingWrap.remove();
    }
  } else if (inner) {
    const worksSection = document.getElementById('teamWorksSection');
    if (worksSection && typeof worksSection.insertAdjacentHTML === 'function') {
      worksSection.insertAdjacentHTML('beforebegin', `<div class="team-roster-sections" id="teamRosterSections">${inner}</div>`);
      bindTeamRosterListeners(team);
    }
  }
}

function renderWorksList(items, viewMode) {
  if (!items || !items.length) {
    return '<div class="empty-state-container">Не знайдено жодного релізу за заданими фільтрами.</div>';
  }
  return items.map((item, idx) => viewMode === 'list' ? renderReleaseCardList(item, idx) : renderReleaseCard(item, idx)).join('');
}

export async function renderTeamDetailView(params, query = {}, context = {}) {
  currentTeamQuery = { ...query };
  const app = document.getElementById('app');
  const teamIdParam = params.id;

  // Determine if this is a fresh page load of a different team or navigation from another route
  const isDifferentTeam = String(currentTeamId) !== String(teamIdParam);
  const isFreshNavigation = context && context.isSamePath === false;
  const isAlreadyRendered = !isDifferentTeam && !isFreshNavigation && Boolean(document.getElementById('teamReleasesContainer') && document.getElementById('teamSearchInput'));

  if (isDifferentTeam || isFreshNavigation) {
    showAllMembers = false;
    showAllFormerMembers = false;
    showAllCollaborators = false;
    currentTeamData = null;
    app.innerHTML = '<div class="ui-spinner spinner-center"></div>';
  } else if (isAlreadyRendered) {
    const existingReleases = document.getElementById('teamReleasesContainer');
    if (existingReleases) {
      existingReleases.innerHTML = renderSkeletonGrid(20);
    }
  }

  try {
    // 1. Parse query parameters for works catalog
    const page = parseInt(query.page || 1, 10);
    const limit = 20;
    const search = query.search || '';
    const status = query.status || '';
    const sub_filter = query.sub_filter || '';
    const teamEra = query.era || 'all';
    let savedViewMode = 'grid';
    try {
      savedViewMode = localStorage.getItem('team_works_view_mode') || 'grid';
    } catch {}
    const viewMode = query.view ? (query.view === 'list' ? 'list' : 'grid') : (savedViewMode === 'list' ? 'list' : 'grid');
    currentTeamQuery.view = viewMode;

    // Sort field and direction
    const rawSort = query.sort_by || 'created_desc';
    const [rawField, rawOrder] = rawSort.split('_');
    const validFields = ['created', 'updated', 'title', 'torrents'];
    const sortField = validFields.includes(rawField) ? rawField : 'created';
    const sortDirection = rawOrder === 'asc' ? 'asc' : 'desc';
    const sort_by = `${sortField}_${sortDirection}`;

    const hasActiveFilters = Boolean(search || status || sub_filter || (teamEra && teamEra !== 'all') || sort_by !== 'created_desc');

    // 2. Fetch team details and releases in parallel if team details are not cached
    const releasesPromise = Api.getReleasesList({
      team_id: teamIdParam,
      page,
      limit,
      search,
      status,
      sub_filter: sub_filter || undefined,
      sort_by,
      team_era: teamEra !== 'all' ? teamEra : undefined,
    });

    let releasesData;
    const isTeamRefetched = !currentTeamData;
    if (!currentTeamData) {
      const [teamData, relData] = await Promise.all([
        Api.getTeamDetail(teamIdParam),
        releasesPromise,
      ]);
      currentTeamData = teamData;
      currentTeamId = currentTeamData.id;
      releasesData = relData;
    } else {
      releasesData = await releasesPromise;
    }
    if (context?.isStale?.()) return;
    const team = currentTeamData;

    if (isAlreadyRendered) {
      // 1. Update counter
      const countEl = document.getElementById('teamReleasesCount');
      if (countEl) {
        countEl.textContent = Number(releasesData.meta.total).toLocaleString('uk-UA');
      }

      // 2. Update works container
      const releasesContainer = document.getElementById('teamReleasesContainer');
      if (releasesContainer) {
        releasesContainer.className = viewMode === 'grid' ? 'cards-grid' : 'cards-list';
        releasesContainer.innerHTML = renderWorksList(releasesData.items, viewMode);
        initCardImagesReveal(releasesContainer);
      }

      // 3. Update pagination
      const pagContainer = document.getElementById('teamPaginationContainer');
      if (pagContainer) {
        pagContainer.innerHTML = '';
        if (releasesData.meta.total_pages > 1) {
          const pagEl = renderPagination(releasesData.meta, (newPage) => {
            updateRoute(team.id, { ...currentTeamQuery, page: newPage });
            scrollToWorks();
          });
          if (pagEl) pagContainer.appendChild(pagEl);
        }
      }

      // 4. Update search input & clear button
      const searchInput = document.getElementById('teamSearchInput');
      const clearSearchBtn = document.getElementById('clearTeamSearchBtn');
      if (searchInput && document.activeElement !== searchInput) {
        searchInput.value = search;
      }
      if (clearSearchBtn) {
        const val = searchInput ? searchInput.value : search;
        clearSearchBtn.style.display = val ? 'flex' : 'none';
      }

      // 5. Update reset filters button
      const resetBtn = document.getElementById('teamResetFiltersBtn');
      if (resetBtn) {
        resetBtn.style.display = hasActiveFilters ? 'inline-flex' : 'none';
      }

      // 6. Update era tabs (active state + counts if team data was refetched)
      let eraCounts = null;
      if (isTeamRefetched && team.former_names && team.former_names.length) {
        eraCounts = { all: releasesData.meta.total || 0, [team.name]: 0 };
        team.former_names.forEach(fn => { eraCounts[fn.name] = 0; });
        if (team.releases && team.releases.length) {
          eraCounts.all = team.releases.length;
          team.releases.forEach(r => {
            const n = r.release_team_name || team.name;
            eraCounts[n] = (eraCounts[n] || 0) + 1;
          });
        }
      }
      app.querySelectorAll('.team-era-tab').forEach((tab) => {
        const tabEra = tab.dataset.era;
        const isActive = (tabEra === 'all' && (!teamEra || teamEra === 'all')) || tabEra === teamEra;
        tab.classList.toggle('is-active', isActive);
        tab.setAttribute('aria-selected', String(isActive));
        if (eraCounts && eraCounts[tabEra] !== undefined) {
          const countSpan = tab.querySelector('.era-tab-count');
          if (countSpan) {
            countSpan.textContent = Number(eraCounts[tabEra]).toLocaleString('uk-UA');
          }
        }
      });

      // 7. Update sub-filter segmented buttons
      app.querySelectorAll('.toolbar-group-filters .segmented-control [data-sub]').forEach((btn) => {
        const targetSub = btn.getAttribute('data-sub') || '';
        const isActive = targetSub === (sub_filter || '');
        btn.classList.toggle('active', isActive);
        btn.setAttribute('aria-pressed', String(isActive));
      });

      // 8. Update view mode buttons
      const gridBtn = document.getElementById('teamViewGridBtn');
      const listBtn = document.getElementById('teamViewListBtn');
      if (gridBtn) gridBtn.classList.toggle('active', viewMode === 'grid');
      if (listBtn) listBtn.classList.toggle('active', viewMode === 'list');

      // 9. Update sort direction button
      const sortDirectionBtn = document.getElementById('teamSortDirectionBtn');
      if (sortDirectionBtn) {
        sortDirectionBtn.title = sortDirection === 'asc' ? 'За зростанням (натисніть для зміни)' : 'За спаданням (натисніть для зміни)';
        const icon = sortDirectionBtn.querySelector('i');
        if (icon) icon.className = `bi ${sortDirection === 'asc' ? 'bi-sort-up' : 'bi-sort-down'}`;
      }

      // 10. Re-render status progress card (updates statistics and active status filter)
      updateStatusProgressCard(team, status);

      // 11. Sync custom selects
      if (teamStatusSelectInstance) teamStatusSelectInstance.setValue(status, false);
      if (teamSortSelectInstance) teamSortSelectInstance.setValue(sortField, false);

      // 12. If team data was refetched (e.g. after release quick-edit), update hero works badge & members grid
      if (isTeamRefetched) {
        const heroWorksBadge = document.getElementById('teamHeroWorksBadge');
        if (heroWorksBadge) {
          const totalRel = team.releases_count || releasesData.meta.total || 0;
          const uniqueTit = team.unique_titles_count || 0;
          heroWorksBadge.innerHTML = `
            <i class="bi bi-film"></i>
            <span>
              <span class="mono-num">${Number(totalRel).toLocaleString('uk-UA')}</span> ${getWorksWord(totalRel)}${uniqueTit > 0 ? ` (<span class="mono-num">${Number(uniqueTit).toLocaleString('uk-UA')}</span> ${getTitlesWord(uniqueTit)})` : ''}
            </span>
          `;
        }
        updateTeamRosterCard(team);
      }

      return;
    }

    const statusBadgeClass = getTeamStatusClass(team.status);
    const coverUrl = team.cover || '';
    const totalReleasesCount = team.releases_count || releasesData.meta.total || 0;
    const uniqueTitlesCount = team.unique_titles_count || 0;

    // Era filter tabs (if team has former names)
    let eraTabsHtml = '';
    if (team.former_names && team.former_names.length) {
      const counts = { all: releasesData.meta.total || 0 };
      if (team.releases && team.releases.length) {
        counts.all = team.releases.length;
        counts[team.name] = 0;
        team.former_names.forEach(fn => {
          counts[fn.name] = 0;
        });
        team.releases.forEach(r => {
          const n = r.release_team_name || team.name;
          counts[n] = (counts[n] || 0) + 1;
        });
      }

      const tabs = [
        { id: 'all', label: 'Всі періоди', count: counts.all },
        { id: team.name, label: `Як «${team.name}»`, count: counts[team.name] },
        ...team.former_names.map(fn => ({
          id: fn.name,
          label: `Як «${fn.name}»`,
          count: counts[fn.name]
        }))
      ];

      eraTabsHtml = `
        <div class="team-era-tabs-container" role="tablist" aria-label="Фільтр за періодами назв команди">
          <div class="team-era-tabs">
            ${tabs.map(tab => {
              const isActive = teamEra === tab.id;
              return `
                <button type="button" 
                  role="tab" 
                  class="team-era-tab ${isActive ? 'is-active' : ''}" 
                  data-era="${escapeHtml(tab.id)}"
                  aria-selected="${isActive ? 'true' : 'false'}"
                  title="Показати релізи: ${escapeHtml(tab.label)}"
                >
                  <span>${escapeHtml(tab.label)}</span>
                  ${tab.count !== undefined ? `<span class="era-tab-count mono-num">${Number(tab.count).toLocaleString('uk-UA')}</span>` : ''}
                </button>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }

    // 4. Render main layout
    app.innerHTML = `
      <div class="details-container team-page">
        <!-- Team Hero Header -->
        <div class="team-hero">
          ${coverUrl ? `
            <div class="team-hero-cover">
              <img src="${escapeHtml(coverUrl)}" alt="${escapeHtml(team.name)}">
            </div>
          ` : ''}
          <div class="team-hero-banner-fallback"></div>

          <div class="team-hero-body">
            <!-- Team Logo Column -->
            <div class="team-logo-column">
              <div class="team-logo-box">
                ${team.logo 
                  ? `<img class="team-logo-img" src="${escapeHtml(team.logo)}" alt="${escapeHtml(team.name)}">`
                  : `<div class="team-logo-placeholder"><i class="bi bi-people-fill"></i></div>`
                }
              </div>
              ${!isOfflineMode() ? `
                <div class="team-logo-actions">
                  <button type="button" id="editTeamBtn" class="team-action-btn" title="Редагувати дані та логотип команди">
                    <i class="bi bi-pencil-square" aria-hidden="true"></i>
                    <span>Редагувати</span>
                  </button>
                </div>
              ` : ''}
              <div class="team-bookmark-slot" id="teamBookmarkSlot"></div>
            </div>

            <!-- Team Info & Badges -->
            <div class="team-hero-info">
              <div class="team-header-group">
                <h1 class="team-title">${escapeHtml(team.name)}</h1>
                ${team.altname?.length ? `<h3 class="team-altname">${escapeHtml(team.altname.join(' / '))}</h3>` : ''}
                ${team.former_names?.length ? renderFormerNamesTimeline(team.former_names) : ''}
              </div>

              <!-- Metadata Badges Strip -->
              <div class="team-meta-strip">
                <span class="team-badge ${statusBadgeClass}" title="Статус команди">
                  <i class="bi bi-activity"></i>
                  <span>${escapeHtml(team.status || 'Активна')}</span>
                </span>

                ${team.type_team?.map(t => `
                  <span class="team-badge tag-type" title="Тип команди">
                    <i class="bi bi-collection-play"></i>
                    <span>${escapeHtml(t)}</span>
                  </span>
                `).join('') || ''}

                ${team.type_activity?.map(a => `
                  <span class="team-badge tag-activity" title="Тип діяльності">
                    <i class="bi bi-briefcase"></i>
                    <span>${escapeHtml(a)}</span>
                  </span>
                `).join('') || ''}

                ${team.founded ? `
                  <span class="team-badge tag-neutral" title="Дата заснування команди">
                    <i class="bi bi-calendar3"></i>
                    <span>Засновано: ${formatTeamDate(team.founded)}</span>
                  </span>
                ` : (team.first_work_date ? `
                  <span class="team-badge tag-neutral" title="Дата першої роботи команди">
                    <i class="bi bi-calendar-check"></i>
                    <span>Перша робота: ${formatTeamDate(team.first_work_date)}</span>
                  </span>
                ` : '')}

                ${team.stopped_at ? `
                  <span class="team-badge tag-neutral" title="Дата припинення або зупинки діяльності команди">
                    <i class="bi bi-calendar-x"></i>
                    <span>Припинено: ${formatTeamDate(team.stopped_at)}</span>
                  </span>
                ` : ''}

                <span class="team-badge tag-neutral" id="teamHeroWorksBadge" title="Загальна кількість робіт та унікальних тайтлів команди">
                  <i class="bi bi-film"></i>
                  <span>
                    <span class="mono-num">${Number(totalReleasesCount).toLocaleString('uk-UA')}</span> ${getWorksWord(totalReleasesCount)}${uniqueTitlesCount > 0 ? ` (<span class="mono-num">${Number(uniqueTitlesCount).toLocaleString('uk-UA')}</span> ${getTitlesWord(uniqueTitlesCount)})` : ''}
                  </span>
                </span>
              </div>

              <!-- Social Links Strip -->
              ${renderSocialLinks(team)}

              <!-- Team Relations in Hero -->
              ${renderTeamRelations(team.parent_relations, team.child_relations)}
            </div>
          </div>
        </div>

        <!-- Team Members & Collaborators Section (Склад команди) -->
        ${renderTeamRosterCard(team)}

        <!-- Team Works Catalog Section -->
        <div class="team-works-section" id="teamWorksSection">
          <div class="team-works-heading-wrap">
            <h2 class="team-works-heading">
              <i class="bi bi-collection-play-fill"></i>
              <span>Каталоґ робіт</span>
            </h2>

            <!-- View Mode Toggle -->
            <div class="view-mode-toggle" title="Режим відображення">
              <button type="button" id="teamViewGridBtn" class="view-mode-btn ${viewMode === 'grid' ? 'active' : ''}" title="Сітка" aria-label="Сітка">
                <i class="bi bi-grid-fill"></i>
              </button>
              <button type="button" id="teamViewListBtn" class="view-mode-btn ${viewMode === 'list' ? 'active' : ''}" title="Список" aria-label="Список">
                <i class="bi bi-view-list"></i>
              </button>
            </div>
          </div>

          ${eraTabsHtml}

          <!-- Controls Toolbar -->
          <div class="catalog-toolbar">
            <div class="toolbar-group toolbar-group-search">
              <div class="catalog-count-badge" title="Знайдено робіт">
                <span class="counter-label">ЗНАЙДЕНО</span>
                <span class="counter-num mono-num" id="teamReleasesCount">${Number(releasesData.meta.total).toLocaleString('uk-UA')}</span>
              </div>

              <div class="search-field-wrapper">
                <i class="bi bi-search search-field-icon"></i>
                <input type="text" id="teamSearchInput" class="search-field-input" placeholder="Пошук серед робіт..." value="${escapeHtml(search)}">
                <button type="button" id="clearTeamSearchBtn" class="search-field-clear" title="Очистити" style="display: ${search ? 'flex' : 'none'};"><i class="bi bi-x-lg"></i></button>
              </div>
            </div>

            <div class="toolbar-group toolbar-group-filters">
              <div id="teamStatusFilterContainer"></div>

              <div class="sort-control-group">
                <div id="teamSortSelectContainer"></div>
                <button type="button" id="teamSortDirectionBtn" class="sort-direction-btn" title="${sortDirection === 'asc' ? 'За зростанням (натисніть для зміни)' : 'За спаданням (натисніть для зміни)'}" aria-label="Напрямок сортування">
                  <i class="bi ${sortDirection === 'asc' ? 'bi-sort-up' : 'bi-sort-down'}"></i>
                </button>
              </div>

              <div class="segmented-control" role="group" aria-label="Фільтр за субтитрами">
                <button type="button" class="segmented-btn ${!sub_filter ? 'active' : ''}" data-sub="" title="Усі роботи" aria-label="Усі роботи" aria-pressed="${!sub_filter}">
                  <span>Всі</span>
                </button>
                <button type="button" class="segmented-btn icon-only ${sub_filter === 'has_subs' ? 'active' : ''}" data-sub="has_subs" title="Роботи з наявністю субтитрів" aria-label="Роботи з субтитрами" aria-pressed="${sub_filter === 'has_subs'}">
                  <i class="bi bi-badge-cc" aria-hidden="true"></i>
                </button>
                <button type="button" class="segmented-btn icon-only ${sub_filter === 'only_subs' ? 'active' : ''}" data-sub="only_subs" title="Роботи лише з субтитрами (без озвучення)" aria-label="Роботи лише з субтитрами" aria-pressed="${sub_filter === 'only_subs'}">
                  <i class="bi bi-chat-left-text" aria-hidden="true"></i>
                </button>
              </div>

              <button type="button" id="teamResetFiltersBtn" class="reset-filters-btn icon-only" title="Скинути всі фільтри" aria-label="Скинути всі фільтри" style="display: ${hasActiveFilters ? 'inline-flex' : 'none'};">
                <i class="bi bi-arrow-counterclockwise"></i>
              </button>
            </div>
          </div>

          <!-- Status Progress Breakdown -->
          ${renderStatusProgressCard(team, status)}

          <!-- Works Cards Container -->
          <div id="teamReleasesContainer" class="${viewMode === 'grid' ? 'cards-grid' : 'cards-list'}">
            ${renderWorksList(releasesData.items, viewMode)}
          </div>

          <!-- Pagination Container -->
          <div class="pagination-wrap" id="teamPaginationContainer"></div>
        </div>
      </div>
    `;

    initCardImagesReveal(document.getElementById('teamReleasesContainer'));

    // 5. Dynamic gradient extraction from team logo
    if (team.logo) {
      extractAverageColor(team.logo).then((rgb) => {
        if (rgb) {
          const { r, g, b } = rgb;
          const r2 = Math.min(255, Math.round(r * 0.75 + 25));
          const g2 = Math.min(255, Math.round(g * 0.75 + 15));
          const b2 = Math.min(255, Math.round(b * 0.85 + 35));

          const gradient = `linear-gradient(135deg, rgba(${r}, ${g}, ${b}, 0.38) 0%, rgba(${r2}, ${g2}, ${b2}, 0.12) 100%)`;
          const fallbackEl = app.querySelector('.team-hero-banner-fallback');
          if (fallbackEl) {
            fallbackEl.style.background = gradient;
          }
          const heroEl = app.querySelector('.team-hero');
          if (heroEl) {
            heroEl.style.borderColor = `rgba(${r}, ${g}, ${b}, 0.35)`;
          }
        }
      });
    }

    // 6. Setup Pagination
    const pagContainer = document.getElementById('teamPaginationContainer');
    if (pagContainer) {
      pagContainer.innerHTML = '';
      if (releasesData.meta.total_pages > 1) {
        const pagEl = renderPagination(releasesData.meta, (newPage) => {
          updateRoute(team.id, { ...currentTeamQuery, page: newPage });
          scrollToWorks();
        });
        if (pagEl) pagContainer.appendChild(pagEl);
      }
    }

    // 6. Interactive Controls Setup
    const editTeamBtn = document.getElementById('editTeamBtn');
    if (editTeamBtn) {
      editTeamBtn.addEventListener('click', () => {
        openTeamEditModal(currentTeamData || team, () => {
          currentTeamData = null;
          renderTeamDetailView(params, currentTeamQuery, { isSamePath: false });
        });
      });
    }

    mountDetailBookmarkControl(document.getElementById('teamBookmarkSlot'), {
      type: 'team',
      id: team.id,
      title: team.name,
      subtitle: (team.type_team || []).join(', ') || team.status || '',
      poster: team.logo || '',
    }, 'team-action-btn');


    // Search Input with Debounce
    const searchInput = document.getElementById('teamSearchInput');
    const clearSearchBtn = document.getElementById('clearTeamSearchBtn');
    if (searchInput) {
      if (isTeamSearchActive) {
        searchInput.focus();
        const len = searchInput.value.length;
        searchInput.setSelectionRange(len, len);
      }

      searchInput.addEventListener('input', () => {
        isTeamSearchActive = true;
        const val = searchInput.value;
        if (clearSearchBtn) {
          clearSearchBtn.style.display = val ? 'flex' : 'none';
        }
        clearTimeout(teamSearchDebounceTimer);
        teamSearchDebounceTimer = setTimeout(() => {
          updateRoute(team.id, { ...currentTeamQuery, search: val.trim(), page: 1 });
        }, 600);
      });

      const handlePointerDown = (e) => {
        if (!e.target.closest('.search-field-wrapper')) {
          isTeamSearchActive = false;
        }
      };
      document.addEventListener('pointerdown', handlePointerDown, { capture: true, once: true });
    }

    if (clearSearchBtn) {
      clearSearchBtn.addEventListener('click', () => {
        isTeamSearchActive = false;
        if (searchInput) searchInput.value = '';
        clearSearchBtn.style.display = 'none';
        clearTimeout(teamSearchDebounceTimer);
        updateRoute(team.id, { ...currentTeamQuery, search: '', page: 1 });
        if (searchInput) searchInput.focus();
      });
    }

    // Status Filter Select
    const statusContainer = document.getElementById('teamStatusFilterContainer');
    if (statusContainer) {
      const statusOptions = [{ value: '', label: 'Усі статуси' }];
      const knownStatuses = ['Завершено', 'В процесі', 'Анонс', 'Відкладено', 'Закинуто', 'На перевірку', 'Субтитровано', 'Втрачено'];
      const statsKeys = Object.keys(team.status_stats || {});
      const allStatuses = Array.from(new Set([...knownStatuses, ...statsKeys])).filter(s => s && s !== 'Невідомо');
      allStatuses.forEach(s => {
        statusOptions.push({ value: s, label: s });
      });

      teamStatusSelectInstance = createCustomSelect({
        container: statusContainer,
        id: 'teamStatusSelect',
        options: statusOptions,
        value: status,
        onChange: (newStatus) => {
          updateRoute(team.id, { ...currentTeamQuery, status: newStatus, page: 1 });
        },
      });
    }

    // Subtitles Filter Segmented Control Listeners
    const subFilterBtns = app.querySelectorAll('.toolbar-group-filters .segmented-control [data-sub]');
    subFilterBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetSub = btn.getAttribute('data-sub');
        const activeSub = currentTeamQuery.sub_filter || '';
        // Toggle behavior: clicking active filter deactivates it
        if (targetSub && targetSub === activeSub) {
          updateRoute(team.id, { ...currentTeamQuery, sub_filter: '', page: 1 });
        } else {
          updateRoute(team.id, { ...currentTeamQuery, sub_filter: targetSub, page: 1 });
        }
      });
    });

    // Sort Select
    const sortContainer = document.getElementById('teamSortSelectContainer');
    if (sortContainer) {
      const sortOptions = [
        { value: 'created', label: 'За датою додавання' },
        { value: 'updated', label: 'За оновленням' },
        { value: 'title', label: 'За назвою' },
        { value: 'torrents', label: 'За торентами' },
      ];

      teamSortSelectInstance = createCustomSelect({
        container: sortContainer,
        id: 'teamSortSelect',
        options: sortOptions,
        value: sortField,
        onChange: (newField) => {
          const rawSortNow = currentTeamQuery.sort_by || 'created_desc';
          const [, curDir] = rawSortNow.split('_');
          const targetDir = curDir === 'asc' ? 'asc' : 'desc';
          const newSortBy = `${newField}_${targetDir}`;
          updateRoute(team.id, { ...currentTeamQuery, sort_by: newSortBy, page: 1 });
        },
      });
    }

    // Sort Direction Button
    const sortDirectionBtn = document.getElementById('teamSortDirectionBtn');
    if (sortDirectionBtn) {
      sortDirectionBtn.addEventListener('click', () => {
        const rawSortNow = currentTeamQuery.sort_by || 'created_desc';
        const [curField, curDir] = rawSortNow.split('_');
        const nextDirection = curDir === 'asc' ? 'desc' : 'asc';
        const newSortBy = `${curField}_${nextDirection}`;
        updateRoute(team.id, { ...currentTeamQuery, sort_by: newSortBy, page: 1 });
      });
    }

    // View Mode Toggle (Grid vs List)
    const gridBtn = document.getElementById('teamViewGridBtn');
    const listBtn = document.getElementById('teamViewListBtn');
    if (gridBtn && listBtn) {
      gridBtn.addEventListener('click', () => {
        try { localStorage.setItem('team_works_view_mode', 'grid'); } catch {}
        if (currentTeamQuery.view !== 'grid') {
          updateRoute(team.id, { ...currentTeamQuery, view: 'grid' });
        }
      });
      listBtn.addEventListener('click', () => {
        try { localStorage.setItem('team_works_view_mode', 'list'); } catch {}
        if (currentTeamQuery.view !== 'list') {
          updateRoute(team.id, { ...currentTeamQuery, view: 'list' });
        }
      });
    }

    // Reset Filters Button
    const resetBtn = document.getElementById('teamResetFiltersBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        isTeamSearchActive = false;
        updateRoute(team.id, { view: currentTeamQuery.view || viewMode, sort_by: 'created_desc' });
      });
    }

    // Era Tabs Click Listeners
    app.querySelectorAll('.team-era-tab').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        const selectedEra = tabBtn.dataset.era;
        updateRoute(team.id, {
          ...currentTeamQuery,
          era: selectedEra === 'all' ? undefined : selectedEra,
          page: 1,
        });
      });
    });

    // Former Names Hero Chips Click Listeners (switch era & smooth scroll)
    app.querySelectorAll('.team-former-names-timeline .team-former-name-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const era = chip.dataset.era;
        if (era) {
          updateRoute(team.id, {
            ...currentTeamQuery,
            era: era,
            page: 1,
          });
          setTimeout(scrollToWorks, 80);
        }
      });
    });

    // Status Progress Card Click / Keyboard Navigation
    bindStatusProgressCardListeners(team);

    // Members & Collaborators Toggle Buttons
    bindTeamRosterListeners(team);

  } catch (err) {
    if (context?.isStale?.() || err?.name === 'AbortError') return;
    app.innerHTML = `<div class="empty-state-container">Помилка: ${escapeHtml(err.message)}</div>`;
  }
}

function updateRoute(teamId, newParams) {
  const q = new URLSearchParams();
  Object.entries(newParams).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      q.set(k, String(v).trim());
    }
  });
  window.location.hash = `#/team/${teamId}${q.toString() ? '?' + q.toString() : ''}`;
}

function scrollToWorks() {
  const el = document.getElementById('teamWorksSection');
  if (el) {
    const nav = document.querySelector('nav');
    const navHeight = nav ? nav.offsetHeight : 0;
    const y = el.getBoundingClientRect().top + window.pageYOffset - navHeight - 16;
    window.scrollTo({ top: y, behavior: 'smooth' });
  }
}
