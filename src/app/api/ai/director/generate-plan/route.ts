import { NextRequest, NextResponse } from 'next/server';
import { SceneDirectorService, GenerateScenePlanRequest } from '@/server/ai/director/SceneDirectorService';
import {
  calculateOperationCredits,
  calculateVoiceGenerationCredits,
} from '@/server/credits/credits.pricing';
import {
  acquireSynchronousCreditGuard,
  authenticateAndAuthorizeSyncAiRequest,
  type SynchronousCreditGuard,
} from '@/server/credits/synchronous-ai-billing';

/**
 * POST /api/ai/director/generate-plan
 *
 * Generates a structured, scene-by-scene video blueprint from a user script or prompt.
 */
export async function POST(req: NextRequest) {
  let creditGuard: SynchronousCreditGuard | null = null;
  let llmCompleted = false;
  const generatedVoScripts: string[] = [];
  let fluxImagesGenerated = 0;

  try {
    // 1. Parse & Validate Request Body
    const body = (await req.json()) as Partial<GenerateScenePlanRequest>;
    const prompt = (body.prompt || '').trim();

    if (!prompt) {
      return NextResponse.json(
        { success: false, error: 'Prompt or script cannot be empty.' },
        { status: 400 }
      );
    }

    // 2. Authenticate & verify project ownership (if projectId supplied) before provider or billing
    const auth = await authenticateAndAuthorizeSyncAiRequest(req, {
      projectId: body.projectId,
    });
    if (!auth.ok) {
      return auth.response;
    }

    // 3. Provider credential check before reserving credits or invoking LLM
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

    const generateNarrationAudio = Boolean(body.generateNarrationAudio);
    const baseOpCredits = calculateOperationCredits('director_generate_plan');
    const estimatedVoCredits = generateNarrationAudio
      ? calculateVoiceGenerationCredits(prompt)
      : 0;
    const requiredCredits = baseOpCredits + estimatedVoCredits;

    // 4. Reserve credits BEFORE paid provider execution
    const guardRes = await acquireSynchronousCreditGuard({
      userId: auth.userId,
      operation: 'director_generate_plan',
      requiredCredits,
      referenceId: auth.projectId || null,
    });
    if (!guardRes.ok) {
      return guardRes.response;
    }
    creditGuard = guardRes.guard;

    // 5. Execute Scene Director with real-time verified provider usage tracking
    const seenOperationIds = new Set<string>();
    const plan = await SceneDirectorService.generateScenePlan(
      {
        prompt,
        targetDuration: body.targetDuration ? Number(body.targetDuration) : 30,
        aspectRatio: body.aspectRatio || '16:9',
        stylePreset: body.stylePreset || 'cinematic',
        language: body.language || 'auto',
        voiceId: body.voiceId,
        voiceName: body.voiceName,
        voicePublicOwnerId: body.voicePublicOwnerId,
        narrationControls: body.narrationControls,
        perSceneVoiceOverrides: body.perSceneVoiceOverrides,
        generateNarrationAudio,
        projectId: auth.projectId || body.projectId,
        includeStockMedia: body.includeStockMedia !== false,
        brandAssets: body.brandAssets,
        generateVisualFallbacks: body.generateVisualFallbacks,
        backgroundMusicUrl: body.backgroundMusicUrl,
        backgroundMusicName: body.backgroundMusicName,
        referenceStyleProfile: body.referenceStyleProfile,
        referenceStyleStrength: body.referenceStyleStrength,
        enableReferenceStyling: body.enableReferenceStyling,
      },
      {
        signal: req.signal,
        onProviderUsage: (ev) => {
          if (ev.reused) return;
          if (ev.operationId) {
            if (seenOperationIds.has(ev.operationId)) return;
            seenOperationIds.add(ev.operationId);
          }
          if (ev.kind === 'deepseek_llm') {
            llmCompleted = true;
          } else if (ev.kind === 'elevenlabs_tts' && ev.text) {
            generatedVoScripts.push(ev.text);
          } else if (ev.kind === 'flux_image') {
            fluxImagesGenerated += 1;
          }
        },
      }
    );

    const verifiedVoCredits = generatedVoScripts.reduce(
      (sum, t) => sum + calculateVoiceGenerationCredits(t),
      0
    );
    const verifiedTotalCredits = (llmCompleted ? baseOpCredits : 0) + verifiedVoCredits;

    await creditGuard.settleVerifiedOnce(verifiedTotalCredits, {
      billingBasis: generateNarrationAudio
        ? 'hybrid_operation_plus_voiceover_credits'
        : 'fixed_operation_credits',
      llmCompleted,
      voiceoverSegmentsGenerated: generatedVoScripts.length,
      voiceoverCharacters: generatedVoScripts.reduce((s, t) => s + t.trim().length, 0),
      fluxImagesGenerated,
      tokenTelemetryAvailable: false,
    });

    return NextResponse.json({
      success: true,
      plan,
    });
  } catch (error: any) {
    if (creditGuard && !creditGuard.isFinalized()) {
      const partialVoCredits = generatedVoScripts.reduce(
        (sum, t) => sum + calculateVoiceGenerationCredits(t),
        0
      );
      // Only charge partial voiceover/LLM work if real downstream media synthesis already succeeded;
      // if failure occurred before any voiceover/image asset was synthesized, release 100% of credits.
      const partialIncurred =
        generatedVoScripts.length > 0 || fluxImagesGenerated > 0
          ? (llmCompleted ? calculateOperationCredits('director_generate_plan') : 0) + partialVoCredits
          : 0;
      await creditGuard.settleVerifiedOnce(
        partialIncurred,
        {
          partialFailure: true,
          llmCompleted,
          voiceoverSegmentsGenerated: generatedVoScripts.length,
          fluxImagesGenerated,
          errorCode: error?.code || 'DIRECTOR_GENERATE_PLAN_FAILED',
        },
        req.signal?.aborted ? 'request_cancelled' : 'director_generate_plan_failed'
      );
    }

    if (error?.name === 'VoiceUnavailableError' || error?.code === 'VOICE_UNAVAILABLE' || error?.code === 'VOICE_SLOTS_FULL' || error?.code === 'VOICE_NOT_FOUND') {
      return NextResponse.json(
        {
          success: false,
          code: error.code || 'VOICE_UNAVAILABLE',
          messageAr: error.messageAr,
          messageEn: error.messageEn,
          error: error.messageAr || error.messageEn || error.message,
        },
        { status: 422 }
      );
    }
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
