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
    // Handle Transition Suggestion
    if (sug.type === 'transition') {
      const transPreset = sug.transitionPreset || {
        presetId: 'cross_dissolve',
        name: 'Cross Dissolve',
        duration: sug.duration || 0.5,
      };

      const commandId = `cmd_trans_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const command: TimelineActionCommand = {
        commandId,
        type: 'APPLY_TRANSITION',
        projectId,
        suggestionId: sug.id,
        transition: {
          presetId: transPreset.presetId,
          duration: transPreset.duration || sug.duration || 0.5,
          direction: transPreset.direction || 'left',
          params: {},
        },
        placement: {
          start: sug.start,
          duration: transPreset.duration || sug.duration || 0.5,
          mode: 'overlay',
        },
      };

      const execResult = await TimelineExecutionService.executeTimelineCommand(
        project,
        command,
        existingItems
      );

      return NextResponse.json({
        success: execResult.success,
        actionId: execResult.actionId,
        materializedLayerId: execResult.materializedLayerId,
        materializedItem: execResult.materializedItem,
        snapshot: execResult.snapshot,
        verification: execResult.verification,
        updatedProject: execResult.updatedProject,
        error: execResult.error,
      });
    }

    const isAudio = (candidate as any).provider === 'sfxmint' || 
      (candidate as any).item?.mediaType === 'audio' || 
      (candidate as any).format !== undefined ||
      sug.type === 'sound_effect';

    // 1. Prepare asset details
    let mediaType: 'image' | 'video' | 'audio' = 'video';
    let assetUrl = '';
    let assetTitle = '';
    let sourceDuration: number | undefined;
    let assetId = '';
    let format = 'mp3';
    let license = 'CC0-1.0';

    if (isAudio) {
      mediaType = 'audio';
      assetUrl = (candidate as any).downloadUrl || (candidate as any).previewUrl || (candidate as any).item?.downloadUrl || (candidate as any).item?.previewUrl || '';
      assetTitle = (candidate as any).title || (candidate as any).item?.title || 'Sound Effect';
      sourceDuration = (candidate as any).duration || (candidate as any).item?.duration || 2.5;
      assetId = (candidate as any).id || (candidate as any).item?.id || `sfx_${Date.now()}`;
      format = (candidate as any).format || 'mp3';
      license = (candidate as any).license || 'CC0-1.0';
    } else {
      const cand = candidate as RankedStockCandidate;
      mediaType = cand.item.mediaType === 'image' ? 'image' : 'video';
      assetUrl = cand.item.downloadUrl || cand.item.previewUrl || '';
      assetTitle = cand.item.title;
      sourceDuration = cand.item.duration;
      assetId = cand.item.id;
    }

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
        duration: isAudio ? (sourceDuration || sug.duration || 2.5) : sug.duration,
        mode: finalMode,
      }),
      duration: isAudio ? (sourceDuration || sug.placement?.duration || sug.duration || 2.5) : (sug.placement?.duration || sug.duration || 4.5),
      mode: finalMode,
      ...(body.customTransform ? { transform: body.customTransform } : {}),
      ...(body.position ? { position: body.position } : {}),
      ...(body.size ? { size: body.size } : {}),
    };

    // 3. Create TimelineActionCommand
    const commandId = `cmd_apply_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const command: TimelineActionCommand = {
      commandId,
      type: isAudio ? 'INSERT_SFX' : 'INSERT_VISUAL_ASSET',
      projectId,
      suggestionId: sug.id,
      asset: {
        id: assetId,
        url: assetUrl,
        mediaType,
        title: assetTitle,
        width: !isAudio ? ((candidate as any).item?.width || 1920) : undefined,
        height: !isAudio ? ((candidate as any).item?.height || 1080) : undefined,
        sourceDuration,
        aspectRatio: !isAudio ? ((candidate as any).item?.aspectRatio || 1.778) : undefined,
        volume: isAudio ? 0.25 : undefined,
        format,
        license,
      },
      placement,
      evidence: sug.evidence || {
        start: sug.start,
        end: sug.start + (placement.duration || 2.5),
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
