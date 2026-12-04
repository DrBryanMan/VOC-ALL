/**
 * Random Discovery Modal Component
 * Displays random anime titles or releases styled after the hero detail card.
 */

import { Api } from '../api.js';
import { escapeHtml, resolvePosterUrl, resolveReleasePosterUrl, normalizeImagePath, initCardImagesReveal, BLANK_PIXEL } from './cards/cardUtils.js';

let currentMode = 'anime'; // 'anime' | 'release'

function getOrCreateRandomModal() {
  let modal = document.getElementById('randomModal');
  if (modal) return modal;

  modal = document.createElement('dialog');
  modal.id = 'randomModal';
  modal.className = 'ui-dialog random-modal-dialog';
  modal.innerHTML = `
    <div class="random-modal-header">
      <div class="random-modal-title-row">
        <div class="random-modal-icon"><i class="bi bi-dice-5"></i></div>
        <div>
          <h2 class="random-modal-title">Випадковий вибір</h2>
          <span class="random-modal-subtitle">Відкрийте для себе щось нове в українському фандабі</span>
        </div>
      </div>
      <div class="random-modal-controls">
        <div class="random-mode-tabs">
          <button type="button" class="random-mode-tab is-active" data-mode="anime">
            <i class="bi bi-film"></i> Тайтл
          </button>
          <button type="button" class="random-mode-tab" data-mode="release">
            <i class="bi bi-collection-play"></i> Реліз
          </button>
        </div>
        <button type="button" id="randomModalRollBtn" class="ui-btn" title="Підібрати інший варіант">
          <i class="bi bi-shuffle"></i> <span>Інше 🎲</span>
        </button>
        <button type="button" id="closeRandomModalBtn" class="ui-btn icon-only" title="Закрити (Esc)">
          <i class="bi bi-x-lg"></i>
        </button>
      </div>
    </div>
    <div id="randomModalContent" class="random-modal-content">
      <!-- Injected by loadRandomContent -->
    </div>
  `;

  document.body.appendChild(modal);

  // Close handlers
  const closeBtn = modal.querySelector('#closeRandomModalBtn');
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

  // Mode tab buttons
  modal.querySelectorAll('.random-mode-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      const mode = tab.getAttribute('data-mode');
      if (mode === currentMode) return;
      currentMode = mode;
      modal.querySelectorAll('.random-mode-tab').forEach(t => t.classList.toggle('is-active', t.getAttribute('data-mode') === mode));
      loadRandomContent();
    });
  });

  // Roll another button
  const rollBtn = modal.querySelector('#randomModalRollBtn');
  if (rollBtn) {
    rollBtn.addEventListener('click', () => {
      loadRandomContent();
    });
  }

  return modal;
}

export function initRandomModal() {
  const triggerBtn = document.getElementById('randomNavBtn');
  if (triggerBtn) {
    triggerBtn.addEventListener('click', () => {
      openRandomModal('anime');
    });
  }
}

export function openRandomModal(mode = 'anime') {
  const modal = getOrCreateRandomModal();

  currentMode = mode;
  modal.querySelectorAll('.random-mode-tab').forEach(t => {
    t.classList.toggle('is-active', t.getAttribute('data-mode') === mode);
  });

  modal.showModal();
  loadRandomContent();
}

async function loadRandomContent() {
  const container = document.getElementById('randomModalContent');
  const rollBtn = document.getElementById('randomModalRollBtn');
  if (!container) return;

  if (rollBtn) rollBtn.disabled = true;
  container.innerHTML = '<div class="ui-spinner spinner-center" style="margin: 40px auto;"></div>';

  try {
    if (currentMode === 'release') {
      const release = await Api.getRandomRelease();
      renderRandomReleaseHero(container, release);
    } else {
      const anime = await Api.getRandomAnime();
      renderRandomAnimeHero(container, anime);
    }
    initCardImagesReveal(container);
  } catch (err) {
    console.error('Random modal error:', err);
    container.innerHTML = `<div class="empty-state-container" style="padding: 24px;">Не вдалося завантажити рекомендацію: ${escapeHtml(err.message)}</div>`;
  } finally {
    if (rollBtn) rollBtn.disabled = false;
  }
}

function renderRandomAnimeHero(container, anime) {
  if (!anime) {
    container.innerHTML = '<div class="empty-state-container">Тайтл не знайдено</div>';
    return;
  }

  const poster = resolvePosterUrl(anime);
  const cover = anime.cover || '';
  const score = anime.score_mal || anime.score_hikka;
  const scoreStr = score ? `★ <span class="mono-num">${Number(score).toFixed(2)}</span>` : '';
  const formatStr = [anime.format, anime.year ? `<span class="mono-num">${escapeHtml(anime.year)}</span>` : '', anime.episodes ? `<span class="mono-num">${escapeHtml(anime.episodes)}</span> еп.` : ''].filter(Boolean).join(' • ');

  const teamsHtml = anime.teams?.length 
    ? anime.teams.map(t => `
        <a href="#/team/${t.id}" class="release-team-card" title="${escapeHtml(t.name)}">
          ${t.logo ? `<img src="${escapeHtml(t.logo)}" class="release-team-card-logo" alt="${escapeHtml(t.name)}">` : '<div class="release-team-card-logo-placeholder"><i class="bi bi-people"></i></div>'}
          <div class="release-team-card-info">
            <div class="release-team-card-name">${escapeHtml(t.name)}</div>
          </div>
        </a>
      `).join('')
    : '<span style="color: var(--text-tertiary); font-size: var(--font-size-caption);">Команди для цього тайтлу не вказані.</span>';

  container.innerHTML = `
    <div class="release-hero random-hero-card">
      ${cover ? `
        <div class="release-hero-cover">
          <img src="${escapeHtml(cover)}" alt="${escapeHtml(anime.title)}">
        </div>
      ` : ''}

      <div class="release-hero-body">
        <div class="release-poster-box">
          <div class="release-poster-wrapper">
            ${poster 
              ? `<img class="release-poster-img card-poster" src="${BLANK_PIXEL}" data-src="${escapeHtml(poster)}" alt="${escapeHtml(anime.title)}">` 
              : `<div class="release-poster-placeholder"><i class="bi bi-film"></i></div>`
            }
          </div>
        </div>

        <div class="release-hero-content">
          <div class="release-header-group">
            <span class="home-hero-badge"><i class="bi bi-stars"></i> Випадковий тайтл</span>
            <h2 class="release-main-heading">${escapeHtml(anime.title)}</h2>
            ${anime.romaji ? `<span class="release-anime-romaji" style="font-size: 0.95rem;">${escapeHtml(anime.romaji)}</span>` : ''}
          </div>

          <div class="release-meta-row">
            ${scoreStr ? `<span class="home-spotlight-score">${scoreStr}</span>` : ''}
            <span class="release-meta-badge"><i class="bi bi-tv"></i> <span>${formatStr}</span></span>
            ${anime.status ? `<span class="release-meta-badge"><i class="bi bi-info-circle"></i> <span>${escapeHtml(anime.status)}</span></span>` : ''}
          </div>

          ${anime.genre ? `
            <div class="random-genres-row">
              <strong>Жанри:</strong> ${escapeHtml(anime.genre)}
            </div>
          ` : ''}

          <div class="release-teams-section" style="margin-top: 4px;">
            <span class="modal-section-caption">Команди озвучення</span>
            <div class="release-teams-grid" style="margin-top: 6px;">
              ${teamsHtml}
            </div>
          </div>

          <div class="modal-actions-row">
            <a href="#/anime/${anime.id}" class="ui-btn primary">
              <span>Відкрити повну сторінку</span> <i class="bi bi-arrow-right"></i>
            </a>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderRandomReleaseHero(container, rel) {
  if (!rel) {
    container.innerHTML = '<div class="empty-state-container">Реліз не знайдено</div>';
    return;
  }

  const anime = rel.anime_title ? { id: rel.anime_id, title: rel.anime_title } : (rel.anime_id ? { id: rel.anime_id, title: rel.anime_title || rel.title } : null);
  const poster = resolveReleasePosterUrl(rel);
  const cover = normalizeImagePath(rel.anime_cover) || '';

  const teamsHtml = rel.teams?.length 
    ? rel.teams.map(t => {
        const teamLogo = normalizeImagePath(t.logo);
        return `
        <a href="#/team/${t.id}" class="release-team-card" title="${escapeHtml(t.name)}">
          ${teamLogo ? `<img src="${escapeHtml(teamLogo)}" class="release-team-card-logo" alt="${escapeHtml(t.name)}">` : '<div class="release-team-card-logo-placeholder"><i class="bi bi-people"></i></div>'}
          <div class="release-team-card-info">
            <div class="release-team-card-name">${escapeHtml(t.name)}</div>
            ${t.is_collab ? `<span class="release-team-collab-badge"><i class="bi bi-stars"></i> Колаборація</span>` : ''}
          </div>
        </a>
      `;
      }).join('')
    : '<span style="color: var(--text-tertiary); font-size: var(--font-size-caption);">Команди для цього релізу не вказані.</span>';

  container.innerHTML = `
    <div class="release-hero random-hero-card">
      ${cover ? `
        <div class="release-hero-cover">
          <img src="${escapeHtml(cover)}" alt="${escapeHtml(rel.title)}">
        </div>
      ` : ''}

      <div class="release-hero-body">
        <div class="release-poster-box">
          <div class="release-poster-wrapper">
            ${poster 
              ? `<img class="release-poster-img card-poster" src="${BLANK_PIXEL}" data-src="${escapeHtml(poster)}" alt="${escapeHtml(rel.title)}">` 
              : `<div class="release-poster-placeholder"><i class="bi bi-collection-play"></i></div>`
            }
          </div>
        </div>

        <div class="release-hero-content">
          <div class="release-header-group">
            <span class="home-hero-badge"><i class="bi bi-shuffle"></i> Випадковий реліз</span>
            ${anime ? `
              <a href="#/anime/${anime.id}" class="release-anime-pill" title="Перейти до тайтлу">
                <i class="bi bi-film"></i>
                <span>${escapeHtml(anime.title)}</span>
              </a>
            ` : ''}
            <h2 class="release-main-heading">${escapeHtml(rel.title)}</h2>
          </div>

          <div class="release-meta-row">
            ${rel.status ? `<span class="release-meta-badge"><i class="bi bi-check2-circle"></i> <span>${escapeHtml(rel.status)}</span></span>` : ''}
            ${rel.episodes ? `<span class="release-meta-badge"><i class="bi bi-film"></i> <span>Озвучка: <span class="mono-num">${escapeHtml(rel.episodes)}</span> еп.</span></span>` : ''}
            ${rel.episodes_sub ? `<span class="release-meta-badge"><i class="bi bi-badge-cc"></i> <span>Субтитри: <span class="mono-num">${escapeHtml(rel.episodes_sub)}</span> еп.</span></span>` : ''}
          </div>

          <div class="release-teams-section" style="margin-top: 4px;">
            <span class="modal-section-caption">Команди озвучення</span>
            <div class="release-teams-grid" style="margin-top: 6px;">
              ${teamsHtml}
            </div>
          </div>

          <div class="modal-actions-row">
            <a href="#/release/${rel.id}" class="ui-btn primary">
              <span>Відкрити повний реліз</span> <i class="bi bi-arrow-right"></i>
            </a>
          </div>
        </div>
      </div>
    </div>
  `;
}
