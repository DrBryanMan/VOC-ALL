/**
 * Poster Upload Modal Component
 * Handles drag & drop uploading of anime posters, auto-generating sanitized filenames,
 * categorizing into subfolders, and linking to anime titles and releases.
 */

import { Api } from '../api.js';
import { escapeHtml } from '../helpers/html.js';
import { sanitizePosterFilename, getModalContainer } from './posterModals.js';

export function openPosterUploadModal({ availableCategories = [], cachedFoldersTree = {}, initialAnime = null, initialReleaseId = null, initialIsReleaseMain = false, autoFillTitleFilename = false, onSaved = null, showAlert = null } = {}) {
  const container = getModalContainer();
  container.innerHTML = '';

  const modal = document.createElement('dialog');
  modal.className = 'admin-edit-modal poster-edit-dialog';

  let selectedAnime = initialAnime ? { id: initialAnime.id, title: initialAnime.title } : null;
  let pendingInitialReleaseId = initialReleaseId ? String(initialReleaseId) : null;
  let pendingInitialReleaseMain = Boolean(initialIsReleaseMain);
  let selectedFile = null;
  let hasCustomFilename = false;

  function getFileExtension(file) {
    if (!file || !file.name) return '.webp';
    const lastDot = file.name.lastIndexOf('.');
    return lastDot !== -1 ? file.name.substring(lastDot).toLowerCase() : '.webp';
  }

  const categories = availableCategories.length > 0 ? availableCategories : ['Локалізовані', 'Авторські', 'Від команд', 'Невідомо', 'Мульти'];

  modal.innerHTML = `
    <div class="edit-modal-content">
      <div class="edit-modal-header">
        <div class="edit-modal-title-box">
          <h2 class="edit-modal-title">
            <i class="bi bi-cloud-arrow-up-fill"></i>
            <span>Завантаження постера</span>
          </h2>
          <span class="edit-modal-subtitle">Додавання нового локалізованого або авторського постера</span>
        </div>
        <button type="button" class="edit-modal-close-btn" id="closeUploadModalBtn" title="Закрити (Esc)">&times;</button>
      </div>

      <form id="posterUploadForm" class="edit-modal-form">
        <div class="edit-modal-body">
          <div class="form-group">
            <label class="form-label">Файл постера *</label>
            <div id="posterUploadDropzone" class="poster-upload-dropzone">
              <input type="file" id="posterFileInput" accept=".webp,.png,.jpg,.jpeg,.avif" style="display:none;">
              <div id="posterDropzonePrompt" class="poster-dropzone-prompt">
                <i class="bi bi-cloud-arrow-up" style="font-size: 32px; color: var(--accent-primary);"></i>
                <span class="poster-dropzone-title">Перетягніть файл сюди або натисніть для вибору</span>
                <span class="poster-dropzone-subtitle">Підтримуються .webp, .png, .jpg, .avif (до 25 МБ)</span>
              </div>
              <div id="posterUploadPreviewWrap" class="poster-upload-preview-wrap" style="display:none;">
                <img id="posterUploadPreviewImg" src="" alt="Preview">
                <div class="poster-preview-file-info">
                  <div id="posterPreviewFileName" class="poster-preview-filename"></div>
                  <div id="posterPreviewFileSize" class="poster-preview-file-size"></div>
                  <button type="button" class="ui-btn small" id="posterChangeFileBtn" style="margin-top: 6px;">
                    <i class="bi bi-arrow-repeat"></i>
                    <span>Змінити файл</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div class="form-group" id="uploadFilenameGroup">
            <label class="form-label" for="uploadPosterFilename">Назва файлу</label>
            <input type="text" id="uploadPosterFilename" class="ui-input admin-input-mono" placeholder="наприклад, my_poster.webp">
            <span class="form-hint poster-modal-hint">
              За замовчуванням використовується назва вибраного файлу
            </span>
          </div>

          <div class="form-row">
            <div class="form-group">
              <label class="form-label" for="uploadPosterCategory">Категорія (папка) *</label>
              <select id="uploadPosterCategory" class="ui-select">
                ${categories.map(c => `
                  <option value="${escapeHtml(c)}" ${c === 'Локалізовані' ? 'selected' : ''}>
                    ${escapeHtml(c)}
                  </option>
                `).join('')}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="uploadPosterSubcategory">Підпапка</label>
              <select id="uploadPosterSubcategory" class="ui-select">
                <option value="">(Без підпапки — корінь)</option>
              </select>
              <input type="text" id="uploadPosterCustomSubcategory" class="ui-input" placeholder="Назва нової підпапки..." style="display:none; margin-top:6px;">
            </div>
          </div>

          <div class="form-row">
            <div class="form-group">
              <label class="form-label" for="uploadPosterAuthor">Автор постера</label>
              <input type="text" id="uploadPosterAuthor" class="ui-input" placeholder="Ім'я автора / дизайнера">
            </div>
            <div class="form-group">
              <label class="form-label" for="uploadPosterTeam">Команда</label>
              <input type="text" id="uploadPosterTeam" class="ui-input" placeholder="Назва фандаб-команди">
            </div>
          </div>

          <!-- Attached Anime Title Picker -->
          <div class="form-group">
            <label class="form-label">Прив'язати до аніме-тайтлу</label>
            <div id="uploadSelectedTitleBox" style="margin-bottom: 8px;"></div>
            <div class="picker-input-wrapper">
              <input type="text" id="uploadTitleSearchInput" class="ui-input" placeholder="Почніть вводити назву аніме для пошуку...">
              <div id="uploadTitleDropdown" class="picker-dropdown is-hidden"></div>
            </div>
            <span class="form-hint poster-modal-hint">
              Оберіть тайтл для прив'язки або залиште порожнім
            </span>
          </div>

          <div class="form-group" style="margin-top: 4px;">
            <label class="ui-checkbox-label poster-modal-checkbox-label">
              <input type="checkbox" id="uploadPosterIsMain">
              <span class="poster-modal-check-label">Встановити як основний постер для цього тайтлу</span>
            </label>
          </div>

          <!-- Attached Release Dropdown (shown when anime title is selected) -->
          <div class="form-group" id="uploadReleaseGroup" style="display: none;">
            <label class="form-label" for="uploadPosterRelease">Прив'язаний реліз (опціонально)</label>
            <select id="uploadPosterRelease" class="ui-select">
              <option value="">(Не прив'язано до конкретного релізу)</option>
            </select>
            <span class="form-hint poster-modal-hint">
              Оберіть реліз цього тайтлу, якщо постер належить певній озвучці або команді
            </span>
          </div>

          <div class="form-group" id="uploadReleaseMainGroup" style="display: none; margin-top: 4px;">
            <label class="ui-checkbox-label poster-modal-checkbox-label">
              <input type="checkbox" id="uploadPosterIsReleaseMain">
              <span style="font-size: 13px; font-weight: 500;">Встановити як основний фолбек-постер для тайтлу</span>
            </label>
            <span class="form-hint poster-modal-checkbox-hint">
              Якщо тайтл не має власного локалізованого постера, буде використано цей постер релізу
            </span>
          </div>

          <div id="uploadModalAlert"></div>
        </div>

        <div class="edit-modal-footer">
          <button type="button" class="ui-btn" id="cancelUploadModalBtn">Скасувати</button>
          <button type="submit" class="ui-btn primary" id="saveUploadModalBtn">
            <i class="bi bi-cloud-arrow-up-fill"></i>
            <span>Завантажити</span>
          </button>
        </div>
      </form>
    </div>
  `;

  container.appendChild(modal);
  modal.showModal();

  const dropzone = modal.querySelector('#posterUploadDropzone');
  const fileInput = modal.querySelector('#posterFileInput');
  const promptEl = modal.querySelector('#posterDropzonePrompt');
  const previewWrap = modal.querySelector('#posterUploadPreviewWrap');
  const previewImg = modal.querySelector('#posterUploadPreviewImg');
  const fileNameEl = modal.querySelector('#posterPreviewFileName');
  const fileSizeEl = modal.querySelector('#posterPreviewFileSize');
  const changeFileBtn = modal.querySelector('#posterChangeFileBtn');
  const uploadFilenameInput = modal.querySelector('#uploadPosterFilename');

  if (uploadFilenameInput) {
    uploadFilenameInput.addEventListener('input', () => {
      hasCustomFilename = uploadFilenameInput.value.trim().length > 0;
    });
  }

  const selectedBox = modal.querySelector('#uploadSelectedTitleBox');
  const titleSearch = modal.querySelector('#uploadTitleSearchInput');
  const titleDropdown = modal.querySelector('#uploadTitleDropdown');
  const alertBox = modal.querySelector('#uploadModalAlert');

  const uploadCategorySelect = modal.querySelector('#uploadPosterCategory');
  const uploadSubcategorySelect = modal.querySelector('#uploadPosterSubcategory');
  const uploadCustomSubInput = modal.querySelector('#uploadPosterCustomSubcategory');

  function populateUploadSubcategories(cat) {
    uploadSubcategorySelect.innerHTML = '<option value="">(Без підпапки — корінь)</option>';
    const subs = [...(cachedFoldersTree[cat] || [])];
    subs.sort((a, b) => a.localeCompare('uk', { sensitivity: 'base' })).forEach(s => {
      const opt = document.createElement('option');
      opt.value = s;
      opt.textContent = s;
      uploadSubcategorySelect.appendChild(opt);
    });

    const customOpt = document.createElement('option');
    customOpt.value = '__custom__';
    customOpt.textContent = '+ Своя / нова підпапка...';
    uploadSubcategorySelect.appendChild(customOpt);

    uploadCustomSubInput.style.display = 'none';
    uploadCustomSubInput.value = '';
  }

  populateUploadSubcategories(uploadCategorySelect.value);

  uploadCategorySelect.addEventListener('change', () => {
    populateUploadSubcategories(uploadCategorySelect.value);
  });

  uploadSubcategorySelect.addEventListener('change', () => {
    if (uploadSubcategorySelect.value === '__custom__') {
      uploadCustomSubInput.style.display = 'block';
      uploadCustomSubInput.focus();
    } else {
      uploadCustomSubInput.style.display = 'none';
      uploadCustomSubInput.value = '';
    }
  });

  function handleFileSelected(file) {
    if (!file) return;
    selectedFile = file;
    fileNameEl.textContent = file.name;
    const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
    fileSizeEl.textContent = `${sizeMb} МБ`;

    if (uploadFilenameInput) {
      const ext = getFileExtension(file);
      if (autoFillTitleFilename && selectedAnime?.title && !hasCustomFilename) {
        uploadFilenameInput.value = sanitizePosterFilename(selectedAnime.title, ext);
      } else if (!hasCustomFilename || !uploadFilenameInput.value.trim()) {
        uploadFilenameInput.value = file.name;
      }
    }

    const objUrl = URL.createObjectURL(file);
    previewImg.src = objUrl;

    promptEl.style.display = 'none';
    previewWrap.style.display = 'flex';
  }

  dropzone.addEventListener('click', (e) => {
    if (e.target !== changeFileBtn && !changeFileBtn.contains(e.target)) {
      fileInput.click();
    }
  });
  changeFileBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    fileInput.click();
  });

  fileInput.addEventListener('change', () => {
    if (fileInput.files && fileInput.files[0]) {
      handleFileSelected(fileInput.files[0]);
    }
  });

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => {
    dropzone.classList.remove('dragover');
  });
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelected(e.dataTransfer.files[0]);
    }
  });

  const uploadReleaseGroup = modal.querySelector('#uploadReleaseGroup');
  const uploadReleaseSelect = modal.querySelector('#uploadPosterRelease');
  const uploadReleaseMainGroup = modal.querySelector('#uploadReleaseMainGroup');
  const uploadIsReleaseMainCb = modal.querySelector('#uploadPosterIsReleaseMain');

  async function loadUploadAnimeReleases(animeId) {
    if (!uploadReleaseSelect) return;
    uploadReleaseSelect.innerHTML = '<option value="">(Завантаження релізів...)</option>';
    try {
      const animeDetail = await Api.getAnimeDetail(animeId);
      const rels = animeDetail.releases || [];
      if (rels.length === 0) {
        uploadReleaseSelect.innerHTML = '<option value="">(У тайтлу немає створених релізів)</option>';
        return;
      }
      uploadReleaseSelect.innerHTML = '<option value="">(Не привʼязано до конкретного релізу)</option>' +
        rels.map(r => {
          const teamsStr = r.teams?.length ? ` [${r.teams.map(t => t.name).join(', ')}]` : '';
          return `<option value="${r.id}">${escapeHtml(r.title)}${escapeHtml(teamsStr)}</option>`;
        }).join('');
      if (pendingInitialReleaseId && rels.some(r => String(r.id) === pendingInitialReleaseId)) {
        uploadReleaseSelect.value = pendingInitialReleaseId;
        if (uploadIsReleaseMainCb && pendingInitialReleaseMain) {
          uploadIsReleaseMainCb.checked = true;
        }
        pendingInitialReleaseId = null;
      }
    } catch {
      uploadReleaseSelect.innerHTML = '<option value="">(Не вдалося завантажити релізи)</option>';
    }
  }

  function updateSelectedAnimeBox() {
    if (!selectedAnime) {
      selectedBox.style.display = 'none';
      selectedBox.innerHTML = '';
      titleSearch.placeholder = 'Почніть вводити назву для привʼязки до тайтлу...';
      if (uploadReleaseGroup) uploadReleaseGroup.style.display = 'none';
      if (uploadReleaseMainGroup) uploadReleaseMainGroup.style.display = 'none';
      if (uploadReleaseSelect) uploadReleaseSelect.innerHTML = '<option value="">(Не привʼязано до конкретного релізу)</option>';
      if (uploadIsReleaseMainCb) uploadIsReleaseMainCb.checked = false;
      return;
    }
    selectedBox.style.display = 'flex';
    selectedBox.innerHTML = `
      <div class="picker-chip poster-attached-tag">
        <i class="bi bi-film"></i>
        <strong>${escapeHtml(selectedAnime.title)}</strong>
        <button type="button" class="picker-chip-remove poster-remove-tag-btn" id="removeUploadAttachedTitleBtn" title="Відкріпити постер">
          <i class="bi bi-x-circle-fill"></i>
        </button>
      </div>
    `;
    titleSearch.placeholder = 'Змінити обраний тайтл...';

    if (uploadReleaseGroup) uploadReleaseGroup.style.display = 'block';
    if (uploadReleaseMainGroup) uploadReleaseMainGroup.style.display = 'block';
    loadUploadAnimeReleases(selectedAnime.id);

    const rmBtn = selectedBox.querySelector('#removeUploadAttachedTitleBtn');
    if (rmBtn) {
      rmBtn.addEventListener('click', () => {
        selectedAnime = null;
        updateSelectedAnimeBox();
        if (uploadFilenameInput && !hasCustomFilename) {
          if (selectedFile) {
            uploadFilenameInput.value = selectedFile.name;
          } else {
            uploadFilenameInput.value = '';
          }
        }
      });
    }
  }

  updateSelectedAnimeBox();
  if (autoFillTitleFilename && selectedAnime && uploadFilenameInput && selectedAnime.title) {
    uploadFilenameInput.value = sanitizePosterFilename(selectedAnime.title, '.webp');
  }

  let modalTitleDebounce = null;
  titleSearch.addEventListener('input', () => {
    clearTimeout(modalTitleDebounce);
    const q = titleSearch.value.trim();
    if (!q) {
      titleDropdown.classList.add('is-hidden');
      titleDropdown.innerHTML = '';
      return;
    }

    modalTitleDebounce = setTimeout(async () => {
      try {
        const res = await Api.search(q, 'anime', 8);
        const items = Array.isArray(res) ? res : (res?.anime || res?.results || []);
        if (!items || items.length === 0) {
          titleDropdown.innerHTML = '<div class="picker-empty-message">Тайтлів не знайдено</div>';
        } else {
          titleDropdown.innerHTML = items.map(item => `
            <div class="picker-item poster-suggest-item" data-id="${item.id}" data-title="${escapeHtml(item.title)}">
              ${item.image ? `<img src="${escapeHtml(item.image)}" class="poster-suggest-thumb" alt="">` : '<i class="bi bi-film picker-item-placeholder-icon is-poster"></i>'}
              <div class="picker-item-details">
                <div class="poster-suggest-title">${escapeHtml(item.title)}</div>
                <div class="picker-item-subtitle">${item.subtitle ? escapeHtml(item.subtitle) : `ID: ${item.id}`}</div>
              </div>
            </div>
          `).join('');

          titleDropdown.querySelectorAll('.picker-item').forEach(itemEl => {
            itemEl.addEventListener('click', () => {
              selectedAnime = {
                id: parseInt(itemEl.dataset.id, 10),
                title: itemEl.dataset.title,
              };
              updateSelectedAnimeBox();
              titleDropdown.classList.add('is-hidden');
              titleSearch.value = '';

              if (autoFillTitleFilename && uploadFilenameInput && selectedAnime.title) {
                const ext = selectedFile ? getFileExtension(selectedFile) : '.webp';
                uploadFilenameInput.value = sanitizePosterFilename(selectedAnime.title, ext);
                hasCustomFilename = false;
              }
            });
          });
        }
        titleDropdown.classList.remove('is-hidden');
      } catch (e) {
        console.error('Title search error:', e);
      }
    }, 250);
  });

  modal.addEventListener('click', (e) => {
    if (!titleDropdown.contains(e.target) && e.target !== titleSearch) {
      titleDropdown.classList.add('is-hidden');
    }
  });

  const closeModal = () => {
    modal.close();
    modal.remove();
  };
  modal.querySelector('#closeUploadModalBtn').addEventListener('click', closeModal);
  modal.querySelector('#cancelUploadModalBtn').addEventListener('click', closeModal);
  modal.addEventListener('cancel', closeModal);

  const form = modal.querySelector('#posterUploadForm');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();

    if (!selectedFile) {
      alertBox.innerHTML = `
        <div class="admin-alert error" style="margin-top: 12px;">
          <i class="bi bi-exclamation-triangle-fill"></i>
          <span>Будь ласка, виберіть файл постера для завантаження</span>
        </div>
      `;
      return;
    }

    const submitBtn = modal.querySelector('#saveUploadModalBtn');
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> Завантаження...';
    alertBox.innerHTML = '';

    try {
      const formData = new FormData();
      formData.append('file', selectedFile);

      const customFilename = uploadFilenameInput?.value.trim();
      if (customFilename) {
        const ext = selectedFile ? getFileExtension(selectedFile) : '';
        const cleanCustomFilename = sanitizePosterFilename(customFilename, ext);
        formData.append('filename', cleanCustomFilename || customFilename);
      }

      const categoryVal = uploadCategorySelect.value.trim() || 'Локалізовані';
      formData.append('category', categoryVal);

      const subcategoryVal = uploadSubcategorySelect.value === '__custom__'
        ? uploadCustomSubInput.value.trim()
        : uploadSubcategorySelect.value.trim();
      if (subcategoryVal) {
        formData.append('subcategory', subcategoryVal);
      }

      const authorVal = modal.querySelector('#uploadPosterAuthor').value.trim();
      if (authorVal) formData.append('author', authorVal);

      const teamVal = modal.querySelector('#uploadPosterTeam').value.trim();
      if (teamVal) formData.append('team', teamVal);

      if (selectedAnime) {
        formData.append('anime_id', selectedAnime.id);
      }
      const releaseVal = modal.querySelector('#uploadPosterRelease')?.value;
      if (releaseVal) {
        formData.append('release_id', releaseVal);
      }
      if (modal.querySelector('#uploadPosterIsMain').checked) {
        formData.append('is_main', 'true');
      }
      if (modal.querySelector('#uploadPosterIsReleaseMain')?.checked) {
        formData.append('is_release_main', 'true');
      }

      const res = await Api.uploadPoster(formData);
      closeModal();
      if (onSaved) onSaved(res);
    } catch (err) {
      alertBox.innerHTML = `
        <div class="admin-alert error" style="margin-top: 12px;">
          <i class="bi bi-exclamation-triangle-fill"></i>
          <span>${escapeHtml(err.message)}</span>
        </div>
      `;
      submitBtn.disabled = false;
      submitBtn.innerHTML = '<i class="bi bi-cloud-arrow-up-fill"></i> <span>Завантажити</span>';
    }
  });
}
