/**
 * Unparsed Hikka Relations Component
 * Renders missing franchise items from Hikka and binds single / batch quick-parse actions.
 */

import { Api } from '../api.js';
import { escapeHtml } from '../helpers/html.js';
import { escapeAttr } from '../helpers/formUtils.js';
import { showToast } from '../helpers/toast.js';
import { RELATION_TYPE_LABELS, RELATION_BADGE_CLASSES } from '../views/detailsUtils.js';

/**
 * Renders the HTML block for Hikka titles not yet present in the local catalog.
 *
 * @param {Array<object>} unparsedItems
 * @param {object} [options]
 * @param {string} [options.title]
 * @param {boolean} [options.showParseAll=true]
 * @returns {string}
 */
export function renderUnparsedHikkaSectionHtml(unparsedItems, options = {}) {
  if (!Array.isArray(unparsedItems) || unparsedItems.length === 0) {
    return '';
  }

  const {
    title = 'Ще не додані до каталогу (Hikka)',
    showParseAll = true,
  } = options;

  const hasMultipleParseable = showParseAll && unparsedItems.filter(item => Boolean(item.slug)).length > 1;

  return `
    <div class="relations-group-wrap">
      <div class="relations-group-header">
        <div class="relations-group-title">
          <i class="bi bi-cloud-arrow-down"></i>
          <span>${escapeHtml(title)}</span>
        </div>
        <div class="relations-group-header-actions">
          ${hasMultipleParseable ? `
            <button type="button" class="ui-btn primary small quick-parse-all-btn" title="Послідовно запарсити всі відсутні тайтли та зв'язати їх">
              <i class="bi bi-cloud-arrow-down-fill"></i>
              <span>Запарсити всі (<span class="mono-num">${unparsedItems.length}</span>)</span>
            </button>
          ` : ''}
          <span class="relations-group-count mono-num">${unparsedItems.length}</span>
        </div>
      </div>
      <div class="relations-items-stack">
        ${unparsedItems.map(item => {
          const rawP = item.poster || '';
          const pUrl = rawP
            ? (rawP.startsWith('http') || rawP.startsWith('/') ? rawP : `/images/${rawP}`)
            : '/images/no-poster.svg';
          const hikkaUrl = item.hikka_url || (item.slug ? `https://hikka.io/anime/${item.slug}` : '');
          const relType = item.relation_type || 'related';
          const relLabel = RELATION_TYPE_LABELS[relType] || "Пов'язане";
          const relBadgeClass = RELATION_BADGE_CLASSES[relType] || 'gray';
          const canQuickParse = Boolean(item.slug);

          return `
            <div class="relation-item-row is-unparsed" data-slug="${escapeAttr(item.slug || '')}">
              <img src="${escapeAttr(pUrl)}" alt="${escapeAttr(item.title || '')}" class="relation-item-thumb" loading="lazy" onerror="this.onerror=null;this.src='/images/no-poster.svg';">
              <div class="relation-item-info">
                <span class="relation-item-title truncate" title="${escapeAttr(item.title || '')}">${escapeHtml(item.title || '')}</span>
                ${item.romaji && item.romaji !== item.title ? `<span class="relation-item-romaji truncate" title="${escapeAttr(item.romaji)}">${escapeHtml(item.romaji)}</span>` : ''}
                <div class="relation-item-meta">
                  ${item.format ? `<span>${escapeHtml(item.format)}</span>` : ''}
                  ${item.year ? `<span class="mono-num">${escapeHtml(item.year)}</span>` : ''}
                  ${item.episodes ? `<span class="mono-num">${escapeHtml(item.episodes)} сер.</span>` : ''}
                  <span class="badge yellow">Ще не в базі</span>
                  <span class="badge ${relBadgeClass}">${escapeHtml(relLabel)}</span>
                </div>
              </div>
              <div class="relation-item-actions">
                <button type="button" class="ui-btn primary small quick-parse-rel-btn" data-slug="${escapeAttr(item.slug || '')}" data-relation-type="${escapeAttr(relType)}" title="Швидко запарсити та додати до каталогу" ${canQuickParse ? '' : 'disabled'}>
                  <i class="bi bi-cloud-arrow-down-fill"></i>
                  <span>Швидкий парс</span>
                </button>
                ${hikkaUrl ? `
                  <a href="${escapeAttr(hikkaUrl)}" class="ui-btn small" target="_blank" rel="noopener noreferrer" title="Відкрити на Hikka.io">
                    <i class="bi bi-box-arrow-up-right"></i>
                  </a>
                ` : ''}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

/**
 * Binds click handlers for single and batch quick-parse buttons inside container.
 *
 * @param {HTMLElement} container
 * @param {object} options
 * @param {number} options.parentAnimeId
 * @param {Function} [options.onParsed]
 */
export function bindUnparsedHikkaActions(container, { parentAnimeId, onParsed } = {}) {
  if (!container || !parentAnimeId) return;

  const parseAllBtn = container.querySelector('.quick-parse-all-btn');
  const singleBtns = Array.from(container.querySelectorAll('.quick-parse-rel-btn'));

  singleBtns.forEach(btn => {
    btn.addEventListener('click', async () => {
      const slug = btn.dataset.slug;
      if (!slug) return;

      const originalHtml = btn.innerHTML;
      btn.disabled = true;
      if (parseAllBtn) parseAllBtn.disabled = true;
      btn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> <span>Парсинг...</span>';

      try {
        const quickRes = await Api.adminQuickParseHikka({
          slug,
          parent_anime_id: parentAnimeId,
          relation_type: btn.dataset.relationType || 'related',
        });

        if (quickRes?.anime) {
          showToast(
            `Тайтл «${quickRes.anime.title}» успішно запаршено та додано!`,
            'success',
            { url: `#/anime/${quickRes.anime.id}`, text: 'Відкрити' }
          );
          if (typeof onParsed === 'function') {
            await onParsed(quickRes.anime);
          }
        }
      } catch (err) {
        showToast(`Помилка швидкого парсу: ${err.message}`, 'error');
        btn.disabled = false;
        btn.innerHTML = originalHtml;
        if (parseAllBtn) parseAllBtn.disabled = false;
      }
    });
  });

  if (parseAllBtn) {
    parseAllBtn.addEventListener('click', async () => {
      const targetBtns = singleBtns.filter(btn => Boolean(btn.dataset.slug));
      if (!targetBtns.length) return;

      const originalParseAllHtml = parseAllBtn.innerHTML;
      const originalSingleHtmls = new Map(targetBtns.map(btn => [btn, btn.innerHTML]));
      parseAllBtn.disabled = true;
      singleBtns.forEach(btn => { btn.disabled = true; });

      let successCount = 0;
      let failCount = 0;
      let lastAnime = null;

      for (let i = 0; i < targetBtns.length; i++) {
        const btn = targetBtns[i];
        const slug = btn.dataset.slug;
        parseAllBtn.innerHTML = `<i class="bi bi-arrow-repeat spin"></i> <span>Парсинг <span class="mono-num">${i + 1}/${targetBtns.length}</span>...</span>`;
        btn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> <span>Парсинг...</span>';

        try {
          const quickRes = await Api.adminQuickParseHikka({
            slug,
            parent_anime_id: parentAnimeId,
            relation_type: btn.dataset.relationType || 'related',
          });
          if (quickRes?.anime) {
            successCount++;
            lastAnime = quickRes.anime;
            btn.innerHTML = '<i class="bi bi-check2"></i> <span>Додано</span>';
          } else {
            failCount++;
            btn.innerHTML = originalSingleHtmls.get(btn) || btn.innerHTML;
          }
        } catch (_) {
          failCount++;
          btn.innerHTML = originalSingleHtmls.get(btn) || btn.innerHTML;
        }

        if (i < targetBtns.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 250));
        }
      }

      if (successCount > 0 && failCount === 0) {
        showToast(`Успішно запаршено та зв'язано ${successCount} тайтл(ів)!`, 'success');
      } else if (successCount > 0) {
        showToast(`Запаршено ${successCount} тайтл(ів), помилок: ${failCount}.`, 'warning');
      } else {
        showToast('Не вдалося запарсити жодного тайтлу з Hikka.', 'error');
      }

      if (successCount > 0 && typeof onParsed === 'function') {
        await onParsed(lastAnime);
      } else {
        parseAllBtn.disabled = false;
        parseAllBtn.innerHTML = originalParseAllHtml;
        targetBtns.forEach(btn => {
          btn.disabled = false;
          btn.innerHTML = originalSingleHtmls.get(btn) || btn.innerHTML;
        });
      }
    });
  }
}
