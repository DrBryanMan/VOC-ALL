/**
 * Shared Confirmation Modal Component
 * Displays a modal dialog with customizable title, message, and action buttons.
 */

import { escapeHtml } from '../views/detailsUtils.js';

let activeConfirmPromise = null;

/**
 * Prompts user with a confirmation dialog.
 * @param {Object} options
 * @param {string} [options.title] - Dialog title
 * @param {string} [options.message] - Dialog message / prompt
 * @param {string} [options.confirmText] - Primary button text
 * @param {string} [options.cancelText] - Secondary button text
 * @param {string} [options.type] - Dialog style type: 'warning' | 'danger' | 'info'
 * @returns {Promise<boolean>} Resolves to true if user confirmed, false otherwise.
 */
export function confirmDialog({
  title = 'Підтвердження',
  message = 'Ви впевнені, що хочете виконати цю дію?',
  confirmText = 'Підтвердити',
  cancelText = 'Скасувати',
  type = 'warning',
} = {}) {
  if (activeConfirmPromise) {
    return activeConfirmPromise;
  }

  activeConfirmPromise = new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'ui-dialog unsaved-confirm-dialog';

    const iconMap = {
      warning: 'bi-exclamation-triangle-fill',
      danger: 'bi-trash3-fill',
      info: 'bi-info-circle-fill',
    };
    const iconColorMap = {
      warning: 'var(--accent-warning, #d88b00)',
      danger: 'var(--accent-danger, #e81123)',
      info: 'var(--accent-primary)',
    };
    const btnClassMap = {
      warning: 'ui-btn danger',
      danger: 'ui-btn danger',
      info: 'ui-btn primary',
    };

    const icon = iconMap[type] || iconMap.warning;
    const iconColor = iconColorMap[type] || iconColorMap.warning;
    const confirmBtnClass = btnClassMap[type] || 'ui-btn danger';

    dialog.innerHTML = `
      <div class="unsaved-confirm-header">
        <i class="bi ${icon}" style="font-size: 20px; color: ${iconColor};"></i>
        <h3>${escapeHtml(title)}</h3>
      </div>
      <div class="unsaved-confirm-body">
        <p style="margin: 0;">${escapeHtml(message)}</p>
      </div>
      <div class="unsaved-confirm-footer">
        <button type="button" class="ui-btn" id="confirmDialogCancelBtn">${escapeHtml(cancelText)}</button>
        <button type="button" class="${confirmBtnClass}" id="confirmDialogSubmitBtn">
          <span>${escapeHtml(confirmText)}</span>
        </button>
      </div>
    `;

    document.body.appendChild(dialog);

    const cleanup = (confirmed) => {
      activeConfirmPromise = null;
      if (typeof dialog.close === 'function') {
        dialog.close();
      }
      dialog.remove();
      resolve(confirmed);
    };

    try {
      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
    } catch (err) {
      cleanup(false);
      return;
    }

    dialog.querySelector('#confirmDialogCancelBtn')?.addEventListener('click', () => cleanup(false));
    dialog.querySelector('#confirmDialogSubmitBtn')?.addEventListener('click', () => cleanup(true));
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      cleanup(false);
    });
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) cleanup(false);
    });
  });

  return activeConfirmPromise;
}

/**
 * Prompts user with a confirmation dialog when closing a modal with unsaved changes.
 * @returns {Promise<boolean>} Resolves to true if user confirms discarding changes, false otherwise.
 */
export function confirmUnsavedChanges({
  title = 'Незбережені зміни',
  message = 'У формі є заповнені поля або незбережені дані. Якщо закрити вікно зараз, всі внесені дані буде втрачено. Дійсно закрити?',
  confirmText = 'Закрити без збереження',
  cancelText = 'Продовжити редагування',
} = {}) {
  return confirmDialog({
    title,
    message,
    confirmText,
    cancelText,
    type: 'warning',
  });
}
