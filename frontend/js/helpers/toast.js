/**
 * Toast notification helper for non-blocking UI feedback.
 */

import { escapeAttr } from './formUtils.js';

/**
 * Show a temporary toast notification in the bottom-right corner
 * (attaches to the top-most open <dialog> if present so it stays above top-layer modals).
 */
export function showToast(message, type = 'success', link = null, duration = null) {
  const openDialogs = Array.from(document.querySelectorAll('dialog[open]'));
  const activeDialog = openDialogs.length > 0 ? openDialogs[openDialogs.length - 1] : null;
  const parentTarget = activeDialog || document.body;

  let container = parentTarget.querySelector(':scope > #toastContainer') || document.getElementById('toastContainer');
  if (!container || container.parentElement !== parentTarget) {
    if (container) {
      container.remove();
    }
    container = document.createElement('div');
    container.id = 'toastContainer';
    container.className = 'toast-container';
    parentTarget.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = `toast-item toast-${type}`;

  const iconMap = {
    success: 'bi-check-circle-fill',
    error: 'bi-exclamation-octagon-fill',
    warning: 'bi-exclamation-triangle-fill',
    info: 'bi-info-circle-fill',
  };

  let actionHtml = '';
  if (link && link.url && link.text) {
    actionHtml = `<a href="${escapeAttr(link.url)}" class="toast-action-btn">${escapeAttr(link.text)}</a>`;
  }

  toast.innerHTML = `
    <i class="bi ${iconMap[type] || 'bi-info-circle-fill'}"></i>
    <span class="toast-message">${escapeAttr(message)}</span>
    ${actionHtml}
    <button type="button" class="toast-close" title="Закрити">&times;</button>
  `;

  const dismiss = () => {
    toast.classList.add('toast-hiding');
    setTimeout(() => toast.remove(), 200);
  };

  toast.querySelector('.toast-close')?.addEventListener('click', dismiss);
  toast.querySelector('.toast-action-btn')?.addEventListener('click', dismiss);

  container.appendChild(toast);

  const autoDismissDelay = duration || (type === 'error' ? 9000 : 6000);
  setTimeout(() => {
    if (toast.parentElement) {
      dismiss();
    }
  }, autoDismissDelay);
}
