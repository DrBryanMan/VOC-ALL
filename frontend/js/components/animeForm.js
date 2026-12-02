/**
 * Anime Form & Edit Component
 * Reusable form for creating, editing, and syncing anime metadata with Hikka.
 */

import { Api } from '../api.js';
import { renderAnimeFormHtml } from './animeFormHtml.js';
import { setupAnimePostersTab } from './animePostersTab.js';
import { setupAnimeRelationsTab } from './animeRelationsTab.js';
import { isAdminAuthenticated, promptAdminLogin } from './adminAuth.js';
import { escapeHtml } from '../views/detailsUtils.js';
import { escapeAttr, parseOptionalInt, parseOptionalFloat } from '../helpers/formUtils.js';
import { showToast } from '../helpers/toast.js';
import { initTagInput } from './tagInput.js';
import { confirmUnsavedChanges } from './confirmModal.js';
import { createManagedModal, setupModalDismiss } from '../helpers/modalUtils.js';

export { renderAnimeFormHtml, escapeHtml, escapeAttr, parseOptionalInt, parseOptionalFloat, showToast, initTagInput };

/**
 * Enables Drag-and-Drop file uploading on an element.
 * Visual feedback uses .drag-over class.
 */
export function initImageDropZone(dropZoneEl, onFileDrop) {
  if (!dropZoneEl || typeof onFileDrop !== 'function') return;

  ['dragenter', 'dragover'].forEach(eventName => {
    dropZoneEl.addEventListener(eventName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropZoneEl.classList.add('drag-over');
    });
  });

  ['dragleave', 'dragend'].forEach(eventName => {
    dropZoneEl.addEventListener(eventName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!dropZoneEl.contains(e.relatedTarget)) {
        dropZoneEl.classList.remove('drag-over');
      }
    });
  });

  dropZoneEl.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    dropZoneEl.classList.remove('drag-over');

    const dt = e.dataTransfer;
    if (dt && dt.files && dt.files.length > 0) {
      const file = dt.files[0];
      if (file.type && file.type.startsWith('image/')) {
        onFileDrop(file);
      } else {
        showToast('Будь ласка, перетягніть файл зображення (PNG, JPG, WebP тощо)', 'warning');
      }
    }
  });
}

/**
 * Generates the HTML string for the Anime form fields.
 */
/**
 * Initializes form interactions, tag input, and returns data collection handler.
 */
export function initAnimeForm(formEl, initialData = {}, options = {}) {
  const prefix = options.prefix || 'anime';

  let initialSynonyms = [];
  if (Array.isArray(initialData.synonyms)) {
    initialSynonyms = [...initialData.synonyms];
  } else if (typeof initialData.synonyms === 'string' && initialData.synonyms.trim()) {
    initialSynonyms = initialData.synonyms.split(',').map(s => s.trim()).filter(Boolean);
  }

  const container = formEl.querySelector(`#${prefix}SynonymsTagContainer`);
  const synonymsTagInput = initTagInput(container, initialSynonyms);

  function getFormData() {
    const payload = {
      title: formEl.querySelector(`#${prefix}Title`)?.value.trim() || '',
      romaji: formEl.querySelector(`#${prefix}Romaji`)?.value.trim() || null,
      format: formEl.querySelector(`#${prefix}Format`)?.value || null,
      format_cpr: formEl.querySelector(`#${prefix}FormatCpr`)?.value.trim() || null,
      year: formEl.querySelector(`#${prefix}Year`)?.value.trim() || null,
      status: formEl.querySelector(`#${prefix}Status`)?.value || 'finished',
      season: formEl.querySelector(`#${prefix}Season`)?.value || null,
      episodes: formEl.querySelector(`#${prefix}Episodes`)?.value.trim() || null,
      duration: parseOptionalInt(formEl.querySelector(`#${prefix}Duration`)?.value),
      source: formEl.querySelector(`#${prefix}Source`)?.value || null,
      genre: formEl.querySelector(`#${prefix}Genre`)?.value.trim() || null,
      synonyms: synonymsTagInput.getTags(),
      poster: initialData?.poster || null,
      hikka_poster: formEl.querySelector(`#${prefix}Poster`)?.value.trim() || null,
      cover: formEl.querySelector(`#${prefix}Cover`)?.value.trim() || null,
      score_mal: parseOptionalFloat(formEl.querySelector(`#${prefix}ScoreMal`)?.value),
      score_hikka: parseOptionalFloat(formEl.querySelector(`#${prefix}ScoreHikka`)?.value),
      mal_id: parseOptionalInt(formEl.querySelector(`#${prefix}MalId`)?.value),
      hikka_url: formEl.querySelector(`#${prefix}HikkaUrl`)?.value.trim() || null,
      anitube: formEl.querySelector(`#${prefix}Anitube`)?.value.trim() || null,
      uaserial: formEl.querySelector(`#${prefix}Uaserial`)?.value.trim() || null,
      uakino: formEl.querySelector(`#${prefix}Uakino`)?.value.trim() || null,
      mikai: formEl.querySelector(`#${prefix}Mikai`)?.value.trim() || null,
      tg_channel: formEl.querySelector(`#${prefix}TgChannel`)?.value.trim() || null,
    };

    return payload;
  }

  // Ctrl+Enter / Cmd+Enter to submit
  formEl.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      formEl.requestSubmit();
    }
  });

  // Store initial snapshot for dirty checking
  const initialSnapshot = JSON.stringify(getFormData());

  function isFormDirty() {
    const currentSnapshot = JSON.stringify(getFormData());
    if (currentSnapshot !== initialSnapshot) return true;

    // Check if there is uncommitted text typed into the synonyms tag input
    const tagInput = formEl.querySelector(`#${prefix}SynonymsTagContainer input`);
    if (tagInput && tagInput.value && tagInput.value.trim() !== '') return true;

    return false;
  }

  return {
    getFormData,
    isDirty: isFormDirty,
    synonymsTagInput,
  };
}

/**
 * Opens Anime Edit Modal with current data, handles submission and callback.
 */
export async function openAnimeEditModal(anime, onSaved) {
  if (!isAdminAuthenticated()) {
    const authenticated = await promptAdminLogin();
    if (!authenticated) return;
  }

  let fullAnime = anime;
  try {
    fullAnime = await Api.getAnimeDetail(anime.id);
  } catch (err) {
    console.warn('Could not fetch full anime detail:', err);
  }
  anime = fullAnime;

  const modal = createManagedModal('animeEditModal', 'ui-dialog admin-edit-modal');

  modal.innerHTML = `
    <div class="edit-modal-content">
      <div class="edit-modal-header">
        <div class="edit-modal-title-box">
          <h2 class="edit-modal-title">Редагування тайтлу</h2>
          <span class="edit-modal-subtitle">ID: #${anime.id} • ${escapeAttr(anime.title)}</span>
        </div>
        <button type="button" id="closeAnimeEditModalBtn" class="edit-modal-close-btn">&times;</button>
      </div>

      <!-- Modal Tabs Navigation -->
      <div class="edit-modal-tabs">
        <button type="button" class="modal-tab-btn active" data-tab="general">
          <i class="bi bi-card-text"></i>
          <span>Основні дані</span>
        </button>
        <button type="button" class="modal-tab-btn" data-tab="posters">
          <i class="bi bi-images"></i>
          <span>Локалізовані постери</span>
          <span class="modal-tab-badge" id="modalPostersCount">0</span>
        </button>
        <button type="button" class="modal-tab-btn" data-tab="relations">
          <i class="bi bi-diagram-3"></i>
          <span>Зв'язки та франшиза</span>
          <span class="modal-tab-badge" id="modalRelationsCount">${(anime.relations || []).length}</span>
        </button>
      </div>


      <!-- Tab 1: General Form -->
      <div id="modalTabGeneral" class="modal-tab-content">
        <form id="animeEditModalForm" class="edit-modal-form">
          <div class="edit-modal-body">
            ${renderAnimeFormHtml(anime, { isModal: true, prefix: 'modalAnime' })}
          </div>

          <div class="edit-modal-footer">
            <button type="button" id="cancelAnimeEditModalBtn" class="ui-btn">Скасувати</button>
            <button type="submit" id="saveAnimeEditModalBtn" class="ui-btn primary">
              <i class="bi bi-check-lg"></i>
              <span>Зберегти зміни (Ctrl+Enter)</span>
            </button>
          </div>
        </form>
      </div>

      <!-- Tab 2: Posters Manager -->
      <div id="modalTabPosters" class="modal-tab-content" style="display: none;">
        <div class="modal-posters-wrap">
          <div class="modal-posters-toolbar">
            <div>
              <h3 class="modal-posters-heading">Прикріплені постери</h3>
              <p class="modal-posters-subheading">Оберіть основний постер або відкріпіть непотрібні</p>
            </div>
            <button type="button" class="ui-btn primary" id="openAttachPickerBtn">
              <i class="bi bi-plus-lg"></i>
              <span>Прикріпити постер</span>
            </button>
          </div>

          <!-- Attach Picker Area -->
          <div id="modalAttachPicker" class="modal-attach-picker" style="display: none;">
            <div class="attach-picker-header">
              <span class="attach-picker-title"><i class="bi bi-link-45deg"></i> Оберіть постер з бази для прикріплення</span>
              <button type="button" class="btn-close-picker" id="closeAttachPickerBtn">&times;</button>
            </div>
            <div class="attach-picker-search">
              <input type="text" id="attachPickerSearch" class="ui-input" style="width: 100%;" placeholder="Пошук постерів за назвою файлу, автором або командою...">
            </div>
            <div id="attachPickerResults" class="attach-picker-results">
              <p class="modal-picker-hint">Введіть запит для пошуку...</p>
            </div>
          </div>

          <div id="modalPostersList" class="modal-posters-grid">
            <div class="ui-spinner spinner-center"></div>
          </div>
        </div>
      </div>

      <!-- Tab 3: Relations & Franchise Manager -->
      <div id="modalTabRelations" class="modal-tab-content" style="display: none;">
        <div class="modal-relations-wrap">
          
          <!-- Section 1: Franchise -->
          <div class="relations-sub-section">
            <div class="relations-sub-header">
              <div>
                <h3 class="relations-sub-title"><i class="bi bi-collection"></i> Франшиза тайтлу</h3>
                <p class="relations-sub-desc">Об'єднує всі пов'язані частини (сезони, спінофи, повнометражки) в один всесвіт</p>
              </div>
            </div>
            
            <div class="franchise-control-box">
              <div class="franchise-current-info">
                <span class="franchise-status-label">Поточна франшиза:</span>
                <span class="franchise-status-value" id="currentFranchiseBadge">
                  ${anime.franchise ? escapeAttr(anime.franchise.name) : '— Не прив\'язано —'}
                </span>
                <button type="button" class="btn-franchise-edit" id="openRenameFranchiseBtn" style="${anime.franchise ? '' : 'display:none;'}" title="Змінити назву франшизи">
                    <i class="bi bi-pencil"></i> Перейменувати
                  </button>
                  <button type="button" class="btn-franchise-merge" id="openMergeFranchiseBtn" style="${anime.franchise ? '' : 'display:none;'}" title="Об'єднати цю франшизу з іншою">
                    <i class="bi bi-union"></i> Об'єднати
                  </button>
                  <button type="button" class="btn-franchise-detach" id="detachFranchiseBtn" style="${anime.franchise ? '' : 'display:none;'}" title="Відкріпити від цієї франшизи">
                    <i class="bi bi-x-circle"></i> Відкріпити
                  </button>
                  <button type="button" class="btn-franchise-detach btn-franchise-delete" id="deleteFranchiseBtn" style="${anime.franchise ? '' : 'display:none;'}" title="Видалити франшизу цілком (тайтли залишаться)">
                    <i class="bi bi-trash3"></i> Видалити франшизу
                  </button>
                <button type="button" class="ui-btn primary btn-sm btn-franchise-sync" id="syncRelationsToFranchiseBtn" style="display:none;" title="Прив'язати всі зв'язані частини до цієї франшизи">
                  <i class="bi bi-collection-plus"></i> <span>Прив'язати зв'язки (<span class="mono-num" id="unlinkedRelationsCount">0</span>)</span>
                </button>
              </div>

              <div class="franchise-rename-inline-box" id="renameFranchiseInlineBox" style="display: none;">
                <input type="text" id="renameFranchiseNameInput" class="ui-input" placeholder="Нова назва франшизи..." style="flex: 1;">
                <button type="button" class="ui-btn primary small" id="submitRenameFranchiseBtn">
                  <i class="bi bi-check2"></i> <span>Зберегти</span>
                </button>
                <button type="button" class="ui-btn small" id="cancelRenameFranchiseBtn">
                  Скасувати
                </button>
              </div>

              <div class="franchise-rename-inline-box franchise-merge-inline-box" id="mergeFranchiseInlineBox" style="display: none;">
                <div class="franchise-select-wrapper">
                  <input type="text" id="mergeFranchiseSearchInput" class="ui-input" placeholder="Оберіть цільову франшизу для злиття..." autocomplete="off">
                  <div id="mergeFranchiseSearchResults" class="franchise-search-dropdown" style="display: none;"></div>
                </div>
                <button type="button" class="ui-btn primary small" id="submitMergeFranchiseBtn" disabled>
                  <i class="bi bi-union"></i> <span>Об'єднати в обрану</span>
                </button>
                <button type="button" class="ui-btn small" id="cancelMergeFranchiseBtn">
                  Скасувати
                </button>
              </div>

              <div class="franchise-assign-row">
                <div class="franchise-select-wrapper">
                  <input type="text" id="franchiseSearchInput" class="ui-input" placeholder="Пошук франшизи за назвою..." autocomplete="off">
                  <div id="franchiseSearchResults" class="franchise-search-dropdown" style="display: none;"></div>
                </div>
                <button type="button" class="ui-btn primary" id="saveFranchiseBtn" disabled>
                  <i class="bi bi-check2"></i>
                  <span>Прив'язати</span>
                </button>
                <button type="button" class="ui-btn" id="openNewFranchiseInlineBtn" title="Створити нову франшизу">
                  <i class="bi bi-plus-lg"></i>
                  <span>Нова франшиза</span>
                </button>
              </div>

              <!-- Inline New Franchise Input -->
              <div id="newFranchiseInlineBox" class="new-franchise-inline-box" style="display: none;">
                <input type="text" id="newFranchiseNameInput" class="ui-input" placeholder="Введіть назву нової франшизи..." style="flex: 1;">
                <label class="new-franchise-relations-checkbox" id="newFranchiseRelationsLabel">
                  <input type="checkbox" id="newFranchiseIncludeRelationsCb" checked>
                  <span>Прив'язати також усі зв'язки (<span class="mono-num" id="newFranchiseRelationsCount">${(anime.relations || []).length}</span>)</span>
                </label>
                <button type="button" class="ui-btn primary" id="createNewFranchiseSubmitBtn">Створити і прив'язати</button>
                <button type="button" class="ui-btn" id="cancelNewFranchiseBtn">Скасувати</button>
              </div>
            </div>
          </div>

          <!-- Section 2: Direct Relations -->
          <div class="relations-sub-section">
            <div class="relations-sub-header">
              <div>
                <h3 class="relations-sub-title"><i class="bi bi-diagram-3"></i> Прямі зв'язки ("Пов'язані частини")</h3>
                <p class="relations-sub-desc">Безпосередні сиквели, приквели, спінофи чи супутні історії</p>
              </div>
            </div>

            <!-- Add Relation Bar -->
            <div class="add-relation-bar">
              <div class="relation-search-box">
                <input type="text" id="relationSearchInput" class="ui-input" placeholder="Пошук тайтлу для зв'язку за назвою..." autocomplete="off">
                <div id="relationSearchResults" class="relation-search-dropdown" style="display: none;"></div>
              </div>
              <select id="relationTypeSelect" class="ui-select relation-type-picker">
                <option value="sequel">Сиквел (наступна частина)</option>
                <option value="prequel">Приквел (попередня частина)</option>
                <option value="side_story">Побічна історія</option>
                <option value="spin_off">Спіноф</option>
                <option value="alternative_version">Альтернативна версія</option>
                <option value="parent_story">Основна історія</option>
                <option value="summary">Рекап / зміст</option>
                <option value="full_story">Повна версія</option>
                <option value="related" selected>Пов'язане</option>
              </select>
              <button type="button" class="ui-btn primary" id="addRelationSubmitBtn" disabled>
                <i class="bi bi-link-45deg"></i>
                <span>Додати зв'язок</span>
              </button>
            </div>

            <div id="modalRelationsList" class="relations-manager-list">
              <div class="ui-spinner spinner-center"></div>
            </div>
          </div>

          <!-- Section 3: Hikka Relations Finder -->
          <div class="relations-sub-section hikka-finder-section">
            <div class="relations-sub-header">
              <div>
                <h3 class="relations-sub-title"><i class="bi bi-magic"></i> Автопошук зв'язків з Hikka</h3>
                <p class="relations-sub-desc">Перевіряє зв'язки через API Hikka, знаходить відповідні тайтли в нашій базі та пропонує запарсити відсутні</p>
              </div>
              <button type="button" class="ui-btn primary" id="findHikkaRelationsBtn">
                <i class="bi bi-search"></i>
                <span>Знайти на Hikka</span>
              </button>
            </div>

            <div id="hikkaRelationsResults" class="hikka-relations-results" style="display: none;">
              <!-- Rendered on demand -->
            </div>
          </div>

        </div>
      </div>
    </div>
  `;


  const form = modal.querySelector('#animeEditModalForm');
  const closeBtn = modal.querySelector('#closeAnimeEditModalBtn');
  const cancelBtn = modal.querySelector('#cancelAnimeEditModalBtn');
  const saveBtn = modal.querySelector('#saveAnimeEditModalBtn');
  const postersCountBadge = modal.querySelector('#modalPostersCount');
  const tabBtns = modal.querySelectorAll('.modal-tab-btn');
  const tabGeneral = modal.querySelector('#modalTabGeneral');
  const tabPosters = modal.querySelector('#modalTabPosters');
  const tabRelations = modal.querySelector('#modalTabRelations');
  // Posters and Relations tab components manage their internal DOM elements

  // Tab switching
  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      tabBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      btn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
      const tab = btn.dataset.tab;
      if (tab === 'general') {
        tabGeneral.style.display = 'flex';
        tabPosters.style.display = 'none';
        tabRelations.style.display = 'none';
      } else if (tab === 'posters') {
        tabGeneral.style.display = 'none';
        tabPosters.style.display = 'flex';
        tabRelations.style.display = 'none';
        loadPosters();
      } else if (tab === 'relations') {
        tabGeneral.style.display = 'none';
        tabPosters.style.display = 'none';
        tabRelations.style.display = 'flex';
        loadRelationsTab();
      }
    });
  });


  const { forceClose, signal } = setupModalDismiss(modal, {
    closeButtons: [closeBtn, cancelBtn],
    onDismiss: async () => {
      if (isDirty()) {
        const discard = await confirmUnsavedChanges({
          title: 'Незбережені зміни',
          message: 'У формі тайтлу є незбережені дані. Якщо закрити вікно зараз, всі внесені зміни буде втрачено. Дійсно закрити?',
        });
        if (!discard) return false;
      }
      return true;
    },
  });

  // Setup Posters and Relations tabs
  const { loadPosters } = setupAnimePostersTab({ modal, anime, onSaved });
  const { loadRelationsTab } = setupAnimeRelationsTab({ modal, anime, onSaved, signal });

  const { getFormData, isDirty } = initAnimeForm(form, anime, { prefix: 'modalAnime' });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> <span>Збереження...</span>';
    }

    const payload = getFormData();

    try {
      const res = await Api.adminUpdateAnime(anime.id, payload);
      forceClose();
      showToast(`Тайтл «${res.anime.title}» успішно збережено!`, 'success');
      if (typeof onSaved === 'function') {
        onSaved(res.anime);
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

/**
 * Triggers sync with Hikka for the given anime, merges data, and updates record.
 */
export async function syncAnimeWithHikka(anime, onSynced, triggerBtn = null) {
  if (!isAdminAuthenticated()) {
    const authenticated = await promptAdminLogin();
    if (!authenticated) return;
  }

  let hikkaUrl = anime.hikka_url;
  if (!hikkaUrl) {
    hikkaUrl = prompt('Введіть посилання на тайтл на Hikka.io або slug:');
    if (!hikkaUrl || !hikkaUrl.trim()) return;
  }

  const origBtnContent = triggerBtn ? triggerBtn.innerHTML : null;
  if (triggerBtn) {
    triggerBtn.disabled = true;
    const isIconOnly = triggerBtn.classList.contains('is-icon-only');
    triggerBtn.innerHTML = isIconOnly
      ? '<i class="bi bi-arrow-repeat spin" aria-hidden="true"></i>'
      : '<i class="bi bi-arrow-repeat spin" aria-hidden="true"></i> <span>Оновлення...</span>';
  }

  try {
    const parsed = await Api.adminParseHikka(hikkaUrl.trim());

    // Merge parsed fields with existing anime details
    const existingSynonyms = Array.isArray(anime.synonyms) ? anime.synonyms : [];
    const parsedSynonyms = Array.isArray(parsed.synonyms) ? parsed.synonyms : [];
    const mergedSynonyms = [...existingSynonyms];
    for (const s of parsedSynonyms) {
      if (s && !mergedSynonyms.some(e => e.toLowerCase() === s.toLowerCase())) {
        mergedSynonyms.push(s);
      }
    }

    const mergedPayload = {
      title: parsed.title || anime.title,
      romaji: parsed.romaji || anime.romaji,
      synonyms: mergedSynonyms,
      format: parsed.format || anime.format,
      format_cpr: anime.format_cpr || null,
      year: parsed.year || anime.year,
      genre: anime.genre || null,
      status: parsed.status || anime.status,
      season: parsed.season || anime.season,
      duration: parsed.duration !== undefined && parsed.duration !== null ? parsed.duration : anime.duration,
      episodes: parsed.episodes || anime.episodes,
      score_mal: parsed.score_mal !== undefined && parsed.score_mal !== null ? parsed.score_mal : anime.score_mal,
      score_hikka: parsed.score_hikka !== undefined && parsed.score_hikka !== null ? parsed.score_hikka : anime.score_hikka,
      mal_id: parsed.mal_id || anime.mal_id,
      poster: parsed.poster || anime.poster,
      hikka_poster: parsed.hikka_poster || anime.hikka_poster,
      hikka_url: parsed.hikka_url || anime.hikka_url,
      cover: anime.cover || null,
      anitube: anime.anitube || null,
      uaserial: anime.uaserial || null,
      uakino: anime.uakino || null,
      mikai: anime.mikai || null,
      tg_channel: anime.tg_channel || null,
    };

    const res = await Api.adminUpdateAnime(anime.id, mergedPayload);
    showToast(`Дані тайтлу «${res.anime.title}» успішно оновлено з Hikka!`, 'success');

    if (typeof onSynced === 'function') {
      onSynced(res.anime);
    }
  } catch (err) {
    showToast(`Помилка оновлення з Hikka: ${err.message}`, 'error');
  } finally {
    if (triggerBtn && origBtnContent) {
      triggerBtn.disabled = false;
      triggerBtn.innerHTML = origBtnContent;
    }
  }
}
