import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { SfxSearchEngine } from '@/server/ai/editing/search/SfxSearchEngine';
import { SfxSearchQuery } from '@/server/providers/sfx/ISfxProvider';
import { EditSuggestion } from '@/server/ai/editing/editing-intelligence.types';

export interface SearchSfxRequest {
  suggestionId?: string;
  suggestion?: EditSuggestion;
  query?: Partial<SfxSearchQuery>;
  intent?: string;
  targetDuration?: number;
  previouslyUsedAssetIds?: string[];
  maxCandidates?: number;
}

/**
 * POST /api/ai/editing/search-sfx
 * 
 * Search and rank audio SFX candidates from SFXMint for an AI suggestion.
 */
export async function POST(req: NextRequest) {
  try {
    const userId = getUserId(req);
    if (!userId && process.env.NODE_ENV === 'production') {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Authentication required' },
        { status: 401 }
      );
    }

    const body = (await req.json()) as SearchSfxRequest;
    const searchEngine = new SfxSearchEngine();
    const maxCandidates = Math.min(Math.max(body.maxCandidates || 6, 1), 12);
    const previouslyUsedAssetIds = body.previouslyUsedAssetIds || [];

    // Case 1: Full EditSuggestion provided
    if (body.suggestion) {
      const result = await searchEngine.findCandidatesForSuggestion(
        body.suggestion,
        maxCandidates,
        previouslyUsedAssetIds
      );

      return NextResponse.json({
        success: true,
        suggestionId: result.suggestionId,
        isBrandAsset: result.isBrandAsset,
        brandAssetNotice: result.brandAssetNotice,
        queryUsed: result.queryUsed,
        candidates: result.candidates,
      });
    }

    // Case 2: Direct query parameters provided
    const suggestionId = body.suggestionId || `sfx_search_${Date.now()}`;
    const rawQueries = body.query?.queries || (body.intent ? [body.intent] : []);
    const cleanQueries = rawQueries
      .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
      .map((q) => q.trim().slice(0, 100));

    if (cleanQueries.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Search queries contain no valid non-empty strings' },
        { status: 400 }
      );
    }

    const targetDuration = body.targetDuration || body.query?.targetDuration || 2.5;

    const sfxQuery: SfxSearchQuery = {
      queries: cleanQueries,
      targetDuration,
      maxDurationMs: Math.round(targetDuration * 1000 * 1.5),
      format: body.query?.format || 'mp3',
      category: body.query?.category,
      limit: maxCandidates * 2,
    };

    const result = await searchEngine.searchWithQuery(
      suggestionId,
      sfxQuery,
      {
        intent: body.intent,
        searchQueries: cleanQueries,
        targetDuration,
        previouslyUsedAssetIds,
      },
      maxCandidates
    );

    return NextResponse.json({
      success: true,
      suggestionId: result.suggestionId,
      isBrandAsset: false,
      queryUsed: result.queryUsed,
      candidates: result.candidates,
    });
  } catch (err: any) {
    console.error('[/api/ai/editing/search-sfx] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to search SFX candidates' },
      { status: 500 }
    );
  }
}
