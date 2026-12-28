import type { TimelineItem } from '@/lib/types';
import type {
  CreativeProductionPlan,
  CreativeScenePlan,
  SceneContinuityBridge,
} from '@/lib/creative-brain/types';
import type { CompiledCreativeProject } from '@/lib/creative-brain/compiler/types';
import type { GeneratedDirectorPlan, GeneratedDirectorScene } from '@/server/ai/director/SceneDirectorService';

export const CREATIVE_PLAN_CONTRACT_VERSION = '1.0.0' as const;

export type CreativePlanSource = 'creative_brain' | 'scene_director' | 'raw_footage';
export type CreativeAssetOrigin =
  | 'uploaded_footage'
  | 'stock'
  | 'generated'
  | 'voice'
  | 'sfx'
  | 'music'
  | 'procedural'
  | 'unknown';

export interface CreativePlanDirection {
  creativeIntent: string | null;
  targetAudience: string | null;
  narrativeArc: string | null;
  pacingStrategy: string | null;
  emotionalProgression: string[] | null;
  visualDiversityStrategy: string | null;
  rationale: string | null;
}

export interface CreativeAssetDecision {
  decisionId: string;
  sceneId: string | null;
  assetType: string;
  selectedAssetId: string | null;
  origin: CreativeAssetOrigin;
  status: 'planned' | 'selected' | 'resolved' | 'unresolved' | 'unknown';
  rationale: string | null;
  provider: string | null;
  providerAssetId: string | null;
  sourceReference: string | null;
  license: string | null;
}

export interface CreativeTimelineItemReference {
  timelineItemId: string;
  startSec: number;
  durationSec: number;
  layerId: string | null;
  layerIndex: number | null;
  sourceStartSec: number | null;
  sourceEndSec: number | null;
}

export interface CreativeTimelineMapping {
  sceneId: string;
  items: CreativeTimelineItemReference[];
}

export interface CreativePlanSceneInstruction {
  sceneId: string;
  narrativeBeatId: string;
  beatRelationship: string | null;
  purpose: string | null;
  coreMessage: string | null;
  creativeRationale: string | null;
  visualConcept: string | null;
  durationSec: number | null;
  durationRationale: string | null;
  shotContinuity: string | null;
  continuityBridge?: SceneContinuityBridge | null;
  movementInstructions: string | null;
  transition: string | null;
  assetDecisionIds: string[];
  timelineMapping: CreativeTimelineMapping | null;
  groundingEvidence?: {
    transcriptSpans: Array<{ startSec: number; endSec: number; text: string }>;
    visualObservations: Array<{
      observationId: string;
      assetId: string;
      sourceReference: string;
      sourceTimeSec: number;
      timelineTimeSec: number;
      description: string;
      confidence: number;
    }>;
  };
}

export interface CreativePlanContract {
  contractVersion: typeof CREATIVE_PLAN_CONTRACT_VERSION;
  source: CreativePlanSource;
  sourcePlanId: string;
  direction: CreativePlanDirection;
  scenes: CreativePlanSceneInstruction[];
  assetDecisions: CreativeAssetDecision[];
  timelineItemIds: string[];
}

export interface CreativePlanContractValidation {
  valid: boolean;
  errors: Array<{ code: string; path: string; message: string }>;
  warnings: Array<{ code: string; path: string; message: string }>;
}

export interface CreativePlanContractResult {
  contract: CreativePlanContract;
  validation: CreativePlanContractValidation;
}

function clean(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function mapTimelineItem(item: TimelineItem): CreativeTimelineItemReference {
  return {
    timelineItemId: item.id,
    startSec: Number.isFinite(item.start) ? item.start : 0,
    durationSec: Number.isFinite(item.duration) ? item.duration : 0,
    layerId: item.layerId || null,
    layerIndex: Number.isFinite(item.layerIndex) ? item.layerIndex! : null,
    sourceStartSec: Number.isFinite(item.mediaStartOffset)
      ? item.mediaStartOffset!
      : Number.isFinite(item.trimStart) ? item.trimStart! : null,
    sourceEndSec: Number.isFinite(item.trimEnd) ? item.trimEnd! : null,
  };
}

function makeTimelineMapping(
  sceneId: string,
  items: TimelineItem[],
  sceneItems?: TimelineItem[]
): CreativeTimelineMapping | null {
  const matches = sceneItems || items.filter((item) => item.sceneId === sceneId);
  if (!matches.length) return null;
  return {
    sceneId,
    items: matches.map(mapTimelineItem),
  };
}

function validateContract(contract: CreativePlanContract): CreativePlanContractValidation {
  const errors: CreativePlanContractValidation['errors'] = [];
  const warnings: CreativePlanContractValidation['warnings'] = [];
  const sceneIds = new Set<string>();
  const itemIds = new Set(contract.timelineItemIds);
  const assetDecisionIds = new Set<string>();
  if (itemIds.size !== contract.timelineItemIds.length) {
    errors.push({ code: 'duplicate_timeline_item_id', path: 'timelineItemIds', message: 'Timeline item IDs must be unique.' });
  }

  if (!contract.sourcePlanId) errors.push({ code: 'missing_plan_id', path: 'sourcePlanId', message: 'A source plan ID is required.' });
  if (!Array.isArray(contract.scenes)) errors.push({ code: 'missing_scenes', path: 'scenes', message: 'Scenes must be an array.' });
  if (!contract.direction.creativeIntent) warnings.push({ code: 'legacy_direction_unavailable', path: 'direction.creativeIntent', message: 'Creative intent is unavailable in the source plan.' });

  for (const [index, scene] of contract.scenes.entries()) {
    const path = `scenes[${index}]`;
    if (!scene.sceneId.trim()) {
      errors.push({ code: 'missing_scene_id', path: `${path}.sceneId`, message: 'Scene ID is required.' });
    } else if (sceneIds.has(scene.sceneId)) {
      errors.push({ code: 'duplicate_scene_id', path: `${path}.sceneId`, message: `Duplicate scene ID "${scene.sceneId}".` });
    } else {
      sceneIds.add(scene.sceneId);
    }
    if (scene.durationSec !== null && (!Number.isFinite(scene.durationSec) || scene.durationSec < 0)) {
      errors.push({ code: 'invalid_duration', path: `${path}.durationSec`, message: 'Scene duration must be a finite non-negative number or null.' });
    }
    if (!scene.purpose) warnings.push({ code: 'missing_legacy_rationale', path: `${path}.purpose`, message: 'Legacy scene purpose is unavailable.' });
    if (scene.durationRationale === null) warnings.push({ code: 'missing_legacy_rationale', path: `${path}.durationRationale`, message: 'Legacy duration rationale is unavailable.' });
    if (scene.durationSec === null) warnings.push({ code: 'missing_legacy_timing', path: `${path}.durationSec`, message: 'Legacy scene timing is unavailable.' });
    if (!scene.timelineMapping) warnings.push({ code: 'timeline_mapping_unavailable', path: `${path}.timelineMapping`, message: 'No compiled Native Timeline mapping is available yet.' });
    if (scene.timelineMapping) {
      if (scene.timelineMapping.sceneId !== scene.sceneId) {
        errors.push({ code: 'timeline_scene_mismatch', path: `${path}.timelineMapping.sceneId`, message: 'Timeline mapping belongs to a different scene.' });
      }
      for (const [itemIndex, item] of scene.timelineMapping.items.entries()) {
        if (!item.timelineItemId || !itemIds.has(item.timelineItemId)) {
          errors.push({ code: 'broken_timeline_reference', path: `${path}.timelineMapping.items[${itemIndex}]`, message: 'Timeline item is not present in the contract item index.' });
        }
      }
    }
  }

  for (const [index, asset] of contract.assetDecisions.entries()) {
    if (assetDecisionIds.has(asset.decisionId)) {
      errors.push({ code: 'duplicate_asset_decision_id', path: `assetDecisions[${index}].decisionId`, message: `Duplicate asset decision ID "${asset.decisionId}".` });
    }
    assetDecisionIds.add(asset.decisionId);
    if (asset.sceneId && !sceneIds.has(asset.sceneId)) {
      errors.push({ code: 'broken_asset_scene_reference', path: `assetDecisions[${index}].sceneId`, message: `Asset decision references unknown scene "${asset.sceneId}".` });
    }
  }
  for (const [index, scene] of contract.scenes.entries()) {
    for (const decisionId of scene.assetDecisionIds) {
      if (!contract.assetDecisions.some((decision) => decision.decisionId === decisionId && decision.sceneId === scene.sceneId)) {
        errors.push({ code: 'broken_scene_asset_reference', path: `scenes[${index}].assetDecisionIds`, message: `Asset decision "${decisionId}" is missing or linked to another scene.` });
      }
    }
  }
  return { valid: errors.length === 0, errors, warnings };
}

function finalize(contract: CreativePlanContract): CreativePlanContractResult {
  return { contract, validation: validateContract(contract) };
}

export interface NormalizeCreativeBrainPlanOptions {
  appliedTimelineItems?: TimelineItem[];
  appliedScenes?: Array<{
    sceneId: string;
    timelineItemIds?: string[];
    start?: number;
    duration?: number;
  }>;
  assetStatusOverrides?: Record<string, CreativeAssetDecision['status']>;
  assetSourceOverrides?: Record<string, string>;
}

function mapCreativeBrainAssetDecisions(
  scene: CreativeScenePlan,
  compiled?: CompiledCreativeProject,
  options?: NormalizeCreativeBrainPlanOptions
): CreativeAssetDecision[] {
  const bindings = compiled?.scenes.find((candidate) => candidate.sceneId === scene.sceneId)?.assetBindings || [];
  return (scene.requiredAssets || []).map((requirement) => {
    const decisionId = `${scene.sceneId}:${requirement.assetRequirementId}`;
    const binding = bindings.find((candidate) => candidate.assetRequirementId === requirement.assetRequirementId);
    const origin: CreativeAssetOrigin = requirement.assetKind === 'voiceover' ? 'voice'
      : requirement.assetKind === 'music_stem' ? 'music'
      : requirement.assetKind === 'sfx' ? 'sfx'
      : requirement.matchedUserAssetId || binding?.matchedUserAssetId ? 'uploaded_footage'
      : binding?.provider ? 'stock'
      : binding?.resolutionMode === 'procedural_vector_substrate' || binding?.resolutionMode === 'native_motion_primitive' ? 'procedural'
      : binding?.generationPrompt ? 'generated'
      : 'unknown';
    const overrideStatus = options?.assetStatusOverrides?.[decisionId];
    const overrideSource = options?.assetSourceOverrides?.[decisionId];
    const defaultStatus: CreativeAssetDecision['status'] = binding
      ? 'resolved'
      : requirement.matchedUserAssetId
        ? 'selected'
        : 'planned';
    return {
      decisionId,
      sceneId: scene.sceneId,
      assetType: requirement.assetKind,
      selectedAssetId: requirement.matchedUserAssetId || binding?.matchedUserAssetId || binding?.providerAssetId || null,
      origin,
      status: overrideStatus || defaultStatus,
      rationale: clean(binding?.matchReasons?.join('; ')) || clean(requirement.description),
      provider: binding?.provider || null,
      providerAssetId: binding?.providerAssetId || null,
      sourceReference: overrideSource || binding?.sourcePageUrl || binding?.resolvedUrl || requirement.matchedUserAssetId || null,
      license: null,
    };
  });
}

export function normalizeCreativeBrainPlan(
  plan: CreativeProductionPlan,
  compiled?: CompiledCreativeProject,
  options?: NormalizeCreativeBrainPlanOptions
): CreativePlanContractResult {
  const allAssets = (plan.scenes || []).flatMap((scene) => mapCreativeBrainAssetDecisions(scene, compiled, options));
  const compiledScenes = compiled?.scenes || [];
  const timelineItemsById = new Map<string, TimelineItem>();
  if (Array.isArray(options?.appliedTimelineItems)) {
    for (const item of options.appliedTimelineItems) {
      if (item?.id) timelineItemsById.set(item.id, item);
    }
  } else {
    for (const item of compiled?.masterTimelineItems || []) timelineItemsById.set(item.id, item);
    for (const scene of compiledScenes) {
      for (const item of scene.timelineItems || []) timelineItemsById.set(item.id, item);
    }
  }
  const timelineItems = [...timelineItemsById.values()];
  const appliedScenesList = options?.appliedScenes || [];
  const scenes: CreativePlanSceneInstruction[] = (plan.scenes || []).map((scene) => {
    const beat = (plan.storyboard?.progressionBeats || []).find((item) => item.sceneIndex === scene.sceneNumber)
      || (plan.storyboard?.progressionBeats || []).find((item) => item.sceneIndex === scene.sceneNumber - 1);
    let sceneItems: TimelineItem[] | undefined;
    if (Array.isArray(options?.appliedTimelineItems)) {
      const appliedSceneRef = appliedScenesList.find((candidate) => candidate.sceneId === scene.sceneId);
      const idSet = new Set(appliedSceneRef?.timelineItemIds || []);
      sceneItems = timelineItems.filter((item) => item.sceneId === scene.sceneId || idSet.has(item.id));
    } else {
      sceneItems = compiledScenes.find((item) => item.sceneId === scene.sceneId)?.timelineItems;
    }
    const timelineMapping = makeTimelineMapping(scene.sceneId, timelineItems, sceneItems);
    const resolvedShotContinuity =
      clean(scene.shotContinuity) ||
      clean(scene.continuityBridge?.shotContinuity) ||
      (clean(scene.transitionToNext?.visualBridgeDescription) ? 'transition' : null);
    const hasBridgeFields = Boolean(
      scene.continuityBridge ||
        clean(scene.transitionToNext?.visualBridgeDescription) ||
        clean(scene.artDirection?.negativeSpaceZone)
    );
    const normalizedContinuityBridge: SceneContinuityBridge | null = hasBridgeFields
      ? {
          ...(clean(scene.continuityBridge?.incomingBridge)
            ? { incomingBridge: clean(scene.continuityBridge?.incomingBridge)! }
            : {}),
          ...(clean(scene.continuityBridge?.outgoingBridge) || clean(scene.transitionToNext?.visualBridgeDescription)
            ? {
                outgoingBridge:
                  clean(scene.continuityBridge?.outgoingBridge) ||
                  clean(scene.transitionToNext?.visualBridgeDescription)!,
              }
            : {}),
          ...(clean(scene.continuityBridge?.focalAnchor)
            ? { focalAnchor: clean(scene.continuityBridge?.focalAnchor)! }
            : {}),
          ...(typeof scene.continuityBridge?.intensityLevel === 'number' &&
          Number.isFinite(scene.continuityBridge.intensityLevel)
            ? { intensityLevel: scene.continuityBridge.intensityLevel }
            : typeof scene.intensityLevel === 'number' && Number.isFinite(scene.intensityLevel)
              ? { intensityLevel: scene.intensityLevel }
              : typeof scene.audioInstructions?.musicCue?.energyLevel === 'number' &&
                  Number.isFinite(scene.audioInstructions.musicCue.energyLevel)
                ? { intensityLevel: scene.audioInstructions.musicCue.energyLevel }
                : {}),
          ...(clean(scene.continuityBridge?.relationshipToPrevious)
            ? { relationshipToPrevious: clean(scene.continuityBridge?.relationshipToPrevious)! }
            : {}),
          ...(clean(scene.continuityBridge?.relationshipToNext)
            ? { relationshipToNext: clean(scene.continuityBridge?.relationshipToNext)! }
            : {}),
          ...(resolvedShotContinuity === 'continuous' ||
          resolvedShotContinuity === 'new_visual' ||
          resolvedShotContinuity === 'transition'
            ? { shotContinuity: resolvedShotContinuity }
            : {}),
        }
      : null;
    const finalBridge =
      normalizedContinuityBridge && Object.keys(normalizedContinuityBridge).length > 0
        ? normalizedContinuityBridge
        : null;
    return {
      sceneId: scene.sceneId,
      narrativeBeatId: `beat:${scene.sceneId}`,
      beatRelationship:
        clean(scene.continuityBridge?.relationshipToPrevious) ||
        clean(beat?.beatName) ||
        clean(scene.narrativeRole),
      purpose: clean(scene.objective),
      coreMessage: clean(beat?.cognitiveGoal),
      creativeRationale: clean(scene.creativeRationale),
      visualConcept: clean(scene.visualConcept),
      durationSec: Number.isFinite(scene.durationSec) ? scene.durationSec : null,
      durationRationale: clean(scene.durationRationale),
      shotContinuity: resolvedShotContinuity,
      ...(finalBridge ? { continuityBridge: finalBridge } : {}),
      movementInstructions: clean(scene.cameraMovement?.motionPathDescription) || clean(scene.cameraMovement?.movementType),
      transition: clean(scene.transitionToNext?.type),
      assetDecisionIds: allAssets.filter((asset) => asset.sceneId === scene.sceneId).map((asset) => asset.decisionId),
      timelineMapping,
    };
  });
  const contract: CreativePlanContract = {
    contractVersion: CREATIVE_PLAN_CONTRACT_VERSION,
    source: 'creative_brain',
    sourcePlanId: clean(plan.planId) || '',
    direction: {
      creativeIntent: clean(plan.creativeIntent) || clean(plan.creativeDirection?.overallCreativeConcept),
      targetAudience: clean(plan.targetAudience),
      narrativeArc: clean(plan.storyboard?.narrativeArc),
      pacingStrategy: clean(plan.storyboard?.pacingBreakdown) || clean(plan.creativeDirection?.editingRhythm?.rhythmNotes),
      emotionalProgression: (plan.storyboard?.progressionBeats || []).map((beat) => beat.emotionalShift).filter(Boolean),
      visualDiversityStrategy:
        clean(plan.visualDiversityStrategy) || clean(plan.creativeDirection?.visualStorytellingApproach),
      rationale: clean(plan.creativeDirection?.creativeThesisRationale) || clean(plan.storyboard?.sceneCountRationale),
    },
    scenes,
    assetDecisions: allAssets,
    timelineItemIds: timelineItems.map((item) => item.id),
  };
  return finalize(contract);
}

function directorAssetDecisions(scene: GeneratedDirectorScene): CreativeAssetDecision[] {
  const manifest = scene.assetManifest?.selectedAssets || [];
  const visualDecisions: CreativeAssetDecision[] = manifest.map((asset, index) => {
    const sourceType = scene.assetSlot?.sourceType;
    const fallbackSource = scene.assetManifest?.fallbackSource;
    const origin: CreativeAssetOrigin = asset.assetId === scene.assetSlot?.userAssetId || fallbackSource === 'project_asset' || fallbackSource === 'media_library'
      ? 'uploaded_footage'
      : fallbackSource === 'stock_media' ? 'stock'
      : fallbackSource === 'ai_generated' ? 'generated'
      : fallbackSource === 'motion_graphics' ? 'procedural'
      : sourceType === 'user_provided' ? 'uploaded_footage'
      : sourceType === 'stock' ? 'stock'
      : sourceType === 'generated' ? 'generated'
      : scene.visualAssetType === 'motion' || scene.visualAssetType === 'scene' ? 'procedural'
      : 'unknown';
    return {
      decisionId: `${scene.sceneId}:visual:${asset.assetId || index}`,
      sceneId: scene.sceneId,
      assetType: asset.role,
      selectedAssetId: asset.assetId || null,
      origin,
      status: asset.assetUrl ? 'resolved' : 'selected',
      rationale: clean(asset.reason) || clean(scene.assetSlot?.selectionReason),
      provider: null,
      providerAssetId: null,
      sourceReference: asset.assetUrl || scene.assetSlot?.defaultAssetUrl || null,
      license: null,
    };
  });
  if (!visualDecisions.length && scene.assetSlot) {
    const sourceType = scene.assetSlot.sourceType;
    visualDecisions.push({
      decisionId: `${scene.sceneId}:visual:${scene.assetSlot.slotId}`,
      sceneId: scene.sceneId,
      assetType: scene.assetSlot.mediaType,
      selectedAssetId: scene.assetSlot.userAssetId || scene.assetSlot.slotId || null,
      origin: sourceType === 'user_provided' ? 'uploaded_footage' : sourceType === 'stock' ? 'stock' : sourceType === 'generated' ? 'generated' : 'unknown',
      status: scene.assetSlot.defaultAssetUrl ? 'resolved' : scene.assetSlot.status === 'unresolved' ? 'unresolved' : 'planned',
      rationale: clean(scene.assetSlot.selectionReason),
      provider: null,
      providerAssetId: null,
      sourceReference: scene.assetSlot.defaultAssetUrl || null,
      license: null,
    });
  }
  const narration = scene.audioIntent?.narration;
  if (narration) visualDecisions.push({
    decisionId: `${scene.sceneId}:voice`, sceneId: scene.sceneId, assetType: 'voiceover',
    selectedAssetId: narration.assetId || null, origin: 'voice',
    status: narration.audioUrl ? 'resolved' : narration.status === 'failed' ? 'unresolved' : 'planned',
    rationale: clean(narration.text), provider: null, providerAssetId: narration.generationId || null,
    sourceReference: narration.audioUrl || narration.voiceId || null, license: null,
  });
  for (const [index, sfx] of (scene.audioIntent?.soundEffects || []).entries()) visualDecisions.push({
    decisionId: `${scene.sceneId}:sfx:${sfx.id || index}`, sceneId: scene.sceneId, assetType: 'sfx',
    selectedAssetId: sfx.id || null, origin: 'sfx',
    status: sfx.status === 'resolved' ? 'resolved' : sfx.status === 'unavailable' ? 'unresolved' : 'planned',
    rationale: clean(sfx.description), provider: null, providerAssetId: null,
    sourceReference: sfx.audioUrl || null, license: sfx.license || null,
  });
  return visualDecisions;
}

export function normalizeSceneDirectorPlan(
  plan: GeneratedDirectorPlan,
  options: { timelineItems?: TimelineItem[]; timelineScenes?: Array<{ sceneId: string; timelineItemIds?: string[]; start?: number; duration?: number }> } = {}
): CreativePlanContractResult {
  const assets = (plan.scenes || []).flatMap(directorAssetDecisions);
  const music = plan.musicPlan;
  if (music) assets.push({
    decisionId: `${plan.planId}:music`, sceneId: null, assetType: 'music',
    selectedAssetId: null, origin: 'music', status: music.audioUrl ? 'resolved' : 'planned',
    rationale: clean(music.prompt), provider: null, providerAssetId: null,
    sourceReference: music.audioUrl || null, license: null,
  });
  const items = options.timelineItems || [];
  const sceneReferences = options.timelineScenes || [];
  const scenes = (plan.scenes || []).map((scene, index) => {
    const beat = (plan.narrativeBeats || []).find((candidate) => candidate.sceneIndexes?.includes(index))
      || (plan.narrativeBeats || []).find((candidate) => candidate.sceneIndexes?.includes(scene.order));
    const sceneRef = sceneReferences.find((candidate) => candidate.sceneId === scene.sceneId);
    const ids = new Set(sceneRef?.timelineItemIds || []);
    const scopedItems = items.filter((item) => item.sceneId === scene.sceneId || ids.has(item.id));
    const timelineMapping = makeTimelineMapping(scene.sceneId, items, scopedItems);
    return {
      sceneId: scene.sceneId,
      narrativeBeatId: `beat:${scene.sceneId}`,
      beatRelationship: clean(beat?.purpose) || clean(scene.relationshipToPrevious) || clean(scene.narrativeStage),
      purpose: clean(scene.narrativePurpose) || clean(beat?.purpose),
      coreMessage: clean(beat?.description) || clean(scene.scriptSegment),
      creativeRationale: null,
      visualConcept: clean(scene.uniqueVisualConcept) || clean(scene.visualPrompt),
      durationSec: Number.isFinite(scene.duration) ? scene.duration : null,
      durationRationale: clean(scene.durationRationale),
      shotContinuity: clean(scene.shotContinuity),
      movementInstructions: clean(scene.motionKind),
      transition: clean(scene.transitionToNext?.presetId),
      assetDecisionIds: assets.filter((asset) => asset.sceneId === scene.sceneId).map((asset) => asset.decisionId),
      timelineMapping,
    };
  });
  const contract: CreativePlanContract = {
    contractVersion: CREATIVE_PLAN_CONTRACT_VERSION,
    source: 'scene_director',
    sourcePlanId: clean(plan.planId) || '',
    direction: {
      creativeIntent: clean(plan.creativeIntent),
      targetAudience: null,
      narrativeArc: clean(plan.narrativeArc),
      pacingStrategy: clean(plan.pacingStrategy),
      emotionalProgression: Array.isArray(plan.emotionalProgression) ? plan.emotionalProgression.map(clean).filter((item): item is string => Boolean(item)) : null,
      visualDiversityStrategy: clean(plan.visualDiversityStrategy),
      rationale: clean(plan.sceneCountRationale),
    },
    scenes,
    assetDecisions: assets,
    timelineItemIds: items.map((item) => item.id),
  };
  return finalize(contract);
}

export function validateCreativePlanContract(contract: CreativePlanContract): CreativePlanContractValidation {
  return validateContract(contract);
}

export interface ProvisionalStoryboardBeatInput {
  sceneNumber: number;
  sceneId?: string;
  title: string;
  narrativeRole: string;
  objective: string;
  durationSec: number;
  durationRationale?: string;
  startTimeSec: number;
  endTimeSec: number;
  visualSeed?: string;
  intensityLevel?: number;
  focalAnchor?: string;
  shotContinuity?: 'continuous' | 'new_visual' | 'transition';
  incomingBridge?: string;
  outgoingBridge?: string;
}

export interface NormalizeProvisionalStoryboardInput {
  planId: string;
  macro: {
    title?: string;
    logline?: string;
    creativeDirection?: Partial<CreativeProductionPlan['creativeDirection']>;
    storyboard?: Partial<CreativeProductionPlan['storyboard']>;
    audioDirection?: Partial<CreativeProductionPlan['audioDirection']>;
  };
  timedBeats: ProvisionalStoryboardBeatInput[];
  targetAudience?: string;
  creativeIntent?: string;
  appliedTimelineItems?: TimelineItem[];
}

/**
 * Normalizes a Stage 1 Macro + timed storyboard beat blueprint into a valid
 * `CreativePlanContract` immediately upon `storyboard_ready`, before Stage 2
 * scene expansion finishes — allowing progressive Native Timeline upsert to
 * attach a valid contract from the first provisional storyboard frame.
 */
export function normalizeProvisionalStoryboard(
  params: NormalizeProvisionalStoryboardInput
): CreativePlanContractResult {
  const { planId, macro, timedBeats, targetAudience, creativeIntent, appliedTimelineItems = [] } = params;
  const timelineItems = appliedTimelineItems.filter((item) => Boolean(item?.id));
  const progressionBeats = macro.storyboard?.progressionBeats || [];

  const scenes: CreativePlanSceneInstruction[] = (timedBeats || []).map((beat, idx) => {
    const sceneNumber = Number.isFinite(beat.sceneNumber) && beat.sceneNumber >= 1 ? beat.sceneNumber : idx + 1;
    const sceneId = clean(beat.sceneId) || `scene_${String(sceneNumber).padStart(2, '0')}`;
    const progBeat =
      progressionBeats.find((item) => item.sceneIndex === sceneNumber) ||
      progressionBeats.find((item) => item.sceneIndex === sceneNumber - 1);
    const scopedItems = timelineItems.filter((item) => item.sceneId === sceneId);
    const timelineMapping = makeTimelineMapping(sceneId, timelineItems, scopedItems);
    const resolvedShotContinuity = clean(beat.shotContinuity) || (clean(beat.outgoingBridge) ? 'transition' : null);
    const bridge: SceneContinuityBridge = {
      ...(clean(beat.incomingBridge) ? { incomingBridge: clean(beat.incomingBridge)! } : {}),
      ...(clean(beat.outgoingBridge) ? { outgoingBridge: clean(beat.outgoingBridge)! } : {}),
      ...(clean(beat.focalAnchor) ? { focalAnchor: clean(beat.focalAnchor)! } : {}),
      ...(typeof beat.intensityLevel === 'number' && Number.isFinite(beat.intensityLevel)
        ? { intensityLevel: beat.intensityLevel }
        : {}),
      ...(resolvedShotContinuity === 'continuous' ||
      resolvedShotContinuity === 'new_visual' ||
      resolvedShotContinuity === 'transition'
        ? { shotContinuity: resolvedShotContinuity }
        : {}),
    };

    return {
      sceneId,
      narrativeBeatId: `beat:${sceneId}`,
      beatRelationship: clean(progBeat?.beatName) || clean(beat.narrativeRole),
      purpose: clean(beat.objective),
      coreMessage: clean(progBeat?.cognitiveGoal) || clean(beat.title),
      creativeRationale: clean(beat.durationRationale) || clean(beat.objective),
      visualConcept: clean(beat.visualSeed) || clean(beat.title),
      durationSec: Number.isFinite(beat.durationSec) ? beat.durationSec : null,
      durationRationale: clean(beat.durationRationale),
      shotContinuity: resolvedShotContinuity,
      ...(Object.keys(bridge).length > 0 ? { continuityBridge: bridge } : {}),
      movementInstructions: null,
      transition: clean(beat.outgoingBridge),
      assetDecisionIds: [],
      timelineMapping,
    };
  });

  const contract: CreativePlanContract = {
    contractVersion: CREATIVE_PLAN_CONTRACT_VERSION,
    source: 'creative_brain',
    sourcePlanId: clean(planId) || '',
    direction: {
      creativeIntent: clean(creativeIntent) || clean(macro.creativeDirection?.overallCreativeConcept) || clean(macro.logline),
      targetAudience: clean(targetAudience),
      narrativeArc: clean(macro.storyboard?.narrativeArc) || clean(macro.logline),
      pacingStrategy:
        clean(macro.storyboard?.pacingBreakdown) ||
        clean(macro.creativeDirection?.editingRhythm?.rhythmNotes) ||
        clean(macro.creativeDirection?.editingRhythm?.pacingProfile),
      emotionalProgression: progressionBeats.map((beat) => beat.emotionalShift).filter(Boolean),
      visualDiversityStrategy: clean(macro.creativeDirection?.visualStorytellingApproach),
      rationale: clean(macro.creativeDirection?.creativeThesisRationale) || clean(macro.storyboard?.sceneCountRationale),
    },
    scenes,
    assetDecisions: [],
    timelineItemIds: timelineItems.map((item) => item.id),
  };

  return finalize(contract);
}
