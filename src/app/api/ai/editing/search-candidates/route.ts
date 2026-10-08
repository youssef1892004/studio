import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { AssetSearchEngine } from '@/server/ai/editing/search/AssetSearchEngine';
import { EditSuggestion } from '@/server/ai/editing/editing-intelligence.types';

/**
 * POST /api/ai/editing/search-candidates
 * Finds and ranks stock media candidates for an EditSuggestion (Phase 2A & 2B).
 * 
 * Flow:
 * EditSuggestion -> AssetSearchEngine -> StockMediaProvider -> PixabayProvider -> Raw Results -> AssetRankingEngine -> Ranked Candidates
 */
export async function POST(req: NextRequest) {
  try {
    const userId = getUserId(req);
    if (!userId && process.env.NODE_ENV === 'production') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { 
      suggestion, 
      targetAspectRatio = '16:9', 
      maxCandidates = 4 
    } = body;

    if (!suggestion || !suggestion.id) {
      return NextResponse.json(
        { success: false, error: 'Missing suggestion in request body' },
        { status: 400 }
      );
    }

    const searchEngine = new AssetSearchEngine();
    const result = await searchEngine.findCandidatesForSuggestion(
      suggestion as EditSuggestion,
      targetAspectRatio,
      maxCandidates
    );

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (err: any) {
    console.error('[/api/ai/editing/search-candidates] Error searching stock candidates:', err);
    return NextResponse.json(
      {
        success: false,
        error: err?.message || 'Failed to search stock media candidates',
      },
      { status: 500 }
    );
  }
}
