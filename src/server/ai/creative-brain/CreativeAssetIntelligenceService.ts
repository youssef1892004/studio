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
  ResolvedExternalAsset,
  ResolvedSfxTrack,
  ResolvedVoiceoverTrack,
} from '@/lib/creative-brain/compiler/types';
import { PixabayProvider } from '@/server/providers/stock/PixabayProvider';
import type { RawStockItem } from '@/server/providers/stock/IStockMediaProvider';
import { AssetRankingEngine } from '@/server/ai/editing/search/AssetRankingEngine';
import { SFXMintProvider } from '@/server/providers/sfx/SFXMintProvider';
import type { SfxCandidate } from '@/server/providers/sfx/ISfxProvider';
import { SfxRankingEngine } from '@/server/ai/editing/search/SfxRankingEngine';
import { ElevenLabsAdapter } from '@/server/adapters/ElevenLabsAdapter';
import { DeepInfraImageProvider } from '@/server/providers/image/DeepInfraImageProvider';
import { DeepInfraVisionProvider } from '@/server/providers/vision/DeepInfraVisionProvider';
import {
  synthesizeOrReuseAmbientMusicScore,
  synthesizeOrReuseCinematicSfx,
} from '@/server/audio/ProceduralAudioSynth';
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
    resolvedVoiceovers: Record<string, ResolvedVoiceoverTrack>;
    resolvedSfx: Record<string, ResolvedSfxTrack>;
    resolvedMusic?: ResolvedMusicTrack;
    processedSceneNumbers: number[];
    visualDecisions: VisualAssetProvenance[];
    sfxResolutions: SfxProvenance[];
    voiceoverResolutions: VoiceoverProvenance[];
    usedStockIds: string[];
    usedSfxIds: string[];
  };
}

export interface ResolveCreativeAssetsOptions {
  /** Optional subset of 1-based scene numbers to execute (e.g. [1, 3, 5]) */
  readonly sceneNumbers?: number[];
  readonly projectId?: string;
  readonly includeStockMedia?: boolean;
  readonly includeGeneratedVisuals?: boolean;
  readonly enableVisionCandidateAudit?: boolean;
  readonly includeSfx?: boolean;
  readonly includeBackgroundMusic?: boolean;
  readonly generateVoiceover?: boolean;
  readonly adjustDurationToVoiceover?: boolean;
  readonly voiceId?: string;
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
  readonly layerRole: 'replace_zone' | 'atmospheric_backdrop';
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

function buildArtDirectedImagePrompt(
  scene: CreativeScenePlan,
  plan: CreativeProductionPlan,
  req?: SceneRequiredAsset
): string {
  const palette = plan.creativeDirection?.colorStrategy?.palette;
  const rawGen = (req?.generationPrompt || '').trim();
  const hasUiOrTextLeak =
    /\b(terminal|monospace|command[\s-]line|cli|dashboard|ui\s*panel|code|stderr|error\s*text|prompt|text\s*box|button|window|telemetry\s*ui|graph|curve|chart|wireframe)\b/i.test(
      rawGen
    );
  const isInvalidMotionPrompt =
    rawGen.length < 18 ||
    /^(animate|typewriter|scrolling|show text|render text|draw label|display caption)/i.test(rawGen) ||
    (Boolean(scene.artDirection?.visualMetaphor) && hasUiOrTextLeak);

  const negZone = scene.artDirection?.negativeSpaceZone || 'left';
  const negativeSpaceDirective =
    negZone === 'center'
      ? 'framing the glowing focal subject subtly off-axis or soft at core to keep foreground headline crisp'
      : `leaving generous uncluttered atmospheric negative space on the ${negZone} side for clean editorial typography`;

  const metaphorOrConcept = !isInvalidMotionPrompt
    ? rawGen
    : [
        scene.artDirection?.visualMetaphor,
        scene.artDirection?.environmentSetting,
        scene.artDirection?.focalSubject,
        req?.description,
        scene.visualConcept,
      ]
        .filter((s) => Boolean(s && s.trim()))
        .slice(0, 3)
        .join(', ');

  const lighting =
    scene.artDirection?.lightingDesign ||
    scene.artDirection?.colorMoodShift ||
    plan.creativeDirection?.cinematicLanguage ||
    'dramatic volumetric studio lighting, subtle rim highlights, deep filmic contrast';

  const contrastStyle =
    plan.creativeDirection?.colorStrategy?.contrastMode === 'light'
      ? 'crisp high-key architectural daylight studio aesthetic'
      : 'moody deep obsidian film aesthetic';

  const cleanSubject = metaphorOrConcept
    .replace(/ghaymah-cli|380ms|cold_start|45s|https?:\/\/\S+/gi, '')
    .replace(/wireframe overlay|text box|callout badge|subtitle|caption/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  const colorHint = palette
    ? `color palette harmonizing deep ${palette.background} shadows with luminous ${palette.primary} and ${palette.accent} accents`
    : 'refined studio color grading';

  return `${cleanSubject}, ${contrastStyle}, ${lighting}, ${colorHint}, ${negativeSpaceDirective}, 35mm cinema lens, photorealistic materials, ultra clean commercial production still, ZERO text, ZERO letters, ZERO numbers, ZERO watermarks, ZERO UI dashboards, ZERO split screen boxes`;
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
  }> {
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

    const recommendedVoice = getRecommendedVoiceForBrief(
      `${plan.title} ${plan.creativeDirection.overallCreativeConcept}`,
      'cinematic',
      plan.language
    );
    const voiceId = options.voiceId || recommendedVoice.voiceId;

    // Pre-resolve background music track early (user upload -> deterministic ambient score synthesis)
    if (!resolvedMusic && options.includeBackgroundMusic !== false) {
      if (options.userMusicUrl) {
        resolvedMusic = {
          url: options.userMusicUrl,
          proxyUrl: toAssetProxyUrl(options.userMusicUrl),
          title: options.userMusicTitle || 'User Background Music',
          durationSec: options.userMusicDurationSec || plan.totalDurationSec,
          volume: 0.22,
          provider: 'user_upload',
        };
      } else {
        try {
          const synthMusic = await synthesizeOrReuseAmbientMusicScore({
            durationSec: plan.totalDurationSec || 30,
            moodPrompt:
              plan.audioDirection?.musicDirection?.musicPromptForSourcing ||
              plan.audioDirection?.musicDirection?.genreAndStyle ||
              plan.creativeDirection.overallCreativeConcept,
            tempoBpmRange: plan.audioDirection?.musicDirection?.tempoBpmRange,
            hasWasabi,
          });
          resolvedMusic = {
            url: synthMusic.url,
            proxyUrl: toAssetProxyUrl(synthMusic.url),
            title: synthMusic.title,
            durationSec: synthMusic.durationSec,
            volume: 0.22,
            provider: synthMusic.provider,
          };
        } catch (musicErr: any) {
          warnings.push(`Ambient score synthesis unavailable: ${musicErr?.message || musicErr}`);
        }
      }
    }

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

      // Pass 1: Bind real user assets & brand logos first
      for (const req of visualReqs) {
        if (req.matchedUserAssetId && resolvedAssets[req.matchedUserAssetId]) {
          const boundUser = resolvedAssets[req.matchedUserAssetId];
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
          const scopedLogoKey = `${scene.sceneId}::${req.assetRequirementId}`;
          resolvedAssets[scopedLogoKey] = {
            ...userLogoPoolAsset,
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
            proxyUrl: toAssetProxyUrl(userLogoPoolAsset.url),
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

        const isBrandRevealScene =
          scene.artDirection?.compositionRole === 'brand_reveal' ||
          visualReqs.some((r) => r.assetKind === 'brand_logo') ||
          scene.sceneNumber === plan.scenes.length;

        const artPrompt = buildArtDirectedImagePrompt(scene, plan, primaryNonLogoReq);
        try {
          const plate = await this.generateOrReuseArtDirectedPlate({
            imageProvider: deepInfraImage,
            prompt: artPrompt,
            aspectRatio: targetAspect,
            sceneId: scene.sceneId,
            hasWasabi,
          });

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
              ? `Reused cached FLUX.2 art-directed visual plate (${plate.width}x${plate.height})`
              : `Generated bespoke FLUX.2 art-directed visual plate (${plate.width}x${plate.height})`,
            queriesSearched: [artPrompt.slice(0, 140)],
            candidatesEvaluated: 1,
            provider: 'deepinfra_flux',
            providerAssetId: plate.hash,
            mediaType: 'image',
            title: plateAsset.title,
            s3Url: plate.url,
            proxyUrl: plateAsset.proxyUrl,
            reusedFromS3: plate.reused,
            generationCostUsd: plate.reused ? 0 : plate.costUsd,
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
            warnings.push(`Scene ${scene.sceneNumber} SFX[${cIdx}] failed: ${err?.message || err}`);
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
            const vo = await this.synthesizeOrReuseVoiceover({
              elevenLabs,
              text: narration.spokenScript.trim(),
              voiceId,
              sceneId: scene.sceneId,
              safeProjectId,
              hasWasabi,
              signal: options.signal,
            });

            resolvedVoiceovers[scene.sceneId] = {
              url: vo.url,
              proxyUrl: toAssetProxyUrl(vo.url),
              durationSec: vo.durationSec,
              voiceId,
              providerAssetId: vo.hash,
            };

            voiceoverResolutions.push({
              sceneNumber: scene.sceneNumber,
              sceneId: scene.sceneId,
              hasVoiceover: true,
              status: 'resolved',
              voiceId,
              spokenScript: narration.spokenScript,
              measuredDurationSec: vo.durationSec,
              s3Url: vo.url,
              proxyUrl: toAssetProxyUrl(vo.url),
              reusedFromS3: vo.reused,
            });
          } catch (voErr: any) {
            warnings.push(`Scene ${scene.sceneNumber} Voiceover failed: ${voErr?.message || voErr}`);
            voiceoverResolutions.push({
              sceneNumber: scene.sceneNumber,
              sceneId: scene.sceneId,
              hasVoiceover: true,
              status: 'failed',
              voiceId,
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
          resolvedVoiceovers: { ...resolvedVoiceovers },
          resolvedSfx: { ...resolvedSfx },
          resolvedMusic,
          processedSceneNumbers: Array.from(alreadyDoneScenes),
          visualDecisions: [...visualDecisions],
          sfxResolutions: [...sfxResolutions],
          voiceoverResolutions: [...voiceoverResolutions],
          usedStockIds: [...usedStockIds],
          usedSfxIds: [...usedSfxIds],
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
      resolvedVoiceovers,
      resolvedSfx,
      resolvedMusic,
      adjustDurationToVoiceover: options.adjustDurationToVoiceover !== false,
    };

    const compiledBase = SceneCompiler.compileProductionPlan(plan, compileOpts);
    const audioAudit = auditCompiledAudioComposition({
      compiledProject: compiledBase,
      plan,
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
      expectedBrandLogoUrl: userLogoAsset?.url,
      requireBrandLogoInClosingScene: Boolean(userLogoAsset?.url),
    });

    let compiledProject = compiledInitial;
    if (!preRenderReview.passed) {
      const fixed = TargetedSceneCorrector.applyDeterministicPreRenderRepairs({
        plan,
        compiledProject: compiledInitial,
        preRenderReport: preRenderReview,
        resolvedAssets,
        resolvedSceneBackdrops,
        resolvedVoiceovers,
        resolvedSfx,
        resolvedMusic,
      });
      compiledProject = fixed.compiledProject;
      preRenderReview = fixed.preRenderReport;
      for (const note of fixed.notes) {
        if (!warnings.includes(note)) warnings.push(note);
      }
    }

    for (const issue of preRenderReview.blockingIssues) {
      if (!warnings.includes(issue.message)) warnings.push(`[PreRender:${issue.code}] ${issue.message}`);
    }

    await options.onProgress?.({
      phase: 'assembled',
      completedCount: targetScenes.length,
      totalCount: targetScenes.length,
      progressPercent: 100,
      detailAr: `تم تجميع ${compiledProject.scenes.length} مشاهد وبناء المعاينة`,
      detailEn: `Assembled ${compiledProject.scenes.length} scenes and preview timeline`,
    });

    const resolutionReport: CreativeAssetResolutionReport = {
      planId: plan.planId,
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
    };

    return {
      compiledProject,
      resolutionReport,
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
    hasWasabi?: boolean;
  }): Promise<{
    url: string;
    proxyUrl: string;
    reused: boolean;
    width: number;
    height: number;
    costUsd: number;
    hash: string;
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
    const basePrompt = buildArtDirectedImagePrompt(params.scene, params.plan);
    const promptWithRepair = params.repairHint
      ? `${basePrompt}, art direction refinement: ${params.repairHint.replace(/\s+/g, ' ').trim().slice(0, 140)}`
      : basePrompt;

    const plate = await this.generateOrReuseArtDirectedPlate({
      imageProvider,
      prompt: promptWithRepair,
      aspectRatio,
      sceneId: params.variationNonce ? `${params.scene.sceneId}_${params.variationNonce}` : params.scene.sceneId,
      hasWasabi,
    });

    return {
      ...plate,
      proxyUrl: toAssetProxyUrl(plate.url),
    };
  }

  private static async generateOrReuseArtDirectedPlate(params: {
    imageProvider: DeepInfraImageProvider;
    prompt: string;
    aspectRatio: '16:9' | '9:16' | '1:1';
    sceneId: string;
    hasWasabi: boolean;
  }): Promise<{
    url: string;
    reused: boolean;
    width: number;
    height: number;
    costUsd: number;
    hash: string;
  }> {
    const hash = crypto
      .createHash('sha1')
      .update(`flux2_plate_v1|${params.aspectRatio}|${params.prompt}`)
      .digest('hex')
      .slice(0, 16);
    const key = `studio-cache/generated-plates/plate-${hash}.png`;
    const bucket = process.env.AWS_S3_BUCKET_NAME || process.env.S3_BUCKET_NAME || '';

    if (params.hasWasabi && bucket) {
      try {
        const head = await headS3Object(key, bucket);
        if (head.exists && (head.contentLength ?? 0) > 2048) {
          const dims = params.imageProvider.resolveDimensions(params.aspectRatio);
          return {
            url: `https://s3.eu-south-1.wasabisys.com/${bucket}/${key}`,
            reused: true,
            width: dims.width,
            height: dims.height,
            costUsd: 0,
            hash,
          };
        }
      } catch {}
    }

    const res = await params.imageProvider.generateImage({
      prompt: params.prompt,
      aspectRatio: params.aspectRatio,
    });

    if (params.hasWasabi && bucket) {
      const uploaded = await uploadDeterministicToS3({
        key,
        buffer: res.imageBuffer,
        contentType: res.mimeType,
        metadata: {
          provider: 'deepinfra',
          model: res.model,
          'scene-id': params.sceneId,
        },
      });
      return {
        url: uploaded.url,
        reused: uploaded.reused,
        width: res.width,
        height: res.height,
        costUsd: res.costUsd,
        hash,
      };
    }

    return {
      url: `data:${res.mimeType};base64,${res.imageBuffer.toString('base64')}`,
      reused: false,
      width: res.width,
      height: res.height,
      costUsd: res.costUsd,
      hash,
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

    // Reject semantically unrelated promo/marketing/template stock clips unless the brief explicitly requests them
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
    ];
    const intentLower = (intentText || '').toLowerCase();
    const activeNegativeTerms = PROMO_NEGATIVE_TERMS.filter((term) => !intentLower.includes(term));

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

    const MIN_STOCK_SCORE = 62;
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
    sceneId: string;
    safeProjectId: string;
    hasWasabi: boolean;
    signal?: AbortSignal;
  }): Promise<{ url: string; durationSec: number; reused: boolean; hash: string }> {
    const { elevenLabs, text, voiceId, sceneId, hasWasabi, signal } = params;
    const normalizedText = text.trim().replace(/\s+/g, ' ');
    const modelId = 'eleven_multilingual_v2';
    const hash = crypto
      .createHash('sha1')
      .update(`${voiceId}|${modelId}|${normalizedText}`)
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
          return {
            url: `https://s3.eu-south-1.wasabisys.com/${bucket}/${key}`,
            durationSec: dur,
            reused: true,
            hash,
          };
        }
      }

      const audioBuffer = await Promise.race([
        elevenLabs.generateSpeech({
          text: normalizedText,
          voiceId,
          modelId,
          signal,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`ElevenLabs timed out after ${VOICEOVER_TIMEOUT_MS}ms`)), VOICEOVER_TIMEOUT_MS)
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

      return {
        url: uploaded.url,
        durationSec,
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
