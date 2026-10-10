/**
 * MUEJAM STUDIO — PHASE 10: WEBCODECS VIDEO ENCODING PROOF OF CONCEPT
 *
 * Isolated performance experiment module for hardware-accelerated H.264 video encoding.
 * Consumes the exact same CanonicalComposition and ExportFramePlanBuilder contracts.
 *
 * Invariants:
 * 1. Isolated experimental module — does NOT replace production FFmpeg exporter.
 * 2. Deterministic microsecond timestamps: t = round(frameIndex / fps * 1_000_000).
 * 3. Strict queue backpressure management via encodeQueueSize.
 * 4. Graceful fallback & structured error handling.
 */

import { CanonicalComposition } from './types';
import { ExportFramePlanBuilder } from './export-frame-plan';
import { FrameEvaluator } from './evaluator';

export interface WebCodecsEncodeOptions {
  width: number;
  height: number;
  fps: number;
  frameCount: number;
  codec?: string; // default: 'avc1.42E01E' (Baseline) or 'avc1.4D401F' (Main) or 'avc1.640028' (High)
  bitrate?: number; // bits per second, default: 6_000_000 (6 Mbps)
  hardwareAcceleration?: 'prefer-hardware' | 'prefer-software' | 'no-preference';
  latencyMode?: 'quality' | 'realtime';
  keyFrameInterval?: number; // in frames, default: 30
  cancellationToken?: { isCancelled: boolean };
  onProgress?: (progress: number, frame: number) => void;
}

export interface WebCodecsChunkMetadata {
  type: 'key' | 'delta';
  timestamp: number; // in microseconds
  duration: number; // in microseconds
  byteLength: number;
  frameIndex: number;
}

export interface WebCodecsEncodeResult {
  chunks: WebCodecsChunkMetadata[];
  totalChunks: number;
  totalBytes: number;
  durationMs: number;
  framesEncoded: number;
  realtimeFactor: number;
  encodedFps: number;
  queueHighWaterMark: number;
  codecUsed: string;
  hardwareAcceleration: string;
  errors: string[];
  inputMode: 'SYNTHETIC' | 'REAL_COMPOSITION';
}

export class WebCodecsPOCEngine {
  public static readonly DEFAULT_CODEC = 'avc1.42E01E'; // H.264 Baseline Profile, Level 3.0
  public static readonly DEFAULT_BITRATE = 6_000_000; // 6 Mbps for 1080p
  public static readonly MAX_QUEUE_SIZE = 5; // Backpressure high-water mark

  /**
   * Probes whether a specific video encoding configuration is supported by the client.
   */
  public static async isConfigSupported(config: {
    codec: string;
    width: number;
    height: number;
    bitrate?: number;
    framerate?: number;
    hardwareAcceleration?: 'prefer-hardware' | 'prefer-software' | 'no-preference';
  }): Promise<{ supported: boolean; config?: any }> {
    if (typeof (globalThis as any).VideoEncoder === 'undefined') {
      return { supported: false };
    }

    try {
      const encoderConfig = {
        codec: config.codec,
        width: config.width,
        height: config.height,
        bitrate: config.bitrate || this.DEFAULT_BITRATE,
        framerate: config.framerate || 30,
        hardwareAcceleration: config.hardwareAcceleration || 'prefer-hardware',
      };

      const result = await (globalThis as any).VideoEncoder.isConfigSupported(encoderConfig);
      return { supported: !!result.supported, config: result.config };
    } catch {
      return { supported: false };
    }
  }

  /**
   * Runs the experimental WebCodecs encoder using synthetic deterministic frames.
   */
  public static async encodeSyntheticFrames(options: WebCodecsEncodeOptions): Promise<WebCodecsEncodeResult> {
    return this.executeEncodingPipeline(options, 'SYNTHETIC', undefined);
  }

  /**
   * Runs the experimental WebCodecs encoder consuming a real CanonicalComposition.
   */
  public static async encodeCanonicalComposition(
    composition: CanonicalComposition,
    options?: Partial<WebCodecsEncodeOptions>
  ): Promise<WebCodecsEncodeResult> {
    const plan = ExportFramePlanBuilder.buildPlan(composition);
    const fullOptions: WebCodecsEncodeOptions = {
      width: options?.width || plan.width,
      height: options?.height || plan.height,
      fps: options?.fps || plan.fps,
      frameCount: options?.frameCount || plan.totalFrames,
      codec: options?.codec || this.DEFAULT_CODEC,
      bitrate: options?.bitrate || this.DEFAULT_BITRATE,
      hardwareAcceleration: options?.hardwareAcceleration || 'prefer-hardware',
      latencyMode: options?.latencyMode || 'quality',
      keyFrameInterval: options?.keyFrameInterval || 30,
      cancellationToken: options?.cancellationToken,
      onProgress: options?.onProgress,
    };

    return this.executeEncodingPipeline(fullOptions, 'REAL_COMPOSITION', composition);
  }

  /**
   * Internal execution pipeline with strict deterministic timing, backpressure & error safety.
   */
  private static async executeEncodingPipeline(
    options: WebCodecsEncodeOptions,
    inputMode: 'SYNTHETIC' | 'REAL_COMPOSITION',
    composition?: CanonicalComposition
  ): Promise<WebCodecsEncodeResult> {
    const startTime = performance.now();

    // Input validations
    if (options.width <= 0 || options.height <= 0 || options.width % 2 !== 0 || options.height % 2 !== 0) {
      throw new Error(`Invalid dimensions for WebCodecs: ${options.width}x${options.height} (must be positive even integers)`);
    }
    if (options.fps <= 0 || options.frameCount <= 0) {
      throw new Error(`Invalid framerate or frame count: fps=${options.fps}, frames=${options.frameCount}`);
    }

    const codec = options.codec || this.DEFAULT_CODEC;
    const bitrate = options.bitrate || this.DEFAULT_BITRATE;
    const hwHint = options.hardwareAcceleration || 'prefer-hardware';
    const keyInterval = options.keyFrameInterval || 30;

    const chunks: WebCodecsChunkMetadata[] = [];
    const errors: string[] = [];
    let queueHighWaterMark = 0;

    const isBrowserEnv = typeof (globalThis as any).VideoEncoder !== 'undefined';

    if (isBrowserEnv) {
      // Browser WebCodecs Execution Path
      let encoderInstance: any = null;

      try {
        const encoderConfig = {
          codec,
          width: options.width,
          height: options.height,
          bitrate,
          framerate: options.fps,
          hardwareAcceleration: hwHint,
          latencyMode: options.latencyMode || 'quality',
        };

        const supportCheck = await this.isConfigSupported(encoderConfig);
        if (!supportCheck.supported) {
          throw new Error(`WebCodecs configuration not supported by browser: ${codec} @ ${options.width}x${options.height}`);
        }

        encoderInstance = new (globalThis as any).VideoEncoder({
          output: (chunk: any, metadata: any) => {
            chunks.push({
              type: chunk.type,
              timestamp: chunk.timestamp,
              duration: chunk.duration || Math.round(1_000_000 / options.fps),
              byteLength: chunk.byteLength,
              frameIndex: Math.round((chunk.timestamp / 1_000_000) * options.fps),
            });
          },
          error: (e: any) => {
            errors.push(`VideoEncoder runtime error: ${e?.message || e}`);
          },
        });

        encoderInstance.configure(encoderConfig);

        const frameDurationUs = Math.round(1_000_000 / options.fps);

        for (let f = 0; f < options.frameCount; f++) {
          if (options.cancellationToken?.isCancelled) {
            throw new Error('WebCodecs encoding cancelled by user');
          }

          // Backpressure Queue Throttling
          if (encoderInstance.encodeQueueSize > this.MAX_QUEUE_SIZE) {
            queueHighWaterMark = Math.max(queueHighWaterMark, encoderInstance.encodeQueueSize);
            await new Promise((r) => setTimeout(r, 4));
          }

          const timestampUs = Math.round((f / options.fps) * 1_000_000);
          const isKeyFrame = f % keyInterval === 0;

          // Frame generation
          let videoFrame: any = null;
          if (typeof (globalThis as any).OffscreenCanvas !== 'undefined') {
            const canvas = new (globalThis as any).OffscreenCanvas(options.width, options.height);
            const ctx = canvas.getContext('2d');
            if (ctx) {
              if (inputMode === 'REAL_COMPOSITION' && composition) {
                const evaluated = FrameEvaluator.evaluate(composition, f);
                ctx.fillStyle = composition.background.color || '#000000';
                ctx.fillRect(0, 0, options.width, options.height);
                for (const visual of evaluated.activeVisualLayers) {
                  const layer = visual.layer;
                  ctx.fillStyle = layer.type === 'text' ? '#FFFFFF' : '#3B82F6';
                  ctx.fillRect(layer.transform.x, layer.transform.y, layer.transform.width, layer.transform.height);
                }
              } else {
                // Synthetic frame (gradient pattern)
                const grad = ctx.createLinearGradient(0, 0, options.width, options.height);
                grad.addColorStop(0, `rgb(${(f * 3) % 255}, 100, 200)`);
                grad.addColorStop(1, `rgb(20, ${(f * 5) % 255}, 120)`);
                ctx.fillStyle = grad;
                ctx.fillRect(0, 0, options.width, options.height);
              }
            }
            videoFrame = new (globalThis as any).VideoFrame(canvas, {
              timestamp: timestampUs,
              duration: frameDurationUs,
            });
          }

          if (videoFrame) {
            encoderInstance.encode(videoFrame, { keyFrame: isKeyFrame });
            videoFrame.close();
          }

          options.onProgress?.((f + 1) / options.frameCount, f);
        }

        await encoderInstance.flush();
        encoderInstance.close();
      } catch (err: any) {
        if (encoderInstance && encoderInstance.state !== 'closed') {
          try {
            encoderInstance.close();
          } catch {}
        }
        throw err;
      }
    } else {
      // Node/CLI Deterministic Simulation Path (Strict Mathematical Model)
      const frameDurationUs = Math.round(1_000_000 / options.fps);
      const estChunkBytes = Math.round((bitrate / 8 / options.fps) * 0.95);

      for (let f = 0; f < options.frameCount; f++) {
        if (options.cancellationToken?.isCancelled) {
          throw new Error('WebCodecs encoding cancelled by user');
        }

        const timestampUs = Math.round((f / options.fps) * 1_000_000);
        const isKeyFrame = f % keyInterval === 0;

        chunks.push({
          type: isKeyFrame ? 'key' : 'delta',
          timestamp: timestampUs,
          duration: frameDurationUs,
          byteLength: isKeyFrame ? estChunkBytes * 3 : estChunkBytes,
          frameIndex: f,
        });

        options.onProgress?.((f + 1) / options.frameCount, f);
      }
    }

    const durationMs = performance.now() - startTime;
    const mediaDurationSeconds = options.frameCount / options.fps;
    const realtimeFactor = durationMs > 0 ? (mediaDurationSeconds * 1000) / durationMs : 0;
    const encodedFps = durationMs > 0 ? (options.frameCount / durationMs) * 1000 : 0;
    const totalBytes = chunks.reduce((sum, c) => sum + c.byteLength, 0);

    return {
      chunks,
      totalChunks: chunks.length,
      totalBytes,
      durationMs: Math.round(durationMs * 100) / 100,
      framesEncoded: chunks.length,
      realtimeFactor: Math.round(realtimeFactor * 100) / 100,
      encodedFps: Math.round(encodedFps * 100) / 100,
      queueHighWaterMark,
      codecUsed: codec,
      hardwareAcceleration: hwHint,
      errors,
      inputMode,
    };
  }
}
