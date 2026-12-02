/**
 * Release People Picker Component
 * Interactive search, recent chips, guest team assignment, and quick creation for voice actors & translators.
 */

import { Api } from '../api.js';
import { isAdminAuthenticated, promptAdminLogin } from './adminAuth.js';
import { showToast } from './animeForm.js';
import { escapeAttr } from '../helpers/formUtils.js';
import {
  getWorksWord,
  recordRecentParticipant,
  getRecentPeople,
  searchPeopleFuzzy,
  addPersonToStore,
  parseBatchNames,
} from '../helpers/peopleSearch.js';
import { cleanNickname } from '../helpers/nicknameCleaner.js';
import { openBatchPeopleModal } from './batchPeopleModal.js';
import { openGuestTeamPickerModal } from './releaseModals.js';

export function setupPeoplePicker({
  boxEl,
  inputEl,
  dropdownEl,
  recentChipsEl,
  batchBtnEl,
  selectedList,
  role,
  roleIcon,
  emptyText,
  prefix = 'rel',
  onChanged = null,
}) {
  const roleKey = role === 'translate' ? 'translate' : 'voice';
  const roleForPerson = roleKey === 'voice' ? 'Озвучення' : 'Переклад';

  function renderPersonMeta(item) {
    const count = typeof item.releases_count === 'number' ? item.releases_count : (parseInt(item.releases_count, 10) || 0);
    const worksWord = getWorksWord(count);
    const worksHtml = `<span class="picker-item-works"><span class="mono-num" style="font-family:'DM Mono', monospace;">${count}</span> ${worksWord}</span>`;
    const teamHtml = item.team_name ? `<span class="picker-item-team"><i class="bi bi-people-fill"></i> ${escapeAttr(item.team_name)}</span>` : '';
    return teamHtml ? `${teamHtml} <span style="opacity:0.4;">•</span> ${worksHtml}` : worksHtml;
  }

  function updateBox() {
    if (!boxEl) return;
    if (selectedList.length === 0) {
      boxEl.innerHTML = `<span style="font-size: 12px; color: var(--text-tertiary);">${emptyText}</span>`;
      if (typeof onChanged === 'function') onChanged();
      updateRecentChips();
      return;
    }
    boxEl.innerHTML = selectedList.map((person, idx) => {
      const guestName = person.guest_team?.name || '';
      const hasExtra = Boolean(person.extra_info && String(person.extra_info).trim());
      return `
        <div class="picker-chip person-participant-chip ${person.guest_team_id ? 'is-guest' : ''}">
          ${person.avatar 
            ? `<img src="${escapeAttr(person.avatar)}" class="picker-avatar-micro" alt="">` 
            : `<i class="bi ${roleIcon}"></i>`
          }
          <span class="person-participant-name">${escapeAttr(person.name)}</span>
          <button type="button" 
            class="chip-extra-info-btn ${hasExtra ? 'is-hidden' : ''}" 
            data-index="${idx}" 
            title="Вказати додаткову інформацію (наприклад, 1-6 або примітка)">
            <i class="bi bi-plus"></i>
          </button>
          <input type="text" 
            class="chip-extra-info-input ${hasExtra ? '' : 'is-hidden'}" 
            data-index="${idx}" 
            placeholder="1-6" 
            value="${escapeAttr(person.extra_info || '')}" 
            title="Додаткова інформація (наприклад: 1-6 або примітка)"
          />
          ${person.guest_team_id ? `
            <span class="chip-guest-badge" title="Запрошений гість з команди: ${escapeAttr(guestName)}">
              <i class="bi bi-box-arrow-in-right"></i>
              <span class="chip-guest-team-name">${escapeAttr(guestName || `Команда #${person.guest_team_id}`)}</span>
              <button type="button" class="chip-guest-clear-btn" data-index="${idx}" title="Прибрати статус гостя">&times;</button>
            </span>
          ` : `
            <button type="button" class="chip-guest-btn" data-index="${idx}" title="Вказати гостьову команду для ${escapeAttr(person.name)}">
              <i class="bi bi-box-arrow-in-right"></i>
              <span>Гість</span>
            </button>
          `}
          <button type="button" class="picker-chip-remove picker-icon-btn" data-index="${idx}" title="Прибрати">
            <i class="bi bi-x-circle-fill"></i>
          </button>
        </div>
      `;
    }).join('');

    boxEl.querySelectorAll('.chip-extra-info-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.index, 10);
        const input = boxEl.querySelector(`.chip-extra-info-input[data-index="${idx}"]`);
        if (input) {
          btn.classList.add('is-hidden');
          input.classList.remove('is-hidden');
          input.focus();
        }
      });
    });

    boxEl.querySelectorAll('.chip-extra-info-input').forEach(input => {
      input.addEventListener('click', (e) => e.stopPropagation());
      input.addEventListener('input', (e) => {
        const idx = parseInt(input.dataset.index, 10);
        if (selectedList[idx]) {
          selectedList[idx].extra_info = e.target.value;
          if (typeof onChanged === 'function') onChanged();
        }
      });
      input.addEventListener('blur', (e) => {
        const idx = parseInt(input.dataset.index, 10);
        const val = e.target.value.trim();
        if (selectedList[idx]) {
          selectedList[idx].extra_info = val || '';
          if (typeof onChanged === 'function') onChanged();
        }
        if (!val) {
          input.classList.add('is-hidden');
          const btn = boxEl.querySelector(`.chip-extra-info-btn[data-index="${idx}"]`);
          if (btn) btn.classList.remove('is-hidden');
        }
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          input.blur();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          if (!input.value.trim()) {
            input.blur();
          }
        }
      });
    });

    boxEl.querySelectorAll('.chip-guest-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.index, 10);
        const person = selectedList[idx];
        if (person) {
          openGuestTeamPickerModal({
            person,
            onSelect: (team) => {
              if (team) {
                person.guest_team_id = team.id;
                person.guest_team = { id: team.id, name: team.name };
              } else {
                person.guest_team_id = null;
                person.guest_team = null;
              }
              updateBox();
            }
          });
        }
      });
    });

    boxEl.querySelectorAll('.chip-guest-clear-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.index, 10);
        if (selectedList[idx]) {
          selectedList[idx].guest_team_id = null;
          selectedList[idx].guest_team = null;
          updateBox();
        }
      });
    });

    boxEl.querySelectorAll('.picker-chip-remove').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.index, 10);
        selectedList.splice(idx, 1);
        updateBox();
        updateRecentChips();
      });
    });

    if (typeof onChanged === 'function') onChanged();
    updateRecentChips();
  }

  async function updateRecentChips() {
    if (!recentChipsEl) return;
    try {
      const recentPeople = await getRecentPeople({ role: roleKey, limit: 10 });
      if (!recentPeople || recentPeople.length === 0) {
        recentChipsEl.innerHTML = '<span class="recent-people-loading">Немає нещодавно доданих</span>';
        return;
      }

      recentChipsEl.innerHTML = recentPeople.map(person => {
        const isSelected = selectedList.some(p => p.id === person.id);
        return `
          <button type="button" class="recent-person-chip ${isSelected ? 'is-selected' : ''}" data-id="${person.id}" data-name="${escapeAttr(person.name)}" data-avatar="${escapeAttr(person.avatar || '')}" title="${escapeAttr(person.name)}${isSelected ? ' (вже додано)' : ''}">
            ${person.avatar 
              ? `<img src="${escapeAttr(person.avatar)}" class="recent-person-thumb" alt="">` 
              : `<i class="bi ${roleIcon}"></i>`
            }
            <span class="recent-person-name">${escapeAttr(person.name)}</span>
            <i class="bi ${isSelected ? 'bi-check2' : 'bi-plus'} recent-person-action"></i>
          </button>
        `;
      }).join('');

      recentChipsEl.querySelectorAll('.recent-person-chip').forEach(chip => {
        chip.addEventListener('click', (e) => {
          e.preventDefault();
          const id = parseInt(chip.dataset.id, 10);
          const name = chip.dataset.name;
          const avatar = chip.dataset.avatar || null;

          const existingIdx = selectedList.findIndex(p => p.id === id);
          if (existingIdx >= 0) {
            selectedList.splice(existingIdx, 1);
          } else {
            selectedList.push({ id, name, avatar });
            recordRecentParticipant(id, roleKey);
          }
          updateBox();
          updateRecentChips();
        });
      });
    } catch (err) {
      console.warn('Could not render recent chips:', err);
    }
  }

  async function showRecentInDropdown() {
    if (!dropdownEl) return;
    try {
      const recentPeople = await getRecentPeople({ role: roleKey, limit: 10 });
      if (!recentPeople || recentPeople.length === 0) {
        dropdownEl.classList.add('is-hidden');
        dropdownEl.innerHTML = '';
        return;
      }

      let html = `
        <div class="picker-dropdown-header">
          <i class="bi bi-clock-history"></i>
          <span>Останні додані люди</span>
        </div>
      `;

      html += recentPeople.map(item => `
        <div class="picker-item" data-id="${item.id}" data-name="${escapeAttr(item.name)}" data-avatar="${escapeAttr(item.avatar || '')}">
          ${item.avatar 
            ? `<img src="${escapeAttr(item.avatar)}" class="picker-avatar-thumb" alt="">` 
            : `<i class="bi ${roleIcon} picker-item-placeholder-icon"></i>`
          }
          <div class="picker-item-details">
            <div class="picker-item-title-truncate">${escapeAttr(item.name)}</div>
            <div class="picker-item-meta picker-item-subtitle-meta">
              ${renderPersonMeta(item)}
            </div>
          </div>
          ${selectedList.some(p => p.id === item.id) ? '<i class="bi bi-check2 picker-check-icon"></i>' : ''}
        </div>
      `).join('');

      dropdownEl.innerHTML = html;

      dropdownEl.querySelectorAll('.picker-item').forEach(itemEl => {
        itemEl.addEventListener('click', () => {
          const id = parseInt(itemEl.dataset.id, 10);
          const name = itemEl.dataset.name;
          const avatar = itemEl.dataset.avatar || null;
          if (!selectedList.some(p => p.id === id)) {
            selectedList.push({ id, name, avatar });
            recordRecentParticipant(id, roleKey);
            updateBox();
            updateRecentChips();
          }
          dropdownEl.classList.add('is-hidden');
          if (inputEl) inputEl.value = '';
        });
      });

      dropdownEl.classList.remove('is-hidden');
    } catch (err) {
      console.warn('Could not populate recent dropdown:', err);
    }
  }

  let lastRawPastedText = '';

  function handleBatchAddResult(newPeople) {
    for (const person of newPeople) {
      if (!selectedList.some(item => item.id === person.id)) {
        selectedList.push({
          id: person.id,
          name: person.name,
          avatar: person.avatar || null,
          extra_info: person.extra_info || '',
        });
        recordRecentParticipant(person.id, roleKey);
      }
    }
    updateBox();
    updateRecentChips();
    if (inputEl) inputEl.value = '';
    lastRawPastedText = '';
  }

  if (inputEl && dropdownEl) {
    inputEl.addEventListener('focus', () => {
      if (!inputEl.value.trim()) {
        showRecentInDropdown();
      }
    });

    inputEl.addEventListener('paste', (e) => {
      const pasted = e.clipboardData?.getData('text/plain') || '';
      if (pasted && (pasted.includes('\n') || pasted.includes('\r'))) {
        e.preventDefault();
        lastRawPastedText = pasted;
        const cleanedPreview = parseBatchNames(pasted)
          .map(item => (item.extra_info ? `${item.name} (${item.extra_info})` : item.name))
          .join(', ');
        inputEl.value = cleanedPreview || pasted.replace(/\r?\n+/g, ', ');
        inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      } else {
        lastRawPastedText = '';
      }
    });

    let debounceTimer = null;
    inputEl.addEventListener('input', () => {
      clearTimeout(debounceTimer);
      const q = inputEl.value.trim();
      if (!q) {
        lastRawPastedText = '';
        showRecentInDropdown();
        return;
      }

      debounceTimer = setTimeout(async () => {
        try {
          let html = '';
          const parsedBatch = parseBatchNames(lastRawPastedText || q);
          const isBatchOrCredits =
            parsedBatch.length > 1 ||
            q.includes(',') ||
            q.includes(';') ||
            q.includes('\n') ||
            q.includes('t.me/') ||
            q.includes('http://') ||
            q.includes('https://');

          // Detect batch input or raw credits with links
          if (isBatchOrCredits) {
            html += `
              <div class="picker-batch-prompt" id="${prefix}_batch_prompt_click">
                <i class="bi bi-list-check" style="font-size: 16px;"></i>
                <span>Виявлено список імен (${parsedBatch.length}). <strong>Відкрити пакетне додавання</strong></span>
              </div>
            `;
          }

          const singleQuery = parsedBatch.length === 1 ? parsedBatch[0].name : (cleanNickname(q) || q);
          const searchMatches = await searchPeopleFuzzy(singleQuery, 10);
          const items = searchMatches.map(m => m.item || m);

          if (items && items.length > 0) {
            html += items.map(item => `
              <div class="picker-item" data-id="${item.id}" data-name="${escapeAttr(item.name || item.title)}" data-avatar="${escapeAttr(item.avatar || item.image || '')}">
                ${item.avatar || item.image
                  ? `<img src="${escapeAttr(item.avatar || item.image)}" class="picker-avatar-thumb" alt="">` 
                  : `<i class="bi ${roleIcon} picker-item-placeholder-icon"></i>`
                }
                <div class="picker-item-details">
                  <div class="picker-item-title-truncate">${escapeAttr(item.name || item.title)}</div>
                  <div class="picker-item-meta picker-item-subtitle-meta">
                    ${renderPersonMeta(item)}
                  </div>
                </div>
                ${selectedList.some(p => p.id === item.id) ? '<i class="bi bi-check2 picker-check-icon"></i>' : ''}
              </div>
            `).join('');
          } else {
            html += `<div class="picker-empty-message">Людей за запитом «${escapeAttr(singleQuery)}» не знайдено</div>`;
          }

          // Quick Create Person Action
          if (!isBatchOrCredits || parsedBatch.length === 1) {
            const createName = singleQuery;
            html += `
              <div class="picker-create-item" data-name="${escapeAttr(createName)}" data-role="${roleForPerson}">
                <div class="picker-create-item-content">
                  <i class="bi bi-person-plus-fill picker-create-icon"></i>
                  <span>Створити «<strong>${escapeAttr(createName)}</strong>»</span>
                </div>
                <span class="ui-btn small primary picker-item-action-badge">Швидке створення</span>
              </div>
            `;
          }

          dropdownEl.innerHTML = html;

          const batchPrompt = dropdownEl.querySelector('.picker-batch-prompt');
          if (batchPrompt) {
            batchPrompt.addEventListener('click', (e) => {
              e.stopPropagation();
              dropdownEl.classList.add('is-hidden');
              openBatchPeopleModal({
                role: roleKey,
                currentSelected: selectedList,
                initialText: lastRawPastedText || inputEl.value.trim(),
                onAdd: handleBatchAddResult,
              });
            });
          }

          dropdownEl.querySelectorAll('.picker-item').forEach(itemEl => {
            itemEl.addEventListener('click', () => {
              const id = parseInt(itemEl.dataset.id, 10);
              const name = itemEl.dataset.name;
              const avatar = itemEl.dataset.avatar || null;
              if (!selectedList.some(p => p.id === id)) {
                selectedList.push({ id, name, avatar });
                recordRecentParticipant(id, roleKey);
                updateBox();
                updateRecentChips();
              }
              dropdownEl.classList.add('is-hidden');
              inputEl.value = '';
            });
          });

          const createBtn = dropdownEl.querySelector('.picker-create-item');
          if (createBtn) {
            createBtn.addEventListener('click', async (e) => {
              e.stopPropagation();
              const personName = createBtn.dataset.name;
              const personRole = createBtn.dataset.role;
              if (!personName) return;

              if (!isAdminAuthenticated()) {
                const auth = await promptAdminLogin();
                if (!auth) return;
              }

              createBtn.innerHTML = '<span style="font-size: 12px; color: var(--text-secondary);"><i class="bi bi-arrow-repeat spin"></i> Створення «' + escapeAttr(personName) + '»...</span>';

              try {
                const newRes = await Api.adminCreatePerson({
                  name: personName,
                  roles: personRole ? [personRole] : [],
                });
                const createdPerson = newRes.person;
                addPersonToStore(createdPerson, roleKey);
                if (!selectedList.some(p => p.id === createdPerson.id)) {
                  selectedList.push({
                    id: createdPerson.id,
                    name: createdPerson.name,
                    avatar: createdPerson.avatar || null,
                  });
                  recordRecentParticipant(createdPerson.id, roleKey);
                  updateBox();
                  updateRecentChips();
                }
                dropdownEl.classList.add('is-hidden');
                inputEl.value = '';
                showToast(`Людину «${createdPerson.name}» створено та додано до релізу!`, 'success');
              } catch (err) {
                showToast(`Помилка створення: ${err.message}`, 'error');
              }
            });
          }
          dropdownEl.classList.remove('is-hidden');
        } catch (err) {
          dropdownEl.innerHTML = `<div class="picker-error-message">Помилка пошуку: ${escapeAttr(err.message)}</div>`;
          dropdownEl.classList.remove('is-hidden');
        }
      }, 120);
    });

    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !dropdownEl.classList.contains('is-hidden')) {
        e.stopPropagation();
        e.preventDefault();
        dropdownEl.classList.add('is-hidden');
      }
    });

    const onPeopleDocClick = (e) => {
      if (!dropdownEl.isConnected) {
        document.removeEventListener('click', onPeopleDocClick);
        return;
      }
      if (!inputEl.parentElement?.contains(e.target) && !dropdownEl.contains(e.target)) {
        dropdownEl.classList.add('is-hidden');
      }
    };
    document.addEventListener('click', onPeopleDocClick);
  }

  // Attach batch button listener
  if (batchBtnEl) {
    batchBtnEl.addEventListener('click', (e) => {
      e.preventDefault();
      openBatchPeopleModal({
        role: roleKey,
        currentSelected: selectedList,
        initialText: lastRawPastedText || (inputEl ? inputEl.value.trim() : ''),
        onAdd: handleBatchAddResult,
      });
    });
  }

  updateBox();
  updateRecentChips();

  return { updateBox, updateRecentChips };
}
