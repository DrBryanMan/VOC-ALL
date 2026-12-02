/**
 * Global Search Modal with Categories and Keyboard Navigation
 * Matches the requested UI design from the provided screenshot.
 */

import { Api } from '../api.js';
import { getWorksWord } from './cards/personCard.js';

let debounceTimer = null;
let currentCategory = 'all';
let focusedIndex = -1;

const CATEGORY_MAP = {
  all: { label: 'Усе', icon: 'bi-collection' },
  anime: { label: 'Аніме', icon: 'bi-play-btn' },
  release: { label: 'Релізи', icon: 'bi-disc' },
  team: { label: 'Команди', icon: 'bi-people' },
  people: { label: 'Люди', icon: 'bi-person' },
};

import { escapeHtml } from '../helpers/html.js';

let modalInstance = null;

function getOrCreateSearchModal() {
  if (modalInstance && document.body.contains(modalInstance)) {
    return modalInstance;
  }

  let modal = document.getElementById('searchModal');
  if (modal) {
    modalInstance = modal;
    return modal;
  }

  modal = document.createElement('dialog');
  modal.id = 'searchModal';
  modal.className = 'ui-dialog search-modal-dialog';
  modal.innerHTML = `
    <div class="search-input-wrapper">
      <!-- Category Selector Dropdown -->
      <div class="search-category-dropdown" id="searchCategoryDropdown">
        <button type="button" id="searchCategoryBtn" class="search-category-btn" title="Вибрати категорію пошуку">
          <i class="bi bi-tag" id="currentCategoryIcon"></i>
          <span id="currentCategoryLabel">Усе</span>
          <i class="bi bi-chevron-expand category-chevron"></i>
        </button>

        <div class="search-category-menu" id="searchCategoryMenu">
          <div class="search-cat-option active" data-category="all">
            <i class="bi bi-check-lg cat-check"></i>
            <i class="bi bi-collection"></i>
            <span>Усе</span>
          </div>

          <div class="search-cat-divider"></div>
          <span class="search-cat-header">Контент</span>

          <div class="search-cat-option" data-category="anime">
            <i class="bi bi-check-lg cat-check"></i>
            <i class="bi bi-play-btn"></i>
            <span>Аніме</span>
          </div>

          <div class="search-cat-option" data-category="release">
            <i class="bi bi-check-lg cat-check"></i>
            <i class="bi bi-disc"></i>
            <span>Релізи</span>
          </div>

          <div class="search-cat-option" data-category="team">
            <i class="bi bi-check-lg cat-check"></i>
            <i class="bi bi-people"></i>
            <span>Команди</span>
          </div>

          <div class="search-cat-option" data-category="people">
            <i class="bi bi-check-lg cat-check"></i>
            <i class="bi bi-person"></i>
            <span>Люди</span>
          </div>
        </div>
      </div>

      <!-- Search Input -->
      <input type="text" id="searchModalInput" class="search-modal-input" placeholder="Введіть запит для пошуку..." autocomplete="off">
      
      <!-- Clear button (x) -->
      <button type="button" id="clearSearchInputBtn" class="ui-btn icon-only search-clear-btn" title="Очистити поле">
        <i class="bi bi-x-circle-fill"></i>
      </button>

      <!-- Close dialog button -->
      <button type="button" id="closeSearchBtn" class="ui-btn icon-only search-close-btn" title="Закрити (Esc)">
        <i class="bi bi-x-lg"></i>
      </button>
    </div>

    <!-- Search Results Container -->
    <div id="searchResultsList" class="search-results-list">
      <div class="empty-state-container">Введіть запит для швидкого пошуку...</div>
    </div>
  `;

  document.body.appendChild(modal);
  modalInstance = modal;

  const closeBtn = modal.querySelector('#closeSearchBtn');
  const clearBtn = modal.querySelector('#clearSearchInputBtn');
  const input = modal.querySelector('#searchModalInput');
  const resultsContainer = modal.querySelector('#searchResultsList');

  // Category dropdown elements
  const catDropdown = modal.querySelector('#searchCategoryDropdown');
  const catBtn = modal.querySelector('#searchCategoryBtn');
  const catMenu = modal.querySelector('#searchCategoryMenu');
  const catIcon = modal.querySelector('#currentCategoryIcon');
  const catLabel = modal.querySelector('#currentCategoryLabel');

  function closeModal() {
    modal.close();
    catDropdown?.classList.remove('is-open');
  }

  if (closeBtn) closeBtn.addEventListener('click', closeModal);

  // Close on backdrop click
  modal.addEventListener('click', (e) => {
    if (e.target !== modal) return;

    const rect = modal.getBoundingClientRect();
    const isInDialog = (
      rect.top <= e.clientY &&
      e.clientY <= rect.top + rect.height &&
      rect.left <= e.clientX &&
      e.clientX <= rect.left + rect.width
    );
    if (!isInDialog) closeModal();
  });

  // Category Selector Toggle
  if (catBtn && catMenu) {
    catBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      catDropdown.classList.toggle('is-open');
    });

    document.addEventListener('click', (e) => {
      if (!catDropdown.contains(e.target)) {
        catDropdown.classList.remove('is-open');
      }
    });

    catMenu.querySelectorAll('.search-cat-option:not(.disabled)').forEach((opt) => {
      opt.addEventListener('click', (e) => {
        e.stopPropagation();
        const cat = opt.getAttribute('data-category');
        if (cat) {
          currentCategory = cat;
          catMenu.querySelectorAll('.search-cat-option').forEach(o => o.classList.remove('active'));
          opt.classList.add('active');

          const info = CATEGORY_MAP[cat] || CATEGORY_MAP.all;
          catIcon.className = `bi ${info.icon}`;
          catLabel.textContent = info.label;

          catDropdown.classList.remove('is-open');
          input.focus();
          triggerSearch();
        }
      });
    });
  }

  // Clear Input Button
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      input.value = '';
      clearBtn.classList.remove('is-active');
      resultsContainer.innerHTML = '<div class="empty-state-container">Введіть запит для швидкого пошуку...</div>';
      input.focus();
    });
  }

  // Trigger search function
  function triggerSearch() {
    clearTimeout(debounceTimer);
    const query = input.value.trim();

    if (clearBtn) {
      clearBtn.classList.toggle('is-active', Boolean(query));
    }

    if (!query) {
      resultsContainer.innerHTML = '<div class="empty-state-container">Введіть назву аніме, релізу або команди...</div>';
      return;
    }

    resultsContainer.innerHTML = '<div class="ui-spinner spinner-center"></div>';

    debounceTimer = setTimeout(async () => {
      try {
        const data = await Api.search(query, currentCategory, 5);
        renderCategorizedResults(data, query, resultsContainer, closeModal);
      } catch (err) {
        resultsContainer.innerHTML = `<div class="empty-state-container">Помилка пошуку: ${escapeHtml(err.message)}</div>`;
      }
    }, 200);
  }

  input.addEventListener('input', triggerSearch);

  // Keyboard navigation (Arrow Up, Arrow Down, Enter)
  modal.addEventListener('keydown', (e) => {
    const items = resultsContainer.querySelectorAll('.search-item');
    if (items.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      focusedIndex = (focusedIndex + 1) % items.length;
      updateFocusedItem(items);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusedIndex = (focusedIndex - 1 + items.length) % items.length;
      updateFocusedItem(items);
    } else if (e.key === 'Enter' && focusedIndex >= 0 && focusedIndex < items.length) {
      e.preventDefault();
      items[focusedIndex].click();
    }
  });

  function updateFocusedItem(items) {
    items.forEach((item, idx) => {
      if (idx === focusedIndex) {
        item.classList.add('keyboard-focus');
        item.scrollIntoView({ block: 'nearest' });
      } else {
        item.classList.remove('keyboard-focus');
      }
    });
  }

  return modal;
}

export function openSearchModal() {
  const modal = getOrCreateSearchModal();
  const input = modal.querySelector('#searchModalInput');
  const clearBtn = modal.querySelector('#clearSearchInputBtn');
  const resultsContainer = modal.querySelector('#searchResultsList');

  modal.showModal();
  if (input) {
    input.value = '';
    setTimeout(() => input.focus(), 50);
  }
  if (clearBtn) clearBtn.classList.remove('is-active');
  focusedIndex = -1;
  if (resultsContainer) {
    resultsContainer.innerHTML = '<div class="empty-state-container">Введіть запит для швидкого пошуку...</div>';
  }
}

export function initSearchModal() {
  const openBtn = document.getElementById('openSearchBtn');
  if (openBtn) {
    openBtn.addEventListener('click', openSearchModal);
  }

  // Global shortcut Ctrl+K / Cmd+K or /
  window.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    const isEditing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable;
    if (((e.ctrlKey || e.metaKey) && e.code === 'KeyK') || (e.key === '/' && !isEditing)) {
      e.preventDefault();
      openSearchModal();
    }
  });
}

function formatWorksCount(count) {
  const n = typeof count === 'number' ? count : (parseInt(count, 10) || 0);
  const word = getWorksWord(n);
  return `<span class="ui-badge gray"><span class="mono-num">${n}</span> ${word}</span>`;
}

function renderItemCard(item) {
  const targetHash = item.type === 'anime' 
    ? `#/anime/${item.id}` 
    : (item.type === 'team' 
        ? `#/team/${item.id}` 
        : (item.type === 'people' 
            ? `#/person/${item.id}` 
            : `#/release/${item.id}`));
  const isCircle = item.type === 'team' || item.type === 'people';

  // Dedicated layout for people: team name next to title, count badge, role badges
  if (item.type === 'people') {
    const roles = Array.isArray(item.roles) ? item.roles : (item.badge ? [item.badge] : []);
    const rolesBadges = roles.map(r => {
      const color = r.toLowerCase().includes('озвуч') || r.toLowerCase().includes('дабер') 
        ? 'blue' 
        : (r.toLowerCase().includes('переклад') ? 'yellow' : 'purple');
      return `<span class="ui-badge ${color}">${escapeHtml(r)}</span>`;
    }).join(' ');

    return `
      <a href="${targetHash}" class="search-item search-item-person" data-action="close-modal">
        ${item.image 
          ? `<img class="search-item-img circle" src="${escapeHtml(item.image)}" alt="${escapeHtml(item.title)}" loading="lazy">`
          : `<div class="search-item-placeholder circle"><i class="bi bi-person"></i></div>`
        }
        <div class="search-item-info">
          <div class="search-item-title-row">
            <span class="search-item-title">${escapeHtml(item.title)}</span>
            ${item.team_name ? `<span class="search-item-team-name"><i class="bi bi-people-fill"></i> ${escapeHtml(item.team_name)}</span>` : ''}
            ${item.romaji && !item.team_name ? `<span class="search-item-romaji">/ ${escapeHtml(item.romaji)}</span>` : ''}
          </div>
          <div class="search-item-meta-row">
            ${formatWorksCount(item.releases_count)}
            ${rolesBadges}
          </div>
        </div>
      </a>
    `;
  }

  let statusLabel = item.badge || '';
  let statusColor = 'blue';

  const rawBadge = String(item.badge || '').toLowerCase().trim();
  if (rawBadge === 'finished' || rawBadge === 'завершено' || rawBadge === 'активна') {
    statusLabel = rawBadge === 'активна' ? 'Активна' : 'Завершено';
    statusColor = 'green';
  } else if (rawBadge === 'субтитровано') {
    statusLabel = 'Субтитровано';
    statusColor = 'subtitled';
  } else if (rawBadge === 'ongoing' || rawBadge === 'в процесі' || rawBadge === 'виходить') {
    statusLabel = 'Онґоїнґ';
    statusColor = 'blue';
  } else if (rawBadge === 'announced' || rawBadge === 'анонс' || rawBadge === 'not_yet_released') {
    statusLabel = 'Анонс';
    statusColor = 'purple';
  } else if (rawBadge === 'відкладено' || rawBadge === 'малоактивна') {
    statusLabel = item.badge;
    statusColor = 'yellow';
  } else if (rawBadge === 'закинуто' || rawBadge === 'неактивна') {
    statusLabel = item.badge;
    statusColor = 'red';
  }
  const scoreFormatted = item.score ? Number(item.score).toFixed(2) : null;

  return `
    <a href="${targetHash}" class="search-item" data-action="close-modal">
      ${item.image 
        ? `<img class="search-item-img ${isCircle ? 'circle' : ''}" src="${escapeHtml(item.image)}" alt="${escapeHtml(item.title)}" loading="lazy">`
        : `<div class="search-item-placeholder ${isCircle ? 'circle' : ''}"><i class="bi ${item.type === 'anime' ? 'bi-play-btn' : (item.type === 'team' ? 'bi-people' : 'bi-disc')}"></i></div>`
      }
      <div class="search-item-info">
        <div class="search-item-title-row">
          <span class="search-item-title">${escapeHtml(item.title)}</span>
          ${item.romaji ? `<span class="search-item-romaji">/ ${escapeHtml(item.romaji)}</span>` : ''}
        </div>
        <div class="search-item-meta-row">
          ${item.subtitle ? `<span>${escapeHtml(item.subtitle)}</span>` : ''}
          ${item.subtitle && statusLabel ? `<span>•</span>` : ''}
          ${statusLabel ? `<span class="ui-badge ${statusColor}">${escapeHtml(statusLabel)}</span>` : ''}
        </div>
      </div>
      ${scoreFormatted ? `
        <div class="search-item-score">
          <span>${scoreFormatted}</span>
          <i class="bi bi-star-fill score-star"></i>
        </div>
      ` : ''}
    </a>
  `;
}

function renderCategorizedResults(data, query, container, closeFn) {
  if (data.total === 0) {
    container.innerHTML = '<div class="empty-state-container">Нічого не знайдено за цим запитом.</div>';
    return;
  }

  let html = '';

  // 1. Anime Section
  if (data.anime && data.anime.length > 0) {
    html += `
      <div class="search-section">
        <div class="search-section-header">Аніме</div>
        ${data.anime.map(renderItemCard).join('')}
        <a href="#/animes?search=${encodeURIComponent(query)}" class="search-show-all-btn" data-action="close-modal">
          <i class="bi bi-three-dots"></i> Показати всі результати в Аніме
        </a>
      </div>
    `;
  }

  // 2. Releases Section
  if (data.releases && data.releases.length > 0) {
    html += `
      <div class="search-section">
        <div class="search-section-header">Релізи</div>
        ${data.releases.map(renderItemCard).join('')}
        <a href="#/releases?search=${encodeURIComponent(query)}" class="search-show-all-btn" data-action="close-modal">
          <i class="bi bi-three-dots"></i> Показати всі результати в Релізах
        </a>
      </div>
    `;
  }

  // 3. Teams Section
  if (data.teams && data.teams.length > 0) {
    html += `
      <div class="search-section">
        <div class="search-section-header">Команди</div>
        ${data.teams.map(renderItemCard).join('')}
        <a href="#/teams?search=${encodeURIComponent(query)}" class="search-show-all-btn" data-action="close-modal">
          <i class="bi bi-three-dots"></i> Показати всі результати в Командах
        </a>
      </div>
    `;
  }

  // 4. People Section
  if (data.people && data.people.length > 0) {
    html += `
      <div class="search-section">
        <div class="search-section-header">Люди</div>
        ${data.people.map(renderItemCard).join('')}
        <a href="#/people?search=${encodeURIComponent(query)}" class="search-show-all-btn" data-action="close-modal">
          <i class="bi bi-three-dots"></i> Показати всі результати в Людях
        </a>
      </div>
    `;
  }


  container.innerHTML = html;

  container.querySelectorAll('[data-action="close-modal"]').forEach(el => {
    el.addEventListener('click', closeFn);
  });
}
