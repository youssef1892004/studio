import { NextRequest, NextResponse } from 'next/server';
import { TextEditingService } from '@/server/ai/editing/text/TextEditingService';
import { TextEditRequest } from '@/server/ai/editing/text/text-editing.types';
import { calculateOperationCredits } from '@/server/credits/credits.pricing';
import {
  acquireSynchronousCreditGuard,
  authenticateAndAuthorizeSyncAiRequest,
  type SynchronousCreditGuard,
} from '@/server/credits/synchronous-ai-billing';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * POST /api/ai/editing/text/suggest
 * Generates structured AI text editing suggestions for captions, subtitles, and titles.
 */
export async function POST(req: NextRequest) {
  let creditGuard: SynchronousCreditGuard | null = null;
  try {
    const body: TextEditRequest = await req.json();
    const { projectId, originalText, operation } = body || {};

    if (!projectId) {
      return NextResponse.json(
        { success: false, error: 'Missing projectId.' },
        { status: 400 }
      );
    }

    if (!originalText || typeof originalText !== 'string' || !originalText.trim()) {
      return NextResponse.json(
        { success: false, error: 'Missing or empty originalText.' },
        { status: 400 }
      );
    }

    const validOperations = [
      'proofread',
      'rewrite',
      'shorten',
      'title',
      'alternative_titles',
      'tone',
      'simplify',
      'translate',
    ];

    if (!operation || !validOperations.includes(operation)) {
      return NextResponse.json(
        { success: false, error: `Invalid operation. Supported: ${validOperations.join(', ')}` },
        { status: 400 }
      );
    }

    // 1. Verify Authentication & Project Ownership
    const auth = await authenticateAndAuthorizeSyncAiRequest(req, {
      projectId,
      requireProjectId: true,
    });
    if (!auth.ok) {
      return auth.response;
    }

    // 2. Reserve credits BEFORE paid LLM invocation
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

    // 3. Execute AI Text Editing via Service
    const service = new TextEditingService();
    const result = await service.editExistingText(body);

    await creditGuard.settleVerifiedOnce(requiredCredits, {
      billingBasis: 'fixed_operation_credits',
      subOperation: operation,
      charCountOriginal: result.charCountOriginal,
      charCountProposed: result.charCountProposed,
      tokenTelemetryAvailable: false,
    });

    return NextResponse.json({
      success: true,
      result,
    });
  } catch (err: any) {
    if (creditGuard && !creditGuard.isFinalized()) {
      await creditGuard.releaseOnce(
        req.signal?.aborted ? 'request_cancelled' : 'text_suggest_failed'
      );
    }
    console.error('[text/suggest] Error:', err);
    return NextResponse.json(
      {
        success: false,
        error: err?.message || 'Failed to generate text edit suggestions',
      },
      { status: 500 }
    );
  }
}
