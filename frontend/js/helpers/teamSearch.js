/**
 * Team Search and Recent Teams Helper
 * Manages recently selected teams in localStorage and quick suggestion for releases.
 */

import { Api } from '../api.js';

const RECENT_TEAMS_STORAGE_KEY = 'voc_recent_teams';

/**
 * Saves a team ID to localStorage for fast quick-selection.
 * @param {number|string} teamId
 */
export function recordRecentTeam(teamId) {
  if (!teamId) return;
  try {
    const raw = localStorage.getItem(RECENT_TEAMS_STORAGE_KEY);
    let ids = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(ids)) ids = [];
    const numId = parseInt(teamId, 10);
    ids = [numId, ...ids.filter(id => id !== numId)].slice(0, 15);
    localStorage.setItem(RECENT_TEAMS_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore localStorage quota or private mode errors
  }
}

/**
 * Clears recently chosen teams in localStorage.
 */
export function clearRecentTeams() {
  try {
    localStorage.removeItem(RECENT_TEAMS_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

let cachedTeamsList = null;
let cachedTeamsFetchPromise = null;

async function getAllTeamsCached() {
  if (cachedTeamsList) return cachedTeamsList;
  if (!cachedTeamsFetchPromise) {
    cachedTeamsFetchPromise = Api.getTeamsList({ limit: 100, sort_by: 'releases_desc' })
      .then(res => {
        const items = Array.isArray(res) ? res : (res?.items || []);
        cachedTeamsList = items;
        return items;
      })
      .catch(err => {
        console.warn('Could not preload teams for recent suggestions:', err);
        return [];
      })
      .finally(() => {
        cachedTeamsFetchPromise = null;
      });
  }
  return cachedTeamsFetchPromise;
}

/**
 * Retrieves the last added teams prioritizing localStorage, with fallback to most active teams.
 * @param {number} limit - Maximum number of teams to return (default 5).
 * @returns {Promise<Array<{id: number, name: string, logo: string|null, status: string|null}>>}
 */
export async function getRecentTeams(limit = 5) {
  let savedIds = [];
  try {
    const raw = localStorage.getItem(RECENT_TEAMS_STORAGE_KEY);
    savedIds = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(savedIds)) savedIds = [];
  } catch {
    savedIds = [];
  }

  const allTeams = await getAllTeamsCached();
  const teamsMap = new Map(allTeams.map(t => [t.id, t]));

  const result = [];
  const seenIds = new Set();

  // 1. Add teams from localStorage in recent order
  for (const id of savedIds) {
    const numId = parseInt(id, 10);
    let t = teamsMap.get(numId);
    if (!t) {
      // If team is not in top 100 cache, fetch individual detail
      try {
        const detail = await Api.getTeamDetail(numId);
        if (detail && detail.id) {
          t = {
            id: detail.id,
            name: detail.name,
            logo: detail.logo,
            status: detail.status,
          };
          teamsMap.set(numId, t);
        }
      } catch {
        // Skip if not found
      }
    }

    if (t && !seenIds.has(t.id)) {
      seenIds.add(t.id);
      result.push({
        id: t.id,
        name: t.name,
        logo: t.logo || null,
        status: t.status || null,
      });
      if (result.length >= limit) {
        return result;
      }
    }
  }

  // 2. Fallback: if fewer than limit, fill with top active teams
  for (const t of allTeams) {
    if (!seenIds.has(t.id)) {
      seenIds.add(t.id);
      result.push({
        id: t.id,
        name: t.name,
        logo: t.logo || null,
        status: t.status || null,
      });
      if (result.length >= limit) {
        break;
      }
    }
  }

  return result;
}
