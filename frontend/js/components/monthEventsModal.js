/**
 * Month Events Calendar Modal Component
 * Displays all historical events of a selected month:
 * releases premiered/finished, team anniversaries, and people birthdays.
 */

import { Api } from '../api.js';
import { escapeHtml, resolvePosterUrl, resolveReleasePosterUrl, initCardImagesReveal, BLANK_PIXEL } from './cards/cardUtils.js';

const MONTHS_NOMINATIVE = [
  'Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень',
  'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень',
];

let currentMonth = new Date().getMonth() + 1;

function getOrCreateMonthEventsModal() {
  let modal = document.getElementById('monthEventsModal');
  if (modal) return modal;

  modal = document.createElement('dialog');
  modal.id = 'monthEventsModal';
  modal.className = 'ui-dialog month-events-dialog';
  modal.innerHTML = `
    <div class="month-events-modal-header">
      <div class="month-events-header-title">
        <div class="month-events-icon"><i class="bi bi-calendar3-event"></i></div>
        <div>
          <h2 class="month-events-title">Події фандабу за місяць</h2>
          <span class="month-events-subtitle">Прем'єри, фінали, заснування команд та дні народження</span>
        </div>
      </div>
      <div class="month-events-controls">
        <div class="ui-select-wrapper">
          <select id="monthEventsSelect" class="ui-select">
            <option value="1">Січень</option>
            <option value="2">Лютий</option>
            <option value="3">Березень</option>
            <option value="4">Квітень</option>
            <option value="5">Травень</option>
            <option value="6">Червень</option>
            <option value="7">Липень</option>
            <option value="8">Серпень</option>
            <option value="9">Вересень</option>
            <option value="10">Жовтень</option>
            <option value="11">Листопад</option>
            <option value="12">Грудень</option>
          </select>
        </div>
        <button type="button" id="closeMonthEventsModalBtn" class="ui-btn icon-only" title="Закрити (Esc)">
          <i class="bi bi-x-lg"></i>
        </button>
      </div>
    </div>
    <div id="monthEventsModalContent" class="month-events-modal-content">
      <!-- Injected by loadMonthEvents -->
    </div>
  `;

  document.body.appendChild(modal);

  const closeBtn = modal.querySelector('#closeMonthEventsModalBtn');
  if (closeBtn) {
    closeBtn.addEventListener('click', () => modal.close());
  }

  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      modal.close();
      return;
    }
    const link = e.target.closest('a');
    if (link && !link.target && !e.defaultPrevented) {
      modal.close();
    }
  });

  const select = modal.querySelector('#monthEventsSelect');
  if (select) {
    select.addEventListener('change', () => {
      currentMonth = Number(select.value);
      loadMonthEvents(currentMonth);
    });
  }

  return modal;
}

export function initMonthEventsModal() {
  // Modal is lazily initialized on demand via openMonthEventsModal
}

export function openMonthEventsModal(month) {
  const modal = getOrCreateMonthEventsModal();

  if (month) {
    currentMonth = Number(month);
  } else {
    currentMonth = new Date().getMonth() + 1;
  }

  const select = modal.querySelector('#monthEventsSelect');
  if (select) {
    select.value = String(currentMonth);
  }

  modal.showModal();
  loadMonthEvents(currentMonth);
}

async function loadMonthEvents(month) {
  const container = document.getElementById('monthEventsModalContent');
  if (!container) return;

  container.innerHTML = '<div class="ui-spinner spinner-center" style="margin: 40px auto;"></div>';

  try {
    const data = await Api.getMonthEvents(month);
    renderMonthEventsContent(container, data, month);
    initCardImagesReveal(container);
  } catch (err) {
    console.error('Failed to load month events:', err);
    container.innerHTML = `<div class="empty-state-container" style="padding: 24px;">Помилка: ${escapeHtml(err.message)}</div>`;
  }
}

function renderMonthEventsContent(container, data, month) {
  const monthName = MONTHS_NOMINATIVE[month - 1];
  const birthdays = data.birthdays || [];
  const teamsFounded = data.teams_founded || [];
  const releases = data.releases || [];

  const totalEvents = birthdays.length + teamsFounded.length + releases.length;

  if (totalEvents === 0) {
    container.innerHTML = `
      <div class="empty-state-container is-compact">
        <i class="bi bi-calendar-x empty-state-icon-lg"></i>
        <h3>Немає зафіксованих подій</h3>
        <p class="view-desc">Для ${monthName.toLowerCase()} ще немає внесених дат у базі.</p>
      </div>
    `;
    return;
  }

  let html = `<div class="month-events-wrapper">`;

  // 1. Birthdays Section
  if (birthdays.length > 0) {
    html += `
      <div class="month-events-section">
        <div class="month-events-section-title">
          <i class="bi bi-cake2"></i>
          <span>Дні народження учасників (${birthdays.length})</span>
        </div>
        <div class="month-events-grid">
          ${birthdays.map(p => {
            const rolesStr = p.roles?.join(', ') || 'Учасник';
            return `
              <a href="#/person/${p.id}" class="month-event-card" title="${escapeHtml(p.name)}">
                <div class="month-event-avatar">
                  ${p.avatar 
                    ? `<img src="${escapeHtml(p.avatar)}" alt="${escapeHtml(p.name)}" loading="lazy" decoding="async" onerror="this.replaceWith(Object.assign(document.createElement('i'),{className:'bi bi-person'}))">` 
                    : `<i class="bi bi-person"></i>`
                  }
                </div>
                <div class="month-event-info">
                  <span class="month-event-date mono-num">${escapeHtml(p.birth_date)}</span>
                  <h4 class="month-event-name">${escapeHtml(p.name)}</h4>
                  <span class="month-event-sub">${escapeHtml(rolesStr)}</span>
                </div>
              </a>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  // 2. Teams Founded Section
  if (teamsFounded.length > 0) {
    html += `
      <div class="month-events-section">
        <div class="month-events-section-title">
          <i class="bi bi-flag"></i>
          <span>Заснування команд (${teamsFounded.length})</span>
        </div>
        <div class="month-events-grid">
          ${teamsFounded.map(t => {
            const dateStr = t.founded ? new Date(t.founded).toLocaleDateString('uk-UA', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
            return `
              <a href="#/team/${t.id}" class="month-event-card" title="${escapeHtml(t.name)}">
                <div class="month-event-avatar">
                  ${t.logo 
                    ? `<img src="${escapeHtml(t.logo)}" alt="${escapeHtml(t.name)}">` 
                    : `<i class="bi bi-people"></i>`
                  }
                </div>
                <div class="month-event-info">
                  <span class="month-event-date mono-num">${dateStr}</span>
                  <h4 class="month-event-name">${escapeHtml(t.name)}</h4>
                  <span class="month-event-sub">${escapeHtml(t.status || 'Студія')}</span>
                </div>
              </a>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  // 3. Releases Section
  if (releases.length > 0) {
    html += `
      <div class="month-events-section">
        <div class="month-events-section-title">
          <i class="bi bi-film"></i>
          <span>Прем'єри та фінали релізів (${releases.length})</span>
        </div>
        <div class="month-events-releases-list">
          ${releases.map(r => {
            const poster = resolveReleasePosterUrl(r);
            const dateObj = r.event_date ? new Date(r.event_date) : null;
            const dateStr = dateObj ? dateObj.toLocaleDateString('uk-UA', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
            const teams = r.teams?.map(t => escapeHtml(t.name)).join(', ') || 'Без назви';
            let tagClass = 'start';
            let tagText = 'Прем\'єра';
            if (r.event_type === 'end') { tagClass = 'end'; tagText = 'Фінал'; }
            else if (r.event_type === 'instant') { tagClass = 'instant'; tagText = 'Випуск'; }

            return `
              <a href="#/release/${r.id}" class="home-history-item" title="${escapeHtml(r.title)}">
                <div class="home-history-thumb-wrapper">
                  ${poster 
                    ? `<img class="home-history-thumb card-poster" src="${BLANK_PIXEL}" data-src="${escapeHtml(poster)}" alt="${escapeHtml(r.title)}" loading="lazy" decoding="async">` 
                    : `<div class="card-poster-placeholder"><i class="bi bi-film"></i></div>`
                  }
                </div>
                <div class="home-history-content">
                  <div class="home-history-badges">
                    <span class="home-history-tag ${tagClass}">${tagText}</span>
                    <span class="home-history-year mono-num">${dateStr}</span>
                  </div>
                  <h4 class="home-history-title">${escapeHtml(r.title)}</h4>
                  <span class="home-history-team"><i class="bi bi-people"></i> ${teams}</span>
                </div>
              </a>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  html += `</div>`;
  container.innerHTML = html;
}
