/**
 * Muejam Studio — AI Creative Brain Downstream Handoff Contracts
 *
 * Clean Phase 1 separation boundaries connecting CreativeProductionPlan to:
 * 1. Asset Intelligence (media search, AI image generation, ElevenLabs voiceover prompts)
 * 2. Scene Compiler (future Phase 2/3 conversion into editable MotionGraphicsDocuments)
 * 3. Existing AI Director & Project Metadata storage (without altering Native Timeline)
 */

import {
  CreativeProductionPlan,
  CreativeScenePlan,
  SceneRequiredAsset,
} from './types';

export interface AssetIntelligenceBriefItem {
  readonly sceneId: string;
  readonly sceneNumber: number;
  readonly sceneTitle: string;
  readonly requirement: SceneRequiredAsset;
}

export interface CreativeSceneCompilerTarget {
  readonly planId: string;
  readonly schemaVersion: string;
  readonly resolution: {
    readonly width: number;
    readonly height: number;
    readonly fps: number;
  };
  readonly textDirection: 'rtl' | 'ltr';
  readonly globalPalette: CreativeProductionPlan['creativeDirection']['colorStrategy']['palette'];
  readonly sceneSpecs: Array<{
    readonly sceneId: string;
    readonly sceneNumber: number;
    readonly durationSec: number;
    readonly compositionApproach: string;
    readonly spatialZones: CreativeScenePlan['layoutDecisions']['spatialZones'];
    readonly layering: CreativeScenePlan['layeringAndDepth'];
    readonly camera: CreativeScenePlan['cameraMovement'];
    readonly typography: CreativeScenePlan['textAndTypography'];
    readonly animation: CreativeScenePlan['animationInstructions'];
    readonly transitionOut: CreativeScenePlan['transitionToNext'];
  }>;
}

/**
 * Extracts all scene asset requirements into a flat work queue for Asset Intelligence.
 */
export function extractAssetRequirements(
  plan: CreativeProductionPlan
): AssetIntelligenceBriefItem[] {
  const queue: AssetIntelligenceBriefItem[] = [];
  for (const scene of plan.scenes) {
    for (const req of scene.requiredAssets) {
      queue.push({
        sceneId: scene.sceneId,
        sceneNumber: scene.sceneNumber,
        sceneTitle: scene.title,
        requirement: req,
      });
    }
  }
  return queue;
}

/**
 * Projects a validated CreativeProductionPlan into the Scene Compiler contract.
 * Phase 1 prepares this structured specification without forcing Remotion execution changes.
 */
export function buildSceneCompilerContract(
  plan: CreativeProductionPlan
): CreativeSceneCompilerTarget {
  const palette = plan.creativeDirection?.colorStrategy?.palette || {
    primary: plan.brandIdentity?.primaryColor || '#7C5CFF',
    secondary: '#00D9D9',
    accent: plan.brandIdentity?.accentColor || '#FF6B3D',
    background: '#0A0A12',
    surface: '#151522',
    textPrimary: '#F5F3FF',
    textMuted: '#A8A3B8',
  };
  return {
    planId: plan.planId,
    schemaVersion: plan.schemaVersion || '1.0.0',
    resolution: { ...(plan.resolution || { width: 1920, height: 1080, fps: 30 }) },
    textDirection: plan.textDirection || 'ltr',
    globalPalette: { ...palette },
    sceneSpecs: (plan.scenes || []).map((scene) => ({
      sceneId: scene.sceneId,
      sceneNumber: scene.sceneNumber,
      durationSec: scene.durationSec,
      compositionApproach: scene.layoutDecisions?.compositionApproach || scene.layoutArchetype || 'hero_center',
      spatialZones: scene.layoutDecisions?.spatialZones || [],
      layering: scene.layeringAndDepth,
      camera: scene.cameraMovement,
      typography: scene.textAndTypography,
      animation: scene.animationInstructions,
      transitionOut: scene.transitionToNext,
    })),
  };
}

/**
 * Summarizes structural & creative metrics for side-by-side verification.
 */
export function summarizeCreativePlanMetrics(plan: CreativeProductionPlan) {
  const assetKinds = new Set<string>();
  const cameraMovements = new Set<string>();
  const transitionTypes = new Set<string>();
  const voiceoverLines = plan.scenes.filter((s) => s.audioInstructions?.narration?.hasVoiceover).length;
  let totalSpatialZones = 0;
  let totalRequiredAssets = 0;

  for (const scene of plan.scenes) {
    totalSpatialZones += scene.layoutDecisions?.spatialZones?.length || 0;
    totalRequiredAssets += scene.requiredAssets?.length || 0;
    for (const a of scene.requiredAssets || []) assetKinds.add(a.assetKind);
    if (scene.cameraMovement?.movementType) cameraMovements.add(scene.cameraMovement.movementType);
    if (scene.transitionToNext?.type) transitionTypes.add(scene.transitionToNext.type);
  }

  return {
    planId: plan.planId,
    schemaVersion: plan.schemaVersion,
    title: plan.title,
    sceneCount: plan.scenes.length,
    totalDurationSec: plan.totalDurationSec,
    narrativeArc: plan.storyboard.narrativeArc,
    pacingProfile: plan.creativeDirection.editingRhythm.pacingProfile,
    contrastMode: plan.creativeDirection.colorStrategy.contrastMode,
    palettePrimary: plan.creativeDirection.colorStrategy.palette.primary,
    paletteAccent: plan.creativeDirection.colorStrategy.palette.accent,
    uniqueCameraMovements: Array.from(cameraMovements),
    uniqueTransitionTypes: Array.from(transitionTypes),
    uniqueAssetKinds: Array.from(assetKinds),
    totalSpatialZones,
    totalRequiredAssets,
    voiceoverScenes: voiceoverLines,
    modelUsed: plan.modelAttribution.model,
    requestedModel: plan.modelAttribution.requestedModel || plan.modelAttribution.model,
    returnedModel: plan.modelAttribution.returnedModel || plan.modelAttribution.model,
    reasoningTokens: plan.modelAttribution.reasoningTokens || 0,
    providerUsed: plan.modelAttribution.provider,
  };
}
