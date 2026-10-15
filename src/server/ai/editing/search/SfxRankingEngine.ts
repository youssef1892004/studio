import { SfxCandidate } from '../../../providers/sfx/ISfxProvider';

export interface SfxRankingOptions {
  intent?: string;
  searchQueries?: string[];
  targetDuration?: number; // Target duration in seconds
  soundCharacter?: string[];
  previouslyUsedAssetIds?: string[];
}

export interface SfxRankingWeights {
  semanticMatch: number;   // 0.45
  durationFit: number;     // 0.30
  characterFit: number;    // 0.15
  novelty: number;         // 0.10
}

const DEFAULT_WEIGHTS: SfxRankingWeights = {
  semanticMatch: 0.45,
  durationFit: 0.30,
  characterFit: 0.15,
  novelty: 0.10,
};

/**
 * SFX Ranking Engine
 * 
 * Deterministic multi-factor scoring for audio sound effect candidates.
 * Uses only available metadata: Title, Tags, Description, Duration, Acoustics, and Novelty.
 */
export class SfxRankingEngine {
  /**
   * Ranks an array of SfxCandidate objects and returns them sorted by score descending.
   */
  public static rankCandidates(
    candidates: SfxCandidate[],
    options: SfxRankingOptions = {},
    weights: SfxRankingWeights = DEFAULT_WEIGHTS
  ): SfxCandidate[] {
    if (!candidates || candidates.length === 0) {
      return [];
    }

    const previouslyUsed = new Set(
      (options.previouslyUsedAssetIds || []).map((id) => id.toLowerCase())
    );

    const scored = candidates.map((candidate) => {
      const matchReasons: string[] = [];

      // 1. Semantic Match (Title, Tags, Description, Category)
      const semanticScore = this.computeSemanticScore(candidate, options, matchReasons);

      // 2. Duration Fit (Proximity to target duration)
      const durationScore = this.computeDurationFitScore(candidate, options.targetDuration, matchReasons);

      // 3. Acoustic / Sound Character Fit
      const characterScore = this.computeCharacterScore(candidate, options, matchReasons);

      // 4. Novelty Score (Penalty for repeated sounds)
      let noveltyScore = 1.0;
      if (
        previouslyUsed.has(candidate.id.toLowerCase()) ||
        previouslyUsed.has(candidate.providerAssetId.toLowerCase())
      ) {
        noveltyScore = 0.2;
        matchReasons.push('تم استخدامه مسبقاً (Diversity penalty)');
      }

      // Weighted Composite Ratio (0.0 - 1.0)
      const compositeRatio =
        semanticScore * weights.semanticMatch +
        durationScore * weights.durationFit +
        characterScore * weights.characterFit +
        noveltyScore * weights.novelty;

      const finalScore = Math.max(1, Math.min(100, Math.round(compositeRatio * 100)));

      return {
        ...candidate,
        score: finalScore,
        compositeRatio: Number(compositeRatio.toFixed(3)),
        matchReasons: matchReasons.length > 0 ? matchReasons : ['تطابق صوتي مع السياق الإخراجي'],
      };
    });

    // Sort deterministically: highest score first, then shorter duration if tied
    return scored.sort((a, b) => {
      if ((b.score ?? 0) !== (a.score ?? 0)) {
        return (b.score ?? 0) - (a.score ?? 0);
      }
      return a.duration - b.duration;
    });
  }

  /**
   * Computes semantic match ratio against search queries, intent, and tags.
   */
  private static computeSemanticScore(
    candidate: SfxCandidate,
    options: SfxRankingOptions,
    reasons: string[]
  ): number {
    const rawTokens: string[] = [];

    if (options.intent) {
      rawTokens.push(...this.tokenize(options.intent));
    }
    if (options.searchQueries) {
      for (const q of options.searchQueries) {
        rawTokens.push(...this.tokenize(q));
      }
    }

    const uniqueTokens = Array.from(new Set(rawTokens));
    if (uniqueTokens.length === 0) {
      return 0.7; // Neutral baseline
    }

    const titleLower = candidate.title.toLowerCase();
    const descLower = (candidate.description || '').toLowerCase();
    const candidateTags = new Set(candidate.tags.map((t) => t.toLowerCase()));
    const categoryLower = (candidate.category || '').toLowerCase();

    let matchedCount = 0;
    const matchedTokens: string[] = [];

    for (const token of uniqueTokens) {
      let isMatch = false;
      if (candidateTags.has(token)) {
        isMatch = true;
      } else if (titleLower.includes(token)) {
        isMatch = true;
      } else if (categoryLower === token) {
        isMatch = true;
      } else if (descLower.includes(token)) {
        isMatch = true;
      }

      if (isMatch) {
        matchedCount++;
        matchedTokens.push(token);
      }
    }

    const matchRatio = matchedCount / uniqueTokens.length;

    if (matchedTokens.length > 0) {
      reasons.push(`تطابق دلالي للكلمات (${matchedTokens.slice(0, 3).join(', ')})`);
    }

    // Exact title phrase match gives high boost
    if (options.searchQueries?.some((q) => titleLower.includes(q.toLowerCase().trim()))) {
      reasons.push('تطابق مباشر مع عنوان المؤثر');
      return Math.min(1.0, matchRatio + 0.35);
    }

    return Math.min(1.0, Math.max(0.2, matchRatio));
  }

  /**
   * Calculates duration proximity score.
   * SFX are usually short (0.5s - 6s). Sounds close to the requested target duration score highest.
   */
  private static computeDurationFitScore(
    candidate: SfxCandidate,
    targetDuration: number | undefined,
    reasons: string[]
  ): number {
    const target = targetDuration && targetDuration > 0 ? targetDuration : 2.0;
    const actual = candidate.duration;

    const diff = Math.abs(actual - target);

    if (diff <= 0.5) {
      reasons.push(`مدة مطابقة بدقة (${actual} ثانية)`);
      return 1.0;
    } else if (diff <= 1.5) {
      reasons.push(`مدة ملائمة (${actual} ثانية)`);
      return 0.85;
    } else if (diff <= 3.0) {
      return 0.65;
    } else if (diff <= 6.0) {
      return 0.40;
    } else {
      reasons.push(`فارق في المدة الصوتية (${actual}s مقابل ${target}s)`);
      return 0.20;
    }
  }

  /**
   * Computes sound character fit if acoustic metadata or character tags match
   */
  private static computeCharacterScore(
    candidate: SfxCandidate,
    options: SfxRankingOptions,
    reasons: string[]
  ): number {
    const candidateCharacters = candidate.acoustics?.character || [];
    const desiredCharacters = options.soundCharacter || [];

    if (desiredCharacters.length === 0 && candidateCharacters.length === 0) {
      return 0.8; // Default neutral score
    }

    if (desiredCharacters.length > 0 && candidateCharacters.length > 0) {
      const charSet = new Set(candidateCharacters.map((c) => c.toLowerCase()));
      const matches = desiredCharacters.filter((d) => charSet.has(d.toLowerCase()));
      if (matches.length > 0) {
        reasons.push(`طابع صوتي ملائم (${matches.join(', ')})`);
        return 1.0;
      }
    }

    return 0.7;
  }

  /**
   * Splits string into normalized keywords excluding common stop words
   */
  private static tokenize(text: string): string[] {
    const stopWords = new Set([
      'the', 'a', 'an', 'and', 'or', 'of', 'in', 'on', 'with', 'at', 'by', 'for',
      'sound', 'effect', 'sfx', 'audio', 'من', 'في', 'على', 'عن', 'مع', 'صوت', 'تأثير'
    ]);

    return text
      .toLowerCase()
      .replace(/[^\w\s\u0600-\u06FF]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 1 && !stopWords.has(w));
  }
}
