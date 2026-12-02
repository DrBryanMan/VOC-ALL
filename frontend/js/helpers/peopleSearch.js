/**
 * People Search & Fuzzy Matching Helper
 * Provides client-side indexing via Fuse.js, recent people management,
 * and batch input processing for release participants (voice actors & translators).
 */

import Fuse from './fuse.mjs';
import { Api } from '../api.js';
import { extractNicknamesArray, extractParticipantsWithNotes } from './nicknameCleaner.js';
import { getWorksWord } from '../components/cards/cardUtils.js';
export { getWorksWord };

let cachedPeople = null;
let fuseInstance = null;
let initPromise = null;

/**
 * Initializes or returns the cached people dataset and Fuse.js index.
 */
export async function getPeopleStore() {
  if (cachedPeople && fuseInstance) {
    return { people: cachedPeople, fuse: fuseInstance };
  }

  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    try {
      const data = await Api.getPeopleSearchOptions();
      cachedPeople = Array.isArray(data) ? data : [];
      fuseInstance = new Fuse(cachedPeople, {
        keys: [
          { name: 'name', weight: 0.7 },
          { name: 'synonyms', weight: 0.5 },
          { name: 'real_name', weight: 0.3 },
        ],
        threshold: 0.38,
        includeScore: true,
        ignoreLocation: true,
        minMatchCharLength: 2,
      });
      return { people: cachedPeople, fuse: fuseInstance };
    } catch (err) {
      console.error('Failed to initialize people store:', err);
      cachedPeople = [];
      fuseInstance = new Fuse([], {});
      return { people: cachedPeople, fuse: fuseInstance };
    } finally {
      initPromise = null;
    }
  })();

  return initPromise;
}

/**
 * Adds a freshly created person directly into the in-memory cache and reindexes Fuse.
 */
export function addPersonToStore(newPerson, role = 'voice') {
  if (!newPerson || !newPerson.id) return;
  if (!cachedPeople) cachedPeople = [];

  const existingIdx = cachedPeople.findIndex(p => p.id === newPerson.id);
  if (existingIdx >= 0) {
    cachedPeople[existingIdx] = { ...cachedPeople[existingIdx], ...newPerson };
  } else {
    cachedPeople.unshift(newPerson);
  }

  recordRecentParticipant(newPerson.id, role);

  // Re-index Fuse
  fuseInstance = new Fuse(cachedPeople, {
    keys: [
      { name: 'name', weight: 0.7 },
      { name: 'synonyms', weight: 0.5 },
      { name: 'real_name', weight: 0.3 },
    ],
    threshold: 0.38,
    includeScore: true,
    ignoreLocation: true,
    minMatchCharLength: 2,
  });
}

export function getRecentStorageKey(role = 'voice') {
  return role === 'translate' ? 'voc_recent_translate_people' : 'voc_recent_voice_people';
}

/**
 * Saves a participant ID to localStorage for fast quick-selection.
 */
export function recordRecentParticipant(personId, role = 'voice') {
  if (!personId) return;
  try {
    const key = getRecentStorageKey(role);
    const raw = localStorage.getItem(key);
    let ids = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(ids)) ids = [];
    const numId = parseInt(personId, 10);
    ids = [numId, ...ids.filter(id => id !== numId)].slice(0, 15);
    localStorage.setItem(key, JSON.stringify(ids));
  } catch {
    // Ignore storage quota/security issues
  }
}

/**
 * Clears recently chosen participants in localStorage for a specific role.
 */
export function clearRecentParticipants(role = 'voice') {
  try {
    const key = getRecentStorageKey(role);
    localStorage.removeItem(key);
  } catch {
    // Ignore
  }
}

/**
 * Retrieves the last 10 added people prioritizing localStorage, with fallback to latest DB entries.
 * Supports both signatures: getRecentPeople(limit, role) or getRecentPeople({ limit, role })
 */
export async function getRecentPeople(optionsOrLimit = 10, maybeRole = 'voice') {
  let limit = 10;
  let role = 'voice';

  if (typeof optionsOrLimit === 'object' && optionsOrLimit !== null) {
    limit = optionsOrLimit.limit || 10;
    role = optionsOrLimit.role || 'voice';
  } else {
    limit = typeof optionsOrLimit === 'number' ? optionsOrLimit : 10;
    role = typeof maybeRole === 'string' ? maybeRole : 'voice';
  }

  const { people } = await getPeopleStore();
  const peopleMap = new Map(people.map(p => [p.id, p]));

  // 1. Read IDs from localStorage
  let savedIds = [];
  try {
    const key = getRecentStorageKey(role);
    const raw = localStorage.getItem(key);
    savedIds = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(savedIds)) savedIds = [];
  } catch {
    savedIds = [];
  }

  const result = [];
  const seenIds = new Set();

  // Add people from localStorage in recent order
  for (const id of savedIds) {
    const numId = parseInt(id, 10);
    const p = peopleMap.get(numId);
    if (p && !seenIds.has(numId)) {
      seenIds.add(numId);
      result.push(p);
      if (result.length >= limit) {
        return result;
      }
    }
  }

  // 2. Fallback: if fewer than limit, fill with newest people from store
  const roleKeyword = role === 'translate' ? 'переклад' : 'озвуч';
  const roleFiltered = [];
  const others = [];

  for (let i = people.length - 1; i >= 0; i--) {
    const p = people[i];
    if (seenIds.has(p.id)) continue;
    const hasRole = (p.roles || []).some(r => String(r).toLowerCase().includes(roleKeyword));
    if (hasRole) {
      roleFiltered.push(p);
    } else {
      others.push(p);
    }
  }

  roleFiltered.sort((a, b) => b.id - a.id);
  others.sort((a, b) => b.id - a.id);

  for (const p of [...roleFiltered, ...others]) {
    if (!seenIds.has(p.id)) {
      seenIds.add(p.id);
      result.push(p);
      if (result.length >= limit) break;
    }
  }

  return result;
}

/**
 * Executes a fast fuzzy search on the people store.
 */
export async function searchPeopleFuzzy(query, limit = 8) {
  const trimmed = (query || '').trim();
  if (!trimmed) return [];

  const { people, fuse } = await getPeopleStore();

  // 1. Direct case-insensitive match checks (exact name or exact synonym)
  const lowerQ = trimmed.toLowerCase();
  const exactMatches = [];
  const others = [];

  for (const p of people) {
    const pName = (p.name || '').trim().toLowerCase();
    const pReal = (p.real_name || '').trim().toLowerCase();
    const pSyns = (p.synonyms || []).map(s => String(s).trim().toLowerCase());

    if (pName === lowerQ || pSyns.includes(lowerQ) || pReal === lowerQ) {
      exactMatches.push({ item: p, score: 0 });
    } else if (pName.startsWith(lowerQ)) {
      others.push({ item: p, score: 0.1 });
    }
  }

  if (exactMatches.length >= limit) {
    return exactMatches.slice(0, limit);
  }

  // 2. Fuse.js fuzzy search
  const fuseResults = fuse.search(trimmed, { limit: limit * 2 });

  const combined = [...exactMatches, ...others];
  const seenIds = new Set(combined.map(r => r.item.id));

  for (const r of fuseResults) {
    if (!seenIds.has(r.item.id)) {
      seenIds.add(r.item.id);
      combined.push(r);
      if (combined.length >= limit) break;
    }
  }

  return combined.slice(0, limit);
}

/**
 * Splits and cleans a raw string of participant names (supports comma/newline lists,
 * credits with roles/emojis, telegram markdown links, bullet points, and parenthesized extra info).
 */
export function parseBatchNames(rawInput) {
  if (!rawInput) return [];
  return extractParticipantsWithNotes(rawInput);
}

/**
 * Processes a list of raw names (or participant objects) and resolves the best matching person for each.
 */
export async function matchBatchPeople(namesArray, selectedIds = []) {
  const { people, fuse } = await getPeopleStore();
  const selectedIdSet = new Set(selectedIds);

  const results = [];

  for (const item of namesArray) {
    const isObj = typeof item === 'object' && item !== null;
    const name = isObj ? (item.name || '') : String(item);
    const extraInfo = isObj ? (item.extra_info || null) : null;
    const rawName = isObj ? (item.rawName || name) : name;

    const trimmed = name.trim();
    if (!trimmed) continue;

    const lower = trimmed.toLowerCase();

    // 1. Check exact match
    let exactPerson = people.find(p => 
      (p.name || '').toLowerCase() === lower || 
      (p.synonyms || []).some(s => String(s).toLowerCase() === lower) ||
      (p.real_name || '').toLowerCase() === lower
    );

    if (exactPerson) {
      results.push({
        rawName,
        cleanName: trimmed,
        extraInfo,
        matchedPerson: exactPerson,
        status: selectedIdSet.has(exactPerson.id) ? 'already_selected' : 'exact',
        score: 0,
        alternatives: [],
      });
      continue;
    }

    // 2. Fuzzy search
    const fuseMatches = fuse.search(trimmed, { limit: 5 });

    if (fuseMatches.length > 0 && fuseMatches[0].score <= 0.42) {
      const best = fuseMatches[0].item;
      const score = fuseMatches[0].score;
      const alternatives = fuseMatches.slice(1).map(m => m.item);

      results.push({
        rawName,
        cleanName: trimmed,
        extraInfo,
        matchedPerson: best,
        status: selectedIdSet.has(best.id) ? 'already_selected' : (score < 0.2 ? 'exact' : 'fuzzy'),
        score: Math.round((1 - score) * 100),
        alternatives,
      });
    } else {
      results.push({
        rawName,
        cleanName: trimmed,
        extraInfo,
        matchedPerson: null,
        status: 'not_found',
        score: 0,
        alternatives: fuseMatches.slice(0, 3).map(m => m.item),
      });
    }
  }

  return results;
}
