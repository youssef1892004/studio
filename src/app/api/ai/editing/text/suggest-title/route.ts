import { NextRequest, NextResponse } from 'next/server';
import { TextEditingService } from '@/server/ai/editing/text/TextEditingService';
import { GenerateSceneTitleRequest } from '@/server/ai/editing/text/text-editing.types';
import { calculateOperationCredits } from '@/server/credits/credits.pricing';
import {
  acquireSynchronousCreditGuard,
  authenticateAndAuthorizeSyncAiRequest,
  type SynchronousCreditGuard,
} from '@/server/credits/synchronous-ai-billing';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * POST /api/ai/editing/text/suggest-title
 * Generates alternative titles and on-screen text overlays from scene context.
 */
export async function POST(req: NextRequest) {
  let creditGuard: SynchronousCreditGuard | null = null;
  try {
    const body: GenerateSceneTitleRequest = await req.json();
    const { projectId } = body || {};

    if (!projectId) {
      return NextResponse.json(
        { success: false, error: 'Missing projectId.' },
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
    const requiredCredits = calculateOperationCredits('suggest_title');
    const guardRes = await acquireSynchronousCreditGuard({
      userId: auth.userId,
      operation: 'suggest_title',
      requiredCredits,
      referenceId: auth.projectId || null,
    });
    if (!guardRes.ok) {
      return guardRes.response;
    }
    creditGuard = guardRes.guard;

    // 3. Generate Titles via Service
    const service = new TextEditingService();
    const suggestions = await service.generateSceneTitles(body);

    await creditGuard.settleVerifiedOnce(
      suggestions.length > 0 ? requiredCredits : 0,
      {
        billingBasis: 'fixed_operation_credits',
        suggestionCount: suggestions.length,
        tokenTelemetryAvailable: false,
      },
      'empty_title_suggestions'
    );

    return NextResponse.json({
      success: true,
      suggestions,
    });
  } catch (err: any) {
    if (creditGuard && !creditGuard.isFinalized()) {
      await creditGuard.releaseOnce(
        req.signal?.aborted ? 'request_cancelled' : 'suggest_title_failed'
      );
    }
    console.error('[text/suggest-title] Error:', err);
    return NextResponse.json(
      {
        success: false,
        error: err?.message || 'Failed to generate scene title suggestions',
      },
      { status: 500 }
    );
  }
}
