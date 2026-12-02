/**
 * Poster Actions Menu Component
 * Provides a unified action menu for posters (Edit, Delete DB Record, Delete File).
 */

import { Api } from '../api.js';

import { escapeHtml } from '../helpers/html.js';

let activeDropdown = null;
let activeTrigger = null;

function removeActiveDropdown() {
  if (activeDropdown) {
    activeDropdown.remove();
    activeDropdown = null;
  }
  if (activeTrigger) {
    activeTrigger.classList.remove('active');
    activeTrigger = null;
  }
  document.removeEventListener('click', onDocumentClick);
  document.removeEventListener('keydown', onDocumentKeydown);
  window.removeEventListener('resize', removeActiveDropdown);
  window.removeEventListener('scroll', removeActiveDropdown, true);
}

function onDocumentClick(e) {
  if (!activeDropdown) return;
  if (activeDropdown.contains(e.target) || (activeTrigger && activeTrigger.contains(e.target))) {
    return;
  }
  removeActiveDropdown();
}

function onDocumentKeydown(e) {
  if (e.key === 'Escape') {
    removeActiveDropdown();
  }
}

/**
 * Open dropdown action menu next to trigger button
 */
export function openPosterActionsMenu(triggerBtn, poster, { onEdit, onDeleted, showAlert } = {}) {
  if (activeTrigger === triggerBtn) {
    removeActiveDropdown();
    return;
  }
  removeActiveDropdown();

  activeTrigger = triggerBtn;
  triggerBtn.classList.add('active');

  const dropdown = document.createElement('div');
  dropdown.className = 'poster-actions-dropdown';
  dropdown.setAttribute('role', 'menu');

  dropdown.innerHTML = `
    <button type="button" class="poster-action-item" data-action="edit" role="menuitem" title="Редагувати параметри постера">
      <i class="bi bi-pencil"></i>
      <span>Редагувати</span>
    </button>
    <div class="poster-action-divider"></div>
    <button type="button" class="poster-action-item warning" data-action="delete-db" role="menuitem" title="Видалити запис про постер з бази даних (файл залишиться на диску)">
      <i class="bi bi-database-x"></i>
      <span>Видалити запис з БД</span>
    </button>
    <button type="button" class="poster-action-item danger" data-action="delete-file" role="menuitem" title="Повністю видалити файл постера з диска та запис із бази даних">
      <i class="bi bi-trash3-fill"></i>
      <span>Видалити файл з диска</span>
    </button>
  `;

  document.body.appendChild(dropdown);
  activeDropdown = dropdown;

  // Positioning
  const rect = triggerBtn.getBoundingClientRect();
  const menuWidth = 220;
  const menuHeight = dropdown.offsetHeight || 135;

  let left = rect.right - menuWidth;
  if (left < 10) left = Math.max(10, rect.left);
  if (left + menuWidth > window.innerWidth - 10) {
    left = window.innerWidth - menuWidth - 10;
  }

  let top = rect.bottom + 6;
  if (top + menuHeight > window.innerHeight - 10) {
    top = Math.max(10, rect.top - menuHeight - 6);
  }

  dropdown.style.left = `${left}px`;
  dropdown.style.top = `${top}px`;

  // Item handlers
  dropdown.querySelector('[data-action="edit"]').addEventListener('click', (e) => {
    e.stopPropagation();
    removeActiveDropdown();
    if (onEdit) onEdit(poster);
  });

  dropdown.querySelector('[data-action="delete-db"]').addEventListener('click', (e) => {
    e.stopPropagation();
    removeActiveDropdown();
    openPosterDeleteConfirmModal(poster, {
      deleteFile: false,
      onConfirm: async () => {
        try {
          await Api.deletePoster(poster.id, { deleteFile: false });
          if (showAlert) showAlert(`Запис #${poster.id} ("${poster.filename}") видалено з БД!`, 'success');
          if (onDeleted) onDeleted(poster, false);
        } catch (err) {
          if (showAlert) showAlert(`Помилка видалення: ${err.message}`, 'error');
        }
      }
    });
  });

  dropdown.querySelector('[data-action="delete-file"]').addEventListener('click', (e) => {
    e.stopPropagation();
    removeActiveDropdown();
    openPosterDeleteConfirmModal(poster, {
      deleteFile: true,
      onConfirm: async () => {
        try {
          await Api.deletePoster(poster.id, { deleteFile: true });
          if (showAlert) showAlert(`Файл "${poster.filename}" та запис #${poster.id} успішно видалено!`, 'success');
          if (onDeleted) onDeleted(poster, true);
        } catch (err) {
          if (showAlert) showAlert(`Помилка видалення: ${err.message}`, 'error');
        }
      }
    });
  });

  // Delay attaching click listener to prevent immediate closing from the same click
  setTimeout(() => {
    document.addEventListener('click', onDocumentClick);
    document.addEventListener('keydown', onDocumentKeydown);
    window.addEventListener('resize', removeActiveDropdown);
    window.addEventListener('scroll', removeActiveDropdown, true);
  }, 10);
}

/**
 * Confirmation modal for deleting poster (from DB only or with physical file)
 */
export function openPosterDeleteConfirmModal(poster, { deleteFile = false, onConfirm } = {}) {
  let modalContainer = document.getElementById('posterDeleteConfirmContainer');
  if (!modalContainer) {
    modalContainer = document.createElement('div');
    modalContainer.id = 'posterDeleteConfirmContainer';
    document.body.appendChild(modalContainer);
  }
  modalContainer.innerHTML = '';

  const dialog = document.createElement('dialog');
  dialog.className = 'poster-confirm-dialog';

  const titleText = deleteFile ? 'Видалити файл постера з диска' : 'Видалити запис з бази даних';
  const iconClass = deleteFile ? 'bi-trash3-fill' : 'bi-database-x';
  const iconModifier = deleteFile ? 'poster-confirm-header-icon--danger' : 'poster-confirm-header-icon--warning';
  const confirmBtnText = deleteFile ? 'Видалити файл і запис' : 'Видалити з БД';
  const confirmBtnClass = deleteFile ? 'ui-btn danger' : 'ui-btn warning';

  const descText = deleteFile
    ? '<strong>УВАГА:</strong> Фізичний файл постера буде <strong>безповоротно видалено з сервера</strong> разом із записом у базі даних. Цю дію неможливо буде скасувати!'
    : 'Ви дійсно бажаєте видалити запис про цей постер з бази даних? <strong>Фізичний файл на диску залишиться недоторканим</strong>.';

  dialog.innerHTML = `
    <div class="poster-confirm-header">
      <i class="bi ${iconClass} poster-confirm-header-icon ${iconModifier}"></i>
      <h3>${escapeHtml(titleText)}</h3>
    </div>
    <div class="poster-confirm-body">
      <div>${descText}</div>
      <div class="poster-confirm-meta">
        <div class="poster-confirm-meta-row">
          <span class="poster-confirm-meta-label">Файл:</span>
          <span class="poster-confirm-meta-val">${escapeHtml(poster.filename)}</span>
        </div>
        <div class="poster-confirm-meta-row">
          <span class="poster-confirm-meta-label">Шлях:</span>
          <span class="poster-confirm-meta-val">${escapeHtml(poster.file_path)}</span>
        </div>
        ${poster.anime_title ? `
          <div class="poster-confirm-meta-row">
            <span class="poster-confirm-meta-label">Тайтл:</span>
            <span class="poster-confirm-meta-val poster-confirm-meta-val--text poster-confirm-meta-val--title">${escapeHtml(poster.anime_title)}</span>
          </div>
        ` : ''}
        ${poster.release_title ? `
          <div class="poster-confirm-meta-row">
            <span class="poster-confirm-meta-label">Реліз:</span>
            <span class="poster-confirm-meta-val poster-confirm-meta-val--text">${escapeHtml(poster.release_title)}</span>
          </div>
        ` : ''}
      </div>
      <div id="posterDeleteDialogAlert"></div>
    </div>
    <div class="poster-confirm-footer">
      <button type="button" class="ui-btn" id="posterDeleteCancelBtn">Скасувати</button>
      <button type="button" class="${confirmBtnClass}" id="posterDeleteSubmitBtn">
        <i class="bi ${iconClass}"></i>
        <span>${escapeHtml(confirmBtnText)}</span>
      </button>
    </div>
  `;

  modalContainer.appendChild(dialog);
  dialog.showModal();

  const closeDialog = () => {
    dialog.close();
    dialog.remove();
  };

  dialog.querySelector('#posterDeleteCancelBtn').addEventListener('click', closeDialog);
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) closeDialog();
  });
  dialog.addEventListener('cancel', closeDialog);

  const submitBtn = dialog.querySelector('#posterDeleteSubmitBtn');
  const alertArea = dialog.querySelector('#posterDeleteDialogAlert');

  submitBtn.addEventListener('click', async () => {
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<span class="ui-spinner-small"></span> <span>Видалення...</span>';
    alertArea.innerHTML = '';

    try {
      if (onConfirm) {
        await onConfirm();
      }
      closeDialog();
    } catch (err) {
      alertArea.innerHTML = `
        <div class="admin-alert error" style="margin-top: 8px;">
          <i class="bi bi-exclamation-triangle-fill"></i>
          <span>${escapeHtml(err.message)}</span>
        </div>
      `;
      submitBtn.disabled = false;
      submitBtn.innerHTML = `<i class="bi ${iconClass}"></i> <span>${escapeHtml(confirmBtnText)}</span>`;
    }
  });
}
