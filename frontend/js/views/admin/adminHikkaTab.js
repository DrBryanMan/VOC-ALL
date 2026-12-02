/**
 * Admin Module: Hikka.io Anime Parser Tab
 * Modern ECMAScript module.
 */

import { Api } from '../../api.js';
import { showToast } from '../../helpers/toast.js';
import { escapeHtml } from '../../helpers/html.js';
import { escapeAttr } from '../../helpers/formUtils.js';
import { autoLinkHikkaRelations } from '../../helpers/hikkaRelationsHelper.js';
import { renderUnparsedHikkaSectionHtml, bindUnparsedHikkaActions } from '../../components/hikkaUnparsedRelations.js';
import { RELATION_TYPE_LABELS, RELATION_BADGE_CLASSES } from '../detailsUtils.js';

export function renderHikkaTab(container, { showAlert, clearAlert, renderAnimeTab } = {}) {
  const notify = typeof showAlert === 'function' ? showAlert : showToast;
  const resetAlert = typeof clearAlert === 'function' ? clearAlert : () => {};

  container.innerHTML = `
    <div class="admin-section-header">
      <h2 class="admin-section-title">Hikka.io парсер аніме</h2>
      <p class="admin-section-desc">Введіть посилання на тайтл або slug з сайту hikka.io, щоб отримати готові метадані та автоматично створити аніме-тайтл</p>
    </div>

    <div class="hikka-input-bar">
      <input type="text" id="hikkaUrlInput" class="ui-input" placeholder="Наприклад: https://hikka.io/anime/sousou-no-frieren або sousou-no-frieren">
      <button type="button" id="parseHikkaBtn" class="ui-btn primary">
        <i class="bi bi-cloud-download"></i>
        <span>Запарсити</span>
      </button>
    </div>

    <div id="hikkaParsedResult"></div>
  `;

  const urlInput = document.getElementById('hikkaUrlInput');
  const parseBtn = document.getElementById('parseHikkaBtn');
  const resultBox = document.getElementById('hikkaParsedResult');
  let parseRunId = 0;

  function renderHikkaPreviewCardHtml(data, status = 'default', savedAnime = null) {
    const existing = data.existing || null;
    let cardClass = 'hikka-preview-card';
    let statusHtml = '';
    let matchHtml = '';
    let actionsHtml = '';
    let scoresHtml = '';

    if (data.score_mal || data.score_hikka) {
      const parts = [];
      if (data.score_mal) parts.push(`MAL: ★ <span class="mono-num">${data.score_mal}</span>`);
      if (data.score_hikka) parts.push(`Hikka: ★ <span class="mono-num">${data.score_hikka}</span>`);
      scoresHtml = ` • <span class="hikka-preview-scores">${parts.join(' | ')}</span>`;
    }

    if ((status === 'created' || status === 'updated') && savedAnime) {
      cardClass += ' success';
      const statusText = status === 'updated'
        ? 'Тайтл успішно оновлено в каталозі VOC-ALL!'
        : 'Тайтл успішно додано до каталогу VOC-ALL!';
      statusHtml = `
        <div class="hikka-card-status">
          <i class="bi bi-check-circle-fill"></i>
          <span>${statusText}</span>
        </div>
      `;
      matchHtml = `
        <div class="hikka-card-match">
          ID в базі: <code class="mono-num">#${savedAnime.id}</code>${savedAnime.year ? ` • Рік: <span class="mono-num">${escapeHtml(savedAnime.year)}</span>` : ''}${savedAnime.format ? ` • Формат: ${escapeHtml(savedAnime.format)}` : ''}
        </div>
      `;
      actionsHtml = `
        <div class="hikka-card-actions">
          <a href="#/anime/${savedAnime.id}" class="ui-btn small" target="_blank" rel="noopener noreferrer">
            <i class="bi bi-box-arrow-up-right"></i> Відкрити тайтл
          </a>
          <button type="button" id="hikkaParseAnotherBtn" class="ui-btn small">
            <i class="bi bi-plus-lg"></i> Запарсити інший тайтл
          </button>
        </div>
      `;
    } else if (existing) {
      cardClass += ' warning';
      statusHtml = `
        <div class="hikka-card-status">
          <i class="bi bi-exclamation-triangle-fill"></i>
          <span>Цей тайтл уже є в каталозі VOC-ALL!</span>
        </div>
      `;
      matchHtml = `
        <div class="hikka-card-match">
          Знайдено: <strong>«${escapeHtml(existing.title)}»</strong> (${escapeHtml(existing.match_reason || '')}).<br>
          ID в базі: <code class="mono-num">#${existing.id}</code>${existing.year ? ` • Рік: <span class="mono-num">${escapeHtml(existing.year)}</span>` : ''}${existing.format ? ` • Формат: ${escapeHtml(existing.format)}` : ''}
        </div>
      `;
      actionsHtml = `
        <div class="hikka-card-actions">
          <a href="#/anime/${existing.id}" class="ui-btn small" target="_blank" rel="noopener noreferrer">
            <i class="bi bi-box-arrow-up-right"></i> Відкрити тайтл
          </a>
          <button type="button" id="hikkaAlertUpdateBtn" class="ui-btn primary small" title="Оновити існуючий тайтл даними з цієї форми">
            <i class="bi bi-arrow-repeat"></i> Оновити існуючий (<span class="mono-num">#${existing.id}</span>)
          </button>
        </div>
      `;
    } else {
      statusHtml = `
        <div class="hikka-card-status info">
          <i class="bi bi-plus-circle"></i>
          <span>Новий тайтл (відсутній у каталозі)</span>
        </div>
      `;
    }

    return `
      <div class="${cardClass}" id="hikkaPreviewCard">
        <img src="${escapeAttr(data.poster || '/images/no-poster.svg')}" class="hikka-preview-poster" alt="Poster" onerror="this.onerror=null; this.src='/images/no-poster.svg'">
        <div class="hikka-preview-info">
          ${statusHtml}
          <h3 class="hikka-preview-title">${escapeHtml(data.title)}</h3>
          <div class="hikka-preview-meta">
            ${data.romaji ? `<span>${escapeHtml(data.romaji)}</span> • ` : ''}
            <span class="mono-num">${escapeHtml(data.year || '')}</span> • 
            <span>${escapeHtml(data.format || 'TV')}</span> • 
            <span>${escapeHtml(data.status || '')}</span>
            ${scoresHtml}
          </div>
          ${matchHtml}
          ${actionsHtml}
        </div>
      </div>
    `;
  }

  function renderRelationsStack(res, parentAnimeId, parsedSlug) {
    const headerDesc = document.getElementById('hikkaRelationsHeaderDesc');
    if (headerDesc) {
      const unparsedCount = res.unparsedItems ? res.unparsedItems.length : 0;
      headerDesc.innerHTML = `Знайдено на Hikka: <span class="mono-num">${res.totalHikkaItems}</span> • У базі VOC-ALL: <span class="mono-num">${res.totalInDb}</span> • Зв'язано: <span class="mono-num">${res.relations.length}</span>${unparsedCount > 0 ? ` • Ще не в базі: <span class="mono-num">${unparsedCount}</span>` : ''}`;
    }

    const resultStack = document.getElementById('hikkaRelationsResultStack');
    if (!resultStack) return;

    let franchiseHtml = '';
    if (res.franchise) {
      franchiseHtml = `
        <div class="franchise-current-info">
          <span class="franchise-status-label">Франшиза:</span>
          <span class="franchise-status-value active">${escapeHtml(res.franchise.name)}</span>
        </div>
      `;
    }

    const hasRelations = res.relations && res.relations.length > 0;
    const hasUnparsed = res.unparsedItems && res.unparsedItems.length > 0;

    if (!hasRelations && !hasUnparsed) {
      resultStack.innerHTML = `
        <div class="relations-empty-box">
          <i class="bi bi-diagram-3"></i>
          <span>Для цього тайтлу немає прямих зв'язків з іншими тайтлами.</span>
          <p class="relations-empty-hint">
            ${res.totalHikkaItems > 1
              ? `На Hikka знайдено <span class="mono-num">${res.totalHikkaItems}</span> тайтл(ів) у цій франшизі, але жоден з них наразі не доданий до вашої бази VOC-ALL.`
              : `На Hikka не знайдено пов'язаної франшизи для цього тайтлу.`}
          </p>
        </div>
      `;
      return;
    }

    let linkedSectionHtml = '';
    if (hasRelations) {
      linkedSectionHtml = `
        <div class="relations-group-wrap">
          ${hasUnparsed ? `
            <div class="relations-group-header">
              <div class="relations-group-title">
                <i class="bi bi-link-45deg"></i>
                <span>Пов'язані в базі VOC-ALL</span>
              </div>
              <span class="relations-group-count mono-num">${res.relations.length}</span>
            </div>
          ` : ''}
          <div class="relations-items-stack">
            ${res.relations.map(rel => {
              const rawP = rel.poster || rel.hikka_poster || rel.cover || '';
              const pUrl = rawP ? (rawP.startsWith('http') || rawP.startsWith('/') ? rawP : `/images/${rawP}`) : '/images/no-poster.svg';
              const relBadgeClass = RELATION_BADGE_CLASSES[rel.relation_type] || 'gray';
              return `
                <div class="relation-item-row" data-id="${rel.id}">
                  <img src="${escapeAttr(pUrl)}" alt="${escapeAttr(rel.title)}" class="relation-item-thumb" loading="lazy" onerror="this.onerror=null;this.src='/images/no-poster.svg';">
                  <div class="relation-item-info">
                    <span class="relation-item-title truncate" title="${escapeAttr(rel.title)}">${escapeHtml(rel.title)}</span>
                    <div class="relation-item-meta">
                      ${rel.format ? `<span>${escapeHtml(rel.format)}</span>` : ''}
                      ${rel.year ? `<span class="mono-num">${escapeHtml(rel.year)}</span>` : ''}
                      <span class="relation-releases-badge"><i class="bi bi-collection-play"></i> <span class="mono-num">${rel.releases_count || 0}</span> реліз(ів)</span>
                    </div>
                  </div>
                  <div class="relation-item-actions">
                    <span class="badge ${relBadgeClass}">${escapeHtml(RELATION_TYPE_LABELS[rel.relation_type] || rel.relation_type || "Пов'язане")}</span>
                    <a href="#/anime/${rel.id}" class="ui-btn small" target="_blank" rel="noopener noreferrer" title="Відкрити сторінку тайтлу">
                      <i class="bi bi-box-arrow-up-right"></i>
                    </a>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }

    const unparsedSectionHtml = renderUnparsedHikkaSectionHtml(res.unparsedItems);

    resultStack.innerHTML = `
      ${franchiseHtml}
      ${linkedSectionHtml}
      ${unparsedSectionHtml}
    `;

    bindUnparsedHikkaActions(resultStack, {
      parentAnimeId,
      onParsed: async () => {
        const updatedRes = await autoLinkHikkaRelations(parentAnimeId, { slug: parsedSlug });
        renderRelationsStack(updatedRes, parentAnimeId, parsedSlug);
      },
    });
  }

  async function showPostSaveRelationsView(data, savedAnime, mode) {
    const formContainer = document.getElementById('hikkaFormContainer');
    const actionMsg = mode === 'updated'
      ? `Аніме-тайтл «${savedAnime.title}» (#${savedAnime.id}) успішно оновлено!`
      : `Аніме-тайтл «${savedAnime.title}» успішно створено!`;

    showToast(actionMsg, 'success', { url: `#/anime/${savedAnime.id}`, text: 'Відкрити' });

    const previewCardContainer = document.getElementById('hikkaPreviewCard');
    if (previewCardContainer) {
      previewCardContainer.outerHTML = renderHikkaPreviewCardHtml(data, mode, savedAnime);
      document.getElementById('hikkaParseAnotherBtn')?.addEventListener('click', () => {
        resultBox.innerHTML = '';
        urlInput.value = '';
        urlInput.focus();
      });
    }

    document.getElementById('hikkaExistingRelationsBox')?.remove();
    if (!formContainer) return;

    formContainer.innerHTML = `
      <div class="hikka-created-section">
        <div class="admin-section-header">
          <h2 class="admin-section-title"><i class="bi bi-diagram-3"></i> Зв'язки тайтлу</h2>
          <p class="admin-section-desc" id="hikkaRelationsHeaderDesc">Автопошук зв'язків з Hikka та синхронізація з каталогом...</p>
        </div>
        <div id="hikkaRelationsStatusBox" class="relations-loading-state">
          <div class="ui-spinner spinner-center"></div>
          <p class="form-footer-hint">Пошук пов'язаних тайтлів на Hikka та збігів у базі даних...</p>
        </div>
        <div id="hikkaRelationsResultStack"></div>
      </div>
    `;

    const linkRes = await autoLinkHikkaRelations(savedAnime.id, { slug: data.slug });
    if (linkRes.linkedCount > 0) {
      showToast(`Автоматично пов'язано ${linkRes.linkedCount} тайтл(ів) через франшизу Hikka!`, 'success');
    }

    document.getElementById('hikkaRelationsStatusBox')?.remove();
    renderRelationsStack(linkRes, savedAnime.id, data.slug);
  }

  async function loadExistingHikkaRelations(existingId, parsedSlug, runId) {
    const box = document.getElementById('hikkaExistingRelationsBox');
    if (!box) return;

    box.innerHTML = `
      <div class="hikka-existing-relations-card">
        <div class="hikka-existing-relations-loading">
          <div class="ui-spinner"></div>
          <span>Перевірка зв'язків франшизи на Hikka...</span>
        </div>
      </div>
    `;

    try {
      const relData = await Api.adminGetHikkaRelations(existingId, parsedSlug);
      if (runId !== parseRunId || !document.getElementById('hikkaExistingRelationsBox')) return;

      const items = relData?.items || [];
      const inDbItems = items.filter(it => it.is_in_db && !it.is_current);
      const actionableDbItems = inDbItems.filter(it => !it.is_already_related || it.needs_type_update);
      const unparsedItems = items.filter(it => !it.is_in_db && !it.is_current);

      let bodyHtml = '';
      if (!items.length || (inDbItems.length === 0 && unparsedItems.length === 0)) {
        bodyHtml = '<p class="hikka-existing-relations-meta">Інших пов\'язаних тайтлів у цій франшизі на Hikka не знайдено.</p>';
      } else if (actionableDbItems.length === 0 && unparsedItems.length === 0) {
        bodyHtml = '<p class="hikka-all-linked-note"><i class="bi bi-check-circle"></i> Усі знайдені на Hikka тайтли вже є в каталозі та пов\'язані!</p>';
      } else {
        const actionableHtml = actionableDbItems.length > 0 ? `
          <div class="relations-group-wrap">
            <div class="relations-group-header">
              <div class="relations-group-title">
                <i class="bi bi-link-45deg"></i>
                <span>Знайдено в базі без зв'язку / з оновлюваним типом</span>
              </div>
              <span class="relations-group-count mono-num">${actionableDbItems.length}</span>
            </div>
            <div class="relations-items-stack">
              ${actionableDbItems.map(it => {
                const rawP = it.poster || '';
                const pUrl = rawP ? (rawP.startsWith('http') || rawP.startsWith('/') ? rawP : `/images/${rawP}`) : '/images/no-poster.svg';
                const relType = it.relation_type || 'related';
                const relLabel = RELATION_TYPE_LABELS[relType] || "Пов'язане";
                const relBadgeClass = RELATION_BADGE_CLASSES[relType] || 'gray';
                const statusBadgeHtml = it.needs_type_update
                  ? '<span class="hikka-match-badge badge-upgrade"><i class="bi bi-arrow-repeat"></i> Оновити тип</span>'
                  : '<span class="hikka-match-badge badge-new"><i class="bi bi-plus"></i> Новий зв\'язок</span>';

                return `
                  <div class="relation-item-row" data-id="${it.db_id}">
                    <img src="${escapeAttr(pUrl)}" alt="${escapeAttr(it.title || '')}" class="relation-item-thumb" loading="lazy" onerror="this.onerror=null;this.src='/images/no-poster.svg';">
                    <div class="relation-item-info">
                      <span class="relation-item-title truncate" title="${escapeAttr(it.title || '')}">${escapeHtml(it.title || '')}</span>
                      <div class="relation-item-meta">
                        ${it.format ? `<span>${escapeHtml(it.format)}</span>` : ''}
                        ${it.year ? `<span class="mono-num">${escapeHtml(it.year)}</span>` : ''}
                      </div>
                    </div>
                    <div class="relation-item-actions">
                      <span class="badge ${relBadgeClass}">${escapeHtml(relLabel)}</span>
                      ${statusBadgeHtml}
                      <a href="#/anime/${it.db_id}" class="ui-btn small" target="_blank" rel="noopener noreferrer" title="Відкрити сторінку тайтлу">
                        <i class="bi bi-box-arrow-up-right"></i>
                      </a>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        ` : '';

        bodyHtml = `
          ${actionableHtml}
          ${renderUnparsedHikkaSectionHtml(unparsedItems)}
        `;
      }

      const totalInDb = relData?.total_in_db ?? inDbItems.length;
      const totalHikka = relData?.total_hikka_items ?? items.length;

      box.innerHTML = `
        <div class="hikka-existing-relations-card">
          <div class="hikka-existing-relations-header">
            <div class="hikka-existing-relations-title-wrap">
              <h3 class="hikka-existing-relations-title">
                <i class="bi bi-diagram-3"></i>
                <span>Зв'язки франшизи на Hikka</span>
              </h3>
              <p class="hikka-existing-relations-meta">
                Знайдено на Hikka: <strong class="mono-num">${totalHikka}</strong> • У базі: <strong class="mono-num">${totalInDb}</strong>${unparsedItems.length > 0 ? ` • Ще не в базі: <strong class="mono-num">${unparsedItems.length}</strong>` : ''}
              </p>
            </div>
            ${actionableDbItems.length > 0 ? `
              <button type="button" class="ui-btn primary small" id="hikkaSyncExistingLinksBtn">
                <i class="bi bi-magic"></i>
                <span>Синхронізувати зв'язки в базі (<span class="mono-num">${actionableDbItems.length}</span>)</span>
              </button>
            ` : ''}
          </div>
          ${bodyHtml}
        </div>
      `;

      const syncBtn = box.querySelector('#hikkaSyncExistingLinksBtn');
      syncBtn?.addEventListener('click', async () => {
        syncBtn.disabled = true;
        const originalHtml = syncBtn.innerHTML;
        syncBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> <span>Синхронізація...</span>';
        try {
          const linkRes = await autoLinkHikkaRelations(existingId, { slug: parsedSlug });
          showToast(
            linkRes.linkedCount > 0
              ? `Успішно синхронізовано ${linkRes.linkedCount} зв'язок(ів)!`
              : 'Зв\'язки в базі актуальні.',
            'success'
          );
          await loadExistingHikkaRelations(existingId, parsedSlug, runId);
        } catch (err) {
          showToast(`Помилка синхронізації зв'язків: ${err.message}`, 'error');
          syncBtn.disabled = false;
          syncBtn.innerHTML = originalHtml;
        }
      });

      bindUnparsedHikkaActions(box, {
        parentAnimeId: existingId,
        onParsed: async () => {
          await loadExistingHikkaRelations(existingId, parsedSlug, runId);
        },
      });
    } catch (err) {
      if (runId !== parseRunId || !document.getElementById('hikkaExistingRelationsBox')) return;
      box.innerHTML = `
        <div class="hikka-existing-relations-card">
          <div class="hikka-existing-relations-error">
            <span><i class="bi bi-exclamation-triangle"></i> Не вдалося перевірити зв'язки на Hikka: ${escapeHtml(err.message)}</span>
            <button type="button" class="ui-btn small" id="retryExistingHikkaRelBtn">
              <i class="bi bi-arrow-clockwise"></i> <span>Спробувати ще</span>
            </button>
          </div>
        </div>
      `;
      box.querySelector('#retryExistingHikkaRelBtn')?.addEventListener('click', () => {
        loadExistingHikkaRelations(existingId, parsedSlug, runId);
      });
    }
  }

  async function triggerParse() {
    const val = urlInput.value.trim();
    if (!val) return;

    const currentRunId = ++parseRunId;
    resetAlert();
    parseBtn.disabled = true;
    parseBtn.innerHTML = '<i class="bi bi-arrow-repeat spin"></i> Парсинг...';
    resultBox.innerHTML = `
      <div class="empty-state-container">
        <i class="bi bi-arrow-repeat spin hikka-parse-spinner"></i>
        <p class="hikka-parse-loading-text">Отримання метаданих з Hikka API...</p>
      </div>
    `;

    try {
      const data = await Api.adminParseHikka(val);

      resultBox.innerHTML = `
        ${renderHikkaPreviewCardHtml(data)}
        ${data.existing ? '<div id="hikkaExistingRelationsBox"></div>' : ''}
        <div id="hikkaFormContainer"></div>
      `;

      document.getElementById('hikkaAlertUpdateBtn')?.addEventListener('click', () => {
        const updateFormBtn = document.getElementById('updateExistingFormBtn') || document.getElementById('updateExistingAnimeBtn');
        updateFormBtn?.click();
      });

      if (data.existing?.id) {
        loadExistingHikkaRelations(data.existing.id, data.slug || null, currentRunId);
      }

      const formContainer = document.getElementById('hikkaFormContainer');
      if (formContainer && typeof renderAnimeTab === 'function') {
        renderAnimeTab(formContainer, data, {
          hideDuplicateAlert: true,
          onCreated: (createdAnime) => showPostSaveRelationsView(data, createdAnime, 'created'),
          onUpdated: (updatedAnime) => showPostSaveRelationsView(data, updatedAnime, 'updated'),
        });
      }
    } catch (err) {
      resultBox.innerHTML = '';
      notify(`Помилка парсингу Hikka: ${err.message}`, 'error');
    } finally {
      parseBtn.disabled = false;
      parseBtn.innerHTML = '<i class="bi bi-cloud-download"></i> <span>Запарсити</span>';
    }
  }

  parseBtn.addEventListener('click', triggerParse);
  urlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      triggerParse();
    }
  });
}
