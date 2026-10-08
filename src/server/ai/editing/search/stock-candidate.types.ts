import { RawStockItem } from '../../../providers/stock/IStockMediaProvider';

/**
 * Stock Candidate Types (Phase 2B)
 */

export interface RankedStockCandidate {
  item: RawStockItem;
  score: number; // 0.0 - 1.0 composite rank score
  rank: number; // 1, 2, 3...
  matchReasons: string[];
  aspectRatioMatch: boolean;
  durationFitScore: number;
  semanticScore: number;
}

export interface CandidateSearchResult {
  suggestionId: string;
  isBrandAsset: boolean;
  brandAssetNotice?: string;
  queryUsed?: string;
  candidates: RankedStockCandidate[];
}
