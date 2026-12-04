/**
 * Poster Modals: Edit, Upload, and Full Preview
 * Supports subcategories, custom folder creation, title attachment, and disk file sync.
 */

import { Api } from '../api.js';
import { openPosterActionsMenu } from './posterActionsMenu.js';

import { escapeHtml } from '../helpers/html.js';
import { normalizeImagePath } from './cards/cardUtils.js';
import { withBase } from '../helpers/basePath.js';

const NO_POSTER_URL = withBase('images/no-poster.svg');

/**
 * Очищує та підготовлює назву тайтлу для використання як ім'я файлу постера.
 * Видаляє заборонені символи (: * ? " < > | / \), замінює двокрапки/слеші на дефіси,
 * прибирає зайві пробіли/крапки та додає розширення файлу.
 */
export function sanitizePosterFilename(title, ext = '') {
  if (!title) return '';

  let name = String(title)
    // Заміна двокрапок, слешів, зворотних слешів та вертикальних рисок на ' - '
    .replace(/\s*[:|/\\]+\s*/g, ' - ')
    // Видалення заборонених символів Windows/NTFS та керуючих символів
    .replace(/[*?"<>]/g, '')
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
    // Нормалізація повторюваних дефісів
    .replace(/\s*-\s*(-\s*)+/g, ' - ')
    // Нормалізація пробілів
    .replace(/\s+/g, ' ')
    // Видалення пробілів, крапок, дефісів на початку і в кінці
    .trim()
    .replace(/^[\s.\-_]+|[\s.\-_]+$/g, '');

  if (!name) return '';

  const imgExtRegex = /\.(webp|png|jpg|jpeg|avif)$/i;
  if (ext) {
    const cleanExt = ext.startsWith('.') ? ext.toLowerCase() : `.${ext.toLowerCase()}`;
    if (imgExtRegex.test(name)) {
      name = name.replace(imgExtRegex, cleanExt);
    } else {
      name = `${name}${cleanExt}`;
    }
  }

  return name;
}

let activeModal = null;

export function getModalContainer() {
  let container = document.getElementById('posterGlobalModalContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'posterGlobalModalContainer';
    document.body.appendChild(container);
  }
  return container;
}

export function openPosterPreviewModal(poster, { isAdmin = false, availableCategories = [], cachedFoldersTree = {}, onEdit = null, onDeleted = null, showAlert = null } = {}) {
  const container = getModalContainer();
  container.innerHTML = '';

  const modal = document.createElement('dialog');
  modal.className = 'poster-preview-dialog';
  modal.id = 'posterFullPreviewModal';

  const rawPath = poster.file_path || '';
  const fileSrc = normalizeImagePath(rawPath) || NO_POSTER_URL;
  const cleanAuthor = poster.author && poster.author !== poster.filename && !poster.author.match(/\.(webp|png|jpg|jpeg|avif)$/i) ? poster.author : null;
  const cleanTeam = poster.team && poster.team !== poster.filename && !poster.team.match(/\.(webp|png|jpg|jpeg|avif)$/i) ? poster.team : null;
  const categorySub = [poster.category, poster.subcategory].filter(Boolean).join(' / ');

  const titleText = poster.anime_title || (isAdmin ? poster.filename : 'Локалізований постер');

  modal.innerHTML = `
    <div class="poster-preview-content">
      <div class="poster-preview-header">
        <div class="poster-preview-title-box">
          <div class="poster-preview-filename" title="${escapeHtml(titleText)}">${escapeHtml(titleText)}</div>
          ${poster.anime_title && isAdmin ? `
            <div class="poster-preview-file-sub" title="Назва файлу">
              <i class="bi bi-file-earmark-image"></i> ${escapeHtml(poster.filename)}
            </div>
          ` : ''}
          ${!poster.anime_title && isAdmin ? `
            <div class="poster-preview-file-sub">
              <span class="admin-badge warning" style="font-size: 11px;">Не прив'язано до тайтлу</span>
            </div>
          ` : ''}
          <div class="poster-preview-meta">
            ${categorySub ? `
              <span class="preview-meta-badge category" title="Категорія">
                <i class="bi bi-folder2"></i> ${escapeHtml(categorySub)}
              </span>
            ` : ''}
            ${cleanTeam ? `
              <span class="preview-meta-badge team" title="Команда">
                <i class="bi bi-people-fill"></i> ${escapeHtml(cleanTeam)}
              </span>
            ` : ''}
            ${cleanAuthor ? `
              <span class="preview-meta-badge author" title="Автор">
                <i class="bi bi-brush-fill"></i> ${escapeHtml(cleanAuthor)}
              </span>
            ` : ''}
            ${poster.is_main ? `
              <span class="preview-meta-badge is-main" title="Головний постер">
                <i class="bi bi-star-fill"></i> Основний
              </span>
            ` : ''}
            ${poster.release_title ? `
              <span class="preview-meta-badge release" title="Прив'язаний реліз">
                <i class="bi bi-disc"></i> ${escapeHtml(poster.release_title)}
              </span>
            ` : ''}
            ${poster.is_release_main ? `
              <span class="preview-meta-badge is-release-main" title="Основний фолбек-постер для тайтлу">
                <i class="bi bi-star-half"></i> Фолбек для тайтлу
              </span>
            ` : ''}
          </div>
        </div>
        <div class="poster-preview-actions">
          ${poster.release_id ? `
            <a href="#/release/${poster.release_id}" class="ui-btn small" title="Перейти до релізу">
              <i class="bi bi-disc"></i>
              <span>До релізу</span>
            </a>
          ` : ''}
          ${poster.anime_id ? `
            <a href="#/anime/${poster.anime_id}" class="ui-btn small" title="Перейти до тайтлу">
              <i class="bi bi-film"></i>
              <span>До тайтлу</span>
            </a>
          ` : ''}
          ${isAdmin ? `
            <button type="button" class="ui-btn small" id="previewEditBtn" title="Редагувати постер">
              <i class="bi bi-pencil-fill"></i>
              <span>Редагувати</span>
            </button>
          ` : ''}
          <a href="${escapeHtml(fileSrc)}" target="_blank" rel="noopener noreferrer" class="preview-action-icon-btn title-open-full-btn" title="Відкрити оригінал у новій вкладці">
            <i class="bi bi-box-arrow-up-right"></i>
          </a>
          <button type="button" class="poster-preview-close-btn" id="closePosterPreviewBtn" title="Закрити (Esc)">
            <i class="bi bi-x-lg"></i>
          </button>
        </div>
      </div>
      <div class="poster-preview-body">
        <img src="${escapeHtml(fileSrc)}" class="poster-preview-img" alt="${escapeHtml(poster.filename)}" loading="lazy" decoding="async" onerror="this.onerror=null; this.src='${escapeHtml(NO_POSTER_URL)}'">
      </div>
    </div>
  `;

  container.appendChild(modal);
  modal.showModal();

  const closeBtn = modal.querySelector('#closePosterPreviewBtn');
  const closeModal = () => {
    modal.close();
    modal.remove();
  };

  closeBtn.addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });
  modal.addEventListener('cancel', closeModal);

  const editBtn = modal.querySelector('#previewEditBtn');
  if (editBtn) {
    editBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeModal();
      if (onEdit) {
        onEdit(poster);
      } else {
        openPosterEditModal(poster, {
          availableCategories,
          cachedFoldersTree,
          onSaved: (p) => {
            if (showAlert) showAlert(`Постер оновлено!`, 'success');
          },
          onDeleted: (p) => {
            if (onDeleted) onDeleted(p);
            else if (showAlert) showAlert(`Постер видалено!`, 'success');
          },
          showAlert,
        });
      }
    });
  }


  // Close modal when navigating to anime or release
  modal.querySelectorAll('a[href^="#/"]').forEach(link => {
    link.addEventListener('click', () => {
      closeModal();
    });
  });
}


// Re-exports of modal components
export { openPosterEditModal } from './posterEditModal.js';
export { openPosterUploadModal } from './posterUploadModal.js';
export { openTitlePostersModal } from './titlePostersModal.js';
