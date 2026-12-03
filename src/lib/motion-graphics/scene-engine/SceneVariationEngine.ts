/**
 * Muejam Studio — Scene Variation Engine (Deterministic Seeded PRNG & Content Analyzer)
 *
 * Responsibilities:
 * - Deterministic FNV-1a + Mulberry32 seeded randomization
 * - Composition strategy selection preventing consecutive repetitions
 * - Sub-variant and layout polarity selection
 * - Color harmony & WCAG-safe dark contrast palette synthesis
 * - Bilingual (Arabic RTL / English LTR) keyword, card, KPI, and timeline step extraction
 */

import { hexToRgba } from '../composition-builders';
import {
  DerivedPalette,
  SCENE_STRATEGIES,
  SceneGenerationRequest,
  SceneStrategyId,
  SceneStrategyMeta,
  StructuredSceneContent,
  VariationPlan,
} from './types';

function fnv1aHash(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalizeHex(hex: string | undefined, fallback = '#0062A8'): string {
  if (!hex || typeof hex !== 'string') return fallback;
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) return `#${clean.toUpperCase()}`;
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return `#${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`.toUpperCase();
  }
  return fallback;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = normalizeHex(hex).replace('#', '');
  return {
    r: parseInt(clean.substring(0, 2), 16),
    g: parseInt(clean.substring(2, 4), 16),
    b: parseInt(clean.substring(4, 6), 16),
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

/**
 * Generates an analogous / vibrant lighter or shifted complementary color from primary hex.
 */
function deriveHarmonizedAccent(primaryHex: string, shiftFactor = 0.28): string {
  const { r, g, b } = hexToRgb(primaryHex);
  // Blend gently toward bright cyan/white highlight while retaining chromatic personality
  const nr = r + (255 - r) * shiftFactor * 0.65 + (g > b ? -10 : 25);
  const ng = g + (255 - g) * shiftFactor * 0.85;
  const nb = b + (255 - b) * shiftFactor * 0.9;
  return rgbToHex(nr, ng, nb);
}

/**
 * Computes deep tinted dark backdrop color from primary hue for high-contrast stage backgrounds.
 */
function deriveDeepBackdrop(primaryHex: string): string {
  const { r, g, b } = hexToRgb(primaryHex);
  return rgbToHex(6 + r * 0.045, 10 + g * 0.045, 18 + b * 0.06);
}

export class SceneVariationEngine {
  public static createVariationPlan(request: SceneGenerationRequest): VariationPlan {
    const cleanTitle = (request.title || '').trim() || 'Muejam Studio Scene';
    const seedStr = String(
      request.seed !== undefined && request.seed !== ''
        ? request.seed
        : `${cleanTitle}|${request.primaryColor}|${request.duration ?? 10}`
    );

    const compositeSeedInput = `${seedStr}::${cleanTitle}::${normalizeHex(request.primaryColor)}::${request.previousStrategy || 'none'}`;
    const seedHash = fnv1aHash(compositeSeedInput);
    const rng = createMulberry32(seedHash);

    // 1. Select composition strategy deterministically while preventing consecutive repeat
    const strategyMeta = this.selectStrategy(
      rng,
      request.forceStrategy,
      request.previousStrategy,
      request.recentStrategies
    );

    // 2. Select sub-variant & polarity deterministically
    const variantPool = this.getStrategyVariants(strategyMeta.id);
    const variantIndex = Math.floor(rng() * variantPool.length);
    const variantName = variantPool[variantIndex];
    const flippedPolarity = rng() >= 0.5;
    const motionFamilies: Array<'smooth' | 'snappy' | 'editorial'> = ['smooth', 'snappy', 'editorial'];
    const motionStyle = motionFamilies[Math.floor(rng() * motionFamilies.length)];

    // 3. Derive harmonious dark-mode high-contrast palette
    const palette = this.derivePalette(
      request.primaryColor,
      request.secondaryColor,
      cleanTitle,
      request.language
    );

    // 4. Parse language, direction & structured elements from user input
    const structuredContent = this.extractStructuredContent(request, cleanTitle);

    // 5. Select deterministic media URL from verified studio local assets if none supplied
    const localMediaChoices = ['/feature.png', '/hero-modern.png'];
    const mediaUrl =
      request.mediaUrl || localMediaChoices[Math.floor(rng() * localMediaChoices.length)];

    return {
      seed: seedStr,
      seedHash,
      strategyMeta,
      variantName,
      variantIndex,
      flippedPolarity,
      motionStyle,
      palette,
      structuredContent,
      mediaUrl,
    };
  }

  private static selectStrategy(
    rng: () => number,
    forceStrategy?: SceneStrategyId,
    previousStrategy?: SceneStrategyId,
    recentStrategies?: SceneStrategyId[]
  ): SceneStrategyMeta {
    if (forceStrategy) {
      const matched = SCENE_STRATEGIES.find((s) => s.id === forceStrategy);
      if (matched) return matched;
    }

    // Prioritize strategies not recently shown in the current session,
    // while strictly excluding immediate previousStrategy.
    let candidates = SCENE_STRATEGIES.filter((s) => s.id !== previousStrategy);

    if (recentStrategies && recentStrategies.length > 0) {
      const recentSet = new Set(recentStrategies);
      const unseen = candidates.filter((s) => !recentSet.has(s.id));
      if (unseen.length > 0) {
        candidates = unseen;
      }
    }

    const pool = candidates.length > 0 ? candidates : SCENE_STRATEGIES;
    const idx = Math.floor(rng() * pool.length);
    return pool[idx];
  }

  private static getStrategyVariants(strategy: SceneStrategyId): string[] {
    switch (strategy) {
      case 'cinematic_hero':
        return ['top_hero_framed_media', 'centered_spotlight_reveal', 'diagonal_editorial_hero'];
      case 'animated_typography':
        return ['kinetic_centered_stack', 'asymmetric_kinetic_split', 'geometric_poster_grid'];
      case 'split_screen':
        return ['vertical_50_50', 'vertical_asymmetric_media_focus', 'horizontal_top_bottom_split'];
      case 'floating_cards':
        return ['three_column_cascade', 'two_by_two_bento_grid', 'staggered_diagonal_deck'];
      case 'infographic_data':
        return ['kpi_cards_with_progress_bars', 'split_metrics_and_bars', 'executive_stat_pillars'];
      case 'timeline_process':
        return ['horizontal_rail_3_step', 'horizontal_rail_4_step', 'vertical_staircase_pipeline'];
    }
  }

  public static derivePalette(
    primaryInput: string,
    secondaryInput?: string,
    title?: string,
    language?: 'ar' | 'en' | 'auto'
  ): DerivedPalette {
    const primaryColor = normalizeHex(primaryInput, '#0062A8');
    const secondaryColor = normalizeHex(
      secondaryInput,
      deriveHarmonizedAccent(primaryColor, 0.34)
    );
    const accentColor = deriveHarmonizedAccent(primaryColor, 0.52);
    const deepBg = deriveDeepBackdrop(primaryColor);
    const isArabic =
      language === 'ar' || (language !== 'en' && /[\u0600-\u06FF]/.test(title || ''));

    return {
      primaryColor,
      secondaryColor,
      accentColor,
      backgroundColor: deepBg,
      textColor: '#F8FAFC',
      fontFamily: isArabic ? 'Cairo, sans-serif' : 'Inter, system-ui, sans-serif',
      borderRadius: 20,
      surfaceBg: hexToRgba(primaryColor, 0.11),
      surfaceElevatedBg: 'rgba(15, 23, 42, 0.88)',
      surfaceBorder: hexToRgba(primaryColor, 0.38),
      mutedTextColor: '#CBD5E1',
      highlightBg: hexToRgba(primaryColor, 0.42),
      glowColor: hexToRgba(primaryColor, 0.36),
      backdropGradient: `radial-gradient(ellipse at 50% 28%, ${hexToRgba(primaryColor, 0.34)} 0%, ${deepBg} 78%)`,
      trackBg: 'rgba(255, 255, 255, 0.14)',
    };
  }

  public static extractStructuredContent(
    request: SceneGenerationRequest,
    cleanTitle: string
  ): StructuredSceneContent {
    const combinedText = `${cleanTitle} ${request.subtitle || ''} ${request.content || ''}`;
    const hasArabicChars = /[\u0600-\u06FF]/.test(combinedText);

    const isArabic =
      request.language === 'ar'
        ? true
        : request.language === 'en'
        ? false
        : hasArabicChars;

    const direction: 'rtl' | 'ltr' =
      request.textDirection === 'rtl'
        ? 'rtl'
        : request.textDirection === 'ltr'
        ? 'ltr'
        : isArabic
        ? 'rtl'
        : 'ltr';

    const textAlign: 'right' | 'left' = direction === 'rtl' ? 'right' : 'left';
    const fontFamily = isArabic ? 'Cairo, sans-serif' : 'Inter, system-ui, sans-serif';

    const subtitle =
      (request.subtitle || '').trim() ||
      (isArabic
        ? 'تكوين بصري متكامل بالرسوميات الحركية الدقيقة وإخراج متوافق مع المتصفح'
        : 'Dynamic procedural motion composition engineered for crisp frame-by-frame playback');

    const badge =
      (request.badgeText || '').trim() ||
      (isArabic ? 'إنتاج معجم ستوديو • ذكاء بصري' : 'MUEJAM STUDIO • MOTION ENGINE');

    // Extract keywords from title for typographic emphasis
    const rawWords = cleanTitle
      .split(/[\s—–\-|,،:]+/)
      .map((w) => w.trim())
      .filter((w) => w.length > 2);

    const keywords: string[] = [];
    if (rawWords.length >= 2) {
      keywords.push(rawWords[0], rawWords[rawWords.length - 1]);
    } else if (rawWords.length === 1) {
      keywords.push(rawWords[0]);
    }

    // Parse user-supplied content lines or synthesize structured domain points anchored to title
    const rawSegments = (request.content || '')
      .split(/[\n•|؛;]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    const durationSec = Math.round(request.duration || 10);
    const fps = Math.round(request.fps || 30);
    const topicSummary =
      cleanTitle.length <= 54 ? cleanTitle : `${cleanTitle.slice(0, 51).replace(/\s+\S*$/, '')}...`;

    const defaultPoints = isArabic
      ? [
          { label: rawWords[0] || 'التصميم البصري', detail: `هيكلة حركية مخصصة لموضوع: ${topicSummary}` },
          { label: 'تزامن الإطارات', detail: `دقة إخراج بمعدل ${fps} إطار/ثانية وزمن ${durationSec} ثوانٍ` },
          { label: 'جودة العرض', detail: 'تباين ألوان متوازن مع الحفاظ على مناطق الأمان والوضوح' },
          { label: 'التصدير المباشر', detail: 'معالجة محلية متطابقة بين المعاينة وملف MP4' },
        ]
      : [
          { label: rawWords[0] || 'Visual Architecture', detail: `Modular motion hierarchy tailored for ${topicSummary}` },
          { label: 'Frame Precision', detail: `Deterministic ${fps} FPS timing over a ${durationSec}s sequence` },
          { label: 'Adaptive Contrast', detail: 'Automated safe-zone typography and multi-layer palette depth' },
          { label: 'Native WebCodecs', detail: 'Unified composition contract across Preview and MP4 export' },
        ];

    const bulletPoints =
      rawSegments.length >= 2
        ? rawSegments.slice(0, 4).map((seg, i) => {
            const parts = seg.split(/[:—-]/);
            if (parts.length >= 2) {
              return { label: parts[0].trim(), detail: parts.slice(1).join(' ').trim() };
            }
            return {
              label: isArabic ? `محور ${i + 1}` : `Key Point 0${i + 1}`,
              detail: seg,
            };
          })
        : defaultPoints;

    const metrics = isArabic
      ? [
          { label: 'كفاءة الرندرة الحركية', start: 0, end: 98, prefix: '', suffix: '%', progressPercent: 98 },
          { label: 'وضوح النصوص والتباين', start: 0, end: 94, prefix: '', suffix: '%', progressPercent: 94 },
          { label: 'تغطية المسار الإطاري', start: 0, end: fps * durationSec, prefix: '', suffix: ' إطار', progressPercent: 100 },
        ]
      : [
          { label: 'Composition Clarity Index', start: 0, end: 98, prefix: '', suffix: '%', progressPercent: 98 },
          { label: 'Visual Rhythm Score', start: 0, end: 92, prefix: '', suffix: '%', progressPercent: 92 },
          { label: 'Rendered Frame Span', start: 0, end: fps * durationSec, prefix: '', suffix: 'f', progressPercent: 100 },
        ];

    const steps = bulletPoints.map((bp, i) => ({
      stepNumber: `0${i + 1}`,
      title: bp.label,
      description: bp.detail,
    }));

    return {
      title: cleanTitle,
      subtitle,
      badge,
      isArabic,
      direction,
      textAlign,
      fontFamily,
      keywords,
      bulletPoints,
      metrics,
      steps,
    };
  }
}
