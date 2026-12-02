/**
 * Admin Person Tab View
 * Handles person profile creation, role selection, avatars, banners, and team affiliations.
 */

import { Api } from '../../api.js';
import { initImageDropZone, showToast } from '../../components/animeForm.js';
import { escapeAttr } from '../../helpers/formUtils.js';
import { initTagInput } from '../../components/tagInput.js';

export function renderPersonTab(container) {
  function showAlert(message, type = 'success', link = null) {
    showToast(message, type, link);
  }

  const popularRoles = [
    'Озвучення',
    'Переклад',
    'Звукорежисер',
    'Таймінг',
    'Редактор',
    'Саунд-дизайн',
    'Зведення',
    'Куратор',
  ];

  let currentAvatar = '';
  let currentCover = '';
  let activeRoles = [];
  let selectedTeams = [];

  container.innerHTML = `
    <div class="admin-section-header">
      <h2 class="admin-section-title">Створення людини</h2>
      <p class="admin-section-desc">Додайте новий профіль актора озвучення, перекладача чи учасника фандаб-спільноти до каталогу VOC-ALL</p>
    </div>

    <form id="personCreateForm" class="admin-form">
      <div class="form-row">
        <div class="form-group" style="flex: 2;">
          <label class="form-label" for="createPersonName">Ім'я / Псевдонім<span class="form-label-required">*</span></label>
          <input type="text" id="createPersonName" class="ui-input" required placeholder="Наприклад: Maslinka">
        </div>
        <div class="form-group" style="flex: 2;">
          <label class="form-label" for="createPersonRealName">Справжнє ім'я</label>
          <input type="text" id="createPersonRealName" class="ui-input" placeholder="Наприклад: Марія Коваленко">
        </div>
        <div class="form-group" style="flex: 1;">
          <label class="form-label" for="createPersonBirthDate">День народження</label>
          <input type="text" id="createPersonBirthDate" class="ui-input" placeholder="22.04 або 1998-04-22">
        </div>
      </div>

      <div class="form-row">
        <div class="form-group" style="flex: 1;">
          <label class="form-label" for="createPersonServiceStatus">Статус в Алеї слави / ЗСУ</label>
          <select id="createPersonServiceStatus" class="ui-select">
            <option value="">Звичайний статус</option>
            <option value="serving">У лавах ЗСУ (Слава Героям України)</option>
            <option value="fallen">Вічна пошана (Загиблий Герой)</option>
          </select>
        </div>
        <div class="form-group" id="createPersonFallenDateGroup" style="flex: 1; display: none;">
          <label class="form-label" for="createPersonFallenDate">Дата пам'яті</label>
          <input type="text" id="createPersonFallenDate" class="ui-input" placeholder="Наприклад: 29.11.2023">
        </div>
        <div class="form-group" style="flex: 2;">
          <label class="form-label" for="createPersonServiceNote">Примітка (служба / підрозділ / контекст)</label>
          <input type="text" id="createPersonServiceNote" class="ui-input" placeholder="Наприклад: Кошик фруктів (LVP)">
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Синоніми / Інші псевдоніми</label>
        <div id="createPersonSynonymsContainer" class="tag-input-container"></div>
        <span class="form-hint">Натисніть Enter або кому, щоб додати псевдонім</span>
      </div>

      <div class="form-group">
        <label class="form-label">Ролі та діяльність</label>
        <div class="roles-picker-container">
          <div class="roles-chips-strip" id="createPersonRolesStrip"></div>
          <div class="custom-role-input-wrap">
            <input type="text" id="createPersonCustomRole" class="ui-input small" placeholder="Додати іншу роль і натиснути Enter...">
            <button type="button" id="createPersonAddRoleBtn" class="ui-btn small"><i class="bi bi-plus-lg"></i> Додати</button>
          </div>
        </div>
      </div>

      <!-- Images section: Avatar and Cover -->
      <div class="form-row" style="gap: 20px; align-items: flex-start;">
        <!-- Avatar Card -->
        <div class="image-upload-card" style="flex: 1;">
          <div class="image-upload-header">
            <div class="image-upload-title"><i class="bi bi-person-circle"></i> Аватар (фото)</div>
            <span class="image-upload-hint">Квадратне фото (1:1). Клікніть або перетягніть файл сюди</span>
          </div>
          <div class="image-upload-body">
            <div class="image-preview-circle" id="createPersonAvatarPreviewBox" title="Клікніть для вибору файлу або перетягніть зображення">
              <i class="bi bi-person" id="createPersonAvatarPlaceholder"></i>
            </div>
            <div class="image-upload-controls">
              <div class="image-upload-btn-row">
                <input type="file" id="createPersonAvatarFile" accept="image/*" style="display: none;">
                <button type="button" class="ui-btn" id="createPersonUploadAvatarBtn">
                  <i class="bi bi-upload"></i>
                  <span>Завантажити</span>
                </button>
                <button type="button" class="ui-btn danger" id="createPersonRemoveAvatarBtn" style="display: none;">
                  <i class="bi bi-trash"></i>
                  <span>Видалити</span>
                </button>
              </div>
              <div class="form-group" style="margin-top: 8px;">
                <label class="form-label" for="createPersonAvatarUrl">Або URL аватара</label>
                <input type="text" id="createPersonAvatarUrl" class="ui-input" placeholder="https://... або /images/...">
              </div>
            </div>
          </div>
        </div>

        <!-- Cover Card -->
        <div class="image-upload-card" style="flex: 1.5;">
          <div class="image-upload-header">
            <div class="image-upload-title"><i class="bi bi-card-image"></i> Обкладинка (банер)</div>
            <span class="image-upload-hint">Горизонтальне фонове зображення. Клікніть або перетягніть файл сюди</span>
          </div>
          <div class="image-upload-body horizontal">
            <div class="image-preview-banner" id="createPersonCoverPreviewBox" title="Клікніть для вибору файлу або перетягніть зображення">
              <div class="banner-empty-text"><i class="bi bi-image"></i> Не встановлено</div>
            </div>
            <div class="image-upload-controls">
              <div class="image-upload-btn-row">
                <input type="file" id="createPersonCoverFile" accept="image/*" style="display: none;">
                <button type="button" class="ui-btn" id="createPersonUploadCoverBtn">
                  <i class="bi bi-upload"></i>
                  <span>Завантажити</span>
                </button>
                <button type="button" class="ui-btn danger" id="createPersonRemoveCoverBtn" style="display: none;">
                  <i class="bi bi-trash"></i>
                  <span>Видалити</span>
                </button>
              </div>
              <div class="form-group" style="margin-top: 8px;">
                <label class="form-label" for="createPersonCoverUrl">Або URL обкладинки</label>
                <input type="text" id="createPersonCoverUrl" class="ui-input" placeholder="https://... або /images/...">
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Teams Affiliation Section -->
      <div class="form-group" style="margin-top: 15px;">
        <label class="form-label">Приналежність до команд</label>
        <div class="searchable-picker" id="createPersonTeamPicker">
          <div id="createPersonSelectedTeamsBox" class="picker-chip-container" style="margin-bottom: 8px;"></div>
          <div class="picker-input-wrapper">
            <input type="text" id="createPersonTeamSearch" class="ui-input" placeholder="Почніть вводити назву команди для додавання...">
            <div id="createPersonTeamDropdown" class="picker-dropdown is-hidden"></div>
          </div>
        </div>
      </div>

      <!-- Socials -->
      <div class="form-row" style="margin-top: 15px;">
        <div class="form-group" style="flex: 1;">
          <label class="form-label" for="createPersonTgChannel"><i class="bi bi-telegram"></i> Telegram-канал</label>
          <input type="url" id="createPersonTgChannel" class="ui-input" placeholder="https://t.me/...">
        </div>
        <div class="form-group" style="flex: 1;">
          <label class="form-label" for="createPersonTg"><i class="bi bi-send"></i> Особистий Telegram</label>
          <input type="url" id="createPersonTg" class="ui-input" placeholder="https://t.me/username">
        </div>
      </div>

      <div class="form-row three-col">
        <div class="form-group">
          <label class="form-label" for="createPersonYoutube"><i class="bi bi-youtube"></i> YouTube</label>
          <input type="url" id="createPersonYoutube" class="ui-input" placeholder="https://youtube.com/@...">
        </div>
        <div class="form-group">
          <label class="form-label" for="createPersonTiktok"><i class="bi bi-tiktok"></i> TikTok</label>
          <input type="url" id="createPersonTiktok" class="ui-input" placeholder="https://tiktok.com/@...">
        </div>
        <div class="form-group">
          <label class="form-label" for="createPersonInstagram"><i class="bi bi-instagram"></i> Instagram</label>
          <input type="url" id="createPersonInstagram" class="ui-input" placeholder="https://instagram.com/...">
        </div>
      </div>

      <div class="form-actions">
        <button type="reset" class="ui-btn">Очистити</button>
        <button type="submit" id="savePersonBtn" class="ui-btn primary" title="Створити людину (Ctrl+Enter)">
          <i class="bi bi-check-lg"></i>
          <span>Створити людину</span>
        </button>
      </div>
    </form>
  `;

  const personForm = document.getElementById('personCreateForm');
  const savePersonBtn = document.getElementById('savePersonBtn');

  // Synonyms
  const synonymsContainer = document.getElementById('createPersonSynonymsContainer');
  const synonymsInput = initTagInput(synonymsContainer, [], 'Введіть синонім і натисніть Enter...');

  // Roles chips
  const rolesStrip = document.getElementById('createPersonRolesStrip');
  const customRoleInput = document.getElementById('createPersonCustomRole');
  const addRoleBtn = document.getElementById('createPersonAddRoleBtn');

  function renderRolesChips() {
    rolesStrip.innerHTML = '';
    const allRoles = Array.from(new Set([...popularRoles, ...activeRoles]));
    allRoles.forEach(r => {
      const isSelected = activeRoles.some(ar => ar.toLowerCase() === r.toLowerCase());
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `role-toggle-chip ${isSelected ? 'active' : ''}`;
      chip.innerHTML = `<i class="bi ${isSelected ? 'bi-check2' : 'bi-plus'}"></i> <span>${escapeAttr(r)}</span>`;
      chip.addEventListener('click', () => {
        if (isSelected) {
          activeRoles = activeRoles.filter(ar => ar.toLowerCase() !== r.toLowerCase());
        } else {
          activeRoles.push(r);
        }
        renderRolesChips();
      });
      rolesStrip.appendChild(chip);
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

  addRoleBtn.addEventListener('click', addCustomRole);
  customRoleInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addCustomRole();
    }
  });

  renderRolesChips();

  // Avatar upload and drag-and-drop
  const avatarPreviewBox = document.getElementById('createPersonAvatarPreviewBox');
  const avatarFileInput = document.getElementById('createPersonAvatarFile');
  const uploadAvatarBtn = document.getElementById('createPersonUploadAvatarBtn');
  const removeAvatarBtn = document.getElementById('createPersonRemoveAvatarBtn');
  const avatarUrlInput = document.getElementById('createPersonAvatarUrl');

  function updateAvatar(url) {
    currentAvatar = url || '';
    avatarUrlInput.value = currentAvatar;
    if (currentAvatar) {
      avatarPreviewBox.innerHTML = `<img src="${escapeAttr(currentAvatar)}" alt="Аватар" class="image-preview-circle-img">`;
      removeAvatarBtn.style.display = 'inline-flex';
    } else {
      avatarPreviewBox.innerHTML = `<i class="bi bi-person" id="createPersonAvatarPlaceholder"></i>`;
      removeAvatarBtn.style.display = 'none';
    }
  }

  avatarUrlInput.addEventListener('input', () => updateAvatar(avatarUrlInput.value.trim()));
  uploadAvatarBtn.addEventListener('click', () => avatarFileInput.click());
  avatarPreviewBox.addEventListener('click', () => avatarFileInput.click());

  async function handleAvatarUpload(file) {
    if (!file) return;
    uploadAvatarBtn.disabled = true;
    uploadAvatarBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> Завантаження...';
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('folder', 'people');
      const res = await Api.adminUploadImage(fd);
      updateAvatar(res.url);
      showAlert('Аватар успішно завантажено!', 'success');
    } catch (err) {
      showAlert(`Помилка завантаження аватара: ${err.message}`, 'error');
    } finally {
      uploadAvatarBtn.disabled = false;
      uploadAvatarBtn.innerHTML = '<i class="bi bi-upload"></i> <span>Завантажити</span>';
      avatarFileInput.value = '';
    }
  }

  avatarFileInput.addEventListener('change', () => handleAvatarUpload(avatarFileInput.files[0]));
  initImageDropZone(avatarPreviewBox, handleAvatarUpload);
  removeAvatarBtn.addEventListener('click', () => updateAvatar(''));

  // Cover upload and drag-and-drop
  const coverPreviewBox = document.getElementById('createPersonCoverPreviewBox');
  const coverFileInput = document.getElementById('createPersonCoverFile');
  const uploadCoverBtn = document.getElementById('createPersonUploadCoverBtn');
  const removeCoverBtn = document.getElementById('createPersonRemoveCoverBtn');
  const coverUrlInput = document.getElementById('createPersonCoverUrl');

  function updateCover(url) {
    currentCover = url || '';
    coverUrlInput.value = currentCover;
    if (currentCover) {
      coverPreviewBox.innerHTML = `<img src="${escapeAttr(currentCover)}" alt="Обкладинка" class="image-preview-banner-img">`;
      removeCoverBtn.style.display = 'inline-flex';
    } else {
      coverPreviewBox.innerHTML = `<div class="banner-empty-text"><i class="bi bi-image"></i> Не встановлено</div>`;
      removeCoverBtn.style.display = 'none';
    }
  }

  coverUrlInput.addEventListener('input', () => updateCover(coverUrlInput.value.trim()));
  uploadCoverBtn.addEventListener('click', () => coverFileInput.click());
  coverPreviewBox.addEventListener('click', () => coverFileInput.click());

  async function handleCoverUpload(file) {
    if (!file) return;
    uploadCoverBtn.disabled = true;
    uploadCoverBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> Завантаження...';
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('folder', 'people');
      const res = await Api.adminUploadImage(fd);
      updateCover(res.url);
      showAlert('Обкладинку успішно завантажено!', 'success');
    } catch (err) {
      showAlert(`Помилка завантаження обкладинки: ${err.message}`, 'error');
    } finally {
      uploadCoverBtn.disabled = false;
      uploadCoverBtn.innerHTML = '<i class="bi bi-upload"></i> <span>Завантажити</span>';
      coverFileInput.value = '';
    }
  }

  coverFileInput.addEventListener('change', () => handleCoverUpload(coverFileInput.files[0]));
  initImageDropZone(coverPreviewBox, handleCoverUpload);
  removeCoverBtn.addEventListener('click', () => updateCover(''));

  // Teams searchable picker
  const selectedTeamsBox = document.getElementById('createPersonSelectedTeamsBox');
  const teamSearchInput = document.getElementById('createPersonTeamSearch');
  const teamDropdown = document.getElementById('createPersonTeamDropdown');

  function updateSelectedTeams() {
    if (selectedTeams.length === 0) {
      selectedTeamsBox.innerHTML = '<span style="font-size: 12px; color: var(--text-tertiary);">Команд не обрано</span>';
      return;
    }
    selectedTeamsBox.innerHTML = selectedTeams.map((t, idx) => `
      <div class="picker-chip">
        <i class="bi bi-people"></i>
        <span>${escapeAttr(t.name)}</span>
        <button type="button" class="picker-chip-remove" data-index="${idx}" title="Прибрати">
          <i class="bi bi-x-circle-fill"></i>
        </button>
      </div>
    `).join('');

    selectedTeamsBox.querySelectorAll('.picker-chip-remove').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.index, 10);
        selectedTeams.splice(idx, 1);
        updateSelectedTeams();
      });
    });
  }

  updateSelectedTeams();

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
        const res = await Api.search(q, 'teams', 8);
        const items = res?.teams || res?.results || [];
        if (!items.length) {
          teamDropdown.innerHTML = '<div class="picker-empty-message">Команд не знайдено</div>';
        } else {
          teamDropdown.innerHTML = items.map(item => `
            <div class="picker-item" data-id="${item.id}" data-name="${escapeAttr(item.title)}">
              <i class="bi bi-people picker-item-placeholder-icon"></i>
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
                selectedTeams.push({ id: tid, name: tname });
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

  const onCreatePersonDocClick = (e) => {
    if (!teamDropdown.isConnected) {
      document.removeEventListener('click', onCreatePersonDocClick);
      return;
    }
    if (!e.target.closest('#createPersonTeamPicker')) {
      teamDropdown.classList.add('is-hidden');
    }
  };
  document.addEventListener('click', onCreatePersonDocClick);

  // Service status conditional date visibility
  const serviceStatusSelect = document.getElementById('createPersonServiceStatus');
  const fallenDateGroup = document.getElementById('createPersonFallenDateGroup');
  const syncFallenDateVisibility = () => {
    if (fallenDateGroup && serviceStatusSelect) {
      fallenDateGroup.style.display = serviceStatusSelect.value === 'fallen' ? '' : 'none';
    }
  };
  serviceStatusSelect?.addEventListener('change', syncFallenDateVisibility);

  // Form submit
  personForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    savePersonBtn.disabled = true;
    savePersonBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> Збереження...';

    const serviceStatusVal = serviceStatusSelect ? (serviceStatusSelect.value || null) : null;
    const payload = {
      name: document.getElementById('createPersonName').value.trim(),
      real_name: document.getElementById('createPersonRealName').value.trim() || null,
      birth_date: document.getElementById('createPersonBirthDate').value.trim() || null,
      service_status: serviceStatusVal,
      fallen_date: serviceStatusVal === 'fallen' ? (document.getElementById('createPersonFallenDate').value.trim() || null) : null,
      service_note: document.getElementById('createPersonServiceNote').value.trim() || null,
      synonyms: synonymsInput.getTags(),
      roles: activeRoles,
      avatar: currentAvatar || null,
      cover: currentCover || null,
      team_ids: selectedTeams.map(t => t.id),
      tg: document.getElementById('createPersonTg').value.trim() || null,
      tg_channel: document.getElementById('createPersonTgChannel').value.trim() || null,
      youtube: document.getElementById('createPersonYoutube').value.trim() || null,
      tiktok: document.getElementById('createPersonTiktok').value.trim() || null,
      instagram: document.getElementById('createPersonInstagram').value.trim() || null,
    };

    try {
      const res = await Api.adminCreatePerson(payload);
      showAlert(
        `Людину «${res.person.name}» успішно створено!`,
        'success',
        { text: 'Відкрити сторінку', url: `#/person/${res.person.id}` }
      );
      personForm.reset();
      activeRoles = [];
      renderRolesChips();
      synonymsInput.setTags([]);
      selectedTeams = [];
      updateSelectedTeams();
      updateAvatar('');
      updateCover('');
      syncFallenDateVisibility();
    } catch (err) {
      showAlert(`Помилка створення людини: ${err.message}`, 'error');
    } finally {
      savePersonBtn.disabled = false;
      savePersonBtn.innerHTML = '<i class="bi bi-check-lg"></i> <span>Створити людину</span>';
    }
  });

  personForm.addEventListener('reset', () => {
    setTimeout(() => {
      activeRoles = [];
      renderRolesChips();
      synonymsInput.setTags([]);
      selectedTeams = [];
      updateSelectedTeams();
      updateAvatar('');
      updateCover('');
      syncFallenDateVisibility();
    }, 0);
  });
}
