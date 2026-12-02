/**
 * Release Form Modals
 * Contains dialog modals for selecting posters and choosing guest teams.
 */

import { Api } from '../api.js';
import { escapeAttr } from '../helpers/formUtils.js';
import { createManagedModal, setupModalDismiss } from '../helpers/modalUtils.js';

/**
 * Opens a modal to pick a poster from the list of posters associated with the anime title.
 */
export function openPosterSelectionModal({ posters = [], currentPoster = '', animeTitle = '', onSelect = null }) {
  const modal = createManagedModal('posterSelectionModal', 'poster-selection-dialog');

  const cleanCurrent = (currentPoster || '').replace('/images/', '').replace(/^\//, '');

  modal.innerHTML = `
    <div class="poster-selection-header">
      <div class="poster-selection-title">
        <i class="bi bi-images" style="color: var(--accent-primary);"></i>
        <span>Оберіть постер для релізу</span>
      </div>
      <button type="button" class="edit-modal-close-btn" id="closePosterSelectionBtn">&times;</button>
    </div>
    <div class="poster-selection-body">
      <div class="poster-selection-grid">
        ${posters.map(p => {
          const isSelected = cleanCurrent && (p.file_path === cleanCurrent || `/images/${p.file_path}` === currentPoster);
          const pSrc = p.file_path.startsWith('/') ? p.file_path : `/images/${p.file_path}`;
          return `
            <div class="poster-selection-card ${isSelected ? 'selected' : ''}" data-id="${p.id}" data-path="${escapeAttr(p.file_path)}">
              <div class="poster-selection-thumb-wrap">
                <img class="poster-selection-thumb" src="${escapeAttr(pSrc)}" alt="${escapeAttr(p.filename)}" loading="lazy">
                <div class="poster-selection-card-badges">
                  ${p.is_main ? `<span class="poster-selection-card-badge is-main">Основний</span>` : ''}
                  ${p.is_release_main ? `<span class="poster-selection-card-badge is-release-main">Фолбек</span>` : ''}
                  ${p.release_title ? `<span class="poster-selection-card-badge" title="Прив'язаний реліз"><i class="bi bi-disc"></i> ${escapeAttr(p.release_title)}</span>` : ''}
                </div>
                ${isSelected ? `<div class="poster-selection-check"><i class="bi bi-check-lg"></i></div>` : ''}
              </div>
              <div class="poster-selection-card-info">
                <div class="poster-selection-card-author">${escapeAttr(p.author || p.team || 'Без автора')}</div>
                ${p.subcategory ? `<div class="poster-selection-card-sub">${escapeAttr(p.subcategory)}</div>` : ''}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;

  const { forceClose } = setupModalDismiss(modal, {
    closeButtons: ['#closePosterSelectionBtn'],
  });

  modal.querySelectorAll('.poster-selection-card').forEach(card => {
    card.addEventListener('click', () => {
      const id = parseInt(card.dataset.id, 10);
      const filePath = card.dataset.path;
      const selected = posters.find(p => p.id === id) || { id, file_path: filePath };
      forceClose();
      if (typeof onSelect === 'function') onSelect(selected);
    });
  });

  modal.showModal();
}

/**
 * Modal to pick a guest team for a person in this release.
 */
export function openGuestTeamPickerModal({ person, onSelect }) {
  const modal = createManagedModal('guestTeamPickerModal', 'ui-dialog guest-team-picker-modal');

  const curTeamName = person.guest_team?.name || '';

  modal.innerHTML = `
    <div class="edit-modal-content" style="max-width: 440px;">
      <div class="edit-modal-header">
        <div class="edit-modal-title-box">
          <h3 class="edit-modal-title"><i class="bi bi-box-arrow-in-right"></i> Команда гостя</h3>
          <span class="edit-modal-subtitle">${escapeAttr(person.name)}</span>
        </div>
        <button type="button" class="edit-modal-close-btn" id="closeGuestTeamModalBtn">&times;</button>
      </div>
      <div class="edit-modal-body" style="padding: 16px;">
        <p class="guest-team-picker-desc">
          Оберіть команду, яку представляє <strong>${escapeAttr(person.name)}</strong> у цьому релізі як запрошений гість:
        </p>

        <div class="searchable-picker" style="position: relative;">
          <input type="text" id="guestTeamSearchInput" class="ui-input" placeholder="Пошук команди..." autocomplete="off">
          <div id="guestTeamDropdown" class="picker-dropdown is-hidden guest-team-picker-dropdown"></div>
        </div>

        ${person.guest_team_id ? `
          <div class="guest-team-picker-footer">
            <span style="font-size: 12px; color: var(--text-tertiary);">Поточна: <strong>${escapeAttr(curTeamName || `#${person.guest_team_id}`)}</strong></span>
            <button type="button" class="ui-btn small danger" id="clearGuestTeamBtn">
              <i class="bi bi-x-circle"></i> Прибрати статус гостя
            </button>
          </div>
        ` : ''}
      </div>
      <div class="edit-modal-footer">
        <button type="button" class="ui-btn" id="cancelGuestTeamBtn">Скасувати</button>
      </div>
    </div>
  `;

  const { forceClose } = setupModalDismiss(modal, {
    closeButtons: ['#closeGuestTeamModalBtn', '#cancelGuestTeamBtn'],
  });

  modal.querySelector('#clearGuestTeamBtn')?.addEventListener('click', () => {
    if (typeof onSelect === 'function') onSelect(null);
    forceClose();
  });

  const searchInput = modal.querySelector('#guestTeamSearchInput');
  const dropdown = modal.querySelector('#guestTeamDropdown');

  let debounce = null;
  const loadTeams = async (q = '') => {
    try {
      const res = await Api.search(q, 'team', 8);
      const items = res?.teams || res?.results || [];
      if (!items.length) {
        dropdown.innerHTML = '<div class="picker-empty-message">Команд не знайдено</div>';
      } else {
        dropdown.innerHTML = items.map(t => `
          <div class="picker-item guest-team-opt guest-team-suggest-item" data-id="${t.id}" data-name="${escapeAttr(t.title)}">
            ${t.image ? `<img src="${escapeAttr(t.image)}" class="guest-team-suggest-logo" alt="">` : '<i class="bi bi-people picker-item-placeholder-icon"></i>'}
            <span class="picker-item-title">${escapeAttr(t.title)}</span>
          </div>
        `).join('');

        dropdown.querySelectorAll('.guest-team-opt').forEach(opt => {
          opt.addEventListener('click', () => {
            const teamId = parseInt(opt.dataset.id, 10);
            const teamName = opt.dataset.name;
            if (typeof onSelect === 'function') {
              onSelect({ id: teamId, name: teamName });
            }
            forceClose();
          });
        });
      }
      dropdown.classList.remove('is-hidden');
    } catch (err) {
      dropdown.innerHTML = `<div class="picker-error-message">Помилка: ${escapeAttr(err.message)}</div>`;
      dropdown.classList.remove('is-hidden');
    }
  };

  searchInput?.addEventListener('input', () => {
    clearTimeout(debounce);
    const q = searchInput.value.trim();
    debounce = setTimeout(() => loadTeams(q), 250);
  });

  loadTeams('');
  modal.showModal();
}
