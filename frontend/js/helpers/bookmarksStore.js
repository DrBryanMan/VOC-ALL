/**
 * Personal Bookmarks Store (localStorage-backed)
 * Supports anime, releases, teams, and people with list statuses and JSON export/import.
 */

export const BOOKMARKS_STORAGE_KEY = 'voc_all_bookmarks_v1';

export const BOOKMARK_TYPES = new Set(['anime', 'release', 'team', 'person']);

export const BOOKMARK_STATUSES = {
  favorite: { key: 'favorite', label: 'Обране', icon: 'bi-bookmark-heart-fill' },
  planned: { key: 'planned', label: 'У планах', icon: 'bi-clock-fill' },
  watching: { key: 'watching', label: 'Дивлюсь', icon: 'bi-play-circle-fill' },
  completed: { key: 'completed', label: 'Переглянуто', icon: 'bi-check-circle-fill' },
};

const VALID_STATUS_SET = new Set(Object.keys(BOOKMARK_STATUSES));

function getStorage() {
  if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
    return globalThis.localStorage;
  }
  return null;
}

function makeKey(type, id) {
  return `${type}:${id}`;
}

function getDefaultUrl(type, id) {
  const routeMap = {
    anime: 'anime',
    release: 'release',
    team: 'team',
    person: 'person',
  };
  return `#/${routeMap[type] || type}/${id}`;
}

function sanitizeEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const type = String(raw.type || '').trim();
  if (!BOOKMARK_TYPES.has(type)) return null;

  const numId = Number(raw.id);
  const id = Number.isInteger(numId) && numId > 0 ? numId : null;
  if (!id) return null;

  const rawStatus = String(raw.status || 'favorite').trim();
  const status = VALID_STATUS_SET.has(rawStatus)
    ? ((type === 'team' || type === 'person') ? 'favorite' : rawStatus)
    : 'favorite';

  return {
    type,
    id,
    title: String(raw.title || `#${id}`).trim().slice(0, 300),
    subtitle: String(raw.subtitle || '').trim().slice(0, 200),
    poster: String(raw.poster || '').trim().slice(0, 500),
    url: getDefaultUrl(type, id),
    status,
    updated_at: typeof raw.updated_at === 'string' && raw.updated_at ? raw.updated_at : new Date().toISOString(),
  };
}

function readAllRaw() {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(BOOKMARKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.items) ? parsed.items : []);
    return list.map(sanitizeEntry).filter(Boolean);
  } catch {
    return [];
  }
}

function writeAllRaw(items) {
  const storage = getStorage();
  if (!storage) return;
  const payload = {
    version: 1,
    updated_at: new Date().toISOString(),
    items,
  };
  storage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(payload));
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent('voc:bookmarks-changed', { detail: { total: items.length } }));
  }
}

export function getBookmarks({ type = 'all', status = 'all', search = '' } = {}) {
  let items = readAllRaw();
  items.sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));

  if (type && type !== 'all') {
    items = items.filter((item) => item.type === type);
  }
  if (status && status !== 'all') {
    items = items.filter((item) => item.status === status);
  }
  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    items = items.filter(
      (item) => item.title.toLowerCase().includes(q) || item.subtitle.toLowerCase().includes(q)
    );
  }
  return items;
}

export function getBookmarksCount() {
  return readAllRaw().length;
}

export function getBookmark(type, id) {
  const key = makeKey(type, Number(id));
  return readAllRaw().find((item) => makeKey(item.type, item.id) === key) || null;
}

export function isBookmarked(type, id) {
  return Boolean(getBookmark(type, id));
}

export function upsertBookmark(rawEntry) {
  const entry = sanitizeEntry({ ...rawEntry, updated_at: new Date().toISOString() });
  if (!entry) {
    throw new Error('Некоректні дані закладки');
  }

  const items = readAllRaw();
  const idx = items.findIndex((i) => makeKey(i.type, i.id) === makeKey(entry.type, entry.id));
  if (idx >= 0) {
    items[idx] = { ...items[idx], ...entry, updated_at: new Date().toISOString() };
  } else {
    items.unshift(entry);
  }
  writeAllRaw(items);
  return entry;
}

export function updateBookmarkStatus(type, id, status) {
  const existing = getBookmark(type, id);
  if (!existing) return null;
  if (!VALID_STATUS_SET.has(status)) return existing;
  return upsertBookmark({ ...existing, status });
}

export function removeBookmark(type, id) {
  const targetKey = makeKey(type, Number(id));
  const items = readAllRaw();
  const filtered = items.filter((item) => makeKey(item.type, item.id) !== targetKey);
  if (filtered.length !== items.length) {
    writeAllRaw(filtered);
    return true;
  }
  return false;
}

export function toggleBookmark(rawEntry, defaultStatus = 'favorite') {
  const numId = Number(rawEntry?.id);
  if (isBookmarked(rawEntry?.type, numId)) {
    removeBookmark(rawEntry.type, numId);
    return { active: false, item: null };
  }
  const saved = upsertBookmark({ ...rawEntry, status: rawEntry?.status || defaultStatus });
  return { active: true, item: saved };
}

export function clearBookmarks() {
  writeAllRaw([]);
}

export function exportBookmarksJson() {
  const items = getBookmarks();
  return JSON.stringify(
    {
      app: 'VOC-ALL',
      version: 1,
      exported_at: new Date().toISOString(),
      items,
    },
    null,
    2
  );
}

export function importBookmarksJson(rawText, mode = 'merge') {
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Файл не є коректним JSON');
  }

  const rawItems = Array.isArray(parsed) ? parsed : parsed?.items;
  if (!Array.isArray(rawItems)) {
    throw new Error('Очікується масив закладок у полі "items"');
  }

  const sanitizedIncoming = rawItems.map(sanitizeEntry).filter(Boolean);
  if (rawItems.length > 0 && sanitizedIncoming.length === 0) {
    throw new Error('Жодного коректного запису закладки не знайдено');
  }

  if (mode === 'replace') {
    const dedupMap = new Map();
    for (const entry of sanitizedIncoming) {
      dedupMap.set(makeKey(entry.type, entry.id), entry);
    }
    const finalItems = Array.from(dedupMap.values());
    writeAllRaw(finalItems);
    return { added: finalItems.length, updated: 0, total: finalItems.length };
  }

  const current = readAllRaw();
  const mergedMap = new Map(current.map((item) => [makeKey(item.type, item.id), item]));
  let added = 0;
  let updated = 0;

  for (const entry of sanitizedIncoming) {
    const key = makeKey(entry.type, entry.id);
    if (mergedMap.has(key)) {
      updated += 1;
      mergedMap.set(key, { ...mergedMap.get(key), ...entry });
    } else {
      added += 1;
      mergedMap.set(key, entry);
    }
  }

  const finalItems = Array.from(mergedMap.values());
  writeAllRaw(finalItems);
  return { added, updated, total: finalItems.length };
}
