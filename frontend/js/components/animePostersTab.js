/**
 * Anime Posters Tab Component
 * Manages anime posters gallery inside the anime edit modal,
 * setting primary poster, detaching, and attaching existing posters.
 */

import { Api } from '../api.js';
import { escapeAttr } from '../helpers/formUtils.js';
import { showToast } from './animeForm.js';

export function setupAnimePostersTab({ modal, anime, onSaved }) {
  const postersCountBadge = modal.querySelector('#modalPostersCount');
  const postersListContainer = modal.querySelector('#modalPostersList');
  const openAttachPickerBtn = modal.querySelector('#openAttachPickerBtn');
  const modalAttachPicker = modal.querySelector('#modalAttachPicker');
  const closeAttachPickerBtn = modal.querySelector('#closeAttachPickerBtn');
  const attachPickerSearch = modal.querySelector('#attachPickerSearch');
  const attachPickerResults = modal.querySelector('#attachPickerResults');

  let currentAnimePosters = [];

  async function loadPosters() {
    if (!postersListContainer) return;
    try {
      postersListContainer.innerHTML = '<div class="ui-spinner spinner-center"></div>';
      currentAnimePosters = await Api.getAnimePosters(anime.id);
      if (postersCountBadge) {
        postersCountBadge.textContent = currentAnimePosters.length;
      }

      if (!currentAnimePosters.length) {
        postersListContainer.innerHTML = `
          <div class="grid-empty-state">
            <i class="bi bi-images modal-empty-icon"></i>
            <span>До цього тайтлу ще не прикріплено жодного локалізованого постера.</span>
          </div>
        `;
        return;
      }

      postersListContainer.innerHTML = currentAnimePosters.map(p => {
        const pUrl = p.file_path.startsWith('http') || p.file_path.startsWith('/') ? p.file_path : `/images/${p.file_path}`;
        return `
          <div class="modal-poster-card ${p.is_main ? 'is-main' : ''}">
            <div class="modal-poster-thumb-wrap">
              <img src="${escapeAttr(pUrl)}" alt="${escapeAttr(p.filename)}" loading="lazy" decoding="async" onload="this.classList.add('loaded')" onerror="this.classList.add('loaded')">
              ${p.is_main ? '<span class="modal-poster-badge">Основний</span>' : ''}
            </div>
            <div class="modal-poster-body">
              <div class="modal-poster-filename" title="${escapeAttr(p.filename)}">${escapeAttr(p.filename)}</div>
              <div class="modal-poster-meta">
                ${p.author ? `<span><i class="bi bi-brush"></i> ${escapeAttr(p.author)}</span>` : ''}
                ${p.team ? `<span><i class="bi bi-people"></i> ${escapeAttr(p.team)}</span>` : ''}
                ${p.category ? `<span><i class="bi bi-folder"></i> ${escapeAttr(p.category)}</span>` : ''}
              </div>
              <div class="modal-poster-actions">
                ${!p.is_main ? `
                  <button type="button" class="ui-btn small set-main-btn" data-id="${p.id}" title="Зробити основним постером">
                    <i class="bi bi-star"></i>
                    <span>Основний</span>
                  </button>
                ` : ''}
                <button type="button" class="ui-btn small danger detach-btn" data-id="${p.id}" title="Відкріпити постер від тайтлу">
                  <i class="bi bi-trash"></i>
                </button>
              </div>
            </div>
          </div>
        `;
      }).join('');

      postersListContainer.querySelectorAll('img').forEach(img => {
        if (img.complete) img.classList.add('loaded');
      });

      // Attach actions
      postersListContainer.querySelectorAll('.set-main-btn').forEach(b => {
        b.addEventListener('click', async () => {
          const posterId = parseInt(b.dataset.id, 10);
          try {
            await Api.setMainPoster(posterId, anime.id);
            showToast('Постер встановлено як основний!', 'success');
            await loadPosters();
            if (typeof onSaved === 'function') onSaved();
          } catch (err) {
            showToast(`Помилка: ${err.message}`, 'error');
          }
        });
      });

      postersListContainer.querySelectorAll('.detach-btn').forEach(b => {
        b.addEventListener('click', async () => {
          const posterId = parseInt(b.dataset.id, 10);
          try {
            await Api.detachPoster(posterId);
            showToast('Постер успішно відкріплено!', 'success');
            await loadPosters();
            if (typeof onSaved === 'function') onSaved();
          } catch (err) {
            showToast(`Помилка: ${err.message}`, 'error');
          }
        });
      });

    } catch (err) {
      postersListContainer.innerHTML = `<div style="grid-column: 1 / -1; color: var(--badge-red-text);">Помилка завантаження: ${escapeAttr(err.message)}</div>`;
    }
  }

  async function searchAttachPosters(term) {
    if (!attachPickerResults) return;
    attachPickerResults.innerHTML = '<div class="ui-spinner spinner-center" style="margin: 16px auto;"></div>';

    try {
      const res = await Api.getPostersList({ search: term, limit: 12 });
      if (!res.items.length) {
        attachPickerResults.innerHTML = '<p class="modal-picker-hint">Нічого не знайдено.</p>';
        return;
      }

      attachPickerResults.innerHTML = res.items.map(p => {
        const pUrl = p.file_path.startsWith('http') || p.file_path.startsWith('/') ? p.file_path : `/images/${p.file_path}`;
        const isAttached = currentAnimePosters.some(ap => ap.id === p.id);
        return `
          <div class="attach-result-card">
            <div class="attach-result-thumb-wrap">
              <img src="${escapeAttr(pUrl)}" alt="${escapeAttr(p.filename)}" class="attach-result-thumb" loading="lazy" decoding="async" onload="this.classList.add('loaded')" onerror="this.classList.add('loaded')">
            </div>
            <div class="attach-result-info">
              <span class="attach-result-title" title="${escapeAttr(p.filename)}">${escapeAttr(p.filename)}</span>
              ${isAttached ? `
                <button type="button" class="ui-btn small" disabled style="opacity: 0.6; font-size: 11px;">Прикріплено</button>
              ` : `
                <button type="button" class="ui-btn small primary attach-pick-btn" data-id="${p.id}" style="font-size: 11px;">
                  <i class="bi bi-plus"></i> Прикріпити
                </button>
              `}
            </div>
          </div>
        `;
      }).join('');

      attachPickerResults.querySelectorAll('img').forEach(img => {
        if (img.complete) img.classList.add('loaded');
      });

      attachPickerResults.querySelectorAll('.attach-pick-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
          const pId = parseInt(btn.dataset.id, 10);
          try {
            btn.disabled = true;
            await Api.attachPoster(pId, anime.id);
            showToast('Постер успішно прикріплено!', 'success');
            await loadPosters();
            searchAttachPosters(attachPickerSearch ? attachPickerSearch.value.trim() : '');
            if (typeof onSaved === 'function') onSaved();
          } catch (err) {
            showToast(`Помилка: ${err.message}`, 'error');
          }
        });
      });

    } catch (err) {
      attachPickerResults.innerHTML = `<p style="font-size: 12px; color: var(--badge-red-text);">Помилка: ${escapeAttr(err.message)}</p>`;
    }
  }

  // Initial count load
  Api.getAnimePosters(anime.id).then(res => {
    if (postersCountBadge) postersCountBadge.textContent = res.length;
  }).catch(() => {});

  // Attach Picker logic
  if (openAttachPickerBtn && modalAttachPicker) {
    openAttachPickerBtn.addEventListener('click', () => {
      const isHidden = modalAttachPicker.style.display === 'none';
      modalAttachPicker.style.display = isHidden ? 'flex' : 'none';
      if (isHidden && attachPickerSearch) {
        attachPickerSearch.focus();
        searchAttachPosters('');
      }
    });

    closeAttachPickerBtn?.addEventListener('click', () => {
      modalAttachPicker.style.display = 'none';
    });

    let searchTimer = null;
    attachPickerSearch?.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        searchAttachPosters(attachPickerSearch.value.trim());
      }, 300);
    });
  }

  return {
    loadPosters,
  };
}
