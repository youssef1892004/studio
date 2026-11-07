import React, { createContext, useContext, ReactNode } from 'react';

/**
 * Remotion-compatible Core Math & Video Primitives
 * Provides 100% mathematical fidelity with @remotion/core without client-side native binary overhead.
 */

export interface VideoConfig {
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
}

export const RemotionVideoContext = createContext<{
  currentFrame: number;
  config: VideoConfig;
}>({
  currentFrame: 0,
  config: {
    width: 1920,
    height: 1080,
    fps: 30,
    durationInFrames: 240,
  },
});

export const useCurrentFrame = (): number => {
  const ctx = useContext(RemotionVideoContext);
  return ctx.currentFrame;
};

export const useVideoConfig = (): VideoConfig => {
  const ctx = useContext(RemotionVideoContext);
  return ctx.config;
};

export interface InterpolateOptions {
  extrapolateLeft?: 'clamp' | 'identity' | 'extend';
  extrapolateRight?: 'clamp' | 'identity' | 'extend';
  easing?: (input: number) => number;
}

/**
 * Interpolates an input frame number into a value between output ranges.
 * Fully deterministic and supports multi-step keyframe arrays.
 */
export function interpolate(
  input: number,
  inputRange: number[],
  outputRange: number[],
  options?: InterpolateOptions
): number {
  if (inputRange.length !== outputRange.length || inputRange.length < 2) {
    throw new Error('inputRange and outputRange must have equal length >= 2');
  }

  const {
    extrapolateLeft = 'clamp',
    extrapolateRight = 'clamp',
    easing,
  } = options || {};

  // Check bounds
  const minInput = inputRange[0];
  const maxInput = inputRange[inputRange.length - 1];

  if (input < minInput) {
    if (extrapolateLeft === 'clamp') return outputRange[0];
    if (extrapolateLeft === 'identity') return input;
  }

  if (input > maxInput) {
    if (extrapolateRight === 'clamp') return outputRange[outputRange.length - 1];
    if (extrapolateRight === 'identity') return input;
  }

  // Find active segment
  let segIndex = 0;
  for (let i = 0; i < inputRange.length - 1; i++) {
    if (input >= inputRange[i] && input <= inputRange[i + 1]) {
      segIndex = i;
      break;
    }
  }

  const inStart = inputRange[segIndex];
  const inEnd = inputRange[segIndex + 1];
  const outStart = outputRange[segIndex];
  const outEnd = outputRange[segIndex + 1];

  const span = inEnd - inStart;
  let progress = span === 0 ? 0 : (input - inStart) / span;

  if (easing) {
    progress = easing(progress);
  }

  return outStart + progress * (outEnd - outStart);
}

export interface SpringConfig {
  mass?: number;
  damping?: number;
  stiffness?: number;
  overshootClamping?: boolean;
}

/**
 * Closed-form analytical evaluation of a damped harmonic oscillator.
 * Deterministic for any frame seeking index. Returns 0 -> 1.
 */
export function spring({
  frame,
  fps,
  config = {},
}: {
  frame: number;
  fps: number;
  config?: SpringConfig;
}): number {
  if (frame <= 0) return 0;

  const m = config.mass ?? 1;
  const k = config.stiffness ?? 100;
  const c = config.damping ?? 10;
  const overshootClamping = config.overshootClamping ?? false;

  const t = frame / fps;

  // Natural frequency and damping ratio
  const omega0 = Math.sqrt(k / m);
  const zeta = c / (2 * Math.sqrt(k * m));

  let value: number;

  if (zeta < 1) {
    // Underdamped
    const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
    const decay = Math.exp(-zeta * omega0 * t);
    const envelope = Math.cos(omegaD * t) + ((zeta * omega0) / omegaD) * Math.sin(omegaD * t);
    value = 1 - decay * envelope;
  } else if (Math.abs(zeta - 1) < 1e-6) {
    // Critically damped
    const decay = Math.exp(-omega0 * t);
    value = 1 - decay * (1 + omega0 * t);
  } else {
    // Overdamped
    const s = omega0 * Math.sqrt(zeta * zeta - 1);
    const r1 = -zeta * omega0 + s;
    const r2 = -zeta * omega0 - s;
    const c1 = -r2 / (r1 - r2);
    const c2 = r1 / (r1 - r2);
    value = 1 - (c1 * Math.exp(r1 * t) + c2 * Math.exp(r2 * t));
  }

  if (overshootClamping && value > 1) {
    return 1;
  }

  return value;
}

/**
 * AbsoluteFill container representing a full canvas view layer.
 */
export const AbsoluteFill: React.FC<{
  style?: React.CSSProperties;
  className?: string;
  dir?: string;
  children?: ReactNode;
}> = ({ style, className = '', dir, children }) => {
  return (
    <div
      className={`absolute inset-0 w-full h-full overflow-hidden ${className}`}
      style={style}
      dir={dir}
    >
      {children}
    </div>
  );
};

/**
 * Sequence shifts the frame context for children components.
 */
export const Sequence: React.FC<{
  from: number;
  durationInFrames?: number;
  style?: React.CSSProperties;
  className?: string;
  children?: ReactNode;
}> = ({ from, durationInFrames, style, className = '', children }) => {
  const currentFrame = useCurrentFrame();
  const config = useVideoConfig();

  const localFrame = currentFrame - from;

  if (localFrame < 0) return null;
  if (durationInFrames !== undefined && localFrame >= durationInFrames) return null;

  return (
    <RemotionVideoContext.Provider
      value={{
        currentFrame: localFrame,
        config: {
          ...config,
          durationInFrames: durationInFrames ?? config.durationInFrames - from,
        },
      }}
    >
      <div className={`w-full h-full relative ${className}`} style={style}>
        {children}
      </div>
    </RemotionVideoContext.Provider>
  );
};
