/**
 * Team Form & Edit Component
 * Modal dialog for editing team metadata, members, social links, logo, and cover.
 */

import { Api } from '../api.js';
import { isAdminAuthenticated, promptAdminLogin } from './adminAuth.js';
import { escapeHtml, escapeAttr, showToast, initTagInput, initImageDropZone } from './animeForm.js';
import {
  TEAM_STATUSES,
  TEAM_TYPES as POPULAR_TEAM_TYPES,
  TEAM_ACTIVITIES as POPULAR_ACTIVITIES,
  renderSelectOptions,
} from '../helpers/metaOptions.js';
import { createManagedModal, setupModalDismiss } from '../helpers/modalUtils.js';

export async function openTeamEditModal(team, onSaved) {
  if (!isAdminAuthenticated()) {
    const authenticated = await promptAdminLogin();
    if (!authenticated) return;
  }

  const modal = createManagedModal('teamEditModal', 'ui-dialog admin-edit-modal');

  const initialAltnames = Array.isArray(team.altname) ? [...team.altname] : [];
  let activeTeamTypes = Array.isArray(team.type_team) ? [...team.type_team] : [];
  let activeActivities = Array.isArray(team.type_activity) ? [...team.type_activity] : [];
  let selectedMembers = Array.isArray(team.members) ? team.members.map(m => ({ id: m.id, name: m.name, avatar: m.avatar, is_current: m.is_current !== false })) : [];
  const teamCollaborators = Array.isArray(team.collaborators) ? team.collaborators : [];
  let showAllMemberSuggestions = false;
  let currentLogo = team.logo || '';
  let currentCover = team.cover || '';

  // Extract founded date for calendar input (YYYY-MM-DD)
  let foundedStr = '';
  if (team.founded) {
    foundedStr = String(team.founded).split('T')[0].trim();
    if (/^\d{4}$/.test(foundedStr)) {
      foundedStr = `${foundedStr}-01-01`;
    }
  }

  let stoppedAtStr = '';
  if (team.stopped_at) {
    stoppedAtStr = String(team.stopped_at).split('T')[0].trim();
    if (/^\d{4}$/.test(stoppedAtStr)) {
      stoppedAtStr = `${stoppedAtStr}-01-01`;
    }
  }

  modal.innerHTML = `
    <div class="edit-modal-content">
      <div class="edit-modal-header">
        <div class="edit-modal-title-box">
          <h2 class="edit-modal-title">Редагування команди</h2>
          <span class="edit-modal-subtitle">ID: #${team.id} • ${escapeAttr(team.name)}</span>
        </div>
        <button type="button" id="closeTeamModalBtn" class="edit-modal-close-btn">&times;</button>
      </div>

      <!-- Modal Tabs Navigation -->
      <div class="edit-modal-tabs">
        <button type="button" class="modal-tab-btn active" data-tab="general">
          <i class="bi bi-people-fill"></i>
          <span>Основні дані</span>
        </button>
        <button type="button" class="modal-tab-btn" data-tab="images">
          <i class="bi bi-image"></i>
          <span>Логотип та обкладинка</span>
        </button>
        <button type="button" class="modal-tab-btn" data-tab="members">
          <i class="bi bi-person-lines-fill"></i>
          <span>Склад команди</span>
          <span class="modal-tab-badge" id="teamMembersCount">${selectedMembers.length}</span>
        </button>
        <button type="button" class="modal-tab-btn" data-tab="relations">
          <i class="bi bi-diagram-3-fill"></i>
          <span>Родовід команди</span>
          <span class="modal-tab-badge" id="teamRelationsCount">0</span>
        </button>
        <button type="button" class="modal-tab-btn" data-tab="links">
          <i class="bi bi-link-45deg"></i>
          <span>Посилання та соцмережі</span>
        </button>
      </div>

      <form id="teamEditForm" class="edit-modal-form">
        <!-- Tab 1: General Info -->
        <div id="teamTabGeneral" class="modal-tab-content">
          <div class="edit-modal-body">
            <div class="form-row">
              <div class="form-group" style="flex: 2;">
                <label class="form-label" for="teamNameInput">Назва команди<span class="form-label-required">*</span></label>
                <input type="text" id="teamNameInput" class="ui-input" required value="${escapeAttr(team.name || '')}" placeholder="Наприклад: BambooUA">
              </div>
              <div class="form-group" style="flex: 1;">
                <label class="form-label" for="teamStatusSelect">Статус</label>
                <select id="teamStatusSelect" class="ui-select">
                  ${renderSelectOptions(TEAM_STATUSES, team.status || 'Активна')}
                </select>
              </div>
              <div class="form-group" style="flex: 1;">
                <label class="form-label" for="teamFoundedInput">Дата заснування</label>
                <input type="date" id="teamFoundedInput" class="ui-input" value="${escapeAttr(foundedStr)}">
              </div>
              <div class="form-group" style="flex: 1;">
                <label class="form-label" for="teamStoppedAtInput">Дата припинення</label>
                <input type="date" id="teamStoppedAtInput" class="ui-input" value="${escapeAttr(stoppedAtStr)}" title="Дата припинення або зупинки діяльності команди">
              </div>
            </div>

            <!-- Alt names Tag Input -->
            <div class="form-group">
              <label class="form-label">Альтернативні назви</label>
              <div id="teamAltnameTagContainer" class="tag-input-container"></div>
            </div>

            <!-- Former Names (Rebranding History) -->
            <div class="form-group former-names-group">
              <div class="former-names-header-row">
                <div class="former-names-title-wrap">
                  <label class="form-label"><i class="bi bi-clock-history"></i> Колишні назви команди (історія змін)</label>
                  <span class="former-names-subtitle">Історія ребрендингу для релізів</span>
                </div>
                <button type="button" class="former-names-add-btn" id="addFormerNameBtn">
                  <i class="bi bi-plus-lg"></i>
                  <span>Додати колишню назву</span>
                </button>
              </div>
              <p class="former-names-hint">Вкажіть назви, які команда носила раніше, та дату перейменування. Релізи до цієї дати автоматично відображатимуться зі старою назвою та її логотипом бренду.</p>
              <div id="teamFormerNamesList" class="former-names-list"></div>
            </div>

            <!-- Team Types Chips -->
            <div class="form-group">
              <label class="form-label">Тип команди (спеціалізація)</label>
              <div class="roles-chips-strip" id="teamTypesChipsStrip"></div>
            </div>

            <!-- Activities Chips -->
            <div class="form-group">
              <label class="form-label">Спрямування діяльності</label>
              <div class="roles-chips-strip" id="teamActivitiesChipsStrip"></div>
            </div>
          </div>
        </div>

        <!-- Tab 2: Images (Logo & Cover) -->
        <div id="teamTabImages" class="modal-tab-content" style="display: none;">
          <div class="edit-modal-body">
            <!-- Logo Section -->
            <div class="image-upload-card">
              <div class="image-upload-header">
                <div class="image-upload-title"><i class="bi bi-badge-ad"></i> Логотип команди</div>
                <span class="image-upload-hint">Квадратне або кругле фото. Клікніть або перетягніть файл сюди</span>
              </div>
              <div class="image-upload-body">
                <div class="image-preview-circle" id="teamLogoPreviewBox">
                  ${currentLogo 
                    ? `<img src="${escapeAttr(currentLogo)}" alt="Логотип" id="teamLogoPreviewImg">` 
                    : `<i class="bi bi-people-fill" id="teamLogoPlaceholder"></i>`
                  }
                </div>
                <div class="image-upload-controls">
                  <div class="image-upload-btn-row">
                    <input type="file" id="teamLogoFileInput" accept="image/*" style="display: none;">
                    <button type="button" class="ui-btn" id="uploadLogoBtn">
                      <i class="bi bi-upload"></i>
                      <span>Завантажити логотип</span>
                    </button>
                    <button type="button" class="ui-btn danger" id="removeLogoBtn" style="${currentLogo ? '' : 'display: none;'}">
                      <i class="bi bi-trash"></i>
                      <span>Видалити</span>
                    </button>
                  </div>
                  <div class="form-group" style="margin-top: 8px;">
                    <label class="form-label" for="teamLogoUrl">Або прямий URL логотипу</label>
                    <input type="text" id="teamLogoUrl" class="ui-input" value="${escapeAttr(currentLogo)}" placeholder="https://... або /images/...">
                  </div>
                </div>
              </div>
            </div>

            <!-- Cover Section -->
            <div class="image-upload-card" style="margin-top: 18px;">
              <div class="image-upload-header">
                <div class="image-upload-title"><i class="bi bi-card-image"></i> Обкладинка (банер команди)</div>
                <span class="image-upload-hint">Горизонтальне фонове зображення. Клікніть або перетягніть файл сюди</span>
              </div>
              <div class="image-upload-body horizontal">
                <div class="image-preview-banner" id="teamCoverPreviewBox">
                  ${currentCover 
                    ? `<img src="${escapeAttr(currentCover)}" alt="Обкладинка" id="teamCoverPreviewImg">` 
                    : `<div class="banner-empty-text"><i class="bi bi-image"></i> Не встановлено</div>`
                  }
                </div>
                <div class="image-upload-controls">
                  <div class="image-upload-btn-row">
                    <input type="file" id="teamCoverFileInput" accept="image/*" style="display: none;">
                    <button type="button" class="ui-btn" id="uploadTeamCoverBtn">
                      <i class="bi bi-upload"></i>
                      <span>Завантажити банер</span>
                    </button>
                    <button type="button" class="ui-btn danger" id="removeTeamCoverBtn" style="${currentCover ? '' : 'display: none;'}">
                      <i class="bi bi-trash"></i>
                      <span>Видалити</span>
                    </button>
                  </div>
                  <div class="form-group" style="margin-top: 8px;">
                    <label class="form-label" for="teamCoverUrl">Або прямий URL обкладинки</label>
                    <input type="text" id="teamCoverUrl" class="ui-input" value="${escapeAttr(currentCover)}" placeholder="https://... або /images/...">
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Tab 3: Members -->
        <div id="teamTabMembers" class="modal-tab-content" style="display: none;">
          <div class="edit-modal-body">
            <div class="form-group">
              <label class="form-label">Учасники команди</label>
              <div class="searchable-picker" id="teamMemberPicker">
                <div id="teamSelectedMembersBox" class="picker-chip-container" style="margin-bottom: 8px;"></div>
                <div class="picker-input-wrapper">
                  <input type="text" id="teamMemberSearchInput" class="ui-input" placeholder="Почніть вводити ім'я або псевдонім людини для додавання...">
                  <div id="teamMemberDropdown" class="picker-dropdown is-hidden"></div>
                </div>
              </div>
            </div>
            <div id="teamMemberSuggestionsWrap" class="member-suggestions-wrap" style="display: none;">
              <div class="member-suggestions-header">
                <span class="member-suggestions-title">
                  <i class="bi bi-lightning-charge-fill" aria-hidden="true"></i>
                  <span>Часто співпрацюють із командою — додати в 1 клік</span>
                </span>
                <button type="button" id="toggleMemberSuggestionsBtn" class="member-suggestions-more-btn" style="display: none;"></button>
              </div>
              <div id="teamMemberSuggestionsList" class="member-suggestions-list"></div>
            </div>
          </div>
        </div>

        <!-- Tab 4: Relations (Lineage) -->
        <div id="teamTabRelations" class="modal-tab-content" style="display: none;">
          <div class="edit-modal-body">
            <!-- Parent Teams Section -->
            <div class="form-group former-names-group">
              <div class="former-names-header-row">
                <div class="former-names-title-wrap">
                  <label class="form-label"><i class="bi bi-arrow-up-right-circle"></i> Батьківські команди (від кого утворилась)</label>
                  <span class="former-names-subtitle">Команда, від якої відокремилась або розкололась ця команда</span>
                </div>
                <button type="button" class="former-names-add-btn" id="addParentRelationBtn">
                  <i class="bi bi-plus-lg"></i>
                  <span>Додати батьківську команду</span>
                </button>
              </div>
              <p class="former-names-hint">Вкажіть команду, від якої походить ця команда, тип події та дату. Усі релізи батьківської команди ДО цієї дати автоматично не показуватимуть бейдж нової команди біля спільних учасників.</p>
              <div id="teamParentRelationsList" class="former-names-list"></div>
            </div>

            <!-- Child Teams Section -->
            <div class="form-group former-names-group" style="margin-top: 24px;">
              <div class="former-names-header-row">
                <div class="former-names-title-wrap">
                  <label class="form-label"><i class="bi bi-arrow-down-right-circle"></i> Дочірні / відгалужені команди (хто утворився з цієї)</label>
                  <span class="former-names-subtitle">Нові команди, створені внаслідок розколу чи відокремлення</span>
                </div>
                <button type="button" class="former-names-add-btn" id="addChildRelationBtn">
                  <i class="bi bi-plus-lg"></i>
                  <span>Додати дочірню команду</span>
                </button>
              </div>
              <p class="former-names-hint">Вкажіть команду-нащадка та дату відокремлення. Дані синхронізуються для обох сторін зв'язку.</p>
              <div id="teamChildRelationsList" class="former-names-list"></div>
            </div>
          </div>
        </div>

        <!-- Tab 5: Links & Social Networks -->
        <div id="teamTabLinks" class="modal-tab-content" style="display: none;">
          <div class="edit-modal-body">
            <div class="form-row">
              <div class="form-group" style="flex: 1;">
                <label class="form-label" for="teamSite"><i class="bi bi-globe"></i> Офіційний сайт</label>
                <input type="url" id="teamSite" class="ui-input" value="${escapeAttr(team.site || '')}" placeholder="https://...">
              </div>
              <div class="form-group" style="flex: 1;">
                <label class="form-label" for="teamAnitube"><i class="bi bi-box-arrow-up-right"></i> AniTube профіль</label>
                <input type="url" id="teamAnitube" class="ui-input" value="${escapeAttr(team.anitube || '')}" placeholder="https://anitube.in.ua/tags/...">
              </div>
            </div>

            <div class="form-row">
              <div class="form-group" style="flex: 1;">
                <label class="form-label" for="teamTg"><i class="bi bi-telegram"></i> Telegram-канал</label>
                <input type="url" id="teamTg" class="ui-input" value="${escapeAttr(team.tg || '')}" placeholder="https://t.me/...">
              </div>
              <div class="form-group" style="flex: 1;">
                <label class="form-label" for="teamTgVideo"><i class="bi bi-camera-reels"></i> Telegram відео / архів</label>
                <input type="url" id="teamTgVideo" class="ui-input" value="${escapeAttr(team.tg_video || '')}" placeholder="https://t.me/...">
              </div>
            </div>

            <div class="form-row three-col">
              <div class="form-group">
                <label class="form-label" for="teamYoutube"><i class="bi bi-youtube"></i> YouTube</label>
                <input type="url" id="teamYoutube" class="ui-input" value="${escapeAttr(team.youtube || '')}" placeholder="https://youtube.com/@...">
              </div>
              <div class="form-group">
                <label class="form-label" for="teamTiktok"><i class="bi bi-tiktok"></i> TikTok</label>
                <input type="url" id="teamTiktok" class="ui-input" value="${escapeAttr(team.tiktok || '')}" placeholder="https://tiktok.com/@...">
              </div>
              <div class="form-group">
                <label class="form-label" for="teamInsta"><i class="bi bi-instagram"></i> Instagram</label>
                <input type="url" id="teamInsta" class="ui-input" value="${escapeAttr(team.insta || '')}" placeholder="https://instagram.com/...">
              </div>
            </div>
          </div>
        </div>

        <div class="edit-modal-footer">
          <button type="button" id="cancelTeamModalBtn" class="ui-btn">Скасувати</button>
          <button type="submit" id="saveTeamModalBtn" class="ui-btn primary">
            <i class="bi bi-check-lg"></i>
            <span>Зберегти зміни (Ctrl+Enter)</span>
          </button>
        </div>
      </form>
    </div>
  `;

  // DOM Elements
  const form = modal.querySelector('#teamEditForm');
  const closeBtn = modal.querySelector('#closeTeamModalBtn');
  const cancelBtn = modal.querySelector('#cancelTeamModalBtn');
  const saveBtn = modal.querySelector('#saveTeamModalBtn');

  const { forceClose, signal } = setupModalDismiss(modal, {
    closeButtons: [closeBtn, cancelBtn],
  });
  const tabBtns = modal.querySelectorAll('.modal-tab-btn');
  const tabGeneral = modal.querySelector('#teamTabGeneral');
  const tabImages = modal.querySelector('#teamTabImages');
  const tabMembers = modal.querySelector('#teamTabMembers');
  const tabRelations = modal.querySelector('#teamTabRelations');
  const tabLinks = modal.querySelector('#teamTabLinks');
  const membersCountBadge = modal.querySelector('#teamMembersCount');
  const relationsCountBadge = modal.querySelector('#teamRelationsCount');

  // Tab switching
  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      tabBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      btn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
      const tab = btn.dataset.tab;
      tabGeneral.style.display = tab === 'general' ? 'flex' : 'none';
      tabImages.style.display = tab === 'images' ? 'flex' : 'none';
      tabMembers.style.display = tab === 'members' ? 'flex' : 'none';
      tabRelations.style.display = tab === 'relations' ? 'flex' : 'none';
      tabLinks.style.display = tab === 'links' ? 'flex' : 'none';
    });
  });

  // Alt names Tag Input
  const altnamesContainer = modal.querySelector('#teamAltnameTagContainer');
  const altnamesInput = initTagInput(altnamesContainer, initialAltnames, 'Введіть назву і натисніть Enter...');

  // Former Names (Rebranding History)
  let formerNamesList = Array.isArray(team.former_names)
    ? team.former_names.map(fn => ({
        id: fn.id,
        name: fn.name || '',
        renamed_at: fn.renamed_at ? String(fn.renamed_at).split('T')[0] : '',
        logo: fn.logo || ''
      }))
    : [];

  const formerNamesListEl = modal.querySelector('#teamFormerNamesList');
  const addFormerNameBtn = modal.querySelector('#addFormerNameBtn');

  function renderFormerNames() {
    if (!formerNamesListEl) return;
    if (formerNamesList.length === 0) {
      formerNamesListEl.innerHTML = `
        <div class="former-names-empty-state">
          <div class="former-names-empty-icon">
            <i class="bi bi-clock-history"></i>
          </div>
          <div class="former-names-empty-text">
            <strong>Колишніх назв не зареєстровано</strong>
            <span>Якщо команда змінювала бренд, додайте її минулі назви та період використання.</span>
          </div>
        </div>
      `;
      return;
    }

    formerNamesListEl.innerHTML = formerNamesList.map((item, idx) => `
      <div class="former-name-card" data-index="${idx}">
        <div class="former-name-card-header">
          <div class="former-name-card-badge">
            <i class="bi bi-clock-history"></i>
            <span>Період бренду #${idx + 1}</span>
          </div>
          <button type="button" class="former-name-remove-btn" data-index="${idx}" title="Видалити цей запис">
            <i class="bi bi-trash3"></i>
            <span>Видалити</span>
          </button>
        </div>
        <div class="former-name-card-body">
          <div class="former-name-logo-col">
            <div class="former-name-logo-preview" title="Клікніть або перетягніть файл для завантаження логотипу бренду">
              ${item.logo ? `<img src="${escapeAttr(item.logo)}" alt="Лого" class="former-name-logo-img">` : `<i class="bi bi-image"></i>`}
              <div class="former-name-logo-preview-overlay"><i class="bi bi-camera-fill"></i></div>
            </div>
          </div>
          <div class="former-name-fields-grid">
            <div class="former-name-field">
              <label class="former-name-field-label">Колишня назва <span class="required-star">*</span></label>
              <input type="text" class="former-name-input ui-input" value="${escapeAttr(item.name)}" placeholder="Наприклад: Bamboo Voice" required>
            </div>
            <div class="former-name-field">
              <label class="former-name-field-label">Дата зміни назви <span class="required-star">*</span></label>
              <input type="date" class="former-name-date-input ui-input mono-num" value="${escapeAttr(item.renamed_at)}" required>
            </div>
            <div class="former-name-field">
              <label class="former-name-field-label">Лого бренду (URL або файл)</label>
              <div class="former-name-logo-input-wrap">
                <input type="text" class="former-name-logo-input ui-input" value="${escapeAttr(item.logo || '')}" placeholder="https://... або оберіть файл">
                <button type="button" class="former-name-upload-btn" title="Завантажити логотип з комп'ютера">
                  <i class="bi bi-upload"></i>
                </button>
                <input type="file" class="former-name-file-input" accept="image/png,image/jpeg,image/webp,image/svg+xml,image/avif" style="display: none;">
              </div>
            </div>
          </div>
        </div>
      </div>
    `).join('');

    formerNamesListEl.querySelectorAll('.former-name-input').forEach(input => {
      input.addEventListener('input', (e) => {
        const card = e.target.closest('.former-name-card');
        const idx = parseInt(card.dataset.index, 10);
        if (formerNamesList[idx]) formerNamesList[idx].name = e.target.value;
      });
    });

    formerNamesListEl.querySelectorAll('.former-name-date-input').forEach(input => {
      input.addEventListener('change', (e) => {
        const card = e.target.closest('.former-name-card');
        const idx = parseInt(card.dataset.index, 10);
        if (formerNamesList[idx]) formerNamesList[idx].renamed_at = e.target.value;
      });
    });

    formerNamesListEl.querySelectorAll('.former-name-logo-input').forEach(input => {
      input.addEventListener('input', (e) => {
        const card = e.target.closest('.former-name-card');
        const idx = parseInt(card.dataset.index, 10);
        const val = e.target.value.trim();
        if (formerNamesList[idx]) {
          formerNamesList[idx].logo = val;
          const previewEl = card.querySelector('.former-name-logo-preview');
          if (previewEl) {
            previewEl.innerHTML = val
              ? `<img src="${escapeAttr(val)}" alt="Лого" class="former-name-logo-img"><div class="former-name-logo-preview-overlay"><i class="bi bi-camera-fill"></i></div>`
              : `<i class="bi bi-image"></i><div class="former-name-logo-preview-overlay"><i class="bi bi-camera-fill"></i></div>`;
          }
        }
      });
    });

    // File upload & drag-drop handling for each card
    formerNamesListEl.querySelectorAll('.former-name-card').forEach(card => {
      const idx = parseInt(card.dataset.index, 10);
      const fileInput = card.querySelector('.former-name-file-input');
      const uploadBtn = card.querySelector('.former-name-upload-btn');
      const previewBox = card.querySelector('.former-name-logo-preview');
      const urlInput = card.querySelector('.former-name-logo-input');

      const doUpload = async (file) => {
        if (!file) return;
        if (uploadBtn) {
          uploadBtn.disabled = true;
          uploadBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i>';
        }
        try {
          const fd = new FormData();
          fd.append('file', file);
          fd.append('folder', 'teams');
          const res = await Api.adminUploadImage(fd);
          if (res && res.url) {
            if (formerNamesList[idx]) formerNamesList[idx].logo = res.url;
            if (urlInput) urlInput.value = res.url;
            if (previewBox) {
              previewBox.innerHTML = `
                <img src="${escapeAttr(res.url)}" alt="Лого" class="former-name-logo-img">
                <div class="former-name-logo-preview-overlay"><i class="bi bi-camera-fill"></i></div>
              `;
            }
            showToast('Логотип бренду успішно завантажено!', 'success');
          }
        } catch (err) {
          showToast(`Помилка завантаження: ${err.message}`, 'error');
        } finally {
          if (uploadBtn) {
            uploadBtn.disabled = false;
            uploadBtn.innerHTML = '<i class="bi bi-upload"></i>';
          }
          if (fileInput) fileInput.value = '';
        }
      };

      if (uploadBtn && fileInput) {
        uploadBtn.addEventListener('click', () => fileInput.click());
      }
      if (previewBox && fileInput) {
        previewBox.addEventListener('click', () => fileInput.click());

        previewBox.addEventListener('dragover', (e) => {
          e.preventDefault();
          previewBox.classList.add('drag-over');
        });
        previewBox.addEventListener('dragleave', () => {
          previewBox.classList.remove('drag-over');
        });
        previewBox.addEventListener('drop', (e) => {
          e.preventDefault();
          previewBox.classList.remove('drag-over');
          if (e.dataTransfer?.files?.length) {
            doUpload(e.dataTransfer.files[0]);
          }
        });
      }
      if (fileInput) {
        fileInput.addEventListener('change', (e) => {
          if (e.target.files?.length) {
            doUpload(e.target.files[0]);
          }
        });
      }
    });

    formerNamesListEl.querySelectorAll('.former-name-remove-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const idx = parseInt(e.currentTarget.dataset.index, 10);
        formerNamesList.splice(idx, 1);
        renderFormerNames();
      });
    });
  }

  if (addFormerNameBtn) {
    addFormerNameBtn.addEventListener('click', () => {
      formerNamesList.push({ name: '', renamed_at: '', logo: '' });
      renderFormerNames();
      const lastInput = formerNamesListEl.querySelector('.former-name-card:last-child .former-name-input');
      if (lastInput) lastInput.focus();
    });
  }

  renderFormerNames();

  // --- Team Lineage Relations (Parents & Children) ---
  let parentRelationsList = Array.isArray(team.parent_relations)
    ? team.parent_relations.map(r => ({
        id: r.id,
        related_team_id: r.related_team_id,
        related_team_name: r.related_team_name || '',
        related_team_logo: r.related_team_logo || '',
        relation_type: r.relation_type || 'spin_off',
        relation_date: r.relation_date ? String(r.relation_date).split('T')[0] : '',
        description: r.description || ''
      }))
    : [];

  let childRelationsList = Array.isArray(team.child_relations)
    ? team.child_relations.map(r => ({
        id: r.id,
        related_team_id: r.related_team_id,
        related_team_name: r.related_team_name || '',
        related_team_logo: r.related_team_logo || '',
        relation_type: r.relation_type || 'spin_off',
        relation_date: r.relation_date ? String(r.relation_date).split('T')[0] : '',
        description: r.description || ''
      }))
    : [];

  const parentRelationsListEl = modal.querySelector('#teamParentRelationsList');
  const childRelationsListEl = modal.querySelector('#teamChildRelationsList');
  const addParentRelationBtn = modal.querySelector('#addParentRelationBtn');
  const addChildRelationBtn = modal.querySelector('#addChildRelationBtn');

  const updateRelationsCount = () => {
    if (relationsCountBadge) {
      relationsCountBadge.textContent = parentRelationsList.length + childRelationsList.length;
    }
  };

  const RELATION_TYPE_OPTIONS = [
    { value: 'spin_off', label: 'Відокремлення (spin_off)' },
    { value: 'split', label: 'Розкол / поділ (split)' },
    { value: 'successor', label: 'Правонаступниця (successor)' },
    { value: 'merge', label: 'Злиття (merge)' }
  ];

  let parentRelationAbort = null;
  let childRelationAbort = null;

  function renderRelationSection(listEl, list, isParent) {
    if (!listEl) return;
    if (isParent) {
      if (parentRelationAbort) parentRelationAbort.abort();
      parentRelationAbort = new AbortController();
    } else {
      if (childRelationAbort) childRelationAbort.abort();
      childRelationAbort = new AbortController();
    }
    const sectionSignal = isParent ? parentRelationAbort.signal : childRelationAbort.signal;
    signal?.addEventListener('abort', () => {
      if (isParent) parentRelationAbort?.abort();
      else childRelationAbort?.abort();
    }, { once: true });
    if (!list.length) {
      listEl.innerHTML = `
        <div class="former-names-empty-state">
          <div class="former-names-empty-icon">
            <i class="bi ${isParent ? 'bi-arrow-up-right-circle' : 'bi-arrow-down-right-circle'}"></i>
          </div>
          <div class="former-names-empty-text">
            <strong>${isParent ? 'Батьківських команд не вказано' : 'Дочірніх команд не вказано'}</strong>
            <span>${isParent ? 'Додайте команду, від якої походить або відокремилася ця команда.' : 'Додайте команду, яка утворилася внаслідок розколу чи відокремлення.'}</span>
          </div>
        </div>
      `;
      return;
    }

    listEl.innerHTML = list.map((item, idx) => `
      <div class="former-name-card relation-card" data-index="${idx}">
        <div class="former-name-card-header">
          <div class="former-name-card-badge">
            <i class="bi ${isParent ? 'bi-arrow-up-right' : 'bi-arrow-down-right'}"></i>
            <span>${isParent ? 'Батьківська команда' : 'Дочірня команда'} #${idx + 1}</span>
          </div>
          <button type="button" class="former-name-remove-btn relation-remove-btn" data-index="${idx}" title="Видалити цей зв'язок">
            <i class="bi bi-trash3"></i>
            <span>Видалити</span>
          </button>
        </div>
        <div class="former-name-card-body">
          <div class="former-name-fields-grid relation-fields-grid">
            <div class="former-name-field">
              <label class="former-name-field-label">Пов'язана команда <span class="required-star">*</span></label>
              ${item.related_team_id ? `
                <div class="relation-selected-team-box">
                  <div class="relation-selected-team-info">
                    ${item.related_team_logo 
                      ? `<img src="${escapeAttr(item.related_team_logo)}" class="relation-team-mini-logo" alt="">`
                      : '<i class="bi bi-people relation-team-placeholder-icon"></i>'
                    }
                    <span class="relation-team-mini-name">${escapeHtml(item.related_team_name || `ID: #${item.related_team_id}`)}</span>
                  </div>
                  <button type="button" class="relation-change-team-btn" data-index="${idx}">Змінити</button>
                </div>
              ` : `
                <div class="searchable-picker relation-team-picker" data-index="${idx}">
                  <input type="text" class="ui-input relation-team-search-input" placeholder="Почніть вводити назву команди...">
                  <div class="picker-dropdown is-hidden relation-team-dropdown"></div>
                </div>
              `}
            </div>

            <div class="former-name-field">
              <label class="former-name-field-label">Тип зв'язку</label>
              <select class="ui-select relation-type-select">
                ${RELATION_TYPE_OPTIONS.map(opt => `
                  <option value="${opt.value}" ${item.relation_type === opt.value ? 'selected' : ''}>${opt.label}</option>
                `).join('')}
              </select>
            </div>

            <div class="former-name-field">
              <label class="former-name-field-label">Дата події</label>
              <input type="date" class="ui-input mono-num relation-date-input" value="${escapeAttr(item.relation_date || '')}">
            </div>

            <div class="former-name-field relation-desc-field">
              <label class="former-name-field-label">Примітка / Опис (опціонально)</label>
              <input type="text" class="ui-input relation-desc-input" value="${escapeAttr(item.description || '')}" placeholder="Наприклад: Команда заснована частиною колишніх даберів...">
            </div>
          </div>
        </div>
      </div>
    `).join('');

    // Attach listeners
    listEl.querySelectorAll('.relation-remove-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const idx = parseInt(e.currentTarget.dataset.index, 10);
        list.splice(idx, 1);
        renderRelationSection(listEl, list, isParent);
        updateRelationsCount();
      });
    });

    listEl.querySelectorAll('.relation-change-team-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const idx = parseInt(e.currentTarget.dataset.index, 10);
        if (list[idx]) {
          list[idx].related_team_id = null;
          list[idx].related_team_name = '';
          list[idx].related_team_logo = '';
          renderRelationSection(listEl, list, isParent);
        }
      });
    });

    listEl.querySelectorAll('.relation-type-select').forEach(select => {
      select.addEventListener('change', (e) => {
        const card = e.target.closest('.relation-card');
        const idx = parseInt(card.dataset.index, 10);
        if (list[idx]) list[idx].relation_type = e.target.value;
      });
    });

    listEl.querySelectorAll('.relation-date-input').forEach(input => {
      input.addEventListener('change', (e) => {
        const card = e.target.closest('.relation-card');
        const idx = parseInt(card.dataset.index, 10);
        if (list[idx]) list[idx].relation_date = e.target.value;
      });
    });

    listEl.querySelectorAll('.relation-desc-input').forEach(input => {
      input.addEventListener('input', (e) => {
        const card = e.target.closest('.relation-card');
        const idx = parseInt(card.dataset.index, 10);
        if (list[idx]) list[idx].description = e.target.value;
      });
    });

    // Searchable pickers for new relation teams
    listEl.querySelectorAll('.relation-team-picker').forEach(picker => {
      const idx = parseInt(picker.dataset.index, 10);
      const searchInput = picker.querySelector('.relation-team-search-input');
      const dropdown = picker.querySelector('.relation-team-dropdown');
      if (!searchInput || !dropdown) return;

      let debounceTimer = null;
      searchInput.addEventListener('input', () => {
        clearTimeout(debounceTimer);
        const q = searchInput.value.trim();
        if (!q) {
          dropdown.classList.add('is-hidden');
          dropdown.innerHTML = '';
          return;
        }

        debounceTimer = setTimeout(async () => {
          try {
            const res = await Api.search(q, 'team', 6);
            const teamsFound = (res?.teams || res?.results || []).filter(t => Number(t.id) !== Number(team.id));
            if (!teamsFound.length) {
              dropdown.innerHTML = '<div class="picker-empty-message">Команд не знайдено</div>';
            } else {
              dropdown.innerHTML = teamsFound.map(t => `
                <div class="picker-item" data-id="${t.id}" data-name="${escapeAttr(t.title)}" data-logo="${escapeAttr(t.image || '')}">
                  ${t.image 
                    ? `<img src="${escapeAttr(t.image)}" class="picker-item-logo" alt="">` 
                    : '<i class="bi bi-people picker-item-placeholder-icon"></i>'
                  }
                  <div class="picker-item-details">
                    <div class="picker-item-title">${escapeAttr(t.title)}</div>
                    <div class="picker-item-subtitle">ID: #${t.id}</div>
                  </div>
                </div>
              `).join('');

              dropdown.querySelectorAll('.picker-item').forEach(itemEl => {
                itemEl.addEventListener('click', () => {
                  if (list[idx]) {
                    list[idx].related_team_id = parseInt(itemEl.dataset.id, 10);
                    list[idx].related_team_name = itemEl.dataset.name;
                    list[idx].related_team_logo = itemEl.dataset.logo || null;
                    renderRelationSection(listEl, list, isParent);
                    updateRelationsCount();
                  }
                });
              });
            }
            dropdown.classList.remove('is-hidden');
          } catch (err) {
            dropdown.innerHTML = `<div class="picker-error-message">Помилка: ${escapeAttr(err.message)}</div>`;
            dropdown.classList.remove('is-hidden');
          }
        }, 200);
      });

      const onRelDocClick = (e) => {
        if (!picker.isConnected) {
          document.removeEventListener('click', onRelDocClick);
          return;
        }
        if (!e.target.closest(`.relation-team-picker[data-index="${idx}"]`)) {
          dropdown.classList.add('is-hidden');
        }
      };
      document.addEventListener('click', onRelDocClick, { signal: sectionSignal });
    });
  }

  if (addParentRelationBtn) {
    addParentRelationBtn.addEventListener('click', () => {
      parentRelationsList.push({
        related_team_id: null,
        related_team_name: '',
        related_team_logo: null,
        relation_type: 'spin_off',
        relation_date: '',
        description: ''
      });
      renderRelationSection(parentRelationsListEl, parentRelationsList, true);
      updateRelationsCount();
    });
  }

  if (addChildRelationBtn) {
    addChildRelationBtn.addEventListener('click', () => {
      childRelationsList.push({
        related_team_id: null,
        related_team_name: '',
        related_team_logo: null,
        relation_type: 'spin_off',
        relation_date: '',
        description: ''
      });
      renderRelationSection(childRelationsListEl, childRelationsList, false);
      updateRelationsCount();
    });
  }

  renderRelationSection(parentRelationsListEl, parentRelationsList, true);
  renderRelationSection(childRelationsListEl, childRelationsList, false);
  updateRelationsCount();

  // Team Types Chips
  const teamTypesChipsStrip = modal.querySelector('#teamTypesChipsStrip');
  function renderTeamTypesChips() {
    teamTypesChipsStrip.innerHTML = '';
    const allTypes = Array.from(new Set([...POPULAR_TEAM_TYPES, ...activeTeamTypes]));
    allTypes.forEach(typeName => {
      const isSelected = activeTeamTypes.some(t => t.toLowerCase() === typeName.toLowerCase());
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `role-toggle-chip ${isSelected ? 'active' : ''}`;
      chip.innerHTML = `<i class="bi ${isSelected ? 'bi-check2' : 'bi-plus'}"></i> <span>${escapeAttr(typeName)}</span>`;
      chip.addEventListener('click', () => {
        if (isSelected) {
          activeTeamTypes = activeTeamTypes.filter(t => t.toLowerCase() !== typeName.toLowerCase());
        } else {
          activeTeamTypes.push(typeName);
        }
        renderTeamTypesChips();
      });
      teamTypesChipsStrip.appendChild(chip);
    });
  }
  renderTeamTypesChips();

  // Activities Chips
  const teamActivitiesChipsStrip = modal.querySelector('#teamActivitiesChipsStrip');
  function renderActivitiesChips() {
    teamActivitiesChipsStrip.innerHTML = '';
    const allActs = Array.from(new Set([...POPULAR_ACTIVITIES, ...activeActivities]));
    allActs.forEach(actName => {
      const isSelected = activeActivities.some(a => a.toLowerCase() === actName.toLowerCase());
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `role-toggle-chip ${isSelected ? 'active' : ''}`;
      chip.innerHTML = `<i class="bi ${isSelected ? 'bi-check2' : 'bi-plus'}"></i> <span>${escapeAttr(actName)}</span>`;
      chip.addEventListener('click', () => {
        if (isSelected) {
          activeActivities = activeActivities.filter(a => a.toLowerCase() !== actName.toLowerCase());
        } else {
          activeActivities.push(actName);
        }
        renderActivitiesChips();
      });
      teamActivitiesChipsStrip.appendChild(chip);
    });
  }
  renderActivitiesChips();

  // --- Image Handling: Logo ---
  const logoUrlInput = modal.querySelector('#teamLogoUrl');
  const logoFileInput = modal.querySelector('#teamLogoFileInput');
  const uploadLogoBtn = modal.querySelector('#uploadLogoBtn');
  const removeLogoBtn = modal.querySelector('#removeLogoBtn');
  const logoPreviewBox = modal.querySelector('#teamLogoPreviewBox');

  function updateLogoPreview(url) {
    currentLogo = url || '';
    logoUrlInput.value = currentLogo;
    if (currentLogo) {
      logoPreviewBox.innerHTML = `<img src="${escapeAttr(currentLogo)}" alt="Логотип" id="teamLogoPreviewImg">`;
      removeLogoBtn.style.display = 'inline-flex';
    } else {
      logoPreviewBox.innerHTML = `<i class="bi bi-people-fill" id="teamLogoPlaceholder"></i>`;
      removeLogoBtn.style.display = 'none';
    }
  }

  logoUrlInput.addEventListener('input', () => {
    updateLogoPreview(logoUrlInput.value.trim());
  });

  async function handleLogoUpload(file) {
    if (!file) return;

    uploadLogoBtn.disabled = true;
    uploadLogoBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> <span>Завантаження...</span>';

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('folder', 'teams');

      const res = await Api.adminUploadImage(formData);
      updateLogoPreview(res.url);
      showToast('Логотип успішно завантажено!', 'success');
    } catch (err) {
      showToast(`Помилка завантаження логотипу: ${err.message}`, 'error');
    } finally {
      uploadLogoBtn.disabled = false;
      uploadLogoBtn.innerHTML = '<i class="bi bi-upload"></i> <span>Завантажити логотип</span>';
      logoFileInput.value = '';
    }
  }

  uploadLogoBtn.addEventListener('click', () => {
    logoFileInput.click();
  });

  teamLogoPreviewBox.addEventListener('click', (e) => {
    if (e.target.tagName !== 'BUTTON' && !e.target.closest('button')) {
      logoFileInput.click();
    }
  });

  logoFileInput.addEventListener('change', () => {
    handleLogoUpload(logoFileInput.files[0]);
  });

  initImageDropZone(teamLogoPreviewBox, handleLogoUpload);

  removeLogoBtn.addEventListener('click', () => {
    updateLogoPreview('');
  });

  // --- Image Handling: Cover ---
  const coverUrlInput = modal.querySelector('#teamCoverUrl');
  const coverFileInput = modal.querySelector('#teamCoverFileInput');
  const uploadCoverBtn = modal.querySelector('#uploadTeamCoverBtn');
  const removeCoverBtn = modal.querySelector('#removeTeamCoverBtn');
  const coverPreviewBox = modal.querySelector('#teamCoverPreviewBox');

  function updateCoverPreview(url) {
    currentCover = url || '';
    coverUrlInput.value = currentCover;
    if (currentCover) {
      coverPreviewBox.innerHTML = `<img src="${escapeAttr(currentCover)}" alt="Обкладинка" id="teamCoverPreviewImg">`;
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
      formData.append('folder', 'teams');

      const res = await Api.adminUploadImage(formData);
      updateCoverPreview(res.url);
      showToast('Обкладинку команди успішно завантажено!', 'success');
    } catch (err) {
      showToast(`Помилка завантаження обкладинки: ${err.message}`, 'error');
    } finally {
      uploadCoverBtn.disabled = false;
      uploadCoverBtn.innerHTML = '<i class="bi bi-upload"></i> <span>Завантажити банер</span>';
      coverFileInput.value = '';
    }
  }

  uploadCoverBtn.addEventListener('click', () => {
    coverFileInput.click();
  });

  teamCoverPreviewBox.addEventListener('click', (e) => {
    if (e.target.tagName !== 'BUTTON' && !e.target.closest('button')) {
      coverFileInput.click();
    }
  });

  coverFileInput.addEventListener('change', () => {
    handleCoverUpload(coverFileInput.files[0]);
  });

  initImageDropZone(teamCoverPreviewBox, handleCoverUpload);

  removeCoverBtn.addEventListener('click', () => {
    updateCoverPreview('');
  });

  // --- Members Searchable Picker ---
  const selectedMembersBox = modal.querySelector('#teamSelectedMembersBox');
  const memberSearchInput = modal.querySelector('#teamMemberSearchInput');
  const memberDropdown = modal.querySelector('#teamMemberDropdown');
  const memberSuggestionsWrap = modal.querySelector('#teamMemberSuggestionsWrap');
  const memberSuggestionsList = modal.querySelector('#teamMemberSuggestionsList');
  const toggleMemberSuggestionsBtn = modal.querySelector('#toggleMemberSuggestionsBtn');
  const INITIAL_SUGGESTIONS_LIMIT = 12;

  function updateCollaboratorSuggestions() {
    if (!memberSuggestionsWrap || !memberSuggestionsList) return;
    const selectedIds = new Set(selectedMembers.map((m) => m.id));
    const available = teamCollaborators.filter((c) => !selectedIds.has(c.id));

    if (!available.length) {
      memberSuggestionsWrap.style.display = 'none';
      memberSuggestionsList.innerHTML = '';
      return;
    }

    memberSuggestionsWrap.style.display = 'flex';
    const visible = showAllMemberSuggestions ? available : available.slice(0, INITIAL_SUGGESTIONS_LIMIT);

    memberSuggestionsList.innerHTML = visible.map((c) => {
      const count = Number(c.works_count || 0).toLocaleString('uk-UA');
      return `
        <div class="member-suggestion-chip">
          <span class="member-suggestion-name" title="${escapeAttr(c.name)}">${escapeHtml(c.name)}</span>
          <span class="member-suggestion-count mono-num" title="Кількість спільних релізів">${count}</span>
          <div class="member-suggestion-actions">
            <button type="button" class="chip-status-toggle-btn is-current member-suggestion-add-btn" data-id="${c.id}" data-current="true" title="Додати ${escapeAttr(c.name)} як активного учасника">
              <i class="bi bi-plus-lg" aria-hidden="true"></i> Учасник
            </button>
            <button type="button" class="chip-status-toggle-btn is-former member-suggestion-add-btn" data-id="${c.id}" data-current="false" title="Додати ${escapeAttr(c.name)} як колишнього учасника">
              <i class="bi bi-clock-history" aria-hidden="true"></i> Колишній
            </button>
          </div>
        </div>
      `;
    }).join('');

    memberSuggestionsList.querySelectorAll('.member-suggestion-add-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = parseInt(btn.dataset.id, 10);
        const isCurrent = btn.dataset.current === 'true';
        const collab = teamCollaborators.find((c) => c.id === pid);
        if (collab && !selectedMembers.some((m) => m.id === pid)) {
          selectedMembers.push({
            id: collab.id,
            name: collab.name,
            avatar: collab.avatar || null,
            is_current: isCurrent,
          });
          updateSelectedMembers();
        }
      });
    });

    if (toggleMemberSuggestionsBtn) {
      if (available.length > INITIAL_SUGGESTIONS_LIMIT) {
        toggleMemberSuggestionsBtn.style.display = 'inline-flex';
        toggleMemberSuggestionsBtn.innerHTML = showAllMemberSuggestions
          ? 'Згорнути'
          : `Показати всіх (<span class="mono-num">${available.length.toLocaleString('uk-UA')}</span>)`;
      } else {
        toggleMemberSuggestionsBtn.style.display = 'none';
      }
    }
  }

  if (toggleMemberSuggestionsBtn) {
    toggleMemberSuggestionsBtn.addEventListener('click', () => {
      showAllMemberSuggestions = !showAllMemberSuggestions;
      updateCollaboratorSuggestions();
    });
  }

  function updateSelectedMembers() {
    membersCountBadge.textContent = selectedMembers.length;
    if (selectedMembers.length === 0) {
      selectedMembersBox.innerHTML = '<span class="member-empty-hint">Учасників не додано</span>';
      updateCollaboratorSuggestions();
      return;
    }

    selectedMembersBox.innerHTML = selectedMembers.map((m, idx) => {
      const isCur = m.is_current !== false;
      return `
        <div class="picker-chip ${isCur ? 'is-current' : 'is-former'}">
          <i class="bi bi-person" aria-hidden="true"></i>
          <span>${escapeAttr(m.name)}</span>
          <button type="button" class="chip-status-toggle-btn ${isCur ? 'is-current' : 'is-former'}" data-index="${idx}" title="${isCur ? 'Активний учасник (натисніть, щоб позначити колишнім)' : 'Колишній учасник (натисніть, щоб зробити активним)'}">
            ${isCur ? '<i class="bi bi-check2" aria-hidden="true"></i> Активний' : '<i class="bi bi-clock-history" aria-hidden="true"></i> Колишній'}
          </button>
          <button type="button" class="picker-chip-remove" data-index="${idx}" title="Прибрати зі складу">
            <i class="bi bi-x-circle-fill" aria-hidden="true"></i>
          </button>
        </div>
      `;
    }).join('');

    selectedMembersBox.querySelectorAll('.chip-status-toggle-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.index, 10);
        if (selectedMembers[idx]) {
          selectedMembers[idx].is_current = selectedMembers[idx].is_current === false ? true : false;
          updateSelectedMembers();
        }
      });
    });

    selectedMembersBox.querySelectorAll('.picker-chip-remove').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.index, 10);
        selectedMembers.splice(idx, 1);
        updateSelectedMembers();
      });
    });

    updateCollaboratorSuggestions();
  }

  updateSelectedMembers();

  if (memberSearchInput && memberDropdown) {
    let memberDebounce = null;
    memberSearchInput.addEventListener('input', () => {
      clearTimeout(memberDebounce);
      const q = memberSearchInput.value.trim();
      if (!q) {
        memberDropdown.classList.add('is-hidden');
        memberDropdown.innerHTML = '';
        return;
      }

      memberDebounce = setTimeout(async () => {
        try {
          const res = await Api.search(q, 'people', 8);
          const items = res?.people || res?.results || [];

          let html = '';
          if (items.length) {
            html += items.map(item => `
              <div class="picker-item" data-id="${item.id}" data-name="${escapeAttr(item.title)}">
                ${item.image 
                  ? `<img src="${escapeAttr(item.image)}" class="picker-item-logo" alt="">` 
                  : '<i class="bi bi-person picker-item-placeholder-icon"></i>'
                }
                <div class="picker-item-details">
                  <div class="picker-item-title">${escapeAttr(item.title)}</div>
                  <div class="picker-item-subtitle">${item.subtitle ? escapeAttr(item.subtitle) : `ID: #${item.id}`}</div>
                </div>
              </div>
            `).join('');
          }

          const exactMatch = items.some(item => item.title.trim().toLowerCase() === q.toLowerCase());
          if (!exactMatch) {
            html += `
              <div class="picker-create-item" id="quickCreateTeamMemberBtn" data-name="${escapeAttr(q)}">
                <div class="picker-create-item-content">
                  <i class="bi bi-person-plus picker-create-icon"></i>
                  <span>Створити людину «<strong>${escapeAttr(q)}</strong>»</span>
                </div>
                <span class="ui-btn small primary picker-create-btn">Швидке створення</span>
              </div>
            `;
          }

          memberDropdown.innerHTML = html;

          memberDropdown.querySelectorAll('.picker-item').forEach(itemEl => {
            itemEl.addEventListener('click', () => {
              const pid = parseInt(itemEl.dataset.id, 10);
              const pname = itemEl.dataset.name;
              if (!selectedMembers.some(m => m.id === pid)) {
                selectedMembers.push({ id: pid, name: pname, is_current: true });
                updateSelectedMembers();
              }
              memberSearchInput.value = '';
              memberDropdown.classList.add('is-hidden');
              memberDropdown.innerHTML = '';
            });
          });

          const createBtn = memberDropdown.querySelector('#quickCreateTeamMemberBtn');
          if (createBtn) {
            createBtn.addEventListener('click', async (e) => {
              e.stopPropagation();
              const personName = createBtn.dataset.name;
              if (!personName) return;

              if (!isAdminAuthenticated()) {
                const auth = await promptAdminLogin();
                if (!auth) return;
              }

              createBtn.innerHTML = '<span style="font-size: 12px; color: var(--text-secondary);"><i class="bi bi-arrow-repeat spin"></i> Створення «' + escapeAttr(personName) + '»...</span>';

              try {
                const newRes = await Api.adminCreatePerson({
                  name: personName,
                });
                const createdPerson = newRes.person;
                if (!selectedMembers.some(m => m.id === createdPerson.id)) {
                  selectedMembers.push({
                    id: createdPerson.id,
                    name: createdPerson.name,
                    is_current: true,
                  });
                  updateSelectedMembers();
                }
                memberSearchInput.value = '';
                memberDropdown.classList.add('is-hidden');
                memberDropdown.innerHTML = '';
                showToast(`Людину «${createdPerson.name}» створено та додано до складу!`, 'success');
              } catch (err) {
                showToast(`Помилка швидкого створення людини: ${err.message}`, 'error');
                createBtn.innerHTML = `
                  <div class="picker-create-item-content">
                    <i class="bi bi-person-plus picker-create-icon"></i>
                    <span>Створити людину «<strong>${escapeAttr(personName)}</strong>»</span>
                  </div>
                  <span class="ui-btn small primary picker-create-btn">Швидке створення</span>
                `;
              }
            });
          }

          memberDropdown.classList.remove('is-hidden');
        } catch (err) {
          memberDropdown.innerHTML = `<div class="picker-error-message">Помилка: ${escapeAttr(err.message)}</div>`;
          memberDropdown.classList.remove('is-hidden');
        }
      }, 250);
    });

    document.addEventListener('click', (e) => {
      if (!memberDropdown.isConnected) return;
      if (!e.target.closest('#teamMemberPicker')) {
        memberDropdown.classList.add('is-hidden');
      }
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

    const nameVal = modal.querySelector('#teamNameInput').value.trim();
    if (!nameVal) {
      showToast('Вкажіть назву команди', 'error');
      return;
    }

    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> <span>Збереження...</span>';
    }

    const foundedRaw = modal.querySelector('#teamFoundedInput').value.trim();
    let foundedVal = foundedRaw || null;
    if (foundedVal && /^\d{4}$/.test(foundedVal)) {
      foundedVal = `${foundedVal}-01-01`;
    }

    const stoppedAtRaw = modal.querySelector('#teamStoppedAtInput')?.value.trim() || '';
    let stoppedAtVal = stoppedAtRaw || null;
    if (stoppedAtVal && /^\d{4}$/.test(stoppedAtVal)) {
      stoppedAtVal = `${stoppedAtVal}-01-01`;
    }

    const payload = {
      name: nameVal,
      altname: altnamesInput ? altnamesInput.getTags() : [],
      status: modal.querySelector('#teamStatusSelect').value,
      founded: foundedVal,
      stopped_at: stoppedAtVal,
      type_team: activeTeamTypes,
      type_activity: activeActivities,
      logo: currentLogo || null,
      cover: currentCover || null,
      site: modal.querySelector('#teamSite').value.trim() || null,
      anitube: modal.querySelector('#teamAnitube').value.trim() || null,
      tg: modal.querySelector('#teamTg').value.trim() || null,
      tg_video: modal.querySelector('#teamTgVideo').value.trim() || null,
      youtube: modal.querySelector('#teamYoutube').value.trim() || null,
      tiktok: modal.querySelector('#teamTiktok').value.trim() || null,
      member_ids: selectedMembers.filter(m => m.is_current !== false).map(m => m.id),
      former_member_ids: selectedMembers.filter(m => m.is_current === false).map(m => m.id),
      former_names: (() => {
        const formerCards = modal.querySelectorAll('.former-name-card');
        if (formerCards.length > 0) {
          const list = [];
          formerCards.forEach(card => {
            const n = card.querySelector('.former-name-input')?.value.trim() || '';
            const d = card.querySelector('.former-name-date-input')?.value.trim() || '';
            const l = card.querySelector('.former-name-logo-input')?.value.trim() || '';
            if (n && d) {
              list.push({ name: n, renamed_at: d, logo: l || null });
            }
          });
          return list;
        }
        return formerNamesList
          .filter(fn => fn.name && fn.name.trim() && fn.renamed_at && fn.renamed_at.trim())
          .map(fn => ({
            name: fn.name.trim(),
            renamed_at: fn.renamed_at.trim(),
            logo: fn.logo && fn.logo.trim() ? fn.logo.trim() : null
          }));
      })(),
      parent_relations: parentRelationsList
        .filter(r => r.related_team_id)
        .map(r => ({
          related_team_id: Number(r.related_team_id),
          relation_type: r.relation_type || 'spin_off',
          relation_date: r.relation_date ? String(r.relation_date).split('T')[0] : null,
          description: r.description ? r.description.trim() : null
        })),
      child_relations: childRelationsList
        .filter(r => r.related_team_id)
        .map(r => ({
          related_team_id: Number(r.related_team_id),
          relation_type: r.relation_type || 'spin_off',
          relation_date: r.relation_date ? String(r.relation_date).split('T')[0] : null,
          description: r.description ? r.description.trim() : null
        })),
    };

    try {
      const res = await Api.adminUpdateTeam(team.id, payload);
      forceClose();
      showToast(`Дані команди «${res.team.name}» успішно оновлено!`, 'success');
      if (typeof onSaved === 'function') {
        onSaved(res.team);
      }
    } catch (err) {
      showToast(`Помилка збереження команди: ${err.message}`, 'error');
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
