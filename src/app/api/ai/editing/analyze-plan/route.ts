import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { EditPlanGenerator } from '@/server/ai/editing/planner/EditPlanGenerator';
import { AnalyzePlanRequest, AnalyzePlanResponse } from '@/server/ai/editing/editing-intelligence.types';

/**
 * POST /api/ai/editing/analyze-plan
 * Generates an intelligence-driven EditPlan for a Muejam Studio project (Phase 1).
 * 
 * Contract:
 * - mode: 'suggest' (strict, no auto-mutation)
 * - density: 'minimal' | 'balanced' | 'dynamic'
 */
export async function POST(req: NextRequest) {
  try {
    const userId = getUserId(req);
    // In production, require authenticated user; allow dev environments to pass
    if (!userId && process.env.NODE_ENV === 'production') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = (await req.json()) as AnalyzePlanRequest;
    const { projectId, mode = 'suggest', density = 'balanced', project, videoTrackItems = [] } = body;

    if (!projectId && !project?.id) {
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
          error: 'Phase 1 only supports mode="suggest". Direct timeline execution arrives in Phase 2.' 
        },
        { status: 400 }
      );
    }

    // Generate deterministic and LLM-assisted EditPlan
    const plan = await EditPlanGenerator.generatePlan({
      projectId: projectId || project?.id,
      density,
      project: project || { id: projectId },
      videoTrackItems,
      transcriptText: body.transcriptText,
      transcriptSegments: body.transcriptSegments,
    });

    const response: AnalyzePlanResponse = {
      success: true,
      plan,
    };

    return NextResponse.json(response);
  } catch (err: any) {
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
