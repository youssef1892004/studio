/**
 * Deterministic Frame Evaluator
 *
 * Evaluates a Canonical Composition snapshot at an exact frame number.
 * Computes active visual layers (sorted by zIndex for rendering) and active audio streams
 * with interpolated time, source frame offsets, and volume fades.
 */

import { CanonicalComposition, CanonicalLayer } from './types';
import { FrameTime } from './frame-time';

export interface EvaluatedVisualLayer {
  readonly layer: CanonicalLayer;
  /** Frame offset relative to clip start (frame - layer.startFrame) */
  readonly localFrame: number;
  /** Time in seconds relative to clip start */
  readonly localTimeSeconds: number;
  /** Source media frame offset taking playback rate and trim into account */
  readonly sourceFrame: number;
  /** Source media time in seconds */
  readonly sourceTimeSeconds: number;
  /** Evaluated effective opacity at this frame */
  readonly effectiveOpacity: number;
}

export interface EvaluatedAudioLayer {
  readonly layer: CanonicalLayer;
  readonly localFrame: number;
  readonly localTimeSeconds: number;
  readonly sourceFrame: number;
  readonly sourceTimeSeconds: number;
  /** Evaluated volume multiplier [0.0 - 2.0] taking fade in/out curves into account */
  readonly effectiveVolume: number;
}

export interface EvaluatedFrame {
  readonly frameNumber: number;
  readonly timeSeconds: number;
  readonly compositionWidth: number;
  readonly compositionHeight: number;
  readonly backgroundColor: string;
  readonly activeVisualLayers: readonly EvaluatedVisualLayer[];
  readonly activeAudioLayers: readonly EvaluatedAudioLayer[];
}

export class FrameEvaluator {
  /**
   * Evaluates the composition at a specific integer frame number.
   */
  public static evaluate(composition: CanonicalComposition, frameNumber: number): EvaluatedFrame {
    const clampedFrame = FrameTime.clampFrame(frameNumber, 0, composition.durationFrames);
    const timeSeconds = FrameTime.frameToSeconds(clampedFrame, composition.fps);

    // 1. Filter and evaluate active visual layers
    const activeVisual: EvaluatedVisualLayer[] = [];

    composition.layers.forEach((layer) => {
      if (!layer.visible || layer.hidden) return;
      if (clampedFrame >= layer.startFrame && clampedFrame < layer.endFrame) {
        const localFrame = clampedFrame - layer.startFrame;
        const localTimeSeconds = FrameTime.frameToSeconds(localFrame, composition.fps);

        const playbackRate = layer.audioData?.playbackRate || 1.0;
        const sourceFrame = layer.sourceStartFrame + Math.floor(localFrame * playbackRate);
        const sourceTimeSeconds = FrameTime.frameToSeconds(sourceFrame, composition.fps);

        const effectiveOpacity = layer.transform.opacity;

        activeVisual.push({
          layer,
          localFrame,
          localTimeSeconds,
          sourceFrame,
          sourceTimeSeconds,
          effectiveOpacity,
        });
      }
    });

    // Sort active visual layers strictly by zIndex ascending (Layer 0 bottom -> Layer N top)
    activeVisual.sort((a, b) => a.layer.zIndex - b.layer.zIndex);

    // 2. Filter and evaluate active audio layers
    const activeAudio: EvaluatedAudioLayer[] = [];

    const allAudioSources = [...composition.layers, ...composition.audioLayers];

    allAudioSources.forEach((layer) => {
      if (!layer.visible && layer.type !== 'audio' && layer.type !== 'voice' && layer.type !== 'music') return;
      if (!layer.audioData || layer.audioData.isMuted) return;

      if (clampedFrame >= layer.startFrame && clampedFrame < layer.endFrame) {
        const localFrame = clampedFrame - layer.startFrame;
        const localTimeSeconds = FrameTime.frameToSeconds(localFrame, composition.fps);
        const playbackRate = layer.audioData.playbackRate || 1.0;
        const sourceFrame = layer.sourceStartFrame + Math.floor(localFrame * playbackRate);
        const sourceTimeSeconds = FrameTime.frameToSeconds(sourceFrame, composition.fps);

        let vol = layer.audioData.volume;

        // Apply Fade In
        if (layer.audioData.fadeInFrames > 0 && localFrame < layer.audioData.fadeInFrames) {
          vol *= localFrame / layer.audioData.fadeInFrames;
        }

        // Apply Fade Out
        const remainingFrames = layer.durationFrames - localFrame;
        if (layer.audioData.fadeOutFrames > 0 && remainingFrames < layer.audioData.fadeOutFrames) {
          vol *= Math.max(0, remainingFrames / layer.audioData.fadeOutFrames);
        }

        activeAudio.push({
          layer,
          localFrame,
          localTimeSeconds,
          sourceFrame,
          sourceTimeSeconds,
          effectiveVolume: Math.max(0, Math.min(2.0, vol)),
        });
      }
    });

    return {
      frameNumber: clampedFrame,
      timeSeconds,
      compositionWidth: composition.width,
      compositionHeight: composition.height,
      backgroundColor: composition.background.color,
      activeVisualLayers: Object.freeze(activeVisual),
      activeAudioLayers: Object.freeze(activeAudio),
    };
  }
}
