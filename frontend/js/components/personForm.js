/**
 * Person Form & Edit Component
 * Modal dialog for editing person profile, metadata, roles, affiliated teams, and image uploads.
 */

import { Api } from '../api.js';
import { isAdminAuthenticated, promptAdminLogin } from './adminAuth.js';
import { escapeHtml, escapeAttr, showToast, initTagInput, initImageDropZone } from './animeForm.js';
import { PERSON_ROLES as POPULAR_ROLES } from '../helpers/metaOptions.js';
import { createManagedModal, setupModalDismiss } from '../helpers/modalUtils.js';

export async function openPersonEditModal(person, onSaved) {
  if (!isAdminAuthenticated()) {
    const authenticated = await promptAdminLogin();
    if (!authenticated) return;
  }

  const modal = createManagedModal('personEditModal', 'ui-dialog admin-edit-modal');

  const initialRoles = Array.isArray(person.roles) ? [...person.roles] : [];
  const initialSynonyms = Array.isArray(person.synonyms) ? [...person.synonyms] : [];
  let selectedTeams = Array.isArray(person.teams) ? person.teams.map(t => ({ id: t.id, name: t.name, logo: t.logo, is_current: t.is_current !== false })) : [];
  const personReleaseTeams = Array.isArray(person.release_teams) ? person.release_teams : [];
  let showAllTeamSuggestions = false;
  let currentAvatar = person.avatar || '';
  let currentCover = person.cover || '';

  modal.innerHTML = `
    <div class="edit-modal-content">
      <div class="edit-modal-header">
        <div class="edit-modal-title-box">
          <h2 class="edit-modal-title">Редагування людини</h2>
          <span class="edit-modal-subtitle">ID: #${person.id} • ${escapeAttr(person.name)}</span>
        </div>
        <button type="button" id="closePersonModalBtn" class="edit-modal-close-btn">&times;</button>
      </div>

      <!-- Modal Tabs Navigation -->
      <div class="edit-modal-tabs">
        <button type="button" class="modal-tab-btn active" data-tab="general">
          <i class="bi bi-person-badge"></i>
          <span>Основні дані</span>
        </button>
        <button type="button" class="modal-tab-btn" data-tab="images">
          <i class="bi bi-image"></i>
          <span>Зображення</span>
        </button>
        <button type="button" class="modal-tab-btn" data-tab="teams">
          <i class="bi bi-people"></i>
          <span>Команди та соцмережі</span>
          <span class="modal-tab-badge" id="personTeamsCount">${selectedTeams.length}</span>
        </button>
      </div>

      <form id="personEditForm" class="edit-modal-form">
        <!-- Tab 1: General Info & Roles -->
        <div id="personTabGeneral" class="modal-tab-content">
          <div class="edit-modal-body">
            <div class="form-row">
              <div class="form-group" style="flex: 2;">
                <label class="form-label" for="personName">Ім'я / Псевдонім<span class="form-label-required">*</span></label>
                <input type="text" id="personName" class="ui-input" required value="${escapeAttr(person.name || '')}" placeholder="Наприклад: Maslinka">
              </div>
              <div class="form-group" style="flex: 2;">
                <label class="form-label" for="personRealName">Справжнє ім'я</label>
                <input type="text" id="personRealName" class="ui-input" value="${escapeAttr(person.real_name || '')}" placeholder="Наприклад: Марія Коваленко">
              </div>
            </div>

            <div class="form-row">
              <div class="form-group" style="flex: 1;">
                <label class="form-label" for="personBirthDate">День народження</label>
                <input type="text" id="personBirthDate" class="ui-input" value="${escapeAttr(person.birth_date || '')}" placeholder="Наприклад: 22.04 або 1998-04-22">
              </div>
              <div class="form-group" style="flex: 1;">
                <label class="form-label" for="personServiceStatus">Статус в Алеї слави / ЗСУ</label>
                <select id="personServiceStatus" class="ui-select">
                  <option value="" ${!person.service_status ? 'selected' : ''}>Звичайний статус</option>
                  <option value="serving" ${person.service_status === 'serving' ? 'selected' : ''}>У лавах ЗСУ (Слава Героям України)</option>
                  <option value="fallen" ${person.service_status === 'fallen' ? 'selected' : ''}>Вічна пошана (Загиблий Герой)</option>
                </select>
              </div>
              <div class="form-group" id="personFallenDateGroup" style="flex: 1; display: ${person.service_status === 'fallen' ? 'flex' : 'none'};">
                <label class="form-label" for="personFallenDate">Дата пам'яті</label>
                <input type="text" id="personFallenDate" class="ui-input" value="${escapeAttr(person.fallen_date || '')}" placeholder="Наприклад: 29.11.2023">
              </div>
            </div>

            <div class="form-group">
              <label class="form-label" for="personServiceNote">Примітка (служба / підрозділ / контекст)</label>
              <input type="text" id="personServiceNote" class="ui-input" value="${escapeAttr(person.service_note || '')}" placeholder="Наприклад: Кошик фруктів (LVP)">
            </div>

            <!-- Roles Section -->
            <div class="form-group">
              <label class="form-label">Ролі та діяльність</label>
              <div class="roles-picker-container" id="personRolesContainer">
                <div class="roles-chips-strip" id="rolesChipsStrip"></div>
                <div class="custom-role-input-wrap">
                  <input type="text" id="customRoleInput" class="ui-input small" placeholder="Додати іншу роль і натиснути Enter...">
                  <button type="button" id="addCustomRoleBtn" class="ui-btn small"><i class="bi bi-plus-lg"></i> Додати</button>
                </div>
              </div>
            </div>

            <!-- Synonyms Tag Input -->
            <div class="form-group">
              <label class="form-label">Псевдоніми та альтернативні імена</label>
              <div id="personSynonymsTagContainer" class="tag-input-container"></div>
            </div>
          </div>
        </div>

        <!-- Tab 2: Images (Avatar & Cover) -->
        <div id="personTabImages" class="modal-tab-content" style="display: none;">
          <div class="edit-modal-body">
            <!-- Avatar Section -->
            <div class="image-upload-card">
              <div class="image-upload-header">
                <div class="image-upload-title"><i class="bi bi-person-circle"></i> Аватар (фото профілю)</div>
                <span class="image-upload-hint">Квадратне фото (1:1). Клікніть або перетягніть файл сюди</span>
              </div>
              <div class="image-upload-body">
                <div class="image-preview-circle" id="personAvatarPreviewBox">
                  ${currentAvatar 
                    ? `<img src="${escapeAttr(currentAvatar)}" alt="Аватар" id="personAvatarPreviewImg">` 
                    : `<i class="bi bi-person" id="personAvatarPlaceholder"></i>`
                  }
                </div>
                <div class="image-upload-controls">
                  <div class="image-upload-btn-row">
                    <input type="file" id="personAvatarFileInput" accept="image/*" style="display: none;">
                    <button type="button" class="ui-btn" id="uploadAvatarBtn">
                      <i class="bi bi-upload"></i>
                      <span>Завантажити файл</span>
                    </button>
                    <button type="button" class="ui-btn danger" id="removeAvatarBtn" style="${currentAvatar ? '' : 'display: none;'}">
                      <i class="bi bi-trash"></i>
                      <span>Видалити</span>
                    </button>
                  </div>
                  <div class="form-group" style="margin-top: 8px;">
                    <label class="form-label" for="personAvatarUrl">Або прямий URL зображення</label>
                    <input type="text" id="personAvatarUrl" class="ui-input" value="${escapeAttr(currentAvatar)}" placeholder="https://... або /images/...">
                  </div>
                </div>
              </div>
            </div>

            <!-- Cover Section -->
            <div class="image-upload-card" style="margin-top: 18px;">
              <div class="image-upload-header">
                <div class="image-upload-title"><i class="bi bi-card-image"></i> Обкладинка (банер профілю)</div>
                <span class="image-upload-hint">Горизонтальне фонове зображення. Клікніть або перетягніть файл сюди</span>
              </div>
              <div class="image-upload-body horizontal">
                <div class="image-preview-banner" id="personCoverPreviewBox">
                  ${currentCover 
                    ? `<img src="${escapeAttr(currentCover)}" alt="Обкладинка" id="personCoverPreviewImg">` 
                    : `<div class="banner-empty-text"><i class="bi bi-image"></i> Не встановлено</div>`
                  }
                </div>
                <div class="image-upload-controls">
                  <div class="image-upload-btn-row">
                    <input type="file" id="personCoverFileInput" accept="image/*" style="display: none;">
                    <button type="button" class="ui-btn" id="uploadCoverBtn">
                      <i class="bi bi-upload"></i>
                      <span>Завантажити файл</span>
                    </button>
                    <button type="button" class="ui-btn danger" id="removeCoverBtn" style="${currentCover ? '' : 'display: none;'}">
                      <i class="bi bi-trash"></i>
                      <span>Видалити</span>
                    </button>
                  </div>
                  <div class="form-group" style="margin-top: 8px;">
                    <label class="form-label" for="personCoverUrl">Або прямий URL обкладинки</label>
                    <input type="text" id="personCoverUrl" class="ui-input" value="${escapeAttr(currentCover)}" placeholder="https://... або /images/...">
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Tab 3: Teams & Social Links -->
        <div id="personTabTeams" class="modal-tab-content" style="display: none;">
          <div class="edit-modal-body">
            <!-- Teams Picker -->
            <div class="form-group">
              <label class="form-label">Прив'язка до команд</label>
              <div class="searchable-picker" id="personTeamPicker">
                <div id="personSelectedTeamsBox" class="picker-chip-container" style="margin-bottom: 8px;"></div>
                <div class="picker-input-wrapper">
                  <input type="text" id="personTeamSearchInput" class="ui-input" placeholder="Почніть вводити назву команди для додавання...">
                  <div id="personTeamDropdown" class="picker-dropdown is-hidden"></div>
                </div>
              </div>
              <div id="personTeamSuggestionsWrap" class="member-suggestions-wrap" style="display: none;">
                <div class="member-suggestions-header">
                  <span class="member-suggestions-title">
                    <i class="bi bi-lightning-charge-fill" aria-hidden="true"></i>
                    <span>Команди зі спільними роботами — додати в 1 клік</span>
                  </span>
                  <button type="button" id="togglePersonTeamSuggestionsBtn" class="member-suggestions-more-btn" style="display: none;"></button>
                </div>
                <div id="personTeamSuggestionsList" class="member-suggestions-list"></div>
              </div>
            </div>

            <!-- Social Links -->
            <div class="form-section-title" style="margin-top: 20px;">
              <i class="bi bi-link-45deg"></i>
              <span>Соціальні мережі та контакти</span>
            </div>

            <div class="form-row">
              <div class="form-group" style="flex: 1;">
                <label class="form-label" for="personTgChannel"><i class="bi bi-telegram"></i> Telegram-канал</label>
                <input type="url" id="personTgChannel" class="ui-input" value="${escapeAttr(person.tg_channel || '')}" placeholder="https://t.me/...">
              </div>
              <div class="form-group" style="flex: 1;">
                <label class="form-label" for="personTg"><i class="bi bi-send"></i> Особистий Telegram</label>
                <input type="url" id="personTg" class="ui-input" value="${escapeAttr(person.tg || '')}" placeholder="https://t.me/username">
              </div>
            </div>

            <div class="form-row three-col">
              <div class="form-group">
                <label class="form-label" for="personYoutube"><i class="bi bi-youtube"></i> YouTube</label>
                <input type="url" id="personYoutube" class="ui-input" value="${escapeAttr(person.youtube || '')}" placeholder="https://youtube.com/@...">
              </div>
              <div class="form-group">
                <label class="form-label" for="personTiktok"><i class="bi bi-tiktok"></i> TikTok</label>
                <input type="url" id="personTiktok" class="ui-input" value="${escapeAttr(person.tiktok || '')}" placeholder="https://tiktok.com/@...">
              </div>
              <div class="form-group">
                <label class="form-label" for="personInstagram"><i class="bi bi-instagram"></i> Instagram</label>
                <input type="url" id="personInstagram" class="ui-input" value="${escapeAttr(person.instagram || '')}" placeholder="https://instagram.com/...">
              </div>
            </div>
          </div>
        </div>

        <div class="edit-modal-footer">
          <button type="button" id="cancelPersonModalBtn" class="ui-btn">Скасувати</button>
          <button type="submit" id="savePersonModalBtn" class="ui-btn primary">
            <i class="bi bi-check-lg"></i>
            <span>Зберегти зміни (Ctrl+Enter)</span>
          </button>
        </div>
      </form>
    </div>
  `;

  // DOM Elements
  const form = modal.querySelector('#personEditForm');
  const closeBtn = modal.querySelector('#closePersonModalBtn');
  const cancelBtn = modal.querySelector('#cancelPersonModalBtn');
  const saveBtn = modal.querySelector('#savePersonModalBtn');

  const { forceClose, signal } = setupModalDismiss(modal, {
    closeButtons: [closeBtn, cancelBtn],
  });
  const tabBtns = modal.querySelectorAll('.modal-tab-btn');
  const tabGeneral = modal.querySelector('#personTabGeneral');
  const tabImages = modal.querySelector('#personTabImages');
  const tabTeams = modal.querySelector('#personTabTeams');
  const teamsCountBadge = modal.querySelector('#personTeamsCount');

  // Tab switching
  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      tabBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      btn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
      const tab = btn.dataset.tab;
      tabGeneral.style.display = tab === 'general' ? 'flex' : 'none';
      tabImages.style.display = tab === 'images' ? 'flex' : 'none';
      tabTeams.style.display = tab === 'teams' ? 'flex' : 'none';
    });
  });

  // Synonyms Tag Input
  const synonymsContainer = modal.querySelector('#personSynonymsTagContainer');
  const synonymsInput = initTagInput(synonymsContainer, initialSynonyms, 'Введіть псевдонім і натисніть Enter...');

  // Roles Chips Management
  let activeRoles = [...initialRoles];
  const rolesChipsStrip = modal.querySelector('#rolesChipsStrip');
  const customRoleInput = modal.querySelector('#customRoleInput');
  const addCustomRoleBtn = modal.querySelector('#addCustomRoleBtn');

  function renderRolesChips() {
    rolesChipsStrip.innerHTML = '';
    const allCandidateRoles = Array.from(new Set([...POPULAR_ROLES, ...activeRoles]));

    allCandidateRoles.forEach(roleName => {
      const isSelected = activeRoles.some(r => r.toLowerCase() === roleName.toLowerCase());
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `role-toggle-chip ${isSelected ? 'active' : ''}`;
      chip.innerHTML = `
        <i class="bi ${isSelected ? 'bi-check2' : 'bi-plus'}"></i>
        <span>${escapeAttr(roleName)}</span>
      `;
      chip.addEventListener('click', () => {
        if (isSelected) {
          activeRoles = activeRoles.filter(r => r.toLowerCase() !== roleName.toLowerCase());
        } else {
          activeRoles.push(roleName);
        }
        renderRolesChips();
      });
      rolesChipsStrip.appendChild(chip);
    });
  }

  function addCustomRole() {
    const val = customRoleInput.value.trim();
    if (val && !activeRoles.some(r => r.toLowerCase() === val.toLowerCase())) {
      activeRoles.push(val);
      customRoleInput.value = '';
      renderRolesChips();
    }
  }

  addCustomRoleBtn.addEventListener('click', addCustomRole);
  customRoleInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addCustomRole();
    }
  });

  renderRolesChips();

  // --- Image Handling: Avatar ---
  const avatarUrlInput = modal.querySelector('#personAvatarUrl');
  const avatarFileInput = modal.querySelector('#personAvatarFileInput');
  const uploadAvatarBtn = modal.querySelector('#uploadAvatarBtn');
  const removeAvatarBtn = modal.querySelector('#removeAvatarBtn');
  const avatarPreviewBox = modal.querySelector('#personAvatarPreviewBox');

  function updateAvatarPreview(url) {
    currentAvatar = url || '';
    avatarUrlInput.value = currentAvatar;
    if (currentAvatar) {
      avatarPreviewBox.innerHTML = `<img src="${escapeAttr(currentAvatar)}" alt="Аватар" id="personAvatarPreviewImg">`;
      removeAvatarBtn.style.display = 'inline-flex';
    } else {
      avatarPreviewBox.innerHTML = `<i class="bi bi-person" id="personAvatarPlaceholder"></i>`;
      removeAvatarBtn.style.display = 'none';
    }
  }

  avatarUrlInput.addEventListener('input', () => {
    updateAvatarPreview(avatarUrlInput.value.trim());
  });

  async function handleAvatarUpload(file) {
    if (!file) return;

    uploadAvatarBtn.disabled = true;
    uploadAvatarBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> <span>Завантаження...</span>';

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('folder', 'people');

      const res = await Api.adminUploadImage(formData);
      updateAvatarPreview(res.url);
      showToast('Аватар успішно завантажено!', 'success');
    } catch (err) {
      showToast(`Помилка завантаження аватара: ${err.message}`, 'error');
    } finally {
      uploadAvatarBtn.disabled = false;
      uploadAvatarBtn.innerHTML = '<i class="bi bi-upload"></i> <span>Завантажити файл</span>';
      avatarFileInput.value = '';
    }
  }

  uploadAvatarBtn.addEventListener('click', () => {
    avatarFileInput.click();
  });

  avatarPreviewBox.addEventListener('click', (e) => {
    if (e.target.tagName !== 'BUTTON' && !e.target.closest('button')) {
      avatarFileInput.click();
    }
  });

  avatarFileInput.addEventListener('change', () => {
    handleAvatarUpload(avatarFileInput.files[0]);
  });

  initImageDropZone(avatarPreviewBox, handleAvatarUpload);

  removeAvatarBtn.addEventListener('click', () => {
    updateAvatarPreview('');
  });

  // --- Image Handling: Cover ---
  const coverUrlInput = modal.querySelector('#personCoverUrl');
  const coverFileInput = modal.querySelector('#personCoverFileInput');
  const uploadCoverBtn = modal.querySelector('#uploadCoverBtn');
  const removeCoverBtn = modal.querySelector('#removeCoverBtn');
  const coverPreviewBox = modal.querySelector('#personCoverPreviewBox');

  function updateCoverPreview(url) {
    currentCover = url || '';
    coverUrlInput.value = currentCover;
    if (currentCover) {
      coverPreviewBox.innerHTML = `<img src="${escapeAttr(currentCover)}" alt="Обкладинка" id="personCoverPreviewImg">`;
      removeCoverBtn.style.display = 'inline-flex';
    } else {
      coverPreviewBox.innerHTML = `<div class="banner-empty-text"><i class="bi bi-image"></i> Не встановлено</div>`;
      removeCoverBtn.style.display = 'none';
    }
  }

  coverUrlInput.addEventListener('input', () => {
    updateCoverPreview(coverUrlInput.value.trim());
  });

  async function handleCoverUpload(file) {
    if (!file) return;

    uploadCoverBtn.disabled = true;
    uploadCoverBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> <span>Завантаження...</span>';

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('folder', 'people');

      const res = await Api.adminUploadImage(formData);
      updateCoverPreview(res.url);
      showToast('Обкладинку успішно завантажено!', 'success');
    } catch (err) {
      showToast(`Помилка завантаження обкладинки: ${err.message}`, 'error');
    } finally {
      uploadCoverBtn.disabled = false;
      uploadCoverBtn.innerHTML = '<i class="bi bi-upload"></i> <span>Завантажити файл</span>';
      coverFileInput.value = '';
    }
  }

  uploadCoverBtn.addEventListener('click', () => {
    coverFileInput.click();
  });

  coverPreviewBox.addEventListener('click', (e) => {
    if (e.target.tagName !== 'BUTTON' && !e.target.closest('button')) {
      coverFileInput.click();
    }
  });

  coverFileInput.addEventListener('change', () => {
    handleCoverUpload(coverFileInput.files[0]);
  });

  initImageDropZone(coverPreviewBox, handleCoverUpload);

  removeCoverBtn.addEventListener('click', () => {
    updateCoverPreview('');
  });

  // --- Teams Searchable Picker ---
  const selectedTeamsBox = modal.querySelector('#personSelectedTeamsBox');
  const teamSearchInput = modal.querySelector('#personTeamSearchInput');
  const teamDropdown = modal.querySelector('#personTeamDropdown');
  const teamSuggestionsWrap = modal.querySelector('#personTeamSuggestionsWrap');
  const teamSuggestionsList = modal.querySelector('#personTeamSuggestionsList');
  const toggleTeamSuggestionsBtn = modal.querySelector('#togglePersonTeamSuggestionsBtn');
  const INITIAL_TEAM_SUGGESTIONS_LIMIT = 12;

  function updateTeamSuggestions() {
    if (!teamSuggestionsWrap || !teamSuggestionsList) return;
    const selectedIds = new Set(selectedTeams.map((t) => t.id));
    const available = personReleaseTeams.filter((t) => !selectedIds.has(t.id));

    if (!available.length) {
      teamSuggestionsWrap.style.display = 'none';
      teamSuggestionsList.innerHTML = '';
      return;
    }

    teamSuggestionsWrap.style.display = 'flex';
    const visible = showAllTeamSuggestions ? available : available.slice(0, INITIAL_TEAM_SUGGESTIONS_LIMIT);

    teamSuggestionsList.innerHTML = visible.map((t) => {
      const count = Number(t.count || 0).toLocaleString('uk-UA');
      return `
        <div class="member-suggestion-chip">
          <span class="member-suggestion-name" title="${escapeAttr(t.name)}">${escapeHtml(t.name)}</span>
          <span class="member-suggestion-count mono-num" title="Кількість спільних релізів">${count}</span>
          <div class="member-suggestion-actions">
            <button type="button" class="chip-status-toggle-btn is-current member-suggestion-add-btn" data-id="${t.id}" data-current="true" title="Додати ${escapeAttr(t.name)} як поточну команду">
              <i class="bi bi-plus-lg" aria-hidden="true"></i> Поточна
            </button>
            <button type="button" class="chip-status-toggle-btn is-former member-suggestion-add-btn" data-id="${t.id}" data-current="false" title="Додати ${escapeAttr(t.name)} як колишню команду">
              <i class="bi bi-clock-history" aria-hidden="true"></i> Колишня
            </button>
          </div>
        </div>
      `;
    }).join('');

    teamSuggestionsList.querySelectorAll('.member-suggestion-add-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tid = parseInt(btn.dataset.id, 10);
        const isCurrent = btn.dataset.current === 'true';
        const teamItem = personReleaseTeams.find((t) => t.id === tid);
        if (teamItem && !selectedTeams.some((t) => t.id === tid)) {
          selectedTeams.push({
            id: teamItem.id,
            name: teamItem.name,
            logo: teamItem.logo || null,
            is_current: isCurrent,
          });
          updateSelectedTeams();
        }
      });
    });

    if (toggleTeamSuggestionsBtn) {
      if (available.length > INITIAL_TEAM_SUGGESTIONS_LIMIT) {
        toggleTeamSuggestionsBtn.style.display = 'inline-flex';
        toggleTeamSuggestionsBtn.innerHTML = showAllTeamSuggestions
          ? 'Згорнути'
          : `Показати всі (<span class="mono-num">${available.length.toLocaleString('uk-UA')}</span>)`;
      } else {
        toggleTeamSuggestionsBtn.style.display = 'none';
      }
    }
  }

  if (toggleTeamSuggestionsBtn) {
    toggleTeamSuggestionsBtn.addEventListener('click', () => {
      showAllTeamSuggestions = !showAllTeamSuggestions;
      updateTeamSuggestions();
    });
  }

  function updateSelectedTeams() {
    teamsCountBadge.textContent = selectedTeams.length;
    if (selectedTeams.length === 0) {
      selectedTeamsBox.innerHTML = '<span class="member-empty-hint">Команд не обрано</span>';
      updateTeamSuggestions();
      return;
    }

    selectedTeamsBox.innerHTML = selectedTeams.map((team, idx) => {
      const isCur = team.is_current !== false;
      return `
        <div class="picker-chip ${isCur ? 'is-current' : 'is-former'}">
          <i class="bi bi-people" aria-hidden="true"></i>
          <span>${escapeAttr(team.name)}</span>
          <button type="button" class="chip-status-toggle-btn ${isCur ? 'is-current' : 'is-former'}" data-index="${idx}" title="${isCur ? 'Поточна команда (натисніть, щоб змінити на колишню)' : 'Колишня команда (натисніть, щоб зробити поточною)'}">
            ${isCur ? '<i class="bi bi-check2" aria-hidden="true"></i> Поточна' : '<i class="bi bi-clock-history" aria-hidden="true"></i> Колишня'}
          </button>
          <button type="button" class="picker-chip-remove" data-index="${idx}" title="Прибрати команду">
            <i class="bi bi-x-circle-fill" aria-hidden="true"></i>
          </button>
        </div>
      `;
    }).join('');

    selectedTeamsBox.querySelectorAll('.chip-status-toggle-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.index, 10);
        if (selectedTeams[idx]) {
          selectedTeams[idx].is_current = selectedTeams[idx].is_current === false ? true : false;
          updateSelectedTeams();
        }
      });
    });

    selectedTeamsBox.querySelectorAll('.picker-chip-remove').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.index, 10);
        selectedTeams.splice(idx, 1);
        updateSelectedTeams();
      });
    });

    updateTeamSuggestions();
  }

  updateSelectedTeams();

  if (teamSearchInput && teamDropdown) {
    let teamDebounce = null;
    teamSearchInput.addEventListener('input', () => {
      clearTimeout(teamDebounce);
      const q = teamSearchInput.value.trim();
      if (!q) {
        teamDropdown.classList.add('is-hidden');
        teamDropdown.innerHTML = '';
        return;
      }

      teamDebounce = setTimeout(async () => {
        try {
          const res = await Api.search(q, 'team', 8);
          const items = res?.teams || res?.results || [];
          if (!items.length) {
            teamDropdown.innerHTML = '<div class="picker-empty-message">Команд не знайдено</div>';
          } else {
            teamDropdown.innerHTML = items.map(item => `
              <div class="picker-item" data-id="${item.id}" data-name="${escapeAttr(item.title)}">
                ${item.image 
                  ? `<img src="${escapeAttr(item.image)}" class="picker-item-logo" alt="">` 
                  : '<i class="bi bi-people picker-item-placeholder-icon"></i>'
                }
                <div class="picker-item-details">
                  <div class="picker-item-title">${escapeAttr(item.title)}</div>
                  <div class="picker-item-subtitle">${item.subtitle ? escapeAttr(item.subtitle) : `ID: #${item.id}`}</div>
                </div>
              </div>
            `).join('');

            teamDropdown.querySelectorAll('.picker-item').forEach(itemEl => {
              itemEl.addEventListener('click', () => {
                const tid = parseInt(itemEl.dataset.id, 10);
                const tname = itemEl.dataset.name;
                if (!selectedTeams.some(t => t.id === tid)) {
                  selectedTeams.push({ id: tid, name: tname, is_current: true });
                  updateSelectedTeams();
                }
                teamSearchInput.value = '';
                teamDropdown.classList.add('is-hidden');
                teamDropdown.innerHTML = '';
              });
            });
          }
          teamDropdown.classList.remove('is-hidden');
        } catch (err) {
          teamDropdown.innerHTML = `<div class="picker-error-message">Помилка: ${escapeAttr(err.message)}</div>`;
          teamDropdown.classList.remove('is-hidden');
        }
      }, 250);
    });

    document.addEventListener('click', (e) => {
      if (!teamSearchInput.isConnected || !modal.isConnected) return;
      if (!e.target.closest('#personTeamPicker')) {
        teamDropdown.classList.add('is-hidden');
      }
    }, { signal });
  }

  // Service status conditional date field
  const serviceStatusEl = modal.querySelector('#personServiceStatus');
  const fallenDateGroupEl = modal.querySelector('#personFallenDateGroup');
  if (serviceStatusEl && fallenDateGroupEl) {
    serviceStatusEl.addEventListener('change', () => {
      fallenDateGroupEl.style.display = serviceStatusEl.value === 'fallen' ? '' : 'none';
    }, { signal });
  }

  // Ctrl+Enter to save
  modal.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      form.requestSubmit();
    }
  }, { signal });

  // Submit Handler
  form.addEventListener('submit', async (e) => {
    e.preventDefault();

    const nameVal = modal.querySelector('#personName').value.trim();
    if (!nameVal) {
      showToast('Вкажіть ім\'я або нікнейм', 'error');
      return;
    }

    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> <span>Збереження...</span>';
    }

    const serviceStatusVal = serviceStatusEl ? (serviceStatusEl.value || null) : null;
    const payload = {
      name: nameVal,
      real_name: modal.querySelector('#personRealName').value.trim() || null,
      birth_date: modal.querySelector('#personBirthDate').value.trim() || null,
      service_status: serviceStatusVal,
      fallen_date: serviceStatusVal === 'fallen' ? (modal.querySelector('#personFallenDate').value.trim() || null) : null,
      service_note: modal.querySelector('#personServiceNote').value.trim() || null,
      roles: activeRoles,
      synonyms: synonymsInput ? synonymsInput.getTags() : [],
      avatar: currentAvatar || null,
      cover: currentCover || null,
      tg: modal.querySelector('#personTg').value.trim() || null,
      tg_channel: modal.querySelector('#personTgChannel').value.trim() || null,
      youtube: modal.querySelector('#personYoutube').value.trim() || null,
      tiktok: modal.querySelector('#personTiktok').value.trim() || null,
      instagram: modal.querySelector('#personInstagram').value.trim() || null,
      team_ids: selectedTeams.filter(t => t.is_current !== false).map(t => t.id),
      former_team_ids: selectedTeams.filter(t => t.is_current === false).map(t => t.id),
    };

    try {
      const res = await Api.adminUpdatePerson(person.id, payload);
      forceClose();
      showToast(`Профіль «${res.person.name}» успішно оновлено!`, 'success');
      if (typeof onSaved === 'function') {
        onSaved(res.person);
      }
    } catch (err) {
      showToast(`Помилка збереження: ${err.message}`, 'error');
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
