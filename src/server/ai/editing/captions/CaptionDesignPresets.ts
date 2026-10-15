import { CaptionDesignPreset, SemanticCaptionRole, CaptionEmphasis, CaptionAnimationSpec } from './caption-design.types';

export interface PresetDefaults {
  name: string;
  nameArabic: string;
  description: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: string | number;
  textColor: string;
  backgroundColor?: string;
  backgroundOpacity?: number;
  textShadow?: { enabled: boolean; color: string; blur: number; x: number; y: number };
  textStroke?: { enabled: boolean; width: number; color: string };
  defaultAnimation?: CaptionAnimationSpec;
  accentColor: string;
  secondaryAccentColor: string;
  badgeBackgroundColor?: string;
}

export const CAPTION_PRESET_CONFIGS: Record<CaptionDesignPreset, PresetDefaults> = {
  clean_professional: {
    name: 'Clean Professional',
    nameArabic: 'احترافي أنيق',
    description: 'خطوط واضحة مقروءة، خلفية داكنة خفيفة، وإبراز هادئ ومدروس للكلمات المفتاحية',
    fontFamily: 'Cairo, sans-serif',
    fontSize: 24,
    fontWeight: 700,
    textColor: '#FFFFFF',
    backgroundColor: '#000000',
    backgroundOpacity: 0.65,
    textShadow: { enabled: true, color: 'rgba(0,0,0,0.8)', blur: 4, x: 0, y: 2 },
    defaultAnimation: {
      in: { type: 'fade', duration: 0.25, easing: 'easeOut' },
      out: { type: 'fade', duration: 0.2, easing: 'easeIn' },
    },
    accentColor: '#FBBF24', // Amber/Gold
    secondaryAccentColor: '#38BDF8', // Sky Blue
    badgeBackgroundColor: 'rgba(251, 191, 36, 0.2)',
  },

  dynamic_creator: {
    name: 'Dynamic Creator',
    nameArabic: 'صانع محتوى ديناميكي (Reels/Shorts)',
    description: 'خطوط عريضة وقوية، خلفيات ملونة بارزة، وحركات دخول لافتة تلائم الفيديوهات السريعة',
    fontFamily: 'Cairo, sans-serif',
    fontSize: 28,
    fontWeight: 900,
    textColor: '#FFFFFF',
    backgroundColor: '#0F172A',
    backgroundOpacity: 0.85,
    textShadow: { enabled: true, color: '#000000', blur: 6, x: 2, y: 3 },
    defaultAnimation: {
      in: { type: 'pop', duration: 0.25, easing: 'easeOut' },
      out: { type: 'fade', duration: 0.2, easing: 'easeIn' },
    },
    accentColor: '#FACC15', // Neon Yellow
    secondaryAccentColor: '#4ADE80', // Electric Green
    badgeBackgroundColor: '#4338CA', // Indigo
  },

  cinematic: {
    name: 'Cinematic',
    nameArabic: 'سينمائي وثائقي',
    description: 'طباعة راقية مع تباعد حروف مدروس، تدرج ظلال ناعم، وحركات انسيابية بطيئة',
    fontFamily: 'Cairo, sans-serif',
    fontSize: 22,
    fontWeight: 600,
    textColor: '#F8FAFC',
    backgroundColor: undefined, // Pure text with shadow
    backgroundOpacity: 0,
    textShadow: { enabled: true, color: 'rgba(0,0,0,0.95)', blur: 10, x: 0, y: 3 },
    defaultAnimation: {
      in: { type: 'fade', duration: 0.45, easing: 'easeOut' },
      out: { type: 'fade', duration: 0.35, easing: 'easeIn' },
    },
    accentColor: '#E2E8F0', // Platinum
    secondaryAccentColor: '#D97706', // Warm Ochre
    badgeBackgroundColor: undefined,
  },

  educational: {
    name: 'Educational / Technical',
    nameArabic: 'تعليمي وتقني',
    description: 'تركيز فائق على القراءة، تمييز واضح للمصطلحات التقنية والأرقام والإحصائيات',
    fontFamily: 'Cairo, sans-serif',
    fontSize: 24,
    fontWeight: 700,
    textColor: '#FFFFFF',
    backgroundColor: '#0F172A',
    backgroundOpacity: 0.9,
    textShadow: { enabled: true, color: '#000000', blur: 4, x: 0, y: 1 },
    defaultAnimation: {
      in: { type: 'slide', direction: 'up', duration: 0.28, easing: 'easeOut' },
      out: { type: 'fade', duration: 0.2, easing: 'easeIn' },
    },
    accentColor: '#38BDF8', // Cyan for tech terms
    secondaryAccentColor: '#F59E0B', // Amber for statistics
    badgeBackgroundColor: '#1E293B',
  },

  minimal_subtitle: {
    name: 'Minimal Subtitle',
    nameArabic: 'ترجمة كلاسيكية بسيطة',
    description: 'نصوص واضحة بحدود وظلال هادئة دون خلفيات ثقيلة أو حركات مشتتة',
    fontFamily: 'Cairo, sans-serif',
    fontSize: 22,
    fontWeight: 600,
    textColor: '#FFFFFF',
    backgroundColor: undefined,
    backgroundOpacity: 0,
    textStroke: { enabled: true, width: 2, color: '#000000' },
    textShadow: { enabled: true, color: '#000000', blur: 4, x: 1, y: 2 },
    defaultAnimation: {
      in: { type: 'none', duration: 0 },
      out: { type: 'none', duration: 0 },
    },
    accentColor: '#FACC15',
    secondaryAccentColor: '#38BDF8',
    badgeBackgroundColor: undefined,
  },
};

/**
 * Resolves styles and animations based on preset defaults and contextual semantic role.
 */
export function resolvePresetStyles(
  preset: CaptionDesignPreset,
  role: SemanticCaptionRole,
  isOpeningCaption: boolean = false
) {
  const config = CAPTION_PRESET_CONFIGS[preset] || CAPTION_PRESET_CONFIGS.clean_professional;

  let fontSize = config.fontSize;
  let fontWeight = config.fontWeight;
  let backgroundColor = config.backgroundColor;
  let backgroundOpacity = config.backgroundOpacity;
  let textColor = config.textColor;
  let animation: CaptionAnimationSpec = JSON.parse(JSON.stringify(config.defaultAnimation || {}));

  // Contextual modifications based on Semantic Role
  switch (role) {
    case 'hook':
      fontSize = Math.round(config.fontSize * 1.25);
      fontWeight = 900;
      if (preset === 'dynamic_creator') {
        backgroundColor = '#4F46E5'; // Vibrant purple/indigo badge for hook
        backgroundOpacity = 0.95;
        textColor = '#FFFFFF';
        animation = {
          in: { type: 'pop', duration: 0.3, easing: 'easeOut' },
          out: { type: 'fade', duration: 0.2, easing: 'easeIn' },
        };
      } else if (preset === 'clean_professional') {
        backgroundColor = '#18181B';
        backgroundOpacity = 0.85;
      }
      break;

    case 'statistic':
    case 'technical_term':
      fontWeight = Math.max(Number(fontWeight) || 700, 800);
      break;

    case 'question':
      fontWeight = 800;
      if (preset === 'dynamic_creator' || preset === 'educational') {
        animation = {
          in: { type: 'slide', direction: 'up', duration: 0.25, easing: 'easeOut' },
          out: { type: 'fade', duration: 0.2, easing: 'easeIn' },
        };
      }
      break;

    case 'conclusion':
      fontWeight = 800;
      break;

    case 'normal':
    default:
      // Standard restrained styling
      break;
  }

  return {
    fontFamily: config.fontFamily,
    fontSize,
    fontWeight,
    color: textColor,
    backgroundColor,
    backgroundOpacity,
    textShadow: config.textShadow,
    textStroke: config.textStroke,
    animation,
    accentColor: config.accentColor,
    secondaryAccentColor: config.secondaryAccentColor,
    badgeBackgroundColor: config.badgeBackgroundColor,
  };
}
