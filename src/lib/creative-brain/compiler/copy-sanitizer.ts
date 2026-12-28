/**
 * Muejam Studio — Audience-Facing Display Copy Sanitizer & Metadata Leak Guard
 *
 * Ensures internal production metadata (timingBeats targets/actions, scene objectives,
 * cognitive goals, callout purposes, snake_case identifiers, animation preset names,
 * and hardcoded English UI boilerplate in Arabic scenes) NEVER leaks into rendered
 * Canvas / Native Timeline text elements.
 */

export type CopySourceKind =
  | 'headline'
  | 'supporting_copy'
  | 'callout'
  | 'ui_card'
  | 'badge'
  | 'brand_wordmark'
  | 'general';

export interface SanitizeDisplayCopyOptions {
  language?: 'ar' | 'en' | 'bilingual' | 'auto' | string;
  direction?: 'rtl' | 'ltr';
  sourceKind?: CopySourceKind;
  maxLength?: number;
}

export interface MetadataLeakDetectionResult {
  leaked: boolean;
  reasons: string[];
}

export const ARABIC_CHAR_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

const HARDCODED_BOILERPLATE_RE =
  /^\s*(?:beat\s*0*\d+|tap\s*&\s*trigger|lock\s*frame|editorial\s+dispatch|key\s+insight|kinetic\s+progression|live\s+workspace|green\s+success\s+ticks?|red\s+error|glow|highlight|icon\s+placeholder|placeholder(?:\s+text)?|sample\s+text|lorem\s+ipsum|todo|tbd|n\/a|none(?:\s*\([^)]*\))?)\s*$/i;

const ANIMATION_PRESET_OR_ROLE_ID_RE =
  /^(?:fade_in|fade_out|slide_in_(?:up|down|left|right)|slide_out_(?:up|down|left|right)|pop_in|pop_out|scale_up|scale_down|overshoot_in|bounce_in|wipe_reveal_(?:up|down|left|right)|wipe_out|curtain_reveal|typewriter_reveal|text_highlight_sweep|breathing_glow|glitch_jitter|glitch_out|strobe_flash|scanline_sweep|negative_space(?:_zone)?|breathing_room|safe_area|hero_plate|split_editorial|kinetic_statement|product_showcase|data_story|brand_reveal|brand_lockup(?:_reveal)?|editorial_ui_showcase|data_story_cards|stock_footage_broll|ai_art_plate_with_typography|typographic_hero|centered_hero|layered_glass_cards|kinetic_type|scene_0*\d+|req_0*\d+|z\d+)$/i;

const SNAKE_OR_CAMEL_TECHNICAL_ID_RE =
  /^(?:[a-z][a-z0-9]*(?:_[a-z0-9]+)+|[a-z]+(?:[A-Z][a-z0-9]+){1,})$/;

const DIRECTORIAL_OBJECTIVE_PREFIX_RE =
  /^\s*(?:visualize|demonstrate|show|establish|introduce|highlight|explain|communicate|amplify|signal|make\s+the\s+viewer|viewer\s+recognizes|brand\s+imprint\s*:|leave\s+a\s+lasting\s+impression|escalate\s+tension|reveal\s+the\s+solution|evoke\s+|convey\s+|reinforce\s+|illustrate\s+|depict\s+|externalize\s+|build\s+anticipation|create\s+a\s+sense\s+of|prove\s+that|emphasize\s+the)\b/i;

const TIMING_BEAT_STAGE_DIRECTION_RE =
  /^\s*(?:tap\s+phone\s+screen|launch\s+and\s+weave(?:\s+into\s+frame)?|lock\s+with\s+chime|materialize\s+from\s+streams|snap\s+into\s+grid|expand\s+and\s+stabilize|collapse\s+and\s+expand|letters\s+glow|fade\s+in\s+and\s+float|fade\s+in|dolly\s+forward|camera\s+(?:drifts|pans|orbits|starts|pushes)|establish\s+wide|hands\s+(?:release|open)|screens\s+fade|seed\s+pulses?|conductor|clip\s+fragments?|light\s+rays?|wall\s+projections?|camera\s*&\s*film\s*strips?)\s*$/i;

const SCENE_LABEL_PREFIX_RE = /^\s*(?:scene\s*#?\s*\d+\s*[:\-–—]|act\s+[ivx\d]+\s*[:\-–—]|beat\s*#?\s*\d+\s*[:\-–—])/i;

const ARABIC_DIACRITICS_ORPHAN_RE = /^[\u064B-\u065F\u0670]+/;

/**
 * Inspects a candidate display string and reports whether it looks like leaked
 * internal production metadata, directorial instructions, animation targets,
 * technical identifiers, or mismatched English boilerplate inside an Arabic scene.
 */
export function detectLeakedMetadataCopy(
  raw: unknown,
  options: SanitizeDisplayCopyOptions = {}
): MetadataLeakDetectionResult {
  const reasons: string[] = [];
  if (typeof raw !== 'string') {
    return { leaked: true, reasons: ['non_string'] };
  }

  const text = raw.replace(/\s+/g, ' ').trim();
  if (!text) {
    return { leaked: false, reasons: [] };
  }

  if (HARDCODED_BOILERPLATE_RE.test(text)) {
    reasons.push('hardcoded_boilerplate');
  }

  if (ANIMATION_PRESET_OR_ROLE_ID_RE.test(text)) {
    reasons.push('animation_or_role_identifier');
  }

  if (SNAKE_OR_CAMEL_TECHNICAL_ID_RE.test(text)) {
    reasons.push('technical_identifier');
  }

  if (TIMING_BEAT_STAGE_DIRECTION_RE.test(text)) {
    reasons.push('timing_beat_direction');
  }

  if (DIRECTORIAL_OBJECTIVE_PREFIX_RE.test(text)) {
    reasons.push('directorial_objective_instruction');
  }

  if (SCENE_LABEL_PREFIX_RE.test(text)) {
    reasons.push('internal_scene_prefix');
  }

  // Detect any snake_case token embedded inside short UI card / badge / callout labels
  if (
    (options.sourceKind === 'ui_card' ||
      options.sourceKind === 'badge' ||
      options.sourceKind === 'callout') &&
    /\b[a-z]{2,}_[a-z0-9_]{2,}\b/.test(text)
  ) {
    reasons.push('embedded_snake_case_identifier');
  }

  // Block purely-English UI boilerplate inside strict Arabic/RTL scenes (allowing short brand/metric tokens like "Muejam V3" or "380ms")
  const isStrictArabic =
    options.language === 'ar' ||
    (options.direction === 'rtl' && options.language !== 'bilingual' && options.language !== 'en');
  if (
    isStrictArabic &&
    options.sourceKind !== 'brand_wordmark' &&
    !ARABIC_CHAR_RE.test(text) &&
    /[A-Za-z]/.test(text)
  ) {
    const words = text.split(/\s+/).filter(Boolean);
    const isShortMetricOrCode =
      words.length <= 2 &&
      (/^[\d.,%+\-$€£]+(?:\s*[A-Za-z/%]+)?$/.test(text) ||
        /^(?:https?:\/\/|www\.)?[a-z0-9-]+\.[a-z]{2,}/i.test(text));
    if (!isShortMetricOrCode && (options.sourceKind === 'ui_card' || options.sourceKind === 'badge' || words.length >= 3)) {
      reasons.push('untranslated_english_in_arabic_scene');
    }
  }

  return {
    leaked: reasons.length > 0,
    reasons,
  };
}

/**
 * Cleans and validates audience-facing display copy.
 * Returns `undefined` if the input is empty or represents leaked internal metadata,
 * guaranteeing that internal instructions/beats never render on Canvas or Native Timeline.
 */
export function sanitizeDisplayCopy(
  raw: unknown,
  options: SanitizeDisplayCopyOptions = {}
): string | undefined {
  if (typeof raw !== 'string') return undefined;

  let cleaned = raw
    .replace(/[\r\t]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim();

  if (!cleaned) return undefined;

  // Strip stray leading Arabic combining marks that would render as dotted circles
  cleaned = cleaned.replace(ARABIC_DIACRITICS_ORPHAN_RE, '').trim();

  // Strip explicit internal scene numbering prefix if a headline/title starts with "Scene 1:"
  if (SCENE_LABEL_PREFIX_RE.test(cleaned)) {
    const stripped = cleaned.replace(SCENE_LABEL_PREFIX_RE, '').trim();
    if (!stripped) return undefined;
    cleaned = stripped;
  }

  const check = detectLeakedMetadataCopy(cleaned, options);
  if (check.leaked) {
    return undefined;
  }

  const maxLen = options.maxLength;
  if (typeof maxLen === 'number' && maxLen > 6 && cleaned.length > maxLen) {
    const slice = cleaned.slice(0, maxLen - 1);
    const trimmedAtWord = slice.replace(/\s+\S*$/, '').trim();
    cleaned = (trimmedAtWord.length >= Math.floor(maxLen * 0.5) ? trimmedAtWord : slice.trim()) + '…';
  }

  return cleaned || undefined;
}
