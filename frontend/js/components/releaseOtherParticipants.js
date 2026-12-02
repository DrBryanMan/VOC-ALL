/**
 * Release Other Participants & Custom Roles Component
 * Handles sound engineers, timers, editors, custom roles,
 * and per-person guest team assignment.
 */

import { Api } from '../api.js';
import { isAdminAuthenticated, promptAdminLogin } from './adminAuth.js';
import { escapeHtml } from '../views/detailsUtils.js';
import { escapeAttr } from '../helpers/formUtils.js';
import { showToast } from './animeForm.js';
import {
  getAllParticipantRoles,
  saveCustomParticipantRole,
  getParticipantRoleMeta,
} from '../helpers/metaOptions.js';
import { searchPeopleFuzzy, addPersonToStore, getWorksWord } from '../helpers/peopleSearch.js';
import { openGuestTeamPickerModal } from './releaseModals.js';

export function setupOtherParticipantsPicker({
  container,
  prefix = 'rel',
  selectedOtherPeople,
  getSelectedTeams,
  updateParticipantsBadge,
}) {
  const p = prefix;

  const otherRolesPresetsStrip = container.querySelector(`#${p}OtherRolesPresetsStrip`);
  const otherRoleInput = container.querySelector(`#${p}OtherRoleInput`);
  const otherRolesDatalist = container.querySelector(`#${p}OtherRolesDatalist`);
  const otherPersonSearchInput = container.querySelector(`#${p}OtherPersonSearchInput`);
  const otherExtraInfoInput = container.querySelector(`#${p}OtherExtraInfoInput`);
  const otherPersonDropdown = container.querySelector(`#${p}OtherPersonDropdown`);
  const otherGuestTeamSelect = container.querySelector(`#${p}OtherGuestTeamSelect`);
  const addOtherPersonBtn = container.querySelector(`#${p}AddOtherPersonBtn`);
  const selectedOtherPeopleBox = container.querySelector(`#${p}SelectedOtherPeopleBox`);

  let pendingOtherPerson = null;

  function renderPersonMeta(item) {
    const count = typeof item.releases_count === 'number' ? item.releases_count : (parseInt(item.releases_count, 10) || 0);
    const worksWord = getWorksWord(count);
    const worksHtml = `<span class="picker-item-works"><span class="mono-num">${count}</span> ${worksWord}</span>`;
    const teamHtml = item.team_name ? `<span class="picker-item-team"><i class="bi bi-people-fill"></i> ${escapeAttr(item.team_name)}</span>` : '';
    return teamHtml ? `${teamHtml} <span style="opacity:0.4;">•</span> ${worksHtml}` : worksHtml;
  }

  function updateOtherGuestTeamOptions() {
    if (!otherGuestTeamSelect) return;
    const currentVal = otherGuestTeamSelect.value;
    let html = '<option value="">Основна команда</option>';
    const teams = typeof getSelectedTeams === 'function' ? getSelectedTeams() : [];
    if (teams && teams.length > 0) {
      teams.forEach(t => {
        html += `<option value="${t.id}">${escapeHtml(t.custom_name || t.current_name || t.name)}</option>`;
      });
    }
    otherGuestTeamSelect.innerHTML = html;
    if (currentVal && Array.from(otherGuestTeamSelect.options).some(o => o.value === currentVal)) {
      otherGuestTeamSelect.value = currentVal;
    } else {
      otherGuestTeamSelect.value = '';
    }
  }

  function renderOtherRolePresets() {
    if (!otherRolesPresetsStrip) return;
    const allRoles = getAllParticipantRoles();

    if (otherRolesDatalist) {
      otherRolesDatalist.innerHTML = allRoles.map(r => `<option value="${escapeAttr(r.label)}"></option>`).join('');
    }

    otherRolesPresetsStrip.innerHTML = allRoles.map(r => {
      const isSelected = otherRoleInput && otherRoleInput.value.trim().toLowerCase() === r.label.toLowerCase();
      return `
        <button type="button" class="preset-role-pill ${isSelected ? 'is-active' : ''}" data-role="${escapeAttr(r.label)}" title="Обрати роль «${escapeAttr(r.label)}»">
          <i class="bi ${escapeAttr(r.icon || 'bi-sliders')}"></i>
          <span>${escapeHtml(r.label)}</span>
        </button>
      `;
    }).join('');

    otherRolesPresetsStrip.querySelectorAll('.preset-role-pill').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const roleName = btn.dataset.role;
        if (otherRoleInput) {
          otherRoleInput.value = roleName;
          if (otherPersonSearchInput) otherPersonSearchInput.focus();
        }
        otherRolesPresetsStrip.querySelectorAll('.preset-role-pill').forEach(b => b.classList.remove('is-active'));
        btn.classList.add('is-active');
      });
    });
  }

  function renderOtherPeople() {
    if (!selectedOtherPeopleBox) return;
    if (selectedOtherPeople.length === 0) {
      selectedOtherPeopleBox.innerHTML = '<span class="chips-empty-hint">Учасників зі спеціальними ролями не додано</span>';
      if (typeof updateParticipantsBadge === 'function') updateParticipantsBadge();
      return;
    }

    selectedOtherPeopleBox.innerHTML = selectedOtherPeople.map((person, idx) => {
      const meta = getParticipantRoleMeta(person.role);
      const guestName = person.guest_team?.name || '';
      const hasExtra = Boolean(person.extra_info && String(person.extra_info).trim());
      return `
        <div class="picker-chip person-participant-chip other-role-chip ${person.guest_team_id ? 'is-guest' : ''}">
          ${person.avatar 
            ? `<img src="${escapeAttr(person.avatar)}" class="picker-avatar-micro" alt="">` 
            : `<i class="bi ${escapeAttr(meta.icon)}"></i>`
          }
          <span class="person-participant-name">${escapeAttr(person.name)}</span>
          <span class="other-role-tag ${escapeAttr(meta.roleClass || 'role-other')}">
            <i class="bi ${escapeAttr(meta.icon)}"></i>
            <span>${escapeHtml(meta.label)}</span>
          </span>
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
              <button type="button" class="chip-guest-clear-btn other-guest-clear" data-index="${idx}" title="Прибрати статус гостя">&times;</button>
            </span>
          ` : `
            <button type="button" class="chip-guest-btn other-guest-add" data-index="${idx}" title="Вказати гостьову команду для ${escapeAttr(person.name)}">
              <i class="bi bi-box-arrow-in-right"></i>
              <span>Гість</span>
            </button>
          `}
          <button type="button" class="picker-chip-remove other-person-remove picker-icon-btn" data-index="${idx}" title="Видалити">
            <i class="bi bi-x-circle-fill"></i>
          </button>
        </div>
      `;
    }).join('');

    selectedOtherPeopleBox.querySelectorAll('.chip-extra-info-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.index, 10);
        const input = selectedOtherPeopleBox.querySelector(`.chip-extra-info-input[data-index="${idx}"]`);
        if (input) {
          btn.classList.add('is-hidden');
          input.classList.remove('is-hidden');
          input.focus();
        }
      });
    });

    selectedOtherPeopleBox.querySelectorAll('.chip-extra-info-input').forEach(input => {
      input.addEventListener('click', (e) => e.stopPropagation());
      input.addEventListener('input', (e) => {
        const idx = parseInt(input.dataset.index, 10);
        if (selectedOtherPeople[idx]) {
          selectedOtherPeople[idx].extra_info = e.target.value;
        }
      });
      input.addEventListener('blur', (e) => {
        const idx = parseInt(input.dataset.index, 10);
        const val = e.target.value.trim();
        if (selectedOtherPeople[idx]) {
          selectedOtherPeople[idx].extra_info = val || '';
        }
        if (!val) {
          input.classList.add('is-hidden');
          const btn = selectedOtherPeopleBox.querySelector(`.chip-extra-info-btn[data-index="${idx}"]`);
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

    selectedOtherPeopleBox.querySelectorAll('.other-guest-add').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.index, 10);
        const person = selectedOtherPeople[idx];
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
              renderOtherPeople();
            }
          });
        }
      });
    });

    selectedOtherPeopleBox.querySelectorAll('.other-guest-clear').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.index, 10);
        if (selectedOtherPeople[idx]) {
          selectedOtherPeople[idx].guest_team_id = null;
          selectedOtherPeople[idx].guest_team = null;
          renderOtherPeople();
        }
      });
    });

    selectedOtherPeopleBox.querySelectorAll('.other-person-remove').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.index, 10);
        selectedOtherPeople.splice(idx, 1);
        renderOtherPeople();
      });
    });

    if (typeof updateParticipantsBadge === 'function') updateParticipantsBadge();
  }

  function handleAddOtherPerson() {
    const roleVal = (otherRoleInput ? otherRoleInput.value.trim() : '');
    if (!roleVal) {
      showToast('Введіть або оберіть роль (наприклад, Звукорежисер або Таймінг)', 'warning');
      if (otherRoleInput) otherRoleInput.focus();
      return;
    }
    if (!pendingOtherPerson) {
      showToast('Оберіть людину зі списку пошуку', 'warning');
      if (otherPersonSearchInput) otherPersonSearchInput.focus();
      return;
    }

    const alreadyExists = selectedOtherPeople.some(p => p.id === pendingOtherPerson.id && p.role.toLowerCase() === roleVal.toLowerCase());
    if (alreadyExists) {
      showToast(`Ця персона вже має роль «${roleVal}» у поточному релізі`, 'info');
      return;
    }

    const guestTeamVal = otherGuestTeamSelect ? otherGuestTeamSelect.value : '';
    let guestTeamId = null;
    let guestTeamObj = null;
    if (guestTeamVal) {
      guestTeamId = parseInt(guestTeamVal, 10);
      const opt = otherGuestTeamSelect.options[otherGuestTeamSelect.selectedIndex];
      guestTeamObj = { id: guestTeamId, name: opt ? opt.textContent : '' };
    }

    const extraInfoVal = (otherExtraInfoInput ? otherExtraInfoInput.value.trim() : '');

    selectedOtherPeople.push({
      id: pendingOtherPerson.id,
      name: pendingOtherPerson.name,
      avatar: pendingOtherPerson.avatar || null,
      role: roleVal,
      extra_info: extraInfoVal || null,
      guest_team_id: guestTeamId,
      guest_team: guestTeamObj,
    });

    saveCustomParticipantRole(roleVal);
    renderOtherRolePresets();

    pendingOtherPerson = null;
    if (otherPersonSearchInput) otherPersonSearchInput.value = '';
    if (otherExtraInfoInput) otherExtraInfoInput.value = '';
    renderOtherPeople();
    showToast(`Учасника «${selectedOtherPeople[selectedOtherPeople.length - 1].name}» додано з роллю «${roleVal}»!`, 'success');
  }

  if (otherPersonSearchInput && otherPersonDropdown) {
    let otherPersonDebounce = null;
    otherPersonSearchInput.addEventListener('input', () => {
      clearTimeout(otherPersonDebounce);
      const q = otherPersonSearchInput.value.trim();
      pendingOtherPerson = null;
      if (!q) {
        otherPersonDropdown.classList.add('is-hidden');
        otherPersonDropdown.innerHTML = '';
        return;
      }
      otherPersonDebounce = setTimeout(async () => {
        try {
          const res = await searchPeopleFuzzy(q, 8);
          const rawItems = Array.isArray(res) ? res : (res?.people || res?.results || []);
          const items = rawItems.map(m => m?.item || m);
          let html = '';
          if (items && items.length > 0) {
            html += items.map(item => `
              <div class="picker-item picker-dropdown-row" data-id="${item.id}" data-name="${escapeAttr(item.name || '')}" data-avatar="${escapeAttr(item.avatar || '')}">
                ${item.avatar 
                  ? `<img src="${escapeAttr(item.avatar)}" class="picker-avatar-small" alt="">` 
                  : '<i class="bi bi-person" style="font-size:18px; color:var(--text-tertiary);"></i>'
                }
                <div style="flex:1; min-width:0;">
                  <div class="picker-item-title-truncate">${escapeAttr(item.name || '')}</div>
                  <div class="picker-item-meta picker-item-subtitle-meta">
                    ${renderPersonMeta(item)}
                  </div>
                </div>
                ${selectedOtherPeople.some(p => p.id === item.id) ? '<i class="bi bi-check2" style="color:var(--accent-primary); font-size:16px;"></i>' : ''}
              </div>
            `).join('');
          } else {
            html += `<div class="picker-empty-message">Людей за запитом «${escapeAttr(q)}» не знайдено</div>`;
          }

          // Quick Create Person Action
          const roleForPerson = (otherRoleInput ? otherRoleInput.value.trim() : '') || 'Учасник';
          html += `
            <div class="picker-create-item" data-name="${escapeAttr(q)}" data-role="${escapeAttr(roleForPerson)}">
              <div class="picker-create-item-content">
                <i class="bi bi-person-plus-fill picker-create-icon"></i>
                <span>Створити «<strong>${escapeAttr(q)}</strong>»</span>
              </div>
              <span class="ui-btn small primary picker-item-action-badge">Швидке створення</span>
            </div>
          `;

          otherPersonDropdown.innerHTML = html;

          otherPersonDropdown.querySelectorAll('.picker-item').forEach(el => {
            el.addEventListener('click', () => {
              const id = parseInt(el.dataset.id, 10);
              const name = el.dataset.name;
              const avatar = el.dataset.avatar || null;
              pendingOtherPerson = { id, name, avatar };
              otherPersonSearchInput.value = name;
              otherPersonDropdown.classList.add('is-hidden');
            });
          });

          const createBtn = otherPersonDropdown.querySelector('.picker-create-item');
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
                const created = newRes.person;
                addPersonToStore(created, 'voice');
                pendingOtherPerson = { id: created.id, name: created.name, avatar: created.avatar || null };
                otherPersonSearchInput.value = created.name;
                otherPersonDropdown.classList.add('is-hidden');
                showToast(`Створено персону «${created.name}»!`, 'success');
              } catch (err) {
                showToast('Помилка створення: ' + err.message, 'error');
              }
            });
          }
          otherPersonDropdown.classList.remove('is-hidden');
        } catch (err) {
          otherPersonDropdown.innerHTML = `<div class="picker-error-message">Помилка пошуку: ${escapeAttr(err.message)}</div>`;
          otherPersonDropdown.classList.remove('is-hidden');
        }
      }, 150);
    });

    otherPersonSearchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        otherPersonDropdown.classList.add('is-hidden');
      } else if (e.key === 'Enter') {
        e.preventDefault();
        handleAddOtherPerson();
      }
    });

    const onOtherDocClick = (e) => {
      if (!otherPersonDropdown.isConnected) {
        document.removeEventListener('click', onOtherDocClick);
        return;
      }
      if (!otherPersonSearchInput.parentElement?.contains(e.target) && !otherPersonDropdown.contains(e.target)) {
        otherPersonDropdown.classList.add('is-hidden');
      }
    };
    document.addEventListener('click', onOtherDocClick);
  }

  if (otherRoleInput) {
    otherRoleInput.addEventListener('input', () => {
      const val = otherRoleInput.value.trim().toLowerCase();
      if (otherRolesPresetsStrip) {
        otherRolesPresetsStrip.querySelectorAll('.preset-role-pill').forEach(b => {
          if (b.dataset.role.toLowerCase() === val) {
            b.classList.add('is-active');
          } else {
            b.classList.remove('is-active');
          }
        });
      }
    });
  }

  if (addOtherPersonBtn) {
    addOtherPersonBtn.addEventListener('click', (e) => {
      e.preventDefault();
      handleAddOtherPerson();
    });
  }

  updateOtherGuestTeamOptions();
  renderOtherRolePresets();
  renderOtherPeople();

  return {
    updateOtherGuestTeamOptions,
    renderOtherRolePresets,
    renderOtherPeople,
    getSelectedOtherPeople: () => selectedOtherPeople,
  };
}
