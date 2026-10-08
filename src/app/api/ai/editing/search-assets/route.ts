import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { AssetSearchEngine } from '@/server/ai/editing/search/AssetSearchEngine';
import { StockSearchQuery } from '@/server/providers/stock/IStockMediaProvider';
import { VisualTreatmentType } from '@/server/ai/editing/editing-intelligence.types';

export interface SearchAssetsRequest {
  suggestionId: string;
  query: StockSearchQuery;
  targetDuration?: number;
  projectId?: string;
  intent?: string;
  visualTreatment?: VisualTreatmentType;
  targetAspectRatio?: '9:16' | '16:9' | '1:1';
  previouslyUsedAssetIds?: string[];
  maxCandidates?: number;
}

/**
 * POST /api/ai/editing/search-assets
 * Search and rank stock media candidates (Phase 2A & 2B)
 */
export async function POST(req: NextRequest) {
  try {
    // 1. Security: Authenticated User check in production
    const userId = getUserId(req);
    if (!userId && process.env.NODE_ENV === 'production') {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Authentication required' },
        { status: 401 }
      );
    }

    const body = await req.json() as Partial<SearchAssetsRequest>;

    // 2. Validate suggestion ID
    if (!body.suggestionId || typeof body.suggestionId !== 'string') {
      return NextResponse.json(
        { success: false, error: 'Invalid or missing suggestionId' },
        { status: 400 }
      );
    }

    // 3. Validate Search Query
    if (!body.query || !Array.isArray(body.query.queries) || body.query.queries.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Invalid search request: query.queries must be a non-empty array' },
        { status: 400 }
      );
    }

    const mediaType = body.query.mediaType === 'image' ? 'image' : 'video';
    const orientation = body.query.orientation || 'horizontal';
    const cleanQueries = body.query.queries
      .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
      .map(q => q.trim().slice(0, 100));

    if (cleanQueries.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Search queries contain no valid non-empty strings' },
        { status: 400 }
      );
    }

    const targetAspectRatio = body.targetAspectRatio || (orientation === 'vertical' ? '9:16' : '16:9');
    const maxCandidates = Math.min(body.maxCandidates || 4, 12);

    const searchEngine = new AssetSearchEngine();

    const searchResult = await searchEngine.searchWithQuery(
      body.suggestionId,
      {
        queries: cleanQueries,
        mediaType,
        orientation,
        limit: maxCandidates * 2,
      },
      {
        intent: body.intent || cleanQueries[0],
        visualTreatment: body.visualTreatment,
        targetDuration: body.targetDuration || 4.5,
        targetAspectRatio,
        previouslyUsedAssetIds: Array.isArray(body.previouslyUsedAssetIds) ? body.previouslyUsedAssetIds : [],
      },
      maxCandidates
    );

    // 4. Validate and sanitize response candidates before sending to client
    const sanitizedRankedAssets = searchResult.candidates.map(candidate => {
      // Validate URLs
      const safePreview = candidate.item.previewUrl?.startsWith('http') ? candidate.item.previewUrl : '';
      const safeThumb = candidate.item.thumbnailUrl?.startsWith('http') ? candidate.item.thumbnailUrl : '';
      const safeDownload = candidate.item.downloadUrl?.startsWith('http') ? candidate.item.downloadUrl : '';

      return {
        ...candidate,
        item: {
          ...candidate.item,
          previewUrl: safePreview,
          thumbnailUrl: safeThumb,
          downloadUrl: safeDownload,
        }
      };
    });

    return NextResponse.json({
      success: true,
      suggestionId: searchResult.suggestionId,
      isBrandAsset: searchResult.isBrandAsset,
      brandAssetNotice: searchResult.brandAssetNotice,
      queryUsed: searchResult.queryUsed,
      rankedAssets: sanitizedRankedAssets,
      // Retain candidates property for UI backwards compatibility
      candidates: sanitizedRankedAssets,
    });
  } catch (err: any) {
    console.error('[/api/ai/editing/search-assets] Search error:', err);
    return NextResponse.json(
      { success: false, error: err.message || 'Internal server error while searching assets' },
      { status: 500 }
    );
  }
}
