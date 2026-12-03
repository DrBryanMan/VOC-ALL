/**
 * Shared Status Progress Breakdown Card Component
 * Used in Team Detail View and Person Detail View to visualize release distribution by status
 * and toggle status filtering on click.
 */

import { escapeHtml } from '../views/detailsUtils.js';

export const STATUS_CONFIG = {
  'Завершено': { key: 'completed', label: 'Завершено', order: 1 },
  'В процесі': { key: 'in-progress', label: 'В процесі', order: 2 },
  'Анонс': { key: 'announced', label: 'Анонс', order: 3 },
  'Відкладено': { key: 'on-hold', label: 'Відкладено', order: 4 },
  'Закинуто': { key: 'dropped', label: 'Закинуто', order: 5 },
  'На перевірку': { key: 'review', label: 'На перевірку', order: 6 },
  'Субтитровано': { key: 'subs', label: 'Субтитровано', order: 7 },
  'Втрачено': { key: 'lost', label: 'Втрачено', order: 8 },
};

export const KNOWN_RELEASE_STATUSES = Object.keys(STATUS_CONFIG);

function getStatusKey(status) {
  return STATUS_CONFIG[status]?.key ?? 'default';
}

export function buildStatusFilterOptions(statusStats = {}) {
  const options = [{ value: '', label: 'Усі статуси' }];
  const statsKeys = Object.keys(statusStats || {});
  const allStatuses = Array.from(new Set([...KNOWN_RELEASE_STATUSES, ...statsKeys]))
    .filter((s) => s && s !== 'Невідомо');

  for (const status of allStatuses) {
    options.push({ value: status, label: status });
  }
  return options;
}

export function renderStatusProgressCardInner(statusStats, activeStatus = '') {
  const stats = statusStats || {};
  const entries = Object.entries(stats).filter(([, count]) => count > 0);
  if (!entries.length) return '';

  const total = entries.reduce((acc, [, count]) => acc + count, 0);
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
    const escapedStatus = escapeHtml(st);
    const formattedCount = Number(count).toLocaleString('uk-UA');
    return `
      <button
        type="button"
        class="status-progress-bar-seg status-progress-seg--${key}${isActive ? ' is-active' : ''}"
        data-status="${escapedStatus}"
        style="--seg-weight: ${Number(count)};"
        title="${escapedStatus}: ${formattedCount} (${pctText})"
        aria-label="Фільтрувати за статусом ${escapedStatus}: ${formattedCount} (${pctText})"
        aria-pressed="${isActive}"
      ></button>
    `;
  }).join('');

  const legendHtml = entries.map(([st, count]) => {
    const key = getStatusKey(st);
    const pct = (count / total) * 100;
    const pctText = pct >= 1 ? `${Math.round(pct)}%` : `${pct.toFixed(1)}%`;
    const isActive = activeStatus === st;
    const escapedStatus = escapeHtml(st);
    const formattedCount = Number(count).toLocaleString('uk-UA');
    return `
      <button
        type="button"
        class="status-progress-legend-item${isActive ? ' is-active' : ''}"
        data-status="${escapedStatus}"
        title="Фільтрувати за статусом: ${escapedStatus}"
        aria-pressed="${isActive}"
      >
        <span class="status-progress-dot status-progress-dot--${key}" aria-hidden="true"></span>
        <span class="status-progress-name">${escapedStatus}</span>
        <span class="status-progress-count mono-num">${formattedCount}</span>
        <span class="status-progress-pct mono-num">(${pctText})</span>
      </button>
    `;
  }).join('');

  return `
    <div class="status-progress-bar" role="group" aria-label="Розподіл релізів за статусами">
      ${segmentsHtml}
    </div>
    <div class="status-progress-legend">
      ${legendHtml}
    </div>
  `;
}

export function renderStatusProgressCard({ id, statusStats, activeStatus = '' }) {
  const inner = renderStatusProgressCardInner(statusStats, activeStatus);
  if (!inner) return '';
  return `
    <div class="status-progress-card" id="${escapeHtml(id)}">
      ${inner}
    </div>
  `;
}

export function bindStatusProgressCardListeners(cardId, onSelectStatus) {
  const progressCard = document.getElementById(cardId);
  if (!progressCard) return;

  progressCard._onStatusSelect = onSelectStatus;

  if (progressCard.dataset.statusProgressBound === 'true') return;
  progressCard.dataset.statusProgressBound = 'true';

  progressCard.addEventListener('click', (e) => {
    const targetBtn = e.target.closest('button[data-status]');
    if (!targetBtn || !progressCard.contains(targetBtn)) return;
    const handler = progressCard._onStatusSelect;
    if (typeof handler === 'function') {
      handler(targetBtn.dataset.status);
    }
  });
}

export function updateStatusProgressCard({ id, insertBeforeId, statusStats, activeStatus = '', onSelectStatus }) {
  const inner = renderStatusProgressCardInner(statusStats, activeStatus);
  const progressCard = document.getElementById(id);

  if (progressCard) {
    if (inner) {
      progressCard.innerHTML = inner;
      bindStatusProgressCardListeners(id, onSelectStatus);
    } else if (typeof progressCard.remove === 'function') {
      progressCard.remove();
    }
  } else if (inner) {
    const anchorEl = document.getElementById(insertBeforeId);
    if (anchorEl && typeof anchorEl.insertAdjacentHTML === 'function') {
      anchorEl.insertAdjacentHTML(
        'beforebegin',
        `<div class="status-progress-card" id="${escapeHtml(id)}">${inner}</div>`
      );
      bindStatusProgressCardListeners(id, onSelectStatus);
    }
  }
}
