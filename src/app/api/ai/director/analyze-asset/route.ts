import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { DeepInfraVisionProvider } from '@/server/providers/vision/DeepInfraVisionProvider';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * POST /api/ai/director/analyze-asset
 *
 * Vision Intelligence endpoint powered by DeepInfra model `google/gemma-4-31B-it`.
 * Analyzes uploaded brand images to produce validated structured visual intelligence
 * for the AI Director scene planner.
 */
export async function POST(req: NextRequest) {
  try {
    // 1. Authentication check
    const userId = getUserId(req);
    if (!userId && process.env.NODE_ENV === 'production') {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Authentication required.' },
        { status: 401 }
      );
    }

    // 2. Validate DEEPINFRA_API_KEY server configuration
    const apiKey = process.env.DEEPINFRA_API_KEY;
    if (!apiKey || apiKey.trim() === '') {
      return NextResponse.json(
        {
          success: false,
          error: 'DEEPINFRA_API_KEY is not configured on the server. Please add DEEPINFRA_API_KEY to .env.local to enable Vision Intelligence.',
          code: 'PROVIDER_NOT_CONFIGURED',
        },
        { status: 503 }
      );
    }

    // 3. Parse request payload
    const body = await req.json();
    const { assetUrl, assetName, userRole, scriptContext, aspectRatio } = body || {};

    if (!assetUrl || typeof assetUrl !== 'string' || !assetUrl.trim()) {
      return NextResponse.json(
        { success: false, error: 'Missing or invalid assetUrl parameter.' },
        { status: 400 }
      );
    }

    // 4. Run Vision Analysis
    const provider = new DeepInfraVisionProvider();
    const analysis = await provider.analyzeImage({
      imageUrl: assetUrl.trim(),
      assetName: typeof assetName === 'string' ? assetName.trim() : undefined,
      userRole,
      scriptContext: typeof scriptContext === 'string' ? scriptContext.trim() : undefined,
      aspectRatio,
    });

    return NextResponse.json({
      success: true,
      analysis,
    });
  } catch (error: any) {
    console.error('[API /api/ai/director/analyze-asset] Error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || 'Vision analysis failed.',
      },
      { status: 500 }
    );
  }
}
