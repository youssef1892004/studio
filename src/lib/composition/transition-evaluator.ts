/**
 * Unified Pure Transition Evaluator (Preview <-> WebGPU/Canvas Export Parity)
 *
 * Single source of truth for transition geometry, opacity, filters, flashes,
 * and clip masks consumed by BOTH `LayerRenderer.tsx` (Live Preview) and
 * `WebGPUCompositor.ts` (WebCodecs Export).
 *
 * Guarantees:
 * - Pure deterministic function (zero DOM/browser dependencies in evaluateLayerTransition).
 * - Identical handling of `cross_dissolve` for BOTH `role: 'in'` and `role: 'out'`.
 * - Full support for directional wipes (`wipe_left`, `wipe_right`, `wipe_up`, `wipe_down`),
 *   slides, pushes, zooms, color/light dips, iris/shape masks, and digital glitches.
 */

import { CanonicalLayer } from './types';
import { TransitionRenderer } from '../transitions/TransitionRenderer';

export interface EvaluatedTransitionClip {
  readonly kind:
    | 'rect'
    | 'circle'
    | 'diagonal'
    | 'diamond'
    | 'radial_sector'
    | 'soft_mask_right'
    | 'pixel_dissolve';
  readonly progress: number;
  readonly direction?: string;
  readonly pixelSize?: number;
  /** Normalized [0..1] inset fractions for kind === 'rect' */
  readonly insetTop?: number;
  readonly insetRight?: number;
  readonly insetBottom?: number;
  readonly insetLeft?: number;
}

export interface EvaluatedTransitionFlash {
  readonly color: string;
  readonly opacity: number;
  readonly mixBlendMode: 'normal' | 'screen' | 'lighten';
}

export interface EvaluatedLayerTransition {
  readonly active: boolean;
  readonly presetId: string;
  readonly isIncoming: boolean;
  readonly progress: number;
  readonly opacityMultiplier: number;
  readonly translateX: number;
  readonly translateY: number;
  readonly scaleMultiplier: number;
  readonly skewXDeg: number;
  readonly zIndexDelta: number;
  readonly filterCss?: string;
  readonly flashOverlay?: EvaluatedTransitionFlash;
  readonly clip?: EvaluatedTransitionClip;
  readonly rgbSplitOffsetPx?: number;
  readonly glitchMode?: 'digital_glitch' | 'horizontal_glitch' | 'signal_distortion';
  readonly glitchIntensity?: number;
}

export interface TransitionEvaluationInput {
  readonly layer: CanonicalLayer;
  readonly localFrame: number;
  readonly localTimeSeconds: number;
  readonly fps: number;
  readonly width: number;
  readonly height: number;
}

export const INACTIVE_TRANSITION: EvaluatedLayerTransition = Object.freeze({
  active: false,
  presetId: '',
  isIncoming: false,
  progress: 0,
  opacityMultiplier: 1,
  translateX: 0,
  translateY: 0,
  scaleMultiplier: 1,
  skewXDeg: 0,
  zIndexDelta: 0,
});

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const easeInOutCubic = (p: number): number =>
  p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
const easeOutQuad = (p: number): number => 1 - (1 - p) * (1 - p);

/**
 * Evaluates the active transition (incoming or outgoing) on a CanonicalLayer
 * at an exact local frame / timestamp.
 */
export function evaluateLayerTransition(
  input: TransitionEvaluationInput
): EvaluatedLayerTransition {
  const { layer, localFrame, localTimeSeconds, width, height } = input;
  const fps = Math.max(1, input.fps || 30);

  const transIn = layer.transitions?.in;
  const transOut = layer.transitions?.out;
  let activeTransition: CanonicalLayer['transition'] | undefined;

  const currentFrame = layer.startFrame + localFrame;
  if (
    transIn &&
    typeof transIn.transitionStartFrame === 'number' &&
    typeof transIn.transitionEndFrame === 'number' &&
    currentFrame >= transIn.transitionStartFrame &&
    currentFrame <= transIn.transitionEndFrame
  ) {
    activeTransition = transIn;
  } else if (
    transOut &&
    typeof transOut.transitionStartFrame === 'number' &&
    typeof transOut.transitionEndFrame === 'number' &&
    currentFrame >= transOut.transitionStartFrame &&
    currentFrame <= transOut.transitionEndFrame
  ) {
    activeTransition = transOut;
  } else if (layer.transition) {
    const t = layer.transition;
    if (
      typeof t.transitionStartFrame === 'number' &&
      typeof t.transitionEndFrame === 'number'
    ) {
      if (currentFrame >= t.transitionStartFrame && currentFrame <= t.transitionEndFrame) {
        activeTransition = t;
      }
    } else {
      const transDuration = t.duration || 0.5;
      const transFrames = Math.max(1, Math.round(transDuration * fps));
      const totalFrames = layer.durationFrames || fps;
      if (t.role === 'out') {
        const startOutFrame = Math.max(0, totalFrames - transFrames);
        if (localFrame >= startOutFrame && localFrame <= totalFrames) {
          activeTransition = t;
        }
      } else if (localFrame >= 0 && localFrame <= transFrames) {
        activeTransition = t;
      }
    }
  }

  if (!activeTransition) {
    return INACTIVE_TRANSITION;
  }

  const isIncoming = activeTransition.role !== 'out';
  let inTransition = false;
  let p = 0;

  if (
    typeof activeTransition.transitionStartFrame === 'number' &&
    typeof activeTransition.transitionEndFrame === 'number'
  ) {
    if (
      currentFrame >= activeTransition.transitionStartFrame &&
      currentFrame <= activeTransition.transitionEndFrame
    ) {
      inTransition = true;
      const totalFrames = Math.max(
        1,
        activeTransition.transitionEndFrame - activeTransition.transitionStartFrame
      );
      p = clamp01((currentFrame - activeTransition.transitionStartFrame) / totalFrames);
    }
  } else {
    const transDuration = Math.max(0.001, activeTransition.duration || 0.5);
    const totalDurationSec = (layer.durationFrames || fps) / fps;
    if (activeTransition.role === 'out') {
      const startOutSec = Math.max(0, totalDurationSec - transDuration);
      if (localTimeSeconds >= startOutSec && localTimeSeconds <= totalDurationSec) {
        inTransition = true;
        p = clamp01((localTimeSeconds - startOutSec) / transDuration);
      }
    } else if (localTimeSeconds >= 0 && localTimeSeconds <= transDuration) {
      inTransition = true;
      p = clamp01(localTimeSeconds / transDuration);
    }
  }

  if (!inTransition) {
    return INACTIVE_TRANSITION;
  }

  const presetId = activeTransition.presetId || 'cross_dissolve';
  const params = activeTransition.params || {};

  let opacityMultiplier = 1;
  let translateX = 0;
  let translateY = 0;
  let scaleMultiplier = 1;
  let skewXDeg = 0;
  let zIndexDelta = 0;
  let filterCss: string | undefined;
  let flashOverlay: EvaluatedTransitionFlash | undefined;
  let clip: EvaluatedTransitionClip | undefined;
  let rgbSplitOffsetPx: number | undefined;
  let glitchMode: EvaluatedLayerTransition['glitchMode'];
  let glitchIntensity: number | undefined;

  const isOutgoingOnTop =
    presetId === 'iris_close' ||
    presetId.startsWith('reveal') ||
    presetId === 'zoom_out';
  if (isOutgoingOnTop) {
    zIndexDelta = !isIncoming ? 2 : -1;
  }

  const dir: string =
    activeTransition.direction ||
    params.direction ||
    (presetId.endsWith('right')
      ? 'right'
      : presetId.endsWith('up')
        ? 'up'
        : presetId.endsWith('down')
          ? 'down'
          : 'left');

  switch (presetId) {
    // --- A. Basic & Opacity ---
    case 'hard_cut':
      if (isIncoming ? p < 0.5 : p >= 0.5) {
        opacityMultiplier = 0;
      }
      break;

    case 'cross_dissolve':
      opacityMultiplier = isIncoming ? p : 1 - p;
      break;

    case 'smooth_opacity': {
      const eased = easeInOutCubic(p);
      opacityMultiplier = isIncoming ? eased : 1 - eased;
      break;
    }

    case 'cinematic_dissolve': {
      const pEase = p * p * (3 - 2 * p);
      opacityMultiplier = isIncoming ? pEase : 1 - pEase;
      break;
    }

    case 'fade_black':
    case 'fade_white':
    case 'dip_to_color':
    case 'film_fade': {
      const isWhite = presetId === 'fade_white';
      const isFilm = presetId === 'film_fade';
      const dipColor = isWhite ? '#ffffff' : isFilm ? '#100b08' : params.color || '#000000';
      if (p <= 0.5) {
        opacityMultiplier = isIncoming ? 0 : (0.5 - p) * 2;
        flashOverlay = { color: dipColor, opacity: p * 2, mixBlendMode: 'normal' };
      } else {
        opacityMultiplier = isIncoming ? (p - 0.5) * 2 : 0;
        flashOverlay = { color: dipColor, opacity: (1 - p) * 2, mixBlendMode: 'normal' };
      }
      break;
    }

    case 'blur_dissolve':
    case 'soft_blur': {
      opacityMultiplier = isIncoming ? p : 1 - p;
      const maxBlur =
        typeof params.blurAmount === 'number'
          ? params.blurAmount
          : presetId === 'soft_blur'
            ? 22
            : 16;
      const blur = Math.sin(p * Math.PI) * maxBlur;
      if (blur > 0.5) filterCss = `blur(${blur.toFixed(1)}px)`;
      break;
    }

    // --- B. Directional Wipes (Parity across Preview & Export) ---
    case 'wipe_left':
    case 'wipe_right':
    case 'wipe_up':
    case 'wipe_down': {
      const easeP = easeInOutCubic(p);
      if (isIncoming) {
        if (easeP <= 0.001) {
          opacityMultiplier = 0;
        } else if (easeP < 0.999) {
          clip = {
            kind: 'rect',
            progress: easeP,
            direction: dir,
            insetTop: presetId === 'wipe_up' ? 1 - easeP : 0,
            insetRight: presetId === 'wipe_left' ? 1 - easeP : 0,
            insetBottom: presetId === 'wipe_down' ? 1 - easeP : 0,
            insetLeft: presetId === 'wipe_right' ? 1 - easeP : 0,
          };
        }
      } else {
        if (easeP >= 0.999) {
          opacityMultiplier = 0;
        } else if (easeP > 0.001) {
          clip = {
            kind: 'rect',
            progress: 1 - easeP,
            direction: dir,
            insetTop: presetId === 'wipe_down' ? easeP : 0,
            insetRight: presetId === 'wipe_right' ? easeP : 0,
            insetBottom: presetId === 'wipe_up' ? easeP : 0,
            insetLeft: presetId === 'wipe_left' ? easeP : 0,
          };
        }
      }
      break;
    }

    // --- C. Movement Transitions ---
    case 'push':
    case 'push_left':
    case 'push_right':
    case 'push_up':
    case 'push_down': {
      const easeP = easeInOutCubic(p);
      if (dir === 'left') {
        translateX = isIncoming ? width * (1 - easeP) : -width * easeP;
      } else if (dir === 'right') {
        translateX = isIncoming ? -width * (1 - easeP) : width * easeP;
      } else if (dir === 'up') {
        translateY = isIncoming ? height * (1 - easeP) : -height * easeP;
      } else if (dir === 'down') {
        translateY = isIncoming ? -height * (1 - easeP) : height * easeP;
      }
      break;
    }

    case 'slide':
    case 'slide_left':
    case 'slide_right':
    case 'slide_up':
    case 'slide_down': {
      const easeP = easeOutQuad(p);
      if (isIncoming) {
        if (dir === 'left') translateX = width * (1 - easeP);
        else if (dir === 'right') translateX = -width * (1 - easeP);
        else if (dir === 'up') translateY = height * (1 - easeP);
        else if (dir === 'down') translateY = -height * (1 - easeP);
      } else {
        // Outgoing slide glides out smoothly when paired or standalone
        if (dir === 'left') translateX = -width * easeP;
        else if (dir === 'right') translateX = width * easeP;
        else if (dir === 'up') translateY = -height * easeP;
        else if (dir === 'down') translateY = height * easeP;
      }
      break;
    }

    case 'reveal':
    case 'reveal_left':
    case 'reveal_right':
    case 'reveal_up':
    case 'reveal_down': {
      const easeP = easeInOutCubic(p);
      if (!isIncoming) {
        if (dir === 'left') translateX = -width * easeP;
        else if (dir === 'right') translateX = width * easeP;
        else if (dir === 'up') translateY = -height * easeP;
        else if (dir === 'down') translateY = height * easeP;
      }
      break;
    }

    case 'whip_pan':
    case 'whip_pan_left':
    case 'whip_pan_right': {
      const easeP = easeInOutCubic(p);
      if (dir === 'left') {
        translateX = isIncoming ? width * (1 - easeP) : -width * easeP;
      } else {
        translateX = isIncoming ? -width * (1 - easeP) : width * easeP;
      }
      const maxBlur = typeof params.blurAmount === 'number' ? params.blurAmount : 20;
      const blur = Math.sin(p * Math.PI) * maxBlur;
      if (blur > 0.5) filterCss = `blur(${blur.toFixed(1)}px)`;
      break;
    }

    // --- D. Zoom Transitions ---
    case 'zoom_in':
      if (isIncoming) {
        scaleMultiplier = 0.2 + 0.8 * p;
        opacityMultiplier = Math.min(1, p * 1.5);
      } else {
        scaleMultiplier = 1.0 + 0.35 * p;
        opacityMultiplier = Math.max(0, 1 - p * 1.25);
      }
      break;

    case 'zoom_out':
      if (isIncoming) {
        scaleMultiplier = 1.15 - 0.15 * p;
        opacityMultiplier = p;
      } else {
        scaleMultiplier = 1.0 - 0.5 * p;
        opacityMultiplier = 1 - p;
      }
      break;

    case 'zoom_through':
      if (p < 0.5) {
        const t = p * 2;
        if (!isIncoming) {
          scaleMultiplier = 1.0 + 2.5 * t;
          opacityMultiplier = 1 - t;
        } else {
          opacityMultiplier = 0;
        }
      } else {
        const t = (p - 0.5) * 2;
        if (isIncoming) {
          scaleMultiplier = 0.2 + 0.8 * t;
          opacityMultiplier = t;
        } else {
          opacityMultiplier = 0;
        }
      }
      break;

    case 'smooth_scale': {
      const easeP = easeInOutCubic(p);
      if (isIncoming) {
        scaleMultiplier = 0.85 + 0.15 * easeP;
        opacityMultiplier = easeP;
      } else {
        scaleMultiplier = 1.0 + 0.15 * Math.sin(easeP * Math.PI);
        opacityMultiplier = 1 - easeP;
      }
      break;
    }

    case 'zoom_blur': {
      const easeP = easeInOutCubic(p);
      if (isIncoming) {
        scaleMultiplier = 0.85 + 0.15 * easeP;
        opacityMultiplier = easeP;
      } else {
        scaleMultiplier = 1.0 - 0.15 * easeP;
        opacityMultiplier = 1 - easeP;
      }
      const maxBlur = typeof params.blurAmount === 'number' ? params.blurAmount : 18;
      const blur = Math.sin(p * Math.PI) * maxBlur;
      if (blur > 0.5) filterCss = `blur(${blur.toFixed(1)}px)`;
      break;
    }

    case 'center_zoom':
      if (isIncoming) {
        scaleMultiplier = 1.5 - 0.5 * p;
        opacityMultiplier = p;
      } else {
        scaleMultiplier = 1.0 + 0.5 * p;
        opacityMultiplier = 1 - p;
      }
      break;

    // --- E. Light & Flash ---
    case 'light_leak':
      opacityMultiplier = isIncoming ? p : 1 - p;
      flashOverlay = {
        color: '#ff9933',
        opacity: Math.sin(p * Math.PI) * (typeof params.intensity === 'number' ? params.intensity : 0.85),
        mixBlendMode: 'screen',
      };
      break;

    case 'film_burn':
      opacityMultiplier = isIncoming ? p : 1 - p;
      flashOverlay = {
        color: '#ff5522',
        opacity: Math.sin(p * Math.PI) * (typeof params.intensity === 'number' ? params.intensity : 0.9),
        mixBlendMode: 'screen',
      };
      break;

    case 'white_flash':
      opacityMultiplier = isIncoming ? (p < 0.5 ? 0 : 1) : p < 0.5 ? 1 : 0;
      flashOverlay = {
        color: '#ffffff',
        opacity: Math.sin(p * Math.PI) * (typeof params.intensity === 'number' ? params.intensity : 0.95),
        mixBlendMode: 'screen',
      };
      break;

    case 'soft_flash':
      opacityMultiplier = isIncoming ? p : 1 - p;
      flashOverlay = {
        color: '#ffffff',
        opacity: Math.sin(p * Math.PI) * (typeof params.intensity === 'number' ? params.intensity : 0.7),
        mixBlendMode: 'screen',
      };
      break;

    case 'exposure_flash': {
      const intensity = typeof params.intensity === 'number' ? params.intensity : 0.95;
      const flash = Math.pow(Math.sin(p * Math.PI), 2) * intensity;
      opacityMultiplier = isIncoming ? p : 1 - p;
      filterCss = `brightness(${(1 + flash * 1.8).toFixed(2)}) contrast(${(1 + flash * 0.35).toFixed(2)})`;
      flashOverlay = { color: '#ffffff', opacity: flash * 0.82, mixBlendMode: 'screen' };
      break;
    }

    case 'brightness_dip': {
      const intensity = typeof params.intensity === 'number' ? params.intensity : 0.85;
      const dip = Math.sin(p * Math.PI) * intensity;
      opacityMultiplier = isIncoming ? p : 1 - p;
      filterCss = `brightness(${Math.max(0, 1 - dip * 0.92).toFixed(2)})`;
      flashOverlay = { color: '#000000', opacity: dip * 0.95, mixBlendMode: 'normal' };
      break;
    }

    case 'color_flash': {
      const intensity = Math.sin(p * Math.PI) * (typeof params.intensity === 'number' ? params.intensity : 0.85);
      opacityMultiplier = isIncoming ? p : 1 - p;
      flashOverlay = { color: params.color || '#3b82f6', opacity: intensity, mixBlendMode: 'screen' };
      break;
    }

    // --- F. Glitch & Digital ---
    case 'digital_glitch': {
      const intensity = Math.sin(p * Math.PI) * (typeof params.intensity === 'number' ? params.intensity : 1.0);
      if (isIncoming ? p < 0.5 : p >= 0.5) opacityMultiplier = 0;
      translateX = Math.sin(p * 75) * 35 * intensity;
      skewXDeg = Math.sin(p * 45) * 8 * intensity;
      filterCss = `contrast(${(1 + intensity * 0.8).toFixed(2)})`;
      flashOverlay = { color: '#ffffff', opacity: intensity * 0.25, mixBlendMode: 'screen' };
      glitchMode = 'digital_glitch';
      glitchIntensity = intensity;
      break;
    }

    case 'rgb_split': {
      const intensity = Math.sin(p * Math.PI) * (typeof params.intensity === 'number' ? params.intensity : 1.0);
      opacityMultiplier = isIncoming ? p : 1 - p;
      const offset = Math.round(intensity * 18);
      if (offset >= 1) {
        rgbSplitOffsetPx = offset;
      }
      if (intensity > 0.05) {
        translateX = (isIncoming ? 1 : -1) * intensity * 10;
        filterCss = `contrast(${(1 + intensity * 0.35).toFixed(2)})`;
      }
      break;
    }

    case 'horizontal_glitch': {
      const intensity = Math.sin(p * Math.PI) * (typeof params.intensity === 'number' ? params.intensity : 1.0);
      if (isIncoming ? p < 0.5 : p >= 0.5) opacityMultiplier = 0;
      translateX = (Math.sin(p * 90) > 0 ? 1 : -1) * (20 * intensity);
      filterCss = `contrast(${(1 + intensity * 0.7).toFixed(2)}) brightness(${(1 + intensity * 0.2).toFixed(2)})`;
      flashOverlay = { color: '#ffffff', opacity: intensity * 0.2, mixBlendMode: 'screen' };
      glitchMode = 'horizontal_glitch';
      glitchIntensity = intensity;
      break;
    }

    case 'signal_distortion': {
      const intensity = Math.sin(p * Math.PI) * (typeof params.intensity === 'number' ? params.intensity : 1.0);
      if (isIncoming ? p < 0.5 : p >= 0.5) opacityMultiplier = 0;
      translateY = Math.sin(p * 45) * 16 * intensity;
      translateX = Math.sin(p * 90) * 8 * intensity;
      filterCss = `contrast(${(1 + intensity * 0.5).toFixed(2)})`;
      flashOverlay = { color: '#ffffff', opacity: intensity * 0.2, mixBlendMode: 'screen' };
      glitchMode = 'signal_distortion';
      glitchIntensity = intensity;
      break;
    }

    // --- G. Creative & Shape Masks ---
    case 'circular_wipe':
    case 'iris_open': {
      if (isIncoming) {
        if (p <= 0.001) opacityMultiplier = 0;
        else if (p < 0.999) {
          clip = { kind: 'circle', progress: p, direction: presetId === 'iris_open' ? 'center' : dir };
        }
      }
      break;
    }

    case 'iris_close': {
      if (!isIncoming) {
        if (p >= 0.999) opacityMultiplier = 0;
        else if (p > 0.001) {
          clip = { kind: 'circle', progress: 1 - p, direction: 'center' };
        }
      }
      break;
    }

    case 'diagonal_wipe': {
      if (isIncoming) {
        if (p <= 0.001) opacityMultiplier = 0;
        else if (p < 0.999) clip = { kind: 'diagonal', progress: p };
      }
      break;
    }

    case 'geometric_wipe': {
      if (isIncoming) {
        if (p <= 0.001) opacityMultiplier = 0;
        else if (p < 0.999) clip = { kind: 'diamond', progress: p };
      }
      break;
    }

    case 'radial_reveal': {
      if (isIncoming) {
        if (p <= 0.001) opacityMultiplier = 0;
        else if (p < 0.999) clip = { kind: 'radial_sector', progress: p };
      }
      break;
    }

    case 'soft_mask_reveal': {
      if (isIncoming) {
        if (p <= 0.001) opacityMultiplier = 0;
        else if (p < 0.999) clip = { kind: 'soft_mask_right', progress: p };
      }
      break;
    }

    case 'pixel_dissolve': {
      if (isIncoming) {
        if (p <= 0.001) opacityMultiplier = 0;
        else if (p < 0.999) {
          clip = {
            kind: 'pixel_dissolve',
            progress: p,
            pixelSize: Math.max(8, Number(params.pixelSize) || 24),
          };
        }
      }
      break;
    }

    default:
      opacityMultiplier = isIncoming ? p : 1 - p;
      break;
  }

  return {
    active: true,
    presetId,
    isIncoming,
    progress: p,
    opacityMultiplier: clamp01(opacityMultiplier),
    translateX,
    translateY,
    scaleMultiplier: Math.max(0.001, scaleMultiplier),
    skewXDeg,
    zIndexDelta,
    filterCss,
    flashOverlay,
    clip,
    rgbSplitOffsetPx,
    glitchMode,
    glitchIntensity,
  };
}

/**
 * Applies an evaluated transition clip mask onto a centered Canvas 2D context
 * where (0, 0) is the layer center and bounds span [-w/2..w/2, -h/2..h/2].
 */
export function applyTransitionClipToCanvas(
  ctx: CanvasRenderingContext2D,
  clip: EvaluatedTransitionClip,
  w: number,
  h: number
): void {
  const p = clamp01(clip.progress);
  const dX = -w * 0.5;
  const dY = -h * 0.5;

  switch (clip.kind) {
    case 'rect': {
      const top = clamp01(clip.insetTop ?? 0) * h;
      const right = clamp01(clip.insetRight ?? 0) * w;
      const bottom = clamp01(clip.insetBottom ?? 0) * h;
      const left = clamp01(clip.insetLeft ?? 0) * w;
      const rw = Math.max(0, w - left - right);
      const rh = Math.max(0, h - top - bottom);
      ctx.beginPath();
      ctx.rect(dX + left, dY + top, rw, rh);
      ctx.clip();
      break;
    }
    case 'circle': {
      const maxR = Math.hypot(w, h) * 1.2;
      const dir = clip.direction || 'center';
      const cX = dir === 'left' ? -w * 0.5 : dir === 'right' ? w * 0.5 : 0;
      const cY = dir === 'up' ? -h * 0.5 : dir === 'down' ? h * 0.5 : 0;
      ctx.beginPath();
      ctx.arc(cX, cY, p * maxR, 0, Math.PI * 2);
      ctx.clip();
      break;
    }
    case 'diagonal': {
      const maxDist = w + h;
      const d = p * maxDist;
      ctx.beginPath();
      ctx.moveTo(dX, dY);
      ctx.lineTo(dX + Math.min(w, d), dY);
      if (d > w) ctx.lineTo(dX + w, dY + Math.min(h, d - w));
      if (d > h) ctx.lineTo(dX + Math.min(w, d - h), dY + h);
      ctx.lineTo(dX, dY + Math.min(h, d));
      ctx.closePath();
      ctx.clip();
      break;
    }
    case 'diamond': {
      const maxD = (w + h) * 0.75;
      const d = p * maxD;
      ctx.beginPath();
      ctx.moveTo(0, -d);
      ctx.lineTo(d, 0);
      ctx.lineTo(0, d);
      ctx.lineTo(-d, 0);
      ctx.closePath();
      ctx.clip();
      break;
    }
    case 'radial_sector': {
      const radius = Math.hypot(w, h);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, radius, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      break;
    }
    case 'soft_mask_right': {
      const feather = w * 0.18;
      const splitW = p * (w + feather * 2) - feather;
      ctx.beginPath();
      ctx.rect(dX, dY, Math.max(0, splitW), h);
      ctx.clip();
      break;
    }
    case 'pixel_dissolve': {
      const cellSize = Math.max(8, clip.pixelSize || 24);
      const cols = Math.ceil(w / cellSize);
      const rows = Math.ceil(h / cellSize);
      ctx.beginPath();
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (TransitionRenderer.cellThreshold(c, r) < p) {
            ctx.rect(dX + c * cellSize, dY + r * cellSize, cellSize, cellSize);
          }
        }
      }
      ctx.clip();
      break;
    }
  }
}
