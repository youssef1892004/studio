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

export interface DuckingWindow {
  readonly startSec: number;
  readonly endSec: number;
  readonly targetGainMultiplier?: number;
  readonly attackSec?: number;
  readonly releaseSec?: number;
}

export class AudioCurveEngine {
  /** Default -11 dB ducking gain multiplier for background music under voiceover. */
  public static readonly DEFAULT_DUCK_MULTIPLIER = 0.28;
  /** Default 120ms lookahead attack ramp before speech starts. */
  public static readonly DEFAULT_DUCK_ATTACK_SEC = 0.12;
  /** Default 280ms smooth release ramp after speech ends. */
  public static readonly DEFAULT_DUCK_RELEASE_SEC = 0.28;

  /**
   * Evaluates a smooth deterministic sidechain ducking multiplier in [0.05, 1.0]
   * at `timeSec` given active voiceover windows. Shared identically by Preview and Export.
   */
  public static evaluateDuckingMultiplier(
    timeSec: number,
    windows: readonly DuckingWindow[],
    options?: { duckMultiplier?: number; attackSec?: number; releaseSec?: number }
  ): number {
    if (!Number.isFinite(timeSec) || !Array.isArray(windows) || windows.length === 0) {
      return 1.0;
    }

    const defaultTarget = Math.max(
      0.05,
      Math.min(1.0, options?.duckMultiplier ?? AudioCurveEngine.DEFAULT_DUCK_MULTIPLIER)
    );
    const defaultAttack = Math.max(
      0.005,
      options?.attackSec ?? AudioCurveEngine.DEFAULT_DUCK_ATTACK_SEC
    );
    const defaultRelease = Math.max(
      0.005,
      options?.releaseSec ?? AudioCurveEngine.DEFAULT_DUCK_RELEASE_SEC
    );

    let effectiveMultiplier = 1.0;

    for (const win of windows) {
      if (!win || !Number.isFinite(win.startSec) || !Number.isFinite(win.endSec)) continue;
      if (win.endSec <= win.startSec) continue;

      const target = Math.max(0.05, Math.min(1.0, win.targetGainMultiplier ?? defaultTarget));
      const attack = Math.max(0.005, win.attackSec ?? defaultAttack);
      const release = Math.max(0.005, win.releaseSec ?? defaultRelease);

      const attackStart = win.startSec - attack;
      const releaseEnd = win.endSec + release;

      if (timeSec < attackStart || timeSec > releaseEnd) {
        continue;
      }

      let winMult = 1.0;
      if (timeSec >= win.startSec && timeSec <= win.endSec) {
        winMult = target;
      } else if (timeSec < win.startSec) {
        // Cosine smooth attack ramp from 1.0 -> target over [startSec - attack, startSec]
        const progress = Math.max(0, Math.min(1, (timeSec - attackStart) / attack));
        const eased = 0.5 - 0.5 * Math.cos(Math.PI * progress);
        winMult = 1.0 - (1.0 - target) * eased;
      } else {
        // Cosine smooth release ramp from target -> 1.0 over [endSec, endSec + release]
        const progress = Math.max(0, Math.min(1, (timeSec - win.endSec) / release));
        const eased = 0.5 - 0.5 * Math.cos(Math.PI * progress);
        winMult = target + (1.0 - target) * eased;
      }

      if (winMult < effectiveMultiplier) {
        effectiveMultiplier = winMult;
      }
    }

    return Number(Math.max(0.05, Math.min(1.0, effectiveMultiplier)).toFixed(4));
  }

  /**
   * Resolves media playback time with seamless modulo wrapping when looping is enabled.
   */
  public static evaluateLoopMediaTime(
    elapsedMediaSec: number,
    sourceDurationSec: number,
    loop: boolean
  ): number {
    if (!Number.isFinite(elapsedMediaSec) || elapsedMediaSec <= 0) {
      return 0;
    }
    if (!Number.isFinite(sourceDurationSec) || sourceDurationSec <= 0) {
      return Number(elapsedMediaSec.toFixed(4));
    }
    if (!loop) {
      return Number(Math.min(elapsedMediaSec, sourceDurationSec).toFixed(4));
    }
    const wrapped = ((elapsedMediaSec % sourceDurationSec) + sourceDurationSec) % sourceDurationSec;
    return Number(wrapped.toFixed(4));
  }

  /**
   * Computes output timeline duration in seconds for a source buffer played at `playbackRate`.
   */
  public static evaluateEffectivePlaybackDuration(
    sourceDurationSec: number,
    playbackRate: number
  ): number {
    const safeDur = Number.isFinite(sourceDurationSec) && sourceDurationSec > 0 ? sourceDurationSec : 0;
    const safeRate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1.0;
    return Number((safeDur / safeRate).toFixed(4));
  }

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
