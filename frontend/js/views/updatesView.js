/**
 * Updates Feed & Release Calendar View
 * Faithful modern implementation of the CPRcatalog calendar, seasonal/monthly filters,
 * productivity dynamics, and day-by-day timeline.
 */

import { Api } from '../api.js';
import { escapeHtml, resolvePosterUrl, resolveReleasePosterUrl, initCardImagesReveal, BLANK_PIXEL } from '../components/cards/cardUtils.js';

const SEASON_DEFINITIONS = [
  { key: 'winter', label: 'Зима', months: [1, 2, 3] },
  { key: 'spring', label: 'Весна', months: [4, 5, 6] },
  { key: 'summer', label: 'Літо', months: [7, 8, 9] },
  { key: 'autumn', label: 'Осінь', months: [10, 11, 12] },
];

const ANIME_SEASON_MAP = {
  winter: 'winter',
  spring: 'spring',
  summer: 'summer',
  fall: 'autumn',
  autumn: 'autumn',
};

const MONTHS_GENITIVE = [
  'січня', 'лютого', 'березня', 'квітня', 'травня', 'червня',
  'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня',
];

const MONTHS_NOMINATIVE = [
  'Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень',
  'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень',
];

const EVENT_PRIORITY = {
  instant: 0,
  end: 1,
  start: 2,
};

export async function renderUpdatesView(params, query, context = {}) {
  const app = document.getElementById('app');
  app.innerHTML = '<div class="ui-spinner spinner-center"></div>';

  try {
    const today = new Date();
    const seasonOptions = getSeasonOptions(today);

    // Initial state
    const state = {
      activeTab: query?.tab === 'feed' ? 'feed' : 'calendar',
      activeMode: 'season',
      seasonOptionId: seasonOptions.find(o => o.isCurrent && !o.isFuture)?.id || seasonOptions[0]?.id || '',
      monthValue: today.getMonth() + 1,
      monthStatus: 'start',
      yearValue: today.getFullYear(),
      yearStatus: 'start',
      generalStatsOpen: false,
      generalStatsMode: 'season',
    };

    // Fetch releases for timeline
    const releasesData = await Api.getReleasesTimeline();
    if (context?.isStale?.()) return;
    const timelineEvents = buildTimelineEvents(releasesData);

    let recentFeedData = null;
    let cachedGeneralStats = null;
    const getGeneralStats = () => {
      if (!cachedGeneralStats) {
        cachedGeneralStats = buildGeneralStats(timelineEvents, today);
      }
      return cachedGeneralStats;
    };

    function render({ restoreFocusSelector = null } = {}) {
      app.innerHTML = '';
      const page = document.createElement('div');
      page.className = 'updates-page';

      // 1. Header & Tab Switcher
      const headerSection = document.createElement('section');
      headerSection.className = 'updates-header';

      const filterLabel = state.activeTab === 'calendar' 
        ? getTimelineFilterLabel(state, seasonOptions, today) 
        : 'Свіжі оновлення серій та нові торент-роздачі каталогу';

      headerSection.innerHTML = `
        <span class="updates-eyebrow">${state.activeTab === 'calendar' ? 'Календар та статистика' : 'Стрічка оновлень'}</span>
        <h1 class="updates-title">${state.activeTab === 'calendar' ? 'Оновлення релізів' : 'Свіжі роздачі'}</h1>
        <div class="updates-active-filter-label">${formatMonoDigitsHtml(filterLabel)}</div>
        <div class="updates-mode-tabs" role="tablist" aria-label="Режим відображення">
          <button
            type="button"
            id="updatesTabCalendar"
            class="updates-mode-tab ${state.activeTab === 'calendar' ? 'is-active' : ''}"
            role="tab"
            aria-selected="${state.activeTab === 'calendar'}"
            tabindex="${state.activeTab === 'calendar' ? '0' : '-1'}"
            data-tab="calendar"
          >
            <i class="bi bi-calendar3-event" aria-hidden="true"></i> <span>Календар виходу</span>
          </button>
          <button
            type="button"
            id="updatesTabFeed"
            class="updates-mode-tab ${state.activeTab === 'feed' ? 'is-active' : ''}"
            role="tab"
            aria-selected="${state.activeTab === 'feed'}"
            tabindex="${state.activeTab === 'feed' ? '0' : '-1'}"
            data-tab="feed"
          >
            <i class="bi bi-broadcast" aria-hidden="true"></i> <span>Стрічка роздач</span>
          </button>
        </div>
      `;

      // Tab Switch Handlers
      const modeTablist = headerSection.querySelector('.updates-mode-tabs');
      modeTablist.querySelectorAll('.updates-mode-tab').forEach(tabBtn => {
        tabBtn.addEventListener('click', async () => {
          const tabName = tabBtn.getAttribute('data-tab');
          if (state.activeTab === tabName) return;
          const nextRestoreFocusSelector = tabBtn.matches(':focus-visible') ? `#${tabBtn.id}` : null;
          state.activeTab = tabName;
          if (tabName === 'feed' && !recentFeedData) {
            app.innerHTML = '<div class="ui-spinner spinner-center"></div>';
            recentFeedData = await Api.getRecentUpdates(40);
          }
          render({ restoreFocusSelector: nextRestoreFocusSelector });
        });
      });
      bindTablistKeyboard(modeTablist, { activateOnFocus: false });

      page.appendChild(headerSection);

      const tabPanel = document.createElement('div');
      tabPanel.className = 'updates-tab-panel';
      tabPanel.setAttribute('role', 'tabpanel');
      tabPanel.setAttribute('aria-labelledby', state.activeTab === 'calendar' ? 'updatesTabCalendar' : 'updatesTabFeed');

      if (state.activeTab === 'feed') {
        // Render Live Feed View
        tabPanel.appendChild(renderFeedSection(recentFeedData));
      } else {
        // Render CPRcatalog Calendar View
        // 2. Control Panel
        tabPanel.appendChild(renderControlsSection(state, seasonOptions, today, render));

        // 3. Stat Cards Summary
        tabPanel.appendChild(renderStatsSummarySection(state, timelineEvents, seasonOptions, today));

        // 4. General Stats & Productivity Table (Collapsible)
        tabPanel.appendChild(renderGeneralStatsSection(state, getGeneralStats, today, render));

        // 5. Day-by-Day Timeline
        tabPanel.appendChild(renderTimelineSection(state, timelineEvents, seasonOptions, today));
      }

      page.appendChild(tabPanel);
      app.appendChild(page);
      initCardImagesReveal(page);
      if (restoreFocusSelector) {
        page.querySelector(restoreFocusSelector)?.focus();
      }
    }

    render();

  } catch (err) {
    if (context?.isStale?.() || err?.name === 'AbortError') return;
    console.error('Updates View Error:', err);
    app.innerHTML = `<div class="empty-state-container">Помилка завантаження даних: ${escapeHtml(err.message)}</div>`;
  }
}

/* ══════════════════════════════════════════════════════
   CONTROLS PANEL
══════════════════════════════════════════════════════ */
function renderControlsSection(state, seasonOptions, today, rerender) {
  const container = document.createElement('section');
  container.className = 'updates-controls-grid';

  // 1. Season Control Card
  const seasonCard = document.createElement('div');
  seasonCard.className = `updates-control-card ${state.activeMode === 'season' ? 'is-active' : ''}`;
  seasonCard.innerHTML = `
    <div class="updates-control-header">
      <span class="updates-eyebrow">Сезонна статистика</span>
    </div>
    <div class="updates-control-actions">
      ${seasonOptions.map(opt => `
        <button type="button" 
          class="updates-pill ${state.activeMode === 'season' && opt.id === state.seasonOptionId ? 'is-active' : ''} ${opt.isFuture ? 'is-disabled' : ''}" 
          data-season-id="${opt.id}" 
          ${opt.isFuture ? 'disabled' : ''}>
          ${formatMonoDigitsHtml(opt.buttonLabel)}
        </button>
      `).join('')}
    </div>
  `;

  seasonCard.querySelectorAll('.updates-pill:not(:disabled)').forEach(btn => {
    btn.addEventListener('click', () => {
      state.activeMode = 'season';
      state.seasonOptionId = btn.getAttribute('data-season-id');
      rerender();
    });
  });

  // 2. Month Control Card
  const monthCard = document.createElement('div');
  monthCard.className = `updates-control-card ${state.activeMode === 'month' ? 'is-active' : ''}`;
  monthCard.innerHTML = `
    <div class="updates-control-header">
      <span class="updates-eyebrow">Місячна статистика</span>
      <span class="updates-control-meta">${MONTHS_NOMINATIVE[state.monthValue - 1]} <span class="mono-num">${today.getFullYear()}</span></span>
    </div>
    <div class="updates-control-actions split">
      <div class="updates-control-actions">
        <button type="button" class="updates-pill ${state.activeMode === 'month' && state.monthStatus === 'all' ? 'is-active' : ''}" data-mstatus="all">Все</button>
        <button type="button" class="updates-pill ${state.activeMode === 'month' && state.monthStatus === 'start' ? 'is-active' : ''}" data-mstatus="start">Почато</button>
        <button type="button" class="updates-pill ${state.activeMode === 'month' && state.monthStatus === 'end' ? 'is-active' : ''}" data-mstatus="end">Закінчено</button>
      </div>
      <div class="updates-select-wrap">
        <select class="updates-select" id="updatesMonthSelect" aria-label="Вибір місяця">
          ${MONTHS_NOMINATIVE.map((m, idx) => `
            <option value="${idx + 1}" ${state.monthValue === idx + 1 ? 'selected' : ''} ${idx + 1 > today.getMonth() + 1 ? 'disabled' : ''}>
              ${m}
            </option>
          `).join('')}
        </select>
      </div>
    </div>
  `;

  monthCard.querySelectorAll('[data-mstatus]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.activeMode = 'month';
      state.monthStatus = btn.getAttribute('data-mstatus');
      rerender();
    });
  });

  const monthSelect = monthCard.querySelector('#updatesMonthSelect');
  monthSelect.addEventListener('change', () => {
    state.activeMode = 'month';
    state.monthValue = Number(monthSelect.value);
    rerender();
  });

  // 3. Year Control Card
  const yearCard = document.createElement('div');
  yearCard.className = `updates-control-card ${state.activeMode === 'year' ? 'is-active' : ''}`;
  yearCard.innerHTML = `
    <div class="updates-control-header">
      <span class="updates-eyebrow">Річна статистика</span>
      <span class="updates-control-meta"><span class="mono-num">${state.yearValue}</span> рік</span>
    </div>
    <div class="updates-control-actions">
      <button type="button" class="updates-pill ${state.activeMode === 'year' && state.yearStatus === 'all' ? 'is-active' : ''}" data-ystatus="all">Все</button>
      <button type="button" class="updates-pill ${state.activeMode === 'year' && state.yearStatus === 'start' ? 'is-active' : ''}" data-ystatus="start">Почато</button>
      <button type="button" class="updates-pill ${state.activeMode === 'year' && state.yearStatus === 'end' ? 'is-active' : ''}" data-ystatus="end">Закінчено</button>
    </div>
  `;

  yearCard.querySelectorAll('[data-ystatus]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.activeMode = 'year';
      state.yearStatus = btn.getAttribute('data-ystatus');
      rerender();
    });
  });

  container.appendChild(seasonCard);
  container.appendChild(monthCard);
  container.appendChild(yearCard);

  return container;
}

/* ══════════════════════════════════════════════════════
   STAT CARDS SUMMARY
══════════════════════════════════════════════════════ */
function renderStatsSummarySection(state, events, seasonOptions, today) {
  const currentYear = today.getFullYear();
  const summary = document.createElement('section');

  const activeStats = getActiveStats(state, events, seasonOptions, currentYear);
  const isFour = activeStats.cards.length > 2;

  summary.className = `updates-stats-grid ${isFour ? 'grid-four' : 'grid-two'}`;
  summary.innerHTML = activeStats.cards.map(card => `
    <article class="updates-stat-card">
      <div class="updates-stat-icon"><i class="${card.icon}"></i></div>
      <div class="updates-stat-details">
        <span class="updates-stat-label">${escapeHtml(card.label)}</span>
        <strong class="updates-stat-value mono-num">${Number(card.value).toLocaleString('uk-UA')}</strong>
      </div>
    </article>
  `).join('');

  return summary;
}

/* ══════════════════════════════════════════════════════
   GENERAL STATS & PRODUCTIVITY TABLE
══════════════════════════════════════════════════════ */
function renderGeneralStatsSection(state, getGeneralStats, today, rerender) {
  const container = document.createElement('section');
  container.className = 'updates-general-stats-section';

  const stats = state.generalStatsOpen ? getGeneralStats() : null;
  const activePanelTabId = state.generalStatsMode === 'month' ? 'updatesGeneralTabMonth' : 'updatesGeneralTabSeason';

  container.innerHTML = `
    <div class="updates-toggle-wrap">
      <button
        type="button"
        class="updates-stats-toggle-btn"
        id="updatesStatsToggleBtn"
        aria-expanded="${state.generalStatsOpen}"
        aria-controls="updatesStatsCard"
      >
        <i class="bi ${state.generalStatsOpen ? 'bi-chevron-up' : 'bi-bar-chart-line'}" aria-hidden="true"></i>
        <span>${state.generalStatsOpen ? 'Сховати загальну статистику' : 'Показати всю статистику продуктивності'}</span>
      </button>
    </div>

    <div class="updates-general-stats-card" id="updatesStatsCard" ${state.generalStatsOpen ? '' : 'hidden'}>
      ${stats ? `
        <div class="updates-general-stats-header">
          <div>
            <span class="updates-eyebrow">Загальна динаміка</span>
            <h3 class="updates-title"><span class="mono-num">${today.getFullYear()}</span> рік</h3>
          </div>
          <div class="updates-general-stats-tabs" role="tablist" aria-label="Періодизація загальної статистики">
            <button
              type="button"
              id="updatesGeneralTabSeason"
              class="updates-pill ${state.generalStatsMode === 'season' ? 'is-active' : ''}"
              role="tab"
              aria-selected="${state.generalStatsMode === 'season'}"
              tabindex="${state.generalStatsMode === 'season' ? '0' : '-1'}"
              data-gmode="season"
            >Сезонна</button>
            <button
              type="button"
              id="updatesGeneralTabMonth"
              class="updates-pill ${state.generalStatsMode === 'month' ? 'is-active' : ''}"
              role="tab"
              aria-selected="${state.generalStatsMode === 'month'}"
              tabindex="${state.generalStatsMode === 'month' ? '0' : '-1'}"
              data-gmode="month"
            >Щомісячна</button>
          </div>
        </div>

        <div class="updates-table-wrap" role="tabpanel" aria-labelledby="${activePanelTabId}">
          <table class="updates-stats-table">
            <thead>
              <tr>
                <th scope="col">${state.generalStatsMode === 'month' ? 'Місяць' : 'Сезон'}</th>
                <th scope="col">Почато аніме</th>
                <th scope="col">Почато релізів</th>
                <th scope="col">Завершено аніме</th>
                <th scope="col">Завершено релізів</th>
                <th scope="col">Продуктивність</th>
              </tr>
            </thead>
            <tbody>
              ${(state.generalStatsMode === 'month' ? stats.monthlyRows : stats.seasonalRows).map(row => `
                <tr>
                  <th scope="row">${formatMonoDigitsHtml(row.label)}</th>
                  <td class="mono-cell">${row.startedAnimeCount}</td>
                  <td class="mono-cell">${row.startedReleaseCount}</td>
                  <td class="mono-cell">${row.finishedAnimeCount}</td>
                  <td class="mono-cell">${row.finishedReleaseCount}</td>
                  <td>
                    <span class="updates-growth-badge ${row.productivity.direction}">
                      ${row.productivity.icon ? `<i class="${row.productivity.icon}" aria-hidden="true"></i>` : ''}
                      <span>${row.productivity.label}</span>
                    </span>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : ''}
    </div>
  `;

  // Bind toggle
  const toggleBtn = container.querySelector('#updatesStatsToggleBtn');
  toggleBtn.addEventListener('click', () => {
    const restoreFocusSelector = toggleBtn.matches(':focus-visible') ? '#updatesStatsToggleBtn' : null;
    state.generalStatsOpen = !state.generalStatsOpen;
    rerender({ restoreFocusSelector });
  });

  // Bind general stats tabs
  const generalTablist = container.querySelector('.updates-general-stats-tabs');
  if (generalTablist) {
    generalTablist.querySelectorAll('[data-gmode]').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextMode = btn.getAttribute('data-gmode');
        if (state.generalStatsMode === nextMode) return;
        const restoreFocusSelector = btn.matches(':focus-visible') ? `#${btn.id}` : null;
        state.generalStatsMode = nextMode;
        rerender({ restoreFocusSelector });
      });
    });
    bindTablistKeyboard(generalTablist, { activateOnFocus: true });
  }

  return container;
}

/* ══════════════════════════════════════════════════════
   DAY-BY-DAY TIMELINE CALENDAR
══════════════════════════════════════════════════════ */
function renderTimelineSection(state, events, seasonOptions, today) {
  const container = document.createElement('section');
  container.className = 'updates-timeline-section';

  const filteredEvents = getTimelineEventsForState(state, events, seasonOptions, today);
  const dayGroups = groupTimelineByDayAndAnime(filteredEvents);

  if (!dayGroups.length) {
    container.innerHTML = `
      <div class="empty-state-container">
        <i class="bi bi-calendar-x empty-state-icon-lg" aria-hidden="true"></i>
        <h3>За цим фільтром подій не знайдено</h3>
        <p class="view-desc">Спробуйте вибрати інший сезон, місяць або статус подій.</p>
      </div>
    `;
    return container;
  }

  dayGroups.forEach(group => {
    const daySection = document.createElement('div');
    daySection.className = 'updates-day-group';

    daySection.innerHTML = `
      <div class="updates-day-header">
        <h3 class="updates-day-date">${formatMonoDigitsHtml(formatStructuredDate(group.dateKey))}</h3>
        <span class="updates-day-count"><span class="mono-num">${group.animes.length}</span> ${pluralize(group.animes.length, ['аніме', 'аніме', 'аніме'])}</span>
      </div>
      <div class="updates-day-cards">
        ${group.animes.map(renderTimelineAnimeCard).join('')}
      </div>
    `;

    container.appendChild(daySection);
  });

  return container;
}

function renderTimelineAnimeCard(animeGroup) {
  const poster = resolvePosterUrl(animeGroup.anime);
  const animeId = animeGroup.anime?.id;
  const animeHref = animeId ? `#/anime/${encodeURIComponent(animeId)}` : null;
  const escapedTitle = escapeHtml(animeGroup.displayTitle);

  const episodesLabel = animeGroup.episodesLabel
    ? `<span class="updates-meta-chip"><i class="bi bi-collection" aria-hidden="true"></i> ${formatMonoDigitsHtml(animeGroup.episodesLabel)} еп.</span>`
    : '';
  const formatLabel = animeGroup.anime?.format
    ? `<span class="updates-meta-chip"><i class="bi bi-tv" aria-hidden="true"></i> ${escapeHtml(animeGroup.anime.format)}</span>`
    : '';
  const yearLabel = animeGroup.anime?.year
    ? `<span class="updates-meta-chip mono-num"><i class="bi bi-calendar-event" aria-hidden="true"></i> ${escapeHtml(String(animeGroup.anime.year))}</span>`
    : '';
  const seasonLabel = animeGroup.anime?.season
    ? `<span class="updates-meta-chip"><i class="bi bi-cloud-sun" aria-hidden="true"></i> ${getSeasonLabelFromAnime(animeGroup.anime.season)}</span>`
    : '';

  const posterMediaHtml = poster
    ? `<img class="updates-anime-poster-img card-poster" src="${BLANK_PIXEL}" data-src="${escapeHtml(poster)}" alt="" loading="lazy">`
    : `<div class="card-poster-placeholder" aria-hidden="true"><i class="bi bi-image"></i></div>`;

  const posterHtml = animeHref
    ? `<a href="${animeHref}" class="updates-anime-poster-link" aria-label="${escapedTitle}">${posterMediaHtml}</a>`
    : `<div class="updates-anime-poster-link is-static">${posterMediaHtml}</div>`;

  const titleHtml = animeHref
    ? `<a href="${animeHref}" class="updates-anime-title-link">${escapedTitle}</a>`
    : `<div class="updates-anime-title-link is-static">${escapedTitle}</div>`;

  return `
    <article class="updates-anime-card">
      ${posterHtml}

      <div class="updates-anime-body">
        <div class="updates-anime-top">
          ${titleHtml}
          <div class="updates-anime-meta-row">
            ${formatLabel}
            ${yearLabel}
            ${seasonLabel}
            ${episodesLabel}
          </div>
        </div>

        <div class="updates-release-rows">
          ${animeGroup.events.map(event => {
            const teamsHtml = event.teams.length 
              ? event.teams.map(t => `
                  <span class="updates-release-team-item">
                    ${t.logo ? `<img class="updates-release-team-logo" src="${escapeHtml(t.logo)}" alt="">` : ''}
                    <span>${escapeHtml(t.name || 'Без назви')}</span>
                  </span>
                `).join('')
              : '<span class="updates-release-team-item is-empty">Команду не вказано</span>';

            let badgeText = 'Подія';
            let badgeClass = 'start';
            if (event.kind === 'start') { badgeText = 'Почато'; badgeClass = 'start'; }
            else if (event.kind === 'end') { badgeText = 'Закінчено'; badgeClass = 'end'; }
            else if (event.kind === 'instant') { badgeText = 'Одразу'; badgeClass = 'instant'; }

            const epStr = event.release.episodes
              ? `<span class="updates-release-episodes">${formatMonoDigitsHtml(event.release.episodes)} еп.</span>`
              : '';

            return `
              <a href="#/release/${encodeURIComponent(event.release.id)}" class="updates-release-row">
                <div class="updates-release-left">
                  <span class="updates-release-badge ${badgeClass}">${badgeText}</span>
                  <div class="updates-release-teams">${teamsHtml}</div>
                </div>
                <div class="updates-release-meta-right">
                  ${epStr}
                  <i class="bi bi-chevron-right updates-release-arrow" aria-hidden="true"></i>
                </div>
              </a>
            `;
          }).join('')}
        </div>
      </div>
    </article>
  `;
}

/* ══════════════════════════════════════════════════════
   LIVE FEED TAB (RECENT TORRENTS & EPISODES)
══════════════════════════════════════════════════════ */
function renderFeedSection(updates) {
  const container = document.createElement('section');
  container.className = 'updates-timeline-section';

  if (!updates || !updates.length) {
    container.innerHTML = '<div class="empty-state-container">Немає недавніх оновлень.</div>';
    return container;
  }

  container.innerHTML = `
    <div class="cards-list">
      ${updates.map(item => {
        const dateStr = item.update_time 
          ? new Date(item.update_time).toLocaleDateString('uk-UA', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) 
          : '';
        const poster = resolveReleasePosterUrl(item);
        const teams = item.teams?.map(t => escapeHtml(t.name)).join(', ') || 'Без назви';
        const isTorrent = item.update_type === 'torrent';

        return `
          <a href="#/release/${item.id}" class="ui-card list-mode">
            <div class="card-poster-wrapper">
              ${poster 
                ? `<img class="card-poster" src="${BLANK_PIXEL}" data-src="${escapeHtml(poster)}" alt="${escapeHtml(item.title)}" loading="lazy">` 
                : `<div class="card-poster-placeholder"><i class="bi bi-clock-history"></i></div>`
              }
            </div>
            <div class="card-content">
              <div class="card-badges-top-static">
                <span class="ui-badge ${isTorrent ? 'green' : 'blue'}">
                  ${isTorrent ? 'Новий торент' : 'Оновлено серії'}
                </span>
                <span class="update-date mono-num">${dateStr}</span>
              </div>
              <h3 class="card-title">${escapeHtml(item.title)}</h3>
              <span class="card-subtitle"><i class="bi bi-people"></i> ${teams}</span>
            </div>
          </a>
        `;
      }).join('')}
    </div>
  `;

  return container;
}

/* ══════════════════════════════════════════════════════
   TIMELINE LOGIC & DATA HELPERS (CPRcatalog Engine)
══════════════════════════════════════════════════════ */
function buildTimelineEvents(releases) {
  return releases
    .flatMap(release => {
      const anime = release.animeData || null;
      const startDate = parseStructuredDate(release.start_date);
      const endDate = parseStructuredDate(release.end_date);
      const episodesTotal = getEpisodeCount(anime?.episodes);
      const isInstant = (startDate && endDate && startDate.key === endDate.key) || (episodesTotal === 1 && startDate);

      if (isInstant && startDate) {
        return [createEvent('instant', startDate.key, release, anime)];
      }

      const items = [];
      if (startDate) {
        items.push(createEvent('start', startDate.key, release, anime));
      }
      if (endDate) {
        items.push(createEvent('end', endDate.key, release, anime));
      }
      return items;
    })
    .sort((a, b) => {
      if (a.dateKey !== b.dateKey) {
        return b.dateKey.localeCompare(a.dateKey);
      }
      if (EVENT_PRIORITY[a.kind] !== EVENT_PRIORITY[b.kind]) {
        return EVENT_PRIORITY[a.kind] - EVENT_PRIORITY[b.kind];
      }
      return a.displayTitle.localeCompare(b.displayTitle, 'uk');
    });
}

function createEvent(kind, dateKey, release, anime) {
  return {
    id: `${release.id}:${kind}:${dateKey}`,
    kind,
    dateKey,
    release,
    anime,
    displayTitle: anime?.title || release.title || 'Без назви',
    teams: Array.isArray(release.teams) ? release.teams : [],
  };
}

function groupTimelineByDayAndAnime(events) {
  const daysMap = new Map();

  events.forEach(event => {
    if (!daysMap.has(event.dateKey)) {
      daysMap.set(event.dateKey, {
        dateKey: event.dateKey,
        animeMap: new Map(),
      });
    }

    const dayGroup = daysMap.get(event.dateKey);
    const animeKey = event.anime?.id || `release:${event.release.id}`;

    if (!dayGroup.animeMap.has(animeKey)) {
      dayGroup.animeMap.set(animeKey, {
        animeKey,
        anime: event.anime,
        displayTitle: event.displayTitle,
        episodesLabel: event.anime?.episodes ? String(event.anime.episodes) : '',
        events: [],
      });
    }

    dayGroup.animeMap.get(animeKey).events.push(event);
  });

  return Array.from(daysMap.values())
    .sort((a, b) => b.dateKey.localeCompare(a.dateKey))
    .map(dayGroup => ({
      dateKey: dayGroup.dateKey,
      animes: Array.from(dayGroup.animeMap.values())
        .map(animeGroup => ({
          ...animeGroup,
          events: animeGroup.events.sort((a, b) => {
            if (EVENT_PRIORITY[a.kind] !== EVENT_PRIORITY[b.kind]) {
              return EVENT_PRIORITY[a.kind] - EVENT_PRIORITY[b.kind];
            }
            return (a.release.title || '').localeCompare(b.release.title || '', 'uk');
          }),
        }))
        .sort((a, b) => a.displayTitle.localeCompare(b.displayTitle, 'uk')),
    }));
}

function getActiveStats(state, events, seasonOptions, currentYear) {
  if (state.activeMode === 'month') {
    const filteredEvents = filterEventsByMonth(events, currentYear, state.monthValue, state.monthStatus);
    return {
      description: `Активний фільтр: ${MONTHS_NOMINATIVE[state.monthValue - 1]} ${currentYear} · ${getStatusDescriptionLabel(state.monthStatus)}.`,
      cards: createPeriodStatsCards(filteredEvents, state.monthStatus),
    };
  }

  if (state.activeMode === 'year') {
    const filteredEvents = filterEventsByYear(events, state.yearValue, state.yearStatus);
    return {
      description: `Активний фільтр: ${state.yearValue} рік · ${getStatusDescriptionLabel(state.yearStatus)}.`,
      cards: createPeriodStatsCards(filteredEvents, state.yearStatus),
    };
  }

  const option = getSeasonOptionById(seasonOptions, state.seasonOptionId) || seasonOptions[0];
  const filteredEvents = filterEventsByAnimeSeason(events, option);
  const stats = getEventsStats(filteredEvents);

  return {
    description: `Активний фільтр: аніме сезону ${option.label} ${option.year}.`,
    cards: [
      { label: 'Почато аніме', value: stats.startedAnimeCount, icon: 'bi bi-film' },
      { label: 'Почато релізів', value: stats.startedReleaseCount, icon: 'bi bi-collection-play' },
      { label: 'Завершено аніме', value: stats.finishedAnimeCount, icon: 'bi bi-check2-square' },
      { label: 'Завершено релізів', value: stats.finishedReleaseCount, icon: 'bi bi-flag' },
    ],
  };
}

function createPeriodStatsCards(events, status) {
  if (status === 'all') {
    const startedStats = getPeriodStats(filterEventsByStatus(events, 'start'));
    const finishedStats = getPeriodStats(filterEventsByStatus(events, 'end'));

    return [
      { label: 'Почато аніме', value: startedStats.animeCount, icon: 'bi bi-film' },
      { label: 'Почато релізів', value: startedStats.releaseCount, icon: 'bi bi-collection-play' },
      { label: 'Завершено аніме', value: finishedStats.animeCount, icon: 'bi bi-check2-square' },
      { label: 'Завершено релізів', value: finishedStats.releaseCount, icon: 'bi bi-flag' },
    ];
  }

  const stats = getPeriodStats(events);
  return [
    {
      label: status === 'start' ? 'Почато аніме' : 'Завершено аніме',
      value: stats.animeCount,
      icon: status === 'start' ? 'bi bi-film' : 'bi bi-check2-square',
    },
    {
      label: status === 'start' ? 'Почато релізів' : 'Завершено релізів',
      value: stats.releaseCount,
      icon: status === 'start' ? 'bi bi-collection-play' : 'bi bi-flag',
    },
  ];
}

function getPeriodStats(events) {
  const animeIds = new Set();
  const releaseIds = new Set();

  events.forEach(event => {
    releaseIds.add(event.release.id);
    if (event.anime?.id) {
      animeIds.add(event.anime.id);
    }
  });

  return {
    animeCount: animeIds.size,
    releaseCount: releaseIds.size,
  };
}

function getTimelineEventsForState(state, events, seasonOptions, today) {
  if (state.activeMode === 'month') {
    return filterEventsByMonth(events, today.getFullYear(), state.monthValue, state.monthStatus);
  }
  if (state.activeMode === 'year') {
    return filterEventsByYear(events, state.yearValue, state.yearStatus);
  }
  const option = getSeasonOptionById(seasonOptions, state.seasonOptionId) || seasonOptions[0];
  return filterEventsByAnimeSeason(events, option);
}

function getTimelineFilterLabel(state, seasonOptions, today) {
  if (state.activeMode === 'month') {
    return `Показано події за ${MONTHS_NOMINATIVE[state.monthValue - 1]} ${today.getFullYear()} · ${getStatusDescriptionLabel(state.monthStatus)}.`;
  }
  if (state.activeMode === 'year') {
    return `Показано події за ${state.yearValue} рік · ${getStatusDescriptionLabel(state.yearStatus)}.`;
  }
  const option = getSeasonOptionById(seasonOptions, state.seasonOptionId) || seasonOptions[0];
  return `Показано всі події для аніме сезону ${option.label} ${option.year}.`;
}

function filterEventsByAnimeSeason(events, seasonOption) {
  return events.filter(event => matchesAnimeSeason(event.anime, seasonOption));
}

function filterEventsByMonth(events, yearValue, monthValue, status) {
  return filterEventsByStatus(events, status).filter(event => {
    const date = parseStructuredDate(event.dateKey);
    return date && date.year === yearValue && date.month === monthValue;
  });
}

function filterEventsByYear(events, yearValue, status) {
  return filterEventsByStatus(events, status).filter(event => {
    const date = parseStructuredDate(event.dateKey);
    return date && date.year === yearValue;
  });
}

function filterEventsByStatus(events, status) {
  if (status === 'all') return events;
  if (status === 'start') {
    return events.filter(event => event.kind === 'start' || event.kind === 'instant');
  }
  return events.filter(event => event.kind === 'end' || event.kind === 'instant');
}

function matchesAnimeSeason(anime, seasonOption) {
  if (!anime) return false;
  const normalizedSeason = normalizeAnimeSeason(anime.season);
  const animeYear = Number(anime.year);
  return normalizedSeason === seasonOption.key && animeYear === seasonOption.year;
}

function buildGeneralStats(events, today) {
  const currentYear = today.getFullYear();
  const currentMonth = today.getMonth() + 1;
  const previousAutumn = SEASON_DEFINITIONS.find(s => s.key === 'autumn');
  const previousYearAutumnStats = getEventsStats(filterEventsBySeason(events, currentYear - 1, previousAutumn.key));
  const previousDecemberStats = getEventsStats(filterEventsByMonthRaw(events, currentYear - 1, 12));

  let prevSeasonStats = previousYearAutumnStats;
  const seasonalRows = [
    createReferenceRow(`${previousAutumn.label} ${currentYear - 1}`, previousYearAutumnStats),
    ...SEASON_DEFINITIONS.map(season => {
      const currentStats = getEventsStats(filterEventsBySeason(events, currentYear, season.key));
      const row = createRow(`${season.label} ${currentYear}`, currentStats, prevSeasonStats);
      prevSeasonStats = currentStats;
      return row;
    }),
  ];

  let prevMonthStats = previousDecemberStats;
  const monthlyRows = [
    createReferenceRow(`${MONTHS_NOMINATIVE[11]} ${currentYear - 1}`, previousDecemberStats),
    ...MONTHS_NOMINATIVE.map((monthLabel, index) => {
      const month = index + 1;
      const currentStats = getEventsStats(filterEventsByMonthRaw(events, currentYear, month));
      const row = createRow(`${monthLabel} ${currentYear}`, currentStats, prevMonthStats, month >= currentMonth);
      prevMonthStats = currentStats;
      return row;
    }),
  ];

  return {
    seasonalRows,
    monthlyRows,
  };
}

function createRow(label, currentStats, previousStats, isPending = false) {
  return {
    label,
    ...currentStats,
    productivity: isPending
      ? { direction: 'pending', label: 'Очікується', icon: 'bi bi-clock' }
      : getProductivityChange(currentStats.totalReleaseEvents, previousStats.totalReleaseEvents),
  };
}

function createReferenceRow(label, stats) {
  return {
    label,
    ...stats,
    productivity: { direction: 'neutral', label: 'База' },
  };
}

function getEventsStats(events) {
  const startedAnime = new Set();
  const finishedAnime = new Set();
  let startedReleaseCount = 0;
  let finishedReleaseCount = 0;

  events.forEach(event => {
    if (event.kind === 'start' || event.kind === 'instant') {
      startedReleaseCount += 1;
      if (event.anime?.id) startedAnime.add(event.anime.id);
    }
    if (event.kind === 'end' || event.kind === 'instant') {
      finishedReleaseCount += 1;
      if (event.anime?.id) finishedAnime.add(event.anime.id);
    }
  });

  return {
    startedAnimeCount: startedAnime.size,
    startedReleaseCount,
    finishedAnimeCount: finishedAnime.size,
    finishedReleaseCount,
    totalReleaseEvents: startedReleaseCount + finishedReleaseCount,
  };
}

function getProductivityChange(currentValue, previousValue) {
  if (previousValue === 0 && currentValue === 0) {
    return { direction: 'neutral', label: '0%' };
  }
  if (previousValue === 0) {
    return { direction: 'positive', label: '+100%' };
  }
  const percent = ((currentValue - previousValue) / previousValue) * 100;
  const roundedPercent = Math.round(percent);
  const direction = roundedPercent > 0 ? 'positive' : roundedPercent < 0 ? 'negative' : 'neutral';
  const sign = roundedPercent > 0 ? '+' : '';
  return {
    direction,
    label: `${sign}${roundedPercent}%`,
  };
}

function filterEventsBySeason(events, yearValue, seasonKey) {
  const season = SEASON_DEFINITIONS.find(item => item.key === seasonKey);
  if (!season) return [];
  return events.filter(event => {
    const date = parseStructuredDate(event.dateKey);
    return date && date.year === yearValue && season.months.includes(date.month);
  });
}

function filterEventsByMonthRaw(events, yearValue, monthValue) {
  return events.filter(event => {
    const date = parseStructuredDate(event.dateKey);
    return date && date.year === yearValue && date.month === monthValue;
  });
}

function getSeasonOptions(today) {
  const currentYear = today.getFullYear();
  const currentSeasonKey = getSeasonKeyByMonth(today.getMonth() + 1);
  const currentSeasonIndex = SEASON_DEFINITIONS.findIndex(s => s.key === currentSeasonKey);
  const options = SEASON_DEFINITIONS.map((season, index) => ({
    id: `${season.key}-${currentYear}`,
    key: season.key,
    year: currentYear,
    label: season.label,
    buttonLabel: season.label,
    isFuture: index > currentSeasonIndex,
    isCurrent: season.key === currentSeasonKey,
  }));

  if (today.getMonth() <= 2) {
    const prevAutumn = SEASON_DEFINITIONS.find(s => s.key === 'autumn');
    options.unshift({
      id: `${prevAutumn.key}-${currentYear - 1}`,
      key: prevAutumn.key,
      year: currentYear - 1,
      label: prevAutumn.label,
      buttonLabel: `${prevAutumn.label} ${currentYear - 1}`,
      isFuture: false,
      isCurrent: false,
    });
  }

  return options;
}

function getSeasonOptionById(seasonOptions, seasonId) {
  return seasonOptions.find(o => o.id === seasonId);
}

function parseStructuredDate(value) {
  if (!value || typeof value !== 'string') return null;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { key: value, year, month, day };
}

function formatStructuredDate(value) {
  const date = parseStructuredDate(value);
  if (!date) return 'Невідома дата';
  return `${date.day} ${MONTHS_GENITIVE[date.month - 1]} ${date.year} р.`;
}

function getSeasonKeyByMonth(month) {
  if (month >= 1 && month <= 3) return 'winter';
  if (month >= 4 && month <= 6) return 'spring';
  if (month >= 7 && month <= 9) return 'summer';
  return 'autumn';
}

function getSeasonLabelFromAnime(seasonValue) {
  const normalized = normalizeAnimeSeason(seasonValue);
  return SEASON_DEFINITIONS.find(s => s.key === normalized)?.label || seasonValue || 'Невідомо';
}

function normalizeAnimeSeason(seasonValue) {
  return ANIME_SEASON_MAP[String(seasonValue || '').toLowerCase()] || null;
}

function getEpisodeCount(value) {
  if (!value) return 0;
  const matches = String(value).match(/\d+/g);
  if (!matches || !matches.length) return 0;
  return Math.max(...matches.map(i => Number(i)));
}

function getStatusDescriptionLabel(status) {
  if (status === 'all') return 'Усі події';
  return status === 'start' ? 'Почато' : 'Закінчено';
}

function pluralize(value, forms) {
  const absValue = Math.abs(value) % 100;
  const lastDigit = absValue % 10;
  if (absValue > 10 && absValue < 20) return forms[2];
  if (lastDigit > 1 && lastDigit < 5) return forms[1];
  if (lastDigit === 1) return forms[0];
  return forms[2];
}

function formatMonoDigitsHtml(text) {
  return String(text ?? '')
    .split(/(\d+)/)
    .map((part, index) => (index % 2 === 1 ? `<span class="mono-num">${part}</span>` : escapeHtml(part)))
    .join('');
}

function bindTablistKeyboard(tablist, { activateOnFocus = false } = {}) {
  if (!tablist) return;
  const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
  if (!tabs.length) return;

  const syncRovingTabindex = activeTab => {
    tabs.forEach(tab => {
      tab.setAttribute('tabindex', tab === activeTab ? '0' : '-1');
    });
  };

  tabs.forEach((tab, index) => {
    tab.addEventListener('keydown', event => {
      let nextIndex = null;
      if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length;
      else if (event.key === 'Home') nextIndex = 0;
      else if (event.key === 'End') nextIndex = tabs.length - 1;

      if (nextIndex === null) return;
      event.preventDefault();
      const nextTab = tabs[nextIndex];
      syncRovingTabindex(nextTab);
      nextTab.focus();
      if (activateOnFocus && nextTab.getAttribute('aria-selected') !== 'true') {
        nextTab.click();
      }
    });
  });

  tablist.addEventListener('focusout', event => {
    if (event.relatedTarget && tablist.contains(event.relatedTarget)) return;
    const selectedTab = tabs.find(tab => tab.getAttribute('aria-selected') === 'true') || tabs[0];
    syncRovingTabindex(selectedTab);
  });
}
