/**
 * Admin Module: Hikka Ongoing / Announced Sync
 * Modern ECMAScript module.
 */

import { Api } from '../../api.js';
import { escapeHtml } from '../detailsUtils.js';

export function renderHikkaSyncTab(container, { showAlert }) {
  container.innerHTML = `
    <div class="admin-section-header">
      <h2 class="admin-section-title">Оновлення онґоїнґів та анонсів</h2>
      <p class="admin-section-desc">Автоматичне оновлення даних тайтлів зі статусами «Виходить» та «Анонс» через Hikka API (актуальні серії, статус, оцінки).</p>
    </div>

    <div class="admin-stats-row" id="syncStatsRow">
      <div class="admin-stat-card">
        <span class="admin-stat-label">Всього тайтлів</span>
        <span class="admin-stat-value mono-num" id="syncStatTotal">...</span>
      </div>
      <div class="admin-stat-card">
        <span class="admin-stat-label">Онґоїнґи</span>
        <span class="admin-stat-value mono-num sync-stat-ongoing" id="syncStatOngoing">...</span>
      </div>
      <div class="admin-stat-card">
        <span class="admin-stat-label">Анонси</span>
        <span class="admin-stat-value mono-num sync-stat-announced" id="syncStatAnnounced">...</span>
      </div>
      <div class="admin-stat-card">
        <span class="admin-stat-label">Оновлено зі змінами</span>
        <span class="admin-stat-value mono-num sync-stat-changed" id="syncStatChanged">0</span>
      </div>
    </div>

    <div class="admin-toolbar-row">
      <div class="admin-toolbar-left">
        <button type="button" id="startSyncBtn" class="btn primary">
          <i class="bi bi-play-fill"></i>
          <span>Почати оновлення всіх</span>
        </button>
        <button type="button" id="stopSyncBtn" class="btn danger is-hidden">
          <i class="bi bi-stop-fill"></i>
          <span>Зупинити</span>
        </button>
      </div>
    </div>

    <div id="syncProgressContainer" class="admin-progress-container is-hidden">
      <div class="admin-progress-info">
        <span id="syncCurrentTitle">Підготовка...</span>
        <span id="syncProgressText" class="mono-num">0 / 0</span>
      </div>
      <div class="admin-progress-track">
        <div class="admin-progress-fill sync-progress-fill" id="syncProgressFill"></div>
      </div>
    </div>

    <div class="admin-table-wrapper issues-table-wrapper">
      <table class="admin-table issues-table" id="syncResultsTable">
        <thead>
          <tr>
            <th class="col-id">ID</th>
            <th>Тайтл</th>
            <th>Статус</th>
            <th>Серії</th>
            <th>Рейтинг Hikka</th>
            <th>Результат</th>
            <th class="col-actions-sm">Дія</th>
          </tr>
        </thead>
        <tbody id="syncResultsBody">
          <tr>
            <td colspan="7" class="issue-table-state-cell">
              Натисніть «Почати оновлення всіх» для запуску перевірки
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  `;

  let activeTitles = [];
  let isRunning = false;
  let stopRequested = false;
  let changedCount = 0;

  const startBtn = document.getElementById('startSyncBtn');
  const stopBtn = document.getElementById('stopSyncBtn');
  const progressContainer = document.getElementById('syncProgressContainer');
  const currentTitleEl = document.getElementById('syncCurrentTitle');
  const progressTextEl = document.getElementById('syncProgressText');
  const progressFillEl = document.getElementById('syncProgressFill');
  const resultsBody = document.getElementById('syncResultsBody');

  async function loadStats() {
    try {
      const res = await Api.adminGetActiveTitles();
      activeTitles = res.items || [];
      const totalEl = document.getElementById('syncStatTotal');
      if (totalEl) totalEl.textContent = activeTitles.length;
      const ongoingCount = activeTitles.filter(t => t.status === 'ongoing').length;
      const announcedCount = activeTitles.filter(t => t.status === 'announced').length;
      const onEl = document.getElementById('syncStatOngoing');
      if (onEl) onEl.textContent = ongoingCount;
      const anEl = document.getElementById('syncStatAnnounced');
      if (anEl) anEl.textContent = announcedCount;
    } catch (err) {
      if (typeof showAlert === 'function') {
        showAlert(`Помилка отримання тайтлів: ${err.message}`, 'error');
      }
    }
  }
  loadStats();

  startBtn.addEventListener('click', async () => {
    if (isRunning || !activeTitles.length) return;
    isRunning = true;
    stopRequested = false;
    changedCount = 0;
    const statChangedEl = document.getElementById('syncStatChanged');
    if (statChangedEl) statChangedEl.textContent = '0';

    startBtn.disabled = true;
    stopBtn.disabled = false;
    stopBtn.classList.remove('is-hidden');
    progressContainer.classList.remove('is-hidden');
    resultsBody.innerHTML = '';

    for (let i = 0; i < activeTitles.length; i++) {
      if (stopRequested) {
        if (typeof showAlert === 'function') {
          showAlert('Оновлення зупинено користувачем', 'warning');
        }
        break;
      }

      const title = activeTitles[i];
      const percent = Math.round(((i + 1) / activeTitles.length) * 100);
      progressFillEl.style.setProperty('--sync-progress', `${percent}%`);
      progressTextEl.textContent = `${i + 1} / ${activeTitles.length} (${percent}%)`;
      currentTitleEl.textContent = `Оновлюється: «${title.title}»...`;

      try {
        const res = await Api.adminSyncSingleAnime(title.id);
        const changes = res.changes || {};
        const hasChanges = Object.keys(changes).length > 0;
        if (hasChanges) {
          changedCount++;
          if (statChangedEl) statChangedEl.textContent = changedCount;
        }

        let changesHtml = '';
        if (changes.status) {
          changesHtml += `Статус: ${escapeHtml(changes.status.old || '-')} &rarr; <strong>${escapeHtml(changes.status.new)}</strong><br>`;
        }
        if (changes.episodes) {
          changesHtml += `Серії: <span class="mono-num">${escapeHtml(changes.episodes.old || '-')}</span> &rarr; <strong class="mono-num">${escapeHtml(changes.episodes.new)}</strong><br>`;
        }
        if (changes.score_hikka) {
          changesHtml += `Hikka: ★ <span class="mono-num">${escapeHtml(changes.score_hikka.new)}</span><br>`;
        }
        if (changes.score_mal) {
          changesHtml += `MAL: ★ <span class="mono-num">${escapeHtml(changes.score_mal.new)}</span><br>`;
        }
        if (changes.year) {
          changesHtml += `Рік: <span class="mono-num">${escapeHtml(changes.year.old || '-')}</span> &rarr; <strong class="mono-num">${escapeHtml(changes.year.new)}</strong><br>`;
        }
        if (changes.season) {
          changesHtml += `Сезон: ${escapeHtml(changes.season.old || '-')} &rarr; <strong>${escapeHtml(changes.season.new)}</strong><br>`;
        }
        if (changes.duration) {
          changesHtml += `Тривалість: <strong class="mono-num">${escapeHtml(changes.duration.new)} хв.</strong><br>`;
        }

        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td class="issue-cell-id mono-num">#${title.id}</td>
          <td>
            <div class="issue-primary-title">${escapeHtml(res.anime?.title || title.title)}</div>
            ${title.romaji ? `<div class="issue-sub-romaji">${escapeHtml(title.romaji)}</div>` : ''}
          </td>
          <td>
            <span class="badge ${res.anime?.status === 'ongoing' ? 'blue' : (res.anime?.status === 'finished' ? 'green' : 'purple')}">
              ${res.anime?.status === 'ongoing' ? 'Онґоїнґ' : (res.anime?.status === 'finished' ? 'Завершено' : 'Анонс')}
            </span>
          </td>
          <td class="mono-num">${escapeHtml(res.anime?.episodes ?? title.episodes ?? '-')}</td>
          <td class="mono-num">${res.anime?.score_hikka ? '★ ' + Number(res.anime.score_hikka).toFixed(2) : '-'}</td>
          <td>
            ${hasChanges 
              ? `<div class="sync-changes-stack"><span class="badge green">Змінено</span><div class="sync-changes-details">${changesHtml}</div></div>` 
              : '<span class="badge gray">Без змін</span>'}
          </td>
          <td>
            <div class="issue-actions-group">
              <a href="#/anime/${title.id}" target="_blank" rel="noopener noreferrer" class="btn small" title="Переглянути"><i class="bi bi-box-arrow-up-right"></i></a>
            </div>
          </td>
        `;
        resultsBody.prepend(tr);
      } catch (err) {
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td class="issue-cell-id mono-num">#${title.id}</td>
          <td><div class="issue-primary-title">${escapeHtml(title.title)}</div></td>
          <td><span class="badge gray">-</span></td>
          <td class="mono-num">-</td>
          <td class="mono-num">-</td>
          <td><span class="badge red">Помилка: ${escapeHtml(err.message)}</span></td>
          <td>
            <div class="issue-actions-group">
              <a href="#/anime/${title.id}" target="_blank" rel="noopener noreferrer" class="btn small" title="Переглянути"><i class="bi bi-box-arrow-up-right"></i></a>
            </div>
          </td>
        `;
        resultsBody.prepend(tr);
      }

      await new Promise(r => setTimeout(r, 300));
    }

    isRunning = false;
    startBtn.disabled = false;
    stopBtn.classList.add('is-hidden');
    currentTitleEl.textContent = 'Оновлення завершено!';
    if (typeof showAlert === 'function') {
      showAlert(`Оновлення завершено! Перевірено ${activeTitles.length} тайтлів, оновлено зі змінами: ${changedCount}.`, 'success');
    }
    loadStats();
  });

  stopBtn.addEventListener('click', () => {
    stopRequested = true;
    currentTitleEl.textContent = 'Зупинка...';
    stopBtn.disabled = true;
  });
}
