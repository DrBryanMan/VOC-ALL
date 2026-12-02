
import { Api } from '../api.js';
import { isAdminAuthenticated, promptAdminLogin } from './adminAuth.js';
import { showToast, escapeAttr } from './animeForm.js';
import { confirmUnsavedChanges } from './confirmModal.js';
import { createManagedModal, setupModalDismiss } from '../helpers/modalUtils.js';
import {
  renderReleaseParticipantsHtml,
  renderReleaseRelationsHtml,
  renderReleaseFormHtml,
} from './releaseFormHtml.js';
import { initReleaseForm } from './releaseForm.js';

/**
 * Opens a modal dialog for editing an existing release with tabbed navigation.
 */
export async function openReleaseEditModal(release, onSaved) {
  if (!isAdminAuthenticated()) {
    const authenticated = await promptAdminLogin();
    if (!authenticated) return;
  }

  let fullRelease = release;
  try {
    fullRelease = await Api.getReleaseDetail(release.id);
  } catch (err) {
    console.warn('Could not fetch full release detail:', err);
  }

  const modal = createManagedModal('releaseEditModal', 'ui-dialog record-edit-modal');

  const p = 'modalRel';
  const voicePeople = (fullRelease.people || []).filter(item => item.role === 'voice');
  const translatePeople = (fullRelease.people || []).filter(item => item.role === 'translate');
  const otherPeople = (fullRelease.people || []).filter(item => item.role !== 'voice' && item.role !== 'translate');
  const teams = fullRelease.teams || [];
  const initialCount = teams.length + voicePeople.length + translatePeople.length + otherPeople.length;
  const initialRelationsCount = (fullRelease.subtitles_releases?.length ? 1 : (fullRelease.dubbed_releases?.length ? 1 : 0))
    + (fullRelease.absorbed_releases?.length || 0)
    + (fullRelease.restored_by_releases?.length ? 1 : 0);

  modal.innerHTML = `
    <div class="edit-modal-content">
      <div class="edit-modal-header">
        <div class="edit-modal-title-box">
          <h2 class="edit-modal-title">
            <i class="bi bi-pencil-square"></i>
            <span>Редагування релізу</span>
          </h2>
          <span class="edit-modal-subtitle">ID: #${release.id} • ${escapeAttr(release.title)}</span>
        </div>
        <button type="button" class="edit-modal-close-btn" id="releaseEditModalCloseBtn" title="Закрити">&times;</button>
      </div>

      <!-- Modal Tabs Navigation -->
      <div class="edit-modal-tabs">
        <button type="button" class="modal-tab-btn active" data-tab="general">
          <i class="bi bi-card-text"></i>
          <span>Основні дані</span>
        </button>
        <button type="button" class="modal-tab-btn" data-tab="participants">
          <i class="bi bi-people-fill"></i>
          <span>Команда та учасники</span>
          <span class="modal-tab-badge" id="${p}ParticipantsCountBadge">${initialCount}</span>
        </button>
        <button type="button" class="modal-tab-btn" data-tab="relations">
          <i class="bi bi-diagram-3"></i>
          <span>Зв'язки</span>
          <span class="modal-tab-badge" id="${p}RelationsCountBadge">${initialRelationsCount}</span>
        </button>
      </div>

      <form id="releaseEditModalForm" class="edit-modal-form">
        <!-- Tab 1: General Form -->
        <div id="${p}TabGeneral" class="modal-tab-content">
          <div class="edit-modal-body">
            ${renderReleaseFormHtml(fullRelease, { prefix: p, isModal: true })}
          </div>
        </div>

        <!-- Tab 2: Participants (Teams, Voice, Translate) -->
        <div id="${p}TabParticipants" class="modal-tab-content" hidden style="display: none;">
          <div class="edit-modal-body">
            ${renderReleaseParticipantsHtml(fullRelease, { prefix: p })}
          </div>
        </div>

        <!-- Tab 3: Relations (Subtitles/Dubbed & Absorption/Restoration) -->
        <div id="${p}TabRelations" class="modal-tab-content" hidden style="display: none;">
          <div class="edit-modal-body">
            ${renderReleaseRelationsHtml(fullRelease, { prefix: p })}
          </div>
        </div>

        <div class="edit-modal-footer">
          <button type="button" class="ui-btn" id="releaseEditCancelBtn">Скасувати</button>
          <button type="submit" class="ui-btn primary" id="releaseEditSaveBtn">
            <i class="bi bi-check-lg"></i>
            <span>Зберегти зміни (Ctrl+Enter)</span>
          </button>
        </div>
      </form>
    </div>
  `;

  const form = modal.querySelector('#releaseEditModalForm');
  const { getFormData, isDirty } = initReleaseForm(modal, fullRelease, {
    prefix: p,
    initialVoicePeople: voicePeople,
    initialTranslatePeople: translatePeople,
    initialOtherPeople: otherPeople,
  });

  // Tab switching logic
  const tabBtns = modal.querySelectorAll('.modal-tab-btn');
  const tabGeneral = modal.querySelector(`#${p}TabGeneral`);
  const tabParticipants = modal.querySelector(`#${p}TabParticipants`);
  const tabRelations = modal.querySelector(`#${p}TabRelations`);

  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      tabBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      btn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
      const tabName = btn.dataset.tab;
      if (tabGeneral) {
        tabGeneral.hidden = tabName !== 'general';
        tabGeneral.style.display = tabName === 'general' ? 'flex' : 'none';
      }
      if (tabParticipants) {
        tabParticipants.hidden = tabName !== 'participants';
        tabParticipants.style.display = tabName === 'participants' ? 'flex' : 'none';
      }
      if (tabRelations) {
        tabRelations.hidden = tabName !== 'relations';
        tabRelations.style.display = tabName === 'relations' ? 'flex' : 'none';
      }
    });
  });

  const { forceClose, signal } = setupModalDismiss(modal, {
    closeButtons: ['#releaseEditModalCloseBtn', '#releaseEditCancelBtn'],
    onDismiss: async () => {
      if (isDirty()) {
        const discard = await confirmUnsavedChanges({
          message: 'У формі є незбережені зміни. Якщо закрити вікно зараз, всі внесені зміни буде втрачено. Дійсно закрити?',
        });
        if (!discard) return false;
      }
      return true;
    },
  });

  // Ctrl+Enter shortcut
  const handleKeydown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      form.requestSubmit();
    }
  };
  modal.addEventListener('keydown', handleKeydown, { signal });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const saveBtn = modal.querySelector('#releaseEditSaveBtn');
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> Збереження...';
    }

    const payload = getFormData();
    if (!payload.title) {
      showToast('Назва релізу є обов\'язковою', 'warning');
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.innerHTML = '<i class="bi bi-check-lg"></i> <span>Зберегти зміни (Ctrl+Enter)</span>';
      }
      return;
    }

    try {
      const res = await Api.adminUpdateRelease(release.id, payload);
      forceClose();
      showToast(`Реліз «${res.release.title}» успішно оновлено!`, 'success');
      window.dispatchEvent(new CustomEvent('voc:release-updated', { detail: res.release }));
      if (typeof onSaved === 'function') {
        onSaved(res.release);
      }
    } catch (err) {
      showToast(`Помилка збереження релізу: ${err.message}`, 'error');
    } finally {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.innerHTML = '<i class="bi bi-check-lg"></i> <span>Зберегти зміни (Ctrl+Enter)</span>';
      }
    }
  });

  if (typeof modal.showModal === 'function') {
    modal.showModal();
  } else {
    modal.setAttribute('open', '');
  }
}

/**
 * Opens a modal dialog for creating a new release with a pre-selected anime title and tabbed navigation.
 * @param {Object} anime - Anime object with at least { id, title }
 * @param {Function} [onSaved] - Callback invoked with the created release after save
 */
export async function openCreateReleaseModal(anime, onSaved) {
  if (!isAdminAuthenticated()) {
    const authenticated = await promptAdminLogin();
    if (!authenticated) return;
  }

  const modal = createManagedModal('releaseCreateModal', 'ui-dialog record-edit-modal');

  const p = 'createRel';
  const isSingleEpisode = String(anime.episodes || '').trim() === '1';
  const initialData = {
    status: isSingleEpisode ? 'Завершено' : 'В процесі',
    episodes: isSingleEpisode ? '1' : '',
    anime_title: { id: anime.id, title: anime.title, year: anime.year || '', format: anime.format || '', episodes: anime.episodes || '' },
    anime_titles: [{ id: anime.id, title: anime.title, year: anime.year || '', format: anime.format || '', episodes: anime.episodes || '' }],
    title_id: anime.id,
  };

  modal.innerHTML = `
    <div class="edit-modal-content">
      <div class="edit-modal-header">
        <div class="edit-modal-title-box">
          <h2 class="edit-modal-title">
            <i class="bi bi-plus-circle"></i>
            <span>Новий реліз</span>
          </h2>
          <span class="edit-modal-subtitle">${escapeAttr(anime.title)}</span>
        </div>
        <button type="button" class="edit-modal-close-btn" id="releaseCreateModalCloseBtn" title="Закрити">&times;</button>
      </div>

      <!-- Modal Tabs Navigation -->
      <div class="edit-modal-tabs">
        <button type="button" class="modal-tab-btn active" data-tab="general">
          <i class="bi bi-card-text"></i>
          <span>Основні дані</span>
        </button>
        <button type="button" class="modal-tab-btn" data-tab="participants">
          <i class="bi bi-people-fill"></i>
          <span>Команда та учасники</span>
          <span class="modal-tab-badge" id="${p}ParticipantsCountBadge">0</span>
        </button>
        <button type="button" class="modal-tab-btn" data-tab="relations">
          <i class="bi bi-diagram-3"></i>
          <span>Зв'язки</span>
          <span class="modal-tab-badge" id="${p}RelationsCountBadge">0</span>
        </button>
      </div>

      <form id="releaseCreateModalForm" class="edit-modal-form">
        <!-- Tab 1: General Form -->
        <div id="${p}TabGeneral" class="modal-tab-content">
          <div class="edit-modal-body">
            ${renderReleaseFormHtml(initialData, { prefix: p, isModal: true })}
          </div>
        </div>

        <!-- Tab 2: Participants -->
        <div id="${p}TabParticipants" class="modal-tab-content" hidden style="display: none;">
          <div class="edit-modal-body">
            ${renderReleaseParticipantsHtml(initialData, { prefix: p })}
          </div>
        </div>

        <!-- Tab 3: Relations -->
        <div id="${p}TabRelations" class="modal-tab-content" hidden style="display: none;">
          <div class="edit-modal-body">
            ${renderReleaseRelationsHtml(initialData, { prefix: p })}
          </div>
        </div>

        <div class="edit-modal-footer">
          <button type="button" class="ui-btn" id="releaseCreateCancelBtn">Скасувати</button>
          <button type="submit" class="ui-btn primary" id="releaseCreateSaveBtn">
            <i class="bi bi-check-lg"></i>
            <span>Створити реліз (Ctrl+Enter)</span>
          </button>
        </div>
      </form>
    </div>
  `;

  const form = modal.querySelector('#releaseCreateModalForm');
  const { getFormData, isDirty, hasAnyFieldFilled } = initReleaseForm(modal, initialData, { prefix: p });

  // Tab switching logic
  const tabBtns = modal.querySelectorAll('.modal-tab-btn');
  const tabGeneral = modal.querySelector(`#${p}TabGeneral`);
  const tabParticipants = modal.querySelector(`#${p}TabParticipants`);
  const tabRelations = modal.querySelector(`#${p}TabRelations`);

  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      tabBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      btn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
      const tabName = btn.dataset.tab;
      if (tabGeneral) {
        tabGeneral.hidden = tabName !== 'general';
        tabGeneral.style.display = tabName === 'general' ? 'flex' : 'none';
      }
      if (tabParticipants) {
        tabParticipants.hidden = tabName !== 'participants';
        tabParticipants.style.display = tabName === 'participants' ? 'flex' : 'none';
      }
      if (tabRelations) {
        tabRelations.hidden = tabName !== 'relations';
        tabRelations.style.display = tabName === 'relations' ? 'flex' : 'none';
      }
    });
  });

  const { forceClose, signal } = setupModalDismiss(modal, {
    closeButtons: ['#releaseCreateModalCloseBtn', '#releaseCreateCancelBtn'],
    onDismiss: async () => {
      if (hasAnyFieldFilled() || isDirty()) {
        const discard = await confirmUnsavedChanges({
          message: 'У формі є заповнені поля або незбережені дані. Якщо закрити вікно зараз, внесені дані буде втрачено. Дійсно закрити?',
        });
        if (!discard) return false;
      }
      return true;
    },
  });

  const handleKeydown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      form.requestSubmit();
    }
  };
  modal.addEventListener('keydown', handleKeydown, { signal });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const saveBtn = modal.querySelector('#releaseCreateSaveBtn');
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> Збереження...';
    }

    const payload = getFormData();
    if (!payload.title) {
      showToast('Назва релізу є обов\'язковою', 'warning');
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.innerHTML = '<i class="bi bi-check-lg"></i> <span>Створити реліз (Ctrl+Enter)</span>';
      }
      return;
    }

    try {
      const res = await Api.adminCreateRelease(payload);
      forceClose();
      showToast(`Реліз «${res.release.title}» успішно створено!`, 'success');
      window.dispatchEvent(new CustomEvent('voc:release-created', { detail: res.release }));
      if (typeof onSaved === 'function') {
        onSaved(res.release);
      }
    } catch (err) {
      showToast(`Помилка створення релізу: ${err.message}`, 'error');
    } finally {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.innerHTML = '<i class="bi bi-check-lg"></i> <span>Створити реліз (Ctrl+Enter)</span>';
      }
    }
  });

  if (typeof modal.showModal === 'function') {
    modal.showModal();
  } else {
    modal.setAttribute('open', '');
  }
}
