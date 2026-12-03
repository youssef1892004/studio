/**
 * Muejam Studio — Deterministic Camera Rig & Keyframe Evaluator
 *
 * Pure frame-accurate evaluators shared between Remotion Player preview and
 * WebCodecs MP4 export. Zero Math.random() calls so multi-worker renders
 * produce bit-identical results on every frame.
 */

import { evaluateEasing } from '../../lib/motion-graphics/evaluator';
import { EasingType, MotionKeyframe } from '../../lib/motion-graphics/types';

export interface CameraRigSegment {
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

export interface CameraPulseBeat {
  startSec: number;
  durationSec: number;
  scaleDelta?: number;
  xDeltaPercent?: number;
  yDeltaPercent?: number;
  jitterPx?: number;
  easing?: EasingType;
}

export interface CinematicCameraRig {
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
  segments?: CameraRigSegment[];
  pulses?: CameraPulseBeat[];
}

export interface CameraEvaluationResult {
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

export interface KeyframeEvaluationResult {
  x?: number;
  y?: number;
  dx?: number;
  dy?: number;
  width?: number;
  height?: number;
  scale?: number;
  scaleX?: number;
  scaleY?: number;
  rotation?: number;
  opacity?: number;
  borderRadius?: number;
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * Pure deterministic pseudo-random in [-1, 1] keyed strictly to frame & channel.
 */
export function deterministicSignedNoise(frame: number, channel: number = 1): number {
  const x = Math.sin(frame * 12.9898 + channel * 78.233) * 43758.5453;
  const frac = x - Math.floor(x);
  return frac * 2 - 1;
}

/**
 * Evaluates a scene-level CinematicCameraRig at a discrete Remotion frame.
 */
export function evaluateCameraRigAtFrame(
  rig: CinematicCameraRig | undefined,
  frame: number,
  durationInFrames: number,
  fps: number
): CameraEvaluationResult {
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

  const timeSec = frame / Math.max(1, fps);
  const totalSec = Math.max(0.1, durationInFrames / Math.max(1, fps));

  let scale = rig.startScale ?? 1;
  let txPercent = rig.startXPercent ?? 0;
  let tyPercent = rig.startYPercent ?? 0;
  let rotateDeg = rig.startRotateDeg ?? 0;
  let rotateXDeg = rig.startRotateXDeg ?? 0;
  let rotateYDeg = rig.startRotateYDeg ?? 0;

  if (Array.isArray(rig.segments) && rig.segments.length > 0) {
    const sorted = [...rig.segments].sort((a, b) => a.startSec - b.startSec);
    if (timeSec <= sorted[0].startSec) {
      scale = sorted[0].startScale;
      txPercent = sorted[0].startXPercent ?? 0;
      tyPercent = sorted[0].startYPercent ?? 0;
      rotateDeg = sorted[0].startRotateDeg ?? rig.startRotateDeg ?? 0;
      rotateXDeg = sorted[0].startRotateXDeg ?? rig.startRotateXDeg ?? 0;
      rotateYDeg = sorted[0].startRotateYDeg ?? rig.startRotateYDeg ?? 0;
    } else if (timeSec >= sorted[sorted.length - 1].endSec) {
      const last = sorted[sorted.length - 1];
      scale = last.endScale;
      txPercent = last.endXPercent ?? 0;
      tyPercent = last.endYPercent ?? 0;
      rotateDeg = last.endRotateDeg ?? rig.endRotateDeg ?? 0;
      rotateXDeg = last.endRotateXDeg ?? rig.endRotateXDeg ?? 0;
      rotateYDeg = last.endRotateYDeg ?? rig.endRotateYDeg ?? 0;
    } else {
      for (let i = 0; i < sorted.length; i++) {
        const seg = sorted[i];
        if (timeSec >= seg.startSec && timeSec <= seg.endSec) {
          const span = Math.max(0.001, seg.endSec - seg.startSec);
          const rawT = clamp01((timeSec - seg.startSec) / span);
          const easedT = evaluateEasing(seg.easing || rig.easing || 'easeInOutCubic', rawT);
          scale = lerp(seg.startScale, seg.endScale, easedT);
          txPercent = lerp(seg.startXPercent ?? 0, seg.endXPercent ?? 0, easedT);
          tyPercent = lerp(seg.startYPercent ?? 0, seg.endYPercent ?? 0, easedT);
          rotateDeg = lerp(seg.startRotateDeg ?? 0, seg.endRotateDeg ?? 0, easedT);
          rotateXDeg = lerp(seg.startRotateXDeg ?? 0, seg.endRotateXDeg ?? 0, easedT);
          rotateYDeg = lerp(seg.startRotateYDeg ?? 0, seg.endRotateYDeg ?? 0, easedT);
          break;
        }
        // Fill brief gaps safely by holding previous segment end state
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
    scale = lerp(rig.startScale ?? 1, rig.endScale ?? 1, easedT);
    txPercent = lerp(rig.startXPercent ?? 0, rig.endXPercent ?? 0, easedT);
    tyPercent = lerp(rig.startYPercent ?? 0, rig.endYPercent ?? 0, easedT);
    rotateDeg = lerp(rig.startRotateDeg ?? 0, rig.endRotateDeg ?? 0, easedT);
    rotateXDeg = lerp(rig.startRotateXDeg ?? 0, rig.endRotateXDeg ?? 0, easedT);
    rotateYDeg = lerp(rig.startRotateYDeg ?? 0, rig.endRotateYDeg ?? 0, easedT);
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
      const pulse = rig.pulses[idx];
      const dur = Math.max(0.03, pulse.durationSec);
      if (timeSec >= pulse.startSec && timeSec <= pulse.startSec + dur) {
        const p = clamp01((timeSec - pulse.startSec) / dur);
        // Triangle/eased bell curve peaking near p = 0.35 so impacts feel snappy then settle
        const envelopeRaw = p < 0.35 ? p / 0.35 : (1 - p) / 0.65;
        const envelope = evaluateEasing(pulse.easing || 'easeOutCubic', clamp01(envelopeRaw));
        if (pulse.scaleDelta) {
          scale += pulse.scaleDelta * envelope;
        }
        if (pulse.xDeltaPercent) {
          txPercent += pulse.xDeltaPercent * envelope;
        }
        if (pulse.yDeltaPercent) {
          tyPercent += pulse.yDeltaPercent * envelope;
        }
        if (pulse.jitterPx) {
          jitterX += deterministicSignedNoise(frame, idx + 1) * pulse.jitterPx * envelope;
          jitterY += deterministicSignedNoise(frame, idx + 21) * (pulse.jitterPx * 0.45) * envelope;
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
 * Depth parallax factor by z-order and role.
 * Fullscreen FX overlays & solid backdrops remain pinned so viewport edges stay sealed.
 * Multi-plane depth factors give genuine differential separation between background (0.85),
 * midground (1.25), and foreground atmospheric/FX planes (1.65).
 */
export function getLayerDepthWeight(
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
  // Screen-space foreground typography/UI cards stay locked in safe areas (never shear behind midground)
  return 0;
}

const KEYFRAME_NUMERIC_KEYS: Array<keyof KeyframeEvaluationResult> = [
  'x',
  'y',
  'dx',
  'dy',
  'width',
  'height',
  'scale',
  'scaleX',
  'scaleY',
  'rotation',
  'opacity',
  'borderRadius',
];

/**
 * Evaluates piecewise keyframe overrides per property at sceneTimeSec (or localTimeSec).
 */
export function evaluateElementKeyframes(
  keyframes: MotionKeyframe[] | undefined,
  sceneTimeSec: number,
  localTimeSec: number
): KeyframeEvaluationResult {
  if (!Array.isArray(keyframes) || keyframes.length === 0) {
    return {};
  }

  const useLocal = keyframes[0]?.timeSpace === 'local';
  const t = useLocal ? localTimeSec : sceneTimeSec;
  const sorted = [...keyframes].sort((a, b) => a.time - b.time);

  const result: KeyframeEvaluationResult = {};

  for (const key of KEYFRAME_NUMERIC_KEYS) {
    const matching = sorted.filter((kf) => typeof kf.properties?.[key] === 'number');
    if (matching.length === 0) continue;

    if (t <= matching[0].time) {
      result[key] = matching[0].properties[key] as number;
      continue;
    }

    const last = matching[matching.length - 1];
    if (t >= last.time) {
      result[key] = last.properties[key] as number;
      continue;
    }

    for (let i = 0; i < matching.length - 1; i++) {
      const a = matching[i];
      const b = matching[i + 1];
      if (t >= a.time && t <= b.time) {
        const span = Math.max(0.0001, b.time - a.time);
        const rawP = clamp01((t - a.time) / span);
        const easedP = evaluateEasing(b.easing || a.easing || 'easeInOutQuad', rawP);
        result[key] = lerp(a.properties[key] as number, b.properties[key] as number, easedP);
        break;
      }
    }
  }

  return result;
}
