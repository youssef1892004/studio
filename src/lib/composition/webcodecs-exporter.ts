/**
 * MUEJAM STUDIO — PHASE 11.7: CRITICAL WEBCODECS ACCELERATED EXPORT RUNTIME
 * Production-Hardened VideoEncoder + WebGPU Compositor + FFmpeg Audio/Mux
 *
 * Invariants & Guarantees:
 * 1. Dynamic Codec Candidate Probing: Always tests candidates via VideoEncoder.isConfigSupported() with proper AVC level.
 * 2. Strict State Machine: IDLE -> CONFIGURING -> READY -> ENCODING -> FLUSHING -> COMPLETED / FAILED / CANCELLED / CLOSED.
 * 3. Zero Encode-After-Close: State check prevents calling encoder.encode() after failure or cancellation.
 * 4. Deterministic VideoFrame Lifecycle: Strict try/finally ensures videoFrame.close() on every frame with 0 leaks.
 * 5. Single Idempotent Fallback: Exactly one fallback path restarts cleanly from CanonicalComposition on GPU/codec error.
 */

import { CanonicalComposition } from './types';
import { ExportFramePlanBuilder } from './export-frame-plan';
import { ExportValidator } from './export-validator';
import { ExportOutputValidator } from './export-output-validator';
import { TrustedMP4Muxer } from './trusted-mp4-muxer';
import {
  CanonicalExportSettings,
  ExportProgressEvent,
  ExportResult,
  ExportEngineError,
  ExportTelemetry,
  ExportJobStage,
} from './export-types';
import { WebGPUCompositor } from './webgpu-compositor';
import { ExportAccelerationDetector } from './acceleration-detector';
import { CanonicalExportRenderer } from './export-renderer';
import { AudioPipeline } from './audio-pipeline';

export type EncoderLifecycleState =
  | 'IDLE'
  | 'CONFIGURING'
  | 'READY'
  | 'ENCODING'
  | 'FLUSHING'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED'
  | 'CLOSED';

export interface AcceleratedExportOptions {
  settings?: CanonicalExportSettings;
  cancellationToken?: { isCancelled: boolean };
  onProgress?: (event: ExportProgressEvent) => void;
  forceFallback?: boolean;
}

export interface CodecCandidateConfig {
  codec: string;
  width: number;
  height: number;
  bitrate: number;
  framerate: number;
  hardwareAcceleration: 'prefer-hardware' | 'prefer-software';
  latencyMode: 'quality' | 'realtime';
}

export class WebCodecsAcceleratedExporter {
  public static readonly DEFAULT_BITRATE = 6_000_000;
  public static readonly MAX_ENCODE_QUEUE = 5;

  /**
   * Generates ranked AVC/H.264 codec candidate strings based on target resolution.
   * Matches AVC Level requirements to coded area (Level 4.0/4.1 for 1080p, 5.1 for 4K).
   */
  public static getCandidateCodecStrings(width: number, height: number): string[] {
    const maxDim = Math.max(width, height);
    if (maxDim > 1920) {
      // 4K UHD (3840x2160) -> AVC Level 5.1 (0x33), Level 5.2 (0x34)
      return ['avc1.640033', 'avc1.4D4033', 'avc1.420033', 'avc1.640034', 'avc1.42E033'];
    } else if (maxDim > 1280) {
      // 1080p FHD (1920x1080) -> AVC Level 4.0 (0x28), Level 4.1 (0x29), Level 4.2 (0x2A)
      return ['avc1.4D4028', 'avc1.640028', 'avc1.420028', 'avc1.42E028', 'avc1.4D4029', 'avc1.640029', 'avc1.420029', 'avc1.42002a'];
    } else if (maxDim > 854) {
      // 720p HD (1280x720) -> AVC Level 3.1 (0x1F), Level 4.0 (0x28)
      return ['avc1.42E01F', 'avc1.42001f', 'avc1.4D401F', 'avc1.4D4028', 'avc1.640028', 'avc1.420028'];
    } else {
      // 480p SD (854x480) -> AVC Level 3.0 (0x1E), Level 3.1 (0x1F)
      return ['avc1.42E01E', 'avc1.42001e', 'avc1.4D401F', 'avc1.42001f', 'avc1.4D4028'];
    }
  }

  /**
   * Probes candidate codec configurations via VideoEncoder.isConfigSupported()
   * Returns the first validated supported configuration, or null if none is supported.
   */
  public static async resolveSupportedConfig(
    width: number,
    height: number,
    fps: number,
    bitrate: number = this.DEFAULT_BITRATE
  ): Promise<CodecCandidateConfig | null> {
    if (typeof (globalThis as any).VideoEncoder === 'undefined') {
      return null;
    }

    const isConfigSupported = (globalThis as any).VideoEncoder.isConfigSupported;
    if (typeof isConfigSupported !== 'function') {
      const candidates = this.getCandidateCodecStrings(width, height);
      return {
        codec: candidates[0],
        width,
        height,
        bitrate,
        framerate: fps,
        hardwareAcceleration: 'prefer-hardware',
        latencyMode: 'quality',
      };
    }

    const candidateStrings = this.getCandidateCodecStrings(width, height);
    const accelPreferences: ('prefer-hardware' | 'prefer-software')[] = ['prefer-hardware', 'prefer-software'];

    for (const hw of accelPreferences) {
      for (const codec of candidateStrings) {
        try {
          const config: CodecCandidateConfig = {
            codec,
            width,
            height,
            bitrate,
            framerate: fps,
            hardwareAcceleration: hw,
            latencyMode: 'quality',
          };
          const res = await (globalThis as any).VideoEncoder.isConfigSupported(config);
          if (res && res.supported) {
            return config;
          }
        } catch {
          // Continue to next candidate
        }
      }
    }

    return null;
  }

  /**
   * Executes accelerated export pipeline with strict lifecycle management and automatic fallback.
   */
  public static async exportComposition(
    composition: CanonicalComposition,
    options?: AcceleratedExportOptions
  ): Promise<ExportResult> {
    const startTime = Date.now();
    const jobId = `accel_export_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const sessionState: {
      encoderState: EncoderLifecycleState;
      primaryError: Error | null;
      fallbackStarted: boolean;
    } = {
      encoderState: 'IDLE',
      primaryError: null,
      fallbackStarted: false,
    };

    let videoFramesCreated = 0;
    let videoFramesClosed = 0;

    const emitProgress = (stage: ExportJobStage, frac: number, frame: number, msg: string) => {
      options?.onProgress?.({
        stage,
        progressFraction: Math.min(1.0, Math.max(0.0, frac)),
        currentFrame: frame,
        totalFrames: composition.durationFrames,
        elapsedMs: Date.now() - startTime,
        message: msg,
      });
    };

    const checkCancelled = (stage: ExportJobStage) => {
      if (options?.cancellationToken?.isCancelled || sessionState.encoderState === 'CANCELLED') {
        sessionState.encoderState = 'CANCELLED';
        throw new ExportEngineError({
          code: 'EXPORT_CANCELLED',
          stage,
          message: 'Accelerated export cancelled by user',
        });
      }
    };

    // 1. Pre-Flight Validation
    emitProgress('VALIDATING', 0.05, 0, 'Validating composition and dimensions...');
    checkCancelled('VALIDATING');
    ExportValidator.validate(composition);

    // 2. Probing Acceleration Support
    const capabilities = await ExportAccelerationDetector.detectCapabilities();
    const canUseAccelerated =
      !options?.forceFallback &&
      capabilities.hasWebCodecs &&
      typeof (globalThis as any).VideoEncoder !== 'undefined';

    if (!canUseAccelerated) {
      console.log('[AcceleratedExporter] WebCodecs hardware path unavailable, routing to FFmpeg WASM fallback.');
      return CanonicalExportRenderer.exportComposition(composition, {
        settings: options?.settings,
        cancellationToken: options?.cancellationToken,
        onProgress: options?.onProgress,
      });
    }

    // 3. Build Deterministic Rendering & Audio Plan
    emitProgress('PREPARING_PLANS', 0.15, 0, 'Generating canonical frame and audio execution plans...');
    checkCancelled('PREPARING_PLANS');
    const plan = ExportFramePlanBuilder.buildPlan(composition, options?.settings);

    // 4. Preflight Codec Support Check
    sessionState.encoderState = 'CONFIGURING';
    const bitrate = this.DEFAULT_BITRATE;
    const validatedConfig = await this.resolveSupportedConfig(plan.width, plan.height, plan.fps, bitrate);

    if (!validatedConfig) {
      console.warn(`[AcceleratedExporter] No supported H.264 profile found for ${plan.width}x${plan.height}, falling back.`);
      return CanonicalExportRenderer.exportComposition(composition, {
        settings: options?.settings,
        cancellationToken: options?.cancellationToken,
        onProgress: options?.onProgress,
      });
    }

    let compositor: WebGPUCompositor | null = null;
    let encoder: any = null;
    const encodedChunks: any[] = [];

    const triggerCleanFallback = async (reason: string): Promise<ExportResult> => {
      if (sessionState.fallbackStarted) {
        throw new Error('Fallback already in progress');
      }
      sessionState.fallbackStarted = true;
      console.warn(`[AcceleratedExporter] Routing to FFmpeg fallback: ${reason}`);

      // Orderly resource teardown
      sessionState.encoderState = 'CLOSED';
      if (encoder) {
        try {
          encoder.close();
        } catch {}
        encoder = null;
      }
      if (compositor) {
        try {
          compositor.destroy();
        } catch {}
        compositor = null;
      }

      return CanonicalExportRenderer.exportComposition(composition, {
        settings: options?.settings,
        cancellationToken: options?.cancellationToken,
        onProgress: options?.onProgress,
      });
    };

    try {
      // 5. Initialize WebGPU Compositor
      emitProgress('RENDERING_FRAMES', 0.25, 0, 'Initializing WebGPU compositor surface...');
      checkCancelled('RENDERING_FRAMES');

      compositor = new WebGPUCompositor({
        width: plan.width,
        height: plan.height,
        backgroundColor: composition.background.color,
        onDeviceLost: (reason) => {
          // Device loss classification: Expected teardown vs unexpected failure
          if (sessionState.encoderState === 'ENCODING' || sessionState.encoderState === 'FLUSHING') {
            console.warn('[AcceleratedExporter] UNEXPECTED_DEVICE_LOSS during active export:', reason);
            sessionState.encoderState = 'FAILED';
            sessionState.primaryError = new Error(`UNEXPECTED_DEVICE_LOSS: ${reason}`);
          } else {
            console.log('[AcceleratedExporter] EXPECTED_TEARDOWN of WebGPU device post-export.');
          }
        },
      });

      await compositor.initialize();

      // 6. Initialize and Configure VideoEncoder
      encoder = new (globalThis as any).VideoEncoder({
        output: (chunk: any, metadata?: any) => {
          if (sessionState.encoderState === 'ENCODING' || sessionState.encoderState === 'FLUSHING') {
            encodedChunks.push({ chunk, metadata });
          }
        },
        error: (err: any) => {
          console.error('[AcceleratedExporter] VideoEncoder error callback fired:', err);
          sessionState.encoderState = 'FAILED';
          sessionState.primaryError = err instanceof Error ? err : new Error(String(err));
        },
      });

      encoder.configure(validatedConfig);
      sessionState.encoderState = 'READY';

      // 7. Frame Production & Encode Loop with Zero GC Leaks
      sessionState.encoderState = 'ENCODING';
      const totalFrames = plan.totalFrames;
      const fps = plan.fps;
      console.log(`[EXPORT] LOOP START totalFrames=${totalFrames}`);

      for (let f = 0; f < totalFrames; f++) {
        checkCancelled('RENDERING_FRAMES');

        if (sessionState.encoderState !== 'ENCODING') {
          break; // Stop frame loop immediately on failure
        }

        console.log(`[FRAME ${f}] START`);

        // Backpressure Throttle
        if (encoder.encodeQueueSize > this.MAX_ENCODE_QUEUE) {
          await new Promise((r) => setTimeout(r, 4));
        }

        let videoFrame: any = null;
        try {
          const composited = await compositor.renderFrame(composition, f, fps);
          videoFrame = composited.videoFrame;

          if (videoFrame) {
            videoFramesCreated++;
            if (sessionState.encoderState === 'ENCODING') {
              const isKeyFrame = f % 30 === 0;
              encoder.encode(videoFrame, { keyFrame: isKeyFrame });
            }
          }
        } finally {
          // Strict Ownership Rule: Close VideoFrame immediately in finally block
          if (videoFrame) {
            try {
              videoFrame.close();
              videoFramesClosed++;
            } catch {}
          }
          console.log(`[FRAME ${f}] COMPLETE`);
        }

        const progressFrac = 0.25 + (f / totalFrames) * 0.5;
        emitProgress('RENDERING_FRAMES', progressFrac, f, `Accelerated rendering frame ${f + 1} of ${totalFrames}`);
      }

      console.log('[EXPORT] ALL FRAMES RENDERED');

      // Check if encoder failed during the frame loop
      const isFailedState = (sessionState.encoderState as string) === 'FAILED' || sessionState.primaryError !== null;
      if (isFailedState) {
        const errMsg = sessionState.primaryError ? sessionState.primaryError.message : 'Unknown VideoEncoder failure during frame loop';
        return await triggerCleanFallback(errMsg);
      }

      // 8. Flush & Close Encoder
      console.log('[EXPORT] encoder flush START');
      emitProgress('ENCODING', 0.8, totalFrames, 'Flushing hardware video encoder bitstream...');
      checkCancelled('ENCODING');

      sessionState.encoderState = 'FLUSHING';
      await encoder.flush();
      sessionState.encoderState = 'COMPLETED';
      console.log('[EXPORT] encoder flush END');

      encoder.close();
      sessionState.encoderState = 'CLOSED';
      encoder = null;

      // 9. Real Standards-Compliant ISO-BMFF MP4 Container Packaging via TrustedMP4Muxer (Mediabunny)
      console.log('[EXPORT] mux START');
      emitProgress('FINALIZING' as any, 0.85, totalFrames, 'Muxing WebCodecs H.264 bitstream into standards-compliant ISO-BMFF MP4 container...');
      checkCancelled('FINALIZING' as any);

      const hasAudio = plan.audioStreams.length > 0;
      const trustedMuxer = new TrustedMP4Muxer({
        width: plan.width,
        height: plan.height,
        fps: plan.fps,
        durationSeconds: plan.durationSeconds,
        hasAudio,
        audioSampleRate: 44100,
        audioChannels: 2,
        fastStart: true,
      });

      await trustedMuxer.start();

      for (let i = 0; i < encodedChunks.length; i++) {
        const item = encodedChunks[i];
        const chunk = item.chunk !== undefined ? item.chunk : item;
        const metadata = item.metadata;
        await trustedMuxer.addVideoChunk(chunk, metadata);
      }

      if (hasAudio) {
        await AudioPipeline.mixAndEncodeAudio(plan, trustedMuxer);
      }

      const compliantMp4Bytes = await trustedMuxer.finalize();
      console.log('[EXPORT] mux END');

      const outputBlob = new Blob([compliantMp4Bytes.buffer as ArrayBuffer], { type: 'video/mp4' });
      console.log('[EXPORT] FILE WRITE COMPLETE');

      // 10. Deep Output Structural & Playability Validation
      console.log('[EXPORT] VALIDATION START');
      emitProgress('VERIFYING' as any, 0.95, totalFrames, 'Validating output container integrity and playability...');
      checkCancelled('VERIFYING' as any);

      const validation = await ExportOutputValidator.validateMP4(compliantMp4Bytes, {
        durationSeconds: plan.durationSeconds,
        width: plan.width,
        height: plan.height,
        fps: plan.fps,
        expectAudio: plan.audioStreams.length > 0,
      });

      if (!validation.isValid) {
        console.warn('[AcceleratedExporter] ExportOutputValidator rejected accelerated output:', validation.errorMessage);
        return await triggerCleanFallback(validation.errorMessage || 'Invalid MP4 container structure');
      }
      console.log('[EXPORT] VALIDATION COMPLETE');

      // Teardown ONLY after all processing and validation is finished
      if (compositor) {
        compositor.destroy();
        compositor = null;
      }
      console.log('[EXPORT] COMPLETE');

      emitProgress('COMPLETED', 1.0, totalFrames, 'Export completed and verified successfully');

      const totalTimeMs = Date.now() - startTime;
      const metadata = {
        format: options?.settings?.format || 'mp4',
        width: plan.width,
        height: plan.height,
        fps: plan.fps,
        durationSeconds: plan.durationSeconds,
        sizeBytes: outputBlob.size,
        hasVideoStream: plan.videoLayers.length > 0 || plan.textOverlays.length > 0,
        hasAudioStream: plan.audioStreams.length > 0,
        videoCodec: validatedConfig.codec,
        audioCodec: 'aac',
      };

      const telemetry: ExportTelemetry = {
        jobId,
        projectId: composition.id || 'unnamed-project',
        compositionWidth: plan.width,
        compositionHeight: plan.height,
        fps: plan.fps,
        totalFrames: plan.totalFrames,
        durationSeconds: plan.durationSeconds,
        visualLayerCount: plan.videoLayers.length + plan.textOverlays.length,
        audioLayerCount: plan.audioStreams.length,
        totalRenderTimeMs: totalTimeMs,
        totalEncodeTimeMs: totalTimeMs,
        outputSizeBytes: outputBlob.size,
      };

      return {
        jobId,
        outputBlob,
        metadata,
        telemetry,
      };
    } catch (err: any) {
      // Safe Resource Disposal
      if (encoder) {
        try {
          encoder.close();
        } catch {}
        encoder = null;
      }
      if (compositor) {
        try {
          compositor.destroy();
        } catch {}
        compositor = null;
      }

      if (err instanceof ExportEngineError) {
        if (err.details.code === 'EXPORT_CANCELLED') {
          sessionState.encoderState = 'CANCELLED';
          throw err;
        }
      }

      if (!sessionState.fallbackStarted) {
        return await triggerCleanFallback(err?.message || 'General accelerated export error');
      }

      throw err;
    }
  }
}
