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
import type { TimelineItem } from '@/lib/types';
import { extractAssetRequirements } from '../handoff';
import { validateCompiledComposition } from './CompositionValidator';
import {
  CreativeAspectRatio,
  CreativeColorPaletteSpec,
  CreativeProductionPlan,
  CreativeScenePlan,
  SceneRequiredAsset,
  SpatialCompositionZone,
} from '../types';
import { synthesizeZoneVisual } from './AssetVisualSynthesizer';
import {
  AIMotionDirectorEngine,
  CameraPulseBeat,
  CameraRigSegment,
} from '../motion';
import {
  buildCameraPanZoom,
  mapTransitionPattern,
  parseLayerOpacity,
  resolveBeatForTarget,
  resolvePlacementBox,
  resolveSceneSurfaceColors,
} from './TimingAndMotionMapper';
import {
  CompiledAssetBinding,
  CompiledCreativeProject,
  CompiledSceneAudioSpec,
  CompiledSceneResult,
  CompileSceneOptions,
  ResolvedExternalAsset,
} from './types';

interface RectBox {
  x: number;
  y: number;
  w: number;
  h: number;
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
  let y = candidate.y;
  let guard = 0;
  while (guard < 8) {
    const probe = { ...candidate, y };
    const blocker = occupied.find((o) => rectsOverlap(probe, o));
    if (!blocker) break;
    const pushedDown = blocker.y + blocker.h + 18;
    if (pushedDown <= maxY) {
      y = pushedDown;
    } else {
      const pushedUp = blocker.y - candidate.h - 18;
      if (pushedUp >= minY) {
        y = pushedUp;
      } else {
        y = maxY;
        break;
      }
    }
    guard++;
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
      const hay = `${asset.role} ${asset.description} ${asset.visualStyleNotes} ${asset.searchKeywords.join(' ')}`.toLowerCase();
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
  // Check primary matched asset strictly so secondary background/texture assets never hijack a UI/terminal zone
  const primaryReq = matchingAssets[0];
  const candidatesToCheck = [
    primaryReq.matchedUserAssetId,
    `${sceneId}::${primaryReq.assetRequirementId}`,
    primaryReq.assetRequirementId,
  ].filter(Boolean) as string[];

  for (const key of candidatesToCheck) {
    if (resolvedAssets[key]) {
      return { matchedReq: primaryReq, external: resolvedAssets[key] };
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
  palette: CreativeColorPaletteSpec
): string {
  const baseBg = resolveSceneSurfaceColors(
    scene.visualConcept,
    scene.layoutDecisions.compositionApproach,
    palette.background
  );
  const hasErrorMood = /error|crimson|spike|bottleneck|fail/i.test(
    `${scene.visualConcept} ${scene.narrativeRole}`
  );
  const glowColor = hasErrorMood ? '#E11D48' : palette.primary;
  return `radial-gradient(circle at 52% 42%, ${hexToRgba(glowColor, 0.16)} 0%, ${palette.surface} 52%, ${baseBg} 100%)`;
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
    options: CompileSceneOptions = {}
  ): CompiledSceneResult {
    const dims = ASPECT_RATIO_DIMENSIONS[plan.aspectRatio] || { width: 1920, height: 1080 };
    const canvasW = dims.width;
    const canvasH = dims.height;
    const fps = Math.max(24, Math.min(60, Math.round(options.fpsOverride ?? 30)));
    const palette = normalizePalette(plan.creativeDirection.colorStrategy.palette);

    const sampleHeadline = scene.textAndTypography.headline?.text || plan.title;
    const direction: 'rtl' | 'ltr' =
      plan.textDirection === 'rtl' || containsArabic(sampleHeadline) ? 'rtl' : 'ltr';
    const fonts = inferFonts(direction, scene.textAndTypography.typographyDirection.fontPairingMood);

    const resolvedVo = options.resolvedVoiceovers?.[scene.sceneId];
    const baseSceneDur = Math.max(1.2, Number(scene.durationSec) || 5);
    const voMinDur =
      options.adjustDurationToVoiceover && resolvedVo?.durationSec
        ? Number((resolvedVo.durationSec + 0.25).toFixed(3))
        : baseSceneDur;
    const rawDurationSec =
      typeof options.sceneDurationOverrideSec === 'number' && options.sceneDurationOverrideSec >= 1.0
        ? options.sceneDurationOverrideSec
        : Math.max(baseSceneDur, voMinDur);
    const trimEps = Math.max(0, Math.min(0.25, options.trimEndEpsilonSec ?? 0));
    const effectiveDurationSec = Math.max(0.8, Number((rawDurationSec - trimEps).toFixed(3)));
    const timeOffset = Math.max(0, options.masterTimeOffsetSec ?? 0);
    const idPrefix = options.masterTimeOffsetSec !== undefined ? `sc${scene.sceneNumber}_` : '';

    const elements: MotionElement[] = [];
    const timelineItems: TimelineItem[] = [];
    const assetBindings: CompiledAssetBinding[] = [];
    const boundAssetIds = new Set<string>();
    const placedExternalAssetUrls = new Set<string>();
    const occupiedTextBoxes: RectBox[] = [];

    const cameraPanZoom = buildCameraPanZoom(scene.cameraMovement);
    const bgGradient = buildSceneBackgroundString(scene, palette);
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

      elements.push({
        id: `${idPrefix}broll_media_${scene.sceneId}`,
        type: isVid ? 'video' : 'image',
        name: `${sceneBackdrop.title || 'Atmospheric B-Roll'} (${sceneBackdrop.provider || 'pixabay'})`,
        slotId: `backdrop_${scene.sceneId}`,
        src: backdropSrc,
        mediaUrl: backdropSrc,
        mediaFit: sceneBackdrop.fit || 'cover',
        x: 0,
        y: 0,
        width: canvasW,
        height: canvasH,
        coordinateSpace: 'px',
        opacity: sceneBackdrop.opacity ?? 0.36,
        zIndex: 1,
        startTime: Number(timeOffset.toFixed(3)),
        duration: elDurTrimmed,
        panZoom: !isVid ? cameraPanZoom : undefined,
        ...({
          trimBefore: sceneBackdrop.trimBeforeSec ?? 0,
          muted: true,
          volume: 0,
          playbackRate:
            isVid && sceneBackdrop.durationSec && sceneBackdrop.durationSec < effectiveDurationSec
              ? Number(Math.max(0.5, sceneBackdrop.durationSec / effectiveDurationSec).toFixed(3))
              : 1.0,
        } as Record<string, unknown>),
        animation: makeEntrance('fade_in', 0.45),
      } as MotionElement);

      // Contrast scrim guarantees foreground SVG telemetry + typography stay crisp over B-roll
      elements.push({
        id: `${idPrefix}scrim_${scene.sceneId}`,
        type: 'shape',
        shapeKind: 'rectangle',
        name: 'Cinematography Contrast Veil',
        x: 0,
        y: 0,
        width: canvasW,
        height: canvasH,
        coordinateSpace: 'px',
        opacity: 0.56,
        zIndex: 2,
        startTime: Number(timeOffset.toFixed(3)),
        duration: effectiveDurationSec,
        fillColor: palette.background,
        backgroundColor: palette.background,
        ...({
          background: `radial-gradient(circle at 50% 45%, ${hexToRgba(palette.background, 0.52)} 0%, ${hexToRgba(palette.background, 0.84)} 100%)`,
        } as Record<string, unknown>),
      } as MotionElement);

      assetBindings.push({
        assetRequirementId: sceneBackdrop.assetRequirementId || `atmospheric_broll_${scene.sceneId}`,
        sceneId: scene.sceneId,
        assetKind: isVid ? 'video_footage' : 'still_image',
        role: 'background',
        description: sceneBackdrop.title || `Environmental B-roll for ${scene.title}`,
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

    // Subtle accent edge rule anchored from scene narrative mood
    const accentGlowColor = isErrorScene ? '#E11D48' : palette.primary;
    elements.push({
      id: `${idPrefix}accent_rule_${scene.sceneId}`,
      type: 'divider',
      name: 'Top Precision Rule',
      x: Math.round(canvasW * 0.05),
      y: Math.round(canvasH * 0.045),
      width: Math.round(canvasW * 0.9),
      height: 2,
      coordinateSpace: 'px',
      opacity: 0.55,
      zIndex: 13,
      startTime: Number(timeOffset.toFixed(3)),
      duration: effectiveDurationSec,
      fillColor: accentGlowColor,
      backgroundColor: accentGlowColor,
      animation: makeEntrance(
        direction === 'rtl' ? 'wipe_reveal_right' : 'wipe_reveal_left',
        0.55
      ),
    });

    // 2. Spatial Zones -> Visual / Substrate / Asset Elements
    const zones = [...(scene.layoutDecisions.spatialZones || [])].sort(
      (a, b) => zoneDepthToBaseZIndex(a.layerDepth) - zoneDepthToBaseZIndex(b.layerDepth)
    );

    zones.forEach((zone, idx) => {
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
          resolved.external.fit === 'contain' ||
          /logo|شعار|brand\s*mark|brand_logo/i.test(
            `${zone.role} ${zone.contentDescription} ${resolved.external.name || ''}`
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
            (zone.layerDepth === 'midground' && /heatmap|overlay|gradient/i.test(zone.role + zone.contentDescription)));
        const targetOpacity =
          resolved.external.opacity ??
          (isLogoAsset ? 1.0 : isTextureOverlay ? 0.38 : parseLayerOpacity(scene.layeringAndDepth.layers || [], 0.96));

        // Ensure logo stays inside safe margins and registers in collision avoidance so text never overlaps it
        const safePadX = Math.round(canvasW * 0.06);
        const safePadY = Math.round(canvasH * 0.06);
        const finalX = isLogoAsset ? Math.max(safePadX, Math.min(canvasW - safePadX - zW, zX)) : zX;
        const finalY = isLogoAsset ? Math.max(safePadY, Math.min(canvasH - safePadY - zH, zY)) : zY;
        if (isLogoAsset) {
          occupiedTextBoxes.push({ x: finalX, y: finalY, w: zW, h: zH });
        }

        elements.push({
          id: elementId,
          type: isVideo ? 'video' : 'image',
          name: isLogoAsset ? `${zone.role} (Brand Logo)` : `${zone.role} (${resolved.external.provider || 'Asset'})`,
          slotId: resolved.matchedReq?.assetRequirementId || zone.zoneId,
          src: mediaUrl,
          mediaUrl,
          mediaFit: isLogoAsset ? 'contain' : resolved.external.fit || 'cover',
          x: finalX,
          y: finalY,
          width: zW,
          height: zH,
          coordinateSpace: 'px',
          opacity: targetOpacity,
          zIndex: isTextureOverlay ? Math.max(1, baseZ - 1) : baseZ,
          startTime: elStart,
          duration: elDuration,
          borderRadius: isLogoAsset ? 0 : 14,
          borderColor: isLogoAsset ? undefined : hexToRgba(palette.primary, 0.35),
          borderWidth: isLogoAsset ? 0 : 1,
          boxShadow: isLogoAsset ? undefined : `0 22px 54px ${hexToRgba('#000000', 0.55)}`,
          panZoom: !isVideo && !isLogoAsset && zone.layerDepth !== 'overlay' ? cameraPanZoom : undefined,
          ...({
            trimBefore: resolved.external.trimBeforeSec ?? 0,
            muted: true,
            volume: 0,
            playbackRate:
              isVideo && resolved.external.durationSec && resolved.external.durationSec < elDuration
                ? Number(Math.max(0.5, resolved.external.durationSec / elDuration).toFixed(3))
                : 1.0,
          } as Record<string, unknown>),
          animation: makeEntrance(beat.entrancePreset, beat.entDuration),
        } as MotionElement);

        // Preserve SVG technical artwork ABOVE backdrop/texture layer if this zone originally represented a structural/heatmap diagram
        if (resolved.external.layerRole === 'atmospheric_backdrop' || isTextureOverlay) {
          const overlayVisual = synthesizeZoneVisual({
            zone,
            pixelWidth: zW,
            pixelHeight: zH,
            scene,
            palette,
            matchingAssets,
          });
          if (overlayVisual.kind === 'svg_image' && overlayVisual.svgDataUri) {
            elements.push({
              id: `${elementId}_svg_diagram`,
              type: 'image',
              name: `${zone.role} (SVG Telemetry Overlay)`,
              src: overlayVisual.svgDataUri,
              mediaUrl: overlayVisual.svgDataUri,
              mediaFit: 'contain',
              x: zX,
              y: zY,
              width: zW,
              height: zH,
              coordinateSpace: 'px',
              opacity: isTextureOverlay ? 0.88 : 0.65,
              zIndex: baseZ + 1,
              startTime: elStart,
              duration: elDuration,
              borderRadius: overlayVisual.borderRadius ?? 12,
              animation: makeEntrance('fade_in', 0.4),
            });
          }
        }
        return;
      }

      if (isPureTypographyZone) {
        elements.push({
          id: elementId,
          type: 'shape',
          shapeKind: 'rectangle',
          name: `${zone.role} (Frame)`,
          x: zX,
          y: zY,
          width: zW,
          height: zH,
          coordinateSpace: 'px',
          opacity: 0.14,
          zIndex: baseZ,
          startTime: elStart,
          duration: elDuration,
          fillColor: hexToRgba(palette.surface, 0.5),
          backgroundColor: hexToRgba(palette.surface, 0.5),
          borderColor: hexToRgba(palette.primary, 0.28),
          borderWidth: 1,
          borderRadius: 14,
          animation: makeEntrance('fade_in', 0.35),
        });
        return;
      }

      const visual = synthesizeZoneVisual({
        zone,
        pixelWidth: zW,
        pixelHeight: zH,
        scene,
        palette,
        matchingAssets,
      });

      if (visual.kind === 'svg_image' && visual.svgDataUri) {
        elements.push({
          id: elementId,
          type: 'image',
          name: `${zone.role} (AI Vector)`,
          slotId: matchingAssets[0]?.assetRequirementId || zone.zoneId,
          src: visual.svgDataUri,
          mediaUrl: visual.svgDataUri,
          mediaFit: 'contain',
          x: zX,
          y: zY,
          width: zW,
          height: zH,
          coordinateSpace: 'px',
          opacity: visual.opacity ?? 0.94,
          zIndex: baseZ,
          startTime: elStart,
          duration: elDuration,
          borderRadius: visual.borderRadius ?? 12,
          boxShadow: visual.boxShadow,
          panZoom: zone.layerDepth === 'midground' || zone.layerDepth === 'foreground' ? cameraPanZoom : undefined,
          animation: {
            entrance: {
              type: beat.startTime === 0 ? 'fade_in' : beat.entrancePreset,
              startTime: 0,
              duration: beat.entDuration,
              easing: 'easeOutCubic',
            },
            ...(zone.layerDepth === 'midground'
              ? { continuous: { type: 'float', duration: 3.6, intensity: 4 } }
              : {}),
          },
        });
      } else {
        elements.push({
          id: elementId,
          type: 'shape',
          shapeKind: 'rectangle',
          name: zone.role,
          x: zX,
          y: zY,
          width: zW,
          height: zH,
          coordinateSpace: 'px',
          opacity: visual.opacity ?? 0.85,
          zIndex: baseZ,
          startTime: elStart,
          duration: elDuration,
          fillColor: palette.surface,
          backgroundColor: palette.surface,
          borderColor: visual.borderColor ?? hexToRgba(palette.primary, 0.3),
          borderWidth: visual.borderWidth ?? 1,
          borderRadius: visual.borderRadius ?? 14,
          ...({ background: visual.background } as Record<string, unknown>),
          animation: makeEntrance(beat.entrancePreset, beat.entDuration),
        } as MotionElement);
      }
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
      const ext = options.resolvedAssets?.[req.matchedUserAssetId || req.assetRequirementId];
      assetBindings.push({
        assetRequirementId: req.assetRequirementId,
        sceneId: scene.sceneId,
        assetKind: req.assetKind,
        role: req.role,
        description: req.description,
        matchedUserAssetId: req.matchedUserAssetId,
        resolvedUrl: ext?.url,
        resolutionMode: ext?.url ? 'user_or_ai_asset' : 'native_motion_primitive',
        generatedElementId: `${idPrefix}backdrop_${scene.sceneId}`,
        searchKeywords: req.searchKeywords || [],
        generationPrompt: req.generationPrompt,
        priority: req.priority,
      });
    }

    // 3. Headline Typography
    const headlineSpec = scene.textAndTypography.headline;
    let headlineBottomY = Math.round(canvasH * 0.25);
    let headlineAnchorX = Math.round(canvasW * 0.06);
    let headlineWidth = Math.round(canvasW * 0.56);

    if (headlineSpec?.text) {
      const notes = headlineSpec.placementNotes || '';
      const isNarrowCol = /left-center|left column|right column|sidebar|lower left|upper left/i.test(notes);
      headlineWidth = Math.round(canvasW * (isNarrowCol ? 0.5 : 0.84));
      const fontSize = chooseHeadlineFontSize(
        headlineSpec.text,
        canvasW,
        scene.textAndTypography.typographyDirection.scaleContrast
      );
      const estH = estimateTextHeight(headlineSpec.text, fontSize, headlineWidth);
      const placed = resolvePlacementBox({
        placementNotes: notes,
        canvasW,
        canvasH,
        boxW: headlineWidth,
        boxH: estH,
        fallbackAnchor: 'left_bottom',
      });

      const hlDirection: 'rtl' | 'ltr' = containsArabic(headlineSpec.text) ? 'rtl' : direction;
      const hlAlign = hlDirection === 'rtl' && placed.textAlign === 'left' ? 'right' : placed.textAlign;
      const rawBeat = resolveBeatForTarget(
        scene.animationInstructions.timingBeats || [],
        ['headline', 'text', 'tagline', 'question', '380ms', 'title', 'hook'],
        0.15,
        effectiveDurationSec
      );
      // Keep primary headlines visible immediately inside the first 0.55s of every scene
      const beatOffset = Math.min(0.55, rawBeat.startTime);

      const hlStart = Number((timeOffset + beatOffset).toFixed(3));
      const hlDuration = Math.max(0.4, Number((effectiveDurationSec - beatOffset).toFixed(3)));
      const highlightColor = isErrorScene ? '#FB7185' : palette.accent;

      elements.push({
        id: `${idPrefix}headline_${scene.sceneId}`,
        type: 'text',
        name: `Scene ${scene.sceneNumber} Headline`,
        text: headlineSpec.text,
        content: headlineSpec.text,
        x: placed.x,
        y: placed.y,
        width: headlineWidth,
        height: estH,
        coordinateSpace: 'px',
        opacity: 1,
        zIndex: 15,
        startTime: hlStart,
        duration: hlDuration,
        fontFamily: fonts.displayFont,
        fontSize,
        fontWeight: 800,
        color: palette.textPrimary,
        textColor: palette.textPrimary,
        textAlign: hlAlign,
        direction: hlDirection,
        lineHeight: 1.2,
        letterSpacing: hlDirection === 'rtl' ? 0 : -0.6,
        textShadow: `0 6px 28px ${hexToRgba('#000000', 0.65)}`,
        highlightWords: headlineSpec.emphasisWords?.length ? headlineSpec.emphasisWords : undefined,
        highlightColor,
        animation: makeEntrance(rawBeat.entrancePreset, Math.min(0.45, rawBeat.entDuration)),
      });

      occupiedTextBoxes.push({ x: placed.x, y: placed.y, w: headlineWidth, h: estH });
      headlineAnchorX = placed.x;
      headlineBottomY = placed.y + estH;
    }

    // 4. Subtext Typography (collision-avoidant below headline or independent anchor)
    const subtextSpec = scene.textAndTypography.subtext;
    if (subtextSpec?.text) {
      const subNotes = subtextSpec.placementNotes || '';
      const hasIndependentAnchor =
        /top-right|upper right|lower right|bottom-right|right column/i.test(subNotes) &&
        !/under|below/i.test(subNotes);
      const subW = Math.round(
        canvasW * (hasIndependentAnchor ? 0.34 : Math.min(0.68, headlineWidth / canvasW + 0.08))
      );
      const subFontSize = Math.max(18, Math.round(26 * (canvasW / 1920)));
      const subH = estimateTextHeight(subtextSpec.text, subFontSize, subW);

      let subX = headlineAnchorX;
      let subY = headlineBottomY + 20;
      let subAlign: 'left' | 'center' | 'right' = direction === 'rtl' ? 'right' : 'left';

      if (hasIndependentAnchor || !headlineSpec?.text) {
        const placed = resolvePlacementBox({
          placementNotes: subNotes,
          canvasW,
          canvasH,
          boxW: subW,
          boxH: subH,
          fallbackAnchor: 'left_bottom',
        });
        subX = placed.x;
        subY = placed.y;
        subAlign = placed.textAlign;
      } else {
        if (/center/i.test(headlineSpec.placementNotes || '')) {
          subX = Math.round((canvasW - subW) / 2);
          subAlign = 'center';
        }
        subY = resolveNonOverlappingY({ x: subX, y: subY, w: subW, h: subH }, occupiedTextBoxes, canvasH, 48);
      }

      const beat = resolveBeatForTarget(
        scene.animationInstructions.timingBeats || [],
        ['subtext', 'supporting', 'subtitle', 'verification', 'url', 'secondary'],
        0.55,
        effectiveDurationSec
      );
      const subDir: 'rtl' | 'ltr' = containsArabic(subtextSpec.text) ? 'rtl' : direction;

      elements.push({
        id: `${idPrefix}subtext_${scene.sceneId}`,
        type: 'text',
        name: `Scene ${scene.sceneNumber} Subtext`,
        text: subtextSpec.text,
        content: subtextSpec.text,
        x: subX,
        y: subY,
        width: subW,
        height: subH,
        coordinateSpace: 'px',
        opacity: 0.94,
        zIndex: 15,
        startTime: Number((timeOffset + beat.startTime).toFixed(3)),
        duration: Math.max(0.4, Number((effectiveDurationSec - beat.startTime).toFixed(3))),
        fontFamily: fonts.bodyFont,
        fontSize: subFontSize,
        fontWeight: 500,
        color: palette.textMuted,
        textColor: palette.textMuted,
        textAlign: subDir === 'rtl' && subAlign === 'left' ? 'right' : subAlign,
        direction: subDir,
        lineHeight: 1.38,
        textShadow: `0 4px 18px ${hexToRgba('#000000', 0.65)}`,
        animation: makeEntrance(beat.entrancePreset, beat.entDuration),
      });

      occupiedTextBoxes.push({ x: subX, y: subY, w: subW, h: subH });
    }

    // 5. Callout Elements & Live Telemetry Counters
    const callouts = scene.textAndTypography.calloutElements || [];
    callouts.forEach((callout, cIdx) => {
      const boxW = Math.round(canvasW * 0.24);
      const metric = parseNumericMetric(callout.label);
      const boxH = metric ? Math.round(110 * (canvasH / 1080)) : Math.round(74 * (canvasH / 1080));

      const placed = resolvePlacementBox({
        placementNotes: callout.placementNotes || '',
        canvasW,
        canvasH,
        boxW,
        boxH,
        fallbackAnchor: cIdx % 2 === 0 ? 'right_col' : 'top_right',
      });

      const resolvedY = resolveNonOverlappingY(
        { x: placed.x, y: placed.y, w: boxW, h: boxH },
        occupiedTextBoxes,
        canvasH,
        52
      );

      const beat = resolveBeatForTarget(
        scene.animationInstructions.timingBeats || [],
        ['counter', 'badge', 'metric', 'ticker', 'callout', 'pricing', 'node', 'util'],
        Math.min(effectiveDurationSec - 0.6, 0.7 + cIdx * 0.45),
        effectiveDurationSec
      );
      const elStart = Number((timeOffset + beat.startTime).toFixed(3));
      const elDur = Math.max(0.4, Number((effectiveDurationSec - beat.startTime).toFixed(3)));
      const calloutAccent = /45s|error|spike|fail|old/i.test(`${callout.label} ${callout.purpose}`)
        ? '#E11D48'
        : cIdx % 2 === 0
          ? palette.primary
          : palette.accent;

      if (metric) {
        // Pure styled card backdrop (empty text so label and counter occupy distinct Y bands)
        elements.push({
          id: `${idPrefix}callout_card_${scene.sceneNumber}_${cIdx + 1}`,
          type: 'card',
          name: `Telemetry Card: ${callout.label}`,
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

        // Animated numeric counter in upper band of card
        elements.push({
          id: `${idPrefix}callout_counter_${scene.sceneNumber}_${cIdx + 1}`,
          type: 'counter',
          name: `Counter: ${callout.label}`,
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
          fontSize: Math.max(24, Math.round(34 * (canvasW / 1920))),
          fontWeight: 800,
          color: calloutAccent,
          textColor: calloutAccent,
          textAlign: 'left',
          animation: makeEntrance('pop_in', 0.35),
        });

        // Dedicated non-overlapping label in lower band of card
        const descText = callout.purpose.length <= 42 ? callout.purpose : callout.label;
        elements.push({
          id: `${idPrefix}callout_caption_${scene.sceneNumber}_${cIdx + 1}`,
          type: 'text',
          name: `Caption: ${callout.label}`,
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
          fontFamily: fonts.monoFont,
          fontSize: Math.max(13, Math.round(15 * (canvasW / 1920))),
          fontWeight: 500,
          color: palette.textMuted,
          textColor: palette.textMuted,
          textAlign: 'left',
          lineHeight: 1.25,
          animation: makeEntrance('fade_in', 0.35),
        });
      } else {
        elements.push({
          id: `${idPrefix}callout_badge_${scene.sceneNumber}_${cIdx + 1}`,
          type: 'badge',
          name: `Callout: ${callout.label}`,
          text: callout.label,
          content: callout.label,
          x: placed.x,
          y: resolvedY,
          width: boxW,
          height: boxH,
          coordinateSpace: 'px',
          opacity: 0.96,
          zIndex: 15,
          startTime: elStart,
          duration: elDur,
          fontFamily: fonts.monoFont,
          fontSize: Math.max(15, Math.round(20 * (canvasW / 1920))),
          fontWeight: 700,
          color: palette.textPrimary,
          textColor: palette.textPrimary,
          textAlign: 'center',
          backgroundColor: hexToRgba(palette.surface, 0.9),
          borderColor: calloutAccent,
          borderWidth: 1.5,
          borderRadius: 12,
          boxShadow: `0 10px 28px ${hexToRgba('#000000', 0.4)}`,
          animation: makeEntrance(beat.entrancePreset, beat.entDuration),
        });
      }

      occupiedTextBoxes.push({ x: placed.x, y: resolvedY, w: boxW, h: boxH });
    });

    // 6. Native Progress Bar when scene involves telemetry comparison / scaling / cost / utilization
    if (
      /utilization|progress|cost|latency|380ms|scale|allocat/i.test(
        `${scene.narrativeRole} ${scene.visualConcept} ${scene.layoutDecisions.focalPoint}`
      )
    ) {
      const barW = Math.round(canvasW * 0.24);
      const barX = Math.round(canvasW * 0.71);
      const barY = resolveNonOverlappingY(
        { x: barX, y: Math.round(canvasH * 0.84), w: barW, h: 16 },
        occupiedTextBoxes,
        canvasH,
        36
      );
      const targetPct = /zero|idle|\$0/i.test(scene.visualConcept) ? 94 : 98;
      elements.push({
        id: `${idPrefix}telemetry_bar_${scene.sceneId}`,
        type: 'progress_bar',
        name: `Telemetry Gauge (${scene.narrativeRole})`,
        x: barX,
        y: barY,
        width: barW,
        height: 14,
        coordinateSpace: 'px',
        opacity: 0.95,
        zIndex: 15,
        startTime: Number((timeOffset + 0.65).toFixed(3)),
        duration: Math.max(0.5, Number((effectiveDurationSec - 0.65).toFixed(3))),
        progressValue: targetPct,
        progressPercent: targetPct,
        backgroundColor: hexToRgba(palette.surface, 0.9),
        fillColor: isErrorScene ? '#E11D48' : palette.accent,
        borderColor: hexToRgba(palette.primary, 0.45),
        borderWidth: 1,
        borderRadius: 999,
        animation: makeEntrance('fade_in', 0.3),
      });
    }

    const titleText = scene.textAndTypography.headline?.text || scene.narrativeRole;
    const subtitleText = scene.textAndTypography.subtext?.text || scene.objective;

    const directedMotion = AIMotionDirectorEngine.directScene({
      scene,
      palette,
      elements,
      canvasW,
      canvasH,
      timeOffset,
      effectiveDurationSec,
      idPrefix,
      isErrorScene,
      isStandaloneScene: options.masterTimeOffsetSec === undefined,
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
        cameraRig: directedMotion.cameraRig,
        motionReport: directedMotion.report,
      },
      baseline,
    };

    const voBrowserUrl = resolvedVo ? toBrowserMediaUrl(resolvedVo) : undefined;
    if (resolvedVo && voBrowserUrl) {
      const voLeadSec = 0.12;
      const availableSlotSec = Math.max(0.6, effectiveDurationSec - voLeadSec - 0.05);
      const rawVoDur = resolvedVo.durationSec || availableSlotSec;
      // If voiceover slightly exceeds the enforced scene duration slot, apply bounded playbackRate
      // (up to 1.25x) so narration completes cleanly inside its scene without truncating or overflowing.
      const neededRate = rawVoDur > availableSlotSec ? rawVoDur / availableSlotSec : 1.0;
      const voPlaybackRate =
        neededRate > 1.02 ? Number(Math.min(1.25, neededRate).toFixed(3)) : 1.0;
      const fittedVoDur = Math.max(0.5, Math.min(availableSlotSec, rawVoDur / voPlaybackRate));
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
        fadeIn: 0.04,
        fadeOut: 0.08,
        sourceType: 'ai_voice',
        visible: true,
      });
    }

    const compiledSfxEntries = (scene.audioInstructions.soundEffects || []).map((sfx, sfxIdx) => {
      const cueKey = `${scene.sceneId}_sfx_${sfxIdx}`;
      const matchedSfx = options.resolvedSfx?.[cueKey];
      const offsetWithinScene = Math.max(
        0,
        Math.min(effectiveDurationSec - 0.35, Number(sfx.cueTimeOffsetSec) || 0)
      );
      const absSec = Number((timeOffset + offsetWithinScene).toFixed(3));
      const sfxBrowserUrl = matchedSfx ? toBrowserMediaUrl(matchedSfx) : undefined;

      if (matchedSfx && sfxBrowserUrl) {
        const remainingInScene = Math.max(0.35, effectiveDurationSec - offsetWithinScene);
        const sfxDur = Math.max(
          0.35,
          Math.min(remainingInScene, matchedSfx.durationSec || remainingInScene)
        );
        const vol = sfx.intensity === 'prominent' ? 0.85 : sfx.intensity === 'medium' ? 0.65 : 0.45;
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
          fadeOut: Number(Math.min(0.22, sfxDur * 0.25).toFixed(3)),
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

    // Reconcile per-scene durations against the requested plan.totalDurationSec budget
    // so voiceover lengths never silently inflate a 30s video to 43s+.
    const scenes = plan.scenes || [];
    const strictBudget = options.strictDurationBudget !== false;
    const maxDev = Math.max(0.25, options.maxDurationDeviationSec ?? 1.0);
    const targetTotalSec = Math.max(5, Number(plan.totalDurationSec) || 30);
    const maxAllowedTotalSec = targetTotalSec + maxDev;

    const naturalSceneDurations = scenes.map((sc) => {
      const baseDur = Math.max(1.2, Number(sc.durationSec) || 5);
      const vo = options.resolvedVoiceovers?.[sc.sceneId];
      if (options.adjustDurationToVoiceover && vo?.durationSec) {
        return Math.max(baseDur, Number((vo.durationSec + 0.25).toFixed(3)));
      }
      return baseDur;
    });
    const naturalSum = naturalSceneDurations.reduce((a, b) => a + b, 0);

    let reconciledDurations = naturalSceneDurations;
    if (strictBudget && naturalSum > maxAllowedTotalSec && scenes.length > 0) {
      const scale = targetTotalSec / naturalSum;
      reconciledDurations = naturalSceneDurations.map((d) =>
        Math.max(1.5, Number((d * scale).toFixed(3)))
      );
      const scaledSum = reconciledDurations.reduce((a, b) => a + b, 0);
      if (scaledSum > maxAllowedTotalSec) {
        const tighten = maxAllowedTotalSec / scaledSum;
        reconciledDurations = reconciledDurations.map((d) =>
          Math.max(1.2, Number((d * tighten).toFixed(3)))
        );
      }
      warnings.push(
        `Duration budget enforced: reconciled ${naturalSum.toFixed(2)}s natural voiceover span to ${reconciledDurations.reduce((a, b) => a + b, 0).toFixed(2)}s (target ${targetTotalSec}s ± ${maxDev}s).`
      );
    }

    const compiledScenes: CompiledSceneResult[] = scenes.map((sc, idx) =>
      SceneCompiler.compileScene(plan, sc, {
        ...options,
        sceneDurationOverrideSec: reconciledDurations[idx],
        trimEndEpsilonSec: 0,
        masterTimeOffsetSec: undefined,
      })
    );

    const masterElements: MotionElement[] = [];
    const masterTimelineItems: TimelineItem[] = [];
    const masterCameraSegments: CameraRigSegment[] = [];
    const masterCameraPulses: CameraPulseBeat[] = [];
    let stitchCursorSec = 0;

    scenes.forEach((sc, idx) => {
      const isLast = idx === scenes.length - 1;
      const standalone = compiledScenes[idx];
      const sceneOffset =
        options.adjustDurationToVoiceover || strictBudget ? stitchCursorSec : sc.startTimeSec;
      const stitched = SceneCompiler.compileScene(plan, sc, {
        ...options,
        sceneDurationOverrideSec: reconciledDurations[idx],
        masterTimeOffsetSec: sceneOffset,
        trimEndEpsilonSec: isLast ? 0 : 0.04,
      });
      masterElements.push(...stitched.document.elements);
      masterTimelineItems.push(...stitched.timelineItems);
      const sceneRig = stitched.document.metadata?.cameraRig;
      if (sceneRig?.segments) masterCameraSegments.push(...sceneRig.segments);
      if (sceneRig?.pulses) masterCameraPulses.push(...sceneRig.pulses);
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
          volume: Math.max(0.06, Math.min(0.35, options.resolvedMusic.volume ?? 0.18)),
          fadeIn: 0.5,
          fadeOut: 1.0,
          visible: true,
        });
      }
    }

    const masterStyleTokens = buildStyleTokens(palette, fonts);
    const masterBgGradient = `radial-gradient(circle at 50% 40%, ${hexToRgba(palette.primary, 0.14)} 0%, ${palette.surface} 55%, ${palette.background} 100%)`;
    const masterDocument: MotionGraphicsDocument = {
      version: '1.0',
      id: `cb_master_${plan.planId}`,
      name: plan.title,
      description: plan.creativeDirection.overallCreativeConcept,
      aspectRatio: plan.aspectRatio,
      width: dims.width,
      height: dims.height,
      fps,
      duration: totalDurationSec,
      backgroundColor: palette.background,
      backgroundGradient: masterBgGradient,
      backgroundType: 'gradient',
      styleTokens: masterStyleTokens,
      elements: masterElements,
      metadata: {
        direction,
        planId: plan.planId,
        isMasterStitch: true,
        sceneCount: compiledScenes.length,
        model: plan.modelAttribution?.returnedModel || 'deepseek-v4-pro',
        cameraRig: {
          enabled: true,
          parallaxByLayer: true,
          originXPercent: 50,
          originYPercent: 50,
          segments: masterCameraSegments,
          pulses: masterCameraPulses,
        },
      },
      baseline: {
        backgroundColor: palette.background,
        backgroundGradient: masterBgGradient,
        backgroundType: 'gradient',
        duration: totalDurationSec,
        elements: structuredClone(masterElements),
      },
    };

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
    return {
      ...resultProject,
      validation: {
        valid: errors.length === 0,
        errors,
        warnings,
      },
    };
  }
}
