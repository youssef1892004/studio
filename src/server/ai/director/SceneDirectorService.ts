/**
 * Muejam Studio — AI Video Director Service (Phase 4 Milestone 2)
 *
 * Turns user script / prompt into a structured, narrative-driven scene plan
 * with native timeline items, AssetSlots, animations, transitions, and real
 * editable audio assets (Voiceover via ElevenLabs, Sound Effects via SFXMint).
 *
 * Invariants:
 * 1. Uses official LLMProviderFactory (DeepSeek / configured LLM).
 * 2. Strictly server-side execution: credentials are never exposed.
 * 3. Declarative, validated output: zero executable JavaScript.
 * 4. Grounded media search: Pixabay for visuals, SFXMint (CC0) for sound effects.
 * 5. Explicit provider availability reporting: voiceover (ElevenLabs), SFX (SFXMint),
 *    music bed (explicitly unavailable in repository; zero fake media URLs).
 * 6. Bounded timing and strict monotonic scene continuity.
 */

import crypto from 'crypto';
import getMP3Duration from 'get-mp3-duration';
import { LLMProviderFactory } from '../../providers/llm/LLMProviderFactory';
import { ILLMProvider, LLMMessage } from '../../providers/llm/ILLMProvider';
import { PixabayProvider } from '../../providers/stock/PixabayProvider';
import { SFXMintProvider } from '../../providers/sfx/SFXMintProvider';
import { ElevenLabsAdapter } from '../../adapters/ElevenLabsAdapter';
import { AudioAssetService } from '../../services/AudioAssetService';
import { DeepInfraImageProvider } from '../../providers/image/DeepInfraImageProvider';
import { VisionAnalysisResult } from '../../providers/vision/DeepInfraVisionProvider';
import {
  ASSET_PRIORITY_RULE,
  buildDemoProductionDoctrine,
  VOICEOVER_MASTER_CLOCK_RULE,
} from '../prompts/demo-production-doctrine';
import {
  buildDeterministicDirectorAssetKey,
  buildDirectorFluxPrompt,
  computeDirectorNarrationFingerprint,
  computeDirectorScenePlanFingerprint,
  computeDirectorVisualPromptFingerprint,
  sanitizeDirectorS3Segment as sanitizeS3Segment,
} from '../../../lib/director/scene-director-fingerprints';
import {
  NarrativeStage,
  SharedStyleTokens,
  ProjectAIMetadata,
  SceneAssetSelection,
  SceneAssetSelectionItem,
} from '../../../lib/types';

export {
  buildDeterministicDirectorAssetKey,
  buildDirectorFluxPrompt,
  computeDirectorNarrationFingerprint,
  computeDirectorScenePlanFingerprint,
  computeDirectorVisualPromptFingerprint,
};
import { validateScenesAndSlots } from '../../../lib/asset-slots';
import { MotionGraphicsDocument } from '../../../lib/motion-graphics/types';
import { compileMotionGraphicsDocument } from '../../../lib/motion-graphics/compiler';
import {
  ReferenceVideoStyleProfile,
  ReferenceStyleStrength,
  validateAndSanitizeStyleProfile,
} from '../../../lib/director/reference-style-types';
import { BrandIdentityResolver, ResolvedBrandIdentity } from '../../../lib/director/brand-identity-resolver';
import { defaultMaleArabicVoice } from '../../../lib/director/voice-profiles';
import { AudioContinuityValidator } from './AudioContinuityValidator';
import { normalizeSceneDirectorPlan } from '@/lib/creative-plan-contract';
import {
  SceneMotionDesigner,
  SceneVisualDesignSpec,
  CompositionLayoutType,
  BackgroundStyleType,
} from './SceneMotionDesigner';

function isColorLight(hex?: string): boolean {
  if (!hex || typeof hex !== 'string') return false;
  const clean = hex.replace('#', '');
  if (clean.length !== 6 && clean.length !== 3) return false;
  const r = parseInt(clean.length === 3 ? clean[0] + clean[0] : clean.substring(0, 2), 16);
  const g = parseInt(clean.length === 3 ? clean[1] + clean[1] : clean.substring(2, 4), 16);
  const b = parseInt(clean.length === 3 ? clean[2] + clean[2] : clean.substring(4, 6), 16);
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return luminance > 0.55;
}

export interface SceneSoundEffectIntent {
  readonly id: string;
  readonly description: string;
  readonly searchKeywords: string[];
  readonly startOffsetSec: number;
  readonly durationSec: number;
  readonly volume: number;
  readonly audioUrl?: string;
  readonly title?: string;
  readonly license?: string;
  readonly status: 'resolved' | 'pending' | 'unavailable';
}

export interface SceneNarrationIntent {
  readonly text: string;
  readonly voiceId?: string;
  readonly voiceName?: string;
  readonly targetDuration: number;
  readonly audioUrl?: string;
  readonly assetId?: string;
  readonly generationId?: string;
  readonly status: 'generated' | 'pending' | 'not_requested' | 'failed';
  readonly errorMessage?: string;
}

export interface SceneMusicIntent {
  readonly mood: string;
  readonly genre: string;
  readonly tempo: string;
  readonly prompt: string;
  readonly coverage: 'full_project' | 'scene_only';
  readonly volume: number;
  readonly ducking: boolean;
  readonly audioUrl?: string;
  readonly status: 'provider_unavailable' | 'pending' | 'assigned';
  readonly reasonUnavailable?: string;
}

export type PreGenAssetRole = 'logo' | 'product_image' | 'main_footage' | 'supporting_visual' | 'ui_screenshot' | 'background_music';

export interface PreGenLogoPlacement {
  readonly position: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'custom';
  readonly sizePercent?: number; // e.g. 10 - 25%, default 14%
  readonly marginPercent?: number; // e.g. 2 - 10%, default 4%
  readonly customX?: number; // 0 - 100%
  readonly customY?: number; // 0 - 100%
  readonly opacity?: number; // 0.0 - 1.0, default 1.0
}

export interface PreGenBrandAsset {
  readonly id: string;
  readonly name: string;
  readonly url: string;
  readonly mediaType: 'image' | 'video' | 'audio';
  readonly role: PreGenAssetRole;
  readonly required?: boolean;
  readonly reusable?: boolean;
  readonly assignedSceneStage?: NarrativeStage | 'any' | 'outro' | 'intro' | 'hook' | 'core_content';
  readonly assignedSceneIndex?: number;
  readonly logoPlacement?: PreGenLogoPlacement;
  readonly width?: number;
  readonly height?: number;
  readonly visionAnalysis?: VisionAnalysisResult;
  readonly visionStatus?: 'idle' | 'analyzing' | 'completed' | 'failed' | 'skipped';
  readonly visionError?: string;
}

export interface SceneAudioIntent {
  readonly narration: SceneNarrationIntent;
  readonly soundEffects: SceneSoundEffectIntent[];
  readonly music: SceneMusicIntent;
}

export interface GenerateScenePlanRequest {
  readonly prompt: string;
  readonly targetDuration?: number; // In seconds, e.g. 15, 30, 60
  readonly aspectRatio?: '9:16' | '16:9' | '1:1';
  readonly stylePreset?: 'cinematic' | 'modern' | 'bold' | 'minimal' | 'story';
  readonly language?: 'ar' | 'en' | 'auto';
  readonly voiceId?: string;
  readonly voiceName?: string;
  readonly voicePublicOwnerId?: string;
  readonly narrationControls?: import('@/lib/types').NarrationControlSettings;
  readonly perSceneVoiceOverrides?: import('@/lib/types').ProjectVoiceSettings['perSceneOverrides'];
  readonly generateNarrationAudio?: boolean;
  readonly projectId?: string;
  readonly includeStockMedia?: boolean;
  readonly brandAssets?: PreGenBrandAsset[];
  readonly generateVisualFallbacks?: boolean;
  readonly backgroundMusicUrl?: string;
  readonly backgroundMusicName?: string;
  readonly referenceStyleProfile?: ReferenceVideoStyleProfile;
  readonly referenceStyleStrength?: ReferenceStyleStrength;
  readonly enableReferenceStyling?: boolean;
  readonly previousPlan?: GeneratedDirectorPlan;
  readonly revisionFeedback?: string;
}

export interface GeneratedDirectorScene {
  readonly sceneId: string;
  readonly name: string;
  readonly order: number;
  readonly duration: number;
  readonly narrativeStage: NarrativeStage;
  readonly scriptSegment: string;
  readonly voiceoverText?: string;
  readonly headlineText: string;
  readonly captionText?: string;
  readonly visualPrompt: string;
  readonly visualAssetType: 'video' | 'image' | 'motion' | 'scene';
  readonly motionKind?: 'kinetic_title' | 'saas_features' | 'stats_counter' | 'logo_reveal' | 'cta_outro' | 'custom';
  readonly motionData?: any;
  readonly motionGraphics?: MotionGraphicsDocument;
  readonly visualDesign?: SceneVisualDesignSpec;
  readonly searchKeywords: string[];
  readonly audioIntent: SceneAudioIntent;
  readonly assetSlot: {
    readonly slotId: string;
    readonly label: string;
    readonly description: string;
    readonly mediaType: 'video' | 'image' | 'motion' | 'scene';
    readonly defaultAssetUrl?: string;
    readonly fit: 'cover' | 'contain';
    readonly sourceType?: 'user_provided' | 'stock' | 'generated' | 'unresolved';
    readonly userAssetId?: string;
    readonly userAssetName?: string;
    readonly userAssetRole?: PreGenAssetRole;
    readonly selectionReason?: string;
    readonly selectionConfidence?: number;
    readonly status?: 'resolved' | 'unresolved' | 'pending';
  };
  readonly assetManifest?: SceneAssetSelection;
  readonly animation?: {
    readonly in?: {
      readonly type: 'fade' | 'slide' | 'scale' | 'pop';
      readonly direction?: 'up' | 'down' | 'left' | 'right';
      readonly duration: number;
    };
    readonly out?: {
      readonly type: 'fade' | 'slide' | 'scale' | 'pop';
      readonly direction?: 'up' | 'down' | 'left' | 'right';
      readonly duration: number;
    };
  };
  readonly transitionToNext?: {
    readonly presetId: string;
    readonly duration: number;
    readonly direction?: 'left' | 'right' | 'up' | 'down';
  };
  /** Optional story-planning rationale. Existing timeline consumers may ignore these fields. */
  readonly narrativePurpose?: string;
  readonly relationshipToPrevious?: string;
  readonly relationshipToNext?: string;
  readonly uniqueVisualConcept?: string;
  readonly durationRationale?: string;
  readonly shotContinuity?: 'continuous' | 'new_visual' | 'transition';
}

export interface StoryboardIntegrityReport {
  readonly isValid: boolean;
  readonly briefTopic: string;
  readonly language: 'ar' | 'en';
  readonly sanitizedScenesCount: number;
  readonly detectedDiagnosticLeaks: string[];
  readonly warnings: string[];
}

export interface AssetSelectionDiagnostic {
  readonly assetId: string;
  readonly assetName: string;
  readonly assetUrl: string;
  readonly description: string;
  readonly detectedRole: PreGenAssetRole;
  readonly brandName?: string;
  readonly analysisStatus: 'completed' | 'pending' | 'failed' | 'idle';
  readonly isIncluded: boolean;
  readonly wasSelected: boolean;
  readonly selectedInSceneIds: string[];
  readonly selectedInSceneNames: string[];
  readonly wasInsertedIntoTimeline: boolean;
  readonly reason: string;
  readonly bestConfidenceScore: number;
}

export interface GeneratedDirectorPlan {
  readonly planId: string;
  readonly title: string;
  readonly targetDuration: number;
  readonly totalDuration: number;
  readonly aspectRatio: '9:16' | '16:9' | '1:1';
  readonly stylePreset: string;
  readonly language?: 'ar' | 'en' | 'auto';
  readonly styleTokens: SharedStyleTokens;
  readonly aiMetadata: ProjectAIMetadata;
  readonly brandAssets?: PreGenBrandAsset[];
  readonly selectedBrandLogoId?: string;
  readonly assetSelectionDiagnostics?: AssetSelectionDiagnostic[];
  readonly musicPlan?: SceneMusicIntent;
  readonly audioSummary?: {
    readonly totalNarrationSegments: number;
    readonly generatedNarrationCount: number;
    readonly totalSoundEffects: number;
    readonly resolvedSoundEffectsCount: number;
    readonly musicStatus: string;
  };
  readonly scenes: GeneratedDirectorScene[];
  readonly integrityReport?: StoryboardIntegrityReport;
  readonly referenceStyleProfile?: ReferenceVideoStyleProfile;
  readonly referenceStyleStrength?: ReferenceStyleStrength;
  readonly resolvedBrandIdentity?: ResolvedBrandIdentity;
  /** Optional structured rationale from the narrative planning pass. */
  readonly narrativeArc?: string;
  readonly creativeIntent?: string;
  readonly sceneCountRationale?: string;
  readonly pacingStrategy?: string;
  readonly emotionalProgression?: string[];
  readonly narrativeBeats?: Array<{ purpose: string; sceneIndexes?: number[]; description?: string }>;
  readonly visualDiversityStrategy?: string;
  readonly creativePlanContract?: import('@/lib/creative-plan-contract').CreativePlanContractResult;
}

const MAX_DIRECTOR_SCENES = 24;

export interface DirectorProviderUsageEvent {
  readonly operationId: string;
  readonly kind: 'deepseek_llm' | 'elevenlabs_tts' | 'flux_image';
  readonly sceneId?: string;
  readonly sceneIndex?: number;
  readonly contentFingerprint: string;
  readonly assetKey?: string;
  readonly text?: string;
  readonly url?: string;
  readonly costUsd?: number;
  readonly reused: boolean;
}

export interface DirectorProviderUsageRecord {
  readonly operationId: string;
  readonly attemptNumber: number;
  readonly kind: 'deepseek_llm' | 'elevenlabs_tts' | 'flux_image';
  readonly sceneId?: string;
  readonly sceneIndex?: number;
  readonly contentFingerprint: string;
  readonly assetKey?: string;
  readonly textLength?: number;
  readonly text?: string;
  readonly costUsd?: number;
  readonly reused: boolean;
  readonly createdAt: string;
}

export interface DirectorSceneTtsCheckpoint {
  readonly status: 'completed' | 'not_requested' | 'pending' | 'failed';
  readonly narrationFingerprint: string;
  readonly assetKey?: string;
  readonly audioUrl?: string;
  readonly assetId?: string;
  readonly generationId?: string;
  readonly durationSec?: number;
  readonly voiceId?: string;
  readonly verifiedInS3: boolean;
  readonly verifiedAt?: string;
  readonly reusedFromS3?: boolean;
  readonly errorMessage?: string;
}

export interface DirectorSceneImageCheckpoint {
  readonly status: 'completed' | 'not_applicable' | 'pending' | 'failed';
  readonly promptFingerprint: string;
  readonly assetKey?: string;
  readonly imageUrl?: string;
  readonly mimeType?: string;
  readonly sourceType?: 'user_provided' | 'stock' | 'generated' | 'unresolved';
  readonly verifiedInS3: boolean;
  readonly verifiedAt?: string;
  readonly reusedFromS3?: boolean;
  readonly errorMessage?: string;
}

export type DirectorAssetVerificationStatus =
  | 'verified'
  | 'unverified'
  | 'not_applicable'
  | 'missing_regenerated';

export interface DirectorSceneCheckpoint {
  readonly sceneId: string;
  readonly sceneIndex: number;
  readonly scenePlanFingerprint: string;
  readonly narrationFingerprint: string;
  readonly visualPromptFingerprint: string;
  readonly tts: DirectorSceneTtsCheckpoint;
  readonly image: DirectorSceneImageCheckpoint;
  readonly assetVerificationStatus: DirectorAssetVerificationStatus;
  readonly status: 'pending' | 'in_progress' | 'completed' | 'failed';
  readonly providerUsageRecords: DirectorProviderUsageRecord[];
  readonly resolvedScene?: GeneratedDirectorScene;
  readonly updatedAt: string;
}

export interface SceneDirectorCheckpointState {
  readonly version: '1.0';
  readonly jobId?: string;
  readonly planId?: string;
  readonly planFingerprint?: string;
  readonly llmPlanCompleted?: boolean;
  readonly rawPlanSnapshot?: any;
  readonly scenes: Record<string, DirectorSceneCheckpoint>;
  readonly sceneOrder: string[];
  readonly providerUsageRecords: DirectorProviderUsageRecord[];
  readonly updatedAt: string;
}

export interface SceneDirectorTestProviders {
  createLlmProvider?: () => ILLMProvider;
  createVoiceProvider?: () => Pick<ElevenLabsAdapter, 'generateSpeech'>;
  createImageProvider?: () => Pick<DeepInfraImageProvider, 'generateImage'>;
  createStockProvider?: () => Pick<PixabayProvider, 'searchVideos' | 'searchImages'> | null;
  createSfxProvider?: () => Pick<SFXMintProvider, 'search'>;
  createAudioAssetService?: () => Pick<AudioAssetService, 'saveGeneratedAudio'>;
}

let directorTestProviders: SceneDirectorTestProviders | null = null;

export function setSceneDirectorProvidersForTests(
  overrides: SceneDirectorTestProviders | null
): void {
  directorTestProviders = overrides;
}

export function createDirectorCancelledError(message = 'JOB_CANCELLED'): Error {
  const err = new Error(message);
  err.name = 'AbortError';
  (err as any).code = 'CANCELLED';
  return err;
}

export function isDirectorCancellationError(err: any, signal?: AbortSignal): boolean {
  return Boolean(
    signal?.aborted ||
      err?.message === 'JOB_CANCELLED' ||
      err?.name === 'AbortError' ||
      err?.name === 'APIUserAbortError' ||
      err?.code === 'CANCELLED'
  );
}

export function throwIfDirectorAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createDirectorCancelledError();
  }
}

export class SceneDirectorService {
  /**
   * Stage 1 (Creation Chat Classic Engine):
   * Generates a complete editable storyboard draft WITHOUT executing heavy stock search,
   * voiceover synthesis, SFX resolution, or image generation so users can review & revise first.
   */
  public static async generateStoryboardDraft(
    request: GenerateScenePlanRequest,
    options?: {
      signal?: AbortSignal;
      onProviderUsage?: (ev: DirectorProviderUsageEvent) => Promise<void> | void;
    }
  ): Promise<GeneratedDirectorPlan> {
    throwIfDirectorAborted(options?.signal);
    const prompt = (request.prompt || '').trim();
    if (!prompt) {
      throw new Error('A script or prompt is required to generate a video project.');
    }

    const targetDuration = Math.max(10, Math.min(180, Number(request.targetDuration) || 30));
    const aspectRatio = request.aspectRatio || '16:9';
    const stylePreset = request.stylePreset || 'cinematic';
    const isArabic = request.language === 'ar' || (/[\u0600-\u06FF]/.test(prompt) && request.language !== 'en');

    const selectedLogo = this.selectRelevantBrandLogo(request.brandAssets, prompt)?.asset;
    const resolvedBrand = BrandIdentityResolver.resolve({
      creativeBrief: prompt,
      brandAssets: request.brandAssets,
      selectedLogoUrl: selectedLogo?.url,
    });

    let sanitizedReferenceProfile: ReferenceVideoStyleProfile | undefined;
    if (request.enableReferenceStyling !== false && request.referenceStyleProfile) {
      try {
        sanitizedReferenceProfile = validateAndSanitizeStyleProfile(request.referenceStyleProfile);
      } catch (err) {
        console.warn('[SceneDirectorService] Reference style profile validation warning:', err);
      }
    }
    const referenceStyleStrength = request.referenceStyleStrength || 'balanced';

    const revisionAddon =
      request.previousPlan && request.revisionFeedback?.trim()
        ? `\n\nEXISTING STORYBOARD DRAFT TO REVISE ("${request.previousPlan.title}", ${request.previousPlan.scenes.length} scenes):\n` +
          request.previousPlan.scenes
            .map(
              (s, i) =>
                `Scene ${i + 1} (${s.duration}s, ${s.narrativeStage}): Headline="${s.headlineText}" | Script="${s.scriptSegment}" | Visual="${s.visualPrompt}"`
            )
            .join('\n') +
          `\nUSER REVISION FEEDBACK: ${request.revisionFeedback.trim()}\nApply these changes thoughtfully while keeping total duration ~${targetDuration}s.`
        : '';

    const fullLlmPrompt = `${prompt}${revisionAddon}`;
    const llmFingerprint = crypto
      .createHash('sha256')
      .update(`${fullLlmPrompt}|${targetDuration}|${aspectRatio}|${stylePreset}`)
      .digest('hex')
      .slice(0, 24);

    throwIfDirectorAborted(options?.signal);
    const rawPlan = await this.queryLLMForPlan({
      prompt: fullLlmPrompt,
      targetDuration,
      aspectRatio,
      stylePreset,
      language: request.language || (isArabic ? 'ar' : 'en'),
      brandAssets: request.brandAssets,
      referenceStyleProfile: sanitizedReferenceProfile,
      referenceStyleStrength,
      brandIdentity: resolvedBrand,
      signal: options?.signal,
    });
    throwIfDirectorAborted(options?.signal);

    await options?.onProviderUsage?.({
      operationId: `draft:deepseek_llm:${llmFingerprint}`,
      kind: 'deepseek_llm',
      contentFingerprint: llmFingerprint,
      reused: false,
    });

    const { sanitizedScenes, integrityReport } = this.sanitizeAndValidateStoryboard(
      rawPlan.scenes.slice(0, MAX_DIRECTOR_SCENES),
      prompt,
      isArabic,
      resolvedBrand
    );

    const normalizedScenes = this.enforceSceneScriptBudget(
      this.normalizeSceneTimings(sanitizedScenes, targetDuration),
      isArabic
    );

    const styleTokens = this.resolveStyleTokens(
      stylePreset,
      resolvedBrand,
      sanitizedReferenceProfile,
      referenceStyleStrength
    );
    const planId = `classic_plan_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const validStages: NarrativeStage[] = [
      'hook', 'setup', 'core_explanation', 'climax', 'payoff', 'cta', 'problem', 'solution', 'proof', 'custom',
    ];

    const draftScenes: GeneratedDirectorScene[] = normalizedScenes.map((raw, idx) => {
      const sceneId = `scene_${idx + 1}_${crypto.randomBytes(3).toString('hex')}`;
      const stage: NarrativeStage = validStages.includes(raw.narrativeStage)
        ? raw.narrativeStage
        : idx === 0
          ? 'hook'
          : 'core_explanation';
      const dur = Number(raw.duration) || 5;
      const visualType: 'video' | 'image' | 'motion' =
        raw.visualAssetType === 'motion' || raw.visualAssetType === 'scene'
          ? 'motion'
          : raw.visualAssetType === 'image'
            ? 'image'
            : 'video';

      return {
        sceneId,
        name: raw.name || (isArabic ? `المشهد ${idx + 1}` : `Scene ${idx + 1}`),
        order: idx,
        duration: dur,
        narrativeStage: stage,
        narrativePurpose: raw.narrativePurpose,
        relationshipToPrevious: raw.relationshipToPrevious,
        relationshipToNext: raw.relationshipToNext,
        uniqueVisualConcept: raw.uniqueVisualConcept,
        durationRationale: raw.durationRationale,
        shotContinuity: raw.shotContinuity,
        scriptSegment: (raw.scriptSegment || '').trim(),
        voiceoverText: (raw.scriptSegment || '').trim(),
        headlineText: raw.headlineText || raw.name || '',
        captionText: raw.captionText,
        visualPrompt: raw.visualPrompt || '',
        visualAssetType: visualType,
        motionKind: raw.motionKind,
        motionData: raw.motionData,
        visualDesign: raw.visualDesign,
        searchKeywords: Array.isArray(raw.searchKeywords) ? raw.searchKeywords : [],
        audioIntent: {
          narration: {
            text: (raw.scriptSegment || '').trim(),
            voiceId: request.voiceId,
            voiceName: request.voiceName,
            targetDuration: dur,
            status: 'pending',
          },
          soundEffects: (Array.isArray(raw.soundEffects) ? raw.soundEffects : []).map((sfx: any, sIdx: number) => ({
            id: `sfx_${sceneId}_${sIdx + 1}`,
            description: sfx.description || '',
            searchKeywords: Array.isArray(sfx.searchKeywords) ? sfx.searchKeywords : ['whoosh'],
            startOffsetSec: Number(sfx.startOffsetSec) || 0,
            durationSec: Number(sfx.durationSec) || 1.2,
            volume: Number(sfx.volume) || 0.22,
            status: 'pending' as const,
          })),
          music: {
            mood: rawPlan.musicIntent?.mood || 'cinematic',
            genre: rawPlan.musicIntent?.genre || 'ambient cinematic',
            tempo: rawPlan.musicIntent?.tempo || 'medium',
            prompt: rawPlan.musicIntent?.prompt || 'Atmospheric background music matching video pace',
            coverage: 'full_project',
            volume: 0.16,
            ducking: true,
            status: request.backgroundMusicUrl ? 'assigned' : 'pending',
            audioUrl: request.backgroundMusicUrl,
          },
        },
        assetSlot: {
          slotId: `slot_${sceneId}_visual`,
          label: raw.name || `Scene ${idx + 1}`,
          description: raw.visualPrompt || '',
          mediaType: visualType,
          fit: 'cover',
          sourceType: 'unresolved',
          userAssetId: typeof raw.assignedAssetId === 'string' ? raw.assignedAssetId : undefined,
          status: 'pending',
        },
        animation: raw.animationInType
          ? {
              in: {
                type: raw.animationInType,
                direction: raw.animationInDirection || 'up',
                duration: 0.55,
              },
            }
          : undefined,
        transitionToNext:
          idx < normalizedScenes.length - 1
            ? {
                presetId: raw.transitionPresetId || 'cross_dissolve',
                duration: 0.5,
              }
            : undefined,
      };
    });

    const totalDuration = draftScenes.reduce((sum, s) => sum + s.duration, 0);
    const providedMusic =
      request.brandAssets?.find((a) => a.role === 'background_music' || a.mediaType === 'audio') ||
      (request.backgroundMusicUrl
        ? { url: request.backgroundMusicUrl, name: request.backgroundMusicName || 'Background Music' }
        : undefined);

    const draftPlanResult: GeneratedDirectorPlan = {
      planId,
      title: rawPlan.title || (isArabic ? 'مشروع فيديو جديد' : 'New Video Project'),
      targetDuration,
      totalDuration: Number(totalDuration.toFixed(2)),
      aspectRatio,
      stylePreset,
      language: isArabic ? 'ar' : 'en',
      styleTokens,
      referenceStyleProfile: sanitizedReferenceProfile,
      referenceStyleStrength,
      aiMetadata: {
        generationPrompt: prompt,
        creativeDirection: rawPlan.creativeDirection || stylePreset,
        generatedAt: new Date().toISOString(),
      },
      narrativeArc: rawPlan.narrativeArc,
      creativeIntent: rawPlan.creativeIntent,
      sceneCountRationale: rawPlan.sceneCountRationale,
      pacingStrategy: rawPlan.pacingStrategy,
      emotionalProgression: rawPlan.emotionalProgression,
      narrativeBeats: rawPlan.narrativeBeats,
      visualDiversityStrategy: rawPlan.visualDiversityStrategy,
      brandAssets: request.brandAssets,
      selectedBrandLogoId: selectedLogo?.id,
      resolvedBrandIdentity: resolvedBrand,
      integrityReport,
      musicPlan: providedMusic?.url
        ? {
            mood: rawPlan.musicIntent?.mood || 'cinematic',
            genre: rawPlan.musicIntent?.genre || 'ambient cinematic',
            tempo: rawPlan.musicIntent?.tempo || 'medium',
            prompt: rawPlan.musicIntent?.prompt || 'Atmospheric background music bed',
            coverage: 'full_project',
            volume: 0.16,
            ducking: true,
            audioUrl: providedMusic.url,
            status: 'assigned',
          }
        : {
            mood: rawPlan.musicIntent?.mood || 'cinematic',
            genre: rawPlan.musicIntent?.genre || 'ambient cinematic',
            tempo: rawPlan.musicIntent?.tempo || 'medium',
            prompt: rawPlan.musicIntent?.prompt || 'Atmospheric background music bed',
            coverage: 'full_project',
            volume: 0.16,
            ducking: true,
            status: 'pending',
          },
      scenes: draftScenes,
    };
    return {
      ...draftPlanResult,
      creativePlanContract: normalizeSceneDirectorPlan(draftPlanResult),
    };
  }

  /**
   * Stage 2 (Creation Chat Classic Engine):
   * Materializes stock media / AI images / motion graphics, voiceover narration, SFX,
   * and ambient music for an approved draft GeneratedDirectorPlan.
   */
  public static async produceMediaForPlan(params: {
    draftPlan: GeneratedDirectorPlan;
    request: GenerateScenePlanRequest;
    jobId?: string;
    attemptNumber?: number;
    signal?: AbortSignal;
    resumeCheckpoint?: SceneDirectorCheckpointState | null;
    onSceneCheckpoint?: (checkpoint: SceneDirectorCheckpointState) => Promise<void> | void;
    onProviderUsage?: (ev: DirectorProviderUsageEvent & {
      kind: 'elevenlabs_tts' | 'flux_image';
      sceneIndex: number;
    }) => Promise<void> | void;
    onProgress?: (ev: {
      phase: 'visuals' | 'audio' | 'assembling';
      progressPercent: number;
      detailAr: string;
      detailEn: string;
    }) => Promise<void> | void;
  }): Promise<GeneratedDirectorPlan> {
    const {
      draftPlan,
      request,
      jobId,
      attemptNumber,
      signal,
      resumeCheckpoint,
      onSceneCheckpoint,
      onProviderUsage,
      onProgress,
    } = params;
    throwIfDirectorAborted(signal);

    const isArabic =
      draftPlan.language === 'ar' ||
      (/[\u0600-\u06FF]/.test(request.prompt || draftPlan.title) && draftPlan.language !== 'en');
    const brandAssets = request.brandAssets || draftPlan.brandAssets;
    const selectedLogo = this.selectRelevantBrandLogo(brandAssets, request.prompt || draftPlan.title)?.asset;
    const resolvedBrand =
      draftPlan.resolvedBrandIdentity ||
      BrandIdentityResolver.resolve({
        creativeBrief: request.prompt || draftPlan.title,
        brandAssets,
        selectedLogoUrl: selectedLogo?.url,
      });

    await onProgress?.({
      phase: 'visuals',
      progressPercent: 15,
      detailAr: 'جاري تجهيز الوسائط والمشاهد للمخرج الكلاسيكي...',
      detailEn: 'Preparing visuals & audio for Classic AI Director scenes...',
    });
    throwIfDirectorAborted(signal);

    const planStableSeed = draftPlan.planId || jobId || request.projectId || 'classic_plan';
    const rawSceneInputs = (draftPlan.scenes || []).map((s, idx) => {
      const fallbackStableId = `scene_${idx + 1}_${crypto
        .createHash('sha256')
        .update(`${planStableSeed}:${idx}`)
        .digest('hex')
        .slice(0, 6)}`;
      return {
        sceneId: s.sceneId || fallbackStableId,
        slotId: s.assetSlot?.slotId,
        voiceId: s.audioIntent?.narration?.voiceId,
        voiceName: s.audioIntent?.narration?.voiceName,
        name: s.name,
        narrativeStage: s.narrativeStage,
        duration: s.duration,
        narrativePurpose: s.narrativePurpose,
        relationshipToPrevious: s.relationshipToPrevious,
        relationshipToNext: s.relationshipToNext,
        uniqueVisualConcept: s.uniqueVisualConcept,
        durationRationale: s.durationRationale,
        shotContinuity: s.shotContinuity,
        assignedAssetId: s.assetSlot?.userAssetId,
        scriptSegment: s.scriptSegment,
        headlineText: s.headlineText,
        captionText: s.captionText,
        visualPrompt: s.visualPrompt,
        visualAssetType: s.visualAssetType,
        motionKind: s.motionKind,
        motionData: s.motionData,
        visualDesign: s.visualDesign,
        searchKeywords: s.searchKeywords,
        animationInType: s.animation?.in?.type,
        animationInDirection: s.animation?.in?.direction,
        transitionPresetId: s.transitionToNext?.presetId,
        soundEffects: (s.audioIntent?.soundEffects || []).map((sfx) => ({
          description: sfx.description,
          searchKeywords: sfx.searchKeywords,
          startOffsetSec: sfx.startOffsetSec,
          durationSec: sfx.durationSec,
          volume: sfx.volume,
        })),
      };
    });

    const { resolvedScenes, assetSelectionDiagnostics } = await this.resolveMediaAndAudioForScenes({
      scenes: rawSceneInputs,
      creativeBrief: request.prompt || draftPlan.aiMetadata?.generationPrompt || draftPlan.title,
      aspectRatio: draftPlan.aspectRatio,
      includeStock: request.includeStockMedia !== false,
      voiceId: request.voiceId,
      voiceName: request.voiceName,
      voicePublicOwnerId: request.voicePublicOwnerId,
      narrationControls: request.narrationControls,
      perSceneVoiceOverrides: request.perSceneVoiceOverrides,
      generateNarration: request.generateNarrationAudio !== false,
      projectId: request.projectId,
      jobId: jobId || draftPlan.planId,
      planId: draftPlan.planId,
      attemptNumber: attemptNumber ?? 0,
      rawMusicIntent: draftPlan.musicPlan,
      brandAssets,
      generateVisualFallbacks: request.generateVisualFallbacks !== false,
      referenceStyleProfile: draftPlan.referenceStyleProfile,
      referenceStyleStrength: draftPlan.referenceStyleStrength,
      signal,
      resumeCheckpoint,
      onSceneCheckpoint,
      onProviderUsage,
    });

    throwIfDirectorAborted(signal);

    await onProgress?.({
      phase: 'audio',
      progressPercent: 80,
      detailAr: 'جاري التحقق من الوسائط والصوت وتجميع التايملاين...',
      detailEn: 'Verifying media fallback coverage & audio sync...',
    });

    throwIfDirectorAborted(signal);

    // Guarantee zero black/empty scenes when stock/image APIs rate-limit by compiling MotionGraphics fallback
    const finalScenes: GeneratedDirectorScene[] = resolvedScenes.map((sc, idx) => {
      if (sc.assetSlot?.defaultAssetUrl || sc.motionGraphics) {
        return sc;
      }
      try {
        const motionFallback = this.generateMotionDocumentForScene({
          scene: rawSceneInputs[idx] || sc,
          duration: sc.duration,
          aspectRatio: draftPlan.aspectRatio,
          isArabic,
          primaryColor: resolvedBrand.palette?.primary || '#0062A8',
          brandName: resolvedBrand.brandName,
          websiteUrl: resolvedBrand.websiteUrl,
          ctaButtonText: resolvedBrand.ctaHeadlineAr,
          logoUrl: selectedLogo?.url,
          visualDesignSpec: sc.visualDesign,
        });
        return {
          ...sc,
          visualAssetType: 'motion',
          motionGraphics: motionFallback,
          assetSlot: {
            ...sc.assetSlot,
            mediaType: 'motion',
            sourceType: 'generated',
            status: 'resolved',
          },
        };
      } catch {
        return sc;
      }
    });

    const totalDuration = finalScenes.reduce((acc, s) => acc + s.duration, 0);
    const providedMusic =
      brandAssets?.find((a) => a.role === 'background_music' || a.mediaType === 'audio') ||
      (request.backgroundMusicUrl
        ? { url: request.backgroundMusicUrl, name: request.backgroundMusicName || 'Background Music' }
        : undefined);

    const mediaPlanResult: GeneratedDirectorPlan = {
      ...draftPlan,
      totalDuration: Number(totalDuration.toFixed(2)),
      brandAssets,
      selectedBrandLogoId: selectedLogo?.id || draftPlan.selectedBrandLogoId,
      resolvedBrandIdentity: resolvedBrand,
      assetSelectionDiagnostics,
      musicPlan: providedMusic?.url
        ? {
            mood: draftPlan.musicPlan?.mood || 'cinematic',
            genre: draftPlan.musicPlan?.genre || 'ambient cinematic',
            tempo: draftPlan.musicPlan?.tempo || 'medium',
            prompt: draftPlan.musicPlan?.prompt || 'Atmospheric background music bed',
            coverage: 'full_project',
            volume: 0.16,
            ducking: true,
            audioUrl: providedMusic.url,
            status: 'assigned',
          }
        : draftPlan.musicPlan,
      audioSummary: {
        totalNarrationSegments: finalScenes.filter((s) => Boolean(s.scriptSegment)).length,
        generatedNarrationCount: finalScenes.filter((s) => s.audioIntent?.narration?.status === 'generated').length,
        totalSoundEffects: finalScenes.reduce((acc, s) => acc + (s.audioIntent?.soundEffects?.length || 0), 0),
        resolvedSoundEffectsCount: finalScenes.reduce(
          (acc, s) => acc + (s.audioIntent?.soundEffects?.filter((e) => e.status === 'resolved').length || 0),
          0
        ),
        musicStatus: providedMusic?.url ? 'assigned' : 'provider_unavailable',
      },
      scenes: finalScenes,
    };
    return {
      ...mediaPlanResult,
      creativePlanContract: normalizeSceneDirectorPlan(mediaPlanResult),
    };
  }

  /**
   * Generates a complete, structured video scene plan from user script/prompt
   * with integrated audio intent (voiceover, SFX, music) and real resolved audio assets.
   */
  public static async generateScenePlan(
    request: GenerateScenePlanRequest,
    options?: {
      jobId?: string;
      attemptNumber?: number;
      signal?: AbortSignal;
      resumeCheckpoint?: SceneDirectorCheckpointState | null;
      onSceneCheckpoint?: (checkpoint: SceneDirectorCheckpointState) => Promise<void> | void;
      onProviderUsage?: (ev: DirectorProviderUsageEvent) => Promise<void> | void;
    }
  ): Promise<GeneratedDirectorPlan> {
    throwIfDirectorAborted(options?.signal);
    const prompt = (request.prompt || '').trim();
    if (!prompt) {
      throw new Error('A script or prompt is required to generate a video project.');
    }

    const targetDuration = Math.max(10, Math.min(180, Number(request.targetDuration) || 30));
    const aspectRatio = request.aspectRatio || '16:9';
    const stylePreset = request.stylePreset || 'cinematic';
    const includeStockMedia = request.includeStockMedia !== false;

    const isArabic = request.language === 'ar' || (/[\u0600-\u06FF]/.test(prompt) && request.language !== 'en');

    // 1b. Resolve authoritative project brand identity (Brand-Aware Isolation)
    const selectedLogo = this.selectRelevantBrandLogo(request.brandAssets, prompt)?.asset;
    const resolvedBrand = BrandIdentityResolver.resolve({
      creativeBrief: prompt,
      brandAssets: request.brandAssets,
      selectedLogoUrl: selectedLogo?.url,
    });

    // 1c. Validate / sanitize reference style profile if provided and enabled
    let sanitizedReferenceProfile: ReferenceVideoStyleProfile | undefined;
    if (request.enableReferenceStyling !== false && request.referenceStyleProfile) {
      try {
        sanitizedReferenceProfile = validateAndSanitizeStyleProfile(request.referenceStyleProfile);
      } catch (err) {
        console.warn('[SceneDirectorService] Reference style profile validation warning:', err);
      }
    }
    const referenceStyleStrength = request.referenceStyleStrength || 'balanced';

    const planFingerprint = crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          prompt,
          targetDuration,
          plannerVersion: 2,
          aspectRatio,
          stylePreset,
          language: request.language || (isArabic ? 'ar' : 'en'),
          brandKey: resolvedBrand.brandKey,
          referenceStyleStrength,
        })
      )
      .digest('hex')
      .slice(0, 24);

    const attemptNum = options?.attemptNumber ?? 0;
    const jobScope = options?.jobId || request.projectId || `plan_${planFingerprint.slice(0, 8)}`;
    const priorCheckpoint = options?.resumeCheckpoint || null;

    // 2. Call LLM (or reuse checkpointed rawPlan if resuming same planFingerprint)
    let rawPlan: any;
    let workingCheckpoint: SceneDirectorCheckpointState;

    if (
      priorCheckpoint?.llmPlanCompleted &&
      priorCheckpoint.planFingerprint === planFingerprint &&
      priorCheckpoint.rawPlanSnapshot &&
      Array.isArray(priorCheckpoint.rawPlanSnapshot.scenes)
    ) {
      rawPlan = priorCheckpoint.rawPlanSnapshot;
      workingCheckpoint = priorCheckpoint;
    } else {
      throwIfDirectorAborted(options?.signal);
      rawPlan = await this.queryLLMForPlan({
        prompt,
        targetDuration,
        aspectRatio,
        stylePreset,
        language: request.language || (isArabic ? 'ar' : 'en'),
        brandAssets: request.brandAssets,
        referenceStyleProfile: sanitizedReferenceProfile,
        referenceStyleStrength,
        brandIdentity: resolvedBrand,
        signal: options?.signal,
      });
      throwIfDirectorAborted(options?.signal);

      const llmOpId = `${attemptNum}:${jobScope}:deepseek_llm:${planFingerprint}`;
      const priorUsage = Array.isArray(priorCheckpoint?.providerUsageRecords)
        ? priorCheckpoint!.providerUsageRecords
        : [];
      const alreadyRecordedLlm = priorUsage.some((r) => r.operationId === llmOpId);
      const llmUsageRecord: DirectorProviderUsageRecord = {
        operationId: llmOpId,
        attemptNumber: attemptNum,
        kind: 'deepseek_llm',
        contentFingerprint: planFingerprint,
        reused: false,
        createdAt: new Date().toISOString(),
      };
      workingCheckpoint = {
        version: '1.0',
        jobId: options?.jobId,
        planId: priorCheckpoint?.planId || `plan_${planFingerprint.slice(0, 12)}`,
        planFingerprint,
        llmPlanCompleted: true,
        rawPlanSnapshot: rawPlan,
        scenes: { ...(priorCheckpoint?.scenes || {}) },
        sceneOrder: [...(priorCheckpoint?.sceneOrder || [])],
        providerUsageRecords: alreadyRecordedLlm ? priorUsage : [...priorUsage, llmUsageRecord],
        updatedAt: new Date().toISOString(),
      };
      await options?.onSceneCheckpoint?.(workingCheckpoint);
      if (!alreadyRecordedLlm) {
        await options?.onProviderUsage?.({
          operationId: llmOpId,
          kind: 'deepseek_llm',
          contentFingerprint: planFingerprint,
          reused: false,
        });
      }
    }

    // 2b. CRITICAL INTEGRITY CHECK: Sanitize storyboard against brief pollution, diagnostic leaks, and language drift
    const { sanitizedScenes, integrityReport } = this.sanitizeAndValidateStoryboard(
      rawPlan.scenes.slice(0, MAX_DIRECTOR_SCENES),
      prompt,
      isArabic,
      resolvedBrand
    );

    // 3. Normalize scene durations to match targetDuration and enforce natural narration word budgets
    const normalizedScenes = this.enforceSceneScriptBudget(
      this.normalizeSceneTimings(sanitizedScenes, targetDuration),
      isArabic
    ).map((sc: any, idx: number) => ({
      ...sc,
      sceneId:
        sc.sceneId ||
        `scene_${idx + 1}_${crypto
          .createHash('sha256')
          .update(`${jobScope}:${planFingerprint}:${idx}`)
          .digest('hex')
          .slice(0, 6)}`,
    }));

    // 4. Resolve media and real audio assets (user assets, Pixabay for visuals, SFXMint for SFX, ElevenLabs if requested)
    const { resolvedScenes: scenesWithMediaAndAudio, assetSelectionDiagnostics } = await this.resolveMediaAndAudioForScenes({
      scenes: normalizedScenes,
      creativeBrief: prompt,
      aspectRatio,
      includeStock: includeStockMedia,
      voiceId: request.voiceId,
      voiceName: request.voiceName,
      voicePublicOwnerId: request.voicePublicOwnerId,
      narrationControls: request.narrationControls,
      perSceneVoiceOverrides: request.perSceneVoiceOverrides,
      generateNarration: Boolean(request.generateNarrationAudio),
      projectId: request.projectId,
      jobId: jobScope,
      planId: workingCheckpoint.planId,
      attemptNumber: attemptNum,
      rawMusicIntent: rawPlan.musicIntent,
      brandAssets: request.brandAssets,
      generateVisualFallbacks: request.generateVisualFallbacks,
      referenceStyleProfile: sanitizedReferenceProfile,
      referenceStyleStrength,
      signal: options?.signal,
      resumeCheckpoint: workingCheckpoint,
      onSceneCheckpoint: options?.onSceneCheckpoint,
      onProviderUsage: options?.onProviderUsage,
    });

    throwIfDirectorAborted(options?.signal);

    // 5. Build style tokens matching requested style preset and reference style
    const styleTokens = this.resolveStyleTokens(stylePreset, resolvedBrand, sanitizedReferenceProfile, referenceStyleStrength);

    // 6. Assemble complete plan (using authoritative post-voiceover scene durations)
    const planId = workingCheckpoint.planId || `plan_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const totalDuration = scenesWithMediaAndAudio.reduce((acc, s) => acc + s.duration, 0);

    const generatedPlan: GeneratedDirectorPlan = {
      planId,
      title: rawPlan.title || (isArabic ? 'مشروع فيديو جديد' : 'New Video Project'),
      targetDuration,
      totalDuration: Number(totalDuration.toFixed(2)),
      aspectRatio,
      stylePreset,
      language: isArabic ? 'ar' : 'en',
      styleTokens,
      referenceStyleProfile: sanitizedReferenceProfile,
      referenceStyleStrength,
      aiMetadata: {
        generationPrompt: prompt,
        creativeDirection: rawPlan.creativeDirection || stylePreset,
        generatedAt: new Date().toISOString(),
      },
      narrativeArc: rawPlan.narrativeArc,
      creativeIntent: rawPlan.creativeIntent,
      sceneCountRationale: rawPlan.sceneCountRationale,
      pacingStrategy: rawPlan.pacingStrategy,
      emotionalProgression: rawPlan.emotionalProgression,
      narrativeBeats: rawPlan.narrativeBeats,
      visualDiversityStrategy: rawPlan.visualDiversityStrategy,
      brandAssets: request.brandAssets,
      selectedBrandLogoId: this.selectRelevantBrandLogo(request.brandAssets, prompt)?.asset.id,
      resolvedBrandIdentity: resolvedBrand,
      assetSelectionDiagnostics,
      integrityReport,
      musicPlan: (() => {
        const providedMusic = request.brandAssets?.find(a => a.role === 'background_music' || a.mediaType === 'audio')
          || (request.backgroundMusicUrl ? { url: request.backgroundMusicUrl, name: request.backgroundMusicName || 'Background Music' } : undefined);

        if (providedMusic?.url) {
          return {
            mood: rawPlan.musicIntent?.mood || 'cinematic',
            genre: rawPlan.musicIntent?.genre || 'ambient cinematic',
            tempo: rawPlan.musicIntent?.tempo || 'medium',
            prompt: rawPlan.musicIntent?.prompt || 'Atmospheric background music bed matching promotional video pace',
            coverage: 'full_project' as const,
            volume: 0.15,
            ducking: true,
            audioUrl: providedMusic.url,
            status: 'assigned' as const,
          };
        }

        return {
          mood: rawPlan.musicIntent?.mood || 'cinematic',
          genre: rawPlan.musicIntent?.genre || 'ambient',
          tempo: rawPlan.musicIntent?.tempo || 'medium',
          prompt: rawPlan.musicIntent?.prompt || 'Atmospheric background music matching video pace',
          coverage: 'full_project' as const,
          volume: 0.15,
          ducking: true,
          status: 'provider_unavailable' as const,
          reasonUnavailable: 'لا يتوفر مزود توليد موسيقى بالذكاء الاصطناعي (مثل Suno أو Udio) مثبت في مستودع المشروع حالياً. يمكن رفع ملف صوتي مرخص كخلفية موسيقية متصلة.',
        };
      })(),
      audioSummary: {
        totalNarrationSegments: scenesWithMediaAndAudio.filter(s => Boolean(s.scriptSegment)).length,
        generatedNarrationCount: scenesWithMediaAndAudio.filter(s => s.audioIntent?.narration?.status === 'generated').length,
        totalSoundEffects: scenesWithMediaAndAudio.reduce((acc, s) => acc + (s.audioIntent?.soundEffects?.length || 0), 0),
        resolvedSoundEffectsCount: scenesWithMediaAndAudio.reduce(
          (acc, s) => acc + (s.audioIntent?.soundEffects?.filter(e => e.status === 'resolved').length || 0),
          0
        ),
        musicStatus: (request.brandAssets?.some(a => a.role === 'background_music' || a.mediaType === 'audio') || request.backgroundMusicUrl)
          ? 'assigned'
          : 'provider_unavailable',
      },
      scenes: scenesWithMediaAndAudio,
    };

    return {
      ...generatedPlan,
      creativePlanContract: normalizeSceneDirectorPlan(generatedPlan),
    };
  }

  /**
   * Generates real audio speech for a specific scene script via ElevenLabs and AudioAssetService.
   */
  public static async generateVoiceoverForScene(params: {
    text: string;
    voiceId?: string;
    voiceName?: string;
    publicOwnerId?: string;
    narrationControls?: import('@/lib/types').NarrationControlSettings;
    explicitSelection?: boolean;
    projectId?: string;
    deterministicKey?: string;
    metadata?: Record<string, string>;
    signal?: AbortSignal;
  }): Promise<{
    audioUrl: string;
    assetKey?: string;
    reused?: boolean;
    assetId?: string;
    generationId?: string;
    duration: number;
  }> {
    throwIfDirectorAborted(params.signal);
    const text = (params.text || '').trim();
    if (!text) {
      throw new Error('Narration text cannot be empty.');
    }

    const apiKey = process.env.ELEVENLABS_API_KEY || '';
    if (!apiKey || apiKey === 'dummy' || apiKey.length < 5) {
      throw new Error('Voice synthesis key is not configured on the server.');
    }

    const voiceId = params.voiceId || defaultMaleArabicVoice.voiceId;
    let resolvedOwnerId = params.publicOwnerId;
    let resolvedVoiceName = params.voiceName;
    if (!resolvedOwnerId && voiceId) {
      try {
        const { getCatalogRowByVoiceId } = await import('@/server/voice/voice-catalog-db');
        const row = await getCatalogRowByVoiceId(voiceId);
        if (row) {
          resolvedOwnerId = row.publicOwnerId;
          resolvedVoiceName = resolvedVoiceName || row.name;
        }
      } catch {}
    }

    throwIfDirectorAborted(params.signal);

    const adapter = directorTestProviders?.createVoiceProvider
      ? directorTestProviders.createVoiceProvider()
      : new ElevenLabsAdapter();
    const assetService = directorTestProviders?.createAudioAssetService
      ? directorTestProviders.createAudioAssetService()
      : new AudioAssetService();
    const ctrl = params.narrationControls;
    const modelId = ctrl?.modelId || 'eleven_multilingual_v2';

    const audioBuffer = await adapter.generateSpeech({
      text,
      voiceId,
      voiceName: resolvedVoiceName,
      publicOwnerId: resolvedOwnerId,
      modelId,
      signal: params.signal,
      stability: ctrl?.stability,
      similarityBoost: ctrl?.similarityBoost,
      style: ctrl?.style,
      speed: ctrl?.speed,
      useSpeakerBoost: ctrl?.useSpeakerBoost,
      languageCode: ctrl?.languageCode,
      allowAutoEnroll: true,
      explicitSelection: Boolean(params.explicitSelection ?? params.voiceId),
    });

    throwIfDirectorAborted(params.signal);

    let measuredDuration: number | null = null;
    try {
      const ms = getMP3Duration(audioBuffer);
      if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0) {
        measuredDuration = Number((ms / 1000).toFixed(2));
      }
    } catch (durErr) {
      console.warn('[SceneDirectorService] Failed to read exact mp3 duration:', durErr);
    }

    const approximateDuration = Math.max(1.5, Number(((text.split(/\s+/).length / 140) * 60).toFixed(2)));
    const finalDuration = measuredDuration || approximateDuration;
    const enrichedMetadata: Record<string, string> | undefined = params.deterministicKey
      ? {
          ...(params.metadata || {}),
          'duration-sec': String(finalDuration),
        }
      : params.metadata;

    let result: { assetId?: string; generationId?: string; url: string; key?: string; reused?: boolean };
    try {
      result = await assetService.saveGeneratedAudio({
        projectId: params.projectId || '00000000-0000-0000-0000-000000000000',
        textContent: text,
        voiceId,
        voiceName: params.voiceName,
        audioBuffer,
        duration: finalDuration,
        deterministicKey: params.deterministicKey,
        metadata: enrichedMetadata,
        signal: params.signal,
      });
    } catch (saveErr: any) {
      if (isDirectorCancellationError(saveErr, params.signal)) {
        throw createDirectorCancelledError();
      }
      console.warn('[SceneDirectorService] saveGeneratedAudio GraphQL warning:', saveErr?.message);
      // Fallback to direct Wasabi S3 upload if GraphQL record creation fails
      const { uploadDeterministicToS3, uploadToS3 } = await import('@/lib/s3-server');
      if (params.deterministicKey) {
        const det = await uploadDeterministicToS3({
          key: params.deterministicKey,
          buffer: audioBuffer,
          contentType: 'audio/mpeg',
          metadata: enrichedMetadata,
          signal: params.signal,
        });
        result = { url: det.url, key: det.key, reused: det.reused };
      } else {
        const s3Url = await uploadToS3(
          audioBuffer,
          'audio/mpeg',
          params.projectId || '00000000-0000-0000-0000-000000000000',
          'mp3',
          params.signal
        );
        result = { url: s3Url };
      }
    }

    return {
      audioUrl: result.url,
      assetKey: result.key || params.deterministicKey,
      reused: Boolean(result.reused),
      assetId: result.assetId,
      generationId: result.generationId,
      duration: finalDuration,
    };
  }

  /**
   * Queries the configured server-side LLM provider with schema constraints.
   */
  private static async queryLLMForPlan(params: {
    prompt: string;
    targetDuration: number;
    aspectRatio: string;
    stylePreset: string;
    language?: 'ar' | 'en' | 'auto';
    brandAssets?: PreGenBrandAsset[];
    referenceStyleProfile?: ReferenceVideoStyleProfile;
    referenceStyleStrength?: ReferenceStyleStrength;
    brandIdentity?: ResolvedBrandIdentity;
    signal?: AbortSignal;
  }): Promise<{
    title: string;
    creativeDirection?: string;
    narrativeArc?: string;
    creativeIntent?: string;
    sceneCountRationale?: string;
    pacingStrategy?: string;
    emotionalProgression?: string[];
    narrativeBeats?: Array<{ purpose: string; sceneIndexes?: number[]; description?: string }>;
    visualDiversityStrategy?: string;
    musicIntent?: {
      mood?: string;
      genre?: string;
      tempo?: string;
      prompt?: string;
      ducking?: boolean;
    };
    scenes: Array<{
      name: string;
      narrativeStage: string;
      duration: number;
      narrativePurpose?: string;
      relationshipToPrevious?: string;
      relationshipToNext?: string;
      uniqueVisualConcept?: string;
      durationRationale?: string;
      shotContinuity?: 'continuous' | 'new_visual' | 'transition';
      scriptSegment: string;
      headlineText: string;
      captionText?: string;
      visualPrompt: string;
      visualAssetType?: 'video' | 'image' | 'motion';
      motionKind?: string;
      visualDesign?: SceneVisualDesignSpec;
      motionData?: any;
      searchKeywords: string[];
      animationInType?: string;
      animationInDirection?: string;
      transitionPresetId?: string;
      soundEffects?: Array<{
        description: string;
        searchKeywords: string[];
        startOffsetSec?: number;
        durationSec?: number;
        volume?: number;
      }>;
    }>;
  }> {
    const isArabic = params.language === 'ar' || (/[\u0600-\u06FF]/.test(params.prompt) && params.language !== 'en');

    // CRITICAL BRIEF ISOLATION: Sanitize vision analysis of brand assets before feeding into LLM.
    // Never allow internal diagnostics, stacktraces, or error strings from screenshots to enter the prompt.
    const userAssetsInfo = params.brandAssets && params.brandAssets.length > 0
      ? `\nProject Media Library Assets (analyzed with AI Vision — assign via "assignedAssetId" ONLY when semantically relevant to the scene and matching the brand in the user's brief):\n` +
        params.brandAssets
          .map((a, idx) => {
            let line = `- Asset ${idx + 1} [ID: "${a.id}"]: "${a.name}" (Role: ${a.role}, Type: ${a.mediaType}, Required: ${!!a.required}${a.assignedSceneStage ? `, Assigned Stage: ${a.assignedSceneStage}` : ''})`;
            if (a.visionAnalysis) {
              const rawDesc = a.visionAnalysis.description || '';
              // Purge diagnostic/troubleshooting language from description
              const cleanDesc = rawDesc
                .replace(/\b(deepinfra|error|exception|stacktrace|trace the|image-transfer|failed to download|400|500|bug|debug)\b.*/gi, '')
                .trim() || (a.role === 'ui_screenshot' ? 'Muejam Studio application user interface' : 'Brand media asset');
              const cleanStyle = a.visionAnalysis.style || 'visual';
              const stage = a.visionAnalysis.suggestedStage || 'core_explanation';
              const cats = Array.isArray(a.visionAnalysis.categories) && a.visionAnalysis.categories.length > 0
                ? a.visionAnalysis.categories.join(', ')
                : a.role;
              const tags = Array.isArray(a.visionAnalysis.semanticTags) && a.visionAnalysis.semanticTags.length > 0
                ? a.visionAnalysis.semanticTags.slice(0, 6).join(', ')
                : '';
              const brand = a.visionAnalysis.brandName ? ` | Brand: "${a.visionAnalysis.brandName}"` : '';
              const ocrText = a.visionAnalysis.extractedText
                ? ` | Visible Text: "${a.visionAnalysis.extractedText.replace(/\b(deepinfra|error|exception|stacktrace)\b.*/gi, '').slice(0, 80)}"`
                : '';
              const tech = `${a.visionAnalysis.aspectRatio ? ` | Ratio: ${a.visionAnalysis.aspectRatio}` : ''}${a.visionAnalysis.hasTransparency ? ' | Transparent PNG/WebP' : ''} | Confidence: ${Math.round((a.visionAnalysis.confidence || 0.85) * 100)}%`;
              line += `\n  * Vision Analysis: ${cleanDesc} | Categories: [${cats}]${tags ? ` | Tags: [${tags}]` : ''}${brand}${ocrText} | Style: ${cleanStyle} | Target Stage: ${stage}${tech}`;
            }
            return line;
          })
          .join('\n') +
        `\n  * BRAND DISAMBIGUATION RULE: If multiple logos or brand assets exist in the list above (e.g., Muejam Studio vs. Ghaymah), ONLY select the logo/asset whose Brand Name or Visible Text matches the brand requested in the user's Creative Brief. Never assign a weak or unrelated asset just because it exists in the project.`
      : '';

    const referenceStyleInfo = params.referenceStyleProfile
      ? `\n\nREFERENCE VIDEO VISUAL STYLE GUIDANCE (Presentation & Design Language ONLY):
The user uploaded a reference video whose aesthetic and animation language should guide the visual presentation of this project:
- Style Family: ${params.referenceStyleProfile.visualStyle.styleFamily}
- Palette: Primary: ${params.referenceStyleProfile.visualStyle.palette.primary}, Secondary: ${params.referenceStyleProfile.visualStyle.palette.secondary}, Background: ${params.referenceStyleProfile.visualStyle.palette.background}, Accent: ${params.referenceStyleProfile.visualStyle.palette.accent}
- Background Treatment: ${params.referenceStyleProfile.visualStyle.backgroundTreatment}
- Visual Density & Whitespace: ${params.referenceStyleProfile.visualStyle.visualDensity} density, ${params.referenceStyleProfile.visualStyle.whitespace} whitespace
- Typography Guidance: ${params.referenceStyleProfile.visualStyle.typography.weight}, Alignment: ${params.referenceStyleProfile.visualStyle.typography.alignment}, Highlight: ${params.referenceStyleProfile.visualStyle.typography.highlightTreatment}
- Composition & Accents: ${params.referenceStyleProfile.visualStyle.composition.productPresentation}, Card Style: ${params.referenceStyleProfile.visualStyle.composition.cardStyle}, Graphic Accents: ${params.referenceStyleProfile.visualStyle.composition.graphicAccents}
- Motion Language: ${params.referenceStyleProfile.visualStyle.motionLanguage.character} (primitives: ${params.referenceStyleProfile.visualStyle.motionLanguage.supportedPrimitives.join(', ')})
- Transitions: ${params.referenceStyleProfile.visualStyle.transitions.character} (patterns: ${params.referenceStyleProfile.visualStyle.transitions.preferredPatterns.join(', ')})
- Ending Card: ${params.referenceStyleProfile.visualStyle.ending.character} (${params.referenceStyleProfile.visualStyle.ending.whitespace} whitespace)
- Style Strength: ${params.referenceStyleStrength || 'balanced'}

STRICT SEPARATION OF STYLE FROM CONTENT:
- The user's Creative Brief below remains the EXCLUSIVE authority for the narrative, subject, brand name, script, and headlines.
- NEVER copy any product names, company names, logos, or marketing claims from the reference video.
- For example, if the reference video was a fintech/banking promo with floating blue cards and the user's brief is about Muejam Studio, produce an advertisement for Muejam Studio using the clean minimalist light/blue aesthetic, floating cards, kinetic highlights, and fluid transitions—NEVER a banking ad!
- Extrapolate these design principles across the full ${params.targetDuration}s duration. Do not loop the reference video or repeat the same scene.`
      : '';

    const brand = params.brandIdentity || BrandIdentityResolver.resolve({
      creativeBrief: params.prompt,
      brandAssets: params.brandAssets,
    });

    const isCloudBrand = brand.isCloudInfrastructure || brand.brandKey === 'ghaymah';

    const canvasDims =
      params.aspectRatio === '9:16'
        ? { width: 1080, height: 1920 }
        : params.aspectRatio === '1:1'
          ? { width: 1080, height: 1080 }
          : { width: 1920, height: 1080 };
    const sharedDoctrine = buildDemoProductionDoctrine({
      width: canvasDims.width,
      height: canvasDims.height,
      aspectRatio: params.aspectRatio,
      includeClassicCardMode: true,
    });

    const systemPrompt = `You are the master AI Video Director of Muejam Studio — a professional video editing and AI media platform.
Your task is to take the user's Creative Brief and generate an authoritative, scene-by-scene video blueprint with visual direction and audio intent.

${sharedDoctrine}

Client Brand Identity: ${brand.brandName} (${brand.brandNameEn})
Official Brand Website: ${brand.websiteUrl}
Primary Brand CTA: ${brand.ctaHeadlineAr} (${brand.ctaHeadlineEn})
Target Total Duration: EXACTLY ${params.targetDuration} seconds.
Choose 1–24 scenes based on the required narrative beats and pacing. The duration is a total-time constraint, not a scene-count formula; do not split a coherent beat merely to increase scene count.
Target Aspect Ratio: ${params.aspectRatio}.
Style Preset: ${params.stylePreset}.${userAssetsInfo}${referenceStyleInfo}

CRITICAL BRIEF ISOLATION & BRAND MANDATES:
1. SOLE AUTHORITY OF THE USER'S CREATIVE BRIEF & BRAND:
   - The user's Creative Brief provided below is the ABSOLUTE and EXCLUSIVE authority for the subject, narrative arc, narration script, and on-screen headlines of this video.
   - BRAND CONTAMINATION PROHIBITION: This video belongs to ${brand.brandName}. NEVER include "Muejam", "studio.muejam.com", or video editor references unless the client is specifically Muejam Studio!
   - NEVER allow any visible text, error message, debugging dialog, code snippet, API issue, or diagnostic string from an uploaded screenshot to become the topic of the video!

2. DOMAIN RELEVANCE & SCENE DIVERSITY (CONTEXT-AWARE CREATIVE DIRECTION):
   - You must independently analyze the client's industry domain (${brand.industryCategory.replace(/_/g, ' ')}), target audience, core product, and value proposition from the Creative Brief.
   - Design an authentic, narrative-driven storyboard tailored specifically to this product—whether it is Cloud & Infrastructure, SaaS, E-Commerce, Fintech, Healthcare, Education, AI, or Consumer Goods.
   - First infer what the brief needs to communicate, its narrative arc, and the distinct beats that deserve their own visual scenes. Combine related beats when continuity is stronger; separate beats only when the idea, evidence, or visual treatment meaningfully changes.
   - Do not force a hook/problem/solution/demo/proof/CTA sequence. Use only stages and scenes justified by the user's brief. A short announcement may resolve in one or two scenes; a tutorial or concept-rich explanation may need more.
   - For brand assets, assign only assets relevant to the brief. A CTA or logo scene is optional unless requested or clearly appropriate.
   - STRICT STORYBOARD DIVERSITY MANDATES:
     * NEVER repeat the same screenshot or visual asset across multiple scenes!
     * Vary visual treatments when the narrative beat changes; retain a coherent composition across a continuous shot when appropriate.
     * Use diverse visual concepts when the brief calls for them, not as mandatory scene-to-scene decoration.
     * STRICTLY FORBIDDEN:
       - DO NOT show video editing timelines, waveform tracks, video editing suites, or Muejam Studio interfaces unless the client is specifically Muejam Studio!
       - DO NOT repeat the same website screenshot across multiple scenes!
       - DO NOT show green matrix code, explosions, or irrelevant stock clips.

3. LANGUAGE FIDELITY:
   ${isArabic ? `CRITICAL LANGUAGE REQUIREMENT: ARABIC.
   - ALL scene names, headlineTexts, scriptSegments, and calls to action MUST be in natural, fluent, professional Arabic.
   - NEVER output English headlines when language is Arabic.
   - If a closing CTA is appropriate, use: "${isArabic ? `${brand.ctaHeadlineAr} | ${brand.websiteUrl}` : `${brand.ctaHeadlineEn} | ${brand.websiteUrl}`}".` : `Language: English. All text in clean English.`}

4. NARRATION PACING & CONTINUOUS AUDIO COVERAGE (ZERO DEAD SILENCE):
   - Narration is the central audio anchor of this video. To eliminate awkward dead silence between scenes:
   - Narration should support the story. Allow intentional pauses, natural sound, or music-only scenes when appropriate.
   - Arabic speech in ElevenLabs reads at approximately 2.4 to 2.7 words per second.
   - STRICT DURATION-TO-WORD CALIBRATION:
     * 3.5 to 4.5 seconds scene: 9 to 12 words (~3.3 - 4.2s speech).
     * 5.0 to 6.5 seconds scene: 13 to 17 words (~4.8 - 5.8s speech).
     * 7.0 to 8.5 seconds scene: 18 to 22 words (~6.2 - 7.8s speech).
     * 9.0 to 11.0 seconds scene: 23 to 28 words (~8.2 - 9.8s speech).
   - NEVER provide a tiny 3-word or 4-word sentence for a 5+ second scene. Write complete, well-formed Arabic sentences that finish naturally 0.2–0.3s before the scene cut.
   - If the brief calls for an outro, resolve its call-to-action naturally before the final frame.

5. BRAND ASSET BINDING:
   ${ASSET_PRIORITY_RULE}
   - ${VOICEOVER_MASTER_CLOCK_RULE}
   - If user brand assets are provided, you MUST bind them to the appropriate scenes using "assignedAssetId": "<asset id>".
   - When featuring a UI screenshot full-bleed inside a vertical/tight frame, optionally include "focusRegion": { "x", "y", "width", "height" } and "cameraMoveType": "push_in" | "pan_lr" | "pan_rl" | "pull_out" | "hold" in "visualDesign". Keep classic card / device-frame layouts available when the brief prefers device frames.
   - Assign a logo asset only when the plan includes an appropriate brand scene.

6. STORY-DRIVEN SCENE COUNT AND PACING:
   - Propose the beat count and scene count yourself from the narrative. Keep related content together when a continuous shot helps; create a new scene when a new beat or visual change earns it.
   - Choose durations per beat, then make their sum exactly ${params.targetDuration}s. Respect the 1–24 scene safety bound, but do not target a preferred count.
   - Provide plan-level narrativeArc, creativeIntent, sceneCountRationale, pacingStrategy, emotionalProgression, narrativeBeats, and visualDiversityStrategy.
   - For every scene provide narrativePurpose, relationshipToPrevious, relationshipToNext, uniqueVisualConcept, durationRationale, and shotContinuity (continuous, new_visual, or transition).

7. SCENE-SPECIFIC VISUAL COMPOSITION & STORYBOARD DIVERSITY (32 SUPPORTED LAYOUTS):
   - For each scene, design a tailored visual composition matching its narrative role.
   - DO NOT reuse the same layout across adjacent scenes! Select from the rich library of 32 supported layouts:
     * Category A (Kinetic Typography & Editorial):
       - "kinetic_centered_headline" (or "hero_showcase"): Centered bold kinetic headline with glowing platform and pill badge.
       - "word_progressive_reveal": Progressive word-by-word reveal for rhythmic emphasis.
       - "highlight_keyword_sweep": Bold headline with animated color highlighter sweeping across key words.
       - "split_typography_statement": High-contrast split typographic layout with asymmetric hierarchy.
       - "stacked_editorial_headline": Editorial-style multi-tier stacked typography with staggered entrance.
       - "side_accent_statement": Left or right aligned statement with dynamic moving accent line.
       - "oversized_numeric_statement": Giant numeric stat statement with explanatory caption.
       - "kinetic_quote_trust": Testimonial or bold quote with oversized quotation marks and speaker badge.
     * Category B (Split-Screen & Media Choreography):
       - "split_full_to_bottom_two_thirds": Media starts full-screen and smoothly shrinks to bottom 62% at 1.2s, revealing top diagram and animated divider.
       - "split_full_to_top_two_thirds": Media smoothly transitions to top 62% with lower explanatory panel.
       - "split_vertical_left_panel": 62% media on right with 38% information card sliding in from left.
       - "split_vertical_right_panel": 62% media on left with 38% information card sliding in from right.
       - "split_horizontal_50_50": Symmetrical top/bottom split with animated horizontal divider.
       - "split_vertical_50_50_comparison": Side-by-side comparison with animated center divider.
       - "pip_corner_callout": Full-bleed media with floating picture-in-picture inset card.
       - "pip_relocating_badge": Center floating card that animates smoothly into corner PIP position.
       - "three_panel_editorial": Three synchronized vertical media columns with staggered entrance.
       - "four_panel_grid": 2x2 responsive grid of animated feature/media cards.
     * Category C (Product Presentation & UI):
       - "product_browser_frame": Framed desktop browser window with macOS controls and URL pill framing product.
       - "product_callout_annotations": Screenshot with animated glowing pin callouts highlighting features.
       - "product_feature_zoom": Ken Burns pan and zoom into a feature detail of the UI screenshot.
       - "product_expanding_card": Product card smoothly expanding from center card into full presentation.
       - "product_layered_depth": Layered isometric cards with controlled 2D depth and staggered pop entrance.
       - "product_side_diagram": Product interface paired with an explanatory diagram panel.
       - "software_workflow_pipeline": Illustrative 3-node software workflow pipeline diagram (Prompt -> AI Engine -> GPU Export).
     * Category D (Explainer, Infographics & Data):
       - "workflow_sequential_steps": 3 sequential numbered step cards with connecting process lines.
       - "horizontal_process_timeline": Horizontal timeline nodes with pulse animations and progress line.
       - "vertical_journey_timeline": Vertical roadmap with pulsating milestone nodes and connecting track.
       - "metric_counter_progress": High-impact animated counter scaled to 70–80% duration with glowing progress fill bar.
       - "comparison_matrix": Multi-row comparison table comparing legacy methods vs. Muejam Studio.
       - "waveform_audio_narration": Animated multi-bar dynamic audio waveform synced with narration.
       - "brand_outro_cta" (or "brand_outro"): Closing brand card with centered logo, concluding headline, glowing CTA button, and website pill.
   - In "captionSpec", specify:
     * preset: one of ["clean_professional", "dynamic_creator", "cinematic", "educational", "minimal_subtitle", "bold_impact", "neon_pulse", "typewriter"].
     * semanticRole: one of ["hook", "normal", "important_point", "technical_term", "statistic", "question", "conclusion", "call_to_action"].
     * emphasisWords: array of 1-3 impactful keywords from the spoken narration to highlight.
     * position: "lower_third" (default) or "bottom".

Output Rules:
1. Return ONLY a valid JSON object matching the requested schema. No markdown outside JSON, no conversational commentary.
2. The narrative arc and stages must fit the brief; do not force absent beats or a CTA.
3. Each scene must have:
   - "name": Concise scene label (e.g. "المشهد 1: المقدمة الجاذبة" or "Hook: The Problem").
   - "narrativeStage": one of ["hook", "setup", "core_explanation", "climax", "payoff", "cta"].
   - "duration": numeric seconds for this scene (sum of durations should be exactly ${params.targetDuration}s).
   - "assignedAssetId": Optional ID of the user brand asset to feature in this scene.
   - "scriptSegment": Spoken voiceover / narration script text for this scene (${isArabic ? 'Natural, engaging Arabic text with proper flow' : 'Engaging English script text'}).
   - "headlineText": Short, punchy on-screen title or headline to display in this scene (max 5-7 words).
   - "captionText": Optional subtitle summary or emphasis.
   - "visualPrompt": Detailed visual description of what b-roll footage or visual imagery should be shown.
   - "visualAssetType": one of ["video", "image", "motion"].
   - "visualDesign": Object specifying:
     * "compositionLayout": one of the supported layout IDs (e.g. "split_full_to_bottom_two_thirds", "kinetic_centered_headline", "product_browser_frame", "metric_counter_progress", "four_panel_grid", "workflow_sequential_steps", "brand_outro_cta"). Preserve the same composition when the plan describes one continuous shot.
     * "backgroundStyle": one of ["ambient_glow", "geometric_layers", "gradient", "abstract_grid", "product_studio"].
     * "captionSpec": { "preset": "clean_professional", "semanticRole": "normal", "emphasisWords": ["keyword"] }
   - "motionData": optional object for motion scenes (e.g. badgeText, statValue, statSuffix, featureCards array with [{icon, title, description}]).
   - "searchKeywords": Array of 2-4 clean English keywords for stock video search (e.g. ["video editing studio", "creator workspace desk", "timeline software detail"]).
   - "animationInType": one of ["fade", "slide", "scale", "pop"].
   - "animationInDirection": one of ["up", "down", "left", "right"] (used if slide).
   - "transitionPresetId": "cross_dissolve" (default) or "slide_left" or "zoom_in". Choose transitions that suit the scene relationship.
   - "soundEffects": Array of 1-2 realistic sound effects for this scene. Each sound effect has:
     * "description": Semantic purpose (e.g. "Cinematic whoosh on transition", "Subtle digital click")
     * "searchKeywords": Array of 1-3 English keywords for audio library search (e.g. ["whoosh", "swoosh transition"], ["impact", "subtle click"])
     * "startOffsetSec": Offset in seconds from scene start (usually 0.0 or 0.5)
     * "durationSec": Desired duration in seconds (0.8 - 2.5)
     * "volume": Relative volume level (0.15 - 0.25)
4. Overall "musicIntent":
   - "mood": e.g. "inspiring", "corporate", "calm", "modern"
   - "genre": e.g. "ambient cinematic", "modern electronic"
   - "tempo": "slow", "medium", "fast"
   - "prompt": Description of ideal music bed
   - "ducking": true

JSON Schema format:
{
  "title": "Video Project Title",
  "creativeDirection": "Short aesthetic summary",
  "narrativeArc": "Story progression that serves the brief",
  "creativeIntent": "Audience and emotional intent",
  "sceneCountRationale": "Why the story needs this number of scenes",
  "pacingStrategy": "How durations and visual changes shape pacing",
  "emotionalProgression": ["starting state", "ending state"],
  "narrativeBeats": [{"purpose": "beat purpose", "sceneIndexes": [0], "description": "what changes"}],
  "visualDiversityStrategy": "How the visual concepts vary meaningfully",
  "musicIntent": {
    "mood": "inspiring",
    "genre": "ambient cinematic",
    "tempo": "medium",
    "prompt": "Uplifting modern background track",
    "ducking": true
  },
  "scenes": [
    {
      "name": "Scene Title",
      "narrativeStage": "hook",
      "duration": 6.5,
      "narrativePurpose": "What this scene contributes to the story",
      "relationshipToPrevious": "How it follows the previous scene or opens the story",
      "relationshipToNext": "How it prepares the next scene or resolves the story",
      "uniqueVisualConcept": "Distinct visual concept for this scene",
      "durationRationale": "Why this beat needs this duration",
      "shotContinuity": "new_visual",
      "assignedAssetId": "optional_asset_id",
      "scriptSegment": "Narration text matching word budget",
      "headlineText": "On-screen Headline",
      "captionText": "Supporting caption",
      "visualPrompt": "Visual scene description",
      "visualAssetType": "motion",
      "visualDesign": {
        "compositionLayout": "hero_showcase",
        "focusRegion": { "x": 10, "y": 15, "width": 75, "height": 55 },
        "cameraMoveType": "push_in",
        "backgroundStyle": "ambient_glow",
        "captionSpec": {
          "preset": "dynamic_creator",
          "semanticRole": "hook",
          "emphasisWords": ["معجم ستوديو", "ذكاء"]
        }
      },
      "motionData": {
        "badgeText": "🚀 AI VIDEO CREATIVE ENGINE"
      },
      "searchKeywords": ["video editing studio", "creator workspace"],
      "animationInType": "slide",
      "animationInDirection": "up",
      "transitionPresetId": "cross_dissolve",
      "soundEffects": [
        {
          "description": "Cinematic whoosh on scene intro",
          "searchKeywords": ["cinematic whoosh", "whoosh"],
          "startOffsetSec": 0.0,
          "durationSec": 1.2,
          "volume": 0.20
        }
      ]
    }
  ]
}`;

    const userPrompt = `Script / Concept Request:\n"""\n${params.prompt}\n"""\n\nGenerate the complete JSON scene plan now.`;

    const messages: LLMMessage[] = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ];

    throwIfDirectorAborted(params.signal);
    const provider = directorTestProviders?.createLlmProvider
      ? directorTestProviders.createLlmProvider()
      : LLMProviderFactory.getProvider();
    const rawResponse = await provider.generateCompletion(messages, true, {
      signal: params.signal,
    });
    throwIfDirectorAborted(params.signal);

    try {
      const parsed = JSON.parse(rawResponse);
      if (!parsed || !Array.isArray(parsed.scenes) || parsed.scenes.length === 0) {
        throw new Error('LLM response JSON did not contain a valid scenes array.');
      }
      return parsed;
    } catch (parseErr) {
      const jsonMatch = rawResponse.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (parsed && Array.isArray(parsed.scenes)) {
          return parsed;
        }
      }
      throw new Error(`Failed to parse AI Director JSON response: ${(parseErr as Error).message}`);
    }
  }

  /**
   * Normalizes scene durations so their sum matches targetDuration smoothly
   * while preserving the relative duration balance proposed for each narrative beat.
   */
  private static normalizeSceneTimings(
    rawScenes: any[],
    targetDuration: number
  ): Array<any> {
    if (!rawScenes || rawScenes.length === 0) return [];
    const count = rawScenes.length;
    const minDur = Math.min(0.5, targetDuration / count);
    const rawTotal = rawScenes.reduce((sum, s) => {
      const dur = typeof s.duration === 'number' && Number.isFinite(s.duration) && s.duration > 0
        ? s.duration
        : 5.0;
      return sum + dur;
    }, 0);
    const scale = rawTotal > 0 ? targetDuration / rawTotal : 1;
    const durations = rawScenes.map((s) => {
      const rawDur = typeof s.duration === 'number' && Number.isFinite(s.duration) && s.duration > 0
        ? s.duration
        : 5.0;
      return Math.max(minDur, Math.round(rawDur * scale * 10) / 10);
    });

    let currentSum = durations.reduce((sum, d) => sum + d, 0);
    let delta = Math.round((targetDuration - currentSum) * 10) / 10;

    let i = count - 1;
    let iterations = 0;
    while (Math.abs(delta) >= 0.05 && iterations < count * 50) {
      iterations++;
      const step = delta > 0 ? 0.1 : -0.1;
      if (durations[i] + step >= minDur) {
        durations[i] = Math.round((durations[i] + step) * 10) / 10;
        delta = Math.round((delta - step) * 10) / 10;
      }
      i = (i - 1 + count) % count;
    }

    return rawScenes.map((s, idx) => ({
      ...s,
      duration: durations[idx],
    }));
  }

  /**
   * Ensures each scene's scriptSegment has a realistic word budget for its allocated duration
   * (~2.0 words/sec for Arabic female narration, ~2.4 words/sec for English) while keeping
   * complete grammatical clauses so voiceover finishes naturally with breathing room.
   */
  private static enforceSceneScriptBudget(rawScenes: any[], isArabic: boolean): any[] {
    if (!rawScenes || rawScenes.length === 0) return [];
    const wordsPerSec = isArabic ? 2.0 : 2.4;

    return rawScenes.map((scene) => {
      const dur = typeof scene.duration === 'number' && scene.duration > 0 ? scene.duration : 5.0;
      const rawScript = (scene.scriptSegment || '').trim();
      if (!rawScript) return scene;

      const availableSpeechSec = Math.max(1.5, dur - 0.65);
      const maxWords = Math.max(4, Math.floor(availableSpeechSec * wordsPerSec));
      const words = rawScript.split(/\s+/).filter(Boolean);

      if (words.length <= maxWords + 2) {
        return scene;
      }

      // Trim cleanly at the nearest punctuation / clause boundary within budget if possible
      const clauses = rawScript.split(/(?<=[.،!؟,;—])\s+/);
      let accumulated = '';
      for (const clause of clauses) {
        const candidate = accumulated ? `${accumulated} ${clause}` : clause;
        const count = candidate.split(/\s+/).filter(Boolean).length;
        if (count <= maxWords + 1) {
          accumulated = candidate;
        } else {
          break;
        }
      }

      if (accumulated && accumulated.split(/\s+/).length >= 4) {
        return {
          ...scene,
          scriptSegment: accumulated.replace(/[،,;—]+$/, '').trim(),
        };
      }

      const trimmedWords = words.slice(0, maxWords).join(' ').replace(/[،,;—]+$/, '').trim();
      return {
        ...scene,
        scriptSegment: trimmedWords,
      };
    });
  }

  /**
   * Validates storyboard scenes against the user's primary creative brief.
   * Strips any leaked diagnostic, troubleshooting, error, or stack-trace content,
   * enforcing language fidelity (Arabic when requested) and domain relevance.
   */
  private static sanitizeAndValidateStoryboard(
    rawScenes: any[],
    creativeBrief: string,
    isArabic: boolean,
    brandIdentity?: ResolvedBrandIdentity
  ): {
    sanitizedScenes: any[];
    integrityReport: StoryboardIntegrityReport;
  } {
    const DIAGNOSTIC_LEAK_PATTERNS = [
      /deepinfra/i,
      /vision\s*error/i,
      /trace\s*the\s*image/i,
      /image\s*path/i,
      /send\s*real\s*image/i,
      /image-transfer/i,
      /failed\s*to\s*download/i,
      /stack\s*trace/i,
      /api\s*error/i,
      /400\s*failed/i,
      /referenceerror/i,
      /debugging/i,
      /troubleshoot/i,
    ];

    const briefLower = creativeBrief.toLowerCase();
    const briefHasDiagnostics = DIAGNOSTIC_LEAK_PATTERNS.some(p => p.test(briefLower));

    const detectedLeaks: string[] = [];
    const warnings: string[] = [];
    let sanitizedCount = 0;

    const sanitizedScenes = rawScenes.map((scene, idx) => {
      let name = scene.name || `المشهد ${idx + 1}`;
      let headline = (scene.headlineText || '').trim();
      let script = (scene.scriptSegment || '').trim();
      let visualPrompt = scene.visualPrompt || '';
      let searchKeywords = Array.isArray(scene.searchKeywords) ? [...scene.searchKeywords] : [];
      let wasSanitized = false;

      // 1. Diagnostic leak purge
      if (!briefHasDiagnostics) {
        for (const pattern of DIAGNOSTIC_LEAK_PATTERNS) {
          if (
            pattern.test(name) ||
            pattern.test(headline) ||
            pattern.test(script) ||
            pattern.test(visualPrompt) ||
            searchKeywords.some(k => pattern.test(k))
          ) {
            const matchStr = pattern.source.replace(/\\s\*/g, ' ');
            if (!detectedLeaks.includes(matchStr)) detectedLeaks.push(matchStr);
            wasSanitized = true;
          }
        }

        if (wasSanitized) {
          sanitizedCount++;
          const bName = brandIdentity?.brandName || (isArabic ? 'غيمة كلاود' : 'Ghaymah Cloud');
          const bDomain = brandIdentity?.websiteUrl || 'ghaymah.systems';
          const bCta = brandIdentity?.ctaHeadlineAr || (isArabic ? `ابدأ مشروعك مع ${bName} | ${bDomain}` : `Start with ${bName} | ${bDomain}`);

          // Replace hijacked diagnostic headline & script with clean marketing copy matching the narrative stage
          if (idx === 0) {
            headline = isArabic ? `الحل المتكامل مع ${bName}` : `Smart Solutions with ${bName}`;
            script = isArabic
              ? `${bName} يمنحك القوة والمرونة لتحقيق أهدافك بكفاءة وسرعة وموثوقية عالية.`
              : `${bName} empowers your workflow with high performance, scalability, and seamless efficiency.`;
            visualPrompt = 'Modern high-tech workspace or infrastructure overview';
            searchKeywords = ['cloud infrastructure', 'modern technology solutions'];
          } else if (idx === 1) {
            headline = isArabic ? 'أداء متفوق. سرعة. أمان.' : 'Performance. Speed. Security.';
            script = isArabic
              ? `بنية تحتية سحابية متقدمة تضمن استقرار أعمالك وأعلى مستويات الأمان والأداء المستمر.`
              : `Advanced infrastructure delivering continuous uptime, high security, and exceptional performance.`;
            visualPrompt = 'Modern cloud network architecture and secure data management';
            searchKeywords = ['cloud network infrastructure', 'enterprise data technology'];
          } else if (scene.narrativeStage === 'cta') {
            headline = bCta;
            script = isArabic
              ? `ابدأ مشروعك القادم الآن واكتشف إمكانيات ${bName} اللامحدودة.`
              : `Launch your next project now and explore the full power of ${bName}.`;
            visualPrompt = 'Prestigious centered brand logo card on sleek dark background';
            searchKeywords = ['brand outro', 'modern technology background'];
          } else {
            headline = isArabic ? `حلول ذكية مصممة لنمو أعمالك` : `Built for Business Growth`;
            script = isArabic
              ? `أدوات متطورة وخدمات موثوقة تلبي احتياجاتك التقنية وتواكب تطلعاتك المستقبلية.`
              : `Modern tools and reliable services designed to power your digital operations.`;
            visualPrompt = 'Modern tech dashboard and digital monitoring monitors';
            searchKeywords = ['cloud dashboard', 'tech enterprise monitoring'];
          }
        }
      }

      // 2. Arabic Language Fidelity & Brand Leakage Enforcement
      if (isArabic) {
        const isOutro = scene.narrativeStage === 'cta';
        const bName = brandIdentity?.brandName || 'غيمة';
        const bDomain = brandIdentity?.websiteUrl || 'ghaymah.systems';
        const bCta = brandIdentity?.ctaHeadlineAr || `ابدأ مشروعك مع ${bName} | ${bDomain}`;

        if (isOutro) {
          if (brandIdentity && brandIdentity.brandKey !== 'muejam') {
            headline = bCta;
          } else if (headline.includes('Try Muejam Studio Free') || !headline.includes('معجم')) {
            headline = 'جرّب معجم ستوديو مجاناً | studio.muejam.com';
          }
        } else if (headline === 'Save. Browse. Reuse.' || headline.toLowerCase().includes('save. browse')) {
          headline = 'أداء متفوق. سرعة. أمان.';
        } else if (!/[\u0600-\u06FF]/.test(headline)) {
          headline = idx === 0
            ? `حلول ذكية مع ${bName}`
            : (idx === 1 ? 'أداء فائق وموثوقية سحابية' : 'بنية تحتية متطورة لنموك');
        }

        if (!/[\u0600-\u06FF]/.test(script)) {
          script = `${bName} يمنحك كل ما تحتاجه للارتقاء بأعمالك ومشاريعك بأعلى جودة وموثوقية.`;
        }

        // Scrub any accidental Muejam leakage if this is an external brand project
        if (brandIdentity && brandIdentity.brandKey !== 'muejam') {
          headline = headline.replace(/studio\.muejam\.com/gi, bDomain);
          headline = headline.replace(/جرّب\s*معجم\s*ستوديو\s*مجان[اًا]/gi, bCta);
          headline = headline.replace(/معجم\s*ستوديو/gi, bName);
          script = script.replace(/studio\.muejam\.com/gi, bDomain);
          script = script.replace(/جرّب\s*معجم\s*ستوديو\s*مجان[اًا]/gi, bCta);
          script = script.replace(/معجم\s*ستوديو/gi, bName);
        }
      }

      // 3. Stock Keyword Sanitization: purge code/error keywords if not in brief
      const briefMentionsCode = /code|coding|programming|developer|برمجة|مطور/i.test(creativeBrief);
      if (!briefMentionsCode) {
        searchKeywords = searchKeywords.filter(k => {
          const lk = k.toLowerCase();
          return !lk.includes('code') && !lk.includes('programming') && !lk.includes('hacker') && !lk.includes('error') && !lk.includes('terminal');
        });
        if (searchKeywords.length === 0) {
          searchKeywords = idx === 1 ? ['video editing software timeline', 'project library'] : ['video editing studio workspace', 'creator desk'];
        }
      }

      return {
        ...scene,
        name,
        headlineText: headline,
        scriptSegment: script,
        visualPrompt,
        searchKeywords,
      };
    });

    const isValid = detectedLeaks.length === 0;
    if (sanitizedCount > 0) {
      warnings.push(`تم تطهير ${sanitizedCount} مشاهد من نصوص تشخيصية أو برمجية دخيلة وإعادتها لمسار البريف التسويقي.`);
    }

    return {
      sanitizedScenes,
      integrityReport: {
        isValid,
        briefTopic: creativeBrief.slice(0, 100),
        language: isArabic ? 'ar' : 'en',
        sanitizedScenesCount: sanitizedCount,
        detectedDiagnosticLeaks: detectedLeaks,
        warnings,
      },
    };
  }

  /**
   * Generates a structured, deterministic MotionGraphicsDocument tailored to a specific scene's brief.
   * Delegates to SceneMotionDesigner for bespoke compositions, real multi-layer backgrounds, and dynamic choreography.
   */
  public static generateMotionDocumentForScene(params: {
    scene: any;
    duration: number;
    aspectRatio: string;
    stylePreset?: string;
    isArabic: boolean;
    brandName?: string;
    primaryColor?: string;
    logoUrl?: string;
    screenshotUrl?: string;
    websiteUrl?: string;
    ctaButtonText?: string;
    referenceStyleProfile?: ReferenceVideoStyleProfile;
    referenceStyleStrength?: ReferenceStyleStrength;
    visualDesignSpec?: SceneVisualDesignSpec;
    previousLayout?: any;
  }): MotionGraphicsDocument {
    return SceneMotionDesigner.designMotionDocumentForScene(params);
  }

  /**
   * Disambiguates and selects the single relevant brand logo for the video brief
   * when one or multiple company logos exist in the project's Media Library.
   */
  public static selectRelevantBrandLogo(
    brandAssets?: PreGenBrandAsset[],
    creativeBrief?: string
  ): { asset: PreGenBrandAsset; confidence: number; reason: string } | undefined {
    if (!brandAssets || brandAssets.length === 0) return undefined;

    const logoCandidates = brandAssets.filter(
      (a) =>
        a.mediaType === 'image' &&
        (a.role === 'logo' ||
          a.visionAnalysis?.canonicalRole === 'logo' ||
          a.visionAnalysis?.categories?.includes('company_logo') ||
          a.visionAnalysis?.categories?.includes('brand_symbol'))
    );

    if (logoCandidates.length === 0) return undefined;

    const briefLower = (creativeBrief || '').toLowerCase();
    const BRAND_SYNONYM_GROUPS: string[][] = [
      ['muejam', 'معجم', 'مُعجم', 'استوديو معجم', 'معجم ستوديو', 'muejam studio'],
      ['ghaymah', 'غيمة', 'غيمه', 'سحابة غيمة', 'ghaymah cloud'],
    ];

    // Identify which brand groups are mentioned in the creative brief
    const briefMentionedGroups = BRAND_SYNONYM_GROUPS.filter((group) =>
      group.some((term) => briefLower.includes(term))
    );

    const scored = logoCandidates.map((logo) => {
      const vision = logo.visionAnalysis;
      const assetCorpus = [
        logo.name || '',
        vision?.brandName || '',
        vision?.extractedText || '',
        ...(vision?.visibleText || []),
        vision?.description || '',
        ...(vision?.semanticTags || []),
      ]
        .join(' ')
        .toLowerCase();

      let score = typeof vision?.confidence === 'number' ? vision.confidence * 0.6 + 0.25 : 0.78;
      let reason = vision?.brandName
        ? `شعار العلامة التجارية (${vision.brandName}) متوافق مع سياق الفيديو`
        : `شعار العلامة التجارية المرفوع في أصول المشروع`;

      // Check direct brand name match in brief
      const detectedBrand = (vision?.brandName || '').trim().toLowerCase();
      if (detectedBrand && detectedBrand.length >= 2 && briefLower.includes(detectedBrand)) {
        score = Math.max(score, 0.94);
        reason = `تطابق مباشر لشعار العلامة التجارية "${vision?.brandName}" مع موضوع الفيديو`;
      }

      // Check synonym group match / conflict
      for (const group of BRAND_SYNONYM_GROUPS) {
        const assetMatchesGroup = group.some((term) => assetCorpus.includes(term));
        const briefMatchesGroup = group.some((term) => briefLower.includes(term));

        if (assetMatchesGroup && briefMatchesGroup) {
          score = Math.max(score, 0.95);
          reason = `تم اختيار شعار "${vision?.brandName || group[1] || logo.name}" لتطابقه مع العلامة التجارية المذكورة في وصف الفيديو`;
        } else if (assetMatchesGroup && !briefMatchesGroup && briefMentionedGroups.length > 0) {
          // Explicit brand conflict (e.g., Ghaymah logo when brief is about Muejam Studio)
          score = 0.20;
          reason = `شعار لعلامة تجارية أخرى غير مذكورة في وصف الفيديو`;
        }
      }

      // Also check if detectedBrand is explicitly a different brand not in brief while another logo matches
      if (
        detectedBrand &&
        detectedBrand.length >= 3 &&
        !briefLower.includes(detectedBrand) &&
        logoCandidates.length > 1
      ) {
        const hasMatchingSibling = logoCandidates.some((other) => {
          if (other.id === logo.id) return false;
          const otherBrand = (other.visionAnalysis?.brandName || other.name || '').toLowerCase();
          return otherBrand.length >= 2 && briefLower.includes(otherBrand);
        });
        if (hasMatchingSibling) {
          score = Math.min(score, 0.30);
        }
      }

      // Bonus for alpha transparency
      if (vision?.hasTransparency) {
        score = Math.min(0.99, score + 0.04);
      }

      return { asset: logo, confidence: Number(score.toFixed(2)), reason };
    });

    scored.sort((a, b) => b.confidence - a.confidence);
    const best = scored[0];
    if (!best || best.confidence < 0.50) {
      return undefined;
    }
    return best;
  }

  /**
   * Multi-factor semantic scoring of a project asset for a given scene.
   * Enforces Confidence-Aware Selection:
   * - High (>= 0.75): auto-select
   * - Medium (0.50 - 0.74): select with concise reason
   * - Low (< 0.50): reject (fall back to stock, generated visual, or Motion Graphics)
   */
  private static scoreAssetForScene(params: {
    asset: PreGenBrandAsset;
    rawScene: any;
    sceneIndex: number;
    totalScenes: number;
    stage: NarrativeStage;
    creativeBrief?: string;
    usageCount: number;
    selectedBrandLogoId?: string;
  }): { score: number; confidenceTier: 'high' | 'medium' | 'low'; reason: string } {
    const {
      asset,
      rawScene,
      sceneIndex,
      totalScenes,
      stage,
      creativeBrief,
      usageCount,
      selectedBrandLogoId,
    } = params;

    if (asset.role === 'background_music' || asset.mediaType === 'audio') {
      return { score: 0, confidenceTier: 'low', reason: 'ملف صوتي' };
    }

    // If this asset is a logo, only allow the disambiguated relevant brand logo, and only on intro/outro scenes
    if (
      asset.role === 'logo' ||
      asset.visionAnalysis?.canonicalRole === 'logo' ||
      asset.visionAnalysis?.categories?.includes('company_logo')
    ) {
      if (selectedBrandLogoId && asset.id !== selectedBrandLogoId) {
        return {
          score: 0.15,
          confidenceTier: 'low',
          reason: 'شعار لعلامة تجارية غير مطابقة لموضوع الفيديو',
        };
      }
      if (stage === 'cta' || sceneIndex === totalScenes - 1) {
        return {
          score: 0.92,
          confidenceTier: 'high',
          reason: `شعار العلامة التجارية في مشهد الختام والدعوة لاتخاذ إجراء (CTA)`,
        };
      }
      if (stage === 'hook' && sceneIndex === 0 && rawScene.assignedAssetId === asset.id) {
        return {
          score: 0.84,
          confidenceTier: 'high',
          reason: `شعار العلامة التجارية في المشهد الافتتاحي`,
        };
      }
      return {
        score: 0.35,
        confidenceTier: 'low',
        reason: 'يُفضل وضع الشعار في الافتتاحية أو الختام أو كعلامة مائية فقط',
      };
    }

    const vision = asset.visionAnalysis;
    const briefLower = (creativeBrief || '').toLowerCase();

    // Generic brand conflict check on non-logo assets (prevents platform or third-party asset cross-contamination)
    const detectedBrand = (vision?.brandName || '').trim().toLowerCase();
    if (detectedBrand && detectedBrand.length >= 3) {
      const briefMentionsDetected = briefLower.includes(detectedBrand);
      const isPlatformLeakage = (detectedBrand.includes('muejam') || detectedBrand.includes('معجم')) && !briefLower.includes('muejam') && !briefLower.includes('معجم');
      if (isPlatformLeakage || (!briefMentionsDetected && (detectedBrand.includes('ghaymah') || detectedBrand.includes('غيمة')) && !briefLower.includes('ghaymah') && !briefLower.includes('غيمة'))) {
        return {
          score: 0.15,
          confidenceTier: 'low',
          reason: `الأصل ينتمي لعلامة تجارية مختلفة (${vision?.brandName}) عن موضوع الفيديو`,
        };
      }
    }

    let score = 0.35;
    const reasons: string[] = [];

    // 1. Direct LLM assignment boost
    if (rawScene.assignedAssetId && rawScene.assignedAssetId === asset.id) {
      score += 0.32;
      reasons.push('مختار سياقياً لهذا المشهد');
    }

    // 2. Explicit user assignment by scene index or narrative stage
    if (typeof asset.assignedSceneIndex === 'number' && asset.assignedSceneIndex === sceneIndex) {
      score += 0.40;
      reasons.push(`معيّن للمشهد رقم ${sceneIndex + 1}`);
    } else if (asset.assignedSceneStage && asset.assignedSceneStage === stage) {
      score += 0.28;
      reasons.push(`مناسب لمرحلة المشهد (${stage})`);
    }

    // 3. Role & Narrative Stage alignment
    const role = asset.role;
    if (
      role === 'ui_screenshot' &&
      stage !== 'cta'
    ) {
      const isPrimaryDemoStage = stage === 'core_explanation' || stage === 'solution' || stage === 'setup' || stage === 'proof' || sceneIndex >= 1;
      score += isPrimaryDemoStage ? 0.34 : 0.24;
      reasons.push('لقطة شاشة لواجهة التطبيق توضح شرح الميزة عملياً');
    } else if (
      role === 'product_image' &&
      stage !== 'cta'
    ) {
      score += 0.32;
      reasons.push('صورة منتج تبرز الحل الرئيسي في المشهد');
    } else if (role === 'main_footage' && (stage === 'hook' || stage === 'setup' || stage === 'problem')) {
      score += 0.26;
      reasons.push('لقطة مرئية رئيسية مناسبة لافتتاحية أو تمهيد المشهد');
    } else if (role === 'supporting_visual' && stage !== 'cta') {
      score += 0.24;
      reasons.push('عنصر بصري داعم يعزز فكرة المشهد');
    }

    // 4. Vision suggestedStage alignment
    if (vision?.suggestedStage && vision.suggestedStage === stage) {
      score += 0.14;
    }

    // 5. Semantic keyword overlap between scene text and Vision analysis
    const sceneText = [
      rawScene.name || '',
      rawScene.headlineText || '',
      rawScene.scriptSegment || '',
      rawScene.visualPrompt || '',
      ...(Array.isArray(rawScene.searchKeywords) ? rawScene.searchKeywords : []),
    ]
      .join(' ')
      .toLowerCase();

    const assetTokens = [
      asset.name || '',
      vision?.description || '',
      vision?.extractedText || '',
      vision?.brandName || '',
      ...(vision?.semanticTags || []),
      ...(vision?.objects || []),
    ]
      .join(' ')
      .toLowerCase()
      .split(/[\s,،.|/_-]+/)
      .filter((w) => w.length >= 3);

    const uniqueAssetTokens = Array.from(new Set(assetTokens));
    let matchedTokens = 0;
    for (const token of uniqueAssetTokens) {
      if (sceneText.includes(token)) {
        matchedTokens++;
      }
    }
    if (matchedTokens > 0) {
      const semanticBoost = Math.min(0.24, matchedTokens * 0.06);
      score += semanticBoost;
      if (reasons.length === 0) {
        reasons.push('تطابق دلالي بين محتوى الصورة وسيناريو المشهد');
      }
    }

    // 6. Factor in Vision confidence & quality
    if (typeof vision?.confidence === 'number') {
      score = score * (0.78 + 0.22 * vision.confidence);
    }
    if (vision?.qualityIssues && vision.qualityIssues.length > 0) {
      score -= 0.08;
    }

    // 7. Strong anti-duplication penalty so distinct screenshots are distributed across scenes
    if (usageCount > 0 && (role as string) !== 'logo') {
      score -= 0.55 * usageCount;
    } else if (usageCount > 0 && asset.reusable) {
      score -= 0.18 * usageCount;
    }

    const clampedScore = Number(Math.max(0, Math.min(0.99, score)).toFixed(2));
    const confidenceTier: 'high' | 'medium' | 'low' =
      clampedScore >= 0.75 ? 'high' : clampedScore >= 0.50 ? 'medium' : 'low';

    const finalReason =
      reasons.length > 0
        ? reasons[0]
        : vision?.suggestedUsageRationale || 'مناسب بصرياً لسياق المشهد';

    return {
      score: clampedScore,
      confidenceTier,
      reason: finalReason,
    };
  }

  /**
   * Resolves visual stock footage and real audio assets for all scenes.
   */
  private static async resolveMediaAndAudioForScenes(params: {
    scenes: any[];
    creativeBrief?: string;
    aspectRatio: string;
    includeStock: boolean;
    voiceId?: string;
    voiceName?: string;
    voicePublicOwnerId?: string;
    narrationControls?: import('@/lib/types').NarrationControlSettings;
    perSceneVoiceOverrides?: import('@/lib/types').ProjectVoiceSettings['perSceneOverrides'];
    generateNarration: boolean;
    projectId?: string;
    jobId?: string;
    planId?: string;
    attemptNumber?: number;
    rawMusicIntent?: any;
    brandAssets?: PreGenBrandAsset[];
    generateVisualFallbacks?: boolean;
    referenceStyleProfile?: ReferenceVideoStyleProfile;
    referenceStyleStrength?: ReferenceStyleStrength;
    signal?: AbortSignal;
    resumeCheckpoint?: SceneDirectorCheckpointState | null;
    onSceneCheckpoint?: (checkpoint: SceneDirectorCheckpointState) => Promise<void> | void;
    onProviderUsage?: (ev: DirectorProviderUsageEvent & {
      kind: 'elevenlabs_tts' | 'flux_image';
      sceneIndex: number;
    }) => Promise<void> | void;
  }): Promise<{
    resolvedScenes: GeneratedDirectorScene[];
    assetSelectionDiagnostics: AssetSelectionDiagnostic[];
  }> {
    throwIfDirectorAborted(params.signal);
    const {
      scenes,
      creativeBrief,
      aspectRatio,
      includeStock,
      voiceId,
      voiceName,
      voicePublicOwnerId,
      narrationControls,
      perSceneVoiceOverrides,
      generateNarration,
      projectId,
      rawMusicIntent,
      brandAssets,
      generateVisualFallbacks,
      referenceStyleProfile,
      referenceStyleStrength,
    } = params;

    const attemptNum = params.attemptNumber ?? 0;
    const jobScope = params.jobId || params.planId || projectId || 'sync';
    const s3Mod = await import('@/lib/s3-server');

    const verifyS3Asset = async (
      candidateKey: string | undefined,
      fallbackStoredUrl?: string
    ): Promise<{
      verified: boolean;
      key?: string;
      url?: string;
      metadata?: Record<string, string>;
    }> => {
      throwIfDirectorAborted(params.signal);
      if (!s3Mod.isS3StorageConfigured()) {
        return { verified: false };
      }
      const bucket = s3Mod.getDefaultS3BucketName();
      if (!bucket) return { verified: false };
      const resolvedKey =
        candidateKey ||
        (fallbackStoredUrl ? s3Mod.parseS3Reference(fallbackStoredUrl)?.key : undefined);
      if (!resolvedKey) return { verified: false };
      const cleanKey = resolvedKey.replace(/^\/+/, '');
      const head = await s3Mod.headS3Object(cleanKey, bucket, params.signal);
      if (head.exists && (head.contentLength ?? 0) > 0) {
        return {
          verified: true,
          key: cleanKey,
          url: `${s3Mod.WASABI_ENDPOINT}/${bucket}/${cleanKey}`,
          metadata: head.metadata,
        };
      }
      return { verified: false, key: cleanKey };
    };

    const workingScenesCheckpoint: Record<string, DirectorSceneCheckpoint> = {
      ...(params.resumeCheckpoint?.scenes || {}),
    };
    const workingSceneOrder: string[] = [...(params.resumeCheckpoint?.sceneOrder || [])];
    const workingUsageRecords: DirectorProviderUsageRecord[] = [
      ...(params.resumeCheckpoint?.providerUsageRecords || []),
    ];
    const emittedUsageOpIds = new Set<string>(workingUsageRecords.map((r) => r.operationId));

    const emitSceneCheckpoint = async (sceneCp: DirectorSceneCheckpoint) => {
      throwIfDirectorAborted(params.signal);
      workingScenesCheckpoint[sceneCp.sceneId] = sceneCp;
      if (!workingSceneOrder.includes(sceneCp.sceneId)) {
        workingSceneOrder.push(sceneCp.sceneId);
      }
      if (params.onSceneCheckpoint) {
        const snapshot: SceneDirectorCheckpointState = {
          version: '1.0',
          jobId: params.jobId || params.resumeCheckpoint?.jobId,
          planId: params.planId || params.resumeCheckpoint?.planId,
          planFingerprint: params.resumeCheckpoint?.planFingerprint,
          llmPlanCompleted: params.resumeCheckpoint?.llmPlanCompleted,
          rawPlanSnapshot: params.resumeCheckpoint?.rawPlanSnapshot,
          scenes: { ...workingScenesCheckpoint },
          sceneOrder: [...workingSceneOrder],
          providerUsageRecords: [...workingUsageRecords],
          updatedAt: new Date().toISOString(),
        };
        await params.onSceneCheckpoint(snapshot);
      }
    };

    const recordFreshSceneUsage = async (
      ev: {
        operationId: string;
        kind: 'elevenlabs_tts' | 'flux_image';
        sceneId: string;
        sceneIndex: number;
        contentFingerprint: string;
        assetKey?: string;
        text?: string;
        url?: string;
        costUsd?: number;
      },
      sceneUsageList: DirectorProviderUsageRecord[]
    ) => {
      throwIfDirectorAborted(params.signal);
      if (emittedUsageOpIds.has(ev.operationId)) {
        return;
      }
      emittedUsageOpIds.add(ev.operationId);
      const rec: DirectorProviderUsageRecord = {
        operationId: ev.operationId,
        attemptNumber: attemptNum,
        kind: ev.kind,
        sceneId: ev.sceneId,
        sceneIndex: ev.sceneIndex,
        contentFingerprint: ev.contentFingerprint,
        assetKey: ev.assetKey,
        textLength: ev.text ? ev.text.trim().length : undefined,
        text: ev.text,
        costUsd: ev.costUsd,
        reused: false,
        createdAt: new Date().toISOString(),
      };
      workingUsageRecords.push(rec);
      sceneUsageList.push(rec);
      await params.onProviderUsage?.({
        ...ev,
        reused: false,
      });
    };

    // 1. Stock Visual Provider (Pixabay)
    let pixabay: Pick<PixabayProvider, 'searchVideos' | 'searchImages'> | null = null;
    if (directorTestProviders?.createStockProvider) {
      pixabay = includeStock ? directorTestProviders.createStockProvider() : null;
    } else {
      const hasPixabayKey = Boolean(process.env.PIXABAY_API_KEY && process.env.PIXABAY_API_KEY.length > 5);
      if (includeStock && hasPixabayKey) {
        try {
          pixabay = new PixabayProvider();
        } catch (err) {
          console.warn('[SceneDirectorService] Pixabay provider init skipped:', err);
        }
      }
    }

    // 2. Sound Effects Provider (SFXMint - CC0)
    const sfxProvider: Pick<SFXMintProvider, 'search'> = directorTestProviders?.createSfxProvider
      ? directorTestProviders.createSfxProvider()
      : new SFXMintProvider();

    const orientation = aspectRatio === '9:16' ? 'vertical' : (aspectRatio === '16:9' ? 'horizontal' : 'all');
    const resolvedScenes: GeneratedDirectorScene[] = [];
    const consumedAssetIds = new Set<string>();
    const assetUsageCounts = new Map<string, number>();
    const validBrandAssetIds = new Set<string>((brandAssets || []).map((a) => a.id).filter(Boolean));
    const relevantLogoMatch = this.selectRelevantBrandLogo(brandAssets, creativeBrief);
    const relevantLogoAsset = relevantLogoMatch?.asset;
    const resolvedBrand = BrandIdentityResolver.resolve({
      creativeBrief,
      brandAssets,
      selectedLogoUrl: relevantLogoAsset?.url,
    });
    const usedStockUrls = new Set<string>();
    let hasUsedKeyboardClip = false;
    let previousLayout: any = undefined;
    let matchedScreenshotSceneCounter = 0;

    // Track per-asset diagnostics across all scenes
    const assetDiagTracker = new Map<
      string,
      {
        asset: PreGenBrandAsset;
        bestScore: number;
        bestReason: string;
        selectedSceneIds: string[];
        selectedSceneNames: string[];
      }
    >();

    for (const ba of brandAssets || []) {
      if (!ba.id || ba.role === 'background_music' || ba.mediaType === 'audio') continue;
      assetDiagTracker.set(ba.id, {
        asset: ba,
        bestScore: 0,
        bestReason: ba.visionStatus !== 'completed' && !ba.visionAnalysis
          ? 'لم يتم اكتمال التحليل البصري (Vision Analysis) لهذا الأصل قبل التخطيط'
          : 'لم يتجاوز عتبة التطابق الدلالي مع مشاهد الفيديو',
        selectedSceneIds: [],
        selectedSceneNames: [],
      });
    }

    for (let i = 0; i < scenes.length; i++) {
      throwIfDirectorAborted(params.signal);
      const raw = scenes[i];
      const sceneId: string =
        (typeof raw.sceneId === 'string' && raw.sceneId.trim() ? raw.sceneId.trim() : '') ||
        `scene_${i + 1}_${crypto
          .createHash('sha256')
          .update(`${jobScope}:${i}`)
          .digest('hex')
          .slice(0, 6)}`;
      const slotId: string =
        (typeof raw.slotId === 'string' && raw.slotId.trim() ? raw.slotId.trim() : '') ||
        `slot_${sceneId}_visual`;

      const narrativeStages: NarrativeStage[] = [
        'hook', 'setup', 'core_explanation', 'climax', 'payoff', 'cta', 'problem', 'solution', 'proof', 'custom'
      ];
      const stage: NarrativeStage = narrativeStages.includes(raw.narrativeStage)
        ? raw.narrativeStage
        : (i === 0 ? 'hook' : 'core_explanation');

      const scriptText = (raw.scriptSegment || '').trim();
      const sceneOverride =
        perSceneVoiceOverrides?.[sceneId] || perSceneVoiceOverrides?.[`scene_0${i + 1}`];
      const effectiveSceneVoiceId = sceneOverride?.voiceId || voiceId || raw.voiceId;
      const effectiveSceneVoiceName = sceneOverride?.voiceName || voiceName || raw.voiceName;
      const effectiveSceneOwnerId = sceneOverride?.publicOwnerId || voicePublicOwnerId;
      const effectiveSceneControls = {
        ...(narrationControls || {}),
        ...(sceneOverride?.controls || {}),
      };

      const narrationFingerprint = computeDirectorNarrationFingerprint({
        text: scriptText,
        voiceId: effectiveSceneVoiceId,
        narrationControls: effectiveSceneControls,
      });
      const visualPromptFingerprint = computeDirectorVisualPromptFingerprint({
        visualPrompt: raw.visualPrompt,
        sceneName: raw.name,
        aspectRatio,
      });
      const scenePlanFingerprint = computeDirectorScenePlanFingerprint({
        sceneId,
        sceneIndex: i,
        rawScene: raw,
        aspectRatio,
        narrationFingerprint,
        visualPromptFingerprint,
        referenceStyleStrength,
        brandKey: resolvedBrand.brandKey,
      });

      const prevCp = workingScenesCheckpoint[sceneId];
      let hadMissingS3Asset = false;

      // Fast-path: Reuse verified completed scene from durable checkpoint if fingerprints match AND S3 objects exist
      if (
        prevCp?.status === 'completed' &&
        prevCp.resolvedScene &&
        prevCp.scenePlanFingerprint === scenePlanFingerprint &&
        prevCp.narrationFingerprint === narrationFingerprint &&
        prevCp.visualPromptFingerprint === visualPromptFingerprint
      ) {
        const ttsCheck =
          prevCp.tts.status === 'completed'
            ? await verifyS3Asset(prevCp.tts.assetKey, prevCp.tts.audioUrl)
            : { verified: true };
        const imgCheck =
          prevCp.image.status === 'completed'
            ? await verifyS3Asset(prevCp.image.assetKey, prevCp.image.imageUrl)
            : { verified: true };

        if (ttsCheck.verified && imgCheck.verified) {
          const reusedScene = prevCp.resolvedScene;
          const uId = reusedScene.assetSlot?.userAssetId;
          if (uId && validBrandAssetIds.has(uId)) {
            assetUsageCounts.set(uId, (assetUsageCounts.get(uId) || 0) + 1);
            const ba = brandAssets?.find((a) => a.id === uId);
            if (ba && !ba.reusable && ba.role !== 'logo') {
              consumedAssetIds.add(uId);
            }
            if (ba && (ba.role === 'ui_screenshot' || ba.role === 'product_image')) {
              matchedScreenshotSceneCounter++;
            }
            const tracked = assetDiagTracker.get(uId);
            if (tracked) {
              tracked.selectedSceneIds.push(sceneId);
              tracked.selectedSceneNames.push(reusedScene.name);
              tracked.bestScore = Math.max(
                tracked.bestScore,
                reusedScene.assetSlot?.selectionConfidence ?? 0.85
              );
              tracked.bestReason =
                reusedScene.assetSlot?.selectionReason || tracked.bestReason;
            }
          }
          if (
            reusedScene.assetSlot?.sourceType === 'stock' &&
            reusedScene.assetSlot?.defaultAssetUrl
          ) {
            usedStockUrls.add(reusedScene.assetSlot.defaultAssetUrl);
          }
          if (reusedScene.motionGraphics?.layoutId) {
            previousLayout = reusedScene.motionGraphics.layoutId;
          }
          for (const manifestItem of reusedScene.assetManifest?.selectedAssets || []) {
            if (manifestItem.role === 'logo') {
              const logoTracked = assetDiagTracker.get(manifestItem.assetId);
              if (logoTracked && !logoTracked.selectedSceneIds.includes(sceneId)) {
                logoTracked.selectedSceneIds.push(sceneId);
                logoTracked.selectedSceneNames.push(reusedScene.name);
                logoTracked.bestScore = Math.max(logoTracked.bestScore, manifestItem.confidence);
                logoTracked.bestReason = manifestItem.reason;
              }
            }
          }

          const nowStr = new Date().toISOString();
          const verifiedCp: DirectorSceneCheckpoint = {
            ...prevCp,
            tts:
              prevCp.tts.status === 'completed'
                ? {
                    ...prevCp.tts,
                    assetKey: ttsCheck.key || prevCp.tts.assetKey,
                    audioUrl: ttsCheck.url || prevCp.tts.audioUrl,
                    verifiedInS3: true,
                    verifiedAt: nowStr,
                    reusedFromS3: true,
                  }
                : prevCp.tts,
            image:
              prevCp.image.status === 'completed'
                ? {
                    ...prevCp.image,
                    assetKey: imgCheck.key || prevCp.image.assetKey,
                    imageUrl: imgCheck.url || prevCp.image.imageUrl,
                    verifiedInS3: true,
                    verifiedAt: nowStr,
                    reusedFromS3: true,
                  }
                : prevCp.image,
            assetVerificationStatus:
              prevCp.tts.status === 'completed' || prevCp.image.status === 'completed'
                ? 'verified'
                : 'not_applicable',
            updatedAt: nowStr,
          };
          await emitSceneCheckpoint(verifiedCp);
          resolvedScenes.push(reusedScene);
          continue;
        } else {
          hadMissingS3Asset = true;
        }
      }

      const sceneUsageRecords: DirectorProviderUsageRecord[] = [
        ...(prevCp?.providerUsageRecords || []),
      ];

      // --- STEP A: AUTHORITATIVE VOICEOVER GENERATION FIRST ---
      // Generate narration first so the actual spoken audio duration drives scene duration
      // and Motion Graphics duration without ever truncating sentences.
      let narrationTargetDuration = raw.duration;
      let narrationAudioUrl: string | undefined = undefined;
      let narrationAssetKey: string | undefined = undefined;
      let narrationAssetId: string | undefined = undefined;
      let narrationGenId: string | undefined = undefined;
      let narrationStatus: 'generated' | 'pending' | 'not_requested' | 'failed' = 'pending';
      let narrationError: string | undefined = undefined;
      let ttsCp: DirectorSceneTtsCheckpoint = {
        status: scriptText ? (generateNarration ? 'pending' : 'not_requested') : 'not_requested',
        narrationFingerprint,
        verifiedInS3: false,
      };

      if (scriptText) {
        if (generateNarration && process.env.ELEVENLABS_API_KEY) {
          const deterministicTtsKey = buildDeterministicDirectorAssetKey({
            projectId,
            jobId: jobScope,
            sceneId,
            operation: 'tts',
            contentFingerprint: narrationFingerprint,
            extension: 'mp3',
          });
          const candidateTtsKey =
            prevCp?.tts?.status === 'completed' &&
            prevCp.tts.narrationFingerprint === narrationFingerprint &&
            prevCp.tts.assetKey
              ? prevCp.tts.assetKey
              : deterministicTtsKey;
          const priorMatchedAudioUrl =
            prevCp?.tts?.status === 'completed' &&
            prevCp.tts.narrationFingerprint === narrationFingerprint
              ? prevCp.tts.audioUrl
              : undefined;

          const existingTts = await verifyS3Asset(candidateTtsKey, priorMatchedAudioUrl);

          if (existingTts.verified && existingTts.url && existingTts.key) {
            let reusedDur =
              prevCp?.tts?.narrationFingerprint === narrationFingerprint &&
              typeof prevCp.tts.durationSec === 'number' &&
              prevCp.tts.durationSec > 0
                ? prevCp.tts.durationSec
                : Number(existingTts.metadata?.['duration-sec']);

            if (!Number.isFinite(reusedDur) || reusedDur <= 0) {
              reusedDur = Math.max(
                1.5,
                Number(((scriptText.split(/\s+/).length / 140) * 60).toFixed(2))
              );
              try {
                const s3Obj = await s3Mod.downloadFromS3(
                  existingTts.key,
                  s3Mod.getDefaultS3BucketName(),
                  params.signal
                );
                const ms = getMP3Duration(s3Obj.buffer);
                if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0) {
                  reusedDur = Number((ms / 1000).toFixed(2));
                }
              } catch (dlErr: any) {
                if (isDirectorCancellationError(dlErr, params.signal)) {
                  throw createDirectorCancelledError();
                }
              }
            }

            narrationAudioUrl = existingTts.url;
            narrationAssetKey = existingTts.key;
            narrationAssetId =
              prevCp?.tts?.narrationFingerprint === narrationFingerprint
                ? prevCp.tts.assetId
                : undefined;
            narrationGenId =
              prevCp?.tts?.narrationFingerprint === narrationFingerprint
                ? prevCp.tts.generationId
                : undefined;
            narrationTargetDuration = reusedDur;
            narrationStatus = 'generated';
            ttsCp = {
              status: 'completed',
              narrationFingerprint,
              assetKey: existingTts.key,
              audioUrl: existingTts.url,
              assetId: narrationAssetId,
              generationId: narrationGenId,
              durationSec: reusedDur,
              voiceId: effectiveSceneVoiceId || defaultMaleArabicVoice.voiceId,
              verifiedInS3: true,
              verifiedAt: new Date().toISOString(),
              reusedFromS3: true,
            };
          } else {
            if (
              prevCp?.tts?.status === 'completed' &&
              prevCp.tts.narrationFingerprint === narrationFingerprint
            ) {
              hadMissingS3Asset = true;
            }
            try {
              throwIfDirectorAborted(params.signal);
              const voiceResult = await this.generateVoiceoverForScene({
                text: scriptText,
                voiceId: effectiveSceneVoiceId,
                voiceName: effectiveSceneVoiceName,
                publicOwnerId: effectiveSceneOwnerId,
                narrationControls: effectiveSceneControls,
                explicitSelection: Boolean(effectiveSceneVoiceId),
                projectId,
                deterministicKey: deterministicTtsKey,
                metadata: {
                  provider: 'elevenlabs',
                  'job-id': sanitizeS3Segment(jobScope, 'sync'),
                  'scene-id': sanitizeS3Segment(sceneId, 'scene'),
                  fingerprint: narrationFingerprint,
                },
                signal: params.signal,
              });
              throwIfDirectorAborted(params.signal);

              narrationAudioUrl = voiceResult.audioUrl;
              narrationAssetKey = voiceResult.assetKey || deterministicTtsKey;
              narrationAssetId = voiceResult.assetId;
              narrationGenId = voiceResult.generationId;
              narrationTargetDuration = voiceResult.duration;
              narrationStatus = 'generated';

              const verifiedAfterUpload = s3Mod.isS3StorageConfigured()
                ? (await verifyS3Asset(narrationAssetKey, narrationAudioUrl)).verified
                : false;

              ttsCp = {
                status: 'completed',
                narrationFingerprint,
                assetKey: narrationAssetKey,
                audioUrl: narrationAudioUrl,
                assetId: narrationAssetId,
                generationId: narrationGenId,
                durationSec: narrationTargetDuration,
                voiceId: effectiveSceneVoiceId || defaultMaleArabicVoice.voiceId,
                verifiedInS3: verifiedAfterUpload,
                verifiedAt: verifiedAfterUpload ? new Date().toISOString() : undefined,
                reusedFromS3: Boolean(voiceResult.reused),
              };

              if (!voiceResult.reused) {
                const ttsOpId = `${attemptNum}:${jobScope}:${sceneId}:elevenlabs_tts:${narrationFingerprint}`;
                await recordFreshSceneUsage(
                  {
                    operationId: ttsOpId,
                    kind: 'elevenlabs_tts',
                    sceneId,
                    sceneIndex: i,
                    contentFingerprint: narrationFingerprint,
                    assetKey: narrationAssetKey,
                    text: scriptText,
                    url: narrationAudioUrl,
                  },
                  sceneUsageRecords
                );
              }

              await emitSceneCheckpoint({
                sceneId,
                sceneIndex: i,
                scenePlanFingerprint,
                narrationFingerprint,
                visualPromptFingerprint,
                tts: ttsCp,
                image:
                  prevCp?.image?.promptFingerprint === visualPromptFingerprint
                    ? prevCp.image
                    : {
                        status: 'pending',
                        promptFingerprint: visualPromptFingerprint,
                        verifiedInS3: false,
                      },
                assetVerificationStatus: hadMissingS3Asset
                  ? 'missing_regenerated'
                  : ttsCp.verifiedInS3
                    ? 'verified'
                    : 'unverified',
                status: 'in_progress',
                providerUsageRecords: [...sceneUsageRecords],
                updatedAt: new Date().toISOString(),
              });
            } catch (voiceErr: any) {
              if (isDirectorCancellationError(voiceErr, params.signal)) {
                throw createDirectorCancelledError();
              }
              console.warn(
                `[SceneDirectorService] Voiceover generation failed for scene ${i + 1}:`,
                voiceErr?.message
              );
              narrationStatus = 'failed';
              narrationError = voiceErr?.message || 'Voiceover generation failed';
              ttsCp = {
                status: 'failed',
                narrationFingerprint,
                verifiedInS3: false,
                errorMessage: narrationError,
              };
              if (voiceErr?.name === 'VoiceUnavailableError' || Boolean(params.onSceneCheckpoint)) {
                await emitSceneCheckpoint({
                  sceneId,
                  sceneIndex: i,
                  scenePlanFingerprint,
                  narrationFingerprint,
                  visualPromptFingerprint,
                  tts: ttsCp,
                  image:
                    prevCp?.image?.promptFingerprint === visualPromptFingerprint
                      ? prevCp.image
                      : {
                          status: 'pending',
                          promptFingerprint: visualPromptFingerprint,
                          verifiedInS3: false,
                        },
                  assetVerificationStatus: 'unverified',
                  status: 'failed',
                  providerUsageRecords: [...sceneUsageRecords],
                  updatedAt: new Date().toISOString(),
                });
                throw voiceErr;
              }
            }
          }
        } else if (!process.env.ELEVENLABS_API_KEY) {
          narrationStatus = 'pending';
          narrationError = 'مفتاح التوليد الصوتي غير مهيأ على الخادم';
        } else {
          narrationStatus = 'not_requested';
        }
      }

      // Preserve visual scene duration to honor user-selected target duration and narrative structure.
      // A short voiceover must NEVER collapse the visual scene!
      // Only expand the scene if spoken narration is longer than planned duration, preventing audio truncation.
      const effectiveSceneDuration =
        narrationStatus === 'generated' && narrationTargetDuration > 0
          ? Math.max(raw.duration, Number((0.10 + narrationTargetDuration + 0.20).toFixed(2)))
          : raw.duration;

      const narrationIntent: SceneNarrationIntent = {
        text: scriptText,
        voiceId,
        voiceName,
        targetDuration: narrationTargetDuration,
        audioUrl: narrationAudioUrl,
        assetId: narrationAssetId,
        generationId: narrationGenId,
        status: narrationStatus,
        errorMessage: narrationError,
      };

      const isReferenceDriven = Boolean(referenceStyleProfile);
      let visualType: 'video' | 'image' | 'motion' | 'scene' = (raw.visualAssetType === 'motion' || raw.visualAssetType === 'scene' || isReferenceDriven)
        ? 'motion'
        : (raw.visualAssetType === 'image' ? 'image' : 'video');
      const searchKeywords: string[] = Array.isArray(raw.searchKeywords) && raw.searchKeywords.length > 0
        ? raw.searchKeywords
        : [raw.name || 'video editing studio'];

      let defaultVisualUrl: string | undefined = undefined;
      let slotFit: 'cover' | 'contain' = 'cover';
      let slotSourceType: 'user_provided' | 'stock' | 'generated' | 'unresolved' = 'stock';
      let slotStatus: 'resolved' | 'unresolved' | 'pending' = 'pending';
      let userAssetId: string | undefined = undefined;
      let userAssetName: string | undefined = undefined;
      let userAssetRole: PreGenAssetRole | undefined = undefined;
      let selectionReason: string | undefined = undefined;
      let selectionConfidence: number | undefined = undefined;
      let selectionConfidenceTier: 'high' | 'medium' | 'low' | undefined = undefined;
      let resolvedMotionDoc: MotionGraphicsDocument | undefined = undefined;

      // 1. Confidence-Aware Semantic Asset Matching from Project Media Library
      let matchedUserAsset: PreGenBrandAsset | undefined = undefined;
      if (brandAssets && brandAssets.length > 0) {
        const candidates = brandAssets
          .filter((a) => validBrandAssetIds.has(a.id) && a.url && a.role !== 'background_music' && a.mediaType !== 'audio')
          .map((asset) => {
            const evalRes = this.scoreAssetForScene({
              asset,
              rawScene: raw,
              sceneIndex: i,
              totalScenes: scenes.length,
              stage,
              creativeBrief,
              usageCount: assetUsageCounts.get(asset.id) || 0,
              selectedBrandLogoId: relevantLogoAsset?.id,
            });
            const tracked = assetDiagTracker.get(asset.id);
            if (tracked && evalRes.score >= tracked.bestScore) {
              tracked.bestScore = evalRes.score;
              tracked.bestReason = evalRes.reason;
            }
            return { asset, ...evalRes };
          })
          .sort((a, b) => b.score - a.score);

        const bestCandidate = candidates[0];
        if (bestCandidate && bestCandidate.score >= 0.50) {
          matchedUserAsset = bestCandidate.asset;
          selectionReason = bestCandidate.reason;
          selectionConfidence = bestCandidate.score;
          selectionConfidenceTier = bestCandidate.confidenceTier;
        }
      }

      if (matchedUserAsset && validBrandAssetIds.has(matchedUserAsset.id)) {
        defaultVisualUrl = matchedUserAsset.url;
        visualType = matchedUserAsset.mediaType === 'audio' ? 'image' : matchedUserAsset.mediaType;
        slotFit = (matchedUserAsset.role === 'product_image' || matchedUserAsset.role === 'ui_screenshot' || matchedUserAsset.role === 'logo') ? 'contain' : 'cover';
        slotSourceType = 'user_provided';
        slotStatus = 'resolved';
        userAssetId = matchedUserAsset.id;
        userAssetName = matchedUserAsset.name;
        userAssetRole = matchedUserAsset.role;
        assetUsageCounts.set(matchedUserAsset.id, (assetUsageCounts.get(matchedUserAsset.id) || 0) + 1);
        if (!matchedUserAsset.reusable && matchedUserAsset.role !== 'logo') {
          consumedAssetIds.add(matchedUserAsset.id);
        }

        const tracked = assetDiagTracker.get(matchedUserAsset.id);
        if (tracked) {
          tracked.selectedSceneIds.push(sceneId);
          tracked.selectedSceneNames.push(raw.name || `المشهد ${i + 1}`);
          tracked.bestReason = selectionReason || tracked.bestReason;
        }

        const isScreenshotOrProduct = matchedUserAsset.role === 'ui_screenshot' || matchedUserAsset.role === 'product_image';
        if (isScreenshotOrProduct) {
          matchedScreenshotSceneCounter++;
        }

        // Balance presentation across the video:
        // Alternate between interactive Motion Graphics UI showcase frames (product_browser_frame / product_callout_annotations / product_feature_zoom)
        // and native Timeline image clips with smooth scale/pan choreography so the user's uploaded images are both
        // framed dynamically in scenes AND materialized as direct editable image clips on the Timeline.
        const shouldUseMotionShowcase =
          stage === 'cta' ||
          matchedUserAsset.role === 'logo' ||
          stage === 'core_explanation' ||
          stage === 'solution' ||
          (isScreenshotOrProduct && matchedScreenshotSceneCounter % 2 === 1);

        if (shouldUseMotionShowcase) {
          visualType = 'motion';
          const isArabicText = /[\u0600-\u06FF]/.test(raw.headlineText || raw.name || raw.scriptSegment || creativeBrief || '');
          try {
            resolvedMotionDoc = this.generateMotionDocumentForScene({
              scene: { ...raw, order: i },
              duration: effectiveSceneDuration,
              aspectRatio,
              isArabic: isArabicText,
              primaryColor: resolvedBrand.palette.primary || referenceStyleProfile?.visualStyle?.palette?.primary || '#0284C7',
              brandName: resolvedBrand.brandName,
              websiteUrl: resolvedBrand.websiteUrl,
              ctaButtonText: resolvedBrand.ctaHeadlineAr,
              logoUrl: relevantLogoAsset?.url || (matchedUserAsset.role === 'logo' ? matchedUserAsset.url : undefined),
              screenshotUrl: matchedUserAsset.role !== 'logo' ? matchedUserAsset.url : undefined,
              referenceStyleProfile,
              referenceStyleStrength,
              visualDesignSpec: raw.visualDesign,
              previousLayout,
            });
            slotSourceType = 'user_provided';
            slotStatus = 'resolved';
            if (resolvedMotionDoc?.layoutId) {
              previousLayout = resolvedMotionDoc.layoutId;
            }
          } catch (mErr) {
            console.warn(`[SceneDirectorService] Motion document compilation for user asset failed:`, mErr);
            visualType = 'image';
          }
        } else {
          // Materialize directly as a native Timeline image clip with smooth scale/pan choreography
          visualType = 'image';
          resolvedMotionDoc = undefined;
        }
      } else if (visualType === 'motion') {
        const logoAsset = relevantLogoAsset;
        const isDemoStage = raw.stage === 'solution' || raw.stage === 'core_explanation' || raw.stage === 'demonstration';
        const screenshotAsset = isDemoStage
          ? brandAssets?.find(
              (a) =>
                (a.role === 'ui_screenshot' || a.role === 'product_image') &&
                !consumedAssetIds.has(a.id)
            )
          : undefined;
        if (screenshotAsset) {
          consumedAssetIds.add(screenshotAsset.id);
          assetUsageCounts.set(screenshotAsset.id, (assetUsageCounts.get(screenshotAsset.id) || 0) + 1);
          matchedUserAsset = screenshotAsset;
          defaultVisualUrl = screenshotAsset.url;
          userAssetId = screenshotAsset.id;
          userAssetName = screenshotAsset.name;
          userAssetRole = screenshotAsset.role;
          selectionReason = 'لقطة شاشة مناسبة للعرض التوضيحي للمشهد';
          selectionConfidence = 0.78;
          selectionConfidenceTier = 'high';
          const tracked = assetDiagTracker.get(screenshotAsset.id);
          if (tracked) {
            tracked.selectedSceneIds.push(sceneId);
            tracked.selectedSceneNames.push(raw.name || `المشهد ${i + 1}`);
            tracked.bestScore = Math.max(tracked.bestScore, 0.78);
            tracked.bestReason = selectionReason;
          }
        }
        const isArabicText = /[\u0600-\u06FF]/.test(raw.headlineText || raw.name || raw.scriptSegment || creativeBrief || '');
        try {
          resolvedMotionDoc = this.generateMotionDocumentForScene({
            scene: { ...raw, order: i },
            duration: effectiveSceneDuration,
            aspectRatio,
            isArabic: isArabicText,
            primaryColor: resolvedBrand.palette.primary || referenceStyleProfile?.visualStyle?.palette?.primary || '#2563EB',
            brandName: resolvedBrand.brandName,
            websiteUrl: resolvedBrand.websiteUrl,
            ctaButtonText: resolvedBrand.ctaHeadlineAr,
            logoUrl: logoAsset?.url,
            screenshotUrl: screenshotAsset?.url,
            referenceStyleProfile,
            referenceStyleStrength,
            visualDesignSpec: raw.visualDesign,
            previousLayout,
          });
          slotSourceType = screenshotAsset ? 'user_provided' : 'generated';
          const isDemoGenuinelyMissing = (stage === 'core_explanation' || stage === 'solution') && !screenshotAsset;
          slotStatus = isDemoGenuinelyMissing ? 'unresolved' : 'resolved';
          if (isDemoGenuinelyMissing) {
            userAssetRole = 'ui_screenshot';
          }
          if (resolvedMotionDoc?.layoutId) {
            previousLayout = resolvedMotionDoc.layoutId;
          }
        } catch (mErr) {
          console.warn(`[SceneDirectorService] Motion document compilation failed for scene ${i + 1}:`, mErr);
          visualType = 'video';
        }
      }

      if (!matchedUserAsset && !resolvedMotionDoc && pixabay) {
        // 2. Search stock footage via Pixabay with semantic grounding and strict negative filtering
        const FORBIDDEN_STOCK_TAGS = [
          'cosmetics', 'lipstick', 'makeup', 'mascara', 'beauty', 'skincare', 'lotion', 'perfume',
          'fashion model', 'fashion show', 'glamour', 'runway', 'dress', 'clothing store',
          'supermarket', 'groceries', 'cashier', 'shopping cart', 'retail store',
          'cooking', 'recipe', 'kitchen food', 'restaurant chef',
          'jewelry', 'necklace', 'hair salon', 'manicure', 'nail art',
          'surgery', 'syringe', 'pills',
          'empty office', 'office chair', 'empty desk', 'spinning chair', 'abandoned office',
          'green screen', 'greenscreen', 'chroma', 'chromakey', 'chroma key',
          'green background', 'isolated on green', 'lightbulb', 'light bulb', 'bulb',
          'vector animation', 'cartoon'
        ];

        const sanitizedKeywords = searchKeywords
          .map(k => k.trim())
          .filter(k => {
            const lk = k.toLowerCase();
            if (lk.includes('explosion') || lk.includes('fire') || lk.includes('burst') || lk.includes('blast')) return false;
            if (lk.includes('cyborg') || lk.includes('futuristic face') || lk.includes('robot') || lk.includes('cyberpunk')) return false;
            if (FORBIDDEN_STOCK_TAGS.some(t => lk.includes(t))) return false;
            return true;
          });

        // Contextually anchor queries: Never search bare generic verbs/nouns like "browse", "reuse", "save", "chair"
        let effectiveQuery = 'video editing software workspace';
        const rawQueryCandidate = sanitizedKeywords.length > 0 ? sanitizedKeywords[0] : (raw.name || '');
        const lq = rawQueryCandidate.toLowerCase();

        const GENERIC_WORDS = ['browse', 'reuse', 'save', 'template', 'templates', 'library', 'workspace', 'tools', 'click', 'quick', 'fast', 'media', 'files'];
        const isGeneric = GENERIC_WORDS.some(w => lq === w || lq.split(' ').every((p: string) => GENERIC_WORDS.includes(p)));

        const promptWords = String(raw.visualPrompt || '')
          .replace(/[^\w\s]/g, ' ')
          .split(/\s+/)
          .filter((w: string) => w.length > 3)
          .slice(0, 5)
          .join(' ');

        if (isGeneric || !rawQueryCandidate) {
          effectiveQuery = promptWords || `${creativeBrief || ''}`.split(/\s+/).slice(0, 4).join(' ');
        } else if (sanitizedKeywords.length > 0) {
          effectiveQuery = rawQueryCandidate;
        }

        const isHitRelevant = (hit: any): boolean => {
          if (!hit) return false;
          const hitTags = (hit.tags || []).map((t: string) => t.toLowerCase());
          const hitTitle = (hit.title || '').toLowerCase();
          const allText = `${hitTitle} ${hitTags.join(' ')}`;

          for (const forbidden of FORBIDDEN_STOCK_TAGS) {
            if (allText.includes(forbidden)) return false;
          }

          // Strict rejection of chroma-key, green screen, baked promo overlays, or unrelated templates
          const REJECT_TERMS = [
            'green screen', 'greenscreen', 'chroma', 'chromakey', 'chroma key',
            'green background', 'isolated on green', 'lightbulb', 'light bulb', 'bulb',
            'video marketing', 'subscribe button', 'youtube intro', 'social media promo',
          ];
          if (REJECT_TERMS.some(c => allText.includes(c))) return false;

          // If brief does NOT explicitly request coding/programming, reject code footage
          const briefRequestsCode = /code|coding|programming|developer|برمجة|مطور/i.test(creativeBrief || '');
          if (!briefRequestsCode) {
            const CODE_TAGS = ['code', 'programming', 'hacker', 'matrix', 'terminal', 'source code', 'cyber', 'binary'];
            if (CODE_TAGS.some(c => allText.includes(c))) return false;
          }

          // Avoid repetitive keyboard footage across scenes
          const isKeyboardHit = allText.includes('keyboard') || allText.includes('typing') || allText.includes('typewriter');
          if (hasUsedKeyboardClip && isKeyboardHit) {
            return false;
          }

          const queryTokens = `${effectiveQuery} ${creativeBrief}`.toLowerCase().split(/\s+/).filter(t => t.length >= 4);
          return queryTokens.length === 0 || queryTokens.some(t => allText.includes(t));
        };

        try {
          throwIfDirectorAborted(params.signal);
          if (visualType === 'video') {
            const hits = await pixabay.searchVideos({
              query: effectiveQuery,
              orientation,
              perPage: 10,
              signal: params.signal,
            });

            const validHits = (hits || []).filter(h => isHitRelevant(h));

            if (validHits.length > 0) {
              const bestHit = validHits.find(h => !usedStockUrls.has(h.downloadUrl || h.previewUrl || ''));
              const hitUrl = bestHit ? (bestHit.downloadUrl || bestHit.previewUrl) : undefined;
              if (hitUrl && bestHit) {
                defaultVisualUrl = hitUrl;
                usedStockUrls.add(hitUrl);
                const hitAllText = `${bestHit.title || ''} ${(bestHit.tags || []).join(' ')}`.toLowerCase();
                if (hitAllText.includes('keyboard') || hitAllText.includes('typing')) {
                  hasUsedKeyboardClip = true;
                }
                slotSourceType = 'stock';
                slotStatus = 'resolved';
              }
            }
          } else {
            const hits = await pixabay.searchImages({
              query: effectiveQuery,
              orientation,
              perPage: 10,
              signal: params.signal,
            });
            const validHits = (hits || []).filter(h => isHitRelevant(h));

            if (validHits.length > 0) {
              const bestHit = validHits.find(h => !usedStockUrls.has(h.downloadUrl || h.previewUrl || ''));
              const hitUrl = bestHit ? (bestHit.downloadUrl || bestHit.previewUrl) : undefined;
              if (hitUrl && bestHit) {
                defaultVisualUrl = hitUrl;
                usedStockUrls.add(hitUrl);
                slotSourceType = 'stock';
                slotStatus = 'resolved';
              }
            }
          }
        } catch (searchErr: any) {
          if (isDirectorCancellationError(searchErr, params.signal)) {
            throw createDirectorCancelledError();
          }
          console.warn(`[SceneDirectorService] Stock media search failed for scene ${i + 1}:`, searchErr);
        }
      }

      let imageCp: DirectorSceneImageCheckpoint = {
        status: defaultVisualUrl || resolvedMotionDoc ? 'not_applicable' : 'pending',
        promptFingerprint: visualPromptFingerprint,
        sourceType: defaultVisualUrl || resolvedMotionDoc ? slotSourceType : undefined,
        verifiedInS3: false,
      };

      // 3. AI Image Generation via DeepInfra FLUX.2 Klein 4B for suitable visual gaps (with deterministic S3 reuse)
      if (!defaultVisualUrl && !resolvedMotionDoc && process.env.DEEPINFRA_API_KEY && params.generateVisualFallbacks !== false) {
        // Protect required user assets: do NOT generate fake approximations for required product images, screenshots, or logos
        const isProtectedUserAssetSlot = (stage === 'solution' || stage === 'proof' || stage === 'cta') &&
          brandAssets?.some(a => (a.role === 'product_image' || a.role === 'ui_screenshot' || a.role === 'logo') && a.required);

        if (!isProtectedUserAssetSlot) {
          const defaultPngKey = buildDeterministicDirectorAssetKey({
            projectId,
            jobId: jobScope,
            sceneId,
            operation: 'flux-image',
            contentFingerprint: visualPromptFingerprint,
            extension: 'png',
          });
          const candidateImgKey =
            prevCp?.image?.status === 'completed' &&
            prevCp.image.promptFingerprint === visualPromptFingerprint &&
            prevCp.image.assetKey
              ? prevCp.image.assetKey
              : defaultPngKey;
          const priorMatchedImgUrl =
            prevCp?.image?.status === 'completed' &&
            prevCp.image.promptFingerprint === visualPromptFingerprint
              ? prevCp.image.imageUrl
              : undefined;

          const existingImg = await verifyS3Asset(candidateImgKey, priorMatchedImgUrl);

          if (existingImg.verified && existingImg.url && existingImg.key) {
            defaultVisualUrl = existingImg.url;
            visualType = 'image';
            slotFit = 'cover';
            slotSourceType = 'generated';
            slotStatus = 'resolved';
            imageCp = {
              status: 'completed',
              promptFingerprint: visualPromptFingerprint,
              assetKey: existingImg.key,
              imageUrl: existingImg.url,
              sourceType: 'generated',
              verifiedInS3: true,
              verifiedAt: new Date().toISOString(),
              reusedFromS3: true,
            };
          } else {
            if (
              prevCp?.image?.status === 'completed' &&
              prevCp.image.promptFingerprint === visualPromptFingerprint
            ) {
              hadMissingS3Asset = true;
            }
            try {
              throwIfDirectorAborted(params.signal);
              const imageProvider = directorTestProviders?.createImageProvider
                ? directorTestProviders.createImageProvider()
                : new DeepInfraImageProvider();
              const promptForGen = buildDirectorFluxPrompt({
                visualPrompt: raw.visualPrompt,
                name: raw.name,
              });
              const genRes = await imageProvider.generateImage({
                prompt: promptForGen,
                aspectRatio: params.aspectRatio,
                signal: params.signal,
              });
              throwIfDirectorAborted(params.signal);

              if (genRes.imageBuffer && genRes.imageBuffer.length > 0) {
                const ext = genRes.mimeType === 'image/jpeg' ? 'jpg' : (genRes.mimeType === 'image/webp' ? 'webp' : 'png');
                const deterministicImgKey = buildDeterministicDirectorAssetKey({
                  projectId,
                  jobId: jobScope,
                  sceneId,
                  operation: 'flux-image',
                  contentFingerprint: visualPromptFingerprint,
                  extension: ext,
                });
                let uploadedKey: string | undefined = deterministicImgKey;
                let uploadedReused = false;
                let verifiedImgInS3 = false;

                try {
                  const uploaded = await s3Mod.uploadDeterministicToS3({
                    key: deterministicImgKey,
                    buffer: genRes.imageBuffer,
                    contentType: genRes.mimeType,
                    metadata: {
                      provider: 'deepinfra-flux',
                      'job-id': sanitizeS3Segment(jobScope, 'sync'),
                      'scene-id': sanitizeS3Segment(sceneId, 'scene'),
                      fingerprint: visualPromptFingerprint,
                    },
                    signal: params.signal,
                  });
                  defaultVisualUrl = uploaded.url;
                  uploadedKey = uploaded.key;
                  uploadedReused = uploaded.reused;
                  verifiedImgInS3 = true;
                } catch (uploadErr: any) {
                  if (isDirectorCancellationError(uploadErr, params.signal)) {
                    throw createDirectorCancelledError();
                  }
                  uploadedKey = undefined;
                  defaultVisualUrl = `data:${genRes.mimeType};base64,${genRes.imageBuffer.toString('base64')}`;
                }

                visualType = 'image';
                slotFit = 'cover';
                slotSourceType = 'generated';
                slotStatus = 'resolved';

                imageCp = {
                  status: 'completed',
                  promptFingerprint: visualPromptFingerprint,
                  assetKey: uploadedKey,
                  imageUrl: defaultVisualUrl,
                  mimeType: genRes.mimeType,
                  sourceType: 'generated',
                  verifiedInS3: verifiedImgInS3,
                  verifiedAt: verifiedImgInS3 ? new Date().toISOString() : undefined,
                  reusedFromS3: uploadedReused,
                };

                if (!uploadedReused) {
                  const imgOpId = `${attemptNum}:${jobScope}:${sceneId}:flux_image:${visualPromptFingerprint}`;
                  await recordFreshSceneUsage(
                    {
                      operationId: imgOpId,
                      kind: 'flux_image',
                      sceneId,
                      sceneIndex: i,
                      contentFingerprint: visualPromptFingerprint,
                      assetKey: uploadedKey,
                      url: defaultVisualUrl,
                      costUsd: genRes.costUsd,
                    },
                    sceneUsageRecords
                  );
                }

                await emitSceneCheckpoint({
                  sceneId,
                  sceneIndex: i,
                  scenePlanFingerprint,
                  narrationFingerprint,
                  visualPromptFingerprint,
                  tts: ttsCp,
                  image: imageCp,
                  assetVerificationStatus: hadMissingS3Asset
                    ? 'missing_regenerated'
                    : verifiedImgInS3 || ttsCp.verifiedInS3
                      ? 'verified'
                      : 'unverified',
                  status: 'in_progress',
                  providerUsageRecords: [...sceneUsageRecords],
                  updatedAt: new Date().toISOString(),
                });
              }
            } catch (genErr: any) {
              if (isDirectorCancellationError(genErr, params.signal)) {
                throw createDirectorCancelledError();
              }
              console.warn(`[SceneDirectorService] AI image generation fallback skipped for scene ${i + 1}:`, genErr);
              imageCp = {
                status: 'failed',
                promptFingerprint: visualPromptFingerprint,
                verifiedInS3: false,
                errorMessage: genErr?.message || 'Image generation failed',
              };
            }
          }
        } else {
          imageCp = {
            status: 'not_applicable',
            promptFingerprint: visualPromptFingerprint,
            verifiedInS3: false,
          };
        }
      } else if (!defaultVisualUrl && !resolvedMotionDoc) {
        imageCp = {
          status: 'not_applicable',
          promptFingerprint: visualPromptFingerprint,
          verifiedInS3: false,
        };
      }

      if (!defaultVisualUrl && !resolvedMotionDoc) {
        slotSourceType = 'unresolved';
        slotStatus = 'unresolved';
      }

      // --- B. Sound Effects (SFX via SFXMint CC0) ---
      throwIfDirectorAborted(params.signal);
      const rawSfxList: any[] = Array.isArray(raw.soundEffects) && raw.soundEffects.length > 0
        ? raw.soundEffects
        : [
            // Default subtle transition whoosh for scene transition if none suggested
            {
              description: `مؤثر انتقالي للمشهد ${i + 1}`,
              searchKeywords: ['whoosh transition', 'swoosh'],
              startOffsetSec: 0.0,
              durationSec: 1.2,
              volume: 0.25,
            },
          ];

      const resolvedSfx: SceneSoundEffectIntent[] = [];
      for (let sfxIdx = 0; sfxIdx < rawSfxList.length; sfxIdx++) {
        throwIfDirectorAborted(params.signal);
        const rawSfx = rawSfxList[sfxIdx];
        const sfxId = `sfx_${sceneId}_${sfxIdx + 1}`;
        const sfxKeywords = Array.isArray(rawSfx.searchKeywords) && rawSfx.searchKeywords.length > 0
          ? rawSfx.searchKeywords
          : ['whoosh'];

        let matchedAudioUrl: string | undefined = undefined;
        let matchedTitle: string | undefined = undefined;
        let matchedLicense: string | undefined = undefined;
        let matchedDuration: number = Number(rawSfx.durationSec) || 1.5;
        let sfxStatus: 'resolved' | 'pending' | 'unavailable' = 'pending';

        try {
          const candidates = await sfxProvider.search({
            queries: sfxKeywords,
            limit: 1,
            targetDuration: matchedDuration,
            signal: params.signal,
          });

          if (candidates && candidates.length > 0) {
            const best = candidates[0];
            matchedAudioUrl = best.downloadUrl || best.previewUrl;
            matchedTitle = best.title;
            matchedLicense = best.license || 'CC0-1.0';
            matchedDuration = best.duration || matchedDuration;
            sfxStatus = 'resolved';
          } else {
            sfxStatus = 'unavailable';
          }
        } catch (sfxErr: any) {
          if (isDirectorCancellationError(sfxErr, params.signal)) {
            throw createDirectorCancelledError();
          }
          console.warn(`[SceneDirectorService] SFX search failed for query "${sfxKeywords.join(', ')}":`, sfxErr);
          sfxStatus = 'unavailable';
        }

        resolvedSfx.push({
          id: sfxId,
          description: rawSfx.description || `مؤثر صوتي للمشهد ${i + 1}`,
          searchKeywords: sfxKeywords,
          startOffsetSec: Math.max(0, Math.min(effectiveSceneDuration - 0.5, Number(rawSfx.startOffsetSec) || 0)),
          durationSec: Math.min(effectiveSceneDuration, matchedDuration),
          volume: Math.max(0.10, Math.min(0.35, Number(rawSfx.volume) || 0.25)),
          audioUrl: matchedAudioUrl,
          title: matchedTitle,
          license: matchedLicense,
          status: sfxStatus,
        });
      }

      // C. Music Intent
      const providedMusicAsset = brandAssets?.find(a => a.role === 'background_music' || (a.mediaType === 'audio' && a.url));
      const musicIntent: SceneMusicIntent = providedMusicAsset?.url ? {
        mood: rawMusicIntent?.mood || 'cinematic',
        genre: rawMusicIntent?.genre || 'ambient cinematic',
        tempo: rawMusicIntent?.tempo || 'medium',
        prompt: rawMusicIntent?.prompt || 'Atmospheric background music matching video pace',
        coverage: 'full_project',
        volume: 0.15,
        ducking: true,
        audioUrl: providedMusicAsset.url,
        status: 'assigned',
      } : {
        mood: rawMusicIntent?.mood || 'cinematic',
        genre: rawMusicIntent?.genre || 'ambient cinematic',
        tempo: rawMusicIntent?.tempo || 'medium',
        prompt: rawMusicIntent?.prompt || 'Atmospheric background music matching video pace',
        coverage: 'full_project',
        volume: 0.15,
        ducking: true,
        audioUrl: undefined,
        status: 'provider_unavailable',
        reasonUnavailable: 'لا يتوفر مزود توليد موسيقى (Music Provider) مثبت في مستودع المشروع حالياً.',
      };

      // Valid animation (for native image clips, prefer purposeful scale/pan entrance)
      const validAnimTypes = ['fade', 'slide', 'scale', 'pop'];
      const inType = visualType === 'image'
        ? (i % 2 === 0 ? 'scale' : 'slide')
        : (validAnimTypes.includes(raw.animationInType) ? raw.animationInType : 'slide');
      const validDirs = ['up', 'down', 'left', 'right'];
      const inDir = validDirs.includes(raw.animationInDirection) ? raw.animationInDirection : 'up';

      // Valid transition to next
      const validTransitions = ['cross_dissolve', 'fade_black', 'zoom_in', 'slide_left'];
      let transPreset = validTransitions.includes(raw.transitionPresetId)
        ? raw.transitionPresetId
        : (i < scenes.length - 1 ? 'cross_dissolve' : undefined);

      // STRICT CONTINUITY GUARD: Prevent black gap before outro brand card or any motion graphics scene
      const nextScene = scenes[i + 1];
      const isNextMotion = nextScene?.visualAssetType === 'motion' || nextScene?.visualAssetType === 'scene';
      if ((i === scenes.length - 2 || isNextMotion) && transPreset === 'fade_black') {
        transPreset = 'cross_dissolve';
      }

      // Build SceneAssetSelection manifest with verified project asset IDs
      const selectedManifestItems: SceneAssetSelectionItem[] = [];
      if (matchedUserAsset && validBrandAssetIds.has(matchedUserAsset.id)) {
        const mappedRole: SceneAssetSelectionItem['role'] =
          matchedUserAsset.role === 'logo'
            ? 'logo'
            : matchedUserAsset.role === 'product_image'
              ? 'product'
              : matchedUserAsset.role === 'ui_screenshot'
                ? 'screenshot'
                : matchedUserAsset.role === 'main_footage'
                  ? 'primary_visual'
                  : 'supporting_visual';

        selectedManifestItems.push({
          assetId: matchedUserAsset.id,
          assetName: matchedUserAsset.name,
          assetUrl: matchedUserAsset.url,
          role: mappedRole,
          reason: selectionReason || 'مناسب لسياق المشهد',
          confidence: selectionConfidence ?? 0.85,
          confidenceTier: selectionConfidenceTier || 'high',
        });
      }

      // Include relevant brand logo in the manifest when this scene features the brand logo (opening, product demo, or closing CTA)
      if (
        relevantLogoMatch &&
        validBrandAssetIds.has(relevantLogoMatch.asset.id) &&
        (!matchedUserAsset || matchedUserAsset.id !== relevantLogoMatch.asset.id) &&
        (i === 0 || i === scenes.length - 1 || stage === 'cta' || stage === 'hook' || stage === 'solution')
      ) {
        selectedManifestItems.push({
          assetId: relevantLogoMatch.asset.id,
          assetName: relevantLogoMatch.asset.name,
          assetUrl: relevantLogoMatch.asset.url,
          role: 'logo',
          reason:
            i === scenes.length - 1 || stage === 'cta'
              ? `${relevantLogoMatch.reason} (مشهد الختام)`
              : `${relevantLogoMatch.reason} (علامة الهوية البصرية)`,
          confidence: relevantLogoMatch.confidence,
          confidenceTier: relevantLogoMatch.confidence >= 0.75 ? 'high' : 'medium',
        });
        const logoTracked = assetDiagTracker.get(relevantLogoMatch.asset.id);
        if (logoTracked && !logoTracked.selectedSceneIds.includes(sceneId)) {
          logoTracked.selectedSceneIds.push(sceneId);
          logoTracked.selectedSceneNames.push(raw.name || `المشهد ${i + 1}`);
          logoTracked.bestScore = Math.max(logoTracked.bestScore, relevantLogoMatch.confidence);
          logoTracked.bestReason = relevantLogoMatch.reason;
        }
      }

      const fallbackSource: SceneAssetSelection['fallbackSource'] =
        matchedUserAsset
          ? 'project_asset'
          : slotSourceType === 'stock'
            ? 'stock_media'
            : visualType === 'motion'
              ? 'motion_graphics'
              : 'ai_generated';

      const completedSceneObj: GeneratedDirectorScene = {
        sceneId,
        name: raw.name || `المشهد ${i + 1}`,
        order: i,
        duration: effectiveSceneDuration,
        narrativeStage: stage,
        narrativePurpose: raw.narrativePurpose,
        relationshipToPrevious: raw.relationshipToPrevious,
        relationshipToNext: raw.relationshipToNext,
        uniqueVisualConcept: raw.uniqueVisualConcept,
        durationRationale: raw.durationRationale,
        shotContinuity: raw.shotContinuity,
        scriptSegment: scriptText,
        voiceoverText: scriptText,
        headlineText: raw.headlineText || raw.name || '',
        captionText: raw.captionText,
        visualPrompt: raw.visualPrompt || `Visual footage for ${raw.name}`,
        visualAssetType: visualType,
        motionKind: raw.motionKind,
        motionData: raw.motionData,
        motionGraphics: resolvedMotionDoc,
        visualDesign: raw.visualDesign,
        searchKeywords,
        audioIntent: {
          narration: narrationIntent,
          soundEffects: resolvedSfx,
          music: musicIntent,
        },
        assetSlot: {
          slotId,
          label: visualType === 'motion'
            ? `${raw.name || `المشهد ${i + 1}`} (موشن جرافيك)`
            : `${raw.name || `المشهد ${i + 1}`} (مرئي)`,
          description: raw.visualPrompt || `Visual for ${raw.name}`,
          mediaType: visualType,
          defaultAssetUrl: defaultVisualUrl,
          fit: slotFit,
          sourceType: slotSourceType,
          status: slotStatus,
          userAssetId,
          userAssetName,
          userAssetRole,
          selectionReason,
          selectionConfidence,
        },
        assetManifest: {
          sceneId,
          purpose: raw.name || stage,
          selectedAssets: selectedManifestItems,
          fallbackSource,
        },
        animation: {
          in: {
            type: inType as any,
            direction: inDir as any,
            duration: 0.6,
          },
          out: {
            type: 'fade',
            duration: 0.4,
          },
        },
        transitionToNext: transPreset ? {
          presetId: transPreset,
          duration: 0.5,
        } : undefined,
      };

      const hasS3BackedGeneratedAssets =
        ttsCp.status === 'completed' || imageCp.status === 'completed';
      const allGeneratedVerified =
        (ttsCp.status !== 'completed' || ttsCp.verifiedInS3) &&
        (imageCp.status !== 'completed' || imageCp.verifiedInS3);

      const finalAssetVerificationStatus: DirectorAssetVerificationStatus = !hasS3BackedGeneratedAssets
        ? 'not_applicable'
        : hadMissingS3Asset && allGeneratedVerified
          ? 'missing_regenerated'
          : allGeneratedVerified
            ? 'verified'
            : 'unverified';

      await emitSceneCheckpoint({
        sceneId,
        sceneIndex: i,
        scenePlanFingerprint,
        narrationFingerprint,
        visualPromptFingerprint,
        tts: ttsCp,
        image: imageCp,
        assetVerificationStatus: finalAssetVerificationStatus,
        status: 'completed',
        providerUsageRecords: [...sceneUsageRecords],
        resolvedScene: completedSceneObj,
        updatedAt: new Date().toISOString(),
      });

      resolvedScenes.push(completedSceneObj);
    }

    const assetSelectionDiagnostics: AssetSelectionDiagnostic[] = Array.from(assetDiagTracker.values()).map((entry) => {
      const wasSelected = entry.selectedSceneIds.length > 0;
      return {
        assetId: entry.asset.id,
        assetName: entry.asset.name,
        assetUrl: entry.asset.url,
        description: entry.asset.visionAnalysis?.description || 'صورة مرفوعة في مكتبة المشروع',
        detectedRole: entry.asset.role,
        brandName: entry.asset.visionAnalysis?.brandName,
        analysisStatus: entry.asset.visionStatus === 'completed' || entry.asset.visionAnalysis ? 'completed' : 'idle',
        isIncluded: true,
        wasSelected,
        selectedInSceneIds: entry.selectedSceneIds,
        selectedInSceneNames: entry.selectedSceneNames,
        wasInsertedIntoTimeline: wasSelected,
        reason: entry.bestReason,
        bestConfidenceScore: Number(entry.bestScore.toFixed(2)),
      };
    });

    return {
      resolvedScenes,
      assetSelectionDiagnostics,
    };
  }

  /**
   * Resolves visual styling tokens (palette, typography, motion) based on brandIdentity, stylePreset and referenceStyle.
   * Brand palette strictly defines the color identity, while stylePreset controls composition, motion, and typography.
   */
  private static resolveStyleTokens(
    preset: string,
    brandIdentity?: ResolvedBrandIdentity,
    referenceStyle?: ReferenceVideoStyleProfile,
    strength?: ReferenceStyleStrength
  ): SharedStyleTokens {
    // 1. Authoritative Brand Palette takes strict precedence over arbitrary preset colors
    const brandPalette = brandIdentity?.palette;
    const basePalette = brandPalette
      ? {
          primary: brandPalette.primary,
          secondary: brandPalette.secondary,
          accent: brandPalette.accent,
          background: brandPalette.background,
        }
      : undefined;

    if (referenceStyle) {
      const palette = referenceStyle.visualStyle.palette;
      const typography = referenceStyle.visualStyle.typography;
      const motion = referenceStyle.visualStyle.motionLanguage;

      return {
        palette: basePalette || {
          primary: palette.primary,
          accent: palette.accent,
          background: palette.background,
        },
        typography: {
          headlineFont: brandIdentity?.typography?.headlineFont || 'Cairo',
          bodyFont: brandIdentity?.typography?.bodyFont || 'Almarai',
          fontWeight: typography.weight.includes('ultra') ? 900 : 800,
        },
        motion: {
          defaultEasing: motion.character.includes('smooth') ? 'cubic-bezier(0.16, 1, 0.3, 1)' : 'easeOut',
          defaultTransitionDuration: strength === 'subtle' ? 0.4 : (strength === 'strong' ? 0.6 : 0.5),
        },
      };
    }

    switch (preset) {
      case 'modern':
        return {
          palette: basePalette || {
            primary: '#0062A8',
            accent: '#0084D6',
            background: '#0B0F19',
          },
          typography: {
            headlineFont: brandIdentity?.typography?.headlineFont || 'Cairo',
            bodyFont: brandIdentity?.typography?.bodyFont || 'Almarai',
            fontWeight: 800,
          },
          motion: {
            defaultEasing: 'cubic-bezier(0.16, 1, 0.3, 1)',
            defaultTransitionDuration: 0.45,
          },
        };

      case 'bold':
        return {
          palette: basePalette || {
            primary: '#FFD166',
            accent: '#EF476F',
            background: '#070A0E',
          },
          typography: {
            headlineFont: 'Tajawal',
            bodyFont: 'Cairo',
            fontWeight: 900,
          },
          motion: {
            defaultEasing: 'easeOutBack',
            defaultTransitionDuration: 0.35,
          },
        };

      case 'minimal':
        return {
          palette: basePalette || {
            primary: '#FFFFFF',
            accent: '#64748B',
            background: '#0B0F19',
          },
          typography: {
            headlineFont: 'Almarai',
            bodyFont: 'Inter',
            fontWeight: 700,
          },
          motion: {
            defaultEasing: 'easeOut',
            defaultTransitionDuration: 0.6,
          },
        };

      case 'cinematic':
      default:
        return {
          palette: basePalette || {
            primary: '#0062A8',
            accent: '#0084D6',
            background: '#0B0F19',
          },
          typography: {
            headlineFont: brandIdentity?.typography?.headlineFont || 'Cairo',
            bodyFont: brandIdentity?.typography?.bodyFont || 'Almarai',
            fontWeight: 800,
          },
          motion: {
            defaultEasing: 'cubic-bezier(0.25, 0.1, 0.25, 1)',
            defaultTransitionDuration: 0.65,
          },
        };
    }
  }
}
