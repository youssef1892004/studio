/**
 * Muejam Studio — Phase 2 AI Scene Compiler
 *
 * Converts a DeepSeek V4 Pro CreativeProductionPlan (schema v1.0.0) into
 * editable, WebCodecs-safe MotionGraphicsDocument scenes, spatial layer compositions,
 * procedural vector substrates, Asset Intelligence bindings, and synchronized
 * Audio Timeline Manifests.
 *
 * Architectural Guarantees:
 * - Zero fixed scene templates: every spatial zone, color, visual primitive,
 *   camera curve, beat timing, and typographic hierarchy derives directly from
 *   the AI's CreativeProductionPlan.
 * - Full editability: preserves MotionGraphicsBaseline + mutable element properties.
 * - Single source of truth: Preview (RemotionPlayerBridge) and Export (BrowserRenderService)
 *   consume the exact same compiled MotionGraphicsDocument.
 */

import { hexToRgba } from '@/lib/motion-graphics/composition-builders';
import {
  MotionAnimationPreset,
  MotionElement,
  MotionGraphicsBaseline,
  MotionGraphicsDocument,
  MotionStyleTokens,
} from '@/lib/motion-graphics/types';
import type { EditOwnership, PendingAiFieldSuggestion, TimelineItem } from '@/lib/types';
import { normalizeCreativeBrainPlan } from '@/lib/creative-plan-contract';
import { extractAssetRequirements } from '../handoff';
import { redistributeDurationSlack } from '../pacing-engine';
import { validateCompiledComposition } from './CompositionValidator';
import {
  CreativeAspectRatio,
  CreativeColorPaletteSpec,
  CreativeProductionPlan,
  CreativeScenePlan,
  SceneRequiredAsset,
  SpatialCompositionZone,
} from '../types';
import {
  type BoundProductAssetInput,
  isLayoutConstraintOrNegativeSpaceZone,
  synthesizeExecutableLayoutElements,
} from './AssetVisualSynthesizer';
import { sanitizeDisplayCopy } from './copy-sanitizer';
import {
  resolveExecutablePlanArtDirection,
  resolveSceneSurfaceColors,
  type ExecutableSceneArtDirection,
} from './executable-art-direction';
import {
  computeResponsiveFontScale,
  planSceneTypography,
} from './typography-director';
import { stitchMasterDocumentFromCompiledScenes as stitchMasterDocumentFromCompactor } from '@/lib/persistence/creative-metadata-compactor';
import {
  AIMotionDirectorEngine,
} from '../motion';
import {
  buildCameraMovePanZoom,
  buildCameraPanZoom,
  mapTransitionPattern,
  parseLayerOpacity,
  resolveBeatForTarget,
  resolvePlacementBox,
} from './TimingAndMotionMapper';
import { snapFocusRegionWithPadding } from '@/lib/composition/media-crop';
import {
  CompiledAssetBinding,
  CompiledCreativeProject,
  CompiledSceneAudioSpec,
  CompiledSceneResult,
  CompileSceneOptions,
  ResolvedExternalAsset,
} from './types';

export type ProvisionalPlanStub = Pick<
  CreativeProductionPlan,
  'planId' | 'title' | 'aspectRatio'
> &
  Partial<CreativeProductionPlan>;

export interface CompileProvisionalSceneOptions extends CompileSceneOptions {
  sceneIndex?: number;
  expectedSceneCount?: number;
  generationSessionId?: string;
  aiSourceRevision?: number;
  provisional?: boolean;
  executableArtOverride?: ExecutableSceneArtDirection;
  prevScene?: CreativeScenePlan;
  nextScene?: CreativeScenePlan;
  isFinalScene?: boolean;
}

export interface SceneAssetSlotPatch {
  kind:
    | 'backdrop'
    | 'visual'
    | 'product_media'
    | 'brand_logo'
    | 'motion_video'
    | 'voiceover'
    | 'sfx';
  requirementId?: string;
  targetElementId?: string;
  url: string;
  proxyUrl?: string;
  mediaType?: 'image' | 'video' | 'audio';
  provider?: string;
  providerAssetId?: string;
  sourcePageUrl?: string;
  title?: string;
  license?: string;
  rankingScore?: number;
  matchReasons?: string[];
  trimBeforeSec?: number;
  durationSec?: number;
  opacity?: number;
  fit?: 'cover' | 'contain';
  sfxIndex?: number;
  sfxDescription?: string;
  cueTimeOffsetSec?: number;
  intensity?: 'subtle' | 'medium' | 'prominent';
  aiSourceRevision?: number;
  generationSessionId?: string;
  reason?: string;
}

export interface SceneAssetUserEditPolicy {
  userDeletedElementIds?: string[];
  isElementProtected?: (element: MotionElement) => boolean;
  canPatchField?: (target: MotionElement | TimelineItem, field: string) => boolean;
}

export interface IncrementalStitchOptions {
  fpsOverride?: number;
  totalDurationSec?: number;
  generationSessionId?: string;
  aiSourceRevision?: number;
}

interface RectBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

function resolveDerivedBackdropFill(
  palette: CreativeColorPaletteSpec,
  external?: ResolvedExternalAsset
): { fillColor: string; gradientCss: string } {
  const baseHex =
    (external?.backdropColor && /^#[0-9a-fA-F]{6}$/.test(external.backdropColor)
      ? external.backdropColor
      : undefined) || palette.background;
  const accentHex =
    (external?.backdropAccentColor && /^#[0-9a-fA-F]{6}$/.test(external.backdropAccentColor)
      ? external.backdropAccentColor
      : undefined) ||
    palette.surface ||
    palette.primary;
  return {
    fillColor: baseHex,
    gradientCss: `radial-gradient(circle at 50% 42%, ${hexToRgba(accentHex, 0.42)} 0%, ${baseHex} 78%)`,
  };
}

function normalizeFocusCropBox(
  rawFocus?: { x?: number; y?: number; width?: number; height?: number } | null
): MotionElement['crop'] | undefined {
  if (!rawFocus || typeof rawFocus !== 'object') return undefined;
  const x = Math.max(0, Math.min(95, Number(rawFocus.x) || 0));
  const y = Math.max(0, Math.min(95, Number(rawFocus.y) || 0));
  const width = Math.max(5, Math.min(100 - x, Number(rawFocus.width) || 100));
  const height = Math.max(5, Math.min(100 - y, Number(rawFocus.height) || 100));
  if (x <= 0.01 && y <= 0.01 && width >= 99.99 && height >= 99.99) {
    return undefined;
  }
  return { x, y, width, height };
}

/**
 * Prevents 'cover' from horizontally slicing readable UI text off a wide focusRegion
 * when placed onto a narrow portrait canvas (e.g. a 2:1 UI panel inside 9:16).
 */
function resolveCropSafeMediaFit(params: {
  crop?: MotionElement['crop'];
  canvasW: number;
  canvasH: number;
  naturalWidth?: number;
  naturalHeight?: number;
}): 'cover' | 'contain' {
  const { crop, canvasW, canvasH, naturalWidth, naturalHeight } = params;
  if (!crop) return 'cover';
  const srcAspect =
    naturalWidth && naturalHeight && naturalWidth > 0 && naturalHeight > 0
      ? naturalWidth / naturalHeight
      : 16 / 9;
  const cropAspect = srcAspect * ((crop.width || 100) / Math.max(1, crop.height || 100));
  const canvasAspect = canvasW / Math.max(1, canvasH);
  return cropAspect > canvasAspect * 1.15 || cropAspect < canvasAspect * 0.95
    ? 'contain'
    : 'cover';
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

const ASPECT_RATIO_DIMENSIONS: Record<CreativeAspectRatio, { width: number; height: number }> = {
  '16:9': { width: 1920, height: 1080 },
  '9:16': { width: 1080, height: 1920 },
  '1:1': { width: 1080, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
};

function sanitizeHexColor(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(trimmed)) return trimmed;
  return fallback;
}

function normalizePalette(raw: CreativeColorPaletteSpec): CreativeColorPaletteSpec {
  return {
    primary: sanitizeHexColor(raw.primary, '#00B4D8'),
    secondary: sanitizeHexColor(raw.secondary, '#023E8A'),
    accent: sanitizeHexColor(raw.accent, '#10B981'),
    background: sanitizeHexColor(raw.background, '#060A13'),
    surface: sanitizeHexColor(raw.surface, '#0F172A'),
    textPrimary: sanitizeHexColor(raw.textPrimary, '#F8FAFC'),
    textMuted: sanitizeHexColor(raw.textMuted, '#94A3B8'),
  };
}

function containsArabic(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

function inferFonts(
  direction: 'rtl' | 'ltr',
  mood: string
): { displayFont: string; bodyFont: string; monoFont: string } {
  if (direction === 'rtl') {
    return {
      displayFont: 'Cairo, IBM Plex Sans Arabic, Inter, system-ui, sans-serif',
      bodyFont: 'Cairo, Inter, system-ui, sans-serif',
      monoFont: 'JetBrains Mono, IBM Plex Mono, monospace',
    };
  }
  const technical = /mono|grotesque|swiss|code|terminal|industrial|bold/i.test(mood);
  return {
    displayFont: technical
      ? 'Inter, Space Grotesk, system-ui, sans-serif'
      : 'Inter, system-ui, sans-serif',
    bodyFont: 'Inter, system-ui, sans-serif',
    monoFont: 'JetBrains Mono, IBM Plex Mono, ui-monospace, monospace',
  };
}

function zoneDepthToBaseZIndex(depth: SpatialCompositionZone['layerDepth']): number {
  switch (depth) {
    case 'background':
      return 3;
    case 'midground':
      return 6;
    case 'foreground':
      return 9;
    case 'overlay':
      return 12;
    default:
      return 6;
  }
}

function toBrowserMediaUrl(asset: { proxyUrl?: string; url?: string }): string {
  if (asset.proxyUrl) return asset.proxyUrl;
  const raw = (asset.url || '').trim();
  if (!raw) return '';
  if (
    raw.startsWith('/') ||
    raw.startsWith('data:') ||
    raw.startsWith('blob:') ||
    raw.includes('/api/asset-proxy')
  ) {
    return raw;
  }
  if (raw.startsWith('http://') || raw.startsWith('https://')) {
    return `/api/asset-proxy?url=${encodeURIComponent(raw)}`;
  }
  return raw;
}

function rectsOverlap(a: RectBox, b: RectBox, padding = 14): boolean {
  return !(
    a.x + a.w + padding <= b.x ||
    b.x + b.w + padding <= a.x ||
    a.y + a.h + padding <= b.y ||
    b.y + b.h + padding <= a.y
  );
}

function resolveNonOverlappingY(
  candidate: RectBox,
  occupied: RectBox[],
  canvasH: number,
  marginBottom: number
): number {
  const minY = Math.max(48, Math.round(canvasH * 0.06));
  const maxY = Math.max(minY, canvasH - marginBottom - candidate.h);
  // Clamp BEFORE collision probing so final clamping never moves a box back onto an occupied rect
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
      // Linear fallback scan to find any clear Y slot within safe vertical bounds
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

function matchAssetsToZone(
  zone: SpatialCompositionZone,
  sceneAssets: SceneRequiredAsset[]
): SceneRequiredAsset[] {
  const zoneWords = `${zone.zoneId} ${zone.role} ${zone.contentDescription}`
    .toLowerCase()
    .split(/[^a-z0-9\u0600-\u06FF]+/)
    .filter((w) => w.length >= 3);

  const scored = sceneAssets
    .filter((a) => a.assetKind !== 'voiceover' && a.assetKind !== 'music_stem' && a.assetKind !== 'sfx')
    .map((asset) => {
      const kws = Array.isArray(asset.searchKeywords) ? asset.searchKeywords : [];
      const hay = `${asset.role || ''} ${asset.description || ''} ${asset.visualStyleNotes || ''} ${kws.join(' ')}`.toLowerCase();
      let score = 0;
      for (const word of zoneWords) {
        if (hay.includes(word)) score += 1;
      }
      if (zone.layerDepth === 'background' && asset.role === 'background') score += 2;
      if (zone.layerDepth === 'foreground' && (asset.role === 'hero_subject' || asset.role === 'data_visual')) score += 2;
      if (zone.layerDepth === 'overlay' && asset.role === 'overlay') score += 2;
      return { asset, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);

  return scored.map((s) => s.asset);
}

function findResolvedExternalAsset(
  sceneId: string,
  matchingAssets: SceneRequiredAsset[],
  resolvedAssets?: Record<string, ResolvedExternalAsset>
): { matchedReq?: SceneRequiredAsset; external?: ResolvedExternalAsset } {
  if (!resolvedAssets || matchingAssets.length === 0) return {};
  // Scan all matched asset requirements in ranked priority order so secondary resolved assets are never missed
  for (const req of matchingAssets) {
    const candidatesToCheck = [
      req.matchedUserAssetId,
      `${sceneId}::${req.assetRequirementId}`,
      req.assetRequirementId,
    ].filter(Boolean) as string[];

    for (const key of candidatesToCheck) {
      if (resolvedAssets[key]) {
        return { matchedReq: req, external: resolvedAssets[key] };
      }
    }
  }
  return {};
}

function parseNumericMetric(
  label: string
): { prefix: string; value: number; suffix: string; decimals: number } | null {
  const match = label.match(
    /(^|[\s(])([+-]?\$?|\$[-+]?)(\d+(?:\.\d+)?)\s*((?:\/[a-z]+|ms|s|%|x|k|M|GB|GPU)?)(?=\s|$|[),;:!?])/i
  );
  if (!match) return null;
  const prefix = match[2] || '';
  const numStr = match[3];
  const value = Number(numStr);
  if (!Number.isFinite(value)) return null;
  const suffix = match[4] || '';
  const decimals = numStr.includes('.') ? numStr.split('.')[1].length : 0;
  return { prefix, value, suffix, decimals };
}

function estimateTextHeight(text: string, fontSize: number, boxWidth: number): number {
  // Bold display faces + emphasis highlight pills require ~0.72em conservative advance per char
  const avgCharW = fontSize * 0.72;
  const charsPerLine = Math.max(8, Math.floor(boxWidth / avgCharW));
  const lines = Math.max(1, Math.ceil(text.length / charsPerLine));
  return Math.round(lines * fontSize * 1.38 + 44);
}

function chooseHeadlineFontSize(text: string, canvasW: number, contrastNote: string): number {
  const len = text.trim().length;
  const isMassive = /massive|extreme|hero|bold/i.test(contrastNote);
  const scaleFactor = canvasW / 1920;
  let base = 66;
  if (len <= 26 && isMassive) base = 82;
  else if (len <= 40) base = 70;
  else if (len <= 64) base = 58;
  else base = 48;
  return Math.max(32, Math.round(base * scaleFactor));
}

function buildStyleTokens(
  palette: CreativeColorPaletteSpec,
  fonts: { displayFont: string; bodyFont: string }
): MotionStyleTokens {
  return {
    primaryColor: palette.primary,
    accentColor: palette.accent,
    backgroundColor: palette.background,
    textColor: palette.textPrimary,
    fontFamily: fonts.displayFont,
    borderRadius: 16,
  };
}

function buildSceneBackgroundString(
  scene: CreativeScenePlan,
  palette: CreativeColorPaletteSpec,
  contrastMode?: 'dark' | 'light' | 'mixed_dynamic'
): string {
  const baseBg = resolveSceneSurfaceColors(
    scene.visualConcept,
    scene.layoutDecisions.compositionApproach,
    palette.background,
    contrastMode,
    scene.artDirection?.colorMoodShift
  );
  const hasErrorMood = /error|crimson|spike|bottleneck|fail/i.test(
    `${scene.visualConcept} ${scene.narrativeRole}`
  );
  const glowColor = hasErrorMood ? '#E11D48' : palette.primary;
  const glowAlpha = contrastMode === 'light' ? 0.1 : 0.16;
  return `radial-gradient(circle at 52% 42%, ${hexToRgba(glowColor, glowAlpha)} 0%, ${palette.surface} 52%, ${baseBg} 100%)`;
}

function makeEntrance(
  type: MotionAnimationPreset | 'fade_in',
  duration = 0.45
): MotionElement['animation'] {
  return {
    entrance: {
      type,
      startTime: 0,
      duration,
      easing: 'easeOutCubic',
    },
  };
}

export class SceneCompiler {
  /**
   * Compiles one AI CreativeScenePlan into an editable MotionGraphicsDocument + bindings + audio cue spec.
   */
  static compileScene(
    plan: CreativeProductionPlan,
    scene: CreativeScenePlan,
    options: CompileSceneOptions & {
      executableArtOverride?: ExecutableSceneArtDirection;
      prevScene?: CreativeScenePlan;
      nextScene?: CreativeScenePlan;
      isFinalScene?: boolean;
    } = {}
  ): CompiledSceneResult {
    const dims = ASPECT_RATIO_DIMENSIONS[plan.aspectRatio] || { width: 1920, height: 1080 };
    const canvasW = dims.width;
    const canvasH = dims.height;
    const fps = Math.max(24, Math.min(60, Math.round(options.fpsOverride ?? 30)));
    const executableArt =
      options.executableArtOverride ||
      resolveExecutablePlanArtDirection(plan, options).get(scene.sceneId)!;
    const palette = executableArt.resolvedPalette;
    const isOpeningScene = scene.sceneNumber === 1;
    const isFinalScene = options.isFinalScene ?? scene.sceneNumber >= (plan.scenes?.length || 1);
    const responsiveFontScale = computeResponsiveFontScale(canvasW, canvasH);

    const sampleHeadline =
      executableArt.typography.headline ||
      scene.textAndTypography?.headline?.text ||
      plan.title;
    const direction: 'rtl' | 'ltr' =
      plan.textDirection === 'rtl' || containsArabic(sampleHeadline) ? 'rtl' : 'ltr';
    const fonts = inferFonts(
      direction,
      scene.textAndTypography?.typographyDirection?.fontPairingMood || 'modern'
    );

    const resolvedVo = options.resolvedVoiceovers?.[scene.sceneId];
    const baseSceneDur = Math.max(1.2, Number(scene.durationSec) || 5);
    const shouldExtendToVo = Boolean(options.adjustDurationToVoiceover || plan.voiceLed);
    const voMinDur =
      shouldExtendToVo && resolvedVo?.durationSec
        ? plan.voiceLed
          ? Math.max(baseSceneDur, Number(resolvedVo.durationSec.toFixed(3)))
          : Number((resolvedVo.durationSec + 0.08).toFixed(3))
        : baseSceneDur;
    const rawDurationSec =
      typeof options.sceneDurationOverrideSec === 'number' && options.sceneDurationOverrideSec >= 1.0
        ? options.sceneDurationOverrideSec
        : Math.max(baseSceneDur, voMinDur);
    const trimEps = Math.max(0, Math.min(0.25, options.trimEndEpsilonSec ?? 0));
    const effectiveDurationSec = Math.max(0.8, Number((rawDurationSec - trimEps).toFixed(3)));
    const timeScale = baseSceneDur > 0.2 ? effectiveDurationSec / baseSceneDur : 1;
    const timeOffset = Math.max(0, options.masterTimeOffsetSec ?? 0);
    const idPrefix = options.masterTimeOffsetSec !== undefined ? `sc${scene.sceneNumber}_` : '';

    const elements: MotionElement[] = [];
    const timelineItems: TimelineItem[] = [];
    const assetBindings: CompiledAssetBinding[] = [];
    const boundAssetIds = new Set<string>();
    const placedExternalAssetUrls = new Set<string>();
    const occupiedTextBoxes: RectBox[] = [];
    let logoPlacedInScene = false;

    const cameraPanZoom = buildCameraPanZoom(scene.cameraMovement);
    const bgGradient = buildSceneBackgroundString(scene, palette, executableArt.contrastMode);
    const styleTokens = buildStyleTokens(palette, fonts);

    const isErrorScene = /error|crimson|fail|bottleneck/i.test(
      `${scene.visualConcept} ${scene.narrativeRole}`
    );

    // 1. Scene Backdrop Layer (guarantees clean independent color/surface in multi-scene master stitch)
    elements.push({
      id: `${idPrefix}backdrop_${scene.sceneId}`,
      type: 'shape',
      shapeKind: 'rectangle',
      name: `Scene ${scene.sceneNumber} Surface`,
      x: 0,
      y: 0,
      width: canvasW,
      height: canvasH,
      coordinateSpace: 'px',
      opacity: 1,
      zIndex: 0,
      startTime: Number(timeOffset.toFixed(3)),
      duration: effectiveDurationSec,
      fillColor: palette.background,
      backgroundColor: palette.background,
      ...({ background: bgGradient } as Record<string, unknown>),
      animation:
        scene.sceneNumber > 1 && timeOffset > 0
          ? makeEntrance('fade_in', 0.25)
          : undefined,
    } as MotionElement);

    // 1B. Optional Atmospheric Real Media Backdrop (Pixabay footage / photo under SVG diagrams)
    const sceneBackdrop =
      options.resolvedSceneBackdrops?.[scene.sceneId] ||
      options.resolvedSceneBackdrops?.[`scene_${scene.sceneNumber}`];
    if (sceneBackdrop?.url) {
      const backdropSrc = toBrowserMediaUrl(sceneBackdrop);
      const isVid = sceneBackdrop.mediaType === 'video';
      const elDurTrimmed =
        isVid && sceneBackdrop.durationSec && sceneBackdrop.durationSec < effectiveDurationSec
          ? effectiveDurationSec
          : effectiveDurationSec;

      const backdropCrop = normalizeFocusCropBox(
        scene.screenshotPlan?.focusRegion ||
          sceneBackdrop.crop ||
          sceneBackdrop.focusRegion ||
          sceneBackdrop.suggestedFocusRegion
      );
      const backdropPanZoom =
        scene.cameraMove || backdropCrop
          ? buildCameraMovePanZoom(scene.cameraMove, scene.cameraMovement)
          : undefined;

      elements.push({
        id: `${idPrefix}broll_media_${scene.sceneId}`,
        type: isVid ? 'video' : 'image',
        name: `${sceneBackdrop.title || 'Scene Backdrop Visual'} (${sceneBackdrop.provider || 'asset'})`,
        slotId: `backdrop_${scene.sceneId}`,
        src: backdropSrc,
        mediaUrl: backdropSrc,
        mediaFit: sceneBackdrop.fit || 'cover',
        x: 0,
        y: 0,
        width: canvasW,
        height: canvasH,
        coordinateSpace: 'px',
        opacity: sceneBackdrop.opacity ?? 0.94,
        zIndex: 1,
        startTime: Number(timeOffset.toFixed(3)),
        duration: elDurTrimmed,
        ...(backdropCrop ? { crop: backdropCrop } : {}),
        panZoom: backdropPanZoom,
        ...(backdropPanZoom ? ({ preservePanZoom: true } as Record<string, unknown>) : {}),
        ...({
          trimBefore: sceneBackdrop.trimBeforeSec ?? 0,
          muted: true,
          volume: 0,
          playbackRate:
            isVid && sceneBackdrop.durationSec && sceneBackdrop.durationSec < effectiveDurationSec
              ? Number(Math.max(0.5, sceneBackdrop.durationSec / effectiveDurationSec).toFixed(3))
              : 1.0,
        } as Record<string, unknown>),
        animation: isOpeningScene ? undefined : makeEntrance('fade_in', 0.4),
      } as MotionElement);

      // Directional negative-space contrast scrim preserves vivid hero focal visual while keeping text crisp
      const negZone = `${scene.artDirection?.negativeSpaceZone || ''} ${scene.textAndTypography?.headline?.placementNotes || ''}`.toLowerCase();
      const scrimGradient = /right/.test(negZone)
        ? `linear-gradient(270deg, ${hexToRgba(palette.background, 0.72)} 0%, ${hexToRgba(palette.background, 0.34)} 48%, ${hexToRgba(palette.background, 0.08)} 100%)`
        : /top/.test(negZone)
          ? `linear-gradient(180deg, ${hexToRgba(palette.background, 0.72)} 0%, ${hexToRgba(palette.background, 0.32)} 45%, ${hexToRgba(palette.background, 0.1)} 100%)`
          : /bottom/.test(negZone)
            ? `linear-gradient(0deg, ${hexToRgba(palette.background, 0.74)} 0%, ${hexToRgba(palette.background, 0.32)} 46%, ${hexToRgba(palette.background, 0.08)} 100%)`
            : /center/.test(negZone)
              ? `radial-gradient(circle at 50% 50%, ${hexToRgba(palette.background, 0.62)} 0%, ${hexToRgba(palette.background, 0.28)} 58%, ${hexToRgba(palette.background, 0.45)} 100%)`
              : `linear-gradient(90deg, ${hexToRgba(palette.background, 0.72)} 0%, ${hexToRgba(palette.background, 0.32)} 48%, ${hexToRgba(palette.background, 0.08)} 100%)`;

      elements.push({
        id: `${idPrefix}scrim_${scene.sceneId}`,
        type: 'shape',
        shapeKind: 'rectangle',
        name: 'Negative-Space Contrast Veil',
        x: 0,
        y: 0,
        width: canvasW,
        height: canvasH,
        coordinateSpace: 'px',
        opacity: 0.88,
        zIndex: 2,
        startTime: Number(timeOffset.toFixed(3)),
        duration: effectiveDurationSec,
        fillColor: palette.background,
        backgroundColor: palette.background,
        ...({
          background: scrimGradient,
        } as Record<string, unknown>),
      } as MotionElement);

      assetBindings.push({
        assetRequirementId: sceneBackdrop.assetRequirementId || `atmospheric_broll_${scene.sceneId}`,
        sceneId: scene.sceneId,
        assetKind: isVid ? 'video_footage' : 'still_image',
        role: 'background',
        description: sceneBackdrop.title || `Environmental visual for ${scene.title}`,
        resolvedUrl: sceneBackdrop.url,
        proxyUrl: backdropSrc,
        mediaType: isVid ? 'video' : 'image',
        provider: sceneBackdrop.provider || 'pixabay',
        providerAssetId: sceneBackdrop.providerAssetId,
        sourcePageUrl: sceneBackdrop.sourcePageUrl,
        rankingScore: sceneBackdrop.rankingScore,
        matchReasons: sceneBackdrop.matchReasons,
        resolutionMode: 'user_or_ai_asset',
        generatedElementId: `${idPrefix}broll_media_${scene.sceneId}`,
        searchKeywords: [],
        priority: 'recommended',
      });
    }

    // 1C. Blended Real Motion Footage Layer (Pixabay MP4 video layered over still art plate when beneficial)
    const sceneMotionVideo = options.resolvedSceneMotionVideos?.[scene.sceneId];
    if (
      sceneMotionVideo?.url &&
      sceneMotionVideo.url.trim() !== (sceneBackdrop?.url || '').trim()
    ) {
      const motionSrc = toBrowserMediaUrl(sceneMotionVideo);
      if (motionSrc) {
        elements.push({
          id: `${idPrefix}motion_vid_${scene.sceneId}`,
          type: 'video',
          name: `${sceneMotionVideo.title || 'Scene Motion Footage'} (${sceneMotionVideo.provider || 'pixabay'})`,
          slotId: `motion_${scene.sceneId}`,
          src: motionSrc,
          mediaUrl: motionSrc,
          mediaFit: 'cover',
          x: 0,
          y: 0,
          width: canvasW,
          height: canvasH,
          coordinateSpace: 'px',
          opacity: sceneMotionVideo.opacity ?? 0.42,
          mixBlendMode: 'screen',
          zIndex: 3,
          startTime: Number(timeOffset.toFixed(3)),
          duration: effectiveDurationSec,
          ...({
            trimBefore: sceneMotionVideo.trimBeforeSec ?? 0,
            muted: true,
            volume: 0,
            playbackRate:
              sceneMotionVideo.durationSec && sceneMotionVideo.durationSec < effectiveDurationSec
                ? Number(Math.max(0.65, sceneMotionVideo.durationSec / effectiveDurationSec).toFixed(3))
                : 1.0,
          } as Record<string, unknown>),
          animation: isOpeningScene ? undefined : makeEntrance('fade_in', 0.45),
        } as MotionElement);

        assetBindings.push({
          assetRequirementId: sceneMotionVideo.assetRequirementId || `motion_video_${scene.sceneId}`,
          sceneId: scene.sceneId,
          assetKind: 'video_footage',
          role: 'supporting_broll',
          description: sceneMotionVideo.title || `Real motion footage layer for ${scene.title}`,
          resolvedUrl: sceneMotionVideo.url,
          proxyUrl: motionSrc,
          mediaType: 'video',
          provider: sceneMotionVideo.provider || 'pixabay',
          providerAssetId: sceneMotionVideo.providerAssetId,
          sourcePageUrl: sceneMotionVideo.sourcePageUrl,
          rankingScore: sceneMotionVideo.rankingScore,
          matchReasons: sceneMotionVideo.matchReasons,
          resolutionMode: 'user_or_ai_asset',
          generatedElementId: `${idPrefix}motion_vid_${scene.sceneId}`,
          searchKeywords: [],
          priority: 'recommended',
        });
      }
    }

    // 2. Spatial Zones -> Visual / Asset Elements (negative-space zones are constraints, never visible objects)
    const zones = [...(scene.layoutDecisions.spatialZones || [])].sort(
      (a, b) => zoneDepthToBaseZIndex(a.layerDepth) - zoneDepthToBaseZIndex(b.layerDepth)
    );
    let fullBleedPlatePlaced = Boolean(sceneBackdrop?.url);
    const unresolvedFocalZones: SpatialCompositionZone[] = [];
    let boundProductAsset: BoundProductAssetInput | undefined;
    const explicitFullBleedScreenMode =
      scene.visualMode === 'screen_hero' ||
      scene.visualMode === 'screen_detail' ||
      Boolean(scene.screenshotPlan?.focusRegion);
    const isProductShowcaseScene =
      !explicitFullBleedScreenMode &&
      (executableArt.layoutArchetype === 'product_showcase' ||
        executableArt.visualExecutionMode === 'editorial_ui_showcase');

    zones.forEach((zone, idx) => {
      if (isLayoutConstraintOrNegativeSpaceZone(zone)) {
        return;
      }
      const zX = Math.round(((zone.boundsPercent?.x ?? 0) / 100) * canvasW);
      const zY = Math.round(((zone.boundsPercent?.y ?? 0) / 100) * canvasH);
      const zW = Math.max(80, Math.round(((zone.boundsPercent?.width ?? 100) / 100) * canvasW));
      const zH = Math.max(60, Math.round(((zone.boundsPercent?.height ?? 100) / 100) * canvasH));
      const baseZ = zoneDepthToBaseZIndex(zone.layerDepth);

      const isPureTypographyZone =
        /copy|headline|title|typography|text_block/i.test(`${zone.zoneId} ${zone.role}`) &&
        !/terminal|grid|rack|dashboard|heatmap|sphere|telemetry|panel|window|chip/i.test(
          `${zone.role} ${zone.contentDescription}`
        );

      const matchingAssets = matchAssetsToZone(zone, scene.requiredAssets || []);
      const resolved = findResolvedExternalAsset(scene.sceneId, matchingAssets, options.resolvedAssets);

      const beat = resolveBeatForTarget(
        scene.animationInstructions.timingBeats || [],
        [zone.zoneId, zone.role.split(/[_\s]/)[0], zone.layerDepth, 'grid', 'terminal', 'rack', 'dashboard', 'sphere'],
        idx === 0 ? 0 : Math.min(0.8, idx * 0.2),
        effectiveDurationSec
      );

      const elStart = Number((timeOffset + beat.startTime).toFixed(3));
      const elDuration = Math.max(0.4, Number((effectiveDurationSec - beat.startTime).toFixed(3)));
      const elementId = `${idPrefix}zone_${zone.zoneId || idx + 1}`;

      for (const req of matchingAssets) {
        if (boundAssetIds.has(req.assetRequirementId)) continue;
        boundAssetIds.add(req.assetRequirementId);
        const hasExternalMedia = Boolean(
          resolved.external?.url && resolved.external.mediaType !== 'audio'
        );
        assetBindings.push({
          assetRequirementId: req.assetRequirementId,
          sceneId: scene.sceneId,
          assetKind: req.assetKind,
          role: req.role,
          description: req.description,
          matchedUserAssetId: req.matchedUserAssetId,
          resolvedUrl: hasExternalMedia ? resolved.external?.url : undefined,
          proxyUrl: hasExternalMedia && resolved.external ? toBrowserMediaUrl(resolved.external) : undefined,
          mediaType: resolved.external?.mediaType,
          provider: resolved.external?.provider,
          providerAssetId: resolved.external?.providerAssetId,
          sourcePageUrl: resolved.external?.sourcePageUrl,
          rankingScore: resolved.external?.rankingScore,
          matchReasons: resolved.external?.matchReasons,
          resolutionMode: hasExternalMedia ? 'user_or_ai_asset' : 'procedural_vector_substrate',
          generatedElementId: elementId,
          searchKeywords: req.searchKeywords || [],
          generationPrompt: req.generationPrompt,
          priority: req.priority,
        });
      }

      if (resolved.external?.url && resolved.external.mediaType !== 'audio') {
        const mediaUrl = toBrowserMediaUrl(resolved.external);
        const canonicalAssetKey = resolved.external.url.trim();
        const isVideo = resolved.external.mediaType === 'video';
        const isLogoAsset =
          resolved.matchedReq?.assetKind === 'brand_logo' ||
          /logo|شعار|brand\s*mark|brand_logo/i.test(
            `${zone.role} ${zone.contentDescription} ${resolved.external.name || ''} ${resolved.matchedReq?.role || ''}`
          );

        // Prevent duplicate logo or duplicate external visual from rendering twice in the same scene
        if (canonicalAssetKey && placedExternalAssetUrls.has(canonicalAssetKey)) {
          return;
        }
        if (canonicalAssetKey) {
          placedExternalAssetUrls.add(canonicalAssetKey);
        }

        const isTextureOverlay =
          !isLogoAsset &&
          (resolved.matchedReq?.assetKind === 'texture_overlay' ||
            resolved.external.layerRole === 'atmospheric_backdrop' ||
            (zone.layerDepth === 'midground' && /overlay|gradient|texture/i.test(zone.role + zone.contentDescription)));

        // Product Showcase Grounding vs Full-Bleed Screen Promotion:
        // Keep card / device-frame mode when a brief explicitly asks for product_showcase cards;
        // promote to full-bleed with tight focusRegion crop when visualMode is screen_hero/screen_detail
        // or a focusRegion/suggestedFocusRegion is specified on a user upload / screenshot.
        const rawCandidateFocus =
          scene.screenshotPlan?.focusRegion ||
          resolved.matchedReq?.focusRegion ||
          resolved.external.focusRegion ||
          resolved.external.crop ||
          resolved.external.suggestedFocusRegion;
        const zoneWantsFullBleedScreen =
          explicitFullBleedScreenMode ||
          Boolean(resolved.matchedReq?.focusRegion) ||
          Boolean(resolved.external.focusRegion) ||
          (Boolean(resolved.external.suggestedFocusRegion) && !isProductShowcaseScene);
        const isProductOrUiAsset =
          !isLogoAsset &&
          !isTextureOverlay &&
          (isProductShowcaseScene ||
            resolved.matchedReq?.assetKind === 'ui_screen' ||
            resolved.matchedReq?.assetKind === 'product_visual' ||
            /ui_screenshot|product_visual|product_image|app_screen|dashboard|mockup|interface/i.test(
              `${zone.role} ${zone.contentDescription} ${resolved.matchedReq?.role || ''} ${resolved.external.name || ''} ${resolved.external.title || ''}`
            ));
        if (isProductOrUiAsset && !boundProductAsset && !zoneWantsFullBleedScreen) {
          boundProductAsset = {
            url: mediaUrl,
            mediaType: isVideo ? 'video' : 'image',
            naturalWidth: (resolved.external as any).naturalWidth,
            naturalHeight: (resolved.external as any).naturalHeight,
            title: resolved.external.title || resolved.external.name || scene.title,
            assetRequirementId: resolved.matchedReq?.assetRequirementId || zone.zoneId,
            trimBeforeSec: resolved.external.trimBeforeSec,
            durationSec: resolved.external.durationSec,
          };
          unresolvedFocalZones.push(zone);
          return;
        }
        const parsedLayerOpacity = parseLayerOpacity(scene.layeringAndDepth.layers || [], 0.96, [
          zone.role,
          zone.zoneId,
          'hero',
          'main',
          'visual',
        ]);
        const targetOpacity =
          resolved.external.opacity ??
          (isLogoAsset ? 1.0 : isTextureOverlay ? 0.42 : Math.max(0.88, parsedLayerOpacity));

        const isRedundantInsetPlate =
          !isLogoAsset &&
          !isTextureOverlay &&
          fullBleedPlatePlaced &&
          resolved.external.provider !== 'user_upload' &&
          !resolved.matchedReq?.matchedUserAssetId;
        if (isRedundantInsetPlate) {
          return;
        }

        const isPromotableMediaProvider = [
          'deepinfra_flux',
          'pixabay',
          'stock',
          'stock_video',
          'user_upload',
          's3_upload',
          'uploaded_media',
        ].includes(resolved.external.provider || '');

        const promoteToFullBleed =
          !isLogoAsset &&
          !isTextureOverlay &&
          !fullBleedPlatePlaced &&
          (isPromotableMediaProvider ||
            zoneWantsFullBleedScreen ||
            Boolean(resolved.matchedReq?.matchedUserAssetId) ||
            resolved.matchedReq?.assetKind === 'ui_screen' ||
            resolved.matchedReq?.assetKind === 'product_visual' ||
            scene.visualMode === 'footage');

        if (promoteToFullBleed) {
          fullBleedPlatePlaced = true;
        }

        const rawCrop = normalizeFocusCropBox(rawCandidateFocus);
        const rawPanZoom =
          explicitFullBleedScreenMode || rawCrop || scene.cameraMove
            ? buildCameraMovePanZoom(scene.cameraMove, scene.cameraMovement, { isCropped: Boolean(rawCrop) }) ??
              (rawCrop ? undefined : cameraPanZoom)
            : undefined;
        const elementCrop =
          rawCrop && promoteToFullBleed
            ? resolved.external.detectedRegions?.length
              ? snapFocusRegionWithPadding({
                  focusRegion: rawCrop,
                  detectedRegions: resolved.external.detectedRegions,
                  paddingPercentX: 3.5,
                  paddingPercentY: 3.5,
                  maxScaleOverscan: rawPanZoom
                    ? Math.max(1, rawPanZoom.startScale ?? 1, rawPanZoom.endScale ?? 1)
                    : 1.0,
                  maxPanPercentX: rawPanZoom
                    ? Math.max(Math.abs(rawPanZoom.startX ?? 0), Math.abs(rawPanZoom.endX ?? 0))
                    : 0,
                  maxPanPercentY: rawPanZoom
                    ? Math.max(Math.abs(rawPanZoom.startY ?? 0), Math.abs(rawPanZoom.endY ?? 0))
                    : 0,
                })
              : rawCrop
            : rawCrop;
        const clampedEdgeCrowdsRegion =
          Boolean(elementCrop) &&
          (resolved.external.detectedRegions || []).some((reg) => {
            const rx = reg.x;
            const ry = reg.y;
            const rMaxX = rx + reg.width;
            const rMaxY = ry + reg.height;
            return (
              (elementCrop!.x <= 0.5 && rx < 2.5) ||
              (elementCrop!.y <= 0.5 && ry < 2.5) ||
              (elementCrop!.x + elementCrop!.width >= 99.5 && rMaxX > 97.5) ||
              (elementCrop!.y + elementCrop!.height >= 99.5 && rMaxY > 97.5)
            );
          });
        const elementPanZoom = clampedEdgeCrowdsRegion ? undefined : rawPanZoom;
        const isScreenShowcaseAsset =
          !isLogoAsset &&
          (scene.visualMode === 'screen_detail' ||
            zoneWantsFullBleedScreen ||
            resolved.matchedReq?.assetKind === 'ui_screen' ||
            resolved.matchedReq?.assetKind === 'product_visual' ||
            zone.role === 'product_screen');
        const resolvedScreenFit =
          promoteToFullBleed && (elementCrop || isScreenShowcaseAsset)
            ? resolveCropSafeMediaFit({
                crop: elementCrop ?? { x: 0, y: 0, width: 100, height: 100 },
                canvasW,
                canvasH,
                naturalWidth: (resolved.external as any).naturalWidth,
                naturalHeight: (resolved.external as any).naturalHeight,
              })
            : isLogoAsset
              ? 'contain'
              : promoteToFullBleed
                ? 'cover'
                : resolved.external.fit || 'cover';

        // Ensure closing brand reveal logo sits large, centered, unobstructed & inside safe margins
        const isClosingBrandScene =
          scene.artDirection?.compositionRole === 'brand_reveal' ||
          scene.sceneNumber === plan.scenes.length;
        const safePadX = Math.round(canvasW * 0.06);
        const safePadY = Math.round(canvasH * 0.06);
        const finalW = isLogoAsset
          ? Math.round(canvasW * (isClosingBrandScene ? 0.34 : 0.22))
          : promoteToFullBleed
            ? canvasW
            : zW;
        const finalH = isLogoAsset
          ? Math.round(canvasH * (isClosingBrandScene ? 0.30 : 0.16))
          : promoteToFullBleed
            ? canvasH
            : zH;
        const rawLogoX = isLogoAsset
          ? isClosingBrandScene
            ? Math.round((canvasW - finalW) / 2)
            : zW > finalW
              ? zX + Math.round((zW - finalW) / 2)
              : zX
          : zX;
        const rawLogoY = isLogoAsset
          ? isClosingBrandScene
            ? Math.round(canvasH * 0.17)
            : zH > finalH
              ? Math.min(zY + Math.round(zH * 0.18), Math.round(canvasH * 0.24))
              : zY
          : zY;
        const finalX = isLogoAsset ? Math.max(safePadX, Math.min(canvasW - safePadX - finalW, rawLogoX)) : promoteToFullBleed ? 0 : zX;
        const finalY = isLogoAsset ? Math.max(safePadY, Math.min(canvasH - safePadY - finalH, rawLogoY)) : promoteToFullBleed ? 0 : zY;
        const logoOffset = Math.min(0.45, beat.startTime);
        const itemStart = promoteToFullBleed
          ? Number(timeOffset.toFixed(3))
          : isLogoAsset
            ? Number((timeOffset + logoOffset).toFixed(3))
            : elStart;
        const itemDuration = promoteToFullBleed
          ? effectiveDurationSec
          : isLogoAsset
            ? Math.max(0.5, Number((effectiveDurationSec - logoOffset).toFixed(3)))
            : elDuration;
        if (isLogoAsset) {
          logoPlacedInScene = true;
          occupiedTextBoxes.push({ x: finalX, y: finalY, w: finalW, h: finalH });
        }

        const useBrowserFrameShowcase =
          promoteToFullBleed &&
          !isLogoAsset &&
          scene.screenshotPlan?.presentationMode === 'browser_frame_pan';

        if (useBrowserFrameShowcase) {
          const isUncroppedFullWidth =
            !elementCrop || (elementCrop.x <= 0.5 && elementCrop.width >= 99.0);
          const backdropBase = sanitizeHexColor(palette.background, '#0A1228');
          const backdropAccent = sanitizeHexColor(palette.primary, '#7C3AED');
          const derived = isUncroppedFullWidth
            ? {
                fillColor: backdropBase,
                gradientCss: `radial-gradient(circle at 50% 38%, ${hexToRgba(backdropAccent, 0.13)} 0%, ${backdropBase} 70%)`,
              }
            : resolveDerivedBackdropFill(palette, resolved.external);
          elements.push({
            id: `${elementId}_backdrop_color`,
            type: 'shape',
            shapeKind: 'rectangle',
            name: `${zone.role} Brand Frame Backdrop`,
            x: 0,
            y: 0,
            width: canvasW,
            height: canvasH,
            coordinateSpace: 'px',
            opacity: 1,
            zIndex: 1,
            startTime: itemStart,
            duration: itemDuration,
            fillColor: derived.fillColor,
            backgroundColor: derived.fillColor,
            ...({ background: derived.gradientCss } as Record<string, unknown>),
          } as MotionElement);

          // Browser frame strictly adopts the screenshot's own cropped aspect ratio (zero dead bands inside the frame!)
          const isPortraitCanvas = canvasH >= canvasW * 1.1;
          const maxFrameW = Math.round(canvasW * (isPortraitCanvas ? 0.94 : 0.9));
          const maxFrameH = Math.round(canvasH * (isPortraitCanvas ? 0.72 : 0.74));
          const innerPad = 12;
          const headerH = 44;
          const maxViewportW = Math.max(200, maxFrameW - innerPad * 2);
          const maxViewportH = Math.max(240, maxFrameH - headerH - innerPad - 6);
          const nw = (resolved.external as any).naturalWidth || 1440;
          const nh = (resolved.external as any).naturalHeight || 900;
          const cropW = elementCrop?.width ?? 100;
          const cropH = elementCrop?.height ?? 100;
          const cropSrcAspect = (nw / Math.max(1, nh)) * (cropW / Math.max(1, cropH));
          let viewportW = maxViewportW;
          let viewportH = Math.round(viewportW / Math.max(0.25, cropSrcAspect));
          if (viewportH > maxViewportH) {
            viewportH = maxViewportH;
            viewportW = Math.round(viewportH * Math.max(0.25, cropSrcAspect));
          }
          const naturalViewportH = viewportH;
          const frameW = viewportW + innerPad * 2;
          const frameH = viewportH + headerH + innerPad + 6;
          const frameX = Math.round((canvasW - frameW) / 2);
          // Center cleanly between top margin and caption pill (top ~0.795*H)
          const captionTopY = Math.round(canvasH * 0.795);
          const centeredBetweenSafeAndCaption = Math.round((captionTopY - frameH) / 2);
          const frameY = isPortraitCanvas
            ? Math.max(Math.round(canvasH * 0.06), centeredBetweenSafeAndCaption)
            : Math.round((canvasH - frameH) / 2);
          const frameId = `${idPrefix}exec_browser_window_${scene.sceneId}`;
          const matchedViewportBg =
            (resolved.external as any).backdropColor &&
            /^#[0-9a-fA-F]{6}$/.test((resolved.external as any).backdropColor)
              ? (resolved.external as any).backdropColor
              : '#071625';

          elements.push({
            id: frameId,
            type: 'card',
            name: 'Browser Window Frame',
            x: frameX,
            y: frameY,
            width: frameW,
            height: frameH,
            coordinateSpace: 'px',
            opacity: 1,
            zIndex: 6,
            startTime: itemStart,
            duration: itemDuration,
            backgroundColor: matchedViewportBg,
            borderColor: backdropAccent,
            borderWidth: 3,
            borderRadius: 24,
            boxShadow: `0 28px 72px ${hexToRgba('#000000', 0.6)}`,
            animation: isOpeningScene
              ? undefined
              : {
                  entrance: {
                    type: 'scale_up',
                    startTime: 0,
                    duration: 0.4,
                    easing: 'easeOutBack',
                    initialOpacity: 0.92,
                  },
                },
          } as MotionElement);

          const dotColors = ['#EF4444', '#F59E0B', '#10B981'];
          for (let d = 0; d < 3; d++) {
            elements.push({
              id: `${frameId}_dot_${d + 1}`,
              type: 'shape',
              shapeKind: 'circle',
              name: `Browser Control ${d + 1}`,
              parentId: frameId,
              x: frameX + 20 + d * 20,
              y: frameY + Math.round((headerH - 10) / 2),
              width: 10,
              height: 10,
              coordinateSpace: 'px',
              opacity: 0.9,
              zIndex: 9,
              startTime: itemStart,
              duration: itemDuration,
              fillColor: dotColors[d],
              backgroundColor: dotColors[d],
            } as MotionElement);
          }

          // Rule 1: Keep true screenshot colors & uncropped full-width contain fit (vertical pan only for RTL)
          const viewportFit = isUncroppedFullWidth
            ? 'contain'
            : resolveCropSafeMediaFit({
                crop: elementCrop ?? { x: 0, y: 0, width: 100, height: 100 },
                canvasW: viewportW,
                canvasH: viewportH,
                naturalWidth: nw,
                naturalHeight: nh,
              });
          const hasOuterZoomMargin =
            !isUncroppedFullWidth &&
            Boolean(elementCrop) &&
            !clampedEdgeCrowdsRegion &&
            elementCrop!.x >= 4 &&
            elementCrop!.y >= 4 &&
            elementCrop!.x + elementCrop!.width <= 96 &&
            elementCrop!.y + elementCrop!.height <= 92;
          const allowVerticalPan =
            isUncroppedFullWidth && naturalViewportH > viewportH + 12;
          const framePanZoom = allowVerticalPan
            ? ({
                startScale: 1.0,
                endScale: 1.0,
                startX: 0,
                endX: 0,
                startY: -2,
                endY: 2,
              } as MotionElement['panZoom'])
            : hasOuterZoomMargin
              ? elementPanZoom ||
                ({
                  startScale: 1.0,
                  endScale: 1.03,
                  startX: 0,
                  endX: 0,
                  startY: -1.5,
                  endY: 1.5,
                } as MotionElement['panZoom'])
              : undefined;

          elements.push({
            id: elementId,
            type: isVideo ? 'video' : 'image',
            name: `${zone.role} (${resolved.external.provider || 'Asset'})`,
            slotId: resolved.matchedReq?.assetRequirementId || zone.zoneId,
            parentId: frameId,
            src: mediaUrl,
            mediaUrl,
            mediaFit: viewportFit,
            x: frameX + innerPad,
            y: frameY + headerH + 6,
            width: viewportW,
            height: viewportH,
            coordinateSpace: 'px',
            opacity: 1,
            zIndex: 8,
            startTime: itemStart,
            duration: itemDuration,
            borderRadius: 12,
            ...(elementCrop ? { crop: elementCrop } : {}),
            ...(framePanZoom
              ? {
                  panZoom: framePanZoom,
                  preservePanZoom: true,
                }
              : {}),
            animation:
              isOpeningScene || plan.voiceLed
                ? undefined
                : makeEntrance('fade_in', 0.3),
          } as MotionElement);

          occupiedTextBoxes.push({ x: frameX, y: frameY, w: frameW, h: frameH });
        } else {
          if (promoteToFullBleed && resolvedScreenFit === 'contain') {
            const derived = resolveDerivedBackdropFill(palette, resolved.external);
            elements.push({
              id: `${elementId}_backdrop_color`,
              type: 'shape',
              shapeKind: 'rectangle',
              name: `${zone.role} Derived Color Backdrop`,
              x: 0,
              y: 0,
              width: canvasW,
              height: canvasH,
              coordinateSpace: 'px',
              opacity: 1,
              zIndex: 1,
              startTime: itemStart,
              duration: itemDuration,
              fillColor: derived.fillColor,
              backgroundColor: derived.fillColor,
              ...({ background: derived.gradientCss } as Record<string, unknown>),
            } as MotionElement);
          }

          elements.push({
            id: elementId,
            type: isVideo ? 'video' : 'image',
            name: isLogoAsset ? `${zone.role} (Brand Logo)` : `${zone.role} (${resolved.external.provider || 'Asset'})`,
            slotId: resolved.matchedReq?.assetRequirementId || zone.zoneId,
            src: mediaUrl,
            mediaUrl,
            mediaFit: resolvedScreenFit,
            x: finalX,
            y: finalY,
            width: finalW,
            height: finalH,
            coordinateSpace: 'px',
            opacity: promoteToFullBleed ? 0.98 : targetOpacity,
            zIndex: isLogoAsset ? Math.max(16, baseZ) : promoteToFullBleed ? (resolvedScreenFit === 'contain' ? 3 : 1) : isTextureOverlay ? Math.max(1, baseZ - 1) : baseZ,
            startTime: itemStart,
            duration: itemDuration,
            borderRadius: isLogoAsset || promoteToFullBleed ? 0 : 14,
            borderColor: isLogoAsset || promoteToFullBleed ? undefined : hexToRgba(palette.primary, 0.32),
            borderWidth: isLogoAsset || promoteToFullBleed ? 0 : 1,
            boxShadow: isLogoAsset || promoteToFullBleed ? undefined : `0 22px 54px ${hexToRgba('#000000', 0.55)}`,
            ...(elementCrop ? { crop: elementCrop } : {}),
            panZoom: elementPanZoom,
            ...(elementPanZoom ? ({ preservePanZoom: true } as Record<string, unknown>) : {}),
            ...({
              trimBefore: resolved.external.trimBeforeSec ?? 0,
              muted: true,
              volume: 0,
              playbackRate:
                isVideo && resolved.external.durationSec && resolved.external.durationSec < elDuration
                  ? Number(Math.max(0.5, resolved.external.durationSec / elDuration).toFixed(3))
                  : 1.0,
            } as Record<string, unknown>),
            animation:
              (isOpeningScene || plan.voiceLed) && (promoteToFullBleed || itemStart <= timeOffset + 0.05)
                ? undefined
                : makeEntrance(promoteToFullBleed ? 'fade_in' : beat.entrancePreset, promoteToFullBleed ? 0.4 : beat.entDuration),
          } as MotionElement);
        }

        if (promoteToFullBleed && !useBrowserFrameShowcase) {
          const negZone = `${scene.artDirection?.negativeSpaceZone || ''} ${scene.textAndTypography?.headline?.placementNotes || ''}`.toLowerCase();
          const scrimGradient = explicitFullBleedScreenMode
            ? `linear-gradient(180deg, ${hexToRgba(palette.background, 0.72)} 0%, ${hexToRgba(palette.background, 0.32)} 28%, ${hexToRgba(palette.background, 0.32)} 72%, ${hexToRgba(palette.background, 0.84)} 100%)`
            : /right/.test(negZone)
              ? `linear-gradient(270deg, ${hexToRgba(palette.background, 0.84)} 0%, ${hexToRgba(palette.background, 0.44)} 48%, ${hexToRgba(palette.background, 0.12)} 100%)`
              : /top/.test(negZone)
                ? `linear-gradient(180deg, ${hexToRgba(palette.background, 0.84)} 0%, ${hexToRgba(palette.background, 0.42)} 46%, ${hexToRgba(palette.background, 0.12)} 100%)`
                : /bottom/.test(negZone)
                  ? `linear-gradient(0deg, ${hexToRgba(palette.background, 0.86)} 0%, ${hexToRgba(palette.background, 0.42)} 48%, ${hexToRgba(palette.background, 0.12)} 100%)`
                  : /center/.test(negZone)
                    ? `radial-gradient(circle at 50% 50%, ${hexToRgba(palette.background, 0.7)} 0%, ${hexToRgba(palette.background, 0.36)} 58%, ${hexToRgba(palette.background, 0.52)} 100%)`
                    : `linear-gradient(90deg, ${hexToRgba(palette.background, 0.84)} 0%, ${hexToRgba(palette.background, 0.42)} 48%, ${hexToRgba(palette.background, 0.12)} 100%)`;

          elements.push({
            id: `${idPrefix}zone_scrim_${scene.sceneId}`,
            type: 'shape',
            shapeKind: 'rectangle',
            name: 'Negative-Space Contrast Veil',
            x: 0,
            y: 0,
            width: canvasW,
            height: canvasH,
            coordinateSpace: 'px',
            opacity: explicitFullBleedScreenMode ? 0.68 : 0.78,
            zIndex: 2,
            startTime: Number(timeOffset.toFixed(3)),
            duration: effectiveDurationSec,
            fillColor: palette.background,
            backgroundColor: palette.background,
            ...({
              background: scrimGradient,
            } as Record<string, unknown>),
          } as MotionElement);
        }
        return;
      }

      if (isPureTypographyZone) {
        return;
      }

      const isPureBackdropTextOrLogoZone =
        /text_and_url|cta|logo_stage|brand_stage|brand_center/i.test(
          `${zone.zoneId} ${zone.role} ${zone.contentDescription}`
        );
      if (isPureBackdropTextOrLogoZone) {
        return;
      }

      // Defer unresolved non-typography focal zones to executable layout synthesis (never emit empty dark rectangles)
      unresolvedFocalZones.push(zone);
    });

    // Record any unbound non-audio asset requirements
    for (const req of scene.requiredAssets || []) {
      if (
        req.assetKind === 'voiceover' ||
        req.assetKind === 'music_stem' ||
        req.assetKind === 'sfx' ||
        boundAssetIds.has(req.assetRequirementId)
      ) {
        continue;
      }
      boundAssetIds.add(req.assetRequirementId);
      const ext =
        (req.matchedUserAssetId ? options.resolvedAssets?.[req.matchedUserAssetId] : undefined) ||
        options.resolvedAssets?.[`${scene.sceneId}::${req.assetRequirementId}`] ||
        options.resolvedAssets?.[req.assetRequirementId];
      assetBindings.push({
        assetRequirementId: req.assetRequirementId,
        sceneId: scene.sceneId,
        assetKind: req.assetKind,
        role: req.role,
        description: req.description,
        matchedUserAssetId: req.matchedUserAssetId,
        resolvedUrl: ext?.url,
        proxyUrl: ext?.url ? toBrowserMediaUrl(ext) : undefined,
        mediaType: ext?.mediaType,
        resolutionMode: ext?.url ? 'user_or_ai_asset' : 'native_motion_primitive',
        generatedElementId: `${idPrefix}backdrop_${scene.sceneId}`,
        searchKeywords: req.searchKeywords || [],
        generationPrompt: req.generationPrompt,
        priority: req.priority,
      });
    }

    // 2B. Guaranteed Uploaded / Brand Logo Fallback for logo scenes & closing brand reveal
    const needsGuaranteedLogo =
      !logoPlacedInScene &&
      ((scene.requiredAssets || []).some(
        (r) =>
          r.assetKind === 'brand_logo' ||
          /logo|brand\s*mark|شعار/i.test(`${r.role} ${r.description}`)
      ) ||
        scene.artDirection?.compositionRole === 'brand_reveal' ||
        scene.sceneNumber === plan.scenes.length);

    if (needsGuaranteedLogo && options.resolvedAssets) {
      const logoReq = (scene.requiredAssets || []).find(
        (r) =>
          r.assetKind === 'brand_logo' ||
          /logo|brand\s*mark|شعار/i.test(`${r.role} ${r.description}`)
      );
      const explicitKeys = [
        logoReq?.matchedUserAssetId,
        logoReq ? `${scene.sceneId}::${logoReq.assetRequirementId}` : undefined,
        logoReq?.assetRequirementId,
        'brand_logo',
      ].filter(Boolean) as string[];
      let resolvedLogoExt: ResolvedExternalAsset | undefined;
      for (const k of explicitKeys) {
        const hit = options.resolvedAssets[k];
        if (hit?.url && hit.mediaType === 'image') {
          resolvedLogoExt = hit;
          break;
        }
      }
      if (!resolvedLogoExt) {
        resolvedLogoExt = Object.entries(options.resolvedAssets).find(
          ([k, v]) =>
            v?.url &&
            v.mediaType === 'image' &&
            /logo|brand_logo|شعار/i.test(`${k} ${v.name || ''} ${v.title || ''}`)
        )?.[1];
      }

      if (resolvedLogoExt?.url && !placedExternalAssetUrls.has(resolvedLogoExt.url.trim())) {
        const logoSrc = toBrowserMediaUrl(resolvedLogoExt);
        const isClosingBrand =
          scene.artDirection?.compositionRole === 'brand_reveal' ||
          scene.sceneNumber === plan.scenes.length;
        const logoW = Math.round(canvasW * (isClosingBrand ? 0.34 : 0.18));
        const logoH = Math.round(canvasH * (isClosingBrand ? 0.30 : 0.14));
        const logoX = isClosingBrand
          ? Math.round((canvasW - logoW) / 2)
          : Math.round(canvasW * 0.06);
        const logoY = isClosingBrand
          ? Math.round(canvasH * 0.17)
          : Math.round(canvasH * 0.06);

        placedExternalAssetUrls.add(resolvedLogoExt.url.trim());
        logoPlacedInScene = true;
        occupiedTextBoxes.push({ x: logoX, y: logoY, w: logoW, h: logoH });

        const logoElId = `${idPrefix}brand_logo_${scene.sceneId}`;
        elements.push({
          id: logoElId,
          type: 'image',
          name: `${resolvedLogoExt.name || 'Brand Logo'} (Brand Logo)`,
          slotId: logoReq?.assetRequirementId || 'brand_logo',
          src: logoSrc,
          mediaUrl: logoSrc,
          mediaFit: 'contain',
          x: logoX,
          y: logoY,
          width: logoW,
          height: logoH,
          coordinateSpace: 'px',
          opacity: 1,
          zIndex: 16,
          startTime: Number(timeOffset.toFixed(3)),
          duration: effectiveDurationSec,
          borderRadius: 0,
          borderWidth: 0,
          panZoom: undefined,
          animation: makeEntrance('pop_in', 0.45),
        } as MotionElement);

        assetBindings.push({
          assetRequirementId: logoReq?.assetRequirementId || `brand_logo_${scene.sceneId}`,
          sceneId: scene.sceneId,
          assetKind: 'brand_logo',
          role: 'brand_logo',
          description: resolvedLogoExt.name || 'Brand Logo',
          matchedUserAssetId: logoReq?.matchedUserAssetId,
          resolvedUrl: resolvedLogoExt.url,
          proxyUrl: logoSrc,
          mediaType: 'image',
          provider: resolvedLogoExt.provider || 'user_upload',
          resolutionMode: 'user_or_ai_asset',
          generatedElementId: logoElId,
          searchKeywords: [],
          priority: 'essential',
        });
      }
    }

    const isBrandRevealScene = executableArt.isBrandReveal;

    // 2C. Guaranteed Typographic Brand Wordmark when no logo image was uploaded/resolved
    let brandHeadlineConsumedByWordmark = false;
    let wordmarkBottomY = Math.round(canvasH * 0.48);
    if (isBrandRevealScene && !logoPlacedInScene) {
      const wmText = executableArt.resolvedBrandName;
      const wmDir: 'rtl' | 'ltr' = containsArabic(wmText) ? 'rtl' : direction;
      const wmFontSize = Math.max(
        52,
        Math.round((canvasW >= 1400 ? 92 : 76) * (canvasW / (canvasW >= 1400 ? 1920 : 1080)))
      );
      const wmW = Math.round(canvasW * 0.82);
      const wmH = estimateTextHeight(wmText, wmFontSize, wmW);
      const wmX = Math.round((canvasW - wmW) / 2);
      const wmY = Math.round(canvasH * 0.36);
      const wmStart = Number((timeOffset + 0.35).toFixed(3));
      const wmDur = Math.max(0.6, Number((effectiveDurationSec - 0.35).toFixed(3)));

      elements.push({
        id: `${idPrefix}brand_wordmark_${scene.sceneId}`,
        type: 'text',
        name: `Brand Wordmark: ${wmText}`,
        text: wmText,
        content: wmText,
        x: wmX,
        y: wmY,
        width: wmW,
        height: wmH,
        coordinateSpace: 'px',
        opacity: 1,
        zIndex: 18,
        startTime: wmStart,
        duration: wmDur,
        fontFamily: fonts.displayFont,
        fontSize: wmFontSize,
        fontWeight: 800,
        color: palette.textPrimary,
        textColor: palette.textPrimary,
        textAlign: 'center',
        direction: wmDir,
        lineHeight: 1.15,
        letterSpacing: wmDir === 'rtl' ? 0 : -1.2,
        textShadow: `0 8px 34px ${hexToRgba(palette.primary, 0.55)}`,
        animation: makeEntrance('scale_up', 0.6),
        ...({ role: 'brand_wordmark' } as Record<string, unknown>),
      } as MotionElement);

      const ruleW = Math.round(canvasW * 0.24);
      const ruleY = wmY + wmH + 10;
      elements.push({
        id: `${idPrefix}brand_wordmark_rule_${scene.sceneId}`,
        type: 'divider',
        name: 'Brand Lockup Accent Rule',
        x: Math.round((canvasW - ruleW) / 2),
        y: ruleY,
        width: ruleW,
        height: 4,
        coordinateSpace: 'px',
        opacity: 0.95,
        zIndex: 17,
        startTime: Number((timeOffset + 0.55).toFixed(3)),
        duration: Math.max(0.5, Number((effectiveDurationSec - 0.55).toFixed(3))),
        fillColor: palette.primary,
        backgroundColor: palette.primary,
        borderRadius: 2,
      } as MotionElement);

      occupiedTextBoxes.push({ x: wmX, y: wmY, w: wmW, h: wmH + 22 });
      wordmarkBottomY = ruleY + 14;
      brandHeadlineConsumedByWordmark = Boolean(
        executableArt.typography.headline &&
          executableArt.typography.headline.trim().toLowerCase() === wmText.trim().toLowerCase()
      );
    }

    // 2B-FullBleedScreen: Fallback promotion when scene declares screen_hero / screen_detail /
    // screenshotPlan.focusRegion (or unmatched user screenshot) and no full-bleed zone claimed it.
    if (
      explicitFullBleedScreenMode &&
      !fullBleedPlatePlaced &&
      options.resolvedAssets
    ) {
      const targetAssetId = scene.screenshotPlan?.assetId;
      let matchedReqForScreen: SceneRequiredAsset | undefined;
      let matchedExtForScreen: ResolvedExternalAsset | undefined;

      if (targetAssetId && options.resolvedAssets[targetAssetId]?.url) {
        matchedExtForScreen = options.resolvedAssets[targetAssetId];
      }

      if (!matchedExtForScreen) {
        for (const req of scene.requiredAssets || []) {
          if (req.assetKind === 'voiceover' || req.assetKind === 'music_stem' || req.assetKind === 'sfx' || req.assetKind === 'brand_logo') {
            continue;
          }
          const keys = [
            targetAssetId,
            req.matchedUserAssetId,
            `${scene.sceneId}::${req.assetRequirementId}`,
            req.assetRequirementId,
          ].filter(Boolean) as string[];
          for (const key of keys) {
            const hit = options.resolvedAssets[key];
            if (hit?.url && hit.mediaType !== 'audio' && !placedExternalAssetUrls.has(hit.url.trim())) {
              matchedReqForScreen = req;
              matchedExtForScreen = hit;
              break;
            }
          }
          if (matchedExtForScreen) break;
        }
      }

      if (matchedExtForScreen?.url && !placedExternalAssetUrls.has(matchedExtForScreen.url.trim())) {
        const screenUrl = toBrowserMediaUrl(matchedExtForScreen);
        const isVid = matchedExtForScreen.mediaType === 'video';
        placedExternalAssetUrls.add(matchedExtForScreen.url.trim());
        fullBleedPlatePlaced = true;

        const rawScreenCrop = normalizeFocusCropBox(
          scene.screenshotPlan?.focusRegion ||
            matchedReqForScreen?.focusRegion ||
            matchedExtForScreen.focusRegion ||
            matchedExtForScreen.crop ||
            matchedExtForScreen.suggestedFocusRegion
        );
        const screenPanZoom =
          buildCameraMovePanZoom(scene.cameraMove, scene.cameraMovement, {
            isCropped: Boolean(rawScreenCrop),
          }) ?? (rawScreenCrop ? undefined : cameraPanZoom);
        const screenCrop = rawScreenCrop
          ? snapFocusRegionWithPadding({
              focusRegion: rawScreenCrop,
              detectedRegions: matchedExtForScreen.detectedRegions,
              paddingPercentX: 3.5,
              paddingPercentY: 3.5,
              maxScaleOverscan: screenPanZoom
                ? Math.max(1, screenPanZoom.startScale ?? 1, screenPanZoom.endScale ?? 1)
                : 1.0,
              maxPanPercentX: screenPanZoom
                ? Math.max(Math.abs(screenPanZoom.startX ?? 0), Math.abs(screenPanZoom.endX ?? 0))
                : 0,
              maxPanPercentY: screenPanZoom
                ? Math.max(Math.abs(screenPanZoom.startY ?? 0), Math.abs(screenPanZoom.endY ?? 0))
                : 0,
            })
          : undefined;
        const fallbackScreenFit = resolveCropSafeMediaFit({
          crop: screenCrop ?? { x: 0, y: 0, width: 100, height: 100 },
          canvasW,
          canvasH,
          naturalWidth: (matchedExtForScreen as any).naturalWidth,
          naturalHeight: (matchedExtForScreen as any).naturalHeight,
        });
        if (fallbackScreenFit === 'contain') {
          const derived = resolveDerivedBackdropFill(palette, matchedExtForScreen);
          elements.push({
            id: `${idPrefix}screen_hero_${scene.sceneId}_backdrop_color`,
            type: 'shape',
            shapeKind: 'rectangle',
            name: `${matchedExtForScreen.title || matchedExtForScreen.name || scene.title} Derived Color Backdrop`,
            x: 0,
            y: 0,
            width: canvasW,
            height: canvasH,
            coordinateSpace: 'px',
            opacity: 1,
            zIndex: 1,
            startTime: Number(timeOffset.toFixed(3)),
            duration: effectiveDurationSec,
            fillColor: derived.fillColor,
            backgroundColor: derived.fillColor,
            ...({ background: derived.gradientCss } as Record<string, unknown>),
          } as MotionElement);
        }

        const screenElId = `${idPrefix}screen_hero_${scene.sceneId}`;
        elements.push({
          id: screenElId,
          type: isVid ? 'video' : 'image',
          name: `${matchedExtForScreen.title || matchedExtForScreen.name || scene.title} (Full-Bleed Screen)`,
          slotId: matchedReqForScreen?.assetRequirementId || `screen_${scene.sceneId}`,
          src: screenUrl,
          mediaUrl: screenUrl,
          mediaFit: fallbackScreenFit,
          x: 0,
          y: 0,
          width: canvasW,
          height: canvasH,
          coordinateSpace: 'px',
          opacity: matchedExtForScreen.opacity ?? 0.98,
          zIndex: fallbackScreenFit === 'contain' ? 3 : 1,
          startTime: Number(timeOffset.toFixed(3)),
          duration: effectiveDurationSec,
          ...(screenCrop ? { crop: screenCrop } : {}),
          panZoom: screenPanZoom,
          ...(screenPanZoom ? ({ preservePanZoom: true } as Record<string, unknown>) : {}),
          ...({
            trimBefore: matchedExtForScreen.trimBeforeSec ?? 0,
            muted: true,
            volume: 0,
            playbackRate: 1.0,
          } as Record<string, unknown>),
          animation: isOpeningScene || plan.voiceLed ? undefined : makeEntrance('fade_in', 0.35),
        } as MotionElement);

        const existingBinding = assetBindings.find(
          (b) => b.assetRequirementId === (matchedReqForScreen?.assetRequirementId || targetAssetId)
        );
        if (!existingBinding && matchedReqForScreen) {
          boundAssetIds.add(matchedReqForScreen.assetRequirementId);
          assetBindings.push({
            assetRequirementId: matchedReqForScreen.assetRequirementId,
            sceneId: scene.sceneId,
            assetKind: matchedReqForScreen.assetKind,
            role: matchedReqForScreen.role,
            description: matchedReqForScreen.description,
            matchedUserAssetId: matchedReqForScreen.matchedUserAssetId,
            resolvedUrl: matchedExtForScreen.url,
            proxyUrl: screenUrl,
            mediaType: isVid ? 'video' : 'image',
            provider: matchedExtForScreen.provider || 'user_upload',
            resolutionMode: 'user_or_ai_asset',
            generatedElementId: screenElId,
            searchKeywords: matchedReqForScreen.searchKeywords || [],
            priority: matchedReqForScreen.priority,
          });
        }
      }
    }

    // 2B-Product: Fallback check for scene-level bound UI/product asset if not matched to a specific zone
    if (isProductShowcaseScene && !boundProductAsset && options.resolvedAssets) {
      for (const req of scene.requiredAssets || []) {
        if (req.assetKind === 'voiceover' || req.assetKind === 'music_stem' || req.assetKind === 'sfx' || req.assetKind === 'brand_logo') {
          continue;
        }
        const candidates = [
          req.matchedUserAssetId,
          `${scene.sceneId}::${req.assetRequirementId}`,
          req.assetRequirementId,
        ].filter(Boolean) as string[];
        for (const key of candidates) {
          const hit = options.resolvedAssets[key];
          if (hit?.url && hit.mediaType !== 'audio' && !placedExternalAssetUrls.has(hit.url.trim())) {
            const mediaUrl = toBrowserMediaUrl(hit);
            placedExternalAssetUrls.add(hit.url.trim());
            boundProductAsset = {
              url: mediaUrl,
              mediaType: hit.mediaType === 'video' ? 'video' : 'image',
              naturalWidth: (hit as any).naturalWidth,
              naturalHeight: (hit as any).naturalHeight,
              title: hit.title || hit.name || scene.title,
              assetRequirementId: req.assetRequirementId,
              trimBeforeSec: hit.trimBeforeSec,
              durationSec: hit.durationSec,
            };
            break;
          }
        }
        if (boundProductAsset) break;
      }
    }

    // 3 & 4. Unified Responsive Typography Director (Aspect-Ratio Safe Margins, RTL/LTR, Contrast Backing & Scene 1 Hook)
    const typoPlan = planSceneTypography({
      scene,
      executableArt,
      canvasW,
      canvasH,
      effectiveDurationSec,
      fonts,
      direction,
      language: plan.language,
      hasMediaBackdrop: fullBleedPlatePlaced,
      isErrorScene,
      brandHeadlineConsumedByWordmark,
      wordmarkBottomY,
      occupiedBoxes: occupiedTextBoxes,
    });
    occupiedTextBoxes.length = 0;
    for (const box of typoPlan.occupiedBoxes) {
      occupiedTextBoxes.push(box);
    }

    const headlineText = typoPlan.headline?.text;
    const headlineAnchorX = typoPlan.headlineAnchorX;
    const headlineWidth = typoPlan.headlineWidth;
    const headlineBottomY = typoPlan.headlineBottomY;

    if (typoPlan.headline) {
      const hl = typoPlan.headline;
      const hlId = `${idPrefix}headline_${scene.sceneId}`;
      const hlStart = Number((timeOffset + hl.startOffsetSec).toFixed(3));
      const hlDuration = Math.max(0.4, Number((effectiveDurationSec - hl.startOffsetSec).toFixed(3)));

      if (hl.backingScrim) {
        elements.push({
          id: `${idPrefix}headline_scrim_${scene.sceneId}`,
          type: 'shape',
          shapeKind: 'rectangle',
          name: `Scene ${scene.sceneNumber} Headline Backing`,
          parentId: hlId,
          x: hl.backingScrim.x,
          y: hl.backingScrim.y,
          width: hl.backingScrim.width,
          height: hl.backingScrim.height,
          coordinateSpace: 'px',
          opacity: hl.backingScrim.opacity,
          zIndex: 15,
          startTime: hlStart,
          duration: hlDuration,
          backgroundColor: hl.backingScrim.backgroundColor,
          fillColor: hl.backingScrim.backgroundColor,
          borderColor: hl.backingScrim.borderColor,
          borderWidth: 1,
          borderRadius: hl.backingScrim.borderRadius,
          motionGroup: {
            id: `${idPrefix}headline_group_${scene.sceneId}`,
            staggerIndex: 0,
            staggerDelaySec: 0,
            inheritTransform: true,
          },
          ...({ role: 'text_scrim' } as Record<string, unknown>),
        } as MotionElement);
      }

      elements.push({
        id: hlId,
        type: 'text',
        name: `Scene ${scene.sceneNumber} Headline`,
        text: hl.text,
        content: hl.text,
        x: hl.x,
        y: hl.y,
        width: hl.width,
        height: hl.height,
        coordinateSpace: 'px',
        opacity: 1,
        zIndex: 16,
        startTime: hlStart,
        duration: hlDuration,
        fontFamily: hl.fontFamily,
        fontSize: hl.fontSize,
        fontWeight: hl.fontWeight,
        color: hl.color,
        textColor: hl.color,
        textAlign: hl.textAlign,
        direction: hl.direction,
        lineHeight: hl.lineHeight,
        letterSpacing: hl.letterSpacing,
        textShadow: hl.textShadow,
        highlightWords: hl.highlightWords,
        highlightColor: hl.highlightColor,
        motionGroup: {
          id: `${idPrefix}headline_group_${scene.sceneId}`,
          staggerIndex: 0,
          staggerDelaySec: 0,
          inheritTransform: true,
        },
        animation: {
          entrance: {
            type: hl.entryAnimation,
            startTime: 0,
            duration: hl.entDuration,
            easing: 'easeOutExpo',
            initialOpacity: hl.initialOpacity,
          },
        },
      });
    }

    if (typoPlan.supporting) {
      const sub = typoPlan.supporting;
      const subId = `${idPrefix}subtext_${scene.sceneId}`;
      const subStart = Number((timeOffset + sub.startOffsetSec).toFixed(3));
      const subDuration = Math.max(0.4, Number((effectiveDurationSec - sub.startOffsetSec).toFixed(3)));

      if (sub.backingScrim) {
        elements.push({
          id: `${idPrefix}subtext_scrim_${scene.sceneId}`,
          type: 'shape',
          shapeKind: 'rectangle',
          name: `Scene ${scene.sceneNumber} Subtext Backing`,
          parentId: subId,
          x: sub.backingScrim.x,
          y: sub.backingScrim.y,
          width: sub.backingScrim.width,
          height: sub.backingScrim.height,
          coordinateSpace: 'px',
          opacity: sub.backingScrim.opacity,
          zIndex: 15,
          startTime: subStart,
          duration: subDuration,
          backgroundColor: sub.backingScrim.backgroundColor,
          fillColor: sub.backingScrim.backgroundColor,
          borderColor: sub.backingScrim.borderColor,
          borderWidth: 1,
          borderRadius: sub.backingScrim.borderRadius,
          motionGroup: {
            id: `${idPrefix}headline_group_${scene.sceneId}`,
            staggerIndex: 1,
            staggerDelaySec: 0.1,
            inheritTransform: true,
          },
          ...({ role: 'text_scrim' } as Record<string, unknown>),
        } as MotionElement);
      }

      elements.push({
        id: subId,
        type: 'text',
        name: `Scene ${scene.sceneNumber} Subtext`,
        text: sub.text,
        content: sub.text,
        x: sub.x,
        y: sub.y,
        width: sub.width,
        height: sub.height,
        coordinateSpace: 'px',
        opacity: 0.96,
        zIndex: 16,
        startTime: subStart,
        duration: subDuration,
        fontFamily: sub.fontFamily,
        fontSize: sub.fontSize,
        fontWeight: sub.fontWeight,
        color: sub.color,
        textColor: sub.color,
        textAlign: sub.textAlign,
        direction: sub.direction,
        lineHeight: sub.lineHeight,
        letterSpacing: sub.letterSpacing,
        textShadow: sub.textShadow,
        motionGroup: {
          id: `${idPrefix}headline_group_${scene.sceneId}`,
          staggerIndex: 1,
          staggerDelaySec: 0.1,
          inheritTransform: true,
        },
        animation: {
          entrance: {
            type: sub.entryAnimation,
            startTime: 0,
            duration: sub.entDuration,
            easing: 'easeOutQuint',
            initialOpacity: sub.initialOpacity,
          },
        },
      });
    }

    // 4B. Intentional Executable Layout Visuals (Product/UI Device Frames & Multi-Element Showcase Compositions)
    if (
      Boolean(boundProductAsset) ||
      (!fullBleedPlatePlaced &&
        (unresolvedFocalZones.length > 0 || (isBrandRevealScene && !logoPlacedInScene) || isOpeningScene))
    ) {
      const execVisualElements = synthesizeExecutableLayoutElements({
        scene,
        executableArt,
        palette,
        canvasW,
        canvasH,
        timeOffset,
        effectiveDurationSec,
        idPrefix,
        contentZones: unresolvedFocalZones,
        occupiedTextBoxes,
        fonts,
        direction,
        boundProductAsset,
      });
      for (const el of execVisualElements) {
        elements.push(el);
      }
    }

    // 5. Callout Elements & Editorial Badges (sanitized & responsive-scaled)
    const callouts = scene.textAndTypography.calloutElements || [];
    callouts.forEach((callout, cIdx) => {
      if (/^\s*(green\s+success\s+ticks?|red\s+error|glow|highlight|icon\s+placeholder)\s*$/i.test(callout.label || '')) {
        return;
      }
      const safeLabel = sanitizeDisplayCopy(callout.label || '', {
        direction,
        language: plan.language,
        sourceKind: 'callout',
        maxLength: 54,
      });
      if (!safeLabel) {
        return;
      }
      const isPortraitCanvas = canvasH > canvasW * 1.1;
      const boxW = Math.round(canvasW * (isPortraitCanvas ? 0.42 : isBrandRevealScene ? 0.28 : 0.24));
      const rawMetric = parseNumericMetric(safeLabel);
      const metric = rawMetric && rawMetric.value !== 0 ? rawMetric : null;
      const boxH = metric
        ? Math.round(112 * responsiveFontScale)
        : Math.round(68 * responsiveFontScale);

      const placed =
        isBrandRevealScene && !metric
          ? {
              x: Math.round((canvasW - boxW) / 2),
              y: Math.round(canvasH * 0.77) + cIdx * (boxH + 14),
              textAlign: 'center' as const,
            }
          : resolvePlacementBox({
              placementNotes: callout.placementNotes || '',
              canvasW,
              canvasH,
              boxW,
              boxH,
              fallbackAnchor: cIdx % 2 === 0 ? 'right_col' : 'top_right',
              direction,
            });

      const resolvedY = resolveNonOverlappingY(
        { x: placed.x, y: placed.y, w: boxW, h: boxH },
        occupiedTextBoxes,
        canvasH,
        typoPlan.safeMargins.bottom
      );

      const beat = resolveBeatForTarget(
        scene.animationInstructions.timingBeats || [],
        ['counter', 'badge', 'metric', 'ticker', 'callout', 'pricing', 'node', 'util'],
        Math.min(effectiveDurationSec - 0.6, 0.7 + cIdx * 0.45),
        effectiveDurationSec
      );
      const elStart = Number((timeOffset + beat.startTime).toFixed(3));
      const elDur = Math.max(0.4, Number((effectiveDurationSec - beat.startTime).toFixed(3)));
      const calloutAccent = /45s|error|spike|fail|old/i.test(`${safeLabel} ${callout.purpose}`)
        ? '#E11D48'
        : cIdx % 2 === 0
          ? palette.primary
          : palette.accent;

      if (metric) {
        const cardId = `${idPrefix}callout_card_${scene.sceneNumber}_${cIdx + 1}`;
        // Pure styled card backdrop (empty text so label and counter occupy distinct Y bands)
        elements.push({
          id: cardId,
          type: 'card',
          name: `Telemetry Card: ${safeLabel}`,
          text: '',
          content: '',
          x: placed.x,
          y: resolvedY,
          width: boxW,
          height: boxH + 14,
          coordinateSpace: 'px',
          opacity: 0.96,
          zIndex: 14,
          startTime: elStart,
          duration: elDur,
          backgroundColor: hexToRgba(palette.surface, 0.92),
          borderColor: hexToRgba(calloutAccent, 0.55),
          borderWidth: 1.5,
          borderRadius: 14,
          boxShadow: `0 14px 36px ${hexToRgba('#000000', 0.45)}`,
          animation: makeEntrance(beat.entrancePreset, beat.entDuration),
        });

        // Animated numeric counter in upper band of card (parentId linked to card)
        elements.push({
          id: `${idPrefix}callout_counter_${scene.sceneNumber}_${cIdx + 1}`,
          type: 'counter',
          name: `Counter: ${safeLabel}`,
          parentId: cardId,
          startValue: 0,
          endValue: metric.value,
          prefix: metric.prefix,
          suffix: metric.suffix,
          decimals: metric.decimals,
          x: placed.x + 18,
          y: resolvedY + 14,
          width: boxW - 36,
          height: 46,
          coordinateSpace: 'px',
          opacity: 1,
          zIndex: 16,
          startTime: elStart,
          duration: elDur,
          fontFamily: fonts.monoFont,
          fontSize: Math.max(24, Math.round(36 * responsiveFontScale)),
          fontWeight: 800,
          color: calloutAccent,
          textColor: calloutAccent,
          textAlign: 'left',
          animation: makeEntrance('pop_in', 0.35),
        });

        // Dedicated non-overlapping sanitized label in lower band of card (never leak raw callout.purpose!)
        const sanitizedPurpose = sanitizeDisplayCopy(callout.purpose || '', {
          direction,
          language: plan.language,
          sourceKind: 'callout',
          maxLength: 42,
        });
        const descText =
          sanitizedPurpose && sanitizedPurpose.length <= 42 ? sanitizedPurpose : safeLabel;
        const descIsRtl = containsArabic(descText) || direction === 'rtl';
        elements.push({
          id: `${idPrefix}callout_caption_${scene.sceneNumber}_${cIdx + 1}`,
          type: 'text',
          name: `Caption: ${safeLabel}`,
          parentId: cardId,
          text: descText,
          content: descText,
          x: placed.x + 18,
          y: resolvedY + 66,
          width: boxW - 36,
          height: 42,
          coordinateSpace: 'px',
          opacity: 0.92,
          zIndex: 16,
          startTime: elStart,
          duration: elDur,
          fontFamily: descIsRtl ? fonts.bodyFont : fonts.monoFont,
          fontSize: Math.max(15, Math.round(18 * responsiveFontScale)),
          fontWeight: 500,
          color: palette.textMuted,
          textColor: palette.textMuted,
          textAlign: descIsRtl ? 'right' : 'left',
          direction: descIsRtl ? 'rtl' : 'ltr',
          letterSpacing: descIsRtl ? 0 : 0.2,
          lineHeight: 1.25,
          animation: makeEntrance('fade_in', 0.35),
        });
      } else {
        const badgeIsRtl = containsArabic(safeLabel) || direction === 'rtl';
        elements.push({
          id: `${idPrefix}callout_badge_${scene.sceneNumber}_${cIdx + 1}`,
          type: 'badge',
          name: `Callout: ${safeLabel}`,
          text: safeLabel,
          content: safeLabel,
          x: placed.x,
          y: resolvedY,
          width: boxW,
          height: boxH,
          coordinateSpace: 'px',
          opacity: 0.96,
          zIndex: 15,
          startTime: elStart,
          duration: elDur,
          fontFamily: fonts.bodyFont,
          fontSize: Math.max(18, Math.round(23 * responsiveFontScale)),
          fontWeight: 600,
          color: palette.textPrimary,
          textColor: palette.textPrimary,
          textAlign: 'center',
          direction: badgeIsRtl ? 'rtl' : 'ltr',
          letterSpacing: badgeIsRtl ? 0 : 0,
          backgroundColor: hexToRgba(palette.surface, 0.74),
          borderColor: hexToRgba(calloutAccent, 0.42),
          borderWidth: 1,
          borderRadius: 12,
          boxShadow: `0 10px 28px ${hexToRgba('#000000', 0.35)}`,
          animation: makeEntrance(beat.entrancePreset, beat.entDuration),
        });
      }

      occupiedTextBoxes.push({ x: placed.x, y: resolvedY, w: boxW, h: boxH });
    });

    const titleText = scene.textAndTypography.headline?.text || scene.narrativeRole;
    const subtitleText = scene.textAndTypography.subtext?.text || scene.objective;

    const scaledSceneForMotion: CreativeScenePlan =
      Math.abs(timeScale - 1) > 0.04
        ? {
          ...scene,
          animationInstructions: {
            ...scene.animationInstructions,
            timingBeats: (scene.animationInstructions?.timingBeats || []).map((b) => ({
              ...b,
              offsetSec: Number((b.offsetSec * timeScale).toFixed(3)),
            })),
          },
        }
        : scene;

    const directedMotion = AIMotionDirectorEngine.directScene({
      scene: scaledSceneForMotion,
      palette,
      elements,
      canvasW,
      canvasH,
      timeOffset,
      effectiveDurationSec,
      idPrefix,
      isErrorScene,
      isStandaloneScene: options.masterTimeOffsetSec === undefined,
      isFinalScene,
      prevScene: options.prevScene,
      nextScene: options.nextScene,
      resolvedVoDurationSec: resolvedVo?.durationSec,
    });
    const directedElements = directedMotion.elements;

    const baseline: MotionGraphicsBaseline = {
      backgroundColor: palette.background,
      backgroundGradient: bgGradient,
      backgroundType: 'gradient',
      duration: effectiveDurationSec,
      elements: structuredClone(directedElements),
    };

    const transitionPattern = directedMotion.transitionFx.pattern;
    const transitionDur = directedMotion.transitionFx.durationSec;
    const hasContainFullBleedScreen = directedElements.some(
      (el) => el.type === 'image' && el.mediaFit === 'contain' && (el.width || 0) >= canvasW * 0.95
    );
    const hasBrowserFrameShowcase = directedElements.some((el) =>
      el.id.includes('exec_browser_window_')
    );
    const allowSceneCameraRig =
      scene.cameraMove?.type !== 'hold' &&
      !hasContainFullBleedScreen &&
      !hasBrowserFrameShowcase;

    const doc: MotionGraphicsDocument = {
      version: '1.0',
      id: `cb_scene_${plan.planId}_${scene.sceneId}`,
      name: `S${scene.sceneNumber}: ${titleText}`,
      description: subtitleText,
      aspectRatio: plan.aspectRatio,
      width: canvasW,
      height: canvasH,
      fps,
      duration: effectiveDurationSec,
      backgroundColor: palette.background,
      backgroundGradient: bgGradient,
      backgroundType: 'gradient',
      styleTokens,
      artDirection: {
        themeName: `${plan.creativeDirection.artisticDirection.slice(0, 40)}`,
        palette: {
          primary: palette.primary,
          secondary: palette.secondary,
          accent: palette.accent,
          background: palette.background,
          backgroundGradient: bgGradient,
          surface: palette.surface,
          surfaceBorder: hexToRgba(palette.primary, 0.32),
          text: palette.textPrimary,
          textMuted: palette.textMuted,
          highlight: palette.accent,
        },
        backgroundTreatment: {
          type: 'layered',
          description: scene.visualConcept,
        },
        typographyDirection: direction === 'rtl' ? 'editorial' : 'technical',
        compositionLanguage: /split|two-col/i.test(scene.layoutDecisions.compositionApproach)
          ? 'split-screen'
          : /center/i.test(scene.layoutDecisions.compositionApproach)
            ? 'centered'
            : 'asymmetric',
        shapeLanguage: 'diagrammatic',
        lightingAtmosphere: 'high-contrast',
      },
      transitionOut: {
        pattern: transitionPattern,
        duration: transitionDur,
      },
      elements: directedElements,
      metadata: {
        direction,
        planId: plan.planId,
        sceneId: scene.sceneId,
        sceneNumber: scene.sceneNumber,
        narrativeRole: scene.narrativeRole,
        model: plan.modelAttribution?.returnedModel || 'deepseek-v4-pro',
        ...(allowSceneCameraRig ? { cameraRig: directedMotion.cameraRig } : {}),
        motionReport: directedMotion.report,
        scenePalette: executableArt.scenePalette,
        visualExecutionMode: executableArt.visualExecutionMode,
        layoutArchetype: executableArt.layoutArchetype,
        executableTypography: executableArt.typography,
        ...(isBrandRevealScene ? { resolvedBrandName: executableArt.resolvedBrandName } : {}),
      },
      baseline,
    };

    const voBrowserUrl = resolvedVo ? toBrowserMediaUrl(resolvedVo) : undefined;
    if (resolvedVo && voBrowserUrl) {
      const totalScenesCount = plan.scenes?.length || 1;
      const voLeadSec = scene.sceneNumber === 1 ? 0.03 : 0.02;
      const voTailPadSec = scene.sceneNumber === totalScenesCount ? 0.03 : 0.015;
      const availableSlotSec = Math.max(0.6, effectiveDurationSec - voLeadSec - voTailPadSec);
      const rawVoDur = resolvedVo.durationSec || availableSlotSec;
      // Voice-led master clock invariant: narration NEVER speeds up or gets chipmunk time-stretched.
      const voPlaybackRate = 1.0;
      const fittedVoDur = Math.max(0.5, Math.min(availableSlotSec, rawVoDur));
      timelineItems.push({
        id: `${idPrefix}vo_${scene.sceneId}`,
        name: `Voiceover S${scene.sceneNumber}`,
        type: 'voice',
        content: scene.audioInstructions.narration.spokenScript,
        start: Number((timeOffset + voLeadSec).toFixed(3)),
        duration: Number(fittedVoDur.toFixed(3)),
        playbackRate: voPlaybackRate,
        layerIndex: 0,
        url: voBrowserUrl,
        audioUrl: voBrowserUrl,
        volume: 1.0,
        fadeIn: 0.02,
        fadeOut: 0.04,
        sourceType: 'ai_voice',
        visible: true,
      });
    }

    const compiledSfxEntries = (scene.audioInstructions.soundEffects || []).map((sfx, sfxIdx) => {
      const cueKey = `${scene.sceneId}_sfx_${sfxIdx}`;
      const matchedSfx = options.resolvedSfx?.[cueKey];
      const isTransitionSfx = /transition|whoosh|swell|riser|bridge/i.test(
        `${sfx.sfxDescription} ${sfx.sonicPurpose || ''}`
      );
      const rawOffset = Number(sfx.cueTimeOffsetSec) || 0;
      const scaledOffset =
        !isFinalScene && isTransitionSfx && rawOffset >= effectiveDurationSec * 0.65
          ? Math.max(0, effectiveDurationSec - transitionDur * 0.5)
          : rawOffset * timeScale;
      const offsetWithinScene = Math.max(
        0,
        Math.min(effectiveDurationSec - 0.15, scaledOffset)
      );
      const absSec = Number((timeOffset + offsetWithinScene).toFixed(3));
      const sfxBrowserUrl = matchedSfx ? toBrowserMediaUrl(matchedSfx) : undefined;

      if (matchedSfx && sfxBrowserUrl) {
        const remainingInScene = Math.max(0.35, effectiveDurationSec - offsetWithinScene);
        const allowTailBleed = /transition|whoosh|swell|riser|bridge|reveal|impact/i.test(
          `${sfx.sfxDescription} ${sfx.sonicPurpose || ''} ${scene.audioInstructions?.audioTransitionNote || ''}`
        );
        const maxSfxWindow = remainingInScene + (allowTailBleed ? 0.5 : 0.15);
        const sfxDur = Math.max(
          0.35,
          Math.min(maxSfxWindow, matchedSfx.durationSec || remainingInScene)
        );
        const vol = sfx.intensity === 'prominent' ? 0.44 : sfx.intensity === 'medium' ? 0.36 : 0.30;
        timelineItems.push({
          id: `${idPrefix}sfx_${scene.sceneNumber}_${sfxIdx + 1}`,
          name: matchedSfx.title || sfx.sfxDescription,
          type: 'sfx',
          content: sfx.sfxDescription,
          start: absSec,
          duration: Number(sfxDur.toFixed(3)),
          layerIndex: 1,
          url: sfxBrowserUrl,
          audioUrl: sfxBrowserUrl,
          volume: vol,
          fadeIn: 0.02,
          fadeOut: Number(Math.min(0.24, sfxDur * 0.28).toFixed(3)),
          visible: true,
        });
      }

      return {
        ...sfx,
        absoluteTimeSec: absSec,
        resolvedAudioUrl: matchedSfx?.url,
        provider: matchedSfx?.provider || (matchedSfx ? 'sfxmint' : undefined),
        providerAssetId: matchedSfx?.providerAssetId,
        license: matchedSfx?.license,
        title: matchedSfx?.title,
        matchedDurationSec: matchedSfx?.durationSec,
        rankingScore: matchedSfx?.rankingScore,
        matchReasons: matchedSfx?.matchReasons,
      };
    });

    const audioSpec: CompiledSceneAudioSpec = {
      sceneId: scene.sceneId,
      sceneNumber: scene.sceneNumber,
      startTimeSec: Number(timeOffset.toFixed(3)),
      endTimeSec: Number((timeOffset + rawDurationSec).toFixed(3)),
      durationSec: rawDurationSec,
      narration: {
        hasVoiceover: scene.audioInstructions.narration.hasVoiceover,
        spokenScript: scene.audioInstructions.narration.spokenScript,
        vocalDeliveryTone: scene.audioInstructions.narration.vocalDeliveryTone,
        pacingWpmTarget: scene.audioInstructions.narration.pacingWpmTarget,
        syncWithVisualCue: scene.audioInstructions.narration.syncWithVisualCue,
        status: resolvedVo
          ? 'resolved'
          : scene.audioInstructions.narration.hasVoiceover
            ? 'pending_synthesis'
            : 'silent',
        resolvedAudioUrl: resolvedVo?.url,
        measuredDurationSec: resolvedVo?.durationSec,
        voiceId: resolvedVo?.voiceId,
      },
      musicCue: scene.audioInstructions.musicCue,
      soundEffects: compiledSfxEntries,
      audioTransitionNote: scene.audioInstructions.audioTransitionNote,
    };

    return {
      sceneNumber: scene.sceneNumber,
      sceneId: scene.sceneId,
      title: titleText,
      narrativeRole: scene.narrativeRole,
      startTimeSec: Number(timeOffset.toFixed(3)),
      endTimeSec: Number((timeOffset + rawDurationSec).toFixed(3)),
      durationSec: rawDurationSec,
      compositionApproach: scene.layoutDecisions.compositionApproach,
      document: doc,
      timelineItems,
      assetBindings,
      audioSpec,
      transitionOut: {
        pattern: mapTransitionPattern(scene.transitionToNext),
        originalType: scene.transitionToNext.type,
        durationSec: scene.transitionToNext.durationSec,
        bridgeDescription: scene.transitionToNext.visualBridgeDescription,
        motivatedBy: scene.transitionToNext.motivatedBy,
      },
    };
  }

  /**
   * Compiles an entire DeepSeek V4 Pro CreativeProductionPlan into per-scene editable
   * documents AND a stitched full-duration master MotionGraphicsDocument + Asset Queue + Audio Manifest.
   */
  static compileProductionPlan(
    plan: CreativeProductionPlan,
    options: CompileSceneOptions = {}
  ): CompiledCreativeProject {
    const dims = ASPECT_RATIO_DIMENSIONS[plan.aspectRatio] || { width: 1920, height: 1080 };
    const fps = Math.max(24, Math.min(60, Math.round(options.fpsOverride ?? 30)));
    const palette = normalizePalette(plan.creativeDirection.colorStrategy.palette);
    const direction: 'rtl' | 'ltr' = plan.textDirection === 'rtl' ? 'rtl' : 'ltr';
    const fonts = inferFonts(
      direction,
      plan.scenes[0]?.textAndTypography?.typographyDirection?.fontPairingMood || ''
    );

    const errors: string[] = [];
    const warnings: string[] = [];

    if (plan.modelAttribution?.returnedModel !== 'deepseek-v4-pro') {
      warnings.push(
        `Plan modelAttribution is "${plan.modelAttribution?.returnedModel || 'unknown'}", expected "deepseek-v4-pro".`
      );
    }

    // Enforce requestedDurationSec budget unless plan is voice-led (where narration recording owns the master clock).
    const scenes = plan.scenes || [];
    const isVoiceLedPlan = Boolean(plan.voiceLed);
    const strictBudget = isVoiceLedPlan ? false : options.strictDurationBudget !== false;
    const adjustToVo = isVoiceLedPlan ? true : Boolean(options.adjustDurationToVoiceover);
    const maxDev = Math.max(0.2, options.maxDurationDeviationSec ?? 0.5);
    const targetTotalSec = Math.max(
      5,
      Number(
        isVoiceLedPlan
          ? plan.totalDurationSec || options.requestedDurationSec || plan.requestedDurationSec
          : options.requestedDurationSec ?? plan.requestedDurationSec ?? plan.totalDurationSec
      ) || 30
    );
    const maxAllowedTotalSec = targetTotalSec + maxDev;

    const naturalSceneDurations = scenes.map((sc) => {
      const baseDur = Math.max(1.2, Number(sc.durationSec) || 5);
      const vo = options.resolvedVoiceovers?.[sc.sceneId];
      if (adjustToVo && vo?.durationSec) {
        return isVoiceLedPlan
          ? Math.max(baseDur, Number(vo.durationSec.toFixed(3)))
          : Math.max(baseDur, Number((vo.durationSec + 0.08).toFixed(3)));
      }
      return baseDur;
    });
    const naturalSum = naturalSceneDurations.reduce((a, b) => a + b, 0);

    let reconciledDurations = [...naturalSceneDurations];
    if (strictBudget && scenes.length > 0 && (naturalSum > maxAllowedTotalSec || Math.abs(naturalSum - targetTotalSec) > 0.15)) {
      if (naturalSum > targetTotalSec) {
        // First trim slack from scenes that have surplus headroom while preserving VO <= 1.2x cadence
        const minNeededPerScene = scenes.map((sc) => {
          const vo = options.resolvedVoiceovers?.[sc.sceneId];
          return vo?.durationSec ? Math.max(1.6, Number((vo.durationSec / 1.2 + 0.06).toFixed(3))) : 1.8;
        });
        const slackPerScene = naturalSceneDurations.map((d, i) =>
          Math.max(0, d - minNeededPerScene[i])
        );
        const totalSlack = slackPerScene.reduce((a, b) => a + b, 0);
        const excess = Math.max(0, naturalSum - targetTotalSec);

        if (totalSlack >= excess && totalSlack > 0.05) {
          const takeRatio = excess / totalSlack;
          reconciledDurations = naturalSceneDurations.map((d, i) =>
            Math.max(1.4, Number((d - slackPerScene[i] * takeRatio).toFixed(3)))
          );
        } else {
          const scale = targetTotalSec / naturalSum;
          reconciledDurations = naturalSceneDurations.map((d) =>
            Math.max(1.4, Number((d * scale).toFixed(3)))
          );
        }
      } else {
        // Redistribute undershot slack proportionally across core scenes without dumping onto the closing/CTA card
        const sceneRoles = scenes.map((sc) =>
          sc.artDirection?.compositionRole === 'brand_reveal' || sc.visualExecutionMode === 'brand_lockup_reveal'
            ? 'cta'
            : sc.narrativeRole || 'other'
        );
        reconciledDurations = redistributeDurationSlack(
          naturalSceneDurations,
          sceneRoles,
          targetTotalSec,
          {
            aspectRatio: plan.aspectRatio,
            platform: plan.platform,
            language: plan.language,
            hasVoiceover: Boolean(
              options.resolvedVoiceovers && Object.keys(options.resolvedVoiceovers).length > 0
            ),
          }
        );
      }

      const scaledSum = reconciledDurations.reduce((a, b) => a + b, 0);
      const residual = Number((targetTotalSec - scaledSum).toFixed(3));
      if (Math.abs(residual) > 0.001 && reconciledDurations.length > 0) {
        const sceneRoles = scenes.map((sc) =>
          sc.artDirection?.compositionRole === 'brand_reveal' || sc.visualExecutionMode === 'brand_lockup_reveal'
            ? 'cta'
            : sc.narrativeRole || 'other'
        );
        reconciledDurations = redistributeDurationSlack(
          reconciledDurations,
          sceneRoles,
          targetTotalSec,
          {
            aspectRatio: plan.aspectRatio,
            platform: plan.platform,
            language: plan.language,
            hasVoiceover: Boolean(
              options.resolvedVoiceovers && Object.keys(options.resolvedVoiceovers).length > 0
            ),
          }
        );
      }
      warnings.push(
        `Duration budget enforced: reconciled ${naturalSum.toFixed(2)}s timeline span to ${reconciledDurations.reduce((a, b) => a + b, 0).toFixed(2)}s (requested target ${targetTotalSec}s).`
      );
    }

    const executablePlanMap = resolveExecutablePlanArtDirection(plan, options);

    const compiledScenes: CompiledSceneResult[] = scenes.map((sc, idx) =>
      SceneCompiler.compileScene(plan, sc, {
        ...options,
        executableArtOverride: executablePlanMap.get(sc.sceneId),
        sceneDurationOverrideSec: reconciledDurations[idx],
        trimEndEpsilonSec: 0,
        masterTimeOffsetSec: undefined,
        prevScene: idx > 0 ? scenes[idx - 1] : undefined,
        nextScene: idx < scenes.length - 1 ? scenes[idx + 1] : undefined,
        isFinalScene: idx === scenes.length - 1,
      })
    );

    // Single-pass master timeline & document stitch (eliminates double compilation and guarantees
    // exact equivalence with stitchMasterDocumentFromCompiledScenes for lossless DB compaction)
    const masterTimelineItems: TimelineItem[] = [];
    let stitchCursorSec = 0;

    const reportedLimitations = new Set<string>();
    scenes.forEach((sc, idx) => {
      const standalone = compiledScenes[idx];
      const sceneOffset =
        options.adjustDurationToVoiceover || strictBudget ? stitchCursorSec : sc.startTimeSec;
      const scPrefix = `sc${sc.sceneNumber}_`;
      for (const item of standalone.timelineItems || []) {
        masterTimelineItems.push({
          ...item,
          id: item.id.startsWith(scPrefix) ? item.id : `${scPrefix}${item.id}`,
          start: Number(((item.start || 0) + sceneOffset).toFixed(3)),
        });
      }
      const limitations = standalone.document.metadata?.motionReport?.unsupportedMotionInstructions || [];
      for (const lim of limitations) {
        const key = `${sc.sceneNumber}:${lim.source}:${lim.reason}`;
        if (!reportedLimitations.has(key)) {
          reportedLimitations.add(key);
          warnings.push(`[MOTION_LIMITATION S${sc.sceneNumber}] ${lim.source}: ${lim.reason}`);
        }
      }
      stitchCursorSec += standalone.durationSec;
    });

    const totalDurationSec = Number(
      (strictBudget && stitchCursorSec > 0
        ? stitchCursorSec
        : Math.max(
          plan.totalDurationSec || 10,
          stitchCursorSec,
          ...scenes.map((s) => s.endTimeSec || 0)
        )
      ).toFixed(3)
    );

    // Emit background music track spanning the full master composition (auto-ducked under voiceovers)
    if (options.resolvedMusic?.url) {
      const musicBrowserUrl = toBrowserMediaUrl(options.resolvedMusic);
      if (musicBrowserUrl) {
        masterTimelineItems.push({
          id: `music_bed_${plan.planId}`,
          name: options.resolvedMusic.title || 'Background Music',
          type: 'music',
          content: plan.audioDirection?.musicDirection?.genreAndStyle || 'Background Score',
          start: 0,
          duration: totalDurationSec,
          layerIndex: 2,
          url: musicBrowserUrl,
          audioUrl: musicBrowserUrl,
          volume: Math.max(0.55, Math.min(0.75, options.resolvedMusic.volume ?? 0.68)),
          fadeIn: 0.5,
          fadeOut: 1.0,
          visible: true,
        });
      }
    }

    const masterDocument: MotionGraphicsDocument = stitchMasterDocumentFromCompactor(
      {
        sourcePlanId: plan.planId,
        title: plan.title,
        aspectRatio: plan.aspectRatio,
        width: dims.width,
        height: dims.height,
        fps,
        totalDurationSec,
        textDirection: direction,
        modelAttribution: plan.modelAttribution,
        scenes: compiledScenes,
      },
      plan
    );

    if (compiledScenes.length === 0) {
      errors.push('CreativeProductionPlan contains 0 scenes.');
    }

    const resultProject: CompiledCreativeProject = {
      schemaVersion: '1.0.0',
      compiledAt: new Date().toISOString(),
      sourcePlanId: plan.planId,
      modelAttribution: plan.modelAttribution,
      title: plan.title,
      aspectRatio: plan.aspectRatio,
      width: dims.width,
      height: dims.height,
      fps,
      requestedDurationSec: targetTotalSec,
      totalDurationSec,
      textDirection: direction,
      scenes: compiledScenes,
      masterDocument,
      masterTimelineItems,
      assetQueue: extractAssetRequirements(plan),
      audioTimelineManifest: {
        voiceoverPhilosophy:
          plan.audioDirection?.overallAudioPhilosophy ||
          plan.audioDirection?.voiceoverStrategy?.narratorPersona ||
          '',
        musicPromptForSourcing: plan.audioDirection?.musicDirection?.musicPromptForSourcing || '',
        tempoBpmRange: plan.audioDirection?.musicDirection?.tempoBpmRange || '',
        duckingStrategy: plan.audioDirection?.musicDirection?.duckingStrategy || '',
        sceneAudioSpecs: compiledScenes.map((s) => s.audioSpec),
      },
      validation: {
        valid: errors.length === 0,
        errors,
        warnings,
      },
    };

    const compAudit = validateCompiledComposition(resultProject, plan);
    for (const err of compAudit.errors) errors.push(`[${err.code}] ${err.message}`);
    for (const warn of compAudit.warnings) warnings.push(`[${warn.code}] ${warn.message}`);
    const finalProject: CompiledCreativeProject = {
      ...resultProject,
      validation: {
        valid: errors.length === 0,
        errors,
        warnings,
      },
    };
    return {
      ...finalProject,
      creativePlanContract: normalizeCreativeBrainPlan(plan, finalProject),
    };
  }

  /**
   * Immediately compiles a single scene arriving from progressive Stage 2 (`scene_plan_ready`)
   * into a coherent animated procedural `CompiledSceneResult` with deterministic slot IDs,
   * `cameraRig`, `parentId`/`motionGroup` hierarchy, and AI draft provenance metadata.
   */
  static compileProvisionalScene(
    planStub: ProvisionalPlanStub,
    scene: CreativeScenePlan,
    options: CompileProvisionalSceneOptions = {}
  ): CompiledSceneResult {
    const existingScenes = Array.isArray(planStub.scenes) ? [...planStub.scenes] : [];
    const hasScene = existingScenes.some((s) => s.sceneId === scene.sceneId);
    const mergedScenes = hasScene
      ? existingScenes.map((s) => (s.sceneId === scene.sceneId ? scene : s))
      : [...existingScenes, scene].sort((a, b) => a.sceneNumber - b.sceneNumber);

    const inferredDir: 'rtl' | 'ltr' =
      planStub.textDirection === 'rtl' ||
      containsArabic(
        `${planStub.title || ''} ${scene.title || ''} ${scene.textAndTypography?.headline?.text || ''}`
      )
        ? 'rtl'
        : 'ltr';

    const defaultPalette = normalizePalette(
      planStub.creativeDirection?.colorStrategy?.palette || {
        primary: '#00B4D8',
        secondary: '#023E8A',
        accent: '#10B981',
        background: '#060A13',
        surface: '#0F172A',
        textPrimary: '#F8FAFC',
        textMuted: '#94A3B8',
      }
    );

    const dims = ASPECT_RATIO_DIMENSIONS[planStub.aspectRatio] || { width: 1920, height: 1080 };
    const defaultAttribution = planStub.modelAttribution || {
      provider: 'deepinfra',
      model: 'deepseek-flash',
      requestedModel: 'deepseek-flash',
      returnedModel: 'deepseek-flash',
      latencyMs: 0,
      attempts: 1,
    };

    const normalizedPlan: CreativeProductionPlan = {
      schemaVersion: planStub.schemaVersion || '1.0.0',
      planId: planStub.planId || `plan_live_${Date.now()}`,
      createdAt: planStub.createdAt || new Date().toISOString(),
      modelAttribution: defaultAttribution,
      title: planStub.title || scene.title || 'Untitled Production',
      logline: planStub.logline || scene.objective || '',
      briefSummary: planStub.briefSummary || planStub.logline || scene.objective || '',
      platform: planStub.platform || 'youtube',
      aspectRatio: planStub.aspectRatio || '16:9',
      resolution: planStub.resolution || {
        width: dims.width,
        height: dims.height,
        fps: Math.max(24, Math.min(60, Math.round(options.fpsOverride ?? 30))),
      },
      language: planStub.language || (inferredDir === 'rtl' ? 'ar' : 'en'),
      textDirection: planStub.textDirection || inferredDir,
      totalDurationSec:
        planStub.totalDurationSec ||
        Math.max(scene.endTimeSec || 0, mergedScenes.reduce((s, x) => s + (x.durationSec || 5), 0)) ||
        scene.durationSec ||
        5,
      requestedDurationSec: planStub.requestedDurationSec,
      targetAudience: planStub.targetAudience,
      creativeIntent: planStub.creativeIntent,
      visualDiversityStrategy: planStub.visualDiversityStrategy,
      brandIdentity: planStub.brandIdentity,
      creativeDirection: planStub.creativeDirection || {
        artisticDirection: 'modern editorial motion',
        visualStorytellingApproach: scene.visualConcept || '',
        cinematicLanguage: '',
        colorStrategy: {
          concept: 'cinematic',
          palette: defaultPalette,
          contrastMode: 'dark',
          progressionAcrossScenes: 'gradual editorial progression',
        },
        editingRhythm: {
          pacingProfile: 'balanced',
          averageCutCadenceSec: scene.durationSec || 5,
          energyCurve: [],
          rhythmNotes: '',
        },
        overallCreativeConcept: planStub.logline || scene.visualConcept || '',
        creativeThesisRationale: '',
      },
      storyboard: planStub.storyboard || {
        sceneCount: Math.max(mergedScenes.length, options.expectedSceneCount || 1),
        sceneCountRationale: '',
        narrativeArc: '',
        pacingBreakdown: '',
        progressionBeats: [],
      },
      audioDirection: planStub.audioDirection || {
        overallAudioPhilosophy: '',
        voiceoverStrategy: {
          required: Boolean(scene.audioInstructions?.narration?.hasVoiceover),
          narratorPersona: '',
          deliveryArc: '',
          languageAndDialect: planStub.language || (inferredDir === 'rtl' ? 'ar' : 'en'),
          pacingGuidelines: '',
        },
        musicDirection: {
          genreAndStyle: '',
          emotionalArc: '',
          tempoBpmRange: '',
          instrumentationPalette: [],
          duckingStrategy: 'duck under voiceover',
          musicPromptForSourcing: '',
        },
        soundDesignDirection: {
          sonicSignature: '',
          transitionAudioGrammar: '',
          spatialLayeringNotes: '',
        },
        synchronizationPlan: {
          masterTimingDiscipline: '',
          keySyncPoints: [],
        },
      },
      downstreamIntegrationPath: planStub.downstreamIntegrationPath || {
        assetRequirementsCount: (scene.requiredAssets || []).length,
        recommendedSceneCompilerMode: 'freeform_ai_scene_compiler',
        timelineLayerMapping: {
          visualTrack: 'AI Draft Visual',
          graphicsAndTypographyTrack: 'AI Draft Motion',
          voiceoverTrack: 'AI Draft Audio',
          musicBedTrack: 'AI Draft Audio',
          sfxTrack: 'AI Draft Audio',
        },
        notes: 'Progressive live compilation',
      },
      scenes: mergedScenes,
    };

    const sceneIndex =
      typeof options.sceneIndex === 'number'
        ? options.sceneIndex
        : Math.max(0, scene.sceneNumber - 1);
    const expectedCount =
      typeof options.expectedSceneCount === 'number' && options.expectedSceneCount > 0
        ? options.expectedSceneCount
        : Math.max(mergedScenes.length, scene.sceneNumber);
    const isFinalScene =
      options.isFinalScene ?? (expectedCount > 0 ? sceneIndex >= expectedCount - 1 : false);

    const compiled = SceneCompiler.compileScene(normalizedPlan, scene, {
      ...options,
      isFinalScene,
      masterTimeOffsetSec: undefined,
    });

    const aiRev = options.aiSourceRevision ?? 1;
    const genSessionId = options.generationSessionId;
    const visualBindings = (compiled.assetBindings || []).filter(
      (b) => b.assetKind !== 'voiceover' && b.assetKind !== 'music_stem' && b.assetKind !== 'sfx'
    );
    const resolvedVisualCount = visualBindings.filter((b) => Boolean(b.resolvedUrl)).length;
    const essentialVisualBindings = visualBindings.filter((b) => b.priority === 'essential');
    const allEssentialResolved =
      essentialVisualBindings.length > 0 &&
      essentialVisualBindings.every((b) => Boolean(b.resolvedUrl));
    const assetStatus: 'pending' | 'partial' | 'ready' = allEssentialResolved
      ? 'ready'
      : resolvedVisualCount > 0
        ? 'partial'
        : visualBindings.length === 0
          ? 'ready'
          : 'pending';

    const stampedElements: MotionElement[] = compiled.document.elements.map((el) => ({
      ...el,
      ownership: (el.ownership as EditOwnership | undefined) || 'ai_draft',
      aiSourceRevision: aiRev,
      ...(genSessionId ? { generationSessionId: genSessionId } : {}),
    }));

    const stampedTimelineItems: TimelineItem[] = (compiled.timelineItems || []).map((it) => ({
      ...it,
      metadata: {
        ...(it.metadata || {}),
        ownership: (it.metadata?.ownership as EditOwnership | undefined) || 'ai_draft',
        aiSourceRevision: aiRev,
        ...(genSessionId ? { generationSessionId: genSessionId } : {}),
      },
    }));

    return {
      ...compiled,
      document: {
        ...compiled.document,
        elements: stampedElements,
        metadata: {
          ...(compiled.document.metadata || {}),
          provisional: options.provisional ?? assetStatus !== 'ready',
          assetStatus,
          aiSourceRevision: aiRev,
          ...(genSessionId ? { generationSessionId: genSessionId } : {}),
        },
      },
      timelineItems: stampedTimelineItems,
    };
  }

  /**
   * Pure surgical slot swapper: patches a verified visual or audio asset into an already-compiled
   * scene without discarding keyframes, transforms, `parentId`/`motionGroup`, `cameraRig`, or
   * user-edited fields/locks/tombstones.
   */
  static patchSceneResolvedAsset(
    compiledScene: CompiledSceneResult,
    patch: SceneAssetSlotPatch,
    userEditPolicy?: SceneAssetUserEditPolicy
  ): CompiledSceneResult {
    if (!compiledScene || !patch?.url?.trim()) {
      return compiledScene;
    }

    const nextScene: CompiledSceneResult = structuredClone(compiledScene);
    const nextDoc = nextScene.document;
    const docMeta = (nextDoc.metadata || {}) as Record<string, unknown>;
    const prevRev = typeof docMeta.aiSourceRevision === 'number' ? docMeta.aiSourceRevision : 1;
    const nextRev = patch.aiSourceRevision ?? prevRev + 1;
    const genSessionId =
      patch.generationSessionId || (docMeta.generationSessionId as string | undefined);
    const nowIso = new Date().toISOString();

    const tombstones = new Set<string>([
      ...(Array.isArray(docMeta.userDeletedElementIds)
        ? (docMeta.userDeletedElementIds as string[])
        : []),
      ...(userEditPolicy?.userDeletedElementIds || []),
    ]);

    const getModifiedFields = (target: MotionElement | TimelineItem): string[] => {
      const tAny = target as unknown as Record<string, unknown>;
      const meta = (tAny.metadata as Record<string, unknown> | undefined) || {};
      const direct = Array.isArray(tAny.userModifiedFields)
        ? (tAny.userModifiedFields as string[])
        : [];
      const fromMeta = Array.isArray(meta.userModifiedFields)
        ? (meta.userModifiedFields as string[])
        : [];
      return [...direct, ...fromMeta];
    };

    const isTargetProtected = (target: MotionElement | TimelineItem, fields: string[]): boolean => {
      const tAny = target as unknown as Record<string, unknown>;
      const meta = (tAny.metadata as Record<string, unknown> | undefined) || {};
      if (tAny.isLocked === true || meta.isLocked === true) return true;
      if (tAny.ownership === 'user' || meta.ownership === 'user') return true;
      if (
        'coordinateSpace' in tAny &&
        userEditPolicy?.isElementProtected?.(target as MotionElement)
      ) {
        return true;
      }
      const modified = new Set(getModifiedFields(target));
      for (const f of fields) {
        if (modified.has(f)) return true;
        if (userEditPolicy?.canPatchField && userEditPolicy.canPatchField(target, f) === false) {
          return true;
        }
      }
      return false;
    };

    const queueSuggestionOnElement = (el: MotionElement, field: string, value: unknown) => {
      const pending: Record<string, PendingAiFieldSuggestion> = {
        ...(el.pendingAiSuggestions || {}),
        [field]: {
          value,
          aiSourceRevision: nextRev,
          updatedAt: nowIso,
          reason: patch.reason || 'Verified asset resolved in background',
        },
      };
      el.pendingAiSuggestions = pending;
    };

    const queueSuggestionOnItem = (item: TimelineItem, field: string, value: unknown) => {
      const pending: Record<string, PendingAiFieldSuggestion> = {
        ...(item.metadata?.pendingAiSuggestions || {}),
        [field]: {
          value,
          aiSourceRevision: nextRev,
          updatedAt: nowIso,
          reason: patch.reason || 'Verified audio resolved in background',
        },
      };
      item.metadata = {
        ...(item.metadata || {}),
        pendingAiSuggestions: pending,
      };
    };

    const browserUrl = toBrowserMediaUrl({ proxyUrl: patch.proxyUrl, url: patch.url });
    if (!browserUrl) return compiledScene;

    // A. Audio slot patches (never touch visual elements, keyframes, or cameraRig)
    if (patch.kind === 'voiceover') {
      const voId = `vo_${nextScene.sceneId}`;
      if (!tombstones.has(voId)) {
        const existingIdx = nextScene.timelineItems.findIndex(
          (it) => it.id === voId || it.type === 'voice'
        );
        const leadSec = nextScene.sceneNumber === 1 ? 0.03 : 0.02;
        const availableSlot = Math.max(0.6, nextScene.durationSec - leadSec - 0.02);
        const rawVoDur = patch.durationSec || availableSlot;
        const voRate = 1.0;
        const fittedDur = Number(Math.max(0.5, Math.min(availableSlot, rawVoDur)).toFixed(3));

        if (existingIdx >= 0) {
          const existing = nextScene.timelineItems[existingIdx];
          if (isTargetProtected(existing, ['url', 'audioUrl', 'src'])) {
            queueSuggestionOnItem(existing, 'audioUrl', browserUrl);
          } else {
            existing.url = browserUrl;
            existing.audioUrl = browserUrl;
            if (!isTargetProtected(existing, ['duration'])) {
              existing.duration = fittedDur;
              existing.playbackRate = voRate;
            }
            existing.metadata = {
              ...(existing.metadata || {}),
              aiSourceRevision: nextRev,
              ...(genSessionId ? { generationSessionId: genSessionId } : {}),
            };
          }
        } else {
          nextScene.timelineItems.push({
            id: voId,
            name: `Voiceover S${nextScene.sceneNumber}`,
            type: 'voice',
            content: nextScene.audioSpec?.narration?.spokenScript || '',
            start: leadSec,
            duration: fittedDur,
            playbackRate: voRate,
            layerIndex: 0,
            url: browserUrl,
            audioUrl: browserUrl,
            volume: 1.0,
            fadeIn: 0.02,
            fadeOut: 0.04,
            sourceType: 'ai_voice',
            visible: true,
            metadata: {
              ownership: 'ai_draft',
              aiSourceRevision: nextRev,
              ...(genSessionId ? { generationSessionId: genSessionId } : {}),
            },
          });
        }
      }

      const updatedAudioSpec = nextScene.audioSpec?.narration
        ? {
            ...nextScene.audioSpec,
            narration: {
              ...nextScene.audioSpec.narration,
              resolvedAudioUrl: patch.url,
              measuredDurationSec:
                patch.durationSec ?? nextScene.audioSpec.narration.measuredDurationSec,
              status: 'resolved' as const,
            },
          }
        : nextScene.audioSpec;
      nextDoc.metadata = {
        ...docMeta,
        aiSourceRevision: nextRev,
        ...(genSessionId ? { generationSessionId: genSessionId } : {}),
      };
      return {
        ...nextScene,
        audioSpec: updatedAudioSpec,
      };
    }

    if (patch.kind === 'sfx') {
      const sfxIdx = typeof patch.sfxIndex === 'number' && patch.sfxIndex >= 0 ? patch.sfxIndex : 0;
      const sfxId = `sfx_${nextScene.sceneNumber}_${sfxIdx + 1}`;
      if (!tombstones.has(sfxId)) {
        const existingIdx = nextScene.timelineItems.findIndex((it) => it.id === sfxId);
        const offsetSec = Math.max(
          0,
          Math.min(
            nextScene.durationSec - 0.15,
            patch.cueTimeOffsetSec ??
              nextScene.audioSpec?.soundEffects?.[sfxIdx]?.cueTimeOffsetSec ??
              0
          )
        );
        const sfxDur = Number(
          Math.max(0.35, Math.min(nextScene.durationSec - offsetSec + 0.35, patch.durationSec || 1.2)).toFixed(3)
        );
        const vol =
          patch.intensity === 'prominent' ? 0.44 : patch.intensity === 'subtle' ? 0.3 : 0.36;

        if (existingIdx >= 0) {
          const existing = nextScene.timelineItems[existingIdx];
          if (isTargetProtected(existing, ['url', 'audioUrl', 'src'])) {
            queueSuggestionOnItem(existing, 'audioUrl', browserUrl);
          } else {
            existing.url = browserUrl;
            existing.audioUrl = browserUrl;
            if (!isTargetProtected(existing, ['duration'])) {
              existing.duration = sfxDur;
            }
            existing.metadata = {
              ...(existing.metadata || {}),
              aiSourceRevision: nextRev,
              ...(genSessionId ? { generationSessionId: genSessionId } : {}),
            };
          }
        } else {
          nextScene.timelineItems.push({
            id: sfxId,
            name: patch.title || patch.sfxDescription || `SFX S${nextScene.sceneNumber}.${sfxIdx + 1}`,
            type: 'sfx',
            content: patch.sfxDescription || patch.title || 'Sound Effect',
            start: Number(offsetSec.toFixed(3)),
            duration: sfxDur,
            layerIndex: 1,
            url: browserUrl,
            audioUrl: browserUrl,
            volume: vol,
            fadeIn: 0.02,
            fadeOut: Number(Math.min(0.24, sfxDur * 0.28).toFixed(3)),
            visible: true,
            metadata: {
              ownership: 'ai_draft',
              aiSourceRevision: nextRev,
              ...(genSessionId ? { generationSessionId: genSessionId } : {}),
            },
          });
        }
      }

      if (nextScene.audioSpec?.soundEffects?.[sfxIdx]) {
        nextScene.audioSpec.soundEffects[sfxIdx] = {
          ...nextScene.audioSpec.soundEffects[sfxIdx],
          resolvedAudioUrl: patch.url,
          provider: patch.provider || 'sfxmint',
          providerAssetId: patch.providerAssetId,
          license: patch.license,
          title: patch.title,
          matchedDurationSec: patch.durationSec,
          rankingScore: patch.rankingScore,
          matchReasons: patch.matchReasons,
        };
      }
      nextDoc.metadata = {
        ...docMeta,
        aiSourceRevision: nextRev,
        ...(genSessionId ? { generationSessionId: genSessionId } : {}),
      };
      return nextScene;
    }

    // B. Visual slot patches (backdrop / visual / product_media / brand_logo / motion_video)
    // Defense-in-depth: never route audio assets (.mp3/.wav/SFX/voiceover) into a visual [image]/[video] element.
    const normalizedProvider = String(patch.provider || '').toLowerCase();
    const isAudioAssetPayload =
      patch.mediaType === 'audio' ||
      normalizedProvider === 'synthesized_sfx' ||
      normalizedProvider === 'sfxmint' ||
      normalizedProvider === 'elevenlabs' ||
      /\.(mp3|wav|ogg|aac|m4a)(\?|$)/i.test(patch.url) ||
      Boolean(patch.requirementId && /(?:^sfx|sfx_\d|voiceover)/i.test(patch.requirementId));
    if (isAudioAssetPayload) {
      return compiledScene;
    }

    const isVideo =
      patch.mediaType === 'video' ||
      (patch.mediaType !== 'image' && /\.(mp4|webm|mov|m4v)(\?|$)/i.test(patch.url));
    const canvasW = nextDoc.width || 1920;
    const canvasH = nextDoc.height || 1080;
    const sceneDur = nextScene.durationSec || nextDoc.duration || 5;

    const matchingBinding = patch.requirementId
      ? nextScene.assetBindings.find((b) => b.assetRequirementId === patch.requirementId)
      : undefined;

    const findTargetVisualElement = (): MotionElement | undefined => {
      if (patch.targetElementId) {
        const direct = nextDoc.elements.find((e) => e.id === patch.targetElementId);
        if (direct) return direct;
      }
      if (patch.kind === 'backdrop') {
        return nextDoc.elements.find(
          (e) =>
            e.id === `broll_media_${nextScene.sceneId}` ||
            e.slotId === `backdrop_${nextScene.sceneId}`
        );
      }
      if (patch.kind === 'motion_video') {
        return nextDoc.elements.find(
          (e) =>
            e.id === `motion_vid_${nextScene.sceneId}` ||
            e.slotId === `motion_${nextScene.sceneId}`
        );
      }
      if (patch.kind === 'product_media') {
        return nextDoc.elements.find(
          (e) =>
            e.id === `exec_product_media_${nextScene.sceneId}` ||
            (patch.requirementId && e.slotId === patch.requirementId && (e.type === 'image' || e.type === 'video'))
        );
      }
      if (patch.kind === 'brand_logo') {
        return nextDoc.elements.find(
          (e) =>
            e.id === `brand_logo_${nextScene.sceneId}` ||
            (e.type === 'image' && /logo|brand_logo|شعار/i.test(`${e.name || ''} ${e.slotId || ''}`))
        );
      }
      if (patch.requirementId) {
        const bySlot = nextDoc.elements.find(
          (e) => e.slotId === patch.requirementId && (e.type === 'image' || e.type === 'video')
        );
        if (bySlot) return bySlot;
      }
      if (matchingBinding?.generatedElementId) {
        const byBinding = nextDoc.elements.find(
          (e) =>
            e.id === matchingBinding.generatedElementId &&
            (e.type === 'image' || e.type === 'video')
        );
        if (byBinding) return byBinding;
      }
      return undefined;
    };

    const existingEl = findTargetVisualElement();
    let resolvedElementId = existingEl?.id;

    if (existingEl) {
      if (tombstones.has(existingEl.id)) {
        return nextScene;
      }
      if (isTargetProtected(existingEl, ['src', 'mediaUrl', 'url', 'asset'])) {
        queueSuggestionOnElement(existingEl, 'src', browserUrl);
      } else {
        // Surgical in-place swap: preserves x, y, width, height, animation, keyframes, parentId, motionGroup, cameraRig
        existingEl.type = isVideo ? 'video' : 'image';
        (existingEl as unknown as Record<string, unknown>).src = browserUrl;
        (existingEl as unknown as Record<string, unknown>).mediaUrl = browserUrl;
        if (patch.fit && !isTargetProtected(existingEl, ['mediaFit'])) {
          (existingEl as unknown as Record<string, unknown>).mediaFit = patch.fit;
        }
        if (isVideo) {
          (existingEl as unknown as Record<string, unknown>).trimBefore = patch.trimBeforeSec ?? 0;
          (existingEl as unknown as Record<string, unknown>).muted = true;
          (existingEl as unknown as Record<string, unknown>).volume = 0;
          if (patch.durationSec && patch.durationSec < (existingEl.duration || sceneDur)) {
            (existingEl as unknown as Record<string, unknown>).playbackRate = Number(
              Math.max(0.5, patch.durationSec / (existingEl.duration || sceneDur)).toFixed(3)
            );
          }
        }
        (existingEl as unknown as Record<string, unknown>).aiSourceRevision = nextRev;
      }
    } else if (patch.kind === 'product_media') {
      const mediaElId = `exec_product_media_${nextScene.sceneId}`;
      if (!tombstones.has(mediaElId)) {
        const frameEl = nextDoc.elements.find(
          (e) =>
            e.id === `exec_browser_window_${nextScene.sceneId}` ||
            e.id === `exec_mobile_phone_${nextScene.sceneId}`
        );
        const isPhoneFrame = Boolean(frameEl?.id.includes('exec_mobile_phone_'));
        const padX = frameEl ? Math.round(frameEl.width * (isPhoneFrame ? 0.05 : 0.03)) : 0;
        const padTop = frameEl ? Math.round(frameEl.height * (isPhoneFrame ? 0.08 : 0.12)) : 0;
        const padBottom = frameEl ? Math.round(frameEl.height * (isPhoneFrame ? 0.06 : 0.04)) : 0;
        const x = frameEl ? frameEl.x + padX : Math.round(canvasW * 0.12);
        const y = frameEl ? frameEl.y + padTop : Math.round(canvasH * 0.22);
        const w = frameEl ? Math.max(120, frameEl.width - padX * 2) : Math.round(canvasW * 0.76);
        const h = frameEl
          ? Math.max(100, frameEl.height - padTop - padBottom)
          : Math.round(canvasH * 0.56);

        nextDoc.elements.push({
          id: mediaElId,
          type: isVideo ? 'video' : 'image',
          name: patch.title || 'Product Showcase Media',
          slotId: patch.requirementId || mediaElId,
          ...(frameEl ? { parentId: frameEl.id, motionGroup: frameEl.motionGroup } : {}),
          src: browserUrl,
          mediaUrl: browserUrl,
          mediaFit: patch.fit || 'cover',
          x,
          y,
          width: w,
          height: h,
          coordinateSpace: 'px',
          opacity: patch.opacity ?? 1,
          zIndex: frameEl ? (frameEl.zIndex || 8) + 1 : 7,
          startTime: frameEl?.startTime ?? 0,
          duration: frameEl?.duration ?? sceneDur,
          borderRadius: isPhoneFrame ? 18 : 8,
          ...({
            trimBefore: patch.trimBeforeSec ?? 0,
            muted: true,
            volume: 0,
            ownership: 'ai_draft',
            aiSourceRevision: nextRev,
            ...(genSessionId ? { generationSessionId: genSessionId } : {}),
          } as Record<string, unknown>),
        } as MotionElement);
        resolvedElementId = mediaElId;
      }
    } else if (patch.kind === 'brand_logo') {
      const logoElId = `brand_logo_${nextScene.sceneId}`;
      if (!tombstones.has(logoElId)) {
        const logoW = Math.round(canvasW * 0.24);
        const logoH = Math.round(canvasH * 0.18);
        nextDoc.elements.push({
          id: logoElId,
          type: 'image',
          name: `${patch.title || 'Brand Logo'} (Brand Logo)`,
          slotId: patch.requirementId || 'brand_logo',
          src: browserUrl,
          mediaUrl: browserUrl,
          mediaFit: 'contain',
          x: Math.round((canvasW - logoW) / 2),
          y: Math.round(canvasH * 0.16),
          width: logoW,
          height: logoH,
          coordinateSpace: 'px',
          opacity: patch.opacity ?? 1,
          zIndex: 16,
          startTime: 0,
          duration: sceneDur,
          borderRadius: 0,
          borderWidth: 0,
          animation: makeEntrance('pop_in', 0.45),
          ...({
            ownership: 'ai_draft',
            aiSourceRevision: nextRev,
            ...(genSessionId ? { generationSessionId: genSessionId } : {}),
          } as Record<string, unknown>),
        } as MotionElement);
        resolvedElementId = logoElId;
      }
    } else if (patch.kind === 'motion_video') {
      const motionId = `motion_vid_${nextScene.sceneId}`;
      if (!tombstones.has(motionId)) {
        nextDoc.elements.push({
          id: motionId,
          type: 'video',
          name: `${patch.title || 'Scene Motion Footage'} (${patch.provider || 'stock'})`,
          slotId: patch.requirementId || `motion_${nextScene.sceneId}`,
          src: browserUrl,
          mediaUrl: browserUrl,
          mediaFit: 'cover',
          x: 0,
          y: 0,
          width: canvasW,
          height: canvasH,
          coordinateSpace: 'px',
          opacity: patch.opacity ?? 0.36,
          zIndex: 2,
          startTime: 0,
          duration: sceneDur,
          ...({
            trimBefore: patch.trimBeforeSec ?? 0,
            muted: true,
            volume: 0,
            ownership: 'ai_draft',
            aiSourceRevision: nextRev,
            ...(genSessionId ? { generationSessionId: genSessionId } : {}),
          } as Record<string, unknown>),
        } as MotionElement);
        resolvedElementId = motionId;
      }
    } else {
      // backdrop or generic primary visual -> insert cleanly at zIndex 1 behind existing typography/mockups
      const brollId = `broll_media_${nextScene.sceneId}`;
      if (!tombstones.has(brollId)) {
        nextDoc.elements.push({
          id: brollId,
          type: isVideo ? 'video' : 'image',
          name: `${patch.title || 'Scene Backdrop Visual'} (${patch.provider || 'asset'})`,
          slotId: patch.requirementId || `backdrop_${nextScene.sceneId}`,
          src: browserUrl,
          mediaUrl: browserUrl,
          mediaFit: patch.fit || 'cover',
          x: 0,
          y: 0,
          width: canvasW,
          height: canvasH,
          coordinateSpace: 'px',
          opacity: patch.opacity ?? 0.94,
          zIndex: 1,
          startTime: 0,
          duration: sceneDur,
          ...({
            trimBefore: patch.trimBeforeSec ?? 0,
            muted: true,
            volume: 0,
            playbackRate:
              isVideo && patch.durationSec && patch.durationSec < sceneDur
                ? Number(Math.max(0.5, patch.durationSec / sceneDur).toFixed(3))
                : 1.0,
            ownership: 'ai_draft',
            aiSourceRevision: nextRev,
            ...(genSessionId ? { generationSessionId: genSessionId } : {}),
          } as Record<string, unknown>),
          animation: nextScene.sceneNumber === 1 ? undefined : makeEntrance('fade_in', 0.4),
        } as MotionElement);
        resolvedElementId = brollId;

        const scrimId = `scrim_${nextScene.sceneId}`;
        const hasScrim = nextDoc.elements.some(
          (e) => e.id === scrimId || e.id === `zone_scrim_${nextScene.sceneId}`
        );
        if (!hasScrim && !tombstones.has(scrimId)) {
          const sceneBgHex =
            ((docMeta.scenePalette as Record<string, string> | undefined)?.background) ||
            nextDoc.backgroundColor ||
            '#060A13';
          nextDoc.elements.push({
            id: scrimId,
            type: 'shape',
            shapeKind: 'rectangle',
            name: 'Negative-Space Contrast Veil',
            x: 0,
            y: 0,
            width: canvasW,
            height: canvasH,
            coordinateSpace: 'px',
            opacity: 0.72,
            zIndex: 2,
            startTime: 0,
            duration: sceneDur,
            fillColor: sceneBgHex,
            backgroundColor: sceneBgHex,
            ...({
              background: `linear-gradient(180deg, ${hexToRgba(sceneBgHex, 0.72)} 0%, ${hexToRgba(sceneBgHex, 0.34)} 50%, ${hexToRgba(sceneBgHex, 0.72)} 100%)`,
              ownership: 'ai_draft',
              aiSourceRevision: nextRev,
              ...(genSessionId ? { generationSessionId: genSessionId } : {}),
            } as Record<string, unknown>),
          } as MotionElement);
        }
      }
    }

    // Update or upsert assetBindings metadata
    if (patch.requirementId) {
      const idx = nextScene.assetBindings.findIndex(
        (b) => b.assetRequirementId === patch.requirementId
      );
      if (idx >= 0) {
        nextScene.assetBindings[idx] = {
          ...nextScene.assetBindings[idx],
          resolvedUrl: patch.url,
          proxyUrl: browserUrl,
          mediaType: isVideo ? 'video' : 'image',
          provider: patch.provider || nextScene.assetBindings[idx].provider,
          providerAssetId: patch.providerAssetId ?? nextScene.assetBindings[idx].providerAssetId,
          sourcePageUrl: patch.sourcePageUrl ?? nextScene.assetBindings[idx].sourcePageUrl,
          rankingScore: patch.rankingScore ?? nextScene.assetBindings[idx].rankingScore,
          matchReasons: patch.matchReasons ?? nextScene.assetBindings[idx].matchReasons,
          resolutionMode: 'user_or_ai_asset',
          generatedElementId: resolvedElementId || nextScene.assetBindings[idx].generatedElementId,
        };
      } else {
        nextScene.assetBindings.push({
          assetRequirementId: patch.requirementId,
          sceneId: nextScene.sceneId,
          assetKind: isVideo ? 'video_footage' : 'still_image',
          role: patch.kind === 'brand_logo' ? 'brand_logo' : patch.kind === 'backdrop' ? 'background' : 'hero_subject',
          description: patch.title || `Resolved ${patch.kind}`,
          resolvedUrl: patch.url,
          proxyUrl: browserUrl,
          mediaType: isVideo ? 'video' : 'image',
          provider: patch.provider,
          providerAssetId: patch.providerAssetId,
          sourcePageUrl: patch.sourcePageUrl,
          rankingScore: patch.rankingScore,
          matchReasons: patch.matchReasons,
          resolutionMode: 'user_or_ai_asset',
          generatedElementId: resolvedElementId || `slot_${nextScene.sceneId}_${patch.requirementId}`,
          searchKeywords: [],
          priority: 'recommended',
        });
      }
    }

    // Recompute progressive assetStatus metadata
    const visualBindings = nextScene.assetBindings.filter(
      (b) => b.assetKind !== 'voiceover' && b.assetKind !== 'music_stem' && b.assetKind !== 'sfx'
    );
    const essentialVisuals = visualBindings.filter((b) => b.priority === 'essential');
    const allEssentialReady =
      essentialVisuals.length === 0
        ? visualBindings.some((b) => Boolean(b.resolvedUrl))
        : essentialVisuals.every((b) => Boolean(b.resolvedUrl));
    const nextAssetStatus: 'pending' | 'partial' | 'ready' = allEssentialReady
      ? 'ready'
      : visualBindings.some((b) => Boolean(b.resolvedUrl))
        ? 'partial'
        : 'pending';

    nextDoc.metadata = {
      ...docMeta,
      provisional: nextAssetStatus === 'pending',
      assetStatus: nextAssetStatus,
      aiSourceRevision: nextRev,
      ...(genSessionId ? { generationSessionId: genSessionId } : {}),
    };

    return nextScene;
  }

  /**
   * Incrementally stitches any subset of progressively compiled scenes (sorted by `sceneNumber`)
   * into a master preview `MotionGraphicsDocument` using the exact same stitcher as persistence
   * compaction so preview parity and DB compaction equivalence stay locked together.
   */
  static stitchMasterDocumentFromCompiledScenes(
    planStub: ProvisionalPlanStub,
    compiledScenes: CompiledSceneResult[],
    options: IncrementalStitchOptions = {}
  ): MotionGraphicsDocument {
    const dims = ASPECT_RATIO_DIMENSIONS[planStub.aspectRatio] || { width: 1920, height: 1080 };
    const fps = Math.max(
      24,
      Math.min(60, Math.round(options.fpsOverride ?? compiledScenes[0]?.document?.fps ?? 30))
    );
    const direction: 'rtl' | 'ltr' =
      planStub.textDirection === 'rtl' || containsArabic(planStub.title || '') ? 'rtl' : 'ltr';
    const sortedScenes = [...(compiledScenes || [])].sort(
      (a, b) => (a.sceneNumber || 0) - (b.sceneNumber || 0)
    );
    const totalDurationSec = Number(
      Math.max(
        0.1,
        options.totalDurationSec ??
          (sortedScenes.reduce((acc, sc) => acc + (sc.durationSec || 0), 0) ||
            planStub.totalDurationSec ||
            5)
      ).toFixed(3)
    );

    const stitched = stitchMasterDocumentFromCompactor(
      {
        sourcePlanId: planStub.planId,
        title: planStub.title,
        aspectRatio: planStub.aspectRatio,
        width: dims.width,
        height: dims.height,
        fps,
        totalDurationSec,
        textDirection: direction,
        modelAttribution: planStub.modelAttribution || {
          provider: 'deepinfra',
          model: 'deepseek-flash',
          requestedModel: 'deepseek-flash',
          returnedModel: 'deepseek-flash',
          latencyMs: 0,
          attempts: 1,
        },
        scenes: sortedScenes,
      },
      planStub as CreativeProductionPlan
    );

    if (options.generationSessionId || options.aiSourceRevision !== undefined) {
      stitched.metadata = {
        ...(stitched.metadata || {}),
        ...(options.generationSessionId
          ? { generationSessionId: options.generationSessionId }
          : {}),
        ...(options.aiSourceRevision !== undefined
          ? { aiSourceRevision: options.aiSourceRevision }
          : {}),
      };
    }

    return stitched;
  }
}

export const compileProvisionalScene = SceneCompiler.compileProvisionalScene.bind(SceneCompiler);
export const patchSceneResolvedAsset = SceneCompiler.patchSceneResolvedAsset.bind(SceneCompiler);
export const stitchMasterDocumentFromCompiledScenes =
  SceneCompiler.stitchMasterDocumentFromCompiledScenes.bind(SceneCompiler);
