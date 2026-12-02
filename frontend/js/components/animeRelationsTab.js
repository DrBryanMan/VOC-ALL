/**
 * Anime Relations & Franchise Tab Component
 * Manages anime franchise binding, prequel/sequel relations,
 * and Hikka relations discovery and linking.
 */

import { Api } from '../api.js';
import { escapeAttr } from '../helpers/formUtils.js';
import { escapeHtml, RELATION_TYPE_LABELS, RELATION_BADGE_CLASSES } from '../views/detailsUtils.js';
import { showToast } from './animeForm.js';
import { renderUnparsedHikkaSectionHtml, bindUnparsedHikkaActions } from './hikkaUnparsedRelations.js';

export function setupAnimeRelationsTab({ modal, anime, onSaved, signal }) {
  const modalRelationsCount = modal.querySelector('#modalRelationsCount');
  const currentFranchiseBadge = modal.querySelector('#currentFranchiseBadge');
  const detachFranchiseBtn = modal.querySelector('#detachFranchiseBtn');
  const syncRelationsToFranchiseBtn = modal.querySelector('#syncRelationsToFranchiseBtn');
  const unlinkedRelationsCountEl = modal.querySelector('#unlinkedRelationsCount');
  const franchiseSearchInput = modal.querySelector('#franchiseSearchInput');
  const franchiseSearchResults = modal.querySelector('#franchiseSearchResults');
  const openRenameFranchiseBtn = modal.querySelector('#openRenameFranchiseBtn');
  const openMergeFranchiseBtn = modal.querySelector('#openMergeFranchiseBtn');
  const deleteFranchiseBtn = modal.querySelector('#deleteFranchiseBtn');
  const renameFranchiseInlineBox = modal.querySelector('#renameFranchiseInlineBox');
  const renameFranchiseNameInput = modal.querySelector('#renameFranchiseNameInput');
  const submitRenameFranchiseBtn = modal.querySelector('#submitRenameFranchiseBtn');
  const cancelRenameFranchiseBtn = modal.querySelector('#cancelRenameFranchiseBtn');
  const mergeFranchiseInlineBox = modal.querySelector('#mergeFranchiseInlineBox');
  const mergeFranchiseSearchInput = modal.querySelector('#mergeFranchiseSearchInput');
  const mergeFranchiseSearchResults = modal.querySelector('#mergeFranchiseSearchResults');
  const submitMergeFranchiseBtn = modal.querySelector('#submitMergeFranchiseBtn');
  const cancelMergeFranchiseBtn = modal.querySelector('#cancelMergeFranchiseBtn');
  const saveFranchiseBtn = modal.querySelector('#saveFranchiseBtn');
  const openNewFranchiseInlineBtn = modal.querySelector('#openNewFranchiseInlineBtn');
  const newFranchiseInlineBox = modal.querySelector('#newFranchiseInlineBox');
  const newFranchiseNameInput = modal.querySelector('#newFranchiseNameInput');
  const newFranchiseIncludeRelationsCb = modal.querySelector('#newFranchiseIncludeRelationsCb');
  const newFranchiseRelationsCountEl = modal.querySelector('#newFranchiseRelationsCount');
  const createNewFranchiseSubmitBtn = modal.querySelector('#createNewFranchiseSubmitBtn');
  const cancelNewFranchiseBtn = modal.querySelector('#cancelNewFranchiseBtn');

  const relationSearchInput = modal.querySelector('#relationSearchInput');
  const relationSearchResults = modal.querySelector('#relationSearchResults');
  const relationTypeSelect = modal.querySelector('#relationTypeSelect');
  const addRelationSubmitBtn = modal.querySelector('#addRelationSubmitBtn');
  const modalRelationsList = modal.querySelector('#modalRelationsList');

  const findHikkaRelationsBtn = modal.querySelector('#findHikkaRelationsBtn');
  const hikkaRelationsResults = modal.querySelector('#hikkaRelationsResults');

  let currentRelations = [];
  let currentFranchise = null;
  let selectedRelationAnime = null;
  let selectedFranchiseId = null;
  let selectedMergeTargetId = null;
  let franchiseSearchDebounce = null;
  let mergeSearchDebounce = null;

  async function searchFranchises(term = '') {
    if (!franchiseSearchResults) return;
    franchiseSearchResults.innerHTML = '<div class="ui-spinner spinner-center" style="margin: 12px auto;"></div>';
    franchiseSearchResults.style.display = 'block';

    try {
      const resp = await Api.getFranchises({ search: term, limit: 15 });
      const items = resp?.items || [];
      if (!items.length) {
        franchiseSearchResults.innerHTML = '<div class="relation-search-empty">Франшиз не знайдено</div>';
        return;
      }

      franchiseSearchResults.innerHTML = items.map(f => `
        <div class="franchise-search-item" data-id="${f.id}" data-name="${escapeAttr(f.name)}">
          <span class="franchise-search-name">${escapeHtml(f.name)}</span>
          <span class="franchise-search-badge"><span class="mono-num">${f.titles_count}</span> част.</span>
        </div>
      `).join('');

      franchiseSearchResults.querySelectorAll('.franchise-search-item').forEach(el => {
        el.addEventListener('click', () => {
          selectedFranchiseId = parseInt(el.dataset.id, 10);
          franchiseSearchInput.value = el.dataset.name;
          franchiseSearchResults.style.display = 'none';
          if (saveFranchiseBtn) saveFranchiseBtn.disabled = false;
        });
      });
    } catch (err) {
      franchiseSearchResults.innerHTML = `<div class="relation-search-empty">Помилка: ${escapeHtml(err.message)}</div>`;
    }
  }

  franchiseSearchInput?.addEventListener('focus', () => {
    searchFranchises(franchiseSearchInput.value.trim());
  });

  franchiseSearchInput?.addEventListener('input', () => {
    clearTimeout(franchiseSearchDebounce);
    const q = franchiseSearchInput.value.trim();
    selectedFranchiseId = null;
    if (saveFranchiseBtn) saveFranchiseBtn.disabled = true;
    franchiseSearchDebounce = setTimeout(() => {
      searchFranchises(q);
    }, 250);
  });

  function updateFranchiseDisplay() {
    if (currentFranchise) {
      if (currentFranchiseBadge) {
        currentFranchiseBadge.textContent = currentFranchise.name;
        currentFranchiseBadge.className = 'franchise-status-value active';
      }
      if (openRenameFranchiseBtn) openRenameFranchiseBtn.style.display = 'inline-flex';
      if (openMergeFranchiseBtn) openMergeFranchiseBtn.style.display = 'inline-flex';
      if (detachFranchiseBtn) detachFranchiseBtn.style.display = 'inline-flex';
      if (deleteFranchiseBtn) deleteFranchiseBtn.style.display = 'inline-flex';

      const unlinkedCount = currentRelations.filter(r => r.franchise_id !== currentFranchise.id).length;
      if (unlinkedCount > 0 && syncRelationsToFranchiseBtn && unlinkedRelationsCountEl) {
        unlinkedRelationsCountEl.textContent = unlinkedCount;
        syncRelationsToFranchiseBtn.style.display = 'inline-flex';
      } else if (syncRelationsToFranchiseBtn) {
        syncRelationsToFranchiseBtn.style.display = 'none';
      }
    } else {
      if (currentFranchiseBadge) {
        currentFranchiseBadge.textContent = '— Не прив\'язано —';
        currentFranchiseBadge.className = 'franchise-status-value';
      }
      if (openRenameFranchiseBtn) openRenameFranchiseBtn.style.display = 'none';
      if (openMergeFranchiseBtn) openMergeFranchiseBtn.style.display = 'none';
      if (renameFranchiseInlineBox) renameFranchiseInlineBox.style.display = 'none';
      if (mergeFranchiseInlineBox) mergeFranchiseInlineBox.style.display = 'none';
      if (detachFranchiseBtn) detachFranchiseBtn.style.display = 'none';
      if (deleteFranchiseBtn) deleteFranchiseBtn.style.display = 'none';
      if (syncRelationsToFranchiseBtn) syncRelationsToFranchiseBtn.style.display = 'none';
    }

    if (newFranchiseRelationsCountEl) {
      newFranchiseRelationsCountEl.textContent = currentRelations.length;
    }
  }

  function renderRelationsList() {
    if (!modalRelationsList) return;
    if (!currentRelations.length) {
      modalRelationsList.innerHTML = `
        <div class="relations-empty-box">
          <i class="bi bi-diagram-3"></i>
          <span>До цього тайтлу ще не додано жодного прямого зв'язку.</span>
          <p class="relations-empty-hint">Скористайтеся пошуком вище або автопошуком Hikka нижче.</p>
        </div>
      `;
      return;
    }

    const typeOptions = [
      { val: 'sequel', label: 'Сиквел (наступна частина)' },
      { val: 'prequel', label: 'Приквел (попередня частина)' },
      { val: 'side_story', label: 'Побічна історія' },
      { val: 'spin_off', label: 'Спіноф' },
      { val: 'alternative_version', label: 'Альтернативна версія' },
      { val: 'parent_story', label: 'Основна історія' },
      { val: 'summary', label: 'Рекап / зміст' },
      { val: 'full_story', label: 'Повна версія' },
      { val: 'related', label: 'Пов\'язане' },
    ];

    modalRelationsList.innerHTML = currentRelations.map(rel => {
      const rawP = rel.poster || rel.hikka_poster || rel.cover || '';
      const pUrl = rawP ? (rawP.startsWith('http') || rawP.startsWith('/') ? rawP : `/images/${rawP}`) : '/images/no-poster.svg';
      const optionsHtml = typeOptions.map(opt => `
        <option value="${opt.val}" ${rel.relation_type === opt.val ? 'selected' : ''}>${opt.label}</option>
      `).join('');

      let franchiseActionHtml = '';
      if (currentFranchise) {
        if (rel.franchise_id === currentFranchise.id) {
          franchiseActionHtml = `
            <span class="relation-franchise-chip is-attached" title="Входить до цієї франшизи">
              <i class="bi bi-collection-check"></i> <span>У франшизі</span>
            </span>
          `;
        } else {
          franchiseActionHtml = `
            <button type="button" class="btn-relation-add-to-franchise" data-id="${rel.id}" title="Додати цей тайтл до поточної франшизи (${escapeAttr(currentFranchise.name)})">
              <i class="bi bi-collection-plus"></i> <span>+ У франшизу</span>
            </button>
          `;
        }
      }

      return `
        <div class="relation-item-row" data-id="${rel.id}">
          <img src="${escapeAttr(pUrl)}" alt="${escapeAttr(rel.title)}" class="relation-item-thumb" loading="lazy" onerror="this.onerror=null;this.src='/images/no-poster.svg';">
          <div class="relation-item-info">
            <span class="relation-item-title">${escapeHtml(rel.title)}</span>
            <div class="relation-item-meta">
              ${rel.format ? `<span>${escapeHtml(rel.format)}</span>` : ''}
              ${rel.year ? `<span class="mono-num">${escapeHtml(rel.year)}</span>` : ''}
              <span class="relation-releases-badge"><i class="bi bi-collection-play"></i> <span class="mono-num">${rel.releases_count}</span> реліз(ів)</span>
              ${franchiseActionHtml}
            </div>
          </div>
          <div class="relation-item-actions">
            <select class="ui-select relation-item-type-select" data-id="${rel.id}">
              ${optionsHtml}
            </select>
            <button type="button" class="btn-relation-delete" data-id="${rel.id}" title="Видалити зв'язок">&times;</button>
          </div>
        </div>
      `;
    }).join('');

    // Hook up type change
    modalRelationsList.querySelectorAll('.relation-item-type-select').forEach(sel => {
      sel.addEventListener('change', async () => {
        const targetId = parseInt(sel.dataset.id, 10);
        const newType = sel.value;
        try {
          sel.disabled = true;
          await Api.adminAddRelation(anime.id, { related_title_id: targetId, relation_type: newType });
          showToast(`Тип зв'язку оновлено на "${RELATION_TYPE_LABELS[newType] || newType}"`, 'success');
          await loadRelationsTab();
          if (typeof onSaved === 'function') onSaved();
        } catch (err) {
          showToast(`Помилка: ${err.message}`, 'error');
          sel.disabled = false;
        }
      });
    });

    // Hook up add-to-franchise
    modalRelationsList.querySelectorAll('.btn-relation-add-to-franchise').forEach(btn => {
      btn.addEventListener('click', async () => {
        const targetId = parseInt(btn.dataset.id, 10);
        if (!currentFranchise) return;
        try {
          btn.disabled = true;
          await Api.adminSetFranchise(targetId, currentFranchise.id);
          showToast(`Тайтл додано до франшизи "${currentFranchise.name}"!`, 'success');
          await loadRelationsTab();
          if (typeof onSaved === 'function') onSaved();
        } catch (err) {
          showToast(`Помилка: ${err.message}`, 'error');
          btn.disabled = false;
        }
      });
    });

    // Hook up delete
    modalRelationsList.querySelectorAll('.btn-relation-delete').forEach(btn => {
      btn.addEventListener('click', async () => {
        const targetId = parseInt(btn.dataset.id, 10);
        try {
          btn.disabled = true;
          await Api.adminRemoveRelation(anime.id, targetId);
          showToast('Зв\'язок видалено', 'info');
          await loadRelationsTab();
          if (typeof onSaved === 'function') onSaved();
        } catch (err) {
          showToast(`Помилка: ${err.message}`, 'error');
          btn.disabled = false;
        }
      });
    });
  }

  async function loadRelationsTab() {
    if (!modalRelationsList) return;
    try {
      modalRelationsList.innerHTML = '<div class="ui-spinner spinner-center"></div>';
      const freshAnime = await Api.getAnimeDetail(anime.id);
      currentRelations = freshAnime.relations || [];
      currentFranchise = freshAnime.franchise || null;

      if (modalRelationsCount) {
        modalRelationsCount.textContent = currentRelations.length;
      }

      updateFranchiseDisplay();
      selectedFranchiseId = null;
      if (franchiseSearchInput) franchiseSearchInput.value = '';
      if (saveFranchiseBtn) saveFranchiseBtn.disabled = true;
      if (franchiseSearchResults) franchiseSearchResults.style.display = 'none';
      renderRelationsList();
    } catch (err) {
      modalRelationsList.innerHTML = `<p class="error-text">Помилка завантаження зв'язків: ${escapeAttr(err.message)}</p>`;
    }
  }

  // Rename Franchise
  openRenameFranchiseBtn?.addEventListener('click', () => {
    if (!renameFranchiseInlineBox || !currentFranchise) return;
    renameFranchiseInlineBox.style.display = 'flex';
    if (renameFranchiseNameInput) {
      renameFranchiseNameInput.value = currentFranchise.name;
      renameFranchiseNameInput.focus();
      renameFranchiseNameInput.select();
    }
  });

  cancelRenameFranchiseBtn?.addEventListener('click', () => {
    if (renameFranchiseInlineBox) renameFranchiseInlineBox.style.display = 'none';
  });

  async function handleRenameFranchise() {
    if (!currentFranchise) return;
    const newName = renameFranchiseNameInput ? renameFranchiseNameInput.value.trim() : '';
    if (!newName) {
      showToast('Введіть назву франшизи', 'warning');
      return;
    }
    if (newName === currentFranchise.name) {
      if (renameFranchiseInlineBox) renameFranchiseInlineBox.style.display = 'none';
      return;
    }
    try {
      if (submitRenameFranchiseBtn) submitRenameFranchiseBtn.disabled = true;
      await Api.adminUpdateFranchise(currentFranchise.id, { name: newName });
      currentFranchise.name = newName;
      showToast(`Назву франшизи змінено на «${newName}»!`, 'success');
      if (renameFranchiseInlineBox) renameFranchiseInlineBox.style.display = 'none';
      await loadRelationsTab();
      if (typeof onSaved === 'function') onSaved();
    } catch (err) {
      showToast(`Помилка: ${err.message}`, 'error');
    } finally {
      if (submitRenameFranchiseBtn) submitRenameFranchiseBtn.disabled = false;
    }
  }

  submitRenameFranchiseBtn?.addEventListener('click', handleRenameFranchise);
  renameFranchiseNameInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleRenameFranchise();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (renameFranchiseInlineBox) renameFranchiseInlineBox.style.display = 'none';
    }
  });

  // Detach Franchise
  detachFranchiseBtn?.addEventListener('click', async () => {
    try {
      detachFranchiseBtn.disabled = true;
      await Api.adminSetFranchise(anime.id, null);
      showToast('Тайтл відкріплено від франшизи', 'info');
      await loadRelationsTab();
      if (typeof onSaved === 'function') onSaved();
    } catch (err) {
      showToast(`Помилка: ${err.message}`, 'error');
    } finally {
      detachFranchiseBtn.disabled = false;
    }
  });

  // Delete Franchise entirely (keeps titles intact)
  deleteFranchiseBtn?.addEventListener('click', async () => {
    if (!currentFranchise) return;
    const ok = confirm(`Видалити франшизу «${currentFranchise.name}» цілком?\nТайтли залишаться в базі, але їхня привʼязка до цієї франшизи зникне.`);
    if (!ok) return;
    try {
      deleteFranchiseBtn.disabled = true;
      await Api.adminDeleteFranchise(currentFranchise.id);
      showToast(`Франшизу «${currentFranchise.name}» видалено`, 'info');
      await loadRelationsTab();
      if (typeof onSaved === 'function') onSaved();
    } catch (err) {
      showToast(`Помилка: ${err.message}`, 'error');
    } finally {
      deleteFranchiseBtn.disabled = false;
    }
  });

  // Merge current franchise into another franchise
  async function searchMergeTargets(term = '') {
    if (!mergeFranchiseSearchResults || !currentFranchise) return;
    mergeFranchiseSearchResults.innerHTML = '<div class="ui-spinner spinner-center" style="margin: 12px auto;"></div>';
    mergeFranchiseSearchResults.style.display = 'block';
    try {
      const resp = await Api.getFranchises({ search: term, limit: 15 });
      const items = (resp?.items || []).filter(f => f.id !== currentFranchise.id);
      if (!items.length) {
        mergeFranchiseSearchResults.innerHTML = '<div class="relation-search-empty">Інших франшиз не знайдено</div>';
        return;
      }
      mergeFranchiseSearchResults.innerHTML = items.map(f => `
        <div class="franchise-search-item" data-id="${f.id}" data-name="${escapeAttr(f.name)}">
          <span class="franchise-search-name">${escapeHtml(f.name)}</span>
          <span class="franchise-search-badge"><span class="mono-num">${f.titles_count}</span> част.</span>
        </div>
      `).join('');
      mergeFranchiseSearchResults.querySelectorAll('.franchise-search-item').forEach(el => {
        el.addEventListener('click', () => {
          selectedMergeTargetId = parseInt(el.dataset.id, 10);
          if (mergeFranchiseSearchInput) mergeFranchiseSearchInput.value = el.dataset.name;
          mergeFranchiseSearchResults.style.display = 'none';
          if (submitMergeFranchiseBtn) submitMergeFranchiseBtn.disabled = false;
        });
      });
    } catch (err) {
      mergeFranchiseSearchResults.innerHTML = `<div class="relation-search-empty">Помилка: ${escapeHtml(err.message)}</div>`;
    }
  }

  openMergeFranchiseBtn?.addEventListener('click', () => {
    if (!mergeFranchiseInlineBox || !currentFranchise) return;
    selectedMergeTargetId = null;
    if (mergeFranchiseSearchInput) mergeFranchiseSearchInput.value = '';
    if (submitMergeFranchiseBtn) submitMergeFranchiseBtn.disabled = true;
    mergeFranchiseInlineBox.style.display = 'flex';
    mergeFranchiseSearchInput?.focus();
    searchMergeTargets('');
  });

  cancelMergeFranchiseBtn?.addEventListener('click', () => {
    if (mergeFranchiseInlineBox) mergeFranchiseInlineBox.style.display = 'none';
    if (mergeFranchiseSearchResults) mergeFranchiseSearchResults.style.display = 'none';
  });

  mergeFranchiseSearchInput?.addEventListener('focus', () => {
    searchMergeTargets(mergeFranchiseSearchInput.value.trim());
  });

  mergeFranchiseSearchInput?.addEventListener('input', () => {
    clearTimeout(mergeSearchDebounce);
    selectedMergeTargetId = null;
    if (submitMergeFranchiseBtn) submitMergeFranchiseBtn.disabled = true;
    mergeSearchDebounce = setTimeout(() => {
      searchMergeTargets(mergeFranchiseSearchInput.value.trim());
    }, 250);
  });

  submitMergeFranchiseBtn?.addEventListener('click', async () => {
    if (!currentFranchise || !selectedMergeTargetId) return;
    const targetLabel = mergeFranchiseSearchInput?.value.trim() || `#${selectedMergeTargetId}`;
    const ok = confirm(`Об'єднати «${currentFranchise.name}» у «${targetLabel}»?\nУсі тайтли перейдуть у «${targetLabel}», а «${currentFranchise.name}» буде видалено.`);
    if (!ok) return;
    try {
      submitMergeFranchiseBtn.disabled = true;
      const res = await Api.adminMergeFranchises(currentFranchise.id, selectedMergeTargetId);
      showToast(res?.message || 'Франшизи об\'єднано!', 'success');
      if (mergeFranchiseInlineBox) mergeFranchiseInlineBox.style.display = 'none';
      await loadRelationsTab();
      if (typeof onSaved === 'function') onSaved();
    } catch (err) {
      showToast(`Помилка: ${err.message}`, 'error');
      submitMergeFranchiseBtn.disabled = false;
    }
  });

  // Sync all connected relations to franchise
  syncRelationsToFranchiseBtn?.addEventListener('click', async () => {
    if (!currentFranchise) return;
    try {
      syncRelationsToFranchiseBtn.disabled = true;
      const res = await Api.adminSyncAnimeRelationsToFranchise(anime.id, currentFranchise.id);
      showToast(`Успішно прив'язано ${res.linked_title_ids?.length || 0} тайтлів до франшизи!`, 'success');
      await loadRelationsTab();
      if (typeof onSaved === 'function') onSaved();
    } catch (err) {
      showToast(`Помилка: ${err.message}`, 'error');
    } finally {
      syncRelationsToFranchiseBtn.disabled = false;
    }
  });

  // Assign Franchise
  saveFranchiseBtn?.addEventListener('click', async () => {
    if (!selectedFranchiseId) {
      showToast('Будь ласка, оберіть франшизу зі списку', 'warning');
      return;
    }
    try {
      saveFranchiseBtn.disabled = true;
      await Api.adminSetFranchise(anime.id, selectedFranchiseId);
      showToast('Франшизу успішно прив\'язано!', 'success');
      selectedFranchiseId = null;
      if (franchiseSearchInput) franchiseSearchInput.value = '';
      await loadRelationsTab();
      if (typeof onSaved === 'function') onSaved();
    } catch (err) {
      showToast(`Помилка: ${err.message}`, 'error');
      saveFranchiseBtn.disabled = false;
    }
  });

  // Inline Create Franchise
  openNewFranchiseInlineBtn?.addEventListener('click', () => {
    if (!newFranchiseInlineBox) return;
    newFranchiseInlineBox.style.display = 'flex';
    if (newFranchiseNameInput) {
      newFranchiseNameInput.value = anime.title || '';
      newFranchiseNameInput.focus();
    }
    if (newFranchiseRelationsCountEl) {
      newFranchiseRelationsCountEl.textContent = currentRelations.length;
    }
  });

  cancelNewFranchiseBtn?.addEventListener('click', () => {
    if (newFranchiseInlineBox) newFranchiseInlineBox.style.display = 'none';
  });

  createNewFranchiseSubmitBtn?.addEventListener('click', async () => {
    const name = newFranchiseNameInput ? newFranchiseNameInput.value.trim() : '';
    if (!name) {
      showToast('Введіть назву франшизи', 'warning');
      return;
    }
    const shouldSyncRelations = newFranchiseIncludeRelationsCb?.checked && currentRelations.length > 0;
    try {
      createNewFranchiseSubmitBtn.disabled = true;
      const res = await Api.adminCreateFranchise({ name });
      const fId = res.franchise.id;
      if (shouldSyncRelations) {
        await Api.adminSyncAnimeRelationsToFranchise(anime.id, fId);
        showToast(`Створено франшизу "${name}" та прив'язано всі зв'язки!`, 'success');
      } else {
        await Api.adminSetFranchise(anime.id, fId);
        showToast(`Створено і прив'язано франшизу "${name}"!`, 'success');
      }
      if (newFranchiseInlineBox) newFranchiseInlineBox.style.display = 'none';
      await loadRelationsTab();
      if (typeof onSaved === 'function') onSaved();
    } catch (err) {
      showToast(`Помилка: ${err.message}`, 'error');
    } finally {
      createNewFranchiseSubmitBtn.disabled = false;
    }
  });

  // Search anime to add direct relation
  let searchDebounceTimeout = null;
  relationSearchInput?.addEventListener('input', () => {
    clearTimeout(searchDebounceTimeout);
    const q = relationSearchInput.value.trim();
    if (q.length < 2) {
      if (relationSearchResults) relationSearchResults.style.display = 'none';
      selectedRelationAnime = null;
      if (addRelationSubmitBtn) addRelationSubmitBtn.disabled = true;
      return;
    }
    searchDebounceTimeout = setTimeout(async () => {
      try {
        const resp = await Api.getAnimeList({ search: q, limit: 8 });
        const items = (resp?.items || []).filter(item => {
          return item.id !== anime.id && !currentRelations.some(cr => cr.id === item.id);
        });

        if (!items.length) {
          if (relationSearchResults) {
            relationSearchResults.innerHTML = '<div class="relation-search-empty">Нічого не знайдено</div>';
            relationSearchResults.style.display = 'block';
          }
          return;
        }

        if (relationSearchResults) {
          relationSearchResults.innerHTML = items.map(it => {
            const pUrl = it.poster ? (it.poster.startsWith('http') || it.poster.startsWith('/') ? it.poster : `/images/${it.poster}`) : (it.hikka_poster || '/images/default-poster.webp');
            return `
              <div class="relation-search-item" data-id="${it.id}">
                <img src="${escapeAttr(pUrl)}" alt="${escapeAttr(it.title)}" class="search-item-thumb">
                <div class="search-item-text">
                  <span class="search-item-title">${escapeHtml(it.title)}</span>
                  <span class="search-item-sub">${escapeHtml(it.format || '')} • ${escapeHtml(it.year || '')}</span>
                </div>
              </div>
            `;
          }).join('');
          relationSearchResults.style.display = 'block';

          relationSearchResults.querySelectorAll('.relation-search-item').forEach(el => {
            el.addEventListener('click', () => {
              const id = parseInt(el.dataset.id, 10);
              selectedRelationAnime = items.find(it => it.id === id);
              if (selectedRelationAnime) {
                relationSearchInput.value = selectedRelationAnime.title;
                relationSearchResults.style.display = 'none';
                if (addRelationSubmitBtn) addRelationSubmitBtn.disabled = false;
              }
            });
          });
        }
      } catch (err) {
        if (relationSearchResults) {
          relationSearchResults.innerHTML = `<div class="relation-search-empty">Помилка пошуку: ${escapeAttr(err.message)}</div>`;
          relationSearchResults.style.display = 'block';
        }
      }
    }, 250);
  });

  // Close search dropdown on click outside
  document.addEventListener('click', (e) => {
    if (!relationSearchInput?.contains(e.target) && !relationSearchResults?.contains(e.target)) {
      if (relationSearchResults) relationSearchResults.style.display = 'none';
    }
    if (!franchiseSearchInput?.contains(e.target) && !franchiseSearchResults?.contains(e.target)) {
      if (franchiseSearchResults) franchiseSearchResults.style.display = 'none';
    }
  }, signal ? { signal } : undefined);

  addRelationSubmitBtn?.addEventListener('click', async () => {
    if (!selectedRelationAnime) return;
    const relType = relationTypeSelect ? relationTypeSelect.value : 'related';
    try {
      addRelationSubmitBtn.disabled = true;
      await Api.adminAddRelation(anime.id, { related_title_id: selectedRelationAnime.id, relation_type: relType });
      showToast(`Зв'язок з "${selectedRelationAnime.title}" додано!`, 'success');
      if (relationSearchInput) relationSearchInput.value = '';
      selectedRelationAnime = null;
      await loadRelationsTab();
      if (typeof onSaved === 'function') onSaved();
    } catch (err) {
      showToast(`Помилка: ${err.message}`, 'error');
    } finally {
      addRelationSubmitBtn.disabled = false;
    }
  });

  // Hikka Relations Finder
  async function loadHikkaRelationsFinder() {
    if (!hikkaRelationsResults) return;
    try {
      findHikkaRelationsBtn.disabled = true;
      hikkaRelationsResults.style.display = 'block';
      hikkaRelationsResults.innerHTML = '<div class="ui-spinner spinner-center"></div><p class="form-footer-hint">Опитування Hikka API та пошук у базі...</p>';

      const data = await Api.adminGetHikkaRelations(anime.id);
      const items = data.items || [];
      const inDbItems = items.filter(it => it.is_in_db && !it.is_current);
      const unparsedItems = items.filter(it => !it.is_in_db && !it.is_current);

      if (!items.length) {
        hikkaRelationsResults.innerHTML = `
          <div class="hikka-results-empty">
            <i class="bi bi-info-circle"></i>
            <span>Для цього тайтлу на Hikka не знайдено пов'язаної франшизи.</span>
          </div>
        `;
        return;
      }

      const actionableDbItems = inDbItems.filter(it => !it.is_already_related || it.needs_type_update);
      const hasNewLinks = actionableDbItems.some(it => !it.is_already_related);

      hikkaRelationsResults.innerHTML = `
        <div class="hikka-results-box">
          <div class="hikka-results-header">
            <span>Знайдено на Hikka: <strong class="mono-num">${data.total_hikka_items}</strong> тайтлів • У нашій базі: <strong class="mono-num">${data.total_in_db}</strong>${unparsedItems.length > 0 ? ` • Ще не в базі: <strong class="mono-num">${unparsedItems.length}</strong>` : ''}</span>
          </div>

          ${inDbItems.length > 0 ? `
            <div class="hikka-matched-list">
              ${inDbItems.map(it => {
                const relType = it.relation_type || 'related';
                const relLabel = RELATION_TYPE_LABELS[relType] || "Пов'язане";
                const relBadgeClass = RELATION_BADGE_CLASSES[relType] || 'gray';
                const isLocked = it.is_already_related && !it.needs_type_update;
                const itemStateClass = it.needs_type_update
                  ? 'needs-update'
                  : (it.is_already_related ? 'already-linked' : '');
                const statusBadgeHtml = it.needs_type_update
                  ? '<span class="hikka-match-badge badge-upgrade"><i class="bi bi-arrow-repeat"></i> Оновити тип</span>'
                  : (it.is_already_related
                    ? '<span class="hikka-match-badge badge-linked"><i class="bi bi-check2"></i> Вже пов\'язано</span>'
                    : '<span class="hikka-match-badge badge-new"><i class="bi bi-plus"></i> Новий зв\'язок</span>');

                return `
                  <label class="hikka-match-item ${itemStateClass}">
                    <input type="checkbox" class="hikka-match-cb" value="${it.db_id}" ${isLocked ? 'disabled checked' : 'checked'}>
                    <img src="${escapeAttr(it.poster || '/images/default-poster.webp')}" class="hikka-match-thumb" loading="lazy">
                    <div class="hikka-match-info">
                      <span class="hikka-match-title">${escapeHtml(it.title)}</span>
                      <span class="hikka-match-sub">${escapeHtml(it.format || '')} • ${escapeHtml(it.year || '')}</span>
                    </div>
                    <div class="hikka-match-badges">
                      <span class="badge ${relBadgeClass}">${escapeHtml(relLabel)}</span>
                      ${statusBadgeHtml}
                    </div>
                  </label>
                `;
              }).join('')}
            </div>

            ${actionableDbItems.length > 0 ? `
              <div class="hikka-apply-bar">
                <div class="hikka-franchise-option">
                  <label class="checkbox-label">
                    <input type="checkbox" id="hikkaAttachFranchiseCb" ${currentFranchise ? 'checked' : ''}>
                    <span>Прив'язати також до франшизи ${currentFranchise ? `("<strong>${escapeHtml(currentFranchise.name)}</strong>")` : '(або створити франшизу)'}</span>
                  </label>
                </div>
                <button type="button" class="ui-btn primary" id="applyHikkaMatchedBtn">
                  <i class="bi bi-magic"></i>
                  <span>${hasNewLinks ? 'Застосувати обрані зв\'язки' : 'Оновити типи зв\'язків'}</span>
                </button>
              </div>
            ` : `
              <p class="hikka-all-linked-note"><i class="bi bi-check-circle"></i> Усі знайдені в нашій базі тайтли вже успішно зв'язані!</p>
            `}
          ` : `
            <p class="empty-text">${unparsedItems.length > 0
              ? 'Інших тайтлів з цієї франшизи ще немає в нашій базі — ви можете швидко запарсити їх нижче.'
              : 'Жодного іншого тайтлу з цієї франшизи наразі немає в нашій базі.'}</p>
          `}

          ${renderUnparsedHikkaSectionHtml(unparsedItems)}
        </div>
      `;

      const applyBtn = hikkaRelationsResults.querySelector('#applyHikkaMatchedBtn');
      if (applyBtn) {
        applyBtn.addEventListener('click', async () => {
          const checkedCbs = hikkaRelationsResults.querySelectorAll('.hikka-match-cb:checked:not(:disabled)');
          const idsToLink = Array.from(checkedCbs).map(cb => parseInt(cb.value, 10));
          if (!idsToLink.length) {
            showToast('Оберіть хоча б один тайтл для застосування', 'warning');
            return;
          }

          const relationsMap = {};
          idsToLink.forEach(id => {
            const match = inDbItems.find(it => it.db_id === id);
            if (match?.relation_type) {
              relationsMap[id] = match.relation_type;
            }
          });

          const attachFranchise = hikkaRelationsResults.querySelector('#hikkaAttachFranchiseCb')?.checked;
          let franchiseIdToUse = currentFranchise ? currentFranchise.id : null;

          if (attachFranchise && !franchiseIdToUse) {
            const matchedWithFranchise = inDbItems.find(it => it.franchise_id);
            if (matchedWithFranchise) {
              franchiseIdToUse = matchedWithFranchise.franchise_id;
            } else {
              try {
                const fRes = await Api.adminCreateFranchise({ name: anime.title });
                franchiseIdToUse = fRes.franchise.id;
              } catch (fErr) {
                console.error('Failed to create franchise:', fErr);
              }
            }
          }

          try {
            applyBtn.disabled = true;
            await Api.adminApplyHikkaRelations(anime.id, {
              matched_title_ids: idsToLink,
              relation_type: 'related',
              relations_map: relationsMap,
              franchise_id: attachFranchise ? franchiseIdToUse : null,
            });
            showToast(`Успішно застосовано зв'язки для ${idsToLink.length} тайтлів!`, 'success');
            await loadRelationsTab();
            if (typeof onSaved === 'function') onSaved();
            await loadHikkaRelationsFinder();
          } catch (err) {
            showToast(`Помилка: ${err.message}`, 'error');
          } finally {
            applyBtn.disabled = false;
          }
        });
      }

      bindUnparsedHikkaActions(hikkaRelationsResults, {
        parentAnimeId: anime.id,
        onParsed: async () => {
          await loadRelationsTab();
          if (typeof onSaved === 'function') onSaved();
          await loadHikkaRelationsFinder();
        },
      });

    } catch (err) {
      hikkaRelationsResults.innerHTML = `
        <div class="hikka-results-empty is-error">
          <i class="bi bi-exclamation-triangle"></i>
          <span>Помилка отримання зв'язків з Hikka: ${escapeHtml(err.message)}</span>
        </div>
      `;
    } finally {
      findHikkaRelationsBtn.disabled = false;
    }
  }

  findHikkaRelationsBtn?.addEventListener('click', loadHikkaRelationsFinder);

  return {
    loadRelationsTab,
  };
}
