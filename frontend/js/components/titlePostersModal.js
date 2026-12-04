/**
 * Title Posters Gallery Modal Component
 * Displays localized poster gallery for a given anime title with full-size preview,
 * thumbnail carousel, keyboard navigation, and admin upload/edit integrations.
 */

import { escapeHtml } from '../helpers/html.js';
import { normalizeImagePath } from './cards/cardUtils.js';
import { withBase } from '../helpers/basePath.js';

const NO_POSTER_URL = withBase('images/no-poster.svg');
import { getModalContainer, openPosterEditModal } from './posterModals.js';
import { openPosterUploadModal } from './posterUploadModal.js';

export function openTitlePostersModal(titleData, { isAdmin = false, availableCategories = [], cachedFoldersTree = {}, onRefresh = null, showAlert = null } = {}) {
  const container = getModalContainer();
  container.innerHTML = '';

  const modal = document.createElement('dialog');
  modal.className = 'poster-preview-dialog title-posters-modal';
  modal.id = 'titlePostersModal';

  const posters = Array.isArray(titleData.posters) ? titleData.posters : [];
  const hasPosters = posters.length > 0;
  let activeIndex = 0;
  let viewingOriginal = !hasPosters;

  const origSrc = normalizeImagePath(titleData.hikka_poster) || normalizeImagePath(titleData.cover) || NO_POSTER_URL;

  function getActiveSrc() {
    if (viewingOriginal || !hasPosters) {
      return origSrc;
    }
    const p = posters[activeIndex];
    return normalizeImagePath(p.file_path) || NO_POSTER_URL;
  }

  function renderContent() {
    const curPoster = hasPosters ? posters[activeIndex] : null;
    const cleanAuthor = curPoster?.author && !curPoster.author.match(/\.(webp|png|jpg|jpeg|avif)$/i) ? curPoster.author : null;
    const cleanTeam = curPoster?.team && !curPoster.team.match(/\.(webp|png|jpg|jpeg|avif)$/i) ? curPoster.team : null;
    const categorySub = curPoster ? [curPoster.category, curPoster.subcategory].filter(Boolean).join(' / ') : null;

    modal.innerHTML = `
      <div class="poster-preview-content title-modal-content">
        <div class="poster-preview-header">
          <div class="poster-preview-title-box">
            <div class="title-modal-header-main">
              <a href="#/anime/${titleData.id}" class="poster-preview-filename title-modal-anime-link" title="${escapeHtml(titleData.title)}">
                ${escapeHtml(titleData.title)}
              </a>
              ${titleData.romaji ? `<div class="title-modal-romaji">${escapeHtml(titleData.romaji)}</div>` : ''}
            </div>

            <div class="title-modal-meta-row">
              ${titleData.format ? `<span class="preview-meta-badge format">${escapeHtml(titleData.format)}</span>` : ''}
              ${titleData.year ? `<span class="preview-meta-badge year mono-num">${escapeHtml(titleData.year)}</span>` : ''}
              ${hasPosters 
                ? `<span class="preview-meta-badge posters-count"><i class="bi bi-images"></i> <span class="mono-num">${posters.length}</span> ${posters.length === 1 ? 'постер' : (posters.length < 5 ? 'постери' : 'постерів')}</span>`
                : `<span class="preview-meta-badge warning"><i class="bi bi-exclamation-circle"></i> Без постерів</span>`
              }
              ${titleData.hikka_url ? `
                <a href="${escapeHtml(titleData.hikka_url)}" target="_blank" rel="noopener noreferrer" class="preview-meta-badge hikka-link" title="Відкрити на Hikka">
                  <i class="bi bi-box-arrow-up-right"></i> Hikka
                </a>
              ` : ''}
            </div>
          </div>

          <button type="button" class="poster-preview-close-btn preview-close-btn" id="closeTitleModalBtn" title="Закрити (Esc)">
            <i class="bi bi-x-lg"></i>
          </button>
        </div>

        <div class="title-modal-body">
          <div class="title-modal-image-col">
            <div class="title-modal-preview-stage ${hasPosters && posters.length > 1 ? 'has-thumbnails' : ''}">
              <img id="titleModalMainImg" 
                   src="${escapeHtml(getActiveSrc())}" 
                   class="poster-preview-img title-modal-img" 
                   alt="${escapeHtml(titleData.title)}"
                   onerror="if(!this.src.startsWith('data:')){this.onerror=null;this.src='${escapeHtml(NO_POSTER_URL)}';}">
              
              <div class="title-modal-image-overlay">
                ${hasPosters ? `
                  <div class="segmented-control title-view-toggle" role="group" aria-label="Перемикач постера">
                    <button type="button" class="segmented-btn ${!viewingOriginal ? 'active' : ''}" id="toggleViewLocalizedBtn" title="Локалізований постер">
                      <i class="bi bi-translate"></i>
                    </button>
                    <button type="button" class="segmented-btn ${viewingOriginal ? 'active' : ''}" id="toggleViewOriginalBtn" title="Оригінальний постер з Hikka/MAL">
                      <i class="bi bi-globe"></i>
                    </button>
                  </div>
                ` : `
                  <span class="title-overlay-original-badge"><i class="bi bi-globe"></i> Оригінальний постер</span>
                `}

                <a href="${escapeHtml(getActiveSrc())}" target="_blank" rel="noopener noreferrer" class="preview-action-icon-btn title-open-full-btn" title="Відкрити оригінал файлу">
                  <i class="bi bi-box-arrow-up-right"></i>
                </a>
              </div>

              ${hasPosters && posters.length > 1 && !viewingOriginal ? `
                <button type="button" class="title-stage-nav-btn prev" id="titleStagePrevBtn" title="Попередній постер (←)">
                  <i class="bi bi-chevron-left"></i>
                </button>
                <button type="button" class="title-stage-nav-btn next" id="titleStageNextBtn" title="Наступний постер (→)">
                  <i class="bi bi-chevron-right"></i>
                </button>
              ` : ''}
            </div>

            ${hasPosters && posters.length > 1 ? `
              <div class="title-modal-thumbnails-strip">
                ${posters.map((p, idx) => {
                  const thumbSrc = normalizeImagePath(p.file_path) || NO_POSTER_URL;
                  return `
                    <div class="title-thumbnail-item ${idx === activeIndex && !viewingOriginal ? 'active' : ''}" data-index="${idx}" title="${escapeHtml(p.author || p.team || p.filename)}">
                      <img src="${escapeHtml(thumbSrc)}" alt="" onerror="this.onerror=null;this.src='${escapeHtml(NO_POSTER_URL)}'">
                      ${p.is_main ? '<span class="title-thumb-star" title="Головний"><i class="bi bi-star-fill"></i></span>' : ''}
                    </div>
                  `;
                }).join('')}
              </div>
            ` : ''}
          </div>

          <div class="title-modal-info-col">
            ${hasPosters && curPoster ? `
              <div class="title-poster-details-card">
                <div class="title-details-card-header">
                  <h4 class="title-details-heading">Поточний постер ${posters.length > 1 ? `<span class="mono-num">(${activeIndex + 1}/${posters.length})</span>` : ''}</h4>
                  ${curPoster.is_main ? `<span class="admin-badge success"><i class="bi bi-star-fill"></i> Головний</span>` : ''}
                </div>

                <div class="title-details-list">
                  ${categorySub ? `
                    <div class="title-detail-row">
                      <span class="detail-label">Категорія:</span>
                      <span class="detail-val">${escapeHtml(categorySub)}</span>
                    </div>
                  ` : ''}
                  ${cleanTeam ? `
                    <div class="title-detail-row">
                      <span class="detail-label">Команда:</span>
                      <span class="detail-val"><i class="bi bi-people-fill"></i> ${escapeHtml(cleanTeam)}</span>
                    </div>
                  ` : ''}
                  ${cleanAuthor ? `
                    <div class="title-detail-row">
                      <span class="detail-label">Автор:</span>
                      <span class="detail-val"><i class="bi bi-brush-fill"></i> ${escapeHtml(cleanAuthor)}</span>
                    </div>
                  ` : ''}
                  ${isAdmin ? `
                    <div class="title-detail-row admin-only">
                      <span class="detail-label">Файл:</span>
                      <span class="detail-val mono-num font-small" title="${escapeHtml(curPoster.filename)}">${escapeHtml(curPoster.filename)}</span>
                    </div>
                  ` : ''}
                </div>

                ${isAdmin ? `
                  <div class="title-poster-admin-actions">
                    <button type="button" class="ui-btn small" id="titleEditPosterBtn" title="Редагувати цей постер">
                      <i class="bi bi-pencil-fill"></i>
                    </button>
                    <button type="button" class="ui-btn small primary" id="titleUploadAnotherBtn" title="Додати ще один постер до цього тайтлу">
                      <i class="bi bi-plus-lg"></i>
                      <span>Додати постер</span>
                    </button>
                  </div>
                ` : ''}
              </div>
            ` : `
              <div class="title-poster-empty-card">
                <div class="title-empty-icon-wrap">
                  <i class="bi bi-image"></i>
                </div>
                <h4 class="title-empty-heading">Локалізованих постерів немає</h4>
                <p class="title-empty-text">Цей тайтл ще не має українського локалізованого постера в колекції.</p>

                ${isAdmin ? `
                  <button type="button" class="ui-btn primary title-empty-upload-btn" id="titleEmptyUploadBtn">
                    <i class="bi bi-cloud-arrow-up-fill"></i>
                    <span>Завантажити постер</span>
                  </button>
                ` : `
                  <div class="title-empty-hint">
                    <i class="bi bi-info-circle"></i>
                    <span>Постероделы та команди можуть створити постер для цього тайтлу.</span>
                  </div>
                `}
              </div>
            `}

            <div class="title-modal-actions-footer">
              <a href="#/anime/${titleData.id}" class="ui-btn" id="titleGoToAnimeBtn">
                <i class="bi bi-arrow-right-circle"></i>
                <span>Перейти до тайтлу</span>
              </a>
              <button type="button" class="ui-btn" id="titleModalCloseBottomBtn">
                <span>Закрити</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

    bindEvents();
  }

  function stepPoster(direction) {
    if (!hasPosters || posters.length <= 1) return;
    if (viewingOriginal) {
      viewingOriginal = false;
    } else {
      activeIndex = (activeIndex + direction + posters.length) % posters.length;
    }
    renderContent();
    requestAnimationFrame(scrollActiveThumbIntoView);
  }

  function scrollActiveThumbIntoView() {
    const activeThumb = modal.querySelector(`.title-thumbnail-item[data-index="${activeIndex}"]`);
    if (activeThumb) {
      activeThumb.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }
  }

  const closeModal = () => {
    document.removeEventListener('keydown', handleKeyDown);
    modal.close();
    modal.remove();
  };

  const handleKeyDown = (e) => {
    if (!modal.open) return;
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable) return;

    if (hasPosters && posters.length > 1) {
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepPoster(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepPoster(-1);
      }
    }
  };

  function bindEvents() {
    modal.querySelector('#closeTitleModalBtn')?.addEventListener('click', closeModal);
    modal.querySelector('#titleModalCloseBottomBtn')?.addEventListener('click', closeModal);
    modal.addEventListener('cancel', closeModal);
    modal.addEventListener('close', closeModal);

    modal.querySelector('#titleStagePrevBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      stepPoster(-1);
    });

    modal.querySelector('#titleStageNextBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      stepPoster(1);
    });

    modal.querySelector('#toggleViewLocalizedBtn')?.addEventListener('click', () => {
      viewingOriginal = false;
      renderContent();
      requestAnimationFrame(scrollActiveThumbIntoView);
    });

    modal.querySelector('#toggleViewOriginalBtn')?.addEventListener('click', () => {
      viewingOriginal = true;
      renderContent();
    });

    modal.querySelectorAll('.title-thumbnail-item').forEach(thumb => {
      thumb.addEventListener('click', () => {
        const idx = parseInt(thumb.dataset.index, 10);
        if (!isNaN(idx) && idx !== activeIndex) {
          activeIndex = idx;
          viewingOriginal = false;
          renderContent();
          requestAnimationFrame(scrollActiveThumbIntoView);
        }
      });
    });

    if (isAdmin) {
      modal.querySelector('#titleEmptyUploadBtn')?.addEventListener('click', () => {
        closeModal();
        openPosterUploadModal({
          availableCategories,
          cachedFoldersTree,
          initialAnime: { id: titleData.id, title: titleData.title },
          autoFillTitleFilename: true,
          onSaved: () => {
            if (showAlert) showAlert(`Постер успішно завантажено до "${titleData.title}"!`, 'success');
            if (onRefresh) onRefresh();
          },
          showAlert,
        });
      });

      modal.querySelector('#titleUploadAnotherBtn')?.addEventListener('click', () => {
        closeModal();
        openPosterUploadModal({
          availableCategories,
          cachedFoldersTree,
          initialAnime: { id: titleData.id, title: titleData.title },
          autoFillTitleFilename: true,
          onSaved: () => {
            if (showAlert) showAlert(`Постер успішно додано до "${titleData.title}"!`, 'success');
            if (onRefresh) onRefresh();
          },
          showAlert,
        });
      });

      modal.querySelector('#titleEditPosterBtn')?.addEventListener('click', () => {
        const curPoster = hasPosters ? posters[activeIndex] : null;
        if (curPoster) {
          closeModal();
          openPosterEditModal(curPoster, {
            availableCategories,
            cachedFoldersTree,
            onSaved: () => {
              if (showAlert) showAlert(`Постер #${curPoster.id} оновлено!`, 'success');
              if (onRefresh) onRefresh();
            },
            onDeleted: () => {
              if (showAlert) showAlert(`Постер видалено!`, 'success');
              if (onRefresh) onRefresh();
            },
            showAlert,
          });
        }
      });
    }

    modal.querySelector('#titleGoToAnimeBtn')?.addEventListener('click', closeModal);
  }

  container.appendChild(modal);
  renderContent();
  modal.showModal();
  document.addEventListener('keydown', handleKeyDown);
}
