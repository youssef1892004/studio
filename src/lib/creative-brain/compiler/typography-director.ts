/**
 * Muejam Studio — Typography Director (Aspect-Ratio & Arabic/RTL Aware)
 *
 * Centralizes display/supporting typography sizing, platform safe zones,
 * RTL/LTR alignment, contrast backing scrims, wrapped height measurement,
 * collision avoidance, and copy sanitization for SceneCompiler.
 */

import { hexToRgba } from '@/lib/motion-graphics/composition-builders';
import type { MotionAnimationPreset } from '@/lib/motion-graphics/types';
import type { CreativeScenePlan } from '../types';
import { ARABIC_CHAR_RE, sanitizeDisplayCopy } from './copy-sanitizer';
import type { ExecutableSceneArtDirection } from './executable-art-direction';
import { resolveBeatForTarget, resolvePlacementBox } from './TimingAndMotionMapper';

export interface TypographySafeMargins {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface TypographyRectBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TypographyBackingScrimSpec {
  x: number;
  y: number;
  width: number;
  height: number;
  borderRadius: number;
  backgroundColor: string;
  borderColor: string;
  opacity: number;
}

export interface PlannedTypographyBlock {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  fontWeight: number;
  fontFamily: string;
  lineHeight: number;
  letterSpacing: number;
  textAlign: 'left' | 'center' | 'right';
  direction: 'rtl' | 'ltr';
  color: string;
  textShadow: string;
  highlightWords?: string[];
  highlightColor?: string;
  entryAnimation: MotionAnimationPreset;
  entDuration: number;
  startOffsetSec: number;
  initialOpacity: number;
  backingScrim?: TypographyBackingScrimSpec;
}

export interface PlanSceneTypographyInput {
  scene: CreativeScenePlan;
  executableArt: ExecutableSceneArtDirection;
  canvasW: number;
  canvasH: number;
  effectiveDurationSec: number;
  fonts: { displayFont: string; bodyFont: string; monoFont: string };
  direction: 'rtl' | 'ltr';
  language?: 'ar' | 'en' | 'bilingual' | 'auto' | string;
  hasMediaBackdrop?: boolean;
  isErrorScene?: boolean;
  brandHeadlineConsumedByWordmark?: boolean;
  wordmarkBottomY?: number;
  occupiedBoxes?: TypographyRectBox[];
}

export interface PlanSceneTypographyResult {
  headline?: PlannedTypographyBlock;
  supporting?: PlannedTypographyBlock;
  safeMargins: TypographySafeMargins;
  occupiedBoxes: TypographyRectBox[];
  headlineAnchorX: number;
  headlineWidth: number;
  headlineBottomY: number;
}

/**
 * Computes aspect-ratio-safe typography scaling anchored to the shortest dimension (`min(W, H) / 1080`)
 * so 9:16 portrait (`1080x1920`) maintains full broadcast readability instead of shrinking by `1080/1920`.
 */
export function computeResponsiveFontScale(canvasW: number, canvasH: number): number {
  const safeW = Math.max(240, Number(canvasW) || 1920);
  const safeH = Math.max(240, Number(canvasH) || 1080);
  const shortEdge = Math.min(safeW, safeH);
  return Math.max(0.25, shortEdge / 1080);
}

/**
 * Platform-aware safe margins:
 * - 9:16 portrait (Reels / TikTok / Shorts): top 10%, bottom 14%, sides 7%
 * - 1:1 / 4:5 square/vertical: top 8%, bottom 10%, sides 7%
 * - 16:9 landscape: 6% on all sides
 */
export function computeSafeMargins(canvasW: number, canvasH: number): TypographySafeMargins {
  const safeW = Math.max(240, Number(canvasW) || 1920);
  const safeH = Math.max(240, Number(canvasH) || 1080);
  const aspect = safeW / safeH;

  if (aspect < 0.72) {
    return {
      top: Math.round(safeH * 0.1),
      bottom: Math.round(safeH * 0.14),
      left: Math.round(safeW * 0.07),
      right: Math.round(safeW * 0.07),
    };
  }
  if (aspect < 1.15) {
    return {
      top: Math.round(safeH * 0.08),
      bottom: Math.round(safeH * 0.1),
      left: Math.round(safeW * 0.07),
      right: Math.round(safeW * 0.07),
    };
  }
  return {
    top: Math.round(safeH * 0.06),
    bottom: Math.round(safeH * 0.06),
    left: Math.round(safeW * 0.06),
    right: Math.round(safeW * 0.06),
  };
}

/**
 * Estimates wrapped line count & height matching `canvas-renderer.ts` inner padding and word wrapping.
 */
export function estimateWrappedTextHeight(params: {
  text: string;
  fontSize: number;
  boxWidth: number;
  lineHeight?: number;
  isRtl?: boolean;
}): number {
  const { text, fontSize, boxWidth, lineHeight = 1.25, isRtl = false } = params;
  const innerPadX = Math.max(10, Math.min(24, Math.round(boxWidth * 0.06)));
  const availW = Math.max(40, boxWidth - innerPadX * 2);
  const charAdv = fontSize * (isRtl ? 0.58 : 0.62);
  const spaceAdv = fontSize * 0.32;

  const paragraphs = (text || '').split('\n');
  let totalLines = 0;

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      totalLines += 1;
      continue;
    }
    let lineW = 0;
    let linesInPara = 1;
    for (const word of words) {
      const wW = Math.max(charAdv, word.length * charAdv);
      if (lineW === 0) {
        if (wW > availW) {
          linesInPara += Math.ceil(wW / availW) - 1;
          lineW = wW % availW || availW;
        } else {
          lineW = wW;
        }
      } else if (lineW + spaceAdv + wW <= availW) {
        lineW += spaceAdv + wW;
      } else {
        linesInPara += 1;
        if (wW > availW) {
          linesInPara += Math.ceil(wW / availW) - 1;
          lineW = wW % availW || availW;
        } else {
          lineW = wW;
        }
      }
    }
    totalLines += linesInPara;
  }

  const lines = Math.max(1, totalLines);
  const lineH = fontSize * lineHeight;
  return Math.round(lines * lineH + Math.max(24, Math.round(fontSize * 0.52)));
}

function chooseResponsiveHeadlineFontSize(
  text: string,
  canvasW: number,
  canvasH: number,
  contrastNote: string
): number {
  const len = text.trim().length;
  const isPortrait = canvasH > canvasW * 1.1;
  const isMassive = /massive|extreme|hero|bold/i.test(contrastNote);
  const scale = computeResponsiveFontScale(canvasW, canvasH);

  let base: number;
  if (isPortrait) {
    if (len <= 24 && isMassive) base = 80;
    else if (len <= 36) base = 74;
    else if (len <= 56) base = 66;
    else base = 62;
  } else {
    if (len <= 26 && isMassive) base = 84;
    else if (len <= 40) base = 74;
    else if (len <= 64) base = 66;
    else base = 58;
  }

  const minPx = Math.max(24, Math.round((isPortrait ? 62 : 54) * scale));
  const maxPx = Math.round((isPortrait ? 82 : 86) * scale);
  return Math.max(minPx, Math.min(maxPx, Math.round(base * scale)));
}

function chooseResponsiveSubtextFontSize(
  canvasW: number,
  canvasH: number,
  isBrandReveal: boolean
): number {
  const isPortrait = canvasH > canvasW * 1.1;
  const scale = computeResponsiveFontScale(canvasW, canvasH);
  const base = isPortrait ? (isBrandReveal ? 34 : 31) : isBrandReveal ? 32 : 29;
  const minPx = Math.max(16, Math.round(28 * scale));
  const maxPx = Math.round(36 * scale);
  return Math.max(minPx, Math.min(maxPx, Math.round(base * scale)));
}

function mapPlacementEnumToNote(placement?: string): string {
  switch (placement) {
    case 'top_right':
      return 'top-right';
    case 'top_left':
      return 'top-left';
    case 'bottom_right':
      return 'bottom-right';
    case 'bottom_left':
      return 'bottom-left';
    case 'bottom_lower_third':
      return 'lower third';
    case 'right':
      return 'right column';
    case 'left':
      return 'left-center';
    case 'top':
      return 'top';
    case 'center':
    default:
      return 'center';
  }
}

function rectsOverlap(a: TypographyRectBox, b: TypographyRectBox, padding = 14): boolean {
  return !(
    a.x + a.w + padding <= b.x ||
    b.x + b.w + padding <= a.x ||
    a.y + a.h + padding <= b.y ||
    b.y + b.h + padding <= a.y
  );
}

function resolveNonOverlappingY(
  candidate: TypographyRectBox,
  occupied: TypographyRectBox[],
  canvasH: number,
  safeMargins: TypographySafeMargins
): number {
  const minY = safeMargins.top;
  const maxY = Math.max(minY, canvasH - safeMargins.bottom - candidate.h);
  let y = Math.max(minY, Math.min(maxY, candidate.y));
  const tried = new Set<number>([y]);

  for (let guard = 0; guard < 10; guard++) {
    const probe = { ...candidate, y };
    const blocker = occupied.find((o) => rectsOverlap(probe, o));
    if (!blocker) break;

    const pushedDown = Math.round(blocker.y + blocker.h + 18);
    const pushedUp = Math.round(blocker.y - candidate.h - 18);

    if (pushedDown <= maxY && !tried.has(pushedDown)) {
      y = pushedDown;
    } else if (pushedUp >= minY && !tried.has(pushedUp)) {
      y = pushedUp;
    } else {
      let foundClear = false;
      for (let probeY = minY; probeY <= maxY; probeY += 28) {
        if (!occupied.some((o) => rectsOverlap({ ...candidate, y: probeY }, o))) {
          y = probeY;
          foundClear = true;
          break;
        }
      }
      if (!foundClear) break;
    }
    tried.add(y);
  }
  return Math.max(minY, Math.min(maxY, y));
}

function buildBackingScrim(
  box: TypographyRectBox,
  canvasW: number,
  canvasH: number,
  bgHex: string,
  primaryHex: string
): TypographyBackingScrimSpec {
  const padX = Math.max(16, Math.round(canvasW * 0.018));
  const padY = Math.max(10, Math.round(canvasH * 0.01));
  const sx = Math.max(8, box.x - padX);
  const sy = Math.max(8, box.y - padY);
  const sw = Math.min(canvasW - sx - 8, box.w + padX * 2);
  const sh = Math.min(canvasH - sy - 8, box.h + padY * 2);
  return {
    x: sx,
    y: sy,
    width: sw,
    height: sh,
    borderRadius: 18,
    backgroundColor: hexToRgba(bgHex, 0.74),
    borderColor: hexToRgba(primaryHex, 0.28),
    opacity: 0.92,
  };
}

/**
 * Plans sanitized, collision-free, RTL/LTR & aspect-ratio-aware headline + supporting typography
 * for a compiled scene, including Scene 1 immediate hook visibility and media-backdrop contrast backing.
 */
export function planSceneTypography(input: PlanSceneTypographyInput): PlanSceneTypographyResult {
  const {
    scene,
    executableArt,
    canvasW,
    canvasH,
    effectiveDurationSec,
    fonts,
    direction,
    language,
    hasMediaBackdrop = false,
    isErrorScene = false,
    brandHeadlineConsumedByWordmark = false,
    wordmarkBottomY = Math.round(canvasH * 0.48),
    occupiedBoxes: initialOccupied = [],
  } = input;

  const safeMargins = computeSafeMargins(canvasW, canvasH);
  const occupiedBoxes: TypographyRectBox[] = initialOccupied.map((b) => ({ ...b }));
  const isBrandReveal = executableArt.isBrandReveal;
  const isOpeningScene = scene.sceneNumber === 1;
  const isPortrait = canvasH > canvasW * 1.1;
  const palette = executableArt.resolvedPalette;
  const execTypo = executableArt.typography;
  const headlineSpec = scene.textAndTypography?.headline;
  const subtextSpec = scene.textAndTypography?.subtext;

  const maxSafeWidth = Math.max(240, canvasW - safeMargins.left - safeMargins.right);

  let headlineBottomY = isBrandReveal ? wordmarkBottomY : Math.round(canvasH * 0.24);
  let headlineAnchorX = safeMargins.left;
  let headlineWidth = Math.min(maxSafeWidth, Math.round(canvasW * (isPortrait ? 0.86 : 0.56)));
  let headlineBlock: PlannedTypographyBlock | undefined;

  const rawHeadline = !brandHeadlineConsumedByWordmark ? execTypo.headline?.trim() : undefined;
  const sanitizedHeadline = sanitizeDisplayCopy(rawHeadline, {
    language,
    direction,
    sourceKind: isBrandReveal ? 'brand_wordmark' : 'headline',
  });

  if (sanitizedHeadline) {
    const hlHasArabic = ARABIC_CHAR_RE.test(sanitizedHeadline);
    const hlDirection: 'rtl' | 'ltr' = hlHasArabic ? 'rtl' : direction;
    const notes = headlineSpec?.placementNotes || mapPlacementEnumToNote(execTypo.placement);
    const negSpace = scene.artDirection?.negativeSpaceZone || '';

    const negAnchor =
      isBrandReveal || execTypo.placement === 'center' || /center/i.test(negSpace)
        ? 'center'
        : execTypo.placement === 'right' || /right/i.test(negSpace)
          ? 'right_col'
          : execTypo.placement === 'top' || /top/i.test(negSpace)
            ? 'top_left'
            : 'left_bottom';

    const isNarrowCol =
      !isBrandReveal &&
      !isPortrait &&
      canvasW >= 1200 &&
      /left-center|left column|right column|sidebar|lower left|upper left|left|right/i.test(
        `${notes} ${negSpace}`
      );

    headlineWidth = Math.min(
      maxSafeWidth,
      Math.round(canvasW * (isBrandReveal ? 0.78 : isPortrait ? 0.86 : isNarrowCol ? 0.48 : 0.82))
    );

    const baseFontSize = chooseResponsiveHeadlineFontSize(
      sanitizedHeadline,
      canvasW,
      canvasH,
      scene.textAndTypography?.typographyDirection?.scaleContrast || 'bold'
    );
    const requestedMinPx = Number(scene.typography?.minFontSizePx) || 0;
    const fontSize = requestedMinPx > 0 ? Math.max(requestedMinPx, baseFontSize) : baseFontSize;
    const lineHeight = hlHasArabic ? 1.28 : 1.18;
    const estH = estimateWrappedTextHeight({
      text: sanitizedHeadline,
      fontSize,
      boxWidth: headlineWidth,
      lineHeight,
      isRtl: hlDirection === 'rtl',
    });

    const placed = isBrandReveal
      ? {
          x: Math.round((canvasW - headlineWidth) / 2),
          y: Math.max(wordmarkBottomY + 14, Math.round(canvasH * 0.54)),
          textAlign: 'center' as const,
        }
      : resolvePlacementBox({
          placementNotes: notes || negSpace,
          canvasW,
          canvasH,
          boxW: headlineWidth,
          boxH: estH,
          fallbackAnchor: negAnchor,
          direction: hlDirection,
          safeMargins,
        });

    const resolvedHeadlineY = resolveNonOverlappingY(
      { x: placed.x, y: placed.y, w: headlineWidth, h: estH },
      occupiedBoxes,
      canvasH,
      safeMargins
    );

    const hlAlign: 'left' | 'center' | 'right' = isBrandReveal
      ? 'center'
      : hlDirection === 'rtl' && placed.textAlign === 'left'
        ? 'right'
        : placed.textAlign;

    const rawBeat = resolveBeatForTarget(
      scene.animationInstructions?.timingBeats || [],
      ['headline', 'text', 'tagline', 'question', 'title', 'hook'],
      isOpeningScene ? 0 : 0.15,
      effectiveDurationSec
    );

    // Scene 1 opening hook must be visible immediately at t=0.0s (transform-only entrance)
    const startOffsetSec = isOpeningScene
      ? 0
      : isBrandReveal
        ? Math.min(0.65, rawBeat.startTime)
        : Math.min(0.45, rawBeat.startTime);

    const hlPreset =
      (execTypo.entryAnimation as MotionAnimationPreset | undefined) || rawBeat.entrancePreset;
    const highlightColor = isErrorScene ? '#FB7185' : palette.accent;
    const rawHighlightWords = execTypo.highlightWords?.length
      ? execTypo.highlightWords
      : headlineSpec?.emphasisWords?.length
        ? headlineSpec.emphasisWords
        : undefined;
    const highlightWords = rawHighlightWords?.filter((w) =>
      sanitizedHeadline.toLowerCase().includes(w.trim().toLowerCase())
    );

    const hlBox: TypographyRectBox = {
      x: placed.x,
      y: resolvedHeadlineY,
      w: headlineWidth,
      h: estH,
    };

    headlineBlock = {
      text: sanitizedHeadline,
      x: placed.x,
      y: resolvedHeadlineY,
      width: headlineWidth,
      height: estH,
      fontSize,
      fontWeight: 800,
      fontFamily: fonts.displayFont,
      lineHeight,
      letterSpacing: hlHasArabic ? 0 : -0.6,
      textAlign: hlAlign,
      direction: hlDirection,
      color: palette.textPrimary,
      textShadow: `0 6px 28px ${hexToRgba('#000000', 0.65)}`,
      ...(highlightWords && highlightWords.length > 0 ? { highlightWords } : {}),
      highlightColor,
      entryAnimation: isOpeningScene && hlPreset === 'fade_in' ? 'slide_in_up' : hlPreset,
      entDuration: Math.min(0.45, rawBeat.entDuration),
      startOffsetSec,
      initialOpacity: isOpeningScene ? 0.96 : 0,
      ...(hasMediaBackdrop && !isBrandReveal
        ? { backingScrim: buildBackingScrim(hlBox, canvasW, canvasH, palette.background, palette.primary) }
        : {}),
    };

    occupiedBoxes.push(hlBox);
    headlineAnchorX = placed.x;
    headlineBottomY = resolvedHeadlineY + estH;
  }

  let supportingBlock: PlannedTypographyBlock | undefined;
  const rawSubtext = execTypo.supportingCopy?.trim() || subtextSpec?.text?.trim();
  const sanitizedSubtext = sanitizeDisplayCopy(rawSubtext, {
    language,
    direction,
    sourceKind: 'supporting_copy',
  });

  if (sanitizedSubtext) {
    const subHasArabic = ARABIC_CHAR_RE.test(sanitizedSubtext);
    const subDir: 'rtl' | 'ltr' = subHasArabic ? 'rtl' : direction;
    const subNotes = subtextSpec?.placementNotes || '';
    const hasIndependentAnchor =
      !isBrandReveal &&
      /top-right|upper right|lower right|bottom-right|right column/i.test(subNotes) &&
      !/under|below/i.test(subNotes);

    const subW = Math.min(
      maxSafeWidth,
      Math.round(
        canvasW *
          (isBrandReveal
            ? 0.76
            : hasIndependentAnchor && !isPortrait
              ? 0.36
              : isPortrait
                ? 0.84
                : Math.min(0.78, headlineWidth / canvasW + 0.14))
      )
    );
    const subFontSize = chooseResponsiveSubtextFontSize(canvasW, canvasH, isBrandReveal);
    const subLineHeight = subHasArabic ? 1.42 : 1.36;
    const subH = estimateWrappedTextHeight({
      text: sanitizedSubtext,
      fontSize: subFontSize,
      boxWidth: subW,
      lineHeight: subLineHeight,
      isRtl: subDir === 'rtl',
    });

    let subX = isBrandReveal
      ? Math.round((canvasW - subW) / 2)
      : subDir === 'rtl' && headlineBlock && headlineBlock.textAlign === 'right'
        ? headlineAnchorX + headlineWidth - subW
        : headlineAnchorX;
    let subY = isBrandReveal
      ? Math.max(headlineBottomY + 18, Math.round(canvasH * 0.54))
      : headlineBottomY + 18;
    let subAlign: 'left' | 'center' | 'right' = isBrandReveal
      ? 'center'
      : headlineBlock
        ? headlineBlock.textAlign
        : subDir === 'rtl'
          ? 'right'
          : 'left';

    if (!isBrandReveal && (hasIndependentAnchor || !headlineBlock)) {
      const placed = resolvePlacementBox({
        placementNotes: subNotes || mapPlacementEnumToNote(execTypo.placement),
        canvasW,
        canvasH,
        boxW: subW,
        boxH: subH,
        fallbackAnchor: 'left_bottom',
        direction: subDir,
        safeMargins,
      });
      subX = placed.x;
      subY = placed.y;
      subAlign = placed.textAlign;
    } else if (!isBrandReveal && headlineBlock && headlineBlock.textAlign === 'center') {
      subX = Math.round((canvasW - subW) / 2);
      subAlign = 'center';
    }

    subX = Math.max(safeMargins.left, Math.min(canvasW - safeMargins.right - subW, Math.round(subX)));
    const clampedSubW = Math.min(subW, Math.max(200, canvasW - subX - safeMargins.right));
    subY = resolveNonOverlappingY(
      { x: subX, y: subY, w: clampedSubW, h: subH },
      occupiedBoxes,
      canvasH,
      safeMargins
    );

    const beat = resolveBeatForTarget(
      scene.animationInstructions?.timingBeats || [],
      ['subtext', 'supporting', 'subtitle', 'verification', 'url', 'secondary'],
      isBrandReveal ? 0.85 : isOpeningScene ? 0.25 : 0.45,
      effectiveDurationSec
    );

    const subBox: TypographyRectBox = { x: subX, y: subY, w: clampedSubW, h: subH };

    supportingBlock = {
      text: sanitizedSubtext,
      x: subX,
      y: subY,
      width: clampedSubW,
      height: subH,
      fontSize: subFontSize,
      fontWeight: isBrandReveal ? 600 : 500,
      fontFamily: fonts.bodyFont,
      lineHeight: subLineHeight,
      letterSpacing: 0,
      textAlign: isBrandReveal ? 'center' : subDir === 'rtl' && subAlign === 'left' ? 'right' : subAlign,
      direction: subDir,
      color: isBrandReveal ? palette.textPrimary : palette.textMuted,
      textShadow: `0 4px 18px ${hexToRgba('#000000', 0.65)}`,
      entryAnimation: beat.entrancePreset,
      entDuration: beat.entDuration,
      startOffsetSec: beat.startTime,
      initialOpacity: 0,
      ...(hasMediaBackdrop && !isBrandReveal
        ? { backingScrim: buildBackingScrim(subBox, canvasW, canvasH, palette.background, palette.primary) }
        : {}),
    };

    occupiedBoxes.push(subBox);
  }

  return {
    headline: headlineBlock,
    supporting: supportingBlock,
    safeMargins,
    occupiedBoxes,
    headlineAnchorX,
    headlineWidth,
    headlineBottomY,
  };
}
