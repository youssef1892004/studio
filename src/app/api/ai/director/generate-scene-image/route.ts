import { NextRequest, NextResponse } from 'next/server';
import { DeepInfraImageProvider } from '@/server/providers/image/DeepInfraImageProvider';
import { uploadToS3 } from '@/lib/s3-server';
import { calculateOperationCredits } from '@/server/credits/credits.pricing';
import {
  acquireSynchronousCreditGuard,
  authenticateAndAuthorizeSyncAiRequest,
  type SynchronousCreditGuard,
} from '@/server/credits/synchronous-ai-billing';

export const runtime = 'nodejs';
export const maxDuration = 120;

/**
 * POST /api/ai/director/generate-scene-image
 *
 * Generates contextual AI still image for an unresolved or custom scene slot
 * using DeepInfra FLUX.2 Klein 4B and persists it durably to Wasabi S3.
 */
export async function POST(req: NextRequest) {
  let creditGuard: SynchronousCreditGuard | null = null;
  try {
    // 1. Parse and validate body
    const body = await req.json();
    const {
      prompt,
      aspectRatio = '16:9',
      stylePreset = 'cinematic',
      sceneId,
      projectId = '00000000-0000-0000-0000-000000000000',
    } = body || {};

    const cleanPrompt = (prompt || '').trim();
    if (!cleanPrompt) {
      return NextResponse.json(
        { success: false, error: 'Image prompt cannot be empty.' },
        { status: 400 }
      );
    }

    // 2. Authenticate & verify project ownership (when non-sentinel projectId supplied)
    const auth = await authenticateAndAuthorizeSyncAiRequest(req, { projectId });
    if (!auth.ok) {
      return auth.response;
    }

    // 3. Validate DEEPINFRA_API_KEY before reserving credits
    const apiKey = process.env.DEEPINFRA_API_KEY;
    if (!apiKey || apiKey.trim() === '') {
      return NextResponse.json(
        {
          success: false,
          error: 'DEEPINFRA_API_KEY is not configured on the server. Please configure DEEPINFRA_API_KEY in .env.local to enable FLUX.2 image generation.',
          code: 'PROVIDER_NOT_CONFIGURED',
        },
        { status: 503 }
      );
    }

    // 4. Reserve credits BEFORE invoking FLUX.2 image generation
    const requiredCredits = calculateOperationCredits('generate_scene_image');
    const guardRes = await acquireSynchronousCreditGuard({
      userId: auth.userId,
      operation: 'generate_scene_image',
      requiredCredits,
      referenceId: auth.projectId || null,
    });
    if (!guardRes.ok) {
      return guardRes.response;
    }
    creditGuard = guardRes.guard;

    // Enhance prompt with natural-language art direction constraints (FLUX does not parse Midjourney --no flags)
    const strippedPrompt = cleanPrompt.replace(/--no\b[\s\S]*$/i, '').trim();
    const enhancedPrompt = `${strippedPrompt}, ${stylePreset} visual style, professional editorial lighting, clean negative space for typography, sharp focus, balanced color grading, zero text, zero watermarks, zero distorted faces`;

    // 5. Generate image via DeepInfraImageProvider
    const provider = new DeepInfraImageProvider();
    const result = await provider.generateImage({
      prompt: enhancedPrompt,
      aspectRatio,
    });

    if (!result.imageBuffer || result.imageBuffer.length === 0) {
      await creditGuard.releaseOnce('empty_image_buffer');
      return NextResponse.json(
        { success: false, error: 'Provider returned an empty image buffer.' },
        { status: 502 }
      );
    }

    // 6. Upload buffer to Wasabi S3 for durable persistence
    const ext = result.mimeType === 'image/jpeg' ? 'jpg' : (result.mimeType === 'image/webp' ? 'webp' : 'png');
    let durableUrl: string;
    try {
      durableUrl = await uploadToS3(
        result.imageBuffer,
        result.mimeType,
        auth.projectId || projectId,
        ext
      );
    } catch (s3Err: any) {
      console.warn('[generate-scene-image] S3 upload failed, falling back to base64 data URI:', s3Err?.message);
      durableUrl = `data:${result.mimeType};base64,${result.imageBuffer.toString('base64')}`;
    }

    await creditGuard.settleVerifiedOnce(requiredCredits, {
      billingBasis: 'fixed_operation_credits',
      provider: result.provider,
      model: result.model,
      width: result.width,
      height: result.height,
      aspectRatio: result.aspectRatio,
      observedCostUsd: result.costUsd,
    });

    return NextResponse.json({
      success: true,
      url: durableUrl,
      sceneId,
      provider: result.provider,
      model: result.model,
      width: result.width,
      height: result.height,
      aspectRatio: result.aspectRatio,
      mimeType: result.mimeType,
      costUsd: result.costUsd,
      prompt: cleanPrompt,
    });
  } catch (err: any) {
    if (creditGuard && !creditGuard.isFinalized()) {
      await creditGuard.releaseOnce(
        req.signal?.aborted ? 'request_cancelled' : 'generate_scene_image_failed'
      );
    }
    console.error('[generate-scene-image] Error:', err);
    return NextResponse.json(
      {
        success: false,
        error: err.message || 'Failed to generate scene image.',
      },
      { status: 500 }
    );
  }
}
