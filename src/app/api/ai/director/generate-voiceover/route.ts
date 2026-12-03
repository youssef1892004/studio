import { NextRequest, NextResponse } from 'next/server';
import { SceneDirectorService } from '@/server/ai/director/SceneDirectorService';
import {
  calculateVoiceGenerationCredits,
  normalizeTextForCreditCalculation,
} from '@/server/credits/credits.pricing';
import { calculateVoiceoverCostUsd } from '@/lib/creation-chat/cost-accounting';
import {
  acquireSynchronousCreditGuard,
  authenticateAndAuthorizeSyncAiRequest,
  type SynchronousCreditGuard,
} from '@/server/credits/synchronous-ai-billing';

/**
 * POST /api/ai/director/generate-voiceover
 *
 * Generates speech audio for an AI Director scene narration using ElevenLabs.
 * Persists the resulting audio to Wasabi S3 and database via AudioAssetService.
 */
export async function POST(req: NextRequest) {
  let creditGuard: SynchronousCreditGuard | null = null;
  let verifiedCreditsIncurred = 0;
  let verifiedCharacters = 0;

  try {
    // 1. Parse request body
    const body = await req.json();

    // 2. Authenticate & verify project ownership (if projectId provided)
    const auth = await authenticateAndAuthorizeSyncAiRequest(req, {
      projectId: body?.projectId,
    });
    if (!auth.ok) {
      return auth.response;
    }

    // 3. Provider credential check before reserving credits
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

    // 4. Batch request (multiple scenes)
    if (Array.isArray(body.scenes)) {
      const nonEmptyScenes = body.scenes.filter(
        (s: any) => typeof s?.text === 'string' && normalizeTextForCreditCalculation(s.text).length > 0
      );
      if (nonEmptyScenes.length === 0) {
        return NextResponse.json(
          { success: false, error: 'At least one scene with non-empty text is required.' },
          { status: 400 }
        );
      }

      const requiredCredits = nonEmptyScenes.reduce(
        (sum: number, s: any) => sum + calculateVoiceGenerationCredits(s.text),
        0
      );

      const guardRes = await acquireSynchronousCreditGuard({
        userId: auth.userId,
        operation: 'voice_generation',
        requiredCredits,
        referenceId: auth.projectId || null,
      });
      if (!guardRes.ok) {
        return guardRes.response;
      }
      creditGuard = guardRes.guard;

      const results: Array<{
        sceneId: string;
        success: boolean;
        audioUrl?: string;
        assetId?: string;
        generationId?: string;
        duration?: number;
        error?: string;
      }> = [];

      let scenesSucceeded = 0;
      let scenesFailed = 0;

      for (const scene of body.scenes) {
        if (req.signal?.aborted) {
          break;
        }
        const rawText = typeof scene?.text === 'string' ? scene.text : '';
        const normText = normalizeTextForCreditCalculation(rawText);
        if (!normText) {
          results.push({
            sceneId: scene?.sceneId,
            success: false,
            error: 'Empty text content.',
          });
          continue;
        }

        try {
          const res = await SceneDirectorService.generateVoiceoverForScene({
            text: rawText,
            voiceId: scene.voiceId || body.voiceId,
            voiceName: scene.voiceName || body.voiceName,
            publicOwnerId: scene.publicOwnerId || body.publicOwnerId,
            narrationControls: scene.narrationControls || body.narrationControls,
            projectId: auth.projectId || body.projectId,
            signal: req.signal,
          });

          if (!res.reused) {
            const sceneCredits = calculateVoiceGenerationCredits(normText);
            verifiedCreditsIncurred += sceneCredits;
            verifiedCharacters += normText.length;
          }
          scenesSucceeded += 1;

          results.push({
            sceneId: scene.sceneId,
            success: true,
            audioUrl: res.audioUrl,
            assetId: res.assetId,
            generationId: res.generationId,
            duration: res.duration,
          });
        } catch (sceneErr: any) {
          if (req.signal?.aborted || sceneErr?.name === 'AbortError' || sceneErr?.message === 'JOB_CANCELLED') {
            break;
          }
          scenesFailed += 1;
          console.warn(`[API /api/ai/director/generate-voiceover] Failed for scene ${scene?.sceneId}:`, sceneErr);
          results.push({
            sceneId: scene?.sceneId,
            success: false,
            error: sceneErr?.message || 'Voiceover generation failed.',
          });
        }
      }

      // Settle ONLY verified succeeded scene syntheses; auto-release unused credits for failed/aborted scenes
      await creditGuard.settleVerifiedOnce(
        verifiedCreditsIncurred,
        {
          billingBasis: 'character_metered_credits',
          mode: 'batch',
          scenesSucceeded,
          scenesFailed,
          verifiedCharacters,
          estimatedCostUsd: calculateVoiceoverCostUsd(verifiedCharacters),
        },
        req.signal?.aborted ? 'voiceover_batch_cancelled' : 'voiceover_batch_all_failed'
      );

      return NextResponse.json({
        success: true,
        results,
      });
    }

    // 5. Single scene voiceover generation
    const text = (body.text || '').trim();
    const normalizedSingle = normalizeTextForCreditCalculation(text);
    if (!normalizedSingle) {
      return NextResponse.json(
        { success: false, error: 'Text content cannot be empty.' },
        { status: 400 }
      );
    }

    const requiredCredits = calculateVoiceGenerationCredits(normalizedSingle);
    const guardRes = await acquireSynchronousCreditGuard({
      userId: auth.userId,
      operation: 'voice_generation',
      requiredCredits,
      referenceId: auth.projectId || null,
    });
    if (!guardRes.ok) {
      return guardRes.response;
    }
    creditGuard = guardRes.guard;

    const result = await SceneDirectorService.generateVoiceoverForScene({
      text,
      voiceId: body.voiceId,
      voiceName: body.voiceName,
      publicOwnerId: body.publicOwnerId,
      narrationControls: body.narrationControls,
      projectId: auth.projectId || body.projectId,
      signal: req.signal,
    });

    verifiedCreditsIncurred = requiredCredits;
    verifiedCharacters = normalizedSingle.length;

    await creditGuard.settleVerifiedOnce(requiredCredits, {
      billingBasis: 'character_metered_credits',
      mode: 'single',
      verifiedCharacters,
      durationSec: result.duration,
      estimatedCostUsd: calculateVoiceoverCostUsd(verifiedCharacters),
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
    if (creditGuard && !creditGuard.isFinalized()) {
      await creditGuard.settleVerifiedOnce(
        verifiedCreditsIncurred,
        {
          billingBasis: 'character_metered_credits',
          partialFailure: true,
          verifiedCharacters,
          estimatedCostUsd: calculateVoiceoverCostUsd(verifiedCharacters),
        },
        req.signal?.aborted ? 'request_cancelled' : 'voiceover_generation_failed'
      );
    }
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
