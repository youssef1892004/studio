import { IStockMediaProvider } from '../../../providers/stock/IStockMediaProvider';
import { PixabayProvider } from '../../../providers/stock/PixabayProvider';
import { EditSuggestion } from '../editing-intelligence.types';
import { AssetRankingEngine } from './AssetRankingEngine';
import { CandidateSearchResult, RankedStockCandidate } from './stock-candidate.types';

/**
 * Asset Search Engine (Phase 2A & 2B Orchestration)
 * 
 * Flow:
 * EditSuggestion -> AssetSearchEngine -> StockMediaProvider -> PixabayProvider -> Raw Results -> AssetRankingEngine -> Ranked Candidates
 * 
 * Rules:
 * - The AI never calls Pixabay directly.
 * - Brand/sponsor assets are strictly skipped from stock searches.
 */
export class AssetSearchEngine {
  private provider: IStockMediaProvider;

  constructor(provider?: IStockMediaProvider) {
    this.provider = provider || new PixabayProvider();
  }

  public async findCandidatesForSuggestion(
    suggestion: EditSuggestion,
    targetAspectRatio: '9:16' | '16:9' | '1:1' = '16:9',
    maxCandidates: number = 4
  ): Promise<CandidateSearchResult> {
    // 1. Strict Brand / Sponsor Asset Gate
    if (suggestion.assetSource === 'brand_asset' || suggestion.assetSource === 'existing_project_asset') {
      return {
        suggestionId: suggestion.id,
        isBrandAsset: true,
        brandAssetNotice: 'Brand / sponsor visual identity detected. Official brand assets must be used instead of stock video.',
        candidates: [],
      };
    }

    // 2. Only visual suggestions require stock media candidates
    if (suggestion.type !== 'visual_broll' && suggestion.type !== 'text_emphasis') {
      return {
        suggestionId: suggestion.id,
        isBrandAsset: false,
        candidates: [],
      };
    }

    const queries = suggestion.search?.queries || [];
    if (queries.length === 0) {
      return {
        suggestionId: suggestion.id,
        isBrandAsset: false,
        candidates: [],
      };
    }

    const primaryQuery = queries[0];
    const orientation = targetAspectRatio === '9:16' ? 'vertical' : 'horizontal';
    const isImageOnly = suggestion.search.mediaType === 'image';

    // 3. Query Stock Provider
    let rawItems = isImageOnly
      ? await this.provider.searchImages({
          query: primaryQuery,
          orientation,
          perPage: 8,
        })
      : await this.provider.searchVideos({
          query: primaryQuery,
          orientation,
          perPage: 8,
        });

    // Fallback query if primary query returned sparse results
    if (rawItems.length < 2 && queries.length > 1) {
      const secondaryQuery = queries[1];
      const secondaryItems = isImageOnly
        ? await this.provider.searchImages({
            query: secondaryQuery,
            orientation,
            perPage: 6,
          })
        : await this.provider.searchVideos({
            query: secondaryQuery,
            orientation,
            perPage: 6,
          });

      // Merge avoiding duplicate IDs
      const existingIds = new Set(rawItems.map(i => i.id));
      secondaryItems.forEach(item => {
        if (!existingIds.has(item.id)) {
          rawItems.push(item);
          existingIds.add(item.id);
        }
      });
    }

    // 4. Rank Candidates through AssetRankingEngine
    const rankedCandidates: RankedStockCandidate[] = AssetRankingEngine.rankCandidates(
      rawItems,
      suggestion,
      targetAspectRatio
    );

    return {
      suggestionId: suggestion.id,
      isBrandAsset: false,
      queryUsed: primaryQuery,
      candidates: rankedCandidates.slice(0, maxCandidates),
    };
  }
}
