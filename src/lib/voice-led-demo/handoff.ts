import {
  ASPECT_RATIO_PRESETS,
  type AssetSlot,
  type ProjectAIMetadata,
  type ProjectDataV2,
  type TimelineItem,
  type TimelineLayer,
  type VideoSceneDefinition,
} from '@/lib/types';
import { TimelineNormalizer } from '@/lib/composition/normalizer';
import type { CanonicalComposition } from '@/lib/composition/types';
import type { CreativeAspectRatio } from '@/lib/creative-brain/types';
import type {
  VoiceLedDemoBuildResult,
  VoiceLedDemoSfxCue,
  VoiceLedDemoUsedStockItem,
} from './types';

export interface CollectedHandoffAssets {
  blobOrDataUrls: string[];
  externalUrls: string[];
}

const EXTERNAL_STOCK_HOST_RE =
  /https?:\/\/([^/]*\.)?(pixabay\.com|vimeocdn\.com|sfxmint\.com|unsplash\.com)/i;

export function isForbiddenRemotePlayableUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('blob:')) return true;
  if (trimmed.startsWith('/api/demo/local-asset/demo-stock-cache/')) return true;
  if (trimmed.startsWith('/api/asset-proxy')) {
    return /pixabay|vimeocdn|sfxmint|unsplash/i.test(trimmed);
  }
  return EXTERNAL_STOCK_HOST_RE.test(trimmed);
}

/**
 * Collects every playable media URL across a built demo production so the client
 * and handoff API can upload in-memory blobs and download stock media locally.
 */
export function collectHandoffMediaUrls(
  production: Pick<
    VoiceLedDemoBuildResult,
    'timelineItems' | 'masterDocument' | 'usedStockItems'
  >
): CollectedHandoffAssets {
  const blobOrData = new Set<string>();
  const external = new Set<string>();

  const register = (raw?: string | null) => {
    if (!raw || typeof raw !== 'string') return;
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (trimmed.startsWith('blob:') || trimmed.startsWith('data:')) {
      blobOrData.add(trimmed);
      return;
    }
    if (
      trimmed.startsWith('https://') ||
      trimmed.startsWith('http://') ||
      trimmed.startsWith('/api/demo/local-asset/demo-stock-cache/')
    ) {
      external.add(trimmed);
    }
  };

  const walk = (val: unknown, key?: string) => {
    if (!val) return;
    if (typeof val === 'string') {
      if (key === 'sourcePageUrl') return;
      const trimmed = val.trim();
      if (
        trimmed.startsWith('blob:') ||
        trimmed.startsWith('data:') ||
        trimmed.startsWith('/api/demo/local-asset/demo-stock-cache/') ||
        EXTERNAL_STOCK_HOST_RE.test(trimmed) ||
        /^https?:\/\/.*\.(mp4|webm|mov|mp3|wav|m4a|png|jpe?g|webp)(\?|$)/i.test(trimmed)
      ) {
        register(trimmed);
      }
      return;
    }
    if (Array.isArray(val)) {
      for (const item of val) walk(item, key);
      return;
    }
    if (typeof val === 'object') {
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        if (k === 'sourcePageUrl') continue;
        walk(v, k);
      }
    }
  };

  for (const used of production.usedStockItems || []) {
    // Prefer canonical downloadUrl as the single video download target; only download previewUrl if no downloadUrl exists.
    const primaryMedia = used.candidate?.downloadUrl || used.candidate?.previewUrl;
    if (primaryMedia) register(primaryMedia);
    if (used.candidate?.thumbnailUrl && used.candidate.thumbnailUrl !== primaryMedia) {
      register(used.candidate.thumbnailUrl);
    }
  }

  walk(production.timelineItems || []);
  walk(production.masterDocument || {});

  return {
    blobOrDataUrls: Array.from(blobOrData),
    externalUrls: Array.from(external),
  };
}

function mapUrl(url: string | undefined, urlMap: Record<string, string>): string | undefined {
  if (!url || typeof url !== 'string') return url;
  const trimmed = url.trim();
  if (!trimmed) return url;
  if (urlMap[trimmed]) return urlMap[trimmed];
  return url;
}

function deepRewriteAssetUrls<T>(root: T, urlMap: Record<string, string>): T {
  const walk = (val: any, key?: string): any => {
    if (!val) return val;
    if (typeof val === 'string') {
      if (key === 'sourcePageUrl') return val;
      const trimmed = val.trim();
      return urlMap[trimmed] ? urlMap[trimmed] : val;
    }
    if (Array.isArray(val)) {
      return val.map((item) => walk(item, key));
    }
    if (typeof val === 'object') {
      const out: Record<string, any> = {};
      for (const [k, v] of Object.entries(val)) {
        out[k] = k === 'sourcePageUrl' ? v : walk(v, k);
      }
      return out;
    }
    return val;
  };
  return walk(root);
}

function rewriteTimelineItemUrls(
  item: TimelineItem,
  urlMap: Record<string, string>,
  fallbackSceneIdByPrefix?: string
): TimelineItem {
  const cloned = deepRewriteAssetUrls(structuredClone(item), urlMap) as TimelineItem;

  if (cloned.metadata && typeof cloned.metadata === 'object') {
    const meta: Record<string, any> = { ...cloned.metadata };
    if (!meta.readinessStatus) {
      meta.readinessStatus = 'ready';
    }
    if (!cloned.sceneId && fallbackSceneIdByPrefix) {
      cloned.sceneId = fallbackSceneIdByPrefix;
    }
    cloned.metadata = meta;
  }

  return cloned;
}

export function resolvePresetIdForAspectRatio(aspectRatio: CreativeAspectRatio): string {
  if (aspectRatio === '9:16') return 'tiktok';
  if (aspectRatio === '1:1') return 'square';
  return 'youtube';
}

export function resolveDimensionsForAspectRatio(
  aspectRatio: CreativeAspectRatio
): { width: number; height: number; fps: number } {
  if (aspectRatio === '9:16') return { width: 1080, height: 1920, fps: 30 };
  if (aspectRatio === '1:1') return { width: 1080, height: 1080, fps: 30 };
  return { width: 1920, height: 1080, fps: 30 };
}

export interface StoredHandoffAssetMetadata {
  originalUrl: string;
  assetRole: 'voiceover' | 'screenshot' | 'stock_video' | 'stock_image' | 'stock_thumbnail' | 'sfx' | 'media';
  fileName: string;
  objectKey: string;
  playableUrl: string;
  s3Url?: string;
  sizeBytes: number;
  contentType: string;
  contentHash?: string;
  backend: 'object_storage' | 'local_disk_fallback';
}

export interface BuildStudioHandoffParams {
  projectId: string;
  title: string;
  aspectRatio: CreativeAspectRatio;
  timelineItems: TimelineItem[];
  scenes?: VideoSceneDefinition[];
  assetSlots?: Record<string, AssetSlot>;
  usedStockItems?: VoiceLedDemoUsedStockItem[];
  sfxCues?: VoiceLedDemoSfxCue[];
  sfxLevel?: number;
  sfxMuted?: boolean;
  segments?: VoiceLedDemoBuildResult['segments'];
  shotMetrics?: VoiceLedDemoBuildResult['shotMetrics'];
  narrationScript?: string;
  audioDurationSec?: number;
  urlMap: Record<string, string>;
  storageBackend?: 'object_storage' | 'local_disk_fallback';
  storedAssets?: StoredHandoffAssetMetadata[];
}

export interface StudioHandoffResult {
  projectDataV2: ProjectDataV2;
  canonicalComposition: CanonicalComposition;
  timelineItems: TimelineItem[];
  layers: TimelineLayer[];
  aiMetadataDelta: Partial<ProjectAIMetadata>;
  remainingForbiddenUrls: string[];
}

/**
 * Rewrites every temporary blob/stock URL to its local project asset URL and constructs
 * the exact ProjectDataV2 payload + canonical composition loaded by /studio/[id].
 */
export function buildStudioHandoffProjectData(
  params: BuildStudioHandoffParams
): StudioHandoffResult {
  const {
    projectId,
    title,
    aspectRatio,
    urlMap,
    scenes = [],
    assetSlots = {},
    usedStockItems = [],
    sfxCues = [],
    sfxLevel = 0.22,
    sfxMuted = false,
    segments = [],
    shotMetrics = [],
    narrationScript = '',
    audioDurationSec,
    storageBackend = 'object_storage',
    storedAssets = [],
  } = params;

  // Build effective urlMap, ensuring stock previewUrl shares downloadUrl's stored object if omitted separately
  const effectiveUrlMap: Record<string, string> = { ...urlMap };
  for (const used of usedStockItems) {
    const dl = used.candidate?.downloadUrl;
    const pv = used.candidate?.previewUrl;
    if (dl && pv && effectiveUrlMap[dl] && !effectiveUrlMap[pv]) {
      effectiveUrlMap[pv] = effectiveUrlMap[dl];
    }
  }
  const objectKeyByPlayableUrl = new Map<string, string>();
  for (const sa of storedAssets) {
    objectKeyByPlayableUrl.set(sa.playableUrl, sa.objectKey);
  }

  const firstSceneId = scenes[0]?.sceneId;

  const rewrittenItems = (params.timelineItems || []).map((it) => {
    const isVisualItem = it.type === 'video' || it.type === 'image' || it.type === 'scene';
    const next = rewriteTimelineItemUrls(it, effectiveUrlMap, isVisualItem ? firstSceneId : undefined);
    const primaryPlayable = next.audioUrl || next.url || '';
    const mappedKey = objectKeyByPlayableUrl.get(primaryPlayable);
    if (mappedKey) {
      next.metadata = {
        ...(next.metadata || {}),
        s3Key: mappedKey,
      };
    }
    return next;
  });

  // Partition into explicit canonical TimelineLayers for /studio/[id]
  const visualClips = rewrittenItems
    .filter((it) => it.type === 'scene' || it.type === 'video' || it.type === 'image')
    .sort((a, b) => a.start - b.start)
    .map((clip) => ({
      ...clip,
      layerIndex: 0,
      layerId: 'demo-layer-visual',
    }));

  const captionClips = rewrittenItems
    .filter((it) => it.type === 'subtitle' || it.type === 'text')
    .sort((a, b) => a.start - b.start)
    .map((clip) => ({
      ...clip,
      layerIndex: 1,
      layerId: 'demo-layer-captions',
    }));

  const voiceClips = rewrittenItems
    .filter((it) => it.type === 'voice' || it.type === 'audio' || it.type === 'music')
    .sort((a, b) => a.start - b.start)
    .map((clip) => ({
      ...clip,
      layerIndex: 0,
      layerId: 'demo-layer-voice',
    }));

  const sfxClips = rewrittenItems
    .filter((it) => it.type === 'sfx')
    .sort((a, b) => a.start - b.start)
    .map((clip) => ({
      ...clip,
      layerIndex: 1,
      layerId: 'demo-layer-sfx',
    }));

  const layers: TimelineLayer[] = [
    {
      id: 'demo-layer-visual',
      type: 'visual',
      order: 0,
      name: 'Video & Shots',
      isLocked: false,
      isVisible: true,
      clips: visualClips,
    },
    ...(captionClips.length > 0
      ? [
          {
            id: 'demo-layer-captions',
            type: 'text' as const,
            order: 1,
            name: 'Captions',
            isLocked: false,
            isVisible: true,
            clips: captionClips,
          },
        ]
      : []),
    ...(voiceClips.length > 0
      ? [
          {
            id: 'demo-layer-voice',
            type: 'audio' as const,
            order: 0,
            name: 'Voiceover',
            isLocked: false,
            isVisible: true,
            clips: voiceClips,
          },
        ]
      : []),
    ...(sfxClips.length > 0
      ? [
          {
            id: 'demo-layer-sfx',
            type: 'audio' as const,
            order: voiceClips.length > 0 ? 1 : 0,
            name: 'SFX',
            isLocked: false,
            isVisible: true,
            clips: sfxClips,
          },
        ]
      : []),
  ];

  const flatTimelineItems = [
    ...visualClips,
    ...captionClips,
    ...voiceClips,
    ...sfxClips,
  ];

  // Mark every handed-off scene ready so Studio's readiness gate passes cleanly
  const readyScenes: VideoSceneDefinition[] = scenes.map((sc) => ({
    ...structuredClone(sc),
    metadata: {
      ...(sc.metadata || {}),
      readinessStatus: 'ready',
    },
  }));

  const rewrittenSlots: Record<string, AssetSlot> = {};
  for (const [k, slot] of Object.entries(assetSlots)) {
    rewrittenSlots[k] = {
      ...structuredClone(slot),
      ...(slot.currentAssetUrl
        ? { currentAssetUrl: mapUrl(slot.currentAssetUrl, effectiveUrlMap) || slot.currentAssetUrl }
        : {}),
    };
  }

  const rewrittenUsedStock = usedStockItems.map((used) => {
    const localVideoOrImg =
      mapUrl(used.candidate?.downloadUrl, effectiveUrlMap) ||
      mapUrl(used.candidate?.previewUrl, effectiveUrlMap) ||
      used.candidate?.downloadUrl;
    const localThumb =
      mapUrl(used.candidate?.thumbnailUrl, effectiveUrlMap) ||
      mapUrl(used.candidate?.previewUrl, effectiveUrlMap) ||
      used.candidate?.thumbnailUrl;
    const objectKey = localVideoOrImg ? objectKeyByPlayableUrl.get(localVideoOrImg) : undefined;

    return {
      ...structuredClone(used),
      localAssetUrl: localVideoOrImg,
      ...(objectKey ? { objectKey } : {}),
      candidate: {
        ...used.candidate,
        downloadUrl: localVideoOrImg,
        previewUrl:
          mapUrl(used.candidate?.previewUrl, effectiveUrlMap) ||
          localVideoOrImg,
        thumbnailUrl: localThumb,
        // Preserve attribution link only in non-media field
        sourcePageUrl: used.candidate?.sourcePageUrl,
      },
    };
  });

  const activePresetId = resolvePresetIdForAspectRatio(aspectRatio);
  const dims = resolveDimensionsForAspectRatio(aspectRatio);
  const preset =
    ASPECT_RATIO_PRESETS.find((p) => p.id === activePresetId) ||
    ASPECT_RATIO_PRESETS[0];

  const canonicalComposition = TimelineNormalizer.normalize({
    projectId,
    projectName: title || 'Video Studio Project',
    timelineItems: flatTimelineItems,
    preset,
    customDimensions: { width: dims.width, height: dims.height },
    fps: dims.fps,
  });

  const projectAssetRegistry: Record<string, any> = {};
  const createdAtIso = new Date().toISOString();
  const storedObjectKeys = storedAssets.map((sa, idx) => {
    const regKey = `demo_asset_${idx}_${sa.fileName}`;
    const mediaCategory = sa.contentType.startsWith('video/')
      ? 'video'
      : sa.contentType.startsWith('audio/')
        ? 'audio'
        : 'image';
    projectAssetRegistry[regKey] = {
      contentHash: sa.contentHash || sa.fileName,
      assetId: regKey,
      name: sa.fileName,
      mimeType: sa.contentType,
      mediaCategory,
      role: sa.assetRole,
      sizeBytes: sa.sizeBytes,
      key: sa.objectKey,
      url: sa.s3Url || sa.playableUrl,
      previewUrl: sa.playableUrl,
      createdAt: createdAtIso,
      sourceOrigin: sa.assetRole.startsWith('stock_') ? 'pixabay' : 'user_upload',
    };
    return {
      assetRole: sa.assetRole,
      fileName: sa.fileName,
      objectKey: sa.objectKey,
      playableUrl: sa.playableUrl,
      ...(sa.s3Url ? { s3Url: sa.s3Url } : {}),
      sizeBytes: sa.sizeBytes,
      contentType: sa.contentType,
      backend: sa.backend,
    };
  });

  const voiceLedDemoMetadata = {
    sourceSurface: 'video_studio_demo',
    storageBackend,
    aspectRatio,
    audioDurationSec: audioDurationSec ?? canonicalComposition.durationSeconds,
    narrationScript,
    segments,
    sfxLevel,
    sfxMuted,
    sfxCues,
    usedStockItems: rewrittenUsedStock,
    shotMetrics,
    storedObjectKeys,
    canonicalComposition,
  };

  const aiMetadataDelta: Partial<ProjectAIMetadata> = {
    aspectRatio,
    ...(Object.keys(projectAssetRegistry).length > 0 ? { projectAssetRegistry } : {}),
    voiceLedDemo: voiceLedDemoMetadata,
  } as any;

  const projectDataV2: ProjectDataV2 = {
    version: 2,
    kind: 'projectData',
    schemaRevision: '2.1',
    layers,
    settings: {
      activePresetId,
    },
    scenes: readyScenes.length > 0 ? readyScenes : undefined,
    assetSlots: Object.keys(rewrittenSlots).length > 0 ? rewrittenSlots : undefined,
    aiMetadata: aiMetadataDelta as ProjectAIMetadata,
  };

  const remainingForbiddenUrls = findRemainingForbiddenUrls(projectDataV2);

  return {
    projectDataV2,
    canonicalComposition,
    timelineItems: flatTimelineItems,
    layers,
    aiMetadataDelta,
    remainingForbiddenUrls,
  };
}

/**
 * Recursively detects any external stock CDN URLs (Pixabay, Vimeocdn, SFXMint) or ephemeral
 * blob: URLs left inside playable asset fields of a persisted Studio project.
 * Non-media attribution links (`sourcePageUrl`) are excluded.
 */
export function findRemainingForbiddenUrls(root: unknown): string[] {
  const hits = new Set<string>();
  const MEDIA_KEY_RE = /^(url|audioUrl|src|mediaUrl|downloadUrl|previewUrl|thumbnailUrl|currentAssetUrl|localAssetUrl|resolvedUrl|sourceReference)$/i;

  const walk = (val: unknown, key?: string) => {
    if (!val) return;
    if (typeof val === 'string') {
      if (key === 'sourcePageUrl') return;
      if ((key && MEDIA_KEY_RE.test(key)) || (key === 'content' && isForbiddenRemotePlayableUrl(val))) {
        if (isForbiddenRemotePlayableUrl(val)) {
          hits.add(val);
        }
      }
      return;
    }
    if (Array.isArray(val)) {
      for (const item of val) walk(item, key);
      return;
    }
    if (typeof val === 'object') {
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        if (k === 'sourcePageUrl') continue;
        walk(v, k);
      }
    }
  };

  walk(root);
  return Array.from(hits);
}
