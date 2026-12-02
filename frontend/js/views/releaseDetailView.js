/**
 * Release Detail View
 */

import { Api } from '../api.js';
import { openReleaseEditModal } from '../components/releaseForm.js';
import { isAdminAuthenticated } from '../components/adminAuth.js';
import { canShowQuickIncrement, quickIncrementReleaseEpisode } from '../helpers/releaseEpisodesHelper.js';
import { openPosterPreviewModal } from '../components/posterModals.js';
import { mountDetailBookmarkControl } from '../components/bookmarkControl.js';
import {
  escapeHtml,
  escapeAttr,
  formatReadableDate,
  formatDroppedDate,
  getReleaseStatusClass,
  getReleaseStatusIcon,
  getWatchSourceIcon,
  openPostersGalleryModal,
  RELATION_TYPE_LABELS,
  applyPosterAmbientShadow,
} from './detailsUtils.js';
import {
  getWebsiteLabelFromUrl,
  detectTorrentTracker,
  getParticipantRoleMeta,
  isSubtitledRelease,
  filterLegacyDubInfo,
  formatVoiceCountHtml,
  getReleaseVoiceCount
} from '../helpers/metaOptions.js';

export async function renderReleaseDetailView(params, query = {}, context = {}) {
  const app = document.getElementById('app');
  app.innerHTML = '<div class="ui-spinner spinner-center"></div>';

  try {
    const rel = await Api.getReleaseDetail(params.id);
    if (context?.isStale?.()) return;
    const isAdmin = isAdminAuthenticated();
    const anime = rel.anime_title || null;
    const animeTitles = rel.anime_titles?.length ? rel.anime_titles : (anime ? [anime] : []);
    const coverUrl = anime?.cover || '';
    const posterList = rel.posters || [];

    let posterUrl = '';
    if (rel.poster) {
      posterUrl = rel.poster.startsWith('http://') || rel.poster.startsWith('https://') || rel.poster.startsWith('/')
        ? rel.poster
        : `/images/${rel.poster}`;
    } else if (posterList.length > 0 && posterList[0].file_path) {
      const pPath = posterList[0].file_path;
      posterUrl = pPath.startsWith('http://') || pPath.startsWith('https://') || pPath.startsWith('/')
        ? pPath
        : `/images/${pPath}`;
    } else if (anime?.poster) {
      posterUrl = anime.poster.startsWith('http://') || anime.poster.startsWith('https://') || anime.poster.startsWith('/')
        ? anime.poster
        : `/images/${anime.poster}`;
    } else if (anime?.hikka_poster) {
      posterUrl = anime.hikka_poster;
    } else if (anime?.cover) {
      posterUrl = anime.cover;
    }

    // Badges Data Preparation
    const isPseudo = !!rel.is_pseudo_dropped;
    const statusClass = getReleaseStatusClass(rel.status, isPseudo);
    const statusLabel = isPseudo ? 'Закинуто' : (rel.status || 'Невідомо');
    const statusTitle = isPseudo
      ? `Команда неактивна більше року (фактичний статус: ${escapeAttr(rel.status || 'В процесі')})`
      : 'Статус релізу';

    const heroBadges = [];

    // Status Badge
    heroBadges.push(`
      <span class="release-meta-badge ${statusClass}" title="${statusTitle}">
        ${getReleaseStatusIcon(rel.status, isPseudo)}
        <span>${escapeHtml(statusLabel)}</span>
      </span>
    `);

    // Episode Badges (Voice / Subtitles)
    const isSubtitled = isSubtitledRelease(rel);
    const epVoiceRaw = rel.episodes ? String(rel.episodes).trim() : '';
    const epSubRaw = rel.episodes_sub ? String(rel.episodes_sub).trim() : '';

    if (isSubtitled) {
      // Subtitled release: take episodes primarily from voice field (default field), fallback to sub field
      const subEpisodes = epVoiceRaw || epSubRaw;
      if (subEpisodes) {
        heroBadges.push(`
          <span class="release-meta-badge" title="Кількість субтитрованих серій">
            <i class="bi bi-badge-cc"></i>
            <span>Субтитри: <span class="mono-num">${escapeHtml(subEpisodes)}</span> еп.</span>
          </span>
        `);
      }
    } else {
      // Dub episodes
      if (epVoiceRaw) {
        heroBadges.push(`
          <span class="release-meta-badge" title="Кількість озвучених серій">
            <i class="bi bi-film"></i>
            <span>Озвучка: <span class="mono-num">${escapeHtml(epVoiceRaw)}</span> еп.</span>
          </span>
        `);
      }

      // Sub episodes
      if (epSubRaw) {
        heroBadges.push(`
          <span class="release-meta-badge" title="Кількість субтитрованих серій">
            <i class="bi bi-badge-cc"></i>
            <span>Субтитри: <span class="mono-num">${escapeHtml(epSubRaw)}</span> еп.</span>
          </span>
        `);
      }
    }

    // Dubbing Info (voice count + dub_info tags)
    const voiceCount = getReleaseVoiceCount(rel);
    const cleanedDubInfo = filterLegacyDubInfo(rel.dub_info);
    const dubInfoList = isSubtitled
      ? cleanedDubInfo.filter(d => d !== 'Субтитри' && d !== '+ субтитри' && d !== 'Відсутні')
      : cleanedDubInfo;
    if (voiceCount > 0 || dubInfoList.length) {
      const dubPartsHtml = [];
      if (voiceCount > 0) {
        dubPartsHtml.push(formatVoiceCountHtml(voiceCount));
      }
      if (dubInfoList.length) {
        dubPartsHtml.push(escapeHtml(dubInfoList.join(', ')));
      }
      heroBadges.push(`
        <span class="release-meta-badge" title="Озвучення">
          <i class="bi bi-mic"></i>
          <span>${dubPartsHtml.join(', ')}</span>
        </span>
      `);
    }

    // Subtitle Info
    if (rel.sub_info?.length && !rel.sub_info.every(s => s === 'Відсутні')) {
      const filteredSubs = rel.sub_info.filter(s => s !== 'Відсутні');
      if (filteredSubs.length) {
        heroBadges.push(`
          <span class="release-meta-badge" title="Субтитри">
            <i class="bi bi-card-text"></i>
            <span>${escapeHtml(filteredSubs.join(', '))}</span>
          </span>
        `);
      }
    }

    // Rollup Badges: Subtitles Team & Translator (or Dubbing Team for sub releases)
    if (rel.sub_teams?.length) {
      heroBadges.push(`
        <span class="release-meta-badge sub-source-badge" title="Саби від команди: ${escapeAttr(rel.sub_teams.map(t => t.name).join(', '))}">
          <i class="bi bi-badge-cc"></i>
          <span>Саби: <strong>${escapeHtml(rel.sub_teams.map(t => t.name).join(', '))}</strong></span>
        </span>
      `);
    }

    if (rel.sub_translators?.length) {
      const subTransHtml = rel.sub_translators.map(t => {
        const extra = t.extra_info ? ` <span class="mono-num">(${escapeHtml(t.extra_info)})</span>` : '';
        return escapeHtml(t.name) + extra;
      }).join(', ');
      const subTransTitle = rel.sub_translators.map(t => t.name + (t.extra_info ? ` (${t.extra_info})` : '')).join(', ');
      heroBadges.push(`
        <span class="release-meta-badge sub-translator-badge" title="Переклад субтитрів: ${escapeAttr(subTransTitle)}">
          <i class="bi bi-translate"></i>
          <span>Переклад: <strong>${subTransHtml}</strong></span>
        </span>
      `);
    }

    if (rel.dub_teams?.length) {
      heroBadges.push(`
        <span class="release-meta-badge dub-source-badge" title="Озвучення від команди: ${escapeAttr(rel.dub_teams.map(t => t.name).join(', '))}">
          <i class="bi bi-mic"></i>
          <span>Озвучка: <strong>${escapeHtml(rel.dub_teams.map(t => t.name).join(', '))}</strong></span>
        </span>
      `);
    }

    // Dates Row Badges (Start, End, Updated)
    const datesBadges = [];

    // Start / End Date badges with explicit icons and readable format
    if (rel.start_date && rel.end_date && rel.start_date === rel.end_date) {
      datesBadges.push(`
        <span class="release-meta-badge" title="Дата виходу релізу">
          <i class="bi bi-calendar-event"></i>
          <span>Вихід: <span class="mono-num">${formatReadableDate(rel.start_date)}</span></span>
        </span>
      `);
    } else if (rel.start_date && rel.end_date) {
      datesBadges.push(`
        <span class="release-meta-badge" title="Дати виходу релізу">
          <i class="bi bi-calendar-range"></i>
          <span class="release-date-range-badge">
            <span class="mono-num">${formatReadableDate(rel.start_date)}</span>
            <span class="release-date-range-sep">→</span>
            <span class="mono-num">${formatReadableDate(rel.end_date)}</span>
          </span>
        </span>
      `);
    } else {
      if (rel.start_date) {
        datesBadges.push(`
          <span class="release-meta-badge" title="Дата початку виходу">
            <i class="bi bi-calendar-play"></i>
            <span>Початок: <span class="mono-num">${formatReadableDate(rel.start_date)}</span></span>
          </span>
        `);
      }
      if (rel.end_date) {
        datesBadges.push(`
          <span class="release-meta-badge" title="Дата завершення виходу">
            <i class="bi bi-calendar-check"></i>
            <span>Завершення: <span class="mono-num">${formatReadableDate(rel.end_date)}</span></span>
          </span>
        `);
      }
    }

    if (rel.dropped_date) {
      datesBadges.push(`
        <span class="release-meta-badge status-dropped" title="Коли реліз було закинуто">
          <i class="bi bi-x-circle"></i>
          <span>Закинуто: ${formatDroppedDate(rel.dropped_date)}</span>
        </span>
      `);
    }

    // Last Update
    const lastUpdate = rel.episodes_last_update || rel.torrent_links_last_added;
    if (lastUpdate) {
      const formatted = formatReadableDate(lastUpdate);
      datesBadges.push(`
        <span class="release-meta-badge" title="Дата останнього оновлення">
          <i class="bi bi-clock-history"></i>
          <span>Оновлено: <span class="mono-num">${formatted}</span></span>
        </span>
      `);
    }

    // Connected Releases Pill in Hero (Subtitles <-> Dubbed)
    const connectedHeroItems = [];

    if (rel.subtitles_releases?.length) {
      for (const sub of rel.subtitles_releases) {
        const ep = sub.episodes || sub.episodes_sub;
        const isSubPseudo = !!sub.is_pseudo_dropped;
        const subStatus = isSubPseudo ? 'Закинуто' : (sub.status || '');
        connectedHeroItems.push(`
          <div class="release-connected-hero-item">
            <span class="release-connected-hero-label"><i class="bi bi-badge-cc"></i> Субтитри:</span>
            <a href="#/release/${sub.id}" class="release-connected-hero-pill" title="Перейти до субтитрованого релізу">
              <span class="release-connected-hero-title">${escapeHtml(sub.title)}</span>
              ${subStatus ? `
                <span class="release-connected-hero-status ${getReleaseStatusClass(sub.status, isSubPseudo)}">
                  ${getReleaseStatusIcon(sub.status, isSubPseudo)}
                  <span>${escapeHtml(subStatus)}</span>
                </span>
              ` : ''}
              ${ep ? `
                <span class="release-connected-hero-ep">
                  <i class="bi bi-film"></i>
                  <span class="mono-num">${escapeHtml(ep)}</span> еп.
                </span>
              ` : ''}
            </a>
          </div>
        `);
      }
    }

    if (rel.dubbed_releases?.length) {
      for (const dub of rel.dubbed_releases) {
        const ep = dub.episodes || dub.episodes_sub;
        const isDubPseudo = !!dub.is_pseudo_dropped;
        const dubStatus = isDubPseudo ? 'Закинуто' : (dub.status || '');
        connectedHeroItems.push(`
          <div class="release-connected-hero-item">
            <span class="release-connected-hero-label"><i class="bi bi-mic"></i> Озвучення:</span>
            <a href="#/release/${dub.id}" class="release-connected-hero-pill" title="Перейти до озвученого релізу">
              <span class="release-connected-hero-title">${escapeHtml(dub.title)}</span>
              ${dubStatus ? `
                <span class="release-connected-hero-status ${getReleaseStatusClass(dub.status, isDubPseudo)}">
                  ${getReleaseStatusIcon(dub.status, isDubPseudo)}
                  <span>${escapeHtml(dubStatus)}</span>
                </span>
              ` : ''}
              ${ep ? `
                <span class="release-connected-hero-ep">
                  <i class="bi bi-film"></i>
                  <span class="mono-num">${escapeHtml(ep)}</span> еп.
                </span>
              ` : ''}
            </a>
          </div>
        `);
      }
    }

    // Absorbed & Superceded releases
    if (rel.absorbed_releases?.length) {
      for (const abs of rel.absorbed_releases) {
        const ep = abs.episodes || abs.episodes_sub;
        const isAbsPseudo = !!abs.is_pseudo_dropped;
        const absStatus = isAbsPseudo ? 'Закинуто' : (abs.status || '');
        let labelIcon = 'bi-box-arrow-in-down';
        let labelText = 'Поглинуто:';
        if (abs.link_type === 'redub') {
          labelIcon = 'bi-arrow-repeat';
          labelText = 'Переозвучено (попередня версія):';
        } else if (abs.link_type === 'remaster') {
          labelIcon = 'bi-stars';
          labelText = 'Ремастер роздачі:';
        }
        connectedHeroItems.push(`
          <div class="release-connected-hero-item">
            <span class="release-connected-hero-label"><i class="bi ${labelIcon}"></i> ${labelText}</span>
            <a href="#/release/${abs.id}" class="release-connected-hero-pill" title="Перейти до поглинутого релізу">
              <span class="release-connected-hero-title">${escapeHtml(abs.title)}</span>
              ${absStatus ? `
                <span class="release-connected-hero-status ${getReleaseStatusClass(abs.status, isAbsPseudo)}">
                  ${getReleaseStatusIcon(abs.status, isAbsPseudo)}
                  <span>${escapeHtml(absStatus)}</span>
                </span>
              ` : ''}
              ${ep ? `
                <span class="release-connected-hero-ep">
                  <i class="bi bi-film"></i>
                  <span class="mono-num">${escapeHtml(ep)}</span> еп.
                </span>
              ` : ''}
            </a>
          </div>
        `);
      }
    }

    const connectedHeroHtml = connectedHeroItems.length > 0
      ? `<div class="release-connected-hero-row">${connectedHeroItems.join('')}</div>`
      : '';

    // Restored Notice Banner (when this release was absorbed / superseded by an active one)
    const restoredReleases = rel.restored_by_releases || [];
    const restoredBannerHtml = restoredReleases.length > 0
      ? `
        <div class="release-restored-banner">
          <div class="release-restored-banner-icon">
            <i class="bi bi-info-circle-fill"></i>
          </div>
          <div class="release-restored-banner-content">
            ${(() => {
              const firstRes = restoredReleases[0];
              if (firstRes?.link_type === 'redub') {
                return '<span class="release-restored-banner-label">Цей реліз було переозвучено з іншим складом команди в новій версії:</span>';
              } else if (firstRes?.link_type === 'remaster') {
                return '<span class="release-restored-banner-label">Цей реліз отримав оновлене перевидання / ремастер:</span>';
              }
              return '<span class="release-restored-banner-label">Цю роздачу було відновлено в актуальному релізі:</span>';
            })()}
            <div class="release-restored-banner-links">
              ${restoredReleases.map(res => {
                const ep = res.episodes || res.episodes_sub;
                return `
                  <a href="#/release/${res.id}" class="release-restored-banner-pill" title="Перейти до актуального релізу">
                    <span class="release-restored-pill-title">${escapeHtml(res.title)}</span>
                    ${res.status ? `
                      <span class="release-connected-hero-status ${getReleaseStatusClass(res.status)}">
                        ${getReleaseStatusIcon(res.status)}
                        <span>${escapeHtml(res.status)}</span>
                      </span>
                    ` : ''}
                    ${ep ? `
                      <span class="release-connected-hero-ep">
                        <i class="bi bi-film"></i>
                        <span class="mono-num">${escapeHtml(ep)}</span> еп.
                      </span>
                    ` : ''}
                  </a>
                `;
              }).join('')}
            </div>
          </div>
        </div>
      `
      : '';

    // Teams List & Collaboration Split
    const teams = rel.teams || [];
    const mainTeams = teams.filter(t => !t.is_collab);
    const collabTeams = teams.filter(t => t.is_collab);
    const hasCollab = collabTeams.length > 0;
    const mainTeamIds = new Set(mainTeams.map(t => Number(t.id)));

    // Determine effective release date for historical lineage checks:
    // Priority: start_date -> end_date -> created_time -> anime_title.year
    const getEffectiveReleaseDate = () => {
      if (rel.start_date) return String(rel.start_date).slice(0, 10);
      if (rel.end_date) return String(rel.end_date).slice(0, 10);
      if (rel.created_time) return String(rel.created_time).slice(0, 10);
      const titleYear = rel.anime_title?.year || (rel.anime_titles?.[0]?.year);
      if (titleYear) {
        const yMatch = String(titleYear).match(/\d{4}/);
        if (yMatch) return `${yMatch[0]}-01-01`;
      }
      return null;
    };
    const effectiveReleaseDate = getEffectiveReleaseDate();

    // Lineage map for child teams derived from main teams: child_team_id -> relations list
    const lineageMap = new Map();
    (rel.team_lineage || []).forEach(lin => {
      const cId = Number(lin.child_team_id);
      if (!lineageMap.has(cId)) lineageMap.set(cId, []);
      lineageMap.get(cId).push(lin);
    });

    const renderTeamCard = (t) => `
      <a href="#/team/${t.id}" class="release-team-card" title="${escapeHtml(t.name)}">
        ${t.logo
          ? `<img src="${escapeHtml(t.logo)}" class="release-team-card-logo" alt="${escapeHtml(t.name)}">`
          : `<div class="release-team-card-logo-placeholder"><i class="bi bi-people"></i></div>`
        }
        <div class="release-team-card-info">
          <div class="release-team-card-name">${escapeHtml(t.name)}</div>
          ${t.is_collab ? `<span class="release-team-collab-badge"><i class="bi bi-stars"></i> Колаборація</span>` : ''}
        </div>
      </a>
    `;

    // Participants Categorization: Translators first, Voice actors second, Other third
    const people = rel.people || [];
    const subTranslators = (rel.sub_translators || []).filter(
      st => !people.some(p => p.id === st.id && (p.role === 'translate' || p.role === 'sub_translate'))
    );
    const allParticipants = [
      ...people,
      ...subTranslators.map(st => ({ ...st, role: 'sub_translate' }))
    ];

    // Priority sorting: Translators first, then Voice actors, then specific roles, then alphabetically by name (Ukrainian locale)
    const rolePriority = { 'translate': 1, 'sub_translate': 1, 'voice': 2 };
    allParticipants.sort((a, b) => {
      const prioA = rolePriority[a.role] ?? 3;
      const prioB = rolePriority[b.role] ?? 3;
      if (prioA !== prioB) return prioA - prioB;
      const roleCmp = (a.role || '').localeCompare(b.role || '', 'uk', { sensitivity: 'base' });
      if (roleCmp !== 0) return roleCmp;
      return (a.name || '').localeCompare(b.name || '', 'uk', { sensitivity: 'base' });
    });

    const renderPersonChip = (p) => {
      const isSubTranslate = p.role === 'sub_translate';
      const roleMeta = getParticipantRoleMeta(p.role);
      const roleLabel = roleMeta.label;
      const roleIcon = roleMeta.icon;
      const roleClass = roleMeta.roleClass || 'role-other';

      // Hybrid logic for foreign/guest team:
      // 1. If explicit guest team is set for this person in this release:
      let foreignTeam = p.guest_team || null;
      let isGuest = Boolean(p.guest_team);

      // 2. Otherwise, check if person belonged to any main team of this release (active or former)
      // or belongs to an offshoot/child team that branched off AFTER this release date:
      const personTeams = Array.isArray(p.teams) ? p.teams : [];
      if (!foreignTeam) {
        const belongedToMainTeam = personTeams.some(t => mainTeamIds.has(Number(t.id)));
        const belongsViaLineage = !belongedToMainTeam && effectiveReleaseDate && personTeams.some(t => {
          const relations = lineageMap.get(Number(t.id));
          if (!relations || !relations.length) return false;
          return relations.some(r => {
            if (!r.relation_date) return true;
            return effectiveReleaseDate <= String(r.relation_date).slice(0, 10);
          });
        });

        if (!belongedToMainTeam && !belongsViaLineage) {
          // Person NEVER belonged to the main team of this release nor to an offshoot after release date.
          // Show their active current team (or first team).
          foreignTeam = personTeams.find(t => t.is_current !== false) || personTeams[0] || null;
        }
      }

      const outsideTeamHtml = foreignTeam
        ? `<span class="release-person-team-badge ${isGuest ? 'is-guest' : ''}" title="${isGuest ? 'Запрошений гість з команди' : 'Команда'}: ${escapeAttr(foreignTeam.name)}">
             <i class="bi ${isSubTranslate ? 'bi-badge-cc' : (isGuest ? 'bi-box-arrow-in-right' : 'bi-people')}"></i>
             <span class="release-person-team-name">${escapeHtml(foreignTeam.name)}</span>
           </span>`
        : '';

      const extraInfoBadge = p.extra_info
        ? `<span class="release-person-extra mono-num">(${escapeHtml(p.extra_info)})</span>`
        : '';
      const chipTitle = p.extra_info ? `${p.name} (${p.extra_info})` : p.name;

      return `
        <a href="#/person/${p.id}" class="release-person-chip ${roleClass}" title="${escapeAttr(chipTitle)}">
          <div class="release-person-avatar">
            ${p.avatar
              ? `<img src="${escapeHtml(p.avatar)}" alt="${escapeHtml(p.name)}" loading="lazy">`
              : `<i class="bi bi-person"></i>`
            }
          </div>
          <div class="release-person-info">
            <div class="release-person-name-row">
              <span class="release-person-name">${escapeHtml(p.name)}</span>
              ${extraInfoBadge}
            </div>
            <div class="release-person-meta-row">
              <span class="release-person-role ${roleClass}">
                <i class="bi ${roleIcon}"></i>
                <span>${roleLabel}</span>
              </span>
              ${outsideTeamHtml}
            </div>
          </div>
        </a>
      `;
    };

    // Online Watch Badges (were_watch from Notion)
    const wereWatch = rel.were_watch || [];
    const heroWatchSourcesHtml = wereWatch.length > 0
      ? wereWatch.map(w => {
          const name = typeof w === 'string' ? w : (w?.name || '');
          if (!name) return '';
          const color = (typeof w === 'object' && w?.color) ? w.color : 'blue';
          return `<span class="notion-source-badge color-${escapeHtml(color)}"><i class="bi bi-play-circle-fill" style="font-size:10px; opacity:0.8;"></i> <span>${escapeHtml(name)}</span></span>`;
        }).filter(Boolean).join('')
      : '';

    // Related Releases in Hero (Release -> Title -> Related Titles -> Releases by same team)
    const relatedReleases = rel.related_releases || [];
    const relatedHeroHtml = relatedReleases.length > 0
      ? `
        <div class="release-related-hero-section">
          <div class="release-related-hero-header">
            <span class="release-related-hero-title">
              <i class="bi bi-collection-play"></i>
              <span>Пов'язані релізи</span>
              <span class="release-related-hero-count mono-num">(${relatedReleases.length})</span>
            </span>
          </div>
          <div class="release-related-hero-cards">
            ${relatedReleases.map(item => {
              const isItemPseudo = !!item.is_pseudo_dropped;
              const itemStatus = isItemPseudo ? 'Закинуто' : (item.status || '');
              const itemEp = item.episodes || item.episodes_sub;
              const relLabel = RELATION_TYPE_LABELS[item.relation_type] || 'Пов\'язане';
              const posterImg = item.poster
                ? (item.poster.startsWith('http') || item.poster.startsWith('/') ? item.poster : `/images/${item.poster}`)
                : '/images/default-poster.webp';
              const titleYear = item.related_title?.year;
              return `
                <a href="#/release/${item.id}" class="release-related-hero-card" title="${escapeAttr(item.title)}">
                  <div class="release-related-card-poster">
                    <img src="${escapeHtml(posterImg)}" alt="${escapeAttr(item.title)}" loading="lazy">
                  </div>
                  <div class="release-related-card-content">
                    <div class="release-related-card-top">
                      <span class="release-related-type-badge">${escapeHtml(relLabel)}</span>
                      ${item.version_name ? `<span class="release-related-version-badge">${escapeHtml(item.version_name)}</span>` : ''}
                      ${titleYear ? `<span class="release-related-year-badge mono-num">${escapeHtml(titleYear)}</span>` : ''}
                    </div>
                    <div class="release-related-card-title">${escapeHtml(item.title)}</div>
                    <div class="release-related-card-meta">
                      ${itemStatus ? `
                        <span class="release-related-card-status ${getReleaseStatusClass(item.status, isItemPseudo)}">
                          ${getReleaseStatusIcon(item.status, isItemPseudo)}
                          <span>${escapeHtml(itemStatus)}</span>
                        </span>
                      ` : ''}
                      ${itemEp ? `
                        <span class="release-related-card-ep">
                          <i class="bi bi-film"></i>
                          <span class="mono-num">${escapeHtml(itemEp)}</span> еп.
                        </span>
                      ` : ''}
                    </div>
                  </div>
                </a>
              `;
            }).join('')}
          </div>
        </div>
      `
      : '';

    // Torrents List with Tracker & Status Styling
    const torrents = rel.torrent_links || [];
    const torrentsHtml = torrents.length > 0
      ? torrents.map(tor => {
          const tracker = detectTorrentTracker(tor.href, tor.text);
          const status = (tor.status || 'active').toLowerCase();
          const isArchive = status === 'archive';
          const isDeleted = status === 'deleted';

          let itemClasses = ['release-torrent-item'];
          if (tracker.id === 'toloka') itemClasses.push('tracker-toloka');
          else if (tracker.id === 'utopia') itemClasses.push('tracker-utopia');

          if (isArchive) itemClasses.push('status-archive');
          if (isDeleted) itemClasses.push('status-deleted');

          let statusBadge = '';
          if (isArchive) {
            statusBadge = `<span class="torrent-status-pill archive"><i class="bi bi-archive"></i> Архів</span>`;
          } else if (isDeleted) {
            statusBadge = `<span class="torrent-status-pill deleted"><i class="bi bi-x-circle"></i> Видалена</span>`;
          }

          let trackerBadge = '';
          if (tracker.id === 'toloka') {
            trackerBadge = `<span class="torrent-tracker-tag toloka">Толока</span>`;
          } else if (tracker.id === 'utopia') {
            trackerBadge = `<span class="torrent-tracker-tag utopia">Утопія</span>`;
          } else if (tracker.name && tracker.id !== 'generic') {
            trackerBadge = `<span class="torrent-tracker-tag">${escapeHtml(tracker.name)}</span>`;
          }

          return `
            <a href="${escapeHtml(tor.href)}" target="_blank" rel="noopener" class="${itemClasses.join(' ')}" title="${isDeleted ? 'Роздача видалена' : (isArchive ? 'Архівна роздача' : `Завантажити: ${escapeAttr(tor.text || '')}`)}">
              <span class="release-torrent-name">${escapeHtml(tor.text || 'Торент-файл')}</span>
              ${trackerBadge}
              ${statusBadge}
            </a>
          `;
        }).join('')
      : '<p class="empty-text">Торент-посилання відсутні.</p>';

    // External Direct Links (FEX, Website with domain-derived label)
    const externalLinks = [];
    if (rel.fexlink) {
      externalLinks.push(`<a href="${escapeHtml(rel.fexlink)}" target="_blank" rel="noopener" class="release-external-btn"><i class="bi bi-cloud-arrow-down"></i> <span>FEX.NET</span></a>`);
    }
    if (rel.sitelink) {
      const siteLabel = getWebsiteLabelFromUrl(rel.sitelink) || 'Сайт';
      externalLinks.push(`<a href="${escapeHtml(rel.sitelink)}" target="_blank" rel="noopener" class="release-external-btn"><i class="bi bi-globe"></i> <span>${escapeHtml(siteLabel)}</span></a>`);
    }

    app.innerHTML = `
      <div class="details-container release-page">
        <!-- Release Hero Card -->
        <div class="release-hero">
          ${coverUrl ? `
            <div class="release-hero-cover">
              <img src="${escapeHtml(coverUrl)}" alt="${escapeHtml(rel.title)}">
            </div>
          ` : ''}

          <div class="release-hero-body">
            <!-- Poster Column -->
            <div class="release-poster-box">
              <div class="release-poster-wrapper ${posterList.length > 0 ? 'has-gallery' : ''}" id="releasePosterWrapper" ${posterList.length > 1 ? 'title="Натисніть для перегляду галереї постерів"' : (posterList.length === 1 ? 'title="Натисніть для перегляду постера"' : '')}>
                ${posterUrl
                  ? `<img class="release-poster-img" src="${escapeHtml(posterUrl)}" alt="${escapeHtml(rel.title)}">`
                  : `<div class="release-poster-placeholder"><i class="bi bi-card-image"></i></div>`
                }
                ${posterList.length > 1 ? `
                  <div class="release-poster-overlay">
                    <span class="release-poster-badge" title="Кількість постерів: ${posterList.length}">
                      <i class="bi bi-images"></i>
                      <span class="mono-num">${posterList.length}</span>
                    </span>
                  </div>
                ` : ''}
              </div>

              <!-- Quick Action Buttons under poster -->
              <div class="release-poster-actions">
                <div class="release-poster-actions-row">
                  <button type="button" id="editReleaseBtn" class="release-action-btn is-icon-only" aria-label="Редагувати дані релізу" title="Редагувати дані релізу">
                    <i class="bi bi-pencil-square" aria-hidden="true"></i>
                  </button>
                  ${canShowQuickIncrement(rel, isAdmin) ? `
                    <button type="button" id="quickIncrementEpisodeBtn" class="release-action-btn is-icon-only release-quick-inc-action-btn mono-num" aria-label="Додати +1 серію" title="Швидко додати +1 серію">+1</button>
                  ` : ''}
                  ${isAdmin ? `
                    <button type="button" id="releaseDatesBtn" class="release-action-btn is-icon-only" aria-label="Дати релізу та історія оновлень" title="Дати релізу та історія оновлень">
                      <i class="bi bi-clock-history" aria-hidden="true"></i>
                    </button>
                  ` : ''}
                </div>
                <div class="poster-bookmark-status-slot" id="releaseBookmarkStatusSlot"></div>
              </div>
            </div>

            <!-- Content Column -->
            <div class="release-hero-content">
              <div class="release-header-group">
                <div class="release-title-row">
                  <h1 class="release-main-heading">${escapeHtml(rel.title)}</h1>
                  ${rel.version_name ? `
                    <span class="release-version-badge" title="Версія: ${escapeAttr(rel.version_name)}">
                      <i class="bi bi-tag-fill"></i>
                      <span>${escapeHtml(rel.version_name)}</span>
                    </span>
                  ` : ''}
                  ${rel.is_primary_version === false ? `
                    <span class="release-version-badge release-version-badge-secondary" title="Цей реліз є попередньою або архівною версією">
                      <i class="bi bi-archive"></i>
                      <span>Попередня версія</span>
                    </span>
                  ` : ''}
                </div>

                ${animeTitles.length > 1 ? `
                  <div class="release-anime-pills-wrap">
                    <span class="release-composite-header-badge" title="Цей реліз охоплює ${animeTitles.length} різні частини/тайтли">
                      <i class="bi bi-collection"></i> Збірний реліз (<span class="mono-num">${animeTitles.length}</span>)
                    </span>
                    ${animeTitles.map(a => `
                      <a href="#/anime/${a.id}" class="release-anime-pill" title="Перейти до тайтлу: ${escapeAttr(a.title)}">
                        <i class="bi bi-film"></i>
                        <span class="release-anime-pill-text">
                          <span class="release-anime-pill-title">${escapeHtml(a.title)}${a.year ? ` (${escapeHtml(a.year)})` : ''}</span>
                        </span>
                        ${a.episodes ? `<span class="release-anime-pill-episodes" title="Усього серій у тайтлі: ${escapeAttr(a.episodes)}"><span class="mono-num">${escapeHtml(a.episodes)}</span> еп.</span>` : ''}
                      </a>
                    `).join('')}
                  </div>
                ` : (anime ? `
                  <a href="#/anime/${anime.id}" class="release-anime-pill" title="Перейти до тайтлу">
                    <i class="bi bi-film"></i>
                    <span class="release-anime-pill-text">
                      <span class="release-anime-pill-title">${escapeHtml(anime.title)}</span>
                      ${anime.romaji ? `<span class="release-anime-romaji">${escapeHtml(anime.romaji)}</span>` : ''}
                    </span>
                    ${anime.episodes ? `<span class="release-anime-pill-episodes" title="Усього серій у тайтлі: ${escapeAttr(anime.episodes)}"><span class="mono-num">${escapeHtml(anime.episodes)}</span> еп.</span>` : ''}
                  </a>
                ` : '')}

                ${connectedHeroHtml}
              </div>

              ${restoredBannerHtml}

              <!-- Metadata Badges -->
              <div class="release-badges-row">
                ${heroBadges.join('')}
              </div>

              <!-- Dates Row (Start, End, Updated) -->
              ${datesBadges.length > 0 ? `
                <div class="release-badges-row release-dates-row">
                  ${datesBadges.join('')}
                </div>
              ` : ''}

              <!-- Online Platforms Badges (were_watch) -->
              ${heroWatchSourcesHtml ? `
                <div class="release-watch-sources-hero">
                  <span class="release-watch-sources-title"><i class="bi bi-tv"></i> Платформи:</span>
                  ${heroWatchSourcesHtml}
                </div>
              ` : ''}

              <!-- Related Releases Section in Hero -->
              ${relatedHeroHtml}
            </div>
          </div>
        </div>

        <!-- Teams Section -->
        ${teams.length > 0 ? (
          hasCollab ? `
          <section class="release-section-block">
            <div class="release-teams-split-layout">
              <div class="release-teams-column">
                <div class="release-section-header">
                  <h2 class="release-section-title">
                    <i class="bi bi-people-fill"></i>
                    <span>${mainTeams.length > 1 ? 'Основні команди' : 'Основна команда'} (<span class="mono-num">${mainTeams.length}</span>)</span>
                  </h2>
                </div>
                <div class="release-teams-grid">
                  ${mainTeams.length > 0 ? mainTeams.map(renderTeamCard).join('') : '<p class="empty-text">Основна команда не вказана.</p>'}
                </div>
              </div>

              <div class="release-teams-column">
                <div class="release-section-header">
                  <h2 class="release-section-title">
                    <i class="bi bi-stars"></i>
                    <span>У співпраці з (<span class="mono-num">${collabTeams.length}</span>)</span>
                  </h2>
                </div>
                <div class="release-teams-grid">
                  ${collabTeams.map(renderTeamCard).join('')}
                </div>
              </div>
            </div>
          </section>
          ` : `
          <section class="release-section-block">
            <div class="release-section-header">
              <h2 class="release-section-title">
                <i class="bi bi-people-fill"></i>
                <span>${teams.length > 1 ? 'Команди релізу' : 'Команда релізу'} (<span class="mono-num">${teams.length}</span>)</span>
              </h2>
            </div>
            <div class="release-teams-grid">
              ${teams.map(renderTeamCard).join('')}
            </div>
          </section>
          `
        ) : `
          <section class="release-section-block">
            <div class="release-section-header">
              <h2 class="release-section-title">
                <i class="bi bi-people-fill"></i>
                <span>Команди релізу</span>
              </h2>
            </div>
            <p class="empty-text">Команди для цього релізу не вказані.</p>
          </section>
        `}



        <!-- Cast & Crew Section -->
        ${allParticipants.length > 0 ? `
        <section class="release-section-block">
          <div class="release-section-header">
            <h2 class="release-section-title">
              <i class="bi bi-person-lines-fill"></i>
              <span>Учасники релізу (<span class="mono-num">${allParticipants.length}</span>)</span>
            </h2>
          </div>
          <div class="release-people-grid">
            ${allParticipants.map(renderPersonChip).join('')}
          </div>
        </section>
        ` : ''}

        <!-- Downloads & Links Section: Two compact blocks (Torrents & Links) -->
        ${(torrents.length > 0 || externalLinks.length > 0) ? `
        <section class="release-section-block">
          <div class="release-two-columns-grid ${externalLinks.length === 0 || torrents.length === 0 ? 'single-column' : ''}">
            <!-- Left Block: Torrents -->
            ${torrents.length > 0 ? `
            <div class="release-panel-box">
              <h3 class="release-panel-title">
                <i class="bi bi-download"></i>
                <span>Торенти (<span class="mono-num">${torrents.length}</span>)</span>
              </h3>
              <div class="release-torrents-list">
                ${torrentsHtml}
              </div>
            </div>
            ` : ''}

            <!-- Right Block: Links -->
            ${externalLinks.length > 0 ? `
            <div class="release-panel-box">
              <h3 class="release-panel-title">
                <i class="bi bi-link-45deg"></i>
                <span>Посилання (<span class="mono-num">${externalLinks.length}</span>)</span>
              </h3>
              <div class="release-external-links">
                ${externalLinks.join('')}
              </div>
            </div>
            ` : ''}
          </div>
        </section>
        ` : ''}
      </div>
    `;

    // Interactivity: Edit Release Modal
    const editReleaseBtn = document.getElementById('editReleaseBtn');
    if (editReleaseBtn) {
      editReleaseBtn.addEventListener('click', () => {
        openReleaseEditModal(rel, () => {
          renderReleaseDetailView(params);
        });
      });
    }

    const quickIncBtn = document.getElementById('quickIncrementEpisodeBtn');
    if (quickIncBtn) {
      quickIncBtn.addEventListener('click', () => {
        quickIncrementReleaseEpisode(rel.id, {
          buttonEl: quickIncBtn,
          onUpdated: () => renderReleaseDetailView(params),
        });
      });
    }

    mountDetailBookmarkControl(app.querySelector('.release-poster-actions-row'), {
      type: 'release',
      id: rel.id,
      title: rel.title,
      subtitle: (rel.teams || []).map((t) => t.display_name || t.name).filter(Boolean).join(', ') || rel.status || '',
      poster: posterUrl || rel.poster || '',
    }, 'release-action-btn', {
      prepend: true,
      statusContainer: document.getElementById('releaseBookmarkStatusSlot'),
    });

    // Interactivity: Release Dates Modal (Admin only)
    const releaseDatesBtn = document.getElementById('releaseDatesBtn');
    if (releaseDatesBtn) {
      releaseDatesBtn.addEventListener('click', () => {
        openReleaseDatesModal(rel);
      });
    }

    // Interactivity: Poster Preview / Gallery Modal & Ambient Poster Shadow
    const posterWrapper = document.getElementById('releasePosterWrapper');
    if (posterWrapper) {
      if (posterUrl) {
        applyPosterAmbientShadow(posterWrapper, posterUrl, context);
      }
      if (posterList.length > 1) {
        posterWrapper.addEventListener('click', () => {
          openPostersGalleryModal({ title: rel.title }, posterList, 0);
        });
      } else if (posterList.length === 1) {
        posterWrapper.addEventListener('click', () => {
          openPosterPreviewModal(posterList[0], { isAdmin: isAdminAuthenticated() });
        });
      }
    }

  } catch (err) {
    if (context?.isStale?.() || err?.name === 'AbortError') return;
    app.innerHTML = `<div class="empty-state-container">Помилка завантаження релізу: ${escapeHtml(err.message)}</div>`;
  }
}

/**
 * Opens a modal dialog with release creation and update timestamps (admin only).
 */
export function openReleaseDatesModal(rel) {
  const existing = document.getElementById('releaseDatesModal');
  if (existing) existing.remove();

  const modal = document.createElement('dialog');
  modal.id = 'releaseDatesModal';
  modal.className = 'ui-dialog release-dates-modal';

  modal.innerHTML = `
    <div class="edit-modal-header">
      <div class="edit-modal-title-group">
        <h2 class="edit-modal-title"><i class="bi bi-clock-history"></i> Дати та оновлення релізу</h2>
        <span class="edit-modal-subtitle">${escapeHtml(rel.title)}</span>
      </div>
      <button type="button" class="edit-modal-close-btn" id="closeReleaseDatesBtn" aria-label="Закрити">&times;</button>
    </div>

    <div class="edit-modal-body">
      <div class="release-dates-grid">
        <div class="release-date-card">
          <div class="release-date-card-icon"><i class="bi bi-calendar-plus"></i></div>
          <div class="release-date-card-content">
            <span class="release-date-card-label">Створено запис</span>
            <span class="release-date-card-value mono-num">${formatReadableDate(rel.created_time, true) || 'Невідомо'}</span>
          </div>
        </div>

        <div class="release-date-card">
          <div class="release-date-card-icon"><i class="bi bi-pencil-square"></i></div>
          <div class="release-date-card-content">
            <span class="release-date-card-label">Оновлено реліз</span>
            <span class="release-date-card-value mono-num">${formatReadableDate(rel.last_edited, true) || 'Невідомо'}</span>
          </div>
        </div>

        <div class="release-date-card">
          <div class="release-date-card-icon"><i class="bi bi-film"></i></div>
          <div class="release-date-card-content">
            <span class="release-date-card-label">Оновлення серій</span>
            <span class="release-date-card-value mono-num">${formatReadableDate(rel.episodes_last_update, true) || 'Не оновлювалось'}</span>
          </div>
        </div>

        <div class="release-date-card">
          <div class="release-date-card-icon"><i class="bi bi-download"></i></div>
          <div class="release-date-card-content">
            <span class="release-date-card-label">Оновлення торентів</span>
            <span class="release-date-card-value mono-num">${formatReadableDate(rel.torrent_links_last_added, true) || 'Не додавалися'}</span>
          </div>
        </div>

        ${rel.start_date ? `
        <div class="release-date-card">
          <div class="release-date-card-icon"><i class="bi bi-calendar-event"></i></div>
          <div class="release-date-card-content">
            <span class="release-date-card-label">Початок виходу</span>
            <span class="release-date-card-value mono-num">${formatReadableDate(rel.start_date)}</span>
          </div>
        </div>
        ` : ''}

        ${rel.end_date ? `
        <div class="release-date-card">
          <div class="release-date-card-icon"><i class="bi bi-calendar-check"></i></div>
          <div class="release-date-card-content">
            <span class="release-date-card-label">Завершення виходу</span>
            <span class="release-date-card-value mono-num">${formatReadableDate(rel.end_date)}</span>
          </div>
        </div>
        ` : ''}

        ${rel.dropped_date ? `
        <div class="release-date-card">
          <div class="release-date-card-icon"><i class="bi bi-x-circle"></i></div>
          <div class="release-date-card-content">
            <span class="release-date-card-label">Коли закинуто</span>
            <span class="release-date-card-value">${formatDroppedDate(rel.dropped_date)}</span>
          </div>
        </div>
        ` : ''}
      </div>
    </div>

    <div class="edit-modal-footer">
      <button type="button" class="ui-btn secondary" id="closeReleaseDatesFooterBtn">Закрити</button>
    </div>
  `;

  document.body.appendChild(modal);

  let isClosing = false;
  const closeModal = () => {
    if (isClosing) return;
    isClosing = true;
    modal.classList.add('is-closing');
    setTimeout(() => {
      if (modal.open) modal.close();
      modal.remove();
    }, 200);
  };

  modal.querySelector('#closeReleaseDatesBtn')?.addEventListener('click', closeModal);
  modal.querySelector('#closeReleaseDatesFooterBtn')?.addEventListener('click', closeModal);
  modal.addEventListener('cancel', (e) => {
    e.preventDefault();
    closeModal();
  });
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });

  if (typeof modal.showModal === 'function') {
    modal.showModal();
  } else {
    modal.setAttribute('open', '');
  }
}
