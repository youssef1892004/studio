import { ISfxProvider, SfxCandidate, SfxSearchQuery } from '../../../providers/sfx/ISfxProvider';
import { SFXMintProvider } from '../../../providers/sfx/SFXMintProvider';
import { EditSuggestion } from '../editing-intelligence.types';
import { SfxRankingEngine, SfxRankingOptions } from './SfxRankingEngine';

export interface SfxSearchResult {
  suggestionId: string;
  isBrandAsset: boolean;
  brandAssetNotice?: string;
  queryUsed?: string;
  candidates: SfxCandidate[];
}

/**
 * SFX Search Engine
 * 
 * Orchestrates:
 * EditSuggestion -> Query Extraction & Brand Gate -> SFXMintProvider -> SfxRankingEngine -> SfxCandidate[]
 * 
 * Rules:
 * - Brand / Sponsor suggestions strictly bypass stock search.
 * - Only audio-relevant suggestions (sound_effect, transition sound, text_emphasis notification) are processed.
 * - Deterministic query synthesis grounded in transcript evidence and creative intent.
 */
export class SfxSearchEngine {
  private provider: ISfxProvider;

  constructor(provider?: ISfxProvider) {
    this.provider = provider || new SFXMintProvider();
  }

  /**
   * Evaluates whether an EditSuggestion requires sound effect retrieval
   */
  public static isAudioSuggestion(suggestion: EditSuggestion): boolean {
    if (suggestion.type === 'sound_effect') return true;

    // Transition with audio intent (whoosh, swish, transition)
    if (suggestion.type === 'transition') {
      const text = `${suggestion.intent} ${suggestion.reason} ${(suggestion.search?.queries || []).join(' ')}`.toLowerCase();
      return text.includes('whoosh') || text.includes('sound') || text.includes('audio') || text.includes('صوت') || text.includes('انتقال') || text.includes('swoosh');
    }

    // Text emphasis with explicit audio recommendation (notification, pop, chime, ding)
    if (suggestion.type === 'text_emphasis') {
      const text = `${suggestion.intent} ${suggestion.reason} ${(suggestion.search?.queries || []).join(' ')}`.toLowerCase();
      return (
        text.includes('sound') ||
        text.includes('notification') ||
        text.includes('pop') ||
        text.includes('ding') ||
        text.includes('chime') ||
        text.includes('alert') ||
        text.includes('صوت') ||
        text.includes('تنبيه')
      );
    }

    return false;
  }

  /**
   * Search and rank SFX candidates for a specific EditSuggestion
   */
  public async findCandidatesForSuggestion(
    suggestion: EditSuggestion,
    maxCandidates: number = 6,
    previouslyUsedAssetIds: string[] = []
  ): Promise<SfxSearchResult> {
    // 1. Strict Brand / Sponsor Asset Gate
    if (
      suggestion.assetSource === 'brand_asset' ||
      suggestion.assetSource === 'existing_project_asset' ||
      suggestion.visualTreatment === 'brand_logo'
    ) {
      return {
        suggestionId: suggestion.id,
        isBrandAsset: true,
        brandAssetNotice: 'Brand / sponsor visual identity detected. Official brand assets must be used instead of stock sound effects.',
        candidates: [],
      };
    }

    // 2. Audio Eligibility Check
    if (!SfxSearchEngine.isAudioSuggestion(suggestion)) {
      return {
        suggestionId: suggestion.id,
        isBrandAsset: false,
        candidates: [],
      };
    }

    // 3. Formulate Search Queries
    const queries = this.synthesizeQueries(suggestion);
    if (queries.length === 0) {
      return {
        suggestionId: suggestion.id,
        isBrandAsset: false,
        candidates: [],
      };
    }

    const targetDuration = suggestion.suggestedDuration || (suggestion.duration > 0 ? Math.min(suggestion.duration, 5.0) : 2.0);

    const sfxQuery: SfxSearchQuery = {
      queries,
      targetDuration,
      maxDurationMs: Math.round(targetDuration * 1000 * 1.5),
      format: 'mp3',
      limit: Math.max(maxCandidates * 2, 8),
    };

    return this.searchWithQuery(
      suggestion.id,
      sfxQuery,
      {
        intent: suggestion.intent,
        searchQueries: queries,
        targetDuration,
        previouslyUsedAssetIds,
      },
      maxCandidates
    );
  }

  /**
   * Executes search using SfxSearchQuery and ranks results
   */
  public async searchWithQuery(
    suggestionId: string,
    query: SfxSearchQuery,
    options: SfxRankingOptions,
    maxCandidates: number = 6
  ): Promise<SfxSearchResult> {
    try {
      const rawCandidates = await this.provider.search(query);
      if (!rawCandidates || rawCandidates.length === 0) {
        return {
          suggestionId,
          isBrandAsset: false,
          queryUsed: query.queries[0],
          candidates: [],
        };
      }

      const ranked = SfxRankingEngine.rankCandidates(rawCandidates, options);

      return {
        suggestionId,
        isBrandAsset: false,
        queryUsed: query.queries[0],
        candidates: ranked.slice(0, maxCandidates),
      };
    } catch (err: any) {
      console.error(`[SfxSearchEngine] Search error for suggestion ${suggestionId}:`, err);
      return {
        suggestionId,
        isBrandAsset: false,
        queryUsed: query.queries[0],
        candidates: [],
      };
    }
  }

  /**
   * Synthesizes audio queries from suggestion metadata
   */
  private synthesizeQueries(suggestion: EditSuggestion): string[] {
    const queries: string[] = [];

    // Explicit queries if provided
    if (suggestion.search?.queries && suggestion.search.queries.length > 0) {
      for (const q of suggestion.search.queries) {
        if (q && q.trim()) queries.push(q.trim());
      }
    }

    // Semantic Intent synthesis
    if (suggestion.intent) {
      const intentLower = suggestion.intent.toLowerCase();
      if (intentLower.includes('impact') || intentLower.includes('صدمة') || intentLower.includes('قوة')) {
        queries.push('impact');
        queries.push('cinematic hit');
      } else if (intentLower.includes('whoosh') || intentLower.includes('انتقال') || intentLower.includes('transition')) {
        queries.push('whoosh');
        queries.push('transition whoosh');
      } else if (intentLower.includes('notification') || intentLower.includes('تنبيه') || intentLower.includes('message')) {
        queries.push('notification');
        queries.push('ui message');
      } else if (intentLower.includes('glitch') || intentLower.includes('خطأ')) {
        queries.push('glitch');
        queries.push('error');
      } else if (intentLower.includes('click') || intentLower.includes('زر')) {
        queries.push('click');
        queries.push('ui button');
      } else {
        queries.push(suggestion.intent);
      }
    }

    // Matched Concept fallback
    if (suggestion.evidence?.matchedConcept && queries.length < 3) {
      queries.push(suggestion.evidence.matchedConcept);
    }

    // Default by type
    if (queries.length === 0) {
      if (suggestion.type === 'transition') queries.push('whoosh');
      else if (suggestion.type === 'sound_effect') queries.push('impact');
      else if (suggestion.type === 'text_emphasis') queries.push('notification');
    }

    // Deduplicate and return
    return Array.from(new Set(queries.map((q) => q.toLowerCase().trim()))).filter(Boolean);
  }
}
