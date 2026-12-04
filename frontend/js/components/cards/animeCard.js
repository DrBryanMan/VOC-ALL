/**
 * Anime Card Component
 */
import { escapeHtml, resolvePosterUrl, BLANK_PIXEL, renderCardQuickActions } from './cardUtils.js';
import { withBase } from '../../helpers/basePath.js';

const NO_POSTER_URL = withBase('images/no-poster.svg');

export { resolvePosterUrl };

export function renderAnimeCard(anime, index) {
  const posterUrl = resolvePosterUrl(anime);
  const scoreVal = anime.score_mal || anime.score_hikka;
  const score = scoreVal ? `★ <span class="mono-num">${Number(scoreVal).toFixed(2)}</span>` : '';
  const epStr = anime.episodes ? String(anime.episodes).trim() : '';
  const episodesBadge = epStr 
    ? `<span class="card-badge card-badge-episodes" title="Кількість серій"><i class="bi bi-film"></i> <span class="mono-num">${escapeHtml(epStr)}</span>${epStr.toLowerCase().includes('сер') ? '' : ' сер.'}</span>` 
    : '';
  const yearFormat = [anime.format, anime.year ? `<span class="mono-num">${escapeHtml(anime.year)}</span>` : ''].filter(Boolean).join(' • ');
  const releasesCount = anime.releases_count ?? 0;

  let statusBadge = '';
  const rawStatus = (anime.status || '').toLowerCase().trim();
  if (rawStatus === 'ongoing' || rawStatus === 'в процесі' || rawStatus === 'виходить') {
    statusBadge = '<span class="ui-badge blue">Онґоїнґ</span>';
  } else if (rawStatus === 'announced' || rawStatus === 'анонс') {
    statusBadge = '<span class="ui-badge purple">Анонс</span>';
  }

  const delaySec = typeof index === 'number' ? Math.min(index * 0.03, 0.3).toFixed(2) : '0';
  const imgDelaySec = typeof index === 'number' ? (Math.min(index * 0.03, 0.3) + 0.04).toFixed(2) : '0.04';

  return `
    <a href="#/anime/${anime.id}" class="ui-card" style="--card-delay: ${delaySec}s; --img-delay: ${imgDelaySec}s;">
      <div class="card-poster-wrapper">
        ${posterUrl 
          ? `<img class="card-poster" src="${BLANK_PIXEL}" data-src="${escapeHtml(posterUrl)}" alt="${escapeHtml(anime.title)}" loading="lazy" decoding="async" onload="if(this.src&&!this.src.startsWith('data:'))this.classList.add('loaded')" onerror="if(!this.src.startsWith('data:')){this.onerror=null;this.src='${escapeHtml(NO_POSTER_URL)}';this.classList.add('loaded');}">` 
          : `<div class="card-poster-placeholder"><i class="bi bi-card-image"></i></div>`
        }
        <div class="card-badges-top">
          ${score ? `<span class="card-badge card-badge-score">${score}</span>` : '<span></span>'}
          <div class="card-badges-top-right">
            ${renderCardQuickActions('anime', anime.id)}
          </div>
        </div>
        <div class="card-badges-bottom">
          <div class="card-badges-bottom-left">
            ${statusBadge}
            ${episodesBadge}
          </div>
          <div class="card-badges-bottom-right">
            <span class="card-badge card-badge-releases" title="Кількість релізів"><i class="bi bi-collection-play"></i> <span class="mono-num">${releasesCount}</span></span>
          </div>
        </div>
      </div>
      <div class="card-content">
        <h3 class="card-title truncate" title="${escapeHtml(anime.title)}">${escapeHtml(anime.title)}</h3>
        <span class="card-subtitle truncate">${yearFormat || escapeHtml(anime.romaji || '')}</span>
      </div>
    </a>
  `;
}
