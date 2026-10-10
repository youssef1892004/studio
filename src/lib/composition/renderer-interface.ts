/**
 * Preview Renderer Engine Abstraction (Phase 2)
 *
 * Defines the unified, renderer-agnostic contract for video preview surfaces.
 * Implemented by DOMPreviewRenderer (Phase 2), and ready for future
 * WebGLPreviewRenderer / WebGPUPreviewRenderer implementations.
 */

import { EvaluatedFrame } from './evaluator';
import { ViewportDimensions, PreviewTransformState } from './preview-transform';
import { CanonicalComposition } from './types';

export interface PlaybackSyncOptions {
  /** Drift below this threshold (in seconds) is tolerated without seeking (Default: 0.05s / 50ms) */
  readonly toleranceThreshold: number;
  /** Drift between tolerance and hardSeek thresholds triggers soft/rate adjustment (Default: 0.15s / 150ms) */
  readonly softCorrectionThreshold: number;
  /** Drift exceeding this threshold forces immediate hard seek (Default: 0.15s / 150ms) */
  readonly hardSeekThreshold: number;
  /** Scrubbing throttle in ms (Default: 32ms) */
  readonly scrubThrottleMs: number;
}

export const DEFAULT_PLAYBACK_SYNC_OPTIONS: PlaybackSyncOptions = {
  toleranceThreshold: 0.05, // 50ms
  softCorrectionThreshold: 0.15, // 150ms
  hardSeekThreshold: 0.15, // 150ms
  scrubThrottleMs: 32, // ~30fps scrub rate
};

export interface PreviewRenderer {
  /** Mount the renderer to a DOM container */
  mount(container: HTMLElement): void;
  /** Render an evaluated composition frame */
  render(frame: EvaluatedFrame, transform: PreviewTransformState): void;
  /** Resize viewport dimensions */
  resize(viewport: ViewportDimensions): void;
  /** Seek to a specific frame and timestamp */
  seek(frame: number, timeSeconds: number): void;
  /** Start playback */
  play(playbackRate?: number): void;
  /** Pause playback */
  pause(): void;
  /** Teardown and clean up GPU/DOM resources */
  destroy(): void;
}
