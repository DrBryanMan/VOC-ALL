/**
 * Metadata Options & Dictionaries Helper
 * Single Source of Truth for enum options, dropdowns, chips, and translations across VOC-ALL.
 */

// ════════════════════════════════════════════════════════════
// 1. ANIME TITLES METADATA
// ════════════════════════════════════════════════════════════

/** Canonical Formats for Anime Titles */
export const ANIME_FORMATS = [
  { value: 'ТБ', label: 'ТБ' },
  { value: 'Фільм', label: 'Фільм' },
  { value: 'ОВА', label: 'ОВА' },
  { value: 'ОМА', label: 'ОМА' },
  { value: 'Спешл', label: 'Спешл' },
  { value: 'Кліп', label: 'Кліп' },
  { value: 'Компіляція', label: 'Компіляція' },
  { value: 'Рекап', label: 'Рекап' },
  { value: 'Інше', label: 'Інше' },
  { value: 'Невідомо', label: 'Невідомо' },
];

/** Canonical Seasons for Anime Titles (Stored as clean English keys in DB) */
export const ANIME_SEASONS = [
  { value: 'winter', label: 'Зима' },
  { value: 'spring', label: 'Весна' },
  { value: 'summer', label: 'Літо' },
  { value: 'fall', label: 'Осінь' },
];

/** Canonical Statuses for Anime Titles */
export const ANIME_STATUSES = [
  { value: 'finished', label: 'Завершено (вийшло)' },
  { value: 'ongoing', label: 'Виходить (онґоїнґ)' },
  { value: 'announced', label: 'Анонс' },
];

/** Canonical Sources for Anime Titles */
export const ANIME_SOURCES = [
  { value: 'manga', label: 'Манґа' },
  { value: 'light_novel', label: 'Ранобе (Light Novel)' },
  { value: 'novel', label: 'Новела' },
  { value: 'web_manga', label: 'Веб-манґа' },
  { value: '4_koma_manga', label: '4-кадр. манґа' },
  { value: 'web_novel', label: 'Веб-новела' },
  { value: 'visual_novel', label: 'Візуальна новела' },
  { value: 'original', label: 'Оригінал' },
  { value: 'game', label: 'Відеогра' },
  { value: 'card_game', label: 'Картярська гра' },
  { value: 'other', label: 'Інше' },
];

// ════════════════════════════════════════════════════════════
// 2. TEAMS METADATA
// ════════════════════════════════════════════════════════════

/** Team Statuses */
export const TEAM_STATUSES = [
  'Активна',
  'Малоактивна',
  'Неактивна',
  'Розформована',
  'Припинено',
  'Невідомо',
];

/** Complete Canonical List of Team Activities (from TeamsDB) */
export const TEAM_ACTIVITIES = [
  'Аніме',
  'Дорами',
  'Манхва',
  'Манґа',
  'Мульти',
  'Новели',
  'Новини',
  'Переклад',
  'Різне',
  'Серіали',
  'Субтитри',
  'Фільми',
];

/** Complete Canonical List of Team Specializations / Types */
export const TEAM_TYPES = [
  'Фандаб',
  'Фансаб',
  'Сканлейт',
  'Фанлейт',
  'Офдаб',
];

// ════════════════════════════════════════════════════════════
// 3. RELEASES METADATA
// ════════════════════════════════════════════════════════════

/** Release Statuses */
export const RELEASE_STATUSES = [
  'Завершено',
  'В процесі',
  'Анонс',
  'Відкладено',
  'Закинуто',
  'Субтитровано',
  'На перевірку',
  'Втрачено',
  'Невідомо',
];

/**
 * Grouped Notion Statuses with authentic Notion color definitions.
 * Matches Notion status property layout (To-do, In progress, Complete).
 */
export const NOTION_RELEASE_STATUS_GROUPS = [
  {
    name: 'To-do',
    color: 'gray',
    items: [
      { value: 'Анонс', label: 'Анонс', color: 'gray' },
      { value: 'На перевірку', label: 'На перевірку', color: 'gray' },
      { value: 'Невідомо', label: 'Невідомо', color: 'gray' },
    ]
  },
  {
    name: 'In progress',
    color: 'blue',
    items: [
      { value: 'В процесі', label: 'В процесі', color: 'blue' },
      { value: 'Відкладено', label: 'Відкладено', color: 'yellow' },
      { value: 'Закинуто', label: 'Закинуто', color: 'red' },
    ]
  },
  {
    name: 'Complete',
    color: 'green',
    items: [
      { value: 'Завершено', label: 'Завершено', color: 'green' },
      { value: 'Субтитровано', label: 'Субтитровано', color: 'green' },
      { value: 'Втрачено', label: 'Втрачено', color: 'red' },
    ]
  }
];

/** Quick-select release statuses for the compact status toolbar */
export const QUICK_RELEASE_STATUSES = [
  { value: 'В процесі', label: 'В процесі', icon: 'bi-play-circle-fill', variant: 'ongoing' },
  { value: 'Завершено', label: 'Завершено', icon: 'bi-check-circle-fill', variant: 'completed' },
  { value: 'Субтитровано', label: 'Субтитровано', icon: 'bi-badge-cc-fill', variant: 'subtitled' },
  { value: 'Закинуто', label: 'Закинуто', icon: 'bi-x-circle-fill', variant: 'dropped' },
];

/** Complete Dub Types (dub_info from AnimeReleasesDB) */
export const DUB_INFO_OPTIONS = [
  'Закадрове',
  'Офдаб',
  'Фандаб',
  'Професійна (студія)',
  'Професійна (ТБ)',
  '+ субтитри',
  'Озвучка',
  'Субтитри',
];

/** Legacy voice-count tags replaced by automatic voice count */
export const LEGACY_VOICE_COUNT_TAGS = [
  'х1 голоса',
  'х2 голоса',
  'х3 голоса',
  'х4 голоса',
  'Багатоголоса',
];

/** Service tags excluded from catalog dub_type filter */
export const SERVICE_DUB_TAGS = [
  'Озвучка',
  '+ субтитри',
  'Субтитри',
];

export const VIRTUAL_DUB_FILTER_SMALL = 'Малоголоска (1-4)';
export const VIRTUAL_DUB_FILTER_MULTI = 'Багатоголоска (5+)';

export const TYPO_FIX_MAP = {
  'Професийна (ТБ)': 'Професійна (ТБ)',
  'Професийна (студія)': 'Професійна (студія)',
};

/** Standard voiceover types excluding pure subtitle markers */
export const VOICE_TYPES = [
  'Фандаб',
  'Професійна (ТБ)',
  'Офдаб',
  'Озвучка',
  'Професійна (студія)',
  'Закадрове',
];

/**
 * Normalizes a dub_info tag (fixes typos).
 * @param {string} tag
 * @returns {string}
 */
export function normalizeDubTag(tag) {
  const s = String(tag || '').trim();
  return TYPO_FIX_MAP[s] || s;
}

/**
 * Filters out legacy manual voice-count tags, fixes typos, and deduplicates.
 * @param {Array<string>|string} dubInfo
 * @returns {Array<string>}
 */
export function filterLegacyDubInfo(dubInfo) {
  const list = Array.isArray(dubInfo)
    ? dubInfo
    : (typeof dubInfo === 'string' && dubInfo.trim() ? dubInfo.split(',') : []);
  const seen = new Set();
  const res = [];
  for (const raw of list) {
    const tag = normalizeDubTag(raw);
    if (!tag || LEGACY_VOICE_COUNT_TAGS.includes(tag) || seen.has(tag)) continue;
    seen.add(tag);
    res.push(tag);
  }
  return res;
}

/**
 * Extracts voice actor count from a release object.
 * @param {Object} release
 * @returns {number}
 */
export function getReleaseVoiceCount(release) {
  if (!release) return 0;
  if (typeof release.voice_count === 'number' && Number.isFinite(release.voice_count)) {
    return Math.max(0, release.voice_count);
  }
  if (Array.isArray(release.voices)) {
    return release.voices.length;
  }
  if (Array.isArray(release.people)) {
    return release.people.filter(p => p.role === 'voice').length;
  }
  return 0;
}

function getVoiceNounForm(n) {
  const mod100 = n % 100;
  const mod10 = n % 10;
  if (mod100 >= 11 && mod100 <= 14) return 'голосів';
  if (mod10 === 1) return 'голос';
  if (mod10 >= 2 && mod10 <= 4) return 'голоси';
  return 'голосів';
}

/**
 * Formats voice count in full Ukrainian declension (e.g., "1 голос", "2 голоси", "5 голосів").
 * @param {number} count
 * @returns {string}
 */
export function formatVoiceCount(count) {
  const n = Math.floor(Number(count) || 0);
  if (n <= 0) return '';
  return `${n} ${getVoiceNounForm(n)}`;
}

/**
 * Formats voice count with monospace number span for UI rendering.
 * @param {number} count
 * @returns {string}
 */
export function formatVoiceCountHtml(count) {
  const n = Math.floor(Number(count) || 0);
  if (n <= 0) return '';
  return `<span class="mono-num">${n}</span> ${getVoiceNounForm(n)}`;
}

/**
 * Formats voice count in compact badge form (e.g., "х1", "х5").
 * @param {number} count
 * @returns {string}
 */
export function formatVoiceCountShort(count) {
  const n = Math.floor(Number(count) || 0);
  return n > 0 ? `х${n}` : '';
}

/** Suffix appended to subtitled release titles */
export const SUB_TITLE_SUFFIX = ' (суб)';

const SUB_TITLE_MARKER_RE = /\((?:суб|sub)\)/i;
const SUB_TITLE_SUFFIX_RE = /\s*\((?:суб|sub)\)\s*$/i;

/**
 * Checks whether a release title contains the subtitle marker "(суб)" / "(sub)".
 * @param {string} title
 * @returns {boolean}
 */
export const hasSubTitleMarker = (title = '') => SUB_TITLE_MARKER_RE.test(String(title));

/**
 * Appends " (суб)" to a title if it has no subtitle marker yet.
 * @param {string} title
 * @returns {string}
 */
export function addSubTitleSuffix(title = '') {
  const trimmed = String(title).trim();
  if (!trimmed || hasSubTitleMarker(trimmed)) return trimmed;
  return `${trimmed}${SUB_TITLE_SUFFIX}`;
}

/**
 * Removes a trailing " (суб)" / " (sub)" marker from a title.
 * @param {string} title
 * @returns {string}
 */
export const removeSubTitleSuffix = (title = '') => String(title).replace(SUB_TITLE_SUFFIX_RE, '').trim();

/**
 * Checks if a release is primarily subtitled (title contains (суб)/(sub) or status is 'Субтитровано').
 * @param {Object} release
 * @returns {boolean}
 */
export function isSubtitledRelease(release) {
  if (!release) return false;
  const status = (release.status || '').toLowerCase().trim();
  const hasVoiceInfo = getReleaseVoiceCount(release) > 0
    || (Array.isArray(release.dub_info) && release.dub_info.some(d => VOICE_TYPES.includes(normalizeDubTag(d))));
  const epSubRaw = release.episodes_sub ? String(release.episodes_sub).trim() : '';
  const epVoiceRaw = release.episodes ? String(release.episodes).trim() : '';
  const hasSubInfo = Array.isArray(release.sub_info) && release.sub_info.some(s => s && s !== 'Відсутні');

  if (hasSubTitleMarker(release.title)) {
    return true;
  }
  if ((status === 'субтитровано' || status === 'субтитри') && (!hasVoiceInfo || !epSubRaw)) {
    return true;
  }
  if ((hasSubInfo || epSubRaw) && !hasVoiceInfo && !epVoiceRaw) {
    return true;
  }
  return false;
}

/** Complete Notion Subtitle Types (sub_info from AnimeReleasesDB) */
export const SUB_INFO_OPTIONS = [
  'Софтсаб',
  'Гардсаб',
  'Субтитри',
  'Повні',
  'Написи',
  'Відсутні',
];

/**
 * All Known Online Watching Platforms from Notion (were_watch) with their canonical Notion colors.
 */
export const WERE_WATCH_PLATFORMS = [
  { name: 'Анітюб', color: 'blue' },
  { name: 'ЮаКіно', color: 'blue' },
  { name: 'ЮаСеріал', color: 'blue' },
  { name: 'Мікай', color: 'blue' },
  { name: 'Толока', color: 'green' },
  { name: 'Утопія', color: 'green' },
  { name: 'SWEET', color: 'yellow' },
  { name: 'MEGOGO', color: 'yellow' },
  { name: 'Netflix', color: 'yellow' },
  { name: 'ТҐ', color: 'gray' },
  { name: 'FEX', color: 'gray' },
  { name: 'Сайт', color: 'pink' },
  { name: 'Bamboo', color: 'purple' },
  { name: 'Uaflix', color: 'purple' },
  { name: 'Amanogawa', color: 'purple' },
  { name: '4UA', color: 'purple' },
  { name: 'Coani', color: 'purple' },
  { name: 'Качур', color: 'purple' },
  { name: 'MelVoice', color: 'purple' },
  { name: 'OtakuFirst', color: 'purple' },
  { name: 'UFDUB', color: 'purple' },
  { name: 'Unimay', color: 'purple' },
];

const STORAGE_KEY_CUSTOM_PLATFORMS = 'voc_custom_watch_platforms';

/**
 * Retrieves custom platforms added by the user from localStorage.
 */
export function getCustomWatchPlatforms() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_CUSTOM_PLATFORMS);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

/**
 * Saves a new custom platform into localStorage if it doesn't already exist.
 */
export function saveCustomWatchPlatform(platform) {
  if (!platform || !platform.name) return;
  try {
    const list = getCustomWatchPlatforms();
    const existingIdx = list.findIndex(p => p.name.toLowerCase() === platform.name.trim().toLowerCase());
    if (existingIdx >= 0) {
      list[existingIdx].color = platform.color || list[existingIdx].color || 'blue';
    } else {
      list.push({
        name: platform.name.trim(),
        color: platform.color || 'blue',
      });
    }
    localStorage.setItem(STORAGE_KEY_CUSTOM_PLATFORMS, JSON.stringify(list));
  } catch (e) {
    console.warn('Could not save custom platform to localStorage:', e);
  }
}

/**
 * Returns merged list of canonical + custom platforms.
 */
export function getAllWatchPlatforms() {
  const custom = getCustomWatchPlatforms();
  const map = new Map();
  WERE_WATCH_PLATFORMS.forEach(p => map.set(p.name.toLowerCase(), { ...p }));
  custom.forEach(p => map.set(p.name.toLowerCase(), { ...p }));
  return Array.from(map.values());
}

// ════════════════════════════════════════════════════════════
// 4. PEOPLE / PERSON METADATA
// ════════════════════════════════════════════════════════════

/** Canonical Roles in Fan Translation / Voiceover (from PeoplesDB) */
export const PERSON_ROLES = [
  'Озвучення',
  'Переклад',
  'Звукорежисер',
  'Зведення',
  'Таймінг',
  'Редакція',
  'Монтаж',
  'Вокал',
  'Сканлей',
  'Саунд-дизайн',
  'Куратор',
];

/**
 * Predefined / Popular participant roles dictionary with canonical icons & colors.
 */
export const PRESET_PARTICIPANT_ROLES = [
  { label: 'Звукорежисер', icon: 'bi-headphones', color: 'blue', roleClass: 'role-sound' },
  { label: 'Зведення', icon: 'bi-sliders', color: 'blue', roleClass: 'role-sound' },
  { label: 'Таймінг', icon: 'bi-stopwatch', color: 'teal', roleClass: 'role-timer' },
  { label: 'Редакція', icon: 'bi-journal-check', color: 'yellow', roleClass: 'role-editor' },
  { label: 'Монтаж', icon: 'bi-film', color: 'orange', roleClass: 'role-video' },
  { label: 'Вокал', icon: 'bi-music-note-beamed', color: 'purple', roleClass: 'role-vocal' },
  { label: 'Саунд-дизайн', icon: 'bi-soundwave', color: 'cyan', roleClass: 'role-sound' },
  { label: 'Куратор', icon: 'bi-star', color: 'gold', roleClass: 'role-curator' },
  { label: 'Сканлей', icon: 'bi-book', color: 'pink', roleClass: 'role-scanlate' },
  { label: 'Оформлення сабів', icon: 'bi-badge-cc', color: 'green', roleClass: 'role-translate' },
];

const STORAGE_KEY_CUSTOM_ROLES = 'voc_custom_participant_roles';

/**
 * Retrieves custom participant roles added by user from localStorage.
 */
export function getCustomParticipantRoles() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_CUSTOM_ROLES);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

/**
 * Saves a new custom participant role into localStorage if it doesn't already exist.
 */
export function saveCustomParticipantRole(roleItem) {
  if (!roleItem) return;
  const label = typeof roleItem === 'string' ? roleItem.trim() : (roleItem.label || '').trim();
  if (!label) return;

  if (['озвучення', 'переклад', 'voice', 'translate'].includes(label.toLowerCase())) return;
  if (PRESET_PARTICIPANT_ROLES.some(r => r.label.toLowerCase() === label.toLowerCase())) return;

  try {
    const list = getCustomParticipantRoles();
    const existingIdx = list.findIndex(r => (typeof r === 'string' ? r : r.label).toLowerCase() === label.toLowerCase());
    const obj = {
      label,
      icon: (typeof roleItem === 'object' && roleItem.icon) ? roleItem.icon : 'bi-sliders',
      color: (typeof roleItem === 'object' && roleItem.color) ? roleItem.color : 'teal',
      roleClass: 'role-other',
    };
    if (existingIdx >= 0) {
      list[existingIdx] = obj;
    } else {
      list.push(obj);
    }
    localStorage.setItem(STORAGE_KEY_CUSTOM_ROLES, JSON.stringify(list));
  } catch (e) {
    console.warn('Could not save custom participant role to localStorage:', e);
  }
}

/**
 * Merges preset roles and custom user-created roles from localStorage.
 */
export function getAllParticipantRoles() {
  const custom = getCustomParticipantRoles();
  const map = new Map();
  PRESET_PARTICIPANT_ROLES.forEach(r => map.set(r.label.toLowerCase(), { ...r }));
  custom.forEach(r => {
    const label = typeof r === 'string' ? r : r.label;
    if (label) {
      map.set(label.toLowerCase(), typeof r === 'string' ? { label, icon: 'bi-sliders', color: 'teal', roleClass: 'role-other' } : r);
    }
  });
  return Array.from(map.values());
}

/**
 * Resolves label, icon, and roleClass for any participant role.
 */
export function getParticipantRoleMeta(role) {
  if (!role) {
    return { label: 'Інше', icon: 'bi-sliders', color: 'gray', roleClass: 'role-other' };
  }
  const clean = String(role).trim();
  const lower = clean.toLowerCase();

  if (lower === 'voice' || lower === 'озвучення' || lower === 'озвучка' || lower === 'дабер') {
    return { label: 'Озвучення', icon: 'bi-mic', color: 'blue', roleClass: 'role-voice' };
  }
  if (lower === 'translate' || lower === 'переклад' || lower === 'перекладач') {
    return { label: 'Переклад', icon: 'bi-translate', color: 'green', roleClass: 'role-translate' };
  }
  if (lower === 'sub_translate') {
    return { label: 'Переклад субтитрів', icon: 'bi-badge-cc', color: 'green', roleClass: 'role-translate' };
  }
  if (lower === 'other' || lower === 'інше' || lower === 'інша участь') {
    return { label: 'Інше', icon: 'bi-sliders', color: 'gray', roleClass: 'role-other' };
  }

  const match = getAllParticipantRoles().find(r => r.label.toLowerCase() === lower);
  if (match) {
    return {
      label: match.label,
      icon: match.icon || 'bi-sliders',
      color: match.color || 'teal',
      roleClass: match.roleClass || 'role-other',
    };
  }

  return {
    label: clean,
    icon: 'bi-sliders',
    color: 'teal',
    roleClass: 'role-other',
  };
}

// ════════════════════════════════════════════════════════════
// 5. HELPER & UTILITY FUNCTIONS
// ════════════════════════════════════════════════════════════

/**
 * Renders HTML `<option>` list for select elements.
 * Supports array of strings or array of `{ value, label }` objects.
 */
export function renderSelectOptions(optionsList, selectedValue = '', emptyLabel = null) {
  let html = '';
  if (emptyLabel !== null) {
    html += `<option value="" ${!selectedValue ? 'selected' : ''}>${emptyLabel}</option>`;
  }

  optionsList.forEach(opt => {
    const val = typeof opt === 'object' && opt !== null ? opt.value : opt;
    const label = typeof opt === 'object' && opt !== null ? opt.label : opt;
    const isSelected = String(val).toLowerCase() === String(selectedValue || '').toLowerCase();
    html += `<option value="${val}" ${isSelected ? 'selected' : ''}>${label}</option>`;
  });

  return html;
}

/**
 * Translates canonical season key ('winter', 'spring', etc.) into Ukrainian.
 */
export function formatSeason(seasonKey) {
  if (!seasonKey) return '';
  const key = String(seasonKey).toLowerCase().trim();
  const match = ANIME_SEASONS.find(s => s.value === key);
  return match ? match.label : seasonKey;
}

/**
 * Returns formatted season with year (e.g. "Літо 2026"), avoiding duplicate years.
 */
export function formatSeasonWithYear(seasonKey, year) {
  if (!seasonKey && !year) return '';
  const sLabel = formatSeason(seasonKey);
  const cleanYear = year ? String(year).trim() : '';

  if (sLabel && cleanYear) {
    if (sLabel.includes(cleanYear)) {
      return sLabel;
    }
    return `${sLabel} ${cleanYear}`;
  }
  return sLabel || cleanYear;
}

/**
 * Translates canonical anime status ('finished', 'ongoing', 'announced') to Ukrainian.
 */
export function formatAnimeStatus(statusKey) {
  if (!statusKey) return '';
  const key = String(statusKey).toLowerCase().trim();
  const match = ANIME_STATUSES.find(s => s.value === key);
  if (match) return match.label;

  // Fallbacks for Ukrainian legacy names
  if (key === 'завершено' || key === 'вийшло') return 'Завершено';
  if (key === 'в процесі' || key === 'виходить') return 'Виходить';
  if (key === 'анонс') return 'Анонс';

  return statusKey;
}

/**
 * Translates canonical anime source ('manga', 'light_novel', etc.) to Ukrainian.
 */
export function formatAnimeSource(sourceKey) {
  if (!sourceKey) return '';
  const key = String(sourceKey).toLowerCase().trim();
  const match = ANIME_SOURCES.find(s => s.value === key);
  return match ? match.label : sourceKey;
}

/**
 * Normalizes any format variation (TV, tv, movie, тощо) to canonical Ukrainian.
 */
export function normalizeAnimeFormat(val) {
  if (!val) return null;
  const s = String(val).trim().toLowerCase();
  const map = {
    tv: 'ТБ',
    'tv_series': 'ТБ',
    'тб': 'ТБ',
    movie: 'Фільм',
    'фільм': 'Фільм',
    ova: 'ОВА',
    'ова': 'ОВА',
    ona: 'ОМА',
    'oma': 'ОМА',
    'ома': 'ОМА',
    special: 'Спешл',
    'спешел': 'Спешл',
    'спешл': 'Спешл',
    clip: 'Кліп',
    music: 'Кліп',
    'кліп': 'Кліп',
    recap: 'Рекап',
    'рекап': 'Рекап',
    compilation: 'Компіляція',
    'компіляція': 'Компіляція',
    other: 'Інше',
    'інше': 'Інше',
  };
  return map[s] || val;
}

const NOTION_STATUS_MAP = new Map();
for (const group of NOTION_RELEASE_STATUS_GROUPS) {
  for (const item of group.items) {
    NOTION_STATUS_MAP.set(item.value.toLowerCase(), item);
    NOTION_STATUS_MAP.set(item.label.toLowerCase(), item);
  }
}
// Aliases mapping to canonical status items
const ONGOING_STATUS_ITEM = NOTION_STATUS_MAP.get('в процесі');
if (ONGOING_STATUS_ITEM) {
  for (const alias of ['онгоінг', 'онґоїнґ', 'ongoing', 'releasing', 'виходить']) {
    NOTION_STATUS_MAP.set(alias, ONGOING_STATUS_ITEM);
  }
}
const COMPLETED_STATUS_ITEM = NOTION_STATUS_MAP.get('завершено');
if (COMPLETED_STATUS_ITEM) {
  for (const alias of ['finished', 'completed']) {
    NOTION_STATUS_MAP.set(alias, COMPLETED_STATUS_ITEM);
  }
}

/**
 * Finds Notion status item configuration from status value.
 */
export function getNotionReleaseStatusItem(statusVal) {
  const norm = String(statusVal || 'В процесі').trim().toLowerCase();
  const match = NOTION_STATUS_MAP.get(norm);
  if (match) return match;
  return { value: statusVal || 'В процесі', label: statusVal || 'В процесі', color: 'blue' };
}

/**
 * Extracts a clean, human-readable website name from URL.
 * Replaces generic labels like "Офіційний сайт" with real platform/team name.
 */
export function getWebsiteLabelFromUrl(url) {
  if (!url) return '';
  try {
    const clean = String(url).trim();
    const parsed = new URL(clean.startsWith('http') ? clean : `https://${clean}`);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');

    const domainMap = {
      '4ua.org.ua': '4UA',
      'amanogawa.space': 'Amanogawa',
      'ufdub.com': 'UFDUB',
      'fanvoxua.org': 'FanVoxUA',
      'bambooua.com': 'Bamboo',
      'anitube.in.ua': 'AniTube',
      'mikai.me': 'Mikai',
      'uakino.club': 'Uakino',
      'uakino.me': 'Uakino',
      'uaserials.pro': 'UASerials',
      'toloka.to': 'Толока',
      'sweet.tv': 'SWEET.TV',
      'megogo.net': 'MEGOGO',
      'netflix.com': 'Netflix',
      'fex.net': 'FEX.NET',
      't.me': 'Telegram',
      'youtube.com': 'YouTube',
      'youtu.be': 'YouTube',
      'tiktok.com': 'TikTok',
      'instagram.com': 'Instagram',
      'twitter.com': 'X / Twitter',
      'x.com': 'X',
    };

    if (domainMap[host]) {
      return domainMap[host];
    }

    const parts = host.split('.');
    if (parts.length >= 2) {
      const namePart = (parts[0] === 'm' || parts[0] === 'app' || parts[0] === 'api') ? parts[1] : parts[0];
      return namePart.charAt(0).toUpperCase() + namePart.slice(1);
    }
    return host;
  } catch (e) {
    return 'Сайт';
  }
}

/**
 * Detects torrent tracker source and brand identity based on URL or description.
 */
export function detectTorrentTracker(url, text = '') {
  const combined = `${url || ''} ${text || ''}`.toLowerCase();
  if (combined.includes('toloka.to') || combined.includes('толока')) {
    return { id: 'toloka', name: 'Толока', color: 'green', icon: 'bi-magnet-fill' };
  }
  if (combined.includes('utopia') || combined.includes('утопія')) {
    return { id: 'utopia', name: 'Утопія', color: 'purple', icon: 'bi-hdd-network-fill' };
  }
  return { id: 'generic', name: 'Торент', color: 'default', icon: 'bi-download' };
}

