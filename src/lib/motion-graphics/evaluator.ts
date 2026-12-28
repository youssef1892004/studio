import {
  AnimationTimeSpace,
  CoordinateSpace,
  EasingType,
  EvaluatedCameraLayerTransform,
  EvaluatedElementState,
  MotionAnimation,
  MotionCompatibilityWarning,
  MotionElement,
  MotionGraphicsDocument,
  MotionKeyframe,
  SpringConfig,
} from './types';
import {
  deterministicProceduralNoise,
  isSupportedProceduralFxKind,
} from './procedural-fx-canvas';

export interface CameraRigSegment2D {
  startSec: number;
  endSec: number;
  startScale: number;
  endScale: number;
  startXPercent?: number;
  endXPercent?: number;
  startYPercent?: number;
  endYPercent?: number;
  startRotateDeg?: number;
  endRotateDeg?: number;
  startRotateXDeg?: number;
  endRotateXDeg?: number;
  startRotateYDeg?: number;
  endRotateYDeg?: number;
  easing?: EasingType;
}

export interface CameraPulseBeat2D {
  startSec: number;
  durationSec: number;
  scaleDelta?: number;
  xDeltaPercent?: number;
  yDeltaPercent?: number;
  jitterPx?: number;
  easing?: EasingType;
}

export interface SceneCameraRig2D {
  enabled?: boolean;
  startScale?: number;
  endScale?: number;
  startXPercent?: number;
  endXPercent?: number;
  startYPercent?: number;
  endYPercent?: number;
  startRotateDeg?: number;
  endRotateDeg?: number;
  startRotateXDeg?: number;
  endRotateXDeg?: number;
  startRotateYDeg?: number;
  endRotateYDeg?: number;
  perspectivePx?: number;
  handheldAmpPx?: number;
  handheldFreqHz?: number;
  easing?: EasingType;
  originXPercent?: number;
  originYPercent?: number;
  parallaxByLayer?: boolean;
  segments?: CameraRigSegment2D[];
  pulses?: CameraPulseBeat2D[];
}

export interface EvaluatedCameraRigState2D {
  scale: number;
  txPercent: number;
  tyPercent: number;
  rotateDeg: number;
  rotateXDeg: number;
  rotateYDeg: number;
  perspectivePx: number;
  jitterX: number;
  jitterY: number;
  originXPercent: number;
  originYPercent: number;
}

/**
 * Pure deterministic analytical damped harmonic spring evaluator.
 * Guarantees evaluateSpring(0) === 0, evaluateSpring(1) === 1, and identical
 * values across scrubbing, preview, and WebCodecs export with zero mutable state.
 */
export function evaluateSpring(progress: number, config?: SpringConfig): number {
  const t = Math.max(0, Math.min(1, progress));
  if (t <= 0) return 0;
  if (t >= 1) return 1;

  const mass = Math.max(0.1, Number(config?.mass ?? 1));
  const stiffness = Math.max(1, Number(config?.stiffness ?? 180));
  const damping = Math.max(0.1, Number(config?.damping ?? 18));

  const omega0 = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));

  // Analytical horizon where envelope decays to < 0.5% error
  let settleSec: number;
  if (zeta < 0.9999) {
    settleSec = 5.5 / Math.max(0.25, zeta * omega0);
  } else if (zeta <= 1.0001) {
    settleSec = 6.5 / Math.max(0.25, omega0);
  } else {
    const slowRoot = omega0 * (zeta - Math.sqrt(zeta * zeta - 1));
    settleSec = 5.5 / Math.max(0.25, slowRoot);
  }

  const tau = t * settleSec;
  let yRaw: number;

  if (zeta < 0.9999) {
    const wd = omega0 * Math.sqrt(1 - zeta * zeta);
    const decay = Math.exp(-zeta * omega0 * tau);
    yRaw = 1 - decay * (Math.cos(wd * tau) + ((zeta * omega0) / wd) * Math.sin(wd * tau));
  } else if (zeta <= 1.0001) {
    yRaw = 1 - Math.exp(-omega0 * tau) * (1 + omega0 * tau);
  } else {
    const sq = Math.sqrt(zeta * zeta - 1);
    const r1 = omega0 * (zeta - sq);
    const r2 = omega0 * (zeta + sq);
    yRaw = 1 - (r2 * Math.exp(-r1 * tau) - r1 * Math.exp(-r2 * tau)) / (r2 - r1);
  }

  // Smooth C1 tail blend over the last 8% so boundary t=1 lands cleanly on 1.0
  if (t > 0.92) {
    const tailU = (t - 0.92) / 0.08;
    const smoothTail = tailU * tailU * (3 - 2 * tailU);
    return yRaw + (1 - yRaw) * smoothTail;
  }
  return yRaw;
}

// Pure deterministic easing curves
export const EASING_FUNCTIONS: Record<EasingType, (t: number) => number> = {
  linear: (t) => t,
  easeInOut: (t) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
  easeInQuad: (t) => t * t,
  easeOutQuad: (t) => t * (2 - t),
  easeInOutQuad: (t) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
  easeInCubic: (t) => t * t * t,
  easeOutCubic: (t) => --t * t * t + 1,
  easeInOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  easeOutBack: (t) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
  easeOutElastic: (t) => {
    if (t === 0) return 0;
    if (t === 1) return 1;
    const c4 = (2 * Math.PI) / 3;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
  },
  easeOutExpo: (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  easeInOutExpo: (t) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    return t < 0.5 ? Math.pow(2, 20 * t - 10) / 2 : (2 - Math.pow(2, -20 * t + 10)) / 2;
  },
  easeOutQuint: (t) => 1 - Math.pow(1 - t, 5),
  spring: (t) => evaluateSpring(t),
};

export function evaluateEasing(
  type: EasingType = 'easeOutQuad',
  progress: number,
  springConfig?: SpringConfig
): number {
  const clamped = Math.max(0, Math.min(1, progress));
  if (type === 'spring') {
    return evaluateSpring(clamped, springConfig);
  }
  const fn = EASING_FUNCTIONS[type] || EASING_FUNCTIONS.easeOutQuad;
  return fn(clamped);
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const lerpNum = (a: number, b: number, t: number): number => a + (b - a) * t;

const SUPPORTED_ELEMENT_TYPES = new Set<string>([
  'text',
  'shape',
  'card',
  'image',
  'video',
  'counter',
  'progress_bar',
  'progressBar',
  'badge',
  'divider',
  'region',
  'container',
  'icon',
  'waveform',
  'procedural_fx',
]);

export const SUPPORTED_ANIMATION_PRESETS = new Set<string>([
  'fade',
  'fade_in',
  'fade_out',
  'pop',
  'pop_in',
  'scale_up',
  'scale_down',
  'bounce_in',
  'overshoot_in',
  'badge_drop',
  'slideup',
  'fade_up',
  'slide_in_up',
  'slidedown',
  'slide_in_down',
  'slideleft',
  'slide_in_left',
  'slideright',
  'slide_in_right',
  'slide_out_up',
  'slide_out_down',
  'slide_out_left',
  'slide_out_right',
  'scalex',
  'divider_draw',
  'scaley',
  'count_up',
  'progress_fill',
  'float',
  'float_tilt',
  'pulse',
  'glow_pulse',
  'shimmer_sweep',
  'full_to_split',
  'split_to_full',
  'pip_enter',
  'pip_relocate',
  'wipe_reveal_left',
  'wipe_reveal_right',
  'wipe_reveal_down',
  'wipe_reveal_up',
  'radial_expand',
  'curtain_reveal',
  'card_flip_horizontal',
  'text_highlight_sweep',
  'stagger_cards',
  'pan_zoom_in',
  'pan_zoom_out',
  'pan_left_to_right',
  'typewriter_reveal',
  'glitch_out',
  'glitch_jitter',
  'strobe_flash',
  'scanline_sweep',
  'breathing_glow',
  'glow_expand',
  'pop_out',
  'zoom_out',
  'wipe_out',
]);

/**
 * Evaluates a scene-level camera rig deterministically at continuous `timeSeconds`
 * (using discrete frame index `Math.round(timeSeconds * fps)` strictly for pulse jitter).
 */
export function evaluateCameraRigAtTime(
  rig: SceneCameraRig2D | undefined,
  timeSeconds: number,
  durationSeconds: number,
  fps: number = 30
): EvaluatedCameraRigState2D {
  if (!rig || rig.enabled === false) {
    return {
      scale: 1,
      txPercent: 0,
      tyPercent: 0,
      rotateDeg: 0,
      rotateXDeg: 0,
      rotateYDeg: 0,
      perspectivePx: 1400,
      jitterX: 0,
      jitterY: 0,
      originXPercent: 50,
      originYPercent: 50,
    };
  }

  const safeFps = Math.max(1, fps);
  const discreteFrame = Math.round(Math.max(0, timeSeconds) * safeFps);
  const timeSec = Math.max(0, timeSeconds);
  const totalSec = Math.max(0.1, durationSeconds);

  const rigAny = rig as Record<string, any>;
  const resolvedStartScale = rig.startScale ?? rigAny.zoomStart ?? 1;
  const resolvedEndScale = rig.endScale ?? rigAny.zoomEnd ?? resolvedStartScale;
  const resolvedStartX = rig.startXPercent ?? rigAny.panStartX ?? 0;
  const resolvedEndX = rig.endXPercent ?? rigAny.panEndX ?? resolvedStartX;
  const resolvedStartY = rig.startYPercent ?? rigAny.panStartY ?? 0;
  const resolvedEndY = rig.endYPercent ?? rigAny.panEndY ?? resolvedStartY;
  const resolvedStartRot = rig.startRotateDeg ?? rigAny.tiltStartDeg ?? 0;
  const resolvedEndRot = rig.endRotateDeg ?? rigAny.tiltEndDeg ?? resolvedStartRot;
  const resolvedStartRotX = rig.startRotateXDeg ?? rigAny.rotateXStartDeg ?? 0;
  const resolvedEndRotX = rig.endRotateXDeg ?? rigAny.rotateXEndDeg ?? resolvedStartRotX;
  const resolvedStartRotY = rig.startRotateYDeg ?? rigAny.rotateYStartDeg ?? 0;
  const resolvedEndRotY = rig.endRotateYDeg ?? rigAny.rotateYEndDeg ?? resolvedStartRotY;

  let scale = resolvedStartScale;
  let txPercent = resolvedStartX;
  let tyPercent = resolvedStartY;
  let rotateDeg = resolvedStartRot;
  let rotateXDeg = resolvedStartRotX;
  let rotateYDeg = resolvedStartRotY;

  if (Array.isArray(rig.segments) && rig.segments.length > 0) {
    let firstSeg = rig.segments[0];
    let lastSeg = rig.segments[0];
    for (let i = 1; i < rig.segments.length; i++) {
      const s = rig.segments[i];
      if (s.startSec < firstSeg.startSec) firstSeg = s;
      if (s.endSec >= lastSeg.endSec) lastSeg = s;
    }

    if (timeSec <= firstSeg.startSec) {
      scale = firstSeg.startScale;
      txPercent = firstSeg.startXPercent ?? 0;
      tyPercent = firstSeg.startYPercent ?? 0;
      rotateDeg = firstSeg.startRotateDeg ?? rig.startRotateDeg ?? 0;
      rotateXDeg = firstSeg.startRotateXDeg ?? rig.startRotateXDeg ?? 0;
      rotateYDeg = firstSeg.startRotateYDeg ?? rig.startRotateYDeg ?? 0;
    } else if (timeSec >= lastSeg.endSec) {
      scale = lastSeg.endScale;
      txPercent = lastSeg.endXPercent ?? 0;
      tyPercent = lastSeg.endYPercent ?? 0;
      rotateDeg = lastSeg.endRotateDeg ?? rig.endRotateDeg ?? 0;
      rotateXDeg = lastSeg.endRotateXDeg ?? rig.endRotateXDeg ?? 0;
      rotateYDeg = lastSeg.endRotateYDeg ?? rig.endRotateYDeg ?? 0;
    } else {
      const sorted = rig.segments.length > 1 ? [...rig.segments].sort((a, b) => a.startSec - b.startSec) : rig.segments;
      for (let i = 0; i < sorted.length; i++) {
        const seg = sorted[i];
        if (timeSec >= seg.startSec && timeSec <= seg.endSec) {
          const span = Math.max(0.001, seg.endSec - seg.startSec);
          const rawT = clamp01((timeSec - seg.startSec) / span);
          const easedT = evaluateEasing(seg.easing || rig.easing || 'easeInOutCubic', rawT);
          scale = lerpNum(seg.startScale, seg.endScale, easedT);
          txPercent = lerpNum(seg.startXPercent ?? 0, seg.endXPercent ?? 0, easedT);
          tyPercent = lerpNum(seg.startYPercent ?? 0, seg.endYPercent ?? 0, easedT);
          rotateDeg = lerpNum(seg.startRotateDeg ?? 0, seg.endRotateDeg ?? 0, easedT);
          rotateXDeg = lerpNum(seg.startRotateXDeg ?? 0, seg.endRotateXDeg ?? 0, easedT);
          rotateYDeg = lerpNum(seg.startRotateYDeg ?? 0, seg.endRotateYDeg ?? 0, easedT);
          break;
        }
        if (i < sorted.length - 1 && timeSec > seg.endSec && timeSec < sorted[i + 1].startSec) {
          scale = seg.endScale;
          txPercent = seg.endXPercent ?? 0;
          tyPercent = seg.endYPercent ?? 0;
          rotateDeg = seg.endRotateDeg ?? 0;
          rotateXDeg = seg.endRotateXDeg ?? 0;
          rotateYDeg = seg.endRotateYDeg ?? 0;
          break;
        }
      }
    }
  } else {
    const rawT = clamp01(timeSec / totalSec);
    const easedT = evaluateEasing(rig.easing || 'easeInOutCubic', rawT);
    scale = lerpNum(resolvedStartScale, resolvedEndScale, easedT);
    txPercent = lerpNum(resolvedStartX, resolvedEndX, easedT);
    tyPercent = lerpNum(resolvedStartY, resolvedEndY, easedT);
    rotateDeg = lerpNum(resolvedStartRot, resolvedEndRot, easedT);
    rotateXDeg = lerpNum(resolvedStartRotX, resolvedEndRotX, easedT);
    rotateYDeg = lerpNum(resolvedStartRotY, resolvedEndRotY, easedT);
  }

  let jitterX = 0;
  let jitterY = 0;

  if (rig.handheldAmpPx && rig.handheldAmpPx > 0) {
    const freq = Math.max(0.4, rig.handheldFreqHz ?? 2.4);
    const amp = rig.handheldAmpPx;
    jitterX +=
      Math.sin(timeSec * freq * Math.PI * 2) * amp +
      Math.sin(timeSec * freq * 3.73 * Math.PI * 2 + 0.9) * amp * 0.45;
    jitterY +=
      Math.cos(timeSec * freq * 0.87 * Math.PI * 2 + 0.4) * amp * 0.72 +
      Math.cos(timeSec * freq * 4.19 * Math.PI * 2 + 1.7) * amp * 0.35;
  }

  if (Array.isArray(rig.pulses)) {
    for (let idx = 0; idx < rig.pulses.length; idx++) {
      const pulse = rig.pulses[idx] as any;
      const pulseStart = pulse.startSec ?? pulse.timeSec ?? 0;
      const dur = Math.max(0.03, pulse.durationSec ?? 0.45);
      if (timeSec >= pulseStart && timeSec <= pulseStart + dur) {
        const p = clamp01((timeSec - pulseStart) / dur);
        const envelopeRaw = p < 0.35 ? p / 0.35 : (1 - p) / 0.65;
        const envelope = evaluateEasing(pulse.easing || 'easeOutCubic', clamp01(envelopeRaw));
        const resolvedScaleDelta = pulse.scaleDelta ?? pulse.scaleBoost ?? pulse.zoomBump ?? 0;
        if (resolvedScaleDelta) {
          scale += resolvedScaleDelta * envelope;
        }
        if (pulse.xDeltaPercent) {
          txPercent += pulse.xDeltaPercent * envelope;
        }
        if (pulse.yDeltaPercent) {
          tyPercent += pulse.yDeltaPercent * envelope;
        }
        const resolvedJitter = pulse.jitterPx ?? pulse.shakePx ?? 0;
        if (resolvedJitter) {
          jitterX += deterministicProceduralNoise(discreteFrame, idx + 1) * resolvedJitter * envelope;
          jitterY += deterministicProceduralNoise(discreteFrame, idx + 21) * (resolvedJitter * 0.45) * envelope;
        }
      }
    }
  }

  return {
    scale,
    txPercent,
    tyPercent,
    rotateDeg,
    rotateXDeg,
    rotateYDeg,
    perspectivePx: rig.perspectivePx ?? 1400,
    jitterX,
    jitterY,
    originXPercent: rig.originXPercent ?? 50,
    originYPercent: rig.originYPercent ?? 50,
  };
}

/**
 * Resolves per-layer depth parallax weight matching Remotion's `getLayerDepthWeight`.
 */
export function resolveCanvasLayerDepthWeight(
  zIndex: number,
  role?: string,
  groupId?: string,
  explicitDepthFactor?: number
): number {
  if (typeof explicitDepthFactor === 'number') {
    return explicitDepthFactor;
  }
  if (role === 'canvas_backdrop' || role === 'fx_overlay' || groupId === 'transitions') {
    return 0;
  }
  if (role === 'brand_logo_hero') {
    return 0.35;
  }
  if (zIndex <= 0) return 0;
  if (zIndex <= 2) return 0.85;
  if (zIndex <= 8) return 1.25;
  if (zIndex <= 13) return 1.65;
  return 0;
}

/**
 * Computes the 2D / 2.5D camera transform for an individual layer in target composition space.
 */
export function computeLayerCameraTransform2D(
  el: MotionElement,
  cam: EvaluatedCameraRigState2D,
  rig: SceneCameraRig2D,
  compositionWidth: number,
  compositionHeight: number,
  docW: number,
  docH: number
): EvaluatedCameraLayerTransform | undefined {
  const zIndex = el.zIndex ?? 0;
  const depthWeight = resolveCanvasLayerDepthWeight(
    zIndex,
    (el as any).role,
    el.groupId,
    el.depthFactor
  );
  if (depthWeight === 0) return undefined;

  const effectiveDepth = rig.parallaxByLayer === false ? 1 : depthWeight;
  const isBackgroundPlate = zIndex <= 2 && (el.type === 'image' || el.type === 'video');
  const overscanBase = isBackgroundPlate ? 1.14 : 1.0;
  const planeScale = overscanBase * (1 + (cam.scale - 1) * effectiveDepth);
  const scaleRatioX = compositionWidth / Math.max(1, docW);
  const scaleRatioY = compositionHeight / Math.max(1, docH);

  const txPx =
    (cam.txPercent / 100) * compositionWidth * effectiveDepth +
    cam.jitterX * scaleRatioX * effectiveDepth;
  const tyPx =
    (cam.tyPercent / 100) * compositionHeight * effectiveDepth +
    cam.jitterY * scaleRatioY * effectiveDepth;

  return {
    scale: planeScale,
    txPx,
    tyPx,
    rotateDeg: cam.rotateDeg * Math.min(1.2, effectiveDepth),
    rotateXDeg: cam.rotateXDeg * Math.min(1.15, effectiveDepth),
    rotateYDeg: cam.rotateYDeg * Math.min(1.15, effectiveDepth),
    perspectivePx: cam.perspectivePx,
    originX: (cam.originXPercent / 100) * compositionWidth,
    originY: (cam.originYPercent / 100) * compositionHeight,
    depthWeight,
    effectiveDepth,
  };
}

/**
 * Inspects a MotionGraphicsDocument for unsupported procedural primitives, element types,
 * or animation presets so callers and renderers never fail silently.
 */
export function inspectMotionDocumentCompatibility(
  doc?: MotionGraphicsDocument | null
): MotionCompatibilityWarning[] {
  const warnings: MotionCompatibilityWarning[] = [];
  if (!doc || !Array.isArray(doc.elements)) return warnings;

  const seen = new Set<string>();
  const pushWarn = (w: MotionCompatibilityWarning) => {
    const key = `${w.code}:${w.elementId}:${w.detail}`;
    if (!seen.has(key)) {
      seen.add(key);
      warnings.push(w);
    }
  };

  for (const rawEl of doc.elements) {
    const el: any = rawEl;
    if (!el || typeof el !== 'object') continue;
    const elId = String(el.id || 'unknown_element');
    const elType = String(el.type || '');

    if (!SUPPORTED_ELEMENT_TYPES.has(elType)) {
      pushWarn({
        code: 'UNSUPPORTED_ELEMENT_TYPE',
        elementId: elId,
        detail: elType || 'missing',
        message: `Unsupported motion element type "${elType || 'missing'}" on element "${elId}".`,
      });
    } else if (elType === 'procedural_fx') {
      const fxKind = String(el.fxKind || el.proceduralKind || '');
      if (!isSupportedProceduralFxKind(fxKind)) {
        pushWarn({
          code: 'UNSUPPORTED_PROCEDURAL_FX',
          elementId: elId,
          detail: fxKind || 'missing',
          message: `Unsupported procedural_fx primitive "${fxKind || 'missing'}" on element "${elId}".`,
        });
      }
    }

    const checkPreset = (rawPreset: unknown) => {
      if (typeof rawPreset !== 'string' || !rawPreset.trim()) return;
      const lower = rawPreset.trim().toLowerCase().replace(/-/g, '_');
      if (!SUPPORTED_ANIMATION_PRESETS.has(lower)) {
        pushWarn({
          code: 'UNSUPPORTED_ANIMATION_PRESET',
          elementId: elId,
          detail: rawPreset.trim(),
          message: `Unsupported animation preset "${rawPreset.trim()}" on element "${elId}".`,
        });
      }
    };

    if (Array.isArray(el.animations)) {
      for (const a of el.animations) {
        checkPreset(a?.preset || a?.type);
      }
    }
    if (el.animation) {
      checkPreset(el.animation.entrance?.type);
      checkPreset(el.animation.continuous?.type);
      checkPreset(el.animation.exit?.type);
    }
    if (el.enterAnimation) {
      checkPreset(el.enterAnimation.preset || el.enterAnimation.type);
    }
    if (el.continuousAnimation) {
      checkPreset(
        typeof el.continuousAnimation === 'string'
          ? el.continuousAnimation
          : el.continuousAnimation.preset || el.continuousAnimation.type
      );
    }
    if (el.exitAnimation) {
      checkPreset(el.exitAnimation.preset || el.exitAnimation.type);
    }
  }

  return warnings;
}

/**
 * Resolves the coordinate space ('px' vs 'percent') for a MotionElement across its entire bounding box.
 * Preserves legacy pure-percentage documents while ensuring small pixel elements (e.g. 48x2px accents
 * at x=50, y=50) inside pixel-authored documents remain in pixel space.
 */
export function resolveElementCoordinateSpace(
  el: Partial<MotionElement>,
  docUsesPixels: boolean = true
): CoordinateSpace {
  if (el.coordinateSpace === 'px' || el.coordinateSpace === 'percent') {
    return el.coordinateSpace;
  }
  const hasPixelDim =
    (el.x ?? 0) > 100 ||
    (el.y ?? 0) > 100 ||
    (el.width ?? 0) > 100 ||
    (el.height ?? 0) > 100;
  if (hasPixelDim) {
    return 'px';
  }
  return docUsesPixels ? 'px' : 'percent';
}

/**
 * Resolves the coordinate space ('px' vs 'percent') for a transformAnimation keyframe rectangle
 * ('from' or 'to') across the entire rectangle rather than per-property.
 *
 * Legacy compatibility:
 * - Built-in templates in composition-builders.ts specify percentage rects such as
 *   from: { x: 0, y: 0, width: 100, height: 100 }, to: { x: 4, y: 36, width: 92, height: 60 }
 *   where all 4 properties are <= 100 -> resolved as 'percent'.
 * - Pixel-authored transform rects such as to: { x: 80, y: 390, width: 1760, height: 630 }
 *   have dimensions > 100 -> the entire rectangle (including x: 80) is resolved as 'px'.
 */
export function resolveTransformRectCoordinateSpace(
  rect: {
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    coordinateSpace?: CoordinateSpace;
  },
  parentSpace?: CoordinateSpace,
  elSpace?: CoordinateSpace,
  docUsesPixels: boolean = true
): CoordinateSpace {
  if (rect.coordinateSpace === 'px' || rect.coordinateSpace === 'percent') {
    return rect.coordinateSpace;
  }
  if (parentSpace === 'px' || parentSpace === 'percent') {
    return parentSpace;
  }
  const hasPixelDim =
    (rect.x ?? 0) > 100 ||
    (rect.y ?? 0) > 100 ||
    (rect.width ?? 0) > 100 ||
    (rect.height ?? 0) > 100;
  if (hasPixelDim) {
    return 'px';
  }
  const hasExplicitPercentSize =
    typeof rect.width === 'number' &&
    typeof rect.height === 'number' &&
    rect.width <= 100 &&
    rect.height <= 100;
  if (hasExplicitPercentSize) {
    return 'percent';
  }
  if (elSpace === 'px' || elSpace === 'percent') {
    return elSpace;
  }
  return docUsesPixels ? 'px' : 'percent';
}

/**
 * Converts a rectangle in either 'px' (relative to docW x docH) or 'percent' ([0..100])
 * into target composition coordinates (compositionWidth x compositionHeight).
 */
export function normalizeRectToComposition(
  rect: { x?: number; y?: number; width?: number; height?: number },
  space: CoordinateSpace,
  docW: number,
  docH: number,
  compositionWidth: number,
  compositionHeight: number,
  fallback: { x: number; y: number; width: number; height: number }
): { x: number; y: number; width: number; height: number } {
  const convertX = (v?: number, fb?: number) => {
    if (typeof v !== 'number') return fb ?? 0;
    return space === 'px' ? (v / docW) * compositionWidth : (v / 100) * compositionWidth;
  };
  const convertY = (v?: number, fb?: number) => {
    if (typeof v !== 'number') return fb ?? 0;
    return space === 'px' ? (v / docH) * compositionHeight : (v / 100) * compositionHeight;
  };
  return {
    x: convertX(rect.x, fallback.x),
    y: convertY(rect.y, fallback.y),
    width: convertX(rect.width, fallback.width),
    height: convertY(rect.height, fallback.height),
  };
}

/**
 * Normalizes an animation's startTime into an element-relative offset (in seconds within [0, elDuration]).
 *
 * Prevents subtracting element.startTime twice when:
 * 1. element.startTime was omitted and derived from element.animation.entrance.startTime, or
 * 2. both element.startTime and animation.startTime were authored as absolute scene timestamps.
 */
export function normalizeAnimationStartTime(params: {
  rawStartTime?: number;
  animDuration: number;
  animCategory: 'entrance' | 'exit' | 'continuous' | 'transform';
  timeSpace?: AnimationTimeSpace;
  elStartTime: number;
  elDuration: number;
  docDuration: number;
  hasExplicitElementStart: boolean;
}): number {
  const {
    rawStartTime,
    animDuration,
    animCategory,
    timeSpace,
    elStartTime,
    elDuration,
    docDuration,
    hasExplicitElementStart,
  } = params;

  const safeDur = Math.max(0.01, Math.min(animDuration, elDuration));
  const maxLocalStart = Math.max(0, elDuration - safeDur);

  if (animCategory === 'continuous') {
    return 0;
  }

  if (animCategory === 'exit') {
    if (typeof rawStartTime !== 'number') {
      return maxLocalStart;
    }
    let relExit = rawStartTime;
    if (timeSpace === 'scene') {
      relExit = rawStartTime - elStartTime;
    } else if (timeSpace !== 'local') {
      if (elStartTime > 0 && rawStartTime >= elStartTime) {
        relExit = rawStartTime - elStartTime;
      } else if (rawStartTime >= elDuration && docDuration > elDuration) {
        relExit = maxLocalStart;
      }
    }
    return Math.max(0, Math.min(relExit, maxLocalStart));
  }

  // 'entrance' or 'transform'
  if (typeof rawStartTime !== 'number') {
    return 0;
  }

  // If element.startTime was omitted and elStartTime fell back to entrance.startTime,
  // the entrance begins immediately at element appearance (local offset 0).
  if (animCategory === 'entrance' && !hasExplicitElementStart && Math.abs(rawStartTime - elStartTime) < 1e-6) {
    return 0;
  }

  let relStart = rawStartTime;
  if (timeSpace === 'scene') {
    relStart = rawStartTime - elStartTime;
  } else if (timeSpace !== 'local') {
    if (elStartTime > 0 && rawStartTime >= elStartTime) {
      relStart = rawStartTime - elStartTime;
    }
  }

  return Math.max(0, Math.min(relStart, maxLocalStart));
}

/**
 * Deterministically evaluates all elements of a MotionGraphicsDocument at an explicit timestamp.
 * Guaranteed to produce identical results regardless of playback direction or frame skips.
 */
export function evaluateMotionSceneAtTime(
  doc: MotionGraphicsDocument,
  timeSeconds: number,
  compositionWidth: number = doc.width || 1920,
  compositionHeight: number = doc.height || 1080
): EvaluatedElementState[] {
  // Sort elements by zIndex ascending so they draw in correct order
  const sortedElements = [...(doc.elements || [])].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
  const docDuration = doc.duration || 5.0;
  const docW = doc.width || 1920;
  const docH = doc.height || 1080;
  const docFps = Math.max(1, doc.fps || 30);

  const cameraRig = doc.metadata?.cameraRig as SceneCameraRig2D | undefined;
  const hasCameraMotion = Boolean(cameraRig && cameraRig.enabled !== false);
  const evaluatedCam = hasCameraMotion
    ? evaluateCameraRigAtTime(cameraRig, timeSeconds, docDuration, docFps)
    : undefined;

  // Detect whether document elements use pixel coordinates (> 100)
  const docUsesPixels = sortedElements.some(
    (e: any) => (e.x ?? 0) > 100 || (e.y ?? 0) > 100 || (e.width ?? 0) > 100 || (e.height ?? 0) > 100
  );

  // Pre-index element start times for parent/group stagger resolution
  const rawElById = new Map<string, any>();
  for (const rawEl of sortedElements) {
    if (rawEl?.id) rawElById.set(rawEl.id, rawEl);
  }

  interface EvalRecord {
    state: EvaluatedElementState;
    baseX: number;
    baseY: number;
    baseWidth: number;
    baseHeight: number;
    baseScale: number;
    baseRotation: number;
    parentId?: string;
    inheritTransform: boolean;
  }

  const evalRecords: EvalRecord[] = sortedElements.map((rawEl: any) => {
    const el = rawEl;
    const elementWarnings: MotionCompatibilityWarning[] = [];

    if (!SUPPORTED_ELEMENT_TYPES.has(String(el.type || ''))) {
      elementWarnings.push({
        code: 'UNSUPPORTED_ELEMENT_TYPE',
        elementId: String(el.id || 'unknown'),
        detail: String(el.type || 'missing'),
        message: `Unsupported motion element type "${el.type || 'missing'}" on element "${el.id}".`,
      });
    } else if (el.type === 'procedural_fx') {
      const fxKind = String(el.fxKind || el.proceduralKind || '');
      if (!isSupportedProceduralFxKind(fxKind)) {
        elementWarnings.push({
          code: 'UNSUPPORTED_PROCEDURAL_FX',
          elementId: String(el.id || 'unknown'),
          detail: fxKind || 'missing',
          message: `Unsupported procedural_fx primitive "${fxKind || 'missing'}" on element "${el.id}".`,
        });
      }
    }

    // Resilient startTime and duration fallbacks:
    // Support direct root properties (el.startTime), animation.entrance.startTime, and parent/group stagger
    const hasExplicitElementStart = typeof el.startTime === 'number';
    const staggerIdx = typeof el.motionGroup?.staggerIndex === 'number' ? el.motionGroup.staggerIndex : 0;
    const staggerDelay = typeof el.motionGroup?.staggerDelaySec === 'number' ? el.motionGroup.staggerDelaySec : 0;
    const parentRaw = el.parentId ? rawElById.get(el.parentId) : undefined;
    const parentFallbackStart =
      parentRaw && typeof parentRaw.startTime === 'number'
        ? parentRaw.startTime
        : typeof parentRaw?.animation?.entrance?.startTime === 'number'
          ? parentRaw.animation.entrance.startTime
          : 0;
    const elStartTime = hasExplicitElementStart
      ? el.startTime
      : typeof el.animation?.entrance?.startTime === 'number'
        ? el.animation.entrance.startTime
        : Math.max(0, parentFallbackStart + staggerIdx * staggerDelay);

    const elDuration = typeof el.duration === 'number'
      ? el.duration
      : Math.max(0.1, docDuration - elStartTime);

    const elEndTime = elStartTime + elDuration;

    // Whole-element coordinate-space normalization
    const elSpace = resolveElementCoordinateSpace(el, docUsesPixels);
    const baseGeom = normalizeRectToComposition(
      el,
      elSpace,
      docW,
      docH,
      compositionWidth,
      compositionHeight,
      { x: 0, y: 0, width: 0, height: 0 }
    );

    const restBaseX = baseGeom.x;
    const restBaseY = baseGeom.y;
    const restBaseW = baseGeom.width;
    const restBaseH = baseGeom.height;
    const restBaseScale = typeof el.scale === 'number' ? el.scale : 1.0;
    const restBaseRot = typeof el.rotation === 'number' ? el.rotation : 0;

    let x = restBaseX;
    let y = restBaseY;
    let width = restBaseW;
    let height = restBaseH;
    const radiusScale = compositionWidth / docW;
    let borderRadius: number | undefined =
      typeof el.borderRadius === 'number' ? el.borderRadius * radiusScale : undefined;

    const defaultContent = el.content || el.text || '';

    // Check visibility window and hidden flag (Phase 7E: Inclusive boundary at scene end)
    const isSpanningToDocEnd = elEndTime >= docDuration - 0.05;
    const isAtOrPastDocEnd = timeSeconds >= docDuration - 1e-4;
    const isVisible =
      !el.hidden &&
      timeSeconds >= elStartTime &&
      (timeSeconds < elEndTime || (isAtOrPastDocEnd && isSpanningToDocEnd && timeSeconds <= docDuration + 0.1));
    if (!isVisible) {
      return {
        state: {
          element: el,
          isVisible: false,
          x,
          y,
          width,
          height,
          borderRadius,
          scale: restBaseScale,
          rotation: restBaseRot,
          opacity: 0,
          displayValue: defaultContent,
          progress: 0,
          localTime: 0,
          elementDuration: elDuration,
          ...(el.parentId ? { parentId: el.parentId } : {}),
          ...(elementWarnings.length > 0 ? { compatibilityWarnings: elementWarnings } : {}),
          isLocked: !!el.isLocked,
          hidden: !!el.hidden,
        },
        baseX: restBaseX,
        baseY: restBaseY,
        baseWidth: restBaseW,
        baseHeight: restBaseH,
        baseScale: restBaseScale,
        baseRotation: restBaseRot,
        parentId: el.parentId,
        inheritTransform: el.motionGroup?.inheritTransform !== false,
      };
    }

    const localTime = Math.max(0, Math.min(elDuration, timeSeconds - elStartTime));

    let scale = restBaseScale;
    let scaleX = typeof el.scaleX === 'number' ? el.scaleX : 1.0;
    let scaleY = typeof el.scaleY === 'number' ? el.scaleY : 1.0;
    let rotation = restBaseRot;
    let opacity = typeof el.opacity === 'number' ? el.opacity : 1.0;
    let progress = typeof el.progressValue === 'number' ? el.progressValue : (el.progressPercent ?? 0);
    let displayValue: string | number = defaultContent;
    let showTypewriterCursor = false;

    let clipRect: { x: number; y: number; width: number; height: number } | undefined = undefined;
    let highlightProgress = 0;
    let panZoomScale = 1.0;
    let panZoomOffsetX = 0;
    let panZoomOffsetY = 0;
    let wipeProgress = 1.0;
    let wipeDirection: 'left' | 'right' | 'up' | 'down' | 'center_x' | 'wipe_out_left' | undefined = undefined;
    let wordRevealProgress: number | undefined = undefined;
    let lineMaskProgress: number | undefined = undefined;
    let activeWordIndex: number | undefined = undefined;

    // 1. Dynamic Region & Transform Animation Evaluation (Phase 7C / 7D.1 / 7D.2)
    // Allows full-screen media to smoothly shrink into split screen or picture-in-picture
    // using whole-rectangle coordinate normalization and normalized timing.
    const linkedRegion =
      el.regionId && Array.isArray(doc.regions)
        ? doc.regions.find((r) => r.id === el.regionId)
        : undefined;
    const activeTransform = el.transformAnimation || linkedRegion?.transformAnimation;

    if (activeTransform) {
      const tf = activeTransform;
      const tfDur = Math.max(0.01, tf.duration ?? 0.8);
      const tfStart = normalizeAnimationStartTime({
        rawStartTime: tf.startTime,
        animDuration: tfDur,
        animCategory: 'transform',
        timeSpace: tf.timeSpace,
        elStartTime,
        elDuration,
        docDuration,
        hasExplicitElementStart,
      });
      const tfEnd = tfStart + tfDur;
      const tfEasing = tf.easing || 'easeInOutQuad';

      const fromSpace = resolveTransformRectCoordinateSpace(
        tf.from || {},
        tf.coordinateSpace,
        elSpace,
        docUsesPixels
      );
      const toSpace = resolveTransformRectCoordinateSpace(
        tf.to || {},
        tf.coordinateSpace,
        elSpace,
        docUsesPixels
      );

      const fromGeom = normalizeRectToComposition(
        tf.from || {},
        fromSpace,
        docW,
        docH,
        compositionWidth,
        compositionHeight,
        { x, y, width, height }
      );
      const toGeom = normalizeRectToComposition(
        tf.to || {},
        toSpace,
        docW,
        docH,
        compositionWidth,
        compositionHeight,
        fromGeom
      );

      const fromRadius =
        typeof tf.from?.borderRadius === 'number'
          ? tf.from.borderRadius * radiusScale
          : (borderRadius ?? 0);
      const toRadius =
        typeof tf.to?.borderRadius === 'number'
          ? tf.to.borderRadius * radiusScale
          : (borderRadius ?? fromRadius);

      if (localTime <= tfStart) {
        x = fromGeom.x;
        y = fromGeom.y;
        width = fromGeom.width;
        height = fromGeom.height;
        borderRadius = fromRadius;
        if (typeof tf.from?.scale === 'number') scale = tf.from.scale;
        if (typeof tf.from?.opacity === 'number') opacity = tf.from.opacity;
      } else if (localTime < tfEnd) {
        const p = evaluateEasing(tfEasing, (localTime - tfStart) / tfDur);
        x = fromGeom.x + (toGeom.x - fromGeom.x) * p;
        y = fromGeom.y + (toGeom.y - fromGeom.y) * p;
        width = fromGeom.width + (toGeom.width - fromGeom.width) * p;
        height = fromGeom.height + (toGeom.height - fromGeom.height) * p;
        borderRadius = fromRadius + (toRadius - fromRadius) * p;

        if (typeof tf.from?.scale === 'number' && typeof tf.to?.scale === 'number') {
          scale = tf.from.scale + (tf.to.scale - tf.from.scale) * p;
        }
        if (typeof tf.from?.opacity === 'number' && typeof tf.to?.opacity === 'number') {
          opacity = tf.from.opacity + (tf.to.opacity - tf.from.opacity) * p;
        }
      } else {
        x = toGeom.x;
        y = toGeom.y;
        width = toGeom.width;
        height = toGeom.height;
        borderRadius = toRadius;
        if (typeof tf.to?.scale === 'number') scale = tf.to.scale;
        if (typeof tf.to?.opacity === 'number') opacity = tf.to.opacity;
      }
    }

    // 2. Ken Burns Pan & Zoom on Media Elements (with easing parity)
    if (el.panZoom) {
      const pz = el.panZoom;
      const rawPzProgress = Math.max(0, Math.min(1, localTime / Math.max(0.1, elDuration)));
      const normProgress = pz.easing ? evaluateEasing(pz.easing, rawPzProgress) : rawPzProgress;
      panZoomScale = pz.startScale + (pz.endScale - pz.startScale) * normProgress;
      if (typeof pz.startX === 'number' && typeof pz.endX === 'number') {
        panZoomOffsetX = (pz.startX + (pz.endX - pz.startX) * normProgress) * (compositionWidth / 100);
      }
      if (typeof pz.startY === 'number' && typeof pz.endY === 'number') {
        panZoomOffsetY = (pz.startY + (pz.endY - pz.startY) * normProgress) * (compositionHeight / 100);
      }
    }

    // Counter initial display value
    const isCounter = el.type === 'counter';
    const cStart = el.startValue ?? el.counterStart ?? 0;
    const cEnd = el.endValue ?? el.counterEnd ?? 100;
    const prefix = el.prefix ?? el.counterPrefix ?? '';
    const suffix = el.suffix ?? el.counterSuffix ?? '';
    const decimals = el.decimals ?? el.counterDecimals ?? 0;

    if (isCounter) {
      displayValue = `${prefix}${cStart.toFixed(decimals)}${suffix}`;
    }

    // Unified animation list combining el.animations array and el.animation { entrance, continuous, exit }
    // with normalized element-relative startTime offsets.
    const animList: any[] = [];
    if (Array.isArray(el.animations)) {
      for (const a of el.animations) {
        const aDur = Math.max(0.01, a.duration ?? 0.5);
        const aCat = (a.type === 'exit' || a.type === 'continuous' || a.type === 'transform') ? a.type : 'entrance';
        animList.push({
          ...a,
          duration: aDur,
          startTime: normalizeAnimationStartTime({
            rawStartTime: a.startTime,
            animDuration: aDur,
            animCategory: aCat,
            timeSpace: (a as any).timeSpace,
            elStartTime,
            elDuration,
            docDuration,
            hasExplicitElementStart,
          }),
        });
      }
    }
    if (el.animation) {
      if (el.animation.entrance) {
        const entDur = Math.max(0.01, el.animation.entrance.duration ?? 0.5);
        animList.push({
          type: 'entrance',
          preset: el.animation.entrance.type,
          startTime: normalizeAnimationStartTime({
            rawStartTime: el.animation.entrance.startTime,
            animDuration: entDur,
            animCategory: 'entrance',
            timeSpace: el.animation.entrance.timeSpace,
            elStartTime,
            elDuration,
            docDuration,
            hasExplicitElementStart,
          }),
          duration: entDur,
          easing: el.animation.entrance.easing ?? 'easeOutQuad',
          params: el.animation.entrance,
        });
      }
      if (el.animation.continuous) {
        animList.push({
          type: 'continuous',
          preset: el.animation.continuous.type,
          startTime: 0,
          duration: el.animation.continuous.duration ?? 2.0,
          intensity: el.animation.continuous.intensity ?? 1.0,
          params: el.animation.continuous,
        });
      }
      if (el.animation.exit) {
        const exDur = Math.max(0.01, el.animation.exit.duration ?? 0.4);
        animList.push({
          type: 'exit',
          preset: el.animation.exit.type || 'fade_out',
          startTime: normalizeAnimationStartTime({
            rawStartTime: el.animation.exit.startTime,
            animDuration: exDur,
            animCategory: 'exit',
            timeSpace: el.animation.exit.timeSpace,
            elStartTime,
            elDuration,
            docDuration,
            hasExplicitElementStart,
          }),
          duration: exDur,
          easing: el.animation.exit.easing ?? 'easeInQuad',
          params: el.animation.exit,
        });
      }
    }

    // Also support flat `enterAnimation` / `continuousAnimation` / `exitAnimation` element fields
    const anyEl = el as any;
    if (anyEl.enterAnimation && !el.animation?.entrance) {
      const entPreset = anyEl.enterAnimation.preset || anyEl.enterAnimation.type;
      if (entPreset && entPreset !== 'none') {
        const entDur = Math.max(0.01, anyEl.enterAnimation.duration ?? 0.5);
        animList.push({
          type: 'entrance',
          preset: entPreset,
          startTime: normalizeAnimationStartTime({
            rawStartTime: anyEl.enterAnimation.delay ?? anyEl.enterAnimation.startTime,
            animDuration: entDur,
            animCategory: 'entrance',
            timeSpace: anyEl.enterAnimation.timeSpace,
            elStartTime,
            elDuration,
            docDuration,
            hasExplicitElementStart,
          }),
          duration: entDur,
          easing: anyEl.enterAnimation.easing ?? 'easeOutQuad',
          params: anyEl.enterAnimation,
        });
      }
    }
    if (anyEl.continuousAnimation && !el.animation?.continuous) {
      const contObj =
        typeof anyEl.continuousAnimation === 'string'
          ? { preset: anyEl.continuousAnimation }
          : anyEl.continuousAnimation;
      const contPreset = contObj.preset || contObj.type;
      if (contPreset && contPreset !== 'none') {
        animList.push({
          type: 'continuous',
          preset: contPreset,
          startTime: 0,
          duration: contObj.duration ?? 2.4,
          intensity: contObj.intensity ?? 1.0,
          params: contObj,
        });
      }
    }
    if (anyEl.exitAnimation && !el.animation?.exit) {
      const exPreset = anyEl.exitAnimation.preset || anyEl.exitAnimation.type;
      if (exPreset && exPreset !== 'none') {
        const exDur = Math.max(0.01, anyEl.exitAnimation.duration ?? 0.4);
        animList.push({
          type: 'exit',
          preset: exPreset,
          startTime: normalizeAnimationStartTime({
            rawStartTime: anyEl.exitAnimation.startTime,
            animDuration: exDur,
            animCategory: 'exit',
            timeSpace: anyEl.exitAnimation.timeSpace,
            elStartTime,
            elDuration,
            docDuration,
            hasExplicitElementStart,
          }),
          duration: exDur,
          easing: anyEl.exitAnimation.easing ?? 'easeInQuad',
          params: anyEl.exitAnimation,
        });
      }
    }

    // Process all animations deterministically
    let hasEntranceAnim = false;
    for (const anim of animList) {
      const preset = (anim.preset || anim.type || '').toString().toLowerCase().replace(/-/g, '_');
      if (anim.type === 'entrance' || /^(fade|fade_in|pop|pop_in|scale_up|bounce_in|overshoot_in|badge_drop|fade_up|slideup|slide_in_|slidedown|slideleft|slideright|scalex|scaley|divider_draw|pip_enter|wipe_reveal_|radial_expand|curtain_reveal|card_flip_|text_highlight_sweep|stagger_cards|typewriter_reveal|glow_expand)$/.test(preset)) {
        hasEntranceAnim = true;
      }
      const animStart = anim.startTime ?? 0;
      const animDuration = Math.max(0.01, anim.duration ?? 0.5);
      const animEnd = animStart + animDuration;
      const easing = anim.easing || 'easeOutQuad';
      const animSpringCfg: SpringConfig | undefined = anim.params?.springConfig || el.springConfig;

      const animLocalTime = localTime - animStart;
      const rawProgress = Math.max(0, Math.min(1, animLocalTime / animDuration));
      const easedProgress = evaluateEasing(easing, rawProgress, animSpringCfg);
      const baseOp = typeof el.opacity === 'number' ? el.opacity : 1.0;
      const explicitInitOp =
        typeof anim.params?.initialOpacity === 'number'
          ? clamp01(anim.params.initialOpacity)
          : 0;

      switch (preset) {
        // 1 & 2. Fade In & Fade Out
        case 'fade':
        case 'fade_in': {
          if (localTime >= animStart) {
            const factor = explicitInitOp + (1 - explicitInitOp) * clamp01(easedProgress);
            opacity = factor * baseOp;
          } else {
            opacity = explicitInitOp * baseOp;
          }
          break;
        }

        case 'fade_out': {
          if (localTime >= animStart) {
            opacity = (1 - clamp01(easedProgress)) * baseOp;
          }
          break;
        }

        // 3 & 4. Pop In & Scale Up
        case 'pop':
        case 'pop_in':
        case 'scale_up': {
          const startScale = anim.params?.scaleStart ?? 0.8;
          if (localTime < animStart) {
            scale = startScale;
            opacity = explicitInitOp * baseOp;
          } else if (localTime <= animEnd) {
            scale = startScale + (1 - startScale) * easedProgress;
            const opT = clamp01(easedProgress * 1.35);
            opacity = (explicitInitOp + (1 - explicitInitOp) * opT) * baseOp;
          }
          break;
        }

        // 5. Scale Down
        case 'scale_down': {
          const endScale = anim.params?.scaleEnd ?? 0.8;
          if (localTime >= animStart) {
            scale = 1 - (1 - endScale) * easedProgress;
          }
          break;
        }

        // 6. Bounce In
        case 'bounce_in': {
          if (localTime < animStart) {
            scale = 0;
            opacity = explicitInitOp * baseOp;
          } else {
            const bounceP = evaluateEasing('easeOutElastic', rawProgress);
            scale = bounceP;
            const opT = clamp01(rawProgress * 2);
            opacity = (explicitInitOp + (1 - explicitInitOp) * opT) * baseOp;
          }
          break;
        }

        // 7. Overshoot In
        case 'overshoot_in': {
          if (localTime < animStart) {
            scale = 0.6;
            opacity = explicitInitOp * baseOp;
          } else {
            const overP = evaluateEasing('easeOutBack', rawProgress);
            scale = 0.6 + 0.4 * overP;
            const opT = clamp01(rawProgress * 1.5);
            opacity = (explicitInitOp + (1 - explicitInitOp) * opT) * baseOp;
          }
          break;
        }

        // 8. Badge Drop
        case 'badge_drop': {
          const dropDist = compositionHeight * 0.12;
          if (localTime < animStart) {
            y -= dropDist;
            opacity = explicitInitOp * baseOp;
          } else {
            const dropP = evaluateEasing('easeOutBack', rawProgress);
            y -= (1 - dropP) * dropDist;
            const opT = clamp01(rawProgress * 2);
            opacity = (explicitInitOp + (1 - explicitInitOp) * opT) * baseOp;
          }
          break;
        }

        // 9-12. Directional Slides In (monotonic rest-aligned trajectories, zero teleport)
        case 'fade_up':
        case 'slideup':
        case 'slide_in_up': {
          const distance = anim.params?.distance ?? (compositionHeight * 0.15);
          if (localTime < animStart) {
            y += distance;
            opacity = explicitInitOp * baseOp;
          } else if (localTime <= animEnd) {
            y += (1 - easedProgress) * distance;
            const opT = clamp01(easedProgress * 1.25);
            opacity = (explicitInitOp + (1 - explicitInitOp) * opT) * baseOp;
          }
          break;
        }

        case 'slidedown':
        case 'slide_in_down': {
          const distance = anim.params?.distance ?? (compositionHeight * 0.15);
          if (localTime < animStart) {
            y -= distance;
            opacity = explicitInitOp * baseOp;
          } else if (localTime <= animEnd) {
            y -= (1 - easedProgress) * distance;
            const opT = clamp01(easedProgress * 1.25);
            opacity = (explicitInitOp + (1 - explicitInitOp) * opT) * baseOp;
          }
          break;
        }

        case 'slideleft':
        case 'slide_in_left': {
          const distance = anim.params?.distance ?? (compositionWidth * 0.2);
          if (localTime < animStart) {
            x -= distance;
            opacity = explicitInitOp * baseOp;
          } else if (localTime <= animEnd) {
            x -= (1 - easedProgress) * distance;
            const opT = clamp01(easedProgress * 1.25);
            opacity = (explicitInitOp + (1 - explicitInitOp) * opT) * baseOp;
          }
          break;
        }

        case 'slideright':
        case 'slide_in_right': {
          const distance = anim.params?.distance ?? (compositionWidth * 0.2);
          if (localTime < animStart) {
            x += distance;
            opacity = explicitInitOp * baseOp;
          } else if (localTime <= animEnd) {
            x += (1 - easedProgress) * distance;
            const opT = clamp01(easedProgress * 1.25);
            opacity = (explicitInitOp + (1 - explicitInitOp) * opT) * baseOp;
          }
          break;
        }

        // 13-16. Directional Slides Out
        case 'slide_out_up': {
          const distance = anim.params?.distance ?? (compositionHeight * 0.2);
          if (localTime >= animStart) {
            y -= easedProgress * distance;
            opacity = (1 - clamp01(easedProgress)) * baseOp;
          }
          break;
        }

        case 'slide_out_down': {
          const distance = anim.params?.distance ?? (compositionHeight * 0.2);
          if (localTime >= animStart) {
            y += easedProgress * distance;
            opacity = (1 - clamp01(easedProgress)) * baseOp;
          }
          break;
        }

        case 'slide_out_left': {
          const distance = anim.params?.distance ?? (compositionWidth * 0.25);
          if (localTime >= animStart) {
            x -= easedProgress * distance;
            opacity = (1 - clamp01(easedProgress)) * baseOp;
          }
          break;
        }

        case 'slide_out_right': {
          const distance = anim.params?.distance ?? (compositionWidth * 0.25);
          if (localTime >= animStart) {
            x += easedProgress * distance;
            opacity = (1 - clamp01(easedProgress)) * baseOp;
          }
          break;
        }

        // 17 & 18. ScaleX & ScaleY (Expansion / Dividers / Bars)
        case 'scalex':
        case 'divider_draw': {
          if (localTime < animStart) {
            opacity = 0;
            progress = 0;
            if (el.type !== 'progress_bar' && el.type !== 'progressBar') {
              width = 0;
            }
          } else if (localTime <= animEnd) {
            opacity = typeof el.opacity === 'number' ? el.opacity : 1.0;
            progress = (el.progressValue ?? 100) * easedProgress;
            if (el.type !== 'progress_bar' && el.type !== 'progressBar') {
              const fullW = width;
              width = Math.max(0, fullW * easedProgress);
              if (anim.params?.direction === 'right') {
                x += (fullW - width);
              } else if (anim.params?.direction === 'center') {
                x += (fullW - width) / 2;
              }
            }
          } else {
            progress = el.progressValue ?? 100;
          }
          break;
        }

        case 'scaley': {
          if (localTime < animStart) {
            opacity = 0;
          } else if (localTime <= animEnd) {
            scale = easedProgress;
            opacity = typeof el.opacity === 'number' ? el.opacity : 1.0;
          }
          break;
        }

        // 19. Count Up
        case 'count_up': {
          if (isCounter) {
            const currentVal = cStart + (cEnd - cStart) * easedProgress;
            displayValue = `${prefix}${currentVal.toFixed(decimals)}${suffix}`;
          }
          break;
        }

        // 20. Progress Fill
        case 'progress_fill': {
          const target = el.progressValue ?? el.progressPercent ?? 100;
          progress = target * easedProgress;
          break;
        }

        // 21. Float
        case 'float': {
          const frequency = 1.0 / Math.max(0.1, anim.duration || 4.0);
          const amplitude = anim.intensity ?? anim.params?.intensity ?? 8;
          y += Math.sin(localTime * frequency * 2 * Math.PI) * amplitude;
          break;
        }

        // 22. Float & Tilt
        case 'float_tilt': {
          const frequency = 1.0 / Math.max(0.1, anim.duration || 4.5);
          const amplitude = anim.intensity ?? anim.params?.intensity ?? 10;
          y += Math.sin(localTime * frequency * 2 * Math.PI) * amplitude;
          rotation += Math.cos(localTime * frequency * 2 * Math.PI) * 2.0;
          break;
        }

        // 23. Pulse
        case 'pulse': {
          const frequency = 1.0 / Math.max(0.1, anim.duration || 2.5);
          const pulseIntensity = anim.intensity ?? anim.params?.intensity ?? 1.05;
          const pulseDelta = pulseIntensity - 1.0;
          scale += Math.sin(localTime * frequency * 2 * Math.PI) * pulseDelta;
          break;
        }

        // 24. Glow Pulse
        case 'glow_pulse': {
          const frequency = 1.0 / Math.max(0.1, anim.duration || 2.0);
          opacity = Math.max(0.6, (typeof el.opacity === 'number' ? el.opacity : 1.0) + Math.sin(localTime * frequency * 2 * Math.PI) * 0.2);
          break;
        }

        // 25. Shimmer Sweep
        case 'shimmer_sweep': {
          highlightProgress = (localTime % Math.max(0.5, anim.duration || 3.0)) / Math.max(0.5, anim.duration || 3.0);
          break;
        }

        // 26 & 27. Full-Screen to Split & Split to Full Screen
        case 'full_to_split': {
          if (localTime >= animStart) {
            const targetX = anim.params?.targetX ?? (compositionWidth * 0.04);
            const targetY = anim.params?.targetY ?? (compositionHeight * 0.35);
            const targetW = anim.params?.targetWidth ?? (compositionWidth * 0.92);
            const targetH = anim.params?.targetHeight ?? (compositionHeight * 0.62);

            x = x + (targetX - x) * easedProgress;
            y = y + (targetY - y) * easedProgress;
            width = width + (targetW - width) * easedProgress;
            height = height + (targetH - height) * easedProgress;
          }
          break;
        }

        case 'split_to_full': {
          if (localTime >= animStart) {
            x = x + (0 - x) * easedProgress;
            y = y + (0 - y) * easedProgress;
            width = width + (compositionWidth - width) * easedProgress;
            height = height + (compositionHeight - height) * easedProgress;
          }
          break;
        }

        // 28 & 29. Picture-in-Picture Choreography
        case 'pip_enter': {
          if (localTime < animStart) {
            scale = 0;
            opacity = 0;
          } else {
            scale = easedProgress;
            opacity = Math.min(1, rawProgress * 1.5) * (typeof el.opacity === 'number' ? el.opacity : 1.0);
          }
          break;
        }

        case 'pip_relocate': {
          if (localTime >= animStart) {
            const targetX = anim.params?.targetX ?? (compositionWidth * 0.72);
            const targetY = anim.params?.targetY ?? (compositionHeight * 0.08);
            x = x + (targetX - x) * easedProgress;
            y = y + (targetY - y) * easedProgress;
          }
          break;
        }

        // 30-33. Directional Wipe Reveals
        case 'wipe_reveal_left': {
          wipeDirection = 'left';
          wipeProgress = clamp01(easedProgress);
          lineMaskProgress = wipeProgress;
          break;
        }

        case 'wipe_reveal_right': {
          wipeDirection = 'right';
          wipeProgress = clamp01(easedProgress);
          lineMaskProgress = wipeProgress;
          break;
        }

        case 'wipe_reveal_down': {
          wipeDirection = 'down';
          wipeProgress = clamp01(easedProgress);
          lineMaskProgress = wipeProgress;
          break;
        }

        case 'wipe_reveal_up': {
          wipeDirection = 'up';
          wipeProgress = clamp01(easedProgress);
          lineMaskProgress = wipeProgress;
          break;
        }

        // 34. Radial Expand
        case 'radial_expand': {
          scale = easedProgress;
          opacity = Math.min(1, rawProgress * 1.5);
          break;
        }

        // 35. Curtain Reveal (symmetrical center-outward curtain matching Remotion)
        case 'curtain_reveal': {
          const initOp =
            typeof anim.params?.initialOpacity === 'number'
              ? clamp01(anim.params.initialOpacity)
              : 0;
          if (localTime < animStart) {
            wipeDirection = 'center_x';
            wipeProgress = 0;
            lineMaskProgress = 0;
            opacity = initOp * baseOp;
          } else {
            wipeDirection = 'center_x';
            wipeProgress = clamp01(easedProgress);
            lineMaskProgress = wipeProgress;
            const opFactor = initOp + clamp01(easedProgress) * (1 - initOp);
            opacity = Math.max(initOp, Math.min(1, opFactor * 1.15)) * baseOp;
          }
          break;
        }

        // 36. Card Flip Horizontal
        case 'card_flip_horizontal': {
          if (localTime < animStart) {
            opacity = 0;
          } else {
            scale = Math.sin(easedProgress * Math.PI * 0.5);
            opacity = Math.min(1, rawProgress * 2);
          }
          break;
        }

        // 37. Text Highlight Sweep
        case 'text_highlight_sweep': {
          if (localTime < animStart) {
            opacity = explicitInitOp * baseOp;
            highlightProgress = 0;
          } else {
            const opT = clamp01(easedProgress * 1.5);
            opacity = (explicitInitOp + (1 - explicitInitOp) * opT) * baseOp;
            highlightProgress = clamp01(easedProgress);
          }
          break;
        }

        // 38. Stagger Cards
        case 'stagger_cards': {
          if (localTime < animStart) {
            opacity = 0;
            scale = 0.8;
          } else {
            scale = 0.8 + 0.2 * easedProgress;
            opacity = easedProgress * (typeof el.opacity === 'number' ? el.opacity : 1.0);
          }
          break;
        }

        // 39-41. Ken Burns Pan & Zooms
        case 'pan_zoom_in': {
          panZoomScale = 1.0 + 0.15 * (localTime / docDuration);
          break;
        }

        case 'pan_zoom_out': {
          panZoomScale = 1.15 - 0.15 * (localTime / docDuration);
          break;
        }

        case 'pan_left_to_right': {
          panZoomOffsetX = (compositionWidth * 0.05) * ((localTime / docDuration) - 0.5);
          break;
        }

        // 42. Typewriter Reveal (Character/Word progressive reveal + blinking cursor parity)
        case 'typewriter_reveal': {
          const twProgress = evaluateEasing(anim.easing || 'linear', rawProgress, animSpringCfg);
          const rawText = String(defaultContent || '');
          const hasArabicChars = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(rawText);
          wordRevealProgress = localTime < animStart ? 0 : clamp01(twProgress);
          const allWordTokens = rawText.match(/\S+\s*/g) || (rawText ? [rawText] : []);
          if ((el.type === 'text' || el.type === 'badge') && rawText.length > 0 && rawText.length <= 96) {
            if (localTime < animStart) {
              displayValue = '';
              activeWordIndex = -1;
            } else if (rawProgress < 1) {
              if (hasArabicChars) {
                const visibleWords = Math.max(0, Math.round(twProgress * allWordTokens.length));
                displayValue = allWordTokens.slice(0, visibleWords).join('');
                activeWordIndex = visibleWords > 0 ? visibleWords - 1 : -1;
              } else {
                const chars = Math.max(0, Math.round(twProgress * rawText.length));
                displayValue = rawText.slice(0, chars);
                const partialWords = displayValue.trim() ? displayValue.trim().split(/\s+/).length : 0;
                activeWordIndex = partialWords > 0 ? partialWords - 1 : -1;
              }
            } else {
              displayValue = rawText;
              activeWordIndex = allWordTokens.length > 0 ? allWordTokens.length - 1 : -1;
            }
            const localFrame = Math.round(localTime * docFps);
            const entStartFrame = Math.round(animStart * docFps);
            const entEndFrame = entStartFrame + Math.max(1, Math.round(animDuration * docFps));
            const cursorHoldFrames = Math.round(((anim.params?.cursorHoldSec ?? 0.55)) * docFps);
            const blinkPeriod = Math.max(2, Math.round(docFps / 4));
            const blinkOn = Math.floor(localFrame / blinkPeriod) % 2 === 0;
            showTypewriterCursor =
              localFrame >= entStartFrame &&
              localFrame <= entEndFrame + cursorHoldFrames &&
              blinkOn;
          } else {
            wipeDirection = hasArabicChars ? 'right' : 'left';
            wipeProgress = localTime < animStart ? 0 : clamp01(twProgress);
            lineMaskProgress = wipeProgress;
          }
          break;
        }

        // 43. Glitch Out (Deterministic snap translation + horizontal stretch + flicker exit)
        case 'glitch_out': {
          if (localTime >= animStart) {
            const currentFrame = Math.round(timeSeconds * docFps);
            const snapX = deterministicProceduralNoise(currentFrame, 19) * 28 * easedProgress;
            const snapY = deterministicProceduralNoise(currentFrame, 37) * 6 * easedProgress;
            x += snapX * (compositionWidth / docW);
            y += snapY * (compositionHeight / docH);
            scaleX *= 1 + easedProgress * 0.08;
            const flicker = deterministicProceduralNoise(currentFrame, 53) > 0.35 ? 0.45 : 1;
            opacity *= Math.max(0, (1 - Math.pow(easedProgress, 1.8)) * flicker);
          }
          break;
        }

        // 44. Glitch Jitter (Beat-windowed or periodic deterministic jitter)
        case 'glitch_jitter': {
          const durSec = Math.max(0.05, anim.duration || 1.0);
          const cycle = (localTime % durSec) / durSec;
          const beats: number[] | undefined = anim.params?.beatTimesSec;
          const inBeatWindow = Array.isArray(beats)
            ? beats.some((b) => timeSeconds >= b - 0.04 && timeSeconds <= b + 0.28)
            : cycle < 0.16;
          if (inBeatWindow) {
            const currentFrame = Math.round(timeSeconds * docFps);
            const amp = anim.intensity ?? anim.params?.intensity ?? 10;
            const gx = deterministicProceduralNoise(currentFrame, 7) * amp;
            const gy = deterministicProceduralNoise(currentFrame, 11) * Math.max(2, amp * 0.25);
            x += gx * (compositionWidth / docW);
            y += gy * (compositionHeight / docH);
            if (deterministicProceduralNoise(currentFrame, 29) > 0.6) {
              opacity *= 0.72;
            }
          }
          break;
        }

        // 45. Strobe Flash (Windowed deterministic square-wave opacity strobe)
        case 'strobe_flash': {
          const winStart = anim.params?.windowStartSec ?? 0;
          const winEnd = anim.params?.windowEndSec ?? Number.POSITIVE_INFINITY;
          if (timeSeconds >= winStart && timeSeconds <= winEnd) {
            const freq = anim.params?.frequencyHz ?? 7.5;
            const step = Math.floor(timeSeconds * freq * 2);
            const minOp = anim.params?.minOpacity ?? 0.08;
            const maxOp = anim.params?.maxOpacity ?? 0.9;
            opacity *= step % 2 === 0 ? maxOp : minOp;
          } else {
            opacity *= anim.params?.idleOpacity ?? 0;
          }
          break;
        }

        // 46. Scanline Sweep (Continuous vertical sweep)
        case 'scanline_sweep': {
          const durSec = Math.max(0.1, anim.duration || 3.0);
          const cycle = (localTime % durSec) / durSec;
          const sweepRange = anim.params?.sweepRangePx ?? 980;
          y += Math.round(cycle * sweepRange) * (compositionHeight / docH);
          break;
        }

        // 47. Breathing Glow (Continuous subtle scale + opacity breath)
        case 'breathing_glow': {
          const durSec = Math.max(0.1, anim.duration || 3.0);
          const cycle = (localTime % durSec) / durSec;
          const bInt = anim.intensity ?? anim.params?.intensity ?? 1.0;
          scale *= 1 + Math.sin(cycle * Math.PI * 2) * 0.028 * bInt;
          const minOp = anim.params?.minOpacity ?? 0.72;
          const maxOp = anim.params?.maxOpacity ?? 1.0;
          const wave = 0.5 + 0.5 * Math.sin(cycle * Math.PI * 2);
          opacity *= minOp + wave * (maxOp - minOp);
          break;
        }

        // 48. Glow Expand
        case 'glow_expand': {
          const baseOp = typeof el.opacity === 'number' ? el.opacity : 1.0;
          if (localTime < animStart) {
            scale = 0.9;
            opacity = 0;
          } else {
            scale = 0.9 + 0.1 * easedProgress;
            opacity = easedProgress * baseOp;
          }
          break;
        }

        // 49-51. Additional Exit Presets (pop_out, zoom_out, wipe_out)
        case 'pop_out': {
          if (localTime >= animStart) {
            scale *= 1 - 0.5 * easedProgress;
            opacity *= 1 - easedProgress;
          }
          break;
        }

        case 'zoom_out': {
          if (localTime >= animStart) {
            scale *= 1 - 0.14 * easedProgress;
            opacity *= 1 - 0.85 * easedProgress;
          }
          break;
        }

        case 'wipe_out': {
          if (localTime >= animStart) {
            wipeDirection = 'wipe_out_left';
            wipeProgress = 1 - easedProgress;
          }
          break;
        }

        default: {
          if (preset) {
            elementWarnings.push({
              code: 'UNSUPPORTED_ANIMATION_PRESET',
              elementId: String(el.id || 'unknown'),
              detail: String(anim.preset || anim.type || preset),
              message: `Unsupported animation preset "${anim.preset || anim.type || preset}" on element "${el.id}".`,
            });
          }
          break;
        }
      }

      // If counter with entrance animation, interpolate displayValue alongside progress
      if (isCounter && (preset === 'pop' || preset === 'pop_in' || preset === 'fade' || preset === 'fade_in' || preset === 'scale_up')) {
        const currentVal = cStart + (cEnd - cStart) * easedProgress;
        displayValue = `${prefix}${currentVal.toFixed(decimals)}${suffix}`;
      }
    }

    // 3B. Custom Counter Timing Support (Creative Brain counterDurationSec / counterDelaySec / counterEasing)
    if (isCounter && typeof el.counterDurationSec === 'number') {
      const cDelay = Math.max(0, Number(el.counterDelaySec) || 0);
      const cDur = Math.max(0.05, Number(el.counterDurationSec));
      const cRaw = clamp01((localTime - cDelay) / cDur);
      const cEased = evaluateEasing(el.counterEasing || 'easeOutCubic', cRaw, el.springConfig);
      const currentVal = cStart + (cEnd - cStart) * cEased;
      displayValue = `${prefix}${currentVal.toFixed(decimals)}${suffix}`;
    }

    // 3C. Custom Progress Bar Timing Support (Creative Brain progressDurationSec / progressDelaySec / progressEasing)
    if ((el.type === 'progress_bar' || el.type === 'progressBar') && typeof el.progressDurationSec === 'number') {
      const pDelay = Math.max(0, Number(el.progressDelaySec) || 0);
      const pDur = Math.max(0.05, Number(el.progressDurationSec));
      const pRaw = clamp01((localTime - pDelay) / pDur);
      const pEased = evaluateEasing(el.progressEasing || 'easeOutCubic', pRaw, el.springConfig);
      const targetProgress = el.progressValue ?? el.progressPercent ?? 100;
      progress = targetProgress * pEased;
    }

    // 4. Keyframe interpolation (supports both Phase 7D.4 `kf.properties.{...}`, `composeMode: 'delta'`, and legacy flat `kf.{x,y,scale,...}`)
    if (Array.isArray(el.keyframes) && el.keyframes.length > 0) {
      const sortedKfs = [...el.keyframes].sort((a, b) => a.time - b.time);
      const scaleFactorX = elSpace === 'percent' ? compositionWidth / 100 : compositionWidth / docW;
      const scaleFactorY = elSpace === 'percent' ? compositionHeight / 100 : compositionHeight / docH;
      const dxFactor = compositionWidth / docW;
      const dyFactor = compositionHeight / docH;
      const hasPropertiesBag = sortedKfs.some((k: any) => k && typeof k.properties === 'object');

      if (hasPropertiesBag) {
        const kfTimeSpace = sortedKfs[0]?.timeSpace;
        const kfTime = kfTimeSpace === 'local' ? localTime : timeSeconds;
        const baseStartForKf = kfTimeSpace === 'local' ? 0 : elStartTime;
        const isDeltaTrack = sortedKfs.some((kf: any) => kf?.composeMode === 'delta');

        const propKeys = [
          'x',
          'y',
          'dx',
          'dy',
          'width',
          'height',
          'scale',
          'scaleX',
          'scaleY',
          'scaleMultiplier',
          'rotation',
          'opacity',
          'opacityMultiplier',
          'borderRadius',
        ] as const;

        const evalProp = (key: (typeof propKeys)[number]): number | undefined => {
          const matching = sortedKfs.filter((kf: any) => typeof kf.properties?.[key] === 'number');
          if (matching.length === 0) return undefined;
          const first = matching[0];
          if (kfTime < first.time) {
            // Preserve entrance animation when keyframes begin later (or when delta-composed)
            const startsAfterAppearance = first.time > baseStartForKf + 0.01;
            if (isDeltaTrack || first.composeMode === 'delta' || (hasEntranceAnim && startsAfterAppearance)) {
              return undefined;
            }
            return first.properties[key];
          }
          if (kfTime === first.time) {
            return first.properties[key];
          }
          const last = matching[matching.length - 1];
          if (kfTime >= last.time) return last.properties[key];
          for (let i = 0; i < matching.length - 1; i++) {
            const a = matching[i];
            const b = matching[i + 1];
            if (kfTime >= a.time && kfTime <= b.time) {
              const span = Math.max(0.0001, b.time - a.time);
              const rawP = clamp01((kfTime - a.time) / span);
              const easedP = evaluateEasing(b.easing || a.easing || 'easeInOutQuad', rawP, el.springConfig);
              return lerpNum(a.properties[key], b.properties[key], easedP);
            }
          }
          return undefined;
        };

        const kx = evalProp('x');
        const ky = evalProp('y');
        const kdx = evalProp('dx');
        const kdy = evalProp('dy');
        const kw = evalProp('width');
        const kh = evalProp('height');
        const kScale = evalProp('scale');
        const kScaleX = evalProp('scaleX');
        const kScaleY = evalProp('scaleY');
        const kScaleMult = evalProp('scaleMultiplier');
        const kRot = evalProp('rotation');
        const kOp = evalProp('opacity');
        const kOpMult = evalProp('opacityMultiplier');
        const kRad = evalProp('borderRadius');

        if (kx !== undefined) x = isDeltaTrack ? x + kx * scaleFactorX : kx * scaleFactorX;
        if (ky !== undefined) y = isDeltaTrack ? y + ky * scaleFactorY : ky * scaleFactorY;
        if (kdx !== undefined) x += kdx * dxFactor;
        if (kdy !== undefined) y += kdy * dyFactor;
        if (kw !== undefined) width = kw * scaleFactorX;
        if (kh !== undefined) height = kh * scaleFactorY;
        if (kScale !== undefined) scale = isDeltaTrack ? scale * kScale : kScale;
        if (kScaleX !== undefined) scaleX = isDeltaTrack ? scaleX * kScaleX : kScaleX;
        if (kScaleY !== undefined) scaleY = isDeltaTrack ? scaleY * kScaleY : kScaleY;
        if (kScaleMult !== undefined) scale *= kScaleMult;
        if (kRot !== undefined) rotation = isDeltaTrack ? rotation + kRot : kRot;
        if (kOp !== undefined) opacity = isDeltaTrack ? opacity * kOp : kOp;
        if (kOpMult !== undefined) opacity *= kOpMult;
        if (kRad !== undefined) borderRadius = kRad * radiusScale;
      } else if (timeSeconds <= sortedKfs[0].time) {
        const kf = sortedKfs[0];
        if (!(hasEntranceAnim && kf.time > elStartTime + 0.01 && timeSeconds < kf.time)) {
          if (typeof kf.x === 'number') x = kf.x * scaleFactorX;
          if (typeof kf.y === 'number') y = kf.y * scaleFactorY;
          if (typeof kf.width === 'number') width = kf.width * scaleFactorX;
          if (typeof kf.height === 'number') height = kf.height * scaleFactorY;
          if (typeof kf.scale === 'number') scale = kf.scale;
          if (typeof kf.rotation === 'number') rotation = kf.rotation;
          if (typeof kf.opacity === 'number') opacity = kf.opacity;
        }
      } else if (timeSeconds >= sortedKfs[sortedKfs.length - 1].time) {
        const kf = sortedKfs[sortedKfs.length - 1];
        if (typeof kf.x === 'number') x = kf.x * scaleFactorX;
        if (typeof kf.y === 'number') y = kf.y * scaleFactorY;
        if (typeof kf.width === 'number') width = kf.width * scaleFactorX;
        if (typeof kf.height === 'number') height = kf.height * scaleFactorY;
        if (typeof kf.scale === 'number') scale = kf.scale;
        if (typeof kf.rotation === 'number') rotation = kf.rotation;
        if (typeof kf.opacity === 'number') opacity = kf.opacity;
      } else {
        for (let ki = 0; ki < sortedKfs.length - 1; ki++) {
          const kfA = sortedKfs[ki];
          const kfB = sortedKfs[ki + 1];
          if (timeSeconds >= kfA.time && timeSeconds <= kfB.time) {
            const segDur = Math.max(0.0001, kfB.time - kfA.time);
            const rawP = (timeSeconds - kfA.time) / segDur;
            const easedP = evaluateEasing(kfB.easing || kfA.easing || 'easeInOutQuad', rawP, el.springConfig);

            if (typeof kfA.x === 'number' && typeof kfB.x === 'number') {
              const ax = kfA.x * scaleFactorX;
              const bx = kfB.x * scaleFactorX;
              x = ax + (bx - ax) * easedP;
            }
            if (typeof kfA.y === 'number' && typeof kfB.y === 'number') {
              const ay = kfA.y * scaleFactorY;
              const by = kfB.y * scaleFactorY;
              y = ay + (by - ay) * easedP;
            }
            if (typeof kfA.width === 'number' && typeof kfB.width === 'number') {
              const aw = kfA.width * scaleFactorX;
              const bw = kfB.width * scaleFactorX;
              width = aw + (bw - aw) * easedP;
            }
            if (typeof kfA.height === 'number' && typeof kfB.height === 'number') {
              const ah = kfA.height * scaleFactorY;
              const bh = kfB.height * scaleFactorY;
              height = ah + (bh - ah) * easedP;
            }
            if (typeof kfA.scale === 'number' && typeof kfB.scale === 'number') {
              scale = kfA.scale + (kfB.scale - kfA.scale) * easedP;
            }
            if (typeof kfA.rotation === 'number' && typeof kfB.rotation === 'number') {
              rotation = kfA.rotation + (kfB.rotation - kfA.rotation) * easedP;
            }
            if (typeof kfA.opacity === 'number' && typeof kfB.opacity === 'number') {
              opacity = kfA.opacity + (kfB.opacity - kfA.opacity) * easedP;
            }
            break;
          }
        }
      }
    }

    const cameraTransform =
      hasCameraMotion && evaluatedCam && cameraRig
        ? computeLayerCameraTransform2D(
            el,
            evaluatedCam,
            cameraRig,
            compositionWidth,
            compositionHeight,
            docW,
            docH
          )
        : undefined;

    return {
      state: {
        element: el,
        isVisible: opacity > 0.001,
        x,
        y,
        width,
        height,
        borderRadius,
        scale,
        ...(scaleX !== 1 ? { scaleX } : {}),
        ...(scaleY !== 1 ? { scaleY } : {}),
        rotation,
        opacity: Math.max(0, Math.min(1, opacity)),
        displayValue,
        progress,
        localTime,
        elementDuration: elDuration,
        ...(showTypewriterCursor ? { showTypewriterCursor: true } : {}),
        clipRect,
        highlightProgress,
        panZoomScale,
        panZoomOffsetX,
        panZoomOffsetY,
        wipeProgress,
        wipeDirection,
        ...(wordRevealProgress !== undefined ? { wordRevealProgress } : {}),
        ...(lineMaskProgress !== undefined ? { lineMaskProgress } : {}),
        ...(activeWordIndex !== undefined ? { activeWordIndex } : {}),
        ...(el.parentId ? { parentId: el.parentId } : {}),
        ...(cameraTransform ? { cameraTransform } : {}),
        ...(elementWarnings.length > 0 ? { compatibilityWarnings: elementWarnings } : {}),
        isLocked: !!el.isLocked,
        hidden: !!el.hidden,
      },
      baseX: restBaseX,
      baseY: restBaseY,
      baseWidth: restBaseW,
      baseHeight: restBaseH,
      baseScale: restBaseScale,
      baseRotation: restBaseRot,
      parentId: el.parentId,
      inheritTransform: el.motionGroup?.inheritTransform !== false,
    };
  });

  // 5. Pure deterministic parent-child transform inheritance pass (preserves z-index draw order)
  const hasAnyParent = evalRecords.some((r) => Boolean(r.parentId && r.inheritTransform));
  if (!hasAnyParent) {
    return evalRecords.map((r) => r.state);
  }

  const recordById = new Map<string, EvalRecord>();
  for (const rec of evalRecords) {
    if (rec.state.element.id) {
      recordById.set(rec.state.element.id, rec);
    }
  }

  const resolvedIds = new Set<string>();
  const resolveHierarchy = (rec: EvalRecord, visiting: Set<string>, depth: number): void => {
    const id = rec.state.element.id;
    if (resolvedIds.has(id) || depth > 8) return;
    if (!rec.parentId || !rec.inheritTransform) {
      resolvedIds.add(id);
      return;
    }
    const parentRec = recordById.get(rec.parentId);
    if (!parentRec || parentRec === rec || visiting.has(rec.parentId)) {
      resolvedIds.add(id);
      return;
    }

    visiting.add(id);
    resolveHierarchy(parentRec, visiting, depth + 1);
    visiting.delete(id);

    const pState = parentRec.state;
    const cState = rec.state;
    const parentBaseScale = Math.abs(parentRec.baseScale) > 0.0001 ? parentRec.baseScale : 1;
    const parentDScale = pState.scale / parentBaseScale;
    const parentDRot = pState.rotation - parentRec.baseRotation;

    const pBaseCx = parentRec.baseX + parentRec.baseWidth / 2;
    const pBaseCy = parentRec.baseY + parentRec.baseHeight / 2;
    const pAnimCx = pState.x + pState.width / 2;
    const pAnimCy = pState.y + pState.height / 2;

    const cCx = cState.x + cState.width / 2;
    const cCy = cState.y + cState.height / 2;
    const relX = (cCx - pBaseCx) * parentDScale;
    const relY = (cCy - pBaseCy) * parentDScale;

    let rotRelX = relX;
    let rotRelY = relY;
    if (Math.abs(parentDRot) > 0.0001) {
      const rad = (parentDRot * Math.PI) / 180;
      const cosR = Math.cos(rad);
      const sinR = Math.sin(rad);
      rotRelX = relX * cosR - relY * sinR;
      rotRelY = relX * sinR + relY * cosR;
    }

    cState.x = pAnimCx + rotRelX - cState.width / 2;
    cState.y = pAnimCy + rotRelY - cState.height / 2;
    cState.scale = cState.scale * parentDScale;
    cState.rotation = cState.rotation + parentDRot;
    cState.opacity = clamp01(cState.opacity * (pState.isVisible ? pState.opacity : 0));
    cState.isVisible = cState.isVisible && pState.isVisible && cState.opacity > 0.001;

    resolvedIds.add(id);
  };

  for (const rec of evalRecords) {
    resolveHierarchy(rec, new Set<string>(), 0);
  }

  return evalRecords.map((r) => r.state);
}
