/**
 * Muejam Studio — Phase 2 & 3 AI Scene Compiler Contracts
 *
 * Bridges CreativeProductionPlan v1.0.0 -> Editable MotionGraphicsDocument scenes,
 * real stock/SFX/voice Asset Intelligence bindings (Pixabay + SFXMint + ElevenLabs + Wasabi S3),
 * and synchronized Remotion TimelineItem audio/video execution without fixed templates
 * or Native Timeline mutation.
 */

import {
  MotionGraphicsDocument,
  TransitionPatternId,
} from '@/lib/motion-graphics/types';
import type { TimelineItem } from '@/lib/types';
import type { CreativePlanContractResult } from '@/lib/creative-plan-contract';
import {
  CreativeAssetKind,
  CreativeBrandIdentityInput,
  CreativeProductionPlan,
  CreativeScenePlan,
  ModelAttributionMeta,
  SceneSoundEffectCue,
} from '../types';
import { AssetIntelligenceBriefItem } from '../handoff';

export interface ResolvedAssetRegionBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface ResolvedExternalAsset {
  readonly assetId?: string;
  readonly assetRequirementId?: string;
  readonly url: string;
  readonly proxyUrl?: string;
  readonly mediaType?: 'image' | 'video' | 'audio';
  readonly name?: string;
  readonly title?: string;
  readonly fit?: 'cover' | 'contain';
  readonly layerRole?: 'replace_zone' | 'atmospheric_backdrop' | 'motion_overlay';
  readonly opacity?: number;
  readonly durationSec?: number;
  readonly trimBeforeSec?: number;
  readonly volume?: number;
  readonly provider?: string;
  readonly providerAssetId?: string;
  readonly sourcePageUrl?: string;
  readonly rankingScore?: number;
  readonly matchReasons?: string[];
  readonly crop?: ResolvedAssetRegionBox;
  readonly focusRegion?: ResolvedAssetRegionBox;
  readonly suggestedFocusRegion?: ResolvedAssetRegionBox;
  readonly primaryRegion?: ResolvedAssetRegionBox;
  readonly readability?: 'crisp' | 'medium' | 'dense_small';
  readonly naturalWidth?: number;
  readonly naturalHeight?: number;
  readonly backdropColor?: string;
  readonly backdropAccentColor?: string;
  readonly detectedRegions?: readonly {
    readonly label?: string;
    readonly text?: string;
    readonly kind?: string;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  }[];
}

export interface ResolvedVoiceoverTrack {
  readonly url: string;
  readonly proxyUrl?: string;
  readonly durationSec: number;
  readonly voiceId?: string;
  readonly providerAssetId?: string;
}

export interface ResolvedSfxTrack {
  readonly url: string;
  readonly proxyUrl?: string;
  readonly durationSec?: number;
  readonly provider?: string;
  readonly providerAssetId?: string;
  readonly title?: string;
  readonly license?: string;
  readonly rankingScore?: number;
  readonly matchReasons?: string[];
}

export interface ResolvedMusicTrack {
  readonly url: string;
  readonly proxyUrl?: string;
  readonly title?: string;
  readonly durationSec?: number;
  readonly volume?: number;
  readonly provider?: string;
}

export interface CompileSceneOptions {
  /** Map of assetId / matchedUserAssetId / assetRequirementId -> resolved URL + metadata */
  readonly resolvedAssets?: Record<string, ResolvedExternalAsset>;
  /** Scene-level atmospheric background footage/images resolved from real providers (keyed by sceneId or `scene_${sceneNumber}`) */
  readonly resolvedSceneBackdrops?: Record<string, ResolvedExternalAsset>;
  /** Scene-level real motion stock video layers (e.g. Pixabay MP4 blended over visual plate) keyed by sceneId */
  readonly resolvedSceneMotionVideos?: Record<string, ResolvedExternalAsset>;
  /** Synthesized ElevenLabs voiceover tracks keyed by sceneId */
  readonly resolvedVoiceovers?: Record<string, ResolvedVoiceoverTrack>;
  /** Resolved SFXMint effects keyed by `${sceneId}_sfx_${cueIndex}` */
  readonly resolvedSfx?: Record<string, ResolvedSfxTrack>;
  /** Optional background music track spanning the full master composition with auto-ducking */
  readonly resolvedMusic?: ResolvedMusicTrack;
  /** Extend scene duration slightly when measured narration exceeds planned scene duration */
  readonly adjustDurationToVoiceover?: boolean;
  /** Enforce requested plan.totalDurationSec within tolerance (default: true, ±1.0s) */
  readonly strictDurationBudget?: boolean;
  readonly maxDurationDeviationSec?: number;
  /** Original user brief duration constraint in seconds */
  readonly requestedDurationSec?: number;
  /** Explicit per-scene duration override computed during master budget reconciliation */
  readonly sceneDurationOverrideSec?: number;
  readonly fpsOverride?: number;
  /** Trim end by 1 frame in master multi-scene stitching so cuts never overlap on boundary frame */
  readonly trimEndEpsilonSec?: number;
  /** Time offset (in seconds) when compiling into a stitched master timeline document */
  readonly masterTimeOffsetSec?: number;
  /** Optional explicit project brand identity passed from studio/brief context */
  readonly brandIdentity?: CreativeBrandIdentityInput;
}

export interface CompiledAssetBinding {
  readonly assetRequirementId: string;
  readonly sceneId: string;
  readonly assetKind: CreativeAssetKind;
  readonly role: string;
  readonly description: string;
  readonly matchedUserAssetId?: string;
  readonly resolvedUrl?: string;
  readonly proxyUrl?: string;
  readonly mediaType?: 'image' | 'video' | 'audio';
  readonly provider?: string;
  readonly providerAssetId?: string;
  readonly sourcePageUrl?: string;
  readonly rankingScore?: number;
  readonly matchReasons?: string[];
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
    readonly measuredDurationSec?: number;
    readonly voiceId?: string;
  };
  readonly musicCue: CreativeScenePlan['audioInstructions']['musicCue'];
  readonly soundEffects: Array<
    SceneSoundEffectCue & {
      readonly absoluteTimeSec: number;
      readonly resolvedAudioUrl?: string;
      readonly provider?: string;
      readonly providerAssetId?: string;
      readonly license?: string;
      readonly title?: string;
      readonly matchedDurationSec?: number;
      readonly rankingScore?: number;
      readonly matchReasons?: string[];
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
  readonly timelineItems: TimelineItem[];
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

export interface CompiledQualityGateStatus {
  readonly passed: boolean;
  readonly readyForDelivery: boolean;
  readonly score: number;
  readonly failingSceneIds: string[];
  readonly unresolvedCriticalDefects: Array<{
    readonly sceneId: string;
    readonly sceneNumber: number;
    readonly code: string;
    readonly message: string;
    readonly recommendedAction:
      | 'adjust_layout_typography'
      | 'fix_logo_integration'
      | 'reframe_shot'
      | 'regenerate_scene_visual'
      | 'revise_scene_plan';
  }>;
  readonly recommendedRepairsByScene: Record<
    string,
    'adjust_layout_typography' | 'fix_logo_integration' | 'reframe_shot' | 'regenerate_scene_visual' | 'revise_scene_plan'
  >;
  readonly repairedSceneIds: string[];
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
  readonly requestedDurationSec?: number;
  readonly totalDurationSec: number;
  readonly qualityGate?: CompiledQualityGateStatus;
  readonly textDirection: 'rtl' | 'ltr';
  readonly scenes: CompiledSceneResult[];
  readonly masterDocument: MotionGraphicsDocument;
  readonly masterTimelineItems: TimelineItem[];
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
  /** Additive cross-pipeline traceability view; Native Timeline remains authoritative. */
  readonly creativePlanContract?: CreativePlanContractResult;
  readonly audioAudit?: {
    readonly passed: boolean;
    readonly expectedVoiceovers: number;
    readonly boundVoiceovers: number;
    readonly boundSfx: number;
    readonly hasBackgroundMusic: boolean;
    readonly voiceoverCoveragePercent: number;
    readonly durationDeviationSec: number;
    readonly fatalErrors: string[];
    readonly warnings: string[];
  };
}
