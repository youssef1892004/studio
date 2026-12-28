/**
 * Shared Production Doctrine & Dynamic Aspect-Safe Layout Metrics
 *
 * Single source of truth imported by every AI prompt builder in Muejam Studio so
 * vertical (9:16), widescreen (16:9), and square (1:1) videos share consistent,
 * legible, product-grounded storytelling without hardcoded pixel magic numbers.
 */

export type AspectOrientation = 'portrait' | 'landscape' | 'square';

export interface AspectSafeZoneMetrics {
  readonly orientation: AspectOrientation;
  readonly aspectRatio: string;
  readonly width: number;
  readonly height: number;
  readonly topMarginPercent: number;
  readonly bottomMarginPercent: number;
  readonly leftMarginPercent: number;
  readonly rightMarginPercent: number;
  readonly subtitleClearancePercent: number;
  readonly safeBounds: {
    readonly minXPercent: number;
    readonly maxXPercent: number;
    readonly minYPercent: number;
    readonly maxYPercent: number;
  };
}

export interface ReadableTypographyScaleFloors {
  readonly shortSidePx: number;
  readonly headlineMinPx: number;
  readonly headlineMaxPx: number;
  readonly headingMinPx: number;
  readonly headingMaxPx: number;
  readonly bodyMinPx: number;
  readonly bodyMaxPx: number;
  readonly labelMinPx: number;
  readonly captionMinPx: number;
  readonly subtitleMinPx: number;
  readonly subtitleMaxPx: number;
  readonly minSubjectPercentOfFrameHeight: number;
}

export function inferOrientation(width: number, height: number): AspectOrientation {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  if (safeH > safeW * 1.08) return 'portrait';
  if (safeW > safeH * 1.08) return 'landscape';
  return 'square';
}

export function computeAspectSafeZones(
  width: number,
  height: number,
  aspectRatio?: string
): AspectSafeZoneMetrics {
  const orientation = inferOrientation(width, height);
  const resolvedAspect =
    aspectRatio ||
    (orientation === 'portrait' ? '9:16' : orientation === 'square' ? '1:1' : '16:9');

  const topMarginPercent = orientation === 'portrait' ? 12 : orientation === 'square' ? 10 : 8;
  const bottomMarginPercent = orientation === 'portrait' ? 22 : orientation === 'square' ? 18 : 16;
  const leftMarginPercent = orientation === 'portrait' ? 7 : 6;
  const rightMarginPercent = orientation === 'portrait' ? 7 : 6;
  const subtitleClearancePercent = Math.min(30, bottomMarginPercent + 4);

  return {
    orientation,
    aspectRatio: resolvedAspect,
    width,
    height,
    topMarginPercent,
    bottomMarginPercent,
    leftMarginPercent,
    rightMarginPercent,
    subtitleClearancePercent,
    safeBounds: {
      minXPercent: leftMarginPercent,
      maxXPercent: 100 - rightMarginPercent,
      minYPercent: topMarginPercent,
      maxYPercent: 100 - bottomMarginPercent,
    },
  };
}

/**
 * Computes legible pixel floors directly from the canvas dimensions so 16:9, 1:1,
 * and 9:16 compositions all maintain viewer readability without hardcoded 9:16 pixels.
 */
export function computeReadableTypeFloors(
  width: number,
  height: number
): ReadableTypographyScaleFloors {
  const shortSidePx = Math.max(360, Math.min(width, height));
  const scale = shortSidePx / 1080;

  return {
    shortSidePx,
    headlineMinPx: Math.max(24, Math.round(52 * scale)),
    headlineMaxPx: Math.max(48, Math.round(112 * scale)),
    headingMinPx: Math.max(18, Math.round(34 * scale)),
    headingMaxPx: Math.max(32, Math.round(64 * scale)),
    bodyMinPx: Math.max(14, Math.round(24 * scale)),
    bodyMaxPx: Math.max(20, Math.round(38 * scale)),
    labelMinPx: Math.max(12, Math.round(20 * scale)),
    captionMinPx: Math.max(12, Math.round(18 * scale)),
    subtitleMinPx: Math.max(16, Math.round(30 * scale)),
    subtitleMaxPx: Math.max(24, Math.round(50 * scale)),
    minSubjectPercentOfFrameHeight: 45,
  };
}

export const ASSET_PRIORITY_RULE = `ASSET PRIORITY & TEXT-FREE PLATE DISCIPLINE:
1. Uploaded product media & UI screenshots FIRST ("matchedUserAssetId" from AVAILABLE ASSETS): when showing software or a product, show real uploaded UI or product captures rather than generic stock or fabricated UI mockups.
2. Verified photographic/video stock SECOND (focus keywords on concrete visible subject & action, never compositor FX words).
3. Generated visual plates THIRD (clean atmospheric photography/environments ONLY when real footage/screenshots do not cover the beat — NEVER ask AI image generation to paint fake dashboard UI, fake logos, gibberish buttons, or empty black voids).
4. Procedural vector/shape accents LAST as restrained supporting framing.`;

export const VOICEOVER_MASTER_CLOCK_RULE = `VOICEOVER MASTER CLOCK RULE:
- When real voiceover recording + transcript segments are supplied ("voiceLed": true), the narrator's recorded speech IS the master clock.
- Scene cut points and scene durations MUST align to complete spoken sentence/clause boundaries.
- Voiceover playbackRate MUST stay 1.0 (NEVER time-stretch, chipmunk-speed, or truncate speech to fit a fixed 30s envelope).`;

export function buildDemoProductionDoctrine(params: {
  width: number;
  height: number;
  aspectRatio?: string;
  voiceLed?: boolean;
  includeClassicCardMode?: boolean;
}): string {
  const safe = computeAspectSafeZones(params.width, params.height, params.aspectRatio);
  const floors = computeReadableTypeFloors(params.width, params.height);

  const lines: string[] = [
    `SHARED VIDEO PRODUCTION DOCTRINE (${safe.width}x${safe.height} ${safe.aspectRatio} ${safe.orientation}):`,
    `- VISUAL-FIRST & TEXT-SCARCITY: Show concrete visuals/UI rather than repeating spoken narration as walls of text. Keep display headlines punchy (2-6 words), contrast-protected, and >= ${floors.headlineMinPx}px (minimum legible badge/label ${floors.labelMinPx}px) inside safe bounds x:${safe.safeBounds.minXPercent}..${safe.safeBounds.maxXPercent}%, y:${safe.safeBounds.minYPercent}..${safe.safeBounds.maxYPercent}%.`,
    `- SCREENSHOT FRAMING vs CARD MODE: Use "visualMode": "screen_hero" or "screen_detail" with "screenshotPlan": { "assetId", "focusRegion": { "x", "y", "width", "height" }, "readableElement" } whenever a dense UI screenshot needs tight full-bleed cropping so key controls occupy >= ${floors.minSubjectPercentOfFrameHeight}% of frame height cleanly.${params.includeClassicCardMode !== false ? ' Keep classic card / device-frame showcase layouts ("product_showcase" / "editorial_ui_showcase") only when the brief calls for framed mockups.' : ''}`,
    `- MOTIVATED CAMERA MOTION: Specify purposeful "cameraMove": { "type": "push_in" | "pan_lr" | "pan_rl" | "pull_out" | "hold", "fromScale", "toScale", "motivatedBy" } — camera motion should draw the viewer's eye toward the focal element or reveal context, never random jitter.`,
    `- LANGUAGE FIDELITY: Preserve Arabic without synthetic diacritics (tashkeel), mix RTL/LTR brand names naturally, and NEVER leak technical zone/preset IDs into visible copy.`,
    ASSET_PRIORITY_RULE,
  ];

  if (params.voiceLed) {
    lines.push(VOICEOVER_MASTER_CLOCK_RULE);
  }

  return lines.join('\n');
}
