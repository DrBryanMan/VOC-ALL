/**
 * Person Card Component
 */
import { escapeHtml, getWorksWord, BLANK_PIXEL } from './cardUtils.js';

export { getWorksWord };

export function renderPersonCard(person, index) {
  const roles = person.roles || [];
  const rolesBadges = roles.slice(0, 3).map(r => {
    const color = r.toLowerCase().includes('озвуч') || r.toLowerCase().includes('дабер') 
      ? 'blue' 
      : (r.toLowerCase().includes('переклад') ? 'yellow' : 'purple');
    return `<span class="ui-badge ${color}">${escapeHtml(r)}</span>`;
  }).join(' ');

  const teams = Array.isArray(person.teams) ? person.teams : [];
  const totalWorks = person.releases_count || 0;
  const voiced = person.voiced_count || 0;
  const translated = person.translated_count || 0;

  const delaySec = typeof index === 'number' ? Math.min(index * 0.03, 0.3).toFixed(2) : '0';
  const imgDelaySec = typeof index === 'number' ? (Math.min(index * 0.03, 0.3) + 0.04).toFixed(2) : '0.04';

  return `
    <a href="#/person/${person.id}" class="ui-card person-card-center" style="--card-delay: ${delaySec}s; --img-delay: ${imgDelaySec}s;">
      <div class="person-avatar-wrapper">
        ${person.avatar 
          ? `<img class="person-avatar" src="${BLANK_PIXEL}" data-src="${escapeHtml(person.avatar)}" alt="${escapeHtml(person.name)}" loading="lazy" decoding="async" onload="if(this.src&&!this.src.startsWith('data:'))this.classList.add('loaded')" onerror="if(!this.src.startsWith('data:')){this.onerror=null;this.classList.add('loaded');}">`
          : `<i class="bi bi-person person-placeholder-icon"></i>`
        }
      </div>
      <div class="card-content">
        <h3 class="card-title">${escapeHtml(person.name)}</h3>
        ${person.real_name ? `<span class="card-subtitle">${escapeHtml(person.real_name)}</span>` : ''}
        ${person.service_status === 'fallen'
          ? `<span class="person-honor-badge is-fallen"><i class="bi bi-fire"></i> Вічна пошана${person.fallen_date ? ` • <span class="mono-num">${escapeHtml(person.fallen_date)}</span>` : ''}</span>`
          : (person.service_status === 'serving'
            ? `<span class="person-honor-badge is-serving"><i class="bi bi-shield-fill"></i> У лавах ЗСУ</span>`
            : '')
        }
        
        <div class="person-roles-wrap">
          ${rolesBadges || '<span class="ui-badge gray">Учасник</span>'}
        </div>

        ${teams.length ? `
          <div class="person-teams-list">
            ${teams.slice(0, 2).map(t => `
              <span class="person-team-mini-card" title="${escapeHtml(t.name)}">
                ${t.logo 
                  ? `<img src="${escapeHtml(t.logo)}" class="person-team-logo" alt="" loading="lazy">` 
                  : `<i class="bi bi-people-fill person-team-icon-fallback"></i>`
                }
                <span class="person-team-name">${escapeHtml(t.name)}</span>
              </span>
            `).join('')}
            ${teams.length > 2 ? `<span class="person-team-more" title="Ще ${teams.length - 2}">+${teams.length - 2}</span>` : ''}
          </div>
        ` : ''}
        
        <div class="card-footer-info">
          <span><i class="bi bi-collection"></i> <span class="mono-num">${totalWorks}</span> ${getWorksWord(totalWorks)}</span>
          ${voiced > 0 ? `<span><i class="bi bi-mic"></i> <span class="mono-num">${voiced}</span></span>` : ''}
          ${translated > 0 ? `<span><i class="bi bi-translate"></i> <span class="mono-num">${translated}</span></span>` : ''}
        </div>
      </div>
    </a>
  `;
}
