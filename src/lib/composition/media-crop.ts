/**
 * Shared Media Crop & Fit Math
 *
 * Ensures consistent source-region cropping and destination edge-crop clipping
 * across Preview (Canvas + DOM) and WebCodecs MP4 Export (WebGPUCompositor).
 */

export interface MediaCropRect {
  readonly x: number;      // 0..100 (% from left)
  readonly y: number;      // 0..100 (% from top)
  readonly width: number;  // 1..100 (% width)
  readonly height: number; // 1..100 (% height)
}

export type MediaFitMode = 'cover' | 'contain' | 'fill' | 'native';

export interface CroppedMediaDrawRect {
  readonly sx: number;
  readonly sy: number;
  readonly sw: number;
  readonly sh: number;
  readonly destX: number;
  readonly destY: number;
  readonly destW: number;
  readonly destH: number;
  readonly isCropped: boolean;
}

export interface DestinationCropClipRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly hasCrop: boolean;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Resolves a percentage crop box (0..100) into safe source pixel coordinates.
 */
export function computeNormalizedSourceCrop(
  srcW: number,
  srcH: number,
  crop?: Partial<MediaCropRect> | null
): { sx: number; sy: number; sw: number; sh: number; isCropped: boolean } {
  const safeW = Math.max(1, Number.isFinite(srcW) ? srcW : 1);
  const safeH = Math.max(1, Number.isFinite(srcH) ? srcH : 1);
  if (!crop) {
    return { sx: 0, sy: 0, sw: safeW, sh: safeH, isCropped: false };
  }

  const xPct = clamp(Number.isFinite(crop.x as number) ? Number(crop.x) : 0, 0, 99);
  const yPct = clamp(Number.isFinite(crop.y as number) ? Number(crop.y) : 0, 0, 99);
  const maxWPct = 100 - xPct;
  const maxHPct = 100 - yPct;
  const wPct = clamp(Number.isFinite(crop.width as number) ? Number(crop.width) : 100, 1, maxWPct);
  const hPct = clamp(Number.isFinite(crop.height as number) ? Number(crop.height) : 100, 1, maxHPct);

  const isCropped = xPct > 0.01 || yPct > 0.01 || wPct < 99.99 || hPct < 99.99;
  if (!isCropped) {
    return { sx: 0, sy: 0, sw: safeW, sh: safeH, isCropped: false };
  }

  const sx = (xPct / 100) * safeW;
  const sy = (yPct / 100) * safeH;
  const sw = clamp((wPct / 100) * safeW, 1, safeW - sx);
  const sh = clamp((hPct / 100) * safeH, 1, safeH - sy);

  return { sx, sy, sw, sh, isCropped: true };
}

/**
 * Computes source and destination draw rectangles for Canvas drawImage()
 * with optional source-region crop and object-fit mode ('cover' | 'contain' | 'fill' | 'native').
 */
export function computeCroppedMediaDrawRect(params: {
  readonly srcW: number;
  readonly srcH: number;
  readonly dstX?: number;
  readonly dstY?: number;
  readonly dstW: number;
  readonly dstH: number;
  readonly fit?: MediaFitMode;
  readonly crop?: Partial<MediaCropRect> | null;
}): CroppedMediaDrawRect {
  const {
    srcW,
    srcH,
    dstX = 0,
    dstY = 0,
    dstW,
    dstH,
    fit = 'contain',
    crop,
  } = params;

  const targetW = Math.max(1, dstW);
  const targetH = Math.max(1, dstH);
  const baseCrop = computeNormalizedSourceCrop(srcW, srcH, crop);

  let { sx, sy, sw, sh } = baseCrop;
  let destX = dstX;
  let destY = dstY;
  let destW = targetW;
  let destH = targetH;

  const srcAspect = sw / Math.max(1e-6, sh);
  const dstAspect = targetW / targetH;

  if (fit === 'cover') {
    if (srcAspect > dstAspect) {
      const fittedSw = sh * dstAspect;
      sx += (sw - fittedSw) / 2;
      sw = fittedSw;
    } else {
      const fittedSh = sw / dstAspect;
      sy += (sh - fittedSh) / 2;
      sh = fittedSh;
    }
  } else if (fit === 'contain') {
    if (srcAspect > dstAspect) {
      destH = targetW / srcAspect;
      destY = dstY + (targetH - destH) / 2;
    } else {
      destW = targetH * srcAspect;
      destX = dstX + (targetW - destW) / 2;
    }
  } else if (fit === 'native') {
    destW = sw;
    destH = sh;
    destX = dstX + (targetW - destW) / 2;
    destY = dstY + (targetH - destH) / 2;
  }

  return {
    sx,
    sy,
    sw: Math.max(1, sw),
    sh: Math.max(1, sh),
    destX,
    destY,
    destW: Math.max(1, destW),
    destH: Math.max(1, destH),
    isCropped: baseCrop.isCropped,
  };
}

/**
 * Computes the destination clip rectangle matching DOM LayerRenderer's CSS inset()
 * behavior for standalone CanonicalLayer edge cropping.
 */
export function computeDestinationCropClipRect(
  drawX: number,
  drawY: number,
  width: number,
  height: number,
  crop?: Partial<MediaCropRect> | null
): DestinationCropClipRect {
  if (!crop) {
    return { x: drawX, y: drawY, width, height, hasCrop: false };
  }

  const cropLeft = clamp(Number(crop.x) || 0, 0, 90);
  const cropTop = clamp(Number(crop.y) || 0, 0, 90);
  const cropWidth = clamp(crop.width !== undefined ? Number(crop.width) : 100, 5, 100);
  const cropHeight = clamp(crop.height !== undefined ? Number(crop.height) : 100, 5, 100);
  const cropRight = Math.max(0, 100 - cropLeft - cropWidth);
  const cropBottom = Math.max(0, 100 - cropTop - cropHeight);

  const hasCrop = cropLeft > 0 || cropTop > 0 || cropRight > 0 || cropBottom > 0;
  if (!hasCrop) {
    return { x: drawX, y: drawY, width, height, hasCrop: false };
  }

  const clampedRight = clamp(cropRight, 0, 100 - cropLeft);
  const clampedBottom = clamp(cropBottom, 0, 100 - cropTop);
  const visibleW = Math.max(1, ((100 - cropLeft - clampedRight) / 100) * width);
  const visibleH = Math.max(1, ((100 - cropTop - clampedBottom) / 100) * height);

  return {
    x: drawX + (cropLeft / 100) * width,
    y: drawY + (cropTop / 100) * height,
    width: visibleW,
    height: visibleH,
    hasCrop: true,
  };
}

export interface DetectedRegionBounds {
  readonly label?: string;
  readonly text?: string;
  readonly kind?: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface DetectedTextBand {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly srcPixelHeight: number;
  readonly srcPixelWidth: number;
}

export const MIN_HORIZONTAL_SAFE_PADDING_FRAC = 0.05;

export interface CropClipAuditIssue {
  readonly code:
    | 'CLIPPED_DETECTED_TEXT'
    | 'INSUFFICIENT_HORIZONTAL_PADDING'
    | 'UI_SUBJECT_TOO_SMALL'
    | 'PRIMARY_TEXT_TOO_SMALL'
    | 'THIN_WIDE_STRIP'
    | 'THIN_PRODUCT_POOL'
    | 'CONSECUTIVE_DUPLICATE_FRAMING'
    | 'MISSING_CAPTIONS'
    | 'BLANK_OR_FLAT_FRAME'
    | 'STATIC_FRAME_DETECTED'
    | 'REPETITIVE_MOTION_SCENE'
    | 'DUPLICATE_HEADLINE_CAPTION'
    | 'DUPLICATE_BADGE'
    | 'REPEATED_MOTION_LAYOUT'
    | 'REPEATED_SCREENSHOT_BLOCK'
    | 'NODE_EXCEEDS_PARENT_FRAME'
    | 'RTL_HORIZONTAL_EDGE_CLIP';
  readonly severity: 'error' | 'warning';
  readonly regionLabel: string;
  readonly clippedSides: Array<'left' | 'right' | 'top' | 'bottom'>;
  readonly message: string;
  readonly suggestedFocusRegion?: MediaCropRect;
}

export interface CropLegibilityAuditResult {
  readonly passed: boolean;
  readonly issues: CropClipAuditIssue[];
  readonly subjectHeightPercentOfFrame: number;
  readonly horizontalPaddingLeftPct?: number;
  readonly horizontalPaddingRightPct?: number;
}

/**
 * Computes the minimum rendered height (in pixels) for the primary text element
 * of a shot: strictly 4% of canvas height (77px on a 1920-tall frame).
 */
export function computeMinimumReadableTextPx(canvasH: number): number {
  return Math.ceil(Math.max(240, canvasH) * 0.04);
}

/**
 * Measures the effective render scale and bounding dimensions when drawing a cropped
 * source element into `(dstW, dstH)` using the active object-fit mode.
 */
export function measureCroppedRenderScale(params: {
  readonly srcW: number;
  readonly srcH: number;
  readonly dstW: number;
  readonly dstH: number;
  readonly fit?: MediaFitMode;
  readonly crop?: Partial<MediaCropRect> | null;
}): {
  readonly destW: number;
  readonly destH: number;
  readonly scale: number;
  readonly drawRect: CroppedMediaDrawRect;
} {
  const drawRect = computeCroppedMediaDrawRect(params);
  const scale = drawRect.sw > 0 ? drawRect.destW / drawRect.sw : 1;
  return {
    destW: drawRect.destW,
    destH: drawRect.destH,
    scale,
    drawRect,
  };
}

/**
 * Snaps a user/AI focus box outward to fully enclose any overlapping detected
 * text or UI element bounds and adds uniform safety padding so characters at the
 * boundary are never clipped by integer rounding or subtle camera zoom.
 */
export function snapFocusRegionWithPadding(params: {
  readonly focusRegion: MediaCropRect;
  readonly detectedRegions?: readonly DetectedRegionBounds[];
  readonly paddingPercentX?: number;
  readonly paddingPercentY?: number;
  readonly maxScaleOverscan?: number;
  readonly maxPanPercentX?: number;
  readonly maxPanPercentY?: number;
}): MediaCropRect {
  const baseX = clamp(Number(params.focusRegion.x) || 0, 0, 95);
  const baseY = clamp(Number(params.focusRegion.y) || 0, 0, 95);
  const baseW = clamp(Number(params.focusRegion.width) || 100, 5, 100 - baseX);
  const baseH = clamp(Number(params.focusRegion.height) || 100, 5, 100 - baseY);

  const baseArea = Math.max(1e-4, baseW * baseH);
  const baseMaxX = baseX + baseW;
  const baseMaxY = baseY + baseH;
  let minX = baseX;
  let minY = baseY;
  let maxX = baseMaxX;
  let maxY = baseMaxY;

  for (const reg of params.detectedRegions || []) {
    if (!reg.text && /^(logo|graphic|illustration|photo|image|background|icon)$/i.test(reg.kind || '')) {
      continue;
    }
    const rx = clamp(Number(reg.x) || 0, 0, 100);
    const ry = clamp(Number(reg.y) || 0, 0, 100);
    const rw = clamp(Number(reg.width) || 0, 0.5, 100 - rx);
    const rh = clamp(Number(reg.height) || 0, 0.5, 100 - ry);
    const rMaxX = rx + rw;
    const rMaxY = ry + rh;

    const interX = Math.max(0, Math.min(baseMaxX, rMaxX) - Math.max(baseX, rx));
    const interY = Math.max(0, Math.min(baseMaxY, rMaxY) - Math.max(baseY, ry));
    const interArea = interX * interY;
    const regArea = Math.max(1e-4, rw * rh);
    if (regArea > baseArea * 1.9) continue;
    const cx = rx + rw / 2;
    const cy = ry + rh / 2;
    const centerInside = cx >= baseX && cx <= baseMaxX && cy >= baseY && cy <= baseMaxY;

    if (centerInside || interArea / regArea >= 0.4) {
      minX = Math.min(minX, rx);
      minY = Math.min(minY, ry);
      maxX = Math.max(maxX, rMaxX);
      maxY = Math.max(maxY, rMaxY);
    }
  }

  const overscan = Math.max(1.0, Number(params.maxScaleOverscan) || 1.0);
  const scaleMarginPct = ((overscan - 1) / (2 * overscan)) * 100;
  // Guarantee at least 5% horizontal safe padding on EACH side of the resulting visible crop
  const targetMinPadX = Math.max(
    params.paddingPercentX ?? 5.0,
    ((maxX - minX) * MIN_HORIZONTAL_SAFE_PADDING_FRAC) / (1 - 2 * MIN_HORIZONTAL_SAFE_PADDING_FRAC)
  );
  const padX = targetMinPadX + scaleMarginPct + (params.maxPanPercentX ?? 0);
  const padY = (params.paddingPercentY ?? 3.5) + scaleMarginPct + (params.maxPanPercentY ?? 0);

  const paddedMinX = clamp(minX - padX, 0, 99);
  const paddedMinY = clamp(minY - padY, 0, 99);
  const paddedMaxX = clamp(maxX + padX, paddedMinX + 5, 100);
  const paddedMaxY = clamp(maxY + padY, paddedMinY + 5, 100);

  return {
    x: Number(paddedMinX.toFixed(2)),
    y: Number(paddedMinY.toFixed(2)),
    width: Number((paddedMaxX - paddedMinX).toFixed(2)),
    height: Number((paddedMaxY - paddedMinY).toFixed(2)),
  };
}

/**
 * Pre-export check verifying whether any detected text/UI element targeted by
 * a cropped shot gets clipped past the source draw window or canvas bounds (including panZoom).
 */
export function auditCroppedElementLegibility(params: {
  readonly crop?: Partial<MediaCropRect> | null;
  readonly detectedRegions?: readonly DetectedRegionBounds[];
  readonly srcW: number;
  readonly srcH: number;
  readonly canvasW: number;
  readonly canvasH: number;
  readonly fit?: MediaFitMode;
  readonly panZoom?: {
    startScale?: number;
    endScale?: number;
    startX?: number;
    endX?: number;
    startY?: number;
    endY?: number;
  } | null;
}): CropLegibilityAuditResult {
  const safeSrcW = Math.max(1, params.srcW);
  const safeSrcH = Math.max(1, params.srcH);
  const fit = params.fit || 'cover';
  const baseRect = computeCroppedMediaDrawRect({
    srcW: safeSrcW,
    srcH: safeSrcH,
    dstW: params.canvasW,
    dstH: params.canvasH,
    fit,
    crop: params.crop,
  });

  const pz = params.panZoom || {};
  const maxScale = Math.max(1, Number(pz.startScale) || 1, Number(pz.endScale) || 1);
  const maxOffsetXPct = Math.max(Math.abs(Number(pz.startX) || 0), Math.abs(Number(pz.endX) || 0));
  const maxOffsetYPct = Math.max(Math.abs(Number(pz.startY) || 0), Math.abs(Number(pz.endY) || 0));

  // Effective visible fraction inside destRect accounting for max panZoom scale + lateral pan
  const trimFracX = Math.max(0, (1 - 1 / maxScale) / 2) + maxOffsetXPct / 100;
  const trimFracY = Math.max(0, (1 - 1 / maxScale) / 2) + maxOffsetYPct / 100;

  const visMinXPct = ((baseRect.sx + baseRect.sw * trimFracX) / safeSrcW) * 100;
  const visMaxXPct = ((baseRect.sx + baseRect.sw * (1 - trimFracX)) / safeSrcW) * 100;
  const visMinYPct = ((baseRect.sy + baseRect.sh * trimFracY) / safeSrcH) * 100;
  const visMaxYPct = ((baseRect.sy + baseRect.sh * (1 - trimFracY)) / safeSrcH) * 100;

  const focusX = clamp(Number(params.crop?.x) || 0, 0, 100);
  const focusY = clamp(Number(params.crop?.y) || 0, 0, 100);
  const focusMaxX = clamp(focusX + (params.crop?.width ?? 100), 0, 100);
  const focusMaxY = clamp(focusY + (params.crop?.height ?? 100), 0, 100);

  const issues: CropClipAuditIssue[] = [];
  const visW = Math.max(1e-4, visMaxXPct - visMinXPct);
  let minMeasuredLeftPadPct: number | undefined = undefined;
  let minMeasuredRightPadPct: number | undefined = undefined;
  for (const reg of params.detectedRegions || []) {
    if (
      !reg.text &&
      /^(logo|graphic|illustration|photo|image|background|icon)$/i.test(reg.kind || '')
    ) {
      continue;
    }
    const rx = clamp(Number(reg.x) || 0, 0, 100);
    const ry = clamp(Number(reg.y) || 0, 0, 100);
    const rw = clamp(Number(reg.width) || 0, 0.5, 100 - rx);
    const rh = clamp(Number(reg.height) || 0, 0.5, 100 - ry);
    const rMaxX = rx + rw;
    const rMaxY = ry + rh;

    const regArea = Math.max(1e-4, rw * rh);
    const focusW = Math.max(1e-4, focusMaxX - focusX);
    const focusArea = Math.max(1e-4, focusW * (focusMaxY - focusY));
    if (baseRect.isCropped && (regArea > focusArea * 1.9 || rw > focusW * 1.15)) continue;
    const interX = Math.max(0, Math.min(focusMaxX, rMaxX) - Math.max(focusX, rx));
    const interY = Math.max(0, Math.min(focusMaxY, rMaxY) - Math.max(focusY, ry));
    const interRatio = (interX * interY) / regArea;
    if (/^(logo|graphic|illustration|photo|image|background|icon)$/i.test(reg.kind || '') && interRatio < 0.75) {
      continue;
    }
    const cx = rx + rw / 2;
    const cy = ry + rh / 2;
    const inTargetScope =
      interRatio >= 0.4 || (cx >= focusX && cx <= focusMaxX && cy >= focusY && cy <= focusMaxY);
    if (!inTargetScope) continue;

    // Measure actual horizontal safe padding share inside the visible crop window
    const leftPadPct = Number((((rx - visMinXPct) / visW) * 100).toFixed(2));
    const rightPadPct = Number((((visMaxXPct - rMaxX) / visW) * 100).toFixed(2));
    minMeasuredLeftPadPct =
      minMeasuredLeftPadPct === undefined ? leftPadPct : Math.min(minMeasuredLeftPadPct, leftPadPct);
    minMeasuredRightPadPct =
      minMeasuredRightPadPct === undefined ? rightPadPct : Math.min(minMeasuredRightPadPct, rightPadPct);

    const clippedSides: Array<'left' | 'right' | 'top' | 'bottom'> = [];
    if (rx <= visMinXPct + 0.01) clippedSides.push('left');
    if (rMaxX >= visMaxXPct - 0.01) clippedSides.push('right');
    if (ry <= visMinYPct + 0.01) clippedSides.push('top');
    if (rMaxY >= visMaxYPct - 0.01) clippedSides.push('bottom');

    const label = reg.text || reg.label || 'detected text region';
    if (clippedSides.length > 0) {
      const snapped = snapFocusRegionWithPadding({
        focusRegion: {
          x: focusX,
          y: focusY,
          width: Math.max(5, focusMaxX - focusX),
          height: Math.max(5, focusMaxY - focusY),
        },
        detectedRegions: [reg],
        paddingPercentX: 5.0,
        maxScaleOverscan: maxScale,
        maxPanPercentX: maxOffsetXPct,
        maxPanPercentY: maxOffsetYPct,
      });
      issues.push({
        code: 'CLIPPED_DETECTED_TEXT',
        severity: 'error',
        regionLabel: label,
        clippedSides,
        message: `Region "${label}" touches or crosses the ${clippedSides.join(', ')} edge(s) inside cropped viewport.`,
        suggestedFocusRegion: snapped,
      });
    } else if (baseRect.isCropped) {
      const padFailSides: Array<'left' | 'right'> = [];
      const atLeftSourceEdge = visMinXPct <= 0.25;
      const atRightSourceEdge = visMaxXPct >= 99.75;
      if (!atLeftSourceEdge && leftPadPct < MIN_HORIZONTAL_SAFE_PADDING_FRAC * 100 - 0.2) {
        padFailSides.push('left');
      }
      if (!atRightSourceEdge && rightPadPct < MIN_HORIZONTAL_SAFE_PADDING_FRAC * 100 - 0.2) {
        padFailSides.push('right');
      }
      if (padFailSides.length > 0) {
        const snapped = snapFocusRegionWithPadding({
          focusRegion: {
            x: focusX,
            y: focusY,
            width: Math.max(5, focusMaxX - focusX),
            height: Math.max(5, focusMaxY - focusY),
          },
          detectedRegions: [reg],
          paddingPercentX: 5.0,
          maxScaleOverscan: maxScale,
          maxPanPercentX: maxOffsetXPct,
          maxPanPercentY: maxOffsetYPct,
        });
        issues.push({
          code: 'INSUFFICIENT_HORIZONTAL_PADDING',
          severity: 'error',
          regionLabel: label,
          clippedSides: padFailSides,
          message: `Region "${label}" has less than 5% horizontal safe padding (left=${leftPadPct.toFixed(1)}%, right=${rightPadPct.toFixed(1)}%). Scale down or widen crop instead of clipping.`,
          suggestedFocusRegion: snapped,
        });
      }
    }
  }

  const subjectHeightPercentOfFrame = Number(
    ((baseRect.destH / Math.max(1, params.canvasH)) * 100).toFixed(1)
  );
  if (subjectHeightPercentOfFrame < 28) {
    issues.push({
      code: 'UI_SUBJECT_TOO_SMALL',
      severity: 'warning',
      regionLabel: 'cropped frame',
      clippedSides: [],
      message: `Subject spans ${subjectHeightPercentOfFrame}% of frame height (recommended >= 28%).`,
    });
  }

  return {
    passed: issues.every((iss) => iss.severity !== 'error'),
    issues,
    subjectHeightPercentOfFrame,
    horizontalPaddingLeftPct: minMeasuredLeftPadPct,
    horizontalPaddingRightPct: minMeasuredRightPadPct,
  };
}
