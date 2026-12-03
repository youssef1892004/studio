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
import type { RawStockItem } from '@/server/providers/stock/IStockMediaProvider';
import { AssetRankingEngine } from '@/server/ai/editing/search/AssetRankingEngine';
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
import { DeepInfraVisionProvider } from '@/server/providers/vision/DeepInfraVisionProvider';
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
  readonly signal?: AbortSignal;
  readonly onProgress?: (ev: AssetIntelligenceProgressEvent) => Promise<void> | void;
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
    | 'skipped';
  readonly reason: string;
  readonly queriesSearched: string[];
  readonly candidatesEvaluated: number;
  readonly provider?: 'pixabay' | 'deepinfra_flux';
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
  plan?: CreativeProductionPlan
): string {
  const isBrandReveal = isBrandRevealScenePlan(scene, plan);
  const hasHeavyUiOrProceduralJargon =
    /\b(procedurally|terminal|yaml|command[\s-]*line|cli|ui\s*elements|transformation\s*sequence|isometric\s*views|wireframe|heatmap|dashboard|json)\b/i.test(
      rawText || ''
    );
  const hasOverlayTextLeak =
    /\b(brand\s*logo|logo|tagline|slogan|headline|subtitle|caption|typography|website|url|call[\s-]*to[\s-]*action|cta|arabic\s+tagline)\b/i.test(
      rawText || ''
    );

  const cleaned = (rawText || '')
    .replace(/['"`][^'"`]{2,80}['"`]/g, ' ')
    .replace(/--\w+[-\w]*/g, ' ')
    .replace(/\b(ghaymah[-\w]*|kubernetes\s+h100|380ms|cold[\s_-]start|45s|https?:\/\/\S+)\b/gi, 'cloud compute architecture')
    .replace(
      /\b(terminal\s*window|terminal\s*text|terminal|command[\s-]*line|cli|yaml\s*config(?:uration)?\s*blocks?|yaml|json|code\s*lines?|monospace|typing|dashboard|telemetry\s*ui|heatmap|chart|graph|ui\s*panel|ui\s*elements|wireframe\s*(?:overlay|grid|sphere|edges)|text\s*box|callout\s*badge|subtitle|caption|screen|browser|window|procedurally\s*generated|-to-sphere|transformation\s*sequence|(?:the\s+)?(?:brand\s*)?logo(?:\s+stands|\s+centered)?|tagline|slogan|headline|typography|website|url)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();

  if (isBrandReveal) {
    if (
      !hasHeavyUiOrProceduralJargon &&
      !hasOverlayTextLeak &&
      cleaned.length >= 28 &&
      !/\b(logo|tagline|url|typography|text|arabic|terminal|dashboard|ui)\b/i.test(cleaned)
    ) {
      return cleaned;
    }
    return 'Ultra-clean empty dark obsidian and smoky smoked-glass architectural stage with subtle brushed titanium bevels, serene volumetric emerald-cyan rim light around an uncluttered smooth dark glass center panel, pure studio photography';
  }

  if (
    !hasHeavyUiOrProceduralJargon &&
    !hasOverlayTextLeak &&
    cleaned.length >= 24 &&
    !/\b(terminal|yaml|cli|ui|dashboard|text|chart|graph|code|screen|procedurally|logo|tagline|url|typography)\b/i.test(
      cleaned
    )
  ) {
    return cleaned;
  }

  const hay = `${scene.title} ${scene.narrativeRole} ${scene.visualConcept}`.toLowerCase();
  if (/deploy|command|yaml|kubernetes|cluster|scale|h100|gpu|node|cloud/i.test(hay)) {
    return 'Sculpted matte obsidian and brushed titanium AI compute cluster monoliths inside an ultra-clean dark architectural studio, luminous cyan optical energy conduits flowing upward cleanly, subtle emerald status glow on precision machined metal surfaces';
  }
  if (/latency|speed|fast|millisecond|pulse|awakening/i.test(hay)) {
    return 'High-precision sapphire crystalline optical processor core emitting crisp cyan light beams across a minimalist dark slate architectural chamber, macro depth of field';
  }
  if (/cost|saving|price|heatmap|efficiency|balance/i.test(hay)) {
    return 'Balanced emerald and cool silver translucent architectural glass fins arranged in harmonic depth on a sleek dark studio plinth, serene rim lighting';
  }
  return 'Minimalist architectural sculptural scene with dramatic volumetric studio rim light, refined physical materials, clean uncluttered framing';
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

  const cleanSubject = sanitizeSubjectForTextFreePlate(metaphorOrConcept, scene, plan);

  const lighting = sanitizeLightingDescription(
    scene.artDirection?.lightingDesign ||
      scene.artDirection?.colorMoodShift ||
      plan.creativeDirection?.cinematicLanguage
  );

  const contrastStyle =
    plan.creativeDirection?.colorStrategy?.contrastMode === 'light'
      ? 'crisp high-key architectural daylight studio aesthetic'
      : 'moody deep obsidian film aesthetic';

  const colorHint = palette
    ? `color palette harmonizing deep ${palette.background} shadows with luminous ${palette.primary} and ${palette.accent} accents`
    : 'refined studio color grading';

  return `${cleanSubject}, ${contrastStyle}, ${lighting}, ${colorHint}, ${negativeSpaceDirective}, 35mm cinema anamorphic lens, pure physical photography and sculptural materials only, ultra clean commercial production still, zero signage, ZERO fake logos, ZERO emblems, ZERO typography, ZERO text, ZERO letters, ZERO numbers, ZERO code, ZERO terminal screens, ZERO UI dashboards, ZERO blurred placeholder boxes, ZERO watermarks`;
}

function resolveUserLogoAssetFromPool(
  resolvedAssets: Record<string, ResolvedExternalAsset>
): ResolvedExternalAsset | null {
  for (const asset of Object.values(resolvedAssets)) {
    if (!asset?.url || asset.mediaType === 'audio' || asset.mediaType === 'video') continue;
    const hay = `${asset.assetId || ''} ${asset.assetRequirementId || ''} ${asset.name || ''} ${asset.title || ''} ${asset.url}`.toLowerCase();
    if (hay.includes('logo') || hay.includes('brand') || hay.includes('mark')) {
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
 * Translates an AI visual asset / scene concept into clean, photographic/cinematic Pixabay queries
 * instead of overly UI-specific wireframe phrases that return zero stock hits.
 */
function buildStockQueriesForRequirement(
  req: SceneRequiredAsset | null,
  scene: CreativeScenePlan
): { queries: string[]; mediaType: 'video' | 'image'; intentText: string } {
  const hay = [
    req?.description || '',
    req?.visualStyleNotes || '',
    ...(req?.searchKeywords || []),
    scene.visualConcept,
    scene.narrativeRole,
  ]
    .join(' ')
    .toLowerCase();

  // Texture / gradient / fluid data backdrop
  if (req?.assetKind === 'texture_overlay' || /heatmap|gradient/i.test(hay)) {
    return {
      queries: ['abstract blue green technology network', 'digital matrix particles dark'],
      mediaType: 'video',
      intentText: req?.description || scene.visualConcept,
    };
  }

  // Server rack / cloud / GPU / latency themes
  if (/gpu|server|rack|cluster|kubernetes|cloud|cold start|orchestration|deploy/i.test(hay)) {
    if (/error|latency|fail|timeout|45s|spike|idle|empty/i.test(hay)) {
      return {
        queries: ['dark server room technology', 'computer code screen dark'],
        mediaType: 'video',
        intentText: scene.visualConcept,
      };
    }
    if (/380ms|fast|proof|telemetry|scale|autoscaler|node/i.test(hay)) {
      return {
        queries: ['data center glowing lights', 'fiber optic technology fast'],
        mediaType: 'video',
        intentText: scene.visualConcept,
      };
    }
  }

  // Generic creative distillation for arbitrary briefs (perfume, robotics, real footage, etc.)
  const seedTerms = (req?.searchKeywords || [])
    .map((kw) => kw.replace(/wireframe|isometric|monospace|ui|silhouette|overlay/gi, '').trim())
    .filter((kw) => kw.split(/\s+/).length >= 1 && kw.length >= 4);

  const queries: string[] = [];
  if (seedTerms.length > 0) queries.push(seedTerms[0]);
  if (seedTerms.length > 1) queries.push(seedTerms[1]);
  if (queries.length === 0) {
    const cleanedTitle = `${scene.title} ${scene.narrativeRole}`
      .replace(/[^a-zA-Z0-9\u0600-\u06FF\s]/g, ' ')
      .trim()
      .split(/\s+/)
      .slice(0, 3)
      .join(' ');
    queries.push(cleanedTitle || 'abstract dark technology');
  }

  const preferImage = req?.assetKind === 'still_image' || req?.assetKind === 'product_visual';
  return {
    queries: queries.slice(0, 2),
    mediaType: preferImage ? 'image' : 'video',
    intentText: req?.description || scene.visualConcept,
  };
}

/**
 * Determines whether a scene should blend a Pixabay engineering/hardware motion video overlay.
 * Never activates on brand reveals or procedural chaos-to-clarity scenes, and avoids broad substring matches.
 */
function shouldSourceMotionVideoForScene(
  scene: CreativeScenePlan,
  plan: CreativeProductionPlan
): boolean {
  if (isBrandRevealScenePlan(scene, plan)) {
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

  // Procedural vector transformation owns chaos-to-clarity scenes cleanly
  if (/\b(chaos|storm|shards|coalesc|transforming\s+into\s+organized)\b/i.test(corpus)) {
    return false;
  }

  return /\b(server|rack|datacenter|data\s*center|corridor|processor|cpu|chip|thermal|heat|liquid\s*cool|coolant|manifold|network|cloud|nodes|connectivity|optical|fiber)\b/i.test(
    corpus
  );
}

/**
 * Generates clean B2B engineering Pixabay video queries (strict word boundaries, never uses logline or "red laser").
 */
function buildMotionOverlayStockQueries(
  scene: CreativeScenePlan,
  _plan: CreativeProductionPlan
): { queries: string[]; intentText: string } {
  const anim = scene.animationInstructions;
  const hay = [
    scene.title,
    scene.narrativeRole,
    scene.visualConcept,
    scene.artDirection?.environmentSetting,
    anim?.mainSubjectMovement,
    anim?.secondaryMotion,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (/\b(thermal|overheat|heat|processor|cpu|chip|die|pressure|strain|overload)\b/i.test(hay)) {
    return {
      queries: ['computer processor microchip circuit macro', 'motherboard microchip dark close up'],
      intentText: 'macro close-up dark server processor hardware under thermal load, zero bokeh',
    };
  }
  if (/\b(coolant|liquid|cooling|fluid|manifold|tube|chilled)\b/i.test(hay)) {
    return {
      queries: ['blue liquid flow glass macro dark', 'fiber optic blue light cable dark'],
      intentText: 'clean blue laminar liquid cooling flow inside dark engineering manifold, zero bokeh',
    };
  }
  if (/\b(network|nodes|packets|connectivity|cloud|aerial|horizon|city|infrastructure|scale)\b/i.test(hay)) {
    return {
      queries: ['blue digital network connections dark', 'cyber network nodes data blue'],
      intentText: 'dark navy connected enterprise cloud network nodes and clean optical lines, zero party bokeh',
    };
  }
  if (/\b(server|rack|corridor|datacenter|data\s*center|hall|cabinet)\b/i.test(hay)) {
    return {
      queries: ['data center server racks corridor dark', 'server room blinking lights dark'],
      intentText: 'dark graphite enterprise data center server racks aisle moving forward, zero party lights',
    };
  }

  return {
    queries: ['data center server racks dark', 'abstract blue digital waves dark'],
    intentText: 'dark enterprise technology infrastructure motion, zero bokeh or celebratory lighting',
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

export class CreativeAssetIntelligenceService {
  private static sfxSearchCache = new Map<string, { ts: number; data: SfxCandidate[] }>();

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
    const effectiveRequestedDurationSec = Math.max(
      5,
      Number(options.requestedDurationSec ?? plan.requestedDurationSec ?? plan.totalDurationSec) || 30
    );
    const safeProjectId = String(options.projectId || plan.planId || 'creative-brain').replace(/[^a-zA-Z0-9_-]/g, '');
    const targetSceneSet =
      options.sceneNumbers && options.sceneNumbers.length > 0
        ? new Set(options.sceneNumbers)
        : null;

    const targetScenes = (plan.scenes || []).filter((s) =>
      targetSceneSet ? targetSceneSet.has(s.sceneNumber) : true
    );

    const hasPixabay = Boolean(process.env.PIXABAY_API_KEY && process.env.PIXABAY_API_KEY.length > 5);
    const hasDeepInfra = Boolean(process.env.DEEPINFRA_API_KEY && process.env.DEEPINFRA_API_KEY.length > 5);
    const hasElevenLabs = Boolean(process.env.ELEVENLABS_API_KEY && process.env.ELEVENLABS_API_KEY.length > 5);
    const hasWasabi = Boolean(
      process.env.AWS_ACCESS_KEY_ID &&
        process.env.AWS_SECRET_ACCESS_KEY &&
        (process.env.AWS_S3_BUCKET_NAME || process.env.S3_BUCKET_NAME)
    );

    const pixabay = hasPixabay ? new PixabayProvider() : null;
    const deepInfraImage =
      hasDeepInfra && options.includeGeneratedVisuals !== false ? new DeepInfraImageProvider() : null;
    const deepInfraVision =
      hasDeepInfra && options.enableVisionCandidateAudit !== false ? new DeepInfraVisionProvider() : null;
    const sfxProvider = new SFXMintProvider({ timeoutMs: 12_000 });
    const elevenLabs = hasElevenLabs && options.generateVoiceover !== false ? new ElevenLabsAdapter() : null;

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
    let resolvedMusic: ResolvedMusicTrack | undefined = resume?.resolvedMusic;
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
    let musicCacheHit = false;
    let musicSource: 'user_upload' | 'synthesized_ambient_score' | 'none' = 'none';
    const warnings: string[] = [];

    const assertNotAborted = () => {
      if (options.signal?.aborted) {
        throw new Error('JOB_CANCELLED');
      }
    };
    assertNotAborted();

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
      `${plan.title} ${plan.creativeDirection.overallCreativeConcept}`,
      'cinematic',
      plan.language
    );
    const defaultVoiceId = options.voiceId || legacyRecommendedVoice.voiceId;
    const projectVoiceConfig: ProjectVoiceSettings | null =
      options.voiceId || options.perSceneVoiceOverrides || options.narrationControls
        ? {
            defaultVoiceId: defaultVoiceId,
            defaultVoiceName: options.voiceName,
            defaultPublicOwnerId: options.voicePublicOwnerId,
            narrationControls: options.narrationControls || {},
            perSceneOverrides: options.perSceneVoiceOverrides || {},
          }
        : null;

    // Pre-resolve background music track early (user upload -> deterministic ambient score synthesis)
    if (!resolvedMusic && options.includeBackgroundMusic !== false) {
      if (options.userMusicUrl) {
        musicSource = 'user_upload';
        musicCacheHit = true;
          resolvedMusic = {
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
          musicSource = 'synthesized_ambient_score';
          musicCacheHit = Boolean(synthMusic.reused);
          resolvedMusic = {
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
    } else if (resolvedMusic?.url) {
      musicSource =
        resolvedMusic.provider === 'user_upload' ? 'user_upload' : 'synthesized_ambient_score';
      musicCacheHit = true;
    }

    const cleanedLogoUrlCache = new Map<string, string>();
    const surfaceContrastMode =
      plan.creativeDirection?.colorStrategy?.contrastMode || 'dark';

    for (let sIdx = 0; sIdx < targetScenes.length; sIdx++) {
      const scene = targetScenes[sIdx];
      assertNotAborted();

      if (alreadyDoneScenes.has(scene.sceneNumber)) {
        continue;
      }

      await options.onProgress?.({
        phase: 'visuals',
        completedCount: sIdx,
        totalCount: targetScenes.length,
        progressPercent: Math.round((sIdx / Math.max(1, targetScenes.length)) * 100),
        sceneNumber: scene.sceneNumber,
        detailAr: `البحث عن الأصول البصرية للمشهد ${scene.sceneNumber} من ${targetScenes.length}`,
        detailEn: `Searching visual assets for scene ${scene.sceneNumber} of ${targetScenes.length}`,
      });

      // -----------------------------------------------------------------------
      // A. Visual Assets Resolution (User Assets -> Original FLUX.2 -> Audited Stock)
      // -----------------------------------------------------------------------
      const visualReqs = (scene.requiredAssets || []).filter(
        (r) => r.assetKind !== 'voiceover' && r.assetKind !== 'music_stem' && r.assetKind !== 'sfx'
      );
      const userLogoPoolAsset = resolveUserLogoAssetFromPool(resolvedAssets);
      let hasNonLogoUserVisual = false;
      let hasGeneratedOrStockHero = false;

      // Pass 1: Bind real user assets & brand logos first (stripping opaque white matte boxes)
      for (const req of visualReqs) {
        if (req.matchedUserAssetId && resolvedAssets[req.matchedUserAssetId]) {
          let boundUser = resolvedAssets[req.matchedUserAssetId];
          if (req.assetKind === 'brand_logo' && boundUser.mediaType !== 'video') {
            const rawUrl = boundUser.url;
            let cleanUrl = cleanedLogoUrlCache.get(rawUrl);
            if (!cleanUrl) {
              const processed = await ensureTransparentBrandLogo({
                logoUrl: rawUrl,
                contrastMode: surfaceContrastMode,
                hasWasabi,
              });
              cleanUrl = processed.url;
              cleanedLogoUrlCache.set(rawUrl, cleanUrl);
            }
            if (cleanUrl && cleanUrl !== rawUrl) {
              boundUser = {
                ...boundUser,
                url: cleanUrl,
                proxyUrl: toAssetProxyUrl(cleanUrl),
                fit: 'contain',
              };
              resolvedAssets[req.matchedUserAssetId] = boundUser;
            }
          }
          if (req.assetKind !== 'brand_logo' && boundUser.fit !== 'contain') {
            hasNonLogoUserVisual = true;
          }
          visualDecisions.push({
            sceneNumber: scene.sceneNumber,
            sceneId: scene.sceneId,
            requirementId: req.assetRequirementId,
            layerRole: 'replace_zone',
            decision: 'existing_user_asset',
            reason: `Reusing matched user asset "${req.matchedUserAssetId}"`,
            queriesSearched: [],
            candidatesEvaluated: 0,
            proxyUrl: toAssetProxyUrl(boundUser.url),
          });
          continue;
        }

        if (req.assetKind === 'brand_logo' && userLogoPoolAsset) {
          const rawUrl = userLogoPoolAsset.url;
          let cleanUrl = cleanedLogoUrlCache.get(rawUrl);
          if (!cleanUrl) {
            const processed = await ensureTransparentBrandLogo({
              logoUrl: rawUrl,
              contrastMode: surfaceContrastMode,
              hasWasabi,
            });
            cleanUrl = processed.url;
            cleanedLogoUrlCache.set(rawUrl, cleanUrl);
          }
          const finalUrl = cleanUrl || rawUrl;
          const scopedLogoKey = `${scene.sceneId}::${req.assetRequirementId}`;
          resolvedAssets[scopedLogoKey] = {
            ...userLogoPoolAsset,
            url: finalUrl,
            proxyUrl: toAssetProxyUrl(finalUrl),
            assetRequirementId: req.assetRequirementId,
            fit: 'contain',
            layerRole: 'replace_zone',
          };
          visualDecisions.push({
            sceneNumber: scene.sceneNumber,
            sceneId: scene.sceneId,
            requirementId: req.assetRequirementId,
            layerRole: 'replace_zone',
            decision: 'existing_user_asset',
            reason: `Bound uploaded brand logo into ${scene.sceneId}::${req.assetRequirementId}`,
            queriesSearched: [],
            candidatesEvaluated: 0,
            proxyUrl: toAssetProxyUrl(finalUrl),
          });
        }
      }

      // Pass 2: For explicit video_footage requirements, try audited Pixabay stock first
      const footageReq = visualReqs.find(
        (r) =>
          (r.assetKind === 'video_footage' || r.assetKind === 'still_image') &&
          !(r.matchedUserAssetId && resolvedAssets[r.matchedUserAssetId])
      );
      if (!hasNonLogoUserVisual && footageReq?.assetKind === 'video_footage' && options.includeStockMedia !== false && pixabay) {
        const { queries, mediaType, intentText } = buildStockQueriesForRequirement(footageReq, scene);
        const candidateResult = await this.searchAndRankPixabay({
          pixabay,
          visionProvider: deepInfraVision,
          queries,
          mediaType,
          orientation,
          targetAspect,
          targetDuration: scene.durationSec,
          intentText,
          brandContext: `${plan.title} ${plan.logline || ''}`.trim(),
          usedStockIds,
        });

        if (candidateResult.winner) {
          const persisted = await this.persistStockCandidateToS3({
            candidate: candidateResult.winner.item,
            safeProjectId,
            hasWasabi,
          });
          usedStockIds.push(candidateResult.winner.item.id);
          hasGeneratedOrStockHero = true;

          const scopedKey = `${scene.sceneId}::${footageReq.assetRequirementId}`;
          resolvedAssets[scopedKey] = {
            assetRequirementId: footageReq.assetRequirementId,
            url: persisted.url,
            proxyUrl: toAssetProxyUrl(persisted.url),
            mediaType: candidateResult.winner.item.mediaType === 'image' ? 'image' : 'video',
            layerRole: 'replace_zone',
            fit: 'cover',
            opacity: 0.96,
            durationSec: candidateResult.winner.item.duration,
            provider: 'pixabay',
            providerAssetId: candidateResult.winner.item.providerAssetId,
            sourcePageUrl: candidateResult.winner.item.sourcePageUrl,
            title: candidateResult.winner.item.title,
            rankingScore: candidateResult.winner.score,
            matchReasons: candidateResult.winner.matchReasons,
          };

          visualDecisions.push({
            sceneNumber: scene.sceneNumber,
            sceneId: scene.sceneId,
            requirementId: footageReq.assetRequirementId,
            layerRole: 'replace_zone',
            decision: 'pixabay_stock_to_s3',
            reason: `Audited ${candidateResult.winner.item.mediaType} stock match (score ${candidateResult.winner.score}/100)`,
            queriesSearched: queries,
            candidatesEvaluated: candidateResult.evaluatedCount,
            provider: 'pixabay',
            providerAssetId: candidateResult.winner.item.providerAssetId,
            mediaType: candidateResult.winner.item.mediaType === 'image' ? 'image' : 'video',
            title: candidateResult.winner.item.title,
            rankingScore: candidateResult.winner.score,
            matchReasons: candidateResult.winner.matchReasons,
            sourcePageUrl: candidateResult.winner.item.sourcePageUrl,
            s3Url: persisted.url,
            proxyUrl: toAssetProxyUrl(persisted.url),
            reusedFromS3: persisted.reused,
          });
        }
      }

      // Pass 3: Generate bespoke art-directed FLUX.2 visual plate for original scenes & complementary backdrops
      if (deepInfraImage && (!hasGeneratedOrStockHero || hasNonLogoUserVisual) && !resolvedSceneBackdrops[scene.sceneId]) {
        const primaryNonLogoReq =
          visualReqs.find(
            (r) =>
              r.assetKind !== 'brand_logo' &&
              !(r.matchedUserAssetId && resolvedAssets[r.matchedUserAssetId])
          ) || visualReqs[0];

        const isBrandRevealScene = isBrandRevealScenePlan(scene, plan);

        const artPrompt = buildArtDirectedImagePrompt(scene, plan, primaryNonLogoReq);
        const fallbackCleanPrompt = isBrandRevealScene
          ? buildArtDirectedImagePrompt(scene, plan)
          : buildArtDirectedImagePrompt(scene, plan);
        const plateAuditPurpose = buildPlateAuditPurpose(scene, plan, primaryNonLogoReq);
        try {
          const plate = await this.generateOrReuseArtDirectedPlate({
            imageProvider: deepInfraImage,
            visionProvider: deepInfraVision,
            prompt: artPrompt,
            fallbackCleanPrompt,
            aspectRatio: targetAspect,
            sceneId: scene.sceneId,
            scenePurpose: plateAuditPurpose,
            brandContext: `${plan.title} ${plan.logline || ''}`.trim(),
            hasWasabi,
          });

          sceneVisualAudits[scene.sceneId] = {
            passed: plate.visionAudit.passed,
            hasBakedInText: plate.visionAudit.hasBakedInText,
            reason: plate.visionAudit.reason,
          };

          const plateAsset: ResolvedExternalAsset = {
            assetRequirementId: primaryNonLogoReq?.assetRequirementId || `art_plate_${scene.sceneId}`,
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
            resolvedAssets[scopedPlateKey] = plateAsset;
          } else {
            resolvedSceneBackdrops[scene.sceneId] = plateAsset;
          }
          hasGeneratedOrStockHero = true;

          visualDecisions.push({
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
          });
        } catch (genErr: any) {
          warnings.push(`Scene ${scene.sceneNumber} FLUX.2 visual generation failed: ${genErr?.message || genErr}`);
        }
      }

      // Pass 4: Fallback to audited Pixabay stock backdrop ONLY when neither FLUX.2 nor user visual exists
      if (
        !hasGeneratedOrStockHero &&
        !hasNonLogoUserVisual &&
        !resolvedSceneBackdrops[scene.sceneId] &&
        options.includeStockMedia !== false &&
        pixabay
      ) {
        const { queries, mediaType, intentText } = buildStockQueriesForRequirement(null, scene);
        const candidateResult = await this.searchAndRankPixabay({
          pixabay,
          visionProvider: deepInfraVision,
          queries,
          mediaType,
          orientation,
          targetAspect,
          targetDuration: scene.durationSec,
          intentText,
          brandContext: `${plan.title} ${plan.logline || ''}`.trim(),
          usedStockIds,
        });

        if (candidateResult.winner) {
          const persisted = await this.persistStockCandidateToS3({
            candidate: candidateResult.winner.item,
            safeProjectId,
            hasWasabi,
          });
          usedStockIds.push(candidateResult.winner.item.id);

          resolvedSceneBackdrops[scene.sceneId] = {
            assetRequirementId: `atmospheric_broll_${scene.sceneId}`,
            url: persisted.url,
            proxyUrl: toAssetProxyUrl(persisted.url),
            mediaType: candidateResult.winner.item.mediaType === 'image' ? 'image' : 'video',
            layerRole: 'atmospheric_backdrop',
            fit: 'cover',
            opacity: 0.75,
            durationSec: candidateResult.winner.item.duration,
            provider: 'pixabay',
            providerAssetId: candidateResult.winner.item.providerAssetId,
            sourcePageUrl: candidateResult.winner.item.sourcePageUrl,
            title: candidateResult.winner.item.title,
            rankingScore: candidateResult.winner.score,
            matchReasons: candidateResult.winner.matchReasons,
          };

          visualDecisions.push({
            sceneNumber: scene.sceneNumber,
            sceneId: scene.sceneId,
            requirementId: `atmospheric_broll_${scene.sceneId}`,
            layerRole: 'atmospheric_backdrop',
            decision: 'pixabay_stock_to_s3',
            reason: `Fallback audited ${candidateResult.winner.item.mediaType} (score ${candidateResult.winner.score}/100)`,
            queriesSearched: queries,
            candidatesEvaluated: candidateResult.evaluatedCount,
            provider: 'pixabay',
            providerAssetId: candidateResult.winner.item.providerAssetId,
            mediaType: candidateResult.winner.item.mediaType === 'image' ? 'image' : 'video',
            title: candidateResult.winner.item.title,
            rankingScore: candidateResult.winner.score,
            matchReasons: candidateResult.winner.matchReasons,
            sourcePageUrl: candidateResult.winner.item.sourcePageUrl,
            s3Url: persisted.url,
            proxyUrl: toAssetProxyUrl(persisted.url),
            reusedFromS3: persisted.reused,
          });
        }
      }

      // Pass 3B: Blend a real Pixabay motion video overlay over still plates/backdrops for living motion
      const hasPrimaryVideoInScene =
        resolvedSceneBackdrops[scene.sceneId]?.mediaType === 'video' ||
        visualReqs.some(
          (r) =>
            (r.matchedUserAssetId && resolvedAssets[r.matchedUserAssetId]?.mediaType === 'video') ||
            resolvedAssets[`${scene.sceneId}::${r.assetRequirementId}`]?.mediaType === 'video'
        );
      if (
        !hasPrimaryVideoInScene &&
        !resolvedSceneMotionVideos[scene.sceneId] &&
        options.includeStockMedia !== false &&
        pixabay &&
        shouldSourceMotionVideoForScene(scene, plan)
      ) {
        const { queries, intentText } = buildMotionOverlayStockQueries(scene, plan);
        try {
          const motionResult = await this.searchAndRankPixabay({
            pixabay,
            visionProvider: deepInfraVision,
            queries,
            mediaType: 'video',
            orientation,
            targetAspect,
            targetDuration: scene.durationSec,
            intentText,
            brandContext: `${plan.title}`.trim(),
            usedStockIds,
            minScore: 68,
          });
          if (motionResult.winner) {
            const persisted = await this.persistStockCandidateToS3({
              candidate: motionResult.winner.item,
              safeProjectId,
              hasWasabi,
            });
            usedStockIds.push(motionResult.winner.item.id);

            const motionReqId = `motion_overlay_${scene.sceneId}`;
            const motionAsset: ResolvedExternalAsset = {
              assetRequirementId: motionReqId,
              url: persisted.url,
              proxyUrl: toAssetProxyUrl(persisted.url),
              mediaType: 'video',
              layerRole: 'motion_overlay',
              fit: 'cover',
              opacity: 0.28,
              durationSec: motionResult.winner.item.duration,
              provider: 'pixabay',
              providerAssetId: motionResult.winner.item.providerAssetId,
              sourcePageUrl: motionResult.winner.item.sourcePageUrl,
              title: motionResult.winner.item.title,
              rankingScore: motionResult.winner.score,
              matchReasons: motionResult.winner.matchReasons,
            };
            resolvedSceneMotionVideos[scene.sceneId] = motionAsset;
            visualDecisions.push({
              sceneNumber: scene.sceneNumber,
              sceneId: scene.sceneId,
              requirementId: motionReqId,
              layerRole: 'motion_overlay',
              decision: 'pixabay_stock_to_s3',
              reason: `Vision-audited Pixabay engineering motion overlay (${motionResult.winner.score}/100)`,
              queriesSearched: queries,
              candidatesEvaluated: motionResult.evaluatedCount,
              provider: 'pixabay',
              providerAssetId: motionResult.winner.item.providerAssetId,
              mediaType: 'video',
              title: motionResult.winner.item.title,
              rankingScore: motionResult.winner.score,
              matchReasons: motionResult.winner.matchReasons,
              sourcePageUrl: motionResult.winner.item.sourcePageUrl,
              s3Url: persisted.url,
              proxyUrl: motionAsset.proxyUrl,
              reusedFromS3: persisted.reused,
            });
          }
        } catch (motionErr: any) {
          warnings.push(
            `Scene ${scene.sceneNumber} motion overlay lookup skipped: ${motionErr?.message || motionErr}`
          );
        }
      }

      // -----------------------------------------------------------------------
      // B. Sound Effects Resolution (SFXMint + SfxRankingEngine -> Wasabi S3)
      // -----------------------------------------------------------------------
      assertNotAborted();
      if (options.includeSfx !== false && (scene.audioInstructions?.soundEffects?.length || 0) > 0) {
        await options.onProgress?.({
          phase: 'sfx',
          completedCount: sIdx,
          totalCount: targetScenes.length,
          progressPercent: Math.round(((sIdx + 0.35) / Math.max(1, targetScenes.length)) * 100),
          sceneNumber: scene.sceneNumber,
          detailAr: `مؤثرات المشهد ${scene.sceneNumber} من ${targetScenes.length}`,
          detailEn: `Matching SFX for scene ${scene.sceneNumber} of ${targetScenes.length}`,
        });
      }
      if (options.includeSfx !== false) {
        const sfxCues = (scene.audioInstructions?.soundEffects || []).slice(0, MAX_SFX_PER_SCENE);
        let sceneSfxCountInCacheMode = 0;

        for (let cIdx = 0; cIdx < sfxCues.length; cIdx++) {
          if (sceneSfxCountInCacheMode >= 1) break; // Distribute scarce S3 pool cleanly 1 per scene when rate-limited
          const cue = sfxCues[cIdx];
          const queries = buildSfxQueries(cue);
          try {
            const { candidates: rawCandidates, usedS3Cache, rateLimitedMsg } =
              await this.searchSfxWithS3CacheFallback(sfxProvider, queries.slice(0, 1), hasWasabi);

            if (rateLimitedMsg && !warnings.includes(rateLimitedMsg)) {
              warnings.push(rateLimitedMsg);
            }

            const rankingOpts = {
              intent: cue.sfxDescription,
              searchQueries: queries,
              targetDuration: Math.min(2.5, Math.max(0.5, scene.durationSec - cue.cueTimeOffsetSec)),
              previouslyUsedAssetIds: usedSfxIds,
            };
            const ranked = SfxRankingEngine.rankCandidates(rawCandidates, rankingOpts);

            if (ranked.length === 0 || !ranked.find((r) => !usedSfxIds.includes(r.providerAssetId))) {
              const synth = await synthesizeOrReuseCinematicSfx({
                description: cue.sfxDescription,
                intensity: cue.intensity,
                hasWasabi,
              });
              const cueKey = `${scene.sceneId}_sfx_${cIdx}`;
              resolvedSfx[cueKey] = {
                url: synth.url,
                proxyUrl: toAssetProxyUrl(synth.url),
                durationSec: synth.durationSec,
                provider: synth.provider,
                title: synth.title,
                license: 'Procedural-CC0',
              };
              sfxResolutions.push({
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
              });
              continue;
            }

            const unusedWinner = ranked.find((r) => !usedSfxIds.includes(r.providerAssetId));
            if (usedS3Cache && !unusedWinner) {
              continue;
            }
            // In S3 cache mode, defer if a subsequent cue in this scene scores much stronger
            if (usedS3Cache && cIdx < sfxCues.length - 1 && unusedWinner) {
              const currScore = unusedWinner.score || 0;
              const laterBetter = sfxCues.slice(cIdx + 1).some((laterCue) => {
                const laterRanked = SfxRankingEngine.rankCandidates(rawCandidates, {
                  intent: laterCue.sfxDescription,
                  searchQueries: buildSfxQueries(laterCue),
                  previouslyUsedAssetIds: usedSfxIds,
                }).filter((r) => !usedSfxIds.includes(r.providerAssetId));
                return (laterRanked[0]?.score ?? 0) >= currScore;
              });
              if (laterBetter) continue;
            }
            const winner = unusedWinner || ranked[0];
            usedSfxIds.push(winner.id, winner.providerAssetId);
            if (usedS3Cache) sceneSfxCountInCacheMode++;

            let resolvedUrl: string;
            let reused = usedS3Cache;
            let measuredDur = winner.duration;

            if (usedS3Cache && winner.downloadUrl.includes('wasabisys.com')) {
              resolvedUrl = winner.downloadUrl;
            } else {
              const persisted = await this.persistSfxCandidateToS3({
                candidate: winner,
                safeProjectId,
                hasWasabi,
              });
              resolvedUrl = persisted.url;
              reused = persisted.reused;
              measuredDur = persisted.measuredDurationSec || winner.duration;
            }

            const cueKey = `${scene.sceneId}_sfx_${cIdx}`;
            resolvedSfx[cueKey] = {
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

            sfxResolutions.push({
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
            });
          } catch (err: any) {
            try {
              const fallbackSynth = await synthesizeOrReuseCinematicSfx({
                description: cue.sfxDescription,
                intensity: cue.intensity,
                hasWasabi,
              });
              const cueKey = `${scene.sceneId}_sfx_${cIdx}`;
              resolvedSfx[cueKey] = {
                url: fallbackSynth.url,
                proxyUrl: toAssetProxyUrl(fallbackSynth.url),
                durationSec: fallbackSynth.durationSec,
                provider: fallbackSynth.provider,
                title: fallbackSynth.title,
                license: 'Procedural-CC0',
              };
              sfxResolutions.push({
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
              });
            } catch (synthErr: any) {
              warnings.push(
                `Scene ${scene.sceneNumber} SFX[${cIdx}] failed (${err?.message || err}); synth fallback failed (${synthErr?.message || synthErr})`
              );
              sfxResolutions.push({
                sceneNumber: scene.sceneNumber,
                sceneId: scene.sceneId,
                cueIndex: cIdx,
                cueTimeOffsetSec: cue.cueTimeOffsetSec,
                description: cue.sfxDescription,
                queriesSearched: queries,
                status: 'failed',
                error: err?.message || String(err),
              });
            }
          }
        }
      }

      // -----------------------------------------------------------------------
      // C. ElevenLabs Voiceover Synthesis (Only when plan requires narration)
      // -----------------------------------------------------------------------
      assertNotAborted();
      const narration = scene.audioInstructions?.narration;
      if (narration?.hasVoiceover && narration.spokenScript?.trim()) {
        if (!elevenLabs) {
          voiceoverResolutions.push({
            sceneNumber: scene.sceneNumber,
            sceneId: scene.sceneId,
            hasVoiceover: true,
            status: 'skipped',
            spokenScript: narration.spokenScript,
            error: options.generateVoiceover === false ? 'Voiceover skipped by request option' : 'ELEVENLABS_API_KEY not configured',
          });
        } else {
          await options.onProgress?.({
            phase: 'voiceover',
            completedCount: sIdx,
            totalCount: targetScenes.length,
            progressPercent: Math.round(((sIdx + 0.65) / Math.max(1, targetScenes.length)) * 100),
            sceneNumber: scene.sceneNumber,
            detailAr: `توليد التعليق الصوتي للمشهد ${scene.sceneNumber} من ${targetScenes.length}`,
            detailEn: `Synthesizing voiceover for scene ${scene.sceneNumber} of ${targetScenes.length}`,
          });
          try {
            const resolvedSceneVoice = await EgyptianVoiceCatalogService.resolveVoiceForProduction({
              sceneId: scene.sceneId,
              projectVoiceSettings: projectVoiceConfig,
              explicitVoiceId: options.voiceId,
              explicitVoiceName: options.voiceName,
              explicitPublicOwnerId: options.voicePublicOwnerId,
              explicitControls: options.narrationControls,
              fallbackBrief: `${plan.title} ${plan.creativeDirection.overallCreativeConcept}`,
              fallbackLanguage: plan.language,
            });
            const vo = await this.synthesizeOrReuseVoiceover({
              elevenLabs,
              text: narration.spokenScript.trim(),
              voiceId: resolvedSceneVoice.voiceId,
              voiceName: resolvedSceneVoice.voiceName,
              publicOwnerId: resolvedSceneVoice.publicOwnerId,
              narrationControls: resolvedSceneVoice.controls,
              explicitSelection: resolvedSceneVoice.explicitSelection,
              sceneId: scene.sceneId,
              safeProjectId,
              hasWasabi,
              signal: options.signal,
            });

            resolvedVoiceovers[scene.sceneId] = {
              url: vo.url,
              proxyUrl: toAssetProxyUrl(vo.url),
              durationSec: vo.durationSec,
              voiceId: resolvedSceneVoice.voiceId,
              providerAssetId: vo.hash,
            };

            voiceoverResolutions.push({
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
            });
          } catch (voErr: any) {
            if (voErr instanceof VoiceUnavailableError) {
              throw voErr;
            }
            const errVoiceId =
              projectVoiceConfig?.perSceneOverrides?.[scene.sceneId]?.voiceId || defaultVoiceId;
            warnings.push(`Scene ${scene.sceneNumber} Voiceover failed: ${voErr?.message || voErr}`);
            voiceoverResolutions.push({
              sceneNumber: scene.sceneNumber,
              sceneId: scene.sceneId,
              hasVoiceover: true,
              status: 'failed',
              voiceId: errVoiceId,
              spokenScript: narration.spokenScript,
              error: voErr?.message || String(voErr),
            });
          }
        }
      }

      alreadyDoneScenes.add(scene.sceneNumber);
      await options.onProgress?.({
        phase: 'visuals',
        completedCount: sIdx + 1,
        totalCount: targetScenes.length,
        progressPercent: Math.round(((sIdx + 1) / Math.max(1, targetScenes.length)) * 100),
        sceneNumber: scene.sceneNumber,
        detailAr: `اكتمل تجهيز وسائط المشهد ${scene.sceneNumber} من ${targetScenes.length}`,
        detailEn: `Completed assets for scene ${scene.sceneNumber} of ${targetScenes.length}`,
        checkpoint: {
          resolvedAssets: { ...resolvedAssets },
          resolvedSceneBackdrops: { ...resolvedSceneBackdrops },
          resolvedSceneMotionVideos: { ...resolvedSceneMotionVideos },
          resolvedVoiceovers: { ...resolvedVoiceovers },
          resolvedSfx: { ...resolvedSfx },
          resolvedMusic,
          processedSceneNumbers: Array.from(alreadyDoneScenes),
          visualDecisions: [...visualDecisions],
          sfxResolutions: [...sfxResolutions],
          voiceoverResolutions: [...voiceoverResolutions],
          usedStockIds: [...usedStockIds],
          usedSfxIds: [...usedSfxIds],
          sceneVisualAudits: { ...sceneVisualAudits },
        },
      });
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
    const visualFailingIds = preRenderReview.failingSceneIds.filter((id) => {
      const act = preRenderReview.recommendedRepairsByScene[id];
      return act === 'regenerate_scene_visual' || act === 'revise_scene_plan';
    });
    if (!preRenderReview.passed && visualFailingIds.length > 0 && deepInfraImage) {
      const repairHints: Record<string, string> = {};
      for (const issue of preRenderReview.blockingIssues) {
        if (visualFailingIds.includes(issue.sceneId)) {
          repairHints[issue.sceneId] =
            'Use clean physical architectural/hardware imagery only with ZERO text, ZERO placeholder blur, and clean open negative space.';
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
        visionProvider: deepInfraVision,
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

    const visionStats = deepInfraVision?.getUsageStats() || {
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

    const isBrandReveal = isBrandRevealScenePlan(params.scene, params.plan);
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
    const fallbackCleanPrompt = isBrandReveal
      ? 'Ultra-clean empty dark obsidian and dark smoked-glass architectural backdrop stage with serene subtle emerald and cyan volumetric rim lighting around a blank uncluttered center panel, 35mm cinema photography, ZERO fake logos, ZERO emblems, ZERO text, ZERO typography, ZERO placeholder blur'
      : cleanScenePrompt;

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
    imageProvider: DeepInfraImageProvider;
    visionProvider?: DeepInfraVisionProvider | null;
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
              const audit = await params.visionProvider.auditCandidateImageRelevance({
                imageUrl: cachedUrl,
                scenePurpose: params.scenePurpose || 'Commercial scene background visual',
                brandContext: params.brandContext,
                forbiddenTerms: ['hallucinated text', 'placeholder blur', 'terminal', 'watermark', 'lorem'],
              });
              cacheClean = Boolean(audit.relevant && !audit.hasBakedInText);
              cacheTextPolluted = Boolean(audit.hasBakedInText);
              cacheReason = audit.reason || cacheReason;
            } catch {}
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

    let visionPassed = true;
    let visionHasBakedInText = false;
    let visionReason = 'Generated bespoke art-directed plate';

    if (params.visionProvider) {
      const inspectBuffer = async (imgRes: typeof finalRes) => {
        auditAttempts += 1;
        const dataUri = `data:${imgRes.mimeType};base64,${imgRes.imageBuffer.toString('base64')}`;
        return params.visionProvider!.auditCandidateImageRelevance({
          imageUrl: dataUri,
          scenePurpose: params.scenePurpose || 'Clean commercial background photography without embedded text',
          brandContext: params.brandContext,
          forbiddenTerms: ['hallucinated text', 'blurred text', 'lorem ipsum', 'terminal text', 'watermark', 'ui panel'],
        });
      };

      try {
        const audit1 = await inspectBuffer(finalRes);
        visionPassed = Boolean(audit1.relevant && !audit1.hasBakedInText);
        visionHasBakedInText = Boolean(audit1.hasBakedInText);
        visionReason = audit1.reason || visionReason;

        // Retry once from scratch with strictly abstract physical imagery if text/blur was detected
        if (!visionPassed) {
          regeneratedCount += 1;
          const retryNonce = `${params.variationNonce || 'clean'}_r2_${Date.now().toString(36)}`;
          const baseAbstract =
            params.fallbackCleanPrompt ||
            'Minimalist architectural dark titanium and glass studio forms with luminous cyan and emerald rim light, smooth clean atmosphere, pure photography';
          chosenPrompt = `${baseAbstract}, unobstructed clean composition, zero signage, ZERO text, ZERO letters, ZERO numbers, ZERO code, ZERO screens, ZERO placeholder blocks`;
          chosenTarget = computeHashAndKey(chosenPrompt, retryNonce);

          const res2 = await params.imageProvider.generateImage({
            prompt: chosenPrompt,
            aspectRatio: params.aspectRatio,
          });
          totalCostUsd += res2.costUsd;
          finalRes = res2;

          const audit2 = await inspectBuffer(res2);
          visionPassed = Boolean(audit2.relevant && !audit2.hasBakedInText);
          visionHasBakedInText = Boolean(audit2.hasBakedInText);
          visionReason = audit2.reason || visionReason;
        }
      } catch (auditErr: any) {
        visionReason = `Vision plate check skipped due to error: ${auditErr?.message || auditErr}`;
      }
    }

    if (params.hasWasabi && bucket) {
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
          audited: Boolean(params.visionProvider),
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
        audited: Boolean(params.visionProvider),
        passed: visionPassed,
        hasBakedInText: visionHasBakedInText,
        reason: visionReason,
        attempts: auditAttempts,
      },
    };
  }

  private static async searchAndRankPixabay(params: {
    pixabay: PixabayProvider;
    visionProvider?: DeepInfraVisionProvider | null;
    queries: string[];
    mediaType: 'video' | 'image';
    orientation: 'horizontal' | 'vertical' | 'all';
    targetAspect: '9:16' | '16:9' | '1:1';
    targetDuration: number;
    intentText: string;
    brandContext?: string;
    usedStockIds: string[];
    minScore?: number;
  }) {
    const {
      pixabay,
      visionProvider,
      queries,
      mediaType,
      orientation,
      targetAspect,
      targetDuration,
      intentText,
      brandContext,
      usedStockIds,
      minScore,
    } = params;
    const rawItems: RawStockItem[] = [];
    const seen = new Set<string>();

    for (const q of queries.slice(0, 3)) {
      const hits =
        mediaType === 'image'
          ? await pixabay.searchImages({ query: q, orientation, perPage: 8 })
          : await pixabay.searchVideos({ query: q, orientation, perPage: 8 });

      for (const h of hits) {
        if (!seen.has(h.id)) {
          seen.add(h.id);
          rawItems.push(h);
        }
      }
      if (rawItems.length >= 8) break;
    }

    // Reject semantically unrelated promo, wedding/party/bokeh, and celebratory wallpaper stock clips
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
    const positiveIntentLower = (intentText || '')
      .toLowerCase()
      .replace(/\b(?:zero|no|without|avoid)\s+[^,.;]+/gi, ' ');
    const activeNegativeTerms = PROMO_NEGATIVE_TERMS.filter(
      (term) => !positiveIntentLower.includes(term)
    );

    const filteredItems = rawItems.filter((item) => {
      if (usedStockIds.includes(item.id)) return false;
      const hay = `${item.title || ''} ${(item.tags || []).join(' ')}`.toLowerCase();
      if (activeNegativeTerms.some((neg) => hay.includes(neg))) {
        return false;
      }
      return true;
    });

    const ranked = AssetRankingEngine.rankCandidates(
      filteredItems,
      {
        intent: intentText,
        searchQueries: queries,
        targetDuration,
        targetAspectRatio: targetAspect,
        previouslyUsedAssetIds: usedStockIds,
      },
      targetAspect
    );

    const MIN_STOCK_SCORE = minScore ?? 62;
    const eligible = ranked.filter(
      (r) =>
        !usedStockIds.includes(r.item.id) &&
        r.score >= MIN_STOCK_SCORE &&
        (r.semanticScore ?? 0) >= 0.25
    );

    // Optional vision audit on top candidate thumbnail to reject baked-in promo text ("VIDEO MARKETING", watermarks)
    if (visionProvider && eligible.length > 0) {
      for (const candidate of eligible.slice(0, 2)) {
        const inspectUrl = candidate.item.thumbnailUrl || (candidate.item.mediaType === 'image' ? candidate.item.downloadUrl : '');
        if (!inspectUrl || !inspectUrl.startsWith('http')) {
          return { winner: candidate, evaluatedCount: ranked.length };
        }
        try {
          const audit = await visionProvider.auditCandidateImageRelevance({
            imageUrl: inspectUrl,
            scenePurpose: intentText,
            brandContext,
            forbiddenTerms: activeNegativeTerms,
          });
          if (audit.relevant && !audit.hasBakedInText) {
            return { winner: candidate, evaluatedCount: ranked.length };
          }
          console.warn(
            `[CreativeAssetIntelligenceService] Vision rejected stock candidate ${candidate.item.id} (${audit.reason}; text=${audit.detectedText.join(',')})`
          );
        } catch {
          return { winner: candidate, evaluatedCount: ranked.length };
        }
      }
      return { winner: null, evaluatedCount: ranked.length };
    }

    return {
      winner: eligible[0] || null,
      evaluatedCount: ranked.length,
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
    provider: SFXMintProvider,
    queries: string[],
    hasWasabi: boolean
  ): Promise<{ candidates: SfxCandidate[]; usedS3Cache: boolean; rateLimitedMsg?: string }> {
    const key = queries.join('|').toLowerCase();
    const cached = CreativeAssetIntelligenceService.sfxSearchCache.get(key);
    if (cached && Date.now() - cached.ts < SFX_CACHE_TTL_MS && cached.data.length > 0) {
      return { candidates: cached.data, usedS3Cache: false };
    }

    if (Date.now() > CreativeAssetIntelligenceService.sfxMintRateLimitedUntil) {
      const results = await provider.search({
        queries: queries.slice(0, 1),
        format: 'mp3',
        maxDurationMs: 6000,
        limit: 6,
      });
      if (results.length > 0) {
        CreativeAssetIntelligenceService.sfxSearchCache.set(key, { ts: Date.now(), data: results });
        return { candidates: results, usedS3Cache: false };
      }
      if (provider.lastRateLimitError) {
        // Pause further live SFXMint API calls for 10 minutes so we don't spam 429s
        CreativeAssetIntelligenceService.sfxMintRateLimitedUntil = Date.now() + 10 * 60 * 1000;
      }
    }

    if (hasWasabi) {
      const s3Pool = await CreativeAssetIntelligenceService.loadSfxMintObjectsFromWasabiS3();
      if (s3Pool.length > 0) {
        return {
          candidates: s3Pool,
          usedS3Cache: true,
          rateLimitedMsg:
            'SFXMint live lookup API reached HTTP 429 limit; reused verified CC0 SFXMint assets persisted in Wasabi S3.',
        };
      }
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
    elevenLabs: ElevenLabsAdapter;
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
