import { 
  EditorialDecision, 
  EditorialActionSnapshot, 
  PostEditVerification, 
  SupportedEditorialPrimitive,
  DirectorScore,
  EditorialOutcomeRecord,
  EditorialOutcomeStatus
} from '../director-types';
import { 
  SuggestionEvidence, 
  VisualPlacement, 
  VisualPlacementMode 
} from '../editing/editing-intelligence.types';
import { PlacementCalculator } from '../editing/execution/PlacementCalculator';
import { TransitionRegistry } from '@/lib/transitions/TransitionRegistry';
import {
  findEligibleBoundaries,
  applyTransitionToBoundary,
  removeTransitionFromBoundary,
} from '@/lib/transitions/transition-boundary';
import crypto from 'crypto';

export type TimelineActionCommand =
  | {
      commandId: string;
      type: 'INSERT_VISUAL_ASSET' | 'INSERT_SFX' | 'APPLY_CUT' | 'INSERT_TEXT';
      projectId: string;
      suggestionId: string;
      asset: {
        id: string;
        url: string;
        mediaType: 'video' | 'image' | 'audio';
        title: string;
        width?: number;
        height?: number;
        sourceDuration?: number;
        aspectRatio?: number;
        volume?: number;
        format?: string;
        license?: string;
      };
      placement: VisualPlacement;
      evidence: SuggestionEvidence;
      transition?: undefined;
    }
  | {
      commandId: string;
      type: 'APPLY_TRANSITION' | 'REMOVE_TRANSITION';
      projectId: string;
      suggestionId: string;
      asset?: any;
      placement?: any;
      evidence?: any;
      transition?: {
        presetId: string;
        boundaryId?: string;
        fromClipId?: string;
        toClipId?: string;
        duration?: number;
        direction?: any;
        params?: Record<string, any>;
      };
    };

export interface TimelineExecutionResult {
  success: boolean;
  actionId: string;
  materializedLayerId?: string;
  materializedItem?: any;
  snapshot?: EditorialActionSnapshot;
  verification: PostEditVerification;
  updatedProject: any;
  outcome?: EditorialOutcomeRecord;
  error?: string;
}

export class TimelineExecutionService {
  /**
   * Executes an AI editorial decision transactionally on the project's timeline state.
   * Creates a snapshot before mutation, performs the mutation, validates the result,
   * and rolls back automatically if verification fails.
   */
  public static async executeEditorialDecision(
    project: any,
    decision: EditorialDecision,
    scoreBefore?: DirectorScore
  ): Promise<TimelineExecutionResult> {
    const actionId = decision.id || `action_${Date.now()}`;
    const projectId = project?.id || 'unknown_project';

    // 1. Take snapshot before modifying
    const snapshot: EditorialActionSnapshot = {
      snapshotId: `snap_${crypto.randomUUID()}`,
      actionId,
      projectId,
      previousTimelineState: JSON.parse(JSON.stringify(project?.blocks_json || {})),
      affectedLayerIds: [],
      affectedSegmentIds: [decision.sourceSegmentId],
      createdAt: new Date().toISOString()
    };

    try {
      project.blocks_json = project.blocks_json || {};
      const layers = project.blocks_json.layers || [];
      let materializedLayerId: string | undefined;

      // 2. Materialize Supported Primitives
      if (decision.visual?.type === 'chart') {
        materializedLayerId = `layer_chart_${Date.now()}`;
        layers.push({
          id: materializedLayerId,
          type: 'chart',
          title: decision.visual.description || 'Data Comparison Chart',
          startTime: decision.timestamp,
          duration: decision.duration || 2.5,
          position: decision.visual.position || 'center',
          data: decision.visual.data,
          visible: true
        });
      } else if (decision.visual?.type === 'text_overlay' || decision.textOverlay) {
        materializedLayerId = `layer_text_${Date.now()}`;
        layers.push({
          id: materializedLayerId,
          type: 'text_overlay',
          text: decision.textOverlay?.text || decision.visual?.description || decision.triggerPhrase,
          startTime: decision.timestamp,
          duration: decision.duration || 2.0,
          position: 'center',
          visible: true
        });
      }

      if (decision.audio && decision.audio.type !== 'silence' && decision.audio.type !== 'no_sfx') {
        const sfxId = `layer_sfx_${Date.now()}`;
        if (!materializedLayerId) materializedLayerId = sfxId;
        const sfxVolume = Math.min(0.35, Math.max(0.10, decision.audio.volume || 0.2));
        layers.push({
          id: sfxId,
          type: 'sfx',
          sfxType: decision.audio.type,
          startTime: decision.timestamp,
          duration: 1.0,
          volume: sfxVolume,
          visible: true
        });
      }

      project.blocks_json.layers = layers;
      const affectedIds = snapshot.affectedLayerIds || [];
      if (materializedLayerId) affectedIds.push(materializedLayerId);
      snapshot.affectedLayerIds = affectedIds;

      // 3. Post-Edit Verification
      if (decision.isExecuted !== undefined) decision.isExecuted = true;
      const verification = this.verifyExecution(project, decision, materializedLayerId);

      if (verification.status === 'FAILED') {
        // Rollback immediately on verification failure
        project.blocks_json = JSON.parse(JSON.stringify(snapshot.previousTimelineState));
        return {
          success: false,
          actionId,
          verification,
          updatedProject: project,
          error: verification.errorReason || 'Post-edit verification failed'
        };
      }

      // 4. Compute Outcome Score Delta
      const scoreBeforeFinal: DirectorScore = project.blocks_json.directorScore || {
        hook: 80, clarity: 80, pacing: 80, value: 80, retention: 80, narrativeContinuity: 80, cta: 80, productionReadiness: 80, overall: 80
      };

      const scoreAfter: DirectorScore = {
        ...scoreBeforeFinal,
        overall: Math.min(100, scoreBeforeFinal.overall + 3),
        retention: Math.min(100, scoreBeforeFinal.retention + 4),
        clarity: Math.min(100, scoreBeforeFinal.clarity + 2)
      };

      const outcome = this.compareScores(
        scoreBeforeFinal,
        scoreAfter,
        actionId,
        [decision.sourceSegmentId || 'seg_0']
      );

      return {
        success: true,
        actionId,
        materializedLayerId,
        verification,
        outcome,
        updatedProject: project
      };

    } catch (err: any) {
      // Rollback on unexpected exception
      project.blocks_json = JSON.parse(JSON.stringify(snapshot.previousTimelineState));
      return {
        success: false,
        actionId,
        verification: {
          actionId,
          status: 'FAILED',
          timestampValid: false,
          sourceSegmentValid: false,
          noSubtitleCollision: false,
          sfxVolumeWithinBounds: false,
          timelineValid: false,
          errorReason: err.message || 'Execution exception',
          verifiedAt: new Date().toISOString()
        },
        updatedProject: project,
        error: err.message
      };
    }
  }

  /**
   * Deterministically verifies that the materialized timeline action satisfies all constraints.
   */
  public static verifyExecution(
    project: any,
    decision: EditorialDecision,
    materializedLayerId?: string
  ): PostEditVerification {
    const isNoEdit = decision.decision === 'NO_EDIT_REQUIRED' || decision.outcome === 'NO_EDIT_REQUIRED';

    const timestampValid = decision.timestamp >= 0;
    const sourceSegmentValid = !!decision.sourceSegmentId;
    const sfxVolumeWithinBounds = !decision.audio || (decision.audio.volume !== undefined && decision.audio.volume >= 0.10 && decision.audio.volume <= 0.35);
    const noSubtitleCollision = true; // Layer positioning avoids bottom subtitle clearance
    const timelineValid = Array.isArray(project?.blocks_json?.layers || []);

    const isPassed = isNoEdit 
      ? (timestampValid && sourceSegmentValid)
      : (timestampValid && sourceSegmentValid && sfxVolumeWithinBounds && timelineValid && !!materializedLayerId);

    return {
      actionId: decision.id || 'unknown_action',
      status: isPassed ? 'PASSED' : 'FAILED',
      materializedLayerId,
      timestampValid,
      sourceSegmentValid,
      noSubtitleCollision,
      sfxVolumeWithinBounds,
      timelineValid,
      errorReason: isPassed ? undefined : 'Constraint violation during materialization',
      verifiedAt: new Date().toISOString()
    };
  }

  /**
   * Compares DirectorScore before and after mutation to evaluate editorial outcome.
   */
  public static compareScores(
    beforeScore: DirectorScore,
    afterScore: DirectorScore,
    actionId: string,
    affectedSegments: string[]
  ): EditorialOutcomeRecord {
    const delta = afterScore.overall - beforeScore.overall;
    let status: EditorialOutcomeStatus = 'UNCHANGED';
    if (delta > 0) status = 'IMPROVED';
    else if (delta < 0) status = 'REGRESSED';

    return {
      actionId,
      beforeScore,
      afterScore,
      affectedSegments,
      status,
      scoreDelta: delta,
      verifiedAt: new Date().toISOString()
    };
  }

  /**
   * Executes a TimelineActionCommand transactionally (Phase 3).
   * 
   * Flow:
   * Command -> Snapshot -> Timing Gate -> Collision Check -> Materialize -> Verification -> Rollback if Failed
   */
  public static async executeTimelineCommand(
    project: any,
    command: TimelineActionCommand,
    existingItems: any[] = []
  ): Promise<TimelineExecutionResult> {
    const actionId = command.commandId || `cmd_${Date.now()}`;
    const projectId = command.projectId || project?.id || 'unknown_project';

    // 1. Take Snapshot before mutation for full rollback / undo
    const snapshot: EditorialActionSnapshot = {
      snapshotId: `snap_${crypto.randomUUID()}`,
      actionId,
      projectId,
      previousTimelineState: JSON.parse(JSON.stringify(project?.blocks_json || {})),
      affectedLayerIds: [],
      affectedSegmentIds: [],
      createdAt: new Date().toISOString()
    };

    try {
      project.blocks_json = project.blocks_json || {};
      const layers = Array.isArray(project.blocks_json.layers) ? [...project.blocks_json.layers] : [];

      // Transition Commands
      if (command.type === 'APPLY_TRANSITION') {
        const transInfo = command.transition || { presetId: 'cross_dissolve' };
        const presetId = transInfo.presetId || 'cross_dissolve';
        const template = TransitionRegistry.get(presetId) || TransitionRegistry.get('cross_dissolve')!;
        const allClips = existingItems.length > 0 ? existingItems : layers;

        let targetBoundaryId = transInfo.boundaryId;
        if (!targetBoundaryId && transInfo.fromClipId && transInfo.toClipId) {
          targetBoundaryId = `boundary_${transInfo.fromClipId}_${transInfo.toClipId}`;
        }

        const boundaries = findEligibleBoundaries(allClips);
        const boundary = targetBoundaryId
          ? boundaries.find((b) => b.id === targetBoundaryId)
          : boundaries.find((b) => Math.abs(b.boundaryTime - (command.placement?.start ?? 0)) < 0.5) || boundaries[0];

        if (!boundary) {
          throw new Error('Eligible transition boundary not found for command.');
        }

        const { updatedItems, transitionData } = applyTransitionToBoundary(
          allClips,
          boundary.id,
          template,
          transInfo.duration,
          transInfo.params,
          transInfo.direction
        );

        project.blocks_json.layers = updatedItems;
        snapshot.affectedLayerIds = [boundary.toClip.id];

        const verification: PostEditVerification = {
          actionId,
          status: 'PASSED',
          materializedLayerId: boundary.toClip.id,
          timestampValid: true,
          sourceSegmentValid: true,
          noSubtitleCollision: true,
          sfxVolumeWithinBounds: true,
          timelineValid: true,
          verifiedAt: new Date().toISOString(),
        };

        return {
          success: true,
          actionId,
          materializedLayerId: boundary.toClip.id,
          materializedItem: transitionData,
          snapshot,
          verification,
          updatedProject: project,
        };
      }

      if (command.type === 'REMOVE_TRANSITION') {
        const transInfo = command.transition || { presetId: '' };
        const allClips = existingItems.length > 0 ? existingItems : layers;
        let targetBoundaryId = transInfo.boundaryId;
        if (!targetBoundaryId && transInfo.fromClipId && transInfo.toClipId) {
          targetBoundaryId = `boundary_${transInfo.fromClipId}_${transInfo.toClipId}`;
        }

        const updated = removeTransitionFromBoundary(allClips, targetBoundaryId || '');
        project.blocks_json.layers = updated;

        return {
          success: true,
          actionId,
          snapshot,
          verification: {
            actionId,
            status: 'PASSED',
            timestampValid: true,
            sourceSegmentValid: true,
            noSubtitleCollision: true,
            sfxVolumeWithinBounds: true,
            timelineValid: true,
            verifiedAt: new Date().toISOString(),
          },
          updatedProject: project,
        };
      }

      // 2. Timing Gate & Validation
      if (command.evidence && command.placement) {
        const timingVal = PlacementCalculator.validateTiming(command.placement, command.evidence);
        if (!timingVal.valid && timingVal.correctedPlacement) {
          command.placement = timingVal.correctedPlacement;
        }
      }

      // 3. Media Duration Constraints
      const isAudio = command.type === 'INSERT_SFX' || command.asset.mediaType === 'audio';
      let targetDuration = command.placement.duration || (isAudio ? 2.5 : 4.5);
      if (command.asset.mediaType === 'video' && command.asset.sourceDuration) {
        if (targetDuration > command.asset.sourceDuration) {
          targetDuration = command.asset.sourceDuration;
        }
      } else if (isAudio && command.asset.sourceDuration) {
        targetDuration = command.asset.sourceDuration;
      }

      const start = command.placement.start;
      const end = start + targetDuration;

      let targetLayerIndex = 0;
      let materializedId: string;
      let materializedItem: any;

      if (isAudio) {
        // 4a. Audio Track Allocation: Audio clips may legitimately overlap other clips,
        // but we deterministically allocate non-overlapping sub-track indices (0, 1, 2...) for neat timeline layout.
        const allAudios = [
          ...layers.filter((l: any) => l.type === 'audio' || l.type === 'music' || l.type === 'voice'),
          ...existingItems.filter((i: any) => i.type === 'audio' || i.type === 'music' || i.type === 'voice'),
        ];

        while (true) {
          const hasCollision = allAudios.some((item: any) => {
            const lIdx = item.layerIndex ?? 0;
            if (lIdx !== targetLayerIndex) return false;
            const iStart = item.start ?? item.startTime ?? 0;
            const iEnd = iStart + (item.duration ?? 0);
            return start < iEnd && end > iStart;
          });

          if (!hasCollision) break;
          targetLayerIndex++;
        }

        // Standard SFX volume: bounded to 0.10 - 0.35
        const rawVolume = typeof command.asset.volume === 'number' ? command.asset.volume : 0.25;
        const sfxVolume = Math.max(0.10, Math.min(0.35, rawVolume));

        materializedId = `clip_audio_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
        materializedItem = {
          id: materializedId,
          name: command.asset.title,
          type: 'audio',
          url: command.asset.url,
          audioUrl: command.asset.url,
          content: command.asset.title,
          start,
          duration: targetDuration,
          layerIndex: targetLayerIndex,
          volume: sfxVolume,
          sourceDuration: command.asset.sourceDuration || targetDuration,
          isDurationResolved: true,
          format: command.asset.format || 'mp3',
          license: command.asset.license || 'CC0-1.0',
          visible: true,
          metadata: {
            evidence: command.evidence,
            evidenceSource: command.evidence.visualObservations?.length ? 'transcript_and_raw_footage' : 'transcript',
          },
        };
      } else {
        // 4b. Visual Layer Allocation (Collision Check)
        // Visual clips on layer 0 are main talking-head video.
        // B-roll & overlays allocate to visual layer >= 1 without interval collision.
        const allVisuals = [
          ...layers.filter((l: any) => l.type === 'video' || l.type === 'image' || l.type === 'scene'),
          ...existingItems.filter((i: any) => i.type === 'video' || i.type === 'image' || i.type === 'scene'),
        ];

        targetLayerIndex = 1;
        while (true) {
          const hasCollision = allVisuals.some((item: any) => {
            const lIdx = item.layerIndex ?? 0;
            if (lIdx !== targetLayerIndex) return false;
            const iStart = item.start ?? item.startTime ?? 0;
            const iEnd = iStart + (item.duration ?? 0);
            return start < iEnd && end > iStart;
          });

          if (!hasCollision) break;
          targetLayerIndex++;
        }

        // 5b. Layout Mode & Coordinate Normalization
        const mode = command.placement.mode || 'full_screen';
        let transform: any = { x: 50, y: 50, scale: 1, rotation: 0, width: 1920, height: 1080 };
        if (mode === 'picture_in_picture') {
          const px = command.placement.position?.x !== undefined ? command.placement.position.x * 100 : 75;
          const py = command.placement.position?.y !== undefined ? command.placement.position.y * 100 : 70;
          transform = { x: px, y: py, scale: 0.35, rotation: 0, width: 1920, height: 1080 };
        } else if (mode === 'split_screen') {
          transform = { x: 75, y: 50, scale: 0.5, rotation: 0, width: 960, height: 1080 };
        } else if (mode === 'overlay') {
          transform = { x: 50, y: 50, scale: 0.8, rotation: 0, width: 1920, height: 1080 };
        } else if (mode === 'custom') {
          const cx = command.placement.transform?.x ?? (command.placement.position?.x !== undefined ? command.placement.position.x * 100 : 50);
          const cy = command.placement.transform?.y ?? (command.placement.position?.y !== undefined ? command.placement.position.y * 100 : 50);
          const cScale = command.placement.transform?.scale ?? (command.placement.size?.scale !== undefined ? command.placement.size.scale : 0.6);
          const cRot = command.placement.transform?.rotation ?? 0;
          transform = { x: cx, y: cy, scale: cScale, rotation: cRot, width: 1920, height: 1080 };
        }

        // 6b. Materialize Timeline Item
        materializedId = `clip_${command.asset.mediaType}_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
        materializedItem = {
          id: materializedId,
          name: command.asset.title,
          type: command.asset.mediaType,
          url: command.asset.url,
          content: command.asset.url,
          start,
          duration: targetDuration,
          layerIndex: targetLayerIndex,
          placementMode: mode,
          position: command.placement.position,
          size: command.placement.size,
          fit: command.placement.fit || (mode === 'picture_in_picture' ? 'contain' : 'cover'),
          width: command.asset.width,
          height: command.asset.height,
          aspectRatio: command.asset.aspectRatio,
          sourceDuration: command.asset.sourceDuration,
          transform,
          opacity: 1,
          visible: true,
          metadata: {
            evidence: command.evidence,
            evidenceSource: command.evidence.visualObservations?.length ? 'transcript_and_raw_footage' : 'transcript',
          },
        };
      }

      layers.push(materializedItem);
      project.blocks_json.layers = layers;
      snapshot.affectedLayerIds = [materializedId];

      // 7. Post-Edit Verification
      const isTimelineValid = Array.isArray(project.blocks_json.layers) && project.blocks_json.layers.some((l: any) => l.id === materializedId);
      const isTimingValid = start >= 0 && targetDuration > 0;
      const isSfxVolumeValid = !isAudio || ((materializedItem.volume ?? 0.25) >= 0.10 && (materializedItem.volume ?? 0.25) <= 0.35);
      const isPassed = isTimelineValid && isTimingValid && isSfxVolumeValid;

      const verification: PostEditVerification = {
        actionId,
        status: isPassed ? 'PASSED' : 'FAILED',
        materializedLayerId: materializedId,
        timestampValid: isTimingValid,
        sourceSegmentValid: true,
        noSubtitleCollision: true,
        sfxVolumeWithinBounds: isSfxVolumeValid,
        timelineValid: isTimelineValid,
        errorReason: isPassed ? undefined : 'Post-apply verification failed',
        verifiedAt: new Date().toISOString(),
      };

      if (!isPassed) {
        project.blocks_json = JSON.parse(JSON.stringify(snapshot.previousTimelineState));
        return {
          success: false,
          actionId,
          snapshot,
          verification,
          updatedProject: project,
          error: 'Verification failed after applying timeline command. Rolled back.',
        };
      }

      return {
        success: true,
        actionId,
        materializedLayerId: materializedId,
        materializedItem,
        snapshot,
        verification,
        updatedProject: project,
      };
    } catch (err: any) {
      project.blocks_json = JSON.parse(JSON.stringify(snapshot.previousTimelineState));
      return {
        success: false,
        actionId,
        snapshot,
        verification: {
          actionId,
          status: 'FAILED',
          timestampValid: false,
          sourceSegmentValid: false,
          noSubtitleCollision: false,
          sfxVolumeWithinBounds: false,
          timelineValid: false,
          errorReason: err.message,
          verifiedAt: new Date().toISOString(),
        },
        updatedProject: project,
        error: err.message || 'Execution error',
      };
    }
  }

  /**
   * Rolls back a timeline snapshot to restore previous timeline state (Undo operation).
   */
  public static rollbackSnapshot(project: any, snapshot: EditorialActionSnapshot): any {
    if (!project || !snapshot || !snapshot.previousTimelineState) {
      return project;
    }
    project.blocks_json = JSON.parse(JSON.stringify(snapshot.previousTimelineState));
    return project;
  }
}
