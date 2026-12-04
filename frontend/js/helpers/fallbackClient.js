/**
 * Fallback Client for VOC-ALL (v2.0 gzip + normalized schema)
 * Provides in-memory query, search, filtering, pagination, and client-side hydration
 * over pre-compressed section-based .json.gz fallback files with manifest-driven caching.
 */

import {
  SERVICE_DUB_TAGS,
  VIRTUAL_DUB_FILTER_MULTI,
  VIRTUAL_DUB_FILTER_SMALL,
  VOICE_TYPES,
  filterLegacyDubInfo,
  getReleaseVoiceCount,
  normalizeDubTag,
} from './metaOptions.js';
import { isStaticFallbackHost, withBase } from './basePath.js';

const FALLBACK_CACHE_NAME = 'voc-all-fallback-v2';
const HASH_STORAGE_KEY = 'voc_fallback_hashes_v2';
const MANIFEST_URL = withBase('data/fallback/manifest.json');

const SECTIONS = {
  releases: withBase('data/fallback/releases_fallback.json.gz'),
  anime: withBase('data/fallback/anime_fallback.json.gz'),
  teams: withBase('data/fallback/teams_fallback.json.gz'),
  people: withBase('data/fallback/people_fallback.json.gz'),
  posters: withBase('data/fallback/posters_fallback.json.gz'),
  stats: withBase('data/fallback/stats_fallback.json.gz'),
  search_index: withBase('data/fallback/search_index_fallback.json.gz'),
};

const cache = {};
const inFlight = new Map();
let cachedManifest = null;
let isOffline = isStaticFallbackHost();
const listeners = new Set();

export function isOfflineMode() {
  return isOffline;
}

export function setOfflineMode(value) {
  if (isOffline !== value) {
    isOffline = value;
    listeners.forEach((fn) => fn(isOffline));
    updateOfflinePillUi();
  } else if (value) {
    updateOfflinePillUi();
  }
}

export function onOfflineModeChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function updateOfflinePillUi() {
  if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return;
  let pill = document.getElementById?.('offlineNoticePill');
  if (isOffline) {
    if (!pill) {
      const navContainer = document.querySelector('.navbar-container') || document.querySelector('.nav-left');
      if (navContainer) {
        const isStatic = isStaticFallbackHost();
        pill = document.createElement('div');
        pill.id = 'offlineNoticePill';
        pill.className = 'offline-notice-pill';
        pill.title = isStatic
          ? 'Каталог працює в автономному режимі зі статичних JSON файлів. Натисніть для деталей'
          : 'Каталог працює в автономному режимі з локальних JSON файлів. Натисніть для перегляду деталей';
        pill.innerHTML = `
          <span class="offline-pulse-dot" aria-hidden="true"></span>
          <i class="bi bi-database-${isStatic ? 'check' : 'slash'}"></i>
          <span class="offline-notice-text">${isStatic ? 'Фолбек (JSON)' : 'Офлайн (JSON)'}</span>
          ${isStatic ? '' : `
          <button type="button" id="offlineReconnectBtn" class="offline-reconnect-btn" title="Перевірити з'єднання з сервером" aria-label="Перевірити з'єднання з сервером">
            <i class="bi bi-arrow-clockwise"></i>
          </button>`}
        `;
        const navLeft = document.querySelector('.nav-left');
        if (navLeft) {
          navLeft.appendChild(pill);
        } else {
          navContainer.prepend(pill);
        }

        pill.addEventListener('click', async (e) => {
          if (e.target.closest('#offlineReconnectBtn')) {
            e.stopPropagation();
            const btn = document.getElementById('offlineReconnectBtn');
            const icon = btn?.querySelector('i');
            if (btn) btn.disabled = true;
            if (icon) icon.className = 'bi bi-arrow-repeat spin';
            try {
              const { Api } = await import('../api.js');
              await Api.checkServerHealth();
              const { showToast } = await import('./toast.js');
              showToast('З\'єднання із сервером відновлено!', 'success');
              window.dispatchEvent(new HashChangeEvent('hashchange'));
            } catch {
              const { showToast } = await import('./toast.js');
              showToast('Сервер досі недоступний', 'warning');
            } finally {
              if (btn && btn.isConnected) btn.disabled = false;
              if (icon && icon.isConnected) icon.className = 'bi bi-arrow-clockwise';
            }
            return;
          }
          const { openFallbackModal } = await import('../components/fallbackModal.js');
          openFallbackModal();
        });
      }
    }
    if (pill) {
      pill.style.display = 'inline-flex';
    }
  } else if (pill) {
    pill.style.display = 'none';
  }
}

function readStoredHashes() {
  try {
    const raw = localStorage.getItem(HASH_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeStoredHashes(hashes) {
  try {
    localStorage.setItem(HASH_STORAGE_KEY, JSON.stringify(hashes));
  } catch {
    // Ignore storage quota / private-mode errors
  }
}

async function decodeResponseText(response) {
  const buf = await response.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  if (isGzip) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('Браузер не підтримує DecompressionStream для розпакування gzip-фолбеку');
    }
    const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).text();
  }
  return new TextDecoder('utf-8').decode(buf);
}

async function decodeResponseJson(response) {
  const text = await decodeResponseText(response);
  return JSON.parse(text);
}

async function readResponseFromCacheStorage(url) {
  if (typeof caches === 'undefined') return null;
  try {
    const fallbackCache = await caches.open(FALLBACK_CACHE_NAME);
    const cachedRes = await fallbackCache.match(url);
    if (cachedRes && cachedRes.ok) {
      return cachedRes;
    }
  } catch {
    // Ignore CacheStorage errors (e.g. restricted storage contexts)
  }
  return null;
}

async function readSectionFromCacheStorage(url) {
  const cachedRes = await readResponseFromCacheStorage(url);
  if (!cachedRes) return null;
  try {
    return await decodeResponseJson(cachedRes);
  } catch {
    return null;
  }
}

export async function getFallbackManifest({ preferNetwork = false } = {}) {
  if (cachedManifest && !preferNetwork) {
    return cachedManifest;
  }

  if (!preferNetwork) {
    const cachedRes = await readResponseFromCacheStorage(MANIFEST_URL);
    if (cachedRes) {
      try {
        cachedManifest = await cachedRes.json();
        return cachedManifest;
      } catch {
        // Fall through to network
      }
    }
  }

  try {
    const res = await fetch(MANIFEST_URL, { cache: 'no-cache' });
    if (res.ok) {
      if (typeof caches !== 'undefined') {
        caches.open(FALLBACK_CACHE_NAME)
          .then((c) => c.put(MANIFEST_URL, res.clone()))
          .catch(() => undefined);
      }
      cachedManifest = await res.json();
      return cachedManifest;
    }
  } catch {
    // Offline fallback to cached manifest
  }

  const fallbackRes = await readResponseFromCacheStorage(MANIFEST_URL);
  if (fallbackRes) {
    try {
      cachedManifest = await fallbackRes.json();
      return cachedManifest;
    } catch {
      return null;
    }
  }
  return null;
}

export async function getFallbackSnapshotDate() {
  const manifest = await getFallbackManifest();
  if (manifest?.generated_at) {
    return manifest.generated_at;
  }
  for (const sec of ['stats', 'anime', 'releases', 'teams', 'people']) {
    if (cache[sec]?.metadata?.generated_at) {
      return cache[sec].metadata.generated_at;
    }
  }
  try {
    const data = await fetchSection('stats');
    return data?.metadata?.generated_at || null;
  } catch {
    return null;
  }
}

export async function getFallbackCacheStatus() {
  const allSections = Object.keys(SECTIONS);
  if (typeof caches === 'undefined') {
    return { supported: false, cachedSections: [], count: 0, total: allSections.length };
  }
  try {
    const fallbackCache = await caches.open(FALLBACK_CACHE_NAME);
    const cachedSections = [];
    for (const sec of allSections) {
      const match = await fallbackCache.match(SECTIONS[sec]);
      if (match && match.ok) {
        cachedSections.push(sec);
      }
    }
    return {
      supported: true,
      cachedSections,
      count: cachedSections.length,
      total: allSections.length,
    };
  } catch {
    return { supported: false, cachedSections: [], count: 0, total: allSections.length };
  }
}

export async function downloadSectionAsJson(sectionName) {
  const isHikkaTiny = sectionName === 'hikka_tiny';
  const url = isHikkaTiny ? withBase('data/fallback/hikka_tiny.json') : SECTIONS[sectionName];
  if (!url) {
    throw new Error(`Невідомий розділ: ${sectionName}`);
  }

  let res = isHikkaTiny ? null : await readResponseFromCacheStorage(url);
  if (!res) {
    res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Не вдалося завантажити розділ ${sectionName} (${res.status})`);
    }
  }

  const jsonText = await decodeResponseText(res.clone());
  const blob = new Blob([jsonText], { type: 'application/json; charset=utf-8' });
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = isHikkaTiny ? 'hikka_tiny.json' : `${sectionName}_fallback.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
}

export async function syncFallbackCache(sectionOrSections = 'all', { force = false } = {}) {
  if (typeof caches === 'undefined') return { synced: [], skipped: [] };
  if (typeof window !== 'undefined' && !window.location.protocol.startsWith('http')) {
    return { synced: [], skipped: [] };
  }
  if (!force && isOffline && !isStaticFallbackHost()) {
    return { synced: [], skipped: [] };
  }

  let targets;
  if (!sectionOrSections || sectionOrSections === 'all') {
    targets = Object.keys(SECTIONS);
  } else if (Array.isArray(sectionOrSections)) {
    targets = sectionOrSections.filter((s) => Boolean(SECTIONS[s]));
  } else if (SECTIONS[sectionOrSections]) {
    targets = [sectionOrSections];
  } else {
    targets = Object.keys(SECTIONS);
  }

  if (force) {
    for (const sec of targets) {
      delete cache[sec];
    }
    cachedManifest = null;
  }

  const synced = [];
  const skipped = [];

  let fallbackCache;
  try {
    fallbackCache = await caches.open(FALLBACK_CACHE_NAME);
  } catch {
    return { synced, skipped };
  }

  // Fetch single lightweight manifest.json instead of 7 HEAD requests
  let manifest = null;
  try {
    const manifestRes = await fetch(MANIFEST_URL, { cache: 'no-cache' });
    if (manifestRes.ok) {
      await fallbackCache.put(MANIFEST_URL, manifestRes.clone());
      manifest = await manifestRes.json();
      cachedManifest = manifest;
    }
  } catch {
    // Offline or server unreachable — abort background sync cleanly
    return { synced, skipped };
  }

  const manifestSections = manifest?.sections || {};
  const localHashes = readStoredHashes();
  let hashesDirty = false;

  for (const sec of targets) {
    if (!force && isOffline && !isStaticFallbackHost()) break;
    const url = SECTIONS[sec];
    const remoteMeta = manifestSections[sec];
    const remoteHash = remoteMeta?.sha256 || null;

    try {
      const cached = await fallbackCache.match(url);
      if (!force && cached && remoteHash && localHashes[sec] === remoteHash) {
        skipped.push(sec);
        continue;
      }

      const res = await fetch(url, { cache: 'no-cache' });
      if (res.ok) {
        await fallbackCache.put(url, res.clone());
        delete cache[sec];
        if (remoteHash) {
          localHashes[sec] = remoteHash;
          hashesDirty = true;
        }
        synced.push(sec);
      } else {
        skipped.push(sec);
      }
    } catch {
      break;
    }
  }

  if (hashesDirty) {
    writeStoredHashes(localHashes);
  }

  return { synced, skipped };
}

function preprocessSection(sectionName, data) {
  if (!data || typeof data !== 'object') return data;

  if (sectionName === 'anime' && Array.isArray(data.items)) {
    const franchisesMap = data.franchises || {};
    for (const item of data.items) {
      if (!item.media_type) item.media_type = 'Аніме';
      if (item.releases_count == null) item.releases_count = 0;
      if (!item.franchise && item.franchise_id != null) {
        const fr = franchisesMap[String(item.franchise_id)];
        if (fr) {
          item.franchise = {
            id: item.franchise_id,
            name: fr.name,
            titles_count: Number(fr.titles_count || 0),
            order_index: item.franchise_order ?? null,
          };
        }
      }
      if (Array.isArray(item.relations) && item.relations.length > 0 && Array.isArray(item.relations[0])) {
        item.relations = item.relations.map(([id, relation_type]) => ({ id, relation_type }));
      }
    }
  }

  return data;
}

async function fetchSection(sectionName) {
  if (cache[sectionName]) {
    return cache[sectionName];
  }
  if (inFlight.has(sectionName)) {
    return inFlight.get(sectionName);
  }

  const url = SECTIONS[sectionName];
  if (!url) {
    throw new Error(`Невідомий розділ фолбеку: ${sectionName}`);
  }

  const promise = (async () => {
    try {
      // Cache-First: instant load from CacheStorage if already synced
      const cachedData = await readSectionFromCacheStorage(url);
      if (cachedData) {
        const processed = preprocessSection(sectionName, cachedData);
        cache[sectionName] = processed;
        setOfflineMode(true);
        return processed;
      }

      // Network fallback when not yet cached
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`Не вдалося завантажити фолбек для розділу ${sectionName} (${response.status})`);
      }

      // Avoid double write when Service Worker already controls and caches /data/fallback/
      const hasSwController = typeof navigator !== 'undefined' && Boolean(navigator.serviceWorker?.controller);
      if (typeof caches !== 'undefined' && !hasSwController) {
        caches.open(FALLBACK_CACHE_NAME)
          .then((c) => c.put(url, response.clone()))
          .catch(() => undefined);
      }

      const rawData = await decodeResponseJson(response);
      const processed = preprocessSection(sectionName, rawData);
      cache[sectionName] = processed;
      setOfflineMode(true);
      return processed;
    } finally {
      inFlight.delete(sectionName);
    }
  })();

  inFlight.set(sectionName, promise);
  return promise;
}

function paginate(items, page = 1, limit = 20) {
  const p = Math.max(1, parseInt(page, 10) || 1);
  const l = Math.max(1, parseInt(limit, 10) || 20);
  const total = items.length;
  const total_pages = Math.ceil(total / l) || 1;
  const offset = (p - 1) * l;
  const sliced = items.slice(offset, offset + l);

  return {
    items: sliced,
    meta: {
      page: p,
      limit: l,
      total,
      total_pages,
      has_next: p < total_pages,
      has_prev: p > 1,
    },
  };
}

const releasesIndexCache = new WeakMap();
const animeIndexCache = new WeakMap();
const teamsIndexCache = new WeakMap();
const peopleIndexCache = new WeakMap();
const postersIndexCache = new WeakMap();
const hydratedReleasesCache = new WeakMap();
const hydratedPeopleCache = new WeakMap();

function getTeamsIndex(teamsData) {
  if (!teamsData || typeof teamsData !== 'object') {
    return { byId: new Map() };
  }
  let idx = teamsIndexCache.get(teamsData);
  if (idx) return idx;

  const byId = new Map();
  for (const t of (teamsData.items || [])) {
    byId.set(String(t.id), t);
  }
  idx = { byId };
  teamsIndexCache.set(teamsData, idx);
  return idx;
}

function getPeopleIndex(peopleData) {
  if (!peopleData || typeof peopleData !== 'object') {
    return { byId: new Map() };
  }
  let idx = peopleIndexCache.get(peopleData);
  if (idx) return idx;

  const byId = new Map();
  for (const p of (peopleData.items || [])) {
    byId.set(String(p.id), p);
  }
  idx = { byId };
  peopleIndexCache.set(peopleData, idx);
  return idx;
}

function getAnimeIndex(animeData) {
  if (!animeData || typeof animeData !== 'object') {
    return { byId: new Map(), byFranchiseId: new Map(), franchisesList: [] };
  }
  let idx = animeIndexCache.get(animeData);
  if (idx) return idx;

  const byId = new Map();
  const byFranchiseId = new Map();
  const franchiseMeta = new Map();

  for (const a of (animeData.items || [])) {
    byId.set(String(a.id), a);
    const fr = a.franchise;
    if (fr && fr.id != null) {
      const key = String(fr.id);
      let members = byFranchiseId.get(key);
      if (!members) {
        members = [];
        byFranchiseId.set(key, members);
        franchiseMeta.set(key, {
          id: fr.id,
          name: fr.name,
          titles_count: Number(fr.titles_count || 0),
        });
      }
      members.push(a);
    }
  }

  const franchisesList = Array.from(franchiseMeta.entries())
    .map(([key, meta]) => ({
      id: meta.id,
      name: meta.name,
      titles_count: meta.titles_count || byFranchiseId.get(key).length,
    }))
    .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'uk'));

  idx = { byId, byFranchiseId, franchisesList };
  animeIndexCache.set(animeData, idx);
  return idx;
}

function getPostersIndex(postersData) {
  if (!postersData || typeof postersData !== 'object') {
    return { byAnimeId: new Map(), byReleaseId: new Map() };
  }
  let idx = postersIndexCache.get(postersData);
  if (idx) return idx;

  const byAnimeId = new Map();
  const byReleaseId = new Map();

  for (const p of (postersData.items || [])) {
    if (p.anime_id != null) {
      const key = String(p.anime_id);
      let list = byAnimeId.get(key);
      if (!list) {
        list = [];
        byAnimeId.set(key, list);
      }
      list.push(p);
    }
    if (p.release_id != null) {
      const key = String(p.release_id);
      let list = byReleaseId.get(key);
      if (!list) {
        list = [];
        byReleaseId.set(key, list);
      }
      list.push(p);
    }
  }

  for (const list of byAnimeId.values()) {
    list.sort((a, b) => Number(Boolean(b.is_main)) - Number(Boolean(a.is_main)) || Number(a.id) - Number(b.id));
  }
  for (const list of byReleaseId.values()) {
    list.sort((a, b) => Number(Boolean(b.is_release_main)) - Number(Boolean(a.is_release_main)) || Number(a.id) - Number(b.id));
  }

  idx = { byAnimeId, byReleaseId };
  postersIndexCache.set(postersData, idx);
  return idx;
}

function hydrateReleaseTeamsList(rawTeams, teamsById) {
  if (!Array.isArray(rawTeams) || rawTeams.length === 0) return [];
  return rawTeams.map((entry) => {
    if (!Array.isArray(entry)) return entry;
    const [tid, isCollab = 0, customName = '', diffName = '', diffLogo = ''] = entry;
    const team = teamsById.get(String(tid));
    const baseName = team?.name || '';
    const baseLogo = team?.logo || null;
    const displayName = diffName || customName || baseName;
    const displayLogo = diffLogo || baseLogo;
    return {
      id: tid,
      name: baseName,
      logo: baseLogo,
      is_collab: Boolean(isCollab),
      custom_name: customName || null,
      display_name: displayName,
      display_logo: displayLogo,
    };
  });
}

function hydrateReleaseAnimeTitles(r, animeById) {
  if (Array.isArray(r.anime_titles) && r.anime_titles.length > 0) {
    return r.anime_titles;
  }
  if (!Array.isArray(r.anime_ids) || r.anime_ids.length === 0) return [];
  const out = [];
  for (const aid of r.anime_ids) {
    const a = animeById.get(String(aid));
    if (a) {
      out.push({
        id: a.id,
        title: a.title,
        romaji: a.romaji || null,
        cover: a.cover || null,
        poster: a.poster || null,
        hikka_poster: a.hikka_poster || null,
        year: a.year || null,
        format: a.format || null,
        episodes: a.episodes || null,
      });
    } else {
      out.push({ id: aid, title: '' });
    }
  }
  return out;
}

function getHydratedReleases(releasesData, animeData, teamsData) {
  if (!releasesData || !Array.isArray(releasesData.items)) return [];

  const cached = hydratedReleasesCache.get(releasesData);
  if (cached && cached.animeData === animeData && cached.teamsData === teamsData) {
    return cached.items;
  }

  const animeById = getAnimeIndex(animeData).byId;
  const teamsById = getTeamsIndex(teamsData).byId;

  const items = releasesData.items.map((r) => {
    const teams = hydrateReleaseTeamsList(r.teams, teamsById);
    const animeTitles = hydrateReleaseAnimeTitles(r, animeById);
    const torrentLinks = r.torrent_links || [];
    const subReleases = Array.isArray(r.sub_releases) && r.sub_releases.length > 0
      ? r.sub_releases
      : (r.sub_release_ids || []).map((id) => ({ id }));
    return {
      ...r,
      teams,
      anime_titles: animeTitles,
      anime_title: r.anime_title || animeTitles[0] || null,
      torrents_count: r.torrents_count ?? torrentLinks.length,
      is_composite: animeTitles.length > 1,
      sub_releases: subReleases,
    };
  });

  hydratedReleasesCache.set(releasesData, { animeData, teamsData, items });
  return items;
}

function getReleasesIndex(releasesData, animeData, teamsData) {
  const items = getHydratedReleases(releasesData, animeData, teamsData);
  if (!releasesData || typeof releasesData !== 'object') {
    return { byId: new Map(), byAnimeId: new Map(), dubsBySubId: new Map(), items: [] };
  }
  const cached = releasesIndexCache.get(releasesData);
  if (cached && cached.items === items) return cached;

  const byId = new Map();
  const byAnimeId = new Map();
  const dubsBySubId = new Map();

  for (const r of items) {
    byId.set(String(r.id), r);
    for (const at of (r.anime_titles || [])) {
      if (at && at.id != null) {
        const key = String(at.id);
        let list = byAnimeId.get(key);
        if (!list) {
          list = [];
          byAnimeId.set(key, list);
        }
        list.push(r);
      }
    }
    for (const sr of (r.sub_releases || [])) {
      if (sr && sr.id != null) {
        const key = String(sr.id);
        let list = dubsBySubId.get(key);
        if (!list) {
          list = [];
          dubsBySubId.set(key, list);
        }
        list.push(r);
      }
    }
  }

  const idx = { byId, byAnimeId, dubsBySubId, items };
  releasesIndexCache.set(releasesData, idx);
  return idx;
}

function getHydratedPeople(peopleData, teamsData) {
  if (!peopleData || !Array.isArray(peopleData.items)) return [];

  const cached = hydratedPeopleCache.get(peopleData);
  if (cached && cached.teamsData === teamsData) {
    return cached.items;
  }

  const teamsById = getTeamsIndex(teamsData).byId;
  const items = peopleData.items.map((p) => {
    const rawTeams = p.teams || [];
    const teams = rawTeams.map((entry) => {
      if (!Array.isArray(entry)) return entry;
      const [tid, isCurrent = 1] = entry;
      const t = teamsById.get(String(tid));
      return {
        id: tid,
        name: t?.name || '',
        logo: t?.logo || null,
        is_current: Boolean(isCurrent),
      };
    });
    const teamNames = Array.isArray(p.team_names) && p.team_names.length > 0
      ? p.team_names
      : teams.map((t) => t.name).filter(Boolean);
    return {
      ...p,
      releases_count: p.releases_count || 0,
      teams,
      team_names: teamNames,
    };
  });

  hydratedPeopleCache.set(peopleData, { teamsData, items });
  return items;
}

function hydrateReleasePeople(rawPeople, peopleById, teamsById) {
  if (!Array.isArray(rawPeople) || rawPeople.length === 0) return [];
  return rawPeople.map((entry) => {
    if (!Array.isArray(entry)) return entry;
    const [personId, role, extraInfo = '', guestTeamId = 0] = entry;
    const person = peopleById.get(String(personId));
    const guestTeam = guestTeamId ? teamsById.get(String(guestTeamId)) : null;
    return {
      person_id: personId,
      name: person?.name || '',
      avatar: person?.avatar || null,
      role,
      extra_info: extraInfo || null,
      guest_team_id: guestTeamId || null,
      guest_team: guestTeam ? { id: guestTeam.id, name: guestTeam.name, logo: guestTeam.logo || null } : null,
    };
  });
}

function collectSubTeams(release, releaseById) {
  if (Array.isArray(release.sub_teams) && release.sub_teams.length > 0) {
    return release.sub_teams;
  }
  const seen = new Set();
  const teams = [];
  for (const subRef of (release.sub_releases || [])) {
    const subFull = releaseById.get(String(subRef.id));
    for (const t of (subFull?.teams || subRef.teams || [])) {
      if (t && t.id != null && !seen.has(String(t.id))) {
        seen.add(String(t.id));
        teams.push({
          id: t.id,
          name: t.name,
          logo: t.logo,
          is_collab: Boolean(t.is_collab),
        });
      }
    }
  }
  return teams;
}

function hydrateReleaseForDetail(rel, releasesIndex, postersIndex, peopleById, teamsById) {
  const subReleases = (rel.sub_releases || []).map((subRef) => {
    const full = releasesIndex.byId.get(String(subRef.id));
    if (!full) return subRef;
    return {
      ...full,
      ...subRef,
      title: full.title ?? subRef.title,
      status: full.status ?? subRef.status,
      episodes: full.episodes ?? subRef.episodes,
      episodes_sub: full.episodes_sub ?? subRef.episodes_sub,
      teams: full.teams || [],
      is_pseudo_dropped: Boolean(full.is_pseudo_dropped),
      version_name: full.version_name ?? subRef.version_name ?? null,
    };
  });

  const dubReleases = Array.isArray(rel.dub_releases) && rel.dub_releases.length > 0
    ? rel.dub_releases
    : (releasesIndex.dubsBySubId.get(String(rel.id)) || []).map((dub) => ({
      id: dub.id,
      title: dub.title,
      status: dub.status,
      episodes: dub.episodes,
      episodes_sub: dub.episodes_sub,
      teams: dub.teams || [],
      is_pseudo_dropped: Boolean(dub.is_pseudo_dropped),
      version_name: dub.version_name ?? null,
    }));

  const releasePosters = postersIndex.byReleaseId.get(String(rel.id)) || [];
  const people = hydrateReleasePeople(rel.people, peopleById, teamsById);

  return {
    ...rel,
    anime_title: rel.anime_title || rel.anime_titles?.[0] || null,
    people,
    sub_teams: collectSubTeams(rel, releasesIndex.byId),
    sub_releases: subReleases,
    subtitles_releases: subReleases,
    dub_releases: dubReleases,
    posters: releasePosters.length > 0 ? releasePosters : (rel.posters || []),
  };
}

function releaseHasPerson(release, pid) {
  return (release.people || []).some((p) => (Array.isArray(p) ? p[0] === pid : p.person_id === pid));
}

export const FallbackClient = {
  // Stats
  async getStats() {
    try {
      const data = await fetchSection('stats');
      return data.stats || {};
    } catch {
      return {
        total_titles: 0,
        titles_with_releases: 0,
        total_releases: 0,
        total_teams: 0,
        total_people: 0,
        active_teams: 0,
        completed_releases: 0,
      };
    }
  },

  // Releases
  async getReleasesList(params = {}) {
    const [relData, animeData, teamsData] = await Promise.all([
      fetchSection('releases'),
      fetchSection('anime').catch(() => ({ items: [] })),
      fetchSection('teams').catch(() => ({ items: [] })),
    ]);
    let items = getHydratedReleases(relData, animeData, teamsData).slice();

    // Filter by search
    if (params.search) {
      const q = params.search.toLowerCase().trim();
      items = items.filter((r) => {
        const titleMatch = r.title && r.title.toLowerCase().includes(q);
        const animeMatch = (r.anime_titles || []).some((a) => (a.title && a.title.toLowerCase().includes(q)) || (a.romaji && a.romaji.toLowerCase().includes(q)));
        const teamMatch = (r.teams || []).some((t) => (t.name && t.name.toLowerCase().includes(q)) || (t.display_name && t.display_name.toLowerCase().includes(q)));
        return titleMatch || animeMatch || teamMatch;
      });
    }

    // Filter by status (supports comma-separated multi-values + pseudo 'Закинуто')
    if (params.status) {
      const statusSet = new Set(String(params.status).split(',').map((s) => s.trim()).filter(Boolean));
      if (statusSet.size > 0) {
        items = items.filter((r) => {
          const isDropped = r.status === 'Призупинено' && Boolean(r.dropped_date);
          if (statusSet.has('Закинуто') && isDropped) return true;
          if (r.status === 'Призупинено' && !statusSet.has('Закинуто') && isDropped) return false;
          return statusSet.has(r.status);
        });
      }
    }

    // Filter by dub_type (comma-separated dub_info overlap + virtual voice-count buckets)
    if (params.dub_type) {
      const dubSet = new Set(String(params.dub_type).split(',').map((d) => d.trim()).filter(Boolean));
      if (dubSet.size > 0) {
        items = items.filter((r) => {
          const vc = getReleaseVoiceCount(r);
          if (dubSet.has(VIRTUAL_DUB_FILTER_SMALL) && vc >= 1 && vc <= 4) return true;
          if (dubSet.has(VIRTUAL_DUB_FILTER_MULTI) && vc >= 5) return true;
          return (r.dub_info || []).some((tag) => dubSet.has(normalizeDubTag(tag)));
        });
      }
    }

    // Filter by has_torrents
    if (params.has_torrents !== undefined && params.has_torrents !== null && params.has_torrents !== '') {
      const reqTorrents = params.has_torrents === true || params.has_torrents === 'true' || params.has_torrents === '1';
      items = items.filter((r) => {
        const hasT = (r.torrents_count || (r.torrent_links || []).length || 0) > 0;
        return reqTorrents ? hasT : !hasT;
      });
    }

    // Filter by has_online
    if (params.has_online !== undefined && params.has_online !== null && params.has_online !== '') {
      const reqOnline = params.has_online === true || params.has_online === 'true' || params.has_online === '1';
      items = items.filter((r) => {
        const hasO = Boolean(
          (r.fexlink && r.fexlink.trim()) ||
          (r.sitelink && r.sitelink.trim()) ||
          (Array.isArray(r.were_watch) && r.were_watch.length > 0)
        );
        return reqOnline ? hasO : !hasO;
      });
    }

    // Filter by sub_filter
    if (params.sub_filter === 'has_subs') {
      items = items.filter((r) => {
        const epSub = (r.episodes_sub || '').trim();
        const subInfo = r.sub_info || [];
        return epSub || (subInfo.length > 0 && subInfo[0] !== 'Відсутні') || (r.sub_releases && r.sub_releases.length > 0);
      });
    } else if (params.sub_filter === 'only_subs') {
      const voiceTypes = new Set(VOICE_TYPES);
      items = items.filter((r) => {
        if (getReleaseVoiceCount(r) > 0) return false;
        const dubInfo = r.dub_info || [];
        const hasDub = dubInfo.some((d) => voiceTypes.has(normalizeDubTag(d)));
        const hasLinkedRel = Boolean(r.dubbed_release_id || (r.sub_releases && r.sub_releases.length > 0));
        return !hasDub && !hasLinkedRel && ((r.episodes_sub && r.episodes_sub.trim()) || (r.title && r.title.toLowerCase().includes('(суб)')));
      });
    }

    // Filter by composite
    if (params.is_composite === 'true' || params.is_composite === true || params.is_composite === '1') {
      items = items.filter((r) => (r.anime_titles || []).length > 1);
    }

    // Filter by team_id
    if (params.team_id) {
      const tid = Number(params.team_id);
      const mainOnly =
        params.team_main_only === true ||
        params.team_main_only === 'true' ||
        params.team_main_only === '1';
      items = items.filter((r) =>
        (r.teams || []).some((t) => t.id === tid && (!mainOnly || !t.is_collab))
      );
    }

    // Filter by title_id
    if (params.title_id) {
      const aid = Number(params.title_id);
      items = items.filter((r) => (r.anime_titles || []).some((a) => a.id === aid));
    }

    // Filter by person_id
    if (params.person_id) {
      const pid = Number(params.person_id);
      items = items.filter((r) => releaseHasPerson(r, pid));
    }

    // Sorting
    const sort_by = params.sort_by || 'updated_desc';
    items.sort((a, b) => {
      switch (sort_by) {
        case 'title_asc':
          return (a.title || '').localeCompare(b.title || '', 'uk');
        case 'title_desc':
          return (b.title || '').localeCompare(a.title || '', 'uk');
        case 'created_desc':
          return (b.created_time || '').localeCompare(a.created_time || '');
        case 'created_asc':
          return (a.created_time || '').localeCompare(b.created_time || '');
        case 'torrents_desc':
          return (b.torrents_count || 0) - (a.torrents_count || 0);
        case 'episodes_desc':
          return (b.episodes_last_update || '').localeCompare(a.episodes_last_update || '');
        case 'updated_asc':
          return (a.last_edited || a.created_time || '').localeCompare(b.last_edited || b.created_time || '');
        case 'updated_desc':
        default:
          return (b.last_edited || b.created_time || '').localeCompare(a.last_edited || a.created_time || '');
      }
    });

    return paginate(items, params.page, params.limit);
  },

  async getReleasesFilters() {
    const [relData, teamsData] = await Promise.all([
      fetchSection('releases'),
      fetchSection('teams').catch(() => ({ items: [] })),
    ]);
    const teamsById = getTeamsIndex(teamsData).byId;
    const items = relData.items || [];
    const statuses = new Set();
    const dubCounts = new Map();
    const teamCounts = new Map();
    let hasSmall = false;
    let hasMulti = false;

    for (const r of items) {
      if (r.status) statuses.add(r.status);
      const vc = getReleaseVoiceCount(r);
      if (vc >= 1 && vc <= 4) hasSmall = true;
      else if (vc >= 5) hasMulti = true;
      for (const tag of filterLegacyDubInfo(r.dub_info || [])) {
        if (tag && !SERVICE_DUB_TAGS.includes(tag)) {
          dubCounts.set(tag, (dubCounts.get(tag) || 0) + 1);
        }
      }
      for (const t of hydrateReleaseTeamsList(r.teams, teamsById)) {
        if (t && t.id) {
          const prev = teamCounts.get(t.id) || { id: t.id, name: t.display_name || t.name, count: 0 };
          prev.count += 1;
          teamCounts.set(t.id, prev);
        }
      }
    }

    const virtualDubs = [];
    if (hasSmall) virtualDubs.push(VIRTUAL_DUB_FILTER_SMALL);
    if (hasMulti) virtualDubs.push(VIRTUAL_DUB_FILTER_MULTI);
    const regularDubs = Array.from(dubCounts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'uk'))
      .map(([tag]) => tag);

    return {
      statuses: Array.from(statuses).sort((a, b) => a.localeCompare(b, 'uk')),
      dub_types: [...virtualDubs, ...regularDubs],
      teams: Array.from(teamCounts.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'uk')).map(({ id, name }) => ({ id, name })),
    };
  },

  async getReleaseDetail(id) {
    const [relData, animeData, teamsData, peopleData, postersData] = await Promise.all([
      fetchSection('releases'),
      fetchSection('anime').catch(() => ({ items: [] })),
      fetchSection('teams').catch(() => ({ items: [] })),
      fetchSection('people').catch(() => ({ items: [] })),
      fetchSection('posters').catch(() => ({ items: [] })),
    ]);
    const key = String(id);
    const releasesIndex = getReleasesIndex(relData, animeData, teamsData);
    const item = releasesIndex.byId.get(key);
    if (!item) throw new Error('Реліз не знайдено');

    return hydrateReleaseForDetail(
      item,
      releasesIndex,
      getPostersIndex(postersData),
      getPeopleIndex(peopleData).byId,
      getTeamsIndex(teamsData).byId,
    );
  },

  async getRecentUpdates(limit = 30) {
    try {
      const statsData = await fetchSection('stats');
      if (statsData.recent_updates && statsData.recent_updates.length > 0) {
        return statsData.recent_updates.slice(0, limit);
      }
    } catch {}
    const [relData, animeData, teamsData] = await Promise.all([
      fetchSection('releases'),
      fetchSection('anime').catch(() => ({ items: [] })),
      fetchSection('teams').catch(() => ({ items: [] })),
    ]);
    const items = getHydratedReleases(relData, animeData, teamsData).slice();
    items.sort((a, b) => (b.episodes_last_update || b.last_edited || '').localeCompare(a.episodes_last_update || a.last_edited || ''));
    return items.slice(0, limit);
  },

  async getReleasesTimeline() {
    try {
      const statsData = await fetchSection('stats');
      if (statsData.timeline) return statsData.timeline;
    } catch {}
    return [];
  },

  async getRandomRelease() {
    const [relData, animeData, teamsData] = await Promise.all([
      fetchSection('releases'),
      fetchSection('anime').catch(() => ({ items: [] })),
      fetchSection('teams').catch(() => ({ items: [] })),
    ]);
    const items = getHydratedReleases(relData, animeData, teamsData);
    if (!items.length) throw new Error('Немає релізів');
    const idx = Math.floor(Math.random() * items.length);
    return items[idx];
  },

  async getLatestAddedReleases(limit = 8) {
    try {
      const statsData = await fetchSection('stats');
      if (statsData.latest_releases) return statsData.latest_releases.slice(0, limit);
    } catch {}
    const [relData, animeData, teamsData] = await Promise.all([
      fetchSection('releases'),
      fetchSection('anime').catch(() => ({ items: [] })),
      fetchSection('teams').catch(() => ({ items: [] })),
    ]);
    const items = getHydratedReleases(relData, animeData, teamsData).slice();
    items.sort((a, b) => (b.created_time || '').localeCompare(a.created_time || ''));
    return items.slice(0, limit);
  },

  // Anime
  async getAnimeList(params = {}) {
    const data = await fetchSection('anime');
    let items = (data.items || []).slice();

    if (params.search) {
      const q = params.search.toLowerCase().trim();
      items = items.filter((a) => {
        const titleMatch = a.title && a.title.toLowerCase().includes(q);
        const romajiMatch = a.romaji && a.romaji.toLowerCase().includes(q);
        const synMatch = (a.synonyms || []).some((s) => s.toLowerCase().includes(q));
        return titleMatch || romajiMatch || synMatch;
      });
    }

    if (params.year) {
      const yrSet = new Set(String(params.year).split(',').map((y) => y.trim()).filter(Boolean));
      items = items.filter((a) => yrSet.has(String(a.year)));
    }
    if (params.year_from) {
      const yFrom = Number(params.year_from);
      if (Number.isFinite(yFrom)) {
        items = items.filter((a) => {
          const y = parseInt(a.year, 10);
          return !isNaN(y) && y >= yFrom;
        });
      }
    }
    if (params.year_to) {
      const yTo = Number(params.year_to);
      if (Number.isFinite(yTo)) {
        items = items.filter((a) => {
          const y = parseInt(a.year, 10);
          return !isNaN(y) && y <= yTo;
        });
      }
    }
    if (params.format) {
      const fmtSet = new Set(String(params.format).split(',').map((f) => f.trim()).filter(Boolean));
      if (fmtSet.size > 0) {
        items = items.filter((a) => fmtSet.has(a.format));
      }
    }
    if (params.status) {
      const statusSet = new Set(String(params.status).split(',').map((s) => s.trim()).filter(Boolean));
      if (statusSet.size > 0) {
        items = items.filter((a) => statusSet.has(a.status));
      }
    }
    if (params.genre) {
      const reqGenres = String(params.genre).split(',').map((g) => g.trim().toLowerCase()).filter(Boolean);
      if (reqGenres.length > 0) {
        items = items.filter((a) => {
          const list = Array.isArray(a.genres_list)
            ? a.genres_list
            : String(a.genre || '').split(',').map((g) => g.trim().toLowerCase()).filter(Boolean);
          return reqGenres.every((g) => list.includes(g));
        });
      }
    }
    if (params.team_id) {
      const tid = Number(params.team_id);
      let relItems = [];
      try {
        const relData = await fetchSection('releases');
        relItems = relData.items || [];
      } catch {}
      const allowedTitleIds = new Set();
      for (const r of relItems) {
        const hasTeam = (r.teams || []).some((t) => (Array.isArray(t) ? t[0] === tid : t.id === tid));
        if (hasTeam) {
          for (const aid of (r.anime_ids || [])) {
            allowedTitleIds.add(aid);
          }
          for (const at of (r.anime_titles || [])) {
            if (at?.id != null) allowedTitleIds.add(at.id);
          }
        }
      }
      items = items.filter((a) => allowedTitleIds.has(a.id));
    }
    if (params.has_releases !== undefined && params.has_releases !== null && params.has_releases !== '') {
      const reqHas = params.has_releases === true || params.has_releases === 'true' || params.has_releases === '1';
      items = items.filter((a) => {
        const count = Number(a.releases_count || 0) || (Array.isArray(a.releases) ? a.releases.length : 0);
        return reqHas ? count > 0 : count === 0;
      });
    }

    const sort_by = params.sort_by || 'created_desc';
    items.sort((a, b) => {
      switch (sort_by) {
        case 'releases_desc': {
          const rA = Number(a.releases_count || (a.releases || []).length || 0);
          const rB = Number(b.releases_count || (b.releases || []).length || 0);
          if (rB !== rA) return rB - rA;
          return (b.score_mal || 0) - (a.score_mal || 0) || Number(b.id) - Number(a.id);
        }
        case 'title_asc':
          return (a.title || '').localeCompare(b.title || '', 'uk');
        case 'title_desc':
          return (b.title || '').localeCompare(a.title || '', 'uk');
        case 'score_desc':
          return (b.score_hikka || b.score_mal || 0) - (a.score_hikka || a.score_mal || 0);
        case 'score_asc':
          return (a.score_hikka || a.score_mal || 0) - (b.score_hikka || b.score_mal || 0);
        case 'year_desc':
          return String(b.year || '').localeCompare(String(a.year || ''));
        case 'year_asc':
          return String(a.year || '').localeCompare(String(b.year || ''));
        case 'updated_desc':
        case 'last_edited_desc':
          return (b.last_edited || b.created_time || '').localeCompare(a.last_edited || a.created_time || '');
        case 'updated_asc':
          return (a.last_edited || a.created_time || '').localeCompare(b.last_edited || b.created_time || '');
        case 'created_asc':
          return (a.created_time || '').localeCompare(b.created_time || '');
        case 'created_desc':
        default:
          return (b.created_time || '').localeCompare(a.created_time || '');
      }
    });

    return paginate(items, params.page, params.limit);
  },

  async getTitlesWithReleasesCount() {
    try {
      const data = await fetchSection('anime');
      const items = data.items || [];
      const count = items.filter((a) => (Number(a.releases_count || 0) > 0) || (Array.isArray(a.releases) && a.releases.length > 0)).length;
      return { count, titles_with_releases: count, total: count };
    } catch {
      return { count: 0, titles_with_releases: 0, total: 0 };
    }
  },

  async getAnimeDetail(id) {
    const [data, releasesData, teamsData, postersData] = await Promise.all([
      fetchSection('anime'),
      fetchSection('releases').catch(() => ({ items: [] })),
      fetchSection('teams').catch(() => ({ items: [] })),
      fetchSection('posters').catch(() => ({ items: [] })),
    ]);
    const key = String(id);
    const animeIndex = getAnimeIndex(data);
    const item = animeIndex.byId.get(key);
    if (!item) throw new Error('Аніме-тайтл не знайдено');

    const releasesIndex = getReleasesIndex(releasesData, data, teamsData);
    const postersIndex = getPostersIndex(postersData);
    const rawRelList = releasesIndex.byAnimeId.get(String(item.id)) || item.releases || [];

    const hydratedReleases = rawRelList
      .map((rel) => {
        const subTeams = collectSubTeams(rel, releasesIndex.byId);
        const linkedTitles = Array.isArray(rel.linked_titles) && rel.linked_titles.length > 0
          ? rel.linked_titles
          : (rel.anime_titles || []).map((at) => ({ id: at.id, title: at.title, year: at.year }));
        const titlesCount = Number(rel.titles_count || linkedTitles.length || 1);
        return {
          ...rel,
          teams: rel.teams || [],
          sub_teams: subTeams,
          linked_titles: linkedTitles,
          titles_count: titlesCount,
        };
      })
      .sort((a, b) => (b.created_time || '').localeCompare(a.created_time || '') || (Number(b.id) - Number(a.id)));

    const uniqueTeamsMap = new Map();
    for (const r of hydratedReleases) {
      for (const t of (r.teams || [])) {
        if (t && t.id != null && !uniqueTeamsMap.has(String(t.id))) {
          uniqueTeamsMap.set(String(t.id), {
            id: t.id,
            name: t.name,
            logo: t.logo,
          });
        }
      }
    }

    const hydratedRelations = (item.relations || [])
      .map((rel) => {
        const relId = Array.isArray(rel) ? rel[0] : rel.id;
        const relType = Array.isArray(rel) ? rel[1] : rel.relation_type;
        const target = animeIndex.byId.get(String(relId));
        if (!target) return rel.title ? rel : null;
        return {
          id: target.id,
          title: target.title,
          romaji: target.romaji,
          format: target.format,
          year: target.year,
          episodes: target.episodes,
          poster: target.poster || target.hikka_poster || target.cover || null,
          hikka_poster: target.hikka_poster || null,
          relation_type: relType,
          franchise_id: target.franchise?.id ?? rel.franchise_id ?? null,
          releases_count: Number(target.releases_count || 0),
        };
      })
      .filter(Boolean)
      .sort((a, b) => {
        const yA = parseInt(a.year, 10) || 9999;
        const yB = parseInt(b.year, 10) || 9999;
        return yA !== yB ? yA - yB : Number(a.id) - Number(b.id);
      });

    const connectedPosters = postersIndex.byAnimeId.get(String(item.id)) || [];
    const posters = connectedPosters.length > 0 ? connectedPosters : (item.posters || []);
    let resolvedPoster = item.poster;
    if (connectedPosters.length > 0) {
      const mainPoster = connectedPosters.find((p) => p.is_main) || connectedPosters[0];
      if (mainPoster?.file_path) {
        resolvedPoster = mainPoster.file_path.startsWith('http') || mainPoster.file_path.startsWith('/')
          ? mainPoster.file_path
          : `/images/${mainPoster.file_path}`;
      }
    }

    return {
      ...item,
      poster: resolvedPoster,
      posters,
      releases: hydratedReleases,
      releases_count: hydratedReleases.length,
      teams: Array.from(uniqueTeamsMap.values()),
      relations: hydratedRelations,
      franchise: item.franchise || null,
    };
  },

  async getFranchises(params = {}) {
    const data = await fetchSection('anime');
    let list = getAnimeIndex(data).franchisesList;
    if (params.search) {
      const q = String(params.search).toLowerCase().trim();
      list = list.filter((f) => (f.name || '').toLowerCase().includes(q));
    }
    return paginate(list, params.page || 1, params.limit || 50);
  },

  async getFranchiseDetail(franchiseId) {
    const data = await fetchSection('anime');
    const members = getAnimeIndex(data).byFranchiseId.get(String(franchiseId)) || [];
    if (!members.length) throw new Error('Франшизу не знайдено');

    const baseFranchise = members[0].franchise;
    const titles = members
      .slice()
      .sort((a, b) => {
        const oA = a.franchise?.order_index ?? 999999;
        const oB = b.franchise?.order_index ?? 999999;
        if (oA !== oB) return oA - oB;
        const yA = parseInt(a.year, 10) || 9999;
        const yB = parseInt(b.year, 10) || 9999;
        if (yA !== yB) return yA - yB;
        return Number(a.id) - Number(b.id);
      })
      .map((t) => ({
        id: t.id,
        title: t.title,
        romaji: t.romaji,
        format: t.format,
        year: t.year,
        episodes: t.episodes,
        poster: t.poster || t.hikka_poster || t.cover || null,
        hikka_poster: t.hikka_poster || null,
        cover: t.cover || null,
        releases_count: Number(t.releases_count || 0),
        order_index: t.franchise?.order_index ?? null,
      }));

    return {
      id: baseFranchise.id,
      name: baseFranchise.name,
      titles_count: titles.length,
      titles,
    };
  },

  async getAnimeFilters() {
    const data = await fetchSection('anime');
    const rawFacets = data.facets || {};
    const genres = (rawFacets.genres || [])
      .map((g) => (typeof g === 'string' ? g : g?.name))
      .filter(Boolean);
    let teams = rawFacets.teams;
    if (!Array.isArray(teams)) {
      try {
        const teamsData = await fetchSection('teams');
        teams = (teamsData.items || []).map((t) => ({ id: t.id, name: t.name }));
      } catch {
        teams = [];
      }
    }
    return {
      years: rawFacets.years || [],
      formats: rawFacets.formats || [],
      statuses: rawFacets.statuses || [],
      genres,
      teams,
    };
  },

  async getRandomAnime() {
    const data = await fetchSection('anime');
    const items = data.items || [];
    if (!items.length) throw new Error('Немає аніме');
    const idx = Math.floor(Math.random() * items.length);
    return items[idx];
  },

  async getLatestAddedAnime(limit = 8) {
    try {
      const statsData = await fetchSection('stats');
      if (statsData.latest_anime) return statsData.latest_anime.slice(0, limit);
    } catch {}
    const animeData = await fetchSection('anime');
    const items = [...(animeData.items || [])];
    items.sort((a, b) => (b.created_time || '').localeCompare(a.created_time || ''));
    return items.slice(0, limit);
  },

  // Teams
  async getTeamsList(params = {}) {
    const data = await fetchSection('teams');
    let items = (data.items || []).slice();

    if (params.search) {
      const q = params.search.toLowerCase().trim();
      items = items.filter((t) => {
        const nameMatch = t.name && t.name.toLowerCase().includes(q);
        const altMatch = (t.altname || []).some((a) => a.toLowerCase().includes(q));
        const fnMatch = (t.former_names || []).some((f) => f.name && f.name.toLowerCase().includes(q));
        return nameMatch || altMatch || fnMatch;
      });
    }

    if (params.status) {
      items = items.filter((t) => t.status === params.status);
    }
    if (params.type_team) {
      items = items.filter((t) => (t.type_team || []).includes(params.type_team));
    }

    const sort_by = params.sort_by || 'releases_desc';
    items.sort((a, b) => {
      switch (sort_by) {
        case 'name_asc':
          return (a.name || '').localeCompare(b.name || '', 'uk');
        case 'founded_desc':
          return (b.founded || '').localeCompare(a.founded || '');
        case 'created_desc':
          return (b.created_time || '').localeCompare(a.created_time || '');
        case 'releases_desc':
        default:
          return (b.releases_count || 0) - (a.releases_count || 0);
      }
    });

    return paginate(items, params.page, params.limit);
  },

  async getTeamDetail(id) {
    const [teamsData, peopleData] = await Promise.all([
      fetchSection('teams'),
      fetchSection('people').catch(() => ({ items: [] })),
    ]);
    const teamsIndex = getTeamsIndex(teamsData);
    const team = teamsIndex.byId.get(String(id));
    if (!team) throw new Error('Команду не знайдено');

    const hydratedPeople = getHydratedPeople(peopleData, teamsData);
    const peopleById = new Map(hydratedPeople.map((p) => [String(p.id), p]));

    const getCurrentTeams = (person, excludeTeamId = null) => (person?.teams || [])
      .filter((t) => t.is_current && t.name && (excludeTeamId == null || t.id !== excludeTeamId))
      .map((t) => t.name)
      .sort((a, b) => a.localeCompare(b, 'uk'));

    const members = (team.members || []).map((entry) => {
      if (!Array.isArray(entry)) return entry;
      const [pid, worksCount = 0, isCurrent = 1] = entry;
      const person = peopleById.get(String(pid));
      return {
        id: pid,
        name: person?.name || '',
        real_name: person?.real_name || null,
        avatar: person?.avatar || null,
        roles: person?.roles || [],
        is_current: Boolean(isCurrent),
        works_count: worksCount,
        current_teams: getCurrentTeams(person, team.id),
      };
    });

    const collaborators = (team.collaborators || []).map((entry) => {
      if (!Array.isArray(entry)) return entry;
      const [pid, worksCount = 0] = entry;
      const person = peopleById.get(String(pid));
      return {
        id: pid,
        name: person?.name || '',
        real_name: person?.real_name || null,
        avatar: person?.avatar || null,
        roles: person?.roles || [],
        works_count: worksCount,
        current_teams: getCurrentTeams(person, null),
      };
    });

    return {
      ...team,
      releases_count: team.releases_count || 0,
      members_count: team.members_count || members.length,
      members,
      collaborators,
    };
  },

  // People
  async getPeopleList(params = {}) {
    const [peopleData, teamsData] = await Promise.all([
      fetchSection('people'),
      fetchSection('teams').catch(() => ({ items: [] })),
    ]);
    let items = getHydratedPeople(peopleData, teamsData).slice();

    if (params.search) {
      const q = params.search.toLowerCase().trim();
      items = items.filter((p) => {
        const nameMatch = p.name && p.name.toLowerCase().includes(q);
        const realMatch = p.real_name && p.real_name.toLowerCase().includes(q);
        const synMatch = (p.synonyms || []).some((s) => s.toLowerCase().includes(q));
        return nameMatch || realMatch || synMatch;
      });
    }

    if (params.role) {
      items = items.filter((p) => (p.roles || []).includes(params.role));
    }

    if (params.team_id) {
      const tid = Number(params.team_id);
      items = items.filter((p) => (p.teams || []).some((t) => t.id === tid));
    }

    if (params.service_status === 'any') {
      items = items.filter((p) => Boolean(p.service_status));
    } else if (params.service_status === 'fallen' || params.service_status === 'serving') {
      items = items.filter((p) => p.service_status === params.service_status);
    }

    const sort_by = params.sort_by || 'releases_desc';
    items.sort((a, b) => {
      switch (sort_by) {
        case 'name_asc':
          return (a.name || '').localeCompare(b.name || '', 'uk');
        case 'created_desc':
          return (b.created_time || '').localeCompare(a.created_time || '');
        case 'releases_desc':
        default:
          return (b.releases_count || 0) - (a.releases_count || 0);
      }
    });

    return paginate(items, params.page, params.limit);
  },

  async getHonorAlley() {
    const [peopleData, teamsData] = await Promise.all([
      fetchSection('people'),
      fetchSection('teams').catch(() => ({ items: [] })),
    ]);
    const items = getHydratedPeople(peopleData, teamsData);
    const fallen = items.filter((p) => p.service_status === 'fallen');
    const serving = items.filter((p) => p.service_status === 'serving');
    return { fallen, serving };
  },

  async getPersonDetail(id) {
    const [peopleData, teamsData, releasesData] = await Promise.all([
      fetchSection('people'),
      fetchSection('teams').catch(() => ({ items: [] })),
      fetchSection('releases').catch(() => ({ items: [] })),
    ]);
    const items = getHydratedPeople(peopleData, teamsData);
    const item = items.find((p) => String(p.id) === String(id));
    if (!item) throw new Error('Людину не знайдено');

    let statusStats = item.status_stats;
    if (!statusStats || Object.keys(statusStats).length === 0) {
      const pid = Number(item.id);
      const counts = {};
      for (const r of (releasesData.items || [])) {
        if (!releaseHasPerson(r, pid)) continue;
        const st = (r.status || '').trim() || 'Невідомо';
        counts[st] = (counts[st] || 0) + 1;
      }
      statusStats = counts;
    }

    return {
      ...item,
      status_stats: statusStats,
    };
  },

  async getPeopleFilters() {
    const data = await fetchSection('people');
    const roles = ((data.facets && data.facets.roles) || [])
      .map((r) => (typeof r === 'string' ? r : r?.name))
      .filter(Boolean);
    let teams = [];
    try {
      const teamsData = await fetchSection('teams');
      teams = (teamsData.items || []).map((t) => ({ id: String(t.id), name: t.name }));
    } catch {
      teams = [];
    }
    return { roles, teams };
  },

  async getPeopleSearchOptions() {
    const data = await fetchSection('people');
    const items = data.items || [];
    return items.map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      releases_count: p.releases_count || 0,
    }));
  },

  async getRecentPeople(limit = 10) {
    const [peopleData, teamsData] = await Promise.all([
      fetchSection('people'),
      fetchSection('teams').catch(() => ({ items: [] })),
    ]);
    const items = getHydratedPeople(peopleData, teamsData).slice();
    items.sort((a, b) => (b.created_time || '').localeCompare(a.created_time || ''));
    return items.slice(0, limit);
  },

  // Posters
  async getPostersList(params = {}) {
    const data = await fetchSection('posters');
    let items = [...(data.items || [])];

    if (params.search) {
      const q = String(params.search).toLowerCase().trim();
      items = items.filter((p) => (
        (p.anime_title && p.anime_title.toLowerCase().includes(q))
        || (p.release_title && p.release_title.toLowerCase().includes(q))
        || (p.author && p.author.toLowerCase().includes(q))
        || (p.team && p.team.toLowerCase().includes(q))
        || (p.hikka_slug && p.hikka_slug.toLowerCase().includes(q))
        || (p.filename && p.filename.toLowerCase().includes(q))
      ));
    }
    if (params.category) {
      items = items.filter((p) => p.category === params.category);
    }
    if (params.author) {
      items = items.filter((p) => p.author === params.author);
    }
    if (params.team) {
      items = items.filter((p) => p.team === params.team);
    }
    if (params.anime_id) {
      const aid = Number(params.anime_id);
      items = items.filter((p) => Number(p.anime_id) === aid);
    }
    if (params.release_id) {
      const rid = Number(params.release_id);
      items = items.filter((p) => Number(p.release_id) === rid);
    }
    if (params.unlinked === true || params.unlinked === 'true' || params.unlinked === '1') {
      items = items.filter((p) => !p.anime_id);
    }
    if (params.only_releases === true || params.only_releases === 'true' || params.only_releases === '1') {
      items = items.filter((p) => Boolean(p.release_id));
    } else if (params.only_releases === false || params.only_releases === 'false' || params.only_releases === '0') {
      items = items.filter((p) => !p.release_id);
    }

    const sort = params.sort || 'id_desc';
    items.sort((a, b) => {
      switch (sort) {
        case 'id_asc':
        case 'oldest':
          return (a.id || 0) - (b.id || 0);
        case 'title_asc':
          return (a.anime_title || a.filename || '').localeCompare(b.anime_title || b.filename || '', 'uk');
        case 'title_desc':
          return (b.anime_title || b.filename || '').localeCompare(a.anime_title || a.filename || '', 'uk');
        case 'author_asc':
          return (a.author || '').localeCompare(b.author || '', 'uk');
        case 'author_desc':
          return (b.author || '').localeCompare(a.author || '', 'uk');
        case 'id_desc':
        case 'newest':
        default:
          return (b.id || 0) - (a.id || 0);
      }
    });

    return paginate(items, params.page, params.limit);
  },

  async getPostersTitles(params = {}) {
    const [postersData, animeData] = await Promise.all([
      fetchSection('posters'),
      fetchSection('anime').catch(() => ({ items: [] })),
    ]);

    const postersByAnime = new Map();
    for (const p of (postersData.items || [])) {
      if (!p.anime_id) continue;
      if (params.author && p.author !== params.author) continue;
      if (params.team && p.team !== params.team) continue;
      if ((params.only_releases === true || params.only_releases === 'true') && !p.release_id) continue;
      if ((params.only_releases === false || params.only_releases === 'false') && p.release_id) continue;
      const list = postersByAnime.get(p.anime_id) || [];
      list.push(p);
      postersByAnime.set(p.anime_id, list);
    }

    let items = (animeData.items || []).map((a) => {
      const posters = postersByAnime.get(a.id) || [];
      const mainPoster = posters.find((p) => p.is_main) || posters[0] || null;
      return {
        id: a.id,
        title: a.title,
        romaji: a.romaji,
        year: a.year,
        format: a.format,
        hikka_poster: a.hikka_poster,
        poster: mainPoster ? mainPoster.file_path : a.poster,
        posters_count: posters.length,
        posters,
      };
    });

    if (params.filter_mode === 'without_posters') {
      items = items.filter((t) => t.posters_count === 0);
    } else if (params.filter_mode === 'with_posters' || params.author || params.team || params.only_releases === true || params.only_releases === 'true') {
      items = items.filter((t) => t.posters_count > 0);
    }

    if (params.search) {
      const q = String(params.search).toLowerCase().trim();
      items = items.filter((t) => (
        (t.title && t.title.toLowerCase().includes(q))
        || (t.romaji && t.romaji.toLowerCase().includes(q))
        || t.posters.some((p) => (p.author && p.author.toLowerCase().includes(q)) || (p.team && p.team.toLowerCase().includes(q)))
      ));
    }

    const sort = params.sort || 'title_asc';
    items.sort((a, b) => {
      switch (sort) {
        case 'title_desc':
          return (b.title || '').localeCompare(a.title || '', 'uk');
        case 'posters_desc':
          return (b.posters_count || 0) - (a.posters_count || 0) || (a.title || '').localeCompare(b.title || '', 'uk');
        case 'posters_asc':
          return (a.posters_count || 0) - (b.posters_count || 0) || (a.title || '').localeCompare(b.title || '', 'uk');
        case 'year_desc':
          return String(b.year || '').localeCompare(String(a.year || ''));
        case 'year_asc':
          return String(a.year || '').localeCompare(String(b.year || ''));
        case 'title_asc':
        default:
          return (a.title || '').localeCompare(b.title || '', 'uk');
      }
    });

    return paginate(items, params.page, params.limit);
  },

  async getPosterCategories() {
    const data = await fetchSection('posters');
    const set = new Set((data.items || []).map((p) => p.category).filter(Boolean));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'uk'));
  },

  async getPosterAuthors() {
    const data = await fetchSection('posters');
    const set = new Set((data.items || []).map((p) => p.author).filter(Boolean));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'uk'));
  },

  async getPosterTeams() {
    const data = await fetchSection('posters');
    const set = new Set((data.items || []).map((p) => p.team).filter(Boolean));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'uk'));
  },

  async getAnimePosters(animeId) {
    const data = await fetchSection('posters');
    const aid = Number(animeId);
    return (data.items || []).filter((p) => Number(p.anime_id) === aid);
  },

  async getReleasePosters(releaseId) {
    const data = await fetchSection('posters');
    const rid = Number(releaseId);
    return (data.items || []).filter((p) => Number(p.release_id) === rid);
  },

  // Global search across sections
  async search(query, category = 'all', limit = 5) {
    const q = (query || '').toLowerCase().trim();
    const empty = { total: 0, anime: [], releases: [], teams: [], people: [] };
    if (!q) return empty;

    const normCategory = {
      all: 'all',
      anime: 'anime',
      release: 'releases',
      releases: 'releases',
      team: 'teams',
      teams: 'teams',
      people: 'people',
      person: 'people',
    }[String(category || 'all').toLowerCase()] || 'all';

    const matchStr = (val) => typeof val === 'string' && val.toLowerCase().includes(q);
    const out = { total: 0, anime: [], releases: [], teams: [], people: [] };

    // Fast path: lightweight pre-built search_index section
    let searchIdx = null;
    try {
      searchIdx = await fetchSection('search_index');
    } catch {}

    if (searchIdx && Array.isArray(searchIdx.anime)) {
      if (normCategory === 'all' || normCategory === 'anime') {
        out.anime = searchIdx.anime
          .filter((a) => matchStr(a.title) || matchStr(a.romaji) || (a.synonyms || []).some(matchStr))
          .slice(0, limit)
          .map((a) => ({ ...a, type: 'anime' }));
      }
      if (normCategory === 'all' || normCategory === 'releases') {
        out.releases = (searchIdx.releases || [])
          .filter((r) => matchStr(r.title) || (r.teams || []).some(matchStr))
          .slice(0, limit)
          .map((r) => ({
            ...r,
            subtitle: r.subtitle || (r.teams || []).join(', ') || null,
            type: 'release',
          }));
      }
      if (normCategory === 'all' || normCategory === 'teams') {
        out.teams = (searchIdx.teams || [])
          .filter((t) => matchStr(t.name) || (t.altname || []).some(matchStr) || (t.former_names || []).some(matchStr))
          .slice(0, limit)
          .map((t) => ({ ...t, title: t.name || '', type: 'team' }));
      }
      if (normCategory === 'all' || normCategory === 'people') {
        out.people = (searchIdx.people || [])
          .filter((p) => matchStr(p.name) || matchStr(p.real_name) || (p.synonyms || []).some(matchStr))
          .slice(0, limit)
          .map((p) => ({
            ...p,
            title: p.name || '',
            romaji: p.real_name || null,
            releases_count: p.releases_count || 0,
            type: 'people',
          }));
      }
      out.total = out.anime.length + out.releases.length + out.teams.length + out.people.length;
      return out;
    }

    if (normCategory === 'all' || normCategory === 'anime') {
      try {
        const aData = await fetchSection('anime');
        out.anime = (aData.items || [])
          .filter((a) => matchStr(a.title) || matchStr(a.romaji) || (a.synonyms || []).some(matchStr))
          .slice(0, limit)
          .map((a) => ({
            id: a.id,
            type: 'anime',
            title: a.title || '',
            romaji: a.romaji || null,
            subtitle: [a.format, a.year].filter(Boolean).join(' • ') || null,
            image: a.poster || a.hikka_poster || a.cover || null,
            badge: a.status || null,
            score: a.score_hikka ?? a.score_mal ?? null,
          }));
      } catch {}
    }

    if (normCategory === 'all' || normCategory === 'releases') {
      try {
        const [rData, tData, aData] = await Promise.all([
          fetchSection('releases'),
          fetchSection('teams').catch(() => ({ items: [] })),
          fetchSection('anime').catch(() => ({ items: [] })),
        ]);
        const teamsById = getTeamsIndex(tData).byId;
        const animeById = getAnimeIndex(aData).byId;
        out.releases = (rData.items || [])
          .filter((r) => {
            if (matchStr(r.title)) return true;
            return hydrateReleaseTeamsList(r.teams, teamsById).some((t) => matchStr(t.name));
          })
          .slice(0, limit)
          .map((r) => {
            const teams = hydrateReleaseTeamsList(r.teams, teamsById);
            const firstAnimeId = Array.isArray(r.anime_ids) && r.anime_ids.length > 0 ? r.anime_ids[0] : null;
            const anime = firstAnimeId != null ? animeById.get(String(firstAnimeId)) : null;
            return {
              id: r.id,
              type: 'release',
              title: r.title || '',
              romaji: null,
              subtitle: teams.map((t) => t.name).filter(Boolean).join(', ') || null,
              image: r.poster || anime?.hikka_poster || anime?.cover || anime?.poster || null,
              badge: r.status || null,
              score: null,
            };
          });
      } catch {}
    }

    if (normCategory === 'all' || normCategory === 'teams') {
      try {
        const tData = await fetchSection('teams');
        out.teams = (tData.items || [])
          .filter((t) => matchStr(t.name) || (t.altname || []).some(matchStr) || (t.former_names || []).some((f) => matchStr(f.name)))
          .slice(0, limit)
          .map((t) => ({
            id: t.id,
            type: 'team',
            title: t.name || '',
            romaji: null,
            subtitle: Array.isArray(t.type_team) ? t.type_team.join(', ') : (t.type_team || null),
            image: t.logo || null,
            badge: t.status || null,
            score: null,
          }));
      } catch {}
    }

    if (normCategory === 'all' || normCategory === 'people') {
      try {
        const [pData, tData] = await Promise.all([
          fetchSection('people'),
          fetchSection('teams').catch(() => ({ items: [] })),
        ]);
        out.people = getHydratedPeople(pData, tData)
          .filter((p) => matchStr(p.name) || matchStr(p.real_name) || (p.synonyms || []).some(matchStr))
          .slice(0, limit)
          .map((p) => ({
            id: p.id,
            type: 'people',
            title: p.name || '',
            romaji: p.real_name || null,
            team_name: p.team_names?.[0] || null,
            roles: Array.isArray(p.roles) ? p.roles : [],
            releases_count: p.releases_count || 0,
            image: p.avatar || null,
            badge: null,
            score: null,
          }));
      } catch {}
    }

    out.total = out.anime.length + out.releases.length + out.teams.length + out.people.length;
    return out;
  },

  async getOnThisDay(month, day) {
    const targetMonth = Number(month);
    const targetDay = Number(day);
    const [pData, tData] = await Promise.all([
      fetchSection('people').catch(() => ({ items: [] })),
      fetchSection('teams').catch(() => ({ items: [] })),
    ]);
    const hydratedPeople = getHydratedPeople(pData, tData);

    const today = new Date();
    const todayStart = new Date(today.getFullYear(), targetMonth - 1, targetDay);
    const birthdays = [];
    const upcoming = [];

    hydratedPeople.forEach((p) => {
      const parsed = parseBirthDateParts(p.birth_date);
      if (!parsed) return;
      if (parsed.month === targetMonth && parsed.day === targetDay) {
        birthdays.push(p);
      } else {
        let candidate = new Date(today.getFullYear(), parsed.month - 1, parsed.day);
        if (candidate < todayStart) candidate = new Date(today.getFullYear() + 1, parsed.month - 1, parsed.day);
        const daysUntil = Math.round((candidate - todayStart) / 86400000);
        upcoming.push({ ...p, birth_month: parsed.month, birth_day: parsed.day, days_until: daysUntil });
      }
    });

    upcoming.sort((a, b) => a.days_until - b.days_until || a.name.localeCompare(b.name));

    const teamsFounded = (tData.items || []).filter((t) => {
      const parsed = parseBirthDateParts(t.founded);
      return parsed && parsed.month === targetMonth && parsed.day === targetDay;
    });

    return {
      is_fallback: true,
      releases_is_fallback: true,
      month: targetMonth,
      day: targetDay,
      birthdays,
      upcoming_birthdays: birthdays.length ? [] : upcoming.slice(0, 5),
      teams_founded: teamsFounded,
      releases: [],
      events: [],
    };
  },

  async getMonthEvents(month) {
    const targetMonth = Number(month);
    const [pData, tData] = await Promise.all([
      fetchSection('people').catch(() => ({ items: [] })),
      fetchSection('teams').catch(() => ({ items: [] })),
    ]);
    const hydratedPeople = getHydratedPeople(pData, tData);

    const birthdays = hydratedPeople
      .map((p) => ({ person: p, parsed: parseBirthDateParts(p.birth_date) }))
      .filter(({ parsed }) => parsed && parsed.month === targetMonth)
      .sort((a, b) => a.parsed.day - b.parsed.day)
      .map(({ person }) => person);

    const teamsFounded = (tData.items || [])
      .map((t) => ({ team: t, parsed: parseBirthDateParts(t.founded) }))
      .filter(({ parsed }) => parsed && parsed.month === targetMonth)
      .sort((a, b) => a.parsed.day - b.parsed.day)
      .map(({ team }) => team);

    return { month: targetMonth, birthdays, teams_founded: teamsFounded, releases: [], events: [], is_fallback: true };
  },
};

function parseBirthDateParts(raw) {
  if (!raw) return null;
  const s = String(raw).trim().slice(0, 10);
  let m;
  if ((m = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/.exec(s))) {
    const month = Number(m[2]);
    const day = Number(m[3]);
    return month >= 1 && month <= 12 && day >= 1 && day <= 31 ? { month, day } : null;
  }
  if ((m = /^(\d{1,2})[./-](\d{1,2})(?:[./-]\d{2,4})?$/.exec(s))) {
    const day = Number(m[1]);
    const month = Number(m[2]);
    return month >= 1 && month <= 12 && day >= 1 && day <= 31 ? { month, day } : null;
  }
  return null;
}
