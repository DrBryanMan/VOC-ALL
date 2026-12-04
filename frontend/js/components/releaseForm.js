/**
 * Release Form & Edit Component
 * Reusable form for creating and editing anime release metadata,
 * managing teams, voice actors, and translators with tabbed modal navigation.
 */

import { Api } from '../api.js';
import { isAdminAuthenticated, promptAdminLogin } from './adminAuth.js';
import { showToast, escapeAttr } from './animeForm.js';
import {
  RELEASE_STATUSES,
  NOTION_RELEASE_STATUS_GROUPS,
  DUB_INFO_OPTIONS,
  SUB_INFO_OPTIONS,
  WERE_WATCH_PLATFORMS,
  getAllWatchPlatforms,
  saveCustomWatchPlatform,
  getNotionReleaseStatusItem,
  renderSelectOptions,
  filterLegacyDubInfo,
  formatVoiceCountHtml,
  addSubTitleSuffix,
  removeSubTitleSuffix,
} from '../helpers/metaOptions.js';
import {
  getRecentPeople,
  addPersonToStore,
  recordRecentParticipant,
  getWorksWord,
} from '../helpers/peopleSearch.js';
import { openBatchPeopleModal } from './batchPeopleModal.js';
import {
  escapeHtml,
  getReleaseStatusIcon,
  getReleaseStatusClass,
} from '../views/detailsUtils.js';
import { confirmUnsavedChanges } from './confirmModal.js';
import { openPosterSelectionModal, openGuestTeamPickerModal } from './releaseModals.js';
import { openPosterUploadModal } from './posterUploadModal.js';
import { setupPeoplePicker } from './releasePeoplePicker.js';
import { getRecentTeams, recordRecentTeam } from '../helpers/teamSearch.js';
import { setupReleaseRelationsPicker } from './releaseRelationsPicker.js';
import { setupOtherParticipantsPicker } from './releaseOtherParticipants.js';
import {
  renderReleaseParticipantsHtml,
  renderReleaseRelationsHtml,
  renderReleaseFormHtml,
} from './releaseFormHtml.js';
import {
  incrementEpisodeString,
  parseTotalEpisodes,
} from '../helpers/releaseEpisodesHelper.js';

export {
  renderReleaseParticipantsHtml,
  renderReleaseRelationsHtml,
  renderReleaseFormHtml,
};

/**
 * Initializes interactive form pickers, dynamic lists, and collects release data.
 */
export function initReleaseForm(container, data = {}, options = {}) {
  const p = options.prefix || 'rel';

  let selectedTitles = [];
  if (Array.isArray(data.anime_titles) && data.anime_titles.length > 0) {
    selectedTitles = data.anime_titles.map(t => ({
      id: parseInt(t.id, 10),
      title: t.title,
      year: t.year || '',
      format: t.format || '',
      episodes: t.episodes ? String(t.episodes).trim() : '',
      poster: t.hikka_poster || t.cover || t.poster || '',
    }));
  } else if (data.anime_title) {
    selectedTitles = [{
      id: parseInt(data.anime_title.id, 10),
      title: data.anime_title.title,
      year: data.anime_title.year || '',
      format: data.anime_title.format || '',
      episodes: data.anime_title.episodes ? String(data.anime_title.episodes).trim() : '',
      poster: data.anime_title.hikka_poster || data.anime_title.cover || data.anime_title.poster || '',
    }];
  } else if (data.title_id) {
    selectedTitles = [{
      id: parseInt(data.title_id, 10),
      title: data.title || 'Обраний тайтл',
      year: '',
      format: '',
      episodes: '',
      poster: '',
    }];
  }

  const getPrimaryTitle = () => selectedTitles[0] || null;

  let currentPoster = data.poster || '';
  let currentPosterId = null;
  if (Array.isArray(data.posters) && currentPoster) {
    const matched = data.posters.find(p => `/images/${p.file_path}` === currentPoster || p.file_path === currentPoster);
    if (matched) currentPosterId = matched.id;
  }

  let selectedTeams = Array.isArray(data.teams)
    ? data.teams.map(t => ({
        id: t.id,
        name: t.name,
        current_name: t.current_name || t.name,
        custom_name: t.custom_name || '',
        former_names: t.former_names || [],
        is_collab: Boolean(t.is_collab),
      }))
    : [];

  let selectedVoicePeople = Array.isArray(options.initialVoicePeople)
    ? options.initialVoicePeople.map(item => ({
        id: item.id,
        name: item.name,
        avatar: item.avatar,
        extra_info: item.extra_info || '',
        guest_team_id: item.guest_team_id || (item.guest_team ? item.guest_team.id : null),
        guest_team: item.guest_team || null,
      }))
    : [];

  let selectedTranslatePeople = Array.isArray(options.initialTranslatePeople)
    ? options.initialTranslatePeople.map(item => ({
        id: item.id,
        name: item.name,
        avatar: item.avatar,
        extra_info: item.extra_info || '',
        guest_team_id: item.guest_team_id || (item.guest_team ? item.guest_team.id : null),
        guest_team: item.guest_team || null,
      }))
    : [];

  let selectedOtherPeople = Array.isArray(options.initialOtherPeople)
    ? options.initialOtherPeople.map(item => ({
        id: item.id,
        name: item.name,
        avatar: item.avatar,
        role: item.role || 'Інше',
        extra_info: item.extra_info || '',
        guest_team_id: item.guest_team_id || (item.guest_team ? item.guest_team.id : null),
        guest_team: item.guest_team || null,
      }))
    : [];

  // DOM Elements
  const selectedTitleBox = container.querySelector(`#${p}SelectedTitleBox`);
  const titleSearchInput = container.querySelector(`#${p}TitleSearchInput`);
  const titleDropdown = container.querySelector(`#${p}TitleDropdown`);

  const episodesInput = container.querySelector(`#${p}Episodes`);
  const episodesSubInput = container.querySelector(`#${p}EpisodesSub`);
  const rollupValEl = container.querySelector(`#${p}TitleEpisodesRollupVal`);
  const rollupUnitEl = container.querySelector(`#${p}TitleEpisodesRollupUnit`);
  const rollupApplyAllBtn = container.querySelector(`#${p}RollupApplyAllBtn`);
  const applyEpisodesBtn = container.querySelector(`#${p}ApplyEpisodesBtn`);
  const applyEpisodesSubBtn = container.querySelector(`#${p}ApplyEpisodesSubBtn`);
  const incrementEpisodesBtn = container.querySelector(`#${p}IncrementEpisodesBtn`);
  const incrementEpisodesSubBtn = container.querySelector(`#${p}IncrementEpisodesSubBtn`);

  function updateTitleEpisodesRollup() {
    const primary = getPrimaryTitle();
    const epVal = primary?.episodes ? String(primary.episodes).trim() : '';
    if (rollupValEl) rollupValEl.textContent = epVal || '—';
    if (rollupUnitEl) rollupUnitEl.textContent = epVal ? 'серій' : '';
    if (rollupApplyAllBtn) rollupApplyAllBtn.style.display = epVal ? 'inline-flex' : 'none';
    if (applyEpisodesBtn) applyEpisodesBtn.style.display = epVal ? 'inline-flex' : 'none';
    if (applyEpisodesSubBtn) applyEpisodesSubBtn.style.display = epVal ? 'inline-flex' : 'none';
  }

  async function ensureTitleEpisodes() {
    const primary = getPrimaryTitle();
    if (!primary || (primary.episodes && primary.format)) return;
    try {
      const detail = await Api.getAnimeDetail(primary.id);
      if (detail) {
        if (detail.episodes && !primary.episodes) {
          primary.episodes = String(detail.episodes).trim();
        }
        if (detail.format && !primary.format) {
          primary.format = String(detail.format).trim();
        }
        updateTitleEpisodesRollup();
        updateSelectedTitleBox();
        checkAndAutoSetCompletedIfSingleEpisode(true);
      }
    } catch {
      // ignore
    }
  }

  function triggerHighlight(input) {
    if (!input) return;
    input.classList.remove('input-highlight-pulse');
    void input.offsetWidth;
    input.classList.add('input-highlight-pulse');
    setTimeout(() => input.classList.remove('input-highlight-pulse'), 1200);
  }

  function setInputValue(input, val) {
    if (!input) return;
    input.value = val;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function applyTitleEpisodes(target = 'auto', silent = false) {
    const primary = getPrimaryTitle();
    const epVal = primary?.episodes ? String(primary.episodes).trim() : '';
    if (!epVal) return;

    if (target === 'dub' && episodesInput) {
      setInputValue(episodesInput, epVal);
      if (!silent) {
        triggerHighlight(episodesInput);
        showToast(`Озвучено серій: встановлено ${epVal}`, 'success');
      }
    } else if (target === 'sub' && episodesSubInput) {
      setInputValue(episodesSubInput, epVal);
      if (!silent) {
        triggerHighlight(episodesSubInput);
        showToast(`Субтитровано серій: встановлено ${epVal}`, 'success');
      }
    } else if (target === 'sub_status') {
      if (episodesSubInput) {
        setInputValue(episodesSubInput, epVal);
        if (!silent) triggerHighlight(episodesSubInput);
      }
      if (episodesInput) {
        setInputValue(episodesInput, '');
      }
      if (!silent) showToast(`Субтитровано серій: встановлено ${epVal}`, 'success');
    } else {
      if (episodesSubInput && episodesSubInput.value && (!episodesInput || !episodesInput.value)) {
        setInputValue(episodesSubInput, epVal);
        if (!silent) triggerHighlight(episodesSubInput);
      } else if (episodesInput) {
        setInputValue(episodesInput, epVal);
        if (!silent) triggerHighlight(episodesInput);
      }
      if (!silent) showToast(`Кількість серій встановлено з тайтлу: ${epVal}`, 'success');
    }
  }

  function incrementFormEpisodes(target) {
    const input = target === 'sub' ? episodesSubInput : episodesInput;
    if (!input) return;

    const res = incrementEpisodeString(input.value);
    if (!res.ok) {
      showToast(`Не вдалося автоматично збільшити «${input.value.trim()}». Змініть значення вручну.`, 'warning');
      return;
    }

    setInputValue(input, res.value);
    triggerHighlight(input);

    const statusHidden = container.querySelector(`#${p}Status`);
    const curStatus = String(statusHidden?.value || '').trim().toLowerCase();
    const total = res.explicitTotal ?? parseTotalEpisodes(getPrimaryTitle()?.episodes);
    const label = target === 'sub' ? 'Субтитровано' : 'Озвучено';

    if (curStatus === 'в процесі' && total && res.count !== null && res.count >= total && typeof selectStatusFn === 'function') {
      const isSubOnly = target === 'sub' && !String(episodesInput?.value || '').trim();
      const nextStatusName = isSubOnly ? 'Субтитровано' : 'Завершено';
      selectStatusFn(getNotionReleaseStatusItem(nextStatusName), {
        isUserAction: true,
        silent: true,
        skipEpisodeSync: true,
      });
      showToast(`${label} серій: ${res.value} • Статус переведено у «${nextStatusName}»`, 'success');
    } else {
      showToast(`${label} серій: ${res.value}`, 'success');
    }
  }

  if (applyEpisodesBtn) {
    applyEpisodesBtn.addEventListener('click', () => applyTitleEpisodes('dub'));
  }
  if (applyEpisodesSubBtn) {
    applyEpisodesSubBtn.addEventListener('click', () => applyTitleEpisodes('sub'));
  }
  if (incrementEpisodesBtn) {
    incrementEpisodesBtn.addEventListener('click', () => incrementFormEpisodes('dub'));
  }
  if (incrementEpisodesSubBtn) {
    incrementEpisodesSubBtn.addEventListener('click', () => incrementFormEpisodes('sub'));
  }
  if (rollupApplyAllBtn) {
    rollupApplyAllBtn.addEventListener('click', () => applyTitleEpisodes('auto'));
  }

  const posterPreviewImg = container.querySelector(`#${p}PosterPreviewImg`);
  const posterPlaceholder = container.querySelector(`#${p}PosterPlaceholder`);
  const posterStatusPill = container.querySelector(`#${p}PosterStatusPill`);
  const posterHint = container.querySelector(`#${p}PosterHint`);
  const choosePosterBtn = container.querySelector(`#${p}ChoosePosterBtn`);
  const uploadPosterBtn = container.querySelector(`#${p}UploadPosterBtn`);
  const setReleaseMainPosterBtn = container.querySelector(`#${p}SetReleaseMainPosterBtn`);
  const resetPosterBtn = container.querySelector(`#${p}ResetPosterBtn`);
  const posterInput = container.querySelector(`#${p}PosterInput`);
  const posterIdInput = container.querySelector(`#${p}PosterIdInput`);

  const selectedTeamsBox = container.querySelector(`#${p}SelectedTeamsBox`);
  const teamSearchInput = container.querySelector(`#${p}TeamSearchInput`);
  const teamDropdown = container.querySelector(`#${p}TeamDropdown`);

  const selectedVoiceBox = container.querySelector(`#${p}SelectedVoiceBox`);
  const voiceSearchInput = container.querySelector(`#${p}VoiceSearchInput`);
  const voiceDropdown = container.querySelector(`#${p}VoiceDropdown`);

  const selectedTranslateBox = container.querySelector(`#${p}SelectedTranslateBox`);
  const translateSearchInput = container.querySelector(`#${p}TranslateSearchInput`);
  const translateDropdown = container.querySelector(`#${p}TranslateDropdown`);

  function updateAutoVoiceBadge() {
    const autoBadge = container.querySelector(`#${p}AutoVoiceCountBadge`);
    if (!autoBadge) return;
    const cnt = selectedVoicePeople.length;
    if (cnt > 0) {
      autoBadge.className = 'auto-voice-badge has-voices';
      autoBadge.innerHTML = `<i class="bi bi-magic" aria-hidden="true"></i><span>Авто: ${formatVoiceCountHtml(cnt)}</span>`;
      autoBadge.title = 'Визначається автоматично з кількості акторів озвучення';
    } else {
      autoBadge.className = 'auto-voice-badge';
      autoBadge.innerHTML = '<i class="bi bi-info-circle" aria-hidden="true"></i><span>Кількість голосів визначиться автоматично з акторів озвучення</span>';
      autoBadge.title = 'Додайте акторів озвучення у вкладці «Команда та учасники»';
    }
  }

  function updateParticipantsBadge() {
    const badge = container.querySelector(`#${p}ParticipantsCountBadge`) || document.getElementById(`${p}ParticipantsCountBadge`);
    if (badge) {
      badge.textContent = selectedTeams.length + selectedVoicePeople.length + selectedTranslatePeople.length + selectedOtherPeople.length;
    }
    updateAutoVoiceBadge();
  }

  // --- Chips Picker Component Helper (Dub & Sub) ---
  function setupChipsPicker({
    presetsStripEl,
    customInputEl,
    addBtnEl,
    initialItems = [],
    presetOptions = [],
  }) {
    let items = Array.isArray(initialItems) ? [...initialItems] : [];

    function getAvailableOptions() {
      const set = new Set(presetOptions.map(o => o.toLowerCase()));
      const combined = [...presetOptions];
      items.forEach(item => {
        if (!set.has(item.toLowerCase())) {
          combined.push(item);
        }
      });
      return combined;
    }

    function render() {
      if (!presetsStripEl) return;

      const allOptions = getAvailableOptions();
      presetsStripEl.innerHTML = allOptions.map(opt => {
        const isSelected = items.some(item => item.toLowerCase() === opt.toLowerCase());
        const isCustom = !presetOptions.some(p => p.toLowerCase() === opt.toLowerCase());
        return `
          <button type="button" class="role-toggle-chip small ${isSelected ? 'active' : ''}" data-value="${escapeAttr(opt)}" title="${isSelected ? 'Натисніть для скасування' : 'Натисніть для вибору'}">
            <i class="bi ${isSelected ? 'bi-check2' : 'bi-plus'}"></i>
            <span>${escapeAttr(opt)}</span>
            ${isSelected && isCustom ? '<i class="bi bi-x-circle-fill chip-custom-remove-icon" title="Видалити"></i>' : ''}
          </button>
        `;
      }).join('');

      presetsStripEl.querySelectorAll('.role-toggle-chip').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          const val = btn.dataset.value;
          const idx = items.findIndex(item => item.toLowerCase() === val.toLowerCase());
          if (idx >= 0) {
            items.splice(idx, 1);
          } else {
            items.push(val);
          }
          render();
        });
      });
    }

    function addCustom() {
      if (!customInputEl) return;
      const val = customInputEl.value.trim();
      if (!val) return;
      if (!items.some(item => item.toLowerCase() === val.toLowerCase())) {
        items.push(val);
        render();
      }
      customInputEl.value = '';
    }

    if (addBtnEl) {
      addBtnEl.addEventListener('click', (e) => {
        e.preventDefault();
        addCustom();
      });
    }

    if (customInputEl) {
      customInputEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          addCustom();
        }
      });
    }

    render();

    return {
      getItems: () => [...items],
      setItems: (newItems) => {
        items = Array.isArray(newItems) ? [...newItems] : [];
        render();
      },
    };
  }

  // Parse initial Dub & Sub Info
  const initialDubInfo = filterLegacyDubInfo(data.dub_info);

  let initialSubInfo = [];
  if (Array.isArray(data.sub_info)) {
    initialSubInfo = [...data.sub_info];
  } else if (typeof data.sub_info === 'string' && data.sub_info.trim()) {
    initialSubInfo = data.sub_info.split(',').map(s => s.trim()).filter(Boolean);
  }

  const dubPicker = setupChipsPicker({
    presetsStripEl: container.querySelector(`#${p}DubInfoPresetsStrip`),
    customInputEl: container.querySelector(`#${p}CustomDubInfoInput`),
    addBtnEl: container.querySelector(`#${p}AddCustomDubInfoBtn`),
    initialItems: initialDubInfo,
    presetOptions: DUB_INFO_OPTIONS,
  });

  updateAutoVoiceBadge();

  const subPicker = setupChipsPicker({
    presetsStripEl: container.querySelector(`#${p}SubInfoPresetsStrip`),
    customInputEl: container.querySelector(`#${p}CustomSubInfoInput`),
    addBtnEl: container.querySelector(`#${p}AddCustomSubInfoBtn`),
    initialItems: initialSubInfo,
    presetOptions: SUB_INFO_OPTIONS,
  });

  // --- Notion Status Picker Logic ---
  const isCreate = !data.id;
  let userChangedStatus = false;
  let selectStatusFn = null;
  let isSubSuffixAutoAdded = false;

  /** On create: add " (суб)" for "Субтитровано" status and remove it when status changes back */
  function syncSubTitleSuffix(statusLower) {
    const releaseTitleInput = container.querySelector(`#${p}Title`);
    if (!releaseTitleInput) return;
    const currentTitle = releaseTitleInput.value;
    let nextTitle = currentTitle;

    if (statusLower === 'субтитровано') {
      nextTitle = addSubTitleSuffix(currentTitle);
      if (nextTitle !== currentTitle.trim()) isSubSuffixAutoAdded = true;
    } else if (isSubSuffixAutoAdded) {
      nextTitle = removeSubTitleSuffix(currentTitle);
      isSubSuffixAutoAdded = false;
    }

    if (nextTitle !== currentTitle) {
      releaseTitleInput.value = nextTitle;
      releaseTitleInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  function initNotionStatusPicker() {
    const picker = container.querySelector(`#${p}NotionStatusPicker`);
    const trigger = container.querySelector(`#${p}StatusTrigger`);
    const dropdown = container.querySelector(`#${p}StatusDropdown`);
    const pill = container.querySelector(`#${p}StatusPill`);
    const labelEl = container.querySelector(`#${p}StatusLabel`);
    const hiddenInput = container.querySelector(`#${p}Status`);
    const quickStatusBar = container.querySelector(`#${p}QuickStatusBar`);
    const quickButtons = quickStatusBar
      ? Array.from(quickStatusBar.querySelectorAll('.quick-status-btn'))
      : [];
    if (!picker || !trigger || !dropdown || !hiddenInput) return;

    function updateDroppedDateVisibility(statusVal) {
      const droppedDateGroup = container.querySelector(`#${p}DroppedDateGroup`);
      if (droppedDateGroup) {
        const isDropped = (statusVal || '').toLowerCase().trim() === 'закинуто';
        droppedDateGroup.classList.toggle('is-hidden', !isDropped);
      }
    }

    function syncQuickStatusButtons(statusVal) {
      const norm = String(statusVal || '').trim().toLowerCase();
      quickButtons.forEach(btn => {
        const isMatch = (btn.dataset.status || '').trim().toLowerCase() === norm;
        btn.setAttribute('aria-pressed', String(isMatch));
      });
    }

    function selectStatus(item, { isUserAction = false, silent = false, skipEpisodeSync = false } = {}) {
      if (isUserAction) {
        userChangedStatus = true;
      }
      hiddenInput.value = item.value;
      if (pill) {
        pill.className = `notion-status-pill notion-color-${item.color}`;
      }
      if (labelEl) {
        labelEl.textContent = item.label;
      }
      updateDroppedDateVisibility(item.value);
      syncQuickStatusButtons(item.value);

      const statusLower = (item.value || '').trim().toLowerCase();

      if (isUserAction && isCreate) {
        syncSubTitleSuffix(statusLower);
      }

      // Automatically set title episodes when status "Завершено" or "Субтитровано" is selected
      if (!skipEpisodeSync && (statusLower === 'завершено' || statusLower === 'субтитровано')) {
        const epTarget = statusLower === 'субтитровано' ? 'sub_status' : 'auto';
        const primary = getPrimaryTitle();
        const titleEp = primary?.episodes ? String(primary.episodes).trim() : '';
        if (titleEp) {
          applyTitleEpisodes(epTarget, silent);
        } else if (primary?.id) {
          Api.getAnimeDetail(primary.id).then(detail => {
            if (detail?.episodes) {
              primary.episodes = String(detail.episodes).trim();
              updateTitleEpisodesRollup();
              updateSelectedTitleBox();
              applyTitleEpisodes(epTarget, silent);
            }
          }).catch(err => console.warn(`Could not fetch title episodes for ${statusLower} status:`, err));
        }
      }

      dropdown.querySelectorAll('.notion-status-option').forEach(btn => {
        const isMatch = btn.dataset.value.toLowerCase() === item.value.toLowerCase();
        btn.classList.toggle('is-selected', isMatch);
        const oldCheck = btn.querySelector('.bi-check2');
        if (oldCheck) oldCheck.remove();
        if (isMatch) {
          const icon = document.createElement('i');
          icon.className = 'bi bi-check2 notion-status-check';
          btn.appendChild(icon);
        }
      });
      dropdown.classList.add('is-hidden');
      picker.classList.remove('is-open');
      trigger.setAttribute('aria-expanded', 'false');
    }

    selectStatusFn = selectStatus;

    let dropdownHtml = '';
    NOTION_RELEASE_STATUS_GROUPS.forEach(group => {
      dropdownHtml += `<div class="notion-status-group">`;
      dropdownHtml += `<div class="notion-status-group-title">${escapeAttr(group.name)}</div>`;
      group.items.forEach(item => {
        const isCur = item.value.toLowerCase() === hiddenInput.value.toLowerCase();
        dropdownHtml += `
          <button type="button" class="notion-status-option ${isCur ? 'is-selected' : ''}" data-value="${escapeAttr(item.value)}" data-label="${escapeAttr(item.label)}" data-color="${escapeAttr(item.color)}">
            <span class="notion-status-pill notion-color-${item.color}">
              <span class="notion-status-dot"></span>
              <span>${escapeAttr(item.label)}</span>
            </span>
            ${isCur ? '<i class="bi bi-check2 notion-status-check"></i>' : ''}
          </button>
        `;
      });
      dropdownHtml += `</div>`;
    });
    dropdown.innerHTML = dropdownHtml;

    dropdown.querySelectorAll('.notion-status-option').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        selectStatus({
          value: btn.dataset.value,
          label: btn.dataset.label,
          color: btn.dataset.color,
        }, { isUserAction: true, silent: false });
      });
    });

    quickButtons.forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const item = getNotionReleaseStatusItem(btn.dataset.status);
        if (!item) return;
        if ((hiddenInput.value || '').trim().toLowerCase() === item.value.trim().toLowerCase()) {
          userChangedStatus = true;
          dropdown.classList.add('is-hidden');
          picker.classList.remove('is-open');
          trigger.setAttribute('aria-expanded', 'false');
          return;
        }
        selectStatus(item, { isUserAction: true, silent: false });
      });
    });

    if (quickStatusBar && quickButtons.length > 0 && !('focusGroup' in HTMLElement.prototype)) {
      const activeIdx = quickButtons.findIndex(btn => btn.getAttribute('aria-pressed') === 'true');
      const initialIdx = activeIdx >= 0 ? activeIdx : 0;
      quickButtons.forEach((btn, i) => {
        btn.tabIndex = i === initialIdx ? 0 : -1;
      });

      quickStatusBar.addEventListener('focusin', (e) => {
        if (quickButtons.includes(e.target)) {
          quickButtons.forEach(btn => {
            btn.tabIndex = btn === e.target ? 0 : -1;
          });
        }
      });

      quickStatusBar.addEventListener('keydown', (e) => {
        const currentIdx = quickButtons.indexOf(document.activeElement);
        if (currentIdx < 0) return;
        const rtl = getComputedStyle(quickStatusBar).direction === 'rtl';
        const steps = {
          ArrowRight: rtl ? -1 : 1,
          ArrowLeft: rtl ? 1 : -1,
        };

        let nextIdx = null;
        if (Object.hasOwn(steps, e.key)) {
          nextIdx = (currentIdx + steps[e.key] + quickButtons.length) % quickButtons.length;
        } else if (e.key === 'Home') {
          nextIdx = 0;
        } else if (e.key === 'End') {
          nextIdx = quickButtons.length - 1;
        }

        if (nextIdx !== null) {
          e.preventDefault();
          quickButtons[nextIdx].focus();
        }
      });
    }

    if (
      quickButtons.length > 0
      && 'interestForElement' in HTMLButtonElement.prototype
      && CSS.supports('position-area', 'block-end')
    ) {
      quickButtons.forEach((btn, idx) => {
        if (!btn.title) return;
        const tip = document.createElement('div');
        tip.className = 'quick-status-hint';
        tip.id = `${p}QuickStatusHint-${idx}`;
        tip.textContent = btn.title;
        tip.popover = 'hint';
        btn.setAttribute('interestfor', tip.id);
        btn.removeAttribute('title');
        container.appendChild(tip);
      });
    }

    trigger.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const isOpen = !dropdown.classList.contains('is-hidden');
      if (isOpen) {
        dropdown.classList.add('is-hidden');
        picker.classList.remove('is-open');
        trigger.setAttribute('aria-expanded', 'false');
      } else {
        dropdown.classList.remove('is-hidden');
        picker.classList.add('is-open');
        trigger.setAttribute('aria-expanded', 'true');
      }
    });

    const onStatusDocClick = (e) => {
      if (!picker.isConnected) {
        document.removeEventListener('click', onStatusDocClick);
        return;
      }
      if (!picker.contains(e.target)) {
        dropdown.classList.add('is-hidden');
        picker.classList.remove('is-open');
        trigger.setAttribute('aria-expanded', 'false');
      }
    };
    document.addEventListener('click', onStatusDocClick);

    const onStatusDocKeydown = (e) => {
      if (!picker.isConnected) {
        document.removeEventListener('keydown', onStatusDocKeydown, true);
        return;
      }
      if (e.key === 'Escape' && !dropdown.classList.contains('is-hidden')) {
        e.preventDefault();
        e.stopPropagation();
        dropdown.classList.add('is-hidden');
        picker.classList.remove('is-open');
        trigger.setAttribute('aria-expanded', 'false');
        trigger.focus();
      }
    };
    document.addEventListener('keydown', onStatusDocKeydown, true);

    updateDroppedDateVisibility(hiddenInput.value);
    syncQuickStatusButtons(hiddenInput.value);
  }

  function checkAndAutoSetCompletedIfSingleEpisode(silent = true) {
    if (!isCreate || userChangedStatus) return;
    const primary = getPrimaryTitle();
    const titleEp = primary?.episodes ? String(primary.episodes).trim() : '';
    const relEp = episodesInput?.value ? String(episodesInput.value).trim() : '';
    const relSubEp = episodesSubInput?.value ? String(episodesSubInput.value).trim() : '';

    const isSingle = titleEp === '1' || ((relEp === '1' || relSubEp === '1') && (!titleEp || titleEp === '1'));
    if (!isSingle) return;

    const statusInput = container.querySelector(`#${p}Status`);
    const currentStatus = (statusInput?.value || '').trim().toLowerCase();
    if (currentStatus === 'в процесі' || !currentStatus) {
      const completedItem = getNotionReleaseStatusItem('Завершено');
      if (completedItem && selectStatusFn) {
        selectStatusFn(completedItem, { isUserAction: false, silent });
      }
    }
    if (titleEp === '1') {
      if (episodesInput && !episodesInput.value.trim() && (!episodesSubInput || !episodesSubInput.value.trim())) {
        setInputValue(episodesInput, '1');
      }
    }
  }

  initNotionStatusPicker();
  checkAndAutoSetCompletedIfSingleEpisode(true);

  if (episodesInput) {
    episodesInput.addEventListener('input', () => checkAndAutoSetCompletedIfSingleEpisode(true));
    episodesInput.addEventListener('change', () => checkAndAutoSetCompletedIfSingleEpisode(false));
  }
  if (episodesSubInput) {
    episodesSubInput.addEventListener('input', () => checkAndAutoSetCompletedIfSingleEpisode(true));
    episodesSubInput.addEventListener('change', () => checkAndAutoSetCompletedIfSingleEpisode(false));
  }

  // --- Release Date Helpers (Default Current Year) ---
  function initReleaseDateInputs() {
    const currentYear = new Date().getFullYear();
    const dateInputConfigs = [
      { inputId: `${p}StartDate`, quickBtnId: `${p}StartDateQuickToday` },
      { inputId: `${p}EndDate`, quickBtnId: `${p}EndDateQuickToday` },
      { inputId: `${p}DroppedDate`, quickBtnId: `${p}DroppedDateQuickToday` },
    ];

    const getTodayFormatted = () => {
      const today = new Date();
      const mm = String(today.getMonth() + 1).padStart(2, '0');
      const dd = String(today.getDate()).padStart(2, '0');
      return `${currentYear}-${mm}-${dd}`;
    };

    dateInputConfigs.forEach(({ inputId, quickBtnId }) => {
      const input = container.querySelector(`#${inputId}`);
      const quickBtn = container.querySelector(`#${quickBtnId}`);

      if (quickBtn && input) {
        quickBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          input.value = getTodayFormatted();
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
          input.focus();
        });
      }

      if (input) {
        let userInteracted = false;
        let autoFilledOnFocus = false;

        // When user clicks directly with mouse
        input.addEventListener('pointerdown', () => {
          if (!input.value) {
            input.value = getTodayFormatted();
            userInteracted = true;
            input.dispatchEvent(new Event('input', { bubbles: true }));
          }
        });

        // When focused via keyboard Tab
        input.addEventListener('focus', () => {
          if (!input.value) {
            input.value = getTodayFormatted();
            autoFilledOnFocus = true;
            userInteracted = false;
            input.dispatchEvent(new Event('input', { bubbles: true }));
          }
        });

        // When user types or navigates inside date input
        input.addEventListener('keydown', (e) => {
          if ((e.key >= '0' && e.key <= '9') || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            userInteracted = true;
          } else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === 'Enter') {
            userInteracted = true;
          }
        });

        input.addEventListener('input', () => {
          userInteracted = true;
          autoFilledOnFocus = false;
        });

        input.addEventListener('change', () => {
          userInteracted = true;
          autoFilledOnFocus = false;
        });

        input.addEventListener('blur', () => {
          // If auto-filled only on focus and user never typed or interacted, revert to empty
          if (autoFilledOnFocus && !userInteracted) {
            input.value = '';
            autoFilledOnFocus = false;
            input.dispatchEvent(new Event('input', { bubbles: true }));
          }
        });
      }
    });
  }

  initReleaseDateInputs();

  // --- Release Poster Logic ---
  let cachedTitlePoster = data.anime_title?.hikka_poster || data.anime_title?.cover || data.anime_title?.poster || '';

  async function ensureTitlePoster() {
    const primary = getPrimaryTitle();
    if (!primary) {
      cachedTitlePoster = '';
      return;
    }
    // Use inline poster fields if available on the primary title object
    if (primary.hikka_poster || primary.cover || primary.poster) {
      cachedTitlePoster = primary.hikka_poster || primary.cover || primary.poster;
      return;
    }
    // cachedTitlePoster may already be populated from data.anime_title (edit mode)
    // or from the search result's data-image attribute — skip API call in that case
    if (cachedTitlePoster) return;
    try {
      const detail = await Api.getAnimeDetail(primary.id);
      cachedTitlePoster = detail.hikka_poster || detail.cover || detail.poster || '';
    } catch {
      // ignore
    }
  }

  async function updatePosterPreview() {
    if (!posterPreviewImg || !posterPlaceholder || !posterStatusPill) return;

    const primary = getPrimaryTitle();

    if (currentPoster) {
      const src = currentPoster.startsWith('http://') || currentPoster.startsWith('https://') || currentPoster.startsWith('/')
        ? currentPoster
        : `/images/${currentPoster}`;
      posterPreviewImg.src = src;
      posterPreviewImg.style.display = 'block';
      posterPlaceholder.style.display = 'none';
      posterStatusPill.className = 'ui-badge green';
      posterStatusPill.innerHTML = '<i class="bi bi-check-circle-fill"></i> Власний постер релізу';
      if (posterHint) posterHint.textContent = 'Для цього релізу встановлено окремий локалізований постер.';
      if (setReleaseMainPosterBtn) {
        setReleaseMainPosterBtn.style.display = (currentPosterId && primary) ? 'inline-flex' : 'none';
      }
      if (resetPosterBtn) resetPosterBtn.style.display = 'inline-flex';
      if (posterInput) posterInput.value = currentPoster;
      if (posterIdInput) posterIdInput.value = currentPosterId || '';
    } else if (primary) {
      await ensureTitlePoster();
      if (cachedTitlePoster) {
        const src = cachedTitlePoster.startsWith('http://') || cachedTitlePoster.startsWith('https://') || cachedTitlePoster.startsWith('/')
          ? cachedTitlePoster
          : `/images/${cachedTitlePoster}`;
        posterPreviewImg.src = src;
        posterPreviewImg.style.display = 'block';
        posterPlaceholder.style.display = 'none';
        posterStatusPill.className = 'ui-badge blue';
        posterStatusPill.innerHTML = 'Постер тайтлу (за замовчуванням)';
        if (posterHint) posterHint.textContent = 'Реліз використовує постер свого аніме-тайтлу.';
      } else {
        posterPreviewImg.style.display = 'none';
        posterPlaceholder.style.display = 'flex';
        posterStatusPill.className = 'ui-badge neutral';
        posterStatusPill.innerHTML = 'Немає постера тайтлу';
        if (posterHint) posterHint.textContent = 'У привʼязаного тайтлу немає постерів.';
      }
      if (setReleaseMainPosterBtn) setReleaseMainPosterBtn.style.display = 'none';
      if (resetPosterBtn) resetPosterBtn.style.display = 'none';
      if (posterInput) posterInput.value = '';
      if (posterIdInput) posterIdInput.value = '';
    } else {
      posterPreviewImg.style.display = 'none';
      posterPlaceholder.style.display = 'flex';
      posterStatusPill.className = 'ui-badge neutral';
      posterStatusPill.innerHTML = 'Тайтл не обрано';
      if (posterHint) posterHint.textContent = 'Оберіть привʼязаний тайтл, щоб побачити його постери.';
      if (setReleaseMainPosterBtn) setReleaseMainPosterBtn.style.display = 'none';
      if (resetPosterBtn) resetPosterBtn.style.display = 'none';
      if (posterInput) posterInput.value = '';
      if (posterIdInput) posterIdInput.value = '';
    }
  }

  if (choosePosterBtn) {
    choosePosterBtn.addEventListener('click', async () => {
      const primary = getPrimaryTitle();
      if (!primary) {
        showToast('Спочатку оберіть привʼязаний аніме-тайтл', 'warning');
        return;
      }
      choosePosterBtn.disabled = true;
      const originalText = choosePosterBtn.innerHTML;
      choosePosterBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> Завантаження...';
      try {
        const posters = await Api.getAnimePosters(primary.id);
        if (!posters || posters.length === 0) {
          showToast('У цього тайтлу немає завантажених постерів', 'info');
          return;
        }
        openPosterSelectionModal({
          posters,
          currentPoster,
          animeTitle: primary.title,
          onSelect: (selected) => {
            currentPoster = `/images/${selected.file_path}`;
            currentPosterId = selected.id;
            updatePosterPreview();
            showToast('Постер обрано для релізу', 'success');
          }
        });
      } catch (err) {
        showToast('Помилка завантаження постерів: ' + err.message, 'danger');
      } finally {
        choosePosterBtn.disabled = false;
        choosePosterBtn.innerHTML = originalText;
      }
    });
  }

  if (uploadPosterBtn) {
    uploadPosterBtn.addEventListener('click', () => {
      const primary = getPrimaryTitle();
      if (!primary) {
        showToast('Спочатку оберіть привʼязаний аніме-тайтл', 'warning');
        return;
      }
      openPosterUploadModal({
        initialAnime: primary,
        initialReleaseId: data.id || null,
        autoFillTitleFilename: true,
        onSaved: (uploaded) => {
          if (uploaded && uploaded.file_path) {
            currentPoster = uploaded.file_path.startsWith('/') ? uploaded.file_path : `/images/${uploaded.file_path}`;
            currentPosterId = uploaded.id || null;
            updatePosterPreview();
            showToast('Новий постер завантажено та обрано для релізу', 'success');
          }
        },
      });
    });
  }

  if (setReleaseMainPosterBtn) {
    setReleaseMainPosterBtn.addEventListener('click', async () => {
      const primary = getPrimaryTitle();
      if (!currentPosterId || !primary?.id) return;
      const origHtml = setReleaseMainPosterBtn.innerHTML;
      setReleaseMainPosterBtn.disabled = true;
      setReleaseMainPosterBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> Збереження...';
      try {
        await Api.setReleaseMainPoster(currentPosterId, primary.id);
        showToast('Постер призначено фолбек-основним для тайтлу', 'success');
      } catch (err) {
        showToast('Помилка: ' + err.message, 'danger');
      } finally {
        setReleaseMainPosterBtn.disabled = false;
        setReleaseMainPosterBtn.innerHTML = origHtml;
      }
    });
  }

  if (resetPosterBtn) {
    resetPosterBtn.addEventListener('click', () => {
      currentPoster = '';
      currentPosterId = null;
      updatePosterPreview();
      showToast('Скинуто до дефолтного постера тайтлу', 'info');
    });
  }

  // --- Title Picker Logic ---
  function updateSelectedTitleBox() {
    if (!selectedTitleBox) return;
    if (selectedTitles && selectedTitles.length > 0) {
      selectedTitleBox.style.display = 'block';
      selectedTitleBox.innerHTML = `
        <div class="selected-titles-container">
          ${selectedTitles.map((t, idx) => `
            <div class="picker-chip release-team-tag">
              <i class="bi bi-film"></i>
              <span class="title-chip-label"><strong>${escapeAttr(t.title)}</strong> ${t.year ? `(${escapeAttr(t.year)})` : ''}</span>
              ${t.format ? `<span class="title-chip-format">${escapeAttr(t.format)}</span>` : ''}
              ${t.episodes ? `<span class="title-chip-rollup" title="Кількість епізодів у тайтлі (роллап)"><i class="bi bi-collection-play"></i> <strong class="mono-num">${escapeAttr(t.episodes)}</strong> серій</span>` : ''}
              ${selectedTitles.length > 1 && idx === 0 ? `<span class="title-primary-badge release-team-tag-badge" title="Головний тайтл для постерів і роллапу">Головний</span>` : ''}
              <button type="button" class="picker-chip-remove title-chip-remove-btn picker-icon-btn" data-id="${t.id}" title="Прибрати прив'язку">
                <i class="bi bi-x-circle-fill"></i>
              </button>
            </div>
          `).join('')}
        </div>
      `;
      selectedTitleBox.querySelectorAll('.title-chip-remove-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const idToRemove = parseInt(btn.dataset.id, 10);
          selectedTitles = selectedTitles.filter(t => t.id !== idToRemove);
          if (selectedTitles.length === 0) {
            cachedTitlePoster = '';
          }
          updateSelectedTitleBox();
          updateTitleEpisodesRollup();
          updatePosterPreview();
        });
      });
    } else {
      selectedTitleBox.style.display = 'none';
      selectedTitleBox.innerHTML = '';
    }
  }

  updateSelectedTitleBox();
  updateTitleEpisodesRollup();
  ensureTitleEpisodes();
  updatePosterPreview();

  if (titleSearchInput && titleDropdown) {
    let titleDebounce = null;
    const titleSearchCache = new Map();

    function renderTitleDropdownItems(items) {
      if (!items || items.length === 0) {
        titleDropdown.innerHTML = '<div class="picker-empty-message">Тайтлів не знайдено</div>';
      } else {
        titleDropdown.innerHTML = items.map(item => `
          <div class="picker-item picker-dropdown-row" data-id="${item.id}" data-title="${escapeAttr(item.title)}" data-year="${item.subtitle || ''}" data-format="${escapeAttr(item.format || '')}" data-episodes="${escapeAttr(item.episodes || '')}" data-image="${escapeAttr(item.image || '')}">
            ${item.image ? `<img src="${escapeAttr(item.image)}" class="picker-poster-thumb" alt="">` : '<i class="bi bi-film picker-item-placeholder-icon is-poster"></i>'}
            <div class="picker-item-details">
              <div class="picker-item-title-truncate">${escapeAttr(item.title)}</div>
              <div class="picker-item-subtitle">${item.subtitle ? escapeAttr(item.subtitle) : `ID: ${item.id}`} ${item.format ? `• ${escapeAttr(item.format)}` : ''} ${item.episodes ? `• <span class="mono-num">${escapeAttr(item.episodes)}</span> серій` : ''} ${item.romaji ? `• ${escapeAttr(item.romaji)}` : ''}</div>
            </div>
          </div>
        `).join('');

        titleDropdown.querySelectorAll('.picker-item').forEach(itemEl => {
          itemEl.addEventListener('click', () => {
            const newItemId = parseInt(itemEl.dataset.id, 10);
            if (selectedTitles.some(t => t.id === newItemId)) {
              showToast('Цей тайтл вже додано до списку', 'info');
              titleDropdown.classList.add('is-hidden');
              titleSearchInput.value = '';
              return;
            }
            selectedTitles.push({
              id: newItemId,
              title: itemEl.dataset.title,
              year: itemEl.dataset.year,
              format: itemEl.dataset.format || '',
              episodes: itemEl.dataset.episodes || '',
              poster: itemEl.dataset.image || '',
            });
            if (selectedTitles.length === 1) {
              cachedTitlePoster = itemEl.dataset.image || '';
            }
            updateSelectedTitleBox();
            updateTitleEpisodesRollup();
            checkAndAutoSetCompletedIfSingleEpisode(false);
            ensureTitleEpisodes();
            updatePosterPreview();
            titleDropdown.classList.add('is-hidden');
            titleSearchInput.value = '';
          });
        });
      }
      titleDropdown.classList.remove('is-hidden');
    }

    titleSearchInput.addEventListener('input', () => {
      clearTimeout(titleDebounce);
      const q = titleSearchInput.value.trim();
      if (!q) {
        titleDropdown.classList.add('is-hidden');
        titleDropdown.innerHTML = '';
        return;
      }

      const cacheKey = q.toLowerCase();
      if (titleSearchCache.has(cacheKey)) {
        renderTitleDropdownItems(titleSearchCache.get(cacheKey));
        return;
      }

      titleDebounce = setTimeout(async () => {
        try {
          const res = await Api.search(q, 'anime', 8);
          const items = Array.isArray(res) ? res : (res?.anime || res?.results || []);
          titleSearchCache.set(cacheKey, items);
          if (titleSearchCache.size > 50) {
            const oldestKey = titleSearchCache.keys().next().value;
            titleSearchCache.delete(oldestKey);
          }
          renderTitleDropdownItems(items);
        } catch (err) {
          titleDropdown.innerHTML = `<div class="picker-error-message">Помилка пошуку: ${escapeAttr(err.message)}</div>`;
          titleDropdown.classList.remove('is-hidden');
        }
      }, 250);
    });

    titleSearchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !titleDropdown.classList.contains('is-hidden')) {
        e.stopPropagation();
        e.preventDefault();
        titleDropdown.classList.add('is-hidden');
      }
    });

    const onTitleDocClick = (e) => {
      if (!titleDropdown.isConnected) {
        document.removeEventListener('click', onTitleDocClick);
        return;
      }
      if (!e.target.closest(`#${p}TitlePicker`)) {
        titleDropdown.classList.add('is-hidden');
      }
    };
    document.addEventListener('click', onTitleDocClick);
  }

  // --- Teams Picker Logic ---
  let otherParticipantsPicker = null;

  function updateSelectedTeamsBox() {
    if (!selectedTeamsBox) return;
    if (selectedTeams.length === 0) {
      selectedTeamsBox.innerHTML = '<span style="font-size: 12px; color: var(--text-tertiary);">Команди не обрано</span>';
      updateParticipantsBadge();
      otherParticipantsPicker?.updateOtherGuestTeamOptions();
      return;
    }
    selectedTeamsBox.innerHTML = selectedTeams.map((team, idx) => {
      const hasFormer = Array.isArray(team.former_names) && team.former_names.length > 0;
      return `
        <div class="team-picker-chip ${team.is_collab ? 'is-collab' : 'is-main'}">
          <span class="team-picker-chip-name">
            <i class="bi bi-people"></i>
            <span>${escapeAttr(team.custom_name || team.name)}</span>
          </span>
          <button type="button" class="team-picker-chip-toggle ${team.is_collab ? 'is-collab' : 'is-main'}" data-index="${idx}" title="${team.is_collab ? 'Команда співпраці (натисніть, щоб зробити основною)' : 'Основна команда (натисніть, щоб позначити як співпрацю)'}">
            ${team.is_collab ? '<i class="bi bi-stars"></i> Співпраця' : '<i class="bi bi-check2-circle"></i> Основна'}
          </button>
          ${hasFormer ? `
            <div class="team-picker-chip-select-wrap" title="Назва команди в цьому релізі">
              <select class="team-picker-chip-select" data-index="${idx}">
                <option value="" ${!team.custom_name ? 'selected' : ''}>Авто (за датою)</option>
                <option value="${escapeAttr(team.current_name || team.name)}" ${team.custom_name === (team.current_name || team.name) ? 'selected' : ''}>
                  ${escapeAttr(team.current_name || team.name)} (актуальна)
                </option>
                ${team.former_names.map(fn => `
                  <option value="${escapeAttr(fn.name)}" ${team.custom_name === fn.name ? 'selected' : ''}>
                    ${escapeAttr(fn.name)} (колишня)
                  </option>
                `).join('')}
              </select>
            </div>
          ` : ''}
          <button type="button" class="picker-chip-remove" data-index="${idx}" title="Прибрати">
            <i class="bi bi-x-circle-fill"></i>
          </button>
        </div>
      `;
    }).join('');

    selectedTeamsBox.querySelectorAll('.team-picker-chip-select').forEach(sel => {
      sel.addEventListener('change', (e) => {
        const idx = parseInt(e.target.dataset.index, 10);
        if (selectedTeams[idx]) {
          selectedTeams[idx].custom_name = e.target.value;
          updateSelectedTeamsBox();
        }
      });
    });

    selectedTeamsBox.querySelectorAll('.team-picker-chip-toggle').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.index, 10);
        if (selectedTeams[idx]) {
          selectedTeams[idx].is_collab = !selectedTeams[idx].is_collab;
          updateSelectedTeamsBox();
        }
      });
    });

    selectedTeamsBox.querySelectorAll('.picker-chip-remove').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.index, 10);
        selectedTeams.splice(idx, 1);
        updateSelectedTeamsBox();
      });
    });

    updateParticipantsBadge();
    otherParticipantsPicker?.updateOtherGuestTeamOptions();
  }

  // Pre-load former_names for initial teams if needed
  selectedTeams.forEach(t => {
    if (!t.former_names || t.former_names.length === 0) {
      Api.getTeamDetail(t.id).then(td => {
        if (td && td.former_names && td.former_names.length > 0) {
          t.former_names = td.former_names;
          t.current_name = td.name;
          updateSelectedTeamsBox();
        }
      }).catch(() => {});
    }
  });

  updateSelectedTeamsBox();

  if (teamSearchInput && teamDropdown) {
    function addTeamToSelected(id, name) {
      if (!selectedTeams.some(t => t.id === id)) {
        const isCollabDefault = selectedTeams.length > 0;
        const tObj = { id, name, current_name: name, custom_name: '', former_names: [], is_collab: isCollabDefault };
        selectedTeams.push(tObj);
        recordRecentTeam(id);
        updateSelectedTeamsBox();
        Api.getTeamDetail(id).then(td => {
          if (td && td.former_names && td.former_names.length > 0) {
            tObj.former_names = td.former_names;
            tObj.current_name = td.name;
            updateSelectedTeamsBox();
          }
        }).catch(() => {});
      } else {
        recordRecentTeam(id);
      }
    }

    async function showRecentTeamsInDropdown() {
      if (!teamDropdown) return;
      try {
        const recentTeams = await getRecentTeams(5);
        if (!recentTeams || recentTeams.length === 0) {
          teamDropdown.classList.add('is-hidden');
          teamDropdown.innerHTML = '';
          return;
        }

        let html = `
          <div class="picker-dropdown-header">
            <i class="bi bi-clock-history"></i>
            <span>Останні команди</span>
          </div>
        `;

        html += recentTeams.map(item => {
          const isSelected = selectedTeams.some(t => t.id === item.id);
          return `
            <div class="picker-item picker-dropdown-row" data-id="${item.id}" data-name="${escapeAttr(item.name)}">
              ${item.logo ? `<img src="${escapeAttr(item.logo)}" class="picker-avatar-thumb" alt="">` : '<i class="bi bi-people picker-item-placeholder-icon"></i>'}
              <div class="picker-item-details">
                <div class="picker-item-title">${escapeHtml(item.name)}</div>
                <div class="picker-item-subtitle">${item.status ? escapeHtml(item.status) : `ID: ${item.id}`}</div>
              </div>
              ${isSelected ? '<i class="bi bi-check2 picker-check-icon"></i>' : ''}
            </div>
          `;
        }).join('');

        teamDropdown.innerHTML = html;

        teamDropdown.querySelectorAll('.picker-item').forEach(itemEl => {
          itemEl.addEventListener('click', () => {
            const id = parseInt(itemEl.dataset.id, 10);
            const name = itemEl.dataset.name;
            addTeamToSelected(id, name);
            teamDropdown.classList.add('is-hidden');
            teamSearchInput.value = '';
          });
        });

        teamDropdown.classList.remove('is-hidden');
      } catch (err) {
        console.warn('Could not populate recent teams in dropdown:', err);
      }
    }

    teamSearchInput.addEventListener('focus', () => {
      if (!teamSearchInput.value.trim()) {
        showRecentTeamsInDropdown();
      }
    });

    let teamDebounce = null;
    teamSearchInput.addEventListener('input', () => {
      clearTimeout(teamDebounce);
      const q = teamSearchInput.value.trim();
      if (!q) {
        showRecentTeamsInDropdown();
        return;
      }

      teamDebounce = setTimeout(async () => {
        try {
          const res = await Api.search(q, 'team', 8);
          const items = Array.isArray(res) ? res : (res?.teams || res?.results || []);
          if (!items || items.length === 0) {
            teamDropdown.innerHTML = '<div class="picker-empty-message">Команд не знайдено</div>';
          } else {
            teamDropdown.innerHTML = items.map(item => `
              <div class="picker-item picker-dropdown-row" data-id="${item.id}" data-name="${escapeAttr(item.title)}">
                ${item.image ? `<img src="${escapeAttr(item.image)}" class="picker-avatar-thumb" alt="">` : '<i class="bi bi-people picker-item-placeholder-icon"></i>'}
                <div class="picker-item-details">
                  <div class="picker-item-title">${escapeAttr(item.title)}</div>
                  <div class="picker-item-subtitle">${item.subtitle ? escapeAttr(item.subtitle) : `ID: ${item.id}`}</div>
                </div>
              </div>
            `).join('');

            teamDropdown.querySelectorAll('.picker-item').forEach(itemEl => {
              itemEl.addEventListener('click', () => {
                const id = parseInt(itemEl.dataset.id, 10);
                const name = itemEl.dataset.name;
                addTeamToSelected(id, name);
                teamDropdown.classList.add('is-hidden');
                teamSearchInput.value = '';
              });
            });
          }
          teamDropdown.classList.remove('is-hidden');
        } catch (err) {
          teamDropdown.innerHTML = `<div class="picker-error-message">Помилка пошуку: ${escapeAttr(err.message)}</div>`;
          teamDropdown.classList.remove('is-hidden');
        }
      }, 250);
    });

    teamSearchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !teamDropdown.classList.contains('is-hidden')) {
        e.stopPropagation();
        e.preventDefault();
        teamDropdown.classList.add('is-hidden');
      }
    });

    const onTeamDocClick = (e) => {
      if (!teamDropdown.isConnected) {
        document.removeEventListener('click', onTeamDocClick);
        return;
      }
      if (!e.target.closest(`#${p}TeamPicker`)) {
        teamDropdown.classList.add('is-hidden');
      }
    };
    document.addEventListener('click', onTeamDocClick);
  }

  // Initialize Voice and Translate Pickers
  if (selectedVoiceBox) {
    setupPeoplePicker({
      boxEl: selectedVoiceBox,
      inputEl: voiceSearchInput,
      dropdownEl: voiceDropdown,
      recentChipsEl: container.querySelector(`#${p}VoiceRecentChips`),
      batchBtnEl: container.querySelector(`#${p}VoiceBatchBtn`),
      selectedList: selectedVoicePeople,
      role: 'voice',
      roleIcon: 'bi-mic',
      emptyText: 'Акторів озвучення не додано',
      prefix: p,
      onChanged: updateParticipantsBadge,
    });
  }

  if (selectedTranslateBox) {
    setupPeoplePicker({
      boxEl: selectedTranslateBox,
      inputEl: translateSearchInput,
      dropdownEl: translateDropdown,
      recentChipsEl: container.querySelector(`#${p}TranslateRecentChips`),
      batchBtnEl: container.querySelector(`#${p}TranslateBatchBtn`),
      selectedList: selectedTranslatePeople,
      role: 'translate',
      roleIcon: 'bi-translate',
      emptyText: 'Перекладачів не додано',
      prefix: p,
      onChanged: updateParticipantsBadge,
    });
  }

  // --- Other Participants & Custom Roles Logic ---
  otherParticipantsPicker = setupOtherParticipantsPicker({
    container,
    prefix: p,
    selectedOtherPeople,
    getSelectedTeams: () => selectedTeams,
    updateParticipantsBadge,
  });

  // --- Online Watch Platforms (were_watch) Logic ---
  const allKnownWatchPlatforms = getAllWatchPlatforms();

  let selectedWatchPlatforms = [];
  if (Array.isArray(data.were_watch)) {
    selectedWatchPlatforms = data.were_watch.map(item => {
      if (typeof item === 'string') {
        const found = allKnownWatchPlatforms.find(p => p.name.toLowerCase() === item.toLowerCase());
        return { name: item, color: found ? found.color : 'blue' };
      }
      if (item && typeof item === 'object') {
        const name = item.name || '';
        const found = allKnownWatchPlatforms.find(p => p.name.toLowerCase() === name.toLowerCase());
        return { name, color: item.color || (found ? found.color : 'blue') };
      }
      return null;
    }).filter(Boolean);
  }

  const watchPresetsStrip = container.querySelector(`#${p}WatchPresetsStrip`);
  const customWatchInput = container.querySelector(`#${p}CustomWatchInput`);
  const customWatchColorPicker = container.querySelector(`#${p}CustomWatchColorPicker`);
  const addCustomWatchBtn = container.querySelector(`#${p}AddCustomWatchBtn`);

  let selectedCustomColor = 'purple';
  if (customWatchColorPicker) {
    customWatchColorPicker.querySelectorAll('.color-swatch-dot').forEach(dot => {
      dot.addEventListener('click', () => {
        customWatchColorPicker.querySelectorAll('.color-swatch-dot').forEach(d => d.classList.remove('is-active'));
        dot.classList.add('is-active');
        selectedCustomColor = dot.dataset.color || 'purple';
      });
    });
  }

  function getAvailablePresetPlatforms() {
    const list = getAllWatchPlatforms();
    const map = new Map();
    list.forEach(p => map.set(p.name.toLowerCase(), { ...p }));
    selectedWatchPlatforms.forEach(p => {
      if (!map.has(p.name.toLowerCase())) {
        map.set(p.name.toLowerCase(), { ...p });
      }
    });
    return Array.from(map.values());
  }

  function renderWatchPresets() {
    if (!watchPresetsStrip) return;
    const presets = getAvailablePresetPlatforms();
    watchPresetsStrip.innerHTML = presets.map(platform => {
      const isSelected = selectedWatchPlatforms.some(p => p.name.toLowerCase() === platform.name.toLowerCase());
      const pColor = platform.color || 'blue';
      return `
        <button type="button" class="platform-choice-chip color-${escapeAttr(pColor)} ${isSelected ? 'is-active' : ''}" data-name="${escapeAttr(platform.name)}" data-color="${escapeAttr(pColor)}" title="${escapeAttr(platform.name)}">
          <i class="bi ${isSelected ? 'bi-check2' : 'bi-plus'}"></i>
          <span>${escapeAttr(platform.name)}</span>
        </button>
      `;
    }).join('');

    watchPresetsStrip.querySelectorAll('.platform-choice-chip').forEach(chip => {
      chip.addEventListener('click', (e) => {
        e.preventDefault();
        const name = chip.dataset.name;
        const color = chip.dataset.color;
        const idx = selectedWatchPlatforms.findIndex(p => p.name.toLowerCase() === name.toLowerCase());
        if (idx >= 0) {
          selectedWatchPlatforms.splice(idx, 1);
        } else {
          selectedWatchPlatforms.push({ name, color });
        }
        renderWatchPresets();
      });
    });
  }

  function addCustomWatchPlatform() {
    if (!customWatchInput) return;
    const name = customWatchInput.value.trim();
    if (!name) return;

    const color = selectedCustomColor || 'purple';
    const existingIndex = selectedWatchPlatforms.findIndex(p => p.name.toLowerCase() === name.toLowerCase());

    if (existingIndex >= 0) {
      selectedWatchPlatforms[existingIndex].color = color;
    } else {
      selectedWatchPlatforms.push({ name, color });
    }

    saveCustomWatchPlatform({ name, color });
    renderWatchPresets();
    customWatchInput.value = '';
  }

  if (addCustomWatchBtn) {
    addCustomWatchBtn.addEventListener('click', (e) => {
      e.preventDefault();
      addCustomWatchPlatform();
    });
  }
  if (customWatchInput) {
    customWatchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addCustomWatchPlatform();
      }
    });
  }

  renderWatchPresets();

  // --- Dynamic Torrents Logic ---
  const torrentsContainer = container.querySelector(`#${p}TorrentsContainer`);
  const addTorrentBtn = container.querySelector(`#${p}AddTorrentBtn`);

  function renderTorrentRow(torrent = { text: '', href: '', status: 'active' }) {
    if (!torrentsContainer) return;
    const currentStatus = (torrent.status || 'active').toLowerCase();
    const row = document.createElement('div');
    row.className = 'dynamic-row';
    row.dataset.status = currentStatus;
    row.style.cssText = 'display:flex; gap:8px; align-items:center; flex-wrap:wrap; background:var(--bg-control-subtle); padding:8px 10px; border-radius:var(--radius-medium); border:1px solid var(--border-subtle);';
    row.innerHTML = `
      <input type="text" class="ui-input torrent-text" placeholder="Назва роздачі / якість" value="${escapeAttr(torrent.text || '')}" style="flex:2; min-width:180px;">
      <input type="url" class="ui-input torrent-href" placeholder="URL торента (https://...)" value="${escapeAttr(torrent.href || '')}" style="flex:3; min-width:200px;">
      <div class="torrent-status-btn-group" title="Статус роздачі">
        <button type="button" class="torrent-status-btn ${currentStatus === 'active' ? 'active' : ''}" data-status="active" title="Активна роздача">
          <i class="bi bi-check-circle"></i>
        </button>
        <button type="button" class="torrent-status-btn ${currentStatus === 'archive' ? 'active' : ''}" data-status="archive" title="Архівна роздача">
          <i class="bi bi-archive"></i>
        </button>
        <button type="button" class="torrent-status-btn ${currentStatus === 'deleted' ? 'active' : ''}" data-status="deleted" title="Видалена роздача">
          <i class="bi bi-trash"></i>
        </button>
      </div>
      <button type="button" class="ui-btn icon-only remove-row-btn release-torrent-remove-btn" title="Видалити рядок">
        <i class="bi bi-trash"></i>
      </button>
    `;

    const statusBtns = row.querySelectorAll('.torrent-status-btn');
    statusBtns.forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const st = btn.dataset.status;
        row.dataset.status = st;
        statusBtns.forEach(b => b.classList.toggle('active', b.dataset.status === st));
      });
    });

    row.querySelector('.remove-row-btn').addEventListener('click', () => row.remove());
    torrentsContainer.appendChild(row);
  }

  if (Array.isArray(data.torrent_links) && data.torrent_links.length > 0) {
    data.torrent_links.forEach(tor => renderTorrentRow(tor));
  }

  if (addTorrentBtn) {
    addTorrentBtn.addEventListener('click', () => renderTorrentRow());
  }

  // --- Relations Tab Setup (Subtitles/Dubbed & Absorption/Restoration) ---
  const relationsPicker = setupReleaseRelationsPicker({ container, data, prefix: p });

  // --- Collect Form Data ---
  function getFormData() {
    const titleInput = container.querySelector(`#${p}Title`);
    const statusSelect = container.querySelector(`#${p}Status`);
    const episodesInput = container.querySelector(`#${p}Episodes`);
    const episodesSubInput = container.querySelector(`#${p}EpisodesSub`);
    const titleVal = titleInput ? titleInput.value.trim() : '';
    const statusVal = statusSelect ? statusSelect.value : 'В процесі';
    const episodes = episodesInput ? episodesInput.value.trim() : '';
    const episodesSub = episodesSubInput ? episodesSubInput.value.trim() : '';

    const dubInfo = dubPicker ? dubPicker.getItems() : [];
    const subInfo = subPicker ? subPicker.getItems() : [];

    const startDateInput = container.querySelector(`#${p}StartDate`);
    const endDateInput = container.querySelector(`#${p}EndDate`);
    const sitelinkInput = container.querySelector(`#${p}Sitelink`);
    const fexlinkInput = container.querySelector(`#${p}Fexlink`);
    const startDate = startDateInput ? startDateInput.value : '';
    const endDate = endDateInput ? endDateInput.value : '';

    const isDropped = (statusVal || '').toLowerCase().trim() === 'закинуто';
    const droppedDateInput = container.querySelector(`#${p}DroppedDate`);
    let droppedDate = (isDropped && droppedDateInput) ? droppedDateInput.value.trim() : '';
    if (droppedDate && droppedDate.length === 7) {
      droppedDate += '-01';
    }
    const sitelink = sitelinkInput ? sitelinkInput.value.trim() : '';
    const fexlink = fexlinkInput ? fexlinkInput.value.trim() : '';

    // Collect were_watch
    const wereWatch = selectedWatchPlatforms.map(p => ({
      name: p.name,
      color: p.color || 'blue',
    }));

    // Collect torrent_links
    const torrentLinks = [];
    if (torrentsContainer) {
      torrentsContainer.querySelectorAll('.dynamic-row').forEach(row => {
        const text = row.querySelector('.torrent-text')?.value.trim() || '';
        const href = row.querySelector('.torrent-href')?.value.trim() || '';
        const status = row.dataset.status || 'active';
        if (text || href) {
          torrentLinks.push({ text: text || 'Торент-файл', href, status });
        }
      });
    }

    const collabTeamIds = selectedTeams.filter(t => t.is_collab).map(t => t.id);
    const mainTeamIds = selectedTeams.filter(t => !t.is_collab).map(t => t.id);

    // If all teams were marked as collab, fallback first team to main
    let finalCollabIds = collabTeamIds;
    if (mainTeamIds.length === 0 && selectedTeams.length > 0) {
      finalCollabIds = selectedTeams.slice(1).map(t => t.id);
    }

    const voiceGuestTeams = {};
    const voiceExtraInfo = {};
    selectedVoicePeople.forEach(p => {
      if (p.guest_team_id) {
        voiceGuestTeams[String(p.id)] = p.guest_team_id;
      }
      if (p.extra_info && p.extra_info.trim()) {
        voiceExtraInfo[String(p.id)] = p.extra_info.trim();
      }
    });

    const translateGuestTeams = {};
    const translateExtraInfo = {};
    selectedTranslatePeople.forEach(p => {
      if (p.guest_team_id) {
        translateGuestTeams[String(p.id)] = p.guest_team_id;
      }
      if (p.extra_info && p.extra_info.trim()) {
        translateExtraInfo[String(p.id)] = p.extra_info.trim();
      }
    });

    return {
      title: titleVal,
      status: statusVal,
      version_name: container.querySelector(`#${p}VersionName`)?.value.trim() || null,
      is_primary_version: container.querySelector(`#${p}IsPrimaryVersion`) ? container.querySelector(`#${p}IsPrimaryVersion`).checked : true,
      episodes: episodes || null,
      episodes_sub: episodesSub || null,
      dub_info: dubInfo,
      sub_info: subInfo,
      were_watch: wereWatch,
      torrent_links: torrentLinks,
      fexlink: fexlink || null,
      sitelink: sitelink || null,
      start_date: startDate || null,
      end_date: endDate || null,
      dropped_date: isDropped ? (droppedDate || null) : null,
      poster: currentPoster || null,
      poster_id: currentPosterId ? parseInt(currentPosterId, 10) : null,
      title_id: selectedTitles[0]?.id || null,
      title_ids: selectedTitles.map(t => t.id),
      team_ids: selectedTeams.map(t => t.id),
      collab_team_ids: finalCollabIds,
      is_collab: finalCollabIds.length > 0,
      team_custom_names: Object.fromEntries(
        selectedTeams
          .filter(t => t.custom_name && t.custom_name.trim())
          .map(t => [String(t.id), t.custom_name.trim()])
      ),
      voice_people_ids: selectedVoicePeople.map(p => p.id),
      translate_people_ids: selectedTranslatePeople.map(p => p.id),
      voice_extra_info: voiceExtraInfo,
      translate_extra_info: translateExtraInfo,
      people_extra_info: { ...voiceExtraInfo, ...translateExtraInfo },
      other_participants: selectedOtherPeople.map(p => ({
        person_id: p.id,
        role: p.role,
        extra_info: p.extra_info && p.extra_info.trim() ? p.extra_info.trim() : null,
        guest_team_id: p.guest_team_id || null,
      })),
      voice_guest_team_ids: voiceGuestTeams,
      translate_guest_team_ids: translateGuestTeams,
      people_guest_teams: { ...voiceGuestTeams, ...translateGuestTeams },
      ...relationsPicker.getRelationData(),
    };
  }

  // Store initial state snapshot for dirty checking and unsaved changes warning
  const initialSnapshot = JSON.stringify(getFormData());

  function isFormDirty() {
    const currentSnapshot = JSON.stringify(getFormData());
    if (currentSnapshot !== initialSnapshot) return true;

    // Check direct draft inputs for uncommitted text
    const draftInputs = [
      container.querySelector(`#${p}CustomDubInfoInput`),
      container.querySelector(`#${p}CustomSubInfoInput`),
      container.querySelector(`#${p}CustomWatchInput`),
      container.querySelector(`#${p}OtherRoleInput`),
      container.querySelector(`#${p}OtherExtraInfoInput`),
    ];
    for (const input of draftInputs) {
      if (input && input.value && input.value.trim() !== '') return true;
    }

    return false;
  }

  function hasAnyFieldFilled() {
    const current = getFormData();
    if (current.title && current.title.trim()) return true;
    const initialEp = String(data.episodes || (isCreate && String(getPrimaryTitle()?.episodes || '').trim() === '1' ? '1' : '')).trim();
    if (current.episodes && current.episodes.trim() && current.episodes.trim() !== initialEp) return true;
    if (current.episodes_sub && current.episodes_sub.trim() && current.episodes_sub.trim() !== String(data.episodes_sub || '').trim()) return true;
    if (current.start_date) return true;
    if (current.end_date) return true;
    if (current.dropped_date) return true;
    if (current.sitelink && current.sitelink.trim()) return true;
    if (current.fexlink && current.fexlink.trim()) return true;

    if (current.torrent_links && current.torrent_links.length > 0) return true;
    if (current.were_watch && current.were_watch.length > 0) return true;
    if (current.team_ids && current.team_ids.length > 0) return true;
    if (current.voice_people_ids && current.voice_people_ids.length > 0) return true;
    if (current.translate_people_ids && current.translate_people_ids.length > 0) return true;
    if (current.dub_info && current.dub_info.length > 0) return true;
    if (current.sub_info && current.sub_info.length > 0) return true;
    if (current.title_ids && current.title_ids.length > 1) return true;
    if (current.subtitles_release_id) return true;
    if (current.absorbed_release_ids && current.absorbed_release_ids.length > 0) return true;
    if (current.restored_by_release_id) return true;

    const inputs = container.querySelectorAll('input:not([type="hidden"]), textarea');
    for (const input of inputs) {
      if (input.classList.contains('search-input') || input.id.toLowerCase().includes('search')) continue;
      if (input.id.endsWith('TitleSearchInput')) continue;
      if (input.value && input.value.trim() !== '') return true;
    }

    return false;
  }

  return {
    getFormData,
    isDirty: isFormDirty,
    hasAnyFieldFilled,
    getSelectedTitle: () => selectedTitles[0] || null,
    getSelectedTitles: () => selectedTitles,
    getSelectedTeams: () => selectedTeams,
    getSelectedVoicePeople: () => selectedVoicePeople,
    getSelectedTranslatePeople: () => selectedTranslatePeople,
    getSelectedSubtitlesRelease: () => relationsPicker.getSelectedSubtitlesRelease(),
    getSelectedAbsorbedReleases: () => relationsPicker.getSelectedAbsorbedReleases(),
    getSelectedRestoredRelease: () => relationsPicker.getSelectedRestoredRelease(),
  };
}

export { confirmUnsavedChanges } from './confirmModal.js';

export {
  openReleaseEditModal,
  openCreateReleaseModal,
} from './releaseEditModals.js';
