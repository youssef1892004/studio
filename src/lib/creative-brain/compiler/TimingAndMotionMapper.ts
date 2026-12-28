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
  if (/pop|ignite|snap|burst|elastic|back|stamp|flex/i.test(combined)) return 'pop_in';
  if (/accretion|coalesc|expand|scale|zoom|compress/i.test(combined)) return 'scale_up';
  if (/fade\s*up|slide.*up|upward/i.test(combined)) return 'slide_in_up';
  if (/slide.*down|descend/i.test(combined)) return 'slide_in_down';
  if (/slide.*left/i.test(combined)) return 'slide_in_left';
  if (/slide.*right/i.test(combined)) return 'slide_in_right';
  if (/shimmer|glow|pulse|bloom/i.test(combined)) return 'overshoot_in';
  if (/materialize|appear/i.test(combined)) return 'scale_up';
  if (/fade/i.test(combined)) return 'fade_in';

  return isRtl ? 'slide_in_left' : 'slide_in_up';
}

/**
 * Maps AI transition descriptions to canonical TransitionPatternId values.
 */
export function mapTransitionPattern(transition: SceneTransitionInstruction): TransitionPatternId {
  const text = `${transition.type} ${transition.visualBridgeDescription}`.toLowerCase();

  if (/iris|circle/i.test(text)) return 'masked_circle_reveal';
  if (/zoom.*out|pull.*back|pullback/i.test(text)) return 'zoom_pull';
  if (/zoom|push|forward|snap into|glow expansion|light bloom/i.test(text)) return 'zoom_push';
  if (/grid|horizon|wipe/i.test(text)) return 'geometric_grid_wipe';
  if (/split|panel/i.test(text)) return 'split_panel_reveal';
  if (/slide.*right/i.test(text)) return 'slide_right';
  if (/slide.*left/i.test(text)) return 'slide_left';
  if (/slide.*up/i.test(text)) return 'slide_up';
  if (/slide.*down/i.test(text)) return 'slide_down';
  if (/light burst|burst|flash|color|emerald|fade/i.test(text)) return 'fade_through_color';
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
 * Translates an explicit scene `cameraMove` directive (for full-bleed / cropped screenshots)
 * into native `MotionElement['panZoom']` keyframes, falling back to `cameraMovement` panZoom.
 */
export function buildCameraMovePanZoom(
  cameraMove?: import('../types').SceneCameraMovePlan,
  fallbackCamera?: SceneCameraMovement,
  options?: { isCropped?: boolean }
): MotionElement['panZoom'] | undefined {
  if (!cameraMove) {
    return fallbackCamera ? buildCameraPanZoom(fallbackCamera) : undefined;
  }
  if (cameraMove.type === 'hold') {
    return undefined;
  }
  const isCropped = Boolean(options?.isCropped);
  const fromScale =
    typeof cameraMove.fromScale === 'number' && Number.isFinite(cameraMove.fromScale)
      ? Math.max(1.0, Math.min(isCropped ? 1.06 : 1.6, cameraMove.fromScale))
      : undefined;
  const toScale =
    typeof cameraMove.toScale === 'number' && Number.isFinite(cameraMove.toScale)
      ? Math.max(1.0, Math.min(isCropped ? 1.06 : 1.6, cameraMove.toScale))
      : undefined;

  switch (cameraMove.type) {
    case 'pull_out':
      return {
        startScale: fromScale ?? (isCropped ? 1.04 : 1.14),
        endScale: toScale ?? 1.0,
        startX: 0,
        endX: 0,
        startY: 0,
        endY: 0,
        easing: 'easeInOutCubic',
      };
    case 'pan_lr':
      return {
        startScale: fromScale ?? (isCropped ? 1.02 : 1.08),
        endScale: toScale ?? (isCropped ? 1.02 : 1.08),
        startX: isCropped ? -0.9 : -3.2,
        endX: isCropped ? 0.9 : 3.2,
        startY: 0,
        endY: 0,
        easing: 'easeInOutCubic',
      };
    case 'pan_rl':
      return {
        startScale: fromScale ?? (isCropped ? 1.02 : 1.08),
        endScale: toScale ?? (isCropped ? 1.02 : 1.08),
        startX: isCropped ? 0.9 : 3.2,
        endX: isCropped ? -0.9 : -3.2,
        startY: 0,
        endY: 0,
        easing: 'easeInOutCubic',
      };
    case 'push_in':
    default:
      return {
        startScale: fromScale ?? 1.0,
        endScale: toScale ?? (isCropped ? 1.04 : 1.12),
        startX: 0,
        endX: 0,
        startY: 0,
        endY: isCropped ? 0 : -1.2,
        easing: 'easeInOutCubic',
      };
  }
}

/**
 * Extracts explicit opacity percentage hints ONLY for layers matching a role keyword.
 * Never steals grid/ambient layer opacity (e.g. "8% opacity grid") for foreground visuals.
 */
export function parseLayerOpacity(
  layers: SceneLayerPlane[],
  fallback: number,
  targetLayerKeywords?: string[]
): number {
  const candidates =
    targetLayerKeywords && targetLayerKeywords.length > 0
      ? layers.filter((layer) => {
        const idHay = `${layer.layerName} ${layer.layerRole}`.toLowerCase();
        return targetLayerKeywords.some((kw) => idHay.includes(kw.toLowerCase()));
      })
      : [];

  for (const layer of candidates) {
    const note = `${layer.treatment} ${layer.blendOrOpacityNote || ''}`;
    const pct = note.match(/(\d{1,3})\s*%/);
    if (pct) {
      const val = Number(pct[1]);
      if (val >= 20 && val <= 100) {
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
 * Resolves a pixel bounding box for text/callouts based on AI placementNotes, canvas size,
 * explicit text direction (RTL/LTR), and platform safe margins.
 */
export function resolvePlacementBox(params: {
  placementNotes: string;
  canvasW: number;
  canvasH: number;
  boxW: number;
  boxH: number;
  fallbackAnchor: 'left_bottom' | 'center' | 'right_col' | 'top_right' | 'top_left' | 'bottom_left';
  direction?: 'rtl' | 'ltr';
  safeMargins?: { top: number; bottom: number; left: number; right: number };
}): { x: number; y: number; textAlign: 'left' | 'center' | 'right' } {
  const {
    placementNotes,
    canvasW,
    canvasH,
    boxW,
    boxH,
    fallbackAnchor,
    direction,
    safeMargins,
  } = params;
  const note = (placementNotes || '').toLowerCase();
  const isPortrait = canvasH > canvasW * 1.1;
  const isRtl = direction === 'rtl';

  const marginLeft = safeMargins?.left ?? Math.round(canvasW * (isPortrait ? 0.07 : 0.06));
  const marginRight = safeMargins?.right ?? Math.round(canvasW * (isPortrait ? 0.07 : 0.06));
  const marginTop = safeMargins?.top ?? Math.round(canvasH * (isPortrait ? 0.1 : 0.06));
  const marginBottom = safeMargins?.bottom ?? Math.round(canvasH * (isPortrait ? 0.14 : 0.06));

  const maxX = Math.max(marginLeft, canvasW - marginRight - boxW);
  const maxY = Math.max(marginTop, canvasH - marginBottom - boxH);
  const clampX = (raw: number) => Math.max(marginLeft, Math.min(maxX, Math.round(raw)));
  const clampY = (raw: number) => Math.max(marginTop, Math.min(maxY, Math.round(raw)));

  const rightColAnchorX = isPortrait || boxW > canvasW * 0.45
    ? canvasW - marginRight - boxW
    : canvasW * 0.66;

  if (/right column|verification column|right spine|data spine|sidebar/i.test(note)) {
    return {
      x: clampX(rightColAnchorX),
      y: clampY(/top|upper/i.test(note) ? canvasH * 0.2 : /lower|bottom/i.test(note) ? canvasH * 0.65 : canvasH * 0.38),
      textAlign: isRtl ? 'right' : 'left',
    };
  }
  if (/top[- ]?right|upper[- ]?right/i.test(note)) {
    return { x: clampX(canvasW - marginRight - boxW), y: clampY(marginTop), textAlign: 'right' };
  }
  if (/top[- ]?left|upper[- ]?left/i.test(note)) {
    return {
      x: clampX(isRtl && isPortrait ? canvasW - marginRight - boxW : marginLeft),
      y: clampY(marginTop),
      textAlign: isRtl ? 'right' : 'left',
    };
  }
  if (/lower[- ]?right|bottom[- ]?right/i.test(note)) {
    return { x: clampX(canvasW - marginRight - boxW), y: clampY(canvasH - marginBottom - boxH), textAlign: 'right' };
  }
  if (/lower[- ]?left|bottom[- ]?left/i.test(note)) {
    return {
      x: clampX(isRtl && isPortrait ? canvasW - marginRight - boxW : marginLeft),
      y: clampY(canvasH - marginBottom - boxH),
      textAlign: isRtl ? 'right' : 'left',
    };
  }
  if (/lower[- ]?third/i.test(note)) {
    return {
      x: clampX((canvasW - boxW) / 2),
      y: clampY(canvasH - marginBottom - boxH),
      textAlign: 'center',
    };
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
      x: clampX(isRtl ? canvasW - marginRight - boxW : Math.max(marginLeft, canvasW * 0.08)),
      y: clampY(/lower|bottom/i.test(note) ? canvasH * 0.7 : (canvasH - boxH) / 2),
      textAlign: isRtl ? 'right' : 'left',
    };
  }
  if (/\btop\b/i.test(note)) {
    return {
      x: clampX((canvasW - boxW) / 2),
      y: clampY(marginTop),
      textAlign: 'center',
    };
  }
  if (/\bright\b/i.test(note)) {
    return {
      x: clampX(rightColAnchorX),
      y: clampY((canvasH - boxH) / 2),
      textAlign: 'right',
    };
  }

  switch (fallbackAnchor) {
    case 'center':
      return { x: clampX((canvasW - boxW) / 2), y: clampY((canvasH - boxH) / 2), textAlign: 'center' };
    case 'right_col':
      return { x: clampX(rightColAnchorX), y: clampY(canvasH * 0.34), textAlign: isRtl ? 'right' : 'left' };
    case 'top_right':
      return { x: clampX(canvasW - marginRight - boxW), y: clampY(marginTop), textAlign: 'right' };
    case 'top_left':
      return {
        x: clampX(isRtl && isPortrait ? canvasW - marginRight - boxW : marginLeft),
        y: clampY(marginTop),
        textAlign: isRtl ? 'right' : 'left',
      };
    case 'bottom_left':
    case 'left_bottom':
    default:
      return {
        x: clampX(isRtl ? canvasW - marginRight - boxW : marginLeft),
        y: clampY(canvasH * 0.7),
        textAlign: isRtl ? 'right' : 'left',
      };
  }
}

/**
 * Computes contrast-aware scene surface tinting honoring contrastMode & scene mood.
 */
export function resolveSceneSurfaceColors(
  planColor: CreativeScenePlan['visualConcept'],
  palette: CreativeScenePlan['layoutDecisions']['compositionApproach'],
  fallbackBg: string,
  colorMoodShift?: string,
  contrastMode?: 'dark' | 'light' | 'mixed_dynamic'
): string {
  const combined = `${planColor} ${palette} ${colorMoodShift || ''}`.toLowerCase();
  if (contrastMode === 'light') {
    return '#F8FAFC';
  }
  if (/black|void|#000/i.test(combined) && !/grid/i.test(combined)) {
    return '#050811';
  }
  if (/warm|gold|sunset|amber/i.test(combined)) {
    return '#141016';
  }
  return fallbackBg;
}
