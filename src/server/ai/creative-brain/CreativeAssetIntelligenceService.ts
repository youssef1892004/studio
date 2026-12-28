/**
 * Muejam Studio — Phase 3: AI Visual Asset Intelligence & Creative Execution
 *
 * Bridges DeepSeek V4 Pro CreativeProductionPlans to Muejam Studio's REAL
 * existing media & audio providers without duplicating providers or bypassing architecture:
 * - Visual Stock Search: PixabayProvider (w/ 24h PixabayCache + rate limit)
 * - Deterministic Media Ranking: AssetRankingEngine (6-factor scoring)
 * - Sound Effects: SFXMintProvider (CC0-1.0) + SfxRankingEngine + local query cache
 * - Voiceover Synthesis: ElevenLabsAdapter (when narration.hasVoiceover === true)
 * - Persistent Cloud Storage: Wasabi S3 (uploadDeterministicToS3 + headS3Object dedupe)
 * - Remotion Integration: CORS/Range-safe /api/asset-proxy URLs + SceneCompiler
 */

import crypto from 'node:crypto';
import getMP3Duration from 'get-mp3-duration';
import { ListObjectsV2Command } from '@aws-sdk/client-s3';
import { s3Client, downloadFromS3, uploadDeterministicToS3, headS3Object } from '@/lib/s3-server';
import { getRecommendedVoiceForBrief } from '@/lib/director/voice-profiles';
import { CreativeProductionPlan, CreativeScenePlan, SceneRequiredAsset, SceneSoundEffectCue } from '@/lib/creative-brain/types';
import { SceneCompiler } from '@/lib/creative-brain/compiler/SceneCompiler';
import type {
  CompileSceneOptions,
  CompiledCreativeProject,
  CompiledQualityGateStatus,
  ResolvedExternalAsset,
  ResolvedSfxTrack,
  ResolvedVoiceoverTrack,
} from '@/lib/creative-brain/compiler/types';
import {
  calculateVisionCostUsd,
  calculateVoiceoverCostUsd,
  createEmptyJobCostAccounting,
  DEFAULT_FLUX_16_9_ESTIMATED_COST_USD,
  finalizeJobCostAccounting,
  type JobCostAccounting,
} from '@/lib/creation-chat/cost-accounting';
import { PixabayProvider } from '@/server/providers/stock/PixabayProvider';
import type { IStockMediaProvider, RawStockItem } from '@/server/providers/stock/IStockMediaProvider';
import { AssetRankingEngine } from '@/server/ai/editing/search/AssetRankingEngine';
import type { RankedStockCandidate } from '@/server/ai/editing/search/stock-candidate.types';
import { SFXMintProvider } from '@/server/providers/sfx/SFXMintProvider';
import type { SfxCandidate } from '@/server/providers/sfx/ISfxProvider';
import { SfxRankingEngine } from '@/server/ai/editing/search/SfxRankingEngine';
import { ElevenLabsAdapter, VoiceUnavailableError } from '@/server/adapters/ElevenLabsAdapter';
import {
  EgyptianVoiceCatalogService,
} from '@/server/voice/EgyptianVoiceCatalogService';
import {
  buildNarrationCacheFingerprint,
  DEFAULT_AUDITION_MODEL_ID,
} from '@/lib/voice/egyptian-voice-catalog';
import type {
  NarrationControlSettings,
  ProjectVoiceSettings,
} from '@/lib/types';
import { DeepInfraImageProvider } from '@/server/providers/image/DeepInfraImageProvider';
import {
  DeepInfraVisionProvider,
  evaluateVisionRubricDecision,
  type VisionCandidateRubricInput,
  type VisionCandidateRubricResult,
} from '@/server/providers/vision/DeepInfraVisionProvider';
import {
  buildProgressiveQueryLadder,
  decomposeAssetSearchSpec,
  type AssetFallbackTierPreference,
  type AssetSearchSpec,
} from '@/lib/creative-brain/asset-search-spec';
import {
  normalizeVoiceoverToBroadcastLufs,
  synthesizeOrReuseAmbientMusicScore,
  synthesizeOrReuseCinematicSfx,
} from '@/server/audio/ProceduralAudioSynth';
import { ensureTransparentBrandLogo } from '@/server/media/LogoMatteProcessor';
import { auditCompiledAudioComposition } from '@/lib/audio/AudioExportQualityGate';
import type { ResolvedMusicTrack } from '@/lib/creative-brain/compiler/types';
import { PreRenderSceneReviewer } from '@/lib/creative-brain/review/PreRenderSceneReviewer';
import { TargetedSceneCorrector } from './TargetedSceneCorrector';

export interface AssetIntelligenceProgressEvent {
  phase:
    | 'visuals'
    | 'sfx'
    | 'voiceover'
    | 'compiling_motion'
    | 'audio_sync'
    | 'assembled';
  completedCount: number;
  totalCount: number;
  progressPercent: number;
  sceneNumber?: number;
  detailAr: string;
  detailEn: string;
  checkpoint?: {
    resolvedAssets: Record<string, ResolvedExternalAsset>;
    resolvedSceneBackdrops: Record<string, ResolvedExternalAsset>;
    resolvedSceneMotionVideos?: Record<string, ResolvedExternalAsset>;
    resolvedVoiceovers: Record<string, ResolvedVoiceoverTrack>;
    resolvedSfx: Record<string, ResolvedSfxTrack>;
    resolvedMusic?: ResolvedMusicTrack;
    processedSceneNumbers: number[];
    visualDecisions: VisualAssetProvenance[];
    sfxResolutions: SfxProvenance[];
    voiceoverResolutions: VoiceoverProvenance[];
    usedStockIds: string[];
    usedSfxIds: string[];
    sceneVisualAudits?: Record<
      string,
      { passed: boolean; hasBakedInText?: boolean; reason?: string; score?: number }
    >;
  };
}

export type SceneReadinessStatus =
  | 'provisional'
  | 'ready'
  | 'ready_with_optional_degradation'
  | 'blocked_critical';

export interface SceneAssetReadinessReport {
  readonly sceneId: string;
  readonly sceneNumber: number;
  readonly status: SceneReadinessStatus;
  readonly unresolvedRequiredIds: string[];
  readonly degradedOptionalIds: string[];
  readonly summary: string;
}

export type AssetResolutionEvent =
  | {
      readonly type: 'asset_resolution_started';
      readonly sceneId: string;
      readonly sceneNumber: number;
      readonly requirementId: string;
      readonly assetKind: string;
      readonly required: boolean;
      readonly tier: string;
    }
  | {
      readonly type: 'asset_resolved';
      readonly sceneId: string;
      readonly sceneNumber: number;
      readonly requirementId: string;
      readonly required: boolean;
      readonly provider: string;
      readonly asset: ResolvedExternalAsset | ResolvedSfxTrack | ResolvedVoiceoverTrack;
      readonly provenance: VisualAssetProvenance | SfxProvenance | VoiceoverProvenance;
    }
  | {
      readonly type: 'asset_rejected';
      readonly sceneId: string;
      readonly sceneNumber: number;
      readonly requirementId: string;
      readonly required: boolean;
      readonly candidateId?: string;
      readonly reason: string;
      readonly hardBlockers?: string[];
      readonly willRetry: boolean;
    }
  | {
      readonly type: 'scene_updated';
      readonly sceneId: string;
      readonly sceneNumber: number;
      readonly patchKind: 'visual' | 'backdrop' | 'motion_overlay' | 'sfx' | 'voiceover';
      readonly unresolvedRequiredCount: number;
      readonly unresolvedOptionalCount: number;
      readonly resolvedAsset?: ResolvedExternalAsset | ResolvedSfxTrack | ResolvedVoiceoverTrack;
    }
  | {
      readonly type: 'scene_ready';
      readonly sceneId: string;
      readonly sceneNumber: number;
      readonly status: SceneReadinessStatus;
      readonly unresolvedRequiredIds: string[];
      readonly degradedOptionalIds: string[];
      readonly summary: string;
    };

export type SfxProviderLike = Pick<SFXMintProvider, 'search'> &
  Partial<Pick<SFXMintProvider, 'searchWithMeta' | 'lastRateLimitError'>>;

export interface AssetIntelligenceProvidersOverride {
  readonly stockProvider?: Pick<IStockMediaProvider, 'name' | 'searchVideos' | 'searchImages'> | null;
  readonly imageProvider?: Pick<DeepInfraImageProvider, 'generateImage' | 'resolveDimensions'> | null;
  readonly visionProvider?: Partial<
    Pick<
      DeepInfraVisionProvider,
      'auditCandidateVisualRubric' | 'auditCandidateImageRelevance' | 'getUsageStats'
    >
  > | null;
  readonly sfxProvider?: SfxProviderLike | null;
  readonly elevenLabs?: Pick<ElevenLabsAdapter, 'generateSpeech'> | null;
}

export interface ResolveCreativeAssetsOptions {
  /** Optional subset of 1-based scene numbers to execute (e.g. [1, 3, 5]) */
  readonly sceneNumbers?: number[];
  readonly projectId?: string;
  readonly requestedDurationSec?: number;
  readonly includeStockMedia?: boolean;
  readonly includeGeneratedVisuals?: boolean;
  readonly enableVisionCandidateAudit?: boolean;
  readonly includeSfx?: boolean;
  readonly includeBackgroundMusic?: boolean;
  readonly generateVoiceover?: boolean;
  readonly adjustDurationToVoiceover?: boolean;
  readonly voiceId?: string;
  readonly voiceName?: string;
  readonly voicePublicOwnerId?: string;
  readonly narrationControls?: NarrationControlSettings;
  readonly perSceneVoiceOverrides?: ProjectVoiceSettings['perSceneOverrides'];
  readonly userMusicUrl?: string;
  readonly userMusicTitle?: string;
  readonly userMusicDurationSec?: number;
  readonly existingResolvedAssets?: Record<string, ResolvedExternalAsset>;
  readonly providers?: AssetIntelligenceProvidersOverride;
  readonly concurrency?: number;
  readonly disableS3Persistence?: boolean;
  readonly signal?: AbortSignal;
  readonly onProgress?: (ev: AssetIntelligenceProgressEvent) => Promise<void> | void;
  readonly onAssetEvent?: (ev: AssetResolutionEvent) => Promise<void> | void;
  readonly resumeCheckpoint?: AssetIntelligenceProgressEvent['checkpoint'] | null;
}

export interface VisualAssetProvenance {
  readonly sceneNumber: number;
  readonly sceneId: string;
  readonly requirementId: string;
  readonly layerRole: 'replace_zone' | 'atmospheric_backdrop' | 'motion_overlay';
  readonly decision:
    | 'pixabay_stock_to_s3'
    | 'generated_image_to_s3'
    | 'svg_technical_overlay'
    | 'existing_user_asset'
    | 'product_ui'
    | 'procedural_fallback'
    | 'skipped';
  readonly reason: string;
  readonly queriesSearched: string[];
  readonly candidatesEvaluated: number;
  readonly provider?: 'pixabay' | 'pexels' | 'deepinfra_flux' | string;
  readonly providerAssetId?: string;
  readonly mediaType?: 'image' | 'video';
  readonly title?: string;
  readonly rankingScore?: number;
  readonly matchReasons?: string[];
  readonly sourcePageUrl?: string;
  readonly s3Url?: string;
  readonly proxyUrl?: string;
  readonly reusedFromS3?: boolean;
  readonly generationCostUsd?: number;
  readonly visionStatus?: 'approved' | 'rejected' | 'error' | 'skipped';
  readonly fallbackTier?: AssetFallbackTierPreference | string;
  readonly scoreBreakdown?: {
    readonly coreSubjectMatch?: number;
    readonly framingBonus?: number;
    readonly aestheticBonus?: number;
    readonly subjectRelevance?: number;
    readonly actionRelevance?: number;
    readonly framingAngleMatch?: number;
    readonly compositionFit?: number;
    readonly cleanlinessNoTextWatermark?: number;
    readonly moodSuitability?: number;
  };
  readonly hardBlockers?: string[];
  readonly searchSpecSummary?: {
    readonly coreSubjectAction: string;
    readonly synthesizableFx: string[];
    readonly framingAngle: string;
  };
}

export interface SfxProvenance {
  readonly sceneNumber: number;
  readonly sceneId: string;
  readonly cueIndex: number;
  readonly cueTimeOffsetSec: number;
  readonly description: string;
  readonly queriesSearched: string[];
  readonly status: 'resolved' | 'not_found' | 'failed';
  readonly provider?: 'sfxmint' | 'synthesized_sfx';
  readonly providerAssetId?: string;
  readonly title?: string;
  readonly license?: string;
  readonly rankingScore?: number;
  readonly matchReasons?: string[];
  readonly durationSec?: number;
  readonly s3Url?: string;
  readonly proxyUrl?: string;
  readonly reusedFromS3?: boolean;
  readonly error?: string;
}

export interface VoiceoverProvenance {
  readonly sceneNumber: number;
  readonly sceneId: string;
  readonly hasVoiceover: boolean;
  readonly status: 'resolved' | 'skipped' | 'failed';
  readonly voiceId?: string;
  readonly spokenScript: string;
  readonly measuredDurationSec?: number;
  readonly s3Url?: string;
  readonly proxyUrl?: string;
  readonly reusedFromS3?: boolean;
  readonly error?: string;
}

export interface CreativeAssetResolutionReport {
  readonly planId: string;
  readonly processedSceneNumbers: number[];
  readonly providerAvailability: {
    readonly pixabayConfigured: boolean;
    readonly deepInfraImageConfigured: boolean;
    readonly deepInfraVisionConfigured: boolean;
    readonly elevenLabsConfigured: boolean;
    readonly sfxMintAvailable: boolean;
    readonly wasabiConfigured: boolean;
  };
  readonly visualDecisions: VisualAssetProvenance[];
  readonly sfxResolutions: SfxProvenance[];
  readonly voiceoverResolutions: VoiceoverProvenance[];
  readonly summary: {
    readonly realVisualsBound: number;
    readonly generatedImagesBound: number;
    readonly svgOverlaysPreserved: number;
    readonly sfxBound: number;
    readonly backgroundMusicBound: boolean;
    readonly voiceoversGenerated: number;
    readonly audioAuditPassed?: boolean;
    readonly preRenderPassed?: boolean;
    readonly preRenderScore?: number;
    readonly warnings: string[];
  };
  readonly qualityGate?: CompiledQualityGateStatus;
  readonly costAccounting?: JobCostAccounting;
  readonly sceneReadinessBySceneId?: Record<string, SceneAssetReadinessReport>;
}

export interface VisionAuditCacheEntry {
  readonly status: 'approved' | 'rejected' | 'error';
  readonly rubric?: VisionCandidateRubricResult;
  readonly errorMessage?: string;
}

export interface SingleSceneAssetResolutionResult {
  readonly sceneNumber: number;
  readonly sceneId: string;
  readonly visualDecisions: VisualAssetProvenance[];
  readonly sfxResolutions: SfxProvenance[];
  readonly voiceoverResolutions: VoiceoverProvenance[];
  readonly warnings: string[];
  readonly readiness: SceneAssetReadinessReport;
}

export interface AssetResolutionContext {
  readonly safeProjectId: string;
  readonly effectiveRequestedDurationSec: number;
  readonly targetAspect: '9:16' | '16:9' | '1:1';
  readonly orientation: 'horizontal' | 'vertical' | 'all';
  readonly surfaceContrastMode: 'dark' | 'light' | 'mixed_dynamic';
  readonly hasPixabay: boolean;
  readonly hasDeepInfra: boolean;
  readonly hasElevenLabs: boolean;
  readonly hasWasabi: boolean;
  readonly providersOverride?: AssetIntelligenceProvidersOverride;
  readonly stockProvider: Pick<IStockMediaProvider, 'name' | 'searchVideos' | 'searchImages'> | null;
  readonly deepInfraImage: Pick<DeepInfraImageProvider, 'generateImage' | 'resolveDimensions'> | null;
  readonly deepInfraVision: Partial<
    Pick<
      DeepInfraVisionProvider,
      'auditCandidateVisualRubric' | 'auditCandidateImageRelevance' | 'getUsageStats'
    >
  > | null;
  readonly sfxProvider: SfxProviderLike | null;
  readonly elevenLabs: Pick<ElevenLabsAdapter, 'generateSpeech'> | null;
  readonly defaultVoiceId: string;
  readonly projectVoiceConfig: ProjectVoiceSettings | null;
  readonly resolvedAssets: Record<string, ResolvedExternalAsset>;
  readonly resolvedSceneBackdrops: Record<string, ResolvedExternalAsset>;
  readonly resolvedSceneMotionVideos: Record<string, ResolvedExternalAsset>;
  readonly resolvedVoiceovers: Record<string, ResolvedVoiceoverTrack>;
  readonly resolvedSfx: Record<string, ResolvedSfxTrack>;
  resolvedMusic?: ResolvedMusicTrack;
  musicCacheHit: boolean;
  musicSource: 'user_upload' | 'synthesized_ambient_score' | 'none';
  readonly alreadyDoneScenes: Set<number>;
  readonly usedStockIds: string[];
  readonly usedStockIdSet: Set<string>;
  readonly usedSfxIds: string[];
  readonly usedSfxIdSet: Set<string>;
  readonly rejectedStockIds: Set<string>;
  readonly visionAuditCache: Map<string, VisionAuditCacheEntry>;
  readonly visionAuditInFlight: Map<string, Promise<VisionAuditCacheEntry>>;
  readonly userAssetPool: IndexedUserAsset[];
  readonly usedUserAssetUrls: Set<string>;
  readonly cleanedLogoUrlCache: Map<string, string>;
  readonly visualDecisions: VisualAssetProvenance[];
  readonly sfxResolutions: SfxProvenance[];
  readonly voiceoverResolutions: VoiceoverProvenance[];
  readonly sceneVisualAudits: Record<
    string,
    { passed: boolean; hasBakedInText?: boolean; reason?: string; score?: number }
  >;
  readonly sceneReadinessBySceneId: Record<string, SceneAssetReadinessReport>;
  readonly perSceneResults: Map<number, SingleSceneAssetResolutionResult>;
  readonly warnings: string[];
}

const ALLOWED_STOCK_HOST_SUFFIXES = [
  'pixabay.com',
  'cdn.pixabay.com',
  'vimeocdn.com',
  'images.unsplash.com',
  'commondatastorage.googleapis.com',
];

const ALLOWED_SFX_HOST_SUFFIXES = [
  'sfxmint.com',
  'dl.sfxmint.com',
  'cdn.sfxmint.com',
];

const MAX_STOCK_IMAGE_BYTES = 25 * 1024 * 1024;
const MAX_STOCK_VIDEO_BYTES = 35 * 1024 * 1024; // Prefer <= 35MB renditions for responsive WebCodecs decoding
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
const MEDIA_DOWNLOAD_TIMEOUT_MS = 45_000;
const VOICEOVER_TIMEOUT_MS = 30_000;
const MAX_SFX_PER_SCENE = 2;
const SFX_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

function isAllowedHost(rawUrl: string, allowlist: string[]): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    return allowlist.some((s) => host === s || host.endsWith(`.${s}`));
  } catch {
    return false;
  }
}

function toAssetProxyUrl(rawUrl: string): string {
  if (!rawUrl || rawUrl.startsWith('/') || rawUrl.startsWith('data:') || rawUrl.startsWith('blob:')) {
    return rawUrl;
  }
  return `/api/asset-proxy?url=${encodeURIComponent(rawUrl)}`;
}

function resolveExtensionFromResponse(contentType: string, url: string, fallback: string): string {
  const ct = contentType.toLowerCase();
  if (ct.includes('mp4')) return 'mp4';
  if (ct.includes('webm')) return 'webm';
  if (ct.includes('jpeg') || ct.includes('jpg')) return 'jpg';
  if (ct.includes('png')) return 'png';
  if (ct.includes('webp')) return 'webp';
  if (ct.includes('mpeg') || ct.includes('mp3')) return 'mp3';
  if (ct.includes('wav')) return 'wav';
  if (ct.includes('ogg')) return 'ogg';
  try {
    const seg = (new URL(url).pathname.split('.').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (seg && seg.length <= 5) return seg;
  } catch {}
  return fallback;
}

async function boundedDownloadBuffer(params: {
  url: string;
  allowlist: string[];
  maxBytes: number;
  expectedPrefix: 'image/' | 'video/' | 'audio/';
  fallbackContentType: string;
  timeoutMs?: number;
}): Promise<{ buffer: Buffer; contentType: string }> {
  const { url, allowlist, maxBytes, expectedPrefix, fallbackContentType, timeoutMs = MEDIA_DOWNLOAD_TIMEOUT_MS } = params;
  if (!isAllowedHost(url, allowlist)) {
    throw new Error(`Blocked unallowlisted remote media host for URL: ${url}`);
  }

  let lastError: any;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        redirect: 'follow',
        headers: { 'User-Agent': 'Muejam-Studio-Asset-Execution/1.0' },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} downloading ${url}`);
      }
      if (res.url && !isAllowedHost(res.url, allowlist)) {
        throw new Error(`Redirect target not in allowlist: ${res.url}`);
      }

      const declaredLen = Number(res.headers.get('content-length') || 0);
      if (declaredLen > 0 && declaredLen > maxBytes) {
        throw new Error(`Remote file size (${declaredLen} bytes) exceeds limit (${maxBytes} bytes).`);
      }

      const rawCt = (res.headers.get('content-type') || fallbackContentType).split(';')[0].trim().toLowerCase();
      const ctValid =
        rawCt.startsWith(expectedPrefix) ||
        rawCt === 'application/octet-stream' ||
        rawCt === 'binary/octet-stream';
      if (!ctValid) {
        throw new Error(`Unexpected content-type "${rawCt}" (expected ${expectedPrefix}*)`);
      }

      const arr = await res.arrayBuffer();
      const buffer = Buffer.from(arr);
      if (buffer.byteLength === 0 || buffer.byteLength > maxBytes) {
        throw new Error(`Downloaded buffer invalid size (${buffer.byteLength} bytes).`);
      }

      return {
        buffer,
        contentType: rawCt.includes('octet-stream') ? fallbackContentType : rawCt,
      };
    } catch (err: any) {
      lastError = err;
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 400 * attempt));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError || new Error(`Download failed for ${url}`);
}

function isBrandRevealScenePlan(scene: CreativeScenePlan, plan?: CreativeProductionPlan): boolean {
  if (scene.artDirection?.compositionRole === 'brand_reveal') return true;
  const roleHay = `${scene.narrativeRole || ''} ${scene.title || ''}`.toLowerCase();
  if (/\b(brand[\s_-]?reveal|logo[\s_-]?reveal|closing[\s_-]?cta|brand[\s_-]?signoff)\b/i.test(roleHay)) {
    return true;
  }
  const hasBrandLogoReq = (scene.requiredAssets || []).some((r) => r.assetKind === 'brand_logo');
  return Boolean(hasBrandLogoReq && (!plan || scene.sceneNumber >= plan.scenes.length));
}

function sanitizeSubjectForTextFreePlate(
  rawText: string,
  scene: CreativeScenePlan,
  plan?: CreativeProductionPlan,
  req?: SceneRequiredAsset
): string {
  const cleaned = (rawText || '')
    .replace(/['"`][^'"`]{2,80}['"`]/g, ' ')
    .replace(/--\w+[-\w]*/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\b(procedurally\s*generated|text\s*box|callout\s*badge|subtitle|caption)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length >= 20) {
    return cleaned;
  }

  const spec = decomposeAssetSearchSpec(req || null, scene, plan);
  const env = (scene.artDirection?.environmentSetting || '').replace(/\s+/g, ' ').trim();
  const moodHint = spec.optionalAesthetics.length > 0 ? `, ${spec.optionalAesthetics.join(', ')}` : '';
  return env.length >= 16
    ? `${spec.coreSubjectAction}, ${env}${moodHint}, grounded visual environment`
    : `${spec.coreSubjectAction}${moodHint}, concrete visual environment, rich depth and texture`;
}

function sanitizeLightingDescription(rawLighting?: string): string {
  const cleaned = (rawLighting || '')
    .replace(
      /\b(macro\s*close-ups\s*of\s*terminal\s*text|terminal\s*text|ui\s*elements|grid\s*structures|typography|(?:the\s+)?(?:brand\s*)?logo|tagline|text\s*overlays?)\b/gi,
      'sculpted metal and glass surfaces'
    )
    .replace(/\s+/g, ' ')
    .trim();
  return (
    cleaned ||
    'dramatic volumetric studio lighting, subtle rim highlights, deep filmic contrast'
  );
}

function buildPlateAuditPurpose(
  scene: CreativeScenePlan,
  plan?: CreativeProductionPlan,
  req?: SceneRequiredAsset
): string {
  const isBrandReveal = isBrandRevealScenePlan(scene, plan);
  const env = sanitizeSubjectForTextFreePlate(
    scene.artDirection?.environmentSetting || req?.description || scene.visualConcept,
    scene,
    plan
  );
  if (isBrandReveal) {
    return `Standalone text-free dark architectural backdrop plate ONLY for a closing brand reveal (the official brand logo and tagline are composited separately on top by the video engine — do NOT require any logo, emblem, or text in this image). Visual setting: ${env}. Reject only if fake painted logos, gibberish letters, blurred placeholder boxes, or watermarks are baked into the plate.`;
  }
  return `Standalone text-free background scene plate ONLY (headlines and UI badges are composited separately by the video engine). Visual setting: ${env}. Reject if baked-in text, gibberish, terminal/UI panels, blurred placeholder boxes, or watermarks appear.`;
}

export function buildArtDirectedImagePrompt(
  scene: CreativeScenePlan,
  plan: CreativeProductionPlan,
  req?: SceneRequiredAsset
): string {
  const palette = plan.creativeDirection?.colorStrategy?.palette;
  const isBrandReveal = isBrandRevealScenePlan(scene, plan);
  const rawGen = (req?.generationPrompt || '').trim();
  const hasUiOrTextLeak =
    /\b(terminal|monospace|command[\s-]line|cli|yaml|dashboard|ui\s*panel|ui\s*elements|code|stderr|error\s*text|prompt|text\s*box|button|window|telemetry\s*ui|graph|curve|chart|wireframe|heatmap|typing|screen|procedurally|tagline|slogan|typography|website|url|brand\s*logo)\b/i.test(
      rawGen
    );
  const isInvalidMotionPrompt =
    rawGen.length < 18 ||
    /^(animate|typewriter|scrolling|show text|render text|draw label|display caption)/i.test(rawGen) ||
    hasUiOrTextLeak;

  const negZone = scene.artDirection?.negativeSpaceZone || (isBrandReveal ? 'center' : 'left');
  const negativeSpaceDirective =
    isBrandReveal || negZone === 'center'
      ? 'keeping the center glass panel and lower foreground completely empty, smooth, uncluttered dark surface ready for separate overlay compositing'
      : `leaving generous uncluttered smooth atmospheric negative space on the ${negZone} side`;

  // On brand_reveal scenes, never pull focalSubject/visualMetaphor mentioning the logo or tagline into FLUX.2,
  // otherwise FLUX.2 hallucinates fake emblems and blurred Arabic/Latin placeholder text onto the glass panel.
  const metaphorCandidates = isBrandReveal
    ? [scene.artDirection?.environmentSetting].filter((s): s is string => Boolean(s && s.trim()))
    : [
        scene.artDirection?.visualMetaphor,
        scene.artDirection?.environmentSetting,
        scene.artDirection?.focalSubject,
      ].filter((s): s is string => Boolean(s && s.trim()));

  const metaphorOrConcept = !isInvalidMotionPrompt
    ? rawGen
    : metaphorCandidates.length > 0
      ? metaphorCandidates.join(', ')
      : sanitizeSubjectForTextFreePlate(req?.description || scene.visualConcept, scene, plan);

  const cleanSubject = sanitizeSubjectForTextFreePlate(metaphorOrConcept, scene, plan, req);

  const lighting = sanitizeLightingDescription(
    scene.artDirection?.lightingDesign ||
      scene.artDirection?.colorMoodShift ||
      plan.creativeDirection?.cinematicLanguage
  );

  const contrastStyle =
    plan.creativeDirection?.colorStrategy?.contrastMode === 'light'
      ? 'crisp high-key natural daylight studio aesthetic'
      : 'refined deep moody film aesthetic';

  const colorHint = palette
    ? `color palette harmonizing ${palette.background} tones with ${palette.primary} and ${palette.accent} accents`
    : 'refined studio color grading';

  return `${cleanSubject}, ${contrastStyle}, ${lighting}, ${colorHint}, ${negativeSpaceDirective}, 35mm cinema anamorphic lens, pure physical photography and sculptural materials only, ultra clean commercial production still, zero signage, ZERO fake logos, ZERO emblems, ZERO typography, ZERO text, ZERO letters, ZERO numbers, ZERO code, ZERO terminal screens, ZERO UI dashboards, ZERO blurred placeholder boxes, ZERO watermarks`;
}

type UserAssetBucket = 'logo' | 'ui_screenshot' | 'product_image' | 'main_footage' | 'general_image';

interface IndexedUserAsset {
  readonly key: string;
  readonly asset: ResolvedExternalAsset;
  readonly bucket: UserAssetBucket;
  readonly searchableText: string;
}

function classifyUserAssetBucket(key: string, asset: ResolvedExternalAsset): UserAssetBucket {
  const extra = asset as ResolvedExternalAsset & {
    role?: string;
    description?: string;
    tags?: string[];
    semanticTags?: string[];
  };
  const hay = [
    key,
    asset.assetId || '',
    asset.assetRequirementId || '',
    asset.name || '',
    asset.title || '',
    extra.role || '',
    extra.description || '',
    ...(Array.isArray(extra.tags) ? extra.tags : []),
    ...(Array.isArray(extra.semanticTags) ? extra.semanticTags : []),
  ]
    .join(' ')
    .toLowerCase();

  if (
    asset.mediaType !== 'video' &&
    (/\b(logo|brand[\s_-]?logo|brand[\s_-]?mark)\b|شعار/i.test(hay) &&
      !/screenshot|interface|dashboard|app[\s_-]?screen|website|لقطة\s*شاشة/i.test(hay))
  ) {
    return 'logo';
  }
  if (
    /\b(ui[\s_-]?screenshot|screenshot|app[\s_-]?screen|website[\s_-]?screenshot|dashboard|interface|workspace|screen[\s_-]?recording|browser|mockup)\b|لقطة\s*شاشة|واجهة/i.test(
      hay
    )
  ) {
    return 'ui_screenshot';
  }
  if (/\b(product[\s_-]?image|product[\s_-]?visual|product|packaging|device|showcase|hero[\s_-]?product)\b|منتج/i.test(hay)) {
    return 'product_image';
  }
  if (
    asset.mediaType === 'video' ||
    asset.layerRole === 'atmospheric_backdrop' ||
    /\b(main[\s_-]?footage|footage|broll|video[\s_-]?clip|camera|recording)\b/i.test(hay)
  ) {
    return 'main_footage';
  }
  return 'general_image';
}

function buildUserAssetPool(
  existingResolvedAssets?: Record<string, ResolvedExternalAsset>
): IndexedUserAsset[] {
  if (!existingResolvedAssets) return [];
  const pool: IndexedUserAsset[] = [];
  const seenUrls = new Set<string>();
  for (const [key, asset] of Object.entries(existingResolvedAssets)) {
    if (!asset?.url || asset.mediaType === 'audio') continue;
    const normUrl = asset.url.trim();
    if (!normUrl || seenUrls.has(normUrl)) continue;
    seenUrls.add(normUrl);
    const extra = asset as ResolvedExternalAsset & {
      role?: string;
      description?: string;
      tags?: string[];
      semanticTags?: string[];
    };
    const searchableText = [
      key,
      asset.assetId || '',
      asset.name || '',
      asset.title || '',
      extra.role || '',
      extra.description || '',
      ...(Array.isArray(extra.tags) ? extra.tags : []),
      ...(Array.isArray(extra.semanticTags) ? extra.semanticTags : []),
    ]
      .join(' ')
      .toLowerCase();
    pool.push({
      key,
      asset,
      bucket: classifyUserAssetBucket(key, asset),
      searchableText,
    });
  }
  return pool;
}

function findAutoMatchedUserAsset(params: {
  pool: IndexedUserAsset[];
  usedUserAssetUrls: Set<string>;
  req: SceneRequiredAsset | null;
  scene: CreativeScenePlan;
  spec: AssetSearchSpec;
}): IndexedUserAsset | null {
  const { pool, usedUserAssetUrls, req, scene, spec } = params;
  const available = pool.filter(
    (entry) => entry.bucket !== 'logo' && !usedUserAssetUrls.has(entry.asset.url.trim())
  );
  if (available.length === 0) return null;

  const sceneTokens = [
    req?.description || '',
    ...(req?.searchKeywords || []),
    spec.coreSubjectAction,
    scene.title || '',
    scene.visualConcept || '',
  ]
    .join(' ')
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  let best: { entry: IndexedUserAsset; score: number } | null = null;
  for (const entry of available) {
    let score = 0;

    if (spec.isProductOrUiScene || req?.assetKind === 'ui_screen' || req?.assetKind === 'product_visual') {
      if (entry.bucket === 'ui_screenshot') score += 70;
      else if (entry.bucket === 'product_image') score += 60;
      else if (entry.bucket === 'main_footage') score += 40;
      else if (entry.bucket === 'general_image') score += 25;
    } else if (req?.assetKind === 'video_footage') {
      if (entry.bucket === 'main_footage' || entry.asset.mediaType === 'video') score += 65;
      else if (entry.bucket === 'product_image' && sceneTokens.some((t) => entry.searchableText.includes(t))) {
        score += 35;
      } else {
        continue;
      }
    } else if (req?.assetKind === 'still_image') {
      if (entry.bucket === 'product_image') score += 55;
      else if (entry.bucket === 'general_image') score += 45;
      else if (entry.bucket === 'ui_screenshot') score += 35;
      else if (entry.bucket === 'main_footage' && entry.asset.mediaType === 'image') score += 45;
      else continue;
    } else {
      continue;
    }

    let overlapCount = 0;
    for (const tok of sceneTokens) {
      if (entry.searchableText.includes(tok)) overlapCount++;
    }
    score += Math.min(30, overlapCount * 8);

    if (!best || score > best.score) {
      best = { entry, score };
    }
  }

  return best && best.score >= 35 ? best.entry : null;
}

function resolveUserLogoAssetFromPool(
  resolvedAssets: Record<string, ResolvedExternalAsset>
): ResolvedExternalAsset | null {
  for (const [key, asset] of Object.entries(resolvedAssets)) {
    if (!asset?.url || asset.mediaType === 'audio' || asset.mediaType === 'video') continue;
    if (classifyUserAssetBucket(key, asset) === 'logo') {
      return asset;
    }
  }
  return null;
}

/**
 * Classifies whether an AI requiredAsset belongs strictly to lightweight vector styling
 * vs real photography / stock footage / original generated artwork.
 */
function shouldKeepAsSvgDiagram(req: SceneRequiredAsset): boolean {
  return req.assetKind === 'brand_logo';
}

/**
 * Translates an AI visual asset / scene concept into clean, domain-agnostic photographic
 * stock queries via the 4-layer AssetSearchSpec & Progressive Query Ladder.
 */
function buildStockQueriesForRequirement(
  req: SceneRequiredAsset | null,
  scene: CreativeScenePlan,
  plan?: CreativeProductionPlan,
  orientation: 'horizontal' | 'vertical' | 'all' = 'all'
): {
  spec: AssetSearchSpec;
  queries: string[];
  mediaType: 'video' | 'image';
  intentText: string;
} {
  const spec = decomposeAssetSearchSpec(req, scene, plan);
  const ladder = buildProgressiveQueryLadder(spec, orientation);
  return {
    spec,
    queries: ladder.map((t) => t.query),
    mediaType: spec.preferredMediaType,
    intentText: spec.coreSubjectAction,
  };
}

/**
 * Determines whether a scene benefits from a subtle blended motion video overlay.
 * Domain-agnostic: never activates on brand reveals, product UI showcases, typographic heroes,
 * or chaos-to-clarity procedural scenes.
 */
function shouldSourceMotionVideoForScene(
  scene: CreativeScenePlan,
  plan: CreativeProductionPlan
): boolean {
  if (isBrandRevealScenePlan(scene, plan)) {
    return false;
  }
  const spec = decomposeAssetSearchSpec(null, scene, plan);
  if (spec.isProductOrUiScene || spec.fallbackTierPreference === 'procedural') {
    return false;
  }
  const corpus = [
    scene.title,
    scene.narrativeRole,
    scene.visualConcept,
    scene.artDirection?.environmentSetting,
    scene.animationInstructions?.mainSubjectMovement,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (/\b(chaos|storm|shards|coalesc|transforming\s+into\s+organized)\b/i.test(corpus)) {
    return false;
  }

  return /\b(flowing|drifting|waves|clouds|water|wind|fabric|street|crowd|traffic|nature|horizon|cinematic\s+motion|corridor|studio\s+movement)\b/i.test(
    corpus
  );
}

/**
 * Builds domain-grounded motion overlay queries using AssetSearchSpec (zero infra/datacenter hardcodes).
 */
function buildMotionOverlayStockQueries(
  scene: CreativeScenePlan,
  plan: CreativeProductionPlan,
  orientation: 'horizontal' | 'vertical' | 'all' = 'all'
): { spec: AssetSearchSpec; queries: string[]; intentText: string } {
  const spec = decomposeAssetSearchSpec(null, scene, plan);
  const ladder = buildProgressiveQueryLadder(spec, orientation).filter((t) => t.mediaType === 'video');
  return {
    spec,
    queries: ladder.length > 0 ? ladder.map((t) => t.query) : [spec.coreSubjectAction],
    intentText: spec.coreSubjectAction,
  };
}

/**
 * Distills clean acoustic terms from AI sound design instructions for SFXMint.
 */
function buildSfxQueries(cue: SceneSoundEffectCue): string[] {
  const rawList = [...(cue.searchKeywords || []), cue.sfxDescription];
  const colorStopWords = /\b(emerald|cyan|blue|red|crimson|dark|slate|short|brief|subtle|prominent|underscore|with|over|for|as|the|and|into)\b/gi;
  const cleaned: string[] = [];

  for (const item of rawList) {
    const clean = item
      .replace(colorStopWords, ' ')
      .replace(/[^a-zA-Z0-9\s-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (clean.length >= 3) {
      const words = clean.split(' ');
      cleaned.push(words.slice(0, 2).join(' '));
      if (words.length >= 1) cleaned.push(words[words.length - 1]);
    }
  }

  // Add well-tested acoustic fallback nouns strictly derived from the cue semantics
  const cueLower = `${cue.sfxDescription} ${(cue.searchKeywords || []).join(' ')}`.toLowerCase();
  if (/keyboard|keystroke|typing/i.test(cueLower)) cleaned.push('keyboard typing', 'keyboard');
  else if (/glitch|error|distortion/i.test(cueLower)) cleaned.push('glitch', 'error');
  else if (/power[- ]?down|sigh|shut/i.test(cueLower)) cleaned.push('power down', 'hum');
  else if (/chime|validation|success|blip/i.test(cueLower)) cleaned.push('chime', 'notification');
  else if (/tick|click/i.test(cueLower)) cleaned.push('tick', 'click');
  else if (/whoosh|swoosh|riser/i.test(cueLower)) cleaned.push('whoosh', 'transition');

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const q of cleaned) {
    const key = q.toLowerCase();
    if (!seen.has(key) && q.length >= 3) {
      seen.add(key);
      unique.push(q);
    }
  }
  return unique.slice(0, 3);
}

function isVisualRequirementCritical(
  req: SceneRequiredAsset,
  scene: CreativeScenePlan,
  plan?: CreativeProductionPlan
): boolean {
  if (
    req.assetKind === 'voiceover' ||
    req.assetKind === 'music_stem' ||
    req.assetKind === 'sfx' ||
    req.assetKind === 'texture_overlay' ||
    req.assetKind === 'motion_graphic_primitive' ||
    req.assetKind === 'brand_logo'
  ) {
    return false;
  }
  if (req.priority !== 'essential') return false;
  if (isBrandRevealScenePlan(scene, plan)) return false;
  const spec = decomposeAssetSearchSpec(req, scene, plan);
  if (spec.fallbackTierPreference === 'procedural') return false;
  return true;
}

/**
 * Pure Honest Scene Readiness evaluator:
 * - Voiceover is critical ONLY when actually required by the creative plan.
 * - Optional overlays, SFX, and non-essential requirements degrade gracefully without blocking readiness.
 * - Essential missing visuals NEVER falsely report 'ready' or silently resolve to unrelated stock.
 */
export function evaluateSceneAssetReadiness(params: {
  plan: CreativeProductionPlan;
  scene: CreativeScenePlan;
  ctx: Pick<
    AssetResolutionContext,
    'resolvedAssets' | 'resolvedSceneBackdrops' | 'resolvedVoiceovers' | 'resolvedSfx' | 'sceneVisualAudits'
  >;
  options?: Pick<ResolveCreativeAssetsOptions, 'generateVoiceover'>;
  visualDecisions: VisualAssetProvenance[];
  sfxResolutions: SfxProvenance[];
  voiceoverResolutions: VoiceoverProvenance[];
}): SceneAssetReadinessReport {
  const { plan, scene, ctx, options, visualDecisions, sfxResolutions } = params;
  const unresolvedRequiredIds: string[] = [];
  const degradedOptionalIds: string[] = [];

  const visualReqs = (scene.requiredAssets || []).filter(
    (r) => r.assetKind !== 'voiceover' && r.assetKind !== 'music_stem' && r.assetKind !== 'sfx'
  );
  const hasBackdrop =
    Boolean(ctx.resolvedSceneBackdrops[scene.sceneId]?.url) &&
    ctx.sceneVisualAudits[scene.sceneId]?.passed !== false;

  for (const req of visualReqs) {
    const scopedKey = `${scene.sceneId}::${req.assetRequirementId}`;
    const hasBoundDirect = Boolean(
      (req.matchedUserAssetId && ctx.resolvedAssets[req.matchedUserAssetId]?.url) ||
        ctx.resolvedAssets[scopedKey]?.url
    );
    const hasDecisionBound = visualDecisions.some(
      (d) =>
        d.requirementId === req.assetRequirementId &&
        (d.decision === 'existing_user_asset' ||
          d.decision === 'product_ui' ||
          d.decision === 'pixabay_stock_to_s3' ||
          d.decision === 'generated_image_to_s3' ||
          d.decision === 'svg_technical_overlay')
    );

    const spec = decomposeAssetSearchSpec(req, scene, plan);
    const intentionallyProcedural =
      spec.fallbackTierPreference === 'procedural' ||
      isBrandRevealScenePlan(scene, plan) ||
      req.assetKind === 'brand_logo' ||
      req.assetKind === 'motion_graphic_primitive';

    const satisfied =
      hasBoundDirect ||
      hasDecisionBound ||
      hasBackdrop ||
      intentionallyProcedural;

    if (!satisfied) {
      if (isVisualRequirementCritical(req, scene, plan)) {
        unresolvedRequiredIds.push(req.assetRequirementId);
      } else {
        degradedOptionalIds.push(req.assetRequirementId);
      }
    }
  }

  // Voiceover is essential ONLY when actually required by the creative plan
  const narration = scene.audioInstructions?.narration;
  const planRequiresVoiceover =
    plan.audioDirection?.voiceoverStrategy?.required !== false &&
    Boolean(narration?.hasVoiceover && narration?.spokenScript?.trim()) &&
    options?.generateVoiceover !== false;

  if (planRequiresVoiceover && !ctx.resolvedVoiceovers[scene.sceneId]?.url) {
    unresolvedRequiredIds.push(`voiceover_${scene.sceneId}`);
  }

  // SFX are strictly optional: failures degrade gracefully without blocking readiness
  for (const sfx of sfxResolutions) {
    if (sfx.status !== 'resolved') {
      degradedOptionalIds.push(`${scene.sceneId}_sfx_${sfx.cueIndex}`);
    }
  }

  const status: SceneReadinessStatus =
    unresolvedRequiredIds.length > 0
      ? 'blocked_critical'
      : degradedOptionalIds.length > 0
        ? 'ready_with_optional_degradation'
        : 'ready';

  const summary =
    status === 'ready'
      ? `Scene #${scene.sceneNumber} ready (all required assets verified).`
      : status === 'ready_with_optional_degradation'
        ? `Scene #${scene.sceneNumber} ready with ${degradedOptionalIds.length} optional degraded asset(s).`
        : `Scene #${scene.sceneNumber} blocked on ${unresolvedRequiredIds.length} critical unresolved requirement(s): ${unresolvedRequiredIds.join(', ')}.`;

  return {
    sceneId: scene.sceneId,
    sceneNumber: scene.sceneNumber,
    status,
    unresolvedRequiredIds,
    degradedOptionalIds,
    summary,
  };
}

export class CreativeAssetIntelligenceService {
  private static sfxSearchCache = new Map<string, { ts: number; data: SfxCandidate[] }>();

  /**
   * Initializes shared per-job provider handles, deduplication caches, user asset pool,
   * and checkpoint state for progressive per-scene or full-plan resolution.
   */
  public static createAssetResolutionContext(
    plan: CreativeProductionPlan,
    options: ResolveCreativeAssetsOptions = {}
  ): AssetResolutionContext {
    const effectiveRequestedDurationSec = Math.max(
      5,
      Number(options.requestedDurationSec ?? plan.requestedDurationSec ?? plan.totalDurationSec) || 30
    );
    const safeProjectId = String(options.projectId || plan.planId || 'creative-brain').replace(/[^a-zA-Z0-9_-]/g, '');

    const providersOverride = options.providers;
    const hasPixabayEnv = Boolean(process.env.PIXABAY_API_KEY && process.env.PIXABAY_API_KEY.length > 5);
    const hasDeepInfraEnv = Boolean(process.env.DEEPINFRA_API_KEY && process.env.DEEPINFRA_API_KEY.length > 5);
    const hasElevenLabsEnv = Boolean(process.env.ELEVENLABS_API_KEY && process.env.ELEVENLABS_API_KEY.length > 5);
    const hasWasabi = Boolean(
      !options.disableS3Persistence &&
        !providersOverride &&
        process.env.AWS_ACCESS_KEY_ID &&
        process.env.AWS_SECRET_ACCESS_KEY &&
        (process.env.AWS_S3_BUCKET_NAME || process.env.S3_BUCKET_NAME)
    );

    const stockProvider: Pick<IStockMediaProvider, 'name' | 'searchVideos' | 'searchImages'> | null =
      providersOverride && 'stockProvider' in providersOverride
        ? providersOverride.stockProvider ?? null
        : hasPixabayEnv
          ? new PixabayProvider()
          : null;
    const deepInfraImage: Pick<DeepInfraImageProvider, 'generateImage' | 'resolveDimensions'> | null =
      options.includeGeneratedVisuals === false
        ? null
        : providersOverride && 'imageProvider' in providersOverride
          ? providersOverride.imageProvider ?? null
          : hasDeepInfraEnv
            ? new DeepInfraImageProvider()
            : null;
    const deepInfraVision: Partial<
      Pick<
        DeepInfraVisionProvider,
        'auditCandidateVisualRubric' | 'auditCandidateImageRelevance' | 'getUsageStats'
      >
    > | null =
      options.enableVisionCandidateAudit === false
        ? null
        : providersOverride && 'visionProvider' in providersOverride
          ? providersOverride.visionProvider ?? null
          : hasDeepInfraEnv
            ? new DeepInfraVisionProvider()
            : null;
    const sfxProvider: SfxProviderLike | null =
      providersOverride && 'sfxProvider' in providersOverride
        ? providersOverride.sfxProvider ?? null
        : new SFXMintProvider({ timeoutMs: 12_000 });
    const elevenLabs: Pick<ElevenLabsAdapter, 'generateSpeech'> | null =
      options.generateVoiceover === false
        ? null
        : providersOverride && 'elevenLabs' in providersOverride
          ? providersOverride.elevenLabs ?? null
          : hasElevenLabsEnv
            ? new ElevenLabsAdapter()
            : null;

    const hasPixabay = Boolean(stockProvider);
    const hasDeepInfra = Boolean(deepInfraImage || deepInfraVision);
    const hasElevenLabs = Boolean(elevenLabs);

    const targetAspect: '9:16' | '16:9' | '1:1' =
      plan.aspectRatio === '9:16' || plan.aspectRatio === '1:1' ? plan.aspectRatio : '16:9';
    const orientation: 'horizontal' | 'vertical' | 'all' =
      targetAspect === '9:16' ? 'vertical' : targetAspect === '16:9' ? 'horizontal' : 'all';

    const resume = options.resumeCheckpoint || null;
    const resolvedAssets: Record<string, ResolvedExternalAsset> = {
      ...(resume?.resolvedAssets || {}),
      ...(options.existingResolvedAssets || {}),
    };
    const resolvedSceneBackdrops: Record<string, ResolvedExternalAsset> = {
      ...(resume?.resolvedSceneBackdrops || {}),
    };
    const resolvedSceneMotionVideos: Record<string, ResolvedExternalAsset> = {
      ...(resume?.resolvedSceneMotionVideos || {}),
    };
    const resolvedVoiceovers: Record<string, ResolvedVoiceoverTrack> = {
      ...(resume?.resolvedVoiceovers || {}),
    };
    const resolvedSfx: Record<string, ResolvedSfxTrack> = {
      ...(resume?.resolvedSfx || {}),
    };
    const resolvedMusic: ResolvedMusicTrack | undefined = resume?.resolvedMusic;
    const alreadyDoneScenes = new Set<number>(resume?.processedSceneNumbers || []);
    const usedStockIds: string[] = [...(resume?.usedStockIds || [])];
    const usedSfxIds: string[] = [...(resume?.usedSfxIds || [])];
    const visualDecisions: VisualAssetProvenance[] = [...(resume?.visualDecisions || [])];
    const sfxResolutions: SfxProvenance[] = [...(resume?.sfxResolutions || [])];
    const voiceoverResolutions: VoiceoverProvenance[] = [...(resume?.voiceoverResolutions || [])];
    const sceneVisualAudits: Record<
      string,
      { passed: boolean; hasBakedInText?: boolean; reason?: string; score?: number }
    > = { ...(resume?.sceneVisualAudits || {}) };
    const warnings: string[] = [];

    if (!hasDeepInfra && options.includeGeneratedVisuals !== false) {
      warnings.push(
        'Original FLUX.2 image generation unavailable (DEEPINFRA_API_KEY missing); falling back to available uploaded/stock media and editorial styling.'
      );
    }
    if (!hasPixabay && options.includeStockMedia !== false) {
      warnings.push('PIXABAY_API_KEY is not configured; stock B-roll resolution skipped.');
    }
    if (!hasWasabi) {
      warnings.push('Wasabi S3 environment variables are missing; remote URLs will stream through proxy without S3 persistence.');
    }

    const legacyRecommendedVoice = getRecommendedVoiceForBrief(
      `${plan.title} ${plan.creativeDirection?.overallCreativeConcept || ''}`,
      'cinematic',
      plan.language
    );
    const defaultVoiceId = options.voiceId || legacyRecommendedVoice.voiceId;
    const projectVoiceConfig: ProjectVoiceSettings | null =
      options.voiceId || options.perSceneVoiceOverrides || options.narrationControls
        ? {
            defaultVoiceId,
            defaultVoiceName: options.voiceName,
            defaultPublicOwnerId: options.voicePublicOwnerId,
            narrationControls: options.narrationControls || {},
            perSceneOverrides: options.perSceneVoiceOverrides || {},
          }
        : null;

    const userAssetPool = buildUserAssetPool(options.existingResolvedAssets || resolvedAssets);
    const usedUserAssetUrls = new Set<string>();
    for (const sc of plan.scenes || []) {
      for (const req of sc.requiredAssets || []) {
        if (req.matchedUserAssetId && resolvedAssets[req.matchedUserAssetId]?.url && req.assetKind !== 'brand_logo') {
          usedUserAssetUrls.add(resolvedAssets[req.matchedUserAssetId].url.trim());
        }
      }
    }

    return {
      safeProjectId,
      effectiveRequestedDurationSec,
      targetAspect,
      orientation,
      surfaceContrastMode: plan.creativeDirection?.colorStrategy?.contrastMode || 'dark',
      hasPixabay,
      hasDeepInfra,
      hasElevenLabs,
      hasWasabi,
      providersOverride,
      stockProvider,
      deepInfraImage,
      deepInfraVision,
      sfxProvider,
      elevenLabs,
      defaultVoiceId,
      projectVoiceConfig,
      resolvedAssets,
      resolvedSceneBackdrops,
      resolvedSceneMotionVideos,
      resolvedVoiceovers,
      resolvedSfx,
      resolvedMusic,
      musicCacheHit: Boolean(resolvedMusic?.url),
      musicSource: resolvedMusic?.url
        ? resolvedMusic.provider === 'user_upload'
          ? 'user_upload'
          : 'synthesized_ambient_score'
        : 'none',
      alreadyDoneScenes,
      usedStockIds,
      usedStockIdSet: new Set<string>(usedStockIds),
      usedSfxIds,
      usedSfxIdSet: new Set<string>(usedSfxIds),
      rejectedStockIds: new Set<string>(),
      visionAuditCache: new Map<string, VisionAuditCacheEntry>(),
      visionAuditInFlight: new Map<string, Promise<VisionAuditCacheEntry>>(),
      userAssetPool,
      usedUserAssetUrls,
      cleanedLogoUrlCache: new Map<string, string>(),
      visualDecisions,
      sfxResolutions,
      voiceoverResolutions,
      sceneVisualAudits,
      sceneReadinessBySceneId: {},
      perSceneResults: new Map<number, SingleSceneAssetResolutionResult>(),
      warnings,
    };
  }

  /**
   * Resolves all visual, SFX, and voiceover requirements for a single scene independently,
   * emitting granular `asset_resolution_started` / `asset_resolved` / `asset_rejected` /
   * `scene_updated` / `scene_ready` events and never throwing on optional asset failures.
   */
  public static async resolveSingleSceneAssets(
    plan: CreativeProductionPlan,
    scene: CreativeScenePlan,
    ctx: AssetResolutionContext,
    options: ResolveCreativeAssetsOptions = {},
    targetRequirementId?: string
  ): Promise<SingleSceneAssetResolutionResult> {
    if (options.signal?.aborted) {
      throw new Error('JOB_CANCELLED');
    }

    const emitAssetEvent = async (ev: AssetResolutionEvent) => {
      try {
        await options.onAssetEvent?.(ev);
      } catch {
        // Non-fatal event listener failure must never abort scene resolution
      }
    };

    const sceneVisualDecisions: VisualAssetProvenance[] = [];
    const sceneSfxResolutions: SfxProvenance[] = [];
    const sceneVoResolutions: VoiceoverProvenance[] = [];
    const sceneWarnings: string[] = [];

    const countCurrentUnresolved = () => {
      const report = evaluateSceneAssetReadiness({
        plan,
        scene,
        ctx,
        options,
        visualDecisions: sceneVisualDecisions,
        sfxResolutions: sceneSfxResolutions,
        voiceoverResolutions: sceneVoResolutions,
      });
      return {
        unresolvedRequiredCount: report.unresolvedRequiredIds.length,
        unresolvedOptionalCount: report.degradedOptionalIds.length,
      };
    };

    const onlyVoiceover = targetRequirementId === 'voiceover' || targetRequirementId === `voiceover_${scene.sceneId}`;
    const sfxTargetMatch = targetRequirementId?.match(/^(?:.*_)?sfx_(\d+)$/);
    const onlySfxIndex = sfxTargetMatch ? Number(sfxTargetMatch[1]) : null;
    const onlyVisualReqId =
      targetRequirementId && !onlyVoiceover && onlySfxIndex === null ? targetRequirementId : null;

    // -----------------------------------------------------------------------
    // A. Visual Assets Resolution (User Media -> Product UI -> Audited Stock -> FLUX.2 -> Procedural)
    // -----------------------------------------------------------------------
    const resolveSceneVisuals = async () => {
      if (onlyVoiceover || onlySfxIndex !== null) return;
      const allVisualReqs = (scene.requiredAssets || []).filter(
        (r) => r.assetKind !== 'voiceover' && r.assetKind !== 'music_stem' && r.assetKind !== 'sfx'
      );
      const visualReqs = onlyVisualReqId
        ? allVisualReqs.filter((r) => r.assetRequirementId === onlyVisualReqId)
        : allVisualReqs;
      const primaryVisualReq =
        visualReqs.find((r) => r.assetKind !== 'brand_logo') || visualReqs[0] || null;
      const sceneSpec = decomposeAssetSearchSpec(primaryVisualReq, scene, plan);
      const isProductUiScene =
        sceneSpec.isProductOrUiScene || sceneSpec.fallbackTierPreference === 'product_ui';
      const isProceduralScene =
        sceneSpec.fallbackTierPreference === 'procedural' || isBrandRevealScenePlan(scene, plan);
      const userLogoPoolAsset = resolveUserLogoAssetFromPool(ctx.resolvedAssets);
      let hasNonLogoUserVisual = false;
      let hasGeneratedOrStockHero = false;
      let lastStockVisionStatus: 'approved' | 'rejected' | 'error' | 'skipped' = 'skipped';
      let lastStockHardBlockers: string[] = [];
      let lastStockReason = '';
      let lastStockQueries: string[] = [];
      let lastStockEvaluated = 0;

      // Pass 1: Bind explicit user assets, brand logos, and auto-grounded uploaded screenshots/footage
      for (const req of visualReqs) {
        try {
          if (req.matchedUserAssetId && ctx.resolvedAssets[req.matchedUserAssetId]) {
            let boundUser = ctx.resolvedAssets[req.matchedUserAssetId];
            if (req.assetKind === 'brand_logo' && boundUser.mediaType !== 'video') {
              const rawUrl = boundUser.url;
              let cleanUrl = ctx.cleanedLogoUrlCache.get(rawUrl);
              if (!cleanUrl) {
                const processed = await ensureTransparentBrandLogo({
                  logoUrl: rawUrl,
                  contrastMode: ctx.surfaceContrastMode,
                  hasWasabi: ctx.hasWasabi,
                });
                cleanUrl = processed.url;
                ctx.cleanedLogoUrlCache.set(rawUrl, cleanUrl);
              }
              if (cleanUrl && cleanUrl !== rawUrl) {
                boundUser = {
                  ...boundUser,
                  url: cleanUrl,
                  proxyUrl: toAssetProxyUrl(cleanUrl),
                  fit: 'contain',
                };
                ctx.resolvedAssets[req.matchedUserAssetId] = boundUser;
              }
            }
            if (req.assetKind !== 'brand_logo' && boundUser.fit !== 'contain') {
              hasNonLogoUserVisual = true;
              ctx.usedUserAssetUrls.add(boundUser.url.trim());
            }
            const prov: VisualAssetProvenance = {
              sceneNumber: scene.sceneNumber,
              sceneId: scene.sceneId,
              requirementId: req.assetRequirementId,
              layerRole: 'replace_zone',
              decision: 'existing_user_asset',
              reason: `Reusing matched user asset "${req.matchedUserAssetId}"`,
              queriesSearched: [],
              candidatesEvaluated: 0,
              proxyUrl: toAssetProxyUrl(boundUser.url),
              visionStatus: 'skipped',
              fallbackTier: 'user_media',
            };
            sceneVisualDecisions.push(prov);
            await emitAssetEvent({
              type: 'asset_resolved',
              sceneId: scene.sceneId,
              sceneNumber: scene.sceneNumber,
              requirementId: req.assetRequirementId,
              required: isVisualRequirementCritical(req, scene, plan),
              provider: 'user_upload',
              asset: boundUser,
              provenance: prov,
            });
            continue;
          }

          if (req.assetKind === 'brand_logo' && userLogoPoolAsset) {
            const rawUrl = userLogoPoolAsset.url;
            let cleanUrl = ctx.cleanedLogoUrlCache.get(rawUrl);
            if (!cleanUrl) {
              const processed = await ensureTransparentBrandLogo({
                logoUrl: rawUrl,
                contrastMode: ctx.surfaceContrastMode,
                hasWasabi: ctx.hasWasabi,
              });
              cleanUrl = processed.url;
              ctx.cleanedLogoUrlCache.set(rawUrl, cleanUrl);
            }
            const finalUrl = cleanUrl || rawUrl;
            const scopedLogoKey = `${scene.sceneId}::${req.assetRequirementId}`;
            const logoAsset: ResolvedExternalAsset = {
              ...userLogoPoolAsset,
              url: finalUrl,
              proxyUrl: toAssetProxyUrl(finalUrl),
              assetRequirementId: req.assetRequirementId,
              fit: 'contain',
              layerRole: 'replace_zone',
            };
            ctx.resolvedAssets[scopedLogoKey] = logoAsset;
            const prov: VisualAssetProvenance = {
              sceneNumber: scene.sceneNumber,
              sceneId: scene.sceneId,
              requirementId: req.assetRequirementId,
              layerRole: 'replace_zone',
              decision: 'existing_user_asset',
              reason: `Bound uploaded brand logo into ${scene.sceneId}::${req.assetRequirementId}`,
              queriesSearched: [],
              candidatesEvaluated: 0,
              proxyUrl: toAssetProxyUrl(finalUrl),
              visionStatus: 'skipped',
              fallbackTier: 'user_media',
            };
            sceneVisualDecisions.push(prov);
            await emitAssetEvent({
              type: 'asset_resolved',
              sceneId: scene.sceneId,
              sceneNumber: scene.sceneNumber,
              requirementId: req.assetRequirementId,
              required: false,
              provider: 'user_upload',
              asset: logoAsset,
              provenance: prov,
            });
            continue;
          }

          if (req.assetKind !== 'brand_logo' && !hasNonLogoUserVisual && ctx.userAssetPool.length > 0) {
            const reqSpec = decomposeAssetSearchSpec(req, scene, plan);
            const autoMatch = findAutoMatchedUserAsset({
              pool: ctx.userAssetPool,
              usedUserAssetUrls: ctx.usedUserAssetUrls,
              req,
              scene,
              spec: reqSpec,
            });
            if (autoMatch) {
              ctx.usedUserAssetUrls.add(autoMatch.asset.url.trim());
              hasNonLogoUserVisual = true;
              const scopedKey = `${scene.sceneId}::${req.assetRequirementId}`;
              const bound: ResolvedExternalAsset = {
                ...autoMatch.asset,
                assetRequirementId: req.assetRequirementId,
                proxyUrl: toAssetProxyUrl(autoMatch.asset.url),
                provider: autoMatch.asset.provider || 'user_upload',
                layerRole:
                  reqSpec.isProductOrUiScene || req.assetKind === 'ui_screen' || req.assetKind === 'product_visual'
                    ? 'replace_zone'
                    : autoMatch.asset.layerRole || 'replace_zone',
              };
              ctx.resolvedAssets[scopedKey] = bound;
              const prov: VisualAssetProvenance = {
                sceneNumber: scene.sceneNumber,
                sceneId: scene.sceneId,
                requirementId: req.assetRequirementId,
                layerRole: bound.layerRole || 'replace_zone',
                decision: 'existing_user_asset',
                reason: `Auto-grounded uploaded user ${autoMatch.bucket} ("${autoMatch.asset.name || autoMatch.key}") without matchedUserAssetId`,
                queriesSearched: [],
                candidatesEvaluated: 0,
                provider: 'user_upload',
                mediaType: bound.mediaType === 'video' ? 'video' : 'image',
                title: bound.title || bound.name,
                proxyUrl: bound.proxyUrl,
                visionStatus: 'skipped',
                fallbackTier: 'user_media',
              };
              sceneVisualDecisions.push(prov);
              await emitAssetEvent({
                type: 'asset_resolved',
                sceneId: scene.sceneId,
                sceneNumber: scene.sceneNumber,
                requirementId: req.assetRequirementId,
                required: isVisualRequirementCritical(req, scene, plan),
                provider: 'user_upload',
                asset: bound,
                provenance: prov,
              });
              const counts = countCurrentUnresolved();
              await emitAssetEvent({
                type: 'scene_updated',
                sceneId: scene.sceneId,
                sceneNumber: scene.sceneNumber,
                patchKind: 'visual',
                ...counts,
                resolvedAsset: bound,
              });
            }
          }
        } catch (userAssetErr: any) {
          sceneWarnings.push(
            `Scene ${scene.sceneNumber} Pass 1 user asset error (${req.assetRequirementId}): ${userAssetErr?.message || userAssetErr}`
          );
        }
      }

      // Product/UI showcase auto-binding when no explicit visualReq bound yet
      if (isProductUiScene && !hasNonLogoUserVisual && ctx.userAssetPool.length > 0) {
        const fallbackMatch = findAutoMatchedUserAsset({
          pool: ctx.userAssetPool,
          usedUserAssetUrls: ctx.usedUserAssetUrls,
          req: primaryVisualReq,
          scene,
          spec: sceneSpec,
        });
        if (fallbackMatch) {
          ctx.usedUserAssetUrls.add(fallbackMatch.asset.url.trim());
          hasNonLogoUserVisual = true;
          const reqId = primaryVisualReq?.assetRequirementId || `product_ui_${scene.sceneId}`;
          const scopedKey = `${scene.sceneId}::${reqId}`;
          const bound: ResolvedExternalAsset = {
            ...fallbackMatch.asset,
            assetRequirementId: reqId,
            proxyUrl: toAssetProxyUrl(fallbackMatch.asset.url),
            provider: fallbackMatch.asset.provider || 'user_upload',
            layerRole: 'replace_zone',
          };
          ctx.resolvedAssets[scopedKey] = bound;
          const prov: VisualAssetProvenance = {
            sceneNumber: scene.sceneNumber,
            sceneId: scene.sceneId,
            requirementId: reqId,
            layerRole: 'replace_zone',
            decision: 'existing_user_asset',
            reason: `Auto-grounded uploaded user ${fallbackMatch.bucket} ("${fallbackMatch.asset.name || fallbackMatch.key}") for Product UI showcase`,
            queriesSearched: [],
            candidatesEvaluated: 0,
            provider: 'user_upload',
            mediaType: bound.mediaType === 'video' ? 'video' : 'image',
            title: bound.title || bound.name,
            proxyUrl: bound.proxyUrl,
            visionStatus: 'skipped',
            fallbackTier: 'user_media',
          };
          sceneVisualDecisions.push(prov);
          await emitAssetEvent({
            type: 'asset_resolved',
            sceneId: scene.sceneId,
            sceneNumber: scene.sceneNumber,
            requirementId: reqId,
            required: true,
            provider: 'user_upload',
            asset: bound,
            provenance: prov,
          });
        }
      }

      // Product UI Guardrail: never fabricate fake UI plates with FLUX.2 or replace software UI with unrelated stock
      if (isProductUiScene) {
        if (!hasNonLogoUserVisual) {
          sceneVisualDecisions.push({
            sceneNumber: scene.sceneNumber,
            sceneId: scene.sceneId,
            requirementId: primaryVisualReq?.assetRequirementId || `product_ui_${scene.sceneId}`,
            layerRole: 'replace_zone',
            decision: 'product_ui',
            reason:
              'Product/UI showcase routed to editable device mockup composition (skipping stock & FLUX.2 UI fabrication)',
            queriesSearched: [],
            candidatesEvaluated: 0,
            visionStatus: 'skipped',
            fallbackTier: 'product_ui',
            searchSpecSummary: {
              coreSubjectAction: sceneSpec.coreSubjectAction,
              synthesizableFx: sceneSpec.synthesizableFx,
              framingAngle: sceneSpec.framingAngle.angle,
            },
          });
        }
        return;
      }

      // Pass 2: Progressive Audited Stock Search for video_footage / still_image requirements
      // Strictly skipped when scene/requirement is procedural or brand_reveal (prevents "muejam studio white geometric" Pixabay leaks!)
      const footageReq = visualReqs.find(
        (r) =>
          (r.assetKind === 'video_footage' || r.assetKind === 'still_image') &&
          !(r.matchedUserAssetId && ctx.resolvedAssets[r.matchedUserAssetId]) &&
          !ctx.resolvedAssets[`${scene.sceneId}::${r.assetRequirementId}`]
      );
      if (
        !hasNonLogoUserVisual &&
        !isProceduralScene &&
        footageReq &&
        options.includeStockMedia !== false &&
        ctx.stockProvider
      ) {
        const { spec, queries, mediaType, intentText } = buildStockQueriesForRequirement(
          footageReq,
          scene,
          plan,
          ctx.orientation
        );
        if (spec.fallbackTierPreference !== 'procedural') {
          const isReqCritical = isVisualRequirementCritical(footageReq, scene, plan);
          await emitAssetEvent({
            type: 'asset_resolution_started',
            sceneId: scene.sceneId,
            sceneNumber: scene.sceneNumber,
            requirementId: footageReq.assetRequirementId,
            assetKind: footageReq.assetKind,
            required: isReqCritical,
            tier: 'stock',
          });
          try {
            const candidateResult = await this.searchAndRankPixabay({
              stockProvider: ctx.stockProvider,
              visionProvider: ctx.deepInfraVision,
              spec,
              queries,
              mediaType,
              orientation: ctx.orientation,
              targetAspect: ctx.targetAspect,
              targetDuration: scene.durationSec,
              intentText,
              brandContext: `${plan.title} ${plan.logline || ''}`.trim(),
              usedStockIds: ctx.usedStockIds,
              usedStockIdSet: ctx.usedStockIdSet,
              rejectedStockIds: ctx.rejectedStockIds,
              visionAuditCache: ctx.visionAuditCache,
              visionAuditInFlight: ctx.visionAuditInFlight,
              signal: options.signal,
            });
            lastStockVisionStatus = candidateResult.visionStatus;
            lastStockHardBlockers = candidateResult.hardBlockers;
            lastStockReason = candidateResult.diagnosticReason || '';
            lastStockQueries = candidateResult.queriesSearched;
            lastStockEvaluated = candidateResult.evaluatedCount;

            if (candidateResult.winner) {
              const winItem = candidateResult.winner.item;
              let persisted: { url: string; reused: boolean };
              try {
                persisted = await this.persistStockCandidateToS3({
                  candidate: winItem,
                  safeProjectId: ctx.safeProjectId,
                  hasWasabi: ctx.hasWasabi,
                });
              } catch (persistErr) {
                ctx.usedStockIdSet.delete(winItem.id);
                const idxToRemove = ctx.usedStockIds.indexOf(winItem.id);
                if (idxToRemove >= 0) ctx.usedStockIds.splice(idxToRemove, 1);
                throw persistErr;
              }
              hasGeneratedOrStockHero = true;

              const scopedKey = `${scene.sceneId}::${footageReq.assetRequirementId}`;
              const boundStock: ResolvedExternalAsset = {
                assetRequirementId: footageReq.assetRequirementId,
                url: persisted.url,
                proxyUrl: toAssetProxyUrl(persisted.url),
                mediaType: winItem.mediaType === 'image' ? 'image' : 'video',
                layerRole: 'replace_zone',
                fit: 'cover',
                opacity: 0.96,
                durationSec: winItem.duration,
                provider: winItem.provider || ctx.stockProvider.name || 'pixabay',
                providerAssetId: winItem.providerAssetId,
                sourcePageUrl: winItem.sourcePageUrl,
                title: winItem.title,
                rankingScore: candidateResult.winner.score,
                matchReasons: candidateResult.winner.matchReasons,
              };
              ctx.resolvedAssets[scopedKey] = boundStock;

              const prov: VisualAssetProvenance = {
                sceneNumber: scene.sceneNumber,
                sceneId: scene.sceneId,
                requirementId: footageReq.assetRequirementId,
                layerRole: 'replace_zone',
                decision: 'pixabay_stock_to_s3',
                reason: `Audited ${winItem.mediaType} stock match (score ${candidateResult.winner.score}/100, vision=${candidateResult.visionStatus})`,
                queriesSearched: candidateResult.queriesSearched,
                candidatesEvaluated: candidateResult.evaluatedCount,
                provider: winItem.provider || ctx.stockProvider.name || 'pixabay',
                providerAssetId: winItem.providerAssetId,
                mediaType: winItem.mediaType === 'image' ? 'image' : 'video',
                title: winItem.title,
                rankingScore: candidateResult.winner.score,
                matchReasons: candidateResult.winner.matchReasons,
                sourcePageUrl: winItem.sourcePageUrl,
                s3Url: persisted.url,
                proxyUrl: toAssetProxyUrl(persisted.url),
                reusedFromS3: persisted.reused,
                visionStatus: candidateResult.visionStatus,
                fallbackTier: 'stock',
                scoreBreakdown: candidateResult.scoreBreakdown,
                hardBlockers: candidateResult.hardBlockers.length > 0 ? candidateResult.hardBlockers : undefined,
                searchSpecSummary: {
                  coreSubjectAction: spec.coreSubjectAction,
                  synthesizableFx: spec.synthesizableFx,
                  framingAngle: spec.framingAngle.angle,
                },
              };
              sceneVisualDecisions.push(prov);
              await emitAssetEvent({
                type: 'asset_resolved',
                sceneId: scene.sceneId,
                sceneNumber: scene.sceneNumber,
                requirementId: footageReq.assetRequirementId,
                required: isReqCritical,
                provider: prov.provider || 'pixabay',
                asset: boundStock,
                provenance: prov,
              });
              const counts = countCurrentUnresolved();
              await emitAssetEvent({
                type: 'scene_updated',
                sceneId: scene.sceneId,
                sceneNumber: scene.sceneNumber,
                patchKind: 'visual',
                ...counts,
                resolvedAsset: boundStock,
              });
            } else {
              await emitAssetEvent({
                type: 'asset_rejected',
                sceneId: scene.sceneId,
                sceneNumber: scene.sceneNumber,
                requirementId: footageReq.assetRequirementId,
                required: isReqCritical,
                reason: candidateResult.diagnosticReason || 'No stock candidate approved by Vision rubric',
                hardBlockers: candidateResult.hardBlockers,
                willRetry: Boolean(ctx.deepInfraImage),
              });
            }
          } catch (stockErr: any) {
            if (options.signal?.aborted || stockErr?.message === 'JOB_CANCELLED') throw stockErr;
            sceneWarnings.push(`Scene ${scene.sceneNumber} stock search failed: ${stockErr?.message || stockErr}`);
            await emitAssetEvent({
              type: 'asset_rejected',
              sceneId: scene.sceneId,
              sceneNumber: scene.sceneNumber,
              requirementId: footageReq.assetRequirementId,
              required: isReqCritical,
              reason: `Stock search error: ${stockErr?.message || stockErr}`,
              willRetry: Boolean(ctx.deepInfraImage),
            });
          }
        }
      }

      // Pass 3: Generate bespoke art-directed FLUX.2 visual plate (fail-closed if Vision rejects)
      if (
        ctx.deepInfraImage &&
        !hasGeneratedOrStockHero &&
        !hasNonLogoUserVisual &&
        !ctx.resolvedSceneBackdrops[scene.sceneId]
      ) {
        const primaryNonLogoReq =
          visualReqs.find(
            (r) =>
              r.assetKind !== 'brand_logo' &&
              !(r.matchedUserAssetId && ctx.resolvedAssets[r.matchedUserAssetId]) &&
              !ctx.resolvedAssets[`${scene.sceneId}::${r.assetRequirementId}`]
          ) || visualReqs[0];

        const isBrandRevealScene = isBrandRevealScenePlan(scene, plan);
        const artPrompt = buildArtDirectedImagePrompt(scene, plan, primaryNonLogoReq);
        const fallbackCleanPrompt = buildArtDirectedImagePrompt(scene, plan);
        const plateAuditPurpose = buildPlateAuditPurpose(scene, plan, primaryNonLogoReq);
        const plateReqId = primaryNonLogoReq?.assetRequirementId || `art_plate_${scene.sceneId}`;
        const isPlateCritical = primaryNonLogoReq
          ? isVisualRequirementCritical(primaryNonLogoReq, scene, plan)
          : false;

        await emitAssetEvent({
          type: 'asset_resolution_started',
          sceneId: scene.sceneId,
          sceneNumber: scene.sceneNumber,
          requirementId: plateReqId,
          assetKind: primaryNonLogoReq?.assetKind || 'still_image',
          required: isPlateCritical,
          tier: 'generated_plate',
        });

        try {
          const plate = await this.generateOrReuseArtDirectedPlate({
            imageProvider: ctx.deepInfraImage,
            visionProvider: ctx.deepInfraVision,
            prompt: artPrompt,
            fallbackCleanPrompt,
            aspectRatio: ctx.targetAspect,
            sceneId: scene.sceneId,
            scenePurpose: plateAuditPurpose,
            brandContext: `${plan.title} ${plan.logline || ''}`.trim(),
            hasWasabi: ctx.hasWasabi,
          });

          ctx.sceneVisualAudits[scene.sceneId] = {
            passed: plate.visionAudit.passed,
            hasBakedInText: plate.visionAudit.hasBakedInText,
            reason: plate.visionAudit.reason,
          };

          // Fail-closed: NEVER silently bind a rejected FLUX.2 plate
          if (plate.visionAudit.audited && !plate.visionAudit.passed) {
            const blockers = plate.visionAudit.hasBakedInText
              ? ['baked_promo_text']
              : ['unrelated_subject'];
            sceneWarnings.push(
              `Scene ${scene.sceneNumber} FLUX.2 plate rejected by Vision (${plate.visionAudit.reason}); skipped binding in favor of clean fallback.`
            );
            sceneVisualDecisions.push({
              sceneNumber: scene.sceneNumber,
              sceneId: scene.sceneId,
              requirementId: plateReqId,
              layerRole: isBrandRevealScene || hasNonLogoUserVisual ? 'atmospheric_backdrop' : 'replace_zone',
              decision: 'skipped',
              reason: `Rejected FLUX.2 plate not bound (${plate.visionAudit.reason})`,
              queriesSearched: [artPrompt.slice(0, 140)],
              candidatesEvaluated: Math.max(1, plate.visionAudit.attempts),
              provider: 'deepinfra_flux',
              providerAssetId: plate.hash,
              mediaType: 'image',
              generationCostUsd: plate.costUsd,
              visionStatus: 'rejected',
              fallbackTier: 'generated_plate',
              hardBlockers: blockers,
            });
            await emitAssetEvent({
              type: 'asset_rejected',
              sceneId: scene.sceneId,
              sceneNumber: scene.sceneNumber,
              requirementId: plateReqId,
              required: isPlateCritical,
              candidateId: plate.hash,
              reason: plate.visionAudit.reason,
              hardBlockers: blockers,
              willRetry: false,
            });
          } else {
            const plateAsset: ResolvedExternalAsset = {
              assetRequirementId: plateReqId,
              url: plate.url,
              proxyUrl: toAssetProxyUrl(plate.url),
              mediaType: 'image',
              layerRole: isBrandRevealScene || hasNonLogoUserVisual ? 'atmospheric_backdrop' : 'replace_zone',
              fit: 'cover',
              opacity: hasNonLogoUserVisual ? 0.55 : isBrandRevealScene ? 0.72 : 1.0,
              provider: 'deepinfra_flux',
              providerAssetId: plate.hash,
              title: `AI Art Plate (${scene.title})`,
            };

            if (primaryNonLogoReq && !hasNonLogoUserVisual && !isBrandRevealScene) {
              const scopedPlateKey = `${scene.sceneId}::${primaryNonLogoReq.assetRequirementId}`;
              ctx.resolvedAssets[scopedPlateKey] = plateAsset;
            } else {
              ctx.resolvedSceneBackdrops[scene.sceneId] = plateAsset;
            }
            hasGeneratedOrStockHero = true;

            const prov: VisualAssetProvenance = {
              sceneNumber: scene.sceneNumber,
              sceneId: scene.sceneId,
              requirementId: plateAsset.assetRequirementId || scene.sceneId,
              layerRole: plateAsset.layerRole || 'replace_zone',
              decision: 'generated_image_to_s3',
              reason: plate.reused
                ? `Reused verified cached art-directed visual plate (${plate.width}x${plate.height})`
                : plate.regeneratedCount > 0
                  ? `Regenerated clean art-directed visual plate (${plate.width}x${plate.height}) after rejecting baked-in text`
                  : `Generated bespoke art-directed visual plate (${plate.width}x${plate.height})`,
              queriesSearched: [artPrompt.slice(0, 140)],
              candidatesEvaluated: Math.max(1, plate.visionAudit.attempts),
              provider: 'deepinfra_flux',
              providerAssetId: plate.hash,
              mediaType: 'image',
              title: plateAsset.title,
              s3Url: plate.url,
              proxyUrl: plateAsset.proxyUrl,
              reusedFromS3: plate.reused,
              generationCostUsd: plate.costUsd,
              visionStatus: plate.visionAudit.audited ? 'approved' : 'skipped',
              fallbackTier: 'generated_plate',
            };
            sceneVisualDecisions.push(prov);
            await emitAssetEvent({
              type: 'asset_resolved',
              sceneId: scene.sceneId,
              sceneNumber: scene.sceneNumber,
              requirementId: plateReqId,
              required: isPlateCritical,
              provider: 'deepinfra_flux',
              asset: plateAsset,
              provenance: prov,
            });
            const counts = countCurrentUnresolved();
            await emitAssetEvent({
              type: 'scene_updated',
              sceneId: scene.sceneId,
              sceneNumber: scene.sceneNumber,
              patchKind: plateAsset.layerRole === 'atmospheric_backdrop' ? 'backdrop' : 'visual',
              ...counts,
              resolvedAsset: plateAsset,
            });
          }
        } catch (genErr: any) {
          if (options.signal?.aborted || genErr?.message === 'JOB_CANCELLED') throw genErr;
          sceneWarnings.push(
            `Scene ${scene.sceneNumber} FLUX.2 visual generation failed: ${genErr?.message || genErr}`
          );
          await emitAssetEvent({
            type: 'asset_rejected',
            sceneId: scene.sceneId,
            sceneNumber: scene.sceneNumber,
            requirementId: plateReqId,
            required: isPlateCritical,
            reason: `FLUX.2 generation failed: ${genErr?.message || genErr}`,
            willRetry: false,
          });
        }
      }

      // Pass 4: Fallback to audited stock backdrop ONLY when neither FLUX.2 nor user visual exists
      // Strictly skipped for procedural / brand_reveal scenes so brand words never hit Pixabay!
      if (
        !hasGeneratedOrStockHero &&
        !hasNonLogoUserVisual &&
        !isProceduralScene &&
        !ctx.resolvedSceneBackdrops[scene.sceneId] &&
        options.includeStockMedia !== false &&
        ctx.stockProvider
      ) {
        const { spec, queries, mediaType, intentText } = buildStockQueriesForRequirement(
          null,
          scene,
          plan,
          ctx.orientation
        );
        if (spec.fallbackTierPreference !== 'procedural') {
          try {
            const candidateResult = await this.searchAndRankPixabay({
              stockProvider: ctx.stockProvider,
              visionProvider: ctx.deepInfraVision,
              spec,
              queries,
              mediaType,
              orientation: ctx.orientation,
              targetAspect: ctx.targetAspect,
              targetDuration: scene.durationSec,
              intentText,
              brandContext: `${plan.title} ${plan.logline || ''}`.trim(),
              usedStockIds: ctx.usedStockIds,
              usedStockIdSet: ctx.usedStockIdSet,
              rejectedStockIds: ctx.rejectedStockIds,
              visionAuditCache: ctx.visionAuditCache,
              visionAuditInFlight: ctx.visionAuditInFlight,
              signal: options.signal,
            });
            if (candidateResult.visionStatus !== 'skipped') {
              lastStockVisionStatus = candidateResult.visionStatus;
            }
            if (candidateResult.hardBlockers.length > 0) {
              lastStockHardBlockers = Array.from(
                new Set([...lastStockHardBlockers, ...candidateResult.hardBlockers])
              );
            }
            if (candidateResult.diagnosticReason) {
              lastStockReason = candidateResult.diagnosticReason;
            }
            if (candidateResult.queriesSearched.length > 0) {
              lastStockQueries = candidateResult.queriesSearched;
            }
            lastStockEvaluated += candidateResult.evaluatedCount;

            if (candidateResult.winner) {
              const winItem = candidateResult.winner.item;
              let persisted: { url: string; reused: boolean };
              try {
                persisted = await this.persistStockCandidateToS3({
                  candidate: winItem,
                  safeProjectId: ctx.safeProjectId,
                  hasWasabi: ctx.hasWasabi,
                });
              } catch (persistErr) {
                ctx.usedStockIdSet.delete(winItem.id);
                const idxToRemove = ctx.usedStockIds.indexOf(winItem.id);
                if (idxToRemove >= 0) ctx.usedStockIds.splice(idxToRemove, 1);
                throw persistErr;
              }
              hasGeneratedOrStockHero = true;

              const backdropAsset: ResolvedExternalAsset = {
                assetRequirementId: `atmospheric_broll_${scene.sceneId}`,
                url: persisted.url,
                proxyUrl: toAssetProxyUrl(persisted.url),
                mediaType: winItem.mediaType === 'image' ? 'image' : 'video',
                layerRole: 'atmospheric_backdrop',
                fit: 'cover',
                opacity: 0.75,
                durationSec: winItem.duration,
                provider: winItem.provider || ctx.stockProvider.name || 'pixabay',
                providerAssetId: winItem.providerAssetId,
                sourcePageUrl: winItem.sourcePageUrl,
                title: winItem.title,
                rankingScore: candidateResult.winner.score,
                matchReasons: candidateResult.winner.matchReasons,
              };
              ctx.resolvedSceneBackdrops[scene.sceneId] = backdropAsset;

              const prov: VisualAssetProvenance = {
                sceneNumber: scene.sceneNumber,
                sceneId: scene.sceneId,
                requirementId: `atmospheric_broll_${scene.sceneId}`,
                layerRole: 'atmospheric_backdrop',
                decision: 'pixabay_stock_to_s3',
                reason: `Fallback audited ${winItem.mediaType} (score ${candidateResult.winner.score}/100, vision=${candidateResult.visionStatus})`,
                queriesSearched: candidateResult.queriesSearched,
                candidatesEvaluated: candidateResult.evaluatedCount,
                provider: winItem.provider || ctx.stockProvider.name || 'pixabay',
                providerAssetId: winItem.providerAssetId,
                mediaType: winItem.mediaType === 'image' ? 'image' : 'video',
                title: winItem.title,
                rankingScore: candidateResult.winner.score,
                matchReasons: candidateResult.winner.matchReasons,
                sourcePageUrl: winItem.sourcePageUrl,
                s3Url: persisted.url,
                proxyUrl: toAssetProxyUrl(persisted.url),
                reusedFromS3: persisted.reused,
                visionStatus: candidateResult.visionStatus,
                fallbackTier: 'stock',
                scoreBreakdown: candidateResult.scoreBreakdown,
                hardBlockers: candidateResult.hardBlockers.length > 0 ? candidateResult.hardBlockers : undefined,
                searchSpecSummary: {
                  coreSubjectAction: spec.coreSubjectAction,
                  synthesizableFx: spec.synthesizableFx,
                  framingAngle: spec.framingAngle.angle,
                },
              };
              sceneVisualDecisions.push(prov);
              await emitAssetEvent({
                type: 'asset_resolved',
                sceneId: scene.sceneId,
                sceneNumber: scene.sceneNumber,
                requirementId: prov.requirementId,
                required: false,
                provider: prov.provider || 'pixabay',
                asset: backdropAsset,
                provenance: prov,
              });
              const counts = countCurrentUnresolved();
              await emitAssetEvent({
                type: 'scene_updated',
                sceneId: scene.sceneId,
                sceneNumber: scene.sceneNumber,
                patchKind: 'backdrop',
                ...counts,
                resolvedAsset: backdropAsset,
              });
            }
          } catch (fbErr: any) {
            if (options.signal?.aborted || fbErr?.message === 'JOB_CANCELLED') throw fbErr;
            sceneWarnings.push(`Scene ${scene.sceneNumber} Pass 4 stock fallback failed: ${fbErr?.message || fbErr}`);
          }
        }
      }

      // Pass 3B: Optional domain-grounded motion video overlay over still plates when beneficial
      const hasPrimaryVideoInScene =
        ctx.resolvedSceneBackdrops[scene.sceneId]?.mediaType === 'video' ||
        visualReqs.some(
          (r) =>
            (r.matchedUserAssetId && ctx.resolvedAssets[r.matchedUserAssetId]?.mediaType === 'video') ||
            ctx.resolvedAssets[`${scene.sceneId}::${r.assetRequirementId}`]?.mediaType === 'video'
        );
      if (
        !onlyVisualReqId &&
        !hasPrimaryVideoInScene &&
        !hasNonLogoUserVisual &&
        !isProceduralScene &&
        !ctx.resolvedSceneMotionVideos[scene.sceneId] &&
        options.includeStockMedia !== false &&
        ctx.stockProvider &&
        shouldSourceMotionVideoForScene(scene, plan)
      ) {
        const { spec, queries, intentText } = buildMotionOverlayStockQueries(scene, plan, ctx.orientation);
        try {
          const motionResult = await this.searchAndRankPixabay({
            stockProvider: ctx.stockProvider,
            visionProvider: ctx.deepInfraVision,
            spec,
            queries,
            mediaType: 'video',
            orientation: ctx.orientation,
            targetAspect: ctx.targetAspect,
            targetDuration: scene.durationSec,
            intentText,
            brandContext: `${plan.title}`.trim(),
            usedStockIds: ctx.usedStockIds,
            usedStockIdSet: ctx.usedStockIdSet,
            rejectedStockIds: ctx.rejectedStockIds,
            visionAuditCache: ctx.visionAuditCache,
            visionAuditInFlight: ctx.visionAuditInFlight,
            minScore: 68,
            signal: options.signal,
          });
          if (motionResult.winner) {
            const winItem = motionResult.winner.item;
            const persisted = await this.persistStockCandidateToS3({
              candidate: winItem,
              safeProjectId: ctx.safeProjectId,
              hasWasabi: ctx.hasWasabi,
            });

            const motionReqId = `motion_overlay_${scene.sceneId}`;
            const motionAsset: ResolvedExternalAsset = {
              assetRequirementId: motionReqId,
              url: persisted.url,
              proxyUrl: toAssetProxyUrl(persisted.url),
              mediaType: 'video',
              layerRole: 'motion_overlay',
              fit: 'cover',
              opacity: 0.28,
              durationSec: winItem.duration,
              provider: winItem.provider || ctx.stockProvider.name || 'pixabay',
              providerAssetId: winItem.providerAssetId,
              sourcePageUrl: winItem.sourcePageUrl,
              title: winItem.title,
              rankingScore: motionResult.winner.score,
              matchReasons: motionResult.winner.matchReasons,
            };
            ctx.resolvedSceneMotionVideos[scene.sceneId] = motionAsset;
            const prov: VisualAssetProvenance = {
              sceneNumber: scene.sceneNumber,
              sceneId: scene.sceneId,
              requirementId: motionReqId,
              layerRole: 'motion_overlay',
              decision: 'pixabay_stock_to_s3',
              reason: `Vision-audited motion overlay (${motionResult.winner.score}/100)`,
              queriesSearched: motionResult.queriesSearched,
              candidatesEvaluated: motionResult.evaluatedCount,
              provider: winItem.provider || ctx.stockProvider.name || 'pixabay',
              providerAssetId: winItem.providerAssetId,
              mediaType: 'video',
              title: winItem.title,
              rankingScore: motionResult.winner.score,
              matchReasons: motionResult.winner.matchReasons,
              sourcePageUrl: winItem.sourcePageUrl,
              s3Url: persisted.url,
              proxyUrl: motionAsset.proxyUrl,
              reusedFromS3: persisted.reused,
              visionStatus: motionResult.visionStatus,
              fallbackTier: 'stock',
              scoreBreakdown: motionResult.scoreBreakdown,
            };
            sceneVisualDecisions.push(prov);
            await emitAssetEvent({
              type: 'asset_resolved',
              sceneId: scene.sceneId,
              sceneNumber: scene.sceneNumber,
              requirementId: motionReqId,
              required: false,
              provider: prov.provider || 'pixabay',
              asset: motionAsset,
              provenance: prov,
            });
          }
        } catch (motionErr: any) {
          if (options.signal?.aborted || motionErr?.message === 'JOB_CANCELLED') throw motionErr;
          sceneWarnings.push(
            `Scene ${scene.sceneNumber} motion overlay lookup skipped: ${motionErr?.message || motionErr}`
          );
        }
      }

      // Transparent provenance when all external tiers skipped/rejected and procedural substrate takes over
      if (!hasGeneratedOrStockHero && !hasNonLogoUserVisual && !ctx.resolvedSceneBackdrops[scene.sceneId]) {
        sceneVisualDecisions.push({
          sceneNumber: scene.sceneNumber,
          sceneId: scene.sceneId,
          requirementId: primaryVisualReq?.assetRequirementId || `procedural_${scene.sceneId}`,
          layerRole: 'replace_zone',
          decision: 'procedural_fallback',
          reason:
            lastStockReason ||
            (isProceduralScene
              ? 'Procedural/brand-reveal scene routed cleanly to Canvas motion graphics substrate (skipped stock)'
              : 'No stock or generated plate passed quality verification; falling back to clean procedural/editorial substrate'),
          queriesSearched: lastStockQueries,
          candidatesEvaluated: lastStockEvaluated,
          visionStatus: lastStockVisionStatus,
          fallbackTier: 'procedural',
          hardBlockers: lastStockHardBlockers.length > 0 ? lastStockHardBlockers : undefined,
          searchSpecSummary: {
            coreSubjectAction: sceneSpec.coreSubjectAction,
            synthesizableFx: sceneSpec.synthesizableFx,
            framingAngle: sceneSpec.framingAngle.angle,
          },
        });
      }
    };

    // -----------------------------------------------------------------------
    // B. Sound Effects Resolution (SFXMint + fast 429 procedural CC0 fallback; strictly optional)
    // -----------------------------------------------------------------------
    const resolveSceneSfx = async () => {
      if (onlyVisualReqId || onlyVoiceover) return;
      if (options.signal?.aborted) throw new Error('JOB_CANCELLED');
      if (options.includeSfx === false || !ctx.sfxProvider) return;
      const sfxCues = (scene.audioInstructions?.soundEffects || []).slice(0, MAX_SFX_PER_SCENE);

      for (let cIdx = 0; cIdx < sfxCues.length; cIdx++) {
        if (onlySfxIndex !== null && cIdx !== onlySfxIndex) continue;
        const cue = sfxCues[cIdx];
        const cueKey = `${scene.sceneId}_sfx_${cIdx}`;
        const queries = buildSfxQueries(cue);
        await emitAssetEvent({
          type: 'asset_resolution_started',
          sceneId: scene.sceneId,
          sceneNumber: scene.sceneNumber,
          requirementId: cueKey,
          assetKind: 'sfx',
          required: false,
          tier: 'sfx',
        });

        try {
          const { candidates: rawCandidates, rateLimitedMsg } =
            await this.searchSfxWithS3CacheFallback(ctx.sfxProvider, queries.slice(0, 1), ctx.hasWasabi, options.signal);

          if (rateLimitedMsg && !sceneWarnings.includes(rateLimitedMsg)) {
            sceneWarnings.push(rateLimitedMsg);
          }

          const rankingOpts = {
            intent: cue.sfxDescription,
            searchQueries: queries,
            targetDuration: Math.min(2.5, Math.max(0.5, scene.durationSec - cue.cueTimeOffsetSec)),
            previouslyUsedAssetIds: Array.from(ctx.usedSfxIdSet),
          };
          const ranked = SfxRankingEngine.rankCandidates(rawCandidates, rankingOpts);
          const unusedWinner = ranked.find((r) => !ctx.usedSfxIdSet.has(r.providerAssetId));

          if (ranked.length === 0 || !unusedWinner) {
            const synth = await synthesizeOrReuseCinematicSfx({
              description: cue.sfxDescription,
              intensity: cue.intensity,
              hasWasabi: ctx.hasWasabi,
            });
            const sfxTrack: ResolvedSfxTrack = {
              url: synth.url,
              proxyUrl: toAssetProxyUrl(synth.url),
              durationSec: synth.durationSec,
              provider: synth.provider,
              title: synth.title,
              license: 'Procedural-CC0',
            };
            ctx.resolvedSfx[cueKey] = sfxTrack;
            const prov: SfxProvenance = {
              sceneNumber: scene.sceneNumber,
              sceneId: scene.sceneId,
              cueIndex: cIdx,
              cueTimeOffsetSec: cue.cueTimeOffsetSec,
              description: cue.sfxDescription,
              queriesSearched: queries,
              status: 'resolved',
              provider: 'synthesized_sfx',
              title: synth.title,
              durationSec: synth.durationSec,
              s3Url: synth.url,
              proxyUrl: toAssetProxyUrl(synth.url),
              reusedFromS3: synth.reused,
            };
            sceneSfxResolutions.push(prov);
            await emitAssetEvent({
              type: 'asset_resolved',
              sceneId: scene.sceneId,
              sceneNumber: scene.sceneNumber,
              requirementId: cueKey,
              required: false,
              provider: 'synthesized_sfx',
              asset: sfxTrack,
              provenance: prov,
            });
            continue;
          }

          const winner = unusedWinner;
          ctx.usedSfxIdSet.add(winner.id);
          ctx.usedSfxIdSet.add(winner.providerAssetId);
          ctx.usedSfxIds.push(winner.id, winner.providerAssetId);

          const persisted = await this.persistSfxCandidateToS3({
            candidate: winner,
            safeProjectId: ctx.safeProjectId,
            hasWasabi: ctx.hasWasabi,
          });
          const resolvedUrl = persisted.url;
          const reused = persisted.reused;
          const measuredDur = persisted.measuredDurationSec || winner.duration;

          const sfxTrack: ResolvedSfxTrack = {
            url: resolvedUrl,
            proxyUrl: toAssetProxyUrl(resolvedUrl),
            durationSec: measuredDur,
            provider: 'sfxmint',
            providerAssetId: winner.providerAssetId,
            title: winner.title,
            license: winner.license,
            rankingScore: winner.score,
            matchReasons: winner.matchReasons,
          };
          ctx.resolvedSfx[cueKey] = sfxTrack;

          const prov: SfxProvenance = {
            sceneNumber: scene.sceneNumber,
            sceneId: scene.sceneId,
            cueIndex: cIdx,
            cueTimeOffsetSec: cue.cueTimeOffsetSec,
            description: cue.sfxDescription,
            queriesSearched: queries,
            status: 'resolved',
            provider: 'sfxmint',
            providerAssetId: winner.providerAssetId,
            title: winner.title,
            license: winner.license,
            rankingScore: winner.score,
            matchReasons: winner.matchReasons,
            durationSec: measuredDur,
            s3Url: resolvedUrl,
            proxyUrl: toAssetProxyUrl(resolvedUrl),
            reusedFromS3: reused,
          };
          sceneSfxResolutions.push(prov);
          await emitAssetEvent({
            type: 'asset_resolved',
            sceneId: scene.sceneId,
            sceneNumber: scene.sceneNumber,
            requirementId: cueKey,
            required: false,
            provider: 'sfxmint',
            asset: sfxTrack,
            provenance: prov,
          });
          const counts = countCurrentUnresolved();
          await emitAssetEvent({
            type: 'scene_updated',
            sceneId: scene.sceneId,
            sceneNumber: scene.sceneNumber,
            patchKind: 'sfx',
            ...counts,
            resolvedAsset: sfxTrack,
          });
        } catch (err: any) {
          if (options.signal?.aborted || err?.message === 'JOB_CANCELLED') throw err;
          try {
            const fallbackSynth = await synthesizeOrReuseCinematicSfx({
              description: cue.sfxDescription,
              intensity: cue.intensity,
              hasWasabi: ctx.hasWasabi,
            });
            const sfxTrack: ResolvedSfxTrack = {
              url: fallbackSynth.url,
              proxyUrl: toAssetProxyUrl(fallbackSynth.url),
              durationSec: fallbackSynth.durationSec,
              provider: fallbackSynth.provider,
              title: fallbackSynth.title,
              license: 'Procedural-CC0',
            };
            ctx.resolvedSfx[cueKey] = sfxTrack;
            const prov: SfxProvenance = {
              sceneNumber: scene.sceneNumber,
              sceneId: scene.sceneId,
              cueIndex: cIdx,
              cueTimeOffsetSec: cue.cueTimeOffsetSec,
              description: cue.sfxDescription,
              queriesSearched: queries,
              status: 'resolved',
              provider: 'synthesized_sfx',
              title: fallbackSynth.title,
              durationSec: fallbackSynth.durationSec,
              s3Url: fallbackSynth.url,
              proxyUrl: toAssetProxyUrl(fallbackSynth.url),
              reusedFromS3: fallbackSynth.reused,
            };
            sceneSfxResolutions.push(prov);
            await emitAssetEvent({
              type: 'asset_resolved',
              sceneId: scene.sceneId,
              sceneNumber: scene.sceneNumber,
              requirementId: cueKey,
              required: false,
              provider: 'synthesized_sfx',
              asset: sfxTrack,
              provenance: prov,
            });
          } catch (synthErr: any) {
            sceneWarnings.push(
              `Scene ${scene.sceneNumber} SFX[${cIdx}] failed (${err?.message || err}); synth fallback failed (${synthErr?.message || synthErr})`
            );
            sceneSfxResolutions.push({
              sceneNumber: scene.sceneNumber,
              sceneId: scene.sceneId,
              cueIndex: cIdx,
              cueTimeOffsetSec: cue.cueTimeOffsetSec,
              description: cue.sfxDescription,
              queriesSearched: queries,
              status: 'failed',
              error: err?.message || String(err),
            });
            await emitAssetEvent({
              type: 'asset_rejected',
              sceneId: scene.sceneId,
              sceneNumber: scene.sceneNumber,
              requirementId: cueKey,
              required: false,
              reason: err?.message || String(err),
              willRetry: false,
            });
          }
        }
      }
    };

    // -----------------------------------------------------------------------
    // C. ElevenLabs Voiceover Synthesis (Essential ONLY when required by plan)
    // -----------------------------------------------------------------------
    const resolveSceneVoiceover = async () => {
      if (onlyVisualReqId || onlySfxIndex !== null) return;
      if (options.signal?.aborted) throw new Error('JOB_CANCELLED');
      const narration = scene.audioInstructions?.narration;
      const planRequiresVo = plan.audioDirection?.voiceoverStrategy?.required !== false;
      if (!narration?.hasVoiceover || !narration.spokenScript?.trim() || !planRequiresVo) return;

      const voReqId = `voiceover_${scene.sceneId}`;
      if (!ctx.elevenLabs) {
        sceneVoResolutions.push({
          sceneNumber: scene.sceneNumber,
          sceneId: scene.sceneId,
          hasVoiceover: true,
          status: 'skipped',
          spokenScript: narration.spokenScript,
          error:
            options.generateVoiceover === false
              ? 'Voiceover skipped by request option'
              : 'ELEVENLABS_API_KEY not configured',
        });
        return;
      }

      await emitAssetEvent({
        type: 'asset_resolution_started',
        sceneId: scene.sceneId,
        sceneNumber: scene.sceneNumber,
        requirementId: voReqId,
        assetKind: 'voiceover',
        required: true,
        tier: 'voiceover',
      });

      try {
        const resolvedSceneVoice = await EgyptianVoiceCatalogService.resolveVoiceForProduction({
          sceneId: scene.sceneId,
          projectVoiceSettings: ctx.projectVoiceConfig,
          explicitVoiceId: options.voiceId,
          explicitVoiceName: options.voiceName,
          explicitPublicOwnerId: options.voicePublicOwnerId,
          explicitControls: options.narrationControls,
          fallbackBrief: `${plan.title} ${plan.creativeDirection?.overallCreativeConcept || ''}`,
          fallbackLanguage: plan.language,
        });
        const vo = await this.synthesizeOrReuseVoiceover({
          elevenLabs: ctx.elevenLabs,
          text: narration.spokenScript.trim(),
          voiceId: resolvedSceneVoice.voiceId,
          voiceName: resolvedSceneVoice.voiceName,
          publicOwnerId: resolvedSceneVoice.publicOwnerId,
          narrationControls: resolvedSceneVoice.controls,
          explicitSelection: resolvedSceneVoice.explicitSelection,
          sceneId: scene.sceneId,
          safeProjectId: ctx.safeProjectId,
          hasWasabi: ctx.hasWasabi,
          signal: options.signal,
        });

        const voTrack: ResolvedVoiceoverTrack = {
          url: vo.url,
          proxyUrl: toAssetProxyUrl(vo.url),
          durationSec: vo.durationSec,
          voiceId: resolvedSceneVoice.voiceId,
          providerAssetId: vo.hash,
        };
        ctx.resolvedVoiceovers[scene.sceneId] = voTrack;

        const prov: VoiceoverProvenance = {
          sceneNumber: scene.sceneNumber,
          sceneId: scene.sceneId,
          hasVoiceover: true,
          status: 'resolved',
          voiceId: resolvedSceneVoice.voiceId,
          spokenScript: narration.spokenScript,
          measuredDurationSec: vo.durationSec,
          s3Url: vo.url,
          proxyUrl: toAssetProxyUrl(vo.url),
          reusedFromS3: vo.reused,
        };
        sceneVoResolutions.push(prov);
        await emitAssetEvent({
          type: 'asset_resolved',
          sceneId: scene.sceneId,
          sceneNumber: scene.sceneNumber,
          requirementId: voReqId,
          required: true,
          provider: 'elevenlabs',
          asset: voTrack,
          provenance: prov,
        });
        const counts = countCurrentUnresolved();
        await emitAssetEvent({
          type: 'scene_updated',
          sceneId: scene.sceneId,
          sceneNumber: scene.sceneNumber,
          patchKind: 'voiceover',
          ...counts,
          resolvedAsset: voTrack,
        });
      } catch (voErr: any) {
        if (voErr instanceof VoiceUnavailableError) {
          throw voErr;
        }
        const errVoiceId =
          ctx.projectVoiceConfig?.perSceneOverrides?.[scene.sceneId]?.voiceId || ctx.defaultVoiceId;
        sceneWarnings.push(`Scene ${scene.sceneNumber} Voiceover failed: ${voErr?.message || voErr}`);
        sceneVoResolutions.push({
          sceneNumber: scene.sceneNumber,
          sceneId: scene.sceneId,
          hasVoiceover: true,
          status: 'failed',
          voiceId: errVoiceId,
          spokenScript: narration.spokenScript,
          error: voErr?.message || String(voErr),
        });
        await emitAssetEvent({
          type: 'asset_rejected',
          sceneId: scene.sceneId,
          sceneNumber: scene.sceneNumber,
          requirementId: voReqId,
          required: true,
          reason: voErr?.message || String(voErr),
          willRetry: false,
        });
      }
    };

    // Run independent per-scene tracks in parallel with isolated error boundaries
    await Promise.all([resolveSceneVisuals(), resolveSceneSfx(), resolveSceneVoiceover()]);

    const readiness = evaluateSceneAssetReadiness({
      plan,
      scene,
      ctx,
      options,
      visualDecisions: sceneVisualDecisions,
      sfxResolutions: sceneSfxResolutions,
      voiceoverResolutions: sceneVoResolutions,
    });
    ctx.sceneReadinessBySceneId[scene.sceneId] = readiness;

    const sceneResult: SingleSceneAssetResolutionResult = {
      sceneNumber: scene.sceneNumber,
      sceneId: scene.sceneId,
      visualDecisions: sceneVisualDecisions,
      sfxResolutions: sceneSfxResolutions,
      voiceoverResolutions: sceneVoResolutions,
      warnings: sceneWarnings,
      readiness,
    };

    // Merge into ctx.perSceneResults (preserving other track results on targeted single-requirement retry)
    const prev = ctx.perSceneResults.get(scene.sceneNumber);
    if (prev && targetRequirementId) {
      ctx.perSceneResults.set(scene.sceneNumber, {
        sceneNumber: scene.sceneNumber,
        sceneId: scene.sceneId,
        visualDecisions: [
          ...prev.visualDecisions.filter((d) => d.requirementId !== targetRequirementId),
          ...sceneVisualDecisions,
        ],
        sfxResolutions: [
          ...prev.sfxResolutions.filter((s) => `${scene.sceneId}_sfx_${s.cueIndex}` !== targetRequirementId),
          ...sceneSfxResolutions,
        ],
        voiceoverResolutions: onlyVoiceover ? sceneVoResolutions : prev.voiceoverResolutions,
        warnings: Array.from(new Set([...prev.warnings, ...sceneWarnings])),
        readiness,
      });
    } else {
      ctx.perSceneResults.set(scene.sceneNumber, sceneResult);
    }

    await emitAssetEvent({
      type: 'scene_ready',
      sceneId: scene.sceneId,
      sceneNumber: scene.sceneNumber,
      status: readiness.status,
      unresolvedRequiredIds: readiness.unresolvedRequiredIds,
      degradedOptionalIds: readiness.degradedOptionalIds,
      summary: readiness.summary,
    });

    return ctx.perSceneResults.get(scene.sceneNumber)!;
  }

  /**
   * Re-runs asset resolution for a SINGLE failed/rejected requirement without touching sibling
   * scenes or losing `rejectedStockIds` / `visionAuditCache` from prior attempts.
   */
  public static async retrySingleAssetRequirement(
    plan: CreativeProductionPlan,
    sceneId: string,
    requirementId: string,
    ctx: AssetResolutionContext,
    options: ResolveCreativeAssetsOptions = {}
  ): Promise<SingleSceneAssetResolutionResult> {
    const scene = (plan.scenes || []).find((s) => s.sceneId === sceneId);
    if (!scene) {
      throw new Error(`Scene "${sceneId}" not found in plan "${plan.planId}".`);
    }

    // Clear only the targeted slot binding so retry can replace it cleanly while keeping rejectedStockIds intact
    const scopedKey = `${sceneId}::${requirementId}`;
    if (ctx.resolvedAssets[scopedKey]) {
      delete ctx.resolvedAssets[scopedKey];
    }
    if (requirementId === `atmospheric_broll_${sceneId}` || requirementId === `art_plate_${sceneId}`) {
      delete ctx.resolvedSceneBackdrops[sceneId];
    }
    if (requirementId === 'voiceover' || requirementId === `voiceover_${sceneId}`) {
      delete ctx.resolvedVoiceovers[sceneId];
    }
    if (ctx.resolvedSfx[requirementId]) {
      delete ctx.resolvedSfx[requirementId];
    }

    return this.resolveSingleSceneAssets(plan, scene, ctx, options, requirementId);
  }

  /**
   * Executes real Pixabay media search+ranking, SFXMint effect matching, optional ElevenLabs narration,
   * persists assets to Wasabi S3 cleanly, and returns the compiled CORS-safe Remotion production project.
   */
  public static async resolveAndCompilePlan(
    plan: CreativeProductionPlan,
    options: ResolveCreativeAssetsOptions = {}
  ): Promise<{
    compiledProject: CompiledCreativeProject;
    resolutionReport: CreativeAssetResolutionReport;
    assetState: {
      resolvedAssets: Record<string, ResolvedExternalAsset>;
      resolvedSceneBackdrops: Record<string, ResolvedExternalAsset>;
      resolvedSceneMotionVideos?: Record<string, ResolvedExternalAsset>;
      resolvedVoiceovers: Record<string, ResolvedVoiceoverTrack>;
      resolvedSfx: Record<string, ResolvedSfxTrack>;
      resolvedMusic?: ResolvedMusicTrack;
      sceneVisualAudits: Record<
        string,
        { passed: boolean; hasBakedInText?: boolean; reason?: string; score?: number }
      >;
    };
  }> {
    const assertNotAborted = () => {
      if (options.signal?.aborted) {
        throw new Error('JOB_CANCELLED');
      }
    };
    assertNotAborted();

    const ctx = this.createAssetResolutionContext(plan, options);
    const {
      effectiveRequestedDurationSec,
      hasPixabay,
      hasDeepInfra,
      hasElevenLabs,
      hasWasabi,
      providersOverride,
      deepInfraImage,
      deepInfraVision,
      resolvedAssets,
      resolvedSceneBackdrops,
      resolvedSceneMotionVideos,
      resolvedVoiceovers,
      resolvedSfx,
      alreadyDoneScenes,
      usedStockIds,
      usedSfxIds,
      visualDecisions,
      sfxResolutions,
      voiceoverResolutions,
      sceneVisualAudits,
      warnings,
      perSceneResults,
    } = ctx;

    const targetSceneSet =
      options.sceneNumbers && options.sceneNumbers.length > 0
        ? new Set(options.sceneNumbers)
        : null;
    const targetScenes = (plan.scenes || []).filter((s) =>
      targetSceneSet ? targetSceneSet.has(s.sceneNumber) : true
    );

    // Pre-resolve background music track early (user upload -> deterministic ambient score synthesis)
    if (!ctx.resolvedMusic && options.includeBackgroundMusic !== false) {
      if (options.userMusicUrl) {
        ctx.musicSource = 'user_upload';
        ctx.musicCacheHit = true;
        ctx.resolvedMusic = {
          url: options.userMusicUrl,
          proxyUrl: toAssetProxyUrl(options.userMusicUrl),
          title: options.userMusicTitle || 'User Background Music',
          durationSec: options.userMusicDurationSec || effectiveRequestedDurationSec,
          volume: 0.68,
          provider: 'user_upload',
        };
      } else {
        try {
          const synthMusic = await synthesizeOrReuseAmbientMusicScore({
            durationSec: effectiveRequestedDurationSec,
            moodPrompt:
              plan.audioDirection?.musicDirection?.musicPromptForSourcing ||
              plan.audioDirection?.musicDirection?.genreAndStyle ||
              plan.creativeDirection.overallCreativeConcept,
            tempoBpmRange: plan.audioDirection?.musicDirection?.tempoBpmRange,
            hasWasabi,
          });
          ctx.musicSource = 'synthesized_ambient_score';
          ctx.musicCacheHit = Boolean(synthMusic.reused);
          ctx.resolvedMusic = {
            url: synthMusic.url,
            proxyUrl: toAssetProxyUrl(synthMusic.url),
            title: synthMusic.title,
            durationSec: synthMusic.durationSec,
            volume: 0.68,
            provider: synthMusic.provider,
          };
        } catch (musicErr: any) {
          warnings.push(`Ambient score synthesis unavailable: ${musicErr?.message || musicErr}`);
        }
      }
    }

    const resolvedMusic = ctx.resolvedMusic;
    const musicCacheHit = ctx.musicCacheHit;
    const musicSource = ctx.musicSource;

    const pendingScenes = targetScenes.filter((s) => !alreadyDoneScenes.has(s.sceneNumber));
    const effectiveConcurrency = Math.max(
      1,
      Math.min(3, Math.floor(options.concurrency ?? 2), Math.max(1, pendingScenes.length))
    );

    const buildSortedDecisionsSnapshot = () => {
      const mergedVisuals: VisualAssetProvenance[] = [...visualDecisions];
      const mergedSfx: SfxProvenance[] = [...sfxResolutions];
      const mergedVos: VoiceoverProvenance[] = [...voiceoverResolutions];
      const sortedSceneNums = Array.from(perSceneResults.keys()).sort((a, b) => a - b);
      for (const num of sortedSceneNums) {
        const res = perSceneResults.get(num)!;
        mergedVisuals.push(...res.visualDecisions);
        mergedSfx.push(...res.sfxResolutions);
        mergedVos.push(...res.voiceoverResolutions);
      }
      return { mergedVisuals, mergedSfx, mergedVos };
    };

    // Execute scenes with bounded concurrency (default 2, max 3) using modular resolveSingleSceneAssets
    if (pendingScenes.length > 0) {
      let cursor = 0;
      const runWorker = async () => {
        while (cursor < pendingScenes.length) {
          assertNotAborted();
          const idx = cursor++;
          if (idx >= pendingScenes.length) break;
          const scene = pendingScenes[idx];
          await this.resolveSingleSceneAssets(plan, scene, ctx, options);
          alreadyDoneScenes.add(scene.sceneNumber);

          // Emit at most 1 batched progress checkpoint per completed scene (in deterministic ascending order)
          const completedScenesCount = Array.from(alreadyDoneScenes).filter((n) =>
            targetScenes.some((ts) => ts.sceneNumber === n)
          ).length;
          const snap = buildSortedDecisionsSnapshot();
          await options.onProgress?.({
            phase: 'visuals',
            completedCount: completedScenesCount,
            totalCount: targetScenes.length,
            progressPercent: Math.round((completedScenesCount / Math.max(1, targetScenes.length)) * 100),
            sceneNumber: scene.sceneNumber,
            detailAr: `اكتمل تجهيز وسائط المشهد ${scene.sceneNumber} من ${targetScenes.length}`,
            detailEn: `Completed assets for scene ${scene.sceneNumber} of ${targetScenes.length}`,
            checkpoint: {
              resolvedAssets: { ...resolvedAssets },
              resolvedSceneBackdrops: { ...resolvedSceneBackdrops },
              resolvedSceneMotionVideos: { ...resolvedSceneMotionVideos },
              resolvedVoiceovers: { ...resolvedVoiceovers },
              resolvedSfx: { ...resolvedSfx },
              resolvedMusic: ctx.resolvedMusic,
              processedSceneNumbers: Array.from(alreadyDoneScenes).sort((a, b) => a - b),
              visualDecisions: snap.mergedVisuals,
              sfxResolutions: snap.mergedSfx,
              voiceoverResolutions: snap.mergedVos,
              usedStockIds: [...usedStockIds],
              usedSfxIds: [...usedSfxIds],
              sceneVisualAudits: { ...sceneVisualAudits },
            },
          });
        }
      };
      await Promise.all(Array.from({ length: effectiveConcurrency }, () => runWorker()));
    }

    // Merge all per-scene outputs in deterministic ascending sceneNumber order
    const finalSortedSceneNumbers = Array.from(perSceneResults.keys()).sort((a, b) => a - b);
    for (const num of finalSortedSceneNumbers) {
      const res = perSceneResults.get(num)!;
      visualDecisions.push(...res.visualDecisions);
      sfxResolutions.push(...res.sfxResolutions);
      voiceoverResolutions.push(...res.voiceoverResolutions);
      for (const w of res.warnings) {
        if (!warnings.includes(w)) warnings.push(w);
      }
    }

    assertNotAborted();
    await options.onProgress?.({
      phase: 'compiling_motion',
      completedCount: targetScenes.length,
      totalCount: targetScenes.length,
      progressPercent: 100,
      detailAr: 'تنفيذ الأنيميشن وحركة الكاميرا ومزامنة الصوت...',
      detailEn: 'Executing motion choreography, camera curves, and audio sync...',
    });

    // -------------------------------------------------------------------------
    // D. Recompile Plan with Bound Real Media, Editorial Layouts & Synchronized Audio
    // -------------------------------------------------------------------------
    const compileOpts: CompileSceneOptions = {
      resolvedAssets,
      resolvedSceneBackdrops,
      resolvedSceneMotionVideos,
      resolvedVoiceovers,
      resolvedSfx,
      resolvedMusic,
      requestedDurationSec: effectiveRequestedDurationSec,
      strictDurationBudget: true,
      maxDurationDeviationSec: 0.5,
      adjustDurationToVoiceover: options.adjustDurationToVoiceover !== false,
    };

    const compiledBase = SceneCompiler.compileProductionPlan(plan, compileOpts);
    let audioAudit = auditCompiledAudioComposition({
      compiledProject: compiledBase,
      plan,
      requestedDurationSec: effectiveRequestedDurationSec,
      maxDurationDeviationSec: 1.0,
      requireAllPlannedVoiceovers: options.generateVoiceover !== false && hasElevenLabs,
    });
    for (const w of audioAudit.warnings) {
      if (!warnings.includes(w)) warnings.push(w);
    }
    const compiledInitial: CompiledCreativeProject = {
      ...compiledBase,
      audioAudit: {
        passed: audioAudit.passed,
        expectedVoiceovers: audioAudit.expectedVoiceovers,
        boundVoiceovers: audioAudit.boundVoiceovers,
        boundSfx: audioAudit.boundSfx,
        hasBackgroundMusic: audioAudit.hasBackgroundMusic,
        voiceoverCoveragePercent: audioAudit.voiceoverCoveragePercent,
        durationDeviationSec: audioAudit.durationDeviationSec,
        fatalErrors: audioAudit.fatalErrors,
        warnings: audioAudit.warnings,
      },
    };

    const userLogoAsset = resolveUserLogoAssetFromPool(resolvedAssets);
    let preRenderReview = PreRenderSceneReviewer.review({
      compiledProject: compiledInitial,
      plan,
      requestedDurationSec: effectiveRequestedDurationSec,
      expectedBrandLogoUrl: userLogoAsset?.url,
      requireBrandLogoInClosingScene: Boolean(userLogoAsset?.url),
      sceneVisualAudits,
    });

    let workingPlan = plan;
    let compiledProject = compiledInitial;
    const repairedSceneIdsSet = new Set<string>();
    let repairImageGenCount = 0;
    let repairImageRegenCount = 0;
    let repairImageCostUsd = 0;
    let repairVisionCalls = 0;
    let repairVisionPromptTok = 0;
    let repairVisionCompletionTok = 0;
    let repairVisionTotalTok = 0;

    if (!preRenderReview.passed) {
      const fixed = TargetedSceneCorrector.applyDeterministicPreRenderRepairs({
        plan: workingPlan,
        compiledProject: compiledInitial,
        preRenderReport: preRenderReview,
        requestedDurationSec: effectiveRequestedDurationSec,
        sceneVisualAudits,
        resolvedAssets,
        resolvedSceneBackdrops,
        resolvedSceneMotionVideos,
        resolvedVoiceovers,
        resolvedSfx,
        resolvedMusic,
      });
      workingPlan = fixed.plan;
      compiledProject = fixed.compiledProject;
      preRenderReview = fixed.preRenderReport;
      fixed.repairedSceneIds.forEach((id) => repairedSceneIdsSet.add(id));
      for (const note of fixed.notes) {
        if (!warnings.includes(note)) warnings.push(note);
      }
      if (compiledProject.audioAudit) {
        audioAudit = {
          ...audioAudit,
          ...compiledProject.audioAudit,
          loudnessTarget: audioAudit.loudnessTarget,
          totalDurationSec: compiledProject.totalDurationSec,
          requestedDurationSec: effectiveRequestedDurationSec,
        };
      }
    }

    // Targeted single-scene visual regeneration for any remaining scene visual defects
    // Skip live TargetedSceneCorrector image provider instantiation when test providers are injected
    const visualFailingIds = preRenderReview.failingSceneIds.filter((id) => {
      const act = preRenderReview.recommendedRepairsByScene[id];
      return act === 'regenerate_scene_visual' || act === 'revise_scene_plan';
    });
    if (!preRenderReview.passed && visualFailingIds.length > 0 && deepInfraImage && !providersOverride) {
      const repairHints: Record<string, string> = {};
      for (const issue of preRenderReview.blockingIssues) {
        if (visualFailingIds.includes(issue.sceneId)) {
          repairHints[issue.sceneId] =
            'Use clean physical domain-authentic photography only with ZERO text, ZERO placeholder blur, and clean open negative space.';
        }
      }
      const targeted = await TargetedSceneCorrector.applyTargetedRepairs({
        plan: workingPlan,
        compiledProject,
        failingSceneIds: visualFailingIds,
        recommendedRepairsByScene: preRenderReview.recommendedRepairsByScene,
        repairNotesByScene: repairHints,
        requestedDurationSec: effectiveRequestedDurationSec,
        sceneVisualAudits,
        visionProvider: deepInfraVision as DeepInfraVisionProvider | null,
        resolvedAssets,
        resolvedSceneBackdrops,
        resolvedSceneMotionVideos,
        resolvedVoiceovers,
        resolvedSfx,
        resolvedMusic,
      });
      workingPlan = targeted.plan;
      compiledProject = targeted.compiledProject;
      preRenderReview = targeted.preRenderReport;
      Object.assign(resolvedAssets, targeted.workingAssets);
      Object.assign(resolvedSceneBackdrops, targeted.workingBackdrops);
      Object.assign(sceneVisualAudits, targeted.workingVisualAudits);
      targeted.repairedSceneIds.forEach((id) => repairedSceneIdsSet.add(id));
      repairImageGenCount += targeted.repairCostDelta.generatedImages;
      repairImageRegenCount += targeted.repairCostDelta.regeneratedImages;
      repairImageCostUsd += targeted.repairCostDelta.imageCostUsd;
      repairVisionCalls += targeted.repairCostDelta.visionCalls;
      repairVisionPromptTok += targeted.repairCostDelta.visionPromptTokens;
      repairVisionCompletionTok += targeted.repairCostDelta.visionCompletionTokens;
      repairVisionTotalTok += targeted.repairCostDelta.visionTotalTokens;
      for (const note of targeted.notes) {
        if (!warnings.includes(note)) warnings.push(note);
      }
    }

    for (const issue of preRenderReview.blockingIssues) {
      if (!warnings.includes(issue.message)) warnings.push(`[PreRender:${issue.code}] ${issue.message}`);
    }

    const unresolvedCriticalDefects = preRenderReview.blockingIssues.map((iss) => ({
      sceneId: iss.sceneId,
      sceneNumber: iss.sceneNumber,
      code: iss.code,
      message: iss.message,
      recommendedAction: iss.recommendedAction,
    }));
    const qualityGate: CompiledQualityGateStatus = {
      passed: preRenderReview.passed,
      readyForDelivery:
        preRenderReview.passed &&
        preRenderReview.audioReport.passed &&
        unresolvedCriticalDefects.length === 0,
      score: preRenderReview.score,
      failingSceneIds: preRenderReview.failingSceneIds,
      unresolvedCriticalDefects,
      recommendedRepairsByScene: preRenderReview.recommendedRepairsByScene,
      repairedSceneIds: Array.from(repairedSceneIdsSet),
    };

    compiledProject = {
      ...compiledProject,
      requestedDurationSec: effectiveRequestedDurationSec,
      qualityGate,
    };

    // Build accurate per-job cost accounting for asset resolution & vision gating
    const costAcc = createEmptyJobCostAccounting();
    const freshImages = visualDecisions.filter(
      (v) => v.decision === 'generated_image_to_s3' && !v.reusedFromS3
    );
    const cachedImages = visualDecisions.filter(
      (v) => v.decision === 'generated_image_to_s3' && Boolean(v.reusedFromS3)
    );
    costAcc.imageGeneration.generatedCount = freshImages.length + repairImageGenCount;
    costAcc.imageGeneration.cacheHits = cachedImages.length;
    costAcc.imageGeneration.regeneratedCount = repairImageRegenCount;
    costAcc.imageGeneration.costUsd =
      freshImages.reduce((sum, v) => sum + (v.generationCostUsd || DEFAULT_FLUX_16_9_ESTIMATED_COST_USD), 0) +
      repairImageCostUsd;
    costAcc.imageGeneration.estimatedSavedUsd =
      cachedImages.length * DEFAULT_FLUX_16_9_ESTIMATED_COST_USD;

    const visionStats = deepInfraVision?.getUsageStats?.() || {
      calls: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
    };
    const totalVisionPrompt = visionStats.promptTokens + repairVisionPromptTok;
    const totalVisionComp = visionStats.completionTokens + repairVisionCompletionTok;
    costAcc.vision = {
      calls: visionStats.calls + repairVisionCalls,
      promptTokens: totalVisionPrompt,
      completionTokens: totalVisionComp,
      totalTokens: visionStats.totalTokens + repairVisionTotalTok,
      costUsd: calculateVisionCostUsd(totalVisionPrompt, totalVisionComp),
    };

    const resolvedVos = voiceoverResolutions.filter((v) => v.status === 'resolved');
    const freshVos = resolvedVos.filter((v) => !v.reusedFromS3);
    const cachedVos = resolvedVos.filter((v) => Boolean(v.reusedFromS3));
    const freshVoChars = freshVos.reduce((s, v) => s + (v.spokenScript || '').trim().length, 0);
    const cachedVoChars = cachedVos.reduce((s, v) => s + (v.spokenScript || '').trim().length, 0);
    costAcc.voiceover = {
      generatedCount: freshVos.length,
      cacheHits: cachedVos.length,
      totalCharacters: freshVoChars + cachedVoChars,
      costUsd: calculateVoiceoverCostUsd(freshVoChars),
      estimatedSavedUsd: calculateVoiceoverCostUsd(cachedVoChars),
    };

    const resolvedSfxList = sfxResolutions.filter((s) => s.status === 'resolved');
    costAcc.sfx = {
      resolvedCount: resolvedSfxList.length,
      fetchedFreshCount: resolvedSfxList.filter((s) => s.provider === 'sfxmint' && !s.reusedFromS3).length,
      synthesizedFreshCount: resolvedSfxList.filter((s) => s.provider === 'synthesized_sfx' && !s.reusedFromS3).length,
      cacheHits: resolvedSfxList.filter((s) => Boolean(s.reusedFromS3)).length,
      costUsd: 0,
    };

    costAcc.music = {
      resolved: Boolean(resolvedMusic?.url),
      source: musicSource,
      cacheHit: musicCacheHit,
      costUsd: 0,
    };

    const boundStock = visualDecisions.filter((v) => v.decision === 'pixabay_stock_to_s3');
    costAcc.stockMedia = {
      boundCount: boundStock.length,
      cacheHits: boundStock.filter((v) => Boolean(v.reusedFromS3)).length,
      costUsd: 0,
    };

    const finalizedCostAccounting = finalizeJobCostAccounting(costAcc);

    await options.onProgress?.({
      phase: 'assembled',
      completedCount: targetScenes.length,
      totalCount: targetScenes.length,
      progressPercent: 100,
      detailAr: qualityGate.readyForDelivery
        ? `تم تجميع ${compiledProject.scenes.length} مشاهد وبناء المعاينة`
        : `توقّف التسليم لوجود ${unresolvedCriticalDefects.length} ملاحظة بصرية حرجة تحتاج إصلاحاً`,
      detailEn: qualityGate.readyForDelivery
        ? `Assembled ${compiledProject.scenes.length} scenes and preview timeline`
        : `Blocked delivery due to ${unresolvedCriticalDefects.length} unresolved critical defect(s)`,
    });

    const resolutionReport: CreativeAssetResolutionReport = {
      planId: workingPlan.planId,
      processedSceneNumbers: targetScenes.map((s) => s.sceneNumber),
      providerAvailability: {
        pixabayConfigured: hasPixabay,
        deepInfraImageConfigured: hasDeepInfra,
        deepInfraVisionConfigured: hasDeepInfra,
        elevenLabsConfigured: hasElevenLabs,
        sfxMintAvailable: true,
        wasabiConfigured: hasWasabi,
      },
      visualDecisions,
      sfxResolutions,
      voiceoverResolutions,
      summary: {
        realVisualsBound: visualDecisions.filter(
          (v) => v.decision === 'pixabay_stock_to_s3' || v.decision === 'generated_image_to_s3'
        ).length,
        generatedImagesBound: visualDecisions.filter((v) => v.decision === 'generated_image_to_s3').length,
        svgOverlaysPreserved: visualDecisions.filter((v) => v.decision === 'svg_technical_overlay').length,
        sfxBound: sfxResolutions.filter((s) => s.status === 'resolved').length,
        backgroundMusicBound: Boolean(resolvedMusic?.url),
        voiceoversGenerated: voiceoverResolutions.filter((v) => v.status === 'resolved').length,
        audioAuditPassed: audioAudit.passed,
        preRenderPassed: preRenderReview.passed,
        preRenderScore: preRenderReview.score,
        warnings,
      },
      qualityGate,
      costAccounting: finalizedCostAccounting,
      sceneReadinessBySceneId: { ...ctx.sceneReadinessBySceneId },
    };

    return {
      compiledProject,
      resolutionReport,
      assetState: {
        resolvedAssets,
        resolvedSceneBackdrops,
        resolvedSceneMotionVideos,
        resolvedVoiceovers,
        resolvedSfx,
        resolvedMusic,
        sceneVisualAudits,
      },
    };
  }

  /**
   * Public targeted helper for regenerating a single scene's bespoke FLUX.2 art-directed visual plate
   * (used by TargetedSceneCorrector after Pre-Render or Post-Render inspection).
   */
  public static async regenerateArtDirectedVisualForScene(params: {
    plan: CreativeProductionPlan;
    scene: CreativeScenePlan;
    repairHint?: string;
    variationNonce?: string;
    forceFresh?: boolean;
    visionProvider?: DeepInfraVisionProvider | null;
    hasWasabi?: boolean;
  }): Promise<{
    url: string;
    proxyUrl: string;
    reused: boolean;
    width: number;
    height: number;
    costUsd: number;
    regeneratedCount: number;
    hash: string;
    visionAudit: {
      audited: boolean;
      passed: boolean;
      hasBakedInText: boolean;
      reason: string;
      attempts: number;
    };
  }> {
    const hasWasabi =
      params.hasWasabi ??
      Boolean(
        process.env.AWS_ACCESS_KEY_ID &&
          process.env.AWS_SECRET_ACCESS_KEY &&
          (process.env.AWS_S3_BUCKET_NAME || process.env.S3_BUCKET_NAME)
      );
    const aspectRatio: '9:16' | '16:9' | '1:1' =
      params.plan.aspectRatio === '9:16' || params.plan.aspectRatio === '1:1'
        ? params.plan.aspectRatio
        : '16:9';
    const imageProvider = new DeepInfraImageProvider();
    const hasDeepInfra = Boolean(process.env.DEEPINFRA_API_KEY && process.env.DEEPINFRA_API_KEY.length > 5);
    const visionProvider =
      params.visionProvider !== undefined
        ? params.visionProvider
        : hasDeepInfra
          ? new DeepInfraVisionProvider()
          : null;

    const backdropReq = (params.scene.requiredAssets || []).find(
      (r) =>
        r.assetKind !== 'brand_logo' &&
        (r.role === 'background' || !r.matchedUserAssetId)
    );
    const cleanScenePrompt = buildArtDirectedImagePrompt(params.scene, params.plan, backdropReq);
    const cleanRepair = (params.repairHint || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    const promptWithRepair = cleanRepair
      ? `${cleanRepair}, ${cleanScenePrompt}`
      : cleanScenePrompt;
    const plateAuditPurpose = buildPlateAuditPurpose(params.scene, params.plan, backdropReq);
    const fallbackCleanPrompt = cleanScenePrompt;

    const plate = await this.generateOrReuseArtDirectedPlate({
      imageProvider,
      visionProvider,
      prompt: promptWithRepair,
      fallbackCleanPrompt,
      aspectRatio,
      sceneId: params.scene.sceneId,
      scenePurpose: plateAuditPurpose,
      brandContext: `${params.plan.title} ${params.plan.logline || ''}`.trim(),
      variationNonce: params.variationNonce || `regen_${Date.now().toString(36)}`,
      forceFresh: params.forceFresh !== false,
      hasWasabi,
    });

    return {
      ...plate,
      proxyUrl: toAssetProxyUrl(plate.url),
    };
  }

  private static async generateOrReuseArtDirectedPlate(params: {
    imageProvider: Pick<DeepInfraImageProvider, 'generateImage' | 'resolveDimensions'>;
    visionProvider?: Partial<
      Pick<DeepInfraVisionProvider, 'auditCandidateVisualRubric' | 'auditCandidateImageRelevance'>
    > | null;
    prompt: string;
    fallbackCleanPrompt?: string;
    aspectRatio: '16:9' | '9:16' | '1:1';
    sceneId: string;
    scenePurpose?: string;
    brandContext?: string;
    variationNonce?: string;
    forceFresh?: boolean;
    hasWasabi: boolean;
  }): Promise<{
    url: string;
    reused: boolean;
    width: number;
    height: number;
    costUsd: number;
    regeneratedCount: number;
    hash: string;
    visionAudit: {
      audited: boolean;
      passed: boolean;
      hasBakedInText: boolean;
      reason: string;
      attempts: number;
    };
  }> {
    const computeHashAndKey = (promptStr: string, nonce?: string) => {
      const h = crypto
        .createHash('sha1')
        .update(`flux2_plate_v2|${params.aspectRatio}|${promptStr}${nonce ? `|nonce:${nonce}` : ''}`)
        .digest('hex')
        .slice(0, 16);
      return {
        hash: h,
        key: `studio-cache/generated-plates/plate-${h}.png`,
      };
    };

    const runPlateVisionAudit = async (imageUrl: string) => {
      if (params.visionProvider?.auditCandidateImageRelevance) {
        return params.visionProvider.auditCandidateImageRelevance({
          imageUrl,
          scenePurpose: params.scenePurpose || 'Clean commercial background photography without embedded text',
          brandContext: params.brandContext,
          forbiddenTerms: ['hallucinated text', 'blurred text', 'lorem ipsum', 'terminal text', 'watermark', 'ui panel'],
        });
      }
      if (params.visionProvider?.auditCandidateVisualRubric) {
        const rubric = await params.visionProvider.auditCandidateVisualRubric({
          imageUrl,
          coreSubjectAction: params.scenePurpose || 'Clean commercial background photography',
          brandContext: params.brandContext,
          forbiddenTerms: ['hallucinated text', 'blurred text', 'lorem ipsum', 'terminal text', 'watermark', 'ui panel'],
        });
        return {
          relevant: rubric.approved,
          confidence: rubric.confidence,
          hasBakedInText: rubric.hasBakedInText,
          detectedText: rubric.detectedText,
          reason: rubric.reason,
        };
      }
      return null;
    };

    const bucket = process.env.AWS_S3_BUCKET_NAME || process.env.S3_BUCKET_NAME || '';
    const initialTarget = computeHashAndKey(params.prompt, params.variationNonce);

    if (!params.forceFresh && params.hasWasabi && bucket) {
      try {
        const head = await headS3Object(initialTarget.key, bucket);
        if (head.exists && (head.contentLength ?? 0) > 2048) {
          const cachedUrl = `https://s3.eu-south-1.wasabisys.com/${bucket}/${initialTarget.key}`;
          const cachedVisionVerified = head.metadata?.['vision-passed'] === 'true';
          let cacheClean = true;
          let cacheReason = cachedVisionVerified
            ? 'Reused verified clean cached visual plate (S3 metadata cache hit)'
            : 'Verified clean cached visual plate';
          let cacheTextPolluted = false;
          let cacheAttempts = 0;
          if (params.visionProvider && !cachedVisionVerified) {
            try {
              cacheAttempts = 1;
              const audit = await runPlateVisionAudit(cachedUrl);
              if (audit) {
                cacheClean = Boolean(audit.relevant && !audit.hasBakedInText);
                cacheTextPolluted = Boolean(audit.hasBakedInText);
                cacheReason = audit.reason || cacheReason;
              }
            } catch {
              cacheClean = false;
            }
          }
          if (cacheClean) {
            const dims = params.imageProvider.resolveDimensions(params.aspectRatio);
            return {
              url: cachedUrl,
              reused: true,
              width: dims.width,
              height: dims.height,
              costUsd: 0,
              regeneratedCount: 0,
              hash: initialTarget.hash,
              visionAudit: {
                audited: Boolean(params.visionProvider) || cachedVisionVerified,
                passed: true,
                hasBakedInText: cacheTextPolluted,
                reason: cacheReason,
                attempts: cacheAttempts,
              },
            };
          }
        }
      } catch {}
    }

    let totalCostUsd = 0;
    let regeneratedCount = 0;
    let auditAttempts = 0;
    let chosenPrompt = params.prompt;
    let chosenTarget = initialTarget;
    let finalRes = await params.imageProvider.generateImage({
      prompt: chosenPrompt,
      aspectRatio: params.aspectRatio,
    });
    totalCostUsd += finalRes.costUsd;

    const hasVisionMethod = Boolean(
      params.visionProvider?.auditCandidateImageRelevance ||
        params.visionProvider?.auditCandidateVisualRubric
    );
    let visionPassed = true;
    let visionHasBakedInText = false;
    let visionReason = 'Generated bespoke art-directed plate';

    if (hasVisionMethod) {
      const inspectBuffer = async (imgRes: typeof finalRes) => {
        auditAttempts += 1;
        const dataUri = `data:${imgRes.mimeType};base64,${imgRes.imageBuffer.toString('base64')}`;
        const audit = await runPlateVisionAudit(dataUri);
        return (
          audit || {
            relevant: false,
            confidence: 0,
            hasBakedInText: false,
            detectedText: [],
            reason: 'Vision audit unavailable',
          }
        );
      };

      try {
        const audit1 = await inspectBuffer(finalRes);
        visionPassed = Boolean(
          audit1.relevant &&
            !audit1.hasBakedInText &&
            !(audit1 as any).isEmptyVoid &&
            !(audit1 as any).looksLikeFakeUi
        );
        visionHasBakedInText = Boolean(audit1.hasBakedInText);
        visionReason =
          (audit1 as any).isEmptyVoid
            ? 'Rejected empty dark void plate lacking concrete subject/environment.'
            : (audit1 as any).looksLikeFakeUi
              ? 'Rejected hallucinated fake UI widget plate.'
              : audit1.reason || visionReason;

        // Retry once with clean brief-grounded prompt if text/void/irrelevance was detected
        if (!visionPassed) {
          regeneratedCount += 1;
          const retryNonce = `${params.variationNonce || 'clean'}_r2_${Date.now().toString(36)}`;
          const baseAbstract = params.fallbackCleanPrompt || params.prompt;
          chosenPrompt = `${baseAbstract}, rich tangible environment and depth, ZERO empty black voids, zero signage, ZERO text, ZERO letters, ZERO numbers, ZERO code, ZERO placeholder blocks`;
          chosenTarget = computeHashAndKey(chosenPrompt, retryNonce);

          const res2 = await params.imageProvider.generateImage({
            prompt: chosenPrompt,
            aspectRatio: params.aspectRatio,
          });
          totalCostUsd += res2.costUsd;
          finalRes = res2;

          const audit2 = await inspectBuffer(res2);
          visionPassed = Boolean(
            audit2.relevant &&
              !audit2.hasBakedInText &&
              !(audit2 as any).isEmptyVoid &&
              !(audit2 as any).looksLikeFakeUi
          );
          visionHasBakedInText = Boolean(audit2.hasBakedInText);
          visionReason =
            (audit2 as any).isEmptyVoid
              ? 'Rejected empty dark void plate lacking concrete subject/environment.'
              : (audit2 as any).looksLikeFakeUi
                ? 'Rejected hallucinated fake UI widget plate.'
                : audit2.reason || visionReason;
        }
      } catch (auditErr: any) {
        // Fail-closed: Vision error must never silently mark an unaudited plate as passed
        visionPassed = false;
        visionReason = `Vision plate check failed due to error: ${auditErr?.message || auditErr}`;
      }
    }

    if (params.hasWasabi && bucket && visionPassed) {
      const uploaded = await uploadDeterministicToS3({
        key: chosenTarget.key,
        buffer: finalRes.imageBuffer,
        contentType: finalRes.mimeType,
        metadata: {
          provider: 'deepinfra',
          model: finalRes.model,
          'scene-id': params.sceneId,
          'vision-passed': String(visionPassed),
        },
      });
      return {
        url: uploaded.url,
        reused: uploaded.reused,
        width: finalRes.width,
        height: finalRes.height,
        costUsd: totalCostUsd,
        regeneratedCount,
        hash: chosenTarget.hash,
        visionAudit: {
          audited: hasVisionMethod,
          passed: visionPassed,
          hasBakedInText: visionHasBakedInText,
          reason: visionReason,
          attempts: auditAttempts,
        },
      };
    }

    return {
      url: `data:${finalRes.mimeType};base64,${finalRes.imageBuffer.toString('base64')}`,
      reused: false,
      width: finalRes.width,
      height: finalRes.height,
      costUsd: totalCostUsd,
      regeneratedCount,
      hash: chosenTarget.hash,
      visionAudit: {
        audited: hasVisionMethod,
        passed: visionPassed,
        hasBakedInText: visionHasBakedInText,
        reason: visionReason,
        attempts: auditAttempts,
      },
    };
  }

  private static async searchAndRankPixabay(params: {
    stockProvider: Pick<IStockMediaProvider, 'name' | 'searchVideos' | 'searchImages'>;
    visionProvider?: Partial<
      Pick<DeepInfraVisionProvider, 'auditCandidateVisualRubric' | 'auditCandidateImageRelevance'>
    > | null;
    spec: AssetSearchSpec;
    queries: string[];
    mediaType: 'video' | 'image';
    orientation: 'horizontal' | 'vertical' | 'all';
    targetAspect: '9:16' | '16:9' | '1:1';
    targetDuration: number;
    intentText: string;
    brandContext?: string;
    usedStockIds: string[];
    usedStockIdSet: Set<string>;
    rejectedStockIds: Set<string>;
    visionAuditCache: Map<
      string,
      {
        status: 'approved' | 'rejected' | 'error';
        rubric?: VisionCandidateRubricResult;
        errorMessage?: string;
      }
    >;
    visionAuditInFlight: Map<
      string,
      Promise<{
        status: 'approved' | 'rejected' | 'error';
        rubric?: VisionCandidateRubricResult;
        errorMessage?: string;
      }>
    >;
    minScore?: number;
    signal?: AbortSignal;
  }): Promise<{
    winner: RankedStockCandidate | null;
    evaluatedCount: number;
    queriesSearched: string[];
    visionStatus: 'approved' | 'rejected' | 'error' | 'skipped';
    hardBlockers: string[];
    scoreBreakdown?: VisualAssetProvenance['scoreBreakdown'];
    diagnosticReason?: string;
  }> {
    const {
      stockProvider,
      visionProvider,
      spec,
      queries,
      orientation,
      targetAspect,
      targetDuration,
      intentText,
      brandContext,
      usedStockIds,
      usedStockIdSet,
      rejectedStockIds,
      visionAuditCache,
      visionAuditInFlight,
      minScore,
      signal,
    } = params;

    const PROMO_NEGATIVE_TERMS = [
      'video marketing',
      'marketing',
      'subscribe',
      'youtube',
      'advertisement',
      'template',
      'mockup',
      'banner',
      'watermark',
      'logo reveal',
      'promo',
      'bokeh',
      'wedding',
      'party',
      'confetti',
      'glitter',
      'fireworks',
      'balloons',
      'celebration',
      'celebratory',
      'wallpaper',
      'beautiful wallpaper',
      'twinkle',
      'sparkle',
      'sparkles',
      'disco',
      'club',
      'laser',
      'lasers',
      'hearts',
      'romantic',
      'night city',
      'city lights',
      'christmas',
      'holiday',
      'neon party',
    ];
    const positiveIntentLower = (spec.coreSubjectAction || intentText || '')
      .toLowerCase()
      .replace(/\b(?:zero|no|without|avoid)\s+[^,.;]+/gi, ' ');
    const activeNegativeTerms = PROMO_NEGATIVE_TERMS.filter(
      (term) => !positiveIntentLower.includes(term)
    );

    const ladder = buildProgressiveQueryLadder(spec, orientation);
    const tier12 = ladder.filter((t) => t.tier <= 2);
    const tier3 = ladder.filter((t) => t.tier === 3);
    const ladderStages = [tier12, tier3].filter((stage) => stage.length > 0);

    const queriesSearched: string[] = [];
    let totalEvaluated = 0;
    const collectedHardBlockers = new Set<string>();
    let observedVisionError = false;
    let observedVisionRejection = false;
    let lastDiagnosticReason = '';

    const hasVisionAuditMethod = Boolean(
      visionProvider?.auditCandidateVisualRubric || visionProvider?.auditCandidateImageRelevance
    );

    const auditCandidateCached = async (
      candidate: RankedStockCandidate
    ): Promise<{
      status: 'approved' | 'rejected' | 'error';
      rubric?: VisionCandidateRubricResult;
      errorMessage?: string;
    }> => {
      const cacheKey = `${candidate.item.id}::${spec.coreSubjectHash}`;
      const cached = visionAuditCache.get(cacheKey);
      if (cached) return cached;

      const inFlight = visionAuditInFlight.get(cacheKey);
      if (inFlight) return inFlight;

      const inspectUrl =
        candidate.item.thumbnailUrl ||
        (candidate.item.mediaType === 'image' ? candidate.item.downloadUrl : '');

      const promise = (async (): Promise<{
        status: 'approved' | 'rejected' | 'error';
        rubric?: VisionCandidateRubricResult;
        errorMessage?: string;
      }> => {
        if (!inspectUrl || !/^https?:\/\/|^data:/i.test(inspectUrl)) {
          return {
            status: 'rejected',
            rubric: evaluateVisionRubricDecision({
              approved: false,
              hardBlockers: ['unrelated_subject'],
              reason: 'Stock candidate has no inspectable thumbnail URL',
            }),
          };
        }
        try {
          let rubric: VisionCandidateRubricResult;
          if (visionProvider?.auditCandidateVisualRubric) {
            const rubricInput: VisionCandidateRubricInput = {
              imageUrl: inspectUrl,
              coreSubjectAction: spec.coreSubjectAction,
              framingAngle: spec.framingAngle.angle,
              synthesizableFx: spec.synthesizableFx,
              optionalAesthetics: spec.optionalAesthetics.join(', '),
              brandContext,
              forbiddenTerms: activeNegativeTerms,
            };
            const rawRubric = await visionProvider.auditCandidateVisualRubric(rubricInput);
            rubric = evaluateVisionRubricDecision(rawRubric);
          } else if (visionProvider?.auditCandidateImageRelevance) {
            const legacy = await visionProvider.auditCandidateImageRelevance({
              imageUrl: inspectUrl,
              scenePurpose: `Core subject/action: ${spec.coreSubjectAction}. Framing: ${spec.framingAngle.angle}. Do NOT reject for missing compositor FX (${spec.synthesizableFx.join(', ') || 'none'}).`,
              brandContext,
              forbiddenTerms: activeNegativeTerms,
            });
            const pass = Boolean(legacy.relevant && !legacy.hasBakedInText);
            rubric = evaluateVisionRubricDecision({
              approved: pass,
              relevant: pass,
              confidence: legacy.confidence ?? (pass ? 0.8 : 0.2),
              scores: {
                subjectRelevance: pass ? 8 : 3,
                actionRelevance: pass ? 7 : 3,
                framingAngleMatch: pass ? 7 : 3,
                compositionFit: pass ? 7 : 4,
                cleanlinessNoTextWatermark: legacy.hasBakedInText ? 2 : 9,
                moodSuitability: 7,
              },
              hasBakedInText: Boolean(legacy.hasBakedInText),
              detectedText: legacy.detectedText || [],
              hardBlockers: legacy.hasBakedInText
                ? ['baked_promo_text']
                : pass
                  ? []
                  : ['unrelated_subject'],
              reason: legacy.reason || (pass ? 'Approved by Vision' : 'Rejected by Vision'),
            });
          } else {
            return { status: 'error', errorMessage: 'No vision audit method configured' };
          }

          const entry = {
            status: rubric.approved ? ('approved' as const) : ('rejected' as const),
            rubric,
          };
          visionAuditCache.set(cacheKey, entry);
          if (!rubric.approved) {
            rejectedStockIds.add(candidate.item.id);
          }
          return entry;
        } catch (err: any) {
          const entry = {
            status: 'error' as const,
            errorMessage: err?.message || String(err),
          };
          // Cache error verdict for this candidate+subject so Pass 4/sibling scenes don't hammer a broken Vision call on the same candidate
          visionAuditCache.set(cacheKey, entry);
          return entry;
        } finally {
          visionAuditInFlight.delete(cacheKey);
        }
      })();

      visionAuditInFlight.set(cacheKey, promise);
      return promise;
    };

    const MIN_STOCK_SCORE = minScore ?? 58;

    for (const stageTiers of ladderStages) {
      const rawItems: RawStockItem[] = [];
      const seenIds = new Set<string>();
      const seenUrls = new Set<string>();

      // Collect balanced candidates across ALL tiers in this stage (do NOT break early at rawItems >= 8!)
      for (const tier of stageTiers) {
        if (signal?.aborted) throw new Error('JOB_CANCELLED');
        queriesSearched.push(tier.query);
        const hits =
          tier.mediaType === 'image'
            ? await stockProvider.searchImages({
                query: tier.query,
                orientation: tier.orientation,
                perPage: tier.perPage,
                signal,
              })
            : await stockProvider.searchVideos({
                query: tier.query,
                orientation: tier.orientation,
                perPage: tier.perPage,
                signal,
              });

        for (const h of hits || []) {
          if (!h?.id) continue;
          if (seenIds.has(h.id)) continue;
          if (h.downloadUrl && seenUrls.has(h.downloadUrl)) continue;
          seenIds.add(h.id);
          if (h.downloadUrl) seenUrls.add(h.downloadUrl);
          rawItems.push(h);
        }
      }

      const filteredItems = rawItems.filter((item) => {
        if (usedStockIdSet.has(item.id)) return false;
        if (rejectedStockIds.has(item.id)) return false;
        const hay = `${item.title || ''} ${(item.tags || []).join(' ')}`.toLowerCase();
        if (activeNegativeTerms.some((neg) => hay.includes(neg))) {
          return false;
        }
        return true;
      });

      const ranked = AssetRankingEngine.rankCandidates(
        filteredItems,
        {
          intent: spec.coreSubjectAction || intentText,
          coreSubject: spec.coreSubjectAction,
          framingHints: spec.framingAngle.hints,
          optionalAesthetics: spec.optionalAesthetics,
          searchQueries: queries.length > 0 ? queries : stageTiers.map((t) => t.query),
          targetDuration,
          targetAspectRatio: targetAspect,
          previouslyUsedAssetIds: Array.from(usedStockIdSet),
          rejectedAssetIds: Array.from(rejectedStockIds),
        },
        targetAspect
      );
      totalEvaluated += ranked.length;

      const eligible = ranked.filter(
        (r) =>
          !usedStockIdSet.has(r.item.id) &&
          !rejectedStockIds.has(r.item.id) &&
          r.score >= MIN_STOCK_SCORE &&
          (r.semanticScore ?? 0) >= 0.25
      );

      if (eligible.length === 0) continue;

      if (!hasVisionAuditMethod) {
        const best = eligible.find((r) => !usedStockIdSet.has(r.item.id));
        if (!best) continue;
        usedStockIdSet.add(best.item.id);
        usedStockIds.push(best.item.id);
        return {
          winner: best,
          evaluatedCount: totalEvaluated,
          queriesSearched,
          visionStatus: 'skipped',
          hardBlockers: [],
          scoreBreakdown: best.scoreBreakdown
            ? {
                coreSubjectMatch: best.scoreBreakdown.coreSubjectMatch,
                framingBonus: best.scoreBreakdown.framingBonus,
                aestheticBonus: best.scoreBreakdown.aestheticBonus,
              }
            : undefined,
        };
      }

      // Audit up to top 4 distinct eligible candidates using the calibrated 6-axis Vision rubric
      let errorFallbackCandidate: RankedStockCandidate | null = null;
      for (const candidate of eligible.slice(0, 4)) {
        if (rejectedStockIds.has(candidate.item.id) || usedStockIdSet.has(candidate.item.id)) continue;
        const outcome = await auditCandidateCached(candidate);

        if (outcome.status === 'approved' && outcome.rubric) {
          // Atomically claim winner across concurrent scenes; if another scene just claimed it, try next candidate
          if (usedStockIdSet.has(candidate.item.id)) continue;
          usedStockIdSet.add(candidate.item.id);
          usedStockIds.push(candidate.item.id);
          return {
            winner: candidate,
            evaluatedCount: totalEvaluated,
            queriesSearched,
            visionStatus: 'approved',
            hardBlockers: [],
            scoreBreakdown: {
              coreSubjectMatch: candidate.scoreBreakdown?.coreSubjectMatch,
              framingBonus: candidate.scoreBreakdown?.framingBonus,
              aestheticBonus: candidate.scoreBreakdown?.aestheticBonus,
              subjectRelevance: outcome.rubric.scores.subjectRelevance,
              actionRelevance: outcome.rubric.scores.actionRelevance,
              framingAngleMatch: outcome.rubric.scores.framingAngleMatch,
              compositionFit: outcome.rubric.scores.compositionFit,
              cleanlinessNoTextWatermark: outcome.rubric.scores.cleanlinessNoTextWatermark,
              moodSuitability: outcome.rubric.scores.moodSuitability,
            },
          };
        }

        if (outcome.status === 'error') {
          observedVisionError = true;
          lastDiagnosticReason = `Vision audit error: ${outcome.errorMessage || 'provider unavailable'}`;
          // Fail-closed: NEVER blindly accept unrelated or wrong-angle stock on Vision error!
          // Only allow deterministic fallback if coreSubject overlap is exceptionally high (>= 0.72), score >= 70, and no angle conflict
          const coreMatch = candidate.scoreBreakdown?.coreSubjectMatch ?? 0;
          const candHay = `${candidate.item.title || ''} ${(candidate.item.tags || []).join(' ')}`.toLowerCase();
          const hasAngleConflict =
            spec.framingAngle.angle === 'screen_facing' &&
            /\b(back\s+view|back\s+of\s+(?:phone|device)|rear\s+(?:camera|view))\b/i.test(candHay);
          if (!errorFallbackCandidate && !hasAngleConflict && coreMatch >= 0.72 && candidate.score >= 70) {
            errorFallbackCandidate = candidate;
          }
          continue;
        }

        // Explicitly rejected by calibrated Vision rubric
        observedVisionRejection = true;
        rejectedStockIds.add(candidate.item.id);
        for (const b of outcome.rubric?.hardBlockers || []) {
          collectedHardBlockers.add(b);
        }
        lastDiagnosticReason = outcome.rubric?.reason || 'Rejected by Vision rubric';
        console.warn(
          `[CreativeAssetIntelligenceService] Vision rejected stock candidate ${candidate.item.id} (${lastDiagnosticReason}; blockers=${(outcome.rubric?.hardBlockers || []).join(',')})`
        );
      }

      if (errorFallbackCandidate && !usedStockIdSet.has(errorFallbackCandidate.item.id)) {
        usedStockIdSet.add(errorFallbackCandidate.item.id);
        usedStockIds.push(errorFallbackCandidate.item.id);
        return {
          winner: errorFallbackCandidate,
          evaluatedCount: totalEvaluated,
          queriesSearched,
          visionStatus: 'error',
          hardBlockers: Array.from(collectedHardBlockers),
          scoreBreakdown: errorFallbackCandidate.scoreBreakdown
            ? {
                coreSubjectMatch: errorFallbackCandidate.scoreBreakdown.coreSubjectMatch,
                framingBonus: errorFallbackCandidate.scoreBreakdown.framingBonus,
                aestheticBonus: errorFallbackCandidate.scoreBreakdown.aestheticBonus,
              }
            : undefined,
          diagnosticReason: `${lastDiagnosticReason}; accepted via high deterministic coreSubjectMatch (>= 0.72)`,
        };
      }
    }

    return {
      winner: null,
      evaluatedCount: totalEvaluated,
      queriesSearched,
      visionStatus: observedVisionError
        ? 'error'
        : observedVisionRejection
          ? 'rejected'
          : 'skipped',
      hardBlockers: Array.from(collectedHardBlockers),
      diagnosticReason:
        lastDiagnosticReason ||
        (observedVisionError
          ? 'Vision provider error; no candidate met deterministic coreSubjectMatch >= 0.72 threshold'
          : 'No stock candidates passed core subject & Vision rubric checks'),
    };
  }

  private static async persistStockCandidateToS3(params: {
    candidate: RawStockItem;
    safeProjectId: string;
    hasWasabi: boolean;
  }): Promise<{ url: string; reused: boolean }> {
    const { candidate, safeProjectId, hasWasabi } = params;
    const isImage = candidate.mediaType === 'image';
    // Prefer responsive preview MP4 if different from large rendition so WebCodecs stays fast
    const sourceUrl =
      !isImage && candidate.previewUrl && candidate.previewUrl.includes('.mp4')
        ? candidate.previewUrl
        : candidate.downloadUrl || candidate.previewUrl;

    if (!hasWasabi) {
      return { url: sourceUrl, reused: false };
    }

    const bucket = (process.env.AWS_S3_BUCKET_NAME || process.env.S3_BUCKET_NAME)!;
    const providerAssetId = String(candidate.providerAssetId || candidate.id).replace(/[^a-zA-Z0-9_-]/g, '');
    const defaultExt = isImage ? 'jpg' : 'mp4';
    const expectedKey = `studio-uploads/${safeProjectId}/creative-brain/pixabay-${candidate.mediaType}-${providerAssetId}.${defaultExt}`;

    const head = await headS3Object(expectedKey, bucket);
    if (head.exists && (head.contentLength ?? 0) > 0) {
      return {
        url: `https://s3.eu-south-1.wasabisys.com/${bucket}/${expectedKey}`,
        reused: true,
      };
    }

    const dl = await boundedDownloadBuffer({
      url: sourceUrl,
      allowlist: ALLOWED_STOCK_HOST_SUFFIXES,
      maxBytes: isImage ? MAX_STOCK_IMAGE_BYTES : MAX_STOCK_VIDEO_BYTES,
      expectedPrefix: isImage ? 'image/' : 'video/',
      fallbackContentType: isImage ? 'image/jpeg' : 'video/mp4',
    });

    const ext = resolveExtensionFromResponse(dl.contentType, sourceUrl, defaultExt);
    const key = `studio-uploads/${safeProjectId}/creative-brain/pixabay-${candidate.mediaType}-${providerAssetId}.${ext}`;
    const uploaded = await uploadDeterministicToS3({
      key,
      buffer: dl.buffer,
      contentType: dl.contentType,
      metadata: {
        provider: 'pixabay',
        'provider-asset-id': providerAssetId,
        'source-page': (candidate.sourcePageUrl || '').slice(0, 512),
      },
    });
    return { url: uploaded.url, reused: uploaded.reused };
  }

  private static s3SfxPoolCache: { ts: number; data: SfxCandidate[] } | null = null;
  private static sfxMintRateLimitedUntil = 0;

  private static async searchSfxWithS3CacheFallback(
    provider: SfxProviderLike,
    queries: string[],
    _hasWasabi: boolean,
    signal?: AbortSignal
  ): Promise<{ candidates: SfxCandidate[]; usedS3Cache: boolean; rateLimitedMsg?: string }> {
    const key = queries.join('|').toLowerCase();
    const cached = CreativeAssetIntelligenceService.sfxSearchCache.get(key);
    if (cached && Date.now() - cached.ts < SFX_CACHE_TTL_MS && cached.data.length > 0) {
      return { candidates: cached.data, usedS3Cache: false };
    }

    // Use concurrency-safe immutable searchWithMeta when available (never races on mutable instance fields)
    if (typeof provider.searchWithMeta === 'function') {
      const meta = await provider.searchWithMeta({
        queries: queries.slice(0, 1),
        format: 'mp3',
        maxDurationMs: 6000,
        limit: 6,
        signal,
      });
      if (meta.candidates.length > 0) {
        CreativeAssetIntelligenceService.sfxSearchCache.set(key, { ts: Date.now(), data: meta.candidates });
        return { candidates: meta.candidates, usedS3Cache: false };
      }
      if (meta.rateLimited) {
        // Fast-path directly to zero-latency procedural CC0 synth instead of enumerating bulk S3 MP3s
        return {
          candidates: [],
          usedS3Cache: false,
          rateLimitedMsg:
            'SFXMint live lookup API reached HTTP 429 limit; fast-pathed to procedural CC0 SFX synthesis.',
        };
      }
      return { candidates: [], usedS3Cache: false };
    }

    // Fallback for lightweight mock providers implementing only ISfxProvider.search()
    const results = await provider.search({
      queries: queries.slice(0, 1),
      format: 'mp3',
      maxDurationMs: 6000,
      limit: 6,
      signal,
    });
    if (results.length > 0) {
      CreativeAssetIntelligenceService.sfxSearchCache.set(key, { ts: Date.now(), data: results });
      return { candidates: results, usedS3Cache: false };
    }
    if (provider.lastRateLimitError) {
      return {
        candidates: [],
        usedS3Cache: false,
        rateLimitedMsg:
          'SFXMint live lookup API reached HTTP 429 limit; fast-pathed to procedural CC0 SFX synthesis.',
      };
    }

    return { candidates: [], usedS3Cache: false };
  }

  private static async loadSfxMintObjectsFromWasabiS3(): Promise<SfxCandidate[]> {
    if (
      CreativeAssetIntelligenceService.s3SfxPoolCache &&
      Date.now() - CreativeAssetIntelligenceService.s3SfxPoolCache.ts < SFX_CACHE_TTL_MS
    ) {
      return CreativeAssetIntelligenceService.s3SfxPoolCache.data;
    }

    const bucket = process.env.AWS_S3_BUCKET_NAME || process.env.S3_BUCKET_NAME;
    if (!bucket) return [];

    const keys: string[] = [];
    let continuationToken: string | undefined;
    let pages = 0;
    do {
      const resp = await s3Client.send(
        new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: 'studio-uploads/',
          ContinuationToken: continuationToken,
          MaxKeys: 500,
        })
      );
      for (const obj of resp.Contents || []) {
        if (obj.Key && /sfxmint-.*\.(mp3|wav|ogg)$/i.test(obj.Key) && (obj.Size || 0) > 1000) {
          keys.push(obj.Key);
        }
      }
      continuationToken = resp.NextContinuationToken;
      pages++;
    } while (continuationToken && pages < 5 && keys.length < 30);

    const candidates: SfxCandidate[] = [];
    for (const key of keys) {
      const fileName = key.split('/').pop() || key;
      const slug = fileName.replace(/^sfxmint-/i, '').replace(/\.(mp3|wav|ogg)$/i, '');
      const words = slug
        .split(/[-_]+/)
        .map((w) => w.toLowerCase())
        .filter((w) => w.length >= 2);
      const title = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
      const url = `https://s3.eu-south-1.wasabisys.com/${bucket}/${key}`;
      let measuredDur = 1.5;
      try {
        const obj = await downloadFromS3(key, bucket);
        const ms = getMP3Duration(obj.buffer);
        if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0) {
          measuredDur = Number((ms / 1000).toFixed(2));
        }
      } catch {}

      candidates.push({
        id: `sfx_${slug}`,
        provider: 'sfxmint',
        providerAssetId: slug,
        title,
        description: `Verified SFXMint CC0 audio asset (${title}) stored in Wasabi S3`,
        tags: words,
        duration: measuredDur,
        format: 'mp3',
        previewUrl: url,
        downloadUrl: url,
        sourcePageUrl: `https://sfxmint.com/sounds/${slug}`,
        license: 'CC0-1.0',
        category: 'sfx',
        matchReasons: ['Previously persisted SFXMint CC0 asset in Wasabi S3'],
      });
    }

    CreativeAssetIntelligenceService.s3SfxPoolCache = { ts: Date.now(), data: candidates };
    return candidates;
  }

  private static async persistSfxCandidateToS3(params: {
    candidate: SfxCandidate;
    safeProjectId: string;
    hasWasabi: boolean;
  }): Promise<{ url: string; reused: boolean; measuredDurationSec?: number }> {
    const { candidate, safeProjectId, hasWasabi } = params;
    const sourceUrl = candidate.downloadUrl || candidate.previewUrl;
    if (!hasWasabi) {
      return { url: sourceUrl, reused: false, measuredDurationSec: candidate.duration };
    }

    const bucket = (process.env.AWS_S3_BUCKET_NAME || process.env.S3_BUCKET_NAME)!;
    const safeSlug = String(candidate.providerAssetId || candidate.id).replace(/[^a-zA-Z0-9_-]/g, '');
    const ext = candidate.format || 'mp3';
    const key = `studio-uploads/${safeProjectId}/creative-brain/sfxmint-${safeSlug}.${ext}`;

    const head = await headS3Object(key, bucket);
    if (head.exists && (head.contentLength ?? 0) > 0) {
      return {
        url: `https://s3.eu-south-1.wasabisys.com/${bucket}/${key}`,
        reused: true,
        measuredDurationSec: candidate.duration,
      };
    }

    const dl = await boundedDownloadBuffer({
      url: sourceUrl,
      allowlist: ALLOWED_SFX_HOST_SUFFIXES,
      maxBytes: MAX_AUDIO_BYTES,
      expectedPrefix: 'audio/',
      fallbackContentType: 'audio/mpeg',
    });

    let measuredDurationSec = candidate.duration;
    try {
      const ms = getMP3Duration(dl.buffer);
      if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0) {
        measuredDurationSec = Number((ms / 1000).toFixed(2));
      }
    } catch {}

    const uploaded = await uploadDeterministicToS3({
      key,
      buffer: dl.buffer,
      contentType: dl.contentType,
      metadata: {
        provider: 'sfxmint',
        license: candidate.license,
        'provider-asset-id': safeSlug,
      },
    });
    return {
      url: uploaded.url,
      reused: uploaded.reused,
      measuredDurationSec,
    };
  }

  private static readonly voiceoverInFlight = new Map<
    string,
    Promise<{ url: string; durationSec: number; reused: boolean; hash: string }>
  >();

  private static async synthesizeOrReuseVoiceover(params: {
    elevenLabs: Pick<ElevenLabsAdapter, 'generateSpeech'>;
    text: string;
    voiceId: string;
    voiceName?: string;
    publicOwnerId?: string;
    narrationControls?: NarrationControlSettings;
    explicitSelection?: boolean;
    sceneId: string;
    safeProjectId: string;
    hasWasabi: boolean;
    signal?: AbortSignal;
  }): Promise<{ url: string; durationSec: number; reused: boolean; hash: string }> {
    const {
      elevenLabs,
      text,
      voiceId,
      voiceName,
      publicOwnerId,
      narrationControls,
      explicitSelection,
      sceneId,
      hasWasabi,
      signal,
    } = params;
    const normalizedText = text.trim().replace(/\s+/g, ' ');
    const modelId = narrationControls?.modelId || DEFAULT_AUDITION_MODEL_ID;
    const controlsFingerprint = buildNarrationCacheFingerprint(narrationControls, modelId);
    const hash = crypto
      .createHash('sha1')
      .update(`${voiceId}|${controlsFingerprint}|${normalizedText}`)
      .digest('hex')
      .slice(0, 16);

    const existingPromise = this.voiceoverInFlight.get(hash);
    if (existingPromise) {
      const res = await existingPromise;
      return { ...res, reused: true };
    }

    const run = (async (): Promise<{ url: string; durationSec: number; reused: boolean; hash: string }> => {
      const key = `studio-cache/voiceovers/vo-${hash}.mp3`;
      if (hasWasabi) {
        const bucket = (process.env.AWS_S3_BUCKET_NAME || process.env.S3_BUCKET_NAME)!;
        const head = await headS3Object(key, bucket);
        if (head.exists && (head.contentLength ?? 0) > 0) {
          let dur = Math.max(1.5, Number(((normalizedText.split(/\s+/).length / 140) * 60).toFixed(2)));
          const metaDur = Number((head as any).metadata?.['duration-sec']);
          if (Number.isFinite(metaDur) && metaDur > 0.2) {
            dur = metaDur;
          } else {
            const s3Obj = await downloadFromS3(key, bucket);
            try {
              const ms = getMP3Duration(s3Obj.buffer);
              if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0) {
                dur = Number((ms / 1000).toFixed(2));
              }
            } catch {}
          }
          const rawCachedUrl = `https://s3.eu-south-1.wasabisys.com/${bucket}/${key}`;
          const mastered = await normalizeVoiceoverToBroadcastLufs({
            sourceUrl: rawCachedUrl,
            hasWasabi,
          });
          return {
            url: mastered.url || rawCachedUrl,
            durationSec: mastered.durationSec ?? dur,
            reused: true,
            hash,
          };
        }
      }

      const audioBuffer = await Promise.race([
        elevenLabs.generateSpeech({
          text: normalizedText,
          voiceId,
          voiceName,
          publicOwnerId,
          modelId,
          stability: narrationControls?.stability,
          similarityBoost: narrationControls?.similarityBoost,
          style: narrationControls?.style,
          speed: narrationControls?.speed,
          useSpeakerBoost: narrationControls?.useSpeakerBoost,
          languageCode: narrationControls?.languageCode,
          allowAutoEnroll: true,
          explicitSelection: Boolean(explicitSelection),
          signal,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`Voice generation timed out after ${VOICEOVER_TIMEOUT_MS}ms`)), VOICEOVER_TIMEOUT_MS)
        ),
      ]);

      let durationSec = Math.max(1.5, Number(((normalizedText.split(/\s+/).length / 140) * 60).toFixed(2)));
      try {
        const ms = getMP3Duration(audioBuffer);
        if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0) {
          durationSec = Number((ms / 1000).toFixed(2));
        }
      } catch {}

      if (!hasWasabi) {
        return {
          url: `data:audio/mpeg;base64,${audioBuffer.toString('base64')}`,
          durationSec,
          reused: false,
          hash,
        };
      }

      const uploaded = await uploadDeterministicToS3({
        key,
        buffer: audioBuffer,
        contentType: 'audio/mpeg',
        metadata: {
          provider: 'elevenlabs',
          'voice-id': voiceId,
          'model-id': modelId,
          'scene-id': sceneId,
          'duration-sec': String(durationSec),
        },
      });

      const mastered = await normalizeVoiceoverToBroadcastLufs({
        sourceUrl: uploaded.url,
        hasWasabi,
      });

      return {
        url: mastered.url || uploaded.url,
        durationSec: mastered.durationSec ?? durationSec,
        reused: uploaded.reused,
        hash,
      };
    })();

    this.voiceoverInFlight.set(hash, run);
    try {
      return await run;
    } finally {
      this.voiceoverInFlight.delete(hash);
    }
  }
}
