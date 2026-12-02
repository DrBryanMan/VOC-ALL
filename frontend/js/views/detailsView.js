/**
 * Details View Module Hub
 * Re-exports individual view modules for backward compatibility.
 */

export { renderAnimeDetailView } from './animeDetailView.js';
export { renderReleaseDetailView } from './releaseDetailView.js';
export { renderTeamDetailView, invalidateTeamDetailCache } from './teamDetailView.js';
export { renderPersonDetailView, invalidatePersonDetailCache } from './personDetailView.js';
export * from './detailsUtils.js';
