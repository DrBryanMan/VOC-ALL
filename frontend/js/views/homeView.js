/**
 * Home View
 * Modern catalog hub with refined metrics, on-this-day history,
 * discovery spotlight (anime & releases), and recent additions feed.
 */

import { Api } from '../api.js';
import { escapeHtml, resolvePosterUrl, resolveReleasePosterUrl, initCardImagesReveal, BLANK_PIXEL, getWorksWord } from '../components/cards/cardUtils.js';
import { openMonthEventsModal } from '../components/monthEventsModal.js';

const UK_MONTHS_SHORT = ['січ.', 'лют.', 'бер.', 'квіт.', 'трав.', 'черв.', 'лип.', 'серп.', 'вер.', 'жовт.', 'лист.', 'груд.'];

let currentSpotlightMode = 'anime'; // 'anime' | 'release'
let cachedRandomAnime = null;
let cachedRandomRelease = null;
let currentFeedFilter = 'all'; // 'all' | 'anime' | 'releases'
let cachedLatestAnime = [];
let cachedLatestReleases = [];

export async function renderHomeView(params, query, context = {}) {
  const app = document.getElementById('app');
  app.innerHTML = '<div class="ui-spinner spinner-center"></div>';

  try {
    const today = new Date();
    const currentMonth = today.getMonth() + 1;
    const currentDay = today.getDate();

    // Fetch initial datasets in parallel
    const [
      stats,
      titlesWithRelData,
      onThisDayData,
      randomAnime,
      latestAnime,
      latestReleases,
      ongoingAnimeData,
      honorAlleyData,
    ] = await Promise.all([
      Api.getStats().catch(() => ({})),
      Api.getTitlesWithReleasesCount().catch(() => ({ count: 0 })),
      Api.getOnThisDay(currentMonth, currentDay).catch(() => ({
        releases: [],
        birthdays: [],
        upcoming_birthdays: [],
        teams_founded: [],
        is_fallback: true,
        releases_is_fallback: true,
      })),
      Api.getRandomAnime().catch(() => null),
      Api.getLatestAddedAnime(8).catch(() => []),
      Api.getLatestAddedReleases(8).catch(() => []),
      Api.getAnimeList({ status: 'ongoing', sort_by: 'last_edited_desc', limit: 6 }).catch(() => ({ items: [], meta: { total: 0 } })),
      Api.getHonorAlley().catch(() => ({ fallen: [], serving: [] })),
    ]);
    if (context?.isStale?.()) return;

    cachedRandomAnime = randomAnime;
    cachedLatestAnime = latestAnime || [];
    cachedLatestReleases = latestReleases || [];

    const totalTitles = Number(stats.total_titles || 0);
    const titlesWithReleases = Number(titlesWithRelData?.count || stats.titles_with_releases || 0);
    const totalReleases = Number(stats.total_releases || 0);
    const totalTeams = Number(stats.total_teams || 0);
    const totalPeople = Number(stats.total_people || 0);
    const completedReleases = Number(stats.completed_releases || 0);
    const activeTeams = Number(stats.active_teams || 0);
    const completedPercent = totalReleases > 0 ? Math.round((completedReleases / totalReleases) * 100) : 0;

    const formattedTodayDate = today.toLocaleDateString('uk-UA', { day: 'numeric', month: 'long' });

    app.innerHTML = `
      <div class="home-view">
        <!-- 1. Hero & Fast Navigation Section -->
        <section class="home-hero">
          <div class="home-hero-text">
            <span class="home-hero-badge"><i class="bi bi-shield-check"></i> Центр Прийняття Рішень / CPR</span>
            <h1 class="home-hero-title">Каталоґ українського озвучення</h1>
            <p class="home-hero-desc">Voice Over Catalog (VOC) — це база про ВСІ (ALL) релізи українського озвучення (та субтитрів).</p>
          </div>

          <!-- Catalog Capabilities Grid -->
          <div class="home-hero-features-grid">
            <a href="#/animes" class="home-hero-feature-card">
              <div class="home-hero-feature-top">
                <div class="home-hero-feature-icon" aria-hidden="true"><i class="bi bi-search"></i></div>
                <h3 class="home-hero-feature-title">Пошук та фільтри</h3>
              </div>
              <p class="home-hero-feature-desc">Розумний пошук тайтлів і персоналій з фільтрацією за роками, форматами та статусом</p>
            </a>

            <a href="#/releases" class="home-hero-feature-card">
              <div class="home-hero-feature-top">
                <div class="home-hero-feature-icon" aria-hidden="true"><i class="bi bi-collection-play"></i></div>
                <h3 class="home-hero-feature-title">База релізів</h3>
              </div>
              <p class="home-hero-feature-desc">Облік дубляжів, багатоголосок і субтитрів із джерелами перегляду онлайн та торентами</p>
            </a>

            <a href="#/teams" class="home-hero-feature-card">
              <div class="home-hero-feature-top">
                <div class="home-hero-feature-icon" aria-hidden="true"><i class="bi bi-people"></i></div>
                <h3 class="home-hero-feature-title">Студії та автори</h3>
              </div>
              <p class="home-hero-feature-desc">Каталог українських фандаб-команд, акторів озвучення, перекладачів і звукорежисерів</p>
            </a>

            <a href="#/updates" class="home-hero-feature-card">
              <div class="home-hero-feature-top">
                <div class="home-hero-feature-icon" aria-hidden="true"><i class="bi bi-calendar3-event"></i></div>
                <h3 class="home-hero-feature-title">Хронологія та події</h3>
              </div>
              <p class="home-hero-feature-desc">Стрічка свіжих оновлень, розклад прем'єр і фіналів та дати «У цей день в історії»</p>
            </a>
          </div>
        </section>

        <!-- 2. Hubs Navigation Grid (Counts live here) -->
        <section>
          <div class="home-section-header">
            <div class="home-section-title-wrap">
              <span class="home-section-eyebrow">Навігація</span>
              <h2 class="home-section-title">Розділи каталоґу</h2>
            </div>
          </div>

          <div class="home-hubs-grid">
            <a href="#/animes" class="home-hub-card">
              <div class="home-hub-top">
                <div class="home-hub-icon-wrap"><i class="bi bi-card-heading"></i></div>
                <span class="home-hub-count mono-num">${totalTitles.toLocaleString('uk-UA')}</span>
              </div>
              <h3 class="home-hub-title">Аніме</h3>
              <p class="home-hub-desc">Каталог тайтлів з постерами, жанрами, форматами та рейтингами</p>
              <div class="home-hub-chips">
                <span class="home-hub-chip" data-nav="#/animes?has_releases=true" title="Показати тільки тайтли з релізами">З релізами (<span class="mono-num">${titlesWithReleases.toLocaleString('uk-UA')}</span>)</span>
              </div>
            </a>

            <a href="#/releases" class="home-hub-card">
              <div class="home-hub-top">
                <div class="home-hub-icon-wrap"><i class="bi bi-collection-play"></i></div>
                <span class="home-hub-count mono-num">${totalReleases.toLocaleString('uk-UA')} <small style="color: var(--text-tertiary);">(${completedPercent}%)</small></span>
              </div>
              <h3 class="home-hub-title">Релізи</h3>
              <p class="home-hub-desc">Озвучення, субтитри, онлайн-джерела та торент-роздачі</p>
              <div class="home-hub-chips">
                <span class="home-hub-chip">Завершені (${completedReleases.toLocaleString('uk-UA')})</span>
                <span class="home-hub-chip">Онґоїнґи</span>
              </div>
            </a>

            <a href="#/teams" class="home-hub-card">
              <div class="home-hub-top">
                <div class="home-hub-icon-wrap"><i class="bi bi-people"></i></div>
                <span class="home-hub-count mono-num">${totalTeams.toLocaleString('uk-UA')} <small style="color: var(--text-tertiary);">(${activeTeams} акт.)</small></span>
              </div>
              <h3 class="home-hub-title">Команди</h3>
              <p class="home-hub-desc">Українські фандаб і фансаб студії та незалежні спільноти</p>
              <div class="home-hub-chips">
                <span class="home-hub-chip">Активні</span>
                <span class="home-hub-chip">Усі команди</span>
              </div>
            </a>

            <a href="#/people" class="home-hub-card">
              <div class="home-hub-top">
                <div class="home-hub-icon-wrap"><i class="bi bi-person"></i></div>
                <span class="home-hub-count mono-num">${totalPeople.toLocaleString('uk-UA')}</span>
              </div>
              <h3 class="home-hub-title">Люди</h3>
              <p class="home-hub-desc">Актори дубляжу, багатоголоски, перекладачі та звукорежисери</p>
              <div class="home-hub-chips">
                <span class="home-hub-chip">Актори дубляжу</span>
                <span class="home-hub-chip">Перекладачі</span>
              </div>
            </a>

            <a href="#/posters" class="home-hub-card">
              <div class="home-hub-top">
                <div class="home-hub-icon-wrap"><i class="bi bi-images"></i></div>
                <span class="home-hub-count"><i class="bi bi-palette"></i> Галерея</span>
              </div>
              <h3 class="home-hub-title">Постери</h3>
              <p class="home-hub-desc">Галерея локалізованих українських та авторських арт-постерів</p>
              <div class="home-hub-chips">
                <span class="home-hub-chip">Оригінальні</span>
                <span class="home-hub-chip">Адаптовані</span>
              </div>
            </a>

            <a href="#/updates" class="home-hub-card">
              <div class="home-hub-top">
                <div class="home-hub-icon-wrap"><i class="bi bi-calendar3-event"></i></div>
                <span class="home-hub-count"><i class="bi bi-broadcast"></i> Стрічка</span>
              </div>
              <h3 class="home-hub-title">Оновлення</h3>
              <p class="home-hub-desc">Календар прем'єр і фіналів та стрічка свіжих серій і торентів</p>
              <div class="home-hub-chips">
                <span class="home-hub-chip">Хронологія</span>
                <span class="home-hub-chip">Торенти</span>
              </div>
            </a>
          </div>
        </section>

        <!-- 2b. Currently Ongoing Anime Titles -->
        ${renderOngoingTitlesSection(ongoingAnimeData)}

        <!-- 3. Dual Showcase: "On This Day" + "What to watch (Spotlight)" -->
        <section class="home-showcase-grid">
          <!-- On This Day -->
          <div class="home-showcase-card">
            <div class="home-on-this-day-header">
              <div class="home-on-this-day-title-wrap">
                <div class="home-on-this-day-icon"><i class="bi bi-clock-history"></i></div>
                <div>
                  <h3 class="home-hub-title">У цей день в історії</h3>
                  <span class="home-on-this-day-date mono-num">
                    ${formattedTodayDate}${onThisDayData.is_fallback && !(onThisDayData.birthdays || []).length ? ' • найближчі події' : ''}
                  </span>
                </div>
              </div>
              <div class="home-on-this-day-actions">
                <button type="button" id="homeOpenMonthEventsBtn" class="home-month-events-btn" title="Переглянути календар подій за місяць">
                  <i class="bi bi-calendar3"></i> <span>Всі події місяця</span>
                </button>
              </div>
            </div>

            <div class="home-on-this-day-list">
              ${renderOnThisDayMultiList(onThisDayData, today, currentMonth)}
            </div>
          </div>

          <!-- Spotlight / What to Watch -->
          <div class="home-showcase-card home-spotlight-card">
            <div class="home-spotlight-header">
              <div class="home-on-this-day-title-wrap">
                <div class="home-on-this-day-icon"><i class="bi bi-stars"></i></div>
                <div>
                  <h3 class="home-hub-title">Що подивитися?</h3>
                  <span class="home-hub-desc">Випадкова перлина каталоґу</span>
                </div>
              </div>
              <div class="home-spotlight-controls">
                <div class="home-spotlight-tabs">
                  <button type="button" class="home-spotlight-tab ${currentSpotlightMode === 'anime' ? 'is-active' : ''}" data-spotlight="anime">
                    <i class="bi bi-film"></i> Тайтл
                  </button>
                  <button type="button" class="home-spotlight-tab ${currentSpotlightMode === 'release' ? 'is-active' : ''}" data-spotlight="release">
                    <i class="bi bi-collection-play"></i> Реліз
                  </button>
                </div>
                <button type="button" id="homeShuffleSpotlightBtn" class="ui-btn icon-btn" title="Підібрати інший варіант">
                  <i class="bi bi-shuffle"></i> <span>Інше 🎲</span>
                </button>
              </div>
            </div>

            <div id="homeSpotlightContainer">
              ${renderSpotlightAnimeContent(randomAnime)}
            </div>
          </div>
        </section>

        <!-- 4. Recent Additions Feed -->
        <section class="home-updates-section">
          <div class="home-section-header">
            <div class="home-section-title-wrap">
              <span class="home-section-eyebrow">Каталоґ</span>
              <h2 class="home-section-title">Останні надходження</h2>
            </div>
            <div class="home-feed-header-actions">
              <div class="home-feed-filters" id="homeFeedFilters">
                <button type="button" class="home-feed-filter ${currentFeedFilter === 'all' ? 'is-active' : ''}" data-feed="all">Усе</button>
                <button type="button" class="home-feed-filter ${currentFeedFilter === 'anime' ? 'is-active' : ''}" data-feed="anime">Тайтли</button>
                <button type="button" class="home-feed-filter ${currentFeedFilter === 'releases' ? 'is-active' : ''}" data-feed="releases">Релізи</button>
              </div>
              <a href="#/updates" class="home-section-link">Всі оновлення <i class="bi bi-arrow-right"></i></a>
            </div>
          </div>

          <div class="home-updates-grid" id="homeLatestAdditionsGrid">
            ${renderLatestAdditionsGrid(currentFeedFilter, cachedLatestAnime, cachedLatestReleases)}
          </div>
        </section>

        <!-- 4b. Honor Alley ("Алея слави") -->
        ${renderHonorAlleySection(honorAlleyData)}

        <!-- 5. Curated Formats & Directions (No raw genres) -->
        <section>
          <div class="home-section-header">
            <div class="home-section-title-wrap">
              <span class="home-section-eyebrow">Швидкий старт</span>
              <h2 class="home-section-title">Популярні напрямки</h2>
            </div>
          </div>

          <div class="home-tags-container">
            <a href="#/animes?format=ТБ" class="home-tag-pill"><i class="bi bi-tv"></i> ТВ-серіали</a>
            <a href="#/animes?format=Фільм" class="home-tag-pill"><i class="bi bi-film"></i> Повнометражні фільми</a>
            <a href="#/animes?format=OVA" class="home-tag-pill"><i class="bi bi-disc"></i> OVA / ONA</a>
            <a href="#/releases?status=Завершено" class="home-tag-pill"><i class="bi bi-check2-all"></i> Завершені релізи</a>
            <a href="#/releases?status=Онґоїнґ" class="home-tag-pill"><i class="bi bi-play-circle"></i> Онґоїнґи (в процесі)</a>
            <a href="#/releases?type=audio" class="home-tag-pill"><i class="bi bi-mic"></i> Українське озвучення</a>
            <a href="#/releases?type=sub" class="home-tag-pill"><i class="bi bi-badge-cc"></i> Українські субтитри</a>
            <a href="#/teams?status=Активна" class="home-tag-pill"><i class="bi bi-fire"></i> Активні команди</a>
            <a href="#/updates" class="home-tag-pill"><i class="bi bi-clock-history"></i> Календар та хронологія</a>
          </div>
        </section>
      </div>
    `;

    // Initialize Images Lazy Reveal
    initCardImagesReveal(app);

    // Bind Month Events Calendar Button
    const openMonthBtn = document.getElementById('homeOpenMonthEventsBtn');
    if (openMonthBtn) {
      openMonthBtn.addEventListener('click', () => {
        openMonthEventsModal(currentMonth);
      });
    }

    // Bind Spotlight Mode Switcher Tabs
    const spotlightTabs = app.querySelectorAll('.home-spotlight-tab');
    spotlightTabs.forEach(tab => {
      tab.addEventListener('click', async () => {
        const mode = tab.getAttribute('data-spotlight');
        if (mode === currentSpotlightMode) return;
        currentSpotlightMode = mode;
        spotlightTabs.forEach(t => t.classList.toggle('is-active', t.getAttribute('data-spotlight') === mode));
        await updateSpotlightDisplay();
      });
    });

    // Bind Shuffle Spotlight Button
    const shuffleBtn = document.getElementById('homeShuffleSpotlightBtn');
    if (shuffleBtn) {
      shuffleBtn.addEventListener('click', async () => {
        await updateSpotlightDisplay(true);
      });
    }

    // Bind Feed Filter Tabs
    const feedFilters = app.querySelectorAll('.home-feed-filter');
    feedFilters.forEach(btn => {
      btn.addEventListener('click', () => {
        const filter = btn.getAttribute('data-feed');
        if (filter === currentFeedFilter) return;
        currentFeedFilter = filter;
        feedFilters.forEach(b => b.classList.toggle('is-active', b.getAttribute('data-feed') === filter));
        const grid = document.getElementById('homeLatestAdditionsGrid');
        if (grid) {
          grid.innerHTML = renderLatestAdditionsGrid(currentFeedFilter, cachedLatestAnime, cachedLatestReleases);
          initCardImagesReveal(grid);
        }
      });
    });

    app.querySelectorAll('.home-hub-chip[data-nav]').forEach(chip => {
      chip.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        window.location.hash = chip.dataset.nav;
      });
    });

  } catch (err) {
    if (context?.isStale?.() || err?.name === 'AbortError') return;
    console.error('Home View Error:', err);
    app.innerHTML = `<div class="empty-state-container">Помилка завантаження даних: ${escapeHtml(err.message)}</div>`;
  }
}

async function updateSpotlightDisplay(forceFetch = false) {
  const container = document.getElementById('homeSpotlightContainer');
  const shuffleBtn = document.getElementById('homeShuffleSpotlightBtn');
  if (!container) return;

  if (shuffleBtn) shuffleBtn.disabled = true;
  container.style.opacity = '0.5';

  try {
    if (currentSpotlightMode === 'release') {
      if (forceFetch || !cachedRandomRelease) {
        cachedRandomRelease = await Api.getRandomRelease();
      }
      container.innerHTML = renderSpotlightReleaseContent(cachedRandomRelease);
    } else {
      if (forceFetch || !cachedRandomAnime) {
        cachedRandomAnime = await Api.getRandomAnime();
      }
      container.innerHTML = renderSpotlightAnimeContent(cachedRandomAnime);
    }
    initCardImagesReveal(container);
  } catch (e) {
    console.error('Failed to update spotlight:', e);
  } finally {
    container.style.opacity = '1';
    if (shuffleBtn) shuffleBtn.disabled = false;
  }
}

function renderOngoingTitlesSection(data) {
  const items = data?.items || [];
  if (!items.length) return '';

  const totalOngoing = Number(data?.meta?.total || items.length);

  return `
    <section class="home-ongoing-section" aria-labelledby="homeOngoingHeading">
      <div class="home-section-header">
        <div class="home-section-title-wrap">
          <span class="home-section-eyebrow">Зараз в озвученні</span>
          <h2 class="home-section-title" id="homeOngoingHeading">Онґоїнґи</h2>
        </div>
        <a href="#/animes?status=ongoing" class="home-section-link" title="Перейти до каталогу з фільтром за статусом онґоїнґ">
          <span>Всі онґоїнґи (<span class="mono-num">${totalOngoing.toLocaleString('uk-UA')}</span>)</span>
          <i class="bi bi-arrow-right"></i>
        </a>
      </div>

      <div class="home-ongoing-grid">
        ${items.map(a => {
          const poster = resolvePosterUrl(a);
          const epText = a.episodes ? `${a.episodes} еп.` : '';
          const metaParts = [a.format, a.year].filter(Boolean);
          return `
            <a href="#/anime/${a.id}" class="home-ongoing-card" title="${escapeHtml(a.title)}">
              <div class="home-ongoing-poster-wrap">
                ${poster
                  ? `<img class="home-ongoing-poster card-poster" src="${BLANK_PIXEL}" data-src="${escapeHtml(poster)}" alt="${escapeHtml(a.title)}" loading="lazy" decoding="async">`
                  : `<div class="card-poster-placeholder"><i class="bi bi-film"></i></div>`
                }
                <span class="home-ongoing-badge"><i class="bi bi-broadcast"></i> Онґоїнґ</span>
                ${epText ? `<span class="home-ongoing-ep-badge">${escapeHtml(epText)}</span>` : ''}
              </div>
              <div class="home-ongoing-info">
                <h3 class="home-ongoing-title">${escapeHtml(a.title)}</h3>
                <span class="home-ongoing-meta">${metaParts.length ? escapeHtml(metaParts.join(' • ')) : 'Каталог аніме'}</span>
              </div>
            </a>
          `;
        }).join('')}
      </div>
    </section>
  `;
}

function formatBirthdayDateLabel(person) {
  if (person.birth_month && person.birth_day) {
    const monthName = UK_MONTHS_SHORT[person.birth_month - 1] || '';
    return `${person.birth_day} ${monthName}`.trim();
  }
  return person.birth_date || '';
}

function renderBirthdayHistoryCard(p, isUpcoming = false) {
  const roles = p.roles?.join(', ') || 'Учасник спільноти';
  const dateLabel = isUpcoming ? formatBirthdayDateLabel(p) : (p.birth_date || formatBirthdayDateLabel(p));
  const untilLabel = isUpcoming && Number.isFinite(p.days_until) && p.days_until > 0
    ? `• через ${p.days_until} дн.`
    : '';

  return `
    <a href="#/person/${p.id}" class="home-history-item home-history-item--primary" title="Відкрити сторінку ${escapeHtml(p.name)}">
      <div class="home-history-avatar">
        ${p.avatar
          ? `<img src="${escapeHtml(p.avatar)}" alt="${escapeHtml(p.name)}" loading="lazy" decoding="async" onerror="this.replaceWith(Object.assign(document.createElement('i'),{className:'bi bi-person'}))">`
          : '<i class="bi bi-person"></i>'
        }
      </div>
      <div class="home-history-content">
        <div class="home-history-badges">
          <span class="home-history-tag ${isUpcoming ? 'upcoming' : 'birthday'}">
            <i class="bi bi-cake2"></i> ${isUpcoming ? 'Скоро ДН' : 'День народження'}
          </span>
          ${dateLabel ? `<span class="home-history-year mono-num">${escapeHtml(dateLabel)}</span>` : ''}
          ${untilLabel ? `<span class="home-history-year mono-num">${escapeHtml(untilLabel)}</span>` : ''}
        </div>
        <h4 class="home-history-title">${escapeHtml(p.name)}</h4>
        <span class="home-history-team"><i class="bi bi-person-badge"></i> ${escapeHtml(roles)}</span>
      </div>
    </a>
  `;
}

function renderOnThisDayMultiList(data, today, currentMonth) {
  const birthdays = data.birthdays || [];
  const upcomingBirthdays = data.upcoming_birthdays || [];
  const teamsFounded = data.teams_founded || [];
  const releases = data.releases || data.events || [];

  const hasBirthdaysSection = birthdays.length > 0 || upcomingBirthdays.length > 0;
  const secondaryItems = [
    ...teamsFounded.map(t => ({ type: 'team', data: t })),
    ...releases.map(r => ({ type: 'release', data: r })),
  ];

  if (!hasBirthdaysSection && !secondaryItems.length) {
    return `
      <div class="empty-state-container is-compact">
        <p>Пам'ятних подій на сьогодні не зафіксовано.</p>
        <button type="button" class="home-month-events-btn" onclick="document.getElementById('homeOpenMonthEventsBtn')?.click();">
          <i class="bi bi-calendar3"></i> <span>Переглянути події за місяць</span>
        </button>
      </div>
    `;
  }

  const currentYear = today.getFullYear();
  const blocks = [];

  // 1. Birthdays (Primary priority: exact today, else upcoming fallback)
  if (birthdays.length > 0) {
    blocks.push(`
      <div class="home-otd-section-group">
        <div class="home-otd-subhead home-otd-subhead--primary">
          <i class="bi bi-cake2"></i>
          <span>Дні народження сьогодні</span>
        </div>
        ${birthdays.map(p => renderBirthdayHistoryCard(p, false)).join('')}
      </div>
    `);
  } else if (upcomingBirthdays.length > 0) {
    blocks.push(`
      <div class="home-otd-section-group">
        <div class="home-otd-subhead home-otd-subhead--primary">
          <i class="bi bi-cake2"></i>
          <span>Найближчі дні народження</span>
        </div>
        ${upcomingBirthdays.slice(0, 3).map(p => renderBirthdayHistoryCard(p, true)).join('')}
      </div>
    `);
  }

  // 2. Releases & Team Anniversaries (Secondary priority)
  const secondaryLimit = hasBirthdaysSection ? 2 : 4;
  if (secondaryItems.length > 0) {
    const secondaryHtml = secondaryItems.slice(0, secondaryLimit).map(item => {
      if (item.type === 'team') {
        const t = item.data;
        const foundedYear = t.founded ? new Date(t.founded).getFullYear() : null;
        const yearsAgo = (foundedYear && currentYear > foundedYear) ? currentYear - foundedYear : 0;
        return `
          <a href="#/team/${t.id}" class="home-history-item home-history-item--compact" title="Відкрити команду ${escapeHtml(t.name)}">
            <div class="home-history-team-logo">
              ${t.logo
                ? `<img src="${escapeHtml(t.logo)}" alt="${escapeHtml(t.name)}" loading="lazy" decoding="async" onerror="this.replaceWith(Object.assign(document.createElement('i'),{className:'bi bi-people'}))">`
                : '<i class="bi bi-people"></i>'
              }
            </div>
            <div class="home-history-content">
              <div class="home-history-badges">
                <span class="home-history-tag team-anniv"><i class="bi bi-flag"></i> Заснування</span>
                ${foundedYear ? `<span class="home-history-year mono-num">${foundedYear}</span>` : ''}
                ${yearsAgo > 0 ? `<span class="home-history-year mono-num">• ${yearsAgo} ${getYearsWord(yearsAgo)} тому</span>` : ''}
              </div>
              <h4 class="home-history-title">${escapeHtml(t.name)}</h4>
              <span class="home-history-team"><i class="bi bi-shield-check"></i> ${escapeHtml(t.status || 'Студія')}</span>
            </div>
          </a>
        `;
      }

      const event = item.data;
      const poster = resolveReleasePosterUrl(event);
      const dateObj = event.event_date ? new Date(event.event_date) : null;
      const eventYear = dateObj ? dateObj.getFullYear() : (event.anime_year ? Number(event.anime_year) : null);
      const yearsAgo = (eventYear && currentYear > eventYear) ? currentYear - eventYear : 0;
      const dateFormatted = dateObj ? dateObj.toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' }) : '';

      let tagClass = 'start';
      let tagLabel = 'Прем\'єра';
      if (event.event_type === 'end') {
        tagClass = 'end';
        tagLabel = 'Фінал';
      } else if (event.event_type === 'instant') {
        tagClass = 'instant';
        tagLabel = 'Випуск';
      }

      const teamNames = event.teams?.map(t => escapeHtml(t.name)).join(', ') || 'Без команди';

      return `
        <a href="#/release/${event.id}" class="home-history-item home-history-item--compact" title="Відкрити реліз ${escapeHtml(event.title)}">
          <div class="home-history-thumb-wrapper">
            ${poster
              ? `<img class="home-history-thumb card-poster" src="${BLANK_PIXEL}" data-src="${escapeHtml(poster)}" alt="${escapeHtml(event.title)}" loading="lazy" decoding="async">`
              : `<div class="card-poster-placeholder"><i class="bi bi-clock"></i></div>`
            }
          </div>
          <div class="home-history-content">
            <div class="home-history-badges">
              <span class="home-history-tag ${tagClass}">${tagLabel}</span>
              <span class="home-history-year mono-num">${dateFormatted} ${eventYear ? `(${eventYear})` : ''}</span>
              ${yearsAgo > 0 ? `<span class="home-history-year mono-num">• ${yearsAgo} ${getYearsWord(yearsAgo)} тому</span>` : ''}
            </div>
            <h4 class="home-history-title">${escapeHtml(event.title)}</h4>
            <span class="home-history-team"><i class="bi bi-people"></i> ${teamNames}</span>
          </div>
        </a>
      `;
    }).join('');

    blocks.push(`
      <div class="home-otd-section-group">
        <div class="home-otd-subhead ${hasBirthdaysSection ? 'home-otd-subhead--secondary' : ''}">
          <i class="bi bi-film"></i>
          <span>${data.releases_is_fallback ? 'Події місяця' : 'Релізи та команди у цей день'}</span>
        </div>
        ${secondaryHtml}
      </div>
    `);
  }

  return blocks.join('');
}

function renderSpotlightAnimeContent(anime) {
  if (!anime) {
    return `<div class="empty-state-container" style="padding: 24px 10px;">Не вдалося завантажити рекомендацію.</div>`;
  }

  const poster = resolvePosterUrl(anime);
  const score = anime.score_mal || anime.score_hikka;
  const scoreText = score ? `★ <span class="mono-num">${Number(score).toFixed(2)}</span>` : '';
  const metaLine = [anime.format, anime.year ? `<span class="mono-num">${escapeHtml(anime.year)}</span>` : '', anime.episodes ? `<span class="mono-num">${escapeHtml(anime.episodes)}</span> еп.` : ''].filter(Boolean).join(' • ');
  const teams = anime.teams?.map(t => escapeHtml(t.name)).join(', ') || '';

  return `
    <div class="home-spotlight-inner">
      <div class="home-spotlight-poster-wrap">
        ${poster 
          ? `<img class="home-spotlight-poster card-poster" src="${BLANK_PIXEL}" data-src="${escapeHtml(poster)}" alt="${escapeHtml(anime.title)}" loading="lazy">` 
          : `<div class="card-poster-placeholder"><i class="bi bi-film"></i></div>`
        }
      </div>
      <div class="home-spotlight-body">
        <div class="home-spotlight-badges">
          ${scoreText ? `<span class="home-spotlight-score">${scoreText}</span>` : ''}
          <span class="home-spotlight-format">${metaLine}</span>
        </div>
        <h4 class="home-spotlight-title">${escapeHtml(anime.title)}</h4>
        ${anime.romaji ? `<span class="home-spotlight-romaji">${escapeHtml(anime.romaji)}</span>` : ''}
        ${anime.genre ? `<p class="home-spotlight-genres">${escapeHtml(anime.genre)}</p>` : ''}
        ${teams ? `<span class="home-history-team"><i class="bi bi-people"></i> ${teams}</span>` : ''}
        <div class="home-spotlight-actions">
          <a href="#/anime/${anime.id}" class="ui-btn primary">
            <span>Відкрити аніме</span> <i class="bi bi-arrow-right"></i>
          </a>
        </div>
      </div>
    </div>
  `;
}

function renderSpotlightReleaseContent(rel) {
  if (!rel) {
    return `<div class="empty-state-container" style="padding: 24px 10px;">Не вдалося завантажити рекомендацію.</div>`;
  }

  const poster = resolveReleasePosterUrl(rel);
  const animeTitle = rel.anime_title || '';
  const teams = rel.teams?.map(t => escapeHtml(t.name)).join(', ') || 'Без назви';
  const episodesStr = rel.episodes ? `${rel.episodes} серій (озв.)` : (rel.episodes_sub ? `${rel.episodes_sub} серій (суб.)` : '');

  return `
    <div class="home-spotlight-inner">
      <div class="home-spotlight-poster-wrap">
        ${poster 
          ? `<img class="home-spotlight-poster card-poster" src="${BLANK_PIXEL}" data-src="${escapeHtml(poster)}" alt="${escapeHtml(rel.title)}" loading="lazy" decoding="async">` 
          : `<div class="card-poster-placeholder"><i class="bi bi-collection-play"></i></div>`
        }
      </div>
      <div class="home-spotlight-body">
        <div class="home-spotlight-badges">
          <span class="home-update-type release">Реліз</span>
          ${rel.status ? `<span class="home-spotlight-format">${escapeHtml(rel.status)}</span>` : ''}
          ${episodesStr ? `<span class="home-spotlight-format mono-num">${escapeHtml(episodesStr)}</span>` : ''}
        </div>
        <h4 class="home-spotlight-title">${escapeHtml(rel.title)}</h4>
        ${animeTitle ? `<span class="home-spotlight-romaji"><i class="bi bi-film"></i> ${escapeHtml(animeTitle)}</span>` : ''}
        <span class="home-history-team"><i class="bi bi-people"></i> ${teams}</span>
        <div class="home-spotlight-actions">
          <a href="#/release/${rel.id}" class="ui-btn primary">
            <span>Відкрити реліз</span> <i class="bi bi-arrow-right"></i>
          </a>
        </div>
      </div>
    </div>
  `;
}

function renderLatestAdditionsGrid(filter, latestAnime, latestReleases) {
  let items = [];

  if (filter === 'anime') {
    items = latestAnime.map(a => ({ type: 'anime', data: a, time: new Date(a.created_time || 0).getTime() }));
  } else if (filter === 'releases') {
    items = latestReleases.map(r => ({ type: 'release', data: r, time: new Date(r.created_time || 0).getTime() }));
  } else {
    // All: merge and sort by created_time descending
    const animeItems = latestAnime.map(a => ({ type: 'anime', data: a, time: new Date(a.created_time || 0).getTime() }));
    const releaseItems = latestReleases.map(r => ({ type: 'release', data: r, time: new Date(r.created_time || 0).getTime() }));
    items = [...animeItems, ...releaseItems].sort((a, b) => b.time - a.time).slice(0, 8);
  }

  if (!items.length) {
    return `<div class="empty-state-container">Немає записів для відображення</div>`;
  }

  return items.map(item => {
    if (item.type === 'anime') {
      const a = item.data;
      const poster = resolvePosterUrl(a);
      const dateStr = a.created_time 
        ? new Date(a.created_time).toLocaleDateString('uk-UA', { day: '2-digit', month: 'short' }) 
        : '';
      const meta = [a.format, a.year].filter(Boolean).join(' • ');

      return `
        <a href="#/anime/${a.id}" class="home-update-card" title="${escapeHtml(a.title)}">
          <div class="home-update-poster-wrap">
            ${poster 
              ? `<img class="home-update-poster card-poster" src="${BLANK_PIXEL}" data-src="${escapeHtml(poster)}" alt="${escapeHtml(a.title)}" loading="lazy">` 
              : `<div class="card-poster-placeholder"><i class="bi bi-film"></i></div>`
            }
          </div>
          <div class="home-update-info">
            <div class="home-update-badge-row">
              <span class="home-update-type anime">Тайтл</span>
              <span class="home-update-time mono-num">${dateStr}</span>
            </div>
            <h4 class="home-update-title">${escapeHtml(a.title)}</h4>
            <span class="home-update-teams">${escapeHtml(meta || 'Каталог аніме')}</span>
          </div>
        </a>
      `;
    }

    // Release
    const r = item.data;
    const poster = resolveReleasePosterUrl(r);
    const dateStr = r.created_time 
      ? new Date(r.created_time).toLocaleDateString('uk-UA', { day: '2-digit', month: 'short' }) 
      : '';
    const teams = r.teams?.map(t => escapeHtml(t.name)).join(', ') || 'Без назви';

    return `
      <a href="#/release/${r.id}" class="home-update-card" title="${escapeHtml(r.title)}">
        <div class="home-update-poster-wrap">
          ${poster 
            ? `<img class="home-update-poster card-poster" src="${BLANK_PIXEL}" data-src="${escapeHtml(poster)}" alt="${escapeHtml(r.title)}" loading="lazy" decoding="async">` 
            : `<div class="card-poster-placeholder"><i class="bi bi-collection-play"></i></div>`
          }
        </div>
        <div class="home-update-info">
          <div class="home-update-badge-row">
            <span class="home-update-type release">Реліз</span>
            <span class="home-update-time mono-num">${dateStr}</span>
          </div>
          <h4 class="home-update-title">${escapeHtml(r.title)}</h4>
          <span class="home-update-teams"><i class="bi bi-people"></i> ${teams}</span>
        </div>
      </a>
    `;
  }).join('');
}

function renderHonorPersonCard(person, variant) {
  const isFallen = variant === 'fallen';
  const teams = Array.isArray(person.teams) ? person.teams : [];
  const totalWorks = Number(person.releases_count || 0);

  return `
    <a href="#/person/${person.id}" class="home-honor-card ${isFallen ? 'home-honor-card--fallen' : 'home-honor-card--serving'}" title="Відкрити профіль ${escapeHtml(person.name)}">
      <div class="home-honor-avatar">
        ${person.avatar
          ? `<img src="${escapeHtml(person.avatar)}" alt="${escapeHtml(person.name)}" loading="lazy" decoding="async" onerror="this.replaceWith(Object.assign(document.createElement('i'),{className:'bi bi-person'}))">`
          : '<i class="bi bi-person"></i>'
        }
      </div>
      <div class="home-honor-body">
        <div class="home-honor-top">
          <span class="home-honor-pill ${isFallen ? 'home-honor-pill--fallen' : 'home-honor-pill--serving'}">
            <i class="bi ${isFallen ? 'bi-fire' : 'bi-shield-fill'}"></i>
            <span>${isFallen ? 'Вічна пошана' : 'У лавах ЗСУ'}</span>
          </span>
          ${isFallen && person.fallen_date
            ? `<span class="home-honor-date mono-num">${escapeHtml(person.fallen_date)}</span>`
            : ''
          }
        </div>
        <div class="home-honor-name-row">
          <h4 class="home-honor-name">${escapeHtml(person.name)}</h4>
          ${person.real_name ? `<span class="home-honor-realname">${escapeHtml(person.real_name)}</span>` : ''}
        </div>
        ${person.service_note ? `<span class="home-honor-note">${escapeHtml(person.service_note)}</span>` : ''}
        <div class="home-honor-meta">
          <div class="home-honor-teams">
            ${teams.slice(0, 2).map(t => `
              <span class="home-honor-team-tag">
                ${t.logo ? `<img src="${escapeHtml(t.logo)}" alt="" loading="lazy" decoding="async">` : ''}
                <span>${escapeHtml(t.name)}</span>
              </span>
            `).join('')}
          </div>
          ${totalWorks > 0
            ? `<span class="home-honor-works"><i class="bi bi-collection"></i> <span class="mono-num">${totalWorks}</span> ${getWorksWord(totalWorks)}</span>`
            : ''
          }
        </div>
      </div>
    </a>
  `;
}

function renderHonorAlleySection(data) {
  const fallen = data?.fallen || [];
  const serving = data?.serving || [];
  if (!fallen.length && !serving.length) return '';

  return `
    <section class="home-honor-section" aria-labelledby="homeHonorAlleyHeading">
      <div class="home-section-header home-honor-header">
        <div class="home-section-title-wrap">
          <span class="home-section-eyebrow home-honor-eyebrow"><i class="bi bi-shield-fill"></i> Захисники України зі спільноти фандабу</span>
          <h2 class="home-section-title" id="homeHonorAlleyHeading">Алея слави</h2>
        </div>
        <a href="#/people?service_status=serving" class="home-section-link" title="Переглянути захисників у каталозі">
          <span>У каталозі учасників</span> <i class="bi bi-arrow-right"></i>
        </a>
      </div>

      <div class="home-honor-groups">
        ${fallen.length ? `
          <div class="home-honor-group">
            <h3 class="home-honor-group-title home-honor-group-title--fallen">
              <i class="bi bi-fire"></i>
              <span>Вічна пошана</span>
              <span class="home-honor-group-count mono-num">(${fallen.length})</span>
            </h3>
            <div class="home-honor-grid home-honor-grid--fallen">
              ${fallen.map(p => renderHonorPersonCard(p, 'fallen')).join('')}
            </div>
          </div>
        ` : ''}

        ${serving.length ? `
          <div class="home-honor-group">
            <h3 class="home-honor-group-title home-honor-group-title--serving">
              <i class="bi bi-shield-check"></i>
              <span>Слава Героям України</span>
              <span class="home-honor-group-count mono-num">(${serving.length})</span>
            </h3>
            <div class="home-honor-grid">
              ${serving.map(p => renderHonorPersonCard(p, 'serving')).join('')}
            </div>
          </div>
        ` : ''}
      </div>
    </section>
  `;
}

function getYearsWord(count) {
  const n = Math.abs(count) % 100;
  const n1 = n % 10;
  if (n > 10 && n < 20) return 'років';
  if (n1 > 1 && n1 < 5) return 'роки';
  if (n1 === 1) return 'рік';
  return 'років';
}
