import { IStockMediaProvider, RawStockItem, StockSearchQuery } from '../../../providers/stock/IStockMediaProvider';
import { PixabayProvider } from '../../../providers/stock/PixabayProvider';
import { EditSuggestion, VisualTreatmentType } from '../editing-intelligence.types';
import { AssetRankingEngine } from './AssetRankingEngine';
import { CandidateSearchResult, RankedStockCandidate, AssetRankingOptions } from './stock-candidate.types';

/**
 * Asset Search Engine (Phase 2A & 2B Orchestration)
 * 
 * Flow:
 * EditSuggestion -> AssetSearchEngine -> StockMediaProvider -> PixabayProvider -> Raw Results -> AssetRankingEngine -> Ranked Candidates
 * 
 * Rules:
 * - The AI never calls Pixabay directly.
 * - Brand/sponsor assets are strictly skipped from stock searches.
 * - Queries are normalized and deduplicated before calling the provider.
 * - Raw items are deduplicated by provider asset ID and URLs.
 */
export class AssetSearchEngine {
  private provider: IStockMediaProvider;

  constructor(provider?: IStockMediaProvider) {
    this.provider = provider || new PixabayProvider();
  }

  /**
   * Search and rank candidates for a specific EditSuggestion
   */
  public async findCandidatesForSuggestion(
    suggestion: EditSuggestion,
    targetAspectRatio: '9:16' | '16:9' | '1:1' = '16:9',
    maxCandidates: number = 4,
    previouslyUsedAssetIds: string[] = []
  ): Promise<CandidateSearchResult> {
    // 1. Strict Brand / Sponsor Asset Gate
    if (
      suggestion.assetSource === 'brand_asset' || 
      suggestion.assetSource === 'existing_project_asset' ||
      suggestion.visualTreatment === 'brand_logo'
    ) {
      return {
        suggestionId: suggestion.id,
        isBrandAsset: true,
        brandAssetNotice: 'Brand / sponsor visual identity detected. Official brand assets must be used instead of stock media.',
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

    const orientation = targetAspectRatio === '9:16' ? 'vertical' : (targetAspectRatio === '16:9' ? 'horizontal' : 'all');
    const mediaType = (suggestion.search?.mediaType === 'image' ? 'image' : 'video') as 'video' | 'image';

    const stockQuery: StockSearchQuery = {
      queries,
      mediaType,
      orientation,
      limit: Math.max(maxCandidates * 2, 8),
    };

    return this.searchWithQuery(
      suggestion.id,
      stockQuery,
      {
        intent: suggestion.intent,
        visualTreatment: suggestion.visualTreatment,
        targetDuration: suggestion.suggestedDuration || 4.5,
        targetAspectRatio,
        previouslyUsedAssetIds,
      },
      maxCandidates
    );
  }

  /**
   * Provider-agnostic direct search using StockSearchQuery and ranking options
   */
  public async searchWithQuery(
    suggestionId: string,
    query: StockSearchQuery,
    options: AssetRankingOptions,
    maxCandidates: number = 4
  ): Promise<CandidateSearchResult> {
    // Check brand gate
    if (options.visualTreatment === 'brand_logo') {
      return {
        suggestionId,
        isBrandAsset: true,
        brandAssetNotice: 'Brand / sponsor asset selected. Stock media search skipped.',
        candidates: [],
      };
    }

    // Normalize and deduplicate queries
    const normalizedQueries = this.normalizeAndDeduplicateQueries(query.queries);
    if (normalizedQueries.length === 0) {
      return {
        suggestionId,
        isBrandAsset: false,
        candidates: [],
      };
    }

    const orientation = query.orientation || (options.targetAspectRatio === '9:16' ? 'vertical' : 'horizontal');
    const isImageOnly = query.mediaType === 'image';
    const limit = query.limit || 8;

    const rawItems: RawStockItem[] = [];
    const seenAssetIds = new Set<string>();
    const seenUrls = new Set<string>();

    // Execute queries sequentially (primary first, secondary fallback if needed)
    for (let i = 0; i < normalizedQueries.length; i++) {
      const q = normalizedQueries[i];
      const perPage = i === 0 ? limit : Math.min(4, limit);

      const items = isImageOnly
        ? await this.provider.searchImages({ query: q, orientation, perPage })
        : await this.provider.searchVideos({ query: q, orientation, perPage });

      for (const item of items) {
        if (!seenAssetIds.has(item.id) && (!item.downloadUrl || !seenUrls.has(item.downloadUrl))) {
          seenAssetIds.add(item.id);
          if (item.downloadUrl) seenUrls.add(item.downloadUrl);
          rawItems.push(item);
        }
      }

      // If we have enough unique items, avoid making further API requests
      if (rawItems.length >= limit) break;
    }

    // Rank candidates using deterministic AssetRankingEngine
    const rankedCandidates: RankedStockCandidate[] = AssetRankingEngine.rankCandidates(
      rawItems,
      {
        ...options,
        searchQueries: normalizedQueries,
      },
      options.targetAspectRatio || '16:9'
    );

    return {
      suggestionId,
      isBrandAsset: false,
      queryUsed: normalizedQueries[0],
      candidates: rankedCandidates.slice(0, maxCandidates),
    };
  }

  /**
   * Normalizes and deduplicates queries:
   * - Trims whitespace
   * - Collapses spaces
   * - Lowercases for deduplication comparison
   * - Limits to 100 chars (provider constraint)
   */
  private normalizeAndDeduplicateQueries(queries: string[]): string[] {
    const seen = new Set<string>();
    const result: string[] = [];

    for (const raw of queries || []) {
      if (!raw) continue;
      const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 100);
      const lower = cleaned.toLowerCase();
      if (cleaned.length > 1 && !seen.has(lower)) {
        seen.add(lower);
        result.push(cleaned);
      }
    }

    return result;
  }
}
