/**
 * Release Card Component
 */
import { escapeHtml, resolvePosterUrl, resolveReleasePosterUrl, renderCardTeamsLogos, BLANK_PIXEL, renderCardQuickActions, renderCardQuickActionButtons } from './cardUtils.js';
import { withBase } from '../../helpers/basePath.js';

const NO_POSTER_URL = withBase('images/no-poster.svg');
import { VOICE_TYPES, isSubtitledRelease, getReleaseVoiceCount, normalizeDubTag } from '../../helpers/metaOptions.js';
import { isAdminAuthenticated } from '../adminAuth.js';
import { canShowQuickIncrement, computeReleaseProgress } from '../../helpers/releaseEpisodesHelper.js';

export function renderReleaseEpisodesBadge(release) {
  const isSubtitled = isSubtitledRelease(release);
  const title = release.title || '';
  const hasSubInfo = Array.isArray(release.sub_info) && release.sub_info.some(s => s && s !== 'Відсутні');
  const epSubStr = release.episodes_sub ? String(release.episodes_sub).trim() : '';
  const epVoiceStr = release.episodes ? String(release.episodes).trim() : '';
  const hasDubSubs = Array.isArray(release.dub_info) && release.dub_info.some(d => d.includes('+ субтитри') || d.includes('Субтитри'));

  const hasSubs = Boolean(epSubStr || hasSubInfo || isSubtitled || hasDubSubs);
  const hasVoiceInfo = getReleaseVoiceCount(release) > 0
    || (Array.isArray(release.dub_info) && release.dub_info.some(d => VOICE_TYPES.includes(normalizeDubTag(d))));

  // Determine if it's strictly only subtitles
  const isOnlySubs = isSubtitled || (!hasVoiceInfo && !epVoiceStr && hasSubs);

  if (isOnlySubs) {
    const epStr = isSubtitled ? (epVoiceStr || epSubStr) : (epSubStr || epVoiceStr);
    if (!epStr) return '';
    const hasSer = epStr.toLowerCase().includes('сер');
    return `<span class="card-badge card-badge-episodes" title="Субтитри: ${escapeHtml(epStr)}${hasSer ? '' : ' сер.'}"><i class="bi bi-badge-cc" aria-hidden="true"></i> <span class="mono-num">${escapeHtml(epStr)}</span>${hasSer ? '' : ' сер.'}</span>`;
  }

  // If it has subtitles AND voiceover
  if (hasSubs && (hasVoiceInfo || epVoiceStr)) {
    // Both voice and subs have explicit episode counts
    if (epVoiceStr && epSubStr && epVoiceStr !== epSubStr) {
      return `<span class="card-badge card-badge-episodes" title="Озвучка: ${escapeHtml(epVoiceStr)} сер. | Субтитри: ${escapeHtml(epSubStr)} сер."><span class="badge-part"><i class="bi bi-mic" aria-hidden="true"></i> <span class="mono-num">${escapeHtml(epVoiceStr)}</span></span><span class="badge-divider"></span><span class="badge-part"><i class="bi bi-badge-cc" aria-hidden="true"></i> <span class="mono-num">${escapeHtml(epSubStr)}</span></span> сер.</span>`;
    }

    if (epVoiceStr && epSubStr && epVoiceStr === epSubStr) {
      const hasSer = epVoiceStr.toLowerCase().includes('сер');
      return `<span class="card-badge card-badge-episodes" title="Озвучка та субтитри: ${escapeHtml(epVoiceStr)}${hasSer ? '' : ' сер.'}"><span class="badge-part"><i class="bi bi-mic" aria-hidden="true"></i></span><span class="badge-divider"></span><span class="badge-part"><i class="bi bi-badge-cc" aria-hidden="true"></i></span> <span class="mono-num">${escapeHtml(epVoiceStr)}</span>${hasSer ? '' : ' сер.'}</span>`;
    }

    if (epVoiceStr && !epSubStr) {
      const hasSer = epVoiceStr.toLowerCase().includes('сер');
      return `<span class="card-badge card-badge-episodes" title="Озвучка: ${escapeHtml(epVoiceStr)}${hasSer ? '' : ' сер.'} (наявні субтитри)"><span class="badge-part"><i class="bi bi-mic" aria-hidden="true"></i> <span class="mono-num">${escapeHtml(epVoiceStr)}</span>${hasSer ? '' : ' сер.'}</span><span class="badge-divider"></span><span class="badge-part" title="Субтитри"><i class="bi bi-badge-cc" aria-hidden="true"></i></span></span>`;
    }

    if (epSubStr && !epVoiceStr) {
      const hasSer = epSubStr.toLowerCase().includes('сер');
      return `<span class="card-badge card-badge-episodes" title="Субтитри: ${escapeHtml(epSubStr)}${hasSer ? '' : ' сер.'} (наявне озвучення)"><span class="badge-part"><i class="bi bi-badge-cc" aria-hidden="true"></i> <span class="mono-num">${escapeHtml(epSubStr)}</span>${hasSer ? '' : ' сер.'}</span><span class="badge-divider"></span><span class="badge-part" title="Озвучення"><i class="bi bi-mic" aria-hidden="true"></i></span></span>`;
    }
  }

  // Only voiceover (or general episodes without subs)
  if (epVoiceStr) {
    const hasSer = epVoiceStr.toLowerCase().includes('сер');
    return `<span class="card-badge card-badge-episodes" title="Озвучка: ${escapeHtml(epVoiceStr)}${hasSer ? '' : ' сер.'}"><i class="bi bi-mic" aria-hidden="true"></i> <span class="mono-num">${escapeHtml(epVoiceStr)}</span>${hasSer ? '' : ' сер.'}</span>`;
  }

  return '';
}

export function renderReleaseCard(release, index) {
  const isPseudo = !!release.is_pseudo_dropped;
  const statusColor = isPseudo
    ? 'red pseudo-dropped'
    : ({
        'Завершено': 'green',
        'Субтитровано': 'subtitled',
        'В процесі': 'blue',
        'Відкладено': 'yellow',
        'Закинуто': 'red',
      }[release.status] || 'blue');
  const statusLabel = isPseudo ? 'Закинуто' : release.status;
  const statusTitleAttr = isPseudo
    ? ` title="Команда неактивна більше року (фактичний статус: ${escapeHtml(release.status || 'В процесі')})"`
    : '';

  const titlePoster = resolveReleasePosterUrl(release);
  const episodesBadge = renderReleaseEpisodesBadge(release);
  const showQuickInc = canShowQuickIncrement(release, isAdminAuthenticated());
  const progress = computeReleaseProgress(release);

  const teamsLogosHtml = renderCardTeamsLogos(release.teams);
  const romaji = release.anime_title?.romaji || '';

  const delaySec = typeof index === 'number' ? Math.min(index * 0.03, 0.3).toFixed(2) : '0';
  const imgDelaySec = typeof index === 'number' ? (Math.min(index * 0.03, 0.3) + 0.04).toFixed(2) : '0.04';

  return `
    <a href="#/release/${release.id}" class="ui-card" style="--card-delay: ${delaySec}s; --img-delay: ${imgDelaySec}s;">
      <div class="card-poster-wrapper${progress ? ' has-progress' : ''}">
        ${titlePoster 
          ? `<img class="card-poster" src="${BLANK_PIXEL}" data-src="${escapeHtml(titlePoster)}" alt="${escapeHtml(release.title)}" loading="lazy" decoding="async" onload="if(this.src&&!this.src.startsWith('data:'))this.classList.add('loaded')" onerror="if(!this.src.startsWith('data:')){this.onerror=null;this.src='${escapeHtml(NO_POSTER_URL)}';this.classList.add('loaded');}">`
          : `<div class="card-poster-placeholder"><i class="bi bi-collection-play"></i></div>`
        }
        <div class="card-badges-top">
          <span class="ui-badge ${statusColor}"${statusTitleAttr}>${isPseudo ? '<i class="bi bi-clock-history"></i> ' : ''}${escapeHtml(statusLabel)}</span>
          ${release.anime_titles && release.anime_titles.length > 1 ? `
            <span class="ui-badge card-badge-composite" title="Збірний реліз (${release.anime_titles.length} тайтли)">
              <i class="bi bi-collection"></i> <span class="mono-num">${release.anime_titles.length}</span>
            </span>
          ` : ''}
          <div class="card-badges-top-right">
            ${renderCardQuickActions('release', release.id, { showQuickIncrement: showQuickInc })}
          </div>
        </div>
        <div class="card-badges-bottom">
          <div class="card-badges-bottom-left">
            ${episodesBadge}
          </div>
          <div class="card-badges-bottom-right">
            ${teamsLogosHtml}
          </div>
        </div>
        ${progress ? `
          <div class="card-progress-overlay" title="Прогрес: ${progress.current} з ${progress.total} сер. (${progress.percent}%)">
            <progress class="card-progress-bar" value="${progress.clampedCurrent}" max="${progress.total}" aria-label="Прогрес релізу: ${progress.current} з ${progress.total} серій (${progress.percent}%)"></progress>
          </div>
        ` : ''}
      </div>
      <div class="card-content">
        <h3 class="card-title truncate" title="${escapeHtml(release.title)}">${escapeHtml(release.title)}</h3>
        ${romaji ? `<span class="card-subtitle truncate" title="${escapeHtml(romaji)}">${escapeHtml(romaji)}</span>` : ''}
      </div>
    </a>
  `;
}

export function renderReleaseCardList(release, index) {
  const isPseudo = !!release.is_pseudo_dropped;
  const statusColor = isPseudo
    ? 'red pseudo-dropped'
    : ({
        'Завершено': 'green',
        'Субтитровано': 'subtitled',
        'В процесі': 'blue',
        'Відкладено': 'yellow',
        'Закинуто': 'red',
      }[release.status] || 'blue');
  const statusLabel = isPseudo ? 'Закинуто' : release.status;
  const statusTitleAttr = isPseudo
    ? ` title="Команда неактивна більше року (фактичний статус: ${escapeHtml(release.status || 'В процесі')})"`
    : '';

  const titlePoster = resolveReleasePosterUrl(release);
  const teamsStr = release.teams?.map(t => escapeHtml(t.name)).join(', ') || 'Невідомо';
  const episodesBadge = renderReleaseEpisodesBadge(release);
  const showQuickInc = canShowQuickIncrement(release, isAdminAuthenticated());
  const progress = computeReleaseProgress(release);

  const delaySec = typeof index === 'number' ? Math.min(index * 0.02, 0.25).toFixed(2) : '0';
  const imgDelaySec = typeof index === 'number' ? (Math.min(index * 0.02, 0.25) + 0.03).toFixed(2) : '0.03';

  return `
    <a href="#/release/${release.id}" class="ui-card list-mode" style="--card-delay: ${delaySec}s; --img-delay: ${imgDelaySec}s;">
      <div class="card-poster-wrapper">
        ${titlePoster 
          ? `<img class="card-poster" src="${BLANK_PIXEL}" data-src="${escapeHtml(titlePoster)}" alt="${escapeHtml(release.title)}" loading="lazy" decoding="async" onload="if(this.src&&!this.src.startsWith('data:'))this.classList.add('loaded')" onerror="if(!this.src.startsWith('data:')){this.onerror=null;this.src='${escapeHtml(NO_POSTER_URL)}';this.classList.add('loaded');}">`
          : `<div class="card-poster-placeholder"><i class="bi bi-collection-play"></i></div>`
        }
      </div>
      <div class="card-content">
        <div class="card-badges-top-static">
          <span class="ui-badge ${statusColor}"${statusTitleAttr}>${isPseudo ? '<i class="bi bi-clock-history"></i> ' : ''}${escapeHtml(statusLabel)}</span>
          ${release.anime_titles && release.anime_titles.length > 1 ? `
            <span class="ui-badge card-badge-composite" title="Збірний реліз (${release.anime_titles.length} тайтли)">
              <i class="bi bi-collection"></i> <span class="mono-num">${release.anime_titles.length}</span>
            </span>
          ` : ''}
        </div>
        <h3 class="card-title">${escapeHtml(release.title)}</h3>
        <span class="card-subtitle"><i class="bi bi-people"></i> ${teamsStr}</span>
        
        <div class="card-footer-info">
          ${episodesBadge}
          ${progress ? `
            <div class="release-progress-inline" title="Прогрес: ${progress.current} з ${progress.total} сер. (${progress.percent}%)">
              <progress class="release-progress-bar" value="${progress.clampedCurrent}" max="${progress.total}" aria-label="Прогрес релізу: ${progress.current} з ${progress.total} серій (${progress.percent}%)"></progress>
              <span class="release-progress-text mono-num">${progress.current}/${progress.total}</span>
              <span class="release-progress-pct mono-num">${progress.percent}%</span>
            </div>
          ` : ''}
        </div>
      </div>
      <div class="card-list-actions">
        ${renderCardQuickActionButtons('release', release.id, { showQuickIncrement: showQuickInc })}
      </div>
    </a>
  `;
}
