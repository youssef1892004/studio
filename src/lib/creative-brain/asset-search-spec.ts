/**
 * Muejam Studio — 4-Layer Asset Search Specification & Progressive Query Ladder
 *
 * Separates raw Creative Brain asset descriptions into 4 distinct layers:
 *   1. coreSubjectAction  — concrete 2–4 word photographic subject & action
 *   2. synthesizableFx    — compositor/renderer FX stripped from stock queries & Vision rejection rules
 *   3. framingAngle       — shot scale, angle (e.g. screen_facing vs back_of_device), orientation, negative space
 *   4. optionalAesthetics — lighting/color/mood notes (soft ranking bonus only)
 *
 * Pure isomorphic module (safe in both Node.js server & browser contexts).
 */

import type {
  CreativeProductionPlan,
  CreativeScenePlan,
  SceneRequiredAsset,
} from './types';

export type AssetFallbackTierPreference =
  | 'user_media'
  | 'product_ui'
  | 'stock'
  | 'generated_plate'
  | 'procedural';

export type AssetFramingAngle =
  | 'screen_facing'
  | 'back_of_device'
  | 'close_up'
  | 'wide'
  | 'top_down'
  | 'eye_level';

export interface AssetSearchSpec {
  /** 1. Concrete 2–4 word photographic subject & action (FX & metaphor jargon stripped) */
  readonly coreSubjectAction: string;
  /** 2. Renderer-created FX stripped from stock queries & Vision rejection criteria */
  readonly synthesizableFx: string[];
  /** 3. Shot type/angle, target orientation, negative space zone & ranking hints */
  readonly framingAngle: {
    readonly angle: AssetFramingAngle;
    readonly orientation: 'horizontal' | 'vertical' | 'all';
    readonly negativeSpaceZone: string;
    readonly hints: string[];
  };
  /** 4. Lighting/mood/color notes (soft ranking bonus only, never a hard rejection) */
  readonly optionalAesthetics: string[];
  /** 5. Preferred fallback tier distinguishing product/UI scenes from photographic B-roll */
  readonly fallbackTierPreference: AssetFallbackTierPreference;
  /** Deterministic hash of coreSubjectAction + angle for rejection/verdict caching */
  readonly coreSubjectHash: string;
  /** Whether this requirement/scene represents a product or software UI showcase */
  readonly isProductOrUiScene: boolean;
  /** Preferred stock media type for Tier 1 */
  readonly preferredMediaType: 'video' | 'image';
}

export interface ProgressiveQueryTier {
  readonly tier: 1 | 2 | 3;
  readonly label:
    | 'tier1_subject_framing_video'
    | 'tier2_subject_broad_video'
    | 'tier3_subject_image';
  readonly query: string;
  readonly mediaType: 'video' | 'image';
  readonly orientation: 'horizontal' | 'vertical' | 'all';
  readonly perPage: number;
}

/**
 * Regex rules capturing renderer-synthesizable visual FX that must NEVER be demanded
 * from stock photo/video libraries or treated as Vision rejection causes.
 * Carefully avoids matching physical subjects like "gold thread" or "navy fabric".
 */
const SYNTHESIZABLE_FX_PATTERNS: ReadonlyArray<{ pattern: RegExp; canonical?: string }> = [
  { pattern: /\bgold(?:en)?\s+ripples?\b/gi, canonical: 'golden ripple' },
  { pattern: /\bgold(?:en)?\s+(?:glow|aura|shimmer|sparks?|particles?|light\s+rays?|waves?|trails?|beams?)\b/gi },
  { pattern: /\bglowing\s+(?:seed|orb|aura|edges?|rim|trail|light|ring|lines?|particles?)\b/gi },
  { pattern: /\blight\s+(?:ribbons?|leaks?|rays?|beams?|spokes?|trails?|bloom|haze)\b/gi },
  { pattern: /\bvolumetric\s+(?:light\s+rays?|light|rays?|fog|haze|glow|beams?)\b/gi },
  { pattern: /\b(?:floating\s+)?particle\s+(?:field|flow|burst|streams?|trails?)\b/gi },
  { pattern: /\b(?:floating\s+)?particles?\b/gi, canonical: 'particles' },
  { pattern: /\bneon\s+(?:streaks?|glow|lines?|trails?|pulse|ring)\b/gi },
  { pattern: /\b(?:cyan|violet|amber|emerald|crimson|soft|warm|subtle)\s+(?:glow|aura|pulse|streaks?|ribbons?|haze|rim\s+light|bloom)\b/gi },
  { pattern: /\bdust\s+motes?\b/gi, canonical: 'dust motes' },
  { pattern: /\blens\s+flares?\b/gi, canonical: 'lens flare' },
  { pattern: /\bfilm\s+grain\b/gi, canonical: 'film grain' },
  { pattern: /\batmospheric\s+haze\b/gi, canonical: 'atmospheric haze' },
  { pattern: /\b(?:screen|desk)\s+(?:reflection|light\s+bloom)\b/gi },
  { pattern: /\bsunrise\s+haze\b/gi, canonical: 'sunrise haze' },
  { pattern: /\bripple\s+effects?\b/gi, canonical: 'ripple effect' },
  { pattern: /\bripples?\b/gi, canonical: 'ripple' },
  { pattern: /\bbokeh\b/gi, canonical: 'bokeh' },
  { pattern: /\baura\b/gi, canonical: 'aura' },
  { pattern: /\b(?:glowing|shimmering|luminous|ethereal|holographic)\b/gi },
  { pattern: /\bglow\b/gi, canonical: 'glow' },
  { pattern: /\benergy\s+(?:storm|waves?|trails?|pulse|conduits?)\b/gi },
  { pattern: /\b(?:data|neural)\s+(?:streams?|paths?|humanoid|network\s+body)\b/gi },
];

const OPTIONAL_AESTHETIC_PATTERNS: ReadonlyArray<{ pattern: RegExp; label: string }> = [
  { pattern: /\bwarm\s+tungsten\b/i, label: 'warm tungsten' },
  { pattern: /\bmorning\s+light\b|\bsoft\s+daylight\b|\bnatural\s+light\b|\bsunlit\b/i, label: 'natural daylight' },
  { pattern: /\bdark\s+studio\b|\bdark\s+background\b|\bdark\s+void\b|\bnight\b/i, label: 'dark studio' },
  { pattern: /\bhigh\s+contrast\b|\bchiaroscuro\b/i, label: 'high contrast' },
  { pattern: /\bminimalist\b|\bclean\s+minimal\b|\buncluttered\b/i, label: 'minimalist' },
  { pattern: /\bshallow\s+depth\s+of\s+field\b|\bcinematic\s+dof\b/i, label: 'shallow depth of field' },
  { pattern: /\bwarm\s+amber\b|\bwarm\s+tones?\b|\bwarm\s+light\b/i, label: 'warm lighting' },
  { pattern: /\bcool\s+(?:cyan|blue|tones?|light)\b/i, label: 'cool lighting' },
  { pattern: /\bsoft\s+shadow\b|\bsoft\s+lighting\b/i, label: 'soft lighting' },
  { pattern: /\bsunrise\b|\bdawn\b|\bgolden\s+hour\b/i, label: 'golden hour' },
  { pattern: /\bmoody\b|\bdramatic\b/i, label: 'moody lighting' },
];

const SUBJECT_STOPWORDS = new Set([
  'a', 'an', 'the', 'of', 'in', 'on', 'at', 'to', 'for', 'with', 'into', 'from', 'by', 'and', 'or',
  'as', 'that', 'this', 'its', 'their', 'while', 'over', 'under', 'through', 'across', 'around',
  'subtle', 'dramatic', 'cinematic', 'dynamic', 'slow', 'motion', 'slow-motion', 'footage', 'video',
  'clip', 'shot', 'still', 'image', 'photo', 'photograph', 'photography', 'visual', 'scene',
  'background', 'backdrop', 'overlay', 'texture', 'effect', 'effects', 'animation', 'animated',
  'graphic', 'graphics', 'primitive', 'wireframe', 'isometric', 'monospace', 'silhouette',
  'procedurally', 'procedural', 'macro', 'dolly', 'close', 'up', 'close-up', 'closeup', 'wide',
  'medium', 'angle', 'high-angle', 'overhead', 'top-down', 'establishing', 'pan', 'push', 'pull',
  'framing', 'composition', 'style', 'aesthetic', 'mood', 'tone', 'tones', 'lighting', 'light',
  'shadow', 'shadows', 'contrast', 'depth', 'field', 'shallow', 'anamorphic', 'lens', '35mm',
  'gritty', 'clean', 'modern', 'sleek', 'ultra', 'high', 'quality', '4k', 'hd', 'vertical',
  'horizontal', '9:16', '16:9', '1:1', 'no', 'zero', 'without', 'text', 'logos', 'logo',
  'watermark', 'ui', 'labels', 'appear', 'appears', 'becoming', 'symbolizing', 'representing',
  'brand', 'brandmark', 'wordmark', 'emblem', 'monogram', 'signoff', 'outro', 'tagline',
]);

/**
 * Extracts significant brand/project tokens (from brandIdentity, website hostname,
 * brand_logo requirements, and plan title prefix) that must NEVER leak into stock queries.
 */
export function extractBrandStopwords(plan?: CreativeProductionPlan): string[] {
  if (!plan) return [];
  const rawSources: string[] = [];
  if (plan.brandIdentity?.brandName) rawSources.push(plan.brandIdentity.brandName);
  if (plan.brandIdentity?.tagline) rawSources.push(plan.brandIdentity.tagline);
  if (plan.brandIdentity?.websiteUrl) {
    try {
      const host = new URL(
        plan.brandIdentity.websiteUrl.startsWith('http')
          ? plan.brandIdentity.websiteUrl
          : `https://${plan.brandIdentity.websiteUrl}`
      ).hostname;
      rawSources.push(host.replace(/^www\./i, '').replace(/\.[a-z]{2,6}$/i, ''));
    } catch {
      rawSources.push(plan.brandIdentity.websiteUrl);
    }
  }
  if (plan.title) {
    // Capture brand prefix before ':' / '—' / ' - ' and proper-noun tokens from plan title
    const prefix = plan.title.split(/[:—]|\s-\s/)[0] || '';
    if (prefix.trim().length > 0 && prefix.trim().split(/\s+/).length <= 4) {
      rawSources.push(prefix);
    }
    rawSources.push(plan.title);
  }
  for (const sc of plan.scenes || []) {
    for (const req of sc.requiredAssets || []) {
      if (req.assetKind === 'brand_logo' || req.role === 'brand_mark') {
        if (req.description) rawSources.push(req.description);
        if (Array.isArray(req.searchKeywords)) rawSources.push(...req.searchKeywords);
      }
    }
  }

  // Only treat generic common scene words as non-brand unless explicitly part of brandIdentity.brandName
  const explicitBrandTokens = new Set(
    [plan.brandIdentity?.brandName || '', plan.brandIdentity?.websiteUrl || '']
      .join(' ')
      .toLowerCase()
      .replace(/[^a-z0-9\u0600-\u06FF\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2)
  );

  const COMMON_NON_BRAND_WORDS = new Set([
    'white', 'black', 'dark', 'light', 'gold', 'blue', 'red', 'green', 'navy', 'warm', 'cool',
    'geometric', 'minimal', 'modern', 'clean', 'abstract', 'video', 'film', 'spark', 'story',
    'directed', 'from', 'with', 'into', 'your', 'official', 'reveal', 'signature', 'promise',
    'phone', 'person', 'hands', 'fabric', 'thread', 'wall', 'coffee', 'desk', 'table', 'office',
    'glass', 'metal', 'paper', 'water', 'light', 'shadow', 'frame', 'screen', 'camera', 'motion',
  ]);

  const tokens = new Set<string>();
  for (const src of rawSources) {
    const parts = src
      .toLowerCase()
      .replace(/[^a-z0-9\u0600-\u06FF\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 3);
    for (const tok of parts) {
      if (explicitBrandTokens.has(tok)) {
        tokens.add(tok);
      } else if (!COMMON_NON_BRAND_WORDS.has(tok) && !SUBJECT_STOPWORDS.has(tok)) {
        // Brand tokens from brand_logo descriptions or explicit brand prefixes
        if (
          rawSources.indexOf(src) === 0 ||
          src === plan.brandIdentity?.brandName ||
          (plan.brandIdentity?.brandName || '').toLowerCase().includes(tok)
        ) {
          tokens.add(tok);
        }
      }
    }
  }
  // Always strip explicit brandName words (even 2+ chars like "AI", "Muejam", "Studio") when present in brandName
  for (const tok of explicitBrandTokens) {
    if (tok.length >= 2) tokens.add(tok);
  }
  // Also strip CamelCase / proper brand words mentioned right next to "logo" / "wordmark" / "studio"
  for (const src of rawSources) {
    const m = src.match(/\b([A-Za-z0-9\u0600-\u06FF]{3,})\s+(?:studio|wordmark|logo|brand\s*mark)\b/gi);
    if (m) {
      for (const phrase of m) {
        for (const w of phrase.toLowerCase().split(/\s+/)) {
          if (w.length >= 3 && !COMMON_NON_BRAND_WORDS.has(w)) {
            tokens.add(w);
          }
        }
      }
    }
  }

  return Array.from(tokens);
}

/** Pure deterministic FNV-1a 64-bit-ish hex hash (isomorphic, zero Node builtins) */
function stableHash(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((h1 >>> 0) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function extractSynthesizableFx(rawText: string, explicitFx?: string[]): {
  fx: string[];
  strippedText: string;
} {
  const found: string[] = [];
  const seen = new Set<string>();
  const addFx = (label: string) => {
    const clean = label.trim().toLowerCase().replace(/\s+/g, ' ');
    if (clean.length >= 3 && !seen.has(clean)) {
      seen.add(clean);
      found.push(clean);
    }
  };

  for (const item of explicitFx || []) {
    if (typeof item === 'string' && item.trim()) {
      addFx(item);
    }
  }

  let stripped = rawText || '';
  for (const { pattern, canonical } of SYNTHESIZABLE_FX_PATTERNS) {
    pattern.lastIndex = 0;
    const matches = stripped.match(pattern);
    if (matches) {
      for (const m of matches) {
        addFx(canonical || m);
      }
      stripped = stripped.replace(pattern, ' ');
    }
  }

  // Also strip explicit FX phrases from the working text
  for (const fxPhrase of found) {
    const escaped = fxPhrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (escaped.length >= 3) {
      stripped = stripped.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), ' ');
    }
  }

  return {
    fx: found.slice(0, 8),
    strippedText: stripped.replace(/\s+/g, ' ').trim(),
  };
}

export function isProductOrUiRequirement(
  req: SceneRequiredAsset | null,
  scene: CreativeScenePlan
): boolean {
  if (req?.assetKind === 'ui_screen' || req?.assetKind === 'product_visual') {
    return true;
  }
  if (req?.assetKind === 'video_footage') {
    // Explicit video B-roll on a non-product-showcase scene stays photographic B-roll
    return (
      scene.visualExecutionMode === 'editorial_ui_showcase' ||
      scene.layoutArchetype === 'product_showcase' ||
      scene.artDirection?.compositionRole === 'product_showcase'
    );
  }
  return (
    scene.visualExecutionMode === 'editorial_ui_showcase' ||
    scene.layoutArchetype === 'product_showcase' ||
    scene.artDirection?.compositionRole === 'product_showcase'
  );
}

function detectFramingAngle(
  req: SceneRequiredAsset | null,
  scene: CreativeScenePlan,
  plan?: CreativeProductionPlan
): AssetSearchSpec['framingAngle'] {
  const aspect = plan?.aspectRatio || '16:9';
  const orientation: 'horizontal' | 'vertical' | 'all' =
    aspect === '9:16' ? 'vertical' : aspect === '16:9' ? 'horizontal' : 'all';
  const negativeSpaceZone = scene.artDirection?.negativeSpaceZone || 'center';

  const explicit = (req?.assetIntent?.framingAngle || '').toLowerCase();
  const hay = [
    explicit,
    req?.description || '',
    req?.visualStyleNotes || '',
    ...(req?.searchKeywords || []),
    scene.cameraMovement?.framing || '',
    scene.visualConcept || '',
  ]
    .join(' ')
    .toLowerCase();

  let angle: AssetFramingAngle = 'eye_level';
  if (/\b(back[\s_-]?of[\s_-]?(?:phone|device)|rear\s+camera)\b/i.test(hay)) {
    angle = 'back_of_device';
  } else if (
    /\b(screen[\s_-]?facing|front[\s_-]?screen|tapping\s+(?:the\s+)?screen|finger\s+tap|phone\s+screen|mobile\s+app|phone\s+payment|mobile\s+payment|paying\s+with\s+(?:smart)?phone|checkout\s+screen|scrolling\s+(?:on\s+)?(?:smart)?phone)\b/i.test(
      hay
    )
  ) {
    angle = 'screen_facing';
  } else if (/\b(top[\s_-]?down|overhead|flat[\s_-]?lay|bird'?s[\s_-]?eye|high[\s_-]?angle)\b/i.test(hay)) {
    angle = 'top_down';
  } else if (/\b(macro|close[\s_-]?up|closeup|detail\s+shot|hands\s+(?:holding|typing|scrolling|releasing))\b/i.test(hay)) {
    angle = 'close_up';
  } else if (/\b(wide\s+shot|establishing|panoramic|aerial|corridor|full\s+room)\b/i.test(hay)) {
    angle = 'wide';
  }

  const hints: string[] = [];
  if (angle === 'screen_facing') hints.push('screen', 'front', 'hand', 'display');
  else if (angle === 'close_up') hints.push('close up', 'macro', 'detail');
  else if (angle === 'top_down') hints.push('overhead', 'flat lay', 'top view');
  else if (angle === 'wide') hints.push('wide', 'establishing');
  else if (angle === 'back_of_device') hints.push('back', 'rear');

  if (orientation === 'vertical') hints.push('vertical');
  else if (orientation === 'horizontal') hints.push('horizontal');

  return {
    angle,
    orientation,
    negativeSpaceZone,
    hints,
  };
}

function extractOptionalAesthetics(
  req: SceneRequiredAsset | null,
  scene: CreativeScenePlan
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (label: string) => {
    const clean = label.trim().toLowerCase();
    if (clean.length >= 3 && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  };

  if (req?.assetIntent?.optionalAesthetics) {
    for (const part of req.assetIntent.optionalAesthetics.split(/[,;|]+/)) {
      if (part.trim()) add(part);
    }
  }

  const hay = [
    req?.visualStyleNotes || '',
    scene.artDirection?.lightingDesign || '',
    scene.artDirection?.colorMoodShift || '',
    req?.description || '',
  ].join(' ');

  for (const { pattern, label } of OPTIONAL_AESTHETIC_PATTERNS) {
    if (pattern.test(hay)) {
      add(label);
    }
  }

  return out.slice(0, 4);
}

function distillCoreSubjectAction(
  strippedSource: string,
  req: SceneRequiredAsset | null,
  scene: CreativeScenePlan,
  plan?: CreativeProductionPlan
): string {
  const brandStopwordSet = new Set(extractBrandStopwords(plan));
  const combinedCheck = `${strippedSource} ${req?.description || ''} ${(req?.searchKeywords || []).join(' ')}`.toLowerCase();

  // Semantic normalization for common real-world commercial actions that perform poorly when over-literal
  if (
    /\b(phone|smartphone|mobile)\b/.test(combinedCheck) &&
    /\b(payment|pay|paying|tap\s+to\s+pay|contactless|nfc|checkout|pos|terminal)\b/.test(combinedCheck)
  ) {
    return 'person paying with smartphone';
  }
  if (
    /\b(phone|smartphone|mobile)\b/.test(combinedCheck) &&
    /\b(tap|tapping|typing|scrolling|holding|app\s+interaction)\b/.test(combinedCheck)
  ) {
    return 'hands using smartphone screen';
  }

  // Strip aesthetic phrases & negative clauses ("no text", "without logos") from subject candidate
  const withoutNegatives = strippedSource
    .replace(/\b(?:zero|no|without|avoid)\s+[a-z0-9\s/-]{2,40}/gi, ' ')
    .replace(/['"`][^'"`]{1,60}['"`]/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/#[0-9a-f]{3,6}\b/gi, ' ')
    .replace(/\([^)]*\)/g, ' ');

  const rawTokens = withoutNegatives
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF\s-]/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^-+|-+$/g, ''))
    .filter((t) => t.length >= 2 && !SUBJECT_STOPWORDS.has(t) && !brandStopwordSet.has(t));

  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const tok of rawTokens) {
    if (!seen.has(tok)) {
      seen.add(tok);
      deduped.push(tok);
    }
    if (deduped.length >= 4) break;
  }

  if (deduped.length >= 2) {
    return deduped.join(' ');
  }

  // Fallback to scene focal subject / environmentSetting / title (still FX-stripped & brand-stripped, zero hardcoded infra)
  const fallbackPool = [
    scene.artDirection?.focalSubject || '',
    scene.artDirection?.environmentSetting || '',
    scene.title || '',
  ].join(' ');
  const { strippedText: cleanFallback } = extractSynthesizableFx(fallbackPool);
  const fbTokens = cleanFallback
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF\s-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !SUBJECT_STOPWORDS.has(t) && !brandStopwordSet.has(t));

  for (const tok of fbTokens) {
    if (!seen.has(tok)) {
      seen.add(tok);
      deduped.push(tok);
    }
    if (deduped.length >= 4) break;
  }

  return deduped.length > 0 ? deduped.join(' ') : 'clean modern architectural texture';
}

/**
 * Decomposes a Creative Brain asset requirement + scene context into the 4-layer AssetSearchSpec.
 */
export function decomposeAssetSearchSpec(
  req: SceneRequiredAsset | null,
  scene: CreativeScenePlan,
  plan?: CreativeProductionPlan
): AssetSearchSpec {
  const isProductOrUiScene = isProductOrUiRequirement(req, scene);
  const framingAngle = detectFramingAngle(req, scene, plan);
  const optionalAesthetics = extractOptionalAesthetics(req, scene);

  // Build prioritized raw text for subject + FX extraction
  const primaryText = req?.assetIntent?.coreSubjectAction?.trim()
    ? req.assetIntent.coreSubjectAction.trim()
    : [
        req?.description || '',
        ...(req?.searchKeywords || []).slice(0, 2),
        !req ? scene.artDirection?.focalSubject || scene.visualConcept || scene.title : '',
      ]
        .filter(Boolean)
        .join(' ');

  const fxScanText = [
    req?.assetIntent?.coreSubjectAction || '',
    req?.description || '',
    req?.visualStyleNotes || '',
    ...(req?.searchKeywords || []),
    scene.visualConcept || '',
    scene.artDirection?.visualMetaphor || '',
    ...(scene.animationInstructions?.motionPrimitives || []).map((p) => p.description || p.primitive),
  ]
    .filter(Boolean)
    .join(' ');

  const { fx: synthesizableFx } = extractSynthesizableFx(
    fxScanText,
    req?.assetIntent?.synthesizableFx
  );
  const { strippedText: primaryStripped } = extractSynthesizableFx(
    primaryText,
    synthesizableFx
  );

  const coreSubjectAction = distillCoreSubjectAction(primaryStripped, req, scene, plan);

  const isBrandReveal =
    req?.assetKind === 'brand_logo' ||
    scene.visualExecutionMode === 'brand_lockup_reveal' ||
    scene.layoutArchetype === 'brand_lockup' ||
    scene.artDirection?.compositionRole === 'brand_reveal' ||
    /\b(brand[\s_-]?reveal|logo[\s_-]?reveal|closing[\s_-]?cta|brand[\s_-]?signoff)\b/i.test(
      `${scene.narrativeRole || ''} ${scene.title || ''}`
    );

  // Determine preferred fallback tier
  let fallbackTierPreference: AssetFallbackTierPreference = 'stock';
  if (req?.matchedUserAssetId) {
    fallbackTierPreference = 'user_media';
  } else if (isProductOrUiScene) {
    fallbackTierPreference = 'product_ui';
  } else if (
    isBrandReveal ||
    req?.assetKind === 'motion_graphic_primitive' ||
    scene.visualExecutionMode === 'typographic_hero' ||
    scene.layoutArchetype === 'kinetic_type'
  ) {
    fallbackTierPreference = 'procedural';
  } else if (
    req?.assetKind === 'custom_illustration' ||
    (scene.visualExecutionMode === 'ai_art_plate_with_typography' &&
      req?.assetKind !== 'video_footage')
  ) {
    fallbackTierPreference = 'generated_plate';
  } else {
    fallbackTierPreference = 'stock';
  }

  const preferredMediaType: 'video' | 'image' =
    req?.assetKind === 'still_image' || req?.assetKind === 'product_visual'
      ? 'image'
      : 'video';

  const coreSubjectHash = stableHash(
    `${coreSubjectAction.toLowerCase()}|${framingAngle.angle}|${preferredMediaType}`
  );

  return {
    coreSubjectAction,
    synthesizableFx,
    framingAngle,
    optionalAesthetics,
    fallbackTierPreference,
    coreSubjectHash,
    isProductOrUiScene,
    preferredMediaType,
  };
}

function appendFramingModifier(coreSubject: string, angle: AssetFramingAngle): string {
  const lower = coreSubject.toLowerCase();
  if (angle === 'close_up' && !/\b(close|macro)\b/.test(lower)) {
    return `${coreSubject} close up`;
  }
  if (angle === 'top_down' && !/\b(top|overhead|flat)\b/.test(lower)) {
    return `${coreSubject} overhead`;
  }
  if (angle === 'screen_facing' && !/\bscreen\b/.test(lower)) {
    return `${coreSubject} screen`;
  }
  if (angle === 'wide' && !/\bwide\b/.test(lower)) {
    return `${coreSubject} wide`;
  }
  return coreSubject;
}

function simplifyCoreSubject(coreSubject: string): string {
  const words = coreSubject
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !['with', 'and', 'for', 'the'].includes(w.toLowerCase()));
  if (words.length <= 2) return words.join(' ') || coreSubject;
  // Keep first 2–3 highest-signal nouns/verbs
  return words.slice(0, 3).join(' ');
}

/**
 * Generates a 3-tier progressive stock search ladder:
 *   Tier 1: coreSubject + framing modifier (target orientation, preferred media type / video)
 *   Tier 2: coreSubject alone (broadened orientation='all' when vertical/portrait starved, video)
 *   Tier 3: simplified coreSubject (target orientation, still image fallback)
 */
export function buildProgressiveQueryLadder(
  spec: AssetSearchSpec,
  targetOrientation: 'horizontal' | 'vertical' | 'all'
): ProgressiveQueryTier[] {
  const baseSubject = spec.coreSubjectAction.trim() || 'clean modern studio';
  const tier1Query = appendFramingModifier(baseSubject, spec.framingAngle.angle);
  const tier2Query = baseSubject;
  const tier3Query = simplifyCoreSubject(baseSubject);

  const tier1Media = spec.preferredMediaType;
  const tier2Orientation: 'horizontal' | 'vertical' | 'all' =
    targetOrientation === 'vertical' ? 'all' : targetOrientation;

  const rawTiers: ProgressiveQueryTier[] = [
    {
      tier: 1,
      label: 'tier1_subject_framing_video',
      query: tier1Query,
      mediaType: tier1Media,
      orientation: targetOrientation,
      perPage: 6,
    },
    {
      tier: 2,
      label: 'tier2_subject_broad_video',
      query: tier2Query,
      mediaType: 'video',
      orientation: tier2Orientation,
      perPage: 6,
    },
    {
      tier: 3,
      label: 'tier3_subject_image',
      query: tier3Query,
      mediaType: 'image',
      orientation: targetOrientation,
      perPage: 6,
    },
  ];

  // Deduplicate exact identical (query, mediaType, orientation) calls while keeping distinct tiers
  const seen = new Set<string>();
  const deduped: ProgressiveQueryTier[] = [];
  for (const t of rawTiers) {
    const key = `${t.mediaType}|${t.orientation}|${t.query.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(t);
    }
  }
  return deduped;
}
