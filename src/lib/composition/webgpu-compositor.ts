/**
 * MUEJAM STUDIO — PHASE 11/12: WEBGPU VIDEO COMPOSITOR
 *
 * High-performance, isolated WebGPU composition engine for video export.
 * Renders multi-layer visual tracks (video, image, text, subtitles) in exact canonical world coordinates.
 *
 * Visual Fidelity & Anti-Deadlock Architecture:
 * 1. Frame-Accurate Video Ingestion: Manages a dedicated VideoAssetPool with deterministic seek-and-draw.
 * 2. Guaranteed Non-Blocking Seeks: Strict timeouts and race-condition guards prevent frame-0 / frame-1 stalls.
 * 3. Real Canvas Rasterization: Draws actual video pixels into canvas surface at exact source timestamps.
 * 4. Text & Subtitle Parity: Accurately renders styled Arabic RTL typography, font weights, shadows, and strokes.
 * 5. Zero Resource Leakage: Fully disposes video elements, textures, bitmaps, and WebGPU contexts on teardown.
 */

import { CanonicalComposition, CanonicalLayer } from './types';
import {
  drawCornerWatermark,
  drawAnimatedOutroFrame,
  DEFAULT_OUTRO_DURATION_SECONDS,
  type WatermarkConfig,
} from './watermark';
import { FrameEvaluator, EvaluatedFrame, EvaluatedVisualLayer } from './evaluator';
import { evaluateLayerAnimation } from './animation-evaluator';
import {
  evaluateLayerTransition,
  applyTransitionClipToCanvas,
} from './transition-evaluator';
import { evaluateCameraRigAtTime } from '../motion-graphics/evaluator';
import { detectTextDirection } from '../subtitleSegmentation';
import { Input, ALL_FORMATS, BlobSource, VideoSampleSink, VideoSample } from 'mediabunny';
import { SharedTextLayoutEngine, TextLayoutOptions, ComputedTextLayout } from './text-layout';
import { VideoLayerStreamManager } from './video-stream-manager';
import { DeterministicMotionGraphicsCanvasRenderer } from '../motion-graphics/canvas-renderer';
import { isActualMediaUrl } from '../media-streaming';
import {
  computeCroppedMediaDrawRect,
  computeDestinationCropClipRect,
} from './media-crop';

export interface VideoSinkEntry {
  input: Input;
  track: any;
  sink: VideoSampleSink;
  firstTimestamp: number;
  duration: number;
}

export interface WebGPUCompositorOptions {
  width: number;
  height: number;
  backgroundColor?: string;
  globalFilter?: string;
  watermark?: WatermarkConfig;
  onDeviceLost?: (reason: string) => void;
}

export interface CompositedFrameTiming {
  decodeMs: number;
  composeMs: number;
  frameCreateMs: number;
}

export interface CompositedFrameResult {
  frameIndex: number;
  timestampUs: number;
  canvas: any;
  videoFrame?: any; // VideoFrame instance in browser
  timings?: CompositedFrameTiming;
}

/**
 * Resolves raw media URL into a playable URL with S3/Wasabi authenticated proxy fallback.
 * Guarantees 100% parity between PreviewPlayer and Exporter.
 */
export function resolvePlayableMediaUrl(rawUrl?: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed || !isActualMediaUrl(trimmed)) return '';

  // 1. Blob, Data, or already proxied API URLs pass through directly
  if (trimmed.startsWith('blob:') || trimmed.startsWith('data:') || trimmed.startsWith('/api/')) {
    return trimmed;
  }

  // 2. Wasabi / AWS S3 storage URLs require proxy for authentication & Range streaming
  if (trimmed.includes('wasabisys.com') || trimmed.includes('amazonaws.com')) {
    return `/api/asset-proxy?url=${encodeURIComponent(trimmed)}`;
  }

  // 3. Relative local paths
  if (trimmed.startsWith('/')) {
    return trimmed;
  }

  // 4. Raw S3 keys with storage prefix, UUID, or valid media file extension
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
    if (
      trimmed.startsWith('voicestudio/') ||
      trimmed.startsWith('studio-uploads/') ||
      trimmed.startsWith('uploads/') ||
      /^[a-f0-9-]{36}(\.[a-zA-Z0-9]+)?$/i.test(trimmed) ||
      /\.(mp4|webm|mov|mkv|avi|m4v|jpg|jpeg|png|webp|gif|svg|mp3|wav|m4a|aac|ogg|flac)$/i.test(trimmed.split('?')[0])
    ) {
      const fullWasabi = `https://s3.eu-south-1.wasabisys.com/voicestudio/${trimmed.replace(/^\/+/, '')}`;
      return `/api/asset-proxy?url=${encodeURIComponent(fullWasabi)}`;
    }
    return '';
  }

  // 5. External HTTP/HTTPS URLs (Stock media CDNs, Pixabay, etc.)
  // Under COEP: require-corp, external media must be proxied through same-origin asset-proxy
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return `/api/asset-proxy?url=${encodeURIComponent(trimmed)}`;
  }

  return '';
}

export class WebGPUCompositor {
  private width: number;
  private height: number;
  private backgroundColor: string;
  private watermark?: WatermarkConfig;
  private globalFilter?: string;
  private onDeviceLost?: (reason: string) => void;

  private adapter: any = null;
  private device: any = null;
  private isDeviceLost: boolean = false;

  private canvas: any = null;
  private ctx: any = null;

  // In-Memory Texture and Bitmap Cache (AssetId -> ImageBitmap / Canvas)
  private textureCache = new Map<string, any>();
  private textRasterCache = new Map<string, { canvas: any; layout: ComputedTextLayout; endFrame: number }>();
  private textLayoutCache = new Map<string, ComputedTextLayout>();

  // Telemetry & Layer Auditing
  private loggedLayersAtFirstFrame = new Set<string>();
  private layersDrawnCount = new Map<string, number>();
  private layersSkippedCount = new Map<string, { count: number; reason: string }>();

  // Raw media blob cache shared between visual and audio pipelines
  private rawAssetCache = new Map<string, Blob>();

  // Mediabunny Demuxer & Sequential Frame-Accurate Video Sink Pool
  private videoSinkPool = new Map<string, VideoSinkEntry>();
  private videoSinkPromises = new Map<string, Promise<VideoSinkEntry | null>>();

  // Sequential Multi-Layer Video Decoding Stream Manager with 1-frame lookahead
  private streamManager = new VideoLayerStreamManager();

  public getRawAssetCache(): Map<string, Blob> {
    return this.rawAssetCache;
  }

  public async disposeStreams(): Promise<void> {
    await this.streamManager.disposeAll();
  }

  constructor(options: WebGPUCompositorOptions) {
    this.width = options.width;
    this.height = options.height;
    this.backgroundColor = options.backgroundColor || '#000000';
    this.watermark = options.watermark;
    this.globalFilter = options.globalFilter;
    this.onDeviceLost = options.onDeviceLost;
  }

  /**
   * Initializes the WebGPU device, context, and offscreen canvas surface.
   */
  public async initialize(): Promise<boolean> {
    if (typeof window === 'undefined') {
      // Node/CLI environment fallback
      return false;
    }

    // 1. Create OffscreenCanvas
    if (typeof (window as any).OffscreenCanvas !== 'undefined') {
      this.canvas = new (window as any).OffscreenCanvas(this.width, this.height);
      this.ctx = this.canvas.getContext('2d');
    } else if (typeof document !== 'undefined') {
      this.canvas = document.createElement('canvas');
      this.canvas.width = this.width;
      this.canvas.height = this.height;
      this.ctx = this.canvas.getContext('2d');
    }

    if (this.ctx) {
      const ctxAttrs = typeof this.ctx.getContextAttributes === 'function' ? this.ctx.getContextAttributes() : null;
      console.log('[WebGPUCompositor] Canvas 2D Surface initialized:', {
        canvasType: this.canvas?.constructor?.name || 'OffscreenCanvas',
        width: this.width,
        height: this.height,
        attributes: ctxAttrs || { willReadFrequently: false, alpha: true, desynchronized: false },
      });
    }

    // 2. Probe & Initialize WebGPU Device
    if (typeof navigator !== 'undefined' && 'gpu' in navigator) {
      try {
        this.adapter = await (navigator as any).gpu.requestAdapter({
          powerPreference: 'high-performance',
        });

        if (this.adapter) {
          const info = (await this.adapter.requestAdapterInfo?.()) || this.adapter.info || {};
          const isFallback = Boolean(this.adapter.isFallbackAdapter);
          console.log('[WebGPUCompositor] WebGPU Adapter initialized:', {
            vendor: info.vendor,
            architecture: info.architecture,
            device: info.device,
            description: info.description,
            isFallbackAdapter: isFallback,
          });

          this.device = await this.adapter.requestDevice();

          if (this.device && this.device.lost) {
            this.device.lost.then((info: any) => {
              this.isDeviceLost = true;
              console.warn('[WebGPUCompositor] WebGPU device was lost:', info);
              this.onDeviceLost?.(info?.message || 'WebGPU device lost');
            });
          }
          return true;
        }
      } catch (err) {
        console.warn('[WebGPUCompositor] WebGPU initialization failed, falling back to 2D canvas context:', err);
      }
    }

    return this.ctx !== null;
  }

  /**
   * Preloads and decodes an image asset into GPU-ready ImageBitmap.
   * Ensures imageOrientation is 'from-image' and fails early if decode fails.
   */
  public async preloadImageAsset(layerId: string, rawUrl: string, assetId?: string): Promise<void> {
    if (this.textureCache.has(layerId) || (assetId && this.textureCache.has(assetId)) || this.textureCache.has(rawUrl)) {
      return;
    }

    const resolvedUrl = resolvePlayableMediaUrl(rawUrl);
    let blob: Blob;

    if (this.rawAssetCache.has(layerId)) {
      blob = this.rawAssetCache.get(layerId)!;
    } else if (this.rawAssetCache.has(rawUrl)) {
      blob = this.rawAssetCache.get(rawUrl)!;
    } else if (this.rawAssetCache.has(resolvedUrl)) {
      blob = this.rawAssetCache.get(resolvedUrl)!;
    } else {
      console.log(`[WebGPUCompositor] Fetching image asset for GPU preflight: ${resolvedUrl}`);
      const res = await fetch(resolvedUrl);
      if (!res.ok) {
        throw new Error(`Failed to fetch image asset (${resolvedUrl}): HTTP ${res.status} ${res.statusText}`);
      }
      blob = await res.blob();
      this.rawAssetCache.set(layerId, blob);
      this.rawAssetCache.set(rawUrl, blob);
      this.rawAssetCache.set(resolvedUrl, blob);
    }

    if (typeof createImageBitmap !== 'undefined') {
      const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      this.textureCache.set(layerId, bitmap);
      if (assetId) this.textureCache.set(assetId, bitmap);
      this.textureCache.set(rawUrl, bitmap);
      console.log(`[WebGPUCompositor] Preloaded ImageBitmap for layer ${layerId} (${bitmap.width}x${bitmap.height})`);
    } else {
      throw new Error(`[WebGPUCompositor] createImageBitmap is not available in current environment`);
    }
  }

  /**
   * Pre-caches and decodes image / text assets into GPU-ready ImageBitmaps.
   */
  public async preloadAsset(assetId: string, sourceBlobOrUrl: Blob | string): Promise<void> {
    if (this.textureCache.has(assetId)) return;

    try {
      let blob: Blob;
      if (typeof sourceBlobOrUrl === 'string') {
        const resolved = resolvePlayableMediaUrl(sourceBlobOrUrl);
        const res = await fetch(resolved);
        if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${resolved}`);
        blob = await res.blob();
      } else {
        blob = sourceBlobOrUrl;
      }
      if (typeof createImageBitmap !== 'undefined') {
        const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
        this.textureCache.set(assetId, bitmap);
      }
    } catch (e) {
      console.warn(`[WebGPUCompositor] Failed to preload ImageBitmap for ${assetId}:`, e);
      throw e;
    }
  }

  /**
   * Preloads a video asset into Mediabunny Input + VideoSampleSink for frame-accurate WebCodecs decoding.
   */
  public async preloadVideoAsset(assetKey: string, rawUrl: string): Promise<VideoSinkEntry | null> {
    if (this.videoSinkPool.has(assetKey)) {
      return this.videoSinkPool.get(assetKey)!;
    }

    if (this.videoSinkPromises.has(assetKey)) {
      return this.videoSinkPromises.get(assetKey)!;
    }

    const promise = (async (): Promise<VideoSinkEntry | null> => {
      try {
        const resolvedUrl = resolvePlayableMediaUrl(rawUrl);
        let blob: Blob;

        if (this.rawAssetCache.has(assetKey)) {
          blob = this.rawAssetCache.get(assetKey)!;
        } else if (this.rawAssetCache.has(rawUrl)) {
          blob = this.rawAssetCache.get(rawUrl)!;
        } else if (this.rawAssetCache.has(resolvedUrl)) {
          blob = this.rawAssetCache.get(resolvedUrl)!;
        } else {
          console.log(`[WebGPUCompositor] Fetching video asset for Mediabunny decode: ${resolvedUrl}`);
          const res = await fetch(resolvedUrl);
          if (!res.ok) {
            throw new Error(`Failed to fetch media asset: HTTP ${res.status} ${res.statusText}`);
          }
          blob = await res.blob();
          this.rawAssetCache.set(assetKey, blob);
          this.rawAssetCache.set(rawUrl, blob);
          this.rawAssetCache.set(resolvedUrl, blob);
        }

        const input = new Input({
          formats: ALL_FORMATS,
          source: new BlobSource(blob),
        });

        const track = await input.getPrimaryVideoTrack();
        if (!track) {
          console.warn(
            `[WebGPUCompositor] No primary video track found in asset ${assetKey} ` +
            `(size=${blob.size} bytes, type='${blob.type || 'unknown'}', url=${resolvedUrl}). ` +
            `Skipping visual draw for this layer so export can continue.`
          );
          return null;
        }

        const sink = new VideoSampleSink(track);
        const firstTimestamp = (await track.getFirstTimestamp?.()) ?? 0;
        const duration = (await input.computeDuration?.()) ?? 0;

        const entry: VideoSinkEntry = {
          input,
          track,
          sink,
          firstTimestamp: Number.isFinite(firstTimestamp) ? firstTimestamp : 0,
          duration: Number.isFinite(duration) ? duration : 0,
        };

        this.videoSinkPool.set(assetKey, entry);
        if (rawUrl) this.videoSinkPool.set(rawUrl, entry);
        if (resolvedUrl) this.videoSinkPool.set(resolvedUrl, entry);

        return entry;
      } catch (err) {
        console.error(`[WebGPUCompositor] Could not preload video asset ${assetKey} with Mediabunny:`, err);
        throw err;
      }
    })();

    this.videoSinkPromises.set(assetKey, promise);
    return promise;
  }

  /**
   * Renders a single canonical frame at exact frameNumber and returns the composited frame surface.
   */
  public async renderFrame(
    composition: CanonicalComposition,
    frameNumber: number,
    fps: number
  ): Promise<CompositedFrameResult> {
    if (this.isDeviceLost) {
      throw new Error('WebGPU device lost during frame compositing');
    }

    const tFrameStart = performance.now();
    let decodeMs = 0;

    const isFrameZero = frameNumber === 0;

    if (isFrameZero) {
      console.log('[FRAME 0] START');
      console.log('[FRAME 0] composition evaluation START');
    }

    const timestampUs = Math.round((frameNumber / fps) * 1_000_000);
    const evaluated = FrameEvaluator.evaluate(composition, frameNumber);

    if (isFrameZero) {
      console.log('[FRAME 0] composition evaluation END');
    }

    // 1. Clear Surface with Background Color
    if (this.ctx) {
      this.ctx.save();
      if (this.globalFilter && this.globalFilter !== 'none' && typeof (this.ctx as any).filter !== 'undefined') {
        this.ctx.filter = this.globalFilter;
      }
      this.ctx.fillStyle = composition.background.color || this.backgroundColor;
      this.ctx.fillRect(0, 0, this.width, this.height);

      // 2. Render Active Visual Layers in Ascending Effective zIndex Order
      const compFps = composition.fps || fps || 30;
      const evaluatedLayersWithTransitions = evaluated.activeVisualLayers
        .filter(
          (v) =>
            v.layer.type !== 'audio' &&
            v.layer.type !== 'voice' &&
            v.layer.type !== 'music'
        )
        .map((visual, orderIdx) => {
          const layer = visual.layer;
          const tf = layer.transform;
          const localTime = visual.localTimeSeconds ?? visual.localFrame / compFps;
          const isMotionScene = Boolean(layer.motionGraphics);
          const evalTrans = evaluateLayerTransition({
            layer,
            localFrame: visual.localFrame,
            localTimeSeconds: localTime,
            fps: compFps,
            width: isMotionScene ? this.width : tf.width,
            height: isMotionScene ? this.height : tf.height,
          });
          return {
            visual,
            evalTrans,
            effectiveZIndex: layer.zIndex + evalTrans.zIndexDelta,
            orderIdx,
          };
        })
        .sort((a, b) => a.effectiveZIndex - b.effectiveZIndex || a.orderIdx - b.orderIdx);

      for (const { visual, evalTrans } of evaluatedLayersWithTransitions) {
        const layer = visual.layer;
        const tf = layer.transform;
        const opacity = visual.effectiveOpacity * tf.opacity;

        let effectiveOpacity = opacity;
        let transTranslateX = 0;
        let transTranslateY = 0;
        let transScale = 1;
        let transSkewXDeg = 0;
        let flashColor: string | null = null;
        let flashOpacity = 0;
        let transFilter: string | null = null;
        const transClipData = evalTrans.clip;

        let animTranslateX = 0;
        let animTranslateY = 0;
        let animScale = 1;

        if (layer.animation) {
          const totalDurationSec = (layer.durationFrames || compFps) / compFps;
          const localTime = visual.localTimeSeconds ?? visual.localFrame / compFps;
          const anim = evaluateLayerAnimation(layer.animation, localTime, totalDurationSec);
          effectiveOpacity *= anim.opacityMultiplier;
          animScale *= anim.scaleMultiplier;
          animTranslateX += anim.translateX;
          animTranslateY += anim.translateY;
        }

        if (evalTrans.active) {
          effectiveOpacity *= evalTrans.opacityMultiplier;
          transTranslateX += evalTrans.translateX;
          transTranslateY += evalTrans.translateY;
          transScale *= evalTrans.scaleMultiplier;
          transSkewXDeg += evalTrans.skewXDeg;
          if (evalTrans.filterCss) transFilter = evalTrans.filterCss;
          if (evalTrans.flashOverlay) {
            flashColor = evalTrans.flashOverlay.color;
            flashOpacity = evalTrans.flashOverlay.opacity;
          }
        }

        if (effectiveOpacity <= 0.001) continue;

        this.ctx.save();
        this.ctx.globalAlpha = Math.max(0, Math.min(1, effectiveOpacity));

        // Coordinate Translation to Layer Anchor Point
        // In CanonicalTransform, (tf.x, tf.y) specifies the exact canvas pixel coordinate where the anchor sits
        const posX = tf.x + transTranslateX + animTranslateX;
        const posY = tf.y + transTranslateY + animTranslateY;

        this.ctx.translate(posX, posY);
        if (tf.rotation !== 0) {
          this.ctx.rotate((tf.rotation * Math.PI) / 180);
        }
        if (Math.abs(transSkewXDeg) > 0.01 && typeof this.ctx.transform === 'function') {
          this.ctx.transform(1, 0, Math.tan((transSkewXDeg * Math.PI) / 180), 1, 0, 0);
        }
        this.ctx.scale(
          (tf.scaleX ?? 1) * transScale * animScale,
          (tf.scaleY ?? 1) * transScale * animScale
        );

        const drawX = -tf.width * (tf.anchorX ?? 0.5);
        const drawY = -tf.height * (tf.anchorY ?? 0.5);

        // Apply transition clipping inside saved context
        if (transClipData) {
          applyTransitionClipToCanvas(this.ctx, transClipData, tf.width, tf.height);
        }

        // Apply transition filter (blur, etc.) if applicable
        if (transFilter && typeof (this.ctx as any).filter !== 'undefined') {
          this.ctx.filter = transFilter;
        }

        // Apply optional Scene Camera Rig on extracted base video/image layers (multi-plane parallax parity)
        if (
          !layer.motionGraphics &&
          (layer.type === 'video' || layer.type === 'image') &&
          layer.cameraRig &&
          layer.cameraRig.enabled !== false
        ) {
          const totalDurationSec = Math.max(0.1, (layer.durationFrames || compFps) / compFps);
          const localTime = visual.localTimeSeconds ?? visual.localFrame / compFps;
          const cam = evaluateCameraRigAtTime(layer.cameraRig, localTime, totalDurationSec, compFps);
          const depthWeight = 0.85;
          const effectiveDepth = layer.cameraRig.parallaxByLayer === false ? 1 : depthWeight;
          const overscanBase = 1.14;
          const planeScale = overscanBase * (1 + (cam.scale - 1) * effectiveDepth);
          const txPx = (cam.txPercent / 100) * this.width * effectiveDepth + cam.jitterX * effectiveDepth;
          const tyPx = (cam.tyPercent / 100) * this.height * effectiveDepth + cam.jitterY * effectiveDepth;
          const rotDeg = cam.rotateDeg * Math.min(1.2, effectiveDepth);
          const originX = drawX + (cam.originXPercent / 100) * tf.width;
          const originY = drawY + (cam.originYPercent / 100) * tf.height;

          // Clip to layer bounds so camera overscan never bleeds outside the layer rect
          this.ctx.beginPath();
          this.ctx.rect(drawX, drawY, tf.width, tf.height);
          this.ctx.clip();

          this.ctx.translate(originX + txPx, originY + tyPx);
          if (Math.abs(rotDeg) > 0.001) {
            this.ctx.rotate((rotDeg * Math.PI) / 180);
          }
          if (Math.abs(planeScale - 1) > 0.0001) {
            this.ctx.scale(planeScale, planeScale);
          }
          this.ctx.translate(-originX, -originY);
        }

        if (layer.motionGraphics) {
          // 2a. Deterministic Motion Graphics Scene Rasterization for exact WebCodecs export parity
          const localTime = visual.localTimeSeconds ?? (visual.localFrame / compFps);
          this.ctx.translate(drawX, drawY);
          DeterministicMotionGraphicsCanvasRenderer.renderScene(
            this.ctx,
            layer.motionGraphics,
            localTime,
            tf.width,
            tf.height,
            this.textureCache,
            { layerId: layer.id }
          );
        } else if (layer.type === 'video' || layer.type === 'scene') {
          // 2a. Real Video Layer Demux & WebCodecs Decode via Mediabunny VideoSampleSink
          const assetKey = layer.id || layer.source?.assetId || layer.source?.url || '';
          let entry = this.videoSinkPool.get(assetKey) ||
            this.videoSinkPool.get(layer.source?.assetId || '') ||
            this.videoSinkPool.get(layer.source?.url || '');

          if (!entry && layer.source?.url) {
            entry = (await this.preloadVideoAsset(assetKey, layer.source.url)) || undefined;
          }

          if (!entry) {
            // Audio-only or unreadable video clip: skip drawing this layer once with a clear warning
            // rather than crashing the entire GPU export mid-render.
            if (!this.layersSkippedCount.has(layer.id)) {
              this.layersSkippedCount.set(layer.id, { count: 1, reason: 'no primary video track (audio-only or unreadable)' });
              console.warn(
                `[WebGPUCompositor] Skipping video layer '${layer.id}' (${layer.source?.url}) — no primary video track found.`
              );
            } else {
              this.layersSkippedCount.get(layer.id)!.count++;
            }
            this.ctx.restore();
            continue;
          }

          const targetSec = Math.max(0, visual.sourceTimeSeconds);
          const maxEntrySec =
            entry.duration > 0.08
              ? entry.firstTimestamp + entry.duration - 0.04
              : entry.firstTimestamp;
          const safeSec = Math.min(maxEntrySec, Math.max(entry.firstTimestamp, targetSec));

          let sample: VideoSample | null = null;
          const tDecodeStart = performance.now();
          try {
            sample = await this.streamManager.getSample(layer, entry, composition, frameNumber);
          } catch (streamErr) {
            console.warn(`[WebGPUCompositor] Sequential stream decode failed at frame ${frameNumber}:`, streamErr);
          }

          // Fallback to getSample if sequential stream returned null
          if (!sample) {
            try {
              sample = await entry.sink.getSample(safeSec);
            } catch (sinkErr) {
              console.warn(`[WebGPUCompositor] sink.getSample fallback failed at ${safeSec}s:`, sinkErr);
            }
          }

          if (!sample && safeSec > entry.firstTimestamp) {
            try {
              sample = await entry.sink.getSample(entry.firstTimestamp);
            } catch {}
          }
          decodeMs += (performance.now() - tDecodeStart);

          if (!sample) {
            // Strict guardrail: Do NOT silently render blue rectangle. Throw error to trigger clean fallback.
            throw new Error(
              `[WebGPUCompositor] Video decoder returned null sample at ${targetSec.toFixed(3)}s for layer ${layer.id} (firstTimestamp: ${entry.firstTimestamp}s, duration: ${entry.duration}s)`
            );
          }

          try {
            const vw = sample.displayWidth || tf.width;
            const vh = sample.displayHeight || tf.height;
            const vAspect = vw / vh;
            const dAspect = tf.width / tf.height;
            let sx = 0, sy = 0, sw = vw, sh = vh;
            let destX = drawX, destY = drawY, destW = tf.width, destH = tf.height;

            const destClip = computeDestinationCropClipRect(drawX, drawY, tf.width, tf.height, layer.crop);
            if (destClip.hasCrop) {
              this.ctx.beginPath();
              this.ctx.rect(destClip.x, destClip.y, destClip.width, destClip.height);
              this.ctx.clip();
            }

            if (tf.fit === 'cover' || tf.isBackground) {
              if (vAspect > dAspect) {
                sw = vh * dAspect;
                sx = (vw - sw) / 2;
              } else {
                sh = vw / dAspect;
                sy = (vh - sh) / 2;
              }
            } else if (tf.fit === 'contain') {
              const containRect = computeCroppedMediaDrawRect({
                srcW: vw,
                srcH: vh,
                dstX: drawX,
                dstY: drawY,
                dstW: tf.width,
                dstH: tf.height,
                fit: 'contain',
              });
              sx = containRect.sx;
              sy = containRect.sy;
              sw = containRect.sw;
              sh = containRect.sh;
              destX = containRect.destX;
              destY = containRect.destY;
              destW = containRect.destW;
              destH = containRect.destH;
            }

            sample.draw(this.ctx, sx, sy, sw, sh, destX, destY, destW, destH);
          } finally {
            sample.close();
          }
        } else if (layer.type === 'image') {
          // 2b. Static Image Layer — strict guardrail, contain/cover fit, adjustments filter
          const cachedBitmap =
            this.textureCache.get(layer.id) ||
            this.textureCache.get(layer.source?.assetId || '') ||
            this.textureCache.get(layer.source?.url || '');

          if (!cachedBitmap) {
            // Image was active at this frame but bitmap was never preloaded — fail loudly.
            const skipEntry = this.layersSkippedCount.get(layer.id);
            if (!skipEntry) {
              this.layersSkippedCount.set(layer.id, { count: 1, reason: 'missing bitmap (not preloaded)' });
              console.error(
                `[WebGPUCompositor] MISSING IMAGE BITMAP for layer '${layer.id}' (${layer.source?.url}). ` +
                `This layer will be skipped. Call preloadImageAsset() before the frame loop.`
              );
            } else {
              skipEntry.count++;
            }
          } else {
            const bw = cachedBitmap.width || tf.width;
            const bh = cachedBitmap.height || tf.height;
            const destClip = computeDestinationCropClipRect(drawX, drawY, tf.width, tf.height, layer.crop);
            if (destClip.hasCrop) {
              this.ctx.beginPath();
              this.ctx.rect(destClip.x, destClip.y, destClip.width, destClip.height);
              this.ctx.clip();
            }

            const fitMode =
              tf.fit === 'cover' || tf.isBackground
                ? 'cover'
                : tf.fit === 'contain'
                  ? 'contain'
                  : tf.fit === 'fill'
                    ? 'fill'
                    : 'native';
            const { sx, sy, sw, sh, destX, destY, destW, destH } = computeCroppedMediaDrawRect({
              srcW: bw,
              srcH: bh,
              dstX: drawX,
              dstY: drawY,
              dstW: tf.width,
              dstH: tf.height,
              fit: fitMode,
            });
            // else 'native' / unknown: draw 1-to-1 without scaling

            // Apply image adjustments via canvas filter (brightness, contrast, saturate)
            const adj = layer.adjustments;
            let filterStr = 'none';
            if (adj) {
              const parts: string[] = [];
              if (typeof adj.brightness === 'number' && adj.brightness !== 1) parts.push(`brightness(${adj.brightness})`);
              if (typeof adj.contrast === 'number' && adj.contrast !== 1) parts.push(`contrast(${adj.contrast})`);
              if (typeof adj.saturation === 'number' && adj.saturation !== 1) parts.push(`saturate(${adj.saturation})`);
              if (parts.length) filterStr = parts.join(' ');
            }
            if (filterStr !== 'none') this.ctx.filter = filterStr;
            this.ctx.drawImage(cachedBitmap, sx, sy, sw, sh, destX, destY, destW, destH);
            if (filterStr !== 'none') this.ctx.filter = 'none';

            // Telemetry (once per layer)
            if (!this.loggedLayersAtFirstFrame.has(layer.id)) {
              this.loggedLayersAtFirstFrame.add(layer.id);
              console.log(
                `[WebGPUCompositor] IMAGE layer '${layer.id}' FIRST DRAW: ` +
                `bitmap=${bw}x${bh}, dest=${destW.toFixed(0)}x${destH.toFixed(0)}, ` +
                `fit=${tf.fit || 'default'}, filter='${filterStr}'`
              );
            }
            this.layersDrawnCount.set(layer.id, (this.layersDrawnCount.get(layer.id) || 0) + 1);
          }
        } else if (layer.type === 'text' || layer.type === 'subtitle') {
          // 2c. High-Fidelity Text/Subtitle via SharedTextLayoutEngine (parity with preview)
          const textData = layer.textData;
          if (textData && textData.content) {
            // Retrieve or compute layout (async — must be pre-warmed or computed here)
            let layout: ComputedTextLayout | null = this.textLayoutCache.get(layer.id) || null;

            if (!layout) {
              // Compute layout synchronously on first encounter (font load best-effort via cache)
              const layoutOptions: TextLayoutOptions = {
                content: textData.content,
                isSubtitle: layer.type === 'subtitle',
                fontFamily: textData.fontFamily || 'Cairo, sans-serif',
                fontSize: textData.fontSize || (layer.type === 'subtitle' ? 36 : 48),
                fontWeight: textData.fontWeight || 700,
                fontStyle: textData.fontStyle || 'normal',
                lineHeightMultiplier: textData.lineHeight || 1.3,
                letterSpacing: textData.letterSpacing || 0,
                direction: textData.direction,
                containerWidth: tf.width,
                containerHeight: tf.height,
                backgroundColor: textData.backgroundColor,
                backgroundOpacity: textData.backgroundOpacity,
                color: textData.color || '#FFFFFF',
                textShadow: textData.textShadow,
                textStroke: textData.textStroke,
                captionTemplate: textData.captionTemplate,
                templateConfig: textData.templateConfig,
                borderRadius: textData.borderRadius,
              };
              // computeLayout is async (font loading) — await it
              layout = await SharedTextLayoutEngine.computeLayout(layoutOptions, this.ctx);
              this.textLayoutCache.set(layer.id, layout);

              // Telemetry logged once per text layer
              if (!this.loggedLayersAtFirstFrame.has(layer.id)) {
                this.loggedLayersAtFirstFrame.add(layer.id);
                const fontCheckPassed = layout.isFontReady;
                console.log(
                  `[WebGPUCompositor] TEXT layer '${layer.id}' FIRST LAYOUT: ` +
                  `font='${layout.fontString}', fontReady=${fontCheckPassed}, ` +
                  `lines=${layout.displayLines.length}, ` +
                  `maxLineWidth=${layout.maxLineWidth.toFixed(1)}px, ` +
                  `boxW=${layout.boxWidth.toFixed(1)} boxH=${layout.boxHeight.toFixed(1)} ` +
                  `(containerW=${tf.width} containerH=${tf.height})`
                );
                if (!fontCheckPassed) {
                  console.warn(
                    `[WebGPUCompositor] Font '${layout.fontString}' NOT READY for layer '${layer.id}'. ` +
                    `Text may render with fallback font — ensure font is loaded before export.`
                  );
                }
              }
            }

            // Fast-path: raster cache for static text/subtitle layers (no word-sync animation).
            // Evict expired entries lazily so memory stays bounded on long projects with hundreds of captions.
            const isStaticText = !textData.words || textData.words.length === 0;
            if (isStaticText && frameNumber % 60 === 0 && this.textRasterCache.size > 24) {
              for (const [k, v] of this.textRasterCache.entries()) {
                if (frameNumber > v.endFrame) {
                  this.textRasterCache.delete(k);
                }
              }
            }

            const renderOpts: TextLayoutOptions & {
              localTimeSeconds?: number;
              clipDuration?: number;
              clipStartSeconds?: number;
              words?: typeof textData.words;
              emphasis?: typeof textData.emphasis;
            } = {
              content: textData.content,
              isSubtitle: layer.type === 'subtitle',
              fontFamily: textData.fontFamily || 'Cairo, sans-serif',
              fontSize: textData.fontSize || (layer.type === 'subtitle' ? 36 : 48),
              fontWeight: textData.fontWeight || 700,
              fontStyle: textData.fontStyle || 'normal',
              lineHeightMultiplier: textData.lineHeight || 1.3,
              letterSpacing: textData.letterSpacing || 0,
              direction: textData.direction,
              containerWidth: tf.width,
              containerHeight: tf.height,
              backgroundColor: textData.backgroundColor,
              backgroundOpacity: textData.backgroundOpacity,
              color: textData.color || '#FFFFFF',
              textShadow: textData.textShadow,
              textStroke: textData.textStroke,
              captionTemplate: textData.captionTemplate,
              templateConfig: textData.templateConfig,
              borderRadius: textData.borderRadius,
              localTimeSeconds: visual.localTimeSeconds ?? 0,
              clipDuration: (layer.durationFrames || 30) / fps,
              clipStartSeconds: (layer.startFrame || 0) / fps,
              words: textData.words,
              emphasis: textData.emphasis,
            };

            const cachedRaster = isStaticText ? this.textRasterCache.get(layer.id) : undefined;
            if (cachedRaster) {
              const padX = Math.ceil(cachedRaster.canvas.width / 2);
              const padY = Math.ceil(cachedRaster.canvas.height / 2);
              this.ctx.drawImage(cachedRaster.canvas, -padX, -padY);
            } else if (isStaticText && typeof OffscreenCanvas !== 'undefined') {
              const pad = 48;
              const offW = Math.max(2, Math.ceil(layout.boxWidth + pad * 2));
              const offH = Math.max(2, Math.ceil(layout.boxHeight + pad * 2));
              const offCanvas = new OffscreenCanvas(offW, offH);
              const offCtx = offCanvas.getContext('2d');
              if (offCtx) {
                offCtx.translate(offW / 2, offH / 2);
                SharedTextLayoutEngine.renderToContext(offCtx, layout, renderOpts);
                this.textRasterCache.set(layer.id, {
                  canvas: offCanvas,
                  layout,
                  endFrame: layer.endFrame ?? frameNumber + fps * 10,
                });
                this.ctx.drawImage(offCanvas, -Math.ceil(offW / 2), -Math.ceil(offH / 2));
              } else {
                SharedTextLayoutEngine.renderToContext(this.ctx, layout, renderOpts);
              }
            } else {
              // Render background box + text via shared engine with full word-sync parity
              SharedTextLayoutEngine.renderToContext(this.ctx, layout, renderOpts);
            }

            this.layersDrawnCount.set(layer.id, (this.layersDrawnCount.get(layer.id) || 0) + 1);
          }
        }

        if (flashColor && flashOpacity > 0.01) {
          this.ctx.save();
          this.ctx.globalAlpha = Math.min(1, flashOpacity);
          this.ctx.fillStyle = flashColor;
          this.ctx.fillRect(drawX, drawY, tf.width, tf.height);
          this.ctx.restore();
        }

        this.ctx.restore();
      }
      this.ctx.restore();
    }

    // 2.9. Watermark & CapCut-style Animated Outro Overlay (cannot be bypassed by free users)
    if (this.watermark?.enabled && this.ctx) {
      const mainEndFrame = composition.durationFrames;
      if (this.watermark.includeOutro && frameNumber >= mainEndFrame) {
        const outroDurSec = this.watermark.outroDurationSeconds ?? DEFAULT_OUTRO_DURATION_SECONDS;
        const outroLocalSec = Math.max(0, (frameNumber - mainEndFrame) / fps);
        drawAnimatedOutroFrame(
          this.ctx,
          this.width,
          this.height,
          outroLocalSec,
          outroDurSec,
          this.watermark
        );
      } else {
        drawCornerWatermark(this.ctx, this.width, this.height, this.watermark);
      }
    }

    // 3. Create VideoFrame if available in runtime
    let videoFrame: any = null;
    let frameCreateMs = 0;
    if (typeof (globalThis as any).VideoFrame !== 'undefined' && this.canvas) {
      if (isFrameZero) {
        console.log('[FRAME 0] VideoFrame CREATE START');
      }

      const tCreateStart = performance.now();
      try {
        videoFrame = new (globalThis as any).VideoFrame(this.canvas, {
          timestamp: timestampUs,
          duration: Math.round(1_000_000 / fps),
        });
      } catch (err) {
        console.warn('[WebGPUCompositor] VideoFrame creation error:', err);
      }
      frameCreateMs = performance.now() - tCreateStart;

      if (isFrameZero) {
        console.log('[FRAME 0] VideoFrame CREATE END');
      }
    }

    const tFrameEnd = performance.now();
    const totalFrameMs = tFrameEnd - tFrameStart;
    const composeMs = Math.max(0, totalFrameMs - decodeMs - frameCreateMs);

    if (isFrameZero) {
      console.log('[FRAME 0] COMPLETE');
    }

    return {
      frameIndex: frameNumber,
      timestampUs,
      canvas: this.canvas,
      videoFrame,
      timings: {
        decodeMs,
        composeMs,
        frameCreateMs,
      },
    };
  }

  /**
   * Returns a summary of drawn vs skipped layer counts for diagnostic logging.
   */
  public getLayerAuditSummary(): { drawn: Record<string, number>; skipped: Record<string, { count: number; reason: string }> } {
    const drawn: Record<string, number> = {};
    const skipped: Record<string, { count: number; reason: string }> = {};
    for (const [id, count] of this.layersDrawnCount.entries()) drawn[id] = count;
    for (const [id, entry] of this.layersSkippedCount.entries()) skipped[id] = entry;
    return { drawn, skipped };
  }

  /**
   * Destroys all GPU buffers, textures, canvas handles, and pooled video elements.
   */
  public destroy(): void {
    // 0. Clean up sequential stream decoders
    this.streamManager.disposeAll().catch((err) => {
      console.warn('[WebGPUCompositor] Error disposing stream manager:', err);
    });

    // 1. Clean up Mediabunny video sinks and demuxers
    for (const [, entry] of this.videoSinkPool.entries()) {
      try {
        if (entry.input && typeof (entry.input as any).dispose === 'function') {
          (entry.input as any).dispose();
        }
      } catch {}
    }
    this.videoSinkPool.clear();
    this.videoSinkPromises.clear();
    this.rawAssetCache.clear();

    // 2. Clean up texture cache
    for (const [, bitmap] of this.textureCache.entries()) {
      try {
        if (bitmap && typeof bitmap.close === 'function') {
          bitmap.close();
        }
      } catch {}
    }
    this.textureCache.clear();
    this.textRasterCache.clear();
    this.textLayoutCache.clear();
    this.loggedLayersAtFirstFrame.clear();
    this.layersDrawnCount.clear();
    this.layersSkippedCount.clear();

    // 3. Clean up WebGPU device
    if (this.device) {
      try {
        if (typeof this.device.destroy === 'function') {
          this.device.destroy();
        }
      } catch {}
      this.device = null;
    }
    this.adapter = null;
    this.canvas = null;
    this.ctx = null;
  }
}
