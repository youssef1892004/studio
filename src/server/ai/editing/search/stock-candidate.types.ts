import { RawStockItem } from '../../../providers/stock/IStockMediaProvider';
import { VisualTreatmentType } from '../editing-intelligence.types';

/**
 * Stock Candidate Types (Phase 2B)
 */

export interface RankingWeights {
  semanticMatch: number;   // default: 0.40
  treatmentMatch: number;  // default: 0.20
  orientationFit: number;  // default: 0.15
  durationFit: number;     // default: 0.10
  quality: number;         // default: 0.10
  novelty: number;         // default: 0.05
}

export interface AssetRankingOptions {
  weights?: Partial<RankingWeights>;
  targetDuration?: number;
  targetAspectRatio?: '9:16' | '16:9' | '1:1';
  visualTreatment?: VisualTreatmentType;
  previouslyUsedAssetIds?: string[];
  rejectedAssetIds?: string[];
  intent?: string;
  coreSubject?: string;
  framingHints?: string[];
  optionalAesthetics?: string[];
  searchQueries?: string[];
}

export interface CandidateScoreBreakdown {
  coreSubjectMatch: number; // 0.0 - 1.0
  framingBonus: number;     // 0.0 - 1.0
  aestheticBonus: number;   // 0.0 - 1.0
  rejected: boolean;
}

export interface RankedStockCandidate {
  item: RawStockItem;
  score: number; // 0 - 100 integer score (e.g., 94)
  compositeRatio: number; // 0.0 - 1.0 float score
  rank: number; // 1, 2, 3...
  matchReasons: string[];
  aspectRatioMatch: boolean;
  durationFitScore: number;
  semanticScore: number;
  treatmentScore: number;
  qualityScore: number;
  noveltyScore: number;
  scoreBreakdown?: CandidateScoreBreakdown;
}

export interface CandidateSearchResult {
  suggestionId: string;
  isBrandAsset: boolean;
  brandAssetNotice?: string;
  queryUsed?: string;
  candidates: RankedStockCandidate[];
}
