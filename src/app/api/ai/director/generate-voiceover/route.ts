import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { SceneDirectorService } from '@/server/ai/director/SceneDirectorService';

/**
 * POST /api/ai/director/generate-voiceover
 *
 * Generates speech audio for an AI Director scene narration using ElevenLabs.
 * Persists the resulting audio to Wasabi S3 and database via AudioAssetService.
 *
 * Invariants:
 * 1. Strictly server-side: ElevenLabs credentials never leak to client.
 * 2. Explicit provider availability check: transparent 503 if API key missing.
 * 3. Graceful per-scene error reporting: partial failure returns details without crashing.
 * 4. Deduplication: does not duplicate assets when retried.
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

    // 2. Provider credential check
    const apiKey = process.env.ELEVENLABS_API_KEY || '';
    if (!apiKey || apiKey === 'dummy' || apiKey.length < 5) {
      return NextResponse.json(
        {
          success: false,
          error: 'ELEVENLABS_API_KEY is not configured on the server. Please add your ElevenLabs API key to .env.local to generate voiceover.',
          code: 'PROVIDER_NOT_CONFIGURED',
        },
        { status: 503 }
      );
    }

    // 3. Parse request body
    const body = await req.json();

    // Check if batch request (multiple scenes) or single scene
    if (Array.isArray(body.scenes)) {
      const results: Array<{
        sceneId: string;
        success: boolean;
        audioUrl?: string;
        assetId?: string;
        generationId?: string;
        duration?: number;
        error?: string;
      }> = [];

      for (const scene of body.scenes) {
        if (!scene.text || !scene.text.trim()) {
          results.push({
            sceneId: scene.sceneId,
            success: false,
            error: 'Empty text content.',
          });
          continue;
        }

        try {
          const res = await SceneDirectorService.generateVoiceoverForScene({
            text: scene.text,
            voiceId: scene.voiceId || body.voiceId,
            voiceName: scene.voiceName || body.voiceName,
            projectId: body.projectId,
          });

          results.push({
            sceneId: scene.sceneId,
            success: true,
            audioUrl: res.audioUrl,
            assetId: res.assetId,
            generationId: res.generationId,
            duration: res.duration,
          });
        } catch (sceneErr: any) {
          console.warn(`[API /api/ai/director/generate-voiceover] Failed for scene ${scene.sceneId}:`, sceneErr);
          results.push({
            sceneId: scene.sceneId,
            success: false,
            error: sceneErr?.message || 'Voiceover generation failed.',
          });
        }
      }

      return NextResponse.json({
        success: true,
        results,
      });
    }

    // Single scene voiceover generation
    const text = (body.text || '').trim();
    if (!text) {
      return NextResponse.json(
        { success: false, error: 'Text content cannot be empty.' },
        { status: 400 }
      );
    }

    const result = await SceneDirectorService.generateVoiceoverForScene({
      text,
      voiceId: body.voiceId,
      voiceName: body.voiceName,
      projectId: body.projectId,
    });

    return NextResponse.json({
      success: true,
      sceneId: body.sceneId,
      audioUrl: result.audioUrl,
      assetId: result.assetId,
      generationId: result.generationId,
      duration: result.duration,
    });
  } catch (error: any) {
    console.error('[API /api/ai/director/generate-voiceover] Error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || 'Failed to generate voiceover.',
      },
      { status: 500 }
    );
  }
}
