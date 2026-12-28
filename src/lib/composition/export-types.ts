/**
 * Production Export Engine Types & Contracts (Phase 6)
 *
 * Provides authoritative interfaces for:
 * 1. Export Configuration & Preset Resolution
 * 2. Staged Progress Tracking & Telemetry
 * 3. Structured Export Errors & Fail-Fast Exceptions
 * 4. Deterministic Frame, Audio, and Text Execution Plans
 */

import { CanonicalComposition, CanonicalLayer, CanonicalTransform } from './types';
import { EvaluatedFrame } from './evaluator';

export type ExportFormat = 'mp4' | 'webm';

export interface CanonicalExportSettings {
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly format: ExportFormat;
  readonly videoCodec?: string;
  readonly audioCodec?: string;
  readonly quality?: 'fast' | 'balanced' | 'high' | 'lossless';
  readonly qualityProfile?: 'fast' | 'balanced' | 'pro';
  readonly crf?: number;
  readonly audioBitrate?: string;
  readonly globalFilter?: string;
  readonly customFilename?: string;
  readonly watermark?: import('./watermark').WatermarkConfig;
}

export type ExportJobStage =
  | 'IDLE'
  | 'VALIDATING'
  | 'RESOLVING_ASSETS'
  | 'PREPARING_PLANS'
  | 'CONFIGURING'
  | 'RENDERING_FRAMES'
  | 'ENCODING'
  | 'VERIFYING_OUTPUT'
  | 'COMMITTING'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'FAILED';

export interface ExportProgressEvent {
  readonly stage: ExportJobStage;
  readonly progressFraction: number; // 0.0 to 1.0
  readonly currentFrame?: number;
  readonly totalFrames: number;
  readonly elapsedMs: number;
  readonly estimatedRemainingMs?: number;
  readonly message: string;
}

export type ExportErrorCode =
  | 'EXPORT_VALIDATION_FAILED'
  | 'EXPORT_ASSET_MISSING'
  | 'EXPORT_ASSET_UNREADABLE'
  | 'EXPORT_FRAME_PLAN_FAILED'
  | 'EXPORT_TEXT_RENDER_FAILED'
  | 'EXPORT_AUDIO_PLAN_FAILED'
  | 'EXPORT_RENDER_FAILED'
  | 'EXPORT_ENCODE_FAILED'
  | 'EXPORT_CANCELLED'
  | 'EXPORT_OUTPUT_INVALID';

export interface ExportErrorDetails {
  readonly code: ExportErrorCode;
  readonly stage: ExportJobStage;
  readonly message: string;
  readonly layerId?: string;
  readonly assetUrl?: string;
  readonly nativeError?: unknown;
}

export class ExportEngineError extends Error {
  public readonly details: ExportErrorDetails;

  constructor(details: ExportErrorDetails) {
    super(`[${details.code}] (${details.stage}): ${details.message}`);
    this.name = 'ExportEngineError';
    this.details = details;
  }
}

export interface ExportTelemetry {
  readonly jobId: string;
  readonly projectId: string;
  readonly compositionWidth: number;
  readonly compositionHeight: number;
  readonly fps: number;
  readonly totalFrames: number;
  readonly durationSeconds: number;
  readonly visualLayerCount: number;
  readonly audioLayerCount: number;
  readonly totalRenderTimeMs: number;
  readonly totalEncodeTimeMs: number;
  readonly outputSizeBytes: number;
  readonly failureStage?: ExportJobStage;
  readonly failureCode?: ExportErrorCode;
}

export interface VideoLayerPlan {
  readonly layerId: string;
  readonly sourceUrl: string;
  readonly startFrame: number;
  readonly endFrame: number;
  readonly sourceStartFrame: number;
  readonly playbackRate: number;
  readonly zIndex: number;
  readonly transform: CanonicalTransform;
  readonly opacity: number;
  readonly fit: 'contain' | 'cover' | 'fill' | 'native';
  readonly volume: number;
}

export interface AudioStreamPlan {
  readonly layerId: string;
  readonly sourceUrl: string;
  readonly startFrame: number;
  readonly endFrame: number;
  readonly sourceStartFrame: number;
  readonly playbackRate: number;
  readonly volume: number;
  readonly fadeInFrames: number;
  readonly fadeOutFrames: number;
  readonly delayMs: number;
  readonly durationSeconds: number;
  readonly streamRole?: 'voice' | 'music' | 'sfx' | 'video' | 'audio';
  readonly loop?: boolean;
}

export interface TextOverlayPlan {
  readonly layerId: string;
  readonly content: string;
  readonly startFrame: number;
  readonly endFrame: number;
  readonly zIndex: number;
  readonly transform: CanonicalTransform;
  readonly opacity: number;
  readonly isRTL: boolean;
  readonly fontSize: number;
  readonly fontFamily: string;
  readonly color: string;
  readonly backgroundColor?: string;
  readonly textAlign: 'left' | 'center' | 'right';
  readonly lineHeight: number;
}

export interface ExportRenderPlan {
  readonly compositionId: string;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly totalFrames: number;
  readonly durationSeconds: number;
  readonly videoLayers: readonly VideoLayerPlan[];
  readonly audioStreams: readonly AudioStreamPlan[];
  readonly textOverlays: readonly TextOverlayPlan[];
  readonly perFrameEvaluations: readonly EvaluatedFrame[];
}

export interface ExportOutputMetadata {
  readonly format: ExportFormat;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly durationSeconds: number;
  readonly sizeBytes: number;
  readonly hasVideoStream: boolean;
  readonly hasAudioStream: boolean;
  readonly videoCodec?: string;
  readonly audioCodec?: string;
}

export interface ExportResult {
  readonly jobId: string;
  readonly outputBlob: Blob;
  readonly metadata: ExportOutputMetadata;
  readonly telemetry: ExportTelemetry;
}
