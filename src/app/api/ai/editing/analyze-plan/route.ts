import { NextRequest, NextResponse } from 'next/server';
import { EditPlanGenerator } from '@/server/ai/editing/planner/EditPlanGenerator';
import { AnalyzePlanRequest, AnalyzePlanResponse } from '@/server/ai/editing/editing-intelligence.types';
import { calculateOperationCredits } from '@/server/credits/credits.pricing';
import {
  acquireSynchronousCreditGuard,
  authenticateAndAuthorizeSyncAiRequest,
  type SynchronousCreditGuard,
} from '@/server/credits/synchronous-ai-billing';

/**
 * POST /api/ai/editing/analyze-plan
 * Generates an intelligence-driven EditPlan for a Muejam Studio project (Phase 1).
 */
export async function POST(req: NextRequest) {
  let creditGuard: SynchronousCreditGuard | null = null;
  try {
    const body = (await req.json()) as AnalyzePlanRequest;
    const { projectId, mode = 'suggest', density = 'balanced', project, videoTrackItems = [] } = body;
    const targetProjectId = projectId || project?.id;

    if (!targetProjectId) {
      return NextResponse.json(
        { success: false, error: 'Missing projectId or project in request body' },
        { status: 400 }
      );
    }

    // Phase 1 Scope Guard: Only 'suggest' mode is permitted
    if (mode !== 'suggest') {
      return NextResponse.json(
        {
          success: false,
          error: 'Phase 1 only supports mode="suggest". Direct timeline execution arrives in Phase 2.',
        },
        { status: 400 }
      );
    }

    // 1. Authenticate & verify project ownership
    const auth = await authenticateAndAuthorizeSyncAiRequest(req, {
      projectId: targetProjectId,
      requireProjectId: true,
    });
    if (!auth.ok) {
      return auth.response;
    }

    // 2. Reserve the existing fixed analysis operation when transcript LLM or
    // requested raw-footage vision may run; settle zero if neither actually runs.
    const willAttemptLlm = Boolean(
      Array.isArray(body.transcriptSegments) &&
        body.transcriptSegments.length > 0 &&
        typeof body.transcriptText === 'string' &&
        body.transcriptText.trim().length > 15
    );
    const willAttemptVision = body.includeVisualEvidence === true;
    const requiredCredits = calculateOperationCredits('analyze_transcript');

    if (willAttemptLlm || willAttemptVision) {
      const guardRes = await acquireSynchronousCreditGuard({
        userId: auth.userId,
        operation: 'analyze_transcript',
        requiredCredits,
        referenceId: auth.projectId || null,
      });
      if (!guardRes.ok) {
        return guardRes.response;
      }
      creditGuard = guardRes.guard;
    }

    // 3. Generate deterministic and LLM-assisted EditPlan
    const plan = (await EditPlanGenerator.generatePlan({
      projectId: targetProjectId,
      density,
      project: project || { id: targetProjectId },
      videoTrackItems,
      transcriptText: body.transcriptText,
      transcriptSegments: body.transcriptSegments,
      includeVisualEvidence: body.includeVisualEvidence,
    })) as AnalyzePlanResponse['plan'] & { _usedLlm?: boolean };

    if (creditGuard) {
      const verifiedCredits = plan._usedLlm || plan.visualAnalysis?.status === 'analyzed' ? requiredCredits : 0;
      await creditGuard.settleVerifiedOnce(
        verifiedCredits,
        {
          billingBasis: 'fixed_operation_credits',
          windowsProcessed: plan.coverageReport?.analysisWindowsProcessed ?? 0,
          visualFramesAnalyzed: plan.visualAnalysis?.observations?.length ?? 0,
        },
        'deterministic_fallback_used_zero_llm_cost'
      );
    }

    const response: AnalyzePlanResponse = {
      success: true,
      plan,
    };

    return NextResponse.json(response);
  } catch (err: any) {
    if (creditGuard && !creditGuard.isFinalized()) {
      await creditGuard.releaseOnce(
        req.signal?.aborted ? 'request_cancelled' : 'analyze_plan_failed'
      );
    }
    console.error('[/api/ai/editing/analyze-plan] Error generating edit plan:', err);
    return NextResponse.json(
      {
        success: false,
        error: err?.message || 'Failed to analyze project and generate edit plan',
      },
      { status: 500 }
    );
  }
}
