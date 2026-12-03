import { NextRequest, NextResponse } from 'next/server';
import { TextEditingService } from '@/server/ai/editing/text/TextEditingService';
import { CorrectTranscriptSegmentRequest } from '@/server/ai/editing/text/text-editing.types';
import { calculateOperationCredits } from '@/server/credits/credits.pricing';
import {
  acquireSynchronousCreditGuard,
  authenticateAndAuthorizeSyncAiRequest,
  type SynchronousCreditGuard,
} from '@/server/credits/synchronous-ai-billing';

export const runtime = 'nodejs';
export const maxDuration = 120;

/**
 * POST /api/ai/editing/text/correct-transcript
 * Corrects speech recognition (STT) errors, misheard words, and typos in transcript segments
 * while strictly preserving the speaker's true words.
 */
export async function POST(req: NextRequest) {
  let creditGuard: SynchronousCreditGuard | null = null;
  try {
    const body: CorrectTranscriptSegmentRequest = await req.json();
    const { projectId, segments, contextTopic, language } = body || {};

    if (!projectId) {
      return NextResponse.json(
        { success: false, error: 'Missing projectId.' },
        { status: 400 }
      );
    }

    if (!Array.isArray(segments) || segments.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Missing or empty segments array.' },
        { status: 400 }
      );
    }

    // 1. Verify Project Ownership & User Identity
    const auth = await authenticateAndAuthorizeSyncAiRequest(req, {
      projectId,
      requireProjectId: true,
    });
    if (!auth.ok) {
      return auth.response;
    }

    // 2. Reserve credits BEFORE invoking LLM transcript correction
    const requiredCredits = calculateOperationCredits('rewrite_script');
    const guardRes = await acquireSynchronousCreditGuard({
      userId: auth.userId,
      operation: 'rewrite_script',
      requiredCredits,
      referenceId: auth.projectId || null,
    });
    if (!guardRes.ok) {
      return guardRes.response;
    }
    creditGuard = guardRes.guard;

    // 3. Execute Transcript Correction via Service
    const service = new TextEditingService();
    const result = (await service.correctTranscriptSegments({
      projectId,
      segments,
      contextTopic,
      language: language || 'ar',
    })) as Awaited<ReturnType<TextEditingService['correctTranscriptSegments']>> & {
      _llmSucceeded?: boolean;
    };

    const verifiedCredits = result._llmSucceeded === false ? 0 : requiredCredits;
    await creditGuard.settleVerifiedOnce(
      verifiedCredits,
      {
        billingBasis: 'fixed_operation_credits',
        subOperation: 'correct_transcript',
        segmentCount: segments.length,
        correctedCount: result.summary?.correctedCount ?? 0,
      },
      'llm_correction_failed_fallback_to_original'
    );

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (err: any) {
    if (creditGuard && !creditGuard.isFinalized()) {
      await creditGuard.releaseOnce(
        req.signal?.aborted ? 'request_cancelled' : 'correct_transcript_failed'
      );
    }
    console.error('[API /api/ai/editing/text/correct-transcript] Error:', err);
    return NextResponse.json(
      { success: false, error: err.message || 'Failed to correct transcript.' },
      { status: 500 }
    );
  }
}
