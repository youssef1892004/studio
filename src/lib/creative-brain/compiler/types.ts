/**
 * Muejam Studio — Phase 2 AI Scene Compiler Contracts
 *
 * Bridges CreativeProductionPlan v1.0.0 -> Editable MotionGraphicsDocument scenes,
 * Asset Intelligence resolution bindings, and synchronized Audio Timeline Manifests
 * without fixed template selection or Native Timeline mutation.
 */

import {
  MotionGraphicsDocument,
  TransitionPatternId,
} from '@/lib/motion-graphics/types';
import {
  CreativeAssetKind,
  CreativeProductionPlan,
  CreativeScenePlan,
  ModelAttributionMeta,
  SceneSoundEffectCue,
} from '../types';
import { AssetIntelligenceBriefItem } from '../handoff';

export interface ResolvedExternalAsset {
  readonly assetId?: string;
  readonly assetRequirementId?: string;
  readonly url: string;
  readonly mediaType?: 'image' | 'video' | 'audio';
  readonly name?: string;
  readonly fit?: 'cover' | 'contain';
}

export interface CompileSceneOptions {
  /** Map of assetId / matchedUserAssetId / assetRequirementId -> resolved URL + metadata */
  readonly resolvedAssets?: Record<string, ResolvedExternalAsset>;
  readonly fpsOverride?: number;
  /** Trim end by 1 frame in master multi-scene stitching so cuts never overlap on boundary frame */
  readonly trimEndEpsilonSec?: number;
  /** Time offset (in seconds) when compiling into a stitched master timeline document */
  readonly masterTimeOffsetSec?: number;
}

export interface CompiledAssetBinding {
  readonly assetRequirementId: string;
  readonly sceneId: string;
  readonly assetKind: CreativeAssetKind;
  readonly role: string;
  readonly description: string;
  readonly matchedUserAssetId?: string;
  readonly resolvedUrl?: string;
  readonly resolutionMode: 'user_or_ai_asset' | 'procedural_vector_substrate' | 'native_motion_primitive';
  readonly generatedElementId: string;
  readonly searchKeywords: string[];
  readonly generationPrompt?: string;
  readonly priority: 'essential' | 'recommended' | 'optional';
}

export interface CompiledSceneAudioSpec {
  readonly sceneId: string;
  readonly sceneNumber: number;
  readonly startTimeSec: number;
  readonly endTimeSec: number;
  readonly durationSec: number;
  readonly narration: {
    readonly hasVoiceover: boolean;
    readonly spokenScript: string;
    readonly vocalDeliveryTone: string;
    readonly pacingWpmTarget?: number;
    readonly syncWithVisualCue: string;
    readonly status: 'pending_synthesis' | 'resolved' | 'silent';
    readonly resolvedAudioUrl?: string;
  };
  readonly musicCue: CreativeScenePlan['audioInstructions']['musicCue'];
  readonly soundEffects: Array<
    SceneSoundEffectCue & {
      readonly absoluteTimeSec: number;
      readonly resolvedAudioUrl?: string;
    }
  >;
  readonly audioTransitionNote: string;
}

export interface CompiledSceneResult {
  readonly sceneNumber: number;
  readonly sceneId: string;
  readonly title: string;
  readonly narrativeRole: string;
  readonly startTimeSec: number;
  readonly endTimeSec: number;
  readonly durationSec: number;
  readonly compositionApproach: string;
  readonly document: MotionGraphicsDocument;
  readonly assetBindings: CompiledAssetBinding[];
  readonly audioSpec: CompiledSceneAudioSpec;
  readonly transitionOut: {
    readonly pattern: TransitionPatternId;
    readonly originalType: string;
    readonly durationSec: number;
    readonly bridgeDescription: string;
    readonly motivatedBy: string;
  };
}

export interface CompiledCreativeProject {
  readonly schemaVersion: '1.0.0';
  readonly compiledAt: string;
  readonly sourcePlanId: string;
  readonly modelAttribution: ModelAttributionMeta;
  readonly title: string;
  readonly aspectRatio: CreativeProductionPlan['aspectRatio'];
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly totalDurationSec: number;
  readonly textDirection: 'rtl' | 'ltr';
  readonly scenes: CompiledSceneResult[];
  readonly masterDocument: MotionGraphicsDocument;
  readonly assetQueue: AssetIntelligenceBriefItem[];
  readonly audioTimelineManifest: {
    readonly voiceoverPhilosophy: string;
    readonly musicPromptForSourcing: string;
    readonly tempoBpmRange: string;
    readonly duckingStrategy: string;
    readonly sceneAudioSpecs: CompiledSceneAudioSpec[];
  };
  readonly validation: {
    readonly valid: boolean;
    readonly errors: string[];
    readonly warnings: string[];
  };
}
