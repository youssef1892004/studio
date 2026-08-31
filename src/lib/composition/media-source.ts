/**
 * Canonical Video & Media Source-Time Engine (Phase 3)
 *
 * Provides authoritative, deterministic calculations for mapping timeline playheads
 * and frames to source media time and frame offsets.
 *
 * Invariant: The EXACT same calculations MUST be used across Preview, Export, Seeking, and Scrubbing.
 */

import { FrameTime, FrameRoundingPolicy } from './frame-time';

export interface SourceTimeCalculationOptions {
  /** Current playhead frame on the master composition timeline */
  readonly timelineFrame: number;
  /** Layer start frame on the master composition timeline */
  readonly layerStartFrame: number;
  /** Source media start trim frame */
  readonly layerSourceStartFrame: number;
  /** Composition FPS */
  readonly fps: number;
  /** Playback rate multiplier (default 1.0) */
  readonly playbackRate?: number;
  /** Total duration of source media in frames (optional boundary cap) */
  readonly sourceDurationFrames?: number;
}

export interface SourceTimeResult {
  /** Offset frame inside the layer relative to clip start */
  readonly localFrame: number;
  /** Offset seconds inside the layer relative to clip start */
  readonly localTimeSeconds: number;
  /** Exact frame index into the raw source media asset */
  readonly sourceFrame: number;
  /** Exact timestamp in seconds into the raw source media asset */
  readonly sourceTimeSeconds: number;
  /** Whether the frame is within the active timeline boundary of the layer */
  readonly isActive: boolean;
}

export class MediaSourceEngine {
  /**
   * Calculates deterministic source media timestamp and frame index.
   */
  public static calculateSourceTime(
    options: SourceTimeCalculationOptions,
    layerDurationFrames?: number
  ): SourceTimeResult {
    const {
      timelineFrame,
      layerStartFrame,
      layerSourceStartFrame,
      fps,
      playbackRate = 1.0,
      sourceDurationFrames,
    } = options;

    const safeFps = Math.max(1, fps);
    const safeRate = Math.max(0.1, Number.isFinite(playbackRate) ? playbackRate : 1.0);

    const isBeforeStart = timelineFrame < layerStartFrame;
    const isAfterEnd = layerDurationFrames !== undefined && timelineFrame >= layerStartFrame + layerDurationFrames;
    const isActive = !isBeforeStart && !isAfterEnd;

    // Calculate local frame elapsed since clip start
    const localFrame = Math.max(0, timelineFrame - layerStartFrame);
    const localTimeSeconds = FrameTime.frameToSeconds(localFrame, safeFps);

    // Compute raw source frame taking trim and playback speed into account
    let sourceFrame = layerSourceStartFrame + Math.floor(localFrame * safeRate);

    // Cap to source duration if provided
    if (sourceDurationFrames !== undefined && Number.isFinite(sourceDurationFrames)) {
      sourceFrame = Math.min(sourceDurationFrames, sourceFrame);
    }

    const sourceTimeSeconds = FrameTime.frameToSeconds(sourceFrame, safeFps);

    return {
      localFrame,
      localTimeSeconds,
      sourceFrame,
      sourceTimeSeconds,
      isActive,
    };
  }

  /**
   * Translates timeline seconds to source media seconds deterministically.
   */
  public static timelineSecondsToSourceSeconds(
    timelineSeconds: number,
    clipStartSeconds: number,
    clipSourceTrimSeconds: number,
    fps: number,
    playbackRate: number = 1.0
  ): number {
    const timelineFrame = FrameTime.secondsToFrame(timelineSeconds, fps, FrameRoundingPolicy.ROUND_NEAREST);
    const layerStartFrame = FrameTime.secondsToFrame(clipStartSeconds, fps, FrameRoundingPolicy.ROUND_FLOOR);
    const layerSourceStartFrame = FrameTime.secondsToFrame(clipSourceTrimSeconds, fps, FrameRoundingPolicy.ROUND_FLOOR);

    const result = this.calculateSourceTime({
      timelineFrame,
      layerStartFrame,
      layerSourceStartFrame,
      fps,
      playbackRate,
    });

    return result.sourceTimeSeconds;
  }
}
