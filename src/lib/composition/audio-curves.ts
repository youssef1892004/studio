/**
 * Canonical Audio Curves & Volume Engine (Phase 3)
 *
 * Centralizes volume evaluation, fade-in/fade-out interpolation, and filter definitions
 * shared identically between the Live Audio Player and the FFmpeg Export Engine.
 */

export interface AudioGainOptions {
  /** Offset frame inside the audio clip [0, durationFrames] */
  readonly localFrame: number;
  /** Total clip duration in frames */
  readonly durationFrames: number;
  /** Base track volume [0.0 - 2.0] (Default: 1.0) */
  readonly baseVolume?: number;
  /** Mute toggle */
  readonly isMuted?: boolean;
  /** Fade in duration in frames */
  readonly fadeInFrames?: number;
  /** Fade out duration in frames */
  readonly fadeOutFrames?: number;
}

export class AudioCurveEngine {
  /**
   * Evaluates the exact effective volume multiplier at a specific frame.
   */
  public static evaluateGain(options: AudioGainOptions): number {
    const {
      localFrame,
      durationFrames,
      baseVolume = 1.0,
      isMuted = false,
      fadeInFrames = 0,
      fadeOutFrames = 0,
    } = options;

    if (isMuted) return 0;
    if (durationFrames <= 0 || localFrame < 0 || localFrame >= durationFrames) return 0;

    let gain = Math.max(0, Math.min(2.0, baseVolume));

    // 1. Evaluate Fade In
    if (fadeInFrames > 0 && localFrame < fadeInFrames) {
      const progress = localFrame / fadeInFrames;
      gain *= Math.max(0, Math.min(1, progress));
    }

    // 2. Evaluate Fade Out
    const remainingFrames = durationFrames - localFrame;
    if (fadeOutFrames > 0 && remainingFrames < fadeOutFrames) {
      const progress = remainingFrames / fadeOutFrames;
      gain *= Math.max(0, Math.min(1, progress));
    }

    return Number(gain.toFixed(4));
  }

  /**
   * Generates standard FFmpeg audio filter strings for volume and fades.
   */
  public static toFFmpegAudioFilters(options: {
    startSeconds: number;
    durationSeconds: number;
    volume?: number;
    fadeInSeconds?: number;
    fadeOutSeconds?: number;
  }): string[] {
    const filters: string[] = [];
    const vol = options.volume !== undefined ? options.volume : 1.0;

    if (vol !== 1.0) {
      filters.push(`volume=${vol.toFixed(2)}`);
    }

    if (options.fadeInSeconds && options.fadeInSeconds > 0) {
      filters.push(`afade=t=in:st=0:d=${options.fadeInSeconds.toFixed(3)}`);
    }

    if (options.fadeOutSeconds && options.fadeOutSeconds > 0) {
      const fadeOutStart = Math.max(0, options.durationSeconds - options.fadeOutSeconds);
      filters.push(`afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${options.fadeOutSeconds.toFixed(3)}`);
    }

    return filters;
  }
}
