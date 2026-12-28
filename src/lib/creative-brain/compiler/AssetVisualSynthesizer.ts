/**
 * Muejam Studio — Clean Brand-Agnostic Visual & Spatial Substrate Synthesizer
 *
 * Replaces legacy empty/dark fallback rectangles with intentional executable
 * compositions driven by `layoutArchetype`, `visualExecutionMode`, and per-scene
 * `scenePalette` tokens. Real visual imagery from user uploads, FLUX.2, or stock
 * takes precedence whenever bound.
 */

import { hexToRgba } from '@/lib/motion-graphics/composition-builders';
import { MotionElement } from '@/lib/motion-graphics/types';
import {
  CreativeColorPaletteSpec,
  CreativeScenePlan,
  SceneRequiredAsset,
  SpatialCompositionZone,
} from '../types';
import type { ExecutableSceneArtDirection } from './executable-art-direction';
import { sanitizeDisplayCopy } from './copy-sanitizer';

export interface SynthesizedZoneVisual {
  readonly kind: 'svg_image' | 'backdrop_shape';
  readonly svgDataUri?: string;
  readonly background?: string;
  readonly borderColor?: string;
  readonly borderWidth?: number;
  readonly borderRadius?: number;
  readonly opacity?: number;
  readonly boxShadow?: string;
}

export interface RectBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BoundProductAssetInput {
  url: string;
  mediaType: 'image' | 'video';
  naturalWidth?: number;
  naturalHeight?: number;
  title?: string;
  assetRequirementId?: string;
  trimBeforeSec?: number;
  durationSec?: number;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function svgToDataUri(svgMarkup: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
}

/**
 * Identifies spatial zones that represent layout constraints (negative space,
 * breathing room, safe areas) rather than visible visual objects.
 */
export function isLayoutConstraintOrNegativeSpaceZone(zone: SpatialCompositionZone): boolean {
  const idAndRole = `${zone.zoneId || ''} ${zone.role || ''}`.toLowerCase();
  if (
    /(^|[\s_-])(negative_?space|negative_?void|breathing_?room|safe_?area|safe_?zone|clear_?zone|empty_?space|text_?safe)([\s_-]|$)/i.test(
      idAndRole
    )
  ) {
    return true;
  }
  const desc = (zone.contentDescription || '').toLowerCase();
  if (
    /\b(empty\s+(bottom|top|left|right)\s+area|open\s+dark\s+void\s+for\s+breathing|empty\s+lower\s+third\s+for\s+subtext|breathing\s+room\s+and\s+optional\s+text)\b/i.test(
      desc
    ) &&
    !/clock|hands|phone|device|conductor|reel|screen|grid|ribbon/i.test(idAndRole)
  ) {
    return true;
  }
  return false;
}

function rectsIntersect(a: RectBox, b: RectBox, pad = 12): boolean {
  return !(
    a.x + a.w + pad <= b.x ||
    b.x + b.w + pad <= a.x ||
    a.y + a.h + pad <= b.y ||
    b.y + b.h + pad <= a.y
  );
}

function computeZoneUnionBox(
  zones: SpatialCompositionZone[],
  canvasW: number,
  canvasH: number
): RectBox {
  const nonBg = zones.filter((z) => z.layerDepth !== 'background');
  const pool = nonBg.length > 0 ? nonBg : zones;
  if (pool.length === 0) {
    return {
      x: Math.round(canvasW * 0.1),
      y: Math.round(canvasH * 0.18),
      w: Math.round(canvasW * 0.8),
      h: Math.round(canvasH * 0.56),
    };
  }
  let minX = canvasW;
  let minY = canvasH;
  let maxX = 0;
  let maxY = 0;
  for (const z of pool) {
    const x = ((z.boundsPercent?.x ?? 10) / 100) * canvasW;
    const y = ((z.boundsPercent?.y ?? 15) / 100) * canvasH;
    const w = ((z.boundsPercent?.width ?? 80) / 100) * canvasW;
    const h = ((z.boundsPercent?.height ?? 60) / 100) * canvasH;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + w);
    maxY = Math.max(maxY, y + h);
  }
  const safePadX = Math.round(canvasW * 0.06);
  const safePadY = Math.round(canvasH * 0.06);
  const x = Math.max(safePadX, Math.round(minX));
  const y = Math.max(safePadY, Math.round(minY));
  const w = Math.max(220, Math.min(canvasW - safePadX - x, Math.round(maxX - minX)));
  const h = Math.max(180, Math.min(canvasH - safePadY - y, Math.round(maxY - minY)));
  return { x, y, w, h };
}

function resolveFocalRegionAvoidingOccupied(
  preferred: RectBox,
  occupiedTextBoxes: RectBox[],
  canvasW: number,
  canvasH: number
): RectBox {
  const isPortrait = canvasH > canvasW * 1.1;
  const safePadX = Math.round(canvasW * (isPortrait ? 0.07 : 0.06));
  const safePadY = Math.round(canvasH * (isPortrait ? 0.1 : 0.06));
  const safePadBottom = Math.round(canvasH * (isPortrait ? 0.14 : 0.06));
  const maxW = canvasW - safePadX * 2;
  const maxH = canvasH - safePadY - safePadBottom;
  let box: RectBox = {
    x: Math.max(safePadX, Math.min(canvasW - safePadX - 180, preferred.x)),
    y: Math.max(safePadY, Math.min(canvasH - safePadBottom - 140, preferred.y)),
    w: Math.min(maxW, Math.max(180, preferred.w)),
    h: Math.min(maxH, Math.max(140, preferred.h)),
  };

  if (!occupiedTextBoxes.some((o) => rectsIntersect(box, o, 14))) {
    return box;
  }

  // Try vertical & horizontal clear bands and pick the largest unobstructed focal region
  const lowestBottom = occupiedTextBoxes.reduce((m, o) => Math.max(m, o.y + o.h), safePadY);
  const highestTop = occupiedTextBoxes.reduce((m, o) => Math.min(m, o.y), canvasH - safePadBottom);
  const rightmostOccupied = occupiedTextBoxes.reduce((m, o) => Math.max(m, o.x + o.w), safePadX);
  const leftmostOccupied = occupiedTextBoxes.reduce((m, o) => Math.min(m, o.x), canvasW - safePadX);

  const candidates: RectBox[] = [];

  const spaceBelow = canvasH - safePadBottom - (lowestBottom + 22);
  if (spaceBelow >= 160) {
    candidates.push({
      x: safePadX,
      y: Math.round(lowestBottom + 22),
      w: Math.min(maxW, Math.max(box.w, Math.round(canvasW * 0.84))),
      h: Math.min(maxH, Math.round(spaceBelow)),
    });
  }

  const spaceAbove = highestTop - 22 - safePadY;
  if (spaceAbove >= 160) {
    const h = Math.min(maxH, Math.round(spaceAbove));
    candidates.push({
      x: safePadX,
      y: Math.max(safePadY, Math.round(highestTop - 22 - h)),
      w: Math.min(maxW, Math.max(box.w, Math.round(canvasW * 0.84))),
      h,
    });
  }

  if (!isPortrait) {
    const spaceRight = canvasW - safePadX - (rightmostOccupied + 24);
    if (spaceRight >= 360) {
      candidates.push({
        x: Math.round(rightmostOccupied + 24),
        y: safePadY + Math.round(maxH * 0.06),
        w: Math.round(spaceRight),
        h: Math.round(maxH * 0.88),
      });
    }
    const spaceLeft = leftmostOccupied - 24 - safePadX;
    if (spaceLeft >= 360) {
      candidates.push({
        x: safePadX,
        y: safePadY + Math.round(maxH * 0.06),
        w: Math.round(spaceLeft),
        h: Math.round(maxH * 0.88),
      });
    }
  }

  const clearCandidates = candidates.filter((c) => !occupiedTextBoxes.some((o) => rectsIntersect(c, o, 12)));
  const pool = clearCandidates.length > 0 ? clearCandidates : candidates;
  if (pool.length > 0) {
    pool.sort((a, b) => b.w * b.h - a.w * a.h);
    return pool[0];
  }

  return box;
}

function shortenBeatLabel(raw: string, fallback: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return fallback;
  const words = trimmed.split(/\s+/).slice(0, 3).join(' ');
  return words.length > 26 ? `${words.slice(0, 23)}…` : words;
}

/**
 * Generates intentional, multi-element executable MotionElements tailored to
 * `layoutArchetype` and `visualExecutionMode` when external media is unresolved,
 * completely replacing empty dark fallback rectangles.
 */
export function synthesizeExecutableLayoutElements(params: {
  scene: CreativeScenePlan;
  executableArt: ExecutableSceneArtDirection;
  palette: CreativeColorPaletteSpec;
  canvasW: number;
  canvasH: number;
  timeOffset: number;
  effectiveDurationSec: number;
  idPrefix: string;
  contentZones: SpatialCompositionZone[];
  occupiedTextBoxes?: RectBox[];
  fonts: { displayFont: string; bodyFont: string; monoFont: string };
  direction: 'rtl' | 'ltr';
  boundProductAsset?: BoundProductAssetInput;
}): MotionElement[] {
  const {
    scene,
    executableArt,
    palette,
    canvasW,
    canvasH,
    timeOffset,
    effectiveDurationSec,
    idPrefix,
    contentZones,
    occupiedTextBoxes = [],
    fonts,
    direction,
    boundProductAsset,
  } = params;

  const out: MotionElement[] = [];
  const t0 = Number(timeOffset.toFixed(3));
  const dur = Math.max(0.6, Number(effectiveDurationSec.toFixed(3)));
  const isOpeningScene = scene.sceneNumber === 1;
  const unionBox = computeZoneUnionBox(contentZones, canvasW, canvasH);
  const focal = resolveFocalRegionAvoidingOccupied(unionBox, occupiedTextBoxes, canvasW, canvasH);

  const archetype = executableArt.layoutArchetype;
  const mode = executableArt.visualExecutionMode;
  const accent = palette.accent || palette.secondary;
  const isPortrait = canvasH > canvasW * 1.1;
  const shortEdgeScale = Math.max(0.25, Math.min(canvasW, canvasH) / 1080);

  if (archetype === 'brand_lockup' || mode === 'brand_lockup_reveal') {
    // Rising horizon glow orb + optional secondary preview card if room exists without overlap
    const glowSize = Math.round(Math.min(canvasW, canvasH) * 0.68);
    out.push({
      id: `${idPrefix}exec_horizon_bloom_${scene.sceneId}`,
      type: 'shape',
      shapeKind: 'circle',
      name: 'Brand Reveal Horizon Glow',
      x: Math.round((canvasW - glowSize) / 2),
      y: Math.round(canvasH * 0.14),
      width: glowSize,
      height: glowSize,
      coordinateSpace: 'px',
      opacity: 0.72,
      zIndex: 4,
      depthFactor: 0.45,
      startTime: t0,
      duration: dur,
      mixBlendMode: 'screen',
      fillColor: palette.primary,
      backgroundColor: palette.primary,
      ...({
        background: `radial-gradient(circle, ${hexToRgba(palette.primary, 0.42)} 0%, ${hexToRgba(palette.secondary, 0.2)} 45%, rgba(0,0,0,0) 72%)`,
      } as Record<string, unknown>),
      animation: {
        entrance: { type: 'scale_up', startTime: 0, duration: 0.75, easing: 'easeOutCubic' },
        continuous: { type: 'breathing_glow', duration: 3.4, intensity: 0.9 },
      },
    } as MotionElement);

    // Compact preview window below/above lockup if space is clear
    const cardW = Math.round(canvasW * 0.44);
    const cardH = Math.round(canvasH * 0.14);
    const candidateBelow: RectBox = {
      x: Math.round((canvasW - cardW) / 2),
      y: Math.round(canvasH * 0.72),
      w: cardW,
      h: cardH,
    };
    const candidateAbove: RectBox = {
      x: Math.round((canvasW - cardW) / 2),
      y: Math.round(canvasH * 0.16),
      w: cardW,
      h: cardH,
    };
    const chosenCard = !occupiedTextBoxes.some((o) => rectsIntersect(candidateBelow, o, 14))
      ? candidateBelow
      : !occupiedTextBoxes.some((o) => rectsIntersect(candidateAbove, o, 14))
        ? candidateAbove
        : null;

    if (chosenCard) {
      out.push({
        id: `${idPrefix}exec_brand_preview_${scene.sceneId}`,
        type: 'card',
        name: 'Brand Showcase Frame',
        text: '',
        content: '',
        x: chosenCard.x,
        y: chosenCard.y,
        width: chosenCard.w,
        height: chosenCard.h,
        coordinateSpace: 'px',
        opacity: 0.9,
        zIndex: 8,
        depthFactor: 1.15,
        startTime: Number((t0 + 0.45).toFixed(3)),
        duration: Math.max(0.5, Number((dur - 0.45).toFixed(3))),
        backgroundColor: hexToRgba(palette.surface, 0.88),
        borderColor: hexToRgba(palette.primary, 0.45),
        borderWidth: 1.5,
        borderRadius: 18,
        boxShadow: `0 18px 44px ${hexToRgba('#000000', 0.45)}`,
        ...({
          background: `linear-gradient(135deg, ${hexToRgba(palette.secondary, 0.34)} 0%, ${hexToRgba(palette.surface, 0.92)} 55%, ${hexToRgba(palette.primary, 0.26)} 100%)`,
        } as Record<string, unknown>),
        animation: {
          entrance: { type: 'slide_in_up', startTime: 0, duration: 0.6, easing: 'easeOutCubic' },
        },
      } as MotionElement);

      out.push({
        id: `${idPrefix}exec_brand_bar_${scene.sceneId}`,
        type: 'progress_bar',
        name: 'Brand Render Polish Bar',
        progress: 100,
        x: chosenCard.x + 28,
        y: chosenCard.y + Math.round(chosenCard.h * 0.62),
        width: chosenCard.w - 56,
        height: 10,
        coordinateSpace: 'px',
        opacity: 0.95,
        zIndex: 9,
        depthFactor: 1.18,
        startTime: Number((t0 + 0.65).toFixed(3)),
        duration: Math.max(0.5, Number((dur - 0.65).toFixed(3))),
        fillColor: palette.primary,
        backgroundColor: palette.primary,
      } as MotionElement);
    }

    return out;
  }

  if (archetype === 'kinetic_type') {
    // Meditative focal orb + delicate concentric horizon ring preserving wide negative space
    const orbSize = Math.round(Math.min(canvasW, canvasH) * 0.24);
    const ringSize = Math.round(orbSize * 1.9);
    const cx = Math.round(canvasW * 0.5);
    const cy = Math.round(canvasH * 0.48);

    out.push({
      id: `${idPrefix}exec_seed_halo_${scene.sceneId}`,
      type: 'shape',
      shapeKind: 'circle',
      name: 'Focal Resonance Halo',
      x: cx - Math.round(ringSize / 2),
      y: cy - Math.round(ringSize / 2),
      width: ringSize,
      height: ringSize,
      coordinateSpace: 'px',
      opacity: 0.55,
      zIndex: 5,
      depthFactor: 0.75,
      startTime: t0,
      duration: dur,
      mixBlendMode: 'screen',
      fillColor: 'transparent',
      backgroundColor: 'transparent',
      borderColor: hexToRgba(palette.primary, 0.42),
      borderWidth: 2,
      animation: {
        entrance: { type: 'scale_up', startTime: 0, duration: 0.9, easing: 'easeOutCubic' },
        continuous: { type: 'breathing_glow', duration: 3.6, intensity: 1.0 },
      },
    } as MotionElement);

    out.push({
      id: `${idPrefix}exec_seed_core_${scene.sceneId}`,
      type: 'shape',
      shapeKind: 'circle',
      name: 'Luminous Focal Core',
      x: cx - Math.round(orbSize / 2),
      y: cy - Math.round(orbSize / 2),
      width: orbSize,
      height: orbSize,
      coordinateSpace: 'px',
      opacity: 0.96,
      zIndex: 8,
      depthFactor: 1.1,
      startTime: t0,
      duration: dur,
      mixBlendMode: 'screen',
      fillColor: palette.primary,
      backgroundColor: palette.primary,
      ...({
        background: `radial-gradient(circle, ${accent} 0%, ${hexToRgba(palette.primary, 0.65)} 38%, rgba(0,0,0,0) 72%)`,
      } as Record<string, unknown>),
      animation: {
        entrance: { type: 'pop_in', startTime: 0, duration: 0.7, easing: 'easeOutBack' },
        continuous: { type: 'breathing_glow', duration: 2.8, intensity: 1.2 },
      },
    } as MotionElement);

    return out;
  }

  if (archetype === 'split_editorial' && !boundProductAsset?.url) {
    // Focal tension dial in upper/focal region + 3 cascading rhythm strips with parentId + motionGroup
    const splitGroupId = `${idPrefix}mg_split_${scene.sceneId}`;
    const dialSize = Math.round(Math.min(focal.w, focal.h) * 0.42);
    const dialX = focal.x + Math.round((focal.w - dialSize) / 2);
    const dialY = focal.y + Math.round(focal.h * 0.04);

    out.push({
      id: `${idPrefix}exec_tension_dial_${scene.sceneId}`,
      type: 'shape',
      shapeKind: 'circle',
      name: 'Focal Rhythm Ring',
      groupId: splitGroupId,
      motionGroup: { id: splitGroupId, staggerIndex: 0, staggerDelaySec: 0.09, inheritTransform: true },
      x: dialX,
      y: dialY,
      width: dialSize,
      height: dialSize,
      coordinateSpace: 'px',
      opacity: 0.92,
      zIndex: 6,
      depthFactor: 0.72,
      startTime: t0,
      duration: dur,
      fillColor: palette.surface,
      backgroundColor: palette.surface,
      borderColor: accent,
      borderWidth: 3,
      ...({
        background: `radial-gradient(circle, ${hexToRgba(palette.primary, 0.36)} 0%, ${hexToRgba(palette.surface, 0.85)} 62%, ${hexToRgba(palette.secondary, 0.28)} 100%)`,
      } as Record<string, unknown>),
      animation: {
        entrance: {
          type: 'scale_up',
          startTime: 0,
          duration: 0.45,
          easing: 'easeOutExpo',
          initialOpacity: isOpeningScene ? 1 : 0,
        },
        continuous: { type: 'pulse', duration: 1.6, intensity: 1.1 },
      },
    } as MotionElement);

    const stripCount = 3;
    const stripAreaY = dialY + dialSize + 24;
    const stripGap = 16;
    const stripH = Math.max(44, Math.min(72, Math.round((focal.y + focal.h - stripAreaY - stripGap * 2) / stripCount)));
    for (let i = 0; i < stripCount; i++) {
      const sy = stripAreaY + i * (stripH + stripGap);
      if (sy + stripH > canvasH - Math.round(canvasH * 0.06)) break;
      const barStart = Number((t0 + 0.12 + i * 0.12).toFixed(3));
      const stripColor = i % 2 === 0 ? palette.primary : palette.secondary;
      const stripCardId = `${idPrefix}exec_strip_card_${i + 1}_${scene.sceneId}`;

      out.push({
        id: stripCardId,
        type: 'card',
        name: `Editorial Rhythm Layer ${i + 1}`,
        groupId: splitGroupId,
        motionGroup: { id: splitGroupId, staggerIndex: i + 1, staggerDelaySec: 0.09, inheritTransform: true },
        text: '',
        content: '',
        x: focal.x + (i % 2 === 1 ? 24 : 0),
        y: sy,
        width: focal.w - 24,
        height: stripH,
        coordinateSpace: 'px',
        opacity: 0.92,
        zIndex: 9 + i,
        depthFactor: 1.15 + i * 0.12,
        startTime: barStart,
        duration: Math.max(0.5, Number((dur - (barStart - t0)).toFixed(3))),
        backgroundColor: hexToRgba(palette.surface, 0.9),
        borderColor: hexToRgba(stripColor, 0.55),
        borderWidth: 1.5,
        borderRadius: 12,
        ...({
          background: `linear-gradient(90deg, ${hexToRgba(stripColor, 0.28)} 0%, ${hexToRgba(palette.surface, 0.94)} 100%)`,
        } as Record<string, unknown>),
        animation: {
          entrance: { type: i % 2 === 0 ? 'slide_in_left' : 'slide_in_right', startTime: 0, duration: 0.4, easing: 'easeOutExpo' },
        },
      } as MotionElement);

      out.push({
        id: `${idPrefix}exec_strip_bar_${i + 1}_${scene.sceneId}`,
        type: 'progress_bar',
        name: `Cadence Meter ${i + 1}`,
        parentId: stripCardId,
        groupId: splitGroupId,
        motionGroup: { id: splitGroupId, staggerIndex: i + 1, staggerDelaySec: 0.09, inheritTransform: true },
        progressValue: 42 + i * 24,
        progressDelaySec: 0.12,
        progressDurationSec: 0.85,
        progressEasing: 'easeOutExpo',
        x: focal.x + (i % 2 === 1 ? 44 : 20),
        y: sy + Math.round((stripH - 10) / 2),
        width: Math.max(120, focal.w - 84),
        height: 10,
        coordinateSpace: 'px',
        opacity: 0.95,
        zIndex: 10 + i,
        depthFactor: 1.2 + i * 0.12,
        startTime: barStart,
        duration: Math.max(0.5, Number((dur - (barStart - t0)).toFixed(3))),
        fillColor: stripColor,
        backgroundColor: stripColor,
      } as MotionElement);
    }

    return out;
  }

  if (archetype === 'product_showcase' || mode === 'editorial_ui_showcase' || Boolean(boundProductAsset?.url)) {
    // Composable, Native-Timeline-editable device mockup (`browser_window` or `mobile_phone`)
    // linked via `parentId` + `motionGroup` for coordinated spring choreography.
    const assetIsPortrait =
      boundProductAsset?.naturalWidth && boundProductAsset?.naturalHeight
        ? boundProductAsset.naturalHeight > boundProductAsset.naturalWidth * 1.05
        : undefined;
    const useMobilePhone = assetIsPortrait !== undefined ? assetIsPortrait : isPortrait;
    const groupId = `${idPrefix}mg_showcase_${scene.sceneId}`;

    // Gather sanitized audience-facing UI card/pin labels (never timingBeats or internal IDs)
    const sanitizedShowcaseCards = (scene.uiShowcaseCards || [])
      .map((c) => ({
        title: sanitizeDisplayCopy(c.title, { direction, sourceKind: 'ui_card', maxLength: 34 }) || '',
        subtitle: sanitizeDisplayCopy(c.subtitle, { direction, sourceKind: 'supporting_copy', maxLength: 44 }) || '',
        badge: sanitizeDisplayCopy(c.badge, { direction, sourceKind: 'badge', maxLength: 18 }) || '',
      }))
      .filter((c) => c.title.length > 0);
    const sceneCallouts = (scene.textAndTypography?.calloutElements || [])
      .map((c) => sanitizeDisplayCopy(c.label, { direction, sourceKind: 'badge', maxLength: 28 }) || '')
      .filter((s) => s.length > 0);

    const frameId = useMobilePhone
      ? `${idPrefix}exec_mobile_phone_${scene.sceneId}`
      : `${idPrefix}exec_browser_window_${scene.sceneId}`;

    let frameW: number;
    let frameH: number;
    let frameX: number;
    let frameY: number;
    let screenX: number;
    let screenY: number;
    let screenW: number;
    let screenH: number;

    if (useMobilePhone) {
      const maxPhoneH = Math.min(focal.h, Math.round(canvasH * (isPortrait ? 0.58 : 0.78)));
      const idealPhoneW = Math.round(maxPhoneH * 0.56);
      frameW = Math.max(280, Math.min(focal.w, Math.min(Math.round(canvasW * 0.78), idealPhoneW)));
      frameH = Math.max(360, Math.min(maxPhoneH, Math.round(frameW / 0.54)));
      frameX = focal.x + Math.round((focal.w - frameW) / 2);
      frameY = focal.y + Math.round((focal.h - frameH) / 2);

      const bezel = Math.max(12, Math.round(frameW * 0.032));
      const topBar = Math.max(36, Math.round(frameH * 0.065));
      const bottomBar = Math.max(24, Math.round(frameH * 0.045));
      screenX = frameX + bezel;
      screenY = frameY + topBar;
      screenW = Math.max(160, frameW - bezel * 2);
      screenH = Math.max(180, frameH - topBar - bottomBar);

      // Mobile Phone Bezel Parent Frame
      out.push({
        id: frameId,
        type: 'card',
        name: 'Mobile Phone Frame',
        groupId,
        motionGroup: { id: groupId, staggerIndex: 0, staggerDelaySec: 0.08, inheritTransform: true },
        springConfig: { stiffness: 180, damping: 22, mass: 1 },
        text: '',
        content: '',
        x: frameX,
        y: frameY,
        width: frameW,
        height: frameH,
        coordinateSpace: 'px',
        opacity: 0.98,
        zIndex: 7,
        depthFactor: 0.95,
        startTime: t0,
        duration: dur,
        backgroundColor: hexToRgba(palette.surface, 0.96),
        borderColor: hexToRgba(palette.primary, 0.62),
        borderWidth: 3,
        borderRadius: 38,
        boxShadow: `0 26px 64px ${hexToRgba('#000000', 0.55)}`,
        ...({
          background: `linear-gradient(160deg, ${hexToRgba(palette.surface, 0.98)} 0%, ${hexToRgba(palette.background, 0.96)} 100%)`,
        } as Record<string, unknown>),
        animation: {
          entrance: {
            type: 'slide_in_up',
            startTime: 0,
            duration: 0.55,
            easing: 'spring',
            initialOpacity: isOpeningScene ? 1 : 0,
          },
        },
      } as MotionElement);

      // Dynamic Island Notch (child of phone frame)
      const notchW = Math.max(72, Math.round(frameW * 0.28));
      const notchH = Math.max(14, Math.round(topBar * 0.42));
      out.push({
        id: `${idPrefix}exec_phone_notch_${scene.sceneId}`,
        type: 'shape',
        shapeKind: 'pill',
        name: 'Phone Dynamic Island',
        parentId: frameId,
        groupId,
        motionGroup: { id: groupId, staggerIndex: 0, staggerDelaySec: 0.08, inheritTransform: true },
        x: frameX + Math.round((frameW - notchW) / 2),
        y: frameY + Math.round((topBar - notchH) / 2),
        width: notchW,
        height: notchH,
        coordinateSpace: 'px',
        opacity: 0.95,
        zIndex: 11,
        depthFactor: 0.96,
        startTime: t0,
        duration: dur,
        fillColor: '#05070D',
        backgroundColor: '#05070D',
        borderRadius: Math.round(notchH / 2),
      } as MotionElement);

      // Home Indicator Pill (child of phone frame)
      const homeW = Math.max(64, Math.round(frameW * 0.32));
      out.push({
        id: `${idPrefix}exec_phone_home_${scene.sceneId}`,
        type: 'shape',
        shapeKind: 'pill',
        name: 'Phone Home Indicator',
        parentId: frameId,
        groupId,
        motionGroup: { id: groupId, staggerIndex: 0, staggerDelaySec: 0.08, inheritTransform: true },
        x: frameX + Math.round((frameW - homeW) / 2),
        y: frameY + frameH - Math.round(bottomBar * 0.58),
        width: homeW,
        height: 5,
        coordinateSpace: 'px',
        opacity: 0.55,
        zIndex: 11,
        depthFactor: 0.96,
        startTime: t0,
        duration: dur,
        fillColor: palette.textMuted || '#94A3B8',
        backgroundColor: palette.textMuted || '#94A3B8',
        borderRadius: 3,
      } as MotionElement);
    } else {
      frameW = Math.min(focal.w, Math.round(canvasW * 0.84));
      frameH = Math.min(focal.h, Math.round(canvasH * 0.68));
      frameX = focal.x + Math.round((focal.w - frameW) / 2);
      frameY = focal.y + Math.round((focal.h - frameH) / 2);

      const headerH = Math.max(40, Math.min(54, Math.round(frameH * 0.095)));
      const innerPad = 16;
      screenX = frameX + innerPad;
      screenY = frameY + headerH + 10;
      screenW = Math.max(200, frameW - innerPad * 2);
      screenH = Math.max(160, frameH - headerH - 22);

      // Browser Window Parent Frame
      out.push({
        id: frameId,
        type: 'card',
        name: 'Browser Window Frame',
        groupId,
        motionGroup: { id: groupId, staggerIndex: 0, staggerDelaySec: 0.08, inheritTransform: true },
        springConfig: { stiffness: 180, damping: 22, mass: 1 },
        text: '',
        content: '',
        x: frameX,
        y: frameY,
        width: frameW,
        height: frameH,
        coordinateSpace: 'px',
        opacity: 0.96,
        zIndex: 7,
        depthFactor: 0.95,
        startTime: t0,
        duration: dur,
        backgroundColor: hexToRgba(palette.surface, 0.94),
        borderColor: hexToRgba(palette.primary, 0.52),
        borderWidth: 2,
        borderRadius: 20,
        boxShadow: `0 24px 60px ${hexToRgba('#000000', 0.52)}`,
        ...({
          background: `linear-gradient(155deg, ${hexToRgba(palette.surface, 0.97)} 0%, ${hexToRgba(palette.background, 0.94)} 100%)`,
        } as Record<string, unknown>),
        animation: {
          entrance: {
            type: 'scale_up',
            startTime: 0,
            duration: 0.55,
            easing: 'spring',
            initialOpacity: isOpeningScene ? 1 : 0,
          },
        },
      } as MotionElement);

      // Browser Top Chrome Bar + 3 Window Control Dots + Sanitized App Bar Pill
      const dotColors = ['#EF4444', '#F59E0B', '#10B981'];
      const dotSize = 11;
      const dotY = frameY + Math.round((headerH - dotSize) / 2);
      for (let d = 0; d < 3; d++) {
        out.push({
          id: `${idPrefix}exec_browser_dot_${d + 1}_${scene.sceneId}`,
          type: 'shape',
          shapeKind: 'circle',
          name: `Window Control ${d + 1}`,
          parentId: frameId,
          groupId,
          motionGroup: { id: groupId, staggerIndex: 0, staggerDelaySec: 0.08, inheritTransform: true },
          x: frameX + 20 + d * 20,
          y: dotY,
          width: dotSize,
          height: dotSize,
          coordinateSpace: 'px',
          opacity: 0.9,
          zIndex: 10,
          depthFactor: 0.96,
          startTime: t0,
          duration: dur,
          fillColor: dotColors[d],
          backgroundColor: dotColors[d],
        } as MotionElement);
      }

      const appBarW = Math.min(340, Math.round(frameW * 0.42));
      const appBarH = Math.max(22, Math.round(headerH * 0.56));
      const appBarLabel =
        sanitizeDisplayCopy(executableArt.resolvedBrandName, {
          direction,
          sourceKind: 'brand_wordmark',
          maxLength: 24,
        }) || '';
      out.push({
        id: `${idPrefix}exec_browser_url_${scene.sceneId}`,
        type: 'card',
        name: 'Browser Address Bar',
        parentId: frameId,
        groupId,
        motionGroup: { id: groupId, staggerIndex: 0, staggerDelaySec: 0.08, inheritTransform: true },
        text: appBarLabel,
        content: appBarLabel,
        x: frameX + Math.round((frameW - appBarW) / 2),
        y: frameY + Math.round((headerH - appBarH) / 2),
        width: appBarW,
        height: appBarH,
        coordinateSpace: 'px',
        opacity: 0.85,
        zIndex: 10,
        depthFactor: 0.96,
        startTime: t0,
        duration: dur,
        fontFamily: fonts.bodyFont,
        fontSize: Math.max(12, Math.round(14 * shortEdgeScale)),
        fontWeight: 600,
        color: palette.textMuted || '#94A3B8',
        textColor: palette.textMuted || '#94A3B8',
        textAlign: 'center',
        direction,
        backgroundColor: hexToRgba(palette.background, 0.65),
        borderColor: hexToRgba(palette.primary, 0.25),
        borderWidth: 1,
        borderRadius: Math.round(appBarH / 2),
      } as MotionElement);

      out.push({
        id: `${idPrefix}exec_ui_header_rule_${scene.sceneId}`,
        type: 'divider',
        name: 'Browser Header Divider',
        parentId: frameId,
        groupId,
        motionGroup: { id: groupId, staggerIndex: 0, staggerDelaySec: 0.08, inheritTransform: true },
        x: frameX + 16,
        y: frameY + headerH,
        width: frameW - 32,
        height: 2,
        coordinateSpace: 'px',
        opacity: 0.72,
        zIndex: 10,
        depthFactor: 0.96,
        startTime: t0,
        duration: dur,
        fillColor: palette.primary,
        backgroundColor: palette.primary,
      } as MotionElement);
    }

    if (boundProductAsset?.url) {
      // Real Product Screenshot / Screen Recording framed inside the device screen
      const isVid = boundProductAsset.mediaType === 'video';
      out.push({
        id: `${idPrefix}exec_product_media_${scene.sceneId}`,
        type: isVid ? 'video' : 'image',
        name: boundProductAsset.title || 'Product Showcase Media',
        parentId: frameId,
        groupId,
        motionGroup: { id: groupId, staggerIndex: 1, staggerDelaySec: 0.08, inheritTransform: true },
        slotId: boundProductAsset.assetRequirementId || `product_${scene.sceneId}`,
        src: boundProductAsset.url,
        mediaUrl: boundProductAsset.url,
        mediaFit: 'cover',
        x: screenX,
        y: screenY,
        width: screenW,
        height: screenH,
        coordinateSpace: 'px',
        opacity: 1,
        zIndex: 9,
        depthFactor: 0.98,
        startTime: t0,
        duration: dur,
        borderRadius: useMobilePhone ? 24 : 12,
        borderColor: hexToRgba(palette.primary, 0.24),
        borderWidth: 1,
        panZoom: {
          startScale: 1.0,
          endScale: 1.08,
          startX: 0,
          endX: 0,
          startY: 0,
          endY: -2,
          easing: 'easeInOutCubic',
        },
        ...(isVid
          ? ({
              trimBefore: boundProductAsset.trimBeforeSec ?? 0,
              muted: true,
              volume: 0,
            } as Record<string, unknown>)
          : {}),
        animation: {
          entrance: {
            type: 'fade_in',
            startTime: 0,
            duration: 0.35,
            easing: 'easeOutCubic',
            initialOpacity: isOpeningScene ? 1 : 0,
          },
        },
      } as MotionElement);

      // Animated Spotlight Highlight Ring over focal UI area
      const spotW = Math.round(screenW * 0.56);
      const spotH = Math.round(screenH * 0.28);
      out.push({
        id: `${idPrefix}exec_product_spotlight_${scene.sceneId}`,
        type: 'shape',
        shapeKind: 'rectangle',
        name: 'Product Feature Spotlight',
        parentId: frameId,
        groupId,
        motionGroup: { id: groupId, staggerIndex: 2, staggerDelaySec: 0.1, inheritTransform: true },
        x: screenX + Math.round((screenW - spotW) / 2),
        y: screenY + Math.round(screenH * 0.28),
        width: spotW,
        height: spotH,
        coordinateSpace: 'px',
        opacity: 0.92,
        zIndex: 12,
        depthFactor: 1.02,
        startTime: Number((t0 + 0.35).toFixed(3)),
        duration: Math.max(0.5, Number((dur - 0.35).toFixed(3))),
        fillColor: 'transparent',
        backgroundColor: 'transparent',
        borderColor: accent,
        borderWidth: 2.5,
        borderRadius: 14,
        boxShadow: `0 0 24px ${hexToRgba(accent, 0.45)}`,
        animation: {
          entrance: { type: 'pop_in', startTime: 0, duration: 0.4, easing: 'easeOutExpo' },
          continuous: { type: 'pulse', duration: 2.4, intensity: 1.03 },
        },
      } as MotionElement);

      // Up to 2 staggered sanitized callout pins linked to the device frame
      const pinLabels = [
        ...sanitizedShowcaseCards.map((c) => c.badge || c.title),
        ...sceneCallouts,
      ].slice(0, 2);

      pinLabels.forEach((label, pIdx) => {
        const pinW = Math.min(Math.round(screenW * 0.62), Math.round(280 * shortEdgeScale));
        const pinH = Math.max(40, Math.round(46 * shortEdgeScale));
        const pinX = pIdx === 0 ? screenX + 16 : screenX + screenW - pinW - 16;
        const pinY = pIdx === 0 ? screenY + 18 : screenY + screenH - pinH - 18;
        const pinStart = Number((t0 + 0.42 + pIdx * 0.16).toFixed(3));
        const pinColor = pIdx === 0 ? palette.primary : accent;

        out.push({
          id: `${idPrefix}exec_product_pin_${pIdx + 1}_${scene.sceneId}`,
          type: 'badge',
          name: `Product Callout Pin ${pIdx + 1}`,
          parentId: frameId,
          groupId,
          motionGroup: { id: groupId, staggerIndex: 3 + pIdx, staggerDelaySec: 0.1, inheritTransform: true },
          text: label,
          content: label,
          x: pinX,
          y: pinY,
          width: pinW,
          height: pinH,
          coordinateSpace: 'px',
          opacity: 0.96,
          zIndex: 13 + pIdx,
          depthFactor: 1.08,
          startTime: pinStart,
          duration: Math.max(0.4, Number((dur - (pinStart - t0)).toFixed(3))),
          fontFamily: fonts.bodyFont,
          fontSize: Math.max(15, Math.round(18 * shortEdgeScale)),
          fontWeight: 700,
          color: palette.textPrimary,
          textColor: palette.textPrimary,
          textAlign: 'center',
          direction,
          backgroundColor: hexToRgba(palette.surface, 0.92),
          borderColor: hexToRgba(pinColor, 0.78),
          borderWidth: 1.5,
          borderRadius: Math.round(pinH / 2),
          boxShadow: `0 10px 26px ${hexToRgba('#000000', 0.45)}`,
          animation: {
            entrance: { type: 'pop_in', startTime: 0, duration: 0.38, easing: 'spring' },
          },
        } as MotionElement);
      });
    } else {
      // Synthesized Domain-Authentic Animated UI Cards inside the device viewport (zero leaked beats)
      const laneCount = 3;
      const laneGap = 14;
      const bottomBarReserve = 34;
      const laneH = Math.max(
        46,
        Math.round((screenH - bottomBarReserve - laneGap * (laneCount - 1)) / laneCount)
      );
      const cardColors = [palette.primary, palette.secondary, accent];

      for (let i = 0; i < laneCount; i++) {
        const ly = screenY + i * (laneH + laneGap);
        const cardStart = Number((t0 + (isOpeningScene ? 0 : 0.16) + i * 0.1).toFixed(3));
        const cardCopy = sanitizedShowcaseCards[i]?.title || sceneCallouts[i] || '';
        const cColor = cardColors[i % cardColors.length];

        out.push({
          id: `${idPrefix}exec_ui_clip_${i + 1}_${scene.sceneId}`,
          type: 'card',
          name: `UI Showcase Card ${i + 1}`,
          parentId: frameId,
          groupId,
          motionGroup: { id: groupId, staggerIndex: i + 1, staggerDelaySec: 0.09, inheritTransform: true },
          springConfig: { stiffness: 190, damping: 21, mass: 1 },
          text: cardCopy,
          content: cardCopy,
          x: screenX + (useMobilePhone ? 0 : i * 12),
          y: ly,
          width: Math.max(150, screenW - (useMobilePhone ? 0 : i * 12)),
          height: laneH,
          coordinateSpace: 'px',
          opacity: 0.95,
          zIndex: 10 + i,
          depthFactor: 1.04 + i * 0.06,
          startTime: cardStart,
          duration: Math.max(0.5, Number((dur - (cardStart - t0)).toFixed(3))),
          fontFamily: fonts.bodyFont,
          fontSize: Math.max(16, Math.round(22 * shortEdgeScale)),
          fontWeight: 700,
          color: palette.textPrimary,
          textColor: palette.textPrimary,
          textAlign: direction === 'rtl' ? 'right' : 'left',
          direction,
          backgroundColor: hexToRgba(palette.surface, 0.95),
          borderColor: hexToRgba(cColor, 0.72),
          borderWidth: 1.5,
          borderRadius: 12,
          ...({
            background: `linear-gradient(90deg, ${hexToRgba(cColor, 0.28)} 0%, ${hexToRgba(palette.surface, 0.94)} 88%)`,
          } as Record<string, unknown>),
          animation: {
            entrance: {
              type: 'pop_in',
              startTime: 0,
              duration: 0.42,
              easing: 'spring',
              initialOpacity: isOpeningScene && i === 0 ? 1 : 0,
            },
          },
        } as MotionElement);
      }

      // Bottom active progress rail linked to the device frame
      out.push({
        id: `${idPrefix}exec_ui_progress_${scene.sceneId}`,
        type: 'progress_bar',
        name: 'Sequence Sync Progress',
        parentId: frameId,
        groupId,
        motionGroup: { id: groupId, staggerIndex: 4, staggerDelaySec: 0.09, inheritTransform: true },
        progressValue: 100,
        progressDelaySec: 0.25,
        progressDurationSec: Math.min(1.8, dur * 0.5),
        progressEasing: 'easeOutExpo',
        x: screenX,
        y: screenY + screenH - 16,
        width: screenW,
        height: 10,
        coordinateSpace: 'px',
        opacity: 0.95,
        zIndex: 14,
        depthFactor: 1.12,
        startTime: Number((t0 + 0.25).toFixed(3)),
        duration: Math.max(0.5, Number((dur - 0.25).toFixed(3))),
        fillColor: accent,
        backgroundColor: accent,
      } as MotionElement);
    }

    return out;
  }

  if (archetype === 'layered_glass_cards' || mode === 'data_story_cards') {
    // Central luminous preview frame + 2 staggered floating action cards linked via parentId + motionGroup
    const storyGroupId = `${idPrefix}mg_story_${scene.sceneId}`;
    const storyFrameId = `${idPrefix}exec_story_frame_${scene.sceneId}`;
    const frameW = Math.min(focal.w, Math.round(canvasW * (isPortrait ? 0.8 : 0.62)));
    const frameH = Math.min(Math.round(focal.h * 0.64), Math.round(canvasH * 0.42));
    const frameX = focal.x + Math.round((focal.w - frameW) / 2);
    const frameY = focal.y + Math.round((focal.h - frameH) * 0.26);

    out.push({
      id: storyFrameId,
      type: 'card',
      name: 'Story Showcase Frame',
      groupId: storyGroupId,
      motionGroup: { id: storyGroupId, staggerIndex: 0, staggerDelaySec: 0.1, inheritTransform: true },
      springConfig: { stiffness: 175, damping: 21, mass: 1 },
      text: '',
      content: '',
      x: frameX,
      y: frameY,
      width: frameW,
      height: frameH,
      coordinateSpace: 'px',
      opacity: 0.96,
      zIndex: 8,
      depthFactor: 1.05,
      startTime: t0,
      duration: dur,
      backgroundColor: hexToRgba(palette.surface, 0.92),
      borderColor: palette.primary,
      borderWidth: 2,
      borderRadius: 22,
      boxShadow: `0 20px 52px ${hexToRgba('#000000', 0.48)}`,
      ...({
        background: `linear-gradient(145deg, ${hexToRgba(palette.primary, 0.34)} 0%, ${hexToRgba(palette.surface, 0.94)} 52%, ${hexToRgba(palette.secondary, 0.3)} 100%)`,
      } as Record<string, unknown>),
      animation: {
        entrance: {
          type: 'scale_up',
          startTime: 0,
          duration: 0.55,
          easing: 'spring',
          initialOpacity: isOpeningScene ? 1 : 0,
        },
      },
    } as MotionElement);

    out.push({
      id: `${idPrefix}exec_story_meter_${scene.sceneId}`,
      type: 'progress_bar',
      name: 'Render Progress Rail',
      parentId: storyFrameId,
      groupId: storyGroupId,
      motionGroup: { id: storyGroupId, staggerIndex: 1, staggerDelaySec: 0.1, inheritTransform: true },
      progressValue: 100,
      progressDelaySec: 0.25,
      progressDurationSec: Math.min(1.8, dur * 0.5),
      progressEasing: 'easeOutExpo',
      x: frameX + 28,
      y: frameY + frameH - 36,
      width: frameW - 56,
      height: 12,
      coordinateSpace: 'px',
      opacity: 0.96,
      zIndex: 10,
      depthFactor: 1.12,
      startTime: Number((t0 + 0.2).toFixed(3)),
      duration: Math.max(0.5, Number((dur - 0.2).toFixed(3))),
      fillColor: palette.secondary,
      backgroundColor: palette.secondary,
    } as MotionElement);

    // 2 staggered glass accent cards/badges below or flanking (parentId linked; never leak timingBeats)
    const cardW = Math.round(Math.min(focal.w * 0.46, canvasW * 0.38));
    const cardH = 68;
    const cardY = Math.min(canvasH - Math.round(canvasH * (isPortrait ? 0.14 : 0.06)) - cardH, frameY + frameH + 22);
    const storyCallouts = scene.textAndTypography?.calloutElements || [];
    const storyShowcase = scene.uiShowcaseCards || [];
    for (let i = 0; i < 2; i++) {
      const cx = i === 0 ? focal.x + 12 : focal.x + focal.w - cardW - 12;
      const cBox: RectBox = { x: cx, y: cardY, w: cardW, h: cardH };
      if (occupiedTextBoxes.some((o) => rectsIntersect(cBox, o, 10))) continue;
      const bText =
        sanitizeDisplayCopy(storyShowcase[i]?.title || storyCallouts[i]?.label, {
          direction,
          sourceKind: 'badge',
          maxLength: 28,
        }) || '';
      const cColor = i === 0 ? palette.primary : accent;

      out.push({
        id: `${idPrefix}exec_story_badge_${i + 1}_${scene.sceneId}`,
        type: bText ? 'badge' : 'card',
        name: `Story Accent Card ${i + 1}`,
        parentId: storyFrameId,
        groupId: storyGroupId,
        motionGroup: { id: storyGroupId, staggerIndex: 2 + i, staggerDelaySec: 0.1, inheritTransform: true },
        text: bText,
        content: bText,
        x: cx,
        y: cardY,
        width: cardW,
        height: cardH,
        coordinateSpace: 'px',
        opacity: 0.95,
        zIndex: 12 + i,
        depthFactor: 1.24,
        startTime: Number((t0 + 0.28 + i * 0.12).toFixed(3)),
        duration: Math.max(0.5, Number((dur - (0.28 + i * 0.12)).toFixed(3))),
        fontFamily: fonts.bodyFont,
        fontSize: Math.max(16, Math.round(20 * shortEdgeScale)),
        fontWeight: 700,
        color: palette.textPrimary,
        textColor: palette.textPrimary,
        textAlign: 'center',
        direction,
        backgroundColor: hexToRgba(palette.surface, 0.92),
        borderColor: hexToRgba(cColor, 0.65),
        borderWidth: 1.5,
        borderRadius: 14,
        animation: {
          entrance: { type: 'slide_in_up', startTime: 0, duration: 0.42, easing: 'easeOutExpo' },
        },
      } as MotionElement);
    }

    return out;
  }

  // Default: `centered_hero` / `ai_art_plate_with_typography` / `stock_footage_broll`
  // Radial warm/primary focal glow orb + 3 staggered editorial motion ribbon bars (Scene 1 visible at t=0)
  const heroGroupId = `${idPrefix}mg_hero_${scene.sceneId}`;
  const heroGlowId = `${idPrefix}exec_hero_glow_${scene.sceneId}`;
  const glowSize = Math.round(Math.min(focal.w, focal.h) * 0.72);
  out.push({
    id: heroGlowId,
    type: 'shape',
    shapeKind: 'circle',
    name: 'Focal Atmospheric Light',
    groupId: heroGroupId,
    motionGroup: { id: heroGroupId, staggerIndex: 0, staggerDelaySec: 0.08, inheritTransform: true },
    x: focal.x + Math.round((focal.w - glowSize) / 2),
    y: focal.y + Math.round((focal.h - glowSize) * 0.35),
    width: glowSize,
    height: glowSize,
    coordinateSpace: 'px',
    opacity: 0.78,
    zIndex: 5,
    depthFactor: 0.65,
    startTime: t0,
    duration: dur,
    mixBlendMode: 'screen',
    fillColor: palette.primary,
    backgroundColor: palette.primary,
    ...({
      background: `radial-gradient(circle, ${hexToRgba(palette.primary, 0.44)} 0%, ${hexToRgba(palette.secondary, 0.22)} 46%, rgba(0,0,0,0) 74%)`,
    } as Record<string, unknown>),
    animation: {
      entrance: {
        type: 'scale_up',
        startTime: 0,
        duration: 0.65,
        easing: 'easeOutExpo',
        initialOpacity: isOpeningScene ? 1 : 0,
      },
      continuous: { type: 'breathing_glow', duration: 3.2, intensity: 1.0 },
    },
  } as MotionElement);

  const ribbonCount = 3;
  const ribbonH = 20;
  const ribbonGap = 28;
  const baseY = focal.y + Math.round(focal.h * 0.42);
  for (let i = 0; i < ribbonCount; i++) {
    const ry = baseY + i * (ribbonH + ribbonGap);
    if (ry + ribbonH > focal.y + focal.h) break;
    const rw = Math.round(focal.w * (0.86 - i * 0.14));
    const rx = focal.x + (i % 2 === 1 ? Math.round(focal.w * 0.1) : 0);
    const rColor = i === 0 ? palette.primary : i === 1 ? palette.secondary : accent;
    const ribStart = Number((t0 + (isOpeningScene && i === 0 ? 0 : 0.12 + i * 0.1)).toFixed(3));

    out.push({
      id: `${idPrefix}exec_hero_ribbon_${i + 1}_${scene.sceneId}`,
      type: 'shape',
      shapeKind: 'pill',
      name: `Editorial Motion Ribbon ${i + 1}`,
      parentId: heroGlowId,
      groupId: heroGroupId,
      motionGroup: { id: heroGroupId, staggerIndex: i + 1, staggerDelaySec: 0.08, inheritTransform: true },
      x: rx,
      y: ry,
      width: rw,
      height: ribbonH,
      coordinateSpace: 'px',
      opacity: 0.88,
      zIndex: 8 + i,
      depthFactor: 1.12 + i * 0.15,
      startTime: ribStart,
      duration: Math.max(0.5, Number((dur - (ribStart - t0)).toFixed(3))),
      fillColor: rColor,
      backgroundColor: rColor,
      borderRadius: 10,
      ...({
        background: `linear-gradient(90deg, ${hexToRgba(rColor, 0.85)} 0%, ${hexToRgba(palette.surface, 0.35)} 100%)`,
      } as Record<string, unknown>),
      animation: {
        entrance: {
          type: 'wipe_reveal_left',
          startTime: 0,
          duration: 0.55,
          easing: 'easeOutExpo',
          initialOpacity: isOpeningScene && i === 0 ? 1 : 0,
        },
      },
    } as MotionElement);
  }

  return out;
}

/**
 * Legacy single-zone visual synthesizer retained for backward compatibility with direct callers.
 * Never returns dark empty placeholder rectangles.
 */
function buildMinimalAtmosphereSvg(
  w: number,
  h: number,
  palette: CreativeColorPaletteSpec,
  seedIndex: number
): string {
  const primary = palette.primary || '#00B4D8';
  const accent = palette.accent || '#10B981';
  const cx1 = seedIndex % 2 === 0 ? Math.round(w * 0.72) : Math.round(w * 0.28);
  const cy1 = Math.round(h * 0.35);
  const r = Math.round(Math.max(w, h) * 0.45);
  const idGrad = `ambGrad_${seedIndex}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs>
      <radialGradient id="${idGrad}" cx="${cx1}" cy="${cy1}" r="${r}" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="${escapeXml(primary)}" stop-opacity="0.24"/>
        <stop offset="55%" stop-color="${escapeXml(accent)}" stop-opacity="0.10"/>
        <stop offset="100%" stop-color="${escapeXml(palette.background || '#060A13')}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="${w}" height="${h}" fill="url(#${idGrad})"/>
  </svg>`;
}

export function synthesizeZoneVisual(params: {
  zone: SpatialCompositionZone;
  pixelWidth: number;
  pixelHeight: number;
  scene: CreativeScenePlan;
  palette: CreativeColorPaletteSpec;
  matchingAssets: SceneRequiredAsset[];
}): SynthesizedZoneVisual {
  const { pixelWidth, pixelHeight, scene, palette } = params;
  const w = Math.max(120, Math.round(pixelWidth));
  const h = Math.max(80, Math.round(pixelHeight));

  return {
    kind: 'svg_image',
    svgDataUri: svgToDataUri(buildMinimalAtmosphereSvg(w, h, palette, scene.sceneNumber)),
    opacity: 0.45,
  };
}
