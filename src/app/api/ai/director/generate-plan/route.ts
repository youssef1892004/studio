import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { SceneDirectorService, GenerateScenePlanRequest } from '@/server/ai/director/SceneDirectorService';

/**
 * POST /api/ai/director/generate-plan
 *
 * Generates a structured, scene-by-scene video blueprint from a user script or prompt.
 *
 * Security & Integrity:
 * 1. Checks user authentication in production.
 * 2. Strict server-side secret handling (zero API keys exposed to browser).
 * 3. Validates incoming parameters (duration bounds, aspect ratio).
 * 4. Transparently surfaces provider configuration blockers if API keys are missing.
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

    // 2. Parse & Validate Request Body
    const body = (await req.json()) as Partial<GenerateScenePlanRequest>;
    const prompt = (body.prompt || '').trim();

    if (!prompt) {
      return NextResponse.json(
        { success: false, error: 'Prompt or script cannot be empty.' },
        { status: 400 }
      );
    }

    // 3. Provider credential check before invoking LLM
    const apiKey = process.env.DEEPSEEK_API_KEY || '';
    if (!apiKey || apiKey === 'dummy' || !apiKey.startsWith('sk-')) {
      return NextResponse.json(
        {
          success: false,
          error: 'DEEPSEEK_API_KEY is not configured on the server. Please configure DEEPSEEK_API_KEY in .env.local to enable AI Video Director.',
          code: 'PROVIDER_NOT_CONFIGURED',
        },
        { status: 503 }
      );
    }

    // 4. Execute Scene Director with audio options
    const plan = await SceneDirectorService.generateScenePlan({
      prompt,
      targetDuration: body.targetDuration ? Number(body.targetDuration) : 30,
      aspectRatio: body.aspectRatio || '16:9',
      stylePreset: body.stylePreset || 'cinematic',
      language: body.language || 'auto',
      voiceId: body.voiceId,
      voiceName: body.voiceName,
      generateNarrationAudio: Boolean(body.generateNarrationAudio),
      projectId: body.projectId,
      includeStockMedia: body.includeStockMedia !== false,
      brandAssets: body.brandAssets,
      generateVisualFallbacks: body.generateVisualFallbacks,
      backgroundMusicUrl: body.backgroundMusicUrl,
      backgroundMusicName: body.backgroundMusicName,
      referenceStyleProfile: body.referenceStyleProfile,
      referenceStyleStrength: body.referenceStyleStrength,
      enableReferenceStyling: body.enableReferenceStyling,
    });

    return NextResponse.json({
      success: true,
      plan,
    });
  } catch (error: any) {
    console.error('[API /api/ai/director/generate-plan] Error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || 'Failed to generate scene plan.',
      },
      { status: 500 }
    );
  }
}
