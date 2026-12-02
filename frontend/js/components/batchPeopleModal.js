/**
 * Batch People Add Modal Component
 * Allows pasting a comma/newline separated list of names (e.g. "Shaarkii, RayDimon, Odysseus, MeloRin"),
 * resolves each name against the database via Fuse.js fuzzy search,
 * and allows batch adding or quick-creating missing people in one click.
 */

import {
  parseBatchNames,
  matchBatchPeople,
  addPersonToStore,
  recordRecentParticipant,
  getWorksWord,
} from '../helpers/peopleSearch.js';
import { Api } from '../api.js';
import { isAdminAuthenticated, promptAdminLogin } from './adminAuth.js';
import { showToast, escapeAttr } from './animeForm.js';

let activeModal = null;

/**
 * Opens the batch people modal dialog.
 * @param {Object} options
 * @param {'voice'|'translate'} options.role - 'voice' or 'translate'
 * @param {Array<Object>} options.currentSelected - currently selected people array [{ id, name, ... }]
 * @param {string} [options.initialText] - optional pre-filled text in the textarea
 * @param {Function} options.onAdd - callback called with array of selected people to append
 */
export async function openBatchPeopleModal({ role = 'voice', currentSelected = [], initialText = '', onAdd = null }) {
  if (activeModal) {
    activeModal.remove();
    activeModal = null;
  }

  const isVoice = role === 'voice';
  const roleTitle = isVoice ? 'Актори озвучення' : 'Перекладачі';
  const roleIcon = isVoice ? 'bi-mic' : 'bi-translate';
  const roleTag = isVoice ? 'Озвучення' : 'Переклад';

  const modal = document.createElement('dialog');
  modal.className = 'ui-dialog batch-people-dialog';
  modal.id = 'batchPeopleModal';

  modal.innerHTML = `
    <div class="batch-dialog-content">
      <div class="batch-dialog-header">
        <div class="batch-dialog-title-box">
          <i class="bi ${roleIcon} batch-dialog-icon"></i>
          <div>
            <h3 class="batch-dialog-title">Пакетне додавання: ${escapeAttr(roleTitle)}</h3>
            <p class="batch-dialog-subtitle">Введіть імена або сирий текст титрів (автоматично очищає ролі, емодзі та посилання)</p>
          </div>
        </div>
        <button type="button" class="edit-modal-close-btn" id="closeBatchPeopleModalBtn" title="Закрити">&times;</button>
      </div>

      <div class="batch-dialog-body">
        <div class="batch-input-group">
          <label class="form-label" for="batchPeopleTextarea">Список імен учасників</label>
          <textarea 
            id="batchPeopleTextarea" 
            class="ui-input batch-textarea" 
            rows="3" 
            placeholder="Введіть імена або вставте титри... Наприклад: Shaarkii, RayDimon або Ферн - [LinLin](url), Штарк - Con_Artist">${escapeAttr(initialText)}</textarea>
          <div class="batch-input-actions">
            <button type="button" class="ui-btn small secondary" id="batchProcessBtn">
              <i class="bi bi-magic"></i>
              <span>Обробити список</span>
            </button>
            <button type="button" class="ui-btn small text-secondary" id="batchClearBtn">
              <i class="bi bi-x-circle"></i>
              <span>Очистити</span>
            </button>
          </div>
        </div>

        <div id="batchResultsContainer" class="batch-results-wrap" style="display: none;">
          <div class="batch-results-header">
            <span class="batch-results-title">
              <i class="bi bi-check2-circle"></i>
              <span>Результати розпізнавання</span>
            </span>
            <span class="batch-results-count" id="batchResultsCountBadge">0 обрано</span>
          </div>

          <div id="batchItemsList" class="batch-items-list"></div>
        </div>
      </div>

      <div class="batch-dialog-footer">
        <button type="button" class="ui-btn" id="batchCancelBtn">Скасувати</button>
        <button type="button" class="ui-btn primary" id="batchSubmitBtn" disabled>
          <i class="bi bi-plus-lg"></i>
          <span id="batchSubmitBtnText">Додати обраних</span>
        </button>
      </div>
    </div>
  `;

  document.body.appendChild(modal);
  activeModal = modal;

  const textarea = modal.querySelector('#batchPeopleTextarea');
  const processBtn = modal.querySelector('#batchProcessBtn');
  const clearBtn = modal.querySelector('#batchClearBtn');
  const resultsContainer = modal.querySelector('#batchResultsContainer');
  const itemsList = modal.querySelector('#batchItemsList');
  const countBadge = modal.querySelector('#batchResultsCountBadge');
  const submitBtn = modal.querySelector('#batchSubmitBtn');
  const submitBtnText = modal.querySelector('#batchSubmitBtnText');
  const closeBtn = modal.querySelector('#closeBatchPeopleModalBtn');
  const cancelBtn = modal.querySelector('#batchCancelBtn');

  let currentBatchData = [];

  const closeModal = () => {
    modal.close();
    modal.remove();
    activeModal = null;
  };

  closeBtn?.addEventListener('click', closeModal);
  cancelBtn?.addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });

  clearBtn?.addEventListener('click', () => {
    textarea.value = '';
    resultsContainer.style.display = 'none';
    itemsList.innerHTML = '';
    currentBatchData = [];
    updateSubmitButton();
    textarea.focus();
  });

  function updateSubmitButton() {
    const selectedCount = currentBatchData.filter(item => item.isChecked && item.matchedPerson).length;
    submitBtn.disabled = selectedCount === 0;
    countBadge.textContent = `${selectedCount} обрано`;
    submitBtnText.textContent = selectedCount > 0 
      ? `Додати обраних (${selectedCount})` 
      : 'Додати обраних';
  }

  async function processInput() {
    const raw = textarea.value.trim();
    if (!raw) {
      showToast('Введіть або скопіюйте хоча б одне ім\'я', 'warning');
      return;
    }

    const names = parseBatchNames(raw);
    if (names.length === 0) {
      showToast('Не знайдено жодного валідного імені', 'warning');
      return;
    }

    // Format textarea with cleaned nicknames (preserving extra_info if present)
    textarea.value = names
      .map(item => (item.extra_info ? `${item.name} (${item.extra_info})` : item.name))
      .join(', ');

    processBtn.disabled = true;
    processBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> Обробка...';

    try {
      const selectedIds = currentSelected.map(p => p.id);
      const matched = await matchBatchPeople(names, selectedIds);

      currentBatchData = matched.map((m, idx) => ({
        index: idx,
        rawName: m.cleanName || m.rawName,
        cleanName: m.cleanName || m.rawName,
        extraInfo: m.extraInfo || '',
        matchedPerson: m.matchedPerson,
        status: m.status,
        score: m.score,
        alternatives: m.alternatives || [],
        isChecked: Boolean(m.matchedPerson && m.status !== 'already_selected'),
      }));

      renderResults();
      resultsContainer.style.display = 'block';
    } catch (err) {
      showToast('Помилка обробки імен: ' + err.message, 'danger');
    } finally {
      processBtn.disabled = false;
      processBtn.innerHTML = '<i class="bi bi-magic"></i> <span>Обробити список</span>';
    }
  }

  function renderResults() {
    if (!itemsList) return;

    if (currentBatchData.length === 0) {
      itemsList.innerHTML = '<div class="batch-empty-hint">Немає елементів для відображення</div>';
      updateSubmitButton();
      return;
    }

    itemsList.innerHTML = currentBatchData.map(item => {
      const p = item.matchedPerson;
      const displayName = item.cleanName || item.rawName;
      const isAlready = item.status === 'already_selected';
      const isExact = item.status === 'exact';
      const isFuzzy = item.status === 'fuzzy';
      const isNotFound = item.status === 'not_found';

      let statusBadge = '';
      if (isAlready) {
        statusBadge = '<span class="ui-badge blue"><i class="bi bi-check2-all"></i> Вже у списку</span>';
      } else if (isExact) {
        statusBadge = '<span class="ui-badge green"><i class="bi bi-check2"></i> Збіг</span>';
      } else if (isFuzzy) {
        statusBadge = `<span class="ui-badge yellow" title="Схожість: ${item.score}%"><i class="bi bi-exclamation-triangle"></i> Схоже</span>`;
      } else {
        statusBadge = '<span class="ui-badge neutral">Не знайдено</span>';
      }

      return `
        <div class="batch-match-row ${item.isChecked ? 'is-checked' : ''} ${isAlready ? 'is-disabled' : ''}" data-index="${item.index}">
          <label class="batch-match-checkbox-label">
            <input type="checkbox" class="batch-item-checkbox" ${item.isChecked ? 'checked' : ''} ${isAlready || isNotFound ? 'disabled' : ''}>
          </label>

          <div class="batch-match-input-name" title="Розпізнаний нікнейм">
            <i class="bi bi-type"></i>
            <span>${escapeAttr(displayName)}</span>
            ${item.extraInfo ? `<span class="batch-match-extra mono-num" title="Додаткова інформація">(${escapeAttr(item.extraInfo)})</span>` : ''}
          </div>

          <div class="batch-match-arrow">
            <i class="bi bi-arrow-right"></i>
          </div>

          <div class="batch-match-target-col">
            ${p ? `
              <div class="batch-match-person">
                ${p.avatar 
                  ? `<img src="${escapeAttr(p.avatar)}" class="batch-match-avatar" alt="">` 
                  : `<div class="batch-match-avatar-placeholder"><i class="bi ${roleIcon}"></i></div>`
                }
                <div class="batch-match-person-info">
                  <div class="batch-match-person-name">
                    <strong>${escapeAttr(p.name)}</strong>
                    ${item.extraInfo ? `<span class="batch-match-extra mono-num" title="Додаткова інформація">(${escapeAttr(item.extraInfo)})</span>` : ''}
                    ${p.team_name ? `<span class="batch-match-team"><i class="bi bi-people-fill"></i> ${escapeAttr(p.team_name)}</span>` : ''}
                    ${p.releases_count !== undefined ? `<span class="batch-match-works"><span style="opacity:0.4;">•</span> <span class="mono-num">${p.releases_count}</span> ${getWorksWord(p.releases_count)}</span>` : ''}
                  </div>
                  ${item.alternatives.length > 0 ? `
                    <div class="batch-match-alternatives-wrap">
                      <select class="batch-alt-select" data-index="${item.index}" title="Змінити кандидата">
                        <option value="${p.id}" selected>${escapeAttr(p.name)} (найкращий)</option>
                        ${item.alternatives.map(alt => `
                          <option value="${alt.id}">${escapeAttr(alt.name)}</option>
                        `).join('')}
                      </select>
                    </div>
                  ` : ''}
                </div>
              </div>
            ` : `
              <div class="batch-match-missing">
                <span class="batch-missing-text">У базі немає «${escapeAttr(displayName)}»</span>
                <button type="button" class="ui-btn small secondary batch-create-btn" data-index="${item.index}" data-name="${escapeAttr(displayName)}">
                  <i class="bi bi-person-plus-fill"></i>
                  <span>Створити</span>
                </button>
              </div>
            `}
          </div>

          <div class="batch-match-status-col">
            ${statusBadge}
          </div>
        </div>
      `;
    }).join('');

    // Attach row events
    itemsList.querySelectorAll('.batch-match-row').forEach(row => {
      const idx = parseInt(row.dataset.index, 10);
      const checkbox = row.querySelector('.batch-item-checkbox');

      checkbox?.addEventListener('change', () => {
        if (currentBatchData[idx]) {
          currentBatchData[idx].isChecked = checkbox.checked;
          row.classList.toggle('is-checked', checkbox.checked);
          updateSubmitButton();
        }
      });

      // Quick create button event
      const createBtn = row.querySelector('.batch-create-btn');
      if (createBtn) {
        createBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const nameToCreate = createBtn.dataset.name;
          if (!nameToCreate) return;

          if (!isAdminAuthenticated()) {
            const auth = await promptAdminLogin();
            if (!auth) return;
          }

          createBtn.disabled = true;
          createBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> Створення...';

          try {
            const res = await Api.adminCreatePerson({
              name: nameToCreate,
              roles: [roleTag],
            });

            const newPerson = res.person;
            addPersonToStore(newPerson, role);
            recordRecentParticipant(newPerson.id, role);

            // Update row item
            currentBatchData[idx].matchedPerson = newPerson;
            currentBatchData[idx].status = 'exact';
            currentBatchData[idx].isChecked = true;

            showToast(`Людину «${newPerson.name}» створено!`, 'success');
            renderResults();
          } catch (err) {
            showToast(`Помилка створення: ${err.message}`, 'danger');
            createBtn.disabled = false;
            createBtn.innerHTML = '<i class="bi bi-person-plus-fill"></i> <span>Створити</span>';
          }
        });
      }

      // Alternative select event
      const altSelect = row.querySelector('.batch-alt-select');
      if (altSelect) {
        altSelect.addEventListener('change', () => {
          const chosenId = parseInt(altSelect.value, 10);
          const item = currentBatchData[idx];
          if (!item) return;

          if (item.matchedPerson && item.matchedPerson.id === chosenId) {
            return;
          }

          const chosenAlt = item.alternatives.find(a => a.id === chosenId);
          if (chosenAlt) {
            // Swap
            item.alternatives = [item.matchedPerson, ...item.alternatives.filter(a => a.id !== chosenId)];
            item.matchedPerson = chosenAlt;
            item.status = 'exact';
            item.isChecked = true;
            renderResults();
          }
        });
      }
    });

    updateSubmitButton();
  }

  processBtn?.addEventListener('click', processInput);
  textarea?.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      processInput();
    }
  });

  submitBtn?.addEventListener('click', () => {
    const toAdd = currentBatchData
      .filter(item => item.isChecked && item.matchedPerson)
      .map(item => ({
        ...item.matchedPerson,
        extra_info: item.extraInfo || '',
      }));

    if (toAdd.length === 0) return;

    // Record each in recent storage for this role
    toAdd.forEach(p => recordRecentParticipant(p.id, role));

    closeModal();

    if (typeof onAdd === 'function') {
      onAdd(toAdd);
    }

    showToast(`Успішно додано ${toAdd.length} учасників до релізу!`, 'success');
  });

  modal.showModal();

  // If initial text was passed (e.g. from comma in input), auto process
  if (initialText && initialText.trim()) {
    processInput();
  } else {
    setTimeout(() => textarea?.focus(), 50);
  }
}
