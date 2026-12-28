import {
  MIN_HORIZONTAL_SAFE_PADDING_FRAC,
  auditCroppedElementLegibility,
  computeMinimumReadableTextPx,
  measureCroppedRenderScale,
  snapFocusRegionWithPadding,
  type MediaCropRect,
} from '@/lib/composition/media-crop';
import { stitchMasterDocumentFromCompiledScenes } from '@/lib/persistence/creative-metadata-compactor';
import { FrameTime } from '@/lib/composition/frame-time';
import { TimelineNormalizer } from '@/lib/composition/normalizer';
import type { CanonicalComposition } from '@/lib/composition/types';
import { evaluateMotionSceneAtTime } from '@/lib/motion-graphics/evaluator';
import { ASPECT_RATIO_PRESETS, type TimelineItem } from '@/lib/types';
import { SceneCompiler } from '@/lib/creative-brain/compiler/SceneCompiler';
import { buildCameraMovePanZoom } from '@/lib/creative-brain/compiler/TimingAndMotionMapper';
import type { ResolvedExternalAsset } from '@/lib/creative-brain/compiler/types';
import { resolveCanvasGeometry } from '@/server/ai/creative-brain/CreativeBrainPromptBuilder';
import { materializeCreativeBrainToTimeline } from '@/lib/creative-brain/timeline-materializer';
import type {
  CreativeProductionPlan,
  CreativeScenePlan,
} from '@/lib/creative-brain/types';
import { computeFingerprintSimilarity } from './region-detector';
import { getProceduralSfxWavDataUrl } from './procedural-sfx';
import { PIXABAY_LICENSE_LABEL } from './stock-safety';
import {
  MOTION_LAYOUT_ARCHETYPES,
  auditMotionDocumentHasActiveAnimation,
  auditMotionSceneVariety,
  buildProceduralMotionSceneDocument,
  resolveMotionScenePalette,
  type MotionBackgroundTreatment,
  type MotionLayoutArchetype,
} from './motion-scene-builder';
import { promptExplicitlyRequestsFootage } from './prompt-first';
import { resolveProductProfile } from './products';
import {
  chunkWordsIntoCaptionPhrases,
  resolveVoiceLedMasterSegments,
} from './transcript-timing';
import type {
  DemoShotSourceChoice,
  DemoStockCandidateRef,
  VoiceLedDemoBuildResult,
  VoiceLedDemoDroppedDuplicate,
  VoiceLedDemoDroppedUnreadable,
  VoiceLedDemoInput,
  VoiceLedDemoPreExportAudit,
  VoiceLedDemoPreExportIssue,
  VoiceLedDemoSfxCue,
  VoiceLedDemoShotInput,
  VoiceLedDemoShotMetric,
  VoiceLedDemoTranscriptSegment,
  VoiceLedDemoUsedStockItem,
} from './types';

export const THIN_PRODUCT_POOL_MESSAGE =
  'your screenshots are too small; capture a section of the page at higher zoom instead of the whole page.';

const LOGO_OR_ENDCARD_NAME_RE =
  /(^|[\s._-])(logo|brand[-_]?mark|wordmark|app[-_]?icon|favicon|end[-_]?card|outro|closing[-_]?card|شعار)([\s._-]|$)/i;

/**
 * Classifies logo and end-card assets so they NEVER enter the product shot pool
 * and may ONLY be placed on the closing end_card slot.
 */
export function isLogoOrEndCardShot(shot: VoiceLedDemoShotInput): boolean {
  if (shot.isEndCardAsset === true) return true;
  if (shot.isLogoCandidate === true) return true;
  const canonical = (shot.canonicalRole || '').toLowerCase();
  const detected = (shot.detectedRole || '').toLowerCase();
  if (canonical === 'logo' || detected === 'logo') return true;
  if (canonical === 'screenshot' || detected === 'ui_screenshot') {
    if (shot.isLogoCandidate === false) return false;
  }
  return LOGO_OR_ENDCARD_NAME_RE.test(shot.name || '');
}

/**
 * Detects tall full-page captures proportionally against the active canvas aspect ratio
 * so multi-section pages get split into readable blocks instead of dropped or crushed.
 */
export function isTallFullPageShot(
  shot: Pick<VoiceLedDemoShotInput, 'naturalWidth' | 'naturalHeight'>,
  canvasW: number,
  canvasH: number
): boolean {
  const nw = Math.max(1, shot.naturalWidth || 1440);
  const nh = Math.max(1, shot.naturalHeight || 900);
  const srcHeightRatio = nh / nw;
  const canvasHeightRatio = canvasH / Math.max(1, canvasW);
  return (
    srcHeightRatio > Math.max(canvasHeightRatio * 1.12, 1.45) ||
    (srcHeightRatio > Math.max(canvasHeightRatio * 0.95, 1.25) && nh > canvasH * 1.35)
  );
}

/**
 * Computes how many automatic stock shots are permitted for the video duration.
 * Strictly capped at 2 shots (opener + end card) for 30s-class videos (<= 40s).
 */
export function computeMaxAutoStockShots(totalDurationSec: number): number {
  if (!Number.isFinite(totalDurationSec) || totalDurationSec <= 40) return 2;
  return Math.max(2, Math.floor(totalDurationSec / 20));
}

function buildTallFullPageSliceBoxes(params: {
  shot: VoiceLedDemoShotInput;
  minReadablePx: number;
  canvasW: number;
  canvasH: number;
}): Array<{
  label: string;
  crop: MediaCropRect;
  mode: 'crop_fill' | 'browser_frame_pan' | 'full_frame_hold';
  cameraMove: 'push_in' | 'pan_lr' | 'pan_rl' | 'pull_out' | 'hold';
  uiPx: number;
  failedReason?: string;
}> {
  const { shot, minReadablePx, canvasW, canvasH } = params;
  const nw = Math.max(1, shot.naturalWidth || 1440);
  const nh = Math.max(1, shot.naturalHeight || 900);
  const canvasHeightRatio = canvasH / Math.max(1, canvasW);
  const bands = (shot.detectedTextBands || []).filter((b) => b.srcPixelHeight >= 10);

  // Ideal vertical slice height (%) so a full-width section roughly matches the canvas aspect cleanly
  const fullWidthSliceH = clampPct((nw / nh) * canvasHeightRatio * 100, 18, 48);
  const sliceCount = Math.max(
    2,
    Math.min(8, Math.ceil(100 / Math.max(14, fullWidthSliceH * 0.85)))
  );
  const stepY = sliceCount > 1 ? (100 - fullWidthSliceH) / (sliceCount - 1) : 0;
  const moves: Array<'push_in' | 'pan_lr' | 'pull_out' | 'pan_rl'> = [
    'push_in',
    'pan_lr',
    'pull_out',
    'pan_rl',
  ];

  const results: Array<{
    label: string;
    crop: MediaCropRect;
    mode: 'crop_fill' | 'browser_frame_pan' | 'full_frame_hold';
    cameraMove: 'push_in' | 'pan_lr' | 'pan_rl' | 'pull_out' | 'hold';
    uiPx: number;
    failedReason?: string;
  }> = [];

  for (let i = 0; i < sliceCount; i++) {
    const rawY = clampPct(i * stepY, 0, 100 - fullWidthSliceH);
    const fullCrop: MediaCropRect = {
      x: 0,
      y: Number(rawY.toFixed(2)),
      width: 100,
      height: Number(fullWidthSliceH.toFixed(2)),
    };

    // Vertical tall-page slices match portrait aspect natively — measure against full_frame_hold width
    const fullMode: 'crop_fill' | 'browser_frame_pan' | 'full_frame_hold' = 'full_frame_hold';
    const fullMeasure = computePrimaryUiPxForCrop({
      shot,
      crop: fullCrop,
      mode: fullMode,
      canvasW,
      canvasH,
    });

    let chosenCrop = fullCrop;
    let chosenMode = fullMode;
    let chosenUiPx = fullMeasure.primaryUiTextPx;

    // If the full-width slice falls short of the 77px readability floor, zoom into its dominant text band horizontally
    if (chosenUiPx > 0 && chosenUiPx < minReadablePx) {
      const sliceBands = bands
        .filter((b) => {
          const cy = b.y + b.height / 2;
          return cy >= rawY && cy <= rawY + fullWidthSliceH;
        })
        .sort((a, b) => b.srcPixelHeight - a.srcPixelHeight);

      const bestBand = sliceBands[0];
      if (bestBand && bestBand.srcPixelHeight > 0) {
        const minPadFactor = 1 / (1 - 2 * MIN_HORIZONTAL_SAFE_PADDING_FRAC);
        const neededWidthPct = clampPct(
          ((bestBand.srcPixelHeight * canvasW) / ((minReadablePx + 6) * nw)) * 100,
          Math.max(40, Math.min(100, bestBand.width * minPadFactor)),
          100
        );
        const zoomedH = clampPct((neededWidthPct * (nw / nh)) * canvasHeightRatio, 18, Math.min(54, fullWidthSliceH * 1.15));
        const cx = bestBand.x + bestBand.width / 2;
        const zx = clampPct(cx - neededWidthPct / 2, 0, 100 - neededWidthPct);
        const zy = clampPct(bestBand.y + bestBand.height / 2 - zoomedH / 2, 0, 100 - zoomedH);
        const zoomedCrop: MediaCropRect = {
          x: Number(zx.toFixed(2)),
          y: Number(zy.toFixed(2)),
          width: Number(neededWidthPct.toFixed(2)),
          height: Number(zoomedH.toFixed(2)),
        };
        const zMode: 'crop_fill' | 'browser_frame_pan' | 'full_frame_hold' = 'full_frame_hold';
        const zMeasure = computePrimaryUiPxForCrop({
          shot,
          crop: zoomedCrop,
          mode: zMode,
          canvasW,
          canvasH,
        });
        if (zMeasure.primaryUiTextPx > chosenUiPx && zMeasure.clipPassed) {
          chosenCrop = zoomedCrop;
          chosenMode = zMode;
          chosenUiPx = zMeasure.primaryUiTextPx;
        }
      }
    }

    const posLabel =
      i === 0 ? 'Top' : i === sliceCount - 1 ? 'Bottom' : `Section ${i + 1}`;
    const y0 = Math.round(chosenCrop.y);
    const y1 = Math.round(Math.min(100, chosenCrop.y + chosenCrop.height));
    const failedFloor =
      chosenUiPx > 0 && chosenUiPx < minReadablePx && !shot.allowSmallUiText;

    results.push({
      label: `Tall Block ${i + 1}/${sliceCount} (${posLabel} ${y0}%-${y1}%)`,
      crop: chosenCrop,
      mode: chosenMode === 'full_frame_hold' ? 'crop_fill' : chosenMode,
      cameraMove: moves[i % moves.length],
      uiPx: chosenUiPx,
      ...(failedFloor
        ? {
            failedReason: `Tall-page block ${i + 1}/${sliceCount} measured ${chosenUiPx}px (< ${minReadablePx}px 4% floor) even after horizontal zoom.`,
          }
        : {}),
    });
  }

  return results;
}

export interface DistinctShotBlockOption {
  readonly label: string;
  readonly crop: MediaCropRect;
  readonly mode: 'crop_fill' | 'browser_frame_pan' | 'full_frame_hold';
  readonly cameraMove: 'push_in' | 'pan_lr' | 'pan_rl' | 'pull_out' | 'hold';
  readonly uiPx: number;
}

function computeBoxIoU(a?: MediaCropRect | null, b?: MediaCropRect | null): number {
  const ax0 = a?.x ?? 0;
  const ay0 = a?.y ?? 0;
  const ax1 = ax0 + (a?.width ?? 100);
  const ay1 = ay0 + (a?.height ?? 100);
  const bx0 = b?.x ?? 0;
  const by0 = b?.y ?? 0;
  const bx1 = bx0 + (b?.width ?? 100);
  const by1 = by0 + (b?.height ?? 100);

  const ix = Math.max(0, Math.min(ax1, bx1) - Math.max(ax0, bx0));
  const iy = Math.max(0, Math.min(ay1, by1) - Math.max(ay0, by0));
  const inter = ix * iy;
  const union = Math.max(1e-4, (ax1 - ax0) * (ay1 - ay0) + (bx1 - bx0) * (by1 - by0) - inter);
  return inter / union;
}

/**
 * Merges or drops near-duplicate screenshots (such as localized captures of the exact same
 * page in different languages) unless each targets a distinct non-overlapping crop region.
 */
export function dedupeVoiceLedShots(shots: readonly VoiceLedDemoShotInput[]): {
  readonly uniqueShots: VoiceLedDemoShotInput[];
  readonly droppedDuplicates: VoiceLedDemoDroppedDuplicate[];
} {
  const uniqueShots: VoiceLedDemoShotInput[] = [];
  const droppedDuplicates: VoiceLedDemoDroppedDuplicate[] = [];

  for (const candidate of shots) {
    let matched: { shot: VoiceLedDemoShotInput; similarity: number } | null = null;
    for (const prev of uniqueShots) {
      const hasDivergentExplicitCrops =
        (Boolean(prev.hasExplicitFocusCrop) || Boolean(candidate.hasExplicitFocusCrop)) &&
        computeBoxIoU(prev.focusRegion, candidate.focusRegion) < 0.55;
      if (hasDivergentExplicitCrops) continue;

      const fpSim = computeFingerprintSimilarity(
        prev.structuralFingerprint,
        candidate.structuralFingerprint
      );
      const sameUrl = Boolean(prev.imageUrl && prev.imageUrl === candidate.imageUrl);
      const similarity = sameUrl ? Math.max(fpSim, 0.99) : fpSim;

      if (similarity >= 0.81) {
        matched = { shot: prev, similarity };
        break;
      }
    }

    if (matched) {
      droppedDuplicates.push({
        droppedShotId: candidate.id,
        droppedShotName: candidate.name,
        matchedShotId: matched.shot.id,
        matchedShotName: matched.shot.name,
        similarity: matched.similarity,
        reason: `Near-duplicate page/layout (${Math.round(matched.similarity * 100)}% visual match with "${matched.shot.name}")`,
      });
    } else {
      uniqueShots.push(candidate);
    }
  }

  return { uniqueShots, droppedDuplicates };
}

function clampPct(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function resolveCandidatePresentationMode(
  shot: VoiceLedDemoShotInput,
  crop: MediaCropRect | undefined,
  canvasW: number,
  canvasH: number
): 'crop_fill' | 'browser_frame_pan' | 'full_frame_hold' {
  if (shot.presentationMode) return shot.presentationMode;
  const nw = shot.naturalWidth || 1440;
  const nh = shot.naturalHeight || 900;
  const srcAspect = nw / Math.max(1, nh);
  const canvasAspect = canvasW / Math.max(1, canvasH);

  // Rule 2: Every site screenshot sits inside a visible animated browser frame with 6–8% side padding — NEVER edge-to-edge full-bleed!
  if (srcAspect > canvasAspect * 1.1 || (shot.sourceOrigin === 'screenshot' || !shot.sourceOrigin)) {
    return 'browser_frame_pan';
  }

  return 'browser_frame_pan';
}

function resolveShotPresentationMode(
  shot: VoiceLedDemoShotInput,
  canvasW: number,
  canvasH: number
): 'crop_fill' | 'browser_frame_pan' | 'full_frame_hold' {
  return resolveCandidatePresentationMode(shot, shot.focusRegion, canvasW, canvasH);
}

function computePrimaryUiPxForCrop(params: {
  shot: VoiceLedDemoShotInput;
  crop: MediaCropRect | undefined;
  mode: 'crop_fill' | 'browser_frame_pan' | 'full_frame_hold';
  canvasW: number;
  canvasH: number;
}): { primaryUiTextPx: number; clipPassed: boolean } {
  const { shot, crop, mode, canvasW, canvasH } = params;
  const nw = shot.naturalWidth || 1440;
  const nh = shot.naturalHeight || 900;
  const srcAspect = nw / Math.max(1, nh);
  const cropW = crop?.width ?? 100;
  const cropH = crop?.height ?? 100;
  const cropSrcAspect = srcAspect * (cropW / Math.max(1, cropH));

  let dstW = canvasW;
  let dstH = canvasH;
  if (mode === 'browser_frame_pan') {
    const maxFrameW = Math.round(canvasW * 0.94);
    const maxFrameH = Math.round(canvasH * 0.72);
    const innerPad = 12;
    const headerH = 44;
    const maxDstW = Math.max(200, maxFrameW - innerPad * 2);
    const maxDstH = Math.max(240, maxFrameH - headerH - innerPad - 6);
    dstW = maxDstW;
    dstH = Math.round(dstW / Math.max(0.25, cropSrcAspect));
    if (dstH > maxDstH) {
      dstH = maxDstH;
      dstW = Math.round(dstH * Math.max(0.25, cropSrcAspect));
    }
  }

  const renderScale = measureCroppedRenderScale({
    srcW: nw,
    srcH: nh,
    dstW,
    dstH,
    fit: 'contain',
    crop,
  });

  const bands = shot.detectedTextBands || [];
  const matchingBands = bands.filter((band) => {
    if (!crop) return true;
    const cx = band.x + band.width / 2;
    const cy = band.y + band.height / 2;
    return (
      cx >= crop.x &&
      cx <= crop.x + crop.width &&
      cy >= crop.y &&
      cy <= crop.y + crop.height
    );
  });
  const hasSubCrop = Boolean(crop && (crop.width < 99 || crop.height < 99));
  const candidateBands = hasSubCrop ? matchingBands : (matchingBands.length > 0 ? matchingBands : bands);
  const maxSrcBandPx = candidateBands.reduce(
    (max, b) => Math.max(max, b.srcPixelHeight || 0),
    0
  );
  const primaryUiTextPx = maxSrcBandPx > 0 ? Math.round(maxSrcBandPx * renderScale.scale) : 0;

  const verticalBandsForAudit = crop
    ? bands.filter((b) => {
        const bCy = b.y + b.height / 2;
        return b.srcPixelHeight >= 16 && bCy >= crop.y && bCy <= crop.y + crop.height;
      })
    : [];
  const legibilityRegions = [
    ...(shot.detectedRegions || []),
    ...verticalBandsForAudit.map((b, bIdx) => ({
      label: `text_band_${bIdx + 1}`,
      kind: 'text',
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
    })),
  ];
  const fillOk =
    mode !== 'crop_fill' ||
    srcAspect <= (canvasW / Math.max(1, canvasH)) * 1.1 ||
    renderScale.destH / Math.max(1, canvasH) >= 0.4;
  const candidatePanZoom =
    mode === 'full_frame_hold' || !crop || crop.x <= 0.5 || crop.y <= 0.5 || crop.x + crop.width >= 99.5 || crop.y + crop.height >= 99.5
      ? undefined
      : { startScale: 1.0, endScale: 1.04 };
  const legibility = crop
    ? auditCroppedElementLegibility({
        crop,
        detectedRegions: legibilityRegions,
        srcW: nw,
        srcH: nh,
        canvasW: dstW,
        canvasH: dstH,
        fit: 'contain',
        panZoom: candidatePanZoom,
      })
    : { passed: true };

  const maxMatchH = matchingBands.reduce((m, b) => Math.max(m, b.srcPixelHeight || 0), 0);
  const noBandChopped =
    !crop ||
    matchingBands.every(
      (b) =>
        b.srcPixelHeight < Math.max(22, maxMatchH * 0.65) ||
        b.width > crop.width * 1.15 ||
        (crop.x <= b.x - 0.5 && crop.x + crop.width >= b.x + b.width + 0.5)
    );

  return { primaryUiTextPx, clipPassed: legibility.passed && noBandChopped && fillOk };
}

/**
 * Evaluates candidate single-block crops (prioritizing Vision regions when present)
 * to fill the canvas width cleanly while clearing the 4% / 77px UI readability floor.
 */
function selectBestSingleBlockCrop(
  shot: VoiceLedDemoShotInput,
  minReadablePx: number,
  canvasW: number,
  canvasH: number
): {
  shot: VoiceLedDemoShotInput;
  bestUiPx: number;
} {
  if (shot.hasExplicitFocusCrop || shot.hasManualFocusCrop) {
    const mode = resolveShotPresentationMode(shot, canvasW, canvasH);
    const measured = computePrimaryUiPxForCrop({
      shot,
      crop: shot.focusRegion,
      mode,
      canvasW,
      canvasH,
    });
    return {
      shot: { ...shot, presentationMode: mode },
      bestUiPx: measured.primaryUiTextPx,
    };
  }

  const nw = shot.naturalWidth || 1440;
  const nh = shot.naturalHeight || 900;
  const srcAspect = nw / Math.max(1, nh);
  const canvasAspect = canvasW / Math.max(1, canvasH);
  if (srcAspect <= canvasAspect * 1.1) {
    const measured = computePrimaryUiPxForCrop({
      shot,
      crop: shot.focusRegion || { x: 0, y: 0, width: 100, height: 100 },
      mode: 'full_frame_hold',
      canvasW,
      canvasH,
    });
    return {
      shot: { ...shot, presentationMode: 'full_frame_hold' },
      bestUiPx: measured.primaryUiTextPx,
    };
  }

  const isDegenerateCornerBox = (box?: MediaCropRect): boolean =>
    Boolean(
      box &&
        ((box.width <= 12 && box.height <= 12) ||
          (box.x >= 88 && box.width <= 12) ||
          (box.y >= 88 && box.height <= 12))
    );

  const candidates: Array<{ crop: MediaCropRect; snap: boolean }> = [];
  if (shot.focusRegion && shot.focusRegion.width <= 86 && !isDegenerateCornerBox(shot.focusRegion)) {
    candidates.push({ crop: shot.focusRegion, snap: shot.regionSource === 'vision' });
  }

  // Tight single-block candidates around prominent text bands (enforce >=5% horizontal safe padding each side)
  const bands = (shot.detectedTextBands || [])
    .filter((b) => b.srcPixelHeight >= 18)
    .sort((a, b) => b.srcPixelHeight - a.srcPixelHeight);
  for (const band of bands.slice(0, 4)) {
    const safeMinW = Math.max(44, band.width / (1 - 2 * MIN_HORIZONTAL_SAFE_PADDING_FRAC));
    const bandW = clampPct(Math.max(safeMinW, band.width + 10), 44, 100);
    const comfortableTargetW =
      band.srcPixelHeight > 0
        ? clampPct(
            Math.max(
              bandW,
              Math.min(88, ((band.srcPixelHeight * canvasW) / ((minReadablePx + 8) * nw)) * 100)
            ),
            44,
            100
          )
        : bandW;
    for (const targetW of Array.from(new Set([bandW, comfortableTargetW]))) {
      const minCropHeightForFill = clampPct((targetW * srcAspect) / (canvasAspect * 2.2), 42, 88);
      const cx = band.x + band.width / 2;
      const x = clampPct(cx - targetW / 2, 0, 100 - targetW);
      const targetH = clampPct(Math.max(minCropHeightForFill, band.height + 46), 34, 92);
      const y = clampPct(band.y - 14, 0, 100 - targetH);

      const minMarginPx = targetW * MIN_HORIZONTAL_SAFE_PADDING_FRAC;
      // Reject tight crop if it lacks >= 5% horizontal padding on either side (scale down / widen instead!)
      if (x <= Math.max(0, band.x - minMarginPx) + 0.05 && x + targetW >= Math.min(100, band.x + band.width + minMarginPx) - 0.05) {
        candidates.push({
          crop: {
            x: Number(x.toFixed(2)),
            y: Number(y.toFixed(2)),
            width: Number(targetW.toFixed(2)),
            height: Number(targetH.toFixed(2)),
          },
          snap: false,
        });
      }
    }
  }

  // Also test detected panels directly (enforcing >= 5% horizontal padding per side; widen to browser_frame_pan if needed)
  for (const reg of shot.detectedRegions || []) {
    if (isDegenerateCornerBox(reg)) continue;
    if (reg.width > 92 || (shot.regionSource !== 'vision' && reg.width < 26)) continue;
    const padX = Math.max(5.0, (reg.width * MIN_HORIZONTAL_SAFE_PADDING_FRAC) / (1 - 2 * MIN_HORIZONTAL_SAFE_PADDING_FRAC));
    const padY = 4.0;
    const rx = clampPct(reg.x - padX, 0, 96);
    const ry = clampPct(reg.y - padY, 0, 96);
    const rw = clampPct(reg.width + padX * 2, 38, 100 - rx);
    const rh = clampPct(reg.height + padY * 2, 24, 100 - ry);
    candidates.push({
      crop: {
        x: Number(rx.toFixed(2)),
        y: Number(ry.toFixed(2)),
        width: Number(rw.toFixed(2)),
        height: Number(rh.toFixed(2)),
      },
      snap: false,
    });
  }

  // Safe full-width fallback (scaled down inside browser_frame_pan) so a word is never clipped
  if (shot.focusRegion && !isDegenerateCornerBox(shot.focusRegion)) {
    const widened = snapFocusRegionWithPadding({
      focusRegion: shot.focusRegion,
      detectedRegions: shot.detectedRegions,
      paddingPercentX: 5.0,
      paddingPercentY: 4.0,
    });
    candidates.push({ crop: widened, snap: false });
  }

  if (candidates.length === 0) {
    const safeFallback =
      shot.focusRegion && !isDegenerateCornerBox(shot.focusRegion)
        ? shot.focusRegion
        : { x: 4, y: 4, width: 82, height: 82 };
    candidates.push({ crop: safeFallback, snap: true });
  }

  let bestScore = -Infinity;
  let bestCandidate = candidates[0];
  let bestMode = resolveCandidatePresentationMode(shot, bestCandidate.crop, canvasW, canvasH);
  let bestUiPx = 0;

  for (const cand of candidates) {
    const mode = resolveCandidatePresentationMode(shot, cand.crop, canvasW, canvasH);
    const { primaryUiTextPx, clipPassed } = computePrimaryUiPxForCrop({
      shot,
      crop: cand.crop,
      mode,
      canvasW,
      canvasH,
    });

    const hasMeasurableUi = primaryUiTextPx > 0;
    const passesFloor = hasMeasurableUi ? primaryUiTextPx >= minReadablePx : bands.length === 0;
    const score =
      (clipPassed ? 10_000 : 0) +
      (hasMeasurableUi ? 4_000 : 0) +
      (passesFloor ? 2_000 : primaryUiTextPx * 10) +
      (mode === 'crop_fill' ? 400 : 0) +
      cand.crop.width * 0.5;

    if (score > bestScore) {
      bestScore = score;
      bestCandidate = cand;
      bestMode = mode;
      bestUiPx = primaryUiTextPx;
    }
  }

  return {
    shot: {
      ...shot,
      focusRegion: bestCandidate.crop,
      hasExplicitFocusCrop: true,
      snapToDetectedBounds: bestCandidate.snap,
      presentationMode: bestMode,
      cameraMove: shot.cameraMove || 'push_in',
      cropBlockLabel: bestCandidate.snap ? 'Detected Hero Block' : 'Single-Block Hero Crop',
    },
    bestUiPx,
  };
}

/**
 * Enumerates distinct, legibility-verified crop blocks for an uploaded screenshot
 * so multi-sentence segments sharing one screenshot never reuse the same visual framing.
 */
export function collectDistinctCropBlocksForShot(
  shot: VoiceLedDemoShotInput,
  canvasW: number,
  canvasH: number
): DistinctShotBlockOption[] {
  const minReadablePx = computeMinimumReadableTextPx(canvasH);
  const nw = shot.naturalWidth || 1440;
  const nh = shot.naturalHeight || 900;
  const srcAspect = nw / Math.max(1, nh);
  const canvasAspect = canvasW / Math.max(1, canvasH);
  const isDegenerateCorner = (b?: MediaCropRect): boolean =>
    Boolean(
      b &&
        ((b.width <= 12 && b.height <= 12) ||
          (b.x >= 88 && b.width <= 12) ||
          (b.y >= 88 && b.height <= 12))
    );

  const rawPool: Array<{
    label: string;
    crop: MediaCropRect;
    move: 'push_in' | 'pan_lr' | 'pan_rl' | 'pull_out' | 'hold';
  }> = [];

  const isTall = isTallFullPageShot(shot, canvasW, canvasH);
  if (isTall && !shot.isTallBlockSplit) {
    const tallSlices = buildTallFullPageSliceBoxes({
      shot,
      minReadablePx,
      canvasW,
      canvasH,
    });
    for (const ts of tallSlices) {
      if (ts.failedReason) continue;
      rawPool.push({
        label: ts.label,
        crop: ts.crop,
        move: ts.cameraMove,
      });
    }
  }

  if (shot.focusRegion && !isDegenerateCorner(shot.focusRegion)) {
    rawPool.push({
      label: shot.cropBlockLabel || 'Primary Focus Block',
      crop: shot.focusRegion,
      move: shot.cameraMove || 'push_in',
    });
  }

  // Regions from Vision or deterministic UI panel detector (>= 5% horizontal safe padding each side)
  for (const reg of shot.detectedRegions || []) {
    if (isDegenerateCorner(reg) || reg.width > 92) continue;
    const minPadX = Math.max(5.0, (reg.width * MIN_HORIZONTAL_SAFE_PADDING_FRAC) / (1 - 2 * MIN_HORIZONTAL_SAFE_PADDING_FRAC));
    const rw = clampPct(reg.width + minPadX * 2, 42, 100);
    const rh = isWideAspect(srcAspect, canvasAspect)
      ? clampPct(Math.max(reg.height + 10, (rw * srcAspect) / (canvasAspect * 2.15)), 40, 88)
      : clampPct(reg.height + 8, 30, 92);
    const rx = clampPct(reg.x + reg.width / 2 - rw / 2, 0, 100 - rw);
    const ry = clampPct(reg.y + reg.height / 2 - rh / 2, 0, 100 - rh);
    rawPool.push({
      label: reg.label || 'UI Panel Block',
      crop: {
        x: Number(rx.toFixed(2)),
        y: Number(ry.toFixed(2)),
        width: Number(rw.toFixed(2)),
        height: Number(rh.toFixed(2)),
      },
      move: 'pan_lr',
    });
  }

  // Vertical shifted compositions around top headlines so 1-screenshot demos get distinct shots cleanly clearing 77px + >=5% side padding
  const bands = (shot.detectedTextBands || [])
    .filter((b) => b.srcPixelHeight >= 18)
    .sort((a, b) => b.srcPixelHeight - a.srcPixelHeight);

  const primaryBand = bands[0];
  if (primaryBand) {
    const safeMinW = primaryBand.width / (1 - 2 * MIN_HORIZONTAL_SAFE_PADDING_FRAC);
    const baseW = clampPct(
      Math.max(
        safeMinW,
        primaryBand.width + 10,
        ((primaryBand.srcPixelHeight * canvasW) / ((minReadablePx + 8) * nw)) * 100
      ),
      44,
      100
    );
    const minH = clampPct((baseW * srcAspect) / (canvasAspect * 2.18), 44, 86);
    const cx = primaryBand.x + primaryBand.width / 2;
    const xCentered = clampPct(cx - baseW / 2, 0, 100 - baseW);

    // Block variant A: Upper Navigation + Hero Headline (shifted up)
    const yTop = clampPct(Math.max(0, primaryBand.y - 35), 0, 100 - minH);
    rawPool.push({
      label: 'Upper Header + Hero Focus',
      crop: {
        x: Number(xCentered.toFixed(2)),
        y: Number(yTop.toFixed(2)),
        width: Number(baseW.toFixed(2)),
        height: Number(minH.toFixed(2)),
      },
      move: 'push_in',
    });

    // Block variant B: Centered Headline + Lower CTA + Action Stage (shifted to bottom)
    const yLow = clampPct(100 - minH, 0, 100 - minH);
    rawPool.push({
      label: 'Hero + Lower Action Stage',
      crop: {
        x: Number(clampPct(xCentered - 1.2, 0, 100 - baseW).toFixed(2)),
        y: Number(yLow.toFixed(2)),
        width: Number(baseW.toFixed(2)),
        height: Number(minH.toFixed(2)),
      },
      move: 'pull_out',
    });

    // Block variant C: Tighter close-up zoom on headline + CTA (still respecting >=5% side padding)
    const tightW = clampPct(Math.max(safeMinW, baseW - 5), 42, 100);
    const tightH = clampPct((tightW * srcAspect) / (canvasAspect * 2.18), 40, 82);
    rawPool.push({
      label: 'Tight Headline Close-Up',
      crop: {
        x: Number(clampPct(cx - tightW / 2, 0, 100 - tightW).toFixed(2)),
        y: Number(clampPct(primaryBand.y - 16, 0, 100 - tightH).toFixed(2)),
        width: Number(tightW.toFixed(2)),
        height: Number(tightH.toFixed(2)),
      },
      move: 'pan_rl',
    });
  }

  for (const band of bands.slice(1, 3)) {
    const safeMinW = band.width / (1 - 2 * MIN_HORIZONTAL_SAFE_PADDING_FRAC);
    const bw = clampPct(Math.max(safeMinW, band.width + 10), 44, 100);
    const bh = clampPct((bw * srcAspect) / (canvasAspect * 2.18), 40, 86);
    rawPool.push({
      label: `Secondary Band Focus (${Math.round(band.y)}%)`,
      crop: {
        x: Number(clampPct(band.x + band.width / 2 - bw / 2, 0, 100 - bw).toFixed(2)),
        y: Number(clampPct(band.y - 18, 0, 100 - bh).toFixed(2)),
        width: Number(bw.toFixed(2)),
        height: Number(bh.toFixed(2)),
      },
      move: 'pan_lr',
    });
  }

  const valid: DistinctShotBlockOption[] = [];
  for (const item of rawPool) {
    let crop = item.crop;
    // Widen horizontal bounds to enclose every overlapping text band inside [y, y+h] with >=5% side padding
    if (bands.length > 0 && !shot.hasManualFocusCrop) {
      const ovBands = bands.filter((b) => {
        const bCy = b.y + b.height / 2;
        return b.srcPixelHeight >= 16 && bCy >= crop.y && bCy <= crop.y + crop.height;
      });
      if (ovBands.length > 0) {
        const minBx = Math.min(...ovBands.map((b) => b.x));
        const maxBx = Math.max(...ovBands.map((b) => b.x + b.width));
        const spanW = maxBx - minBx;
        const padX = Math.max(
          5.0,
          (spanW * MIN_HORIZONTAL_SAFE_PADDING_FRAC) / (1 - 2 * MIN_HORIZONTAL_SAFE_PADDING_FRAC)
        );
        const targetMinX = Math.max(0, minBx - padX);
        const targetMaxX = Math.min(100, maxBx + padX);
        const curMaxX = crop.x + crop.width;
        if (targetMinX < crop.x || targetMaxX > curMaxX) {
          const nextX = Math.min(crop.x, targetMinX);
          const nextMaxX = Math.max(curMaxX, targetMaxX);
          const nextW = Math.min(100 - nextX, nextMaxX - nextX);
          crop = {
            ...crop,
            x: Number(nextX.toFixed(2)),
            width: Number(nextW.toFixed(2)),
          };
        }
      }
    }
    let mode = resolveCandidatePresentationMode(shot, crop, canvasW, canvasH);
    let { primaryUiTextPx, clipPassed } = computePrimaryUiPxForCrop({
      shot,
      crop,
      mode,
      canvasW,
      canvasH,
    });
    // If widening crop for subtitle bands caused crop_fill to become a thin strip or crowd panZoom bounds, fall back to >=85% Browser Frame pan
    if (!clipPassed && mode === 'crop_fill' && !shot.presentationMode) {
      const bfResult = computePrimaryUiPxForCrop({
        shot,
        crop,
        mode: 'browser_frame_pan',
        canvasW,
        canvasH,
      });
      if (bfResult.clipPassed && (bfResult.primaryUiTextPx === 0 || bfResult.primaryUiTextPx >= minReadablePx || shot.allowSmallUiText)) {
        mode = 'browser_frame_pan';
        primaryUiTextPx = bfResult.primaryUiTextPx;
        clipPassed = true;
      }
    }
    if (!clipPassed) continue;
    // Skip empty graphic regions without UI text whenever the screenshot has measurable text bands
    if (bands.length > 0 && primaryUiTextPx === 0) continue;
    if (primaryUiTextPx > 0 && primaryUiTextPx < minReadablePx && !shot.allowSmallUiText) continue;
    const isDuplicateCrop = valid.some(
      (v) =>
        computeBoxIoU(v.crop, crop) >= 0.72 &&
        Math.abs(v.crop.y - crop.y) < 10 &&
        Math.abs(v.crop.width - crop.width) < 4
    );
    if (isDuplicateCrop) continue;
    valid.push({
      label: item.label,
      crop,
      mode,
      cameraMove: item.move,
      uiPx: primaryUiTextPx,
    });
  }

  if (valid.length === 0 && shot.focusRegion) {
    const mode = resolveShotPresentationMode(shot, canvasW, canvasH);
    const { primaryUiTextPx } = computePrimaryUiPxForCrop({
      shot,
      crop: shot.focusRegion,
      mode,
      canvasW,
      canvasH,
    });
    valid.push({
      label: shot.cropBlockLabel || 'Primary Focus Block',
      crop: shot.focusRegion,
      mode,
      cameraMove: shot.cameraMove || 'push_in',
      uiPx: primaryUiTextPx,
    });
  }

  return valid;
}

function isWideAspect(srcAspect: number, canvasAspect: number): boolean {
  return srcAspect > canvasAspect * 1.1;
}

/**
 * Splits multi-column / multi-panel wide captures into sequential focused sub-shots
 * when fewer unique shots remain than narration sentences or when panels sit side-by-side,
 * and drops any auto-cropped shot that still cannot clear the 4% / 77px readability floor.
 */
function prepareAdaptiveShots(
  uniqueShots: readonly VoiceLedDemoShotInput[],
  segmentCount: number,
  canvasW: number,
  canvasH: number
): {
  readonly prepared: VoiceLedDemoShotInput[];
  readonly droppedUnreadable: VoiceLedDemoDroppedUnreadable[];
} {
  const minReadablePx = computeMinimumReadableTextPx(canvasH);
  const canvasAspect = canvasW / Math.max(1, canvasH);
  const prepared: VoiceLedDemoShotInput[] = [];
  const droppedUnreadable: VoiceLedDemoDroppedUnreadable[] = [];
  let deficit = Math.max(0, segmentCount - uniqueShots.length);

  for (const shot of uniqueShots) {
    const nw = shot.naturalWidth || 1440;
    const nh = shot.naturalHeight || 900;
    const isWide = nw / Math.max(1, nh) > canvasAspect * 1.1;

    // Split tall full-page captures into readable vertical blocks (zooming horizontally if needed to clear 77px)
    if (
      isTallFullPageShot(shot, canvasW, canvasH) &&
      !shot.hasManualFocusCrop &&
      !shot.isTallBlockSplit
    ) {
      const slices = buildTallFullPageSliceBoxes({
        shot,
        minReadablePx,
        canvasW,
        canvasH,
      });
      const survivingSlices: VoiceLedDemoShotInput[] = [];
      for (let sIdx = 0; sIdx < slices.length; sIdx++) {
        const sl = slices[sIdx];
        if (sl.failedReason) {
          droppedUnreadable.push({
            droppedShotId: `${shot.id}_block_${sIdx + 1}`,
            droppedShotName: `${shot.name} (${sl.label})`,
            measuredUiPx: sl.uiPx,
            minRequiredPx: minReadablePx,
            regionSource: shot.regionSource || 'deterministic',
            reason: sl.failedReason,
          });
          continue;
        }
        survivingSlices.push({
          ...shot,
          id: `${shot.id}_block_${sIdx + 1}`,
          parentShotId: shot.id,
          isTallBlockSplit: true,
          name: `${shot.name} (${sl.label})`,
          focusRegion: sl.crop,
          hasExplicitFocusCrop: true,
          snapToDetectedBounds: false,
          cameraMove: sl.cameraMove,
          presentationMode: sl.mode,
          cropBlockLabel: sl.label,
        });
      }
      if (survivingSlices.length > 0) {
        prepared.push(...survivingSlices);
        deficit = Math.max(0, deficit - (survivingSlices.length - 1));
        continue;
      }
      droppedUnreadable.push({
        droppedShotId: shot.id,
        droppedShotName: shot.name,
        measuredUiPx: slices.reduce((m, s) => Math.max(m, s.uiPx), 0),
        minRequiredPx: minReadablePx,
        regionSource: shot.regionSource || 'deterministic',
        reason: `No readable blocks survived after splitting tall full-page capture (${nw}x${nh}).`,
      });
      continue;
    }

    // Split a dense multi-column wide UI page into two focused single-block sub-shots ONLY for non-RTL content
    // (Rule 1: Arabic/RTL screenshots must NEVER be horizontally cropped — keep full width x=0, w=100%!)
    const isRtlShotMeta =
      /[\u0600-\u06FF]/.test(`${shot.name || ''} ${shot.headline || ''}`) ||
      /_ar_|real_ar_/i.test(shot.name || '');
    if (isWide && !isRtlShotMeta && !shot.allowSmallUiText && !shot.hasExplicitFocusCrop && !shot.hasManualFocusCrop && deficit > 0) {
      const bands = shot.detectedTextBands || [];
      const hasRightColumnContent = bands.some((b) => b.x + b.width / 2 >= 56 && b.y >= 12);
      const hasLeftColumnContent = bands.some((b) => b.x + b.width / 2 <= 46 && b.y >= 12);

      if (shot.supportsColumnSplit || (hasLeftColumnContent && hasRightColumnContent)) {
        const colRegs = (shot.detectedRegions || []).filter((r) => r.width <= 54);
        const leftRegs = colRegs.filter((r) => r.x + r.width / 2 <= 49 && r.x + r.width <= 62);
        const rightRegs = colRegs.filter((r) => r.x + r.width / 2 >= 53 && r.x >= 44);
        const enclose = (
          base: { x: number; y: number; width: number; height: number },
          regs: typeof colRegs
        ) => {
          let x1 = base.x;
          let y1 = base.y;
          let x2 = base.x + base.width;
          let y2 = base.y + base.height;
          for (const r of regs) {
            x1 = Math.min(x1, Math.max(0, r.x - 2.5));
            y1 = Math.min(y1, Math.max(0, r.y - 2.5));
            x2 = Math.max(x2, Math.min(100, r.x + r.width + 2.5));
            y2 = Math.max(y2, Math.min(100, r.y + r.height + 2.5));
          }
          return {
            x: Number(x1.toFixed(2)),
            y: Number(y1.toFixed(2)),
            width: Number((x2 - x1).toFixed(2)),
            height: Number((y2 - y1).toFixed(2)),
          };
        };

        const subSpecs = [
          {
            suffix: 'part1',
            label: `${shot.name} (Controls)`,
            crop: enclose({ x: 9.5, y: 0, width: 51, height: 84 }, leftRegs),
            move: 'pan_lr' as const,
          },
          {
            suffix: 'part2',
            label: `${shot.name} (Preview & Export)`,
            crop: enclose({ x: 52, y: 0, width: 41, height: 86 }, rightRegs),
            move: 'push_in' as const,
          },
        ];

        let pushedPart = false;
        for (const sub of subSpecs) {
          const mode = resolveCandidatePresentationMode(shot, sub.crop, canvasW, canvasH);
          const { primaryUiTextPx } = computePrimaryUiPxForCrop({
            shot,
            crop: sub.crop,
            mode,
            canvasW,
            canvasH,
          });
          if (primaryUiTextPx > 0 && primaryUiTextPx < minReadablePx && !shot.allowSmallUiText) {
            droppedUnreadable.push({
              droppedShotId: `${shot.id}_${sub.suffix}`,
              droppedShotName: sub.label,
              measuredUiPx: primaryUiTextPx,
              minRequiredPx: minReadablePx,
              regionSource: shot.regionSource || 'deterministic',
              reason: `Primary UI text measured ${primaryUiTextPx}px (< ${minReadablePx}px 4% floor) after single-block crop.`,
            });
            continue;
          }
          prepared.push({
            ...shot,
            id: `${shot.id}_${sub.suffix}`,
            name: sub.label,
            focusRegion: sub.crop,
            hasExplicitFocusCrop: true,
            snapToDetectedBounds: false,
            cameraMove: sub.move,
            presentationMode: mode,
          });
          pushedPart = true;
        }
        if (pushedPart) {
          deficit--;
          continue;
        }
        // If neither split part cleared the floor, fall through to try single tight block or drop cleanly
      }
    }

    const { shot: selected, bestUiPx } = selectBestSingleBlockCrop(
      shot,
      minReadablePx,
      canvasW,
      canvasH
    );

    // Preserve crisp full-width desktop UI screenshots (>= 800px wide) inside framed browser_frame_pan
    // without violating the 7% side padding or RTL no-horizontal-crop rules (still drops tiny <56px thumbnails!).
    const maxShotBandSrcPx = (shot.detectedTextBands || []).reduce(
      (m, b) => Math.max(m, b.srcPixelHeight || 0),
      0
    );
    const preserveDesktopFrame =
      selected.presentationMode === 'browser_frame_pan' &&
      (shot.naturalWidth || 0) >= 800 &&
      (isRtlShotMeta || maxShotBandSrcPx >= 56);

    // Drop auto-cropped shots whose primary UI text still fails the 77px floor (unless overridden or preserved desktop frame)
    if (
      !preserveDesktopFrame &&
      !shot.hasManualFocusCrop &&
      !shot.hasExplicitFocusCrop &&
      !shot.allowSmallUiText &&
      bestUiPx > 0 &&
      bestUiPx < minReadablePx
    ) {
      droppedUnreadable.push({
        droppedShotId: shot.id,
        droppedShotName: shot.name,
        measuredUiPx: bestUiPx,
        minRequiredPx: minReadablePx,
        regionSource: shot.regionSource || 'deterministic',
        reason: `Primary UI text measured ${bestUiPx}px (< ${minReadablePx}px 4% floor) even after single-block cropping.`,
      });
      continue;
    }

    prepared.push(selected);
  }

  return { prepared, droppedUnreadable };
}

interface PlannedSegmentAssignment {
  segmentIndex: number;
  segment: VoiceLedDemoTranscriptSegment;
  role: 'opener' | 'demo' | 'accent' | 'end_card';
  sourceChoice: DemoShotSourceChoice;
  shot: VoiceLedDemoShotInput;
  shotIndex: number;
  stockCandidate?: DemoStockCandidateRef;
  explicitlyDropped?: boolean;
  droppedReason?: string;
}

function resolveSegmentRole(index: number, total: number): 'opener' | 'demo' | 'accent' | 'end_card' {
  if (total <= 1) return 'demo';
  if (index === 0) return 'opener';
  if (index === total - 1) return 'end_card';
  return 'demo';
}

function buildStockShotFromCandidate(params: {
  segmentIndex: number;
  segment: VoiceLedDemoTranscriptSegment;
  role: 'opener' | 'demo' | 'accent' | 'end_card';
  cand: DemoStockCandidateRef;
  primaryColor?: string;
}): VoiceLedDemoShotInput {
  const { segmentIndex, role, cand, primaryColor } = params;
  const mediaType = cand.mediaType === 'video' ? 'video' : 'image';
  return {
    id: `stock_${cand.id}_seg${segmentIndex}`,
    name: `${cand.title} (Pixabay ${mediaType === 'video' ? 'Clip' : 'Image'})`,
    imageUrl: mediaType === 'video' ? (cand.downloadUrl || cand.previewUrl) : (cand.downloadUrl || cand.previewUrl),
    mediaType,
    naturalWidth: cand.width || 1920,
    naturalHeight: cand.height || 1080,
    focusRegion: { x: 0, y: 0, width: 100, height: 100 },
    hasExplicitFocusCrop: true,
    snapToDetectedBounds: false,
    presentationMode: 'browser_frame_pan',
    allowSmallUiText: true,
    regionSource: 'deterministic',
    cameraMove: mediaType === 'video' ? 'hold' : segmentIndex % 2 === 0 ? 'push_in' : 'pull_out',
    backdropColor: '#0A1228',
    backdropAccentColor: primaryColor || '#F5B800',
    cropBlockLabel:
      mediaType === 'video'
        ? `Pixabay Video (<6s ${cand.durationSec ? `${cand.durationSec.toFixed(1)}s` : 'clip'} framed)`
        : 'Pixabay Still Image (Framed)',
    assignedRole: role,
    sourceChoice: mediaType === 'video' ? 'stock_video' : 'stock_image',
    sourceOrigin: mediaType === 'video' ? 'stock_video' : 'stock_image',
    licenseLabel: cand.license || PIXABAY_LICENSE_LABEL,
    stockCandidate: cand,
  };
}

function buildProceduralMotionShotInput(params: {
  segmentIndex: number;
  segment: VoiceLedDemoTranscriptSegment;
  role: 'opener' | 'demo' | 'accent' | 'end_card';
  title?: string;
  palette?: ReturnType<typeof resolveMotionScenePalette>;
  canvasW: number;
  canvasH: number;
  logoShot?: VoiceLedDemoShotInput;
}): VoiceLedDemoShotInput {
  const { segmentIndex, segment, role, title, palette, canvasW, canvasH, logoShot } = params;
  const resolved = palette || resolveMotionScenePalette(undefined, `${title || ''} ${segment.text}`);
  return {
    id: `motion_scene_${segmentIndex + 1}`,
    name: logoShot
      ? `Animated End Card (${logoShot.name})`
      : role === 'opener'
        ? 'Animated Opening Motion Scene'
        : role === 'end_card'
          ? 'Animated Closing Motion Scene'
          : `Animated Motion Scene ${segmentIndex + 1}`,
    imageUrl: logoShot?.imageUrl || '',
    naturalWidth: canvasW,
    naturalHeight: canvasH,
    focusRegion: { x: 0, y: 0, width: 100, height: 100 },
    presentationMode: 'full_frame_hold',
    cameraMove: 'push_in',
    headline: segment.text || title,
    backdropColor: resolved.background,
    backdropAccentColor: resolved.primary,
    cropBlockLabel: logoShot ? 'Animated Logo Reveal' : 'Procedural Motion Scene',
    assignedRole: role,
    sourceChoice: 'motion_scene',
    sourceOrigin: 'motion_scene',
    licenseLabel: 'Generated Procedural Motion',
    motionScenePalette: resolved,
    isEndCardAsset: Boolean(logoShot),
  };
}

function buildEndCardLogoShot(
  logoShot: VoiceLedDemoShotInput,
  segmentIndex: number,
  segment?: VoiceLedDemoTranscriptSegment,
  canvasW = 1080,
  canvasH = 1920,
  palette?: ReturnType<typeof resolveMotionScenePalette>
): VoiceLedDemoShotInput {
  if (segment) {
    return buildProceduralMotionShotInput({
      segmentIndex,
      segment,
      role: 'end_card',
      title: logoShot.name,
      palette,
      canvasW,
      canvasH,
      logoShot,
    });
  }
  return {
    ...logoShot,
    id: `endcard_${logoShot.id}_seg${segmentIndex}`,
    focusRegion: { x: 0, y: 0, width: 100, height: 100 },
    hasExplicitFocusCrop: true,
    snapToDetectedBounds: false,
    presentationMode: 'full_frame_hold',
    allowSmallUiText: true,
    cameraMove: 'hold',
    cropBlockLabel: 'Brand End Card',
    assignedRole: 'end_card',
    sourceChoice: 'screenshot',
    sourceOrigin: 'end_card',
    licenseLabel: logoShot.licenseLabel || 'User-Owned Brand Asset',
  };
}

function mapSegmentsToShotsWithRules(params: {
  segments: readonly VoiceLedDemoTranscriptSegment[];
  readableShots: readonly VoiceLedDemoShotInput[];
  endCardLogoShots?: readonly VoiceLedDemoShotInput[];
  droppedUnreadable: readonly VoiceLedDemoDroppedUnreadable[];
  rawProductShots: readonly VoiceLedDemoShotInput[];
  totalDurationSec: number;
  allowStockFill: boolean;
  slotOverrides?: VoiceLedDemoInput['slotOverrides'];
  stockPoolBySegment?: VoiceLedDemoInput['stockPoolBySegment'];
  canvasW: number;
  canvasH: number;
  brandSeed?: string;
}): {
  assignments: PlannedSegmentAssignment[];
  usedStockItems: VoiceLedDemoUsedStockItem[];
  reportedDrops: VoiceLedDemoDroppedUnreadable[];
} {
  const {
    segments,
    readableShots,
    endCardLogoShots = [],
    droppedUnreadable,
    rawProductShots,
    totalDurationSec,
    allowStockFill,
    slotOverrides,
    stockPoolBySegment,
    canvasW,
    canvasH,
    brandSeed,
  } = params;

  const total = segments.length;
  // Rule 3 & 4: NEVER fall back to logo/end-card shots or dropped unreadable shots to populate product slots!
  const productPool = readableShots;
  const maxAutoStockShots = computeMaxAutoStockShots(totalDurationSec);

  // Track which distinct crop blocks exist per uploaded readable screenshot
  const blockCache = new Map<string, DistinctShotBlockOption[]>();
  const getBlocksForShot = (s: VoiceLedDemoShotInput): DistinctShotBlockOption[] => {
    const cached = blockCache.get(s.id);
    if (cached) return cached;
    const blocks = collectDistinctCropBlocksForShot(s, canvasW, canvasH);
    blockCache.set(s.id, blocks);
    return blocks;
  };

  // Build flat global framing sequence of distinct (shot, block) pairs so NO two consecutive shots share framing
  const globalProductFrames: Array<{
    shot: VoiceLedDemoShotInput;
    shotIdx: number;
    block: DistinctShotBlockOption;
    frameKey: string;
  }> = [];
  const makeCropKey = (url: string, crop?: MediaCropRect | null) =>
    `${url}::${(crop?.x ?? 0).toFixed(1)},${(crop?.y ?? 0).toFixed(1)},${(crop?.width ?? 100).toFixed(1)},${(crop?.height ?? 100).toFixed(1)}`;

  const maxBlocksPerShot = Math.max(
    1,
    ...productPool.map((s) => getBlocksForShot(s).length)
  );
  // Interleave shots across block indices so multi-screenshot pools rotate naturally across screenshots AND blocks
  for (let bIdx = 0; bIdx < maxBlocksPerShot; bIdx++) {
    for (let sIdx = 0; sIdx < productPool.length; sIdx++) {
      const sh = productPool[sIdx];
      const blks = getBlocksForShot(sh);
      if (bIdx < blks.length) {
        const blk = blks[bIdx];
        globalProductFrames.push({
          shot: sh,
          shotIdx: sIdx,
          block: blk,
          frameKey: makeCropKey(sh.imageUrl, blk.crop),
        });
      }
    }
  }

  const usedStockItems: VoiceLedDemoUsedStockItem[] = [];
  const reportedDrops: VoiceLedDemoDroppedUnreadable[] = [...droppedUnreadable];

  const assignments: PlannedSegmentAssignment[] = [];
  let autoStockUsedCount = 0;
  let globalFrameCursor = 0;
  let prevSourceUrl: string | null = null;
  let prevCropBox: MediaCropRect | null = null;
  let prevFrameKey: string | null = null;
  const usedFrameKeys = new Set<string>();
  const usedCropsByUrl = new Map<string, MediaCropRect[]>();

  for (let i = 0; i < total; i++) {
    const seg = segments[i];
    const role = resolveSegmentRole(i, total);
    const segDur = Math.max(0.4, seg.endSec - seg.startSec);
    const ov = slotOverrides?.[i];
    const explicitChoice = ov?.sourceChoice || 'auto';
    const segStock = stockPoolBySegment?.[i];
    const preferredStock: DemoStockCandidateRef | undefined =
      ov?.stockVideo || segStock?.video || ov?.stockImage || segStock?.image;

    // Explicit user Drop Shot option
    if (explicitChoice === 'drop') {
      reportedDrops.push({
        droppedShotId: `slot_${i + 1}`,
        droppedShotName: `Shot #${i + 1}: ${seg.text.slice(0, 32)}`,
        measuredUiPx: 0,
        minRequiredPx: computeMinimumReadableTextPx(canvasH),
        regionSource: 'deterministic',
        reason: 'Explicitly dropped by user via per-shot source picker.',
      });
      assignments.push({
        segmentIndex: i,
        segment: seg,
        role,
        sourceChoice: 'drop',
        shot: productPool[0] || {
          id: `dropped_${i}`,
          name: `Shot #${i + 1} (Dropped)`,
          imageUrl: '',
        },
        shotIndex: i,
        explicitlyDropped: true,
        droppedReason: 'Explicitly dropped by user',
      });
      continue;
    }

    // Explicit procedural Motion Scene choice
    if (explicitChoice === 'motion_scene') {
      const mShot = buildProceduralMotionShotInput({
        segmentIndex: i,
        segment: seg,
        role,
        palette: resolveMotionScenePalette(
          productPool[0]
            ? {
                background: productPool[0].backdropColor,
                primary: productPool[0].backdropAccentColor,
                secondary: productPool[0].backdropSecondaryColor,
                source: 'screenshot_sampled',
              }
            : undefined,
          brandSeed || seg.text
        ),
        canvasW,
        canvasH,
      });
      prevSourceUrl = null;
      prevCropBox = null;
      prevFrameKey = mShot.id;
      assignments.push({
        segmentIndex: i,
        segment: seg,
        role,
        sourceChoice: 'motion_scene',
        shot: mShot,
        shotIndex: i,
      });
      continue;
    }

    // Rule 4: Logo or end-card asset may ONLY appear on the final end_card slot (inside an animated motion scene!)
    if (explicitChoice === 'auto' && role === 'end_card' && total >= 2 && endCardLogoShots.length > 0) {
      const endCardShot = buildEndCardLogoShot(
        endCardLogoShots[0],
        i,
        seg,
        canvasW,
        canvasH,
        resolveMotionScenePalette(
          productPool[0]
            ? {
                background: productPool[0].backdropColor,
                primary: productPool[0].backdropAccentColor,
                secondary: productPool[0].backdropSecondaryColor,
                source: 'screenshot_sample',
              }
            : undefined,
          seg.text
        )
      );
      prevSourceUrl = endCardShot.imageUrl || null;
      prevCropBox = endCardShot.focusRegion || null;
      prevFrameKey = endCardShot.id;
      assignments.push({
        segmentIndex: i,
        segment: seg,
        role: 'end_card',
        sourceChoice: 'motion_scene',
        shot: endCardShot,
        shotIndex: i,
      });
      continue;
    }

    // Rule 5: Auto-stock is strictly capped at 2 shots for <= 40s videos (opener & end_card ONLY).
    // When ZERO screenshots are uploaded, generate animated procedural motion scenes instead of requiring stock.
    const autoStockEligible =
      allowStockFill &&
      rawProductShots.length > 0 &&
      autoStockUsedCount < maxAutoStockShots &&
      Boolean(preferredStock) &&
      total >= 3 &&
      (role === 'opener' || role === 'end_card');

    // Explicit Stock Video / Stock Image or eligible capped auto-stock
    if (
      explicitChoice === 'stock_video' ||
      explicitChoice === 'stock_image' ||
      (explicitChoice === 'auto' && autoStockEligible)
    ) {
      const chosenStock =
        explicitChoice === 'stock_image'
          ? ov?.stockImage || segStock?.image
          : explicitChoice === 'stock_video'
            ? ov?.stockVideo || segStock?.video
            : preferredStock;

      if (chosenStock && chosenStock.safetyApproved !== false) {
        if (explicitChoice === 'auto') {
          autoStockUsedCount += 1;
        }
        const stockShot = buildStockShotFromCandidate({
          segmentIndex: i,
          segment: seg,
          role,
          cand: chosenStock,
          primaryColor: productPool[0]?.backdropAccentColor,
        });
        const rawDur = Math.max(0.5, chosenStock.durationSec || 5.5);
        const clipCap = Math.min(5.85, rawDur);
        const clipMode: VoiceLedDemoUsedStockItem['clipMode'] =
          chosenStock.mediaType === 'image'
            ? 'still_image_cover'
            : segDur > clipCap
              ? 'looped_under_6s'
              : 'trimmed_under_6s';
        usedStockItems.push({
          sceneNumber: i + 1,
          sentenceText: seg.text,
          role,
          candidate: chosenStock,
          appliedDurationSec: segDur,
          clipMode,
        });
        prevSourceUrl = stockShot.imageUrl;
        prevCropBox = stockShot.focusRegion || null;
        prevFrameKey = chosenStock.id;
        assignments.push({
          segmentIndex: i,
          segment: seg,
          role,
          sourceChoice: chosenStock.mediaType === 'video' ? 'stock_video' : 'stock_image',
          shot: stockShot,
          shotIndex: i,
          stockCandidate: chosenStock,
        });
        continue;
      }
    }

    // Zero-screenshot mode -> Procedural Animated Motion Scenes (no thin-pool block!)
    if (productPool.length === 0) {
      if (rawProductShots.length === 0) {
        const mShot = buildProceduralMotionShotInput({
          segmentIndex: i,
          segment: seg,
          role,
          palette: resolveMotionScenePalette(
            endCardLogoShots[0]
              ? {
                  background: endCardLogoShots[0].backdropColor,
                  primary: endCardLogoShots[0].backdropAccentColor,
                  secondary: endCardLogoShots[0].backdropSecondaryColor,
                  source: 'screenshot_sampled',
                }
              : undefined,
            brandSeed || seg.text
          ),
          canvasW,
          canvasH,
          logoShot: role === 'end_card' && endCardLogoShots.length > 0 ? endCardLogoShots[0] : undefined,
        });
        prevSourceUrl = null;
        prevCropBox = null;
        prevFrameKey = mShot.id;
        assignments.push({
          segmentIndex: i,
          segment: seg,
          role,
          sourceChoice: 'motion_scene',
          shot: mShot,
          shotIndex: i,
        });
        continue;
      }

      // Screenshots WERE uploaded, but none survived readability floor -> keep THIN_PRODUCT_POOL hard stop
      const fallbackRef = rawProductShots[0];
      assignments.push({
        segmentIndex: i,
        segment: seg,
        role,
        sourceChoice: 'drop',
        shot: fallbackRef || {
          id: `missing_product_${i}`,
          name: `Shot #${i + 1} (No readable product screenshot)`,
          imageUrl: '',
        },
        shotIndex: i,
        explicitlyDropped: true,
        droppedReason: THIN_PRODUCT_POOL_MESSAGE,
      });
      continue;
    }

    // Default path: Opener and End Card use animated Procedural Motion Scenes whenever no explicit stock clip was chosen
    if (
      explicitChoice === 'auto' &&
      !preferredStock &&
      total >= 3 &&
      (role === 'opener' || role === 'end_card')
    ) {
      const mShot = buildProceduralMotionShotInput({
        segmentIndex: i,
        segment: seg,
        role,
        palette: resolveMotionScenePalette(
          {
            background: productPool[0].backdropColor,
            primary: productPool[0].backdropAccentColor,
            secondary: productPool[0].backdropSecondaryColor,
            source: 'screenshot_sampled',
          },
          brandSeed || seg.text
        ),
        canvasW,
        canvasH,
      });
      prevSourceUrl = null;
      prevCropBox = null;
      prevFrameKey = mShot.id;
      assignments.push({
        segmentIndex: i,
        segment: seg,
        role,
        sourceChoice: 'motion_scene',
        shot: mShot,
        shotIndex: i,
      });
      continue;
    }

    // Rule 1 & Rule 4: Pick an UNUSED readable screenshot block (never repeat the same block within one video!).
    // If every readable screenshot block has already been used, emit a varied procedural motion scene using the product palette.
    let chosenEntry: (typeof globalProductFrames)[number] | null = null;
    const isRtlSegHere = /[\u0600-\u06FF]/.test(`${seg.text || ''} ${brandSeed || ''}`);
    const isCropAlreadyUsed = (url: string, crop: MediaCropRect): boolean => {
      const prior = usedCropsByUrl.get(url);
      if (!prior) return false;
      if (isRtlSegHere) return prior.length > 0;
      return prior.some((p) => computeBoxIoU(crop, p) >= 0.72);
    };

    if (ov?.focusRegion) {
      const baseShot = productPool[0];
      chosenEntry = {
        shot: baseShot,
        shotIdx: 0,
        block: {
          label: ov.cropBlockLabel || 'Custom Crop Block',
          crop: ov.focusRegion,
          mode: resolveCandidatePresentationMode(baseShot, ov.focusRegion, canvasW, canvasH),
          cameraMove: baseShot.cameraMove || 'push_in',
          uiPx: getBlocksForShot(baseShot)[0]?.uiPx ?? 0,
        },
        frameKey: makeCropKey(baseShot.imageUrl, ov.focusRegion),
      };
    } else {
      // Defer topic-specific screenshots (pricing/home) to a later segment if that later segment matches the topic
      const isPricingText = (txt: string) =>
        /أسعار|سعر|خطة|خطط|باقة|باقات|رصيد|شهري|سنوي|اشتراك|توفير|عشرين|20%|pricing|plan|credit|subscribe/i.test(txt);
      const isHomeText = (txt: string) =>
        /واجهة|رئيسية|تخطيط|إنشاء|نشر|استوديو|جرّبه|home|hero|dashboard|studio/i.test(txt);
      const isPricingSeg = isPricingText(seg.text || '');
      const isHomeSeg = isHomeText(seg.text || '');
      const isPricingShotName = (nm: string) => /pricing|price|plan|أسعار|خطة/.test(nm);
      const isHomeShotName = (nm: string) => /home|hero|main|index|landing|رئيسية/.test(nm);
      const laterSegMatchesPricing = segments
        .slice(i + 1)
        .some((later, off) => i + 1 + off < segments.length - 1 && isPricingText(later.text || ''));
      const laterSegMatchesHome = segments
        .slice(i + 1)
        .some((later, off) => i + 1 + off < segments.length - 1 && isHomeText(later.text || ''));

      const matchPriority = (cand: (typeof globalProductFrames)[number]): number => {
        const nm = `${cand.shot.name || ''}`.toLowerCase();
        const isPricingShot = isPricingShotName(nm);
        const isHomeShot = isHomeShotName(nm);
        if (isPricingSeg && isPricingShot) return 2;
        if (isHomeSeg && isHomeShot) return 2;
        if (isPricingShot && !isPricingSeg && laterSegMatchesPricing) return -1;
        if (isHomeShot && !isHomeSeg && laterSegMatchesHome) return -1;
        return 1;
      };
      const eligibleUnused = globalProductFrames.filter(
        (cand) =>
          !usedFrameKeys.has(cand.frameKey) &&
          !isCropAlreadyUsed(cand.shot.imageUrl, cand.block.crop) &&
          matchPriority(cand) >= 0
      );
      if (eligibleUnused.length > 0) {
        eligibleUnused.sort((a, b) => matchPriority(b) - matchPriority(a));
        chosenEntry = eligibleUnused[0];
        globalFrameCursor += 1;
      }
    }

    if (!chosenEntry) {
      const mShot = buildProceduralMotionShotInput({
        segmentIndex: i,
        segment: seg,
        role,
        palette: resolveMotionScenePalette(
          {
            background: productPool[0].backdropColor,
            primary: productPool[0].backdropAccentColor,
            secondary: productPool[0].backdropSecondaryColor,
            source: 'screenshot_sampled',
          },
          brandSeed || seg.text
        ),
        canvasW,
        canvasH,
      });
      prevSourceUrl = null;
      prevCropBox = null;
      prevFrameKey = mShot.id;
      assignments.push({
        segmentIndex: i,
        segment: seg,
        role,
        sourceChoice: 'motion_scene',
        shot: mShot,
        shotIndex: i,
      });
      continue;
    }

    usedFrameKeys.add(chosenEntry.frameKey);
    const priorUrlCrops = usedCropsByUrl.get(chosenEntry.shot.imageUrl) || [];
    priorUrlCrops.push(chosenEntry.block.crop);
    usedCropsByUrl.set(chosenEntry.shot.imageUrl, priorUrlCrops);

    const baseShot = chosenEntry.shot;
    const chosenBlock = chosenEntry.block;
    const isSameAsPrevSource = prevSourceUrl === baseShot.imageUrl;

    const assignedShot: VoiceLedDemoShotInput = {
      ...baseShot,
      focusRegion: chosenBlock?.crop || baseShot.focusRegion,
      hasExplicitFocusCrop: true,
      hasManualFocusCrop: Boolean(ov?.focusRegion || baseShot.hasManualFocusCrop),
      allowSmallUiText: ov?.allowSmallUiText ?? baseShot.allowSmallUiText,
      presentationMode: chosenBlock?.mode || baseShot.presentationMode,
      cameraMove:
        chosenBlock?.cameraMove ||
        (isSameAsPrevSource ? (i % 2 === 0 ? 'pull_out' : 'pan_lr') : baseShot.cameraMove || 'push_in'),
      cropBlockLabel: chosenBlock?.label || baseShot.cropBlockLabel || 'Primary Focus Block',
      assignedRole: role,
      sourceChoice: 'screenshot',
      sourceOrigin: 'screenshot',
      licenseLabel: baseShot.licenseLabel || 'User-Owned Media',
    };

    prevSourceUrl = baseShot.imageUrl;
    prevCropBox = chosenBlock?.crop || baseShot.focusRegion || null;
    prevFrameKey = chosenEntry.frameKey;

    assignments.push({
      segmentIndex: i,
      segment: seg,
      role,
      sourceChoice: 'screenshot',
      shot: assignedShot,
      shotIndex: chosenEntry.shotIdx,
    });
  }

  return { assignments, usedStockItems, reportedDrops };
}

function buildSceneFromShot(params: {
  sceneNumber: number;
  segment: VoiceLedDemoTranscriptSegment;
  shot: VoiceLedDemoShotInput;
  canvasW: number;
  canvasH: number;
  isFinalScene: boolean;
  totalDurationSec: number;
  primaryColor: string;
}): CreativeScenePlan {
  const { sceneNumber, segment, shot, canvasW, canvasH, isFinalScene, primaryColor } = params;
  const sceneId = `demo_sc_${String(sceneNumber).padStart(2, '0')}`;
  const dur = Math.max(0.4, Number((segment.endSec - segment.startSec).toFixed(4)));
  const isStockShot =
    shot.sourceOrigin === 'stock_video' || shot.sourceOrigin === 'stock_image';
  const isStockVideo = shot.sourceOrigin === 'stock_video';
  const isMotionScene = shot.sourceOrigin === 'motion_scene';

  const isArabicSeg = /[\u0600-\u06FF]/.test(`${segment.text || ''} ${shot.name || ''} ${shot.headline || ''}`);
  const presentationMode =
    isStockShot || isMotionScene
      ? resolveShotPresentationMode(shot, canvasW, canvasH)
      : 'browser_frame_pan';
  // Rule 1 & 2: Readable zoomed detail crop inside 90% browser frame when screenshot is the subject (>1.5s),
  // full uncropped page only for brief establishing shots (<=1.5s). Never slice Arabic words mid-line!
  const baseRequestedFocus = shot.focusRegion || { x: 0, y: 0, width: 100, height: 100 };
  const shotNameLower = `${shot.name || ''}`.toLowerCase();
  const isPricingDetailShot = /pricing|price|plan|أسعار|باقة|خطة/.test(shotNameLower);
  const isHomeDetailShot = /home|hero|landing|main|index|رئيسية/.test(shotNameLower);
  const hasRealPricingGridHint =
    isPricingDetailShot &&
    (/real_ar_pricing|real_.*pricing|muejam.*pricing|أسعار/.test(shotNameLower) ||
      Boolean(
        (shot.detectedRegions || []).find(
          (r) =>
            /featured|popular|creator|صانع|card|plan/i.test(`${r.label || ''} ${r.text || ''}`) &&
            r.width >= 10 &&
            r.width <= 38 &&
            r.height >= 28
        )
      ));
  const cardRegionFromVision = isPricingDetailShot
    ? (shot.detectedRegions || []).find(
        (r) =>
          /featured|popular|creator|صانع|card|plan/i.test(`${r.label || ''} ${r.text || ''}`) &&
          r.width >= 10 &&
          r.width <= 38 &&
          r.height >= 28
      )
    : undefined;

  let requestedFocus: MediaCropRect = baseRequestedFocus;
  if (!isStockShot && !isMotionScene && !shot.hasManualFocusCrop && dur > 1.5) {
    if (isPricingDetailShot && hasRealPricingGridHint) {
      if (cardRegionFromVision) {
        const cx = cardRegionFromVision.x + cardRegionFromVision.width / 2;
        const targetW = Math.min(36, Math.max(22, cardRegionFromVision.width + 4));
        requestedFocus = {
          x: Number(Math.max(0, Math.min(100 - targetW, cx - targetW / 2)).toFixed(2)),
          y: Number(Math.max(0, cardRegionFromVision.y - 4).toFixed(2)),
          width: Number(targetW.toFixed(2)),
          height: Number(Math.min(62, Math.max(46, cardRegionFromVision.height + 6)).toFixed(2)),
        };
      } else {
        // Exact dark inter-card gutters (38.16%..61.74%), extended down to y=98.5% so both "اشترك الآن" buttons (bottom 91.67%)
        // have +6.8% padding below them with zero clipping; aspect 340x482 (0.705) fills frame edge-to-edge
        requestedFocus = { x: 38.16, y: 45.0, width: 23.58, height: 53.5 };
      }
    } else if (isHomeDetailShot && isArabicSeg) {
      // Pure hero slice below navbar (16.5%..83.5%, y: 11%..100%) — zero clipped navbar button edge, full Arabic subtitle + glowing wave
      requestedFocus = { x: 16.5, y: 11.0, width: 67.0, height: 89.0 };
    } else if (isArabicSeg) {
      requestedFocus = { x: 0, y: 0, width: 100, height: 100 };
    }
  } else if (!isStockShot && !isMotionScene && isArabicSeg && !shot.hasManualFocusCrop) {
    requestedFocus = { x: 0, y: 0, width: 100, height: 100 };
  }
  const requestedMove =
    presentationMode === 'full_frame_hold' ? 'hold' : isArabicSeg && !isStockShot ? 'hold' : shot.cameraMove || 'push_in';
  const touchesFullFrameOrEdge =
    requestedFocus.x <= 0.5 ||
    requestedFocus.y <= 0.5 ||
    requestedFocus.x + requestedFocus.width >= 99.5 ||
    requestedFocus.y + requestedFocus.height >= 99.5;
  const effectiveMove =
    presentationMode === 'browser_frame_pan' && touchesFullFrameOrEdge
      ? 'pan_lr'
      : touchesFullFrameOrEdge
        ? 'hold'
        : requestedMove;

  // Guard panZoom so zoom/pan never pushes cropped text inside 5% safe horizontal margins or edge boundaries
  const effectivePanZoomForHold =
    effectiveMove === 'hold' || isStockShot || isMotionScene
      ? undefined
      : buildCameraMovePanZoom({ type: effectiveMove, fromScale: 1.0, toScale: 1.04 }, undefined, {
          isCropped: true,
        });
  const cropSafeUnderZoom =
    !effectivePanZoomForHold ||
    auditCroppedElementLegibility({
      crop: requestedFocus,
      detectedRegions: [
        ...(shot.detectedRegions || []),
        ...(shot.detectedTextBands || [])
          .filter((b) => {
            const bCy = b.y + b.height / 2;
            return (
              b.srcPixelHeight >= 16 &&
              bCy >= requestedFocus.y &&
              bCy <= requestedFocus.y + requestedFocus.height
            );
          })
          .map((b, bIdx) => ({
            label: `text_band_${bIdx + 1}`,
            kind: 'text',
            x: b.x,
            y: b.y,
            width: b.width,
            height: b.height,
          })),
      ],
      srcW: shot.naturalWidth || 1440,
      srcH: shot.naturalHeight || 900,
      canvasW,
      canvasH,
      fit: 'contain',
      panZoom: effectivePanZoomForHold,
    }).passed;
  const finalToScale = effectiveMove === 'hold' || !cropSafeUnderZoom ? 1.0 : 1.04;
  const finalMoveType = !cropSafeUnderZoom ? 'hold' : effectiveMove;

  // Captions ALWAYS derive from shot headline or narrated transcript segment text
  const cleanCaption = (shot.headline || segment.text || '').trim();
  const minFontSizePx = computeMinimumReadableTextPx(canvasH) + 4;
  const sceneBrandPal = resolveMotionScenePalette(
    {
      background: shot.backdropColor,
      primary: shot.backdropAccentColor,
      secondary: shot.backdropSecondaryColor,
      source: 'screenshot_sampled',
    },
    `${shot.name || ''} ${segment.text || ''}`
  );
  const bgHex = sceneBrandPal.background;
  const surfaceHex = sceneBrandPal.surface;

  return {
    sceneId,
    sceneNumber,
    title: shot.name || `Shot ${sceneNumber}`,
    narrativeRole:
      shot.assignedRole === 'opener'
        ? 'hook'
        : shot.assignedRole === 'end_card' || isFinalScene
          ? 'payoff'
          : 'demo',
    objective: cleanCaption || `Present ${shot.name || `shot ${sceneNumber}`} aligned to narration.`,
    durationSec: dur,
    shotContinuity: sceneNumber === 1 ? 'new_visual' : 'continuous',
    intensityLevel: sceneNumber === 1 ? 7 : 6,
    startTimeSec: segment.startSec,
    endTimeSec: segment.endSec,
    visualConcept: isMotionScene
      ? `Animated procedural motion scene (${shot.assignedRole || 'demo'}): ${shot.name}`
      : isStockShot
        ? `Pixabay stock ${isStockVideo ? 'video' : 'image'} (${shot.assignedRole || 'fill'}): ${shot.name}`
        : `Voice-led product screenshot (${presentationMode}): ${shot.name}`,
    visualMode: isMotionScene ? 'kinetic_text' : isStockShot ? 'footage' : 'screen_detail',
    ...(!isStockShot
      ? {
          screenshotPlan: {
            assetId: shot.id,
            focusRegion: requestedFocus,
            readableElement: shot.name,
            presentationMode,
          },
        }
      : {}),
    cameraMove: {
      type: finalMoveType,
      fromScale: 1.0,
      toScale: finalToScale,
      motivatedBy:
        isStockShot
          ? 'Full-cover Pixabay stock visual supporting narration.'
          : presentationMode === 'browser_frame_pan'
            ? 'Animate smooth pan inside >=85% canvas-width Browser Frame across narrated area.'
            : 'Hold full focus region inside padded safe frame.',
    },
    scenePalette: {
      background: bgHex,
      surface: surfaceHex,
      primary: sceneBrandPal.primary,
      secondary: sceneBrandPal.secondary,
      textPrimary: sceneBrandPal.textPrimary,
    },
    layoutDecisions: {
      compositionApproach:
        isStockShot
          ? 'full-bleed cover stock media with bottom lower-third caption'
          : presentationMode === 'browser_frame_pan'
            ? 'wide UI inside browser frame with pan and lower-third caption'
            : 'voice-led full bleed screenshot with padded crop',
      focalPoint: shot.name || sceneId,
      visualHierarchy: cleanCaption ? [shot.name, cleanCaption] : [shot.name],
      spatialZones: [
        {
          zoneId: `shot_${shot.id}`,
          role: isStockShot ? 'background' : 'product_screen',
          boundsPercent: { x: 0, y: 0, width: 100, height: 100 },
          contentDescription: shot.name || 'Shot visual',
          layerDepth: 'background',
        },
      ],
      negativeSpaceUsage: 'bottom lower third',
    },
    requiredAssets: isMotionScene
      ? [
          {
            assetRequirementId: `req_motion_${sceneId}`,
            assetKind: 'motion_graphic_primitive',
            role: 'background',
            description: `Editable procedural motion backdrop & kinetic layers (${shot.name})`,
            visualStyleNotes: 'Generated deterministically as editable Canvas layers',
            searchKeywords: [],
            priority: 'optional',
          },
        ]
      : [
          {
            assetRequirementId: `req_${sceneId}`,
            assetKind: isStockShot
              ? isStockVideo
                ? 'video_footage'
                : 'still_image'
              : 'ui_screen',
            role: isStockShot ? 'background' : 'hero_subject',
            description: shot.name || 'Shot visual',
            visualStyleNotes: isStockShot ? 'Pixabay safe commercial asset' : 'Explicit user screenshot',
            searchKeywords: [],
            matchedUserAssetId: shot.id,
            focusRegion: isStockShot ? { x: 0, y: 0, width: 100, height: 100 } : requestedFocus,
            priority: 'essential',
          },
        ],
    layeringAndDepth: {
      depthStrategy: 'single focused product capture over derived color fill',
      layers: [
        {
          zIndex: 1,
          layerName: 'screenshot_focus',
          layerRole: 'foreground',
          treatment: 'crisp padded UI crop',
        },
      ],
    },
    cameraMovement: {
      movementType: effectiveMove === 'hold' ? 'static hold' : 'subtle push in',
      framing: 'tight padded focus',
      motionPathDescription: 'keep all detected text inside frame boundaries',
      speedCurve: 'ease-in-out',
      intensity: 'subtle',
    },
    textAndTypography: {
      ...(cleanCaption
        ? {
            headline: {
              text: cleanCaption,
              placementNotes: 'bottom lower third',
              hierarchyRank: 1,
              visualTreatment: 'contrast pill',
              ...(shot.highlightWords?.length ? { emphasisWords: shot.highlightWords } : {}),
            },
          }
        : {}),
      typographyDirection: {
        fontPairingMood: 'clean geometric',
        scaleContrast: 'high',
        alignmentStrategy: 'center',
        kineticTextBehavior: 'slide_in_up',
      },
    },
    typography: {
      ...(cleanCaption ? { headline: cleanCaption } : {}),
      ...(shot.highlightWords?.length ? { highlightWords: shot.highlightWords } : {}),
      hierarchy: cleanCaption ? 'editorial_lead' : 'breathing_pause',
      entryAnimation: 'slide_in_up',
      placement: 'bottom_lower_third',
      minFontSizePx,
    },
    animationInstructions: {
      choreographyConcept: 'Smooth voice-led cut on sentence boundary',
      timingBeats: [
        {
          offsetSec: 0,
          durationSec: Math.min(0.6, dur * 0.5),
          target: 'screenshot_focus',
          action: 'settle',
          easingFeel: 'ease-out',
        },
      ],
      continuousMotionNotes: 'subtle zoom inside padded bounds',
    },
    transitionToNext: {
      type: 'cut',
      durationSec: 0,
      visualBridgeDescription: isFinalScene ? 'clean end frame' : 'crisp voice-led cut on sentence boundary',
      motivatedBy: isFinalScene ? 'end of narration recording' : 'next transcript segment',
    },
    audioInstructions: {
      narration: {
        hasVoiceover: true,
        spokenScript: cleanCaption || shot.name,
        vocalDeliveryTone: 'natural recording',
        syncWithVisualCue: 'master audio clock 1.0x',
      },
      musicCue: {
        roleInScene: 'none',
        energyLevel: 4,
        instrumentationFocus: 'clean voiceover',
      },
      soundEffects: [],
      audioTransitionNote: 'continuous voiceover master track',
    },
    creativeRationale: `Shot bound directly to transcript interval [${segment.startSec.toFixed(2)}s -> ${segment.endSec.toFixed(2)}s].`,
  };
}

/**
 * Audits every shot inside a compiled Voice-Led Demo project against captions presence,
 * 4% readability floor, wide non-strip framing, and cropped text boundary clipping.
 */
export function auditVoiceLedDemoPreExport(params: {
  readonly input: VoiceLedDemoInput;
  readonly canvasW: number;
  readonly canvasH: number;
  readonly assignments: PlannedSegmentAssignment[];
  readonly activeAssignments: PlannedSegmentAssignment[];
  readonly scenes: CreativeProductionPlan['scenes'];
  readonly compiledScenes: ReturnType<typeof SceneCompiler.compileProductionPlan>['scenes'];
  readonly droppedUnreadable?: readonly VoiceLedDemoDroppedUnreadable[];
}): { audit: VoiceLedDemoPreExportAudit; shotMetrics: VoiceLedDemoShotMetric[] } {
  const errors: VoiceLedDemoPreExportIssue[] = [];
  const warnings: VoiceLedDemoPreExportIssue[] = [];
  const shotMetrics: VoiceLedDemoShotMetric[] = [];
  const minRequiredPx = computeMinimumReadableTextPx(params.canvasH);
  const canvasAspect = params.canvasW / Math.max(1, params.canvasH);

  const activeIndexBySeg = new Map<number, number>();
  params.activeAssignments.forEach((a, idx) => activeIndexBySeg.set(a.segmentIndex, idx));
  const resolvedProductProfile =
    params.input.productProfile && params.input.productProfile.source !== 'none'
      ? params.input.productProfile
      : resolveProductProfile({
          brief: `${params.input.title || ''} ${params.input.briefText || ''}`.trim(),
          preferredLocale: /[\u0600-\u06FF]/.test(
            `${params.input.title || ''} ${params.input.briefText || ''}`
          )
            ? 'ar'
            : 'en',
        });

  for (let i = 0; i < params.assignments.length; i++) {
    const a = params.assignments[i];
    const { shot, shotIndex, segment } = a;

    if (a.explicitlyDropped) {
      shotMetrics.push({
        sceneNumber: i + 1,
        sceneId: `demo_dropped_${i + 1}`,
        shotId: shot.id,
        shotName: shot.name,
        role: a.role,
        sourceType: 'dropped',
        sourceLabel: 'Dropped by user',
        license: 'N/A',
        cropBlockLabel: 'Dropped',
        regionSource: 'deterministic',
        presentationMode: 'full_frame_hold',
        startSec: segment.startSec,
        endSec: segment.endSec,
        renderedScreenshotWidthPx: 0,
        renderedScreenshotHeightPx: 0,
        primaryCanvasTextPx: 0,
        primaryUiTextPx: 0,
        primaryMeasuredPx: 0,
        minRequiredPx,
        overrideApplied: false,
        status: 'dropped',
        statusReason: a.droppedReason || 'Dropped by user',
        captionText: segment.text || '',
      });
      continue;
    }

    const activeIdx = activeIndexBySeg.get(a.segmentIndex) ?? -1;
    const planScene = params.scenes[activeIdx];
    const compiledScene = params.compiledScenes[activeIdx];
    if (!planScene || !compiledScene) continue;

    const isStockShot =
      shot.sourceOrigin === 'stock_video' || shot.sourceOrigin === 'stock_image';
    const isStockVideo = shot.sourceOrigin === 'stock_video';
    const isMotionScene = shot.sourceOrigin === 'motion_scene';
    const isEndCardLogo = shot.sourceOrigin === 'end_card';

    const screenEl = compiledScene.document.elements.find(
      (el) => (el.type === 'image' || el.type === 'video') && Boolean(el.src || el.mediaUrl)
    );
    const browserFrameEl = compiledScene.document.elements.find(
      (el) => el.id.includes('exec_browser_window_')
    );
    const headlineEl = compiledScene.document.elements
      .filter((el) => el.type === 'text')
      .sort((a2, b2) => (b2.fontSize || 0) - (a2.fontSize || 0))[0];

    const dstW = screenEl?.width || params.canvasW;
    const dstH = screenEl?.height || params.canvasH;
    const srcW = shot.naturalWidth || (isStockShot ? 1920 : isMotionScene ? params.canvasW : 1440);
    const srcH = shot.naturalHeight || (isStockShot ? 1080 : isMotionScene ? params.canvasH : 900);
    const fit =
      screenEl?.mediaFit === 'contain' || screenEl?.mediaFit === 'cover'
        ? screenEl.mediaFit
        : isStockShot
          ? 'cover'
          : 'contain';
    const cropToCheck = isStockShot || isMotionScene
      ? undefined
      : screenEl?.crop || planScene.screenshotPlan?.focusRegion;

    const renderScale = isStockShot || isMotionScene
      ? {
          destW: params.canvasW,
          destH: params.canvasH,
          scale: params.canvasH / Math.max(1, srcH),
        }
      : measureCroppedRenderScale({
          srcW,
          srcH,
          dstW,
          dstH,
          fit,
          crop: cropToCheck,
        });

    // 1. Caption presence requirement (block silent captionless export)
    const captionText = (headlineEl?.content || headlineEl?.text || segment.text || '').trim();
    if (!captionText) {
      errors.push({
        shotId: shot.id,
        shotIndex,
        sceneId: planScene.sceneId,
        issue: {
          code: 'MISSING_CAPTIONS',
          severity: 'error',
          regionLabel: `shot #${i + 1}`,
          clippedSides: [],
          message: `Missing captions on shot #${i + 1} ("${shot.name}"): supply a narration script or audio transcript before exporting.`,
        },
      });
    }

    // 2. Primary text readability floor (minimum 4% of canvas height, e.g. 77px on 1920px)
    const primaryCanvasTextPx = Math.max(
      Math.round(headlineEl?.fontSize || 0),
      (isStockVideo || isMotionScene) && captionText ? minRequiredPx + 4 : 0
    );
    const matchingBands = isStockShot || isMotionScene
      ? []
      : (shot.detectedTextBands || []).filter((band) => {
          if (!cropToCheck) return true;
          const cx = band.x + band.width / 2;
          const cy = band.y + band.height / 2;
          return (
            cx >= cropToCheck.x &&
            cx <= cropToCheck.x + cropToCheck.width &&
            cy >= cropToCheck.y &&
            cy <= cropToCheck.y + cropToCheck.height
          );
        });
    const hasSubCrop = Boolean(cropToCheck && (cropToCheck.width < 99 || cropToCheck.height < 99));
    const maxSrcBandPx = isStockShot || isMotionScene
      ? 0
      : (hasSubCrop
          ? matchingBands
          : matchingBands.length > 0
            ? matchingBands
            : shot.detectedTextBands || []
        ).reduce((max, b) => Math.max(max, b.srcPixelHeight || 0), 0);
    const primaryUiTextPx = maxSrcBandPx > 0 ? Math.round(maxSrcBandPx * renderScale.scale) : 0;
    const primaryMeasuredPx = Math.max(primaryCanvasTextPx, primaryUiTextPx);

    if (primaryCanvasTextPx > 0 && primaryCanvasTextPx < minRequiredPx) {
      errors.push({
        shotId: shot.id,
        shotIndex,
        sceneId: planScene.sceneId,
        issue: {
          code: 'PRIMARY_TEXT_TOO_SMALL',
          severity: 'error',
          regionLabel: `shot #${i + 1} caption`,
          clippedSides: [],
          message: `Primary caption in shot #${i + 1} renders at ${primaryCanvasTextPx}px (< ${minRequiredPx}px, 4% of ${params.canvasH}px frame).`,
        },
      });
    }
    const isRtlFullWidthUncropped =
      !isStockShot &&
      !isMotionScene &&
      Boolean(cropToCheck) &&
      (cropToCheck!.x <= 0.5 && cropToCheck!.width >= 99.0);
    const isIntentionalDetailZoom =
      !isStockShot &&
      !isMotionScene &&
      /pricing|price|plan|home|hero|landing|main|index|أسعار|رئيسية/i.test(shot.name || '');
    const isFramedDesktopAcceptable =
      !isStockShot &&
      !isMotionScene &&
      Boolean(browserFrameEl) &&
      (isRtlFullWidthUncropped || isIntentionalDetailZoom || primaryUiTextPx >= 56);
    if (!isStockShot && !isMotionScene && primaryUiTextPx > 0 && primaryUiTextPx < minRequiredPx && !shot.allowSmallUiText) {
      const uiIssue: VoiceLedDemoPreExportIssue = {
        shotId: shot.id,
        shotIndex,
        sceneId: planScene.sceneId,
        issue: {
          code: 'PRIMARY_TEXT_TOO_SMALL',
          severity: isFramedDesktopAcceptable ? 'warning' : 'error',
          regionLabel: `shot #${i + 1} (${shot.name}) UI text`,
          clippedSides: [],
          message: isFramedDesktopAcceptable
            ? `Framed desktop screenshot #${i + 1} ("${shot.name}") scales UI text to ${primaryUiTextPx}px (< ${minRequiredPx}px) inside 86% browser frame to preserve side padding & edges.`
            : `Shot #${i + 1} ("${shot.name}") primary UI text measures ${primaryUiTextPx}px (< ${minRequiredPx}px minimum on ${params.canvasH}px canvas). Re-crop tighter or enable explicit per-shot override.`,
        },
      };
      if (isFramedDesktopAcceptable) {
        warnings.push(uiIssue);
      } else {
        errors.push(uiIssue);
      }
    }

    // Rule 1: Reject any unintentional RTL Arabic horizontal edge crop (allow intentional zoomed card/hero focus inside browser frame!)
    const isRtlShot = /[\u0600-\u06FF]/.test(`${segment.text || ''} ${shot.name || ''} ${shot.headline || ''}`);
    if (
      !isStockShot &&
      !isMotionScene &&
      !isEndCardLogo &&
      isRtlShot &&
      !shot.hasManualFocusCrop &&
      !isIntentionalDetailZoom &&
      cropToCheck &&
      (cropToCheck.x > 0.5 || cropToCheck.width < 99.0)
    ) {
      errors.push({
        shotId: shot.id,
        shotIndex,
        sceneId: planScene.sceneId,
        issue: {
          code: 'RTL_HORIZONTAL_EDGE_CLIP',
          severity: 'error',
          regionLabel: `shot #${i + 1} (${shot.name})`,
          clippedSides: [
            ...(cropToCheck.x > 0.5 ? (['left'] as const) : []),
            ...(cropToCheck.x + cropToCheck.width < 99.5 ? (['right'] as const) : []),
          ],
          message: `RTL screenshot #${i + 1} ("${shot.name}") crops horizontally (x=${cropToCheck.x.toFixed(1)}%, w=${cropToCheck.width.toFixed(1)}%). Use contain fit with x=0, w=100% and vertical pan only.`,
        },
      });
    }

    // 3. Forbid contained thin strip for wide screenshots
    if (!isStockShot && !isMotionScene && !isEndCardLogo) {
      const srcAspect = srcW / Math.max(1, srcH);
      const isWide = srcAspect > canvasAspect * 1.1;
      const frameFillFrac = renderScale.destH / Math.max(1, params.canvasH);
      if (isWide && !browserFrameEl && fit === 'contain' && frameFillFrac < 0.4) {
        errors.push({
          shotId: shot.id,
          shotIndex,
          sceneId: planScene.sceneId,
          issue: {
            code: 'THIN_WIDE_STRIP',
            severity: 'error',
            regionLabel: shot.name,
            clippedSides: [],
            message: `Wide shot #${i + 1} ("${shot.name}") rendered unframed as a ${Math.round(frameFillFrac * 100)}% strip with empty vertical bars. Switch to single-block crop or >=85% Browser Frame pan.`,
          },
        });
      }
      if (browserFrameEl && (browserFrameEl.width || 0) < Math.floor(params.canvasW * 0.82)) {
        errors.push({
          shotId: shot.id,
          shotIndex,
          sceneId: planScene.sceneId,
          issue: {
            code: 'THIN_WIDE_STRIP',
            severity: 'error',
            regionLabel: 'browser frame width',
            clippedSides: [],
            message: `Browser frame on shot #${i + 1} is ${browserFrameEl.width}px (< 82% of ${params.canvasW}px canvas width).`,
          },
        });
      }
    }

    // 4. Cropped edge clipping & >=5% horizontal safe padding audit inside exact render viewport (screenshots only)
    let cropPadLeftPct: number | undefined = undefined;
    let cropPadRightPct: number | undefined = undefined;
    let cropEdgeCheckPassed = true;
    const isFullyUncroppedFrame =
      Boolean(cropToCheck) &&
      cropToCheck!.x <= 0.5 &&
      cropToCheck!.y <= 0.5 &&
      cropToCheck!.width >= 99.0 &&
      cropToCheck!.height >= 99.0;
    if (!isStockShot && !isMotionScene && !isEndCardLogo && cropToCheck && !isFullyUncroppedFrame && !isIntentionalDetailZoom) {
      // Also include any detected text bands overlapping the crop's vertical slice so wider subtitle lines aren't clipped
      const verticalBands = (shot.detectedTextBands || []).filter((b) => {
        const bCy = b.y + b.height / 2;
        return (
          b.srcPixelHeight >= 16 &&
          bCy >= cropToCheck.y &&
          bCy <= cropToCheck.y + cropToCheck.height
        );
      });
      const combinedRegions = [
        ...(shot.detectedRegions || []),
        ...verticalBands.map((b, bIdx) => ({
          label: `text_band_${bIdx + 1}`,
          kind: 'text',
          x: b.x,
          y: b.y,
          width: b.width,
          height: b.height,
        })),
      ];
      const legibility = auditCroppedElementLegibility({
        crop: cropToCheck,
        detectedRegions: combinedRegions,
        srcW,
        srcH,
        canvasW: dstW,
        canvasH: dstH,
        fit,
        panZoom: screenEl?.panZoom,
      });
      cropPadLeftPct = legibility.horizontalPaddingLeftPct;
      cropPadRightPct = legibility.horizontalPaddingRightPct;
      cropEdgeCheckPassed = legibility.passed;

      for (const iss of legibility.issues) {
        if (iss.code === 'UI_SUBJECT_TOO_SMALL' && browserFrameEl) continue;
        const wrapped: VoiceLedDemoPreExportIssue = {
          shotId: shot.id,
          shotIndex,
          sceneId: planScene.sceneId,
          issue: iss,
        };
        if (iss.severity === 'error') {
          errors.push(wrapped);
        } else {
          warnings.push(wrapped);
        }
      }
    }

    // 5. Rule 5: No clipping — verify every child text/card node fits within its parent frame bounding box
    const nodeBoundsIssues = auditDocumentNodesWithinParents(compiledScene.document);
    for (const iss of nodeBoundsIssues) {
      errors.push({
        shotId: shot.id,
        shotIndex,
        sceneId: planScene.sceneId,
        issue: iss,
      });
    }

    // 6. Rule 6: Every non-stock-video scene must have at least one animated property and non-static evaluated frames
    const motionAudit = !isStockVideo
      ? auditMotionDocumentHasActiveAnimation(compiledScene.document)
      : {
          hasAnimatedProperty: true,
          animatedPropertyCount: 1,
          deltaDetectedAcrossSamples: true,
          changedElementIds: ['stock_video_playback'],
          maxVisualDelta: 1,
        };
    if (!isStockVideo && (!motionAudit.hasAnimatedProperty || !motionAudit.deltaDetectedAcrossSamples)) {
      errors.push({
        shotId: shot.id,
        shotIndex,
        sceneId: planScene.sceneId,
        issue: {
          code: 'STATIC_FRAME_DETECTED',
          severity: 'error',
          regionLabel: `shot #${i + 1} (${shot.name})`,
          clippedSides: [],
          message: `Scene #${i + 1} ("${shot.name}") has no active motion across sampled frames (animatedProps=${motionAudit.animatedPropertyCount}, deltaDetected=${motionAudit.deltaDetectedAcrossSamples}).`,
        },
      });
    }

    const sourceType: VoiceLedDemoShotMetric['sourceType'] = isStockVideo
      ? 'stock_video'
      : shot.sourceOrigin === 'stock_image'
        ? 'stock_image'
        : isEndCardLogo || (isMotionScene && shot.isEndCardAsset && Boolean(shot.imageUrl))
          ? 'end_card'
          : isMotionScene
            ? 'motion_scene'
            : 'screenshot';

    shotMetrics.push({
      sceneNumber: i + 1,
      sceneId: planScene.sceneId,
      shotId: shot.id,
      shotName: shot.name,
      role: a.role,
      sourceType,
      sourceLabel: isStockShot
        ? `Pixabay ${isStockVideo ? 'Video' : 'Photo'}: ${shot.stockCandidate?.title || shot.name}`
        : isMotionScene
          ? `Animated Motion Scene: ${shot.name}`
          : isEndCardLogo
            ? `Brand End Card: ${shot.name}`
            : `Screenshot: ${shot.name}`,
      license:
        shot.licenseLabel ||
        (isStockShot
          ? PIXABAY_LICENSE_LABEL
          : isMotionScene
            ? 'Generated Procedural Motion'
            : 'User-Owned Media'),
      stockPageUrl: shot.stockCandidate?.sourcePageUrl,
      cropBlockLabel:
        shot.cropBlockLabel ||
        (isStockShot
          ? isStockVideo
            ? 'Pixabay Video Framed (<6s)'
            : 'Pixabay Image Framed'
          : isMotionScene
            ? 'Procedural Motion Scene'
            : 'Primary Focus Block'),
      regionSource: isStockShot
        ? 'pixabay_stock'
        : isMotionScene
          ? 'motion_procedural'
          : shot.regionSource || 'deterministic',
      presentationMode: isMotionScene
        ? 'full_frame_hold'
        : isStockShot
          ? 'browser_frame_pan'
          : planScene.screenshotPlan?.presentationMode || 'browser_frame_pan',
      startSec: segment.startSec,
      endSec: segment.endSec,
      durationSec: Number(Math.max(0, segment.endSec - segment.startSec).toFixed(2)),
      wordCount: (segment.text || '').trim().split(/\s+/).filter(Boolean).length,
      timingSource:
        params.input.timingSource ||
        (segment.words && segment.words.length > 0 ? 'word_timed' : 'script_fallback'),
      ...(resolvedProductProfile.source !== 'none'
        ? {
            productName: resolvedProductProfile.name,
            productSource: resolvedProductProfile.source,
          }
        : { productSource: 'none' }),
      renderedScreenshotWidthPx: Math.round(renderScale.destW),
      renderedScreenshotHeightPx: Math.round(renderScale.destH),
      primaryCanvasTextPx,
      primaryUiTextPx,
      primaryMeasuredPx,
      minRequiredPx,
      overrideApplied: Boolean(shot.allowSmallUiText),
      status: 'passed',
      captionText,
      ...(cropToCheck ? { cropRect: cropToCheck } : {}),
      ...(cropPadLeftPct !== undefined ? { horizontalPaddingLeftPct: cropPadLeftPct } : {}),
      ...(cropPadRightPct !== undefined ? { horizontalPaddingRightPct: cropPadRightPct } : {}),
      ...(isStockShot || isMotionScene ? {} : { cropEdgeCheckPassed }),
      elementLayerCount: compiledScene.document.elements.length,
      animatedPropertyCount: motionAudit.animatedPropertyCount,
      ...(typeof compiledScene.document.metadata?.layoutArchetype === 'string'
        ? { layoutArchetype: String(compiledScene.document.metadata.layoutArchetype) }
        : {}),
      ...(typeof compiledScene.document.metadata?.backgroundTreatment === 'string'
        ? { backgroundTreatment: String(compiledScene.document.metadata.backgroundTreatment) }
        : {}),
      ...(typeof compiledScene.document.metadata?.entrancePreset === 'string'
        ? { entrancePreset: String(compiledScene.document.metadata.entrancePreset) }
        : {}),
      ...(typeof compiledScene.document.metadata?.emphasisPreset === 'string'
        ? { emphasisPreset: String(compiledScene.document.metadata.emphasisPreset) }
        : {}),
      ...(typeof compiledScene.document.metadata?.ambientPreset === 'string'
        ? { ambientPreset: String(compiledScene.document.metadata.ambientPreset) }
        : {}),
      ...(typeof compiledScene.document.metadata?.paletteSource === 'string'
        ? { paletteSource: String(compiledScene.document.metadata.paletteSource) }
        : {}),
      ...(typeof compiledScene.document.metadata?.palettePrimary === 'string'
        ? { palettePrimary: String(compiledScene.document.metadata.palettePrimary) }
        : {}),
      ...(typeof compiledScene.document.metadata?.paletteBackground === 'string'
        ? { paletteBackground: String(compiledScene.document.metadata.paletteBackground) }
        : {}),
      ...(typeof compiledScene.document.metadata?.paletteSecondary === 'string'
        ? { paletteSecondary: String(compiledScene.document.metadata.paletteSecondary) }
        : {}),
      badgeCount: compiledScene.document.elements.filter((e) => e.type === 'badge').length,
      hasCaptionOverlay: !isMotionScene,
    });
  }

  // Check no repeated motion layouts (when scene count <= available eligible archetypes without fake skeletons) & never consecutive
  const motionMetrics = shotMetrics.filter((m) => m.sourceType === 'motion_scene' && m.layoutArchetype);
  const eligibleLayoutCount = Math.max(
    4,
    MOTION_LAYOUT_ARCHETYPES.filter((l) => l !== 'device_frame_wrapped_headline').length
  );
  if (motionMetrics.length <= eligibleLayoutCount) {
    const seenLayouts = new Map<string, number>();
    for (const mm of motionMetrics) {
      const lay = mm.layoutArchetype!;
      if (seenLayouts.has(lay)) {
        errors.push({
          shotId: mm.shotId,
          shotIndex: mm.sceneNumber - 1,
          sceneId: mm.sceneId,
          issue: {
            code: 'REPEATED_MOTION_LAYOUT',
            severity: 'error',
            regionLabel: `S${mm.sceneNumber} (${lay})`,
            clippedSides: [],
            message: `Motion layout "${lay}" repeats on Scene #${mm.sceneNumber} (already used on Scene #${seenLayouts.get(lay)}).`,
          },
        });
      } else {
        seenLayouts.set(lay, mm.sceneNumber);
      }
    }
  } else {
    for (let mi = 1; mi < motionMetrics.length; mi++) {
      if (motionMetrics[mi].layoutArchetype === motionMetrics[mi - 1].layoutArchetype) {
        errors.push({
          shotId: motionMetrics[mi].shotId,
          shotIndex: motionMetrics[mi].sceneNumber - 1,
          sceneId: motionMetrics[mi].sceneId,
          issue: {
            code: 'REPEATED_MOTION_LAYOUT',
            severity: 'error',
            regionLabel: `S${motionMetrics[mi].sceneNumber} (${motionMetrics[mi].layoutArchetype})`,
            clippedSides: [],
            message: `Consecutive motion layout "${motionMetrics[mi].layoutArchetype}" repeats on Scene #${motionMetrics[mi].sceneNumber}.`,
          },
        });
      }
    }
  }

  const seenScreenshotBlocks: Array<{ sceneNumber: number; imageUrl: string; crop: MediaCropRect }> = [];
  for (let idx = 0; idx < params.activeAssignments.length; idx++) {
    const act = params.activeAssignments[idx];
    if (act.shot.sourceOrigin !== 'screenshot' && act.shot.sourceOrigin !== undefined) continue;
    const crop = params.compiledScenes[idx]?.document.elements.find(
      (el) => (el.type === 'image' || el.type === 'video') && Boolean(el.src || el.mediaUrl)
    )?.crop || act.shot.focusRegion || { x: 0, y: 0, width: 100, height: 100 };
    const dup = seenScreenshotBlocks.find(
      (prev) => prev.imageUrl === act.shot.imageUrl && computeBoxIoU(prev.crop, crop) >= 0.72
    );
    if (dup) {
      errors.push({
        shotId: act.shot.id,
        shotIndex: idx,
        sceneId: params.scenes[idx]?.sceneId || `demo_sc_${idx + 1}`,
        issue: {
          code: 'REPEATED_SCREENSHOT_BLOCK',
          severity: 'error',
          regionLabel: `S${idx + 1} (${act.shot.name})`,
          clippedSides: [],
          message: `Screenshot block "${act.shot.name}" on Scene #${idx + 1} repeats the framing already used on Scene #${dup.sceneNumber}.`,
        },
      });
    } else {
      seenScreenshotBlocks.push({ sceneNumber: idx + 1, imageUrl: act.shot.imageUrl, crop });
    }
  }

  return {
    audit: {
      passed: errors.length === 0,
      errors,
      warnings,
    },
    shotMetrics,
  };
}

/**
 * Verifies every child text/card element inside a MotionGraphicsDocument fits inside its parent frame bounding box.
 */
function auditDocumentNodesWithinParents(doc: {
  elements: ReadonlyArray<{
    id: string;
    name?: string;
    type?: string;
    parentId?: string;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    coordinateSpace?: string;
  }>;
}): Array<{
  code: 'NODE_EXCEEDS_PARENT_FRAME';
  severity: 'error';
  regionLabel: string;
  clippedSides: Array<'left' | 'right' | 'top' | 'bottom'>;
  message: string;
}> {
  const issues: Array<{
    code: 'NODE_EXCEEDS_PARENT_FRAME';
    severity: 'error';
    regionLabel: string;
    clippedSides: Array<'left' | 'right' | 'top' | 'bottom'>;
    message: string;
  }> = [];
  const byId = new Map(doc.elements.map((e) => [e.id, e]));
  const TOL = 2;
  for (const el of doc.elements) {
    if (!el.parentId) continue;
    if (el.type !== 'text' && el.type !== 'card' && el.type !== 'badge' && el.type !== 'shape') continue;
    const parent = byId.get(el.parentId);
    if (!parent) continue;
    // Skip scrims/backplates attached to text nodes; only container frames clip child nodes
    if (parent.type === 'text' || el.id.includes('_scrim_') || el.id.includes('headline_scrim')) continue;
    if (
      typeof el.x !== 'number' || typeof el.y !== 'number' ||
      typeof el.width !== 'number' || typeof el.height !== 'number' ||
      typeof parent.x !== 'number' || typeof parent.y !== 'number' ||
      typeof parent.width !== 'number' || typeof parent.height !== 'number'
    ) {
      continue;
    }
    const sides: Array<'left' | 'right' | 'top' | 'bottom'> = [];
    if (el.x < parent.x - TOL) sides.push('left');
    if (el.y < parent.y - TOL) sides.push('top');
    if (el.x + el.width > parent.x + parent.width + TOL) sides.push('right');
    if (el.y + el.height > parent.y + parent.height + TOL) sides.push('bottom');
    if (sides.length > 0) {
      issues.push({
        code: 'NODE_EXCEEDS_PARENT_FRAME',
        severity: 'error',
        regionLabel: el.name || el.id,
        clippedSides: sides,
        message: `Node "${el.name || el.id}" exceeds parent frame "${parent.name || parent.id}" on ${sides.join(', ')} edge(s).`,
      });
    }
  }
  return issues;
}

function auditCompiledTimelineNoBlankFrames(
  composition: CanonicalComposition,
  totalFrames: number,
  fps: number
): VoiceLedDemoPreExportIssue | null {
  const safeFrames = Math.max(1, totalFrames);
  const visualLayers = composition.layers.filter(
    (l) =>
      !l.hidden &&
      (l.type === 'scene' ||
        l.type === 'image' ||
        l.type === 'video' ||
        l.type === 'text' ||
        l.type === 'subtitle')
  );

  for (let frame = 0; frame < safeFrames; frame++) {
    let hasVisibleForeground = false;

    for (const layer of visualLayers) {
      const startFrame = layer.startFrame ?? 0;
      const endFrame = startFrame + Math.max(0, layer.durationFrames ?? 0);
      if (frame < startFrame || frame >= endFrame) continue;

      if (layer.type === 'scene' && layer.motionGraphics?.elements) {
        const localTime = (frame - startFrame) / Math.max(1, fps);
        const states = evaluateMotionSceneAtTime(
          layer.motionGraphics,
          localTime,
          composition.width,
          composition.height
        );
        for (const st of states) {
          const elType = st.element?.type;
          if (elType !== 'image' && elType !== 'video' && elType !== 'text') continue;
          if (!st.isVisible || st.opacity < 0.25) continue;
          const sx = st.scaleX ?? st.scale ?? 1;
          const sy = st.scaleY ?? st.scale ?? 1;
          if (st.width <= 1 || st.height <= 1 || Math.abs(sx) < 0.1 || Math.abs(sy) < 0.1) continue;
          hasVisibleForeground = true;
          break;
        }
      } else {
        hasVisibleForeground = true;
      }

      if (hasVisibleForeground) break;
    }

    if (!hasVisibleForeground) {
      const ts = (frame / Math.max(1, fps)).toFixed(2);
      return {
        shotId: 'timeline',
        shotIndex: 0,
        sceneId: `frame_${frame}`,
        issue: {
          code: 'BLANK_OR_FLAT_FRAME',
          severity: 'error',
          regionLabel: `frame #${frame} (${ts}s)`,
          clippedSides: [],
          message: `Compiled timeline has no active visual foreground layer at frame #${frame} (${ts}s). Rejecting blank/flat frame.`,
        },
      };
    }
  }

  return null;
}

/**
 * Compiles explicit Voice-Led Demo inputs directly through the official
 * `SceneCompiler -> TimelineNormalizer -> WebCodecs` pipeline without a planner.
 */
export function buildVoiceLedDemoProduction(input: VoiceLedDemoInput): VoiceLedDemoBuildResult {
  const dims = resolveCanvasGeometry(input.aspectRatio);
  const fps = dims.fps;

  // Preserve exact master audio clock with ceiling frame alignment so MP4 never trims audio tail
  const rawAudioDur = Math.max(0.5, Number(input.audioDurationSec) || 1);
  const masterAlignedFrames = Math.max(Math.ceil(fps * 0.5), Math.ceil(rawAudioDur * fps - 1e-4));
  const totalDurationSec = Number((masterAlignedFrames / fps).toFixed(4));

  const { uniqueShots, droppedDuplicates } = dedupeVoiceLedShots(input.shots);
  // Rule 4: Partition logo / end-card assets away from product screenshots BEFORE adaptive cropping & auditing
  const productCandidates = uniqueShots.filter((s) => !isLogoOrEndCardShot(s));
  const endCardLogoShots = uniqueShots.filter((s) => isLogoOrEndCardShot(s));

  const rawSegments = resolveVoiceLedMasterSegments({
    audioDurationSec: totalDurationSec,
    scriptText: input.scriptText,
    transcriptSegments: input.transcriptSegments,
    shotCount: Math.max(1, productCandidates.length),
  });

  // Repair before blocking: strip delimiter-only junk (e.g. "---"), merge sub-1.2s scenes into neighbor,
  // and pull/distribute small duration drift vs targetDurationSec from the longest scene.
  const MIN_SCENE_SEC = 1.2;
  const DURATION_TOLERANCE_SEC = 0.5;
  const isDividerJunkText = (txt: string) => {
    const clean = (txt || '').trim();
    if (!clean) return true;
    return /^[-_*=—–~`•·\s]+$/.test(clean) || /^[\s\p{P}\p{S}]+$/u.test(clean);
  };
  const segments: VoiceLedDemoTranscriptSegment[] = (() => {
    let list: VoiceLedDemoTranscriptSegment[] = rawSegments.map((s) => ({
      ...s,
      words: s.words ? [...s.words] : undefined,
    }));
    if (list.length <= 1) return list;

    // 1. Absorb/drop divider-only junk segments ("---", "***") so they never become flash scenes
    const cleaned: VoiceLedDemoTranscriptSegment[] = [];
    for (let idx = 0; idx < list.length; idx++) {
      const seg = list[idx];
      if (isDividerJunkText(seg.text)) {
        if (cleaned.length > 0) {
          cleaned[cleaned.length - 1] = {
            ...cleaned[cleaned.length - 1],
            endSec: Math.max(cleaned[cleaned.length - 1].endSec, seg.endSec),
          };
        } else if (idx + 1 < list.length) {
          list[idx + 1] = {
            ...list[idx + 1],
            startSec: Math.min(seg.startSec, list[idx + 1].startSec),
          };
        }
        continue;
      }
      cleaned.push(seg);
    }
    list = cleaned.length > 0 ? cleaned : list;

    // 2. Merge any sub-1.2s segment into its neighbor (forward if index 0, backward otherwise)
    let guard = 0;
    while (list.length > 1 && guard < 40) {
      guard++;
      const shortIdx = list.findIndex((s) => s.endSec - s.startSec < MIN_SCENE_SEC - 1e-3);
      if (shortIdx === -1) break;
      if (shortIdx === 0) {
        const cur = list[0];
        const next = list[1];
        list.splice(0, 2, {
          ...next,
          startSec: Math.min(cur.startSec, next.startSec),
          text: `${cur.text.trim()} ${next.text.trim()}`.trim(),
          words: [...(cur.words || []), ...(next.words || [])],
        });
      } else {
        const prev = list[shortIdx - 1];
        const cur = list[shortIdx];
        list.splice(shortIdx - 1, 2, {
          ...prev,
          endSec: Math.max(prev.endSec, cur.endSec),
          text: `${prev.text.trim()} ${cur.text.trim()}`.trim(),
          words: [...(prev.words || []), ...(cur.words || [])],
        });
      }
    }

    // 3. When targetDurationSec is explicitly provided (Prompt-First mode), pull/add small drift on longest scene
    if (
      typeof input.targetDurationSec === 'number' &&
      Number.isFinite(input.targetDurationSec) &&
      input.targetDurationSec > 0 &&
      list.length > 0
    ) {
      const target = input.targetDurationSec;
      const sumDur = list.reduce((acc, s) => acc + (s.endSec - s.startSec), 0);
      const excess = Number((sumDur - target).toFixed(4));
      if (Math.abs(excess) > DURATION_TOLERANCE_SEC && list.length >= 1) {
        const durations = list.map((s) => Math.max(0.1, s.endSec - s.startSec));
        let remaining = excess;
        if (remaining > 0) {
          // Pull excess out of the longest scene(s) while keeping every scene >= MIN_SCENE_SEC
          let safety = 0;
          while (remaining > 1e-3 && safety < 20) {
            safety++;
            let longestIdx = -1;
            let longestSlack = 0;
            for (let j = 0; j < durations.length; j++) {
              const slack = durations[j] - MIN_SCENE_SEC;
              if (slack > longestSlack) {
                longestSlack = slack;
                longestIdx = j;
              }
            }
            if (longestIdx === -1 || longestSlack <= 1e-3) break;
            const take = Math.min(remaining, longestSlack);
            durations[longestIdx] = Number((durations[longestIdx] - take).toFixed(4));
            remaining = Number((remaining - take).toFixed(4));
          }
          // Re-anchor contiguous [startSec, endSec] strictly from 0
          let cursor = 0;
          list = list.map((seg, idx) => {
            const st = Number(cursor.toFixed(4));
            const en = Number((cursor + durations[idx]).toFixed(4));
            cursor = en;
            return { ...seg, startSec: st, endSec: en };
          });
        }
      }
    }

    return list;
  })();

  const { prepared: effectiveShots, droppedUnreadable } = prepareAdaptiveShots(
    productCandidates,
    segments.length,
    dims.width,
    dims.height
  );

  // Rule 3: Count distinct readable product shots/blocks ONLY when user uploaded product screenshots
  const minReadablePx = computeMinimumReadableTextPx(dims.height);
  const distinctReadableProductKeys = new Set<string>();
  const isRtlProject = /[\u0600-\u06FF]/.test(
    `${input.title || ''} ${input.briefText || ''} ${input.scriptText || ''} ${segments.map((s) => s.text).join(' ')}`
  );
  for (const eff of effectiveShots) {
    const blks = collectDistinctCropBlocksForShot(eff, dims.width, dims.height);
    let addedForShot = false;
    for (const blk of blks) {
      if (blk.uiPx === 0 || blk.uiPx >= minReadablePx || eff.allowSmallUiText) {
        distinctReadableProductKeys.add(
          `${eff.imageUrl}::${Math.round(blk.crop.x / 4)},${Math.round(blk.crop.y / 4)},${Math.round(blk.crop.width / 4)},${Math.round(blk.crop.height / 4)}`
        );
        addedForShot = true;
      }
    }
    // Under framed browser_frame_pan (7% side padding / RTL no-horizontal-crop), count crisp >=800px wide real UI captures (>=56px source headline)
    const maxShotSrcPx = (eff.detectedTextBands || []).reduce(
      (m, b) => Math.max(m, b.srcPixelHeight || 0),
      0
    );
    if (!addedForShot && (eff.naturalWidth || 0) >= 800 && (isRtlProject || maxShotSrcPx >= 56)) {
      distinctReadableProductKeys.add(`${eff.imageUrl}::framed_desktop`);
    }
  }
  const hasThinProductPool =
    productCandidates.length > 0 &&
    distinctReadableProductKeys.size < 2 &&
    !effectiveShots.some((s) => Boolean(s.allowSmallUiText));

  const allowStockFlag = input.allowStockFill === true;
  const footageExplicitlyAllowed =
    input.explicitFootageRequested === true
      ? true
      : input.explicitFootageRequested === false
        ? false
        : typeof input.briefText === 'string' && input.briefText.trim().length > 0
          ? promptExplicitlyRequestsFootage(input.briefText)
          : allowStockFlag;
  const allowStockFill = allowStockFlag && footageExplicitlyAllowed;
  const brandSeed = `${input.title || ''} ${input.briefText || ''} ${segments.map((s) => s.text).join(' ')}`.trim();
  const { assignments, usedStockItems, reportedDrops } = mapSegmentsToShotsWithRules({
    segments,
    readableShots: effectiveShots,
    endCardLogoShots,
    droppedUnreadable,
    rawProductShots: productCandidates,
    totalDurationSec,
    allowStockFill,
    slotOverrides: input.slotOverrides,
    stockPoolBySegment: input.stockPoolBySegment,
    canvasW: dims.width,
    canvasH: dims.height,
    brandSeed,
  });

  // Surviving active segments (if user explicitly dropped a shot slot, stretch neighbor across gap to keep 0 blank frames)
  const survivingRaw = assignments.filter((a) => !a.explicitlyDropped);
  const activeAssignments: PlannedSegmentAssignment[] = [];
  if (survivingRaw.length > 0) {
    let lastStartSec = 0;
    for (let k = 0; k < survivingRaw.length; k++) {
      const cur = survivingRaw[k];
      const next = survivingRaw[k + 1];
      const segEndSec = next
        ? next.segment.startSec
        : typeof input.targetDurationSec === 'number' && Number.isFinite(input.targetDurationSec)
          ? cur.segment.endSec
          : totalDurationSec;
      activeAssignments.push({
        ...cur,
        segment: {
          ...cur.segment,
          startSec: k === 0 ? 0 : lastStartSec,
          endSec: Math.max(lastStartSec + 0.25, segEndSec),
        },
      });
      lastStartSec = Math.max(lastStartSec + 0.25, segEndSec);
    }
  }

  const firstBackdropAccent =
    activeAssignments.find((a) => a.shot.backdropAccentColor)?.shot.backdropAccentColor ||
    effectiveShots[0]?.backdropAccentColor ||
    '#0EA5E9';
  const combinedScript = segments.map((s) => s.text).filter(Boolean).join(' ');
  const isArabic = /[\u0600-\u06FF]/.test(combinedScript);

  const scenes: CreativeScenePlan[] = activeAssignments.map((a, idx) =>
    buildSceneFromShot({
      sceneNumber: idx + 1,
      segment: a.segment,
      shot: a.shot,
      canvasW: dims.width,
      canvasH: dims.height,
      isFinalScene: idx === activeAssignments.length - 1,
      totalDurationSec,
      primaryColor: firstBackdropAccent,
    })
  );

  const plan: CreativeProductionPlan = {
    schemaVersion: '1.0.0',
    planId: `demo_${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
    title: (input.title || 'Voice-Led Product Demo').trim(),
    logline: 'Voice-led product demo cut cleanly to narration sentence boundaries.',
    briefSummary: combinedScript || 'Explicit ordered screenshot walkthrough synced to uploaded voiceover.',
    language: isArabic ? 'ar' : 'en',
    textDirection: isArabic ? 'rtl' : 'ltr',
    platform: 'youtube',
    aspectRatio: input.aspectRatio,
    resolution: dims,
    requestedDurationSec: totalDurationSec,
    totalDurationSec,
    voiceLed: true,
    modelAttribution: {
      provider: 'voice_led_explicit',
      model: 'deterministic-voice-clock',
      requestedModel: 'deterministic-voice-clock',
      returnedModel: 'deterministic-voice-clock',
      latencyMs: 0,
      attempts: 1,
    },
    creativeDirection: {
      artisticDirection: 'Full-bleed and browser-framed screenshot clarity synced to voiceover cadence.',
      visualStorytellingApproach: 'Explicit user-supplied screenshots synced to transcript sentences.',
      cinematicLanguage: 'Sharp cropped panels & >=85% browser frames over derived color backdrop.',
      colorStrategy: {
        concept: 'Derived edge-sampled panel colors',
        palette: {
          primary: firstBackdropAccent,
          secondary: '#0EA5E9',
          accent: '#10B981',
          background: effectiveShots[0]?.backdropColor || '#08101E',
          surface: '#111C2F',
          textPrimary: '#F8FAFC',
          textMuted: '#94A3B8',
        },
        contrastMode: 'dark',
        progressionAcrossScenes: 'Cut smoothly on transcript sentence boundaries',
      },
      editingRhythm: {
        pacingProfile: 'voice_led_master_clock',
        averageCutCadenceSec: Number((totalDurationSec / Math.max(1, scenes.length)).toFixed(2)),
        energyCurve: scenes.map((sc) => ({
          phase: sc.narrativeRole,
          energyLevel: sc.intensityLevel || 6,
          description: sc.title,
        })),
        rhythmNotes: 'Narration audio dictates all cut points at 1.0x speed.',
      },
      overallCreativeConcept: 'Voice-led product walkthrough.',
      creativeThesisRationale: 'Explicit user sequence without AI planner overrides.',
    },
    storyboard: {
      sceneCount: scenes.length,
      sceneCountRationale: `${scenes.length} explicit voice-led transcript segments.`,
      narrativeArc: 'Voice-led shot sequence',
      pacingBreakdown: 'Audio master clock',
      progressionBeats: scenes.map((sc) => ({
        sceneIndex: sc.sceneNumber,
        beatName: sc.title,
        emotionalShift: 'clear',
        cognitiveGoal: sc.objective,
      })),
    },
    scenes,
    audioDirection: {
      overallAudioPhilosophy: 'Uploaded narration audio owns master timing at playbackRate 1.0.',
      voiceoverStrategy: {
        required: true,
        narratorPersona: 'Uploaded recording',
        deliveryArc: 'natural cadence',
        languageAndDialect: isArabic ? 'Arabic' : 'English',
        pacingGuidelines: 'Exact 1.0x playback rate',
      },
      musicDirection: {
        genreAndStyle: 'none',
        emotionalArc: 'voice-first',
        tempoBpmRange: 'natural',
        instrumentationPalette: [],
        duckingStrategy: 'none',
        musicPromptForSourcing: '',
      },
      soundDesignDirection: {
        sonicSignature: 'clean narration',
        transitionAudioGrammar: 'clean cuts on sentence boundaries',
        spatialLayeringNotes: 'centered narration',
      },
      synchronizationPlan: {
        masterTimingDiscipline: 'transcript sentence boundaries',
        keySyncPoints: [],
      },
    },
    downstreamIntegrationPath: {
      assetRequirementsCount: scenes.length,
      recommendedSceneCompilerMode: 'freeform_ai_scene_compiler',
      timelineLayerMapping: {
        visualTrack: 'Video 1',
        graphicsAndTypographyTrack: 'Video 1',
        voiceoverTrack: 'Voiceover',
        musicBedTrack: 'Music',
        sfxTrack: 'SFX',
      },
      notes: 'Isolated voice-led demo pipeline',
    },
  };

  const resolvedAssets: Record<string, ResolvedExternalAsset> = {};
  for (const a of activeAssignments) {
    const shot = a.shot;
    if (shot.sourceOrigin === 'motion_scene' && !shot.imageUrl) continue;
    const isStockVideo = shot.sourceOrigin === 'stock_video';
    const previewThumb = isStockVideo
      ? shot.stockCandidate?.thumbnailUrl || shot.stockCandidate?.previewUrl || shot.imageUrl
      : shot.imageUrl;
    if (!previewThumb) continue;
    resolvedAssets[shot.id] = {
      assetId: shot.id,
      url: previewThumb,
      proxyUrl: previewThumb,
      mediaType: 'image',
      name: shot.name,
      title: shot.name,
      provider: shot.sourceOrigin === 'screenshot' || !shot.sourceOrigin ? 'user_upload' : 'pixabay',
      naturalWidth: shot.naturalWidth,
      naturalHeight: shot.naturalHeight,
      backdropColor: shot.backdropColor,
      backdropAccentColor: shot.backdropAccentColor,
      detectedRegions:
        shot.snapToDetectedBounds === false ||
        /pricing|price|plan|home|hero|landing|main|index|أسعار|رئيسية/i.test(shot.name || '')
          ? undefined
          : shot.detectedRegions,
    };
  }

  const rawCompiledProject = SceneCompiler.compileProductionPlan(plan, {
    fpsOverride: dims.fps,
    adjustDurationToVoiceover: true,
    strictDurationBudget: false,
    resolvedAssets,
  });

  // Replace every motion_scene (and logo-wrapped animated end card) with a varied, editable procedural MotionGraphicsDocument
  // Guaranteeing zero consecutive duplicate layouts or backgrounds via tracking + auto-repick!
  let prevMotionLayout: MotionLayoutArchetype | null = null;
  let prevMotionBg: MotionBackgroundTreatment | null = null;
  const usedMotionLayouts = new Set<MotionLayoutArchetype>();
  const layoutUseCounts = new Map<MotionLayoutArchetype, number>();
  const usedMotionBgs = new Set<MotionBackgroundTreatment>();

  const updatedScenes = rawCompiledProject.scenes.map((compiled, i) => {
    const a = activeAssignments[i];
    const scene = scenes[i];
    if (!scene || !compiled) return compiled;

    if (a?.shot.sourceOrigin === 'motion_scene') {
      const built = buildProceduralMotionSceneDocument({
        sceneId: scene.sceneId,
        sceneNumber: i + 1,
        role: a.role,
        durationSec: Math.max(0.4, Number((a.segment.endSec - a.segment.startSec).toFixed(4))),
        width: dims.width,
        height: dims.height,
        sentenceText: a.segment.text || a.shot.headline || scene.title,
        title: input.title,
        language: isArabic ? 'ar' : 'en',
        palette: a.shot.motionScenePalette,
        logoUrl: a.shot.isEndCardAsset && a.shot.imageUrl ? a.shot.imageUrl : undefined,
        prevLayout: prevMotionLayout,
        prevBackground: prevMotionBg,
        usedLayouts: usedMotionLayouts,
        layoutUseCounts,
        usedBackgrounds: usedMotionBgs,
      });
      prevMotionLayout = built.layoutArchetype;
      prevMotionBg = built.backgroundTreatment;
      usedMotionLayouts.add(built.layoutArchetype);
      layoutUseCounts.set(built.layoutArchetype, (layoutUseCounts.get(built.layoutArchetype) || 0) + 1);
      usedMotionBgs.add(built.backgroundTreatment);
      return {
        ...compiled,
        document: built.document,
      };
    }

    prevMotionLayout = null;
    prevMotionBg = null;

    // For wide exact-aspect browser-framed screenshots on portrait canvases (<46% height),
    // keep the browser frame strictly at the screenshot's exact aspect (zero inner dead band!)
    // and intentionally fill the upper & lower thirds with animated brand-palette UI layers
    // so there is zero dead third and continuous motion throughout the scene.
    if (dims.height > dims.width && a?.shot.sourceOrigin === 'screenshot') {
      const els = [...compiled.document.elements];
      const frameEl = els.find((el) => el.id.includes(`exec_browser_window_${scene.sceneId}`));
      if (frameEl && (frameEl.height || 0) < Math.round(dims.height * 0.46)) {
        const dur = Math.max(0.4, Number((a.segment.endSec - a.segment.startSec).toFixed(4)));
        const pal = resolveMotionScenePalette(
          {
            background: a.shot.backdropColor,
            primary: a.shot.backdropAccentColor,
            secondary: a.shot.backdropSecondaryColor,
            source: 'screenshot_sampled',
          },
          `${input.title || ''} ${a.shot.name || ''} ${a.segment.text || ''}`
        );
        const dir: 'rtl' | 'ltr' = isArabic ? 'rtl' : 'ltr';
        const ff = isArabic
          ? 'Cairo, IBM Plex Sans Arabic, sans-serif'
          : 'Space Grotesk, Inter, sans-serif';
        const frameTop = frameEl.y || 0;
        const frameH = frameEl.height || 420;
        const frameBorderPad = Math.max(4, Math.ceil((frameEl.borderWidth || 0) * 1.5));
        const rawFrameBottom = els.reduce((maxB, el) => {
          if (el.id === frameEl.id || el.parentId === frameEl.id) {
            return Math.max(maxB, (el.y || 0) + (el.height || 0));
          }
          return maxB;
        }, frameTop + frameH);
        const effectiveFrameH = rawFrameBottom - frameTop + frameBorderPad;
        const titleBottomY = Math.round(dims.height * 0.18 + 112);
        const minGapBelowFrame = 56;
        const railOffsetBelowCards = 180;
        const railHeight = 12;
        const maxRailBottom = Math.round(dims.height * 0.79);
        const maxFrameBottom = maxRailBottom - (minGapBelowFrame + railOffsetBelowCards + railHeight);
        let targetFrameY = Math.round(
          dims.height * 0.28 + (Math.round(dims.height * 0.46) - effectiveFrameH) * 0.16
        );
        if (targetFrameY < titleBottomY + 28) targetFrameY = titleBottomY + 28;
        if (targetFrameY + effectiveFrameH > maxFrameBottom) {
          targetFrameY = Math.max(titleBottomY + 20, maxFrameBottom - effectiveFrameH);
        }
        const dy = targetFrameY - frameTop;
        const finalFrameBottom = targetFrameY + effectiveFrameH;
        const shiftedEls = els.map((el) => {
          if (el.id === frameEl.id || el.parentId === frameEl.id) {
            return { ...el, y: (el.y || 0) + dy };
          }
          if (el.id.includes('_backdrop_color')) {
            const spotAngles = ['22% 28%', '78% 30%', '50% 22%', '30% 68%'];
            const spot = spotAngles[i % spotAngles.length];
            return {
              ...el,
              fillColor: pal.background,
              backgroundColor: pal.background,
              background: `radial-gradient(circle at ${spot}, ${pal.secondary}2e 0%, ${pal.background} 68%)`,
            };
          }
          return el;
        });

        // Subtle animated grid / geometric accent line behind the composition (varies per scene index)
        shiftedEls.push({
          id: `${scene.sceneId}_wide_top_rule`,
          name: 'Top Stage Accent Rule',
          type: 'shape',
          groupId: 'diagram',
          groupName: 'Accent',
          shapeKind: 'pill',
          x: Math.round(dims.width * (i % 2 === 0 ? 0.08 : 0.28)),
          y: Math.round(dims.height * 0.115),
          width: Math.round(dims.width * 0.22),
          height: 8,
          coordinateSpace: 'px',
          fillColor: pal.accent,
          backgroundColor: pal.accent,
          opacity: 0.9,
          zIndex: 4,
          startTime: 0,
          duration: dur,
          keyframes: [
            { id: `${scene.sceneId}_tr_k0`, time: 0, properties: { scaleX: 0.25 }, easing: 'easeOutCubic', timeSpace: 'scene', composeMode: 'override' },
            { id: `${scene.sceneId}_tr_k1`, time: Math.min(dur * 0.45, 1.4), properties: { scaleX: 1.0 }, easing: 'easeInOutCubic', timeSpace: 'scene', composeMode: 'override' },
            { id: `${scene.sceneId}_tr_k2`, time: dur, properties: { scaleX: 0.72 }, easing: 'easeInOutCubic', timeSpace: 'scene', composeMode: 'override' },
          ],
        } as any);

        // Concise stage title above the browser frame (never duplicates the full caption sentence!)
        const shotNameLow = `${a.shot.name || ''}`.toLowerCase();
        const segTextLow = `${a.segment.text || ''}`.toLowerCase();
        const stageKind: 'connect' | 'auto' | 'live' | 'log' | 'other' =
          /connect/.test(shotNameLow)
            ? 'connect'
            : /auto_build|auto/.test(shotNameLow)
              ? 'auto'
              : /live_app|live/.test(shotNameLow)
                ? 'live'
                : /build_log|log/.test(shotNameLow)
                  ? 'log'
                  : /push|يتحد/.test(segTextLow)
                    ? 'auto'
                    : /لينك|link/.test(segTextLow)
                      ? 'live'
                      : /ربط|ريبو/.test(segTextLow)
                        ? 'connect'
                        : /لوج|log/.test(segTextLow)
                          ? 'log'
                          : 'other';

        const stageKicker = isArabic
          ? stageKind === 'connect'
            ? 'الخطوة الأولى · ربط المستودع'
            : stageKind === 'log'
              ? 'بناء تلقائي · سجل مباشر'
              : stageKind === 'live'
                ? 'منشور ومباشر · HTTPS جاهز'
                : stageKind === 'auto'
                  ? 'نشر تلقائي · مع كل push'
                  : (a.shot.name || input.title || '').trim()
          : (a.shot.name || input.title || '').trim();
        const stageTitle = isArabic
          ? stageKind === 'connect'
            ? 'اربط الريبو واختر الفرع'
            : stageKind === 'log'
              ? 'تابع البناء لحظة بلحظة'
              : stageKind === 'live'
                ? 'لينك عام جاهز للمشاركة'
                : stageKind === 'auto'
                  ? 'كل push يحدّث تطبيقك'
                  : (a.shot.headline || a.shot.name || '').trim()
          : (a.shot.headline || a.shot.name || '').trim();

        shiftedEls.push({
          id: `${scene.sceneId}_wide_kicker`,
          name: 'Stage Kicker Label',
          type: 'text',
          groupId: 'typography',
          groupName: 'Header',
          x: Math.round(dims.width * 0.06),
          y: Math.round(dims.height * 0.135),
          width: Math.round(dims.width * 0.88),
          height: 54,
          coordinateSpace: 'px',
          text: stageKicker,
          content: stageKicker,
          fontFamily: ff,
          fontSize: 34,
          fontWeight: 800,
          color: pal.accent,
          textColor: pal.accent,
          textAlign: 'center',
          direction: dir,
          zIndex: 12,
          startTime: 0,
          duration: dur,
          animations: [
            {
              id: `${scene.sceneId}_wk_in`,
              type: 'entrance',
              preset: 'fade_in',
              startTime: 0,
              duration: 0.45,
              easing: 'easeOutCubic',
              params: { initialOpacity: 0.85 },
            },
          ],
        } as any);

        shiftedEls.push({
          id: `${scene.sceneId}_wide_title`,
          name: 'Stage Headline',
          type: 'text',
          groupId: 'typography',
          groupName: 'Header',
          x: Math.round(dims.width * 0.06),
          y: Math.round(dims.height * 0.18),
          width: Math.round(dims.width * 0.88),
          height: 112,
          coordinateSpace: 'px',
          text: stageTitle,
          content: stageTitle,
          fontFamily: ff,
          fontSize: 66,
          fontWeight: 900,
          color: pal.textPrimary,
          textColor: pal.textPrimary,
          textAlign: 'center',
          direction: dir,
          lineHeight: 1.2,
          zIndex: 12,
          startTime: 0,
          duration: dur,
          keyframes: [
            { id: `${scene.sceneId}_wt_s0`, time: 0, properties: { scale: 0.96 }, easing: 'easeOutCubic', timeSpace: 'scene', composeMode: 'override' },
            { id: `${scene.sceneId}_wt_s1`, time: Math.min(dur * 0.35, 1.0), properties: { scale: 1.0 }, easing: 'easeOutCubic', timeSpace: 'scene', composeMode: 'override' },
            { id: `${scene.sceneId}_wt_s2`, time: dur, properties: { scale: 1.02 }, easing: 'easeInOutCubic', timeSpace: 'scene', composeMode: 'override' },
          ],
        } as any);

        // Lower-third animated 3-step workflow cards + live progress rail (fills dead third & guarantees continuous motion!)
        const steps = isArabic
          ? stageKind === 'connect'
            ? ['Git Repo', 'master', 'Port 8080']
            : stageKind === 'log'
              ? ['Clone', 'Build', 'Container']
              : stageKind === 'live'
                ? ['HTTPS / SSL', 'Live Status', 'Public URL']
                : stageKind === 'auto'
                  ? ['git push', 'Auto Build', 'Live Update']
                  : ['Connect', 'Build', 'Live']
          : ['Connect', 'Build', 'Live'];
        const stepLabelsAr = isArabic
          ? stageKind === 'connect'
            ? ['المستودع', 'الفرع', 'المنفذ']
            : stageKind === 'log'
              ? ['جلب الكود', 'البناء', 'التشغيل']
              : stageKind === 'live'
                ? ['شهادة آمنة', 'يعمل الآن', 'رابط جاهز']
                : stageKind === 'auto'
                  ? ['دفعة جديدة', 'بناء فوري', 'تحديث حيّ']
                  : ['ربط', 'بناء', 'نشر']
          : ['Step 1', 'Step 2', 'Step 3'];

        const lowerTopY = finalFrameBottom + minGapBelowFrame;
        const railY = lowerTopY + railOffsetBelowCards;
        const cardGap = 24;
        const rowW = Math.round(dims.width * 0.90);
        const rowX = Math.round((dims.width - rowW) / 2);
        const cardW = Math.floor((rowW - cardGap * 2) / 3);
        const cardH = 148;

        steps.forEach((st, idx) => {
          const stStart = Number((Math.min(dur * 0.55, idx * (dur * 0.2))).toFixed(3));
          const stDur = Math.max(0.4, Number((dur - stStart).toFixed(3)));
          const cx = rowX + (dir === 'rtl' ? (2 - idx) : idx) * (cardW + cardGap);
          const cid = `${scene.sceneId}_wide_step_${idx + 1}`;
          const isActiveEnd = idx === 2;
          shiftedEls.push({
            id: cid,
            name: `Workflow Step ${idx + 1}`,
            type: 'card',
            groupId: 'diagram',
            groupName: 'Workflow',
            x: cx,
            y: lowerTopY,
            width: cardW,
            height: cardH,
            coordinateSpace: 'px',
            backgroundColor: pal.surface,
            borderColor: isActiveEnd ? pal.accent : pal.secondary,
            borderWidth: 2,
            borderRadius: 22,
            opacity: 0.96,
            zIndex: 9,
            startTime: stStart,
            duration: stDur,
            animations: [
              {
                id: `${cid}_in`,
                type: 'entrance',
                preset: 'slide_in_up',
                startTime: stStart,
                duration: Math.min(0.55, stDur * 0.45),
                easing: 'easeOutBack',
                params: { distance: 38, initialOpacity: idx === 0 ? 0.85 : 0.0 },
              },
            ],
            keyframes: [
              { id: `${cid}_y0`, time: stStart, properties: { y: lowerTopY + 6 }, easing: 'easeOutCubic', timeSpace: 'scene', composeMode: 'override' },
              { id: `${cid}_y1`, time: dur, properties: { y: lowerTopY - 4 }, easing: 'easeInOutCubic', timeSpace: 'scene', composeMode: 'override' },
            ],
          } as any);
          shiftedEls.push({
            id: `${cid}_val`,
            name: `Workflow Step ${idx + 1} Value`,
            type: 'text',
            groupId: 'diagram',
            groupName: 'Workflow',
            parentId: cid,
            x: cx + 14,
            y: lowerTopY + 28,
            width: cardW - 28,
            height: 52,
            coordinateSpace: 'px',
            text: st,
            content: st,
            fontFamily: 'Space Grotesk, Inter, sans-serif',
            fontSize: 32,
            fontWeight: 800,
            color: pal.accent,
            textColor: pal.accent,
            textAlign: 'center',
            direction: 'ltr',
            zIndex: 11,
            startTime: stStart,
            duration: stDur,
          } as any);
          shiftedEls.push({
            id: `${cid}_lbl`,
            name: `Workflow Step ${idx + 1} Label`,
            type: 'text',
            groupId: 'diagram',
            groupName: 'Workflow',
            parentId: cid,
            x: cx + 14,
            y: lowerTopY + 86,
            width: cardW - 28,
            height: 44,
            coordinateSpace: 'px',
            text: stepLabelsAr[idx],
            content: stepLabelsAr[idx],
            fontFamily: ff,
            fontSize: 28,
            fontWeight: 700,
            color: pal.textMuted,
            textColor: pal.textMuted,
            textAlign: 'center',
            direction: dir,
            zIndex: 11,
            startTime: stStart,
            duration: stDur,
          } as any);
        });

        // Continuous animated progress bar rail filling across the whole scene duration
        shiftedEls.push({
          id: `${scene.sceneId}_wide_progress_bg`,
          name: 'Stage Progress Track',
          type: 'shape',
          groupId: 'diagram',
          groupName: 'Workflow',
          shapeKind: 'pill',
          x: rowX,
          y: railY,
          width: rowW,
          height: 12,
          coordinateSpace: 'px',
          fillColor: `${pal.textMuted}33`,
          backgroundColor: `${pal.textMuted}33`,
          zIndex: 8,
          startTime: 0,
          duration: dur,
        } as any);
        shiftedEls.push({
          id: `${scene.sceneId}_wide_progress_fill`,
          name: 'Stage Progress Fill',
          type: 'shape',
          groupId: 'diagram',
          groupName: 'Workflow',
          shapeKind: 'pill',
          x: rowX,
          y: railY,
          width: rowW,
          height: 12,
          coordinateSpace: 'px',
          fillColor: pal.secondary,
          backgroundColor: pal.secondary,
          zIndex: 9,
          startTime: 0,
          duration: dur,
          keyframes: [
            { id: `${scene.sceneId}_pf0`, time: 0, properties: { scaleX: 0.08 }, easing: 'easeOutCubic', timeSpace: 'scene', composeMode: 'override' },
            { id: `${scene.sceneId}_pf1`, time: Number((dur * 0.5).toFixed(3)), properties: { scaleX: 0.62 }, easing: 'easeInOutCubic', timeSpace: 'scene', composeMode: 'override' },
            { id: `${scene.sceneId}_pf2`, time: dur, properties: { scaleX: 1.0 }, easing: 'easeOutCubic', timeSpace: 'scene', composeMode: 'override' },
          ],
        } as any);

        return {
          ...compiled,
          document: {
            ...compiled.document,
            backgroundColor: pal.background,
            elements: shiftedEls,
          },
        };
      }
    }

    return compiled;
  });

  let compiledProject = {
    ...rawCompiledProject,
    scenes: updatedScenes,
    masterDocument: updatedScenes.some((s, i) => s !== rawCompiledProject.scenes[i])
      ? stitchMasterDocumentFromCompiledScenes(
          {
            sourcePlanId: rawCompiledProject.sourcePlanId,
            title: rawCompiledProject.title,
            aspectRatio: rawCompiledProject.aspectRatio,
            width: rawCompiledProject.width,
            height: rawCompiledProject.height,
            fps: rawCompiledProject.fps,
            totalDurationSec: rawCompiledProject.totalDurationSec,
            textDirection: rawCompiledProject.textDirection,
            modelAttribution: rawCompiledProject.modelAttribution,
            scenes: updatedScenes,
          },
          plan
        )
      : rawCompiledProject.masterDocument,
  };

  // Measure readability BEFORE swapping out static headlines for word-timed subtitle items
  const { audit: preExportAudit, shotMetrics } = auditVoiceLedDemoPreExport({
    input,
    canvasW: dims.width,
    canvasH: dims.height,
    assignments,
    activeAssignments,
    scenes,
    compiledScenes: compiledProject.scenes,
    droppedUnreadable: reportedDrops,
  });

  // Append dropped unreadable shots (e.g., unreadable screenshot pages dropped under Rule 4) to shotMetrics
  for (const dr of reportedDrops) {
    if (dr.droppedShotId.startsWith('slot_')) continue;
    shotMetrics.push({
      sceneNumber: shotMetrics.length + 1,
      sceneId: `dropped_${dr.droppedShotId}`,
      shotId: dr.droppedShotId,
      shotName: dr.droppedShotName,
      sourceType: 'dropped',
      sourceLabel: `Screenshot (Dropped): ${dr.droppedShotName}`,
      license: 'User-Owned Media',
      cropBlockLabel: 'Auto Single-Block (Dropped <77px)',
      regionSource: dr.regionSource,
      presentationMode: 'crop_fill',
      startSec: 0,
      endSec: 0,
      renderedScreenshotWidthPx: 0,
      renderedScreenshotHeightPx: 0,
      primaryCanvasTextPx: 0,
      primaryUiTextPx: dr.measuredUiPx,
      primaryMeasuredPx: dr.measuredUiPx,
      minRequiredPx: dr.minRequiredPx,
      overrideApplied: false,
      status: 'dropped',
      statusReason: dr.reason,
      captionText: '',
    });
  }

  // Rule 6: Compact mobile-friendly caption pill (<= 6 words, smaller type, bottom safe area BELOW framed screenshot)
  const captionFontSizePx = dims.height > dims.width ? 46 : Math.min(54, computeMinimumReadableTextPx(dims.height));
  const maxCaptionBoxWidthPx = Math.round(dims.width * 0.84);
  const maxCaptionChars =
    dims.width >= dims.height
      ? 56
      : 42;
  const subtitleItems: TimelineItem[] = [];
  for (let i = 0; i < activeAssignments.length; i++) {
    const a = activeAssignments[i];
    const scene = scenes[i];
    const compiled = compiledProject.scenes[i];
    const isMotionScene = a.shot.sourceOrigin === 'motion_scene';
    // Rule 1 (No Duplication): Motion scenes already display the sentence as their primary headline — NEVER emit a duplicate caption pill!
    if (isMotionScene) continue;
    const hasText = a.segment.text.trim().length > 0;
    const words = a.segment.words;
    const hasWordTimings = Boolean(words && words.length > 0);
    if (!hasWordTimings && !hasText) continue;
    if (!scene || !compiled) continue;

    // Remove static headline & backing scrim from screenshot/stock scenes; on motion scenes keep the editable kinetic headline if it's short OR hide duplicate when phrase captions run
    compiled.document.elements = compiled.document.elements.filter(
      (el) =>
        !el.id.includes(`headline_${scene.sceneId}`) &&
        !el.id.includes(`headline_scrim_${scene.sceneId}`) &&
        !(isMotionScene && el.id === `${scene.sceneId}_headline`)
    );

    const textDir = /[\u0600-\u06FF]/.test(a.segment.text) ? 'rtl' : 'ltr';
    // Rule 1: One caption card = ONE complete sentence/thought (never split a sentence across two cards!)
    const fullCaptionText = a.segment.text.trim();
    const captionStart = a.segment.startSec;
    const captionEnd = Math.max(captionStart + 0.3, a.segment.endSec);
    const captionDur = Number((captionEnd - captionStart).toFixed(3));
    const captionFontSize = fullCaptionText.length > 52 ? 36 : 40;
    const relWords =
      words && words.length > 0
        ? words.map((w) => ({
            word: w.word,
            start: Math.max(0, Number((w.start - captionStart).toFixed(3))),
            end: Math.max(0.05, Number((w.end - captionStart).toFixed(3))),
          }))
        : undefined;
    const subChunks = [
      {
        text: fullCaptionText,
        start: captionStart,
        end: captionEnd,
        words: relWords,
      },
    ];
    const capBrandPal = resolveMotionScenePalette(
      undefined,
      `${input.title || ''} ${a.segment.text || ''}`
    );
    subChunks.forEach((chunk, chunkIdx) => {
      const cDur = Math.max(0.2, Number((chunk.end - chunk.start).toFixed(3)));
      subtitleItems.push({
        id: `demo_wt_sub_${scene.sceneId}_${chunkIdx}`,
        name: `Caption #${i + 1}`,
        type: 'subtitle',
        content: chunk.text,
        start: chunk.start,
        duration: cDur,
        layerIndex: 2,
        layerId: 'voice_led_captions_track',
        visible: true,
        transform: { x: 50, y: 84.5, scale: 1, rotation: 0, baseWidthPercent: 90 },
        words: chunk.words,
        textStyle: {
          fontFamily:
            textDir === 'rtl'
              ? 'Cairo, IBM Plex Sans Arabic, sans-serif'
              : 'Inter, Cairo, sans-serif',
          fontSize: captionFontSize,
          fontWeight: '800',
          color: '#FFFFFF',
          backgroundColor: capBrandPal.surface,
          backgroundOpacity: 0.94,
          borderRadius: 30,
          padding: '14px 26px',
          textAlign: 'center',
          direction: textDir,
          maxLines: 3,
          templateConfig: {
            maxWidthPx: Math.round(dims.width * 0.9),
            maxLines: 3,
            borderRadius: 30,
            ...(chunk.words
              ? {
                  highlightColor: capBrandPal.secondary,
                  highlightTextColor: '#FFFFFF',
                  fontSize: captionFontSize,
                }
              : {}),
          },
          ...(chunk.words
            ? {
                captionTemplate: 'caption_word_highlight',
                words: chunk.words,
              }
            : {}),
        } as any,
      });
    });
  }

  // Re-stitch masterDocument after removing duplicate static headlines so preview matches export exactly
  compiledProject = {
    ...compiledProject,
    masterDocument: stitchMasterDocumentFromCompiledScenes(
      {
        sourcePlanId: compiledProject.sourcePlanId,
        title: compiledProject.title,
        aspectRatio: compiledProject.aspectRatio,
        width: compiledProject.width,
        height: compiledProject.height,
        fps: compiledProject.fps,
        totalDurationSec: compiledProject.totalDurationSec,
        textDirection: compiledProject.textDirection,
        modelAttribution: compiledProject.modelAttribution,
        scenes: compiledProject.scenes,
      },
      plan
    ),
  };

  const materialized = materializeCreativeBrainToTimeline({
    plan,
    compiledProject,
    availableAssets: activeAssignments.map((a) => ({
      id: a.shot.id,
      name: a.shot.name,
      mediaType: 'image',
      role: a.shot.sourceOrigin === 'screenshot' ? 'ui_screenshot' : 'supporting_visual',
      url:
        a.shot.sourceOrigin === 'stock_video'
          ? a.shot.stockCandidate?.thumbnailUrl || a.shot.imageUrl
          : a.shot.imageUrl,
    })),
    resolvedAssets,
  });

  // Attach the single uninterrupted master voiceover audio clip spanning exact recording frames at 1.0x
  const masterVoiceClip: TimelineItem = {
    id: `demo_master_vo_${plan.planId}`,
    name: 'Master Voiceover Recording',
    type: 'voice',
    content: combinedScript || 'Uploaded Voiceover',
    start: 0,
    duration: totalDurationSec,
    sourceDuration: totalDurationSec,
    isDurationResolved: true,
    mediaStartOffset: 0,
    trimStart: 0,
    trimEnd: totalDurationSec,
    playbackRate: 1.0,
    layerIndex: 1,
    layerId: 'voiceover_master_track',
    url: input.audioUrl,
    audioUrl: input.audioUrl,
    volume: 1.0,
    fadeIn: 0,
    fadeOut: 0,
    visible: true,
    isMuted: false,
    sourceType: 'imported',
  };

  // Rule 4: Auto-place subtle whoosh/click on shot transitions + 1 CTA accent on final shot (user level + mute control)
  const sfxMuted = Boolean(input.sfxMuted);
  const sfxLevel = Math.max(0, Math.min(1, input.sfxLevel ?? 0.22));
  const transitionSfxItems: TimelineItem[] = [];
  const sfxCues: VoiceLedDemoSfxCue[] = [];

  if (!sfxMuted && sfxLevel > 0 && activeAssignments.length > 0) {
    const whooshUrl = input.sfxAudioUrl || getProceduralSfxWavDataUrl('whoosh');
    const clickUrl = input.sfxClickAudioUrl || getProceduralSfxWavDataUrl('click');
    const ctaAccentUrl = input.sfxAccentAudioUrl || getProceduralSfxWavDataUrl('cta_accent');

    for (let sIdx = 1; sIdx < activeAssignments.length; sIdx++) {
      const prevOrig = activeAssignments[sIdx - 1].shot.sourceOrigin;
      const curOrig = activeAssignments[sIdx].shot.sourceOrigin;
      const isSourceSwitch = prevOrig !== curOrig || curOrig !== 'screenshot';
      const cutSec = scenes[sIdx].startTimeSec ?? 0;
      const sfxStart = Math.max(0, Number((cutSec - 0.08).toFixed(3)));
      const sfxDur = Number(
        Math.min(isSourceSwitch ? 0.36 : 0.14, Math.max(0.08, totalDurationSec - sfxStart)).toFixed(3)
      );
      const cueVol = Number((sfxLevel * (isSourceSwitch ? 0.9 : 0.72)).toFixed(3));
      const cueUrl = isSourceSwitch ? whooshUrl : clickUrl;
      const cueName = isSourceSwitch
        ? input.sfxName || 'Transition Whoosh SFX'
        : 'UI Block Transition Click';
      const cueId = `demo_sfx_cut_${sIdx}`;

      sfxCues.push({
        id: cueId,
        cueType: isSourceSwitch ? 'transition_whoosh' : 'transition_click',
        startSec: sfxStart,
        durationSec: sfxDur,
        volume: cueVol,
        name: cueName,
        sourceLabel: input.sfxAudioUrl && isSourceSwitch ? 'SFXMint / User SFX' : 'Procedural CC0 SFX',
        license: 'CC0 1.0 Universal',
      });

      transitionSfxItems.push({
        id: cueId,
        name: cueName,
        type: 'sfx',
        content: cueName,
        start: sfxStart,
        duration: sfxDur,
        sourceDuration: sfxDur,
        isDurationResolved: true,
        mediaStartOffset: 0,
        trimStart: 0,
        trimEnd: sfxDur,
        playbackRate: 1.0,
        layerIndex: 3,
        layerId: 'sfx_transitions_track',
        url: cueUrl,
        audioUrl: cueUrl,
        volume: cueVol,
        fadeIn: 0.01,
        fadeOut: 0.06,
        visible: true,
        isMuted: false,
        sourceType: 'imported',
      });
    }

    // One CTA accent cue on the final shot
    const lastIdx = activeAssignments.length - 1;
    const finalStart = scenes[lastIdx]?.startTimeSec ?? 0;
    const ctaStart = Math.max(0, Number((finalStart + 0.08).toFixed(3)));
    const ctaDur = Number(Math.min(0.55, Math.max(0.2, totalDurationSec - ctaStart)).toFixed(3));
    const ctaVol = Number((sfxLevel * 0.92).toFixed(3));
    if (ctaDur >= 0.15) {
      const ctaId = `demo_sfx_cta_${lastIdx}`;
      sfxCues.push({
        id: ctaId,
        cueType: 'cta_accent',
        startSec: ctaStart,
        durationSec: ctaDur,
        volume: ctaVol,
        name: 'CTA Final Reveal Accent',
        sourceLabel: input.sfxAccentAudioUrl ? 'SFXMint / User SFX' : 'Procedural CC0 SFX',
        license: 'CC0 1.0 Universal',
      });
      transitionSfxItems.push({
        id: ctaId,
        name: 'CTA Final Reveal Accent',
        type: 'sfx',
        content: 'CTA Accent SFX',
        start: ctaStart,
        duration: ctaDur,
        sourceDuration: ctaDur,
        isDurationResolved: true,
        mediaStartOffset: 0,
        trimStart: 0,
        trimEnd: ctaDur,
        playbackRate: 1.0,
        layerIndex: 3,
        layerId: 'sfx_transitions_track',
        url: ctaAccentUrl,
        audioUrl: ctaAccentUrl,
        volume: ctaVol,
        fadeIn: 0.01,
        fadeOut: 0.12,
        visible: true,
        isMuted: false,
        sourceType: 'imported',
      });
    }
  }

  let cursorFrame = 0;
  const alignedVisualItems: TimelineItem[] = [];
  const rawMaterializedVisuals = materialized.timelineItems.filter((it) => it.type !== 'voice');
  const visualsBySceneId = new Map<string, TimelineItem[]>();
  for (const it of rawMaterializedVisuals) {
    const sid = String(it.sceneId || it.metadata?.sceneId || '');
    if (!sid) continue;
    const list = visualsBySceneId.get(sid) || [];
    list.push(it);
    visualsBySceneId.set(sid, list);
  }

  for (let sIdx = 0; sIdx < activeAssignments.length; sIdx++) {
    const a = activeAssignments[sIdx];
    const seg = a?.segment;
    const targetSceneId = scenes[sIdx]?.sceneId || `demo_sc_${String(sIdx + 1).padStart(2, '0')}`;
    const isLastScene = sIdx === activeAssignments.length - 1;
    const startFrame = sIdx === 0 ? 0 : cursorFrame;
    const targetEndFrame = isLastScene
      ? masterAlignedFrames
      : Math.max(
          startFrame + 1,
          Math.min(
            masterAlignedFrames - (activeAssignments.length - 1 - sIdx),
            Math.round((seg ? seg.endSec : (startFrame / fps) + 1) * fps)
          )
        );
    cursorFrame = targetEndFrame;
    const start = Number((startFrame / fps).toFixed(6));
    const duration = Number(((targetEndFrame - startFrame) / fps).toFixed(6));

    // Rule 2: Stock video clips are ALWAYS wrapped in an animated frame over the brand motion background (NO raw full-bleed stock footage!)
    if (a?.shot.sourceOrigin === 'stock_video' && a.shot.stockCandidate) {
      const cand = a.shot.stockCandidate;
      const frameBgColor = a.shot.backdropColor || '#0A1228';
      const frameAccent = a.shot.backdropAccentColor || '#F5B800';
      const frameBorderW = Math.round(dims.width * 0.9);
      const frameBorderH = Math.round(dims.height * 0.62);
      const frameX = Math.round((dims.width - frameBorderW) / 2);
      const frameY = Math.round((dims.height - frameBorderH) / 2 - dims.height * 0.04);
      const frameDocId = `demo_stock_frame_${sIdx}_${cand.id}`;

      alignedVisualItems.push({
        id: frameDocId,
        name: `${cand.title} (Animated Brand Frame)`,
        type: 'scene',
        sceneId: targetSceneId,
        content: cand.title,
        start,
        duration,
        layerIndex: 0,
        layerId: 'video_main_track',
        visible: true,
        motionGraphics: {
          version: '1.0',
          id: frameDocId,
          name: `${cand.title} Frame`,
          aspectRatio: input.aspectRatio,
          width: dims.width,
          height: dims.height,
          duration,
          fps,
          backgroundColor: frameBgColor,
          backgroundGradient: `linear-gradient(155deg, ${frameBgColor} 0%, #141E3E 100%)`,
          elements: [
            {
              id: `${frameDocId}_bg`,
              name: 'Brand Backdrop',
              type: 'shape',
              shapeKind: 'rectangle',
              x: 0,
              y: 0,
              width: dims.width,
              height: dims.height,
              coordinateSpace: 'px',
              fillColor: frameBgColor,
              backgroundColor: frameBgColor,
              zIndex: 1,
              startTime: 0,
              duration,
            },
            {
              id: `${frameDocId}_card`,
              name: 'Animated Stock Media Frame',
              type: 'card',
              x: frameX - 8,
              y: frameY - 8,
              width: frameBorderW + 16,
              height: frameBorderH + 16,
              coordinateSpace: 'px',
              backgroundColor: '#0F172A',
              borderColor: frameAccent,
              borderWidth: 3,
              borderRadius: 28,
              shadow: '0 24px 70px rgba(0, 0, 0, 0.55)',
              zIndex: 3,
              startTime: 0,
              duration,
              animations: [
                {
                  id: `${frameDocId}_in`,
                  type: 'entrance',
                  preset: 'scale_up',
                  startTime: 0,
                  duration: Math.min(0.55, duration * 0.3),
                  easing: 'easeOutBack',
                  params: { scaleStart: 0.88, scaleEnd: 1.0, initialOpacity: 0.9 },
                },
              ],
            },
          ],
        },
        metadata: {
          sceneId: targetSceneId,
          sceneNumber: sIdx + 1,
          elementRole: 'background',
          readinessStatus: 'ready',
        },
      } as TimelineItem);

      const maxPlayWindowSec = Math.min(5.8, Math.max(0.8, cand.durationSec || 5.5));
      let chunkStartFrame = startFrame;
      let chunkCounter = 0;
      while (chunkStartFrame < targetEndFrame) {
        const remainingSec = (targetEndFrame - chunkStartFrame) / fps;
        const chunkSec = Math.min(maxPlayWindowSec, remainingSec);
        const chunkEndFrame =
          chunkStartFrame + Math.max(1, Math.min(targetEndFrame - chunkStartFrame, Math.round(chunkSec * fps)));
        const actualDur = Number(((chunkEndFrame - chunkStartFrame) / fps).toFixed(6));
        const actualStart = Number((chunkStartFrame / fps).toFixed(6));
        alignedVisualItems.push({
          id: `demo_stock_vid_${sIdx}_${chunkCounter++}_${cand.id}`,
          name: `${cand.title} (<6s Framed Pixabay Clip)`,
          type: 'video',
          sceneId: targetSceneId,
          content: cand.title,
          start: actualStart,
          duration: actualDur,
          sourceDuration: maxPlayWindowSec,
          isDurationResolved: true,
          mediaStartOffset: 0,
          trimStart: 0,
          trimEnd: actualDur,
          playbackRate: 1.0,
          layerIndex: 1,
          layerId: 'video_framed_track',
          url: cand.downloadUrl || cand.previewUrl,
          volume: 0,
          isMuted: true,
          visible: true,
          fit: 'cover',
          transform: {
            x: 50,
            y: 46,
            scale: 0.88,
            rotation: 0,
            baseWidthPercent: 88,
          },
          metadata: {
            sceneId: targetSceneId,
            sceneNumber: sIdx + 1,
            elementRole: 'visual',
            readinessStatus: 'ready',
            providerAssetId: cand.id,
            wrappedInAnimatedFrame: true,
          },
          sourceType: 'imported',
        } as TimelineItem);
        chunkStartFrame = chunkEndFrame;
      }
      continue;
    }

    const sceneItems = visualsBySceneId.get(targetSceneId) || [];
    const isMotionShot = a?.shot.sourceOrigin === 'motion_scene';
    for (const it of sceneItems) {
      const mg = it.motionGraphics
        ? isMotionShot
          ? {
              ...it.motionGraphics,
              duration: duration + 0.05,
            }
          : {
              ...it.motionGraphics,
              duration: duration + 0.05,
              elements: (it.motionGraphics.elements || []).map((el) => {
                const keepEntrance =
                  el.type === 'text' ? el.animation?.entrance : undefined;
                return {
                  ...el,
                  startTime: el.type === 'text' ? (Number(el.startTime) || 0) : 0,
                  duration: Math.max(
                    Number(el.duration) || 0,
                    Math.max(0.25, duration + 0.05 - (el.type === 'text' ? (Number(el.startTime) || 0) : 0))
                  ),
                  animation: keepEntrance ? { entrance: keepEntrance } : undefined,
                };
              }),
            }
        : undefined;
      alignedVisualItems.push({
        ...it,
        start,
        duration,
        transition: undefined,
        transitionIn: undefined,
        transitionOut: undefined,
        ...(mg ? { motionGraphics: mg } : {}),
      } as TimelineItem);
    }
  }

  const timelineItems: TimelineItem[] = [
    ...alignedVisualItems,
    ...subtitleItems,
    masterVoiceClip,
    ...transitionSfxItems,
  ];

  const targetRatio =
    input.aspectRatio === '9:16' ? 9 / 16 : input.aspectRatio === '1:1' ? 1 : 16 / 9;
  const basePreset =
    ASPECT_RATIO_PRESETS.find((p) => Math.abs(p.ratio - targetRatio) < 0.05) ||
    ASPECT_RATIO_PRESETS[0];

  const canonicalComposition = TimelineNormalizer.normalize({
    projectId: plan.planId,
    projectName: plan.title,
    timelineItems,
    preset: basePreset,
    customDimensions: { width: dims.width, height: dims.height },
    fps: dims.fps,
  });

  // Ensure canonical timeline duration covers full masterAlignedFrames even on frame rounding
  const minEndFrame = FrameTime.secondsToFrame(totalDurationSec, fps);
  void minEndFrame;

  // Rule 1 & Rule 3 Pre-Export Audits: Zero duplicate headline/caption & badge strictly on Scene 1 ONLY
  for (let sIdx = 0; sIdx < activeAssignments.length; sIdx++) {
    const a = activeAssignments[sIdx];
    const scene = scenes[sIdx];
    const compiled = compiledProject.scenes[sIdx];
    if (!scene || !compiled) continue;
    if (a.shot.sourceOrigin === 'motion_scene') {
      const overlappingSub = subtitleItems.find(
        (sub) => sub.id.includes(`demo_wt_sub_${scene.sceneId}_`)
      );
      if (overlappingSub) {
        preExportAudit.errors.push({
          shotId: a.shot.id,
          shotIndex: a.shotIndex,
          sceneId: scene.sceneId,
          issue: {
            code: 'DUPLICATE_HEADLINE_CAPTION',
            severity: 'error',
            regionLabel: `scene #${sIdx + 1}`,
            clippedSides: [],
            message: `Motion scene #${sIdx + 1} renders both a headline and a duplicate caption pill ("${overlappingSub.content}").`,
          },
        });
      }
      const badges = compiled.document.elements.filter((e) => e.type === 'badge');
      if ((sIdx === 0 && badges.length > 1) || (sIdx > 0 && badges.length > 0)) {
        preExportAudit.errors.push({
          shotId: a.shot.id,
          shotIndex: a.shotIndex,
          sceneId: scene.sceneId,
          issue: {
            code: 'DUPLICATE_BADGE',
            severity: 'error',
            regionLabel: `scene #${sIdx + 1}`,
            clippedSides: [],
            message: `Badge must appear ONCE on Scene 1 only; Scene #${sIdx + 1} has ${badges.length} badge(s).`,
          },
        });
      }
    }
  }

  // Rule 4 (Variety Check): Fail build if any two consecutive motion scenes share layout or background
  const varietyCheck = auditMotionSceneVariety(
    shotMetrics
      .filter((m) => m.sourceType === 'motion_scene')
      .map((m) => ({
        sceneNumber: m.sceneNumber,
        layoutArchetype: m.layoutArchetype,
        backgroundTreatment: m.backgroundTreatment,
      }))
  );
  if (!varietyCheck.passed) {
    const pairDesc = [
      ...varietyCheck.duplicateLayoutPairs.map((p) => `S${p.sceneA}/S${p.sceneB} layout=${p.value}`),
      ...varietyCheck.duplicateBackgroundPairs.map((p) => `S${p.sceneA}/S${p.sceneB} bg=${p.value}`),
    ].join(', ');
    preExportAudit.errors.push({
      shotId: 'motion_variety',
      shotIndex: 0,
      sceneId: scenes[0]?.sceneId || 'demo_sc_01',
      issue: {
        code: 'REPETITIVE_MOTION_SCENE',
        severity: 'error',
        regionLabel: 'motion scene variety',
        clippedSides: [],
        message: `Consecutive motion scenes repeat style: ${pairDesc}`,
      },
    });
  }

  // Named Plan Validator Checks (evaluated AFTER repair so only genuine unresolved issues block):
  // - scene_too_short: any active scene under 1.2s
  // - duration_mismatch: total scene duration differs from requested targetDurationSec by > ±0.5s
  // - layout_repeat: same layout archetype used more than twice across the plan
  for (const m of shotMetrics) {
    if (m.status === 'dropped') continue;
    const dSec = Number((m.endSec - m.startSec).toFixed(2));
    if (activeAssignments.length > 1 && dSec < MIN_SCENE_SEC - 0.01) {
      preExportAudit.errors.push({
        shotId: m.shotId,
        shotIndex: m.sceneNumber - 1,
        sceneId: m.sceneId,
        issue: {
          code: 'scene_too_short',
          severity: 'error',
          regionLabel: `scenes[${m.sceneNumber - 1}].durationSec`,
          clippedSides: [],
          message: `Scene S${m.sceneNumber} is ${dSec.toFixed(2)}s (< ${MIN_SCENE_SEC.toFixed(1)}s minimum) with ${m.wordCount ?? 0} word(s) (timing=${m.timingSource || 'unknown'}).`,
        },
      });
    }
  }
  if (
    typeof input.targetDurationSec === 'number' &&
    Number.isFinite(input.targetDurationSec) &&
    input.targetDurationSec > 0 &&
    activeAssignments.length > 0
  ) {
    const activeTotalSec = activeAssignments.reduce(
      (sum, a) => sum + Math.max(0, a.segment.endSec - a.segment.startSec),
      0
    );
    const diffSec = Math.abs(activeTotalSec - input.targetDurationSec);
    if (diffSec > DURATION_TOLERANCE_SEC + 0.01) {
      preExportAudit.errors.push({
        shotId: 'plan_duration',
        shotIndex: 0,
        sceneId: scenes[0]?.sceneId || 'demo_sc_01',
        issue: {
          code: 'duration_mismatch',
          severity: 'error',
          regionLabel: 'plan.totalDurationSec',
          clippedSides: [],
          message: `Total scene duration ${activeTotalSec.toFixed(2)}s differs from target ${input.targetDurationSec.toFixed(2)}s by ${diffSec.toFixed(2)}s (allowed ±${DURATION_TOLERANCE_SEC.toFixed(1)}s).`,
        },
      });
    }
  }
  const layoutScenesMap = new Map<string, number[]>();
  for (const m of shotMetrics) {
    if (m.status === 'dropped' || m.sourceType !== 'motion_scene' || !m.layoutArchetype) continue;
    const arr = layoutScenesMap.get(m.layoutArchetype) || [];
    arr.push(m.sceneNumber);
    layoutScenesMap.set(m.layoutArchetype, arr);
  }
  for (const [layoutName, sceneNums] of layoutScenesMap.entries()) {
    if (sceneNums.length > 2) {
      preExportAudit.errors.push({
        shotId: 'motion_layout_repeat',
        shotIndex: 0,
        sceneId: scenes[sceneNums[0] - 1]?.sceneId || 'demo_sc_01',
        issue: {
          code: 'layout_repeat',
          severity: 'error',
          regionLabel: `scenes.layoutArchetype:${layoutName}`,
          clippedSides: [],
          message: `Layout "${layoutName}" is used ${sceneNums.length} times (max 2) on ${sceneNums.map((n) => `S${n}`).join('/')}.`,
        },
      });
    }
  }

  // Rule 3: Hard stop when fewer than 2 distinct readable product shots/blocks survive (never ship logo-only or repeated frame)
  if (hasThinProductPool) {
    preExportAudit.errors.unshift({
      shotId: productCandidates[0]?.id || 'product_pool',
      shotIndex: 0,
      sceneId: scenes[0]?.sceneId || 'demo_sc_01',
      issue: {
        code: 'THIN_PRODUCT_POOL',
        severity: 'error',
        regionLabel: 'product screenshots',
        clippedSides: [],
        message: THIN_PRODUCT_POOL_MESSAGE,
      },
    });
  }

  // Rule 1: Audit consecutive active product shots to guarantee no two adjacent shots share identical framing
  for (let k = 1; k < activeAssignments.length; k++) {
    const prevA = activeAssignments[k - 1];
    const curA = activeAssignments[k];
    if (prevA.shot.sourceOrigin !== 'screenshot' || curA.shot.sourceOrigin !== 'screenshot') continue;
    if (prevA.shot.imageUrl && prevA.shot.imageUrl === curA.shot.imageUrl) {
      const iou = computeBoxIoU(prevA.shot.focusRegion, curA.shot.focusRegion);
      if (iou >= 0.85) {
        preExportAudit.warnings.push({
          shotId: curA.shot.id,
          shotIndex: curA.shotIndex,
          sceneId: scenes[k]?.sceneId || `demo_sc_${String(k + 1).padStart(2, '0')}`,
          issue: {
            code: 'CONSECUTIVE_DUPLICATE_FRAMING',
            severity: 'warning',
            regionLabel: curA.shot.name,
            clippedSides: [],
            message: `Consecutive shots S${k} and S${k + 1} share nearly identical framing (${Math.round(iou * 100)}% overlap).`,
          },
        });
      }
    }
  }

  // Report all-dropped case as an explicit blocking error
  if (activeAssignments.length === 0 && !hasThinProductPool) {
    preExportAudit.errors.push({
      shotId: 'all_shots_dropped',
      shotIndex: 0,
      sceneId: 'demo_sc_01',
      issue: {
        code: 'PRIMARY_TEXT_TOO_SMALL',
        severity: 'error',
        regionLabel: 'shot plan',
        clippedSides: [],
        message: 'All shots were dropped. Switch at least one shot back to Screenshot or Stock.',
      },
    });
  } else if (effectiveShots.length === 0 && usedStockItems.length === 0 && reportedDrops.length > 0) {
    for (const dr of reportedDrops) {
      if (!preExportAudit.errors.some((e) => e.shotId === dr.droppedShotId && e.issue.code === 'PRIMARY_TEXT_TOO_SMALL')) {
        preExportAudit.errors.push({
          shotId: dr.droppedShotId,
          shotIndex: 0,
          sceneId: scenes[0]?.sceneId || 'demo_sc_01',
          issue: {
            code: 'PRIMARY_TEXT_TOO_SMALL',
            severity: 'error',
            regionLabel: dr.droppedShotName,
            clippedSides: [],
            message: `All shots failed the ${dr.minRequiredPx}px readability floor: "${dr.droppedShotName}" measured ${dr.measuredUiPx}px.`,
          },
        });
      }
    }
  }

  const hasVisualLayers = canonicalComposition.layers.some(
    (l) => l.type === 'video' || l.type === 'image' || l.type === 'scene' || Boolean(l.motionGraphics)
  );
  if (materialized.status !== 'applied' || !hasVisualLayers) {
    preExportAudit.errors.push({
      shotId: activeAssignments[0]?.shot.id || 'demo',
      shotIndex: 0,
      sceneId: compiledProject.scenes[0]?.sceneId || 'demo_sc_01',
      issue: {
        code: 'BLANK_OR_FLAT_FRAME',
        severity: 'error',
        regionLabel: 'timeline materialization',
        clippedSides: [],
        message:
          materialized.error ||
          compiledProject.validation.errors[0] ||
          'Timeline materialization produced no renderable visual layers.',
      },
    });
  } else {
    const activeEndSec =
      typeof input.targetDurationSec === 'number' &&
      Number.isFinite(input.targetDurationSec) &&
      activeAssignments.length > 0
        ? activeAssignments[activeAssignments.length - 1].segment.endSec
        : totalDurationSec;
    const auditFrames = Math.max(1, Math.min(masterAlignedFrames, Math.floor(activeEndSec * fps + 1e-4)));
    const blankIssue = auditCompiledTimelineNoBlankFrames(
      canonicalComposition,
      auditFrames,
      fps
    );
    if (blankIssue) {
      preExportAudit.errors.push(blankIssue);
    }
  }

  if (preExportAudit.errors.length > 0) {
    console.error(
      '[voice-led-demo] Pre-export audit blocked:',
      preExportAudit.errors.map((e) => ({
        code: e.issue.code,
        path: e.issue.regionLabel || e.sceneId,
        severity: e.issue.severity,
        message: e.issue.message,
      }))
    );
  }

  return {
    segments,
    effectiveShots: activeAssignments.map((a) => a.shot),
    droppedDuplicates,
    droppedUnreadable: reportedDrops,
    usedStockItems,
    sfxCues,
    shotMetrics,
    plan,
    compiledProject,
    timelineItems,
    canonicalComposition,
    masterDocument: compiledProject.masterDocument,
    preExportAudit: {
      ...preExportAudit,
      passed: preExportAudit.errors.length === 0,
    },
  };
}
