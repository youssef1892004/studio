import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { 
  TimelineExecutionService, 
  TimelineActionCommand 
} from '@/server/ai/execution/TimelineExecutionService';
import { 
  EditSuggestion, 
  VisualPlacement, 
  VisualPlacementMode 
} from '@/server/ai/editing/editing-intelligence.types';
import { RankedStockCandidate } from '@/server/ai/editing/search/stock-candidate.types';
import crypto from 'crypto';

export const runtime = 'nodejs';

/**
 * POST /api/ai/editing/apply-suggestion
 * Applies an AI editing suggestion candidate to the Timeline transactionally (Phase 3).
 * 
 * Flow:
 * Selected Candidate -> Validate -> Prepare Asset -> Create TimelineActionCommand ->
 * Timeline validation -> Collision check -> TimelineExecutionService -> Apply -> Snapshot / Undo
 */
export async function POST(req: NextRequest) {
  try {
    const userId = getUserId(req);
    if (!userId && process.env.NODE_ENV === 'production') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { 
      projectId, 
      suggestion, 
      candidate, 
      placementMode,
      project = {},
      existingItems = [] 
    } = body;

    if (!projectId || !suggestion || !candidate) {
      return NextResponse.json(
        { success: false, error: 'Missing required fields: projectId, suggestion, and candidate are required.' },
        { status: 400 }
      );
    }

    const sug = suggestion as EditSuggestion;
    const cand = candidate as RankedStockCandidate;

    // 1. Prepare asset details
    const mediaType = cand.item.mediaType === 'image' ? 'image' : 'video';
    const assetUrl = cand.item.downloadUrl || cand.item.previewUrl;
    if (!assetUrl) {
      return NextResponse.json(
        { success: false, error: 'Candidate has no valid media URL.' },
        { status: 400 }
      );
    }

    // 2. Resolve placement with optional mode override from preview
    const finalMode: VisualPlacementMode = placementMode || sug.placement?.mode || 'full_screen';
    const placement: VisualPlacement = {
      ...(sug.placement || {
        start: sug.start,
        duration: sug.duration,
        mode: finalMode,
      }),
      mode: finalMode,
      ...(body.customTransform ? { transform: body.customTransform } : {}),
      ...(body.position ? { position: body.position } : {}),
      ...(body.size ? { size: body.size } : {}),
    };

    // 3. Create TimelineActionCommand
    const commandId = `cmd_apply_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const command: TimelineActionCommand = {
      commandId,
      type: 'INSERT_VISUAL_ASSET',
      projectId,
      suggestionId: sug.id,
      asset: {
        id: cand.item.id,
        url: assetUrl,
        mediaType,
        title: cand.item.title,
        width: cand.item.width || 1920,
        height: cand.item.height || 1080,
        sourceDuration: cand.item.duration,
        aspectRatio: cand.item.aspectRatio || 1.778,
      },
      placement,
      evidence: sug.evidence || {
        start: sug.start,
        end: sug.start + sug.duration,
        text: sug.intent,
        matchedConcept: sug.intent,
      },
    };

    // 4. Execute Transactionally through TimelineExecutionService (Collision check + Snapshot + Verification)
    const execResult = await TimelineExecutionService.executeTimelineCommand(
      project,
      command,
      existingItems
    );

    if (!execResult.success) {
      return NextResponse.json({
        success: false,
        error: execResult.error || 'Failed to apply suggestion to timeline',
        verification: execResult.verification,
      }, { status: 422 });
    }

    return NextResponse.json({
      success: true,
      commandId: execResult.actionId,
      materializedLayerId: execResult.materializedLayerId,
      materializedItem: execResult.materializedItem,
      snapshot: execResult.snapshot,
      updatedProject: execResult.updatedProject,
      verification: execResult.verification,
    });

  } catch (err: any) {
    console.error('[/api/ai/editing/apply-suggestion] Error applying suggestion:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Internal server error applying suggestion' },
      { status: 500 }
    );
  }
}
