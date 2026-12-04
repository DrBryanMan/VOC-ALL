/**
 * Shared Utilities and Modals for Details Views
 */

import { Api } from '../api.js';
import { isOfflineMode } from '../helpers/fallbackClient.js';
import { detectTorrentTracker, filterLegacyDubInfo, formatVoiceCount } from '../helpers/metaOptions.js';
import { isAdminAuthenticated } from '../components/adminAuth.js';
import { createManagedModal, setupModalDismiss } from '../helpers/modalUtils.js';
import { escapeHtml } from '../helpers/html.js';
import { escapeAttr } from '../helpers/formUtils.js';
import { isExcludedLocalPoster, isStaticFallbackHost, withBase } from '../helpers/basePath.js';

export { escapeHtml, escapeAttr };

export const RELATION_TYPE_LABELS = {
  sequel: 'Сиквел',
  prequel: 'Приквел',
  side_story: 'Побічна історія',
  spin_off: 'Спіноф',
  alternative_version: 'Альтернативна версія',
  parent_story: 'Основна історія',
  summary: 'Рекап',
  full_story: 'Повна версія',
  related: 'Пов\'язане',
};

export const RELATION_BADGE_CLASSES = {
  sequel: 'green',
  prequel: 'yellow',
  side_story: 'blue',
  spin_off: 'purple',
  alternative_version: 'blue',
  parent_story: 'blue',
  summary: 'gray',
  full_story: 'green',
  related: 'gray',
};

export const NO_POSTER_URL = withBase('images/no-poster.svg');

export function resolvePosterUrl(rawPath, fallback = NO_POSTER_URL) {
  const safeFallback = withBase(fallback);
  if (!rawPath) return safeFallback;
  const clean = String(rawPath).trim();
  if (!clean) return safeFallback;
  if (clean.startsWith('http://') || clean.startsWith('https://') || clean.startsWith('data:')) {
    return clean;
  }
  if (isStaticFallbackHost() && isExcludedLocalPoster(clean)) {
    return safeFallback;
  }
  return clean.startsWith('/') ? withBase(clean) : withBase(`images/${clean}`);
}

export function formatReadableDate(dateStr, includeTime = false) {
  if (!dateStr) return '';
  try {
    const clean = String(dateStr).trim();
    const d = new Date(clean.includes('T') ? clean : `${clean}T00:00:00`);
    if (isNaN(d.getTime())) return clean;
    if (includeTime && (clean.includes('T') || clean.includes(':'))) {
      const datePart = d.toLocaleDateString('uk-UA', { day: 'numeric', month: 'short', year: 'numeric' });
      const timePart = d.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
      return `${datePart}, ${timePart}`;
    }
    return d.toLocaleDateString('uk-UA', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch (e) {
    return String(dateStr);
  }
}

export function formatDroppedDate(dateStr) {
  if (!dateStr) return '';
  try {
    const clean = String(dateStr).trim();
    const parts = clean.split('T')[0].split('-');
    const d = new Date(clean.includes('T') ? clean : `${clean}T00:00:00`);
    if (isNaN(d.getTime())) return clean;

    const day = parts.length === 3 ? parseInt(parts[2], 10) : d.getDate();
    const year = d.getFullYear();

    if (day === 1) {
      const month = d.toLocaleDateString('uk-UA', { month: 'long' });
      return `${month} <span class="mono-num">${year}</span>`;
    }
    const dayMonth = d.toLocaleDateString('uk-UA', { day: 'numeric', month: 'long' });
    const formattedDayMonth = dayMonth.replace(/^\d+/, (m) => `<span class="mono-num">${m}</span>`);
    return `${formattedDayMonth} <span class="mono-num">${year}</span>`;
  } catch (e) {
    return String(dateStr);
  }
}

export const SEASON_TRANSLATIONS = {
  winter: 'Зима',
  spring: 'Весна',
  summer: 'Літо',
  fall: 'Осінь',
  autumn: 'Осінь',
};

export function getSeasonKey(season) {
  const norm = (season || '').toLowerCase().trim();
  if (norm === 'winter' || norm === 'зима') return 'winter';
  if (norm === 'spring' || norm === 'весна') return 'spring';
  if (norm === 'summer' || norm === 'літо') return 'summer';
  if (norm === 'fall' || norm === 'autumn' || norm === 'осінь') return 'fall';
  return '';
}

export function getSeasonIcon(season) {
  const key = getSeasonKey(season);
  switch (key) {
    case 'winter':
      return `<svg class="season-icon season-icon--winter" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="2" x2="12" y2="22"></line><line x1="2" y1="12" x2="22" y2="12"></line><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"></line><line x1="19.07" y1="4.93" x2="4.93" y2="19.07"></line><polyline points="9 3 12 6 15 3"></polyline><polyline points="9 21 12 18 15 21"></polyline><polyline points="3 9 6 12 3 15"></polyline><polyline points="21 9 18 12 21 15"></polyline></svg>`;
    case 'spring':
      return `<svg class="season-icon season-icon--spring" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5a3 3 0 1 1 5.196 3 3 3 0 1 1 0 6 3 3 0 1 1-5.196 3 3 3 0 1 1-5.196-3 3 3 0 1 1 0-6A3 3 0 0 1 12 5Z"></path><circle cx="12" cy="12" r="2"></circle></svg>`;
    case 'summer':
      return `<svg class="season-icon season-icon--summer" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2"></path><path d="M12 20v2"></path><path d="m4.93 4.93 1.41 1.41"></path><path d="m17.66 17.66 1.41 1.41"></path><path d="M2 12h2"></path><path d="M20 12h2"></path><path d="m6.34 17.66-1.41 1.41"></path><path d="m19.07 4.93-1.41 1.41"></path></svg>`;
    case 'fall':
      return `<svg class="season-icon season-icon--fall" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"></path><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"></path></svg>`;
    default:
      return `<i class="bi bi-calendar-event"></i>`;
  }
}

export function getTitleStatusInfo(status) {
  const norm = (status || '').toLowerCase().trim();
  let statusClass = 'status-default';
  let icon = 'bi-flag-fill';

  if (['finished', 'завершено'].includes(norm)) {
    statusClass = 'status-completed';
    icon = 'bi-check-circle-fill';
  } else if (['ongoing', 'airing', 'releasing', 'виходить', 'в процесі'].includes(norm)) {
    statusClass = 'status-ongoing';
    icon = 'bi-play-circle-fill';
  } else if (['announced', 'not_yet_released', 'анонс'].includes(norm)) {
    statusClass = 'status-planned';
    icon = 'bi-megaphone-fill';
  } else if (['cancelled', 'скасовано', 'закинуто'].includes(norm)) {
    statusClass = 'status-dropped';
    icon = 'bi-x-circle-fill';
  } else if (['paused', 'postponed', 'відкладено', 'призупинено'].includes(norm)) {
    statusClass = 'status-postponed';
    icon = 'bi-pause-circle-fill';
  }

  return { statusClass, icon };
}

export const SOURCE_TRANSLATIONS = {
  manga: 'Манґа',
  '4_koma_manga': '4-кадр. манґа',
  web_manga: 'Веб-манґа',
  novel: 'Ранобе',
  light_novel: 'Ранобе',
  web_novel: 'Веб-новела',
  visual_novel: 'Віз. новела',
  game: 'Гра',
  card_game: 'Картярська',
  original: 'Оригінал',
  other: 'Інше'
};

export const STATUS_TRANSLATIONS = {
  finished: 'Завершено',
  ongoing: 'Виходить',
  airing: 'Виходить',
  releasing: 'Виходить',
  announced: 'Анонс',
  not_yet_released: 'Анонс',
  cancelled: 'Скасовано'
};

export function getReleaseStatusClass(status, isPseudoDropped = false) {
  if (isPseudoDropped) return 'status-dropped is-pseudo-dropped';
  const norm = (status || '').toLowerCase().trim();
  if (norm === 'завершено') return 'status-completed';
  if (norm === 'в процесі' || norm === 'виходить') return 'status-ongoing';
  if (norm === 'анонс') return 'status-planned';
  if (norm === 'відкладено') return 'status-postponed';
  if (norm === 'закинуто') return 'status-dropped';
  if (norm === 'втрачено') return 'status-lost';
  if (norm === 'на перевірку') return 'status-review';
  if (norm === 'субтитровано') return 'status-subtitled';
  return 'status-default';
}

export function getReleaseStatusIcon(status, isPseudoDropped = false) {
  if (isPseudoDropped) {
    const title = escapeAttr(`Псевдо-закинуто: команда неактивна більше року (фактичний статус: ${status || 'В процесі'})`);
    return `<span class="release-status-icon status-dropped is-pseudo-dropped" title="${title}"><i class="bi bi-clock-history"></i></span>`;
  }
  const statusClass = getReleaseStatusClass(status);
  const title = escapeAttr(status || 'Невідомо');
  let icon = 'bi-question-circle';
  switch (statusClass) {
    case 'status-completed':
      icon = 'bi-check-circle-fill';
      break;
    case 'status-ongoing':
      icon = 'bi-play-circle-fill';
      break;
    case 'status-planned':
      icon = 'bi-megaphone-fill';
      break;
    case 'status-postponed':
      icon = 'bi-pause-circle-fill';
      break;
    case 'status-dropped':
      icon = 'bi-x-circle-fill';
      break;
    case 'status-lost':
      icon = 'bi-slash-circle-fill';
      break;
    case 'status-review':
      icon = 'bi-hourglass-split';
      break;
    case 'status-subtitled':
      icon = 'bi-card-text';
      break;
  }
  return `<span class="release-status-icon ${statusClass}" title="${title}"><i class="bi ${icon}"></i></span>`;
}

export function getDubInfoBadge(dubInfo, voiceCount = 0) {
  const cleaned = filterLegacyDubInfo(dubInfo);
  const vc = Number(voiceCount) || 0;
  if (vc <= 0 && !cleaned.length) return '';

  const parts = [];
  if (vc > 0) parts.push(formatVoiceCount(vc));
  if (cleaned.length) parts.push(...cleaned);
  const fullText = parts.join(', ');

  if (vc > 0) {
    return `<span class="dub-tag" title="Озвучення: ${escapeHtml(fullText)}">х<span class="mono-num">${vc}</span></span>`;
  }

  const text = cleaned.join(', ');
  let short = text;
  const match = text.match(/х\s*(\d+)/i) || text.match(/(\d+)\s*голос/i);
  if (match) {
    short = `х${match[1]}`;
  } else if (text.toLowerCase().includes('багато')) {
    short = 'Багато';
  } else if (text.toLowerCase().includes('дво')) {
    short = 'х2';
  } else if (text.toLowerCase().includes('одно')) {
    short = 'х1';
  }
  return `<span class="dub-tag" title="Озвучення: ${escapeHtml(text)}">${escapeHtml(short)}</span>`;
}

export function getSubInfoBadge(subInfo) {
  if (!subInfo || !subInfo.length) return '';
  const filtered = subInfo.filter(s => s !== 'Відсутні');
  if (!filtered.length) return '';
  const text = filtered.join(', ');
  let short = text;
  const hasSoft = filtered.some(s => s.toLowerCase().includes('софт'));
  const hasHard = filtered.some(s => s.toLowerCase().includes('гард') || s.toLowerCase().includes('хард'));
  if (hasSoft && hasHard) {
    short = 'Софт/Гард';
  } else if (hasSoft) {
    short = 'Софт';
  } else if (hasHard) {
    short = 'Гард';
  } else if (filtered.some(s => s.toLowerCase().includes('субтитр'))) {
    short = 'Суб';
  }
  return `
    <span class="release-meta-chip" title="Субтитри: ${escapeHtml(text)}">
      <i class="bi bi-badge-cc"></i>
      <span>${escapeHtml(short)}</span>
    </span>
  `;
}

export function renderSubTeamTags(subTeams) {
  if (!subTeams || !subTeams.length) return '';

  const hasCollab = subTeams.some(t => t.is_collab);
  const teamsToRender = hasCollab
    ? subTeams.filter(t => !t.is_collab)
    : subTeams;
  const finalSubTeams = teamsToRender.length > 0 ? teamsToRender : subTeams;

  const collabNames = hasCollab
    ? subTeams.filter(c => c.is_collab).map(c => c.name).join(', ')
    : '';

  return finalSubTeams.map(t => {
    const tooltip = collabNames
      ? `Саби від: ${escapeAttr(t.name)} (у співпраці з ${escapeAttr(collabNames)})`
      : `Саби від: ${escapeAttr(t.name)}`;

    const collabIcon = hasCollab
      ? `<i class="bi bi-stars sub-team-collab-icon" title="У співпраці з ${escapeAttr(collabNames)}"></i>`
      : '';

    return `
      <a href="#/team/${t.id}" class="release-team-tag sub-team-tag ${hasCollab ? 'has-collab' : ''}" title="${tooltip}">
        <i class="bi bi-badge-cc"></i>
        <span>Саби: ${escapeHtml(t.name)}</span>
        ${collabIcon}
      </a>
    `;
  }).join('');
}

export function getWatchSourceIcon(sourceName) {
  const lower = (sourceName || '').toLowerCase();
  if (lower.includes('толока') || lower.includes('toloka')) {
    return 'bi-magnet';
  }
  if (lower.includes('утопія') || lower.includes('utopia')) {
    return 'bi-hdd-network';
  }
  if (lower.includes('торент') || lower.includes('torrent')) {
    return 'bi-download';
  }
  if (lower.includes('тґ') || lower.includes('телеграм') || lower.includes('telegram')) {
    return 'bi-telegram';
  }
  if (lower.includes('анітюб') || lower.includes('anitube')) {
    return 'bi-box-arrow-up-right';
  }
  if (lower.includes('уафлікс') || lower.includes('uaflix')) {
    return 'bi-play-btn-fill';
  }
  if (lower.includes('ютюб') || lower.includes('ютуб') || lower.includes('youtube')) {
    return 'bi-youtube';
  }
  if (lower.includes('драйв') || lower.includes('drive')) {
    return 'bi-google-play';
  }
  if (lower.includes('мікай') || lower.includes('mikai')) {
    return 'bi-play-btn';
  }
  if (lower.includes('сайт')) {
    return 'bi-globe';
  }
  if (lower.includes('netflix')) {
    return 'bi-display';
  }
  if (lower.includes('fex')) {
    return 'bi-cloud-arrow-down';
  }
  if (lower.includes('megogo')) {
    return 'bi-collection-play';
  }
  if (lower.includes('sweet')) {
    return 'bi-tv-fill';
  }
  return 'bi-play-circle';
}

export function isTorrentSourceName(name) {
  const lower = (name || '').toLowerCase();
  return lower.includes('толок') || lower.includes('toloka') ||
         lower.includes('утопі') || lower.includes('utopia') ||
         lower.includes('торент') || lower.includes('torrent');
}

export function getReleaseSources(rel) {
  if (!rel) return [];

  const rawSources = Array.isArray(rel.were_watch) ? rel.were_watch : [];
  const sourcesMap = new Map();

  // 1. Process sources from were_watch
  for (const s of rawSources) {
    const name = (typeof s === 'string' ? s : s?.name || '').trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (!sourcesMap.has(key)) {
      sourcesMap.set(key, {
        name,
        color: (typeof s === 'object' && s?.color) ? s.color : null,
      });
    }
  }

  // 2. Count torrents
  const torrentLinks = Array.isArray(rel.torrent_links) ? rel.torrent_links : [];
  const totalTorrents = torrentLinks.length;

  const hasTorrentSource = Array.from(sourcesMap.keys()).some(k => isTorrentSourceName(k));

  // If there are torrent links, but no torrent source in were_watch, add detected tracker or generic 'Торент'
  if (totalTorrents > 0 && !hasTorrentSource) {
    let trackerName = 'Торент';
    for (const t of torrentLinks) {
      const detected = detectTorrentTracker(t.href, t.text);
      if (detected && detected.name) {
        trackerName = detected.name;
        break;
      }
    }
    const key = trackerName.toLowerCase();
    if (!sourcesMap.has(key)) {
      sourcesMap.set(key, { name: trackerName });
    }
  }

  // 3. Fallbacks for fexlink and sitelink if not present in were_watch
  if (rel.fexlink && !sourcesMap.has('fex')) {
    sourcesMap.set('fex', { name: 'FEX' });
  }
  if (rel.sitelink && !sourcesMap.has('сайт') && !sourcesMap.has('site')) {
    sourcesMap.set('сайт', { name: 'Сайт' });
  }

  // 4. Assign torrent count to torrent sources
  const result = [];
  for (const item of sourcesMap.values()) {
    const isTor = isTorrentSourceName(item.name);
    let count = null;
    if (isTor && totalTorrents > 0) {
      const lower = item.name.toLowerCase();
      if (lower.includes('толок') || lower.includes('toloka')) {
        const tolokaCount = torrentLinks.filter(t => detectTorrentTracker(t.href, t.text).id === 'toloka').length;
        count = tolokaCount > 0 ? tolokaCount : totalTorrents;
      } else if (lower.includes('утопі') || lower.includes('utopia')) {
        const utopiaCount = torrentLinks.filter(t => detectTorrentTracker(t.href, t.text).id === 'utopia').length;
        count = utopiaCount > 0 ? utopiaCount : totalTorrents;
      } else {
        count = totalTorrents;
      }
    }

    result.push({
      name: item.name,
      color: item.color,
      isTorrent: isTor,
      torrentCount: count,
      icon: getWatchSourceIcon(item.name),
    });
  }

  return result;
}

export function renderWatchSourceIcons(rel) {
  const sources = getReleaseSources(rel);
  if (!sources.length) return '';

  const chips = sources.map(source => {
    const hasCount = source.torrentCount !== null && source.torrentCount !== undefined && source.torrentCount > 0;
    const countHtml = hasCount
      ? ` <span class="release-source-count mono-num">${source.torrentCount}</span>`
      : '';
    const titleAttr = hasCount
      ? `Джерело: ${escapeAttr(source.name)} (торентів: ${source.torrentCount})`
      : `Джерело: ${escapeAttr(source.name)}`;

    return `<span class="release-source-chip" title="${titleAttr}"><i class="bi ${source.icon}"></i><span class="release-source-name">${escapeHtml(source.name)}</span>${countHtml}</span>`;
  });

  return `<div class="release-sources-strip">${chips.join('')}</div>`;
}

export function formatPostersCount(count) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) {
    return `${count} постер`;
  }
  if ([2, 3, 4].includes(mod10) && ![12, 13, 14].includes(mod100)) {
    return `${count} постери`;
  }
  return `${count} постерів`;
}

export function openPostersGalleryModal(anime, posterList, initialIdx = 0) {
  if (!posterList || posterList.length === 0) return;

  const existing = document.getElementById('postersGalleryModal');
  if (existing) existing.remove();

  let activeIndex = (initialIdx >= 0 && initialIdx < posterList.length) ? initialIdx : 0;

  const modal = document.createElement('dialog');
  modal.id = 'postersGalleryModal';
  modal.className = 'photos-viewer-dialog';

  modal.innerHTML = `
    <div class="photos-viewer-topbar">
      <div class="photos-viewer-topbar-col photos-viewer-topbar-left">
        <div class="photos-viewer-header-info">
          <i class="bi bi-images photos-viewer-icon"></i>
          <div class="photos-viewer-title-wrap">
            <span class="photos-viewer-title" title="${escapeHtml(anime.title)}">${escapeHtml(anime.title)}</span>
            <span class="photos-viewer-subtitle" id="photosViewerSubtitle">Галерея локалізованих постерів</span>
          </div>
        </div>
      </div>

      <div class="photos-viewer-topbar-col photos-viewer-topbar-center">
        <div class="photos-viewer-counter">
          <span class="mono-num" id="photosCurrentIdx">${activeIndex + 1}</span>
          <span class="photos-counter-sep">/</span>
          <span class="mono-num" id="photosTotalCount">${posterList.length}</span>
        </div>
      </div>

      <div class="photos-viewer-topbar-col photos-viewer-topbar-right">
        <button type="button" class="photos-viewer-close-btn" id="photosCloseBtn" title="Закрити (Esc)">
          <i class="bi bi-x-lg"></i>
        </button>
      </div>
    </div>

    <div class="photos-viewer-stage">
      <button type="button" class="photos-nav-arrow photos-prev-btn" id="photosPrevBtn" title="Попередній (←)">
        <i class="bi bi-chevron-left"></i>
      </button>

      <div class="photos-image-stage-wrap">
        <img id="photosActiveImg" class="photos-active-img" src="" alt="${escapeHtml(anime.title)}">
      </div>

      <button type="button" class="photos-nav-arrow photos-next-btn" id="photosNextBtn" title="Наступний (→)">
        <i class="bi bi-chevron-right"></i>
      </button>
    </div>

    <div class="photos-viewer-bottom">
      <div class="photos-meta-strip" id="photosMetaStrip"></div>
      <div class="photos-carousel-strip" id="photosCarouselStrip">
        ${posterList.map((p, idx) => {
          const pUrl = resolvePosterUrl(p.file_path);
          return `
            <button type="button" class="photos-thumb-item ${idx === activeIndex ? 'active' : ''}" data-index="${idx}" title="${escapeHtml(p.filename || '')}">
              <img src="${escapeHtml(pUrl)}" alt="" loading="lazy">
            </button>
          `;
        }).join('')}
      </div>
    </div>
  `;

  document.body.appendChild(modal);

  const activeImg = modal.querySelector('#photosActiveImg');
  const currentIdxEl = modal.querySelector('#photosCurrentIdx');
  const subtitleEl = modal.querySelector('#photosViewerSubtitle');
  const metaStrip = modal.querySelector('#photosMetaStrip');
  const carouselStrip = modal.querySelector('#photosCarouselStrip');
  const prevBtn = modal.querySelector('#photosPrevBtn');
  const nextBtn = modal.querySelector('#photosNextBtn');
  const closeBtn = modal.querySelector('#photosCloseBtn');

  function renderPoster(index) {
    if (index < 0) index = posterList.length - 1;
    if (index >= posterList.length) index = 0;
    activeIndex = index;

    const poster = posterList[activeIndex];
    const url = resolvePosterUrl(poster.file_path);

    activeImg.src = url;
    currentIdxEl.textContent = activeIndex + 1;

    // Update active thumb
    carouselStrip.querySelectorAll('.photos-thumb-item').forEach((btn, idx) => {
      btn.classList.toggle('active', idx === activeIndex);
      if (idx === activeIndex) {
        btn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
      }
    });

    // Update topbar subtitle with author/team info
    if (subtitleEl) {
      const subParts = [];
      if (poster.author) subParts.push(`Автор: ${escapeHtml(poster.author)}`);
      if (poster.team) subParts.push(`Команда: ${escapeHtml(poster.team)}`);
      if (poster.release_title) subParts.push(`Реліз: ${escapeHtml(poster.release_title)}`);
      if (subParts.length > 0) {
        subtitleEl.innerHTML = subParts.join(' • ');
        subtitleEl.title = subParts.join(' • ');
      } else {
        subtitleEl.textContent = 'Галерея локалізованих постерів';
        subtitleEl.title = '';
      }
    }

    // Update meta strip with complete poster details
    const metaParts = [];
    if (poster.author) {
      metaParts.push(`<span class="photos-meta-item" title="Автор постера"><i class="bi bi-person-fill"></i> <span>${escapeHtml(poster.author)}</span></span>`);
    }
    if (poster.team) {
      metaParts.push(`<span class="photos-meta-item" title="Команда"><i class="bi bi-people-fill"></i> <span>${escapeHtml(poster.team)}</span></span>`);
    }
    if (poster.release_title) {
      metaParts.push(`<span class="photos-meta-item" title="Прив'язаний реліз"><i class="bi bi-disc"></i> <span>${escapeHtml(poster.release_title)}</span></span>`);
    }
    if (poster.category) {
      const catText = poster.subcategory ? `${poster.category} (${poster.subcategory})` : poster.category;
      metaParts.push(`<span class="photos-meta-item photos-meta-category" title="Категорія"><i class="bi bi-tag-fill"></i> <span>${escapeHtml(catText)}</span></span>`);
    }
    if (poster.is_main) {
      metaParts.push(`<span class="photos-badge-main" title="Основний постер тайтлу"><i class="bi bi-star-fill"></i> <span>Основний</span></span>`);
    }
    if (poster.is_release_main) {
      metaParts.push(`<span class="photos-badge-main" style="background:var(--accent-secondary, #3b82f6);" title="Фолбек-постер релізу"><i class="bi bi-star-half"></i> <span>Реліз</span></span>`);
    }
    metaStrip.innerHTML = metaParts.join('');
  }

  // Initial render
  renderPoster(activeIndex);

  // Handlers
  prevBtn.addEventListener('click', () => renderPoster(activeIndex - 1));
  nextBtn.addEventListener('click', () => renderPoster(activeIndex + 1));

  carouselStrip.addEventListener('click', (e) => {
    const thumb = e.target.closest('.photos-thumb-item');
    if (thumb) {
      const idx = parseInt(thumb.dataset.index, 10);
      if (!isNaN(idx)) renderPoster(idx);
    }
  });

  // Swipe support for touch screens
  let touchStartX = 0;
  let touchStartY = 0;
  modal.addEventListener('touchstart', (e) => {
    if (e.changedTouches && e.changedTouches[0]) {
      touchStartX = e.changedTouches[0].screenX;
      touchStartY = e.changedTouches[0].screenY;
    }
  }, { passive: true });

  modal.addEventListener('touchend', (e) => {
    if (e.changedTouches && e.changedTouches[0]) {
      const touchEndX = e.changedTouches[0].screenX;
      const touchEndY = e.changedTouches[0].screenY;
      const diffX = touchEndX - touchStartX;
      const diffY = touchEndY - touchStartY;
      if (Math.abs(diffX) > 40 && Math.abs(diffX) > Math.abs(diffY)) {
        if (diffX < 0) {
          renderPoster(activeIndex + 1);
        } else {
          renderPoster(activeIndex - 1);
        }
      }
    }
  }, { passive: true });

  const handleKeyDown = (e) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      renderPoster(activeIndex - 1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      renderPoster(activeIndex + 1);
    } else if (e.key === 'Escape') {
      closeGallery();
    }
  };

  const closeGallery = () => {
    window.removeEventListener('keydown', handleKeyDown);
    if (modal.open) {
      modal.close();
    }
    modal.remove();
  };

  closeBtn.addEventListener('click', closeGallery);
  modal.addEventListener('cancel', closeGallery);

  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      closeGallery();
    }
  });

  window.addEventListener('keydown', handleKeyDown);

  if (typeof modal.showModal === 'function') {
    modal.showModal();
  } else {
    modal.setAttribute('open', '');
  }
}

const _AVG_COLOR_STORAGE_KEY = 'voc_all_avg_color_cache_v1';
const _MAX_AVERAGE_COLOR_CACHE = 200;
const _averageColorCache = new Map();
const _averageColorPending = new Map();
let _averageColorCacheHydrated = false;

function hydrateAverageColorCache() {
  if (_averageColorCacheHydrated) return;
  _averageColorCacheHydrated = true;
  if (typeof window === 'undefined' || !window.sessionStorage) return;

  try {
    const raw = window.sessionStorage.getItem(_AVG_COLOR_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return;

    for (const [key, val] of Object.entries(parsed)) {
      if (
        val &&
        Number.isFinite(val.r) &&
        Number.isFinite(val.g) &&
        Number.isFinite(val.b)
      ) {
        _averageColorCache.set(key, {
          r: Math.max(0, Math.min(255, Math.round(val.r))),
          g: Math.max(0, Math.min(255, Math.round(val.g))),
          b: Math.max(0, Math.min(255, Math.round(val.b))),
        });
      }
      if (_averageColorCache.size >= _MAX_AVERAGE_COLOR_CACHE) break;
    }
  } catch {
    // Ignore restricted/corrupt sessionStorage gracefully
  }
}

function getCachedAverageColor(imageUrl) {
  hydrateAverageColorCache();
  if (!_averageColorCache.has(imageUrl)) return null;
  const cached = _averageColorCache.get(imageUrl);
  // Refresh LRU insertion order
  _averageColorCache.delete(imageUrl);
  _averageColorCache.set(imageUrl, cached);
  return cached;
}

function setCachedAverageColor(imageUrl, rgb) {
  hydrateAverageColorCache();
  if (_averageColorCache.has(imageUrl)) {
    _averageColorCache.delete(imageUrl);
  } else if (_averageColorCache.size >= _MAX_AVERAGE_COLOR_CACHE) {
    const oldestKey = _averageColorCache.keys().next().value;
    _averageColorCache.delete(oldestKey);
  }
  _averageColorCache.set(imageUrl, rgb);

  if (typeof window === 'undefined' || !window.sessionStorage) return;
  try {
    window.sessionStorage.setItem(
      _AVG_COLOR_STORAGE_KEY,
      JSON.stringify(Object.fromEntries(_averageColorCache))
    );
  } catch {
    // Ignore storage quota / private mode restrictions
  }
}

function resolveCorsSafeImageUrl(imageUrl) {
  if (!imageUrl) return '';
  try {
    const parsed = new URL(imageUrl, window.location.origin);
    if (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'cdn.hikka.io' &&
      !isOfflineMode()
    ) {
      return `/api/v1/posters/proxy?url=${encodeURIComponent(parsed.href)}`;
    }
  } catch {
    // Keep original URL when URL parsing is not applicable
  }
  return imageUrl;
}

function normalizePosterShadowRgb({ r, g, b }) {
  const maxCh = Math.max(r, g, b);
  if (maxCh < 16) return null;

  // Lift very dark poster averages slightly so ambient shadow stays legible on dark surfaces
  const minVisibleFloor = 104;
  if (maxCh < minVisibleFloor) {
    const scale = Math.min(2.6, minVisibleFloor / maxCh);
    return {
      r: Math.min(255, Math.round(r * scale)),
      g: Math.min(255, Math.round(g * scale)),
      b: Math.min(255, Math.round(b * scale)),
    };
  }

  return { r, g, b };
}

/**
 * Extracts the average / dominant color from an image using an offscreen canvas.
 * Weighs saturated pixels higher to produce a vibrant tint rather than dull gray.
 */
export function extractAverageColor(imageUrl) {
  if (!imageUrl) return Promise.resolve(null);

  const cached = getCachedAverageColor(imageUrl);
  if (cached) {
    return Promise.resolve(cached);
  }
  if (_averageColorPending.has(imageUrl)) {
    return _averageColorPending.get(imageUrl);
  }

  const safeUrl = resolveCorsSafeImageUrl(imageUrl);

  const task = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'Anonymous';

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const size = 32;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(null);

        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        let rSum = 0, gSum = 0, bSum = 0, totalWeight = 0;

        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a < 80) continue; // Ignore mostly transparent pixels

          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];

          // Boost colorful pixels over pure dark/light neutral pixels
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const delta = max - min;
          const saturation = max === 0 ? 0 : delta / max;

          const weight = 0.5 + saturation * 2.5;

          rSum += r * weight;
          gSum += g * weight;
          bSum += b * weight;
          totalWeight += weight;
        }

        if (totalWeight === 0) return resolve(null);

        const result = {
          r: Math.round(rSum / totalWeight),
          g: Math.round(gSum / totalWeight),
          b: Math.round(bSum / totalWeight)
        };

        setCachedAverageColor(imageUrl, result);
        resolve(result);
      } catch (err) {
        resolve(null);
      }
    };

    img.onerror = () => resolve(null);
    img.src = safeUrl;
  }).finally(() => {
    _averageColorPending.delete(imageUrl);
  });

  _averageColorPending.set(imageUrl, task);
  return task;
}

/**
 * Applies an ambient colored box-shadow token based on the poster's average color.
 * @param {HTMLElement|null} wrapperEl
 * @param {string} imageUrl
 * @param {{ isStale?: () => boolean }} [options]
 * @returns {Promise<void>}
 */
export async function applyPosterAmbientShadow(wrapperEl, imageUrl, options = {}) {
  if (!wrapperEl || !imageUrl) return;

  const avg = getCachedAverageColor(imageUrl) || await extractAverageColor(imageUrl);
  if (!avg || !wrapperEl.isConnected || options?.isStale?.()) return;

  const normalized = normalizePosterShadowRgb(avg);
  if (!normalized) return;

  wrapperEl.style.setProperty('--poster-shadow-rgb', `${normalized.r}, ${normalized.g}, ${normalized.b}`);
  wrapperEl.classList.add('has-poster-shadow');
}

export function getFormatCategory(format) {
  if (!format) return 'other';
  const f = format.trim().toLowerCase();
  if (f === 'тб' || f.includes('серіал') || f === 'tv') {
    return 'tv';
  }
  if (f === 'фільм' || f.includes('фільм') || f === 'movie') {
    return 'movie';
  }
  if (
    f === 'ова' || f === 'ova' ||
    f === 'ома' || f === 'ona' ||
    f === 'спешл' || f.includes('спешл') || f === 'special'
  ) {
    return 'special_ova';
  }
  return 'other';
}

const FRANCHISE_FORMAT_GROUPS = [
  { id: 'tv', title: 'ТБ-серіали', icon: 'bi-tv' },
  { id: 'movie', title: 'Фільми', icon: 'bi-film' },
  { id: 'special_ova', title: 'Спешли та ОВА', icon: 'bi-collection-play' },
  { id: 'other', title: 'Інше', icon: 'bi-three-dots' },
];

function renderFranchiseTimelineItem(t, idx, currentAnimeId, relMap = null) {
  const isCurrent = currentAnimeId && (String(t.id) === String(currentAnimeId));
  const posterUrl = resolvePosterUrl(t.poster || t.hikka_poster || t.cover);
  const relType = isCurrent ? 'current' : (relMap?.get(String(t.id)) || t.relation_type || 'related');
  const relLabel = isCurrent ? 'Поточний тайтл' : (RELATION_TYPE_LABELS[relType] || 'Пов\'язане');
  return `
    <div class="franchise-timeline-item ${isCurrent ? 'is-current' : ''}">
      <span class="timeline-step mono-num">${idx + 1}</span>
      <div class="franchise-title-card">
        <a href="#/anime/${t.id}" class="franchise-card-poster-link">
          <img src="${escapeHtml(posterUrl)}" alt="${escapeHtml(t.title)}" class="franchise-card-poster" loading="lazy" onerror="this.onerror=null;this.src='${escapeHtml(NO_POSTER_URL)}';">
        </a>
        <div class="franchise-card-details">
          <div class="franchise-card-heading">
            <a href="#/anime/${t.id}" class="franchise-card-title-link">${escapeHtml(t.title)}</a>
            ${isCurrent
              ? '<span class="current-title-badge">Поточний тайтл</span>'
              : `<span class="franchise-relation-badge relation-type-${escapeHtml(relType)}">${escapeHtml(relLabel)}</span>`
            }
          </div>
          <div class="franchise-card-meta">
            ${t.format ? `<span class="relation-meta-format">${escapeHtml(t.format)}</span>` : ''}
            ${t.year ? `<span class="relation-meta-year mono-num">${escapeHtml(t.year)}</span>` : ''}
            ${t.episodes ? `<span class="relation-meta-episodes"><span class="mono-num">${escapeHtml(t.episodes)}</span> еп.</span>` : ''}
            <span class="relation-meta-releases" title="Кількість релізів команд">
              <i class="bi bi-collection-play"></i>
              <span class="mono-num">${t.releases_count}</span> реліз(ів)
            </span>
          </div>
        </div>
      </div>
    </div>
  `;
}

/**
 * Interactive Franchise Modal showing chronological list of all titles.
 */
export async function openFranchiseModal(franchiseId, currentAnimeId = null, currentAnimeRelations = null) {
  const modal = createManagedModal('franchiseModal', 'ui-dialog franchise-modal');

  modal.innerHTML = `
    <div class="franchise-modal-content">
      <div class="franchise-modal-header">
        <div class="franchise-header-title-box">
          <i class="bi bi-collection"></i>
          <h3 class="franchise-modal-title">Завантаження франшизи...</h3>
        </div>
        <button type="button" class="franchise-modal-close-btn" id="closeFranchiseModalBtn" aria-label="Закрити">
          <i class="bi bi-x-lg"></i>
        </button>
      </div>
      <div class="franchise-modal-body">
        <div class="ui-spinner spinner-center"></div>
      </div>
    </div>
  `;

  if (typeof modal.showModal === 'function') {
    modal.showModal();
  } else {
    modal.setAttribute('open', '');
  }

  const { forceClose } = setupModalDismiss(modal, {
    closeButtons: ['#closeFranchiseModalBtn'],
  });

  try {
    const data = await Api.getFranchiseDetail(franchiseId);
    const titles = data.titles || [];
    const isAdmin = isAdminAuthenticated();

    let relationsToCheck = Array.isArray(currentAnimeRelations) ? currentAnimeRelations : null;
    if (currentAnimeId && !relationsToCheck) {
      try {
        const freshAnime = await Api.getAnimeDetail(currentAnimeId);
        relationsToCheck = freshAnime.relations || [];
      } catch (_) {
        relationsToCheck = [];
      }
    }
    const relMap = new Map(
      (relationsToCheck || []).map(r => [String(r.id), r.relation_type])
    );

    // Check for unlinked relations of currentAnimeId
    let unlinkedRelations = [];
    if (isAdmin && currentAnimeId) {
      const existingIds = new Set(titles.map(t => String(t.id)));
      unlinkedRelations = (relationsToCheck || []).filter(r => !existingIds.has(String(r.id)));
    }

    let adminSyncHtml = '';
    if (isAdmin && unlinkedRelations.length > 0) {
      adminSyncHtml = `
        <div class="franchise-admin-sync-bar" id="franchiseAdminSyncBar">
          <div class="franchise-sync-info">
            <i class="bi bi-diagram-3"></i>
            <span>Знайдено <strong class="mono-num">${unlinkedRelations.length}</strong> пов'язаних тайтлів, які ще не додано до цієї франшизи.</span>
          </div>
          <button type="button" class="ui-btn primary btn-sm" id="syncFranchiseRelationsBtn">
            <i class="bi bi-plus-circle"></i>
            <span>Додати всі зв'язки (<span class="mono-num">${unlinkedRelations.length}</span>) до франшизи</span>
          </button>
        </div>
      `;
    }

    const uniqueCategories = new Set(titles.map(t => getFormatCategory(t.format)));
    const hasMultipleFormats = uniqueCategories.size > 1;

    let timelineHtml = '';
    if (!hasMultipleFormats) {
      timelineHtml = `
        <div class="franchise-titles-timeline">
          ${titles.map((t, idx) => renderFranchiseTimelineItem(t, idx, currentAnimeId, relMap)).join('')}
        </div>
      `;
    } else {
      timelineHtml = FRANCHISE_FORMAT_GROUPS.map(group => {
        const groupTitles = titles.filter(t => getFormatCategory(t.format) === group.id);
        if (!groupTitles.length) return '';
        return `
          <div class="franchise-format-group">
            <div class="franchise-format-header">
              <div class="franchise-format-header-title">
                <i class="bi ${group.icon}"></i>
                <span>${escapeHtml(group.title)}</span>
              </div>
              <span class="franchise-format-badge"><span class="mono-num">${groupTitles.length}</span></span>
            </div>
            <div class="franchise-titles-timeline">
              ${groupTitles.map((t, idx) => renderFranchiseTimelineItem(t, idx, currentAnimeId, relMap)).join('')}
            </div>
          </div>
        `;
      }).join('');
    }

    const subtitleText = hasMultipleFormats
      ? `<span class="mono-num">${titles.length}</span> частин у франшизі (розділено за форматами)`
      : `<span class="mono-num">${titles.length}</span> частин у хронологічному порядку`;

    modal.innerHTML = `
      <div class="franchise-modal-content">
        <div class="franchise-modal-header">
          <div class="franchise-header-title-box">
            <i class="bi bi-collection"></i>
            <div style="flex: 1; min-width: 0;">
              <div class="franchise-title-row">
                <h3 class="franchise-modal-title" id="franchiseModalTitle">${escapeHtml(data.name)}</h3>
                ${isAdmin ? `
                  <button type="button" class="franchise-title-edit-btn" id="editFranchiseModalBtn" title="Редагувати назву франшизи">
                    <i class="bi bi-pencil"></i>
                  </button>
                ` : ''}
              </div>
              ${isAdmin ? `
                <div class="franchise-rename-inline-box" id="franchiseModalRenameBox" style="display: none; margin: 4px 0 6px 0;">
                  <input type="text" id="franchiseModalRenameInput" class="ui-input small" value="${escapeAttr(data.name)}" style="flex: 1;">
                  <button type="button" class="ui-btn primary small" id="saveFranchiseModalRenameBtn"><i class="bi bi-check2"></i></button>
                  <button type="button" class="ui-btn small" id="cancelFranchiseModalRenameBtn"><i class="bi bi-x-lg"></i></button>
                </div>
              ` : ''}
              <span class="franchise-modal-subtitle">${subtitleText}</span>
            </div>
          </div>
          <button type="button" class="franchise-modal-close-btn" id="closeFranchiseModalBtn" aria-label="Закрити">
            <i class="bi bi-x-lg"></i>
          </button>
        </div>
        <div class="franchise-modal-body">
          ${adminSyncHtml}
          ${timelineHtml}
        </div>
      </div>
    `;

    modal.querySelector('#closeFranchiseModalBtn')?.addEventListener('click', () => forceClose());

    if (isAdmin) {
      const editBtn = modal.querySelector('#editFranchiseModalBtn');
      const renameBox = modal.querySelector('#franchiseModalRenameBox');
      const renameInput = modal.querySelector('#franchiseModalRenameInput');
      const saveBtn = modal.querySelector('#saveFranchiseModalRenameBtn');
      const cancelBtn = modal.querySelector('#cancelFranchiseModalRenameBtn');
      const titleEl = modal.querySelector('#franchiseModalTitle');

      const closeRename = () => {
        if (renameBox) renameBox.style.display = 'none';
        if (titleEl) titleEl.style.display = '';
        if (editBtn) editBtn.style.display = 'inline-flex';
      };

      editBtn?.addEventListener('click', () => {
        if (titleEl) titleEl.style.display = 'none';
        if (editBtn) editBtn.style.display = 'none';
        if (renameBox) {
          renameBox.style.display = 'flex';
          if (renameInput) {
            renameInput.value = data.name;
            renameInput.focus();
            renameInput.select();
          }
        }
      });

      cancelBtn?.addEventListener('click', closeRename);

      const doSaveRename = async () => {
        const newName = renameInput ? renameInput.value.trim() : '';
        if (!newName) return;
        if (newName === data.name) {
          closeRename();
          return;
        }
        try {
          if (saveBtn) saveBtn.disabled = true;
          const { showToast } = await import('../components/animeForm.js');
          await Api.adminUpdateFranchise(franchiseId, { name: newName });
          data.name = newName;
          if (titleEl) titleEl.textContent = newName;
          showToast(`Назву франшизи змінено на «${newName}»!`, 'success');
          const pagePillName = document.querySelector('#viewFranchiseBtn .franchise-name');
          if (pagePillName) pagePillName.textContent = newName;
          closeRename();
        } catch (err) {
          const { showToast } = await import('../components/animeForm.js');
          showToast(`Помилка: ${err.message}`, 'error');
        } finally {
          if (saveBtn) saveBtn.disabled = false;
        }
      };

      saveBtn?.addEventListener('click', doSaveRename);
      renameInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          doSaveRename();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          closeRename();
        }
      });
    }
    modal.querySelectorAll('.franchise-title-card a').forEach(a => {
      a.addEventListener('click', () => forceClose());
    });

    const syncBtn = modal.querySelector('#syncFranchiseRelationsBtn');
    if (syncBtn) {
      syncBtn.addEventListener('click', async () => {
        try {
          syncBtn.disabled = true;
          syncBtn.innerHTML = '<span class="ui-spinner spinner-inline"></span> Додавання...';
          const { showToast } = await import('../components/animeForm.js');
          const res = await Api.adminSyncAnimeRelationsToFranchise(currentAnimeId, franchiseId);
          showToast(`Успішно додано ${res.linked_title_ids?.length || unlinkedRelations.length} тайтлів до франшизи!`, 'success');

          // Update title page franchise badge count if present
          const pagePillCount = document.querySelector('#viewFranchiseBtn .franchise-count-badge .mono-num');
          if (pagePillCount && res.franchise?.titles?.length) {
            pagePillCount.textContent = res.franchise.titles.length;
          }

          // Reload modal content with updated franchise
          await openFranchiseModal(franchiseId, currentAnimeId, currentAnimeRelations);
        } catch (err) {
          const { showToast } = await import('../components/animeForm.js');
          showToast(`Помилка: ${err.message}`, 'error');
          syncBtn.disabled = false;
          syncBtn.innerHTML = '<i class="bi bi-exclamation-triangle"></i> Помилка';
        }
      });
    }
  } catch (err) {
    modal.querySelector('.franchise-modal-body').innerHTML = `
      <div class="empty-text">Помилка завантаження даних франшизи: ${escapeHtml(err.message)}</div>
    `;
  }
}

