import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { DeepInfraImageProvider } from '@/server/providers/image/DeepInfraImageProvider';
import { uploadToS3 } from '@/lib/s3-server';

export const runtime = 'nodejs';
export const maxDuration = 120;

/**
 * POST /api/ai/director/generate-scene-image
 *
 * Generates contextual AI still image for an unresolved or custom scene slot
 * using DeepInfra FLUX.2 Klein 4B and persists it durably to Wasabi S3.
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

    // 2. Validate DEEPINFRA_API_KEY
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

    // 3. Parse and validate body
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

    // Enhance prompt with style direction if not already detailed, adding quality and aesthetic guardrails
    const negativeCues = '--no explosions, fire, smoke, sci-fi cyborg, generic futuristic face, low quality, distorted anatomy';
    const enhancedPrompt = `${cleanPrompt}, ${stylePreset} visual style, professional clean aesthetic, cinematic lighting, ultra-high resolution, 8k quality, sharp focus, professional color grading ${negativeCues}`;

    // 4. Generate image via DeepInfraImageProvider
    const provider = new DeepInfraImageProvider();
    const result = await provider.generateImage({
      prompt: enhancedPrompt,
      aspectRatio,
    });

    if (!result.imageBuffer || result.imageBuffer.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Provider returned an empty image buffer.' },
        { status: 502 }
      );
    }

    // 5. Upload buffer to Wasabi S3 for durable persistence
    const ext = result.mimeType === 'image/jpeg' ? 'jpg' : (result.mimeType === 'image/webp' ? 'webp' : 'png');
    let durableUrl: string;
    try {
      durableUrl = await uploadToS3(
        result.imageBuffer,
        result.mimeType,
        projectId,
        ext
      );
    } catch (s3Err: any) {
      console.warn('[generate-scene-image] S3 upload failed, falling back to base64 data URI:', s3Err?.message);
      durableUrl = `data:${result.mimeType};base64,${result.imageBuffer.toString('base64')}`;
    }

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
