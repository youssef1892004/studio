import { RawStockItem } from '../../../providers/stock/IStockMediaProvider';
import { EditSuggestion } from '../editing-intelligence.types';
import { RankedStockCandidate } from './stock-candidate.types';

/**
 * Asset Ranking Engine (Phase 2B)
 * Evaluates and scores raw stock media candidates across multi-factor dimensions:
 * Semantic Relevance (35%) + Aspect Ratio (25%) + Duration Fit (20%) + Treatment Fit (10%) + Quality (10%)
 */
export class AssetRankingEngine {
  public static rankCandidates(
    items: RawStockItem[],
    suggestion: EditSuggestion,
    targetAspectRatio: '9:16' | '16:9' | '1:1' = '16:9'
  ): RankedStockCandidate[] {
    if (!items || items.length === 0) return [];

    const scored = items.map(item => {
      const matchReasons: string[] = [];

      // 1. Semantic Match Score (0.35)
      const semanticScore = this.calculateSemanticScore(item, suggestion, matchReasons);

      // 2. Aspect Ratio & Orientation Score (0.25)
      const { score: aspectScore, isMatch: aspectRatioMatch } = this.calculateAspectScore(item, targetAspectRatio, matchReasons);

      // 3. Duration Fit Score (0.20)
      const durationFitScore = this.calculateDurationScore(item, suggestion, matchReasons);

      // 4. Visual Treatment Fit Score (0.10)
      const treatmentScore = this.calculateTreatmentScore(item, suggestion, matchReasons);

      // 5. Resolution & Visual Quality Score (0.10)
      const qualityScore = this.calculateQualityScore(item, matchReasons);

      // Composite Weighted Score
      const totalScore = Number((
        0.35 * semanticScore +
        0.25 * aspectScore +
        0.20 * durationFitScore +
        0.10 * treatmentScore +
        0.10 * qualityScore
      ).toFixed(2));

      return {
        item,
        score: totalScore,
        rank: 1, // Assigned after sorting
        matchReasons,
        aspectRatioMatch,
        durationFitScore,
        semanticScore,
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

  private static calculateSemanticScore(
    item: RawStockItem,
    suggestion: EditSuggestion,
    reasons: string[]
  ): number {
    const itemWords = new Set<string>();
    item.tags.forEach(t => t.toLowerCase().split(/\s+/).forEach(w => itemWords.add(w)));
    item.title.toLowerCase().split(/\s+/).forEach(w => itemWords.add(w));

    const queries = suggestion.search.queries.map(q => q.toLowerCase());
    const queryTokens: string[] = [];
    queries.forEach(q => q.split(/\s+/).forEach(token => {
      if (token.length > 2) queryTokens.push(token);
    }));

    if (queryTokens.length === 0) return 0.50;

    let matchedTokens = 0;
    queryTokens.forEach(token => {
      if (itemWords.has(token) || Array.from(itemWords).some(w => w.includes(token) || token.includes(w))) {
        matchedTokens++;
      }
    });

    const matchRatio = matchedTokens / queryTokens.length;

    // Check primary intent alignment
    const intentLower = suggestion.intent.toLowerCase();
    const hasIntentKeyword = Array.from(itemWords).some(w => intentLower.includes(w) && w.length > 3);

    let score = 0.50;
    if (matchRatio >= 0.75 || hasIntentKeyword) {
      score = 0.95;
      reasons.push(`Strong keyword match with "${queries[0] || suggestion.intent}"`);
    } else if (matchRatio >= 0.40) {
      score = 0.80;
      reasons.push(`Good thematic relevance to search queries`);
    } else if (matchRatio > 0) {
      score = 0.65;
    } else {
      score = 0.40;
    }

    return score;
  }

  private static calculateAspectScore(
    item: RawStockItem,
    targetAspectRatio: '9:16' | '16:9' | '1:1',
    reasons: string[]
  ): { score: number; isMatch: boolean } {
    const ratio = item.aspectRatio || 1.778;

    if (targetAspectRatio === '9:16') {
      // Expect portrait (ratio < 1.0)
      if (ratio < 0.9) {
        reasons.push('Native 9:16 portrait orientation match');
        return { score: 1.0, isMatch: true };
      }
      if (Math.abs(ratio - 1.0) < 0.15) {
        return { score: 0.70, isMatch: false };
      }
      reasons.push('Landscape orientation (letterboxing required for 9:16)');
      return { score: 0.40, isMatch: false };
    }

    if (targetAspectRatio === '16:9') {
      // Expect landscape (ratio > 1.3)
      if (ratio > 1.3) {
        reasons.push('Native 16:9 horizontal orientation match');
        return { score: 1.0, isMatch: true };
      }
      if (Math.abs(ratio - 1.0) < 0.15) {
        return { score: 0.75, isMatch: false };
      }
      return { score: 0.35, isMatch: false };
    }

    // Square 1:1
    if (Math.abs(ratio - 1.0) < 0.2) {
      reasons.push('1:1 square aspect ratio match');
      return { score: 1.0, isMatch: true };
    }
    return { score: 0.75, isMatch: true };
  }

  private static calculateDurationScore(
    item: RawStockItem,
    suggestion: EditSuggestion,
    reasons: string[]
  ): number {
    if (item.mediaType === 'image') {
      return 0.90;
    }

    const itemDuration = item.duration || 10;
    const targetDuration = suggestion.duration || 3.5;

    // Minimum needed duration
    if (itemDuration < targetDuration) {
      return 0.40; // Too short to cover the edit segment
    }

    // Ideal duration range: targetDuration to targetDuration * 4
    if (itemDuration >= targetDuration && itemDuration <= targetDuration * 3.5) {
      reasons.push(`Ideal video clip length (${itemDuration.toFixed(0)}s) for ${targetDuration.toFixed(1)}s edit`);
      return 1.0;
    }

    if (itemDuration <= 30) {
      return 0.85;
    }

    return 0.60; // Excessively long clip
  }

  private static calculateTreatmentScore(
    item: RawStockItem,
    suggestion: EditSuggestion,
    reasons: string[]
  ): number {
    const treatment = suggestion.treatmentType;
    if (!treatment) return 0.70;

    const tags = item.tags;
    const treatmentKeywords: Record<string, string[]> = {
      dashboard: ['dashboard', 'screen', 'graphs', 'analytics', 'data', 'computer', 'chart', 'monitor'],
      code: ['code', 'coding', 'developer', 'programming', 'keyboard', 'typing', 'software', 'screen'],
      server: ['server', 'datacenter', 'rack', 'cloud', 'infrastructure', 'cables', 'hardware'],
      diagram: ['diagram', 'pipeline', 'workflow', 'automation', 'infographic', 'process', 'arrows'],
      ui: ['ui', 'interface', 'app', 'mobile', 'smartphone', 'screen', 'mockup'],
      person: ['person', 'people', 'team', 'engineer', 'working', 'office', 'collaboration'],
      brand_logo: ['logo', 'brand', 'symbol', 'identity'],
    };

    const targetKeywords = treatmentKeywords[treatment] || [];
    const hasMatch = targetKeywords.some(k => tags.some(t => t.includes(k)));

    if (hasMatch) {
      reasons.push(`Visual treatment aligns with ${treatment} style`);
      return 1.0;
    }

    return 0.65;
  }

  private static calculateQualityScore(
    item: RawStockItem,
    reasons: string[]
  ): number {
    const width = item.width || 1920;
    const height = item.height || 1080;

    if (width >= 1920 || height >= 1080) {
      reasons.push('High definition quality (1080p+)');
      return 1.0;
    }

    if (width >= 1280 || height >= 720) {
      return 0.85;
    }

    return 0.60;
  }
}
