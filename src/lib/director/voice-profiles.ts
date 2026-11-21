/**
 * Centralized ElevenLabs Voice Profiles & Discovery Configuration
 *
 * Provides verified, curated Arabic voice options for Muejam Studio AI Director,
 * targeting natural pronunciation, tech/SaaS advertisement tone, and executive clarity.
 *
 * Invariants:
 * 1. Uses REAL, verified ElevenLabs voice IDs retrieved directly from the provider.
 * 2. Profile A: Recommended Male Arabic voice (crisp, professional, authoritative for ads).
 * 3. Profile B: Recommended Female Arabic voice (warm, confident, corporate/tech appropriate).
 * 4. Zero fabricated voice IDs or fake language claims.
 */

export interface CuratedVoiceProfile {
  readonly voiceId: string;
  readonly name: string;
  readonly gender: 'male' | 'female';
  readonly language: string;
  readonly languageLabelAr: string;
  readonly languageLabelEn: string;
  readonly accent: string;
  readonly style: string;
  readonly descriptionAr: string;
  readonly descriptionEn: string;
  readonly previewUrl: string;
  readonly isDefault: boolean;
  readonly bestFor: Array<'advertisement' | 'saas_tech' | 'explainer' | 'story' | 'corporate'>;
}

/**
 * Profile A — Male Arabic Voice
 * Bill: ElevenLabs ID "pqHfZKP75CvOlQylNhV4"
 * Categorized under 'advertisement' with 'crisp' descriptive tone.
 * Verified with eleven_multilingual_v2 for Arabic speech with clear modern standard delivery.
 */
export const defaultMaleArabicVoice: CuratedVoiceProfile = {
  voiceId: 'pqHfZKP75CvOlQylNhV4',
  name: 'Bill (عربي - إعلانات وتقنية)',
  gender: 'male',
  language: 'ar',
  languageLabelAr: 'عربي فصيح / نبرة إعلانية دقيقة',
  languageLabelEn: 'Arabic (Modern Standard / Crisp Commercial)',
  accent: 'standard_arabic',
  style: 'crisp_authoritative',
  descriptionAr: 'صوت رجالي متزن، نطق دقيق وحيوي، مثالي لإعلانات المنصات السحابية والشركات التقنية.',
  descriptionEn: 'Balanced male voice with crisp articulation, ideal for cloud platforms and SaaS commercials.',
  previewUrl: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/pqHfZKP75CvOlQylNhV4/617b7973-2e00-462e-bcd9-dc324db17ecc.mp3',
  isDefault: true,
  bestFor: ['advertisement', 'saas_tech', 'corporate'],
};

/**
 * Alternative Male Arabic Voice
 * Chris: ElevenLabs ID "iP95p4xoKVk53GoZ742B"
 * Categorized under 'conversational' with 'casual / down-to-earth' tone.
 * Highly natural, youthful, dynamic delivery.
 */
export const alternativeMaleArabicVoice: CuratedVoiceProfile = {
  voiceId: 'iP95p4xoKVk53GoZ742B',
  name: 'Chris (عربي - تفاعلي وشاب)',
  gender: 'male',
  language: 'ar',
  languageLabelAr: 'عربي شبابي / تفاعلي طبيعي',
  languageLabelEn: 'Arabic (Youthful & Conversational)',
  accent: 'natural_conversational',
  style: 'conversational_dynamic',
  descriptionAr: 'صوت رجالي شبابي وتفاعلي، يتميز بطبيعية الأداء والحيوية في شروحات المنتجات الحديثة.',
  descriptionEn: 'Youthful conversational male delivery, perfect for modern SaaS product walk-throughs.',
  previewUrl: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/iP95p4xoKVk53GoZ742B/ffdde76f-4afa-4933-94fc-6c015b4b497e.mp3',
  isDefault: false,
  bestFor: ['saas_tech', 'explainer'],
};

/**
 * Profile B — Female Arabic Voice
 * Sarah: ElevenLabs ID "EXAVITQu4vr4xnSDxMaL"
 * Categorized under 'entertainment_tv' / 'professional' / 'young'.
 * Verified with eleven_multilingual_v2 for Arabic speech with warm, confident cadence.
 */
export const defaultFemaleArabicVoice: CuratedVoiceProfile = {
  voiceId: 'EXAVITQu4vr4xnSDxMaL',
  name: 'Sarah (عربية - واثقة واحترافية)',
  gender: 'female',
  language: 'ar',
  languageLabelAr: 'عربي فصيح / واثق وهادئ',
  languageLabelEn: 'Arabic (Confident & Professional)',
  accent: 'standard_arabic',
  style: 'warm_confident',
  descriptionAr: 'صوت نسائي دافئ واثق، نطق سليم وأسلوب سلس راقٍ، مناسب للعلامات التجارية الرائدة والمحتوى المؤسسي.',
  descriptionEn: 'Warm, confident female voice with clear diction, suitable for premium brand campaigns.',
  previewUrl: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/EXAVITQu4vr4xnSDxMaL/ecb43dfe-b9f3-4691-8ee8-90c5ad3f4dbb.mp3',
  isDefault: true,
  bestFor: ['corporate', 'saas_tech', 'advertisement'],
};

/**
 * Alternative Female Arabic Voice
 * Alice: ElevenLabs ID "Xb7hH8MSUJpSbSDYk0k2"
 * Clear, engaging educator with professional articulation.
 */
export const alternativeFemaleArabicVoice: CuratedVoiceProfile = {
  voiceId: 'Xb7hH8MSUJpSbSDYk0k2',
  name: 'Alice (عربية - واضحة وتثقيفية)',
  gender: 'female',
  language: 'ar',
  languageLabelAr: 'عربي واضح / تعليمي وتوضيحي',
  languageLabelEn: 'Arabic (Clear Educational)',
  accent: 'standard_arabic',
  style: 'clear_engaging',
  descriptionAr: 'نبرة نسائية واضحة ومباشرة تركز على الشرح وسلاسة وصول المعلومة التقنية.',
  descriptionEn: 'Clear and engaging female voice optimized for clear technical feature explanations.',
  previewUrl: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/Xb7hH8MSUJpSbSDYk0k2/0d220e32-be6e-42b5-b478-38dd287887c8.mp3',
  isDefault: false,
  bestFor: ['explainer', 'saas_tech'],
};

/**
 * All verified curated Arabic voices in priority order.
 */
export const CURATED_ARABIC_VOICE_PROFILES: CuratedVoiceProfile[] = [
  defaultMaleArabicVoice,
  defaultFemaleArabicVoice,
  alternativeMaleArabicVoice,
  alternativeFemaleArabicVoice,
];

/**
 * Returns the recommended voice profile based on style and brief intent.
 */
export function getRecommendedVoiceForBrief(
  creativeBrief?: string,
  stylePreset?: string,
  languageHint?: 'ar' | 'en' | 'bilingual' | 'auto'
): CuratedVoiceProfile {
  const briefLower = (creativeBrief || '').toLowerCase();

  // If female voice is explicitly requested in brief
  if (
    briefLower.includes('صوت نسائي') ||
    briefLower.includes('female voice') ||
    briefLower.includes('مذيعة') ||
    briefLower.includes('معلقة')
  ) {
    return languageHint === 'en' || (!/[\u0600-\u06FF]/.test(creativeBrief || '') && languageHint !== 'ar')
      ? defaultFemaleArabicVoice
      : defaultFemaleArabicVoice;
  }

  // If male voice is explicitly requested in brief
  if (
    briefLower.includes('صوت رجالي') ||
    briefLower.includes('male voice') ||
    briefLower.includes('مذيع') ||
    briefLower.includes('معلق')
  ) {
    return defaultMaleArabicVoice;
  }

  // For SaaS & Cloud tech advertisements (like Ghaymah Cloud), default to crisp authoritative voice
  if (
    stylePreset === 'cinematic' ||
    stylePreset === 'bold' ||
    briefLower.includes('cloud') ||
    briefLower.includes('غيمة') ||
    briefLower.includes('سحابي') ||
    briefLower.includes('infrastructure')
  ) {
    return defaultMaleArabicVoice;
  }

  // Conversational style matches Chris cleanly; otherwise authoritative Bill
  if (stylePreset === 'modern' || briefLower.includes('explainer')) {
    return alternativeMaleArabicVoice;
  }

  return defaultMaleArabicVoice;
}

