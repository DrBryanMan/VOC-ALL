/**
 * Release Relations Picker Component
 * Manages release relations: Subtitles/Dubbed linked releases and Absorption/Restoration mode.
 */

import { Api } from '../api.js';
import { escapeHtml, getReleaseStatusIcon } from '../views/detailsUtils.js';

export function setupReleaseRelationsPicker({ container, data = {}, prefix = 'rel' }) {
  const p = prefix;

  let selectedSubtitlesRelease = data.subtitles_releases?.[0] || data.dubbed_releases?.[0] || null;
  let hasModifiedSubtitles = false;

  let selectedAbsorbedReleases = Array.isArray(data.absorbed_releases)
    ? [...data.absorbed_releases]
    : [];
  let selectedRestoredRelease = data.restored_by_releases?.[0] || null;
  let currentAbsorptionRole = selectedAbsorbedReleases.length > 0
    ? 'absorbed'
    : (selectedRestoredRelease ? 'restored' : 'none');
  let currentLinkType = data.absorbed_releases?.[0]?.link_type || 'absorption';

  function updateRelationsBadge() {
    const badge = container.querySelector(`#${p}RelationsCountBadge`);
    if (!badge) return;
    let count = 0;
    if (selectedSubtitlesRelease) count += 1;
    if (currentAbsorptionRole === 'absorbed') count += selectedAbsorbedReleases.length;
    else if (currentAbsorptionRole === 'restored' && selectedRestoredRelease) count += 1;
    badge.textContent = String(count);
  }

  function updateSubtitlesBox() {
    const box = container.querySelector(`#${p}SubtitlesReleaseBox`);
    if (!box) return;
    if (!selectedSubtitlesRelease) {
      box.innerHTML = `<span class="picker-empty-text">Пов'язаний реліз не вказано</span>`;
      updateRelationsBadge();
      return;
    }

    box.innerHTML = `
      <div class="release-picker-chip">
        <i class="bi bi-badge-cc"></i>
        <span class="release-picker-chip-title">${escapeHtml(selectedSubtitlesRelease.title)}</span>
        <span class="release-picker-chip-status">
          ${getReleaseStatusIcon(selectedSubtitlesRelease.status)}
          <span>${escapeHtml(selectedSubtitlesRelease.status || '')}</span>
          ${selectedSubtitlesRelease.episodes ? `• <span class="mono-num">${escapeHtml(selectedSubtitlesRelease.episodes)}</span> еп.` : ''}
        </span>
        <button type="button" class="release-picker-chip-remove" id="${p}RemoveSubtitlesBtn" title="Від'єднати зв'язок">
          <i class="bi bi-x-circle-fill"></i>
        </button>
      </div>
    `;

    box.querySelector(`#${p}RemoveSubtitlesBtn`)?.addEventListener('click', () => {
      selectedSubtitlesRelease = null;
      hasModifiedSubtitles = true;
      updateSubtitlesBox();
    });
    updateRelationsBadge();
  }

  function updateAbsorbedBox() {
    const box = container.querySelector(`#${p}AbsorbedReleasesBox`);
    if (!box) return;
    if (selectedAbsorbedReleases.length === 0) {
      box.innerHTML = `<span class="picker-empty-text">Жодного релізу не додано до поглинутих</span>`;
      return;
    }

    box.innerHTML = selectedAbsorbedReleases.map((rel, idx) => `
      <div class="release-picker-chip">
        <i class="bi bi-box-arrow-in-down"></i>
        <span class="release-picker-chip-title">${escapeHtml(rel.title)}</span>
        <span class="release-picker-chip-status">
          ${getReleaseStatusIcon(rel.status)}
          <span>${escapeHtml(rel.status || '')}</span>
          ${rel.episodes ? `• <span class="mono-num">${escapeHtml(rel.episodes)}</span> еп.` : ''}
        </span>
        <button type="button" class="release-picker-chip-remove" data-index="${idx}" title="Прибрати зі списку">
          <i class="bi bi-x-circle-fill"></i>
        </button>
      </div>
    `).join('');

    box.querySelectorAll('.release-picker-chip-remove').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.index, 10);
        selectedAbsorbedReleases.splice(idx, 1);
        updateAbsorbedBox();
        updateRelationsBadge();
      });
    });
  }

  function updateRestoredBox() {
    const box = container.querySelector(`#${p}RestoredReleaseBox`);
    if (!box) return;
    if (!selectedRestoredRelease) {
      box.innerHTML = `<span class="picker-empty-text">Цільовий актуальний реліз не обрано</span>`;
      return;
    }

    box.innerHTML = `
      <div class="release-picker-chip">
        <i class="bi bi-arrow-up-right-circle"></i>
        <span class="release-picker-chip-title">${escapeHtml(selectedRestoredRelease.title)}</span>
        <span class="release-picker-chip-status">
          ${getReleaseStatusIcon(selectedRestoredRelease.status)}
          <span>${escapeHtml(selectedRestoredRelease.status || '')}</span>
          ${selectedRestoredRelease.episodes ? `• <span class="mono-num">${escapeHtml(selectedRestoredRelease.episodes)}</span> еп.` : ''}
        </span>
        <button type="button" class="release-picker-chip-remove" id="${p}RemoveRestoredBtn" title="Скинути">
          <i class="bi bi-x-circle-fill"></i>
        </button>
      </div>
    `;

    box.querySelector(`#${p}RemoveRestoredBtn`)?.addEventListener('click', () => {
      selectedRestoredRelease = null;
      updateRestoredBox();
      updateRelationsBadge();
    });
  }

  function updateAbsorptionPanels() {
    const absorbedPanel = container.querySelector(`#${p}AbsorbedModePanel`);
    const restoredPanel = container.querySelector(`#${p}RestoredModePanel`);
    const linkTypePanel = container.querySelector(`#${p}LinkTypePanel`);
    const segBtns = container.querySelectorAll(`#${p}AbsorptionSegmentedControl .segmented-btn`);

    segBtns.forEach(btn => {
      if (btn.dataset.role === currentAbsorptionRole) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });

    if (absorbedPanel) {
      if (currentAbsorptionRole === 'absorbed') {
        absorbedPanel.classList.remove('is-hidden');
      } else {
        absorbedPanel.classList.add('is-hidden');
      }
    }

    if (linkTypePanel) {
      if (currentAbsorptionRole === 'absorbed') {
        linkTypePanel.classList.remove('is-hidden');
      } else {
        linkTypePanel.classList.add('is-hidden');
      }
    }

    if (restoredPanel) {
      if (currentAbsorptionRole === 'restored') {
        restoredPanel.classList.remove('is-hidden');
      } else {
        restoredPanel.classList.add('is-hidden');
      }
    }

    updateAbsorbedBox();
    updateRestoredBox();
    updateRelationsBadge();
  }

  // Release search helper
  function setupReleasePicker({ inputEl, dropdownEl, onSelect }) {
    if (!inputEl || !dropdownEl) return;
    let timer = null;

    inputEl.addEventListener('input', () => {
      clearTimeout(timer);
      const q = inputEl.value.trim();
      if (q.length < 2) {
        dropdownEl.innerHTML = '';
        dropdownEl.classList.add('is-hidden');
        return;
      }

      timer = setTimeout(async () => {
        try {
          const res = await Api.getReleasesList({ search: q, limit: 8 });
          const items = (res?.items || []).filter(item => !data.id || item.id !== data.id);

          if (items.length === 0) {
            dropdownEl.innerHTML = '<div class="picker-item" style="color:var(--text-tertiary); cursor:default;">Релізів не знайдено</div>';
            dropdownEl.classList.remove('is-hidden');
            return;
          }

          dropdownEl.innerHTML = items.map(item => `
            <div class="picker-item release-search-item" data-id="${item.id}">
              <div class="picker-item-info">
                <span class="picker-item-name">${escapeHtml(item.title)}</span>
                <span class="picker-item-meta">
                  ${getReleaseStatusIcon(item.status)}
                  <span>${escapeHtml(item.status || '')}</span>
                  ${item.episodes ? `• <span class="mono-num">${escapeHtml(item.episodes)}</span> еп.` : ''}
                  ${item.teams?.length ? `• ${escapeHtml(item.teams.map(t => t.name).join(', '))}` : ''}
                </span>
              </div>
            </div>
          `).join('');

          dropdownEl.classList.remove('is-hidden');

          dropdownEl.querySelectorAll('.release-search-item').forEach(el => {
            el.addEventListener('click', () => {
              const id = parseInt(el.dataset.id, 10);
              const found = items.find(it => it.id === id);
              if (found) {
                onSelect(found);
              }
              inputEl.value = '';
              dropdownEl.classList.add('is-hidden');
            });
          });
        } catch (err) {
          console.warn('Release search error:', err);
        }
      }, 250);
    });

    const onRelPickerDocClick = (e) => {
      if (!dropdownEl.isConnected) {
        document.removeEventListener('click', onRelPickerDocClick);
        return;
      }
      if (!inputEl.contains(e.target) && !dropdownEl.contains(e.target)) {
        dropdownEl.classList.add('is-hidden');
      }
    };
    document.addEventListener('click', onRelPickerDocClick);
  }

  // Setup Subtitles / Dubbed relation picker
  setupReleasePicker({
    inputEl: container.querySelector(`#${p}SubtitlesReleaseSearchInput`),
    dropdownEl: container.querySelector(`#${p}SubtitlesReleaseDropdown`),
    onSelect: (rel) => {
      selectedSubtitlesRelease = rel;
      hasModifiedSubtitles = true;
      updateSubtitlesBox();
    },
  });

  // Setup Absorbed releases picker
  setupReleasePicker({
    inputEl: container.querySelector(`#${p}AbsorbedSearchInput`),
    dropdownEl: container.querySelector(`#${p}AbsorbedDropdown`),
    onSelect: (rel) => {
      if (!selectedAbsorbedReleases.some(r => r.id === rel.id)) {
        selectedAbsorbedReleases.push(rel);
        updateAbsorbedBox();
        updateRelationsBadge();
      }
    },
  });

  // Setup Restored release picker
  setupReleasePicker({
    inputEl: container.querySelector(`#${p}RestoredSearchInput`),
    dropdownEl: container.querySelector(`#${p}RestoredDropdown`),
    onSelect: (rel) => {
      selectedRestoredRelease = rel;
      updateRestoredBox();
      updateRelationsBadge();
    },
  });

  // Segmented control click handlers
  container.querySelectorAll(`#${p}AbsorptionSegmentedControl .segmented-btn`).forEach(btn => {
    btn.addEventListener('click', () => {
      currentAbsorptionRole = btn.dataset.role;
      updateAbsorptionPanels();
    });
  });

  // Link type segmented control handlers
  const linkTypeHints = {
    absorption: 'Поточний реліз вобрав серії або матеріали з поглинутих релізів (наприклад, доозвучив пропущені серії).',
    redub: 'Поточний реліз є повністю новою версією — з новим акторським складом або підходом до перекладу.',
    remaster: 'Поточний реліз є покращеною технічною версією: відеоряд, мікшування звуку, якість відео тощо.',
  };

  function updateLinkTypeHint() {
    const hintEl = container.querySelector(`#${p}LinkTypeHint`);
    if (hintEl) hintEl.textContent = linkTypeHints[currentLinkType] || '';
  }

  function syncLinkTypeButtons() {
    const btns = container.querySelectorAll(`#${p}LinkTypeSegmentedControl .segmented-btn, #${p}LinkTypeControl .segmented-btn`);
    btns.forEach(btn => {
      const type = btn.dataset.type || btn.dataset.linkType;
      btn.classList.toggle('active', type === currentLinkType);
    });
    updateLinkTypeHint();
  }

  const linkBtns = container.querySelectorAll(`#${p}LinkTypeSegmentedControl .segmented-btn, #${p}LinkTypeControl .segmented-btn`);
  linkBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      currentLinkType = btn.dataset.type || btn.dataset.linkType || 'absorption';
      syncLinkTypeButtons();
    });
  });

  syncLinkTypeButtons();

  // Initial render of relation elements
  updateSubtitlesBox();
  updateAbsorptionPanels();
  updateRelationsBadge();

  return {
    updateRelationsBadge,
    getRelationData: () => ({
      subtitles_release_id: selectedSubtitlesRelease ? selectedSubtitlesRelease.id : (hasModifiedSubtitles ? 0 : null),
      absorption_role: currentAbsorptionRole,
      absorbed_release_ids: currentAbsorptionRole === 'absorbed' ? selectedAbsorbedReleases.map(r => r.id) : [],
      restored_by_release_id: currentAbsorptionRole === 'restored' && selectedRestoredRelease ? selectedRestoredRelease.id : null,
      absorption_link_type: currentLinkType,
    }),
    getSelectedSubtitlesRelease: () => selectedSubtitlesRelease,
    getSelectedAbsorbedReleases: () => selectedAbsorbedReleases,
    getSelectedRestoredRelease: () => selectedRestoredRelease,
  };
}
