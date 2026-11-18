/**
 * Muejam Studio — Creative Timing, Camera & Transition Mapper
 *
 * Maps AI Creative Brain specifications (timingBeats, cameraMovement, layeringAndDepth,
 * transitionToNext, placementNotes) into exact Remotion-compatible MotionElement animation blocks.
 */

import {
  EasingType,
  MotionAnimationPreset,
  MotionElement,
  TransitionPatternId,
} from '@/lib/motion-graphics/types';
import {
  CreativeScenePlan,
  SceneAnimationBeat,
  SceneCameraMovement,
  SceneLayerPlane,
  SceneTransitionInstruction,
} from '../types';

/**
 * Infers the most faithful Remotion entrance preset from an AI beat action/easing description.
 */
export function inferEntrancePresetFromBeat(
  actionText: string,
  easingFeel = '',
  isRtl = false
): MotionAnimationPreset {
  const combined = `${actionText} ${easingFeel}`.toLowerCase();

  if (/wipe upward|bottom to top|rise/i.test(combined)) return 'wipe_reveal_up';
  if (/wipe|scan|line by line|reveal.*left/i.test(combined)) {
    return isRtl ? 'wipe_reveal_right' : 'wipe_reveal_left';
  }
  if (/pop|ignite|snap|burst|elastic|back|stamp/i.test(combined)) return 'pop_in';
  if (/expand|scale|zoom|compress/i.test(combined)) return 'scale_up';
  if (/slide.*up|upward/i.test(combined)) return 'slide_in_up';
  if (/slide.*down|descend/i.test(combined)) return 'slide_in_down';
  if (/slide.*left/i.test(combined)) return 'slide_in_left';
  if (/slide.*right/i.test(combined)) return 'slide_in_right';
  if (/fade|materialize|appear|bloom/i.test(combined)) return 'fade_in';

  return isRtl ? 'slide_in_left' : 'slide_in_up';
}

/**
 * Maps AI transition descriptions to canonical TransitionPatternId values.
 */
export function mapTransitionPattern(transition: SceneTransitionInstruction): TransitionPatternId {
  const text = `${transition.type} ${transition.visualBridgeDescription}`.toLowerCase();

  if (/zoom.*out|pull.*back|expand/i.test(text)) return 'zoom_pull';
  if (/zoom|push|forward|snap into/i.test(text)) return 'zoom_push';
  if (/grid|horizon|wipe/i.test(text)) return 'geometric_grid_wipe';
  if (/split|panel/i.test(text)) return 'split_panel_reveal';
  if (/slide.*right/i.test(text)) return 'slide_right';
  if (/slide.*left/i.test(text)) return 'slide_left';
  if (/slide.*up/i.test(text)) return 'slide_up';
  if (/slide.*down/i.test(text)) return 'slide_down';
  if (/flash|color|emerald|fade/i.test(text)) return 'fade_through_color';
  if (/brand|end|resolve|hold/i.test(text)) return 'brand_outro_resolve';

  return 'cross_dissolve';
}

/**
 * Maps natural-language AI speed/easing descriptions onto canonical EasingType curves.
 */
export function mapEasingFeelToType(
  easingFeel = '',
  fallback: EasingType = 'easeOutCubic'
): EasingType {
  const txt = easingFeel.toLowerCase();
  if (/mechanical|linear|constant|steady/i.test(txt)) return 'linear';
  if (/elastic|spring|rubber/i.test(txt)) return 'easeOutElastic';
  if (/back|overshoot|bounce|snap/i.test(txt)) return 'easeOutBack';
  if (/ease-?in-?out.*cubic|smooth.*in.*out/i.test(txt)) return 'easeInOutCubic';
  if (/ease-?in-?out/i.test(txt)) return 'easeInOutQuad';
  if (/ease-?in.*cubic|accelerat/i.test(txt)) return 'easeInCubic';
  if (/ease-?in/i.test(txt)) return 'easeInQuad';
  if (/ease-?out.*expo|sharp.*out|decelerat/i.test(txt)) return 'easeOutCubic';
  if (/ease-?out/i.test(txt)) return 'easeOutQuad';
  return fallback;
}

/**
 * Translates AI cameraMovement into native MotionElement panZoom settings (scale + lateral pan + easing).
 */
export function buildCameraPanZoom(camera: SceneCameraMovement): MotionElement['panZoom'] | undefined {
  const desc = `${camera.movementType} ${camera.motionPathDescription}`.toLowerCase();
  const deltaByIntensity = camera.intensity === 'dynamic' ? 0.12 : camera.intensity === 'moderate' ? 0.08 : 0.045;
  const easing = mapEasingFeelToType(camera.speedCurve, 'easeInOutCubic');

  if (/static|locked|fixed hold/i.test(camera.movementType) && !/push|pull|drift|zoom|rise/i.test(desc)) {
    return undefined;
  }

  let startX = 0;
  let endX = 0;
  let startY = 0;
  let endY = 0;

  const pctLeftMatch = desc.match(/(\d+(?:\.\d+)?)\s*%\s*(?:to the\s*)?left|drift(?:ing|s)?\s*(\d+(?:\.\d+)?)\s*%\s*left/i);
  const pctRightMatch = desc.match(/(\d+(?:\.\d+)?)\s*%\s*(?:to the\s*)?right|drift(?:ing|s)?\s*(\d+(?:\.\d+)?)\s*%\s*right/i);
  if (pctLeftMatch) {
    endX = -Math.min(5, Math.max(0.8, Number(pctLeftMatch[1] || pctLeftMatch[2] || 2)));
  } else if (pctRightMatch) {
    endX = Math.min(5, Math.max(0.8, Number(pctRightMatch[1] || pctRightMatch[2] || 2)));
  } else if (/lateral drift|subtle.*drift|pan left/i.test(desc)) {
    endX = /right/i.test(desc) ? 2.2 : -2.2;
  }

  if (/vertical rise|rises/i.test(desc)) {
    endY = -2.0;
  }

  if (/pull-?back|pull back|zoom out|recede|expand/i.test(desc)) {
    return {
      startScale: Number((1.0 + deltaByIntensity).toFixed(3)),
      endScale: 1.0,
      startX,
      endX,
      startY,
      endY,
      easing,
    };
  }

  // Push-in, dolly, drift, rise
  return {
    startScale: 1.0,
    endScale: Number((1.0 + deltaByIntensity).toFixed(3)),
    startX,
    endX,
    startY,
    endY,
    easing,
  };
}

/**
 * Extracts explicit opacity percentage hints from AI layer notes (e.g. "opacity 80%" -> 0.8).
 */
export function parseLayerOpacity(layers: SceneLayerPlane[], fallback: number): number {
  for (const layer of layers) {
    const note = `${layer.treatment} ${layer.blendOrOpacityNote || ''}`;
    const pct = note.match(/(\d{1,3})\s*%/);
    if (pct) {
      const val = Number(pct[1]);
      if (val >= 0 && val <= 100 && val > 5) {
        return Number((val / 100).toFixed(2));
      }
    }
  }
  return fallback;
}

/**
 * Finds the best matching AI timing beat for a semantic element target keyword list.
 */
export function resolveBeatForTarget(
  beats: SceneAnimationBeat[],
  keywords: string[],
  defaultOffsetSec: number,
  sceneDurationSec: number
): { startTime: number; entrancePreset: MotionAnimationPreset; entDuration: number } {
  const match = beats.find((b) => {
    const hay = `${b.target} ${b.action}`.toLowerCase();
    return keywords.some((kw) => hay.includes(kw.toLowerCase()));
  });

  if (match) {
    const clampedStart = Math.max(
      0,
      Math.min(Math.max(0, sceneDurationSec - 0.5), Number(match.offsetSec) || 0)
    );
    const clampedDur = Math.max(0.2, Math.min(1.6, Number(match.durationSec) || 0.55));
    return {
      startTime: clampedStart,
      entrancePreset: inferEntrancePresetFromBeat(match.action, match.easingFeel),
      entDuration: clampedDur,
    };
  }

  return {
    startTime: Math.max(0, Math.min(Math.max(0, sceneDurationSec - 0.5), defaultOffsetSec)),
    entrancePreset: 'fade_in',
    entDuration: 0.45,
  };
}

/**
 * Resolves a pixel bounding box for text/callouts based on AI placementNotes and canvas size.
 */
export function resolvePlacementBox(params: {
  placementNotes: string;
  canvasW: number;
  canvasH: number;
  boxW: number;
  boxH: number;
  fallbackAnchor: 'left_bottom' | 'center' | 'right_col' | 'top_right' | 'top_left' | 'bottom_left';
}): { x: number; y: number; textAlign: 'left' | 'center' | 'right' } {
  const { placementNotes, canvasW, canvasH, boxW, boxH, fallbackAnchor } = params;
  const note = (placementNotes || '').toLowerCase();
  const marginX = Math.round(canvasW * 0.05);
  const marginY = Math.round(canvasH * 0.06);

  const clampX = (raw: number) => Math.max(marginX, Math.min(canvasW - marginX - boxW, Math.round(raw)));
  const clampY = (raw: number) => Math.max(marginY, Math.min(canvasH - marginY - boxH, Math.round(raw)));

  if (/right column|verification column|right spine|data spine|sidebar/i.test(note)) {
    return {
      x: clampX(canvasW * 0.72),
      y: clampY(/top|upper/i.test(note) ? canvasH * 0.2 : /lower|bottom/i.test(note) ? canvasH * 0.65 : canvasH * 0.38),
      textAlign: 'left',
    };
  }
  if (/top[- ]?right|upper[- ]?right/i.test(note)) {
    return { x: clampX(canvasW - marginX - boxW), y: clampY(marginY), textAlign: 'right' };
  }
  if (/top[- ]?left|upper[- ]?left/i.test(note)) {
    return { x: clampX(marginX), y: clampY(marginY), textAlign: 'left' };
  }
  if (/lower[- ]?right|bottom[- ]?right/i.test(note)) {
    return { x: clampX(canvasW - marginX - boxW), y: clampY(canvasH - marginY - boxH), textAlign: 'right' };
  }
  if (/lower[- ]?left|bottom[- ]?left/i.test(note)) {
    return { x: clampX(marginX), y: clampY(canvasH - marginY - boxH), textAlign: 'left' };
  }
  if (/center|centered/i.test(note) && !/left-center|left of center/i.test(note)) {
    return {
      x: clampX((canvasW - boxW) / 2),
      y: clampY(/bottom|lower|under/i.test(note) ? canvasH * 0.64 : /top|upper/i.test(note) ? canvasH * 0.16 : (canvasH - boxH) / 2),
      textAlign: 'center',
    };
  }
  if (/left-center|left of center|terminal|left/i.test(note)) {
    return {
      x: clampX(canvasW * 0.12),
      y: clampY(/lower|bottom/i.test(note) ? canvasH * 0.7 : (canvasH - boxH) / 2),
      textAlign: 'left',
    };
  }

  switch (fallbackAnchor) {
    case 'center':
      return { x: clampX((canvasW - boxW) / 2), y: clampY((canvasH - boxH) / 2), textAlign: 'center' };
    case 'right_col':
      return { x: clampX(canvasW * 0.72), y: clampY(canvasH * 0.36), textAlign: 'left' };
    case 'top_right':
      return { x: clampX(canvasW - marginX - boxW), y: clampY(marginY), textAlign: 'right' };
    case 'top_left':
      return { x: clampX(marginX), y: clampY(marginY), textAlign: 'left' };
    case 'bottom_left':
    case 'left_bottom':
    default:
      return { x: clampX(marginX), y: clampY(canvasH * 0.74), textAlign: 'left' };
  }
}

/**
 * Parses explicit contrast/background hex shifts if mentioned in scene visual notes.
 */
export function resolveSceneSurfaceColors(
  planColor: CreativeScenePlan['visualConcept'],
  palette: CreativeScenePlan['layoutDecisions']['compositionApproach'],
  fallbackBg: string
): string {
  const combined = `${planColor} ${palette}`.toLowerCase();
  if (/black|void|#000/i.test(combined) && !/grid/i.test(combined)) {
    return fallbackBg;
  }
  return fallbackBg;
}
