/**
 * Admin Team Tab View
 * Handles team creation, rebranding history (former names), and media uploads.
 */

import { Api } from '../../api.js';
import { TEAM_STATUSES, TEAM_TYPES } from '../../helpers/metaOptions.js';
import { initImageDropZone, showToast } from '../../components/animeForm.js';
import { escapeHtml } from '../../helpers/html.js';
import { escapeAttr, parseCommaList } from '../../helpers/formUtils.js';

export function renderTeamTab(container) {
  let currentLogo = '';
  let currentCover = '';

  function showAlert(message, type = 'success', link = null) {
    showToast(message, type, link);
  }

  container.innerHTML = `
    <div class="admin-section-header">
      <h2 class="admin-section-title">Створення команди</h2>
      <p class="admin-section-desc">Додайте нову студію озвучення чи перекладу до каталогу VOC-ALL</p>
    </div>

    <form id="teamCreateForm" class="admin-form">
      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="teamName">Назва команди<span class="form-label-required">*</span></label>
          <input type="text" id="teamName" class="ui-input" required placeholder="Наприклад: BambooUA">
        </div>
        <div class="form-group">
          <label class="form-label" for="teamAltname">Альтернативні назви (через кому)</label>
          <input type="text" id="teamAltname" class="ui-input" placeholder="Бамбу, Bamboo UA">
        </div>
      </div>

      <div class="form-row">
        <div class="form-group" style="flex: 1;">
          <label class="form-label" for="teamStatus">Статус команди</label>
          <select id="teamStatus" class="ui-select">
            ${TEAM_STATUSES.map(st => `
              <option value="${st}" ${st === 'Активна' ? 'selected' : ''}>${st}</option>
            `).join('')}
          </select>
        </div>
        <div class="form-group" style="flex: 1;">
          <label class="form-label" for="teamFounded">Дата заснування</label>
          <input type="date" id="teamFounded" class="ui-input">
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Тип команди (оберіть один або декілька)</label>
        <div id="createTeamTypeChips" class="admin-chips-wrap"></div>
      </div>

      <!-- Former Names (Rebranding History) -->
      <div class="form-group former-names-group">
        <div class="former-names-header-row">
          <div class="former-names-title-wrap">
            <label class="form-label"><i class="bi bi-clock-history"></i> Колишні назви команди (історія змін)</label>
            <span class="former-names-subtitle">Історія ребрендингу для релізів</span>
          </div>
          <button type="button" class="former-names-add-btn" id="createTeamAddFormerNameBtn">
            <i class="bi bi-plus-lg"></i>
            <span>Додати колишню назву</span>
          </button>
        </div>
        <p class="former-names-hint">Вкажіть назви, які команда носила раніше, та дату перейменування. Релізи до цієї дати автоматично відображатимуться зі старою назвою та її логотипом бренду.</p>
        <div id="createTeamFormerNamesList" class="former-names-list"></div>
      </div>

      <!-- Images section: Logo and Cover -->
      <div class="form-row" style="gap: 20px; align-items: flex-start;">
        <!-- Logo Card -->
        <div class="image-upload-card" style="flex: 1;">
          <div class="image-upload-header">
            <div class="image-upload-title"><i class="bi bi-people-fill"></i> Логотип команди</div>
            <span class="image-upload-hint">Квадратне або кругле фото. Клікніть або перетягніть файл сюди</span>
          </div>
          <div class="image-upload-body">
            <div class="image-preview-circle" id="createTeamLogoPreviewBox" title="Клікніть для вибору файлу або перетягніть зображення">
              <i class="bi bi-people-fill" id="createTeamLogoPlaceholder"></i>
            </div>
            <div class="image-upload-controls">
              <div class="image-upload-btn-row">
                <input type="file" id="createTeamLogoFile" accept="image/*" style="display: none;">
                <button type="button" class="ui-btn" id="createTeamUploadLogoBtn">
                  <i class="bi bi-upload"></i>
                  <span>Завантажити логотип</span>
                </button>
                <button type="button" class="ui-btn danger" id="createTeamRemoveLogoBtn" style="display: none;">
                  <i class="bi bi-trash"></i>
                  <span>Видалити</span>
                </button>
              </div>
              <div class="form-group" style="margin-top: 8px;">
                <label class="form-label" for="teamLogo">Або прямий URL логотипу</label>
                <input type="text" id="teamLogo" class="ui-input" placeholder="https://... або /images/...">
              </div>
            </div>
          </div>
        </div>

        <!-- Cover Card -->
        <div class="image-upload-card" style="flex: 1.5;">
          <div class="image-upload-header">
            <div class="image-upload-title"><i class="bi bi-card-image"></i> Обкладинка (банер команди)</div>
            <span class="image-upload-hint">Горизонтальне фонове зображення. Клікніть або перетягніть файл сюди</span>
          </div>
          <div class="image-upload-body horizontal">
            <div class="image-preview-banner" id="createTeamCoverPreviewBox" title="Клікніть для вибору файлу або перетягніть зображення">
              <div class="banner-empty-text"><i class="bi bi-image"></i> Не встановлено</div>
            </div>
            <div class="image-upload-controls">
              <div class="image-upload-btn-row">
                <input type="file" id="createTeamCoverFile" accept="image/*" style="display: none;">
                <button type="button" class="ui-btn" id="createTeamUploadCoverBtn">
                  <i class="bi bi-upload"></i>
                  <span>Завантажити банер</span>
                </button>
                <button type="button" class="ui-btn danger" id="createTeamRemoveCoverBtn" style="display: none;">
                  <i class="bi bi-trash"></i>
                  <span>Видалити</span>
                </button>
              </div>
              <div class="form-group" style="margin-top: 8px;">
                <label class="form-label" for="teamCover">Або прямий URL обкладинки</label>
                <input type="text" id="teamCover" class="ui-input" placeholder="https://... або /images/...">
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="form-row" style="margin-top: 15px;">
        <div class="form-group">
          <label class="form-label" for="teamSite">Офіційний сайт</label>
          <input type="url" id="teamSite" class="ui-input" placeholder="https://...">
        </div>
        <div class="form-group">
          <label class="form-label" for="teamTg">Telegram канал</label>
          <input type="url" id="teamTg" class="ui-input" placeholder="https://t.me/...">
        </div>
      </div>

      <div class="form-row three-col">
        <div class="form-group">
          <label class="form-label" for="teamYoutube">YouTube</label>
          <input type="url" id="teamYoutube" class="ui-input" placeholder="https://youtube.com/...">
        </div>
        <div class="form-group">
          <label class="form-label" for="teamAnitube">Anitube профіль</label>
          <input type="url" id="teamAnitube" class="ui-input" placeholder="https://anitube.in.ua/...">
        </div>
        <div class="form-group">
          <label class="form-label" for="teamTiktok">TikTok</label>
          <input type="url" id="teamTiktok" class="ui-input" placeholder="https://tiktok.com/@...">
        </div>
      </div>

      <div class="form-actions">
        <button type="reset" class="ui-btn">Очистити</button>
        <button type="submit" id="saveTeamBtn" class="ui-btn primary" title="Створити команду (Ctrl+Enter)">
          <i class="bi bi-check-lg"></i>
          <span>Створити команду</span>
        </button>
      </div>

    </form>
  `;

  let activeTeamTypes = ['Фандаб'];
  const chipsContainer = document.getElementById('createTeamTypeChips');

  function renderTeamTypeChips() {
    if (!chipsContainer) return;
    chipsContainer.innerHTML = '';
    TEAM_TYPES.forEach(typeName => {
      const isSelected = activeTeamTypes.includes(typeName);
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `role-toggle-chip ${isSelected ? 'active' : ''}`;
      chip.innerHTML = `<i class="bi ${isSelected ? 'bi-check2' : 'bi-plus'}"></i> <span>${escapeAttr(typeName)}</span>`;
      chip.addEventListener('click', () => {
        if (isSelected) {
          activeTeamTypes = activeTeamTypes.filter(t => t !== typeName);
        } else {
          activeTeamTypes.push(typeName);
        }
        renderTeamTypeChips();
      });
      chipsContainer.appendChild(chip);
    });
  }
  renderTeamTypeChips();

  // Former Names Repeater for Create Team
  let createTeamFormerNames = [];
  const createTeamFormerNamesList = document.getElementById('createTeamFormerNamesList');
  const createTeamAddFormerNameBtn = document.getElementById('createTeamAddFormerNameBtn');

  function renderCreateTeamFormerNames() {
    if (!createTeamFormerNamesList) return;
    if (createTeamFormerNames.length === 0) {
      createTeamFormerNamesList.innerHTML = `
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
    createTeamFormerNamesList.innerHTML = createTeamFormerNames.map((item, idx) => `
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
              <input type="text" class="former-name-input ui-input" value="${escapeAttr(item.name || '')}" placeholder="Наприклад: Bamboo Voice" required>
            </div>
            <div class="former-name-field">
              <label class="former-name-field-label">Дата зміни назви <span class="required-star">*</span></label>
              <input type="date" class="former-name-date-input ui-input mono-num" value="${escapeAttr(item.renamed_at || '')}" required>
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

    createTeamFormerNamesList.querySelectorAll('.former-name-input').forEach(input => {
      input.addEventListener('input', (e) => {
        const card = e.target.closest('.former-name-card');
        const idx = parseInt(card.dataset.index, 10);
        if (createTeamFormerNames[idx]) createTeamFormerNames[idx].name = e.target.value;
      });
    });
    createTeamFormerNamesList.querySelectorAll('.former-name-date-input').forEach(input => {
      input.addEventListener('change', (e) => {
        const card = e.target.closest('.former-name-card');
        const idx = parseInt(card.dataset.index, 10);
        if (createTeamFormerNames[idx]) createTeamFormerNames[idx].renamed_at = e.target.value;
      });
    });
    createTeamFormerNamesList.querySelectorAll('.former-name-logo-input').forEach(input => {
      input.addEventListener('input', (e) => {
        const card = e.target.closest('.former-name-card');
        const idx = parseInt(card.dataset.index, 10);
        const val = e.target.value.trim();
        if (createTeamFormerNames[idx]) {
          createTeamFormerNames[idx].logo = val;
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
    createTeamFormerNamesList.querySelectorAll('.former-name-card').forEach(card => {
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
            if (createTeamFormerNames[idx]) createTeamFormerNames[idx].logo = res.url;
            if (urlInput) urlInput.value = res.url;
            if (previewBox) {
              previewBox.innerHTML = `
                <img src="${escapeAttr(res.url)}" alt="Лого" class="former-name-logo-img">
                <div class="former-name-logo-preview-overlay"><i class="bi bi-camera-fill"></i></div>
              `;
            }
            showAlert('Логотип бренду успішно завантажено!', 'success');
          }
        } catch (err) {
          showAlert(`Помилка завантаження: ${err.message}`, 'error');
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

    createTeamFormerNamesList.querySelectorAll('.former-name-remove-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const idx = parseInt(e.currentTarget.dataset.index, 10);
        createTeamFormerNames.splice(idx, 1);
        renderCreateTeamFormerNames();
      });
    });
  }

  if (createTeamAddFormerNameBtn) {
    createTeamAddFormerNameBtn.addEventListener('click', () => {
      createTeamFormerNames.push({ name: '', renamed_at: '', logo: '' });
      renderCreateTeamFormerNames();
      const lastInput = createTeamFormerNamesList.querySelector('.former-name-card:last-child .former-name-input');
      if (lastInput) lastInput.focus();
    });
  }
  renderCreateTeamFormerNames();

  // Logo upload and drag-and-drop
  const logoPreviewBox = document.getElementById('createTeamLogoPreviewBox');
  const logoFileInput = document.getElementById('createTeamLogoFile');
  const uploadLogoBtn = document.getElementById('createTeamUploadLogoBtn');
  const removeLogoBtn = document.getElementById('createTeamRemoveLogoBtn');
  const logoUrlInput = document.getElementById('teamLogo');

  function updateLogo(url) {
    currentLogo = url || '';
    if (logoUrlInput) logoUrlInput.value = currentLogo;
    if (logoPreviewBox) {
      if (currentLogo) {
        logoPreviewBox.innerHTML = `<img src="${escapeAttr(currentLogo)}" alt="Логотип" class="image-preview-circle-img">`;
        if (removeLogoBtn) removeLogoBtn.style.display = 'inline-flex';
      } else {
        logoPreviewBox.innerHTML = `<i class="bi bi-people-fill" id="createTeamLogoPlaceholder"></i>`;
        if (removeLogoBtn) removeLogoBtn.style.display = 'none';
      }
    }
  }

  if (logoUrlInput) {
    logoUrlInput.addEventListener('input', () => updateLogo(logoUrlInput.value.trim()));
  }
  if (uploadLogoBtn && logoFileInput) {
    uploadLogoBtn.addEventListener('click', () => logoFileInput.click());
  }
  if (logoPreviewBox && logoFileInput) {
    logoPreviewBox.addEventListener('click', (e) => {
      if (e.target.tagName !== 'BUTTON' && !e.target.closest('button')) {
        logoFileInput.click();
      }
    });
  }

  async function handleLogoUpload(file) {
    if (!file) return;
    if (uploadLogoBtn) {
      uploadLogoBtn.disabled = true;
      uploadLogoBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> Завантаження...';
    }
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('folder', 'teams');
      const res = await Api.adminUploadImage(fd);
      updateLogo(res.url);
      showAlert('Логотип успішно завантажено!', 'success');
    } catch (err) {
      showAlert(`Помилка завантаження логотипу: ${err.message}`, 'error');
    } finally {
      if (uploadLogoBtn) {
        uploadLogoBtn.disabled = false;
        uploadLogoBtn.innerHTML = '<i class="bi bi-upload"></i> <span>Завантажити логотип</span>';
      }
      if (logoFileInput) logoFileInput.value = '';
    }
  }

  if (logoFileInput) {
    logoFileInput.addEventListener('change', () => handleLogoUpload(logoFileInput.files[0]));
  }
  if (logoPreviewBox) {
    initImageDropZone(logoPreviewBox, handleLogoUpload);
  }
  if (removeLogoBtn) {
    removeLogoBtn.addEventListener('click', () => updateLogo(''));
  }

  // Cover upload and drag-and-drop
  const coverPreviewBox = document.getElementById('createTeamCoverPreviewBox');
  const coverFileInput = document.getElementById('createTeamCoverFile');
  const uploadCoverBtn = document.getElementById('createTeamUploadCoverBtn');
  const removeCoverBtn = document.getElementById('createTeamRemoveCoverBtn');
  const coverUrlInput = document.getElementById('teamCover');

  function updateCover(url) {
    currentCover = url || '';
    if (coverUrlInput) coverUrlInput.value = currentCover;
    if (coverPreviewBox) {
      if (currentCover) {
        coverPreviewBox.innerHTML = `<img src="${escapeAttr(currentCover)}" alt="Обкладинка" class="image-preview-banner-img">`;
        if (removeCoverBtn) removeCoverBtn.style.display = 'inline-flex';
      } else {
        coverPreviewBox.innerHTML = `<div class="banner-empty-text"><i class="bi bi-image"></i> Не встановлено</div>`;
        if (removeCoverBtn) removeCoverBtn.style.display = 'none';
      }
    }
  }

  if (coverUrlInput) {
    coverUrlInput.addEventListener('input', () => updateCover(coverUrlInput.value.trim()));
  }
  if (uploadCoverBtn && coverFileInput) {
    uploadCoverBtn.addEventListener('click', () => coverFileInput.click());
  }
  if (coverPreviewBox && coverFileInput) {
    coverPreviewBox.addEventListener('click', (e) => {
      if (e.target.tagName !== 'BUTTON' && !e.target.closest('button')) {
        coverFileInput.click();
      }
    });
  }

  async function handleCoverUpload(file) {
    if (!file) return;
    if (uploadCoverBtn) {
      uploadCoverBtn.disabled = true;
      uploadCoverBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> Завантаження...';
    }
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('folder', 'teams');
      const res = await Api.adminUploadImage(fd);
      updateCover(res.url);
      showAlert('Обкладинку команди успішно завантажено!', 'success');
    } catch (err) {
      showAlert(`Помилка завантаження обкладинки: ${err.message}`, 'error');
    } finally {
      if (uploadCoverBtn) {
        uploadCoverBtn.disabled = false;
        uploadCoverBtn.innerHTML = '<i class="bi bi-upload"></i> <span>Завантажити банер</span>';
      }
      if (coverFileInput) coverFileInput.value = '';
    }
  }

  if (coverFileInput) {
    coverFileInput.addEventListener('change', () => handleCoverUpload(coverFileInput.files[0]));
  }
  if (coverPreviewBox) {
    initImageDropZone(coverPreviewBox, handleCoverUpload);
  }
  if (removeCoverBtn) {
    removeCoverBtn.addEventListener('click', () => updateCover(''));
  }

  const teamForm = document.getElementById('teamCreateForm');
  teamForm.addEventListener('reset', () => {
    createTeamFormerNames = [];
    renderCreateTeamFormerNames();
    setTimeout(() => {
      activeTeamTypes = ['Фандаб'];
      renderTeamTypeChips();
      updateLogo('');
      updateCover('');
    }, 0);
  });

  teamForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const saveBtn = document.getElementById('saveTeamBtn');
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> Збереження...';
    }

    const foundedRaw = document.getElementById('teamFounded').value.trim();
    let foundedVal = foundedRaw || null;
    if (foundedVal && /^\d{4}$/.test(foundedVal)) {
      foundedVal = `${foundedVal}-01-01`;
    }

    const payload = {
      name: document.getElementById('teamName').value.trim(),
      altname: parseCommaList(document.getElementById('teamAltname').value),
      status: document.getElementById('teamStatus').value || 'Активна',
      type_team: activeTeamTypes.length > 0 ? activeTeamTypes : ['Фандаб'],
      founded: foundedVal,
      logo: currentLogo || document.getElementById('teamLogo').value.trim() || null,
      cover: currentCover || document.getElementById('teamCover').value.trim() || null,
      site: document.getElementById('teamSite').value.trim() || null,
      tg: document.getElementById('teamTg').value.trim() || null,
      youtube: document.getElementById('teamYoutube').value.trim() || null,
      anitube: document.getElementById('teamAnitube').value.trim() || null,
      tiktok: document.getElementById('teamTiktok').value.trim() || null,
      former_names: (() => {
        const formerCards = document.querySelectorAll('#createTeamFormerNamesList .former-name-card');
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
        return createTeamFormerNames
          .filter(fn => fn.name && fn.name.trim() && fn.renamed_at && fn.renamed_at.trim())
          .map(fn => ({
            name: fn.name.trim(),
            renamed_at: fn.renamed_at.trim(),
            logo: fn.logo && fn.logo.trim() ? fn.logo.trim() : null
          }));
      })(),
    };

    try {
      const res = await Api.adminCreateTeam(payload);
      showAlert(
        `Команду «${res.team.name}» успішно створено!`,
        'success',
        { text: 'Відкрити сторінку', url: `#/team/${res.team.id}` }
      );
      teamForm.reset();
      activeTeamTypes = ['Фандаб'];
      renderTeamTypeChips();
      updateLogo('');
      updateCover('');
    } catch (err) {
      showAlert(`Помилка створення команди: ${err.message}`, 'error');
    } finally {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.innerHTML = '<i class="bi bi-check-lg"></i> <span>Створити команду</span>';
      }
    }
  });
}
