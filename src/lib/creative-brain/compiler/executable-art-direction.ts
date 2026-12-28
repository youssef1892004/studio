import {
  CreativeBrandIdentityInput,
  CreativeColorPaletteSpec,
  CreativeProductionPlan,
  CreativeScenePlan,
  ExecutableLayoutArchetype,
  ExecutableTextEntryAnimation,
  ExecutableTextHierarchy,
  ExecutableTextPlacement,
  ExecutableTypographySpec,
  ScenePaletteSpec,
  VisualExecutionMode,
} from '../types';
import { CompileSceneOptions } from './types';
import { sanitizeDisplayCopy } from './copy-sanitizer';

export type { ExecutableTypographySpec };

export interface SceneNeighborContinuity {
  readonly prevSceneId?: string;
  readonly nextSceneId?: string;
  readonly prevFocalAnchor?: string;
  readonly nextFocalAnchor?: string;
  readonly incomingBridge?: string;
  readonly outgoingBridge?: string;
  readonly intensityLevel: number;
  readonly shotContinuity?: 'continuous' | 'new_visual' | 'transition';
}

export interface ExecutableSceneArtDirection {
  readonly sceneId: string;
  readonly isBrandReveal: boolean;
  readonly resolvedBrandName: string;
  readonly resolvedBrandTagline?: string;
  readonly scenePalette: ScenePaletteSpec;
  readonly resolvedPalette: CreativeColorPaletteSpec;
  readonly contrastMode: 'dark' | 'light' | 'mixed_dynamic';
  readonly visualExecutionMode: VisualExecutionMode;
  readonly layoutArchetype: ExecutableLayoutArchetype;
  readonly typography: ExecutableTypographySpec;
  readonly neighborContinuity?: SceneNeighborContinuity;
}

const BRAND_STOP_WORDS = new Set([
  'official',
  'brand',
  'company',
  'clean',
  'glowing',
  'sleek',
  'final',
  'vector',
  'centered',
  'hero',
  'the',
  'a',
  'an',
  'modern',
  'minimal',
  'new',
  'your',
]);

function sanitizeHex(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(trimmed)) return trimmed;
  return fallback;
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = sanitizeHex(hex, '#0A0A12').replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full, 16) || 0;
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgbTuple(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function normalizeHue(h: number): number {
  return ((h % 360) + 360) % 360;
}

function shortestHueDistance(a: number, b: number): number {
  const diff = Math.abs(normalizeHue(a) - normalizeHue(b));
  return Math.min(diff, 360 - diff);
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h *= 60;
  }
  return [normalizeHue(h), clamp(s * 100, 0, 100), clamp(l * 100, 0, 100)];
}

function hexToHsl(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgbTuple(hex);
  return rgbToHsl(r, g, b);
}

function hslToHex(h: number, s: number, l: number): string {
  const hn = normalizeHue(h) / 360;
  const sn = clamp(s, 0, 100) / 100;
  const ln = clamp(l, 0, 100) / 100;
  const hue2rgb = (p: number, q: number, t: number): number => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  let r: number;
  let g: number;
  let b: number;
  if (sn === 0) {
    r = g = b = ln;
  } else {
    const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
    const p = 2 * ln - q;
    r = hue2rgb(p, q, hn + 1 / 3);
    g = hue2rgb(p, q, hn);
    b = hue2rgb(p, q, hn - 1 / 3);
  }
  const toHex = (c: number) =>
    Math.round(clamp(c * 255, 0, 255))
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function mapPlacementEnumToNote(placement?: ExecutableTextPlacement | string): string {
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

/**
 * Resolves a contrast-mode-aware scene surface hex color so light/daylight briefs
 * never collapse to dark backgrounds and dark briefs retain clean tonal depth.
 */
export function resolveSceneSurfaceColors(
  visualConcept: string,
  compositionApproach: string,
  fallbackBg: string,
  contrastMode?: 'dark' | 'light' | 'mixed_dynamic' | 'high-contrast',
  colorMoodShift?: string
): string {
  const safeFallback = sanitizeHex(fallbackBg, '#060A13');
  const combined = `${visualConcept || ''} ${compositionApproach || ''} ${colorMoodShift || ''}`.toLowerCase();
  const fallbackIsLight = relativeLuminance(safeFallback) >= 0.45;

  const explicitLight = /\b(daylight|ivory|linen|cream|sunlit|bright\s+studio|high[- ]?key|light\s+mode|clean\s+white)\b/i.test(
    combined
  );
  const explicitDark = /\b(night|dark\s+studio|dark\s+void|noir|chiaroscuro|midnight|deep\s+shadow)\b/i.test(
    combined
  );

  if (contrastMode === 'light' || (contrastMode === 'mixed_dynamic' && explicitLight && !explicitDark)) {
    if (fallbackIsLight) return safeFallback;
    return /\b(warm|ivory|cream|linen|sunlit|gold|amber)\b/i.test(combined) ? '#FAF7F2' : '#F8FAFC';
  }

  if (contrastMode === 'high-contrast') {
    return fallbackIsLight ? '#FFFFFF' : '#05070D';
  }

  if (fallbackIsLight && !explicitDark && contrastMode !== 'dark') {
    return safeFallback;
  }

  // Keep dark surfaces harmonically tinted to fallbackBg rather than collapsing to one fixed hue
  const [h, s, l] = hexToHsl(safeFallback);
  if (l > 16) {
    return hslToHex(h, clamp(s, 14, 42), 8);
  }
  return safeFallback;
}

export function computeContrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function ensureReadableTextContrast(textHex: string, bgHex: string, minRatio = 7): string {
  if (computeContrastRatio(textHex, bgHex) >= minRatio) {
    return textHex;
  }
  const bgLum = relativeLuminance(bgHex);
  return bgLum < 0.45 ? '#F8FAFC' : '#0F172A';
}

function isUrlLike(str: string): boolean {
  return /^(https?:\/\/|www\.|[a-z0-9-]+\.[a-z]{2,}\b)/i.test(str.trim());
}

/**
 * Resolves the authentic brand name and optional tagline for a project without ever
 * hardcoding an unrelated brand name across distinct projects.
 */
export function resolveProjectBrandIdentity(
  plan: CreativeProductionPlan,
  options?: Pick<CompileSceneOptions, 'brandIdentity'> | { brandIdentity?: CreativeBrandIdentityInput }
): { brandName: string; tagline?: string } {
  const brandScene =
    (plan.scenes || []).find(
      (s) =>
        s.visualExecutionMode === 'brand_lockup_reveal' ||
        s.layoutArchetype === 'brand_lockup' ||
        s.artDirection?.compositionRole === 'brand_reveal' ||
        (s.requiredAssets || []).some((r) => r.assetKind === 'brand_logo' || r.role === 'brand_mark')
    ) || plan.scenes?.[plan.scenes.length - 1];

  const explicitBrand =
    options?.brandIdentity?.brandName?.trim() || plan.brandIdentity?.brandName?.trim();

  let brandName = explicitBrand || '';

  // 2. Check brand_logo / brand_mark assets and brand_reveal zone descriptions
  if (!brandName && brandScene) {
    const brandTexts: string[] = [];
    for (const r of brandScene.requiredAssets || []) {
      if (r.assetKind === 'brand_logo' || r.role === 'brand_mark') {
        if (r.description) brandTexts.push(r.description);
        if (Array.isArray(r.searchKeywords)) brandTexts.push(...r.searchKeywords);
      }
    }
    for (const z of brandScene.layoutDecisions?.spatialZones || []) {
      if (/brand|logo|wordmark/i.test(`${z.zoneId} ${z.role} ${z.contentDescription}`)) {
        brandTexts.push(z.contentDescription || '');
      }
    }
    if (brandScene.artDirection?.focalSubject) brandTexts.push(brandScene.artDirection.focalSubject);
    if (brandScene.visualConcept) brandTexts.push(brandScene.visualConcept);

    for (const txt of brandTexts) {
      const arMatch = txt.match(/(?:شعار|علامة)\s+([\u0600-\u06FF0-9]+(?:\s+[\u0600-\u06FF0-9]+)?)/);
      if (arMatch?.[1]) {
        brandName = arMatch[1].trim();
        break;
      }
      const enMatch = txt.match(
        /(?:official\s+|glowing\s+|sleek\s+|clean\s+)?([A-Z][A-Za-z0-9.-]*(?:\s+[A-Z][A-Za-z0-9.-]*)?)\s+(?:wordmark|logo|brand\s*mark)/
      );
      if (enMatch?.[1]) {
        const cleanedTokens = enMatch[1]
          .trim()
          .split(/\s+/)
          .filter((w) => !BRAND_STOP_WORDS.has(w.toLowerCase()));
        if (cleanedTokens.length > 0) {
          brandName = cleanedTokens.join(' ');
          break;
        }
      }
    }
  }

  // 3. Closing scene title pattern e.g. "The <Brand> Signature"
  if (!brandName && brandScene?.title) {
    const titleMatch = brandScene.title
      .trim()
      .match(/^The\s+([A-Z][A-Za-z0-9.-]*(?:\s+[A-Z][A-Za-z0-9.-]*)?)\s+(?:Signature|Reveal|Promise|Experience|Standard)$/);
    if (titleMatch?.[1] && !BRAND_STOP_WORDS.has(titleMatch[1].toLowerCase())) {
      brandName = titleMatch[1].trim();
    }
  }

  // 4. Plan title prefix before ':' or '—' or ' - '
  if (!brandName && plan.title) {
    const prefix = plan.title.split(/[:—]|\s-\s/)[0]?.trim() || '';
    if (prefix && prefix.length <= 28 && prefix.split(/\s+/).length <= 3) {
      brandName = prefix;
    }
  }

  // 5. Possessive brand in logline / briefSummary (e.g. "Solaris Pay's checkout")
  if (!brandName) {
    const hay = `${plan.logline || ''} ${plan.briefSummary || ''}`;
    const poss = hay.match(/\b([A-Z][A-Za-z0-9.-]+(?:\s+[A-Z][A-Za-z0-9.-]+)?)'s\b/);
    if (poss?.[1] && !BRAND_STOP_WORDS.has(poss[1].toLowerCase())) {
      brandName = poss[1].trim();
    }
  }

  // 6. Concise non-URL brand scene headline
  if (!brandName) {
    const hl =
      brandScene?.typography?.headline?.trim() ||
      brandScene?.textAndTypography?.headline?.text?.trim() ||
      '';
    if (hl && hl.length <= 32 && !isUrlLike(hl)) {
      brandName = hl;
    }
  }

  if (!brandName) {
    brandName = (plan.title || 'Brand').trim().slice(0, 32);
  }

  const rawTagline =
    brandScene?.typography?.supportingCopy?.trim() ||
    brandScene?.textAndTypography?.subtext?.text?.trim() ||
    options?.brandIdentity?.tagline?.trim() ||
    plan.brandIdentity?.tagline?.trim() ||
    undefined;

  return {
    brandName,
    tagline: rawTagline && rawTagline.toLowerCase() !== brandName.toLowerCase() ? rawTagline : undefined,
  };
}

interface ColorMoodHueCandidate {
  readonly hue: number;
  readonly sat: number;
  readonly light: number;
  readonly position: number;
  readonly family: string;
}

const GENERAL_COLOR_FAMILIES: ReadonlyArray<{
  readonly family: string;
  readonly pattern: RegExp;
  readonly hue: number;
  readonly sat: number;
  readonly light: number;
}> = [
  { family: 'crimson', pattern: /\b(crimson|scarlet|ruby|vermilion|red)\b/i, hue: 354, sat: 84, light: 58 },
  { family: 'amber', pattern: /\b(amber|tungsten|terracotta|copper|burnt\s+orange|orange)\b/i, hue: 32, sat: 90, light: 54 },
  { family: 'gold', pattern: /\b(sunrise|golden|gold|dawn|sunlight|honey|warm\s+yellow)\b/i, hue: 40, sat: 92, light: 54 },
  { family: 'emerald', pattern: /\b(emerald|forest|sage|mint|jade|green)\b/i, hue: 158, sat: 76, light: 46 },
  { family: 'cyan', pattern: /\b(cyan|teal|aqua|turquoise|ice\s+blue|ice)\b/i, hue: 186, sat: 86, light: 48 },
  { family: 'azure', pattern: /\b(azure|cobalt|sapphire|cerulean|royal\s+blue|blue)\b/i, hue: 214, sat: 84, light: 54 },
  { family: 'violet', pattern: /\b(violet|purple|amethyst|lavender|indigo)\b/i, hue: 262, sat: 82, light: 64 },
  { family: 'magenta', pattern: /\b(magenta|fuchsia|rose|coral|pink)\b/i, hue: 332, sat: 82, light: 60 },
];

function extractOrderedHueCandidates(text: string): ColorMoodHueCandidate[] {
  if (!text.trim()) return [];
  const hits: ColorMoodHueCandidate[] = [];
  for (const entry of GENERAL_COLOR_FAMILIES) {
    const match = entry.pattern.exec(text);
    if (match && typeof match.index === 'number') {
      hits.push({
        hue: entry.hue,
        sat: entry.sat,
        light: entry.light,
        position: match.index,
        family: entry.family,
      });
    }
  }
  return hits.sort((a, b) => a.position - b.position);
}

export interface ScenePaletteContinuityParams {
  plan: CreativeProductionPlan;
  scene: CreativeScenePlan;
  sceneIndex: number;
  totalScenes: number;
  prevScene?: CreativeScenePlan;
  nextScene?: CreativeScenePlan;
  prevResolvedPalette?: CreativeColorPaletteSpec;
  brandIdentity?: CreativeBrandIdentityInput;
}

/**
 * Brand-agnostic procedural HSL palette progression solver.
 * Derives per-scene palettes from the project's global brand palette, contrastMode,
 * narrative role, intensity curve (1..10), general color-mood signals, and adjacent
 * scene continuity — guaranteeing WCAG-readable text contrast and visual progression
 * without fixture-specific hardcoded branches.
 */
export function deriveScenePaletteFromContinuity(
  params: ScenePaletteContinuityParams
): {
  scenePalette: ScenePaletteSpec;
  resolvedPalette: CreativeColorPaletteSpec;
  contrastMode: 'dark' | 'light' | 'mixed_dynamic';
} {
  const { plan, scene, sceneIndex, totalScenes, prevResolvedPalette, brandIdentity } = params;
  const globalRaw = plan.creativeDirection?.colorStrategy?.palette || ({} as Partial<CreativeColorPaletteSpec>);
  const brandPrimary = brandIdentity?.primaryColor || plan.brandIdentity?.primaryColor;
  const brandSecondary = brandIdentity?.secondaryColor || plan.brandIdentity?.secondaryColor;
  const brandAccent = brandIdentity?.accentColor || plan.brandIdentity?.accentColor;

  const globalPalette: CreativeColorPaletteSpec = {
    primary: sanitizeHex(globalRaw.primary || brandPrimary, '#00B4D8'),
    secondary: sanitizeHex(globalRaw.secondary || brandSecondary, '#023E8A'),
    accent: sanitizeHex(globalRaw.accent || brandAccent, '#10B981'),
    background: sanitizeHex(globalRaw.background, '#060A13'),
    surface: sanitizeHex(globalRaw.surface, '#0F172A'),
    textPrimary: sanitizeHex(globalRaw.textPrimary, '#F8FAFC'),
    textMuted: sanitizeHex(globalRaw.textMuted, '#94A3B8'),
  };

  const planContrastMode: 'dark' | 'light' | 'mixed_dynamic' =
    plan.creativeDirection?.colorStrategy?.contrastMode ||
    (relativeLuminance(globalPalette.background) >= 0.45 ? 'light' : 'dark');

  if (scene.scenePalette) {
    const bg = sanitizeHex(scene.scenePalette.background, globalPalette.background);
    const surface = sanitizeHex(scene.scenePalette.surface, globalPalette.surface);
    const primary = sanitizeHex(scene.scenePalette.primary, globalPalette.primary);
    const secondary = sanitizeHex(scene.scenePalette.secondary, globalPalette.secondary);
    const accent = sanitizeHex(scene.scenePalette.accent, secondary || globalPalette.accent);
    const textPrimary = ensureReadableTextContrast(
      sanitizeHex(scene.scenePalette.textPrimary, globalPalette.textPrimary),
      bg
    );
    const textMuted = ensureReadableTextContrast(
      sanitizeHex(scene.scenePalette.textMuted, globalPalette.textMuted),
      bg,
      4.5
    );
    const sceneContrast: 'dark' | 'light' | 'mixed_dynamic' =
      relativeLuminance(bg) >= 0.45 ? 'light' : 'dark';

    return {
      scenePalette: { background: bg, surface, primary, secondary, textPrimary, accent, textMuted },
      resolvedPalette: { background: bg, surface, primary, secondary, accent, textPrimary, textMuted },
      contrastMode: sceneContrast,
    };
  }

  const moodShiftText = (scene.artDirection?.colorMoodShift || '').trim();
  const lightingText = (scene.artDirection?.lightingDesign || '').trim();
  const moodHay = `${moodShiftText} ${lightingText}`.trim().toLowerCase();
  const roleHay = `${scene.narrativeRole || ''} ${scene.artDirection?.compositionRole || ''} ${scene.layoutArchetype || ''}`.toLowerCase();

  const intensity = clamp(
    Number(
      scene.continuityBridge?.intensityLevel ??
        scene.intensityLevel ??
        scene.audioInstructions?.musicCue?.energyLevel ??
        6
    ) || 6,
    1,
    10
  );
  const intensityNorm = (intensity - 1) / 9;
  const arcProgress = totalScenes > 1 ? sceneIndex / (totalScenes - 1) : 0;

  // Determine light vs dark canvas mode from plan contrastMode + scene lighting cues
  const envHay = `${moodHay} ${(scene.artDirection?.environmentSetting || '').toLowerCase()}`;
  const explicitLightBackdropCue =
    /\b(daylight|ivory|linen|cream|sunlit|bright\s+white|high[- ]?key\s+white|light\s+mode|clean\s+white)\b/i.test(
      moodHay
    );
  const softLightCue = explicitLightBackdropCue || /\b(bright\s+studio|high[- ]?key)\b/i.test(moodHay);
  const explicitDarkCue = /\b(night|dark|noir|chiaroscuro|shadow|void|midnight|dusk|black\s+floor)\b/i.test(envHay);
  const isLightScene =
    planContrastMode === 'light'
      ? !explicitDarkCue
      : planContrastMode === 'mixed_dynamic'
        ? softLightCue && !explicitDarkCue
        : explicitLightBackdropCue && !explicitDarkCue;

  const isMonochrome = /\b(monochrome|desaturat\w*|grayscale|near[- ]monochrome)\b/i.test(moodHay);
  const isUrgentHighTension =
    intensity >= 8 &&
    /\b(intensif\w*|urgent|urgency|frantic|strobing|alarm|pulsing\s+white|white\s+glare|tension|spike|stress)\b/i.test(
      `${moodHay} ${roleHay}`
    );
  const isBrandClose =
    scene.artDirection?.compositionRole === 'brand_reveal' ||
    scene.layoutArchetype === 'brand_lockup' ||
    scene.visualExecutionMode === 'brand_lockup_reveal';

  const [gPriH, gPriS, gPriL] = hexToHsl(globalPalette.primary);
  const [gSecH, gSecS, gSecL] = hexToHsl(globalPalette.secondary);
  const [gAccH, gAccS, gAccL] = hexToHsl(globalPalette.accent);
  const prevPriH = prevResolvedPalette ? hexToHsl(prevResolvedPalette.primary)[0] : undefined;

  // Extract ordered hue signals prioritizing explicit colorMoodShift, then lightingDesign
  const shiftHits = extractOrderedHueCandidates(moodShiftText);
  const lightHits = extractOrderedHueCandidates(lightingText).filter(
    (lh) => !shiftHits.some((sh) => sh.family === lh.family)
  );
  const moodHits = [...shiftHits, ...lightHits];

  let primaryH = gPriH;
  let primaryS = gPriS;
  let primaryL = isLightScene ? clamp(gPriL, 34, 48) : clamp(gPriL, 48, 64);

  let secondaryH = gSecH;
  let secondaryS = gSecS;
  let secondaryL = isLightScene ? clamp(gSecL, 30, 48) : clamp(gSecL, 44, 62);

  let accentH = gAccH;
  let accentS = gAccS;
  let accentL = isLightScene ? clamp(gAccL, 36, 52) : clamp(gAccL, 52, 68);

  if (moodHits.length > 0) {
    // Reorder when urgency favors crimson/red over amber, or when neighbor continuity should pivot
    // between two co-present mood hues (e.g., cyan+violet -> violet+cyan across consecutive scenes)
    let ordered = [...moodHits];
    if (isUrgentHighTension) {
      const urgentIdx = ordered.findIndex((c) => c.family === 'crimson');
      if (urgentIdx > 0) {
        const [urgent] = ordered.splice(urgentIdx, 1);
        ordered.unshift(urgent);
      }
    } else if (
      prevPriH !== undefined &&
      ordered.length >= 2 &&
      shortestHueDistance(ordered[0].hue, prevPriH) < 26 &&
      shortestHueDistance(ordered[1].hue, prevPriH) >= 30 &&
      scene.shotContinuity !== 'continuous'
    ) {
      const [first, second, ...rest] = ordered;
      ordered = [second, first, ...rest];
    }

    const first = ordered[0];
    const second = ordered[1];
    const third = ordered[2];

    primaryH = first.hue;
    primaryS = clamp(first.sat + (intensityNorm - 0.5) * 10, 56, 94);
    primaryL = isLightScene ? clamp(first.light - 12, 34, 48) : clamp(first.light, 48, 64);

    if (isMonochrome) {
      secondaryH = normalizeHue(first.hue + 14);
      secondaryS = 18;
      secondaryL = isLightScene ? 46 : 44;
      accentH = normalizeHue(first.hue + 12);
      accentS = clamp(first.sat, 68, 90);
      accentL = isLightScene ? 42 : 62;
    } else if (second) {
      secondaryH = second.hue;
      secondaryS = clamp(second.sat, 54, 88);
      secondaryL = isLightScene ? clamp(second.light - 10, 34, 50) : clamp(second.light, 46, 64);
      if (third) {
        accentH = third.hue;
        accentS = clamp(third.sat, 62, 92);
        accentL = isLightScene ? 44 : 62;
      } else if (isUrgentHighTension) {
        accentH = first.hue;
        accentS = 20;
        accentL = isLightScene ? 22 : 95;
      } else {
        accentH = gAccH;
        accentS = clamp(gAccS, 60, 92);
        accentL = isLightScene ? 44 : 60;
      }
    } else {
      secondaryH = isBrandClose ? gPriH : gSecH;
      secondaryS = clamp(gSecS, 45, 86);
      secondaryL = isLightScene ? 40 : 54;
      accentH = isBrandClose ? gSecH : gAccH;
      accentS = clamp(gAccS, 58, 90);
      accentL = isLightScene ? 42 : 60;
    }
  } else {
    // Pure brand-grounded procedural HSL progression when no explicit color words appear
    let hueOffset = 0;
    let satDelta = 0;
    if (isBrandClose) {
      hueOffset = 0;
      satDelta = 4;
    } else if (/hook|opening|attention/.test(roleHay)) {
      hueOffset = 0;
      satDelta = 6;
    } else if (/problem|pain|tension|friction|challenge/.test(roleHay)) {
      hueOffset = -24;
      satDelta = 8;
    } else if (/pause|breath|setup|context|still/.test(roleHay)) {
      hueOffset = 18;
      satDelta = -16;
    } else if (/demo|solution|product|showcase|feature/.test(roleHay)) {
      hueOffset = shortestHueDistance(gPriH, gSecH) >= 24 ? normalizeHue(gSecH - gPriH) : 28;
      satDelta = 4;
    } else if (/proof|climax|result|data|payoff/.test(roleHay)) {
      hueOffset = shortestHueDistance(gPriH, gAccH) >= 24 ? normalizeHue(gAccH - gPriH) : -32;
      satDelta = 8;
    } else {
      hueOffset = Math.round((arcProgress - 0.5) * 44);
      satDelta = Math.round((intensityNorm - 0.5) * 14);
    }

    primaryH = normalizeHue(gPriH + hueOffset);
    primaryS = clamp(gPriS + satDelta, 44, 92);
    primaryL = isLightScene ? clamp(gPriL, 34, 48) : clamp(gPriL + (intensityNorm - 0.5) * 6, 48, 64);

    // Neighbor continuity anti-collision: prevent identical adjacent palettes unless continuous shot
    if (
      prevPriH !== undefined &&
      shortestHueDistance(primaryH, prevPriH) < 16 &&
      scene.shotContinuity !== 'continuous' &&
      !isBrandClose
    ) {
      const dir = sceneIndex % 2 === 0 ? 1 : -1;
      primaryH = normalizeHue(primaryH + dir * 28);
    }

    secondaryH = shortestHueDistance(primaryH, gSecH) >= 20 ? gSecH : normalizeHue(primaryH + 34);
    secondaryS = clamp(gSecS, 42, 84);
    secondaryL = isLightScene ? 40 : 54;
    accentH = shortestHueDistance(primaryH, gAccH) >= 20 ? gAccH : normalizeHue(primaryH - 36);
    accentS = clamp(gAccS, 54, 92);
    accentL = isLightScene ? 44 : 60;
  }

  // Harmonic background & surface derived from primary hue + contrastMode + intensity
  const bgHue = isBrandClose && moodHits.length > 0 ? gPriH : primaryH;
  let bg: string;
  let surface: string;
  let rawTextPrimary: string;
  let rawTextMuted: string;

  if (isLightScene) {
    const bgSat = isMonochrome ? 6 : clamp(14 + Math.round(intensityNorm * 10), 10, 26);
    const bgLight = clamp(97 - Math.round(intensityNorm * 2.5), 94, 98);
    bg = hslToHex(bgHue, bgSat, bgLight);
    surface = hslToHex(bgHue, clamp(bgSat - 4, 4, 18), 99);
    rawTextPrimary = hslToHex(bgHue, 26, 11);
    rawTextMuted = hslToHex(bgHue, 16, 36);
  } else {
    const bgSat = isMonochrome ? 26 : clamp(32 + Math.round(intensityNorm * 14), 26, 48);
    const bgLight = isMonochrome ? 5 : clamp(6 + Math.round(intensityNorm * 2.5), 5, 10);
    bg = hslToHex(bgHue, bgSat, bgLight);
    surface = hslToHex(bgHue, clamp(bgSat + 4, 24, 52), clamp(bgLight + 7, 11, 18));
    rawTextPrimary = hslToHex(primaryH, isMonochrome ? 24 : 38, 96);
    rawTextMuted = hslToHex(primaryH, isMonochrome ? 18 : 34, 74);
  }

  const primary = hslToHex(primaryH, primaryS, primaryL);
  const secondary = hslToHex(secondaryH, secondaryS, secondaryL);
  const accent = hslToHex(accentH, accentS, accentL);
  const textPrimary = ensureReadableTextContrast(rawTextPrimary, bg, 7);
  const textMuted = ensureReadableTextContrast(rawTextMuted, bg, 4.5);

  const scenePalette: ScenePaletteSpec = {
    background: bg,
    surface,
    primary,
    secondary,
    textPrimary,
    accent,
    textMuted,
  };

  return {
    scenePalette,
    resolvedPalette: {
      background: bg,
      surface,
      primary,
      secondary,
      accent,
      textPrimary,
      textMuted,
    },
    contrastMode: isLightScene ? 'light' : 'dark',
  };
}

/**
 * Resolves a scene-specific executable color palette, honoring `scene.scenePalette` when provided
 * and otherwise running the brand-agnostic procedural HSL progression solver.
 */
export function resolveExecutableScenePalette(
  plan: CreativeProductionPlan,
  scene: CreativeScenePlan,
  continuity?: {
    sceneIndex?: number;
    totalScenes?: number;
    prevScene?: CreativeScenePlan;
    nextScene?: CreativeScenePlan;
    prevResolvedPalette?: CreativeColorPaletteSpec;
    brandIdentity?: CreativeBrandIdentityInput;
  }
): { scenePalette: ScenePaletteSpec; resolvedPalette: CreativeColorPaletteSpec } {
  const scenes = plan.scenes || [];
  const inferredIdx =
    typeof continuity?.sceneIndex === 'number'
      ? continuity.sceneIndex
      : Math.max(
          0,
          scenes.findIndex((s) => s.sceneId === scene.sceneId || s.sceneNumber === scene.sceneNumber)
        );
  const total = continuity?.totalScenes ?? Math.max(1, scenes.length);
  const res = deriveScenePaletteFromContinuity({
    plan,
    scene,
    sceneIndex: inferredIdx,
    totalScenes: total,
    prevScene: continuity?.prevScene ?? (inferredIdx > 0 ? scenes[inferredIdx - 1] : undefined),
    nextScene: continuity?.nextScene ?? (inferredIdx + 1 < scenes.length ? scenes[inferredIdx + 1] : undefined),
    prevResolvedPalette: continuity?.prevResolvedPalette,
    brandIdentity: continuity?.brandIdentity,
  });
  return { scenePalette: res.scenePalette, resolvedPalette: res.resolvedPalette };
}

function inferVisualExecutionMode(
  scene: CreativeScenePlan,
  isBrandReveal: boolean
): VisualExecutionMode {
  if (scene.visualExecutionMode) return scene.visualExecutionMode;
  if (isBrandReveal) return 'brand_lockup_reveal';

  const role = scene.artDirection?.compositionRole;
  const hay = `${scene.visualConcept} ${scene.layoutDecisions?.compositionApproach || ''} ${scene.narrativeRole}`.toLowerCase();

  if (role === 'product_showcase' || /ui_screen|orchestrat|conductor|interface|workspace/.test(hay)) {
    return 'editorial_ui_showcase';
  }
  if (role === 'data_story' || /render|materialize|metric|stat|card|heatmap|ribbon/.test(hay)) {
    return 'data_story_cards';
  }
  if (role === 'kinetic_statement') {
    return 'typographic_hero';
  }
  if (role === 'split_editorial') {
    return 'editorial_ui_showcase';
  }
  const hasStockVideoReq = (scene.requiredAssets || []).some(
    (r) => r.role === 'hero_subject' && r.assetKind === 'video_footage' && !r.generationPrompt
  );
  if (hasStockVideoReq && !/kinetic|title|headline/.test(hay)) {
    return 'stock_footage_broll';
  }
  return 'ai_art_plate_with_typography';
}

function inferLayoutArchetype(
  scene: CreativeScenePlan,
  isBrandReveal: boolean
): ExecutableLayoutArchetype {
  if (scene.layoutArchetype) return scene.layoutArchetype;
  if (isBrandReveal) return 'brand_lockup';

  const role = scene.artDirection?.compositionRole;
  const approach = (scene.layoutDecisions?.compositionApproach || '').toLowerCase();

  if (role === 'split_editorial' || /split|two-plane/.test(approach)) return 'split_editorial';
  if (role === 'product_showcase') return 'product_showcase';
  if (role === 'data_story') return 'layered_glass_cards';
  if (role === 'kinetic_statement') return 'kinetic_type';
  return 'centered_hero';
}

function mapNegativeSpaceToPlacement(
  negSpace: string | undefined,
  placementNotes: string | undefined,
  isBrandReveal: boolean
): ExecutableTextPlacement {
  if (isBrandReveal) return 'center';
  const notes = (placementNotes || '').toLowerCase();
  if (/top[- ]?right|upper[- ]?right/.test(notes)) return 'top_right';
  if (/top[- ]?left|upper[- ]?left/.test(notes)) return 'top_left';
  if (/bottom[- ]?right|lower[- ]?right/.test(notes)) return 'bottom_right';
  if (/bottom[- ]?left|lower[- ]?left/.test(notes)) return 'bottom_left';
  if (/lower[- ]?third|bottom/.test(notes)) return 'bottom_lower_third';
  if (/right/.test(notes)) return 'right';
  if (/left/.test(notes)) return 'left';
  if (/top/.test(notes)) return 'top';
  if (/center/.test(notes)) return 'center';

  switch ((negSpace || '').toLowerCase()) {
    case 'right':
      return 'right';
    case 'left':
      return 'left';
    case 'top':
      return 'top';
    case 'bottom':
    case 'lower_third':
      return 'bottom_lower_third';
    case 'center':
    default:
      return 'center';
  }
}

function inferEntryAnimation(scene: CreativeScenePlan, isBrandReveal: boolean): ExecutableTextEntryAnimation {
  if (scene.typography?.entryAnimation) return scene.typography.entryAnimation;
  if (isBrandReveal) return 'scale_up';

  const hay = `${scene.textAndTypography?.headline?.visualTreatment || ''} ${scene.textAndTypography?.typographyDirection?.kineticTextBehavior || ''} ${scene.animationInstructions?.choreographyConcept || ''}`.toLowerCase();
  if (/typewriter|cursor|character/.test(hay)) return 'typewriter_reveal';
  if (/curtain/.test(hay)) return 'curtain_reveal';
  if (/wipe/.test(hay)) return 'wipe_reveal_up';
  if (/pop|snap|frantic|alarm|urgency/.test(hay) || (scene.audioInstructions?.musicCue?.energyLevel ?? 5) >= 8) {
    return 'pop_in';
  }
  if (/scale|zoom|bloom/.test(hay)) return 'scale_up';
  if (/fade/.test(hay)) return 'fade_in';
  return 'slide_in_up';
}

function extractConciseSupportingCopy(
  plan: CreativeProductionPlan,
  scene: CreativeScenePlan,
  sceneIndex: number
): string | undefined {
  const beatGoal = plan.storyboard?.progressionBeats?.[sceneIndex]?.cognitiveGoal?.trim();
  const rawObj = (scene.objective || beatGoal || '').trim();
  if (!rawObj) return undefined;

  // Strip verbose directorial prefixes, then strictly sanitize so internal objectives
  // or cognitiveGoals (e.g. "Show effortless creation: ...") NEVER leak onto screen.
  const stripped = rawObj
    .replace(
      /^(?:visualize|demonstrate|show|establish|introduce|highlight|explain|communicate)\s+(?:[A-Z][A-Za-z0-9.-]*'s\s+core\s+promise:\s*|the\s+simplicity\s+of\s+using\s+[A-Z][A-Za-z0-9.-]*\s+and\s+the\s+tangible\s+result\s*|[a-z]+\s+of\s+)?/i,
      ''
    )
    .trim();

  if (!stripped || stripped.length < 10) {
    return undefined;
  }

  const normalized = /^[a-z]/.test(stripped)
    ? stripped.charAt(0).toUpperCase() + stripped.slice(1)
    : stripped;

  return sanitizeDisplayCopy(normalized, {
    language: plan.language,
    direction: plan.textDirection,
    sourceKind: 'supporting_copy',
    maxLength: 68,
  });
}

function pickHighlightWords(headline: string, authored?: string[]): string[] | undefined {
  if (authored && authored.length > 0) return authored;
  const words = headline
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}-]/gu, ''))
    .filter((w) => w.length >= 4);
  if (words.length === 0) return undefined;
  return [words[words.length - 1]];
}

function isIntentionalBreathingCandidate(scene: CreativeScenePlan): boolean {
  const energy = scene.audioInstructions?.musicCue?.energyLevel ?? 6;
  const hay = `${scene.title} ${scene.narrativeRole} ${scene.objective} ${scene.creativeRationale || ''}`.toLowerCase();
  if (energy <= 4) return true;
  return /\b(pause|breath|still\s*point|surrender|meditative|silence)\b|سكون|هدوء|لحظة\s*صمت/i.test(hay);
}

function deriveOpeningHookHeadline(
  plan: CreativeProductionPlan,
  scene: CreativeScenePlan
): string | undefined {
  const candidates: Array<string | undefined> = [
    (scene as { copyIntent?: { keyMessage?: string } }).copyIntent?.keyMessage,
    scene.title,
    plan.title,
  ];
  const concept = plan.creativeDirection?.overallCreativeConcept?.trim();
  if (concept) {
    const firstClause = concept.split(/[:.;—\n]/)[0]?.trim();
    if (firstClause && firstClause.length >= 6) {
      candidates.push(firstClause);
    }
  }

  for (const raw of candidates) {
    if (!raw?.trim()) continue;
    const cleaned = sanitizeDisplayCopy(raw, {
      language: plan.language,
      direction: plan.textDirection,
      sourceKind: 'headline',
      maxLength: 52,
    });
    if (cleaned) return cleaned;
  }
  return undefined;
}

/**
 * Resolves compact, validated executable art direction for every scene in a plan,
 * guaranteeing domain-authentic procedural HSL scene palettes, intentional layouts,
 * Scene 1 opening hook focal copy, brand reveal wordmarks, and neighbor continuity.
 */
export function resolveExecutablePlanArtDirection(
  plan: CreativeProductionPlan,
  options?: Pick<CompileSceneOptions, 'brandIdentity'>
): Map<string, ExecutableSceneArtDirection> {
  const result = new Map<string, ExecutableSceneArtDirection>();
  const scenes = plan.scenes || [];
  const brand = resolveProjectBrandIdentity(plan, options);

  const voiceoverDisabled =
    plan.audioDirection?.voiceoverStrategy?.required === false ||
    scenes.every((sc) => !sc?.audioInstructions?.narration?.hasVoiceover);

  // Determine which scenes (up to max 2) may act as intentional text-free breathing scenes
  const maxBreathing = Math.min(2, Math.max(1, Math.floor(scenes.length / 3)));
  const breathingIds = new Set<string>();
  if (voiceoverDisabled && scenes.length >= 3) {
    for (const sc of scenes) {
      if (breathingIds.size >= maxBreathing) break;
      if (sc.typography?.hierarchy === 'breathing_pause') {
        breathingIds.add(sc.sceneId);
        continue;
      }
      const hasAuthoredText = Boolean(
        sc.typography?.headline?.trim() || sc.textAndTypography?.headline?.text?.trim()
      );
      const isFirstOrLast = sc.sceneNumber === 1 || sc.sceneNumber === scenes.length;
      if (!hasAuthoredText && !isFirstOrLast && isIntentionalBreathingCandidate(sc)) {
        breathingIds.add(sc.sceneId);
      }
    }
  }

  let prevResolvedPalette: CreativeColorPaletteSpec | undefined;

  scenes.forEach((sc, idx) => {
    const prevScene = idx > 0 ? scenes[idx - 1] : undefined;
    const nextScene = idx + 1 < scenes.length ? scenes[idx + 1] : undefined;
    const isBrandReveal =
      sc.visualExecutionMode === 'brand_lockup_reveal' ||
      sc.layoutArchetype === 'brand_lockup' ||
      sc.artDirection?.compositionRole === 'brand_reveal' ||
      ((sc.requiredAssets || []).some(
        (r) => r.assetKind === 'brand_logo' || r.role === 'brand_mark'
      ) &&
        sc.sceneNumber === scenes.length);

    const { scenePalette, resolvedPalette, contrastMode } = deriveScenePaletteFromContinuity({
      plan,
      scene: sc,
      sceneIndex: idx,
      totalScenes: scenes.length,
      prevScene,
      nextScene,
      prevResolvedPalette,
      brandIdentity: options?.brandIdentity,
    });
    prevResolvedPalette = resolvedPalette;

    const visualExecutionMode = inferVisualExecutionMode(sc, isBrandReveal);
    const layoutArchetype = inferLayoutArchetype(sc, isBrandReveal);

    const authoredHeadline =
      sanitizeDisplayCopy(
        sc.typography?.headline?.trim() || sc.textAndTypography?.headline?.text?.trim() || '',
        {
          language: plan.language,
          direction: plan.textDirection,
          sourceKind: isBrandReveal ? 'brand_wordmark' : 'headline',
        }
      ) || '';
    const authoredSupporting =
      sanitizeDisplayCopy(
        sc.typography?.supportingCopy?.trim() || sc.textAndTypography?.subtext?.text?.trim() || '',
        {
          language: plan.language,
          direction: plan.textDirection,
          sourceKind: 'supporting_copy',
        }
      ) || '';

    let headline: string | undefined = authoredHeadline || undefined;
    let supportingCopy: string | undefined = authoredSupporting || undefined;
    let hierarchy: ExecutableTextHierarchy =
      sc.typography?.hierarchy ||
      (isBrandReveal
        ? 'brand_wordmark'
        : breathingIds.has(sc.sceneId)
          ? 'breathing_pause'
          : sc.sceneNumber === 1
            ? 'hero_headline'
            : 'editorial_lead');

    if (isBrandReveal) {
      if (!headline) {
        headline = brand.brandName;
      }
      if (!supportingCopy && brand.tagline) {
        supportingCopy = brand.tagline;
      }
      hierarchy = 'brand_wordmark';
    } else if (sc.sceneNumber === 1 && !headline && hierarchy !== 'breathing_pause') {
      // Scene 1 opening focal & hook guarantee: always provide a crisp sanitized hook headline
      headline = deriveOpeningHookHeadline(plan, sc);
      hierarchy = 'hero_headline';
    } else if (voiceoverDisabled && !headline && !breathingIds.has(sc.sceneId)) {
      // Backfill meaningful narrative typography only when the scene title passes display copy sanitization
      headline = sanitizeDisplayCopy(sc.title, {
        language: plan.language,
        direction: plan.textDirection,
        sourceKind: 'headline',
      });
      if (
        !supportingCopy &&
        (visualExecutionMode === 'editorial_ui_showcase' ||
          visualExecutionMode === 'data_story_cards' ||
          layoutArchetype === 'product_showcase' ||
          layoutArchetype === 'layered_glass_cards')
      ) {
        supportingCopy = extractConciseSupportingCopy(plan, sc, idx);
      }
    }

    const placement =
      sc.typography?.placement ||
      mapNegativeSpaceToPlacement(
        sc.artDirection?.negativeSpaceZone,
        sc.textAndTypography?.headline?.placementNotes,
        isBrandReveal
      );

    const rawEntryAnimation = inferEntryAnimation(sc, isBrandReveal);
    const entryAnimation: ExecutableTextEntryAnimation =
      sc.sceneNumber === 1 && !sc.typography?.entryAnimation
        ? (sc.continuityBridge?.intensityLevel ?? sc.intensityLevel ?? sc.audioInstructions?.musicCue?.energyLevel ?? 6) >= 8
          ? 'pop_in'
          : 'slide_in_up'
        : rawEntryAnimation;

    const highlightWords =
      headline && !isBrandReveal
        ? pickHighlightWords(
            headline,
            sc.typography?.highlightWords || sc.textAndTypography?.headline?.emphasisWords
          )
        : sc.typography?.highlightWords;

    const intensityLevel = clamp(
      Number(
        sc.continuityBridge?.intensityLevel ??
          sc.intensityLevel ??
          sc.audioInstructions?.musicCue?.energyLevel ??
          6
      ) || 6,
      1,
      10
    );

    const neighborContinuity: SceneNeighborContinuity = {
      ...(prevScene ? { prevSceneId: prevScene.sceneId } : {}),
      ...(nextScene ? { nextSceneId: nextScene.sceneId } : {}),
      ...(prevScene?.continuityBridge?.focalAnchor || prevScene?.artDirection?.negativeSpaceZone
        ? { prevFocalAnchor: prevScene.continuityBridge?.focalAnchor || prevScene.artDirection?.negativeSpaceZone }
        : {}),
      ...(nextScene?.continuityBridge?.focalAnchor || nextScene?.artDirection?.negativeSpaceZone
        ? { nextFocalAnchor: nextScene.continuityBridge?.focalAnchor || nextScene.artDirection?.negativeSpaceZone }
        : {}),
      ...(sc.continuityBridge?.incomingBridge || prevScene?.transitionToNext?.visualBridgeDescription
        ? {
            incomingBridge:
              sc.continuityBridge?.incomingBridge || prevScene?.transitionToNext?.visualBridgeDescription,
          }
        : {}),
      ...(sc.continuityBridge?.outgoingBridge || sc.transitionToNext?.visualBridgeDescription
        ? {
            outgoingBridge:
              sc.continuityBridge?.outgoingBridge || sc.transitionToNext?.visualBridgeDescription,
          }
        : {}),
      intensityLevel,
      ...(sc.shotContinuity || sc.continuityBridge?.shotContinuity
        ? { shotContinuity: sc.shotContinuity || sc.continuityBridge?.shotContinuity }
        : {}),
    };

    result.set(sc.sceneId, {
      sceneId: sc.sceneId,
      isBrandReveal,
      resolvedBrandName: brand.brandName,
      resolvedBrandTagline: brand.tagline,
      scenePalette,
      resolvedPalette,
      contrastMode,
      visualExecutionMode,
      layoutArchetype,
      typography: {
        ...(headline ? { headline } : {}),
        ...(supportingCopy ? { supportingCopy } : {}),
        ...(highlightWords?.length ? { highlightWords } : {}),
        hierarchy,
        entryAnimation,
        placement,
      },
      neighborContinuity,
    });
  });

  return result;
}
