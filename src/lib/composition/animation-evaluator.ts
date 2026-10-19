/**
 * Deterministic Layer Animation Evaluator
 *
 * Evaluates entrance and exit animations (fade, scale, pop, slide) for any visual layer
 * at an exact local time and duration.
 *
 * Mathematical Invariants:
 * 1. Pure function: zero side-effects, zero DOM/browser state dependencies.
 * 2. Deterministic: outputs identical multipliers and offsets for identical inputs.
 * 3. Bounded: entrance and exit intervals are clamped strictly within [0, clipDuration].
 * 4. Zero drift: 100% parity across real-time Studio Preview and WebGPU video export.
 */

import { CanonicalLayer } from './types';

export interface EvaluatedAnimation {
  /** Opacity multiplier to apply to the layer's base opacity [0.0 - 1.0] */
  readonly opacityMultiplier: number;
  /** Scale multiplier to apply to the layer's scale [0.0 - ...] */
  readonly scaleMultiplier: number;
  /** Horizontal translation offset in composition pixels */
  readonly translateX: number;
  /** Vertical translation offset in composition pixels */
  readonly translateY: number;
}

export const DEFAULT_EVALUATED_ANIMATION: EvaluatedAnimation = Object.freeze({
  opacityMultiplier: 1,
  scaleMultiplier: 1,
  translateX: 0,
  translateY: 0,
});

/**
 * Applies optional easing curve to normalized progress t in [0, 1].
 */
export function applyAnimationEasing(
  t: number,
  easing?: 'easeOut' | 'easeIn' | 'linear'
): number {
  const clamped = Math.max(0, Math.min(1, t));
  if (easing === 'easeIn') {
    return clamped * clamped;
  }
  if (easing === 'easeOut') {
    return Math.sin((clamped * Math.PI) / 2);
  }
  return clamped;
}

/**
 * Standard slide distance constant in composition space pixels.
 * Matches existing Studio Preview visual standard.
 */
export const DEFAULT_SLIDE_DISTANCE_PX = 35;

/**
 * Evaluates the animated transform and opacity state for a layer at a given local timestamp.
 *
 * @param animation The CanonicalLayer animation configuration (in / out)
 * @param localTimeSeconds Time elapsed since clip start (in seconds)
 * @param durationSeconds Total clip duration (in seconds)
 */
export function evaluateLayerAnimation(
  animation: CanonicalLayer['animation'] | undefined,
  localTimeSeconds: number,
  durationSeconds: number
): EvaluatedAnimation {
  if (!animation || (!animation.in && !animation.out)) {
    return DEFAULT_EVALUATED_ANIMATION;
  }

  const totalDuration = Math.max(0.001, durationSeconds || 1.0);
  const localTime = Math.max(0, localTimeSeconds ?? 0);

  let opacityMultiplier = 1;
  let scaleMultiplier = 1;
  let translateX = 0;
  let translateY = 0;

  const animIn = animation.in;
  const animOut = animation.out;

  // 1. Evaluate Entrance Animation (animIn)
  if (animIn && animIn.type && animIn.type !== 'none' && animIn.duration > 0) {
    const effectiveInDuration = Math.min(animIn.duration, totalDuration);
    if (localTime < effectiveInDuration) {
      const rawT = Math.max(0, Math.min(1, localTime / effectiveInDuration));
      const t = applyAnimationEasing(rawT, animIn.easing);

      switch (animIn.type) {
        case 'fade':
          opacityMultiplier *= t;
          break;

        case 'scale':
          scaleMultiplier *= 0.6 + 0.4 * t;
          break;

        case 'pop':
          // Anticipation pop: scales up to 1.15 at 65% duration, then settles back to 1.0
          scaleMultiplier *= t < 0.65
            ? (t / 0.65) * 1.15
            : 1.15 - ((t - 0.65) / 0.35) * 0.15;
          break;

        case 'slide': {
          const dist = DEFAULT_SLIDE_DISTANCE_PX * (1 - t);
          if (animIn.direction === 'up') translateY += dist;
          else if (animIn.direction === 'down') translateY -= dist;
          else if (animIn.direction === 'left') translateX += dist;
          else if (animIn.direction === 'right') translateX -= dist;
          else translateY += dist; // Default slide direction: up
          opacityMultiplier *= t;
          break;
        }

        default:
          break;
      }
    }
  }

  // 2. Evaluate Exit Animation (animOut)
  if (animOut && animOut.type && animOut.type !== 'none' && animOut.duration > 0) {
    const effectiveOutDuration = Math.min(animOut.duration, totalDuration);
    const timeLeft = totalDuration - localTime;

    if (timeLeft < effectiveOutDuration && timeLeft >= 0) {
      const rawT = Math.max(0, Math.min(1, timeLeft / effectiveOutDuration));
      const t = applyAnimationEasing(rawT, animOut.easing);

      switch (animOut.type) {
        case 'fade':
          opacityMultiplier *= t;
          break;

        case 'scale':
          scaleMultiplier *= 0.6 + 0.4 * t;
          break;

        case 'pop':
          scaleMultiplier *= t < 0.65
            ? (t / 0.65) * 1.15
            : 1.15 - ((t - 0.65) / 0.35) * 0.15;
          break;

        case 'slide': {
          const dist = DEFAULT_SLIDE_DISTANCE_PX * (1 - t);
          if (animOut.direction === 'up') translateY -= dist;
          else if (animOut.direction === 'down') translateY += dist;
          else if (animOut.direction === 'left') translateX -= dist;
          else if (animOut.direction === 'right') translateX += dist;
          else translateY -= dist; // Default slide direction: up
          opacityMultiplier *= t;
          break;
        }

        default:
          break;
      }
    } else if (timeLeft < 0) {
      // Past clip boundary with exit animation configured
      opacityMultiplier = 0;
    }
  }

  return {
    opacityMultiplier: Math.max(0, Math.min(1, opacityMultiplier)),
    scaleMultiplier: Math.max(0, scaleMultiplier),
    translateX,
    translateY,
  };
}
