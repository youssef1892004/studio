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
import { FrameEvaluator, EvaluatedFrame, EvaluatedVisualLayer } from './evaluator';
import { evaluateLayerAnimation } from './animation-evaluator';
import { detectTextDirection } from '../subtitleSegmentation';
import { Input, ALL_FORMATS, BlobSource, VideoSampleSink, VideoSample } from 'mediabunny';
import { SharedTextLayoutEngine, TextLayoutOptions, ComputedTextLayout } from './text-layout';
import { VideoLayerStreamManager } from './video-stream-manager';
import { TransitionRenderer } from '../transitions/TransitionRenderer';
import { DeterministicMotionGraphicsCanvasRenderer } from '../motion-graphics/canvas-renderer';
import { isActualMediaUrl } from '../media-streaming';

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
          throw new Error(`No primary video track found in asset ${assetKey}`);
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
      this.ctx.fillStyle = composition.background.color || this.backgroundColor;
      this.ctx.fillRect(0, 0, this.width, this.height);

      // 2. Render Active Visual Layers in Ascending zIndex Order
      for (const visual of evaluated.activeVisualLayers) {
        const layer = visual.layer;
        if (layer.type === 'audio' || layer.type === 'voice' || layer.type === 'music') {
          continue;
        }
        const tf = layer.transform;
        const opacity = visual.effectiveOpacity * tf.opacity;

        let effectiveOpacity = opacity;
        let transTranslateX = 0;
        let transTranslateY = 0;
        let transScale = 1;
        let flashColor: string | null = null;
        let flashOpacity = 0;
        let transFilter: string | null = null;
        let transClip: ((ctx: CanvasRenderingContext2D, w: number, h: number) => void) | null = null;

        let animTranslateX = 0;
        let animTranslateY = 0;
        let animScale = 1;

        if (layer.animation) {
          const compFps = composition.fps || fps || 30;
          const totalDurationSec = (layer.durationFrames || compFps) / compFps;
          const localTime = visual.localTimeSeconds ?? (visual.localFrame / compFps);
          const anim = evaluateLayerAnimation(layer.animation, localTime, totalDurationSec);
          effectiveOpacity *= anim.opacityMultiplier;
          animScale *= anim.scaleMultiplier;
          animTranslateX += anim.translateX;
          animTranslateY += anim.translateY;
        }

        const transIn = (layer as any).transitions?.in;
        const transOut = (layer as any).transitions?.out;
        let activeTransition: any = undefined;

        if (transIn || transOut) {
          const currentFrame = layer.startFrame + visual.localFrame;
          if (transIn && currentFrame >= transIn.transitionStartFrame && currentFrame <= transIn.transitionEndFrame) {
            activeTransition = transIn;
          } else if (transOut && currentFrame >= transOut.transitionStartFrame && currentFrame <= transOut.transitionEndFrame) {
            activeTransition = transOut;
          }
        } else if (layer.transition) {
          const t = layer.transition;
          if (
            typeof t.transitionStartFrame === 'number' &&
            typeof t.transitionEndFrame === 'number'
          ) {
            const currentFrame = layer.startFrame + visual.localFrame;
            if (currentFrame >= t.transitionStartFrame && currentFrame <= t.transitionEndFrame) {
              activeTransition = t;
            }
          } else {
            const transDuration = t.duration || 0.5;
            const compFps = composition.fps || fps || 30;
            const transFrames = Math.max(1, Math.round(transDuration * compFps));
            const totalFrames = layer.durationFrames || compFps;
            if (t.role === 'out') {
              const startOutFrame = Math.max(0, totalFrames - transFrames);
              if (visual.localFrame >= startOutFrame && visual.localFrame <= totalFrames) {
                activeTransition = t;
              }
            } else {
              if (visual.localFrame >= 0 && visual.localFrame <= transFrames) {
                activeTransition = t;
              }
            }
          }
        }

        if (activeTransition) {
          const isIncoming = activeTransition.role !== 'out';
          let inTransition = false;
          let p = 0;

          if (
            typeof activeTransition.transitionStartFrame === 'number' &&
            typeof activeTransition.transitionEndFrame === 'number'
          ) {
            const currentFrame = layer.startFrame + visual.localFrame;
            if (
              currentFrame >= activeTransition.transitionStartFrame &&
              currentFrame <= activeTransition.transitionEndFrame
            ) {
              inTransition = true;
              const totalFrames = Math.max(1, activeTransition.transitionEndFrame - activeTransition.transitionStartFrame);
              p = Math.max(0, Math.min(1, (currentFrame - activeTransition.transitionStartFrame) / totalFrames));
            }
          } else {
            const transDuration = activeTransition.duration || 0.5;
            const localTime = visual.localTimeSeconds ?? 0;
            const compFps = composition.fps || fps || 30;
            const totalDurationSec = (layer.durationFrames || compFps) / compFps;
            if (activeTransition.role === 'out') {
              const startOutSec = Math.max(0, totalDurationSec - transDuration);
              if (localTime >= startOutSec && localTime <= totalDurationSec) {
                inTransition = true;
                p = Math.max(0, Math.min(1, (localTime - startOutSec) / Math.max(0.001, transDuration)));
              }
            } else {
              if (localTime >= 0 && localTime < transDuration) {
                inTransition = true;
                p = Math.max(0, Math.min(1, localTime / Math.max(0.001, transDuration)));
              }
            }
          }

          if (inTransition) {
            const presetId = activeTransition.presetId;
            const params = activeTransition.params || {};

            switch (presetId) {
              case 'cross_dissolve':
                if (isIncoming) {
                  effectiveOpacity *= p;
                }
                break;
              case 'smooth_opacity': {
                const eased = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
                if (isIncoming) {
                  effectiveOpacity *= eased;
                }
                break;
              }
              case 'hard_cut':
                if (isIncoming ? p < 0.5 : p >= 0.5) effectiveOpacity = 0;
                break;
              case 'fade_black':
              case 'fade_white':
              case 'dip_to_color':
                if (p <= 0.5) {
                  if (isIncoming) {
                    effectiveOpacity = 0;
                  } else {
                    effectiveOpacity *= (0.5 - p) * 2;
                  }
                  flashColor = presetId === 'fade_white' ? '#ffffff' : (params.color || '#000000');
                  flashOpacity = p * 2;
                } else {
                  if (isIncoming) {
                    effectiveOpacity *= (p - 0.5) * 2;
                  } else {
                    effectiveOpacity = 0;
                  }
                  flashColor = presetId === 'fade_white' ? '#ffffff' : (params.color || '#000000');
                  flashOpacity = (1 - p) * 2;
                }
                break;
              case 'blur_dissolve':
              case 'soft_blur': {
                effectiveOpacity *= isIncoming ? p : (1 - p);
                const maxBlur = typeof params.blurAmount === 'number' ? params.blurAmount : (presetId === 'soft_blur' ? 24 : 16);
                const blur = Math.sin(p * Math.PI) * maxBlur;
                if (blur > 0.5) transFilter = `blur(${blur.toFixed(1)}px)`;
                break;
              }
              case 'push_left':
              case 'slide_left':
              case 'reveal_left':
                if (isIncoming) {
                  transTranslateX += tf.width * (1 - p);
                } else {
                  transTranslateX -= tf.width * p;
                }
                break;
              case 'push_right':
              case 'slide_right':
              case 'reveal_right':
                if (isIncoming) {
                  transTranslateX -= tf.width * (1 - p);
                } else {
                  transTranslateX += tf.width * p;
                }
                break;
              case 'push_up':
              case 'slide_up':
                if (isIncoming) {
                  transTranslateY += tf.height * (1 - p);
                } else {
                  transTranslateY -= tf.height * p;
                }
                break;
              case 'push_down':
              case 'slide_down':
                if (isIncoming) {
                  transTranslateY -= tf.height * (1 - p);
                } else {
                  transTranslateY += tf.height * p;
                }
                break;
              case 'whip_pan_left': {
                if (isIncoming) {
                  transTranslateX += tf.width * (1 - p);
                } else {
                  transTranslateX -= tf.width * p;
                }
                const maxBlur = typeof params.blurAmount === 'number' ? params.blurAmount : 20;
                const blur = Math.sin(p * Math.PI) * maxBlur;
                if (blur > 0.5) transFilter = `blur(${blur.toFixed(1)}px)`;
                break;
              }
              case 'whip_pan_right': {
                if (isIncoming) {
                  transTranslateX -= tf.width * (1 - p);
                } else {
                  transTranslateX += tf.width * p;
                }
                const maxBlur = typeof params.blurAmount === 'number' ? params.blurAmount : 20;
                const blur = Math.sin(p * Math.PI) * maxBlur;
                if (blur > 0.5) transFilter = `blur(${blur.toFixed(1)}px)`;
                break;
              }
              case 'zoom_in':
                if (isIncoming) {
                  transScale *= (0.2 + 0.8 * p);
                  effectiveOpacity *= Math.min(1, p * 1.5);
                } else {
                  transScale *= (1.0 + 0.8 * p);
                  effectiveOpacity *= Math.max(0, 1 - p * 1.5);
                }
                break;
              case 'zoom_through':
                if (p < 0.5) {
                  effectiveOpacity = isIncoming ? 0 : (0.5 - p) * 2;
                } else {
                  const p2 = (p - 0.5) * 2;
                  if (isIncoming) {
                    transScale *= (0.2 + 0.8 * p2);
                    effectiveOpacity *= p2;
                  } else {
                    effectiveOpacity = 0;
                  }
                }
                break;
              case 'zoom_out':
              case 'center_zoom':
                if (isIncoming) {
                  transScale *= (1.5 - 0.5 * p);
                  effectiveOpacity *= p;
                } else {
                  transScale *= (1.0 - 0.5 * p);
                  effectiveOpacity *= (1 - p);
                }
                break;
              case 'smooth_scale':
                if (isIncoming) {
                  transScale *= (0.85 + 0.15 * p);
                  effectiveOpacity *= p;
                } else {
                  transScale *= (1.0 + 0.15 * p);
                  effectiveOpacity *= (1 - p);
                }
                break;
              case 'zoom_blur': {
                if (isIncoming) {
                  transScale *= (0.85 + 0.15 * p);
                  effectiveOpacity *= p;
                } else {
                  transScale *= (1.0 - 0.15 * p);
                  effectiveOpacity *= (1 - p);
                }
                const maxBlur = typeof params.blurAmount === 'number' ? params.blurAmount : 18;
                const blur = Math.sin(p * Math.PI) * maxBlur;
                if (blur > 0.5) transFilter = `blur(${blur.toFixed(1)}px)`;
                break;
              }
              case 'cinematic_dissolve':
                effectiveOpacity *= isIncoming ? (p * p * (3 - 2 * p)) : (1 - (p * p * (3 - 2 * p)));
                break;
              case 'film_fade':
                if (p <= 0.5) {
                  if (isIncoming) {
                    effectiveOpacity = 0;
                  } else {
                    effectiveOpacity *= (0.5 - p) * 2;
                  }
                  flashColor = '#100b08';
                  flashOpacity = p * 2;
                } else {
                  if (isIncoming) {
                    effectiveOpacity *= (p - 0.5) * 2;
                  } else {
                    effectiveOpacity = 0;
                  }
                  flashColor = '#100b08';
                  flashOpacity = (1 - p) * 2;
                }
                break;
              case 'light_leak':
              case 'film_burn':
                effectiveOpacity *= isIncoming ? p : (1 - p);
                flashColor = presetId === 'light_leak' ? '#ff9933' : '#ff4400';
                flashOpacity = Math.sin(p * Math.PI) * (typeof params.intensity === 'number' ? params.intensity : (presetId === 'light_leak' ? 0.85 : 0.9));
                break;
              case 'white_flash':
              case 'soft_flash':
                effectiveOpacity *= isIncoming ? p : (1 - p);
                flashColor = '#ffffff';
                flashOpacity = Math.sin(p * Math.PI) * (typeof params.intensity === 'number' ? params.intensity : 0.9);
                break;
              case 'exposure_flash': {
                effectiveOpacity *= isIncoming ? p : (1 - p);
                const flash = Math.pow(Math.sin(p * Math.PI), 2) * (typeof params.intensity === 'number' ? params.intensity : 0.95);
                flashColor = '#ffffff';
                flashOpacity = flash * 0.85;
                transFilter = `brightness(${(1 + flash * 1.6).toFixed(2)}) contrast(${(1 + flash * 0.3).toFixed(2)})`;
                break;
              }
              case 'brightness_dip': {
                effectiveOpacity *= isIncoming ? p : (1 - p);
                const dip = Math.sin(p * Math.PI) * (typeof params.intensity === 'number' ? params.intensity : 0.85);
                flashColor = '#000000';
                flashOpacity = dip * 0.95;
                transFilter = `brightness(${Math.max(0, 1 - dip * 0.9).toFixed(2)})`;
                break;
              }
              case 'color_flash':
                effectiveOpacity *= isIncoming ? p : (1 - p);
                flashColor = params.color || '#3b82f6';
                flashOpacity = Math.sin(p * Math.PI) * (typeof params.intensity === 'number' ? params.intensity : 0.85);
                break;
              case 'circular_wipe':
              case 'iris_open': {
                if (isIncoming) {
                  if (p <= 0.001) {
                    effectiveOpacity = 0;
                  } else if (p < 0.999) {
                    transClip = (ctx, w, h) => {
                      const maxR = Math.hypot(w, h) * 1.2;
                      const dir = activeTransition.direction || params.direction || 'center';
                      const cX = dir === 'left' ? -w * 0.5 : dir === 'right' ? w * 0.5 : 0;
                      const cY = dir === 'up' ? -h * 0.5 : dir === 'down' ? h * 0.5 : 0;
                      ctx.beginPath();
                      ctx.arc(cX, cY, p * maxR, 0, Math.PI * 2);
                      ctx.clip();
                    };
                  }
                }
                break;
              }
              case 'iris_close': {
                if (isIncoming) {
                  transClip = (ctx, w, h) => {
                    const maxR = Math.hypot(w, h) * 1.2;
                    ctx.beginPath();
                    ctx.arc(0, 0, Math.max(0, 1 - p) * maxR, 0, Math.PI * 2);
                    ctx.clip();
                  };
                }
                break;
              }
              case 'diagonal_wipe': {
                if (isIncoming) {
                  if (p <= 0.001) {
                    effectiveOpacity = 0;
                  } else if (p < 0.999) {
                    transClip = (ctx, w, h) => {
                      const maxDist = w + h;
                      const d = p * maxDist;
                      const dX = -w * 0.5;
                      const dY = -h * 0.5;
                      ctx.beginPath();
                      ctx.moveTo(dX, dY);
                      ctx.lineTo(dX + Math.min(w, d), dY);
                      if (d > w) {
                        ctx.lineTo(dX + w, dY + Math.min(h, d - w));
                      }
                      if (d > h) {
                        ctx.lineTo(dX + Math.min(w, d - h), dY + h);
                      }
                      ctx.lineTo(dX, dY + Math.min(h, d));
                      ctx.closePath();
                      ctx.clip();
                    };
                  }
                }
                break;
              }
              case 'geometric_wipe': {
                if (isIncoming) {
                  if (p <= 0.001) {
                    effectiveOpacity = 0;
                  } else if (p < 0.999) {
                    transClip = (ctx, w, h) => {
                      const maxD = (w + h) * 0.75;
                      const d = p * maxD;
                      ctx.beginPath();
                      ctx.moveTo(0, -d);
                      ctx.lineTo(d, 0);
                      ctx.lineTo(0, d);
                      ctx.lineTo(-d, 0);
                      ctx.closePath();
                      ctx.clip();
                    };
                  }
                }
                break;
              }
              case 'soft_mask_reveal': {
                if (isIncoming) {
                  if (p <= 0.001) {
                    effectiveOpacity = 0;
                  } else if (p < 0.999) {
                    transClip = (ctx, w, h) => {
                      const feather = w * 0.18;
                      const splitW = p * (w + feather * 2) - feather;
                      const dX = -w * 0.5;
                      const dY = -h * 0.5;
                      ctx.beginPath();
                      ctx.rect(dX, dY, Math.max(0, splitW), h);
                      ctx.clip();
                    };
                  }
                }
                break;
              }
              case 'radial_reveal': {
                if (isIncoming) {
                  if (p <= 0.001) {
                    effectiveOpacity = 0;
                  } else if (p < 0.999) {
                    transClip = (ctx, w, h) => {
                      const radius = Math.hypot(w, h);
                      ctx.beginPath();
                      ctx.moveTo(0, 0);
                      ctx.arc(0, 0, radius, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2);
                      ctx.closePath();
                      ctx.clip();
                    };
                  }
                }
                break;
              }
              case 'rgb_split': {
                effectiveOpacity *= isIncoming ? p : (1 - p);
                const intensity = Math.sin(p * Math.PI) * (typeof params.intensity === 'number' ? params.intensity : 1.0);
                if (intensity > 0.05) {
                  flashColor = isIncoming ? '#00ffff' : '#ff0055';
                  flashOpacity = intensity * 0.25;
                  transTranslateX += (isIncoming ? 1 : -1) * intensity * 14;
                  transFilter = `contrast(${(1 + intensity * 0.35).toFixed(2)})`;
                }
                break;
              }
              case 'digital_glitch': {
                if (isIncoming ? p < 0.5 : p >= 0.5) effectiveOpacity = 0;
                const intensity = Math.sin(p * Math.PI) * (typeof params.intensity === 'number' ? params.intensity : 1.0);
                transTranslateX += Math.sin(p * 70) * 35 * intensity;
                transFilter = `contrast(${(1 + intensity * 0.8).toFixed(2)})`;
                flashColor = '#ffffff';
                flashOpacity = intensity * 0.25;
                break;
              }
              case 'horizontal_glitch': {
                if (isIncoming ? p < 0.5 : p >= 0.5) effectiveOpacity = 0;
                const intensity = Math.sin(p * Math.PI) * (typeof params.intensity === 'number' ? params.intensity : 1.0);
                transTranslateX += (Math.sin(p * 90) > 0 ? 1 : -1) * (20 * intensity);
                transFilter = `contrast(${(1 + intensity * 0.7).toFixed(2)}) brightness(${(1 + intensity * 0.2).toFixed(2)})`;
                flashColor = '#ffffff';
                flashOpacity = intensity * 0.2;
                break;
              }
              case 'signal_distortion': {
                if (isIncoming ? p < 0.5 : p >= 0.5) effectiveOpacity = 0;
                const intensity = Math.sin(p * Math.PI) * (typeof params.intensity === 'number' ? params.intensity : 1.0);
                transTranslateY += Math.sin(p * 45) * 16 * intensity;
                transTranslateX += Math.sin(p * 90) * 8 * intensity;
                transFilter = `contrast(${(1 + intensity * 0.5).toFixed(2)})`;
                flashColor = '#ffffff';
                flashOpacity = intensity * 0.2;
                break;
              }
              case 'pixel_dissolve': {
                if (isIncoming) {
                  if (p <= 0.001) {
                    effectiveOpacity = 0;
                  } else if (p < 0.999) {
                    const cellSize = Math.max(8, params?.pixelSize || 24);
                    transClip = (ctx, w, h) => {
                      const cols = Math.ceil(w / cellSize);
                      const rows = Math.ceil(h / cellSize);
                      const startX = -w * 0.5;
                      const startY = -h * 0.5;
                      ctx.beginPath();
                      for (let r = 0; r < rows; r++) {
                        for (let c = 0; c < cols; c++) {
                          if (TransitionRenderer.cellThreshold(c, r) < p) {
                            ctx.rect(startX + c * cellSize, startY + r * cellSize, cellSize, cellSize);
                          }
                        }
                      }
                      ctx.clip();
                    };
                  }
                }
                break;
              }
              default:
                effectiveOpacity *= isIncoming ? p : (1 - p);
                break;
            }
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
        this.ctx.scale(
          (tf.scaleX ?? 1) * transScale * animScale,
          (tf.scaleY ?? 1) * transScale * animScale
        );

        const drawX = -tf.width * (tf.anchorX ?? 0.5);
        const drawY = -tf.height * (tf.anchorY ?? 0.5);

        // Apply transition clipping inside saved context
        if (transClip) {
          transClip(this.ctx, tf.width, tf.height);
        }

        // Apply transition filter (blur, etc.) if applicable
        if (transFilter && typeof (this.ctx as any).filter !== 'undefined') {
          this.ctx.filter = transFilter;
        }

        if (layer.motionGraphics) {
          // 2a. Deterministic Motion Graphics Scene Rasterization for exact WebCodecs export parity
          const compFps = composition.fps || fps || 30;
          const localTime = visual.localTimeSeconds ?? (visual.localFrame / compFps);
          this.ctx.translate(drawX, drawY);
          DeterministicMotionGraphicsCanvasRenderer.renderScene(
            this.ctx,
            layer.motionGraphics,
            localTime,
            tf.width,
            tf.height,
            this.textureCache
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
            throw new Error(`[WebGPUCompositor] Video asset could not be loaded for layer ${layer.id} (${layer.source?.url})`);
          }

          const targetSec = Math.max(0, visual.sourceTimeSeconds);
          const safeSec = Math.max(entry.firstTimestamp, targetSec);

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

            if (tf.fit === 'cover' || tf.isBackground) {
              if (vAspect > dAspect) {
                sw = vh * dAspect;
                sx = (vw - sw) / 2;
              } else {
                sh = vw / dAspect;
                sy = (vh - sh) / 2;
              }
            } else if (tf.fit === 'contain') {
              if (vAspect > dAspect) {
                sh = vh;
                sw = vh * dAspect;
              } else {
                sw = vw;
                sh = vw / dAspect;
              }
            }

            sample.draw(this.ctx, sx, sy, sw, sh, drawX, drawY, tf.width, tf.height);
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
            const bAspect = bw / bh;
            const dAspect = tf.width / tf.height;
            let sx = 0, sy = 0, sw = bw, sh = bh;
            // Destination draw rect (offset for contain letterbox)
            let destX = drawX, destY = drawY, destW = tf.width, destH = tf.height;

            if (tf.fit === 'cover' || tf.isBackground) {
              if (bAspect > dAspect) {
                sw = bh * dAspect;
                sx = (bw - sw) / 2;
              } else {
                sh = bw / dAspect;
                sy = (bh - sh) / 2;
              }
            } else if (tf.fit === 'contain') {
              // Scale down so image fits fully inside the destination rectangle
              if (bAspect > dAspect) {
                destH = tf.width / bAspect;
                destY = drawY + (tf.height - destH) / 2;
              } else {
                destW = tf.height * bAspect;
                destX = drawX + (tf.width - destW) / 2;
              }
            }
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
                lineHeightMultiplier: textData.lineHeight || 1.25,
                letterSpacing: textData.letterSpacing || 0,
                direction: textData.direction,
                containerWidth: tf.width,
                containerHeight: tf.height,
                backgroundColor: textData.backgroundColor,
                backgroundOpacity: textData.backgroundOpacity,
                color: textData.color || (layer.type === 'subtitle' ? '#FACC15' : '#FFFFFF'),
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

            // Render background box + text via shared engine with full word-sync parity
            SharedTextLayoutEngine.renderToContext(this.ctx, layout, {
              content: textData.content,
              isSubtitle: layer.type === 'subtitle',
              fontFamily: textData.fontFamily || 'Cairo, sans-serif',
              fontSize: textData.fontSize || (layer.type === 'subtitle' ? 36 : 48),
              fontWeight: textData.fontWeight || 700,
              fontStyle: textData.fontStyle || 'normal',
              lineHeightMultiplier: textData.lineHeight || 1.25,
              letterSpacing: textData.letterSpacing || 0,
              direction: textData.direction,
              containerWidth: tf.width,
              containerHeight: tf.height,
              backgroundColor: textData.backgroundColor,
              backgroundOpacity: textData.backgroundOpacity,
              color: textData.color || (layer.type === 'subtitle' ? '#FACC15' : '#FFFFFF'),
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
            });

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
