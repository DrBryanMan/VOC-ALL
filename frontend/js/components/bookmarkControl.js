/**
 * Reusable Bookmark Button + Status Selector for Detail Views
 */

import {
  BOOKMARK_STATUSES,
  getBookmark,
  toggleBookmark,
  updateBookmarkStatus,
} from '../helpers/bookmarksStore.js';
import { escapeHtml } from '../helpers/html.js';
import { showToast } from '../helpers/toast.js';

/**
 * Renders and binds a bookmark button (plus status selector for anime/release) inside containerEl.
 * @param {HTMLElement|null} containerEl
 * @param {{ type: 'anime'|'release'|'team'|'person', id: number, title: string, subtitle?: string, poster?: string }} entry
 * @param {string} buttonClass
 * @param {{ prepend?: boolean, statusContainer?: HTMLElement|null }} [options]
 */
export function mountDetailBookmarkControl(containerEl, entry, buttonClass = 'title-action-btn', options = {}) {
  if (!containerEl || !entry?.type || !entry?.id) return;

  const { prepend = false, statusContainer = null } = options;
  const supportsLists = entry.type === 'anime' || entry.type === 'release';
  const wrap = document.createElement('div');
  wrap.className = statusContainer ? 'bookmarks-detail-control is-inline' : 'bookmarks-detail-control';
  if (prepend) {
    containerEl.prepend(wrap);
  } else {
    containerEl.appendChild(wrap);
  }

  function render() {
    const existing = getBookmark(entry.type, entry.id);
    const saved = Boolean(existing);
    const selectMarkup = saved && supportsLists
      ? `
        <select class="bookmarks-detail-status-select js-detail-bookmark-status" aria-label="Статус у закладках">
          ${Object.values(BOOKMARK_STATUSES).map((st) => `
            <option value="${st.key}" ${existing.status === st.key ? 'selected' : ''}>${escapeHtml(st.label)}</option>
          `).join('')}
        </select>
      `
      : '';

    wrap.innerHTML = `
      <button type="button" class="${escapeHtml(buttonClass)} js-detail-bookmark-btn ${saved ? 'is-bookmarked' : ''}" aria-pressed="${saved}" title="${saved ? 'Видалити із закладок' : 'Додати в закладки'}">
        <i class="bi ${saved ? 'bi-bookmark-fill' : 'bi-bookmark'}" aria-hidden="true"></i>
        <span>${saved ? 'У закладках' : 'В закладки'}</span>
      </button>
      ${statusContainer ? '' : selectMarkup}
    `;

    if (statusContainer) {
      statusContainer.innerHTML = selectMarkup;
    }

    wrap.querySelector('.js-detail-bookmark-btn')?.addEventListener('click', () => {
      const { active } = toggleBookmark(entry);
      showToast(
        active ? 'Додано в закладки' : 'Видалено із закладок',
        active ? 'success' : 'info',
        { url: '#/bookmarks', text: 'Закладки' },
        2800
      );
      render();
    });

    const selectRoot = statusContainer || wrap;
    selectRoot.querySelector('.js-detail-bookmark-status')?.addEventListener('change', (e) => {
      updateBookmarkStatus(entry.type, entry.id, e.target.value);
      showToast('Статус у закладках оновлено', 'success', null, 2400);
    });
  }

  render();
}
