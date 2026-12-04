/**
 * Team Card Component
 * Supports miniature view (default thumbnail) and large view (CPRcatalog style).
 */
import { escapeHtml, resolvePosterUrl, normalizeImagePath, BLANK_PIXEL, getWorksWord, getTitlesWord } from './cardUtils.js';
import { withBase } from '../../helpers/basePath.js';

const NO_POSTER_URL = withBase('images/no-poster.svg');

export function renderTeamCard(team, index) {
  const statusColor = team.status === 'Активна' ? 'green' : (team.status === 'Малоактивна' ? 'yellow' : 'red');
  const types = team.type_team?.join(', ') || '';
  const count = team.releases_count || 0;
  const uniqueTitles = team.unique_titles_count || 0;
  const teamLogo = normalizeImagePath(team.logo);

  const delaySec = typeof index === 'number' ? Math.min(index * 0.03, 0.3).toFixed(2) : '0';
  const imgDelaySec = typeof index === 'number' ? (Math.min(index * 0.03, 0.3) + 0.04).toFixed(2) : '0.04';

  return `
    <a href="#/team/${team.id}" class="ui-card team-card-center" style="--card-delay: ${delaySec}s; --img-delay: ${imgDelaySec}s;">
      <div class="team-logo-wrapper">
        ${teamLogo 
          ? `<img class="team-logo" src="${BLANK_PIXEL}" data-src="${escapeHtml(teamLogo)}" alt="${escapeHtml(team.name)}" loading="lazy" decoding="async" onload="if(this.src&&!this.src.startsWith('data:'))this.classList.add('loaded')" onerror="if(!this.src.startsWith('data:')){this.onerror=null;this.classList.add('loaded');}">`
          : `<i class="bi bi-people team-placeholder-icon"></i>`
        }
      </div>
      <div class="card-content">
        <h3 class="card-title">${escapeHtml(team.name)}</h3>
        <span class="card-subtitle">${escapeHtml(types)}</span>
        
        <div class="card-footer-info">
          <span class="ui-badge ${statusColor}">${escapeHtml(team.status)}</span>
          <span class="team-card-total">
            <span><i class="bi bi-collection"></i> <span class="mono-num">${count}</span> ${getWorksWord(count)}</span>
            ${uniqueTitles > 0 ? `<span>(<span class="mono-num">${uniqueTitles}</span> ${getTitlesWord(uniqueTitles)})</span>` : ''}
          </span>
        </div>
      </div>
    </a>
  `;
}

export function renderTeamCardLarge(team, index) {
  const statusColor = team.status === 'Активна' ? 'green' : (team.status === 'Малоактивна' ? 'yellow' : 'red');
  const count = team.releases_count || 0;
  const uniqueTitles = team.unique_titles_count || 0;
  const foundedYear = team.founded ? new Date(team.founded).getFullYear() : null;
  const typeBadges = [
    ...(team.type_team || []),
    ...(team.type_activity || [])
  ];

  const releases = team.latest_releases || [];
  const teamLogo = normalizeImagePath(team.logo);

  const delaySec = typeof index === 'number' ? Math.min(index * 0.04, 0.3).toFixed(2) : '0';
  const imgDelaySec = typeof index === 'number' ? (Math.min(index * 0.04, 0.3) + 0.04).toFixed(2) : '0.04';

  return `
    <div class="team-card-large" style="--card-delay: ${delaySec}s; --img-delay: ${imgDelaySec}s;">
      <!-- Header -->
      <div class="team-large-header">
        <a href="#/team/${team.id}" class="team-large-logo-wrap" title="${escapeHtml(team.name)}">
          ${teamLogo 
            ? `<img class="team-large-logo" src="${BLANK_PIXEL}" data-src="${escapeHtml(teamLogo)}" alt="${escapeHtml(team.name)}" loading="lazy" decoding="async" onload="if(this.src&&!this.src.startsWith('data:'))this.classList.add('loaded')" onerror="if(!this.src.startsWith('data:')){this.onerror=null;this.classList.add('loaded');}">`
            : `<i class="bi bi-people team-large-placeholder-icon"></i>`
          }
        </a>
        <div class="team-large-info">
          <div class="team-large-title-row">
            <h3 class="team-large-name">
              <a href="#/team/${team.id}">${escapeHtml(team.name)}</a>
            </h3>
            <span class="ui-badge ${statusColor}">${escapeHtml(team.status || 'Невідомо')}</span>
          </div>
          <div class="team-large-badges-row">
            ${typeBadges.map(t => `<span class="team-type-tag">${escapeHtml(t)}</span>`).join('')}
            ${foundedYear ? `<span class="team-founded-tag" title="Рік заснування"><i class="bi bi-calendar3"></i> <span class="mono-num">${foundedYear}</span></span>` : ''}
          </div>
        </div>
      </div>

      <!-- Latest Releases Section -->
      <div class="team-large-releases">
        <h4 class="team-large-section-title"><i class="bi bi-collection-play"></i> Останні релізи</h4>
        <div class="team-large-releases-row">
          ${releases.length ? releases.map(rel => {
            const poster = resolvePosterUrl({ poster: rel.poster });
            const epStr = rel.episodes ? String(rel.episodes).trim() : '';
            const epFormatted = epStr ? `<span class="mono-num">${escapeHtml(epStr)}</span>${epStr.toLowerCase().includes('сер') ? '' : ' сер.'}` : '';

            return `
              <a href="#/release/${rel.id}" class="team-large-release-item" title="${escapeHtml(rel.title)}">
                <div class="team-large-release-poster">
                  ${poster 
                    ? `<img src="${BLANK_PIXEL}" data-src="${escapeHtml(poster)}" alt="${escapeHtml(rel.title)}" loading="lazy" decoding="async" onload="if(this.src&&!this.src.startsWith('data:'))this.classList.add('loaded')" onerror="if(!this.src.startsWith('data:')){this.onerror=null;this.src='${escapeHtml(NO_POSTER_URL)}';this.classList.add('loaded');}">`
                    : `<div class="team-large-poster-placeholder"><i class="bi bi-collection-play"></i></div>`
                  }
                </div>
                <span class="team-large-release-title">${escapeHtml(rel.title)}</span>
                <span class="team-large-release-ep">${epFormatted}</span>
              </a>
            `;
          }).join('') : '<div class="team-large-empty-releases">Релізів поки немає</div>'}
        </div>
      </div>

      <!-- Footer -->
      <div class="team-large-footer">
        <span class="team-large-total">Всього: <strong class="mono-num">${count}</strong> ${getWorksWord(count)}${uniqueTitles > 0 ? ` (<strong class="mono-num">${uniqueTitles}</strong> ${getTitlesWord(uniqueTitles)})` : ''}</span>
        <a href="#/team/${team.id}" class="team-large-details-btn">Перейти до команди <i class="bi bi-chevron-right"></i></a>
      </div>
    </div>
  `;
}
