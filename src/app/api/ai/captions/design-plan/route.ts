import { NextRequest, NextResponse } from 'next/server';
import { CaptionDesignService } from '@/server/ai/editing/captions/CaptionDesignService';
import { GenerateCaptionDesignPlanRequest } from '@/server/ai/editing/captions/caption-design.types';
import { calculateOperationCredits } from '@/server/credits/credits.pricing';
import {
  acquireSynchronousCreditGuard,
  authenticateAndAuthorizeSyncAiRequest,
  type SynchronousCreditGuard,
} from '@/server/credits/synchronous-ai-billing';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * POST /api/ai/captions/design-plan
 * Analyzes video caption sequence and produces a cohesive, context-aware visual design plan.
 * TEXT CONTENT IS STRICTLY PRESERVED UNCHANGED.
 */
export async function POST(req: NextRequest) {
  let creditGuard: SynchronousCreditGuard | null = null;
  try {
    const body: GenerateCaptionDesignPlanRequest = await req.json();
    const { projectId, captions } = body || {};

    if (!projectId) {
      return NextResponse.json(
        { success: false, error: 'Missing projectId.' },
        { status: 400 }
      );
    }

    if (!captions || !Array.isArray(captions) || captions.length === 0) {
      return NextResponse.json(
        { success: false, error: 'At least one caption is required to generate a design plan.' },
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

    // 2. Reserve credits BEFORE invoking LLM caption design service
    const requiredCredits = calculateOperationCredits('caption_design_plan');
    const guardRes = await acquireSynchronousCreditGuard({
      userId: auth.userId,
      operation: 'caption_design_plan',
      requiredCredits,
      referenceId: auth.projectId || null,
    });
    if (!guardRes.ok) {
      return guardRes.response;
    }
    creditGuard = guardRes.guard;

    // 3. Generate Design Plan via Service
    const service = new CaptionDesignService();
    const plan = await service.generateDesignPlan(body);

    await creditGuard.settleVerifiedOnce(requiredCredits, {
      billingBasis: 'fixed_operation_credits',
      captionCount: captions.length,
    });

    return NextResponse.json({
      success: true,
      plan,
    });
  } catch (err: any) {
    if (creditGuard && !creditGuard.isFinalized()) {
      await creditGuard.releaseOnce(
        req.signal?.aborted ? 'request_cancelled' : 'caption_design_plan_failed'
      );
    }
    console.error('[captions/design-plan] Error:', err);
    return NextResponse.json(
      {
        success: false,
        error: err?.message || 'Failed to generate caption design plan',
      },
      { status: 500 }
    );
  }
}
