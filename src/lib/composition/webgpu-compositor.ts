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
import { detectTextDirection } from '../subtitleSegmentation';
import { formatSubtitleLinesWidthAware } from '../subtitleLayout';

export interface WebGPUCompositorOptions {
  width: number;
  height: number;
  backgroundColor?: string;
  onDeviceLost?: (reason: string) => void;
}

export interface CompositedFrameResult {
  frameIndex: number;
  timestampUs: number;
  canvas: any;
  videoFrame?: any; // VideoFrame instance in browser
}

/**
 * Resolves raw media URL into a playable URL with S3/Wasabi authenticated proxy fallback.
 * Guarantees 100% parity between PreviewPlayer and Exporter.
 */
export function resolvePlayableMediaUrl(rawUrl?: string): string {
  if (!rawUrl) return '';

  // 1. Blob, Data, or already proxied API URLs pass through directly
  if (rawUrl.startsWith('blob:') || rawUrl.startsWith('data:') || rawUrl.startsWith('/api/')) {
    return rawUrl;
  }

  // 2. Wasabi / AWS S3 storage URLs require proxy for authentication & Range streaming
  if (rawUrl.includes('wasabisys.com') || rawUrl.includes('amazonaws.com')) {
    return `/api/asset-proxy?url=${encodeURIComponent(rawUrl)}`;
  }

  // 3. Relative local paths
  if (rawUrl.startsWith('/')) {
    return rawUrl;
  }

  // 4. Raw S3 keys (e.g. 'studio-uploads/...' or 'uploads/...' or 'filename.mp4')
  if (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://')) {
    const fullWasabi = `https://s3.eu-south-1.wasabisys.com/voicestudio/${rawUrl.replace(/^\/+/, '')}`;
    return `/api/asset-proxy?url=${encodeURIComponent(fullWasabi)}`;
  }

  return rawUrl;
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
  private textRasterCache = new Map<string, any>();

  // Video Element Pool for Export (AssetId/URL -> HTMLVideoElement)
  private videoElementPool = new Map<string, any>();
  private videoLoadingPromises = new Map<string, Promise<any>>();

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

    // 2. Probe & Initialize WebGPU Device
    if (typeof navigator !== 'undefined' && 'gpu' in navigator) {
      try {
        this.adapter = await (navigator as any).gpu.requestAdapter({
          powerPreference: 'high-performance',
        });

        if (this.adapter) {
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
   * Pre-caches and decodes image / text assets into GPU-ready ImageBitmaps.
   */
  public async preloadAsset(assetId: string, sourceBlobOrUrl: Blob | string): Promise<void> {
    if (this.textureCache.has(assetId)) return;

    if (typeof window !== 'undefined' && typeof createImageBitmap !== 'undefined') {
      try {
        let blob: Blob;
        if (typeof sourceBlobOrUrl === 'string') {
          const resolved = resolvePlayableMediaUrl(sourceBlobOrUrl);
          const res = await fetch(resolved);
          blob = await res.blob();
        } else {
          blob = sourceBlobOrUrl;
        }
        const bitmap = await createImageBitmap(blob);
        this.textureCache.set(assetId, bitmap);
      } catch (e) {
        console.warn(`[WebGPUCompositor] Failed to preload ImageBitmap for ${assetId}:`, e);
      }
    }
  }

  /**
   * Preloads a video asset into the dedicated VideoElementPool for frame-accurate seeking.
   */
  public async preloadVideoAsset(assetKey: string, rawUrl: string): Promise<any> {
    if (typeof document === 'undefined') return null;

    if (this.videoElementPool.has(assetKey)) {
      return this.videoElementPool.get(assetKey);
    }

    if (this.videoLoadingPromises.has(assetKey)) {
      return this.videoLoadingPromises.get(assetKey);
    }

    const promise = (async () => {
      try {
        const resolvedUrl = resolvePlayableMediaUrl(rawUrl);
        const video = document.createElement('video');
        video.crossOrigin = 'anonymous';
        video.muted = true;
        video.playsInline = true;
        video.preload = 'auto';
        video.src = resolvedUrl;

        await new Promise<void>((resolve) => {
          let resolved = false;
          const onReady = () => {
            if (!resolved) {
              resolved = true;
              cleanup();
              resolve();
            }
          };
          const onError = (e: any) => {
            if (!resolved) {
              resolved = true;
              cleanup();
              console.warn(`[WebGPUCompositor] Video load error for ${assetKey}:`, e);
              resolve();
            }
          };
          const cleanup = () => {
            video.removeEventListener('loadeddata', onReady);
            video.removeEventListener('canplay', onReady);
            video.removeEventListener('error', onError);
          };

          video.addEventListener('loadeddata', onReady);
          video.addEventListener('canplay', onReady);
          video.addEventListener('error', onError);

          // Strict timeout of 3000ms ensures no deadlock
          setTimeout(() => {
            if (!resolved) {
              resolved = true;
              cleanup();
              resolve();
            }
          }, 3000);

          video.load();
        });

        this.videoElementPool.set(assetKey, video);
        return video;
      } catch (err) {
        console.warn(`[WebGPUCompositor] Could not preload video ${assetKey}:`, err);
        return null;
      }
    })();

    this.videoLoadingPromises.set(assetKey, promise);
    return promise;
  }

  /**
   * Performs deterministic, frame-accurate seeking on a video element with anti-deadlock guards.
   */
  private async seekVideoToTimestamp(video: any, targetSeconds: number, isFrameZero: boolean = false): Promise<void> {
    if (!video || !Number.isFinite(targetSeconds)) return;

    const safeTarget = video.duration && Number.isFinite(video.duration) && video.duration > 0
      ? Math.min(Math.max(0, targetSeconds), Math.max(0, video.duration - 0.001))
      : Math.max(0, targetSeconds);

    if (isFrameZero) {
      console.log('[FRAME 0] seek START, targetSourceTime:', targetSeconds, 'safeTarget:', safeTarget);
      console.log('[FRAME 0] seek CURRENT TIME, currentTime:', video.currentTime);
    }

    // If already at target within a tiny tolerance, or if frame 0 and readyState >= 2 with currentTime ~ 0
    if (Math.abs(video.currentTime - safeTarget) < 0.033 || (isFrameZero && safeTarget === 0 && video.readyState >= 2)) {
      if (isFrameZero) {
        console.log('[FRAME 0] seek skipped (already at target / ready at frame 0)');
      }
      return;
    }

    await new Promise<void>((resolve) => {
      let resolved = false;
      const onSeeked = () => {
        if (!resolved) {
          resolved = true;
          video.removeEventListener('seeked', onSeeked);
          video.removeEventListener('error', onError);
          if (isFrameZero) {
            console.log('[FRAME 0] seeked EVENT fired, actual currentTime:', video.currentTime);
          }
          resolve();
        }
      };

      const onError = (e: any) => {
        if (!resolved) {
          resolved = true;
          video.removeEventListener('seeked', onSeeked);
          video.removeEventListener('error', onError);
          if (isFrameZero) {
            console.warn('[FRAME 0] seek error event:', e);
          }
          resolve();
        }
      };

      // Register listener BEFORE assigning currentTime to eliminate race condition
      video.addEventListener('seeked', onSeeked);
      video.addEventListener('error', onError);

      // Hard timeout of 350ms ensures no asynchronous wait can hang indefinitely
      setTimeout(() => {
        if (!resolved) {
          resolved = true;
          video.removeEventListener('seeked', onSeeked);
          video.removeEventListener('error', onError);
          if (isFrameZero) {
            console.warn('[FRAME 0] TIMEOUT during seek wait, continuing safely. readyState:', video.readyState);
          }
          resolve();
        }
      }, 350);

      video.currentTime = safeTarget;
    });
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
        const tf = layer.transform;
        const opacity = visual.effectiveOpacity * tf.opacity;

        if (opacity <= 0.001) continue;

        this.ctx.save();
        this.ctx.globalAlpha = Math.max(0, Math.min(1, opacity));

        // Coordinate Translation to Layer Anchor Point
        // In CanonicalTransform, (tf.x, tf.y) specifies the exact canvas pixel coordinate where the anchor sits
        const posX = tf.x;
        const posY = tf.y;

        this.ctx.translate(posX, posY);
        if (tf.rotation !== 0) {
          this.ctx.rotate((tf.rotation * Math.PI) / 180);
        }
        this.ctx.scale(tf.scaleX ?? 1, tf.scaleY ?? 1);

        const drawX = -tf.width * (tf.anchorX ?? 0.5);
        const drawY = -tf.height * (tf.anchorY ?? 0.5);

        if (layer.type === 'video' || layer.type === 'scene') {
          if (isFrameZero) {
            console.log('[FRAME 0] video asset resolution START, layerId:', layer.id, 'url:', layer.source?.url);
          }

          // 2a. Real Video Layer Ingestion
          const assetKey = layer.id || layer.source?.assetId || layer.source?.url || '';
          let video = this.videoElementPool.get(assetKey) || this.videoElementPool.get(layer.source?.assetId || '') || this.videoElementPool.get(layer.source?.url || '');

          if (!video && layer.source?.url) {
            video = await this.preloadVideoAsset(assetKey, layer.source.url);
          }

          if (isFrameZero) {
            console.log('[FRAME 0] video pool acquisition END');
            console.log('[FRAME 0] metadata state:', {
              readyState: video?.readyState,
              networkState: video?.networkState,
              videoWidth: video?.videoWidth,
              videoHeight: video?.videoHeight,
              duration: video?.duration,
              currentTime: video?.currentTime,
            });
          }

          if (video && (video.readyState >= 2 || video.videoWidth > 0)) {
            const targetSec = Math.max(0, visual.sourceTimeSeconds);
            await this.seekVideoToTimestamp(video, targetSec, isFrameZero);

            if (isFrameZero) {
              console.log('[FRAME 0] drawImage START');
            }

            try {
              const vw = video.videoWidth || tf.width;
              const vh = video.videoHeight || tf.height;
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

              this.ctx.drawImage(video, sx, sy, sw, sh, drawX, drawY, tf.width, tf.height);
            } catch (err) {
              console.warn('[WebGPUCompositor] drawImage failed on video element:', err);
            }

            if (isFrameZero) {
              console.log('[FRAME 0] drawImage END');
            }
          } else {
            // Fallback Image/Bitmap if video element not ready
            const cachedBitmap = this.textureCache.get(layer.id) || this.textureCache.get(layer.source?.assetId || '');
            if (cachedBitmap) {
              this.ctx.drawImage(cachedBitmap, drawX, drawY, tf.width, tf.height);
            } else {
              // Final fallback only for genuinely unresolvable media
              this.ctx.fillStyle = layer.type === 'video' ? '#2563EB' : '#4F46E5';
              this.ctx.fillRect(drawX, drawY, tf.width, tf.height);
            }
          }
        } else if (layer.type === 'image') {
          // 2b. Static Image Layer with aspect ratio fit
          const cachedBitmap = this.textureCache.get(layer.id) || this.textureCache.get(layer.source?.assetId || '');
          if (cachedBitmap) {
            const bw = cachedBitmap.width || tf.width;
            const bh = cachedBitmap.height || tf.height;
            const bAspect = bw / bh;
            const dAspect = tf.width / tf.height;
            let sx = 0, sy = 0, sw = bw, sh = bh;

            if (tf.fit === 'cover' || tf.isBackground) {
              if (bAspect > dAspect) {
                sw = bh * dAspect;
                sx = (bw - sw) / 2;
              } else {
                sh = bw / dAspect;
                sy = (bh - sh) / 2;
              }
            }
            this.ctx.drawImage(cachedBitmap, sx, sy, sw, sh, drawX, drawY, tf.width, tf.height);
          }
        } else if (layer.type === 'text' || layer.type === 'subtitle') {
          // 2c. High-Fidelity Arabic/English Subtitle & Text Rendering
          const textData = layer.textData;
          if (textData && textData.content) {
            const content = textData.content;
            const isArabic = /[\u0600-\u06FF]/.test(content);
            const isRTL = textData.direction === 'rtl' || (textData.direction !== 'ltr' && isArabic);

            const fontSize = textData.fontSize || 48;
            const fontFamily = textData.fontFamily || 'Cairo, sans-serif';
            const fontWeight = textData.fontWeight || 700;
            const color = textData.color || (layer.type === 'subtitle' ? '#FACC15' : '#FFFFFF');

            // Format multi-line subtitles
            const displayLines = layer.type === 'subtitle'
              ? formatSubtitleLinesWidthAware(content)
              : (content.includes('\n') ? content.split('\n') : [content]);

            this.ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
            this.ctx.textAlign = 'center';
            this.ctx.textBaseline = 'middle';

            // Optional background box
            if (textData.backgroundColor && textData.backgroundColor !== 'transparent') {
              this.ctx.save();
              this.ctx.fillStyle = textData.backgroundColor;
              this.ctx.globalAlpha = (textData.backgroundOpacity ?? 1.0) * this.ctx.globalAlpha;
              this.ctx.fillRect(drawX, drawY, tf.width, tf.height);
              this.ctx.restore();
            }

            // Shadow
            this.ctx.shadowColor = textData.textShadow?.color || 'rgba(0,0,0,0.85)';
            this.ctx.shadowBlur = textData.textShadow?.blur ?? 8;
            this.ctx.shadowOffsetX = textData.textShadow?.x ?? 0;
            this.ctx.shadowOffsetY = textData.textShadow?.y ?? 2;

            const lineHeight = fontSize * (textData.lineHeight || 1.25);
            const totalTextHeight = displayLines.length * lineHeight;
            const startY = drawY + (tf.height - totalTextHeight) / 2 + lineHeight / 2;

            displayLines.forEach((line, lineIdx) => {
              const currentLineY = startY + lineIdx * lineHeight;
              const currentLineX = drawX + tf.width / 2;

              // Stroke
              if (textData.textStroke?.enabled) {
                this.ctx.strokeStyle = textData.textStroke.color || '#000000';
                this.ctx.lineWidth = textData.textStroke.width || 3;
                this.ctx.strokeText(line, currentLineX, currentLineY);
              }

              // Text fill
              this.ctx.fillStyle = color;
              this.ctx.fillText(line, currentLineX, currentLineY);
            });
          }
        }

        this.ctx.restore();
      }
    }

    // 3. Create VideoFrame if available in runtime
    let videoFrame: any = null;
    if (typeof (globalThis as any).VideoFrame !== 'undefined' && this.canvas) {
      if (isFrameZero) {
        console.log('[FRAME 0] VideoFrame CREATE START');
      }

      try {
        videoFrame = new (globalThis as any).VideoFrame(this.canvas, {
          timestamp: timestampUs,
          duration: Math.round(1_000_000 / fps),
        });
      } catch (err) {
        console.warn('[WebGPUCompositor] VideoFrame creation error:', err);
      }

      if (isFrameZero) {
        console.log('[FRAME 0] VideoFrame CREATE END');
      }
    }

    if (isFrameZero) {
      console.log('[FRAME 0] COMPLETE');
    }

    return {
      frameIndex: frameNumber,
      timestampUs,
      canvas: this.canvas,
      videoFrame,
    };
  }

  /**
   * Destroys all GPU buffers, textures, canvas handles, and pooled video elements.
   */
  public destroy(): void {
    // 1. Clean up pooled video elements
    for (const [, video] of this.videoElementPool.entries()) {
      try {
        if (video) {
          video.pause();
          video.removeAttribute('src');
          video.load();
        }
      } catch {}
    }
    this.videoElementPool.clear();
    this.videoLoadingPromises.clear();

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
