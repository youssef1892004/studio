import { RawStockItem } from '../../../providers/stock/IStockMediaProvider';
import { EditSuggestion, VisualTreatmentType } from '../editing-intelligence.types';
import { 
  CandidateScoreBreakdown,
  RankedStockCandidate, 
  RankingWeights, 
  AssetRankingOptions 
} from './stock-candidate.types';

export const DEFAULT_RANKING_WEIGHTS: RankingWeights = {
  semanticMatch: 0.40,
  treatmentMatch: 0.20,
  orientationFit: 0.15,
  durationFit: 0.10,
  quality: 0.10,
  novelty: 0.05,
};

/**
 * Asset Ranking Engine (Phase 2B)
 * Evaluates and scores raw stock media candidates across deterministic multi-factor dimensions:
 * - Semantic Match (0.40)
 * - Treatment Match (0.20)
 * - Orientation Fit (0.15)
 * - Duration Fit (0.10)
 * - Quality (0.10)
 * - Novelty / Diversity (0.05)
 * 
 * Weights are configurable. LLMs are strictly NOT used for deterministic ranking.
 */
export class AssetRankingEngine {
  public static rankCandidates(
    items: RawStockItem[],
    suggestionOrOptions: EditSuggestion | AssetRankingOptions,
    targetAspectRatio: '9:16' | '16:9' | '1:1' = '16:9'
  ): RankedStockCandidate[] {
    if (!items || items.length === 0) return [];

    // Extract options
    let options: AssetRankingOptions;
    if ('type' in suggestionOrOptions && 'intent' in suggestionOrOptions) {
      // It's an EditSuggestion
      const sug = suggestionOrOptions as EditSuggestion;
      options = {
        intent: sug.intent,
        searchQueries: sug.search?.queries || [],
        targetDuration: sug.suggestedDuration || sug.duration || (sug.suggestedTimeRange ? sug.suggestedTimeRange.end - sug.suggestedTimeRange.start : 4.5),
        targetAspectRatio,
        visualTreatment: sug.visualTreatment,
        previouslyUsedAssetIds: [],
      };
    } else {
      options = {
        targetAspectRatio,
        ...suggestionOrOptions,
      };
    }

    const weights: RankingWeights = {
      ...DEFAULT_RANKING_WEIGHTS,
      ...(options.weights || {}),
    };

    // Build rejected ID lookup (supports raw item.id, providerAssetId, or provider:providerAssetId)
    const rejectedIds = new Set<string>(
      (options.rejectedAssetIds || []).map((id) => String(id).trim()).filter(Boolean)
    );

    // Deduplicate items by ID and URL and exclude explicitly rejected candidates before scoring
    const uniqueItems: RawStockItem[] = [];
    const seenIds = new Set<string>();
    const seenUrls = new Set<string>();

    for (const item of items) {
      if (
        rejectedIds.has(item.id) ||
        (item.providerAssetId && rejectedIds.has(String(item.providerAssetId))) ||
        (item.provider && item.providerAssetId && rejectedIds.has(`${item.provider}:${item.providerAssetId}`))
      ) {
        continue;
      }
      if (seenIds.has(item.id) || (item.downloadUrl && seenUrls.has(item.downloadUrl))) {
        continue;
      }
      seenIds.add(item.id);
      if (item.downloadUrl) seenUrls.add(item.downloadUrl);
      uniqueItems.push(item);
    }

    const scored = uniqueItems.map(item => {
      const matchReasons: string[] = [];

      // 1. Semantic Match Score (0.40) + explainable coreSubject / framing / aesthetic breakdown
      const { score: semanticScore, breakdown: scoreBreakdown } = this.calculateSemanticScore(
        item,
        options,
        matchReasons
      );

      // 2. Visual Treatment Fit Score (0.20)
      const treatmentScore = this.calculateTreatmentScore(item, options.visualTreatment, matchReasons);

      // 3. Aspect Ratio & Orientation Fit Score (0.15)
      const { score: aspectScore, isMatch: aspectRatioMatch } = this.calculateAspectScore(
        item, 
        options.targetAspectRatio || targetAspectRatio, 
        matchReasons
      );

      // 4. Duration Fit Score (0.10)
      const durationFitScore = this.calculateDurationScore(
        item, 
        options.targetDuration || 4.5, 
        matchReasons
      );

      // 5. Resolution & Visual Quality Score (0.10)
      const qualityScore = this.calculateQualityScore(item, matchReasons);

      // 6. Novelty & Diversity Score (0.05)
      const noveltyScore = this.calculateNoveltyScore(
        item, 
        options.previouslyUsedAssetIds || [], 
        matchReasons
      );

      // Composite Weighted Score (0.0 - 1.0)
      let compositeRatio = (
        weights.semanticMatch * semanticScore +
        weights.treatmentMatch * treatmentScore +
        weights.orientationFit * aspectScore +
        weights.durationFit * durationFitScore +
        weights.quality * qualityScore +
        weights.novelty * noveltyScore
      );

      // Zero semantic overlap must never masquerade as a strong candidate
      if (semanticScore === 0) {
        compositeRatio = Math.min(compositeRatio * 0.55, 0.35);
      }

      // Final integer presentation score (0 - 100)
      const displayScore = Math.min(100, Math.max(10, Math.round(compositeRatio * 100)));

      return {
        item,
        score: displayScore,
        compositeRatio: Number(compositeRatio.toFixed(3)),
        rank: 1, // Assigned after sorting
        matchReasons,
        aspectRatioMatch,
        durationFitScore,
        semanticScore,
        treatmentScore,
        qualityScore,
        noveltyScore,
        scoreBreakdown,
      };
    });

    // Sort descending by score
    scored.sort((a, b) => b.score - a.score);

    // Assign final 1-based ranks
    return scored.map((candidate, idx) => ({
      ...candidate,
      rank: idx + 1,
    }));
  }

  /**
   * 1. Semantic Match Score (0.0 - 1.0)
   * Prioritizes coreSubject token overlap (>= 0.70 weight), demotes single incidental hits
   * when coreSubject has 2+ distinct tokens, and records explainable framing/aesthetic bonuses.
   */
  private static calculateSemanticScore(
    item: RawStockItem,
    options: AssetRankingOptions,
    reasons: string[]
  ): { score: number; breakdown: CandidateScoreBreakdown } {
    const GENERIC_STOCK_STOPWORDS = new Set([
      'video', 'clip', 'footage', 'background', 'motion', 'modern', 'abstract',
      'digital', 'technology', 'computer', 'media', 'design', 'concept',
      'visual', 'image', 'photo', 'animation', 'effect', 'style', 'dark', 'light',
      'with', 'from', 'into', 'over', 'near', 'that', 'this', 'showing', 'scene',
    ]);

    const tokenize = (raw: string, keepShort = false): string[] =>
      raw
        .toLowerCase()
        .split(/[\s,/_-]+/)
        .map((w) => w.replace(/[^\w\u0600-\u06FF]/g, ''))
        .filter((w) => (keepShort ? w.length >= 2 : w.length > 2) && !GENERIC_STOCK_STOPWORDS.has(w));

    const itemWords = new Set<string>();
    (item.tags || []).forEach((t) => tokenize(t).forEach((w) => itemWords.add(w)));
    tokenize(item.title || '').forEach((w) => itemWords.add(w));
    const itemWordList = Array.from(itemWords);

    const tokenMatchesItem = (token: string): boolean =>
      itemWords.has(token) ||
      itemWordList.some(
        (w) => w.length >= 4 && token.length >= 4 && (w.startsWith(token) || token.startsWith(w))
      );

    const framingTokens = Array.from(
      new Set((options.framingHints || []).flatMap((hint) => tokenize(hint)))
    );
    const framingHits = framingTokens.filter(tokenMatchesItem).length;
    const framingBonus =
      framingTokens.length > 0 ? Number((framingHits / framingTokens.length).toFixed(3)) : 0;

    const aestheticTokens = Array.from(
      new Set((options.optionalAesthetics || []).flatMap((hint) => tokenize(hint)))
    );
    const aestheticHits = aestheticTokens.filter(tokenMatchesItem).length;
    const aestheticBonus =
      aestheticTokens.length > 0 ? Number((aestheticHits / aestheticTokens.length).toFixed(3)) : 0;

    // Core-subject-first scoring when decomposed coreSubject is supplied
    const coreTokens = Array.from(new Set(tokenize(options.coreSubject || '')));
    if (coreTokens.length > 0) {
      const matchedCoreTokens = coreTokens.filter(tokenMatchesItem);
      const matchedCount = matchedCoreTokens.length;
      const rawCoreRatio = matchedCount / coreTokens.length;

      let coreSubjectMatch = 0;
      if (matchedCount === 0) {
        coreSubjectMatch = 0;
      } else if (coreTokens.length >= 2 && matchedCount === 1) {
        // Demote single incidental keyword hit when core subject has 2+ distinct tokens
        coreSubjectMatch = Math.min(0.38, rawCoreRatio * 0.72);
        reasons.push(
          `Partial core subject match (1/${coreTokens.length}: "${matchedCoreTokens[0]}") for "${options.coreSubject}"`
        );
      } else if (rawCoreRatio >= 0.70) {
        coreSubjectMatch = Number(Math.min(1.0, 0.86 + (rawCoreRatio - 0.70) * 0.46).toFixed(3));
        reasons.push(
          `Strong core subject match (${matchedCount}/${coreTokens.length}) for "${options.coreSubject}"`
        );
      } else {
        coreSubjectMatch = Number((0.45 + rawCoreRatio * 0.45).toFixed(3));
        reasons.push(
          `Moderate core subject match (${matchedCount}/${coreTokens.length}) for "${options.coreSubject}"`
        );
      }

      if (framingBonus > 0) {
        reasons.push(`Matches framing cues (${framingHits}/${framingTokens.length})`);
      }
      if (aestheticBonus > 0) {
        reasons.push(`Aligns with optional aesthetic cues (${aestheticHits}/${aestheticTokens.length})`);
      }

      if (coreSubjectMatch === 0) {
        return {
          score: 0,
          breakdown: {
            coreSubjectMatch: 0,
            framingBonus,
            aestheticBonus,
            rejected: false,
          },
        };
      }

      const queryTokens = Array.from(
        new Set((options.searchQueries || []).flatMap((q) => tokenize(q)))
      );
      const queryMatchRatio =
        queryTokens.length > 0
          ? queryTokens.filter(tokenMatchesItem).length / queryTokens.length
          : coreSubjectMatch;

      // Core subject carries 0.76 weight (>= 0.70 requirement); framing/aesthetics are soft bonuses
      const weightedScore = Number(
        Math.min(
          1.0,
          0.76 * coreSubjectMatch +
            0.10 * framingBonus +
            0.06 * aestheticBonus +
            0.08 * queryMatchRatio
        ).toFixed(3)
      );

      return {
        score: weightedScore,
        breakdown: {
          coreSubjectMatch,
          framingBonus,
          aestheticBonus,
          rejected: false,
        },
      };
    }

    // Legacy fallback path (when coreSubject is omitted)
    const queries = (options.searchQueries || []).map((q) => q.toLowerCase());
    const intentTokens = tokenize(options.intent || '');
    const queryTokens = queries.flatMap((q) => tokenize(q));

    const allReferenceTokens = Array.from(new Set([...intentTokens, ...queryTokens]));
    if (allReferenceTokens.length === 0) {
      return {
        score: 0.30,
        breakdown: { coreSubjectMatch: 0.30, framingBonus, aestheticBonus, rejected: false },
      };
    }

    let matchedTokens = 0;
    allReferenceTokens.forEach((token) => {
      if (tokenMatchesItem(token)) {
        matchedTokens++;
      }
    });

    const matchRatio = matchedTokens / allReferenceTokens.length;
    const intentLower = (options.intent || '').toLowerCase();
    const hasIntentKeyword = itemWordList.some((w) => intentLower.includes(w) && w.length > 3);

    let score = 0.0;
    if (matchRatio >= 0.70 || (hasIntentKeyword && matchRatio >= 0.35)) {
      score = 0.96;
      reasons.push(`Strong semantic match with "${queries[0] || options.intent}"`);
    } else if (matchRatio >= 0.35 || hasIntentKeyword) {
      score = 0.80;
      reasons.push(`Relevant keyword match with concept`);
    } else if (matchRatio > 0) {
      score = 0.55;
      reasons.push(`Partial tag match`);
    } else {
      // No zero-match inflation: irrelevant assets score 0 semantic similarity
      score = 0.0;
    }

    return {
      score,
      breakdown: {
        coreSubjectMatch: score,
        framingBonus,
        aestheticBonus,
        rejected: false,
      },
    };
  }

  /**
   * 2. Visual Treatment Match Score (0.0 - 1.0)
   * Respects Phase 1 visual treatment (server, dashboard, code, person, diagram, ui, etc.)
   */
  private static calculateTreatmentScore(
    item: RawStockItem,
    treatment: VisualTreatmentType | undefined,
    reasons: string[]
  ): number {
    if (!treatment) return 0.50;

    const tags = item.tags.map(t => t.toLowerCase());
    const title = item.title.toLowerCase();
    const combined = `${tags.join(' ')} ${title}`;

    const treatmentExpectations: Record<VisualTreatmentType, string[]> = {
      server: ['server', 'rack', 'datacenter', 'data center', 'cloud', 'hosting', 'hardware', 'telecom'],
      dashboard: ['dashboard', 'analytics', 'charts', 'graph', 'metrics', 'monitoring', 'screen', 'ui', 'sentry'],
      code: ['code', 'coding', 'programming', 'developer', 'python', 'javascript', 'terminal', 'ide', 'screen'],
      person: ['person', 'people', 'engineer', 'developer', 'woman', 'man', 'team', 'worker', 'human'],
      diagram: ['diagram', 'chart', 'flow', 'network', 'architecture', 'schema', 'infographic', 'structure'],
      ui: ['ui', 'interface', 'app', 'website', 'mobile', 'screen', 'software', 'display'],
      infrastructure: ['infrastructure', 'cables', 'fiber', 'network', 'datacenter', 'servers', 'wires', 'telecom'],
      abstract_visual: ['abstract', 'digital', 'tech', 'cyber', 'futuristic', 'background', 'particles', 'network'],
      brand_logo: ['logo', 'brand'],
    };

    const targetKeywords = treatmentExpectations[treatment] || [];
    const matchedKeyword = targetKeywords.find(kw => combined.includes(kw));

    if (matchedKeyword) {
      reasons.push(`Matches planned "${treatment}" visual treatment`);
      return 0.95;
    }

    // Secondary compatibility (e.g., server matches infrastructure, code matches ui)
    if (treatment === 'server' && combined.includes('cloud')) return 0.85;
    if (treatment === 'infrastructure' && combined.includes('server')) return 0.85;
    if (treatment === 'dashboard' && combined.includes('ui')) return 0.85;
    if (treatment === 'code' && combined.includes('computer')) return 0.80;

    return 0.60;
  }

  /**
   * 3. Aspect Ratio & Orientation Score (0.0 - 1.0)
   * 9:16 (vertical), 16:9 (horizontal), 1:1 (square)
   */
  private static calculateAspectScore(
    item: RawStockItem,
    targetAspectRatio: '9:16' | '16:9' | '1:1',
    reasons: string[]
  ): { score: number; isMatch: boolean } {
    const ratio = item.aspectRatio || (item.width && item.height ? item.width / item.height : 1.778);

    if (targetAspectRatio === '9:16') {
      // Prefer vertical (< 0.8)
      if (ratio < 0.8) {
        reasons.push('Native 9:16 vertical composition');
        return { score: 1.0, isMatch: true };
      } else if (ratio <= 1.2) {
        return { score: 0.70, isMatch: false };
      } else {
        reasons.push('Landscape media (requires crop for 9:16)');
        return { score: 0.35, isMatch: false };
      }
    } else if (targetAspectRatio === '16:9') {
      // Prefer horizontal (> 1.3)
      if (ratio >= 1.5) {
        reasons.push('Native 16:9 widescreen composition');
        return { score: 1.0, isMatch: true };
      } else if (ratio >= 1.2) {
        return { score: 0.80, isMatch: true };
      } else {
        reasons.push('Vertical orientation (requires framing on 16:9)');
        return { score: 0.35, isMatch: false };
      }
    } else {
      // 1:1 square
      if (ratio >= 0.85 && ratio <= 1.25) {
        reasons.push('Square 1:1 framing');
        return { score: 1.0, isMatch: true };
      }
      return { score: 0.75, isMatch: false };
    }
  }

  /**
   * 4. Duration Fit Score (0.0 - 1.0)
   * For targetDuration = 4.5s: 5-10s clip is preferred over 60s clip.
   */
  private static calculateDurationScore(
    item: RawStockItem,
    targetDuration: number,
    reasons: string[]
  ): number {
    if (item.mediaType === 'image') return 0.85;

    const duration = item.duration || 10;
    const diff = Math.abs(duration - targetDuration);

    if (duration >= targetDuration && duration <= targetDuration + 8) {
      reasons.push(`Optimal duration fit (${duration.toFixed(1)}s for ${targetDuration.toFixed(1)}s scene)`);
      return 1.0;
    }

    if (duration >= targetDuration && duration <= 20) {
      return 0.85;
    }

    if (duration > 20 && duration <= 40) {
      return 0.70;
    }

    if (duration > 40) {
      reasons.push(`Long clip (${duration.toFixed(1)}s), requires trimming`);
      return 0.45;
    }

    // Clip shorter than scene duration
    if (duration < targetDuration) {
      return Math.max(0.3, duration / targetDuration);
    }

    return 0.70;
  }

  /**
   * 5. Resolution & Visual Quality Score (0.0 - 1.0)
   */
  private static calculateQualityScore(
    item: RawStockItem,
    reasons: string[]
  ): number {
    const width = item.width || 1920;
    const height = item.height || 1080;
    const maxDim = Math.max(width, height);

    if (maxDim >= 3840) {
      reasons.push('4K Ultra HD resolution');
      return 1.0;
    }

    if (maxDim >= 1920) {
      reasons.push('1080p Full HD resolution');
      return 0.95;
    }

    if (maxDim >= 1280) {
      return 0.75;
    }

    return 0.45;
  }

  /**
   * 6. Novelty & Diversity Score (0.0 - 1.0)
   * Penalizes candidates previously used or displayed in the same project/plan.
   */
  private static calculateNoveltyScore(
    item: RawStockItem,
    previouslyUsedAssetIds: string[],
    reasons: string[]
  ): number {
    if (previouslyUsedAssetIds && previouslyUsedAssetIds.includes(item.id)) {
      reasons.push('Already featured in earlier suggestion (diversity penalty)');
      return 0.15;
    }
    return 1.0;
  }
}
