import { NextRequest, NextResponse } from 'next/server';
import { EgyptianVoiceCatalogService } from '@/server/voice/EgyptianVoiceCatalogService';
import { VoiceUnavailableError } from '@/server/adapters/ElevenLabsAdapter';
import { STANDARD_EGYPTIAN_AUDITION_SCRIPT } from '@/lib/voice/egyptian-voice-catalog';
import { calculateVoiceGenerationCredits } from '@/server/credits/credits.pricing';
import {
  acquireSynchronousCreditGuard,
  authenticateAndAuthorizeSyncAiRequest,
  type SynchronousCreditGuard,
} from '@/server/credits/synchronous-ai-billing';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * POST /api/voice/egyptian-catalog/audition
 *
 * Returns cached or freshly synthesized standardized Egyptian Arabic audition audio
 * for a catalog voice, preventing duplicate paid calls for the same audition.
 */
export async function POST(req: NextRequest) {
  let creditGuard: SynchronousCreditGuard | null = null;
  try {
    // 1. Authenticate caller in ALL environments BEFORE cache lookup or synthesis
    const auth = await authenticateAndAuthorizeSyncAiRequest(req);
    if (!auth.ok) {
      return auth.response;
    }

    const body = await req.json();
    const voiceId = String(body?.voiceId || '').trim();
    const force = Boolean(body?.force);

    if (!voiceId) {
      return NextResponse.json({ success: false, error: 'voiceId is required' }, { status: 400 });
    }

    // 2. Check S3 audition cache BEFORE reserving credits (ZERO charge on cache hit)
    if (!force) {
      const cached = await EgyptianVoiceCatalogService.peekCachedAuditionSample(voiceId);
      if (cached) {
        return NextResponse.json({
          success: true,
          ...cached,
        });
      }
    }

    // 3. Validate ElevenLabs configuration before reserving credits
    if (!process.env.ELEVENLABS_API_KEY || !process.env.ELEVENLABS_API_KEY.trim()) {
      return NextResponse.json(
        {
          success: false,
          error: 'ELEVENLABS_API_KEY is not configured on the server.',
          code: 'PROVIDER_NOT_CONFIGURED',
        },
        { status: 503 }
      );
    }

    // 4. Reserve credits BEFORE paid ElevenLabs synthesis
    const requiredCredits = calculateVoiceGenerationCredits(STANDARD_EGYPTIAN_AUDITION_SCRIPT);
    const guardRes = await acquireSynchronousCreditGuard({
      userId: auth.userId,
      operation: 'voice_generation',
      requiredCredits,
      referenceId: null,
    });
    if (!guardRes.ok) {
      return guardRes.response;
    }
    creditGuard = guardRes.guard;

    const result = await EgyptianVoiceCatalogService.generateOrReuseAuditionSample({
      voiceId,
      force,
    });

    const verifiedCredits = result.reused
      ? 0
      : calculateVoiceGenerationCredits(STANDARD_EGYPTIAN_AUDITION_SCRIPT);

    await creditGuard.settleVerifiedOnce(
      verifiedCredits,
      {
        billingBasis: 'character_formula_1_per_10_chars',
        voiceId,
        charactersUsed: result.charactersUsed,
        reusedFromCache: result.reused,
        enrolledNow: result.enrolledNow,
      },
      'audition_s3_cache_hit'
    );

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (err: any) {
    if (creditGuard && !creditGuard.isFinalized()) {
      await creditGuard.releaseOnce(
        req.signal?.aborted ? 'request_cancelled' : 'voice_audition_failed'
      );
    }
    if (err instanceof VoiceUnavailableError) {
      return NextResponse.json(
        {
          success: false,
          code: err.code,
          voiceId: err.voiceId,
          error: err.messageEn,
          messageAr: err.messageAr,
        },
        { status: 422 }
      );
    }
    console.error('[API /api/voice/egyptian-catalog/audition] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load audition sample' },
      { status: 500 }
    );
  }
}
