/**
 * Muejam Studio — Dynamic Scene Generation Engine v1 Types
 *
 * Uses the canonical MotionGraphicsDocument / MotionElement contracts
 * from src/lib/motion-graphics/types.ts without duplicating document schemas.
 */

import {
  CompositionLayoutId,
  MotionGraphicsDocument,
  MotionStyleTokens,
} from '../types';

export type SceneStrategyId =
  | 'cinematic_hero'
  | 'animated_typography'
  | 'split_screen'
  | 'floating_cards'
  | 'infographic_data'
  | 'timeline_process';

export interface SceneStrategyMeta {
  readonly id: SceneStrategyId;
  readonly layoutId: CompositionLayoutId;
  readonly labelEn: string;
  readonly labelAr: string;
  readonly descriptionEn: string;
}

export const SCENE_STRATEGIES: readonly SceneStrategyMeta[] = [
  {
    id: 'cinematic_hero',
    layoutId: 'hero_showcase',
    labelEn: 'Cinematic Hero',
    labelAr: 'بطل سينمائي (Cinematic Hero)',
    descriptionEn: 'Atmospheric full-bleed stage with glowing light orbs, framed visual transition, and dramatic headline.',
  },
  {
    id: 'animated_typography',
    layoutId: 'kinetic_centered_headline',
    labelEn: 'Animated Typography',
    labelAr: 'تايبوجرافي حركي (Animated Typography)',
    descriptionEn: 'Bold kinetic typographic composition with highlighted keywords, geometric accent bands, and rhythmic motion.',
  },
  {
    id: 'split_screen',
    layoutId: 'split_vertical_left_panel',
    labelEn: 'Split Screen',
    labelAr: 'تقسيم الشاشة (Split Screen)',
    descriptionEn: 'Coordinated dual-panel composition pairing crisp editorial copy with framed visual media and an animated beam divider.',
  },
  {
    id: 'floating_cards',
    layoutId: 'feature_grid',
    labelEn: 'Floating Information Cards',
    labelAr: 'بطاقات معلومات عائمة (Floating Cards)',
    descriptionEn: 'Modular multi-card spatial layout with numbered highlights, elevation shadows, and floating stagger choreography.',
  },
  {
    id: 'infographic_data',
    layoutId: 'infographic_stat_grid',
    labelEn: 'Infographic / Data Visualization',
    labelAr: 'إنفوجرافيك وبيانات (Infographic & Data)',
    descriptionEn: 'Data storytelling grid combining animated KPI counters, progressive fill gauges, and structured analytics cards.',
  },
  {
    id: 'timeline_process',
    layoutId: 'horizontal_process_timeline',
    labelEn: 'Timeline / Process Visualization',
    labelAr: 'خط زمني ومراحل (Timeline & Process)',
    descriptionEn: 'Sequential process rail with progressive node reveals, animated connectors, and step-by-step milestone copy.',
  },
];

export interface SceneGenerationRequest {
  /** Primary display title / user prompt headline */
  title: string;
  /** Optional supporting subtitle */
  subtitle?: string;
  /** Optional body text / comma or newline separated highlights */
  content?: string;
  /** Optional small eyebrow badge label */
  badgeText?: string;
  /** Brand primary hex color (e.g. #0062A8) */
  primaryColor: string;
  /** Brand secondary/accent hex color (auto-harmonized if omitted) */
  secondaryColor?: string;
  /** Scene duration in seconds (default 10) */
  duration?: number;
  /** Canvas width in design pixels (default 1920) */
  width?: number;
  /** Canvas height in design pixels (default 1080) */
  height?: number;
  /** Frames per second (default 30) */
  fps?: number;
  /** Language override or auto-detection */
  language?: 'ar' | 'en' | 'auto';
  /** Text direction override or auto-detection */
  textDirection?: 'rtl' | 'ltr' | 'auto';
  /** Deterministic seed / generationId string or number */
  seed?: string | number;
  /** Immediately preceding strategy to avoid consecutive repetition */
  previousStrategy?: SceneStrategyId;
  /** Optional list of recently used strategies to prioritize unseen compositions deterministically */
  recentStrategies?: SceneStrategyId[];
  /** Optional explicit strategy selection while keeping deterministic sub-variation */
  forceStrategy?: SceneStrategyId;
  /** Optional valid image path/URL for media-capable strategies */
  mediaUrl?: string;
}

export interface DerivedPalette extends MotionStyleTokens {
  secondaryColor: string;
  surfaceBg: string;
  surfaceElevatedBg: string;
  surfaceBorder: string;
  mutedTextColor: string;
  highlightBg: string;
  glowColor: string;
  backdropGradient: string;
  trackBg: string;
}

export interface StructuredSceneContent {
  title: string;
  subtitle: string;
  badge: string;
  isArabic: boolean;
  direction: 'rtl' | 'ltr';
  textAlign: 'right' | 'left';
  fontFamily: string;
  keywords: string[];
  bulletPoints: Array<{ label: string; detail: string }>;
  metrics: Array<{ label: string; start: number; end: number; prefix: string; suffix: string; progressPercent: number }>;
  steps: Array<{ stepNumber: string; title: string; description: string }>;
}

export interface VariationPlan {
  seed: string;
  seedHash: number;
  strategyMeta: SceneStrategyMeta;
  /** Strategy sub-variant name (e.g. 'left_media' vs 'right_media' vs 'horizontal_split') */
  variantName: string;
  variantIndex: number;
  /** Layout polarity flip flag */
  flippedPolarity: boolean;
  /** Motion feel preset group */
  motionStyle: 'smooth' | 'snappy' | 'editorial';
  palette: DerivedPalette;
  structuredContent: StructuredSceneContent;
  mediaUrl: string;
}

export interface SceneValidationReport {
  valid: boolean;
  errors: string[];
  warnings: string[];
  stats: {
    elementCount: number;
    textElementCount: number;
    overlapConflicts: number;
    outOfBoundsCount: number;
    isSerializable: boolean;
  };
}

export interface SceneGenerationResult {
  document: MotionGraphicsDocument;
  strategy: SceneStrategyId;
  strategyLabelEn: string;
  strategyLabelAr: string;
  variantName: string;
  seed: string;
  seedHash: number;
  validation: SceneValidationReport;
}
