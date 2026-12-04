/**
 * Poster Edit Modal Component
 * Manages editing metadata, categorizing, renaming disk files,
 * binding to anime titles/releases, and deleting poster records.
 */

import { Api } from '../api.js';
import { escapeHtml } from '../helpers/html.js';
import { normalizeImagePath } from './cards/cardUtils.js';
import { withBase } from '../helpers/basePath.js';

const NO_POSTER_URL = withBase('images/no-poster.svg');
import { openPosterActionsMenu } from './posterActionsMenu.js';
import { getModalContainer, openPosterPreviewModal } from './posterModals.js';

export function openPosterEditModal(poster, { availableCategories = [], cachedFoldersTree = {}, onSaved = null, onDeleted = null, showAlert = null } = {}) {
  const container = getModalContainer();
  container.innerHTML = '';

  const modal = document.createElement('dialog');
  modal.className = 'admin-edit-modal poster-edit-dialog';

  const fileSrc = normalizeImagePath(poster.file_path) || NO_POSTER_URL;
  let selectedAnime = poster.anime_id ? { id: poster.anime_id, title: poster.anime_title || `Тайтл #${poster.anime_id}` } : null;

  const categories = availableCategories.length > 0 ? availableCategories : ['Локалізовані', 'Авторські', 'Від команд', 'Невідомо', 'Мульти'];

  modal.innerHTML = `
    <div class="edit-modal-content">
      <div class="edit-modal-header">
        <div class="edit-modal-title-box">
          <h2 class="edit-modal-title">Редагування постера</h2>
        </div>
        <button type="button" class="edit-modal-close-btn" id="closePosterModalBtn">&times;</button>
      </div>

      <form id="posterEditForm" class="edit-modal-form">
        <div class="edit-modal-body">
          <div class="poster-modal-preview-box">
            <img src="${escapeHtml(fileSrc)}" class="poster-modal-preview-img" alt="${escapeHtml(poster.filename)}" loading="lazy" decoding="async" onerror="this.onerror=null; this.src='${escapeHtml(NO_POSTER_URL)}'">
            <div class="poster-modal-preview-meta">
              <div class="poster-modal-filename">${escapeHtml(poster.filename)}</div>
              <div class="poster-modal-file-meta">
                ${escapeHtml(poster.file_path)}
              </div>
              <div class="poster-modal-meta-line">
                ID: #${poster.id}
              </div>
              <div class="poster-modal-meta-line">
                ${poster.created_at ? `Додано: ${new Date(poster.created_at).toLocaleDateString('uk-UA')}` : ''}
              </div>
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="editPosterFilename">Назва файлу</label>
            <input type="text" id="editPosterFilename" class="ui-input admin-input-mono" value="${escapeHtml(poster.filename || '')}" placeholder="Назва файлу (напр. poster.webp)">
            <span class="form-hint poster-modal-hint">
              При зміні назви фізичний файл буде автоматично перейменовано на диску
            </span>
          </div>

          <div class="form-row">
            <div class="form-group">
              <label class="form-label" for="editPosterCategory">Категорія (папка) *</label>
              <select id="editPosterCategory" class="ui-select">
                ${categories.map(c => `
                  <option value="${escapeHtml(c)}" ${poster.category === c ? 'selected' : ''}>
                    ${escapeHtml(c)}
                  </option>
                `).join('')}
                ${poster.category && !categories.includes(poster.category) ? `
                  <option value="${escapeHtml(poster.category)}" selected>
                    ${escapeHtml(poster.category)}
                  </option>
                ` : ''}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="editPosterSubcategory">Підпапка</label>
              <select id="editPosterSubcategory" class="ui-select">
                <option value="">(Без підпапки — корінь)</option>
              </select>
              <input type="text" id="editPosterCustomSubcategory" class="ui-input" placeholder="Назва нової підпапки..." style="display:none; margin-top:6px;">
            </div>
          </div>

          <div class="form-row">
            <div class="form-group">
              <label class="form-label" for="editPosterAuthor">Автор постера</label>
              <input type="text" id="editPosterAuthor" class="ui-input" value="${escapeHtml(poster.author || '')}" placeholder="Ім'я автора / дизайнера">
            </div>
            <div class="form-group">
              <label class="form-label" for="editPosterTeam">Команда</label>
              <input type="text" id="editPosterTeam" class="ui-input" value="${escapeHtml(poster.team || '')}" placeholder="Назва фандаб-команди">
            </div>
          </div>

          <!-- Attached Anime Title Picker -->
          <div class="form-group">
            <label class="form-label">Прив'язаний аніме-тайтл</label>
            <div id="posterSelectedTitleBox" style="margin-bottom: 8px;"></div>
            <div class="picker-input-wrapper">
              <input type="text" id="posterTitleSearchInput" class="ui-input" placeholder="Почніть вводити назву аніме для пошуку...">
              <div id="posterTitleDropdown" class="picker-dropdown is-hidden"></div>
            </div>
            <span class="form-hint poster-modal-hint">
              Оберіть тайтл для прив'язки постера або залиште порожнім, якщо постер неприв'язаний
            </span>
          </div>

          <div class="form-group" style="margin-top: 4px;">
            <label class="ui-checkbox-label poster-modal-checkbox-label">
              <input type="checkbox" id="editPosterIsMain" ${poster.is_main ? 'checked' : ''}>
              <span class="poster-modal-check-label">Встановити як основний постер для цього тайтлу</span>
            </label>
          </div>

          <!-- Attached Release Dropdown (shown when anime title is selected) -->
          <div class="form-group" id="posterReleaseGroup" style="${selectedAnime ? '' : 'display: none;'}">
            <label class="form-label" for="editPosterRelease">Прив'язаний реліз (опціонально)</label>
            <select id="editPosterRelease" class="ui-select">
              <option value="">(Не прив'язано до конкретного релізу)</option>
            </select>
            <span class="form-hint poster-modal-hint">
              Оберіть реліз цього тайтлу, якщо постер належить певній озвучці або команді
            </span>
          </div>

          <div class="form-group" id="posterReleaseMainGroup" style="${selectedAnime ? '' : 'display: none;'} margin-top: 4px;">
            <label class="ui-checkbox-label poster-modal-checkbox-label">
              <input type="checkbox" id="editPosterIsReleaseMain" ${poster.is_release_main ? 'checked' : ''}>
              <span class="poster-modal-check-label">Встановити як основний фолбек-постер для тайтлу</span>
            </label>
            <span class="form-hint poster-modal-checkbox-hint">
              Якщо тайтл не має власного локалізованого постера, буде використано цей постер релізу
            </span>
          </div>

          <div id="posterModalAlert"></div>
        </div>

        <div class="edit-modal-footer poster-modal-footer-split">
          <div class="poster-modal-footer-left">
            <button type="button" class="ui-btn danger small poster-actions-trigger" id="editPosterDeleteBtn" title="Видалити постер">
              <i class="bi bi-trash3"></i>
              <span>Видалити...</span>
            </button>
          </div>
          <div class="poster-modal-footer-actions">
            <button type="button" class="ui-btn" id="cancelPosterModalBtn">Скасувати</button>
            <button type="submit" class="ui-btn primary" id="savePosterModalBtn">
              <i class="bi bi-check-lg"></i>
              <span>Зберегти зміни</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  `;

  container.appendChild(modal);
  modal.showModal();

  const editDeleteBtn = modal.querySelector('#editPosterDeleteBtn');
  if (editDeleteBtn) {
    editDeleteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openPosterActionsMenu(editDeleteBtn, poster, {
        onEdit: null,
        onDeleted: (p, delFile) => {
          modal.close();
          modal.remove();
          if (onDeleted) onDeleted(p, delFile);
        },
        showAlert,
      });
    });
  }


  const editCategorySelect = modal.querySelector('#editPosterCategory');
  const editSubcategorySelect = modal.querySelector('#editPosterSubcategory');
  const editCustomSubInput = modal.querySelector('#editPosterCustomSubcategory');

  function populateEditSubcategories(cat, selectedSub) {
    editSubcategorySelect.innerHTML = '<option value="">(Без підпапки — корінь)</option>';
    const subs = [...(cachedFoldersTree[cat] || [])];
    if (selectedSub && !subs.includes(selectedSub)) {
      subs.push(selectedSub);
    }
    subs.sort((a, b) => a.localeCompare('uk', { sensitivity: 'base' })).forEach(s => {
      const opt = document.createElement('option');
      opt.value = s;
      opt.textContent = s;
      if (s === selectedSub) opt.selected = true;
      editSubcategorySelect.appendChild(opt);
    });

    const customOpt = document.createElement('option');
    customOpt.value = '__custom__';
    customOpt.textContent = '+ Своя / нова підпапка...';
    editSubcategorySelect.appendChild(customOpt);

    if (editSubcategorySelect.value !== '__custom__') {
      editCustomSubInput.style.display = 'none';
      editCustomSubInput.value = '';
    }
  }

  populateEditSubcategories(editCategorySelect.value, poster.subcategory);

  editCategorySelect.addEventListener('change', () => {
    populateEditSubcategories(editCategorySelect.value, null);
  });

  editSubcategorySelect.addEventListener('change', () => {
    if (editSubcategorySelect.value === '__custom__') {
      editCustomSubInput.style.display = 'block';
      editCustomSubInput.focus();
    } else {
      editCustomSubInput.style.display = 'none';
      editCustomSubInput.value = '';
    }
  });

  const selectedBox = modal.querySelector('#posterSelectedTitleBox');
  const titleSearch = modal.querySelector('#posterTitleSearchInput');
  const titleDropdown = modal.querySelector('#posterTitleDropdown');
  const alertBox = modal.querySelector('#posterModalAlert');

  const posterReleaseGroup = modal.querySelector('#posterReleaseGroup');
  const posterReleaseSelect = modal.querySelector('#editPosterRelease');
  const posterReleaseMainGroup = modal.querySelector('#posterReleaseMainGroup');
  const posterIsReleaseMainCb = modal.querySelector('#editPosterIsReleaseMain');

  async function loadAnimeReleases(animeId, selectedRelId = null) {
    if (!posterReleaseSelect) return;
    posterReleaseSelect.innerHTML = '<option value="">(Завантаження релізів...)</option>';
    try {
      const animeDetail = await Api.getAnimeDetail(animeId);
      const rels = animeDetail.releases || [];
      if (rels.length === 0) {
        posterReleaseSelect.innerHTML = '<option value="">(У тайтлу немає створених релізів)</option>';
        return;
      }
      posterReleaseSelect.innerHTML = '<option value="">(Не привʼязано до конкретного релізу)</option>' +
        rels.map(r => {
          const teamsStr = r.teams?.length ? ` [${r.teams.map(t => t.name).join(', ')}]` : '';
          const isSelected = selectedRelId && (r.id === selectedRelId || String(r.id) === String(selectedRelId));
          return `<option value="${r.id}" ${isSelected ? 'selected' : ''}>${escapeHtml(r.title)}${escapeHtml(teamsStr)}</option>`;
        }).join('');
    } catch {
      posterReleaseSelect.innerHTML = '<option value="">(Не вдалося завантажити релізи)</option>';
    }
  }

  function updateSelectedAnimeBox() {
    if (!selectedAnime) {
      selectedBox.style.display = 'none';
      selectedBox.innerHTML = '';
      titleSearch.placeholder = 'Почніть вводити назву для привʼязки до тайтлу...';
      if (posterReleaseGroup) posterReleaseGroup.style.display = 'none';
      if (posterReleaseMainGroup) posterReleaseMainGroup.style.display = 'none';
      if (posterReleaseSelect) posterReleaseSelect.innerHTML = '<option value="">(Не привʼязано до конкретного релізу)</option>';
      if (posterIsReleaseMainCb) posterIsReleaseMainCb.checked = false;
      return;
    }
    selectedBox.style.display = 'flex';
    selectedBox.innerHTML = `
      <div class="picker-chip poster-attached-tag">
        <i class="bi bi-film"></i>
        <strong>${escapeHtml(selectedAnime.title)}</strong>
        <button type="button" class="picker-chip-remove poster-remove-tag-btn" id="removeAttachedTitleBtn" title="Відкріпити постер">
          <i class="bi bi-x-circle-fill"></i>
        </button>
      </div>
    `;
    titleSearch.placeholder = 'Змінити обраний тайтл...';

    if (posterReleaseGroup) posterReleaseGroup.style.display = 'block';
    if (posterReleaseMainGroup) posterReleaseMainGroup.style.display = 'block';
    loadAnimeReleases(selectedAnime.id, poster.release_id);

    const rmBtn = selectedBox.querySelector('#removeAttachedTitleBtn');
    if (rmBtn) {
      rmBtn.addEventListener('click', () => {
        selectedAnime = null;
        updateSelectedAnimeBox();
      });
    }
  }

  updateSelectedAnimeBox();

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
  modal.querySelector('#closePosterModalBtn').addEventListener('click', closeModal);
  modal.querySelector('#cancelPosterModalBtn').addEventListener('click', closeModal);
  modal.addEventListener('cancel', closeModal);

  const previewImgEl = modal.querySelector('.poster-modal-preview-img');
  if (previewImgEl) {
    previewImgEl.addEventListener('click', () => {
      openPosterPreviewModal(poster);
    });
  }

  const form = modal.querySelector('#posterEditForm');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = modal.querySelector('#savePosterModalBtn');
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> Збереження...';
    alertBox.innerHTML = '';

    try {
      const filenameVal = modal.querySelector('#editPosterFilename').value.trim();
      const subcategoryVal = editSubcategorySelect.value === '__custom__'
        ? editCustomSubInput.value.trim()
        : editSubcategorySelect.value.trim();

      const releaseVal = modal.querySelector('#editPosterRelease')?.value;
      const payload = {
        category: editCategorySelect.value.trim() || null,
        subcategory: subcategoryVal || null,
        author: modal.querySelector('#editPosterAuthor').value.trim() || null,
        team: modal.querySelector('#editPosterTeam').value.trim() || null,
        anime_id: selectedAnime ? selectedAnime.id : null,
        release_id: releaseVal ? parseInt(releaseVal, 10) : null,
        is_main: modal.querySelector('#editPosterIsMain').checked,
        is_release_main: modal.querySelector('#editPosterIsReleaseMain')?.checked || false,
      };
      if (filenameVal) {
        payload.filename = filenameVal;
      }

      const updated = await Api.updatePoster(poster.id, payload);
      closeModal();
      if (onSaved) onSaved(updated);
    } catch (err) {
      alertBox.innerHTML = `
        <div class="admin-alert error" style="margin-top: 12px;">
          <i class="bi bi-exclamation-triangle-fill"></i>
          <span>${escapeHtml(err.message)}</span>
        </div>
      `;
      submitBtn.disabled = false;
      submitBtn.innerHTML = '<i class="bi bi-check-lg"></i> <span>Зберегти зміни</span>';
    }
  });
}

