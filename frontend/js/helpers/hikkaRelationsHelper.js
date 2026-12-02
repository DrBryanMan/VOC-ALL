/**
 * Hikka Relations Discovery & Auto-linking Helper
 * Reusable utility for discovering franchise relations on Hikka and linking local catalog titles.
 */

import { Api } from '../api.js';

/**
 * Discovers and automatically links related titles from Hikka for a given anime.
 *
 * @param {number} animeId - The ID of the anime title in local database
 * @param {object} [options]
 * @param {string} [options.relationType='related'] - Default relation type between titles
 * @param {boolean} [options.autoAttachFranchise=true] - Attach to existing franchise if one of the matched titles has it
 * @returns {Promise<{
 *   success: boolean,
 *   totalHikkaItems: number,
 *   totalInDb: number,
 *   linkedCount: number,
 *   franchise: object|null,
 *   relations: Array,
 *   matchedItems: Array,
 *   error?: string
 * }>}
 */
export async function autoLinkHikkaRelations(animeId, options = {}) {
  const { relationType = 'related', autoAttachFranchise = true, slug = null } = options;

  try {
    const data = await Api.adminGetHikkaRelations(animeId, slug);
    const items = data?.items || [];
    const inDbItems = items.filter(it => it.is_in_db && !it.is_current);
    const actionableDbItems = inDbItems.filter(it => !it.is_already_related || it.needs_type_update);
    const unparsedItems = items.filter(it => !it.is_in_db && !it.is_current);

    let linkedCount = 0;
    let franchiseIdToUse = data?.current_franchise?.id || null;

    if (autoAttachFranchise && !franchiseIdToUse) {
      // Find if any matched DB item already belongs to a franchise
      const matchedWithFranchise = inDbItems.find(it => it.franchise_id);
      if (matchedWithFranchise) {
        franchiseIdToUse = matchedWithFranchise.franchise_id;
      }
    }

    if (actionableDbItems.length > 0) {
      const idsToLink = actionableDbItems.map(it => it.db_id);
      const relationsMap = {};
      actionableDbItems.forEach(it => {
        if (it.relation_type) {
          relationsMap[it.db_id] = it.relation_type;
        }
      });
      await Api.adminApplyHikkaRelations(animeId, {
        matched_title_ids: idsToLink,
        relation_type: relationType,
        relations_map: relationsMap,
        franchise_id: franchiseIdToUse,
      });
      linkedCount = idsToLink.length;
    } else if (franchiseIdToUse && (!data?.current_franchise || data.current_franchise.id !== franchiseIdToUse)) {
      // Attach to franchise if needed
      await Api.adminSetFranchise(animeId, franchiseIdToUse);
    }

    // Retrieve fresh anime details with updated relations and franchise
    const freshAnime = await Api.getAnimeDetail(animeId);

    return {
      success: true,
      totalHikkaItems: data?.total_hikka_items || items.length,
      totalInDb: inDbItems.length,
      linkedCount,
      franchise: freshAnime?.franchise || null,
      relations: freshAnime?.relations || [],
      matchedItems: inDbItems,
      unparsedItems,
      allHikkaItems: items,
    };
  } catch (err) {
    console.error('autoLinkHikkaRelations error:', err);
    try {
      const fallbackAnime = await Api.getAnimeDetail(animeId);
      return {
        success: false,
        totalHikkaItems: 0,
        totalInDb: 0,
        linkedCount: 0,
        franchise: fallbackAnime?.franchise || null,
        relations: fallbackAnime?.relations || [],
        matchedItems: [],
        unparsedItems: [],
        allHikkaItems: [],
        error: err.message,
      };
    } catch {
      return {
        success: false,
        totalHikkaItems: 0,
        totalInDb: 0,
        linkedCount: 0,
        franchise: null,
        relations: [],
        matchedItems: [],
        unparsedItems: [],
        allHikkaItems: [],
        error: err.message,
      };
    }
  }
}
