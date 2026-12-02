/**
 * API Client for VOC-ALL
 * Modern ES module for interacting with the FastAPI backend.
 */

import { getAdminToken } from './components/adminAuth.js';
import { FallbackClient, isOfflineMode, setOfflineMode } from './helpers/fallbackClient.js';
import { isStaticFallbackHost } from './helpers/basePath.js';

const API_BASE = '/api/v1';

async function tryWithFallback(fetchPromiseFn, fallbackFn) {
  if (isStaticFallbackHost()) {
    const res = await fallbackFn();
    setOfflineMode(true);
    return res;
  }

  if (isOfflineMode()) {
    try {
      return await fallbackFn();
    } catch (fbErr) {
      console.warn('Fallback execution error, attempting server:', fbErr);
    }
  }

  try {
    const res = await fetchPromiseFn();
    return res;
  } catch (err) {
    if (err?.name === 'AbortError' || (typeof err?.status === 'number' && err.status >= 400 && err.status < 500 && !err?.isNonJsonResponse)) {
      throw err;
    }
    console.warn('API request failed. Attempting offline JSON fallback:', err);
    try {
      const fallbackResult = await fallbackFn();
      setOfflineMode(true);
      return fallbackResult;
    } catch (fbErr) {
      console.error('Offline fallback also failed:', fbErr);
      throw err;
    }
  }
}

function buildQueryString(params = {}) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, val]) => {
    if (val !== undefined && val !== null && val !== '') {
      query.append(key, val);
    }
  });
  const qs = query.toString();
  return qs ? `?${qs}` : '';
}

async function fetchJson(url, options = {}) {
  try {
    const headers = {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    };

    const token = getAdminToken();
    if (token && !headers['X-Admin-Token']) {
      headers['X-Admin-Token'] = token;
    }

    const response = await fetch(url, {
      ...options,
      headers,
    });

    const text = await response.text();
    if (!response.ok) {
      let errorDetail;
      let isNonJsonResponse = false;
      try {
        const errorData = text ? JSON.parse(text) : {};
        errorDetail = errorData.detail;
      } catch {
        errorDetail = text;
        isNonJsonResponse = true;
      }
      const err = new Error(errorDetail || `Помилка сервера: ${response.status}`);
      err.status = response.status;
      err.isNonJsonResponse = isNonJsonResponse;
      throw err;
    }

    if (!text || !text.trim()) {
      return null;
    }

    return JSON.parse(text);
  } catch (error) {
    if (error?.name !== 'AbortError') {
      console.error(`API Error [${url}]:`, error);
    }
    throw error;
  }
}

async function postFormData(url, formData) {
  const headers = {};
  const token = getAdminToken();
  if (token) {
    headers['X-Admin-Token'] = token;
  }
  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: formData,
  });
  const text = await response.text();
  if (!response.ok) {
    let errorDetail;
    try {
      const errorData = text ? JSON.parse(text) : {};
      errorDetail = errorData.detail;
    } catch {
      errorDetail = text;
    }
    const err = new Error(errorDetail || `Помилка сервера: ${response.status}`);
    err.status = response.status;
    throw err;
  }
  return text ? JSON.parse(text) : null;
}

export const Api = {
  // Connection health check (bypasses offline fallback)
  checkServerHealth: async () => {
    const res = await fetchJson(`${API_BASE}/stats`, { cache: 'no-store' });
    setOfflineMode(false);
    return res;
  },

  // Stats
  getStats: () => tryWithFallback(() => fetchJson(`${API_BASE}/stats`), () => FallbackClient.getStats()),

  // Anime
  getAnimeList: (params = {}) => tryWithFallback(() => fetchJson(`${API_BASE}/anime${buildQueryString(params)}`), () => FallbackClient.getAnimeList(params)),
  getTitlesWithReleasesCount: () => tryWithFallback(() => fetchJson(`${API_BASE}/anime/with-releases/count`), () => FallbackClient.getTitlesWithReleasesCount()),
  getAnimeDetail: (idOrNotionId) => tryWithFallback(() => fetchJson(`${API_BASE}/anime/${idOrNotionId}`), () => FallbackClient.getAnimeDetail(idOrNotionId)),
  getAnimeFilters: () => tryWithFallback(() => fetchJson(`${API_BASE}/anime/filters`), () => FallbackClient.getAnimeFilters()),
  getRandomAnime: () => tryWithFallback(() => fetchJson(`${API_BASE}/anime/random`), () => FallbackClient.getRandomAnime()),
  getLatestAddedAnime: (limit = 8) => tryWithFallback(() => fetchJson(`${API_BASE}/anime/latest-added?limit=${limit}`), () => FallbackClient.getLatestAddedAnime(limit)),

  // Releases
  getReleasesList: (params = {}) => tryWithFallback(() => fetchJson(`${API_BASE}/releases${buildQueryString(params)}`), () => FallbackClient.getReleasesList(params)),
  getReleasesFilters: () => tryWithFallback(() => fetchJson(`${API_BASE}/releases/filters`), () => FallbackClient.getReleasesFilters()),
  getReleaseDetail: (idOrNotionId) => tryWithFallback(() => fetchJson(`${API_BASE}/releases/${idOrNotionId}`), () => FallbackClient.getReleaseDetail(idOrNotionId)),
  getRandomRelease: () => tryWithFallback(() => fetchJson(`${API_BASE}/releases/random`), () => FallbackClient.getRandomRelease()),
  getLatestAddedReleases: (limit = 8) => tryWithFallback(() => fetchJson(`${API_BASE}/releases/latest-added?limit=${limit}`), () => FallbackClient.getLatestAddedReleases(limit)),
  getRecentUpdates: (limit = 30) => tryWithFallback(() => fetchJson(`${API_BASE}/releases/updates?limit=${limit}`), () => FallbackClient.getRecentUpdates(limit)),
  getReleasesTimeline: () => tryWithFallback(() => fetchJson(`${API_BASE}/releases/timeline`), () => FallbackClient.getReleasesTimeline()),

  getOnThisDay: (month, day) => tryWithFallback(() => fetchJson(`${API_BASE}/releases/on-this-day${buildQueryString({ month, day })}`), () => FallbackClient.getOnThisDay(month, day)),
  getMonthEvents: (month) => tryWithFallback(() => fetchJson(`${API_BASE}/releases/on-this-day/month${buildQueryString({ month })}`), () => FallbackClient.getMonthEvents(month)),

  // Teams
  getTeamsList: (params = {}) => tryWithFallback(() => fetchJson(`${API_BASE}/teams${buildQueryString(params)}`), () => FallbackClient.getTeamsList(params)),
  getTeamDetail: (idOrNotionId) => tryWithFallback(() => fetchJson(`${API_BASE}/teams/${idOrNotionId}`), () => FallbackClient.getTeamDetail(idOrNotionId)),

  // People
  getPeopleList: (params = {}) => tryWithFallback(() => fetchJson(`${API_BASE}/people${buildQueryString(params)}`), () => FallbackClient.getPeopleList(params)),
  getPersonDetail: (idOrNotionId) => tryWithFallback(() => fetchJson(`${API_BASE}/people/${idOrNotionId}`), () => FallbackClient.getPersonDetail(idOrNotionId)),
  getPeopleFilters: () => tryWithFallback(() => fetchJson(`${API_BASE}/people/filters`), () => FallbackClient.getPeopleFilters()),
  getPeopleSearchOptions: () => tryWithFallback(() => fetchJson(`${API_BASE}/people/search-options`), () => FallbackClient.getPeopleSearchOptions()),
  getRecentPeople: (limit = 10) => tryWithFallback(() => fetchJson(`${API_BASE}/people/recent?limit=${limit}`), () => FallbackClient.getRecentPeople(limit)),
  getHonorAlley: () => tryWithFallback(() => fetchJson(`${API_BASE}/people/honor-alley`), () => FallbackClient.getHonorAlley()),

  // Global Search
  search: (query, category = 'all', limit = 5) => 
    tryWithFallback(
      () => fetchJson(`${API_BASE}/search?q=${encodeURIComponent(query)}&category=${encodeURIComponent(category)}&limit=${limit}`),
      () => FallbackClient.search(query, category, limit)
    ),

  // Fallback Management
  getFallbackStatus: () => fetchJson(`${API_BASE}/fallback/status`),
  generateFallback: (section = 'all') => fetchJson(`${API_BASE}/fallback/generate`, {
    method: 'POST',
    body: JSON.stringify({ section }),
  }),

  // Admin Operations
  adminLogin: (password) => 
    fetchJson(`${API_BASE}/admin/login`, {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),

  adminVerify: () => 
    fetchJson(`${API_BASE}/admin/verify`),

  adminParseHikka: (url) => 
    fetchJson(`${API_BASE}/admin/parse-hikka?url=${encodeURIComponent(url)}`),

  adminCreateAnime: (data) => 
    fetchJson(`${API_BASE}/admin/anime`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  adminUpdateAnime: (id, data) => 
    fetchJson(`${API_BASE}/admin/anime/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  adminCreateRelease: (data) => 
    fetchJson(`${API_BASE}/admin/releases`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  adminUpdateRelease: (id, data) => 
    fetchJson(`${API_BASE}/admin/releases/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  adminIncrementReleaseEpisode: (id, field = null) =>
    fetchJson(`${API_BASE}/admin/releases/${id}/increment-episode`, {
      method: 'POST',
      body: JSON.stringify(field ? { field } : {}),
    }),

  adminCreateTeam: (data) => 
    fetchJson(`${API_BASE}/admin/teams`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  adminUpdateTeam: (id, data) => 
    fetchJson(`${API_BASE}/admin/teams/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  adminCreatePerson: (data) => 
    fetchJson(`${API_BASE}/admin/people`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  adminUpdatePerson: (id, data) => 
    fetchJson(`${API_BASE}/admin/people/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  adminUploadImage: (formData) => postFormData(`${API_BASE}/admin/upload-image`, formData),

  // Hikka Sync & Seasonal Parser
  adminGetActiveTitles: () =>
    fetchJson(`${API_BASE}/admin/anime/active-titles`),

  adminSyncSingleAnime: (id) =>
    fetchJson(`${API_BASE}/admin/anime/${id}/sync-hikka`, {
      method: 'POST',
    }),

  adminGetHikkaSeason: (params = {}) => fetchJson(`${API_BASE}/admin/hikka/season${buildQueryString(params)}`),

  adminBatchImportHikka: (items) =>
    fetchJson(`${API_BASE}/admin/hikka/batch-import`, {
      method: 'POST',
      body: JSON.stringify({ items }),
    }),

  adminQuickParseHikka: (data) =>
    fetchJson(`${API_BASE}/admin/hikka/quick-parse`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Releases Table (Notion view)
  adminGetReleasesTable: (payload = {}) =>
    fetchJson(`${API_BASE}/admin/releases/table`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminGetReleasesTableMeta: () =>
    fetchJson(`${API_BASE}/admin/releases/table/meta`),

  // Issues & Problem Tracking
  adminGetIssuesSummary: (options = {}) =>
    fetchJson(`${API_BASE}/admin/issues/summary`, options),

  adminGetReleasesIssues: (params = {}, options = {}) => fetchJson(`${API_BASE}/admin/issues/releases${buildQueryString(params)}`, options),
  adminGetTitlesIssues: (params = {}, options = {}) => fetchJson(`${API_BASE}/admin/issues/titles${buildQueryString(params)}`, options),
  adminGetTeamsIssues: (params = {}, options = {}) => fetchJson(`${API_BASE}/admin/issues/teams${buildQueryString(params)}`, options),
  adminGetLinkedReleasesIssues: (params = {}, options = {}) => fetchJson(`${API_BASE}/admin/issues/linked-releases${buildQueryString(params)}`, options),
  adminChangeTeamStatus: (teamId, data) => fetchJson(`${API_BASE}/admin/issues/teams/${teamId}/status`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  }),
  adminDropTeamUnfinishedReleases: (teamId) => fetchJson(`${API_BASE}/admin/issues/teams/${teamId}/drop-releases`, {
    method: 'POST',
  }),

  // Posters
  getPostersList: (params = {}) => tryWithFallback(() => fetchJson(`${API_BASE}/posters${buildQueryString(params)}`), () => FallbackClient.getPostersList(params)),
  getPostersTitles: (params = {}) => tryWithFallback(() => fetchJson(`${API_BASE}/posters/titles${buildQueryString(params)}`), () => FallbackClient.getPostersTitles(params)),
  getPosterCategories: () => tryWithFallback(() => fetchJson(`${API_BASE}/posters/categories`), () => FallbackClient.getPosterCategories()),
  getPosterFolders: () => fetchJson(`${API_BASE}/posters/folders`),
  getPosterAuthors: () => tryWithFallback(() => fetchJson(`${API_BASE}/posters/authors`), () => FallbackClient.getPosterAuthors()),
  getPosterTeams: () => tryWithFallback(() => fetchJson(`${API_BASE}/posters/teams`), () => FallbackClient.getPosterTeams()),
  getAnimePosters: (animeId) => tryWithFallback(() => fetchJson(`${API_BASE}/anime/${animeId}/posters`), () => FallbackClient.getAnimePosters(animeId)),
  getReleasePosters: (releaseId) => tryWithFallback(() => fetchJson(`${API_BASE}/releases/${releaseId}/posters`), () => FallbackClient.getReleasePosters(releaseId)),

  updatePoster: (posterId, data) => 
    fetchJson(`${API_BASE}/posters/${posterId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  attachPoster: (posterId, animeId, setMain = false, releaseId = null) => 
    fetchJson(`${API_BASE}/posters/${posterId}/attach`, {
      method: 'POST',
      body: JSON.stringify({ anime_id: animeId, set_main: setMain, release_id: releaseId }),
    }),

  detachPoster: (posterId) => 
    fetchJson(`${API_BASE}/posters/${posterId}/detach`, {
      method: 'POST',
    }),

  setMainPoster: (posterId, animeId) => 
    fetchJson(`${API_BASE}/posters/${posterId}/set-main?anime_id=${animeId}`, {
      method: 'POST',
    }),

  attachPosterToRelease: (posterId, releaseId, setReleaseMain = false) => 
    fetchJson(`${API_BASE}/posters/${posterId}/attach-release`, {
      method: 'POST',
      body: JSON.stringify({ release_id: releaseId, set_release_main: setReleaseMain }),
    }),

  detachPosterFromRelease: (posterId) => 
    fetchJson(`${API_BASE}/posters/${posterId}/detach-release`, {
      method: 'POST',
    }),

  setReleaseMainPoster: (posterId, animeId) => 
    fetchJson(`${API_BASE}/posters/${posterId}/set-release-main?anime_id=${animeId}`, {
      method: 'POST',
    }),

  uploadPoster: (formData) => postFormData(`${API_BASE}/posters/upload`, formData),

  syncPosters: (cleanOrphaned = false) =>
    fetchJson(`${API_BASE}/posters/sync?clean_orphaned=${cleanOrphaned ? 'true' : 'false'}`, {
      method: 'POST',
    }),

  deletePoster: (posterId, { deleteFile = false } = {}) =>
    fetchJson(`${API_BASE}/posters/${posterId}?delete_file=${deleteFile ? 'true' : 'false'}`, {
      method: 'DELETE',
    }),

  // Franchises
  getFranchises: (params = {}) => tryWithFallback(
    () => fetchJson(`${API_BASE}/franchises${buildQueryString(params)}`),
    () => FallbackClient.getFranchises(params),
  ),
  getFranchiseDetail: (franchiseId) => tryWithFallback(
    () => fetchJson(`${API_BASE}/franchises/${franchiseId}`),
    () => FallbackClient.getFranchiseDetail(franchiseId),
  ),

  // Admin Relations & Franchises
  adminAddRelation: (animeId, data) =>
    fetchJson(`${API_BASE}/admin/anime/${animeId}/relations`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  adminRemoveRelation: (animeId, relatedTitleId) =>
    fetchJson(`${API_BASE}/admin/anime/${animeId}/relations/${relatedTitleId}`, {
      method: 'DELETE',
    }),

  adminSetFranchise: (animeId, franchiseId) =>
    fetchJson(`${API_BASE}/admin/anime/${animeId}/franchise`, {
      method: 'PUT',
      body: JSON.stringify({ franchise_id: franchiseId }),
    }),

  adminCreateFranchise: (data) =>
    fetchJson(`${API_BASE}/admin/franchises`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  adminUpdateFranchise: (franchiseId, data) =>
    fetchJson(`${API_BASE}/admin/franchises/${franchiseId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  adminDeleteFranchise: (franchiseId) =>
    fetchJson(`${API_BASE}/admin/franchises/${franchiseId}`, {
      method: 'DELETE',
    }),

  adminMergeFranchises: (sourceFranchiseId, targetFranchiseId) =>
    fetchJson(`${API_BASE}/admin/franchises/${sourceFranchiseId}/merge`, {
      method: 'POST',
      body: JSON.stringify({ target_franchise_id: targetFranchiseId }),
    }),

  adminSyncAnimeRelationsToFranchise: (animeId, franchiseId = null) =>
    fetchJson(`${API_BASE}/admin/anime/${animeId}/franchise/sync-relations`, {
      method: 'POST',
      body: JSON.stringify({ franchise_id: franchiseId }),
    }),

  adminAddTitlesToFranchise: (franchiseId, titleIds) =>
    fetchJson(`${API_BASE}/admin/franchises/${franchiseId}/add-titles`, {
      method: 'POST',
      body: JSON.stringify({ title_ids: titleIds }),
    }),

  adminGetHikkaRelations: (animeId, slug = null) =>
    fetchJson(`${API_BASE}/admin/anime/${animeId}/hikka-relations${slug ? `?slug=${encodeURIComponent(slug)}` : ''}`),

  adminApplyHikkaRelations: (animeId, data) =>
    fetchJson(`${API_BASE}/admin/anime/${animeId}/apply-hikka-relations`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  adminLinkReleaseToAnime: (animeId, releaseId) =>
    fetchJson(`${API_BASE}/admin/anime/${animeId}/releases/${releaseId}`, {
      method: 'POST',
    }),

  adminUnlinkReleaseFromAnime: (animeId, releaseId) =>
    fetchJson(`${API_BASE}/admin/anime/${animeId}/releases/${releaseId}`, {
      method: 'DELETE',
    }),

  // Sites Aggregator
  adminGetAggregatorItems: (params = {}) => fetchJson(`${API_BASE}/admin/aggregator/items${buildQueryString(params)}`),

  adminStartAggregatorScrape: (data) =>
    fetchJson(`${API_BASE}/admin/aggregator/scrape/start`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  adminGetAggregatorScrapeStatus: () =>
    fetchJson(`${API_BASE}/admin/aggregator/scrape/status`),

  adminStopAggregatorScrape: () =>
    fetchJson(`${API_BASE}/admin/aggregator/scrape/stop`, {
      method: 'POST',
    }),

  adminImportLegacyAggregator: () =>
    fetchJson(`${API_BASE}/admin/aggregator/import-legacy`, {
      method: 'POST',
    }),

  adminMatchAllAggregator: () =>
    fetchJson(`${API_BASE}/admin/aggregator/match-all`, {
      method: 'POST',
    }),

  adminUpdateAggregatorItemStatus: (itemId, status) =>
    fetchJson(`${API_BASE}/admin/aggregator/items/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  adminLinkAggregatorToAnime: (itemId, animeId, updateAnimeField = true) =>
    fetchJson(`${API_BASE}/admin/aggregator/items/${itemId}/link-anime`, {
      method: 'POST',
      body: JSON.stringify({ anime_id: animeId, update_anime_field: updateAnimeField }),
    }),

  adminLinkAggregatorToRelease: (itemId, releaseId) =>
    fetchJson(`${API_BASE}/admin/aggregator/items/${itemId}/link-release`, {
      method: 'POST',
      body: JSON.stringify({ release_id: releaseId }),
    }),

  adminGetAggregatorCandidates: (itemId) =>
    fetchJson(`${API_BASE}/admin/aggregator/items/${itemId}/candidates`),

  // System Health & Cache
  adminGetHealth: () => fetchJson(`${API_BASE}/admin/health`),

  adminInvalidateCache: (prefix = null) =>
    fetchJson(`${API_BASE}/admin/cache/invalidate${prefix ? `?prefix=${encodeURIComponent(prefix)}` : ''}`, {
      method: 'POST',
    }),
};
