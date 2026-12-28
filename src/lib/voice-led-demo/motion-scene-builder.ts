import { evaluateMotionSceneAtTime } from '@/lib/motion-graphics/evaluator';
import type {
  MotionAnimationPreset,
  MotionElement,
  MotionGraphicsDocument,
  MotionKeyframe,
} from '@/lib/motion-graphics/types';
import { findRegisteredProduct, PRODUCT_REGISTRY } from './products';
import { computeMinimumReadableTextPx } from '@/lib/composition/media-crop';

export type MotionBackgroundTreatment =
  | 'fine_grid_parallax'
  | 'dot_matrix_sweep'
  | 'diagonal_hairlines'
  | 'soft_gradient_mesh'
  | 'film_grain_dark'
  | 'vignette_spotlight'
  | 'concentric_rings'
  | 'blueprint_coords';

export const MOTION_BACKGROUND_TREATMENTS: readonly MotionBackgroundTreatment[] = [
  'fine_grid_parallax',
  'dot_matrix_sweep',
  'diagonal_hairlines',
  'soft_gradient_mesh',
  'film_grain_dark',
  'vignette_spotlight',
  'concentric_rings',
  'blueprint_coords',
] as const;

export type MotionLayoutArchetype =
  | 'full_bleed_kinetic_headline'
  | 'split_text_floating_card'
  | 'three_stacked_cards'
  | 'big_stat_number_label'
  | 'masked_word_reveal_block'
  | 'device_frame_wrapped_headline';

export const MOTION_LAYOUT_ARCHETYPES: readonly MotionLayoutArchetype[] = [
  'full_bleed_kinetic_headline',
  'split_text_floating_card',
  'three_stacked_cards',
  'big_stat_number_label',
  'masked_word_reveal_block',
  'device_frame_wrapped_headline',
] as const;

export type MotionPaletteSource =
  | 'screenshot_sample'
  | 'screenshot_sampled'
  | 'css_theme'
  | 'brand_match'
  | 'brief_color_cue'
  | 'fallback'
  | 'neutral_ask_user';

export interface MotionScenePalette {
  readonly background: string;
  readonly surface: string;
  readonly primary: string;
  readonly secondary: string;
  readonly accent: string;
  readonly textPrimary: string;
  readonly textMuted: string;
  readonly source?: MotionPaletteSource;
  readonly needsConfirmation?: boolean;
  readonly sourceLabel?: string;
}

export interface MotionSceneStyleSelection {
  readonly layoutArchetype: MotionLayoutArchetype;
  readonly backgroundTreatment: MotionBackgroundTreatment;
  readonly entrancePreset: MotionAnimationPreset;
  readonly emphasisPreset: string;
  readonly ambientPreset: string;
}

export interface BuildProceduralMotionSceneParams {
  readonly sceneId: string;
  readonly sceneNumber: number;
  readonly role: 'opener' | 'demo' | 'accent' | 'end_card';
  readonly durationSec: number;
  readonly width: number;
  readonly height: number;
  readonly sentenceText: string;
  readonly title?: string;
  readonly language?: 'ar' | 'en';
  readonly palette?: Partial<MotionScenePalette>;
  readonly logoUrl?: string;
  readonly layoutArchetype?: MotionLayoutArchetype;
  readonly backgroundTreatment?: MotionBackgroundTreatment;
  readonly prevLayout?: MotionLayoutArchetype | null;
  readonly prevBackground?: MotionBackgroundTreatment | null;
  readonly usedLayouts?: ReadonlySet<MotionLayoutArchetype>;
  readonly layoutUseCounts?: ReadonlyMap<MotionLayoutArchetype, number>;
  readonly usedBackgrounds?: ReadonlySet<MotionBackgroundTreatment>;
}

export interface BuiltProceduralMotionScene {
  readonly document: MotionGraphicsDocument;
  readonly layerCount: number;
  readonly animatedPropertyCount: number;
  readonly palette: MotionScenePalette;
  readonly layoutArchetype: MotionLayoutArchetype;
  readonly backgroundTreatment: MotionBackgroundTreatment;
  readonly entrancePreset: MotionAnimationPreset;
  readonly emphasisPreset: string;
  readonly ambientPreset: string;
  readonly emphasisWord: string;
  readonly paletteSource: MotionPaletteSource;
  readonly needsPaletteConfirmation: boolean;
  readonly badgeCount: number;
}

export interface SceneMotionAuditResult {
  readonly hasAnimatedProperty: boolean;
  readonly animatedPropertyCount: number;
  readonly deltaDetectedAcrossSamples: boolean;
  readonly changedElementIds: string[];
  readonly maxVisualDelta: number;
}

export interface SceneVarietyAuditResult {
  readonly passed: boolean;
  readonly duplicateLayoutPairs: Array<{ sceneA: number; sceneB: number; value: string }>;
  readonly duplicateBackgroundPairs: Array<{ sceneA: number; sceneB: number; value: string }>;
}

const DEFAULT_NEUTRAL_PALETTE: MotionScenePalette = {
  background: '#0F172A',
  surface: '#1E293B',
  primary: '#06B6D4',
  secondary: '#22D3EE',
  accent: '#67E8F9',
  textPrimary: '#F8FAFC',
  textMuted: '#CBD5E1',
  source: 'fallback',
  needsConfirmation: true,
  sourceLabel: 'Neutral fallback (no screenshots or theme CSS supplied)',
};

const BRAND_PALETTE_REGISTRY = PRODUCT_REGISTRY.filter((entry) => Boolean(entry.profile.palette)).map(
  (entry) => ({
    pattern: entry.match,
    label: entry.paletteLabel,
    palette: entry.profile.palette!,
  })
);

const AMBIENT_LABEL_BY_BG: Record<MotionBackgroundTreatment, string> = {
  fine_grid_parallax: 'parallax_grid_drift',
  dot_matrix_sweep: 'diagonal_light_sweep',
  diagonal_hairlines: 'diagonal_beam_drift',
  soft_gradient_mesh: 'radial_mesh_float',
  film_grain_dark: 'grain_light_rays_breathe',
  vignette_spotlight: 'moving_spotlight_cone',
  concentric_rings: 'pulsing_concentric_rings',
  blueprint_coords: 'drifting_blueprint_coords',
};

const ENTRANCE_BY_LAYOUT: Record<MotionLayoutArchetype, MotionAnimationPreset> = {
  full_bleed_kinetic_headline: 'scale_up',
  split_text_floating_card: 'slide_in_right',
  three_stacked_cards: 'slide_in_up',
  big_stat_number_label: 'pop_in',
  masked_word_reveal_block: 'wipe_reveal_left',
  device_frame_wrapped_headline: 'bounce_in',
};

const EMPHASIS_BY_LAYOUT: Record<MotionLayoutArchetype, string> = {
  full_bleed_kinetic_headline: 'scale_pulse_key_word',
  split_text_floating_card: 'highlight_pill_sweep',
  three_stacked_cards: 'sequential_card_beat',
  big_stat_number_label: 'counter_pop_glow_sweep',
  masked_word_reveal_block: 'block_contrast_pulse',
  device_frame_wrapped_headline: 'frame_glow_accent_beat',
};

function sanitizeHex(raw: string | undefined, fallback: string): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed) || /^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = sanitizeHex(hex, '#0EA5E9').replace('#', '');
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean;
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

function darkenOrLiftSurfaceHex(hex: string, lift = 18): string {
  const clean = sanitizeHex(hex, '#0F172A').replace('#', '');
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean;
  const r = Math.min(255, (parseInt(full.slice(0, 2), 16) || 0) + lift);
  const g = Math.min(255, (parseInt(full.slice(2, 4), 16) || 0) + lift);
  const b = Math.min(255, (parseInt(full.slice(4, 6), 16) || 0) + lift + 4);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`.toUpperCase();
}

/**
 * Derives scene colors honestly and records the exact source:
 * 1) Explicit CSS theme / caller override (`css_theme` or caller's explicit source),
 * 2) Actual screenshot-sampled saturated accent cluster (`screenshot_sample`),
 * 3) Explicit color cues named in the brief (`brief_color_cue`),
 * 4) Hardcoded brand or neutral defaults (`fallback` — NEVER `brand_match` without real inputs).
 */
export function resolveMotionScenePalette(
  override?: Partial<MotionScenePalette>,
  fallbackSeed?: string
): MotionScenePalette {
  const seed = (fallbackSeed || '').trim();

  // 1. Explicit non-screenshot caller override (e.g., live site CSS custom properties / user choice)
  if (
    override &&
    override.source &&
    override.source !== 'screenshot_sampled' &&
    override.source !== 'screenshot_sample' &&
    override.source !== 'fallback' &&
    (override.background || override.primary)
  ) {
    const bg = sanitizeHex(override.background, '#0A1228');
    const primary = sanitizeHex(override.primary, '#F5B800');
    const secondary = sanitizeHex(override.secondary, primary);
    const accent = sanitizeHex(override.accent, secondary);
    const surface = sanitizeHex(override.surface, darkenOrLiftSurfaceHex(bg, 16));
    return {
      background: bg,
      surface,
      primary,
      secondary,
      accent,
      textPrimary: sanitizeHex(override.textPrimary, '#F8FAFC'),
      textMuted: sanitizeHex(override.textMuted, '#CBD5E1'),
      source: override.source,
      needsConfirmation: Boolean(override.needsConfirmation),
      sourceLabel: override.sourceLabel || override.source,
    };
  }

  // 2. Real screenshot-sampled palette ALWAYS wins over hardcoded brand fallbacks
  const isScreenshotOverride =
    override &&
    (override.source === 'screenshot_sampled' || override.source === 'screenshot_sample') &&
    Boolean(override.background || override.primary);
  if (isScreenshotOverride) {
    const bg = sanitizeHex(override.background, '#0A1228');
    const rawPrimary = sanitizeHex(override.primary, '#F5B800');
    const pHex = rawPrimary.replace('#', '');
    const pR = parseInt(pHex.length === 3 ? pHex[0] + pHex[0] : pHex.slice(0, 2), 16) || 0;
    const pG = parseInt(pHex.length === 3 ? pHex[1] + pHex[1] : pHex.slice(2, 4), 16) || 0;
    const pB = parseInt(pHex.length === 3 ? pHex[2] + pHex[2] : pHex.slice(4, 6), 16) || 0;
    const pLum = (0.2126 * pR + 0.7152 * pG + 0.0722 * pB) / 255;
    const primary = pLum < 0.2 ? '#F5B800' : rawPrimary;
    const secondary = sanitizeHex(override.secondary, primary);
    const accent = sanitizeHex(override.accent, secondary);
    const surface = sanitizeHex(override.surface, darkenOrLiftSurfaceHex(bg, 16));
    return {
      background: bg,
      surface,
      primary,
      secondary,
      accent,
      textPrimary: sanitizeHex(override.textPrimary, '#F8FAFC'),
      textMuted: sanitizeHex(override.textMuted, '#CBD5E1'),
      source: 'screenshot_sample',
      needsConfirmation: false,
      sourceLabel: override.sourceLabel || 'Sampled from uploaded screenshot accent cluster',
    };
  }

  // 3. Explicit color cue named in brief
  if (/yellow|gold|amber|أصفر|ذهبي/i.test(seed)) {
    return {
      background: '#0A1228',
      surface: '#141E3E',
      primary: '#F5B800',
      secondary: '#FFC107',
      accent: '#FFD54F',
      textPrimary: '#F8FAFC',
      textMuted: '#CBD5E1',
      source: 'brief_color_cue',
      needsConfirmation: false,
      sourceLabel: 'Derived from brief color cue (navy & yellow)',
    };
  }
  if (/purple|violet|بنفسجي|أرجواني|موف/i.test(seed)) {
    return {
      background: '#0C1026',
      surface: '#171C3B',
      primary: '#7C3AED',
      secondary: '#6366F1',
      accent: '#C4B5FD',
      textPrimary: '#F8FAFC',
      textMuted: '#CBD5E1',
      source: 'brief_color_cue',
      needsConfirmation: false,
      sourceLabel: 'Derived from brief color cue (navy & purple)',
    };
  }
  if (/emerald|green|أخضر|زمردي/i.test(seed)) {
    return {
      background: '#061614',
      surface: '#0D2622',
      primary: '#10B981',
      secondary: '#14B8A6',
      accent: '#6EE7B7',
      textPrimary: '#F8FAFC',
      textMuted: '#A7F3D0',
      source: 'brief_color_cue',
      needsConfirmation: false,
      sourceLabel: 'Derived from brief color cue (green)',
    };
  }
  if (/red|crimson|coral|أحمر|قرمزي/i.test(seed)) {
    return {
      background: '#1A0B10',
      surface: '#2A121A',
      primary: '#E11D48',
      secondary: '#FB7185',
      accent: '#FDA4AF',
      textPrimary: '#F8FAFC',
      textMuted: '#FECDD3',
      source: 'brief_color_cue',
      needsConfirmation: false,
      sourceLabel: 'Derived from brief color cue (crimson)',
    };
  }
  if (/blue|cyan|أزرق|سماوي|كحلي/i.test(seed)) {
    return {
      background: '#071426',
      surface: '#102542',
      primary: '#2563EB',
      secondary: '#0EA5E9',
      accent: '#7DD3FC',
      textPrimary: '#F8FAFC',
      textMuted: '#CBD5E1',
      source: 'brief_color_cue',
      needsConfirmation: false,
      sourceLabel: 'Derived from brief color cue (navy & blue)',
    };
  }

  // 4. Hardcoded brand default — honestly labeled "fallback" (NEVER "brand_match" without real input!)
  for (const entry of BRAND_PALETTE_REGISTRY) {
    if (entry.pattern.test(seed)) {
      return {
        ...entry.palette,
        source: 'fallback',
        needsConfirmation: false,
        sourceLabel: `${entry.label} (no screenshot/CSS sampled)`,
      };
    }
  }

  // 5. Generic neutral fallback
  if (override?.background || override?.primary) {
    const bg = sanitizeHex(override.background, DEFAULT_NEUTRAL_PALETTE.background);
    const primary = sanitizeHex(override.primary, DEFAULT_NEUTRAL_PALETTE.primary);
    const secondary = sanitizeHex(override.secondary, primary);
    return {
      background: bg,
      surface: sanitizeHex(override.surface, darkenOrLiftSurfaceHex(bg, 16)),
      primary,
      secondary,
      accent: sanitizeHex(override.accent, secondary),
      textPrimary: sanitizeHex(override.textPrimary, '#F8FAFC'),
      textMuted: sanitizeHex(override.textMuted, '#CBD5E1'),
      source: 'fallback',
      needsConfirmation: true,
      sourceLabel: 'Fallback palette (no screenshot/CSS sampled)',
    };
  }

  return DEFAULT_NEUTRAL_PALETTE;
}

/**
 * Deterministically picks a distinct layout archetype and background treatment
 * for every scene, guaranteeing zero consecutive duplicates and favoring unused styles.
 */
export function selectVariedSceneStyle(params: {
  readonly sceneNumber: number;
  readonly role: 'opener' | 'demo' | 'accent' | 'end_card';
  readonly sentenceText: string;
  readonly preferredLayout?: MotionLayoutArchetype;
  readonly preferredBackground?: MotionBackgroundTreatment;
  readonly prevLayout?: MotionLayoutArchetype | null;
  readonly prevBackground?: MotionBackgroundTreatment | null;
  readonly usedLayouts?: ReadonlySet<MotionLayoutArchetype>;
  readonly layoutUseCounts?: ReadonlyMap<MotionLayoutArchetype, number>;
  readonly usedBackgrounds?: ReadonlySet<MotionBackgroundTreatment>;
  readonly hasMobileScreenshot?: boolean;
}): MotionSceneStyleSelection {
  const {
    sceneNumber,
    role,
    sentenceText,
    prevLayout,
    prevBackground,
    usedLayouts,
    layoutUseCounts,
    usedBackgrounds,
    hasMobileScreenshot = false,
  } = params;
  const isArabic = /[\u0600-\u06FF]/.test(sentenceText);
  const canUseBigStat = extractBigStatToken(sentenceText) !== null;
  const canUseSplitCard = extractDistinctFloatingCardPayload(sentenceText, isArabic) !== null;
  // Rule 1 & 3: NEVER use big_stat_number_label without a real product fact (never scene index "05"!),
  // and NEVER use device_frame_wrapped_headline without a real mobile screenshot (zero skeleton bars!)
  const eligiblePool: MotionLayoutArchetype[] = MOTION_LAYOUT_ARCHETYPES.filter(
    (l): l is MotionLayoutArchetype => {
      if (l === 'split_text_floating_card' && !canUseSplitCard) return false;
      if (l === 'device_frame_wrapped_headline' && !hasMobileScreenshot) return false;
      if (l === 'big_stat_number_label' && !canUseBigStat) return false;
      return true;
    }
  );
  const rawPreferred: MotionLayoutArchetype[] =
    role === 'opener'
      ? ['full_bleed_kinetic_headline', ...eligiblePool]
      : role === 'end_card'
        ? ['masked_word_reveal_block', 'full_bleed_kinetic_headline', ...eligiblePool]
        : canUseBigStat
          ? ['big_stat_number_label', 'three_stacked_cards', ...eligiblePool]
          : eligiblePool;
  const preferredOrder: readonly MotionLayoutArchetype[] = rawPreferred.filter((l) =>
    eligiblePool.includes(l)
  );

  const pickLayout = (): MotionLayoutArchetype => {
    if (
      params.preferredLayout &&
      params.preferredLayout !== prevLayout &&
      eligiblePool.includes(params.preferredLayout)
    ) {
      return params.preferredLayout;
    }
    const idxOffset = Math.max(0, sceneNumber - 1);
    const rotated = [
      ...preferredOrder.filter((l, i) => preferredOrder.indexOf(l) === i),
    ];
    // First prefer unused & != prevLayout
    for (let i = 0; i < rotated.length; i++) {
      const cand = rotated[(i + (i === 0 ? 0 : idxOffset)) % rotated.length];
      if (cand !== prevLayout && !usedLayouts?.has(cand)) return cand;
    }
    // Otherwise pick least-used eligible layout != prevLayout (prevents >2 repeats in 7-8 scene plans!)
    const candidates = rotated.filter((cand) => cand !== prevLayout);
    if (candidates.length > 0 && layoutUseCounts && layoutUseCounts.size > 0) {
      let best = candidates[0];
      let bestCount = layoutUseCounts.get(best) || 0;
      for (const cand of candidates) {
        const cnt = layoutUseCounts.get(cand) || 0;
        if (cnt < bestCount) {
          best = cand;
          bestCount = cnt;
        }
      }
      return best;
    }
    for (let i = 0; i < rotated.length; i++) {
      const cand = rotated[(i + idxOffset) % rotated.length];
      if (cand !== prevLayout) return cand;
    }
    return eligiblePool[(sceneNumber + 1) % eligiblePool.length];
  };

  const pickBackground = (): MotionBackgroundTreatment => {
    if (params.preferredBackground && params.preferredBackground !== prevBackground) {
      return params.preferredBackground;
    }
    const idxOffset = Math.max(0, sceneNumber - 1);
    for (let i = 0; i < MOTION_BACKGROUND_TREATMENTS.length; i++) {
      const cand = MOTION_BACKGROUND_TREATMENTS[(idxOffset + i) % MOTION_BACKGROUND_TREATMENTS.length];
      if (cand !== prevBackground && !usedBackgrounds?.has(cand)) return cand;
    }
    for (let i = 0; i < MOTION_BACKGROUND_TREATMENTS.length; i++) {
      const cand = MOTION_BACKGROUND_TREATMENTS[(idxOffset + i) % MOTION_BACKGROUND_TREATMENTS.length];
      if (cand !== prevBackground) return cand;
    }
    return MOTION_BACKGROUND_TREATMENTS[(sceneNumber + 3) % MOTION_BACKGROUND_TREATMENTS.length];
  };

  const layoutArchetype = pickLayout();
  const backgroundTreatment = pickBackground();
  return {
    layoutArchetype,
    backgroundTreatment,
    entrancePreset: ENTRANCE_BY_LAYOUT[layoutArchetype],
    emphasisPreset: EMPHASIS_BY_LAYOUT[layoutArchetype],
    ambientPreset: AMBIENT_LABEL_BY_BG[backgroundTreatment],
  };
}

/**
 * Verifies no two consecutive scenes share the same layout archetype or background treatment.
 */
export function auditMotionSceneVariety(
  scenes: ReadonlyArray<{
    readonly sceneNumber: number;
    readonly layoutArchetype?: string;
    readonly backgroundTreatment?: string;
  }>
): SceneVarietyAuditResult {
  const duplicateLayoutPairs: Array<{ sceneA: number; sceneB: number; value: string }> = [];
  const duplicateBackgroundPairs: Array<{ sceneA: number; sceneB: number; value: string }> = [];

  for (let i = 1; i < scenes.length; i++) {
    const prev = scenes[i - 1];
    const cur = scenes[i];
    if (prev.layoutArchetype && cur.layoutArchetype && prev.layoutArchetype === cur.layoutArchetype) {
      duplicateLayoutPairs.push({
        sceneA: prev.sceneNumber,
        sceneB: cur.sceneNumber,
        value: cur.layoutArchetype,
      });
    }
    if (
      prev.backgroundTreatment &&
      cur.backgroundTreatment &&
      prev.backgroundTreatment === cur.backgroundTreatment
    ) {
      duplicateBackgroundPairs.push({
        sceneA: prev.sceneNumber,
        sceneB: cur.sceneNumber,
        value: cur.backgroundTreatment,
      });
    }
  }

  return {
    passed: duplicateLayoutPairs.length === 0 && duplicateBackgroundPairs.length === 0,
    duplicateLayoutPairs,
    duplicateBackgroundPairs,
  };
}

function makeDriftKeyframes(
  idPrefix: string,
  durationSec: number,
  from: MotionKeyframe['properties'],
  mid: MotionKeyframe['properties'],
  to: MotionKeyframe['properties']
): MotionKeyframe[] {
  const dur = Math.max(0.5, durationSec);
  return [
    {
      id: `${idPrefix}_kf0`,
      time: 0,
      properties: from,
      easing: 'easeInOutCubic',
      timeSpace: 'scene',
      composeMode: 'override',
    },
    {
      id: `${idPrefix}_kf1`,
      time: Number((dur * 0.5).toFixed(3)),
      properties: mid,
      easing: 'easeInOutCubic',
      timeSpace: 'scene',
      composeMode: 'override',
    },
    {
      id: `${idPrefix}_kf2`,
      time: Number(dur.toFixed(3)),
      properties: to,
      easing: 'easeOutCubic',
      timeSpace: 'scene',
      composeMode: 'override',
    },
  ];
}

function makeEmphasisPulseKeyframes(idPrefix: string, durationSec: number): MotionKeyframe[] {
  const dur = Math.max(0.6, durationSec);
  const peak = Number(Math.min(dur * 0.42, 1.35).toFixed(3));
  const start = Number(Math.max(0.25, peak - 0.22).toFixed(3));
  const settle = Number(Math.min(dur - 0.05, peak + 0.34).toFixed(3));
  return [
    {
      id: `${idPrefix}_emp0`,
      time: start,
      properties: { scaleMultiplier: 1.0, opacityMultiplier: 1.0 },
      easing: 'easeOutQuad',
      timeSpace: 'scene',
      composeMode: 'delta',
    },
    {
      id: `${idPrefix}_emp1`,
      time: peak,
      properties: { scaleMultiplier: 1.09, opacityMultiplier: 1.0 },
      easing: 'easeOutBack',
      timeSpace: 'scene',
      composeMode: 'delta',
    },
    {
      id: `${idPrefix}_emp2`,
      time: settle,
      properties: { scaleMultiplier: 1.0, opacityMultiplier: 1.0 },
      easing: 'easeInOutCubic',
      timeSpace: 'scene',
      composeMode: 'delta',
    },
  ];
}

function pickKeyWord(sentence: string): string {
  const words = sentence
    .replace(/[.!?؟؛،,:—–-]/g, '')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3);
  if (words.length === 0) return '';
  return words[Math.min(words.length - 1, Math.floor(words.length / 2))];
}

function splitSentenceIntoShortPhrases(text: string, maxItems = 3): string[] {
  const byClause = text
    .split(/[،,:؛.!؟—–-]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3);
  if (byClause.length >= maxItems) return byClause.slice(0, maxItems);

  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  if (words.length <= maxItems) {
    const pad = [...words];
    while (pad.length < maxItems) pad.push(pad[pad.length - 1]);
    return pad;
  }

  // Prefer natural break points before Arabic/English conjunctions/prepositions so no card ends on a dangling "مع" or "إلى"
  const breakBefore = new Set(['مع', 'من', 'إلى', 'على', 'في', 'عن', 'حتى', 'أو', 'ثم', 'بين', 'with', 'from', 'to', 'for', 'and', 'or']);
  const danglingTail = new Set(['مع', 'من', 'إلى', 'على', 'في', 'عن', 'و', 'أو', 'ثم', 'ال', 'with', 'from', 'to', 'and', 'or']);
  const out: string[] = [];
  let cursor = 0;
  for (let slot = 0; slot < maxItems; slot++) {
    const remainingSlots = maxItems - slot;
    if (remainingSlots === 1) {
      out.push(words.slice(cursor).join(' '));
      break;
    }
    const remainingWords = words.length - cursor;
    const targetEnd = cursor + Math.max(1, Math.round(remainingWords / remainingSlots));
    let bestEnd = Math.min(words.length - (remainingSlots - 1), Math.max(cursor + 1, targetEnd));
    // Search +/-2 words around targetEnd for a natural boundary (comma end, or breakBefore next word, avoiding dangling tail)
    let bestScore = -999;
    const lo = Math.max(cursor + 1, targetEnd - 2);
    const hi = Math.min(words.length - (remainingSlots - 1), targetEnd + 2);
    for (let cand = lo; cand <= hi; cand++) {
      const prevW = words[cand - 1].replace(/[،,:؛.!؟]/g, '');
      const nextW = words[cand]?.replace(/[،,:؛.!؟]/g, '') || '';
      const hasPunct = /[،,:؛.!؟]$/.test(words[cand - 1]);
      let score = -Math.abs(cand - targetEnd);
      if (hasPunct) score += 6;
      if (breakBefore.has(nextW) || /^و/.test(nextW) && nextW.length >= 3) score += 4;
      if (danglingTail.has(prevW)) score -= 8;
      if (score > bestScore) {
        bestScore = score;
        bestEnd = cand;
      }
    }
    out.push(words.slice(cursor, bestEnd).join(' '));
    cursor = bestEnd;
  }
  while (out.length < maxItems) {
    out.push(out[out.length - 1]);
  }
  return out;
}

/**
 * Resolves a complete, never-truncated badge label for Scene 1.
 * Returns the full brand name if matched, the full title if concise (<=4 words, <=28 chars),
 * or null (omit badge completely rather than shipping a truncated fragment).
 */
export function resolveOpeningBadgeLabel(
  title: string | undefined,
  sentenceText: string,
  isArabic: boolean
): string | null {
  const combined = `${title || ''} ${sentenceText || ''}`;
  const registered = findRegisteredProduct(combined);
  if (registered) {
    return isArabic ? registered.badgeAr : registered.badgeEn;
  }
  const cleanTitle = (title || '').trim();
  if (!cleanTitle) return null;
  const words = cleanTitle.split(/\s+/).filter(Boolean);
  if (words.length >= 1 && words.length <= 4 && cleanTitle.length <= 28) {
    return cleanTitle;
  }
  return null;
}

export interface DistinctFloatingCardPayload {
  readonly value: string;
  readonly label: string;
}

/**
 * Extracts a DISTINCT payload (number, percentage, price, feature badge, or CTA)
 * for split_text_floating_card so it NEVER repeats the headline word-for-word.
 * Returns null if no genuinely distinct payload exists (caller must drop card or switch layout).
 */
export function extractDistinctFloatingCardPayload(
  sentenceText: string,
  isArabic: boolean
): DistinctFloatingCardPayload | null {
  const clean = (sentenceText || '').trim();
  if (!clean) return null;

  // 1. Explicit numeric / percentage / price tokens
  const pctMatch = clean.match(/(\d+(?:[.,]\d+)?\s*%)/);
  if (pctMatch) {
    return {
      value: pctMatch[1].replace(/\s+/g, ''),
      label: isArabic ? 'توفير حصري' : 'SAVINGS',
    };
  }
  const priceMatch = clean.match(/(\d+(?:[.,]\d+)?\s*(?:ج\.م|EGP|\$|USD))/i);
  if (priceMatch) {
    return {
      value: priceMatch[1].trim(),
      label: isArabic ? 'خطة مرنة' : 'FLEXIBLE PLAN',
    };
  }
  if (/عشرين بالمئة|٢٠٪|20 بالمئة/i.test(clean)) {
    return {
      value: '20%',
      label: isArabic ? 'توفير شهري' : 'MONTHLY SAVINGS',
    };
  }
  if (/ثلاثين ثانية|30 ثانية|30s/i.test(clean)) {
    return {
      value: '30s',
      label: isArabic ? 'جاهز للنشر' : 'READY TO POST',
    };
  }
  if (/مجاناً|مجاني|مجانية|\bfree\b/i.test(clean)) {
    return {
      value: isArabic ? 'مجاني' : 'FREE',
      label: isArabic ? 'ابدأ تجربتك' : 'START TODAY',
    };
  }
  if (/الرصيد الموحد|رصيد موحد/i.test(clean)) {
    return {
      value: isArabic ? '1×' : '1×',
      label: isArabic ? 'رصيد موحّد' : 'UNIFIED CREDITS',
    };
  }
  if (/اشترك|ابدأ|جرّب|جرب|\btry\b|\bstart\b|\bsubscribe\b/i.test(clean)) {
    return {
      value: isArabic ? 'ابدأ الآن ←' : 'TRY NOW →',
      label: isArabic ? 'خطة شهرية مرنة' : 'START IN SECONDS',
    };
  }
  return null;
}

/**
 * Picks a meaningful phrase of >= 3 words for legacy callers.
 */
export function pickFloatingCardPhrase(
  sentenceText: string,
  emphasisWord?: string
): string | null {
  const clean = (sentenceText || '').trim();
  if (!clean) return null;
  const clauses = clean
    .split(/[،,:؛.!؟—–-]+/)
    .map((c) => c.trim())
    .filter((c) => c.split(/\s+/).filter(Boolean).length >= 3);
  if (clauses.length > 0) {
    const withEmphasis = emphasisWord
      ? clauses.find((c) => c.includes(emphasisWord))
      : undefined;
    const chosen = withEmphasis || clauses[clauses.length - 1];
    const words = chosen.split(/\s+/).filter(Boolean);
    return words.length <= 7 ? chosen : words.slice(0, 7).join(' ');
  }
  const allWords = clean.split(/\s+/).filter(Boolean);
  if (allWords.length < 3) return null;
  const tailStart = Math.max(0, allWords.length - Math.min(5, allWords.length));
  return allWords.slice(tailStart).join(' ');
}

function trimWords(text: string, maxWords: number): string {
  return text.trim().split(/\s+/).filter(Boolean).slice(0, maxWords).join(' ');
}

/**
 * Extracts a REAL product fact (percentage, price, digit count, or explicit spoken number)
 * for big_stat_number_label. Returns null if no real fact exists — NEVER emits a scene index ("05")!
 */
export function extractBigStatToken(sentence: string): { token: string; label: string } | null {
  const clean = (sentence || '').trim();
  if (!clean) return null;
  const pctMatch = clean.match(/\d+(?:[.,]\d+)?\s*%/);
  if (pctMatch) {
    return { token: pctMatch[0].replace(/\s+/g, ''), label: clean };
  }
  const priceMatch = clean.match(/\d+(?:[.,]\d+)?\s*(?:ج\.م|EGP|\$|USD)/i);
  if (priceMatch) {
    return { token: priceMatch[0].trim(), label: clean };
  }
  const digitMatch = clean.match(/\d+(?:[.,]\d+)?/);
  if (digitMatch) {
    return { token: digitMatch[0], label: clean };
  }
  if (/عشرين\s*بالمئة|عشرون\s*بالمئة|٢٠٪/.test(clean)) {
    return { token: '20%', label: clean };
  }
  if (/ثلاثين\s*ثانية|ثلاثون\s*ثانية|٣٠\s*ثانية/.test(clean)) {
    return { token: '30s', label: clean };
  }
  return null;
}

/**
 * Emits editable background layers for each of the 8 distinct treatments.
 */
function buildBackgroundLayers(params: {
  sceneId: string;
  treatment: MotionBackgroundTreatment;
  palette: MotionScenePalette;
  width: number;
  height: number;
  dur: number;
  unitScale: number;
  sceneNumber: number;
}): { elements: MotionElement[]; backgroundGradient: string } {
  const { sceneId, treatment, palette, width, height, dur, unitScale } = params;
  const elements: MotionElement[] = [];

  // Shared editable base rectangle (subtle breathing scale so even base is alive)
  const bgGradients: Record<MotionBackgroundTreatment, string> = {
    fine_grid_parallax: `linear-gradient(160deg, ${palette.background} 0%, ${palette.surface} 100%)`,
    dot_matrix_sweep: `linear-gradient(145deg, ${palette.background} 0%, #0C1A30 100%)`,
    diagonal_hairlines: `linear-gradient(135deg, ${palette.background} 0%, ${palette.surface} 100%)`,
    soft_gradient_mesh: `radial-gradient(circle at 30% 25%, ${hexToRgba(palette.secondary, 0.12)} 0%, ${palette.background} 72%)`,
    film_grain_dark: `linear-gradient(180deg, #050911 0%, ${palette.background} 60%, #04070D 100%)`,
    vignette_spotlight: `radial-gradient(circle at 50% 35%, ${palette.surface} 0%, #03060C 88%)`,
    concentric_rings: `radial-gradient(circle at 50% 45%, ${hexToRgba(palette.surface, 0.9)} 0%, ${palette.background} 80%)`,
    blueprint_coords: `linear-gradient(180deg, #051326 0%, #091E3A 100%)`,
  };

  const baseBg: MotionElement = {
    id: `${sceneId}_bg_base`,
    name: `Background Base (${treatment})`,
    type: 'shape',
    groupId: 'background',
    groupName: 'Background',
    shapeKind: 'rectangle',
    x: 0,
    y: 0,
    width,
    height,
    coordinateSpace: 'px',
    fillColor: palette.background,
    backgroundColor: palette.background,
    opacity: 1,
    zIndex: 1,
    startTime: 0,
    duration: dur,
    keyframes: makeDriftKeyframes(
      `${sceneId}_bgbase`,
      dur,
      { scale: 1.0, opacity: 0.98 },
      { scale: 1.03, opacity: 1.0 },
      { scale: 1.05, opacity: 0.99 }
    ),
  };
  (baseBg as { background?: string }).background = bgGradients[treatment];
  elements.push(baseBg);

  if (treatment === 'fine_grid_parallax') {
    // Soft ambient radial depth behind the crisp parallax grid so it never flattens out
    const glowSz = Math.round(Math.min(width, height) * 0.85);
    elements.push({
      id: `${sceneId}_bg_grid_glow`,
      name: 'Grid Ambient Depth Glow',
      type: 'shape',
      groupId: 'background',
      groupName: 'Background Grid',
      shapeKind: 'circle',
      x: Math.round(width * 0.1),
      y: Math.round(height * 0.08),
      width: glowSz,
      height: glowSz,
      coordinateSpace: 'px',
      fillColor: hexToRgba(palette.secondary, 0.28),
      backgroundColor: hexToRgba(palette.secondary, 0.28),
      filter: 'blur(90px)',
      opacity: 0.95,
      zIndex: 2,
      startTime: 0,
      duration: dur,
      keyframes: makeDriftKeyframes(
        `${sceneId}_gglow`,
        dur,
        { dx: -40 * unitScale, dy: -20 * unitScale, scale: 0.95 },
        { dx: 30 * unitScale, dy: 40 * unitScale, scale: 1.08 },
        { dx: 60 * unitScale, dy: 20 * unitScale, scale: 1.0 }
      ),
    });
    const vCount = 5;
    for (let i = 1; i <= vCount; i++) {
      const lx = Math.round((width / (vCount + 1)) * i);
      elements.push({
        id: `${sceneId}_bg_grid_v_${i}`,
        name: `Grid Vertical Line ${i}`,
        type: 'shape',
        groupId: 'background',
        groupName: 'Background Grid',
        shapeKind: 'rectangle',
        x: lx,
        y: -40,
        width: 3,
        height: height + 80,
        coordinateSpace: 'px',
        fillColor: hexToRgba(palette.secondary, 0.34),
        backgroundColor: hexToRgba(palette.secondary, 0.34),
        opacity: 0.9,
        zIndex: 3,
        startTime: 0,
        duration: dur,
        keyframes: makeDriftKeyframes(
          `${sceneId}_gv_${i}`,
          dur,
          { dx: -16 * unitScale },
          { dx: 12 * unitScale },
          { dx: 28 * unitScale }
        ),
      });
    }
    const hCount = 6;
    for (let j = 1; j <= hCount; j++) {
      const ly = Math.round((height / (hCount + 1)) * j);
      elements.push({
        id: `${sceneId}_bg_grid_h_${j}`,
        name: `Grid Horizontal Line ${j}`,
        type: 'shape',
        groupId: 'background',
        groupName: 'Background Grid',
        shapeKind: 'rectangle',
        x: -40,
        y: ly,
        width: width + 80,
        height: 3,
        coordinateSpace: 'px',
        fillColor: hexToRgba(j % 2 === 0 ? palette.primary : palette.secondary, 0.28),
        backgroundColor: hexToRgba(j % 2 === 0 ? palette.primary : palette.secondary, 0.28),
        opacity: 0.92,
        zIndex: 3,
        startTime: 0,
        duration: dur,
        keyframes: makeDriftKeyframes(
          `${sceneId}_gh_${j}`,
          dur,
          { dy: -12 * unitScale },
          { dy: 16 * unitScale },
          { dy: 30 * unitScale }
        ),
      });
    }
  } else if (treatment === 'dot_matrix_sweep') {
    const cols = 4;
    const rows = 5;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const dx = Math.round(width * (0.14 + (c / (cols - 1)) * 0.72));
        const dy = Math.round(height * (0.12 + (r / (rows - 1)) * 0.62));
        const sz = Math.max(8, Math.round(10 * unitScale));
        elements.push({
          id: `${sceneId}_bg_dot_${r}_${c}`,
          name: `Matrix Dot ${r + 1}-${c + 1}`,
          type: 'shape',
          groupId: 'background',
          groupName: 'Dot Matrix',
          shapeKind: 'circle',
          x: dx,
          y: dy,
          width: sz,
          height: sz,
          coordinateSpace: 'px',
          fillColor: (r + c) % 3 === 0 ? palette.primary : palette.accent,
          backgroundColor: (r + c) % 3 === 0 ? palette.primary : palette.accent,
          opacity: 0.36,
          zIndex: 2,
          startTime: 0,
          duration: dur,
          keyframes: makeDriftKeyframes(
            `${sceneId}_dm_${r}_${c}`,
            dur,
            { opacity: 0.18, scale: 0.8 },
            { opacity: 0.68, scale: 1.25 },
            { opacity: 0.25, scale: 0.9 }
          ),
        });
      }
    }
    // Sweeping translucent light bar across matrix
    const beamW = Math.round(width * 0.26);
    elements.push({
      id: `${sceneId}_bg_light_sweep`,
      name: 'Light Sweep Beam',
      type: 'shape',
      groupId: 'background',
      groupName: 'Dot Matrix',
      shapeKind: 'rectangle',
      x: -beamW,
      y: Math.round(-height * 0.2),
      width: beamW,
      height: Math.round(height * 1.4),
      rotation: -20,
      coordinateSpace: 'px',
      fillColor: hexToRgba(palette.primary, 0.12),
      backgroundColor: hexToRgba(palette.primary, 0.12),
      opacity: 0.85,
      zIndex: 3,
      startTime: 0,
      duration: dur,
      keyframes: makeDriftKeyframes(
        `${sceneId}_sweep`,
        dur,
        { dx: 0, opacity: 0.55 },
        { dx: width * 0.72, opacity: 0.95 },
        { dx: width * 1.48, opacity: 0.4 }
      ),
    });
  } else if (treatment === 'diagonal_hairlines') {
    const beamCount = 6;
    for (let i = 0; i < beamCount; i++) {
      const thick = i % 2 === 0 ? 3 : 6;
      elements.push({
        id: `${sceneId}_bg_diag_${i + 1}`,
        name: `Diagonal Hairline ${i + 1}`,
        type: 'shape',
        groupId: 'background',
        groupName: 'Diagonal Hairlines',
        shapeKind: 'rectangle',
        x: Math.round(-width * 0.3 + i * (width * 0.24)),
        y: Math.round(-height * 0.25),
        width: thick,
        height: Math.round(height * 1.55),
        rotation: 28,
        coordinateSpace: 'px',
        fillColor: hexToRgba(i % 2 === 0 ? palette.accent : palette.primary, i % 3 === 0 ? 0.32 : 0.16),
        backgroundColor: hexToRgba(i % 2 === 0 ? palette.accent : palette.primary, i % 3 === 0 ? 0.32 : 0.16),
        opacity: 0.9,
        zIndex: 2,
        startTime: 0,
        duration: dur,
        keyframes: makeDriftKeyframes(
          `${sceneId}_dg_${i + 1}`,
          dur,
          { dx: -40 * unitScale, dy: -20 * unitScale },
          { dx: 24 * unitScale, dy: 28 * unitScale },
          { dx: 64 * unitScale, dy: 52 * unitScale }
        ),
      });
    }
  } else if (treatment === 'soft_gradient_mesh') {
    // True feathered radial falloff (filter: blur triggers Canvas 2D createRadialGradient!)
    const meshSpecs = [
      { id: 'mesh_1', x: -0.15, y: 0.02, sz: 0.85, col: palette.primary, alpha: 0.13, dx: 90, dy: 65 },
      { id: 'mesh_2', x: 0.32, y: 0.28, sz: 0.88, col: palette.secondary, alpha: 0.12, dx: -75, dy: -45 },
      { id: 'mesh_3', x: 0.06, y: 0.54, sz: 0.80, col: palette.accent, alpha: 0.09, dx: 55, dy: -70 },
    ];
    meshSpecs.forEach((m, idx) => {
      const sz = Math.round(Math.max(width, height) * 0.56 * m.sz);
      elements.push({
        id: `${sceneId}_bg_${m.id}`,
        name: `Gradient Mesh Orb ${idx + 1}`,
        type: 'shape',
        groupId: 'background',
        groupName: 'Gradient Mesh',
        shapeKind: 'circle',
        x: Math.round(width * m.x),
        y: Math.round(height * m.y),
        width: sz,
        height: sz,
        coordinateSpace: 'px',
        fillColor: hexToRgba(m.col, m.alpha),
        backgroundColor: hexToRgba(m.col, m.alpha),
        filter: 'blur(90px)',
        opacity: 0.95,
        zIndex: 2 + idx,
        startTime: 0,
        duration: dur,
        keyframes: makeDriftKeyframes(
          `${sceneId}_${m.id}`,
          dur,
          { dx: 0, dy: 0, scale: 0.92 },
          { dx: m.dx * unitScale, dy: m.dy * unitScale, scale: 1.12 },
          { dx: m.dx * 0.4 * unitScale, dy: m.dy * 1.1 * unitScale, scale: 1.0 }
        ),
      });
    });
  } else if (treatment === 'film_grain_dark') {
    // Procedural light rays + scattered film-grain dust flecks + editorial frame rules
    elements.push({
      id: `${sceneId}_bg_light_rays`,
      name: 'Volumetric Light Rays',
      type: 'procedural_fx',
      fxKind: 'volumetric_light_rays',
      fxConfig: { primaryColor: palette.primary, secondaryColor: palette.secondary, intensity: 0.45 },
      groupId: 'background',
      groupName: 'Film Grain & Rays',
      x: 0,
      y: 0,
      width,
      height,
      coordinateSpace: 'px',
      opacity: 0.34,
      zIndex: 2,
      startTime: 0,
      duration: dur,
    });
    const grainSpots = [
      [0.12, 0.14, 6], [0.81, 0.19, 8], [0.28, 0.33, 5], [0.69, 0.41, 7],
      [0.19, 0.57, 6], [0.86, 0.62, 5], [0.44, 0.24, 5], [0.58, 0.69, 7],
    ];
    grainSpots.forEach(([gx, gy, gs], idx) => {
      elements.push({
        id: `${sceneId}_bg_grain_${idx + 1}`,
        name: `Film Grain Speck ${idx + 1}`,
        type: 'shape',
        groupId: 'background',
        groupName: 'Film Grain & Rays',
        shapeKind: 'circle',
        x: Math.round(width * gx),
        y: Math.round(height * gy),
        width: Math.max(4, Math.round(gs * unitScale)),
        height: Math.max(4, Math.round(gs * unitScale)),
        coordinateSpace: 'px',
        fillColor: hexToRgba(palette.textPrimary, 0.28),
        backgroundColor: hexToRgba(palette.textPrimary, 0.28),
        opacity: 0.5,
        zIndex: 3,
        startTime: 0,
        duration: dur,
        keyframes: makeDriftKeyframes(
          `${sceneId}_gr_${idx + 1}`,
          dur,
          { dx: 0, dy: 0, opacity: 0.2 },
          { dx: (idx % 2 === 0 ? 18 : -16) * unitScale, dy: -28 * unitScale, opacity: 0.7 },
          { dx: (idx % 2 === 0 ? -12 : 14) * unitScale, dy: -52 * unitScale, opacity: 0.3 }
        ),
      });
    });
    // Editorial hairline border frame
    elements.push({
      id: `${sceneId}_bg_film_frame`,
      name: 'Editorial Frame Border',
      type: 'shape',
      groupId: 'background',
      groupName: 'Film Grain & Rays',
      shapeKind: 'rectangle',
      x: Math.round(width * 0.04),
      y: Math.round(height * 0.03),
      width: Math.round(width * 0.92),
      height: Math.round(height * 0.94),
      borderRadius: Math.round(16 * unitScale),
      coordinateSpace: 'px',
      fillColor: 'transparent',
      backgroundColor: 'transparent',
      borderColor: hexToRgba(palette.textMuted, 0.22),
      borderWidth: 2,
      opacity: 0.9,
      zIndex: 3,
      startTime: 0,
      duration: dur,
    });
  } else if (treatment === 'vignette_spotlight') {
    const spotSz = Math.round(Math.max(width, height) * 0.68);
    elements.push({
      id: `${sceneId}_bg_spotlight`,
      name: 'Moving Spotlight Cone',
      type: 'shape',
      groupId: 'background',
      groupName: 'Spotlight',
      shapeKind: 'circle',
      x: Math.round(-spotSz * 0.22),
      y: Math.round(-spotSz * 0.14),
      width: spotSz,
      height: spotSz,
      coordinateSpace: 'px',
      fillColor: hexToRgba(palette.primary, 0.34),
      backgroundColor: hexToRgba(palette.primary, 0.34),
      filter: 'blur(100px)',
      opacity: 0.92,
      zIndex: 2,
      startTime: 0,
      duration: dur,
      keyframes: makeDriftKeyframes(
        `${sceneId}_spot`,
        dur,
        { dx: 0, dy: 0, scale: 0.92 },
        { dx: width * 0.36, dy: height * 0.14, scale: 1.12 },
        { dx: width * 0.68, dy: height * 0.26, scale: 0.98 }
      ),
    });
    // Subtle dark outer vignette frame ring
    elements.push({
      id: `${sceneId}_bg_vignette_rim`,
      name: 'Vignette Rim',
      type: 'shape',
      groupId: 'background',
      groupName: 'Spotlight',
      shapeKind: 'rectangle',
      x: 0,
      y: 0,
      width,
      height,
      coordinateSpace: 'px',
      fillColor: 'transparent',
      backgroundColor: 'transparent',
      borderColor: 'rgba(0, 0, 0, 0.55)',
      borderWidth: Math.round(64 * unitScale),
      opacity: 0.85,
      zIndex: 3,
      startTime: 0,
      duration: dur,
    });
  } else if (treatment === 'concentric_rings') {
    const ringSizes = [0.34, 0.56, 0.8, 1.06];
    ringSizes.forEach((factor, idx) => {
      const sz = Math.round(Math.min(width, height) * factor);
      elements.push({
        id: `${sceneId}_bg_ring_${idx + 1}`,
        name: `Concentric Ring ${idx + 1}`,
        type: 'shape',
        groupId: 'background',
        groupName: 'Concentric Rings',
        shapeKind: 'circle',
        x: Math.round((width - sz) / 2),
        y: Math.round(height * 0.38 - sz / 2),
        width: sz,
        height: sz,
        coordinateSpace: 'px',
        fillColor: 'transparent',
        backgroundColor: 'transparent',
        borderColor: hexToRgba(idx % 2 === 0 ? palette.primary : palette.secondary, 0.32 - idx * 0.04),
        borderWidth: idx === 0 ? 3 : 2,
        opacity: 0.95,
        zIndex: 2,
        startTime: 0,
        duration: dur,
        keyframes: makeDriftKeyframes(
          `${sceneId}_rg_${idx + 1}`,
          dur,
          { scale: 0.92 + idx * 0.02, opacity: 0.55 },
          { scale: 1.08 + idx * 0.03, opacity: 0.98 },
          { scale: 1.18 + idx * 0.02, opacity: 0.48 }
        ),
      });
    });
  } else {
    // blueprint_coords
    for (let i = 1; i <= 4; i++) {
      elements.push({
        id: `${sceneId}_bg_bp_v_${i}`,
        name: `Blueprint Line V${i}`,
        type: 'shape',
        groupId: 'background',
        groupName: 'Blueprint Grid',
        shapeKind: 'rectangle',
        x: Math.round((width / 5) * i),
        y: 0,
        width: 1.5,
        height,
        coordinateSpace: 'px',
        fillColor: hexToRgba(palette.accent, 0.2),
        backgroundColor: hexToRgba(palette.accent, 0.2),
        opacity: 0.9,
        zIndex: 2,
        startTime: 0,
        duration: dur,
        keyframes: makeDriftKeyframes(
          `${sceneId}_bpv_${i}`,
          dur,
          { dx: -10 * unitScale },
          { dx: 12 * unitScale },
          { dx: 24 * unitScale }
        ),
      });
    }
    for (let j = 1; j <= 5; j++) {
      elements.push({
        id: `${sceneId}_bg_bp_h_${j}`,
        name: `Blueprint Line H${j}`,
        type: 'shape',
        groupId: 'background',
        groupName: 'Blueprint Grid',
        shapeKind: 'rectangle',
        x: 0,
        y: Math.round((height / 6) * j),
        width,
        height: 1.5,
        coordinateSpace: 'px',
        fillColor: hexToRgba(palette.accent, 0.18),
        backgroundColor: hexToRgba(palette.accent, 0.18),
        opacity: 0.9,
        zIndex: 2,
        startTime: 0,
        duration: dur,
        keyframes: makeDriftKeyframes(
          `${sceneId}_bph_${j}`,
          dur,
          { dy: -8 * unitScale },
          { dy: 14 * unitScale },
          { dy: 26 * unitScale }
        ),
      });
    }
    const coordLabels = [
      { txt: `X:${width} Y:0180`, x: Math.round(width * 0.06), y: Math.round(height * 0.045), dx: 36 },
      { txt: `GRID 0${params.sceneNumber} · 1.0X`, x: Math.round(width * 0.62), y: Math.round(height * 0.045), dx: -32 },
      { txt: `SAFE 92% · FPS 30`, x: Math.round(width * 0.06), y: Math.round(height * 0.72), dx: 28 },
    ];
    coordLabels.forEach((c, idx) => {
      elements.push({
        id: `${sceneId}_bg_bp_coord_${idx + 1}`,
        name: `Blueprint Coord ${idx + 1}`,
        type: 'text',
        groupId: 'background',
        groupName: 'Blueprint Grid',
        x: c.x,
        y: c.y,
        width: Math.round(width * 0.34),
        height: Math.round(36 * unitScale),
        coordinateSpace: 'px',
        text: c.txt,
        content: c.txt,
        fontFamily: 'JetBrains Mono, monospace',
        fontSize: Math.max(18, Math.round(20 * unitScale)),
        fontWeight: 600,
        color: hexToRgba(palette.accent, 0.65),
        textColor: hexToRgba(palette.accent, 0.65),
        textAlign: idx === 1 ? 'right' : 'left',
        direction: 'ltr',
        opacity: 0.78,
        zIndex: 3,
        startTime: 0,
        duration: dur,
        keyframes: makeDriftKeyframes(
          `${sceneId}_bpc_${idx + 1}`,
          dur,
          { dx: 0 },
          { dx: c.dx * unitScale },
          { dx: c.dx * 1.4 * unitScale }
        ),
      });
    });
  }

  return { elements, backgroundGradient: bgGradients[treatment] };
}

/**
 * Emits editable foreground layout layers for each of the 6 distinct archetypes.
 */
function buildLayoutLayers(params: {
  sceneId: string;
  sceneNumber: number;
  archetype: MotionLayoutArchetype;
  role: 'opener' | 'demo' | 'accent' | 'end_card';
  palette: MotionScenePalette;
  width: number;
  height: number;
  dur: number;
  unitScale: number;
  isPortrait: boolean;
  direction: 'rtl' | 'ltr';
  isArabic: boolean;
  fontFamily: string;
  sentenceText: string;
  title?: string;
  emphasisWord: string;
  entrancePreset: MotionAnimationPreset;
  logoUrl?: string;
}): MotionElement[] {
  const {
    sceneId,
    sceneNumber,
    archetype,
    role,
    palette,
    width,
    height,
    dur,
    unitScale,
    isPortrait,
    direction,
    isArabic,
    fontFamily,
    sentenceText,
    title,
    emphasisWord,
    entrancePreset,
    logoUrl,
  } = params;

  const elements: MotionElement[] = [];
  const isFirstScene = sceneNumber === 1;
  const sideMargin = Math.round(width * 0.075);
  const contentW = width - sideMargin * 2;
  const minFloor = computeMinimumReadableTextPx(height);
  const stageTopY = Math.round(height * (isPortrait ? 0.14 : 0.12));
  const stageBottomY = Math.round(height * (isPortrait ? 0.84 : 0.82));
  const stageH = stageBottomY - stageTopY;
  const highlightWords = emphasisWord ? [emphasisWord] : [];

  // Rule 3: Show the opening eyebrow badge ONCE on Scene 1 ONLY across all archetypes — complete brand/title string or omit completely
  if (isFirstScene) {
    const firstBadgeLabel = resolveOpeningBadgeLabel(title, sentenceText, isArabic);
    if (firstBadgeLabel) {
      const bW = Math.min(contentW, Math.round((isPortrait ? 420 : 360) * unitScale));
      const bH = Math.round((isPortrait ? 58 : 50) * unitScale);
      elements.push({
        id: `${sceneId}_opening_badge`,
        name: 'Opening Scene Badge',
        type: 'badge',
        groupId: 'typography',
        groupName: 'Typography',
        x: Math.round((width - bW) / 2),
        y: Math.round(height * (isPortrait ? 0.07 : 0.06)),
        width: bW,
        height: bH,
        coordinateSpace: 'px',
        text: firstBadgeLabel,
        content: firstBadgeLabel,
        fontFamily,
        fontSize: Math.max(22, Math.round(28 * unitScale)),
        fontWeight: 700,
        color: palette.textPrimary,
        textColor: palette.textPrimary,
        backgroundColor: palette.primary,
        fillColor: palette.primary,
        borderRadius: Math.round(bH / 2),
        textAlign: 'center',
        direction,
        letterSpacing: 0,
        zIndex: 14,
        startTime: 0,
        duration: dur,
        animations: [
          {
            id: `${sceneId}_ob_in`,
            type: 'entrance',
            preset: 'pop_in',
            startTime: 0,
            duration: Math.min(0.45, dur * 0.35),
            easing: 'easeOutBack',
            params: { scaleStart: 0.8, scaleEnd: 1.0, initialOpacity: 0.92 },
          },
        ],
      });
    }
  }

  const eyebrowLabel =
    role === 'end_card'
      ? isArabic
        ? 'ابدأ اليوم'
        : 'GET STARTED'
      : title
        ? trimWords(title, 4)
        : '';

  // Dedicated commercial CTA end card on final scene (brand name + headline + pill button + domain)
  if (role === 'end_card') {
    const brandName =
      resolveOpeningBadgeLabel(title, sentenceText, isArabic) ||
      (title || '').trim() ||
      (isArabic ? 'ابدأ الآن' : 'Get Started');
    const brandCtx = `${title || ''} ${sentenceText || ''}`;
    const registeredEnd = findRegisteredProduct(brandCtx);
    const domainLabel = registeredEnd?.profile.domain || '';
    const ctaBtnText = isArabic ? 'ابدأ مجاناً ←' : 'Start Free →';

    elements.push({
      id: `${sceneId}_cta_brand_eyebrow`,
      name: 'CTA Brand Name',
      type: 'text',
      groupId: 'typography',
      groupName: 'CTA End Card',
      x: sideMargin,
      y: Math.round(height * 0.32),
      width: contentW,
      height: Math.round(70 * unitScale),
      coordinateSpace: 'px',
      text: brandName,
      content: brandName,
      fontFamily,
      fontSize: Math.max(36, Math.round(48 * unitScale)),
      fontWeight: 800,
      color: palette.accent,
      textColor: palette.accent,
      textAlign: 'center',
      direction,
      zIndex: 12,
      startTime: 0,
      duration: dur,
      animations: [
        {
          id: `${sceneId}_cta_eb_in`,
          type: 'entrance',
          preset: 'fade_in',
          startTime: 0,
          duration: Math.min(0.4, dur * 0.25),
          easing: 'easeOutCubic',
          params: { initialOpacity: 0.85 },
        },
      ],
    });

    const ctaHeadlineRaw = sentenceText.trim();
    const ctaHeadline = (() => {
      if (!ctaHeadlineRaw || ctaHeadlineRaw.includes('\n')) return ctaHeadlineRaw;
      const words = ctaHeadlineRaw.replace(/\s+/g, ' ').split(' ');
      if (words.length < 4 || ctaHeadlineRaw.length <= 18) return ctaHeadlineRaw;
      let bestIdx = Math.floor(words.length / 2);
      let bestDiff = Number.POSITIVE_INFINITY;
      for (let k = 2; k <= words.length - 2; k++) {
        const l1 = words.slice(0, k).join(' ');
        const l2 = words.slice(k).join(' ');
        const diff = Math.abs(l1.length - l2.length);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestIdx = k;
        }
      }
      return `${words.slice(0, bestIdx).join(' ')}\n${words.slice(bestIdx).join(' ')}`;
    })();

    elements.push({
      id: `${sceneId}_cta_headline`,
      name: 'CTA Headline',
      type: 'text',
      groupId: 'typography',
      groupName: 'CTA End Card',
      x: sideMargin,
      y: Math.round(height * 0.41),
      width: contentW,
      height: Math.round(height * 0.22),
      coordinateSpace: 'px',
      text: ctaHeadline,
      content: ctaHeadline,
      fontFamily,
      fontSize: Math.max(minFloor - 2, Math.round((isPortrait ? 78 : 64) * unitScale)),
      fontWeight: 900,
      color: palette.textPrimary,
      textColor: palette.textPrimary,
      textAlign: 'center',
      direction,
      lineHeight: 1.28,
      zIndex: 12,
      startTime: 0,
      duration: dur,
      keyframes: makeEmphasisPulseKeyframes(`${sceneId}_ctahl`, dur),
    });

    const btnW = Math.round(Math.min(contentW * 0.78, (isPortrait ? 600 : 480) * unitScale));
    const btnH = Math.round((isPortrait ? 124 : 104) * unitScale);
    const btnX = Math.round((width - btnW) / 2);
    const btnY = Math.round(height * 0.65);
    const btnId = `${sceneId}_cta_button`;

    elements.push({
      id: btnId,
      name: 'CTA Action Button',
      type: 'card',
      groupId: 'diagram',
      groupName: 'CTA End Card',
      x: btnX,
      y: btnY,
      width: btnW,
      height: btnH,
      coordinateSpace: 'px',
      backgroundColor: palette.primary,
      fillColor: palette.primary,
      borderColor: palette.accent,
      borderWidth: 2,
      borderRadius: Math.round(btnH / 2),
      boxShadow: `0 18px 50px ${hexToRgba(palette.primary, 0.45)}`,
      opacity: 1,
      zIndex: 11,
      startTime: 0.1,
      duration: Math.max(0.4, dur - 0.1),
      animations: [
        {
          id: `${btnId}_in`,
          type: 'entrance',
          preset: 'pop_in',
          startTime: 0.1,
          duration: Math.min(0.5, dur * 0.3),
          easing: 'easeOutBack',
          params: { scaleStart: 0.82, scaleEnd: 1.0, initialOpacity: 0.9 },
        },
      ],
      keyframes: makeEmphasisPulseKeyframes(`${sceneId}_ctabtn`, dur),
    });

    elements.push({
      id: `${btnId}_label`,
      name: 'CTA Button Label',
      type: 'text',
      groupId: 'typography',
      groupName: 'CTA End Card',
      parentId: btnId,
      x: btnX + 20,
      y: btnY + Math.round(btnH * 0.2),
      width: btnW - 40,
      height: Math.round(btnH * 0.6),
      coordinateSpace: 'px',
      text: ctaBtnText,
      content: ctaBtnText,
      fontFamily,
      fontSize: Math.max(40, Math.round((isPortrait ? 52 : 42) * unitScale)),
      fontWeight: 900,
      color: '#FFFFFF',
      textColor: '#FFFFFF',
      textAlign: 'center',
      direction,
      zIndex: 13,
      startTime: 0.1,
      duration: Math.max(0.4, dur - 0.1),
    });

    if (domainLabel) {
      elements.push({
        id: `${sceneId}_cta_domain`,
        name: 'CTA Website Domain',
        type: 'text',
        groupId: 'typography',
        groupName: 'CTA End Card',
        x: sideMargin,
        y: btnY + btnH + Math.round(42 * unitScale),
        width: contentW,
        height: Math.round(58 * unitScale),
        coordinateSpace: 'px',
        text: domainLabel,
        content: domainLabel,
        fontFamily: 'Space Grotesk, Inter, sans-serif',
        fontSize: Math.max(30, Math.round(40 * unitScale)),
        fontWeight: 700,
        color: palette.accent,
        textColor: palette.accent,
        textAlign: 'center',
        direction: 'ltr',
        letterSpacing: 1.5,
        zIndex: 12,
        startTime: 0.18,
        duration: Math.max(0.4, dur - 0.18),
      });
    }

    return elements;
  }

  if (archetype === 'full_bleed_kinetic_headline') {
    // Commanding optical-center kinetic headline + accent bar + brand lockup filling the frame (NEVER render scene index "01")
    const fullHook = sentenceText.trim();
    const isShortHook = fullHook.length <= 44;
    const hookFontSize = Math.max(
      minFloor + 6,
      Math.round(
        (isPortrait ? (fullHook.length > 68 ? 74 : isShortHook ? 112 : 94) : 78) * unitScale
      )
    );
    elements.push({
      id: `${sceneId}_hero_statement`,
      name: 'Kinetic Full-Bleed Headline',
      type: 'text',
      groupId: 'typography',
      groupName: 'Typography',
      x: Math.round(width * 0.06),
      y: Math.round(isPortrait ? height * 0.28 : height * 0.24),
      width: Math.round(width * 0.88),
      height: Math.round(isPortrait ? height * 0.30 : height * 0.36),
      coordinateSpace: 'px',
      text: fullHook,
      content: fullHook,
      fontFamily,
      fontSize: hookFontSize,
      fontWeight: 900,
      color: palette.textPrimary,
      textColor: palette.textPrimary,
      textAlign: 'center',
      direction,
      letterSpacing: 0,
      lineHeight: 1.24,
      highlightWords,
      highlightColor: palette.primary,
      opacity: 1,
      zIndex: 12,
      startTime: 0,
      duration: dur,
      animations: [
        {
          id: `${sceneId}_hero_in`,
          type: 'entrance',
          preset: entrancePreset,
          startTime: 0,
          duration: Math.min(0.6, dur * 0.35),
          easing: 'easeOutExpo',
          params: { scaleStart: 0.88, scaleEnd: 1.0, initialOpacity: 0.92 },
        },
      ],
      keyframes: makeEmphasisPulseKeyframes(`${sceneId}_hero`, dur),
    });

    elements.push({
      id: `${sceneId}_underline_sweep`,
      name: 'Kinetic Underline Sweep',
      type: 'shape',
      groupId: 'diagram',
      groupName: 'Accent',
      shapeKind: 'pill',
      x: Math.round(width * 0.22),
      y: Math.round(isPortrait ? height * 0.61 : height * 0.64),
      width: Math.round(width * 0.56),
      height: Math.max(16, Math.round(20 * unitScale)),
      coordinateSpace: 'px',
      fillColor: palette.primary,
      backgroundColor: palette.primary,
      opacity: 1,
      zIndex: 11,
      startTime: 0.12,
      duration: Math.max(0.4, dur - 0.12),
      keyframes: makeDriftKeyframes(
        `${sceneId}_ul`,
        dur,
        { scaleX: 0.18, opacity: 0.7 },
        { scaleX: 1.0, opacity: 1.0 },
        { scaleX: 0.96, opacity: 0.95 }
      ),
    });

    // Bring brand lockup directly below the headline + sweep so the lower third is anchored and fills the frame
    const brandLockupCtx = `${title || ''} ${sentenceText || ''}`;
    const registeredOpener = findRegisteredProduct(brandLockupCtx);
    const lockupBrand =
      resolveOpeningBadgeLabel(title, sentenceText, isArabic) ||
      (title || '').trim() ||
      '';
    const lockupDomain = registeredOpener?.profile.domain || '';
    elements.push({
      id: `${sceneId}_opener_lockup_brand`,
      name: 'Opener Brand Lockup',
      type: 'text',
      groupId: 'brand',
      groupName: 'Brand Lockup',
      x: sideMargin,
      y: Math.round(isPortrait ? height * 0.665 : height * 0.71),
      width: contentW,
      height: Math.round((isPortrait ? 90 : 66) * unitScale),
      coordinateSpace: 'px',
      text: lockupBrand,
      content: lockupBrand,
      fontFamily,
      fontSize: Math.max(44, Math.round((isPortrait ? 64 : 46) * unitScale)),
      fontWeight: 900,
      color: palette.accent,
      textColor: palette.accent,
      textAlign: 'center',
      direction,
      opacity: 1,
      zIndex: 12,
      startTime: 0.16,
      duration: Math.max(0.4, dur - 0.16),
      animations: [
        {
          id: `${sceneId}_lockup_in`,
          type: 'entrance',
          preset: 'slide_in_up',
          startTime: 0.16,
          duration: Math.min(0.45, dur * 0.3),
          easing: 'easeOutCubic',
          params: { distance: 28 * unitScale, initialOpacity: 0.85 },
        },
      ],
    });
    if (lockupDomain) {
      elements.push({
        id: `${sceneId}_opener_lockup_domain`,
        name: 'Opener Domain Lockup',
        type: 'text',
        groupId: 'brand',
        groupName: 'Brand Lockup',
        x: sideMargin,
        y: Math.round(isPortrait ? height * 0.735 : height * 0.79),
        width: contentW,
        height: Math.round(52 * unitScale),
        coordinateSpace: 'px',
        text: lockupDomain,
        content: lockupDomain,
        fontFamily: 'Space Grotesk, Inter, sans-serif',
        fontSize: Math.max(30, Math.round(38 * unitScale)),
        fontWeight: 700,
        color: hexToRgba(palette.textPrimary, 0.78),
        textColor: hexToRgba(palette.textPrimary, 0.78),
        textAlign: 'center',
        direction: 'ltr',
        letterSpacing: 2,
        zIndex: 12,
        startTime: 0.22,
        duration: Math.max(0.4, dur - 0.22),
      });
    }
  } else if (archetype === 'split_text_floating_card') {
    const leadW = isPortrait ? contentW : Math.round(contentW * 0.5);
    const stages = splitSentenceIntoShortPhrases(sentenceText.trim(), 3);
    const isLongScene = dur >= 4.0;
    const stageStartFracs = isLongScene ? [0, 0.22, 0.44] : [0, 0.14, 0.28];
    const stageFontSize = Math.max(
      minFloor,
      Math.round((isPortrait ? (sentenceText.trim().length > 68 ? 64 : 74) : 56) * unitScale)
    );
    const stageBaseY = isPortrait ? Math.round(height * 0.22) : stageTopY + Math.round(stageH * 0.08);
    const stageStepY = Math.round((isPortrait ? 190 : 120) * unitScale);

    stages.forEach((stageText, idx) => {
      const sStart = Number((dur * stageStartFracs[idx]).toFixed(3));
      const sDur = Math.max(0.4, Number((dur - sStart).toFixed(3)));
      const stageId = idx === 0 ? `${sceneId}_split_headline` : `${sceneId}_split_headline_s${idx + 1}`;
      elements.push({
        id: stageId,
        name: `Split Lead Text Stage ${idx + 1}`,
        type: 'text',
        groupId: 'typography',
        groupName: 'Typography',
        x: direction === 'rtl' ? width - sideMargin - leadW : sideMargin,
        y: stageBaseY + idx * stageStepY,
        width: leadW,
        height: Math.round((isPortrait ? 185 : 115) * unitScale),
        coordinateSpace: 'px',
        text: stageText,
        content: stageText,
        fontFamily,
        fontSize: stageFontSize,
        fontWeight: idx === 2 ? 900 : 800,
        color: idx === 2 ? palette.textPrimary : idx === 1 ? palette.textPrimary : palette.textPrimary,
        textColor: idx === 2 ? palette.textPrimary : palette.textPrimary,
        textAlign: direction === 'rtl' ? 'right' : 'left',
        direction,
        letterSpacing: 0,
        lineHeight: 1.24,
        ...(idx === 1 ? { highlightWords, highlightColor: palette.primary } : {}),
        zIndex: 12,
        startTime: sStart,
        duration: sDur,
        animations: [
          {
            id: `${stageId}_in`,
            type: 'entrance',
            preset: direction === 'rtl' ? 'slide_in_right' : 'slide_in_left',
            startTime: sStart,
            duration: Math.min(0.65, sDur * 0.4),
            easing: 'easeOutCubic',
            params: { distance: 56 * unitScale, initialOpacity: idx === 0 ? 0.88 : 0.0 },
          },
        ],
        keyframes: makeEmphasisPulseKeyframes(`${stageId}_em`, sDur),
      });
    });

    // Delay the floating distinct-payload card until ~58-60% of the scene so composition visibly evolves!
    const cardStart = Number((dur * (isLongScene ? 0.58 : 0.42)).toFixed(3));
    const cardDur = Math.max(0.4, Number((dur - cardStart).toFixed(3)));
    const cardW = isPortrait ? Math.round(contentW * 0.88) : Math.round(contentW * 0.42);
    const cardH = Math.round((isPortrait ? 260 : 280) * unitScale);
    const cardX = isPortrait
      ? Math.round((width - cardW) / 2)
      : direction === 'rtl'
        ? sideMargin
        : width - sideMargin - cardW;
    const cardY = isPortrait ? Math.round(height * 0.60) : stageTopY + Math.round(stageH * 0.18);
    const cardId = `${sceneId}_split_card`;
    elements.push({
      id: cardId,
      name: 'Floating Feature Card',
      type: 'card',
      groupId: 'diagram',
      groupName: 'Floating Card',
      x: cardX,
      y: cardY,
      width: cardW,
      height: cardH,
      coordinateSpace: 'px',
      backgroundColor: palette.surface,
      borderColor: palette.primary,
      borderWidth: 3,
      borderRadius: Math.round(30 * unitScale),
      opacity: 0.98,
      zIndex: 10,
      startTime: cardStart,
      duration: cardDur,
      animations: [
        {
          id: `${cardId}_in`,
          type: 'entrance',
          preset: 'slide_in_up',
          startTime: cardStart,
          duration: Math.min(0.6, cardDur * 0.35),
          easing: 'easeOutBack',
          params: { distance: 72 * unitScale, initialOpacity: 0.0 },
        },
      ],
      keyframes: makeDriftKeyframes(
        `${sceneId}_scard`,
        cardDur,
        { dy: 0, rotation: 1.8 },
        { dy: -16 * unitScale, rotation: -1.0 },
        { dy: -4 * unitScale, rotation: 0.3 }
      ),
    });
    elements.push({
      id: `${sceneId}_split_card_accent`,
      name: 'Card Top Accent Bar',
      type: 'shape',
      groupId: 'diagram',
      groupName: 'Floating Card',
      parentId: cardId,
      shapeKind: 'pill',
      x: cardX + (direction === 'rtl' ? cardW - Math.round(130 * unitScale) : Math.round(32 * unitScale)),
      y: cardY + Math.round(32 * unitScale),
      width: Math.round(98 * unitScale),
      height: Math.round(12 * unitScale),
      coordinateSpace: 'px',
      fillColor: palette.primary,
      backgroundColor: palette.primary,
      zIndex: 11,
      startTime: cardStart,
      duration: cardDur,
    });
    const cardPayload = extractDistinctFloatingCardPayload(sentenceText, isArabic);
    // Rule 4: Floating card MUST carry a distinct payload (number/price/feature/CTA) — NEVER repeat headline word-for-word!
    if (cardPayload) {
      elements.push({
        id: `${sceneId}_split_card_value`,
        name: 'Floating Card Distinct Value',
        type: 'text',
        groupId: 'diagram',
        groupName: 'Floating Card',
        parentId: cardId,
        x: cardX + Math.round(32 * unitScale),
        y: cardY + Math.round(58 * unitScale),
        width: cardW - Math.round(64 * unitScale),
        height: Math.round(108 * unitScale),
        coordinateSpace: 'px',
        text: cardPayload.value,
        content: cardPayload.value,
        fontFamily,
        fontSize: Math.max(52, Math.round(88 * unitScale)),
        fontWeight: 900,
        color: palette.primary,
        textColor: palette.primary,
        textAlign: direction === 'rtl' ? 'right' : 'left',
        direction: /\d/.test(cardPayload.value) ? 'ltr' : direction,
        lineHeight: 1.05,
        letterSpacing: 0,
        zIndex: 12,
        startTime: cardStart,
        duration: cardDur,
      });
      elements.push({
        id: `${sceneId}_split_card_text`,
        name: 'Floating Card Label',
        type: 'text',
        groupId: 'diagram',
        groupName: 'Floating Card',
        parentId: cardId,
        x: cardX + Math.round(32 * unitScale),
        y: cardY + Math.round(170 * unitScale),
        width: cardW - Math.round(64 * unitScale),
        height: Math.round(64 * unitScale),
        coordinateSpace: 'px',
        text: cardPayload.label,
        content: cardPayload.label,
        fontFamily,
        fontSize: Math.max(28, Math.round(38 * unitScale)),
        fontWeight: 700,
        color: palette.textMuted,
        textColor: palette.textMuted,
        textAlign: direction === 'rtl' ? 'right' : 'left',
        direction,
        lineHeight: 1.2,
        letterSpacing: 0,
        zIndex: 12,
        startTime: cardStart,
        duration: cardDur,
      });
    }
    // Grounded accent rail in lower third so composition stays anchored throughout the entire scene
    elements.push({
      id: `${sceneId}_split_bottom_rail`,
      name: 'Bottom Visual Anchor Rail',
      type: 'shape',
      groupId: 'diagram',
      groupName: 'Accent',
      shapeKind: 'pill',
      x: Math.round(width * 0.14),
      y: Math.round(isPortrait ? height * 0.80 : height * 0.86),
      width: Math.round(width * 0.72),
      height: Math.max(10, Math.round(12 * unitScale)),
      coordinateSpace: 'px',
      fillColor: palette.primary,
      backgroundColor: palette.primary,
      opacity: 0.7,
      zIndex: 10,
      startTime: 0.08,
      duration: Math.max(0.4, dur - 0.08),
      keyframes: makeDriftKeyframes(
        `${sceneId}_srail`,
        dur,
        { scaleX: 0.18, opacity: 0.5 },
        { scaleX: 0.65, opacity: 0.85 },
        { scaleX: 1.0, opacity: 0.95 }
      ),
    });
  } else if (archetype === 'three_stacked_cards') {
    const clauses = splitSentenceIntoShortPhrases(sentenceText, 3);
    const cardH = Math.round((stageH * 0.24));
    const gap = Math.round(stageH * 0.045);
    const accents = [palette.primary, palette.secondary, palette.accent];

    clauses.forEach((cl, idx) => {
      const cy = stageTopY + idx * (cardH + gap);
      const stagger = idx * Math.min(0.24, dur * 0.12);
      const cid = `${sceneId}_stack_card_${idx + 1}`;
      const col = accents[idx % accents.length];
      const offsetX = (idx - 1) * Math.round(18 * unitScale);
      elements.push({
        id: cid,
        name: `Stacked Card ${idx + 1}`,
        type: 'card',
        groupId: 'diagram',
        groupName: 'Stacked Cards',
        x: sideMargin + offsetX,
        y: cy,
        width: contentW - Math.abs(offsetX) * 2,
        height: cardH,
        coordinateSpace: 'px',
        backgroundColor: palette.surface,
        borderColor: col,
        borderWidth: idx === 1 ? 3 : 2,
        borderRadius: Math.round(24 * unitScale),
        opacity: 0.96,
        zIndex: 8 + idx,
        startTime: stagger,
        duration: Math.max(0.4, dur - stagger),
        animations: [
          {
            id: `${cid}_in`,
            type: 'entrance',
            preset: idx % 2 === 0 ? 'slide_in_right' : 'slide_in_left',
            startTime: stagger,
            duration: Math.min(0.45, dur * 0.26),
            easing: 'easeOutExpo',
            params: { distance: 60 * unitScale, initialOpacity: 0.85 },
          },
        ],
        keyframes: makeDriftKeyframes(
          `${sceneId}_stc_${idx + 1}`,
          dur,
          { dy: 0 },
          { dy: (idx % 2 === 0 ? -10 : 10) * unitScale },
          { dy: (idx % 2 === 0 ? -16 : 6) * unitScale }
        ),
      });

      const badgeSz = Math.round(64 * unitScale);
      const cw = contentW - Math.abs(offsetX) * 2;
      const bx = direction === 'rtl' ? sideMargin + offsetX + cw - badgeSz - Math.round(24 * unitScale) : sideMargin + offsetX + Math.round(24 * unitScale);
      elements.push({
        id: `${cid}_num_bg`,
        name: `Card Index Box ${idx + 1}`,
        type: 'shape',
        groupId: 'diagram',
        groupName: 'Stacked Cards',
        parentId: cid,
        shapeKind: 'rectangle',
        x: bx,
        y: cy + Math.round((cardH - badgeSz) / 2),
        width: badgeSz,
        height: badgeSz,
        coordinateSpace: 'px',
        backgroundColor: col,
        fillColor: col,
        borderRadius: Math.round(16 * unitScale),
        zIndex: 10 + idx,
        startTime: stagger,
        duration: Math.max(0.4, dur - stagger),
      });
      elements.push({
        id: `${cid}_num`,
        name: `Card Index ${idx + 1}`,
        type: 'text',
        groupId: 'diagram',
        groupName: 'Stacked Cards',
        parentId: cid,
        x: bx,
        y: cy + Math.round((cardH - badgeSz) / 2) + Math.round(badgeSz * 0.22),
        width: badgeSz,
        height: Math.round(badgeSz * 0.65),
        coordinateSpace: 'px',
        text: `0${idx + 1}`,
        content: `0${idx + 1}`,
        fontFamily: 'Space Grotesk, Inter, sans-serif',
        fontSize: Math.round(30 * unitScale),
        fontWeight: 900,
        color: palette.background,
        textColor: palette.background,
        textAlign: 'center',
        direction: 'ltr',
        zIndex: 11 + idx,
        startTime: stagger,
        duration: Math.max(0.4, dur - stagger),
      });

      const txtX = direction === 'rtl' ? sideMargin + offsetX + Math.round(28 * unitScale) : bx + badgeSz + Math.round(24 * unitScale);
      const txtW = cw - badgeSz - Math.round(76 * unitScale);
      elements.push({
        id: `${cid}_text`,
        name: `Card Phrase ${idx + 1}`,
        type: 'text',
        groupId: 'diagram',
        groupName: 'Stacked Cards',
        parentId: cid,
        x: txtX,
        y: cy + Math.round(cardH * 0.2),
        width: txtW,
        height: Math.round(cardH * 0.62),
        coordinateSpace: 'px',
        text: cl,
        content: cl,
        fontFamily,
        fontSize: Math.max(36, Math.round((isPortrait ? 48 : 36) * unitScale)),
        fontWeight: 700,
        color: palette.textPrimary,
        textColor: palette.textPrimary,
        textAlign: direction === 'rtl' ? 'right' : 'left',
        direction,
        letterSpacing: 0,
        lineHeight: 1.24,
        zIndex: 10 + idx,
        startTime: stagger,
        duration: Math.max(0.4, dur - stagger),
      });
    });
  } else if (archetype === 'big_stat_number_label') {
    const stat = extractBigStatToken(sentenceText) || { token: '20%', label: sentenceText.trim() };
    const { token, label } = stat;
    elements.push({
      id: `${sceneId}_stat_token`,
      name: 'Hero Stat Number',
      type: 'text',
      groupId: 'typography',
      groupName: 'Hero Stat',
      x: sideMargin,
      y: stageTopY + Math.round(stageH * 0.14),
      width: contentW,
      height: Math.round(stageH * 0.36),
      coordinateSpace: 'px',
      text: token,
      content: token,
      fontFamily: 'Space Grotesk, Inter, sans-serif',
      fontSize: Math.round((isPortrait ? 210 : 165) * unitScale),
      fontWeight: 900,
      color: palette.primary,
      textColor: palette.primary,
      textAlign: 'center',
      direction: 'ltr',
      zIndex: 12,
      startTime: 0,
      duration: dur,
      animations: [
        {
          id: `${sceneId}_stat_in`,
          type: 'entrance',
          preset: 'pop_in',
          startTime: 0,
          duration: Math.min(0.5, dur * 0.3),
          easing: 'easeOutBack',
          params: { scaleStart: 0.65, scaleEnd: 1.0, initialOpacity: 0.9 },
        },
      ],
      keyframes: makeEmphasisPulseKeyframes(`${sceneId}_stat`, dur),
    });

    elements.push({
      id: `${sceneId}_stat_fx_sweep`,
      name: 'Stat Underline Glow Sweep',
      type: 'shape',
      groupId: 'diagram',
      groupName: 'Hero Stat',
      shapeKind: 'pill',
      x: Math.round(width * 0.25),
      y: stageTopY + Math.round(stageH * 0.5),
      width: Math.round(width * 0.5),
      height: Math.max(16, Math.round(22 * unitScale)),
      coordinateSpace: 'px',
      fillColor: palette.secondary,
      backgroundColor: palette.secondary,
      zIndex: 11,
      startTime: 0.1,
      duration: Math.max(0.4, dur - 0.1),
      keyframes: makeDriftKeyframes(
        `${sceneId}_statul`,
        dur,
        { scaleX: 0.2 },
        { scaleX: 1.0 },
        { scaleX: 0.9 }
      ),
    });

    const lblCardId = `${sceneId}_stat_label_card`;
    const lw = Math.round(contentW * 0.92);
    const lh = Math.round((isPortrait ? 210 : 165) * unitScale);
    const lx = Math.round((width - lw) / 2);
    const ly = stageTopY + Math.round(stageH * 0.56);
    elements.push({
      id: lblCardId,
      name: 'Stat Supporting Card',
      type: 'card',
      groupId: 'diagram',
      groupName: 'Hero Stat',
      x: lx,
      y: ly,
      width: lw,
      height: lh,
      coordinateSpace: 'px',
      backgroundColor: palette.surface,
      borderColor: hexToRgba(palette.accent, 0.7),
      borderWidth: 2,
      borderRadius: Math.round(24 * unitScale),
      opacity: 0.95,
      zIndex: 9,
      startTime: 0.18,
      duration: Math.max(0.4, dur - 0.18),
      keyframes: makeDriftKeyframes(
        `${sceneId}_stlc`,
        dur,
        { dy: 24 * unitScale, opacity: 0.82 },
        { dy: 0, opacity: 1.0 },
        { dy: -8 * unitScale, opacity: 0.96 }
      ),
    });
    elements.push({
      id: `${sceneId}_stat_label_text`,
      name: 'Stat Label Text',
      type: 'text',
      groupId: 'typography',
      groupName: 'Hero Stat',
      parentId: lblCardId,
      x: lx + Math.round(28 * unitScale),
      y: ly + Math.round(lh * 0.22),
      width: lw - Math.round(56 * unitScale),
      height: Math.round(lh * 0.58),
      coordinateSpace: 'px',
      text: label,
      content: label,
      fontFamily,
      fontSize: Math.max(30, Math.round((label.length > 40 ? 36 : 42) * unitScale)),
      fontWeight: 700,
      color: palette.textPrimary,
      textColor: palette.textPrimary,
      textAlign: 'center',
      direction,
      lineHeight: 1.3,
      letterSpacing: 0,
      zIndex: 11,
      startTime: 0.18,
      duration: Math.max(0.4, dur - 0.18),
    });
  } else if (archetype === 'masked_word_reveal_block') {
    const slabH = Math.round(stageH * 0.44);
    const slabY = Math.round((height - slabH) / 2);
    const slabId = `${sceneId}_reveal_slab`;
    elements.push({
      id: slabId,
      name: 'Solid Reveal Block',
      type: 'card',
      groupId: 'diagram',
      groupName: 'Reveal Block',
      x: sideMargin,
      y: slabY,
      width: contentW,
      height: slabH,
      coordinateSpace: 'px',
      backgroundColor: palette.primary,
      fillColor: palette.primary,
      borderRadius: Math.round(28 * unitScale),
      opacity: 1,
      zIndex: 9,
      startTime: 0,
      duration: dur,
      animations: [
        {
          id: `${slabId}_in`,
          type: 'entrance',
          preset: 'wipe_reveal_left',
          startTime: 0,
          duration: Math.min(0.55, dur * 0.3),
          easing: 'easeOutExpo',
          params: { initialOpacity: 0.92 },
        },
      ],
      keyframes: makeDriftKeyframes(
        `${sceneId}_slab`,
        dur,
        { scale: 0.96, rotation: -0.8 },
        { scale: 1.0, rotation: 0.4 },
        { scale: 1.02, rotation: 0 }
      ),
    });
    elements.push({
      id: `${sceneId}_reveal_text`,
      name: 'Masked Word Reveal Text',
      type: 'text',
      groupId: 'typography',
      groupName: 'Reveal Block',
      parentId: slabId,
      x: sideMargin + Math.round(42 * unitScale),
      y: slabY + Math.round(slabH * 0.18),
      width: contentW - Math.round(84 * unitScale),
      height: Math.round(slabH * 0.66),
      coordinateSpace: 'px',
      text: sentenceText.trim(),
      content: sentenceText.trim(),
      fontFamily,
      fontSize: Math.max(
        minFloor,
        Math.round((isPortrait ? (sentenceText.trim().length > 68 ? 64 : 78) : 60) * unitScale)
      ),
      fontWeight: 900,
      color: palette.textPrimary,
      textColor: palette.textPrimary,
      textAlign: 'center',
      direction,
      letterSpacing: 0,
      lineHeight: 1.28,
      zIndex: 12,
      startTime: 0,
      duration: dur,
      keyframes: makeEmphasisPulseKeyframes(`${sceneId}_rvt`, dur),
    });
  } else {
    // device_frame_wrapped_headline
    const frameW = Math.round(isPortrait ? contentW * 0.62 : contentW * 0.34);
    const frameH = Math.round(isPortrait ? stageH * 0.62 : stageH * 0.72);
    const frameX = Math.round((width - frameW) / 2);
    const frameY = stageTopY + Math.round(stageH * 0.22);
    const frameId = `${sceneId}_device_bezel`;

    elements.push({
      id: `${sceneId}_wrap_headline_top`,
      name: 'Wrapped Top Headline',
      type: 'text',
      groupId: 'typography',
      groupName: 'Device Showcase',
      x: sideMargin,
      y: stageTopY,
      width: contentW,
      height: Math.round(stageH * 0.19),
      coordinateSpace: 'px',
      text: sentenceText.trim(),
      content: sentenceText.trim(),
      fontFamily,
      fontSize: Math.max(
        minFloor,
        Math.round((isPortrait ? (sentenceText.trim().length > 68 ? 62 : 76) : 58) * unitScale)
      ),
      fontWeight: 800,
      color: palette.textPrimary,
      textColor: palette.textPrimary,
      textAlign: 'center',
      direction,
      letterSpacing: 0,
      highlightWords,
      highlightColor: palette.primary,
      zIndex: 12,
      startTime: 0,
      duration: dur,
      keyframes: makeEmphasisPulseKeyframes(`${sceneId}_whl`, dur),
    });

    elements.push({
      id: frameId,
      name: 'Editable Device Frame',
      type: 'card',
      groupId: 'diagram',
      groupName: 'Device Showcase',
      x: frameX,
      y: frameY,
      width: frameW,
      height: frameH,
      coordinateSpace: 'px',
      backgroundColor: palette.surface,
      borderColor: palette.primary,
      borderWidth: 5,
      borderRadius: Math.round(42 * unitScale),
      opacity: 1,
      zIndex: 9,
      startTime: 0.08,
      duration: Math.max(0.4, dur - 0.08),
      animations: [
        {
          id: `${frameId}_in`,
          type: 'entrance',
          preset: 'bounce_in',
          startTime: 0.08,
          duration: Math.min(0.6, dur * 0.35),
          easing: 'easeOutBack',
        },
      ],
      keyframes: makeDriftKeyframes(
        `${sceneId}_dev`,
        dur,
        { dy: 16 * unitScale, scale: 0.96 },
        { dy: -12 * unitScale, scale: 1.01 },
        { dy: -4 * unitScale, scale: 1.03 }
      ),
    });

    // Dynamic island notch inside bezel
    elements.push({
      id: `${sceneId}_device_notch`,
      name: 'Device Notch',
      type: 'shape',
      groupId: 'diagram',
      groupName: 'Device Showcase',
      parentId: frameId,
      shapeKind: 'pill',
      x: frameX + Math.round((frameW - frameW * 0.34) / 2),
      y: frameY + Math.round(20 * unitScale),
      width: Math.round(frameW * 0.34),
      height: Math.round(18 * unitScale),
      coordinateSpace: 'px',
      fillColor: palette.background,
      backgroundColor: palette.background,
      zIndex: 10,
      startTime: 0.08,
      duration: Math.max(0.4, dur - 0.08),
    });

    if (logoUrl) {
      elements.push({
        id: `${sceneId}_device_logo`,
        name: 'Brand Logo',
        type: 'image',
        groupId: 'media',
        groupName: 'Brand Reveal',
        parentId: frameId,
        x: frameX + Math.round(frameW * 0.16),
        y: frameY + Math.round(frameH * 0.25),
        width: Math.round(frameW * 0.68),
        height: Math.round(frameH * 0.5),
        coordinateSpace: 'px',
        src: logoUrl,
        mediaUrl: logoUrl,
        mediaFit: 'contain',
        zIndex: 11,
        startTime: 0.08,
        duration: Math.max(0.4, dur - 0.08),
      });
    } else {
      // Rule 3: Never render fake skeleton bars — show crisp brand statement inside the frame when logoUrl is unavailable
      elements.push({
        id: `${sceneId}_device_fallback_text`,
        name: 'Device Brand Label',
        type: 'text',
        groupId: 'diagram',
        groupName: 'Device Showcase',
        parentId: frameId,
        x: frameX + Math.round(frameW * 0.1),
        y: frameY + Math.round(frameH * 0.34),
        width: Math.round(frameW * 0.8),
        height: Math.round(frameH * 0.32),
        coordinateSpace: 'px',
        text: resolveOpeningBadgeLabel(title, sentenceText, isArabic) || (title || '').trim() || '',
        content: resolveOpeningBadgeLabel(title, sentenceText, isArabic) || (title || '').trim() || '',
        fontFamily,
        fontSize: Math.max(38, Math.round(52 * unitScale)),
        fontWeight: 900,
        color: palette.textPrimary,
        textColor: palette.textPrimary,
        textAlign: 'center',
        direction,
        zIndex: 11,
        startTime: 0.08,
        duration: Math.max(0.4, dur - 0.08),
      });
    }
  }

  return elements;
}

/**
 * Deterministically builds a rich, varied, fully editable procedural MotionGraphicsDocument
 * using an 8-treatment background library, 6 distinct layout archetypes, and a 3-part
 * motion vocabulary (entrance + key-word emphasis beat + continuous ambient motion).
 */
export function buildProceduralMotionSceneDocument(
  params: BuildProceduralMotionSceneParams
): BuiltProceduralMotionScene {
  const {
    sceneId,
    sceneNumber,
    role,
    durationSec,
    width,
    height,
    sentenceText,
    title,
    logoUrl,
  } = params;
  const dur = Math.max(0.5, Number(durationSec) || 2.5);
  const text = (sentenceText || title || `Scene ${sceneNumber}`).trim();
  const isArabic =
    params.language === 'ar' || /[\u0600-\u06FF]/.test(`${text} ${title || ''}`);
  const direction: 'rtl' | 'ltr' = isArabic ? 'rtl' : 'ltr';
  const fontFamily = isArabic
    ? 'Cairo, IBM Plex Sans Arabic, sans-serif'
    : 'Inter, Space Grotesk, sans-serif';

  const palette = resolveMotionScenePalette(params.palette, `${title || ''} ${text}`);
  const isPortrait = height > width;
  const unitScale = Math.min(width, height) / 1080;
  const emphasisWord = pickKeyWord(text);

  const style = selectVariedSceneStyle({
    sceneNumber,
    role,
    sentenceText: text,
    preferredLayout: params.layoutArchetype,
    preferredBackground: params.backgroundTreatment,
    prevLayout: params.prevLayout,
    prevBackground: params.prevBackground,
    usedLayouts: params.usedLayouts,
    layoutUseCounts: params.layoutUseCounts,
    usedBackgrounds: params.usedBackgrounds,
    hasMobileScreenshot: Boolean(logoUrl),
  });

  const bgBuilt = buildBackgroundLayers({
    sceneId,
    treatment: style.backgroundTreatment,
    palette,
    width,
    height,
    dur,
    unitScale,
    sceneNumber,
  });

  const fgElements = buildLayoutLayers({
    sceneId,
    sceneNumber,
    archetype: style.layoutArchetype,
    role,
    palette,
    width,
    height,
    dur,
    unitScale,
    isPortrait,
    direction,
    isArabic,
    fontFamily,
    sentenceText: text,
    title,
    emphasisWord,
    entrancePreset: style.entrancePreset,
    logoUrl,
  });

  const elements: MotionElement[] = [...bgBuilt.elements, ...fgElements];

  // Animated progress timeline accent tucked cleanly near the bottom margin (removed tiny stray brand text)
  const barW = Math.round(width * 0.72);
  const barH = Math.max(8, Math.round(9 * unitScale));
  elements.push({
    id: `${sceneId}_progress_accent`,
    name: 'Animated Accent Bar',
    type: 'progress_bar',
    groupId: 'diagram',
    groupName: 'Progress Accent',
    x: Math.round((width - barW) / 2),
    y: Math.round(height * (isPortrait ? 0.89 : 0.88)),
    width: barW,
    height: barH,
    coordinateSpace: 'px',
    fillColor: palette.primary,
    backgroundColor: palette.surface,
    borderRadius: Math.round(barH / 2),
    progressPercent: 100,
    progressDelaySec: 0,
    progressDurationSec: dur,
    progressEasing: 'easeInOutCubic',
    opacity: 0.9,
    zIndex: 11,
    startTime: 0,
    duration: dur,
  });

  const aspectRatio =
    Math.abs(width / Math.max(1, height) - 9 / 16) < 0.08
      ? '9:16'
      : Math.abs(width / Math.max(1, height) - 1) < 0.08
        ? '1:1'
        : '16:9';

  const document: MotionGraphicsDocument = {
    version: '1.0',
    id: `mg_motion_${sceneId}`,
    name: title || `Animated Scene ${sceneNumber}`,
    aspectRatio,
    width,
    height,
    duration: dur,
    fps: 30,
    backgroundColor: palette.background,
    backgroundGradient: bgBuilt.backgroundGradient,
    elements,
    metadata: {
      sceneId,
      sceneNumber,
      generatedBy: 'voice_led_procedural_motion',
      editableLayersCount: elements.length,
      direction,
      coordinateSpace: 'px',
      layoutArchetype: style.layoutArchetype,
      backgroundTreatment: style.backgroundTreatment,
      entrancePreset: style.entrancePreset,
      emphasisPreset: style.emphasisPreset,
      ambientPreset: style.ambientPreset,
      emphasisWord,
      paletteSource: palette.source || 'neutral_ask_user',
      paletteLabel: palette.sourceLabel || palette.source || 'neutral',
      palettePrimary: palette.primary,
      paletteSecondary: palette.secondary,
      paletteBackground: palette.background,
      needsPaletteConfirmation: Boolean(palette.needsConfirmation),
      badgeCount: elements.filter((e) => e.type === 'badge').length,
    },
  };

  let animatedPropertyCount = 0;
  for (const el of elements) {
    if (Array.isArray(el.animations)) animatedPropertyCount += el.animations.length;
    if (Array.isArray(el.keyframes) && el.keyframes.length >= 2) animatedPropertyCount += 1;
    if (el.type === 'progress_bar' && (el.progressDurationSec || 0) > 0) animatedPropertyCount += 1;
    if (el.type === 'procedural_fx') animatedPropertyCount += 1;
  }

  return {
    document,
    layerCount: elements.length,
    animatedPropertyCount,
    palette,
    layoutArchetype: style.layoutArchetype,
    backgroundTreatment: style.backgroundTreatment,
    entrancePreset: style.entrancePreset,
    emphasisPreset: style.emphasisPreset,
    ambientPreset: style.ambientPreset,
    emphasisWord,
    paletteSource: palette.source || 'neutral_ask_user',
    needsPaletteConfirmation: Boolean(palette.needsConfirmation),
    badgeCount: elements.filter((e) => e.type === 'badge').length,
  };
}

/**
 * Pure deterministic pre-export audit verifying that a scene document has at least
 * one animated property AND produces measurable visual change across sampled timestamps.
 */
export function auditMotionDocumentHasActiveAnimation(
  doc: MotionGraphicsDocument
): SceneMotionAuditResult {
  const dur = Math.max(0.25, Number(doc.duration) || 1);
  let animatedPropertyCount = 0;

  for (const el of doc.elements || []) {
    if (Array.isArray(el.animations) && el.animations.length > 0) {
      animatedPropertyCount += el.animations.length;
    }
    const legacyAnim = (el as { animation?: { entrance?: unknown; continuous?: unknown; exit?: unknown } }).animation;
    if (legacyAnim) {
      if (legacyAnim.entrance) animatedPropertyCount += 1;
      if (legacyAnim.continuous) animatedPropertyCount += 1;
      if (legacyAnim.exit) animatedPropertyCount += 1;
    }
    if (Array.isArray(el.keyframes) && el.keyframes.length >= 2) {
      animatedPropertyCount += 1;
    }
    if (el.panZoom) {
      const pz = el.panZoom;
      if (
        (pz.startScale ?? 1) !== (pz.endScale ?? 1) ||
        (pz.startX ?? 0) !== (pz.endX ?? 0) ||
        (pz.startY ?? 0) !== (pz.endY ?? 0)
      ) {
        animatedPropertyCount += 1;
      }
    }
    if (el.transformAnimation) animatedPropertyCount += 1;
    if (el.type === 'progress_bar' && (el.progressDurationSec || 0) > 0) {
      animatedPropertyCount += 1;
    }
    if (el.type === 'procedural_fx') {
      animatedPropertyCount += 1;
    }
  }

  const metaRig = (doc.metadata as Record<string, unknown> | undefined)?.cameraRig as
    | { enabled?: boolean; startScale?: number; endScale?: number; startXPercent?: number; endXPercent?: number }
    | undefined;
  if (
    metaRig?.enabled &&
    ((metaRig.startScale ?? 1) !== (metaRig.endScale ?? 1) ||
      (metaRig.startXPercent ?? 0) !== (metaRig.endXPercent ?? 0))
  ) {
    animatedPropertyCount += 1;
  }

  const sampleTimes = [0.02, Math.min(dur * 0.45, dur - 0.02), Math.max(0.05, dur * 0.85)];
  const states = sampleTimes.map((t) => evaluateMotionSceneAtTime(doc, t, doc.width, doc.height));
  const changedIds = new Set<string>();
  let maxDelta = 0;

  const base = states[0] || [];
  for (let sIdx = 1; sIdx < states.length; sIdx++) {
    const cur = states[sIdx] || [];
    for (const elA of base) {
      const elB = cur.find((x) => x.element.id === elA.element.id);
      if (!elB) continue;
      const dx = Math.abs((elB.x ?? 0) - (elA.x ?? 0));
      const dy = Math.abs((elB.y ?? 0) - (elA.y ?? 0));
      const ds = Math.abs((elB.scale ?? 1) - (elA.scale ?? 1)) * 100;
      const dop = Math.abs((elB.opacity ?? 1) - (elA.opacity ?? 1)) * 100;
      const drot = Math.abs((elB.rotation ?? 0) - (elA.rotation ?? 0));
      const dprog = Math.abs((elB.progress ?? 0) - (elA.progress ?? 0)) * 100;
      const dwp = Math.abs((elB.wordRevealProgress ?? 0) - (elA.wordRevealProgress ?? 0)) * 100;
      const dlp = Math.abs((elB.lineMaskProgress ?? 0) - (elA.lineMaskProgress ?? 0)) * 100;
      const dpz = Math.abs((elB.panZoomScale ?? 1) - (elA.panZoomScale ?? 1)) * 100;
      const delta = Math.max(dx, dy, ds, dop, drot, dprog, dwp, dlp, dpz);
      if (delta > 0.05) {
        changedIds.add(elA.element.id);
        if (delta > maxDelta) maxDelta = delta;
      }
    }
  }

  return {
    hasAnimatedProperty: animatedPropertyCount > 0,
    animatedPropertyCount,
    deltaDetectedAcrossSamples: changedIds.size > 0,
    changedElementIds: Array.from(changedIds),
    maxVisualDelta: Number(maxDelta.toFixed(3)),
  };
}
