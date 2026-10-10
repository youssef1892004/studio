/**
 * Deterministic Frame-Based Timing Engine
 *
 * Provides authoritative conversions between floating-point seconds and integer frames
 * with an explicit, unified rounding policy across the application.
 */

export enum FrameRoundingPolicy {
  /** Standard mathematical rounding with floating-point epsilon (Default) */
  ROUND_NEAREST = 'ROUND_NEAREST',
  /** Floor conversion (safe for start boundaries) */
  ROUND_FLOOR = 'ROUND_FLOOR',
  /** Ceil conversion (safe for total frame duration allocation) */
  ROUND_CEIL = 'ROUND_CEIL',
}

const EPSILON = 1e-6;

export class FrameTime {
  /**
   * Convert seconds to integer frame number using explicit rounding policy.
   */
  public static secondsToFrame(
    seconds: number,
    fps: number,
    policy: FrameRoundingPolicy = FrameRoundingPolicy.ROUND_NEAREST
  ): number {
    if (!Number.isFinite(seconds) || seconds <= 0) return 0;
    if (!Number.isFinite(fps) || fps <= 0) {
      throw new Error(`Invalid FPS value: ${fps}. Must be a positive finite number.`);
    }

    const exactFrames = seconds * fps;

    switch (policy) {
      case FrameRoundingPolicy.ROUND_FLOOR:
        return Math.floor(exactFrames + EPSILON);
      case FrameRoundingPolicy.ROUND_CEIL:
        return Math.ceil(exactFrames - EPSILON);
      case FrameRoundingPolicy.ROUND_NEAREST:
      default:
        return Math.round(exactFrames);
    }
  }

  /**
   * Convert integer frame number to fractional seconds.
   */
  public static frameToSeconds(frame: number, fps: number): number {
    if (!Number.isFinite(frame) || frame <= 0) return 0;
    if (!Number.isFinite(fps) || fps <= 0) {
      throw new Error(`Invalid FPS value: ${fps}. Must be a positive finite number.`);
    }
    return frame / fps;
  }

  /**
   * Clamp a frame number to a valid range [minFrame, maxFrame].
   */
  public static clampFrame(frame: number, minFrame: number = 0, maxFrame?: number): number {
    const clampedMin = Math.max(0, Math.floor(minFrame));
    const safeFrame = Math.max(clampedMin, Math.floor(frame));
    if (maxFrame !== undefined && Number.isFinite(maxFrame)) {
      return Math.min(Math.floor(maxFrame), safeFrame);
    }
    return safeFrame;
  }

  /**
   * Calculate duration in frames between startFrame and endFrame.
   */
  public static frameDuration(startFrame: number, endFrame: number): number {
    return Math.max(0, Math.floor(endFrame) - Math.floor(startFrame));
  }

  /**
   * Formats an integer frame into standard SMPTE timecode (HH:MM:SS:FF).
   */
  public static toTimecode(frame: number, fps: number): string {
    const safeFrame = Math.max(0, Math.floor(frame));
    const safeFps = Math.max(1, Math.round(fps));

    const totalSeconds = Math.floor(safeFrame / safeFps);
    const frames = safeFrame % safeFps;

    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    const pad = (n: number) => n.toString().padStart(2, '0');
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}:${pad(frames)}`;
  }
}
