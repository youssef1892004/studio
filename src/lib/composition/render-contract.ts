/**
 * Unified Render & Pre-Export Contract (Phase 3)
 *
 * Defines the immutable snapshot contract and frame-based progress tracking
 * shared between the Live Preview Surface and the FFmpeg/WebCodecs Export Engine.
 */

import { CanonicalComposition } from './types';
import { CompositionValidator, ValidationResult } from './validator';
import { EvaluatedFrame } from './evaluator';

export interface PreExportSnapshot {
  /** Unique snapshot ID */
  readonly snapshotId: string;
  /** Snapshot capture timestamp (Date.now()) */
  readonly createdAt: number;
  /** Frozen Canonical Composition snapshot */
  readonly composition: CanonicalComposition;
  /** Static validation report */
  readonly validation: ValidationResult;
  /** Total frames to be rendered */
  readonly totalFrames: number;
  /** Total duration in seconds */
  readonly durationSeconds: number;
}

export interface ExportProgressState {
  /** Current frame being processed by the encoder [0, totalFrames] */
  readonly currentFrame: number;
  /** Total frames in the composition */
  readonly totalFrames: number;
  /** Frame progress fraction [0.0 - 1.0] */
  readonly progress: number;
  /** Elapsed render time in seconds */
  readonly elapsedSeconds: number;
  /** Estimated remaining seconds based on processing throughput */
  readonly estimatedRemainingSeconds?: number;
  /** Current export stage description */
  readonly stage: 'preparing' | 'downloading_assets' | 'rasterizing_text' | 'encoding_video' | 'muxing_audio' | 'complete' | 'failed';
}

export class RenderContractEngine {
  /**
   * Creates an immutable, validated PreExportSnapshot.
   * Throws explicit validation error if composition invariants are violated.
   */
  public static createPreExportSnapshot(
    composition: CanonicalComposition,
    snapshotId?: string
  ): PreExportSnapshot {
    const validation = CompositionValidator.validate(composition);

    if (!validation.isValid) {
      const errorMessages = validation.errors.map((e) => `[${e.code}] ${e.message}`).join(', ');
      throw new Error(`Cannot create export snapshot: Composition validation failed (${errorMessages})`);
    }

    const frozenComp = Object.freeze({
      ...composition,
      layers: Object.freeze([...composition.layers]),
      audioLayers: Object.freeze([...composition.audioLayers]),
    });

    return Object.freeze({
      snapshotId: snapshotId || `snapshot-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: Date.now(),
      composition: frozenComp,
      validation,
      totalFrames: composition.durationFrames,
      durationSeconds: composition.durationSeconds,
    });
  }

  /**
   * Computes frame-based deterministic progress.
   */
  public static calculateProgress(
    currentFrame: number,
    totalFrames: number,
    startTimeMs: number,
    stage: ExportProgressState['stage'] = 'encoding_video'
  ): ExportProgressState {
    const safeTotal = Math.max(1, totalFrames);
    const safeCurrent = Math.max(0, Math.min(safeTotal, currentFrame));
    const progress = Number((safeCurrent / safeTotal).toFixed(4));

    const elapsedSeconds = Number(((Date.now() - startTimeMs) / 1000).toFixed(2));

    let estimatedRemainingSeconds: number | undefined = undefined;
    if (progress > 0.05 && elapsedSeconds > 0.5) {
      const totalEstimatedSeconds = elapsedSeconds / progress;
      estimatedRemainingSeconds = Math.max(0, Number((totalEstimatedSeconds - elapsedSeconds).toFixed(1)));
    }

    return {
      currentFrame: safeCurrent,
      totalFrames: safeTotal,
      progress,
      elapsedSeconds,
      estimatedRemainingSeconds,
      stage,
    };
  }
}
