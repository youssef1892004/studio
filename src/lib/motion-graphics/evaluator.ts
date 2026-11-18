import {
  AnimationTimeSpace,
  CoordinateSpace,
  EasingType,
  EvaluatedElementState,
  MotionAnimation,
  MotionElement,
  MotionGraphicsDocument,
} from './types';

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
};

export function evaluateEasing(type: EasingType = 'easeOutQuad', progress: number): number {
  const clamped = Math.max(0, Math.min(1, progress));
  const fn = EASING_FUNCTIONS[type] || EASING_FUNCTIONS.easeOutQuad;
  return fn(clamped);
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

  // Detect whether document elements use pixel coordinates (> 100)
  const docUsesPixels = sortedElements.some(
    (e: any) => (e.x ?? 0) > 100 || (e.y ?? 0) > 100 || (e.width ?? 0) > 100 || (e.height ?? 0) > 100
  );

  return sortedElements.map((rawEl: any) => {
    const el = rawEl;

    // Resilient startTime and duration fallbacks:
    // Support both direct root properties (el.startTime) and animation block properties (el.animation.entrance.startTime)
    const hasExplicitElementStart = typeof el.startTime === 'number';
    const elStartTime = hasExplicitElementStart
      ? el.startTime
      : (typeof el.animation?.entrance?.startTime === 'number' ? el.animation.entrance.startTime : 0);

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

    let x = baseGeom.x;
    let y = baseGeom.y;
    let width = baseGeom.width;
    let height = baseGeom.height;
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
        element: el,
        isVisible: false,
        x,
        y,
        width,
        height,
        borderRadius,
        scale: 1,
        rotation: 0,
        opacity: 0,
        displayValue: defaultContent,
        progress: 0,
        isLocked: !!el.isLocked,
        hidden: !!el.hidden,
      };
    }

    const localTime = Math.max(0, Math.min(elDuration, timeSeconds - elStartTime));

    let scale = typeof el.scale === 'number' ? el.scale : 1.0;
    let rotation = typeof el.rotation === 'number' ? el.rotation : 0;
    let opacity = typeof el.opacity === 'number' ? el.opacity : 1.0;
    let progress = typeof el.progressValue === 'number' ? el.progressValue : (el.progressPercent ?? 0);
    let displayValue: string | number = defaultContent;

    let clipRect: { x: number; y: number; width: number; height: number } | undefined = undefined;
    let highlightProgress = 0;
    let panZoomScale = 1.0;
    let panZoomOffsetX = 0;
    let panZoomOffsetY = 0;
    let wipeProgress = 1.0;
    let wipeDirection: 'left' | 'right' | 'up' | 'down' | undefined = undefined;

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

    // 2. Ken Burns Pan & Zoom on Media Elements
    if (el.panZoom) {
      const pz = el.panZoom;
      const normProgress = Math.max(0, Math.min(1, localTime / Math.max(0.1, elDuration)));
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

    // Process all 42 animations deterministically
    for (const anim of animList) {
      const preset = (anim.preset || anim.type || '').toString().toLowerCase();
      const animStart = anim.startTime ?? 0;
      const animDuration = Math.max(0.01, anim.duration ?? 0.5);
      const animEnd = animStart + animDuration;
      const easing = anim.easing || 'easeOutQuad';

      const animLocalTime = localTime - animStart;
      const rawProgress = Math.max(0, Math.min(1, animLocalTime / animDuration));
      const easedProgress = evaluateEasing(easing, rawProgress);

      switch (preset) {
        // 1 & 2. Fade In & Fade Out
        case 'fade':
        case 'fade_in': {
          if (localTime >= animStart) {
            opacity = Math.max(0.2, easedProgress) * (typeof el.opacity === 'number' ? el.opacity : 1.0);
          } else {
            opacity = 0;
          }
          break;
        }

        case 'fade_out': {
          if (localTime >= animStart) {
            opacity = (1 - easedProgress) * (typeof el.opacity === 'number' ? el.opacity : 1.0);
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
            opacity = 0;
          } else if (localTime <= animEnd) {
            scale = startScale + (1 - startScale) * easedProgress;
            opacity = Math.min(1, Math.max(0.35, easedProgress * 1.5)) * (typeof el.opacity === 'number' ? el.opacity : 1.0);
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
            opacity = 0;
          } else {
            const bounceP = evaluateEasing('easeOutElastic', rawProgress);
            scale = bounceP;
            opacity = Math.min(1, rawProgress * 2) * (typeof el.opacity === 'number' ? el.opacity : 1.0);
          }
          break;
        }

        // 7. Overshoot In
        case 'overshoot_in': {
          if (localTime < animStart) {
            scale = 0.6;
            opacity = 0;
          } else {
            const overP = evaluateEasing('easeOutBack', rawProgress);
            scale = 0.6 + 0.4 * overP;
            opacity = Math.min(1, rawProgress * 1.5) * (typeof el.opacity === 'number' ? el.opacity : 1.0);
          }
          break;
        }

        // 8. Badge Drop
        case 'badge_drop': {
          const dropDist = compositionHeight * 0.12;
          if (localTime < animStart) {
            y -= dropDist;
            opacity = 0;
          } else {
            const dropP = evaluateEasing('easeOutBack', rawProgress);
            y -= (1 - dropP) * dropDist;
            opacity = Math.min(1, rawProgress * 2) * (typeof el.opacity === 'number' ? el.opacity : 1.0);
          }
          break;
        }

        // 9-12. Directional Slides In
        case 'slideup':
        case 'slide_in_up': {
          const distance = anim.params?.distance ?? (compositionHeight * 0.15);
          if (localTime < animStart) {
            y += distance;
            opacity = 0;
          } else if (localTime <= animEnd) {
            y += (1 - easedProgress) * distance;
            opacity = Math.min(1, Math.max(0.35, easedProgress * 1.25)) * (typeof el.opacity === 'number' ? el.opacity : 1.0);
          }
          break;
        }

        case 'slidedown':
        case 'slide_in_down': {
          const distance = anim.params?.distance ?? (compositionHeight * 0.15);
          if (localTime < animStart) {
            y -= distance;
            opacity = 0;
          } else if (localTime <= animEnd) {
            y += (1 - easedProgress) * distance;
            opacity = Math.min(1, Math.max(0.35, easedProgress * 1.25)) * (typeof el.opacity === 'number' ? el.opacity : 1.0);
          }
          break;
        }

        case 'slideleft':
        case 'slide_in_left': {
          const distance = anim.params?.distance ?? (compositionWidth * 0.2);
          if (localTime < animStart) {
            x -= distance;
            opacity = 0;
          } else if (localTime <= animEnd) {
            x -= (1 - easedProgress) * distance;
            opacity = Math.min(1, Math.max(0.35, easedProgress * 1.25)) * (typeof el.opacity === 'number' ? el.opacity : 1.0);
          }
          break;
        }

        case 'slideright':
        case 'slide_in_right': {
          const distance = anim.params?.distance ?? (compositionWidth * 0.2);
          if (localTime < animStart) {
            x += distance;
            opacity = 0;
          } else if (localTime <= animEnd) {
            x -= (1 - easedProgress) * distance;
            opacity = Math.min(1, Math.max(0.35, easedProgress * 1.25)) * (typeof el.opacity === 'number' ? el.opacity : 1.0);
          }
          break;
        }

        // 13-16. Directional Slides Out
        case 'slide_out_up': {
          const distance = anim.params?.distance ?? (compositionHeight * 0.2);
          if (localTime >= animStart) {
            y -= easedProgress * distance;
            opacity = (1 - easedProgress) * (typeof el.opacity === 'number' ? el.opacity : 1.0);
          }
          break;
        }

        case 'slide_out_down': {
          const distance = anim.params?.distance ?? (compositionHeight * 0.2);
          if (localTime >= animStart) {
            y -= easedProgress * distance;
            opacity = (1 - easedProgress) * (typeof el.opacity === 'number' ? el.opacity : 1.0);
          }
          break;
        }

        case 'slide_out_left': {
          const distance = anim.params?.distance ?? (compositionWidth * 0.25);
          if (localTime >= animStart) {
            x -= easedProgress * distance;
            opacity = (1 - easedProgress) * (typeof el.opacity === 'number' ? el.opacity : 1.0);
          }
          break;
        }

        case 'slide_out_right': {
          const distance = anim.params?.distance ?? (compositionWidth * 0.25);
          if (localTime >= animStart) {
            x -= easedProgress * distance;
            opacity = (1 - easedProgress) * (typeof el.opacity === 'number' ? el.opacity : 1.0);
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
          wipeProgress = easedProgress;
          break;
        }

        case 'wipe_reveal_right': {
          wipeDirection = 'right';
          wipeProgress = easedProgress;
          break;
        }

        case 'wipe_reveal_down': {
          wipeDirection = 'down';
          wipeProgress = easedProgress;
          break;
        }

        case 'wipe_reveal_up': {
          wipeDirection = 'up';
          wipeProgress = easedProgress;
          break;
        }

        // 34. Radial Expand
        case 'radial_expand': {
          scale = easedProgress;
          opacity = Math.min(1, rawProgress * 1.5);
          break;
        }

        // 35. Curtain Reveal
        case 'curtain_reveal': {
          wipeDirection = 'left';
          wipeProgress = easedProgress;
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
            opacity = 0;
            highlightProgress = 0;
          } else {
            opacity = Math.min(1, Math.max(0.35, easedProgress * 1.5)) * (typeof el.opacity === 'number' ? el.opacity : 1.0);
            highlightProgress = easedProgress;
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
      }

      // If counter with entrance animation, interpolate displayValue alongside progress
      if (isCounter && (preset === 'pop' || preset === 'pop_in' || preset === 'fade' || preset === 'fade_in' || preset === 'scale_up')) {
        const currentVal = cStart + (cEnd - cStart) * easedProgress;
        displayValue = `${prefix}${currentVal.toFixed(decimals)}${suffix}`;
      }
    }

    // 4. Keyframe interpolation (if defined on el.keyframes)
    if (Array.isArray(el.keyframes) && el.keyframes.length > 0) {
      const sortedKfs = [...el.keyframes].sort((a, b) => a.time - b.time);
      const scaleFactorX = elSpace === 'percent' ? compositionWidth / 100 : compositionWidth / docW;
      const scaleFactorY = elSpace === 'percent' ? compositionHeight / 100 : compositionHeight / docH;

      if (timeSeconds <= sortedKfs[0].time) {
        const kf = sortedKfs[0];
        if (typeof kf.x === 'number') x = kf.x * scaleFactorX;
        if (typeof kf.y === 'number') y = kf.y * scaleFactorY;
        if (typeof kf.width === 'number') width = kf.width * scaleFactorX;
        if (typeof kf.height === 'number') height = kf.height * scaleFactorY;
        if (typeof kf.scale === 'number') scale = kf.scale;
        if (typeof kf.rotation === 'number') rotation = kf.rotation;
        if (typeof kf.opacity === 'number') opacity = kf.opacity;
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
            const easedP = evaluateEasing(kfB.easing || kfA.easing || 'easeInOutQuad', rawP);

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

    return {
      element: el,
      isVisible: opacity > 0.001,
      x,
      y,
      width,
      height,
      borderRadius,
      scale,
      rotation,
      opacity: Math.max(0, Math.min(1, opacity)),
      displayValue,
      progress,
      clipRect,
      highlightProgress,
      panZoomScale,
      panZoomOffsetX,
      panZoomOffsetY,
      wipeProgress,
      wipeDirection,
      isLocked: !!el.isLocked,
      hidden: !!el.hidden,
    };
  });
}
