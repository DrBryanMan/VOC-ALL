/**
 * Anime Detail View
 */

import { Api } from '../api.js';
import { openAnimeEditModal, syncAnimeWithHikka, showToast } from '../components/animeForm.js';
import { openReleaseEditModal, openCreateReleaseModal } from '../components/releaseForm.js';
import { openLinkReleaseModal } from '../components/linkReleaseModal.js';
import { mountDetailBookmarkControl } from '../components/bookmarkControl.js';
import { isAdminAuthenticated } from '../components/adminAuth.js';
import { isOfflineMode } from '../helpers/fallbackClient.js';
import { canShowQuickIncrement, quickIncrementReleaseEpisode, computeReleaseProgress } from '../helpers/releaseEpisodesHelper.js';
import { VOICE_TYPES, isSubtitledRelease, getReleaseVoiceCount, normalizeDubTag } from '../helpers/metaOptions.js';
import {
  escapeHtml,
  escapeAttr,
  SEASON_TRANSLATIONS,
  SOURCE_TRANSLATIONS,
  STATUS_TRANSLATIONS,
  getSeasonKey,
  getSeasonIcon,
  getTitleStatusInfo,
  getReleaseStatusIcon,
  getDubInfoBadge,
  getSubInfoBadge,
  renderSubTeamTags,
  renderWatchSourceIcons,
  openPostersGalleryModal,
  RELATION_TYPE_LABELS,
  openFranchiseModal,
  resolvePosterUrl,
  applyPosterAmbientShadow
} from './detailsUtils.js';

const NO_POSTER_URL = resolvePosterUrl('');

function renderReleaseEpisodesChips(rel) {
  const isSubtitled = isSubtitledRelease(rel);
  const hasVoiceInfo = getReleaseVoiceCount(rel) > 0
    || (Array.isArray(rel.dub_info) && rel.dub_info.some(d => VOICE_TYPES.includes(normalizeDubTag(d))));
  const epVoiceRaw = rel.episodes ? String(rel.episodes).trim() : '';
  const epSubRaw = rel.episodes_sub ? String(rel.episodes_sub).trim() : '';
  const isOnlySubs = isSubtitled || (!hasVoiceInfo && !epVoiceRaw && (epSubRaw || (rel.sub_info && rel.sub_info.length > 0)));

  if (isOnlySubs) {
    const subEpisodes = epSubRaw || epVoiceRaw;
    if (!subEpisodes) return '';
    return `
      <span class="release-meta-chip" title="Субтитровані серії: ${escapeHtml(subEpisodes)}">
        <i class="bi bi-badge-cc"></i>
        <span class="mono-num">${escapeHtml(subEpisodes)}</span>
      </span>
    `;
  }

  let html = '';
  if (epVoiceRaw) {
    html += `
      <span class="release-meta-chip" title="Озвучені серії: ${escapeHtml(epVoiceRaw)}">
        <i class="bi bi-film"></i>
        <span class="mono-num">${escapeHtml(epVoiceRaw)}</span>
      </span>
    `;
  }
  if (epSubRaw) {
    html += `
      <span class="release-meta-chip" title="Субтитровані серії: ${escapeHtml(epSubRaw)}">
        <i class="bi bi-badge-cc"></i>
        <span class="mono-num">${escapeHtml(epSubRaw)}</span>
      </span>
    `;
  }
  return html;
}

function renderScoreBadge(type, rating, count) {
  const isMal = type.toUpperCase() === 'MAL';
  const brandClass = isMal ? 'mal' : 'hikka';

  if (!rating) {
    return `
      <span class="title-meta-badge score-badge score-empty" title="Оцінка ${type}: відсутня">
        <i class="bi bi-star"></i>
        <span>—</span>
      </span>
    `;
  }

  const num = Number(rating);
  let tierClass = 'score-tier-poor';
  if (num >= 8.0) tierClass = 'score-tier-high';
  else if (num >= 7.0) tierClass = 'score-tier-good';
  else if (num >= 6.0) tierClass = 'score-tier-mid';
  else if (num >= 5.0) tierClass = 'score-tier-low';

  const icon = num >= 7 ? 'bi-star-fill' : 'bi-star-half';

  return `
    <span class="title-meta-badge score-badge score-${brandClass}" title="${count ? count.toLocaleString('uk-UA') + ' оцінок' : `Оцінка ${type}`}">
      <i class="bi ${icon}"></i>
      <span class="score-brand">${type}</span>
      <span class="mono-num score-val ${tierClass}">${num.toFixed(1)}</span>
    </span>
  `;
}

export async function renderAnimeDetailView(params, query = {}, context = {}) {
  const app = document.getElementById('app');
  app.innerHTML = '<div class="ui-spinner spinner-center"></div>';

  try {

    const anime = await Api.getAnimeDetail(params.id);
    if (context?.isStale?.()) return;

    const posterList = anime.posters || [];
    const posterUrl = resolvePosterUrl(anime.poster, '')
      || resolvePosterUrl(posterList.length > 0 ? posterList[0].file_path : '', '')
      || resolvePosterUrl(anime.hikka_poster, '')
      || resolvePosterUrl(anime.cover, '');
    const coverUrl = anime.cover || '';

    // Badges Data Preparation
    const seasonLabel = SEASON_TRANSLATIONS[anime.season?.toLowerCase()] || anime.season || '';
    const sourceLabel = SOURCE_TRANSLATIONS[anime.source?.toLowerCase()] || anime.source || '';
    const statusLabel = STATUS_TRANSLATIONS[anime.status?.toLowerCase()] || anime.status || '';

    const heroBadges = [];
    if (anime.format) {
      heroBadges.push(`<span class="title-meta-badge" title="Формат на ТБ"><i class="bi bi-film"></i> <span>${escapeHtml(anime.format)}</span></span>`);
    }
    if (anime.format_cpr) {
      heroBadges.push(`<span class="title-meta-badge" title="Класифікація"><span>${escapeHtml(anime.format_cpr)}</span></span>`);
    }
    const seasonYearText = (seasonLabel && anime.year && seasonLabel.includes(String(anime.year)))
      ? escapeHtml(seasonLabel)
      : `${escapeHtml(seasonLabel)} ${anime.year ? `<span class="mono-num">${escapeHtml(anime.year)}</span>` : ''}`.trim();

    if (seasonYearText) {
      const seasonKey = getSeasonKey(anime.season);
      const seasonIcon = getSeasonIcon(anime.season);
      heroBadges.push(`<span class="title-meta-badge season-badge ${seasonKey ? `season-${seasonKey}` : ''}" title="Сезон та рік">${seasonIcon} <span>${seasonYearText}</span></span>`);
    }
    if (anime.episodes) {
      heroBadges.push(`<span class="title-meta-badge" title="Кількість серій"><i class="bi bi-list-ol"></i> <span><span class="mono-num">${escapeHtml(anime.episodes)}</span> еп.</span></span>`);
    }
    if (anime.duration) {
      heroBadges.push(`<span class="title-meta-badge" title="Тривалість серії"><i class="bi bi-clock-history"></i> <span><span class="mono-num">${anime.duration}</span> хв.</span></span>`);
    }
    if (sourceLabel) {
      heroBadges.push(`<span class="title-meta-badge" title="Першоджерело"><i class="bi bi-asterisk"></i> <span>${escapeHtml(sourceLabel)}</span></span>`);
    }
    if (statusLabel) {
      const { statusClass, icon: statusIcon } = getTitleStatusInfo(anime.status || statusLabel);
      heroBadges.push(`<span class="title-meta-badge title-status-badge ${statusClass}" title="Статус"><i class="bi ${statusIcon}"></i> <span>${escapeHtml(statusLabel)}</span></span>`);
    }

    // External Watch Badges
    const watchBadges = [];
    if (anime.hikka_url) {
      watchBadges.push(`<a href="${escapeHtml(anime.hikka_url)}" target="_blank" rel="noopener" class="title-watch-badge-link" title="Hikka"><img src="https://rosset-nocpes.github.io/ua-badges/src/hikka-dark.svg" alt="Hikka"></a>`);
    }
    if (anime.anitube) {
      watchBadges.push(`<a href="${escapeHtml(anime.anitube)}" target="_blank" rel="noopener" class="title-watch-badge-link" title="AniTube"><img src="https://rosset-nocpes.github.io/ua-badges/src/anitube-dark.svg" alt="AniTube"></a>`);
    }
    if (anime.uakino) {
      watchBadges.push(`<a href="${escapeHtml(anime.uakino)}" target="_blank" rel="noopener" class="title-watch-badge-link" title="Uakino"><img src="https://rosset-nocpes.github.io/ua-badges/src/uakino-dark.svg" alt="Uakino"></a>`);
    }
    if (anime.uaserial) {
      watchBadges.push(`<a href="${escapeHtml(anime.uaserial)}" target="_blank" rel="noopener" class="title-watch-badge-link" title="UASerial"><img src="https://rosset-nocpes.github.io/ua-badges/src/uaserial-dark.svg" alt="UASerial"></a>`);
    }
    if (anime.mikai) {
      watchBadges.push(`<a href="${escapeHtml(anime.mikai)}" target="_blank" rel="noopener" class="title-watch-badge-link" title="Mikai"><img src="https://rosset-nocpes.github.io/ua-badges/src/mikai-dark.svg" alt="Mikai"></a>`);
    }
    if (anime.tg_channel) {
      watchBadges.push(`<a href="${escapeHtml(anime.tg_channel)}" target="_blank" rel="noopener" class="title-watch-badge-link" title="Telegram"><img src="https://rosset-nocpes.github.io/ua-badges/src/telegram-dark.svg" alt="Telegram"></a>`);
    }

    // Active Poster Author (shown in overlay on the poster)
    const activePoster = posterList.find(p => p.is_main) || posterList[0];
    const initialAuthor = activePoster?.author || '';

    // Synonyms Dialog & Button
    const allSynonyms = Array.from(new Set(
      (Array.isArray(anime.synonyms) ? anime.synonyms : []).map(s => (s || '').trim()).filter(Boolean)
    ));

    const hasSynonyms = allSynonyms.length > 0;
    const synonymsHtml = hasSynonyms
      ? `
        <button id="altNamesBtn" class="alt-names-pill" title="Альтернативні назви">•••</button>
        <dialog id="altNamesModal" class="ui-dialog synonyms-modal">
          <div class="synonyms-modal-header">
            <h3 class="synonyms-modal-title">Альтернативні назви</h3>
            <button id="altNamesCloseBtn" class="synonyms-close-btn">&times;</button>
          </div>
          <div class="synonyms-list">
            ${allSynonyms.map(s => `<span>${escapeHtml(s)}</span>`).join('')}
          </div>
        </dialog>
      `
      : '';

    // Relations & Franchise Data
    const relations = anime.relations || [];
    const franchise = anime.franchise || null;
    const hasRelations = relations.length > 0;
    const hasFranchise = Boolean(franchise);

    // If there are relations, combine relations with current anime to display full series context
    const allRelationCards = hasRelations ? [
      ...relations.map(r => ({ ...r, is_current: false })),
      {
        id: anime.id,
        title: anime.title,
        romaji: anime.romaji,
        format: anime.format,
        year: anime.year,
        poster: posterUrl || anime.poster || anime.hikka_poster || anime.cover || '',
        relation_type: 'current',
        releases_count: (anime.releases || []).length,
        episodes: anime.episodes || null,
        is_current: true
      }
    ].sort((a, b) => {
      const yA = parseInt(a.year, 10) || 9999;
      const yB = parseInt(b.year, 10) || 9999;
      if (yA !== yB) return yA - yB;
      return a.id - b.id;
    }) : [];

    const MAIN_STORY_RELATION_TYPES = new Set(['current', 'sequel', 'prequel', 'parent_story', 'full_story']);
    const mainStoryNonCurrent = allRelationCards.filter(r => !r.is_current && MAIN_STORY_RELATION_TYPES.has(r.relation_type));
    const mainStoryCards = allRelationCards.filter(r => r.is_current || MAIN_STORY_RELATION_TYPES.has(r.relation_type));
    const otherRelationCards = allRelationCards.filter(r => !r.is_current && !MAIN_STORY_RELATION_TYPES.has(r.relation_type));
    const franchiseDisplayedCards = mainStoryNonCurrent.length > 0 ? mainStoryCards : allRelationCards;

    const renderRelationCard = (rel, idx) => {
      const relPoster = resolvePosterUrl(rel.poster);
      const relTypeLabel = rel.is_current ? 'Поточний тайтл' : (RELATION_TYPE_LABELS[rel.relation_type] || 'Пов\'язане');
      const hideClasses = [];
      if (idx >= 5) hideClasses.push('relation-card-hide-desktop');
      if (idx >= 6) hideClasses.push('relation-card-hide-mobile');
      const hideClassStr = hideClasses.length ? ` ${hideClasses.join(' ')}` : '';

      return `
        <a href="#/anime/${rel.id}" class="relation-card ${rel.is_current ? 'is-current' : ''}${hideClassStr}" title="${escapeHtml(rel.title)}"${rel.is_current ? ' aria-current="page"' : ''}>
          <div class="relation-card-poster-wrap">
            <img src="${escapeHtml(relPoster)}" alt="${escapeHtml(rel.title)}" class="relation-card-poster" loading="lazy" onerror="this.onerror=null;this.src='${escapeHtml(NO_POSTER_URL)}';">
            <span class="relation-type-chip relation-type-${escapeHtml(rel.relation_type)}">${escapeHtml(relTypeLabel)}</span>
          </div>
          <div class="relation-card-info">
            <h4 class="relation-card-title">${escapeHtml(rel.title)}</h4>
            <div class="relation-card-meta">
              ${rel.format ? `<span class="relation-meta-format">${escapeHtml(rel.format)}</span>` : ''}
              ${rel.year ? `<span class="relation-meta-year mono-num">${escapeHtml(rel.year)}</span>` : ''}
              ${rel.episodes ? `<span class="relation-meta-episodes" title="Кількість епізодів"><i class="bi bi-camera-video"></i> <span class="mono-num">${escapeHtml(rel.episodes)}</span> еп.</span>` : ''}
              <span class="relation-meta-releases" title="Кількість релізів команд">
                <i class="bi bi-collection-play"></i>
                <span class="mono-num">${rel.releases_count}</span>
              </span>
            </div>
          </div>
        </a>
      `;
    };

    const renderRelationsGridWithToggle = (cards, gridId) => {
      if (!cards.length) {
        return `<p class="empty-text">У цій категорії додаткових пов'язаних тайтлів немає.</p>`;
      }
      return `
        <div class="relations-cards-grid" id="${gridId}">
          ${cards.map((rel, idx) => renderRelationCard(rel, idx)).join('')}
        </div>
        ${cards.length > 5 ? `
          <div class="relations-toggle-wrap ${cards.length <= 6 ? 'has-max-6' : ''}">
            <button type="button" class="ui-btn small relations-toggle-btn" data-target-grid="${gridId}" data-total-count="${cards.length}" data-expanded="false" aria-expanded="false" aria-controls="${gridId}">
              <i class="bi bi-chevron-down"></i>
              <span class="relations-toggle-text">Показати всі зв'язки (<span class="mono-num">${cards.length}</span>)</span>
            </button>
          </div>
        ` : ''}
      `;
    };

    // Releases List
    const releases = anime.releases || [];
    const canEdit = !isOfflineMode();
    const isAdmin = canEdit && isAdminAuthenticated();

    const releasesHtml = releases.length > 0
      ? releases.map(rel => {
        const isComposite = (rel.titles_count > 1) || (rel.linked_titles && rel.linked_titles.length > 1);
        const countDisplay = rel.titles_count || (rel.linked_titles ? rel.linked_titles.length : 2);
        const linkedTitles = Array.isArray(rel.linked_titles) ? rel.linked_titles : [];

        let compositeHtml = '';
        if (isComposite) {
          compositeHtml = `
            <div class="release-composite-dropdown-wrap">
              <button type="button" class="release-composite-badge-btn" aria-expanded="false" title="Натисніть, щоб переглянути всі прив'язані тайтли">
                <i class="bi bi-collection"></i>
                <span>Збірний (<span class="mono-num">${countDisplay}</span>)</span>
                <i class="bi bi-chevron-down composite-chevron"></i>
              </button>
              <div class="release-composite-popover is-hidden">
                <div class="release-composite-popover-header">
                  <i class="bi bi-collection"></i>
                  <span>Пов'язані тайтли (<span class="mono-num">${countDisplay}</span>)</span>
                </div>
                <div class="release-composite-popover-list">
                  ${linkedTitles.map(lt => {
                    const isCurrent = lt.id === anime.id;
                    return `
                      <a href="#/anime/${lt.id}" class="release-composite-popover-item ${isCurrent ? 'is-current' : ''}" title="${escapeAttr(lt.title)}">
                        <i class="bi ${isCurrent ? 'bi-check-circle-fill' : 'bi-film'}"></i>
                        <span class="composite-popover-item-title">${escapeHtml(lt.title)}</span>
                        ${lt.year ? `<span class="composite-popover-item-year mono-num">(${escapeHtml(lt.year)})</span>` : ''}
                        ${isCurrent ? '<span class="composite-popover-current-badge">поточний</span>' : ''}
                      </a>
                    `;
                  }).join('')}
                </div>
              </div>
            </div>
          `;
        }

        const isSecondary = (rel.is_primary_version === false) || !!rel.is_absorbed;
        let versionBadgeHtml = '';
        if (rel.version_name) {
          versionBadgeHtml += `
            <span class="release-card-version-tag" title="Версія: ${escapeAttr(rel.version_name)}">
              <i class="bi bi-tag-fill"></i>
              <span>${escapeHtml(rel.version_name)}</span>
            </span>
          `;
        }
        if (rel.is_absorbed) {
          if (rel.absorption_link_type === 'redub') {
            versionBadgeHtml += `
              <span class="release-card-version-tag tag-redub" title="Цей реліз переозвучено в іншій версії">
                <i class="bi bi-arrow-repeat"></i>
                <span>Переозвучено</span>
              </span>
            `;
          } else {
            versionBadgeHtml += `
              <span class="release-card-version-tag tag-absorbed" title="Цей реліз поглинуто в актуальному">
                <i class="bi bi-box-arrow-in-down"></i>
                <span>Поглинуто</span>
              </span>
            `;
          }
        } else if (rel.is_primary_version === false) {
          versionBadgeHtml += `
            <span class="release-card-version-tag tag-secondary" title="Попередня версія">
              <i class="bi bi-archive"></i>
              <span>Попередня</span>
            </span>
          `;
        }

        const progress = computeReleaseProgress(rel, isComposite ? null : anime.episodes);

        return `
        <div class="release-compact-card ${isSecondary ? 'is-secondary-version' : ''}">
          <div class="release-card-top">
            <div class="release-card-title-wrap">
              <a href="#/release/${rel.id}" class="release-card-title-link" title="${escapeHtml(rel.title)}">
                ${escapeHtml(rel.title)}
              </a>
              ${versionBadgeHtml}
            </div>
            <div class="release-card-actions-right">
              ${compositeHtml}
              ${getReleaseStatusIcon(rel.status, rel.is_pseudo_dropped)}
              ${canShowQuickIncrement(rel, isAdmin) ? `
                <button type="button" class="release-quick-inc-btn mono-num" data-id="${rel.id}" title="Швидко додати +1 серію" aria-label="Додати +1 серію">+1</button>
              ` : ''}
              ${canEdit ? `
                <button type="button" class="release-edit-btn" data-id="${rel.id}" title="Редагувати реліз" aria-label="Редагувати реліз">
                  <i class="bi bi-pencil"></i>
                </button>
              ` : ''}
              ${isAdmin ? `
                <button type="button" class="release-unlink-btn" data-id="${rel.id}" data-title="${escapeAttr(rel.title)}" title="Відв'язати цей реліз від поточного тайтлу" aria-label="Відв'язати реліз">
                  <i class="bi bi-x-circle"></i>
                </button>
              ` : ''}
            </div>
          </div>

          <div class="release-meta-inline-row">
            <div class="release-teams-group">
              ${rel.teams?.length ? rel.teams.map(t => `
                <a href="#/team/${t.id}" class="release-team-tag" title="${escapeHtml(t.name)}">
                  ${t.logo ? `<img class="release-team-logo" src="${escapeHtml(t.logo)}" alt="${escapeHtml(t.name)}">` : '<i class="bi bi-people"></i>'}
                  <span>${escapeHtml(t.name)}</span>
                </a>
              `).join('') : '<span class="release-meta-chip">Невідомо</span>'}
              ${renderSubTeamTags(rel.sub_teams)}
            </div>

            <div class="release-meta-badges-group">
              ${renderReleaseEpisodesChips(rel)}
              ${getDubInfoBadge(rel.dub_info, getReleaseVoiceCount(rel))}
              ${getSubInfoBadge(rel.sub_info)}
            </div>
          </div>

          ${progress ? `
            <div class="release-card-progress" title="Прогрес: ${progress.current} з ${progress.total} сер. (${progress.percent}%)">
              <progress class="release-progress-bar" value="${progress.clampedCurrent}" max="${progress.total}" aria-label="Прогрес релізу: ${progress.current} з ${progress.total} серій (${progress.percent}%)"></progress>
              <span class="release-progress-text mono-num">${progress.current}/${progress.total}</span>
              <span class="release-progress-pct mono-num">${progress.percent}%</span>
            </div>
          ` : ''}

          ${renderWatchSourceIcons(rel)}
        </div>
      `;
      }).join('')
      : '<p class="empty-text">Немає доданих релізів для цього тайтлу.</p>';

    app.innerHTML = `
      <div class="details-container title-page">
        <!-- Hero Section -->
        <div class="title-hero">
          ${coverUrl ? `
            <div class="title-hero-cover">
              <img src="${escapeHtml(coverUrl)}" alt="${escapeHtml(anime.title)}">
            </div>
          ` : ''}
          <div class="title-hero-body">
            <!-- Poster Column -->
            <div class="title-poster-box">
              <div class="title-poster-wrapper ${posterList.length > 1 ? 'has-gallery' : ''}" id="titlePosterWrapper" ${posterList.length > 1 ? 'title="Натисніть для відкриття галереї"' : ''}>
                ${posterUrl
                  ? `<img id="titlePosterImg" class="title-poster-img" src="${escapeHtml(posterUrl)}" alt="${escapeHtml(anime.title)}">`
                  : `<div class="title-poster-placeholder"><i class="bi bi-card-image"></i></div>`
                }
                ${(posterList.length > 1 || initialAuthor) ? `
                  <div class="title-poster-overlay" id="titlePosterOverlay">
                    ${posterList.length > 1 ? `
                      <span class="poster-overlay-badge" title="Кількість постерів: ${posterList.length}">
                        <i class="bi bi-images"></i>
                        <span class="mono-num">${posterList.length}</span>
                      </span>
                    ` : ''}
                    <span class="poster-overlay-author" id="titlePosterOverlayAuthor" ${!initialAuthor ? 'style="display:none;"' : ''}>
                      ${escapeHtml(initialAuthor)}
                    </span>
                  </div>
                ` : ''}
              </div>

              <!-- Quick Action Buttons under poster -->
              <div class="title-poster-actions">
                <div class="title-poster-actions-row">
                  ${canEdit ? `
                    <button type="button" id="editAnimeBtn" class="title-action-btn is-icon-only" aria-label="Редагувати дані тайтлу" title="Редагувати дані тайтлу">
                      <i class="bi bi-pencil-square" aria-hidden="true"></i>
                    </button>
                    <button type="button" id="syncHikkaBtn" class="title-action-btn is-icon-only" aria-label="Оновити інформацію з Hikka" title="Оновити інформацію з Hikka">
                      <i class="bi bi-arrow-repeat" aria-hidden="true"></i>
                    </button>
                  ` : ''}
                </div>
                <div class="poster-bookmark-status-slot" id="titleBookmarkStatusSlot"></div>
              </div>

            </div>

            <!-- Content Column -->
            <div class="title-hero-content">
              <div class="title-header-group">
                <h1 class="title-main-heading">${escapeHtml(anime.title)}</h1>
                <div class="title-romaji-subtitle">
                  ${synonymsHtml}
                  ${anime.romaji ? `<span>${escapeHtml(anime.romaji)}</span>` : ''}
                </div>
              </div>

              <!-- Metadata Badges -->
              <div class="title-badges-row">
                ${heroBadges.join('')}
              </div>

              <!-- Scores Row -->
              <div class="title-scores-row">
                ${renderScoreBadge('MAL', anime.score_mal, anime.scoredby_mal)}
                ${renderScoreBadge('Hikka', anime.score_hikka, anime.scoredby_hikka)}
              </div>

              <!-- External Links Badges (Were Watch) -->
              ${watchBadges.length > 0 ? `
                <div class="title-watch-badges">
                  ${watchBadges.join('')}
                </div>
              ` : ''}
            </div>
          </div>
        </div>

        <!-- Relations & Franchise Section -->
        ${(hasRelations || hasFranchise) ? `
        <section class="title-relations-block">
          <div class="relations-block-header">
            <h2 class="relations-block-title">
              <i class="bi bi-diagram-3"></i>
              <span>Пов'язані тайтли ${hasRelations ? `(<span class="mono-num" id="relationsHeaderCount">${hasFranchise ? franchiseDisplayedCards.length : allRelationCards.length}</span>)` : ''}</span>
            </h2>
            ${hasFranchise ? `
              <button type="button" class="franchise-link-pill" id="viewFranchiseBtn" title="Переглянути всю франшизу">
                <i class="bi bi-collection"></i>
                <span class="franchise-label">Франшиза:</span>
                <strong class="franchise-name">${escapeHtml(franchise.name)}</strong>
                <span class="franchise-count-badge"><span class="mono-num">${franchise.titles_count}</span> част.</span>
              </button>
            ` : (hasRelations ? `

              <div class="relations-tabs" role="tablist" aria-label="Категорії пов'язаних тайтлів">
                <button
                  type="button"
                  class="relations-tab-btn is-active"
                  role="tab"
                  id="relTabBtnMain"
                  aria-selected="true"
                  aria-controls="relTabPanelMain"
                  data-rel-tab="main"
                >
                  <span>Основна історія</span>
                  <span class="relations-tab-count mono-num">${mainStoryCards.length}</span>
                </button>
                <button
                  type="button"
                  class="relations-tab-btn"
                  role="tab"
                  id="relTabBtnOther"
                  aria-selected="false"
                  aria-controls="relTabPanelOther"
                  tabindex="-1"
                  data-rel-tab="other"
                >
                  <span>Інше</span>
                  <span class="relations-tab-count mono-num">${otherRelationCards.length}</span>
                </button>
              </div>

            ` : '')}
          </div>

          ${hasRelations ? (hasFranchise ? `
            ${renderRelationsGridWithToggle(franchiseDisplayedCards, 'relationsCardsGrid')}
          ` : `

            <div class="relations-tab-panel" id="relTabPanelMain" role="tabpanel" aria-labelledby="relTabBtnMain" data-rel-panel="main">
              ${mainStoryNonCurrent.length > 0
                ? renderRelationsGridWithToggle(mainStoryCards, 'relationsCardsGridMain')
                : `
                  <div class="relations-cards-grid" id="relationsCardsGridMain">
                    ${mainStoryCards.map((rel, idx) => renderRelationCard(rel, idx)).join('')}
                  </div>
                  <p class="relations-tab-hint">Прямих продовжень чи передісторій немає — перегляньте вкладку «Інше» (<span class="mono-num">${otherRelationCards.length}</span>).</p>
                `
              }
            </div>

            <div class="relations-tab-panel" id="relTabPanelOther" role="tabpanel" aria-labelledby="relTabBtnOther" data-rel-panel="other" hidden>
              ${renderRelationsGridWithToggle(otherRelationCards, 'relationsCardsGridOther')}
            </div>

          `) : `
            <p class="empty-text">Прямих пов'язаних частин не додано, але тайтл належить до франшизи.</p>
          `}
        </section>
        ` : ''}

        <!-- Releases Section (Separate full-width block) -->
        <section class="title-releases-block">

          <div class="releases-block-header">
            <h2 class="releases-block-title">
              <i class="bi bi-collection-play"></i>
              <span>Релізи команд (<span class="mono-num">${releases.length}</span>)</span>
            </h2>
            ${canEdit ? `
              <div class="releases-block-header-actions">
                <button type="button" class="ui-btn secondary" id="linkReleaseBtn" title="Прив'язати існуючий реліз до цього тайтлу">
                  <i class="bi bi-link-45deg"></i>
                  <span>Прив'язати реліз</span>
                </button>
                <button type="button" class="ui-btn" id="addReleaseBtn" title="Створити новий реліз для цього тайтлу">
                  <i class="bi bi-plus-lg"></i>
                  <span>Створити новий реліз</span>
                </button>
              </div>
            ` : ''}
          </div>
          <div class="releases-grid">
            ${releasesHtml}
          </div>
        </section>
      </div>
    `;

    // Interactivity: Sync with Hikka
    const syncHikkaBtn = document.getElementById('syncHikkaBtn');
    if (syncHikkaBtn) {
      syncHikkaBtn.addEventListener('click', () => {
        syncAnimeWithHikka(anime, () => {
          renderAnimeDetailView(params);
        }, syncHikkaBtn);
      });
    }

    // Interactivity: Edit Anime Modal
    const editAnimeBtn = document.getElementById('editAnimeBtn');
    if (editAnimeBtn) {
      editAnimeBtn.addEventListener('click', () => {
        openAnimeEditModal(anime, () => {
          renderAnimeDetailView(params);
        });
      });
    }

    mountDetailBookmarkControl(app.querySelector('.title-poster-actions-row'), {
      type: 'anime',
      id: anime.id,
      title: anime.title,
      subtitle: [anime.format, anime.year].filter(Boolean).join(' • ') || anime.romaji || '',
      poster: posterUrl || anime.poster || anime.hikka_poster || anime.cover || '',
    }, 'title-action-btn', {
      prepend: true,
      statusContainer: document.getElementById('titleBookmarkStatusSlot'),
    });

    // Interactivity: Link Existing Release for this Anime
    const linkReleaseBtn = document.getElementById('linkReleaseBtn');
    if (linkReleaseBtn) {
      linkReleaseBtn.addEventListener('click', () => {
        openLinkReleaseModal(anime, () => {
          renderAnimeDetailView(params);
        });
      });
    }

    // Interactivity: Add Release for this Anime
    const addReleaseBtn = document.getElementById('addReleaseBtn');
    if (addReleaseBtn) {
      addReleaseBtn.addEventListener('click', () => {
        openCreateReleaseModal(anime, () => {
          renderAnimeDetailView(params);
        });
      });
    }

    // Interactivity: Quick Increment Release Episodes (+1)
    app.querySelectorAll('.release-quick-inc-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const relId = parseInt(btn.dataset.id, 10);
        if (!relId) return;
        quickIncrementReleaseEpisode(relId, {
          buttonEl: btn,
          onUpdated: () => renderAnimeDetailView(params),
        });
      });
    });

    // Interactivity: Edit Release Buttons
    app.querySelectorAll('.release-edit-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const relId = parseInt(btn.dataset.id, 10);
        const relItem = releases.find(r => r.id === relId);
        if (relItem) {
          openReleaseEditModal(relItem, () => {
            renderAnimeDetailView(params);
          });
        }
      });
    });

    // Interactivity: Unlink Release Buttons
    app.querySelectorAll('.release-unlink-btn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const relId = parseInt(btn.dataset.id, 10);
        const relTitle = btn.dataset.title || 'реліз';
        const confirmed = window.confirm(`Ви впевнені, що хочете відв'язати реліз "${relTitle}" від тайтлу "${anime.title}"?\n\nСам реліз НЕ буде видалено, лише знято прив'язку до цього тайтлу.`);
        if (!confirmed) return;

        try {
          await Api.adminUnlinkReleaseFromAnime(anime.id, relId);
          showToast('Реліз успішно відв\'язано від тайтлу!', 'success');
          renderAnimeDetailView(params);
        } catch (err) {
          showToast(`Помилка відв'язки: ${err.message}`, 'error');
        }
      });
    });

    // Interactivity: Composite Popover Dropdowns
    const popoverWraps = app.querySelectorAll('.release-composite-dropdown-wrap');
    popoverWraps.forEach(wrap => {
      const btn = wrap.querySelector('.release-composite-badge-btn');
      const popover = wrap.querySelector('.release-composite-popover');
      if (!btn || !popover) return;

      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const isOpen = !popover.classList.contains('is-hidden');

        // Close all other open popovers
        popoverWraps.forEach(w => {
          if (w !== wrap) {
            w.querySelector('.release-composite-popover')?.classList.add('is-hidden');
            w.querySelector('.release-composite-badge-btn')?.classList.remove('is-active');
            w.querySelector('.release-composite-badge-btn')?.setAttribute('aria-expanded', 'false');
          }
        });

        if (isOpen) {
          popover.classList.add('is-hidden');
          btn.classList.remove('is-active');
          btn.setAttribute('aria-expanded', 'false');
        } else {
          popover.classList.remove('is-hidden');
          btn.classList.add('is-active');
          btn.setAttribute('aria-expanded', 'true');
        }
      });
    });

    const onCompositeDocClick = (e) => {
      if (!popoverWraps[0]?.isConnected) {
        document.removeEventListener('click', onCompositeDocClick);
        return;
      }
      if (!e.target.closest('.release-composite-dropdown-wrap')) {
        popoverWraps.forEach(w => {
          w.querySelector('.release-composite-popover')?.classList.add('is-hidden');
          w.querySelector('.release-composite-badge-btn')?.classList.remove('is-active');
          w.querySelector('.release-composite-badge-btn')?.setAttribute('aria-expanded', 'false');
        });
      }
    };
    document.addEventListener('click', onCompositeDocClick);

    // Interactivity: Toggle Relations Folding
    app.querySelectorAll('.relations-toggle-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const targetGridId = btn.dataset.targetGrid;
        const totalCount = btn.dataset.totalCount || allRelationCards.length;
        const targetGrid = targetGridId ? document.getElementById(targetGridId) : null;
        if (!targetGrid) return;
        const isExpanded = targetGrid.classList.toggle('is-expanded');
        btn.dataset.expanded = isExpanded ? 'true' : 'false';
        btn.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
        const icon = btn.querySelector('i');
        const textEl = btn.querySelector('.relations-toggle-text');
        if (icon) {
          icon.className = isExpanded ? 'bi bi-chevron-up' : 'bi bi-chevron-down';
        }
        if (textEl) {
          textEl.innerHTML = isExpanded
            ? 'Згорнути зв\'язки'
            : `Показати всі зв'язки (<span class="mono-num">${totalCount}</span>)`;
        }
      });
    });

    // Interactivity: Relations Category Tabs (when title has no franchise)
    const relTabBtns = Array.from(app.querySelectorAll('.relations-tab-btn'));
    const relTabPanels = Array.from(app.querySelectorAll('.relations-tab-panel'));
    if (relTabBtns.length > 0) {
      const activateRelTab = (targetTab, focusBtn = false) => {
        relTabBtns.forEach(btn => {
          const isMatch = btn.dataset.relTab === targetTab;
          btn.classList.toggle('is-active', isMatch);
          btn.setAttribute('aria-selected', isMatch ? 'true' : 'false');
          btn.setAttribute('tabindex', isMatch ? '0' : '-1');
          if (isMatch && focusBtn) btn.focus();
        });
        relTabPanels.forEach(panel => {
          panel.hidden = panel.dataset.relPanel !== targetTab;
        });
      };

      relTabBtns.forEach((btn, idx) => {
        btn.addEventListener('click', () => activateRelTab(btn.dataset.relTab, false));
        btn.addEventListener('keydown', (e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault();
            const dir = e.key === 'ArrowRight' ? 1 : -1;
            const nextIdx = (idx + dir + relTabBtns.length) % relTabBtns.length;
            activateRelTab(relTabBtns[nextIdx].dataset.relTab, true);
          }
        });
      });
    }

    // Interactivity: View Franchise Modal
    const viewFranchiseBtn = document.getElementById('viewFranchiseBtn');
    if (viewFranchiseBtn && franchise) {
      viewFranchiseBtn.addEventListener('click', () => {
        openFranchiseModal(franchise.id, anime.id, relations);
      });
    }

    // Interactivity: Poster Gallery Modal & Ambient Poster Shadow
    const posterWrapper = document.getElementById('titlePosterWrapper');
    if (posterWrapper) {
      if (posterUrl) {
        applyPosterAmbientShadow(posterWrapper, posterUrl, context);
      }
      if (posterList.length > 1) {
        posterWrapper.addEventListener('click', () => {
          openPostersGalleryModal(anime, posterList, 0);
        });
      }
    }

    // Interactivity: Synonyms Modal
    if (hasSynonyms) {
      const altNamesBtn = document.getElementById('altNamesBtn');
      const altNamesModal = document.getElementById('altNamesModal');
      const altNamesCloseBtn = document.getElementById('altNamesCloseBtn');
      if (altNamesBtn && altNamesModal) {
        altNamesBtn.addEventListener('click', () => {
          if (typeof altNamesModal.showModal === 'function') {
            altNamesModal.showModal();
          } else {
            altNamesModal.setAttribute('open', '');
          }
        });
        if (altNamesCloseBtn) {
          altNamesCloseBtn.addEventListener('click', () => altNamesModal.close());
        }
        altNamesModal.addEventListener('click', (e) => {
          if (e.target === altNamesModal) altNamesModal.close();
        });
      }
    }

  } catch (err) {
    if (context?.isStale?.() || err?.name === 'AbortError') return;

    app.innerHTML = `<div class="empty-state-container">Помилка завантаження аніме: ${escapeHtml(err.message)}</div>`;
  }
}
