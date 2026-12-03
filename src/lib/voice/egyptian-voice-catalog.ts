/**
 * Muejam Studio — Curated Egyptian Arabic Voice Catalog, Narration Presets & Model Capability Contracts
 *
 * All seeded voice entries correspond to genuine ElevenLabs shared/account voices verified
 * directly via GET /v1/shared-voices & GET /v2/voices with locale `ar-EG` and accent `egyptian`.
 *
 * UI components consume neutral domain labels without exposing underlying provider identifiers.
 */

import type { NarrationControlSettings, NarrationPresetId } from '@/lib/types';

export type EgyptianVoiceCurationStatus =
  | 'discovered'
  | 'shortlisted'
  | 'auditioned'
  | 'approved'
  | 'rejected';

export type EgyptianCatalogBucket =
  | 'male_premium_commercial'
  | 'male_youthful_natural'
  | 'male_deep_documentary'
  | 'male_corporate'
  | 'female_premium_commercial'
  | 'female_warm_natural'
  | 'female_energetic_social'
  | 'female_documentary';

export type VoiceStyleFilterTag =
  | 'advertisement'
  | 'documentary'
  | 'conversational'
  | 'corporate'
  | 'energetic'
  | 'calm'
  | 'deep';

export interface VerifiedLanguageEntry {
  language: string;
  modelId?: string;
  accent?: string;
  locale?: string | null;
  previewUrl?: string;
}

export interface EgyptianCatalogVoice {
  voiceId: string;
  publicOwnerId?: string;
  name: string;
  displayNameAr: string;
  displayNameEn: string;
  gender: 'male' | 'female';
  age?: 'young' | 'middle_aged' | 'old' | string;
  language: string;
  locale?: string;
  accent: string;
  isEgyptianVerified: boolean;
  category: string;
  catalogBucket: EgyptianCatalogBucket;
  styleTags: VoiceStyleFilterTag[];
  useCase?: string;
  descriptive?: string;
  description: string;
  descriptionAr: string;
  descriptionEn: string;
  previewUrl: string;
  proxiedPreviewUrl?: string;
  verifiedLanguages: VerifiedLanguageEntry[];
  supportedModels: string[];
  rate?: number;
  clonedByCount?: number;
  usageCharacterCount1y?: number;
  freeUsersAllowed?: boolean;
  liveModerationEnabled?: boolean;
  noticePeriod?: number | null;
  requiresAccountEnrollment: boolean;
  enrolledInAccount: boolean;
  curationStatus: EgyptianVoiceCurationStatus;
  shortlistRound?: number;
  isFavorite?: boolean;
  auditionAudioUrl?: string;
  proxiedAuditionUrl?: string;
  auditionCacheKey?: string;
  auditionDurationSec?: number;
  auditionModelId?: string;
  auditionedAt?: string;
  approvedAt?: string;
  curationNotes?: string;
}

export const STANDARD_EGYPTIAN_AUDITION_SCRIPT =
  'بص، مشروعك يستاهل صوت يعبّر عنه صح. مع غيمة كلاود، تقدر تبدأ بقوة، وتكبر مشروعك بثقة، من غير ما البنية التحتية توقف طموحك.';

export const DEFAULT_AUDITION_MODEL_ID = 'eleven_multilingual_v2';

export const STANDARD_AUDITION_SETTINGS: Required<
  Pick<
    NarrationControlSettings,
    'presetId' | 'stability' | 'similarityBoost' | 'style' | 'speed' | 'useSpeakerBoost'
  >
> = {
  presetId: 'premium_ad',
  stability: 0.48,
  similarityBoost: 0.78,
  style: 0.25,
  speed: 1.0,
  useSpeakerBoost: true,
};

export interface NarrationPresetDefinition {
  id: NarrationPresetId;
  labelAr: string;
  labelEn: string;
  descriptionAr: string;
  descriptionEn: string;
  controls: Required<
    Pick<
      NarrationControlSettings,
      'presetId' | 'stability' | 'similarityBoost' | 'style' | 'speed' | 'useSpeakerBoost'
    >
  >;
}

export const NARRATION_PRESETS: Record<NarrationPresetId, NarrationPresetDefinition> = {
  premium_ad: {
    id: 'premium_ad',
    labelAr: 'إعلان فاخر',
    labelEn: 'Premium Advertisement',
    descriptionAr: 'نبرة إعلانية متزنة وواضحة ومقنعة للإعلانات التجارية والتقنية.',
    descriptionEn: 'Balanced, crisp, persuasive commercial delivery.',
    controls: {
      presetId: 'premium_ad',
      stability: 0.48,
      similarityBoost: 0.78,
      style: 0.25,
      speed: 1.0,
      useSpeakerBoost: true,
    },
  },
  natural_egyptian: {
    id: 'natural_egyptian',
    labelAr: 'مصري طبيعي',
    labelEn: 'Natural Egyptian',
    descriptionAr: 'إلقاء مصري تلقائي دافئ وقريب من المستمع.',
    descriptionEn: 'Warm, relaxed everyday Egyptian cadence.',
    controls: {
      presetId: 'natural_egyptian',
      stability: 0.42,
      similarityBoost: 0.75,
      style: 0.18,
      speed: 1.0,
      useSpeakerBoost: true,
    },
  },
  corporate: {
    id: 'corporate',
    labelAr: 'مؤسسي',
    labelEn: 'Corporate',
    descriptionAr: 'نبرة رسمية ثابتة وموثوقة للعروض المؤسسية والشركات.',
    descriptionEn: 'Steady, authoritative corporate narration.',
    controls: {
      presetId: 'corporate',
      stability: 0.62,
      similarityBoost: 0.8,
      style: 0.1,
      speed: 0.98,
      useSpeakerBoost: true,
    },
  },
  documentary: {
    id: 'documentary',
    labelAr: 'وثائقي',
    labelEn: 'Documentary',
    descriptionAr: 'إيقاع رزين عميق للسرد الوثائقي والقصصي.',
    descriptionEn: 'Rich, measured documentary storytelling pace.',
    controls: {
      presetId: 'documentary',
      stability: 0.58,
      similarityBoost: 0.8,
      style: 0.16,
      speed: 0.94,
      useSpeakerBoost: true,
    },
  },
  energetic_social: {
    id: 'energetic_social',
    labelAr: 'سوشيال حماسي',
    labelEn: 'Energetic Social Media',
    descriptionAr: 'إلقاء سريع وحيوي يجذب الانتباه في فيديوهات السوشيال القصيرة.',
    descriptionEn: 'Bright, fast-paced hook-ready social delivery.',
    controls: {
      presetId: 'energetic_social',
      stability: 0.36,
      similarityBoost: 0.75,
      style: 0.35,
      speed: 1.06,
      useSpeakerBoost: true,
    },
  },
};

export interface VoiceModelCapabilitySpec {
  modelId: string;
  supportsArabic: boolean;
  supportsStyle: boolean;
  supportsSpeakerBoost: boolean;
  supportsLanguageCode: boolean;
  supportsSpeed: boolean;
}

export const VOICE_MODEL_CAPABILITIES: Record<string, VoiceModelCapabilitySpec> = {
  eleven_multilingual_v2: {
    modelId: 'eleven_multilingual_v2',
    supportsArabic: true,
    supportsStyle: true,
    supportsSpeakerBoost: true,
    supportsLanguageCode: false, // ElevenLabs v2 rejects `language_code`; detects Arabic directly from script
    supportsSpeed: true,
  },
  eleven_turbo_v2_5: {
    modelId: 'eleven_turbo_v2_5',
    supportsArabic: true,
    supportsStyle: false,
    supportsSpeakerBoost: false,
    supportsLanguageCode: true,
    supportsSpeed: true,
  },
  eleven_flash_v2_5: {
    modelId: 'eleven_flash_v2_5',
    supportsArabic: true,
    supportsStyle: false,
    supportsSpeakerBoost: false,
    supportsLanguageCode: true,
    supportsSpeed: true,
  },
  eleven_v3: {
    modelId: 'eleven_v3',
    supportsArabic: true,
    supportsStyle: false,
    supportsSpeakerBoost: false,
    supportsLanguageCode: true,
    supportsSpeed: true,
  },
  eleven_v3_conversational: {
    modelId: 'eleven_v3_conversational',
    supportsArabic: true,
    supportsStyle: false,
    supportsSpeakerBoost: true,
    supportsLanguageCode: true,
    supportsSpeed: true,
  },
  eleven_v4: {
    modelId: 'eleven_v4',
    supportsArabic: true,
    supportsStyle: false,
    supportsSpeakerBoost: false,
    supportsLanguageCode: true,
    supportsSpeed: true,
  },
  eleven_v4_turbo: {
    modelId: 'eleven_v4_turbo',
    supportsArabic: true,
    supportsStyle: false,
    supportsSpeakerBoost: false,
    supportsLanguageCode: true,
    supportsSpeed: true,
  },
};

function clampRange(value: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.round(Math.min(max, Math.max(min, value)) * 100) / 100;
}

export function resolveNarrationControls(
  input?: NarrationControlSettings | null
): NarrationControlSettings {
  const preset =
    input?.presetId && NARRATION_PRESETS[input.presetId]
      ? NARRATION_PRESETS[input.presetId].controls
      : STANDARD_AUDITION_SETTINGS;

  return {
    presetId: input?.presetId || preset.presetId,
    stability: clampRange(input?.stability, 0.05, 1.0, preset.stability),
    similarityBoost: clampRange(input?.similarityBoost, 0.05, 1.0, preset.similarityBoost),
    style: clampRange(input?.style, 0.0, 1.0, preset.style),
    speed: clampRange(input?.speed, 0.7, 1.2, preset.speed),
    useSpeakerBoost:
      typeof input?.useSpeakerBoost === 'boolean'
        ? input.useSpeakerBoost
        : preset.useSpeakerBoost,
    languageCode: input?.languageCode || 'ar',
    modelId: input?.modelId || DEFAULT_AUDITION_MODEL_ID,
  };
}

export interface NormalizedProviderTtsPayload {
  modelId: string;
  languageCode?: string;
  voiceSettings: {
    stability: number;
    similarity_boost: number;
    style?: number;
    use_speaker_boost?: boolean;
    speed?: number;
  };
}

/**
 * Maps Studio narration controls strictly to parameters supported by the chosen TTS model.
 */
export function normalizeNarrationControlsForModel(
  input?: NarrationControlSettings | null,
  explicitModelId?: string
): NormalizedProviderTtsPayload {
  const resolved = resolveNarrationControls(input);
  const modelId = explicitModelId || resolved.modelId || DEFAULT_AUDITION_MODEL_ID;
  const caps =
    VOICE_MODEL_CAPABILITIES[modelId] || VOICE_MODEL_CAPABILITIES[DEFAULT_AUDITION_MODEL_ID];

  const voiceSettings: NormalizedProviderTtsPayload['voiceSettings'] = {
    stability: resolved.stability ?? 0.48,
    similarity_boost: resolved.similarityBoost ?? 0.78,
  };

  if (caps.supportsStyle && typeof resolved.style === 'number') {
    voiceSettings.style = resolved.style;
  }
  if (caps.supportsSpeakerBoost && typeof resolved.useSpeakerBoost === 'boolean') {
    voiceSettings.use_speaker_boost = resolved.useSpeakerBoost;
  }
  if (caps.supportsSpeed && typeof resolved.speed === 'number' && resolved.speed !== 1.0) {
    voiceSettings.speed = resolved.speed;
  }

  return {
    modelId,
    ...(caps.supportsLanguageCode && resolved.languageCode
      ? { languageCode: resolved.languageCode }
      : {}),
    voiceSettings,
  };
}

export function buildNarrationCacheFingerprint(
  controls?: NarrationControlSettings | null,
  modelId: string = DEFAULT_AUDITION_MODEL_ID
): string {
  const normalized = normalizeNarrationControlsForModel(controls, modelId);
  const vs = normalized.voiceSettings;
  return [
    normalized.modelId,
    normalized.languageCode || 'auto',
    vs.stability.toFixed(2),
    vs.similarity_boost.toFixed(2),
    (vs.style ?? 0).toFixed(2),
    vs.use_speaker_boost === false ? '0' : '1',
    (vs.speed ?? 1.0).toFixed(2),
  ].join('|');
}

export function toVoicePreviewProxyUrl(rawUrl?: string | null): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/api/') || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    return trimmed;
  }
  return `/api/voice/preview?url=${encodeURIComponent(trimmed)}`;
}

export const CATALOG_BUCKET_LABELS: Record<
  EgyptianCatalogBucket,
  { ar: string; en: string; gender: 'male' | 'female' }
> = {
  male_premium_commercial: { ar: 'إعلاني فاخر — رجالي', en: 'Male — Premium Commercial', gender: 'male' },
  male_youthful_natural: { ar: 'شبابي طبيعي — رجالي', en: 'Male — Youthful & Natural', gender: 'male' },
  male_deep_documentary: { ar: 'وثائقي عميق — رجالي', en: 'Male — Deep Documentary', gender: 'male' },
  male_corporate: { ar: 'مؤسسي رصين — رجالي', en: 'Male — Corporate Narration', gender: 'male' },
  female_premium_commercial: { ar: 'إعلاني فاخر — نسائي', en: 'Female — Premium Commercial', gender: 'female' },
  female_warm_natural: { ar: 'دافئ طبيعي — نسائي', en: 'Female — Warm & Natural', gender: 'female' },
  female_energetic_social: { ar: 'سوشيال حيوي — نسائي', en: 'Female — Energetic Social', gender: 'female' },
  female_documentary: { ar: 'سرد وثائقي — نسائي', en: 'Female — Documentary Narration', gender: 'female' },
};

/**
 * 10 curated real Egyptian Arabic voices retrieved directly from ElevenLabs (`locale: ar-EG`, `accent: egyptian`).
 * First 5 form the Round-1 Audition Shortlist (`curationStatus: 'shortlisted'`, awaiting human listening/approval).
 * None are pre-marked `'approved'` until verified and selected by the product owner.
 */
export const SEEDED_EGYPTIAN_VOICES: EgyptianCatalogVoice[] = [
  // ===== Round-1 Shortlisted Candidates (5) =====
  {
    voiceId: 'BAcyfIOQmiuLCZbzasVg',
    publicOwnerId: '7cb16e102b762d8c0d1fa6503a100fdbb0828fe370738660540396b63d594bab',
    name: 'Hanafito - Commercials',
    displayNameAr: 'حنفيتو — إعلانات تجارية',
    displayNameEn: 'Hanafito — Commercials',
    gender: 'male',
    age: 'middle_aged',
    language: 'ar',
    locale: 'ar-EG',
    accent: 'egyptian',
    isEgyptianVerified: true,
    category: 'professional',
    catalogBucket: 'male_premium_commercial',
    styleTags: ['advertisement', 'energetic'],
    useCase: 'advertisement',
    descriptive: 'upbeat',
    description:
      'Native Egyptian Arabic male voice crafted for high-impact commercials and advertising; energetic, charismatic, and expressive.',
    descriptionAr: 'صوت مصري رجالي مصمم للإعلانات التجارية عالية التأثير، حيوي وواثق ومعبّر.',
    descriptionEn: 'Native Egyptian male voice crafted for high-impact commercial campaigns with confident presence.',
    previewUrl:
      'https://storage.googleapis.com/eleven-public-prod/database/workspace/5e747f4268f64af48e9970b08183cc09/voices/BAcyfIOQmiuLCZbzasVg/U22jLI0E193O4WGyGEVt.mp3',
    verifiedLanguages: [
      { language: 'ar', modelId: 'eleven_multilingual_v2', accent: 'egyptian', locale: 'ar-EG' },
      { language: 'ar', modelId: 'eleven_turbo_v2_5', accent: 'egyptian', locale: 'ar-EG' },
      { language: 'ar', modelId: 'eleven_v4', accent: 'egyptian', locale: 'ar-EG' },
    ],
    supportedModels: ['eleven_multilingual_v2', 'eleven_turbo_v2_5', 'eleven_flash_v2_5', 'eleven_v4', 'eleven_v4_turbo'],
    rate: 1,
    clonedByCount: 879,
    usageCharacterCount1y: 3227366,
    freeUsersAllowed: false,
    liveModerationEnabled: false,
    noticePeriod: 730,
    requiresAccountEnrollment: true,
    enrolledInAccount: false,
    curationStatus: 'shortlisted',
    shortlistRound: 1,
  },
  {
    voiceId: 'PmRaqkJ2uk3Y9jrp9UjJ',
    publicOwnerId: '7f327d7004f4b03209c9ab261a20a69012fc9f69de23345452df0d321462d252',
    name: 'Mawardy - Warm, Natural Egyptian',
    displayNameAr: 'ماوردي — مصري شبابي دافئ',
    displayNameEn: 'Mawardy — Warm, Natural Egyptian',
    gender: 'male',
    age: 'young',
    language: 'ar',
    locale: 'ar-EG',
    accent: 'egyptian',
    isEgyptianVerified: true,
    category: 'professional',
    catalogBucket: 'male_youthful_natural',
    styleTags: ['conversational', 'advertisement', 'calm'],
    useCase: 'social_media',
    descriptive: 'casual',
    description:
      'Young Egyptian male voice speaking everyday Masri with clear diction and a warm, friendly tone for reels, ads, and explainers.',
    descriptionAr: 'صوت مصري شبابي طبيعي ودافئ بالعامية المصرية الواضحة للإعلانات والشروحات والسوشيال.',
    descriptionEn: 'Natural young Egyptian male delivery speaking everyday Masri with clear diction and warmth.',
    previewUrl:
      'https://storage.googleapis.com/eleven-public-prod/database/workspace/feb2e0da58024f4583f359c4ba50147e/voices/PmRaqkJ2uk3Y9jrp9UjJ/427186ca-1cbe-4753-95af-6481dcf74de9.mp3',
    verifiedLanguages: [
      { language: 'ar', modelId: 'eleven_multilingual_v2', accent: 'egyptian', locale: 'ar-EG' },
      { language: 'ar', modelId: 'eleven_turbo_v2_5', accent: 'egyptian', locale: 'ar-EG' },
      { language: 'ar', modelId: 'eleven_v4', accent: 'egyptian', locale: 'ar-EG' },
    ],
    supportedModels: ['eleven_multilingual_v2', 'eleven_turbo_v2_5', 'eleven_flash_v2_5', 'eleven_v4', 'eleven_v4_turbo'],
    rate: 1,
    clonedByCount: 1732,
    usageCharacterCount1y: 2469249,
    freeUsersAllowed: true,
    liveModerationEnabled: false,
    noticePeriod: 730,
    requiresAccountEnrollment: true,
    enrolledInAccount: false,
    curationStatus: 'shortlisted',
    shortlistRound: 1,
  },
  {
    voiceId: 'ocqVw6LVSdCxCra4XhMH',
    publicOwnerId: '03815ce2a5a8995a4b6331a05ee99c69e9cedcca5eb1f42808ee0356c7b993ab',
    name: 'Abdullah - Professional and Distinctive',
    displayNameAr: 'عبدالله — احترافي ومؤسسي',
    displayNameEn: 'Abdullah — Professional & Distinctive',
    gender: 'male',
    age: 'middle_aged',
    language: 'ar',
    locale: 'ar-EG',
    accent: 'egyptian',
    isEgyptianVerified: true,
    category: 'professional',
    catalogBucket: 'male_corporate',
    styleTags: ['corporate', 'documentary', 'advertisement'],
    useCase: 'narrative_story',
    descriptive: 'confident',
    description:
      'Professional Egyptian Arabic voice with warm, natural intonation and clear articulation for documentaries, commercials, and corporate films.',
    descriptionAr: 'صوت مصري احترافي رصين ومميز للإعلانات المؤسسية والوثائقيات والعروض التنفيذية.',
    descriptionEn: 'Balanced, articulate Egyptian voice ideal for corporate narration, documentaries, and commercials.',
    previewUrl:
      'https://storage.googleapis.com/eleven-public-prod/database/workspace/d2b48386ba4a4c8fbce08a67cf77f798/voices/ocqVw6LVSdCxCra4XhMH/E8ae6PFkpu8XcVZP2Cf6.mp3',
    verifiedLanguages: [
      { language: 'ar', modelId: 'eleven_multilingual_v2', accent: 'egyptian', locale: 'ar-EG' },
      { language: 'ar', modelId: 'eleven_turbo_v2_5', accent: 'egyptian', locale: 'ar-EG' },
      { language: 'ar', modelId: 'eleven_v4', accent: 'egyptian', locale: 'ar-EG' },
    ],
    supportedModels: ['eleven_multilingual_v2', 'eleven_turbo_v2_5', 'eleven_flash_v2_5', 'eleven_v4', 'eleven_v4_turbo'],
    rate: 1,
    clonedByCount: 82259,
    usageCharacterCount1y: 79825400,
    freeUsersAllowed: true,
    liveModerationEnabled: false,
    noticePeriod: 730,
    requiresAccountEnrollment: true,
    enrolledInAccount: false,
    curationStatus: 'shortlisted',
    shortlistRound: 1,
  },
  {
    voiceId: 'YwQu4f7UeJh7h0uWMnEn',
    publicOwnerId: '0110695cd982c2b5e89ddb8e0044e3ffbf110b55e3451747a6032d0593e5de05',
    name: 'Seham - Egyptian Woman',
    displayNameAr: 'سهام — صوت نسائي إعلاني',
    displayNameEn: 'Seham — Egyptian Commercial',
    gender: 'female',
    age: 'middle_aged',
    language: 'ar',
    locale: 'ar-EG',
    accent: 'egyptian',
    isEgyptianVerified: true,
    category: 'professional',
    catalogBucket: 'female_premium_commercial',
    styleTags: ['advertisement', 'energetic', 'conversational'],
    useCase: 'advertisement',
    descriptive: 'excited',
    description:
      'Natural and expressive Egyptian female voice with warm, confident, friendly tone crafted for commercials and social campaigns.',
    descriptionAr: 'صوت نسائي مصري معبّر وواثق ومناسب لإعلانات العلامات التجارية وحملات الفيديو.',
    descriptionEn: 'Warm, confident, expressive Egyptian female voice tailored for advertisements and brand videos.',
    previewUrl:
      'https://storage.googleapis.com/eleven-public-prod/database/workspace/9d1c9a468a154d13b0a02502b8bf1f88/voices/YwQu4f7UeJh7h0uWMnEn/8e3d0da0-f0bc-4c44-a1c1-9561c819f87c.mp3',
    verifiedLanguages: [
      { language: 'ar', modelId: 'eleven_multilingual_v2', accent: 'egyptian', locale: 'ar-EG' },
      { language: 'ar', modelId: 'eleven_turbo_v2_5', accent: 'egyptian', locale: 'ar-EG' },
      { language: 'ar', modelId: 'eleven_v4', accent: 'egyptian', locale: 'ar-EG' },
    ],
    supportedModels: ['eleven_multilingual_v2', 'eleven_turbo_v2_5', 'eleven_flash_v2_5', 'eleven_v4', 'eleven_v4_turbo'],
    rate: 1,
    clonedByCount: 1610,
    usageCharacterCount1y: 2651639,
    freeUsersAllowed: false,
    liveModerationEnabled: false,
    noticePeriod: 730,
    requiresAccountEnrollment: true,
    enrolledInAccount: false,
    curationStatus: 'shortlisted',
    shortlistRound: 1,
  },
  {
    voiceId: 'L10lEremDiJfPicq5CPh',
    publicOwnerId: '7398804d9eaf2f463899a907587c33a390591775784f87857b6d0e1e4e3e66f6',
    name: 'Yasmine - Human-Like Banking Agent',
    displayNameAr: 'ياسمين — نسائي طبيعي وواضح',
    displayNameEn: 'Yasmine — Warm & Conversational',
    gender: 'female',
    age: 'young',
    language: 'ar',
    locale: 'ar-EG',
    accent: 'egyptian',
    isEgyptianVerified: true,
    category: 'professional',
    catalogBucket: 'female_warm_natural',
    styleTags: ['conversational', 'corporate', 'calm'],
    useCase: 'conversational',
    descriptive: 'upbeat',
    description:
      'Natural, conversational Egyptian Arabic female voice with effortless warmth and high clarity for corporate onboarding and product explainers.',
    descriptionAr: 'صوت نسائي مصري طبيعي وهادئ قريب من النطق البشري للشروحات والمحتوى المؤسسي وخدمة العملاء.',
    descriptionEn: 'Natural, fluent Egyptian female delivery with polished clarity for explainers and corporate videos.',
    previewUrl:
      'https://storage.googleapis.com/eleven-public-prod/database/workspace/ed9b05e6324c457685490352e9a1ec90/voices/L10lEremDiJfPicq5CPh/mtgXt7QoYOSx7U2FDmAk.mp3',
    verifiedLanguages: [
      { language: 'ar', modelId: 'eleven_multilingual_v2', accent: 'egyptian', locale: 'ar-EG' },
      { language: 'ar', modelId: 'eleven_turbo_v2_5', accent: 'egyptian', locale: 'ar-EG' },
      { language: 'ar', modelId: 'eleven_v4', accent: 'egyptian', locale: 'ar-EG' },
    ],
    supportedModels: ['eleven_multilingual_v2', 'eleven_turbo_v2_5', 'eleven_flash_v2_5', 'eleven_v4', 'eleven_v4_turbo'],
    rate: 1,
    clonedByCount: 38427,
    usageCharacterCount1y: 60646113,
    freeUsersAllowed: true,
    liveModerationEnabled: false,
    noticePeriod: 730,
    requiresAccountEnrollment: true,
    enrolledInAccount: false,
    curationStatus: 'shortlisted',
    shortlistRound: 1,
  },

  // ===== Additional Curated Egyptian Candidates (5, preview-ready, pending future audition/approval) =====
  {
    voiceId: '68MRVrnQAt8vLbu0FCzw',
    publicOwnerId: '0482434bff8678d9f7b5e33c070bf8b1c8c0691449ef6d3c40133e61e2689e1f',
    name: 'Mamdoh - Deep Egyptian Arabic Male voice',
    displayNameAr: 'ممدوح — وثائقي عميق',
    displayNameEn: 'Mamdoh — Deep Documentary',
    gender: 'male',
    age: 'middle_aged',
    language: 'ar',
    locale: 'ar-EG',
    accent: 'egyptian',
    isEgyptianVerified: true,
    category: 'professional',
    catalogBucket: 'male_deep_documentary',
    styleTags: ['documentary', 'deep', 'corporate'],
    useCase: 'narrative_story',
    descriptive: 'deep',
    description:
      'Deep, clear Egyptian male voice well suited to storytelling, financial reports, and documentaries.',
    descriptionAr: 'صوت رجالي مصري عميق وواضح مثالي للأفلام الوثائقية والتقارير والسرد القصصي.',
    descriptionEn: 'Deep, authoritative Egyptian male voice crafted for documentaries and executive narration.',
    previewUrl:
      'https://storage.googleapis.com/eleven-public-prod/database/workspace/eaf20cb2f5044663afbe44e73033ee63/voices/68MRVrnQAt8vLbu0FCzw/tj39YC3P7bNtDKiKArkY.mp3',
    verifiedLanguages: [
      { language: 'ar', modelId: 'eleven_multilingual_v2', accent: 'egyptian', locale: 'ar-EG' },
      { language: 'ar', modelId: 'eleven_turbo_v2_5', accent: 'egyptian', locale: 'ar-EG' },
      { language: 'ar', modelId: 'eleven_v4', accent: 'egyptian', locale: 'ar-EG' },
    ],
    supportedModels: ['eleven_multilingual_v2', 'eleven_turbo_v2_5', 'eleven_flash_v2_5', 'eleven_v4'],
    rate: 1,
    clonedByCount: 48226,
    usageCharacterCount1y: 75462125,
    freeUsersAllowed: true,
    liveModerationEnabled: false,
    noticePeriod: 730,
    requiresAccountEnrollment: true,
    enrolledInAccount: false,
    curationStatus: 'discovered',
  },
  {
    voiceId: 'mX8opBj7bbi4G2cE9j2w',
    publicOwnerId: '2e64c8819d7761e5705a36221a9c0f64a1904a471972744c939f6c0ba3e2be3d',
    name: 'Tamer - Energetic, Clear',
    displayNameAr: 'تامر — تقني وحيوي واضح',
    displayNameEn: 'Tamer — Energetic, Clear',
    gender: 'male',
    age: 'middle_aged',
    language: 'ar',
    locale: 'ar-EG',
    accent: 'egyptian',
    isEgyptianVerified: true,
    category: 'professional',
    catalogBucket: 'male_premium_commercial',
    styleTags: ['advertisement', 'energetic', 'corporate'],
    useCase: 'social_media',
    descriptive: 'chill',
    description:
      'Versatile Egyptian male voice, energetic for tech tutorials and warm for luxury brand commercials.',
    descriptionAr: 'صوت رجالي مصري واضح وحيوي للشروحات التقنية والإعلانات التجارية الراقية.',
    descriptionEn: 'Versatile Egyptian male delivery blending tech explainer clarity with commercial warmth.',
    previewUrl:
      'https://storage.googleapis.com/eleven-public-prod/database/workspace/9489a1d25960419e88de9cef3726b636/voices/mX8opBj7bbi4G2cE9j2w/PnZ17gek8jpeH6oYOpHX.mp3',
    verifiedLanguages: [
      { language: 'ar', modelId: 'eleven_multilingual_v2', accent: 'egyptian', locale: 'ar-EG' },
      { language: 'ar', modelId: 'eleven_turbo_v2_5', accent: 'egyptian', locale: 'ar-EG' },
      { language: 'ar', modelId: 'eleven_v4', accent: 'egyptian', locale: 'ar-EG' },
    ],
    supportedModels: ['eleven_multilingual_v2', 'eleven_turbo_v2_5', 'eleven_flash_v2_5', 'eleven_v4'],
    rate: 1,
    clonedByCount: 5231,
    usageCharacterCount1y: 7349932,
    freeUsersAllowed: true,
    liveModerationEnabled: false,
    noticePeriod: 730,
    requiresAccountEnrollment: true,
    enrolledInAccount: false,
    curationStatus: 'discovered',
  },
  {
    voiceId: 'I3u6waC588j43py1kDN2',
    publicOwnerId: '7398804d9eaf2f463899a907587c33a390591775784f87857b6d0e1e4e3e66f6',
    name: 'Fatima - Expressive Egyptian',
    displayNameAr: 'فاطمة — مصري معبّر وتفاعلي',
    displayNameEn: 'Fatima — Expressive Egyptian',
    gender: 'female',
    age: 'young',
    language: 'ar',
    locale: 'ar-EG',
    accent: 'egyptian',
    isEgyptianVerified: true,
    category: 'professional',
    catalogBucket: 'female_warm_natural',
    styleTags: ['conversational', 'energetic'],
    useCase: 'conversational',
    descriptive: 'pleasant',
    description:
      'Warm and natural conversational Egyptian female voice with spontaneous reactions for reels and product videos.',
    descriptionAr: 'صوت نسائي مصري تلقائي ودافئ بلهجة طبيعية للفيديوهات التفاعلية والسوشيال.',
    descriptionEn: 'Spontaneous, warm Egyptian female voice ideal for conversational reels and product promos.',
    previewUrl:
      'https://storage.googleapis.com/eleven-public-prod/database/workspace/ed9b05e6324c457685490352e9a1ec90/voices/I3u6waC588j43py1kDN2/BpXQKnJiyXJRp0JzxsoG.mp3',
    verifiedLanguages: [
      { language: 'ar', modelId: 'eleven_multilingual_v2', accent: 'egyptian', locale: 'ar-EG' },
      { language: 'ar', modelId: 'eleven_turbo_v2_5', accent: 'egyptian', locale: 'ar-EG' },
      { language: 'ar', modelId: 'eleven_v4', accent: 'egyptian', locale: 'ar-EG' },
    ],
    supportedModels: ['eleven_multilingual_v2', 'eleven_turbo_v2_5', 'eleven_flash_v2_5', 'eleven_v4'],
    rate: 1,
    clonedByCount: 15891,
    usageCharacterCount1y: 20959624,
    freeUsersAllowed: true,
    liveModerationEnabled: false,
    noticePeriod: 730,
    requiresAccountEnrollment: true,
    enrolledInAccount: false,
    curationStatus: 'discovered',
  },
  {
    voiceId: 'Vu9gRjkR23ZG8EWrSmnj',
    publicOwnerId: '7398804d9eaf2f463899a907587c33a390591775784f87857b6d0e1e4e3e66f6',
    name: 'Fatima - Loud & Engaging Influencer',
    displayNameAr: 'فاطمة — سوشيال ميديا حماسي',
    displayNameEn: 'Fatima — Energetic Social',
    gender: 'female',
    age: 'young',
    language: 'ar',
    locale: 'ar-EG',
    accent: 'egyptian',
    isEgyptianVerified: true,
    category: 'professional',
    catalogBucket: 'female_energetic_social',
    styleTags: ['energetic', 'advertisement'],
    useCase: 'social_media',
    descriptive: 'upbeat',
    description:
      'Bold, energetic young Egyptian female delivery that captures attention quickly in social media hooks and promos.',
    descriptionAr: 'أداء نسائي مصري جريء ومليء بالحيوية لجذب الانتباه في فيديوهات السوشيال والإعلانات السريعة.',
    descriptionEn: 'High-energy Egyptian female delivery built for scroll-stopping social media promos.',
    previewUrl:
      'https://api.us.elevenlabs.io/v1/voices/Vu9gRjkR23ZG8EWrSmnj/previews/audio?payload=eyJ2b2ljZV9zb3VyY2UiOiJjdXN0b20iLCJ3b3Jrc3BhY2VfaWQiOiJlZDliMDVlNjMyNGM0NTc2ODU0OTAzNTJlOWExZWM5MCIsImZpbGVuYW1lIjoiQjhmb3gyM3d1T1QwcjljRDhYREsubXAzIiwidGltZXN0YW1wIjoxNzk1MzgxMjAwMDAwMDAwfQ%3D%3D',
    verifiedLanguages: [
      { language: 'ar', modelId: 'eleven_multilingual_v2', accent: 'egyptian', locale: 'ar-EG' },
      { language: 'ar', modelId: 'eleven_turbo_v2_5', accent: 'egyptian', locale: 'ar-EG' },
      { language: 'ar', modelId: 'eleven_v4', accent: 'egyptian', locale: 'ar-EG' },
    ],
    supportedModels: ['eleven_multilingual_v2', 'eleven_turbo_v2_5', 'eleven_flash_v2_5', 'eleven_v4'],
    rate: 1,
    clonedByCount: 9260,
    usageCharacterCount1y: 9681640,
    freeUsersAllowed: true,
    liveModerationEnabled: false,
    noticePeriod: 730,
    requiresAccountEnrollment: true,
    enrolledInAccount: false,
    curationStatus: 'discovered',
  },
  {
    voiceId: 'vWDp3PLsTWjIhBxxUKh9',
    publicOwnerId: '7398804d9eaf2f463899a907587c33a390591775784f87857b6d0e1e4e3e66f6',
    name: 'Fatima - Smooth Audiobook Narrator',
    displayNameAr: 'فاطمة — سرد وثائقي وهادئ',
    displayNameEn: 'Fatima — Documentary Narration',
    gender: 'female',
    age: 'young',
    language: 'ar',
    locale: 'ar-EG',
    accent: 'egyptian',
    isEgyptianVerified: true,
    category: 'professional',
    catalogBucket: 'female_documentary',
    styleTags: ['documentary', 'calm'],
    useCase: 'narrative_story',
    descriptive: 'pleasant',
    description:
      'Smooth, immersive Egyptian female narrator with poised pacing suited to documentaries and brand stories.',
    descriptionAr: 'صوت نسائي مصري سلس ومتزن يناسب السرد الوثائقي وقصص العلامات التجارية.',
    descriptionEn: 'Fluid, warm Egyptian female narration voice suited to brand storytelling and documentaries.',
    previewUrl:
      'https://storage.googleapis.com/eleven-public-prod/database/workspace/ed9b05e6324c457685490352e9a1ec90/voices/vWDp3PLsTWjIhBxxUKh9/mvVvYMHKhGP6gV3nS4UU.mp3',
    verifiedLanguages: [
      { language: 'ar', modelId: 'eleven_multilingual_v2', accent: 'egyptian', locale: 'ar-EG' },
      { language: 'ar', modelId: 'eleven_turbo_v2_5', accent: 'egyptian', locale: 'ar-EG' },
      { language: 'ar', modelId: 'eleven_v4', accent: 'egyptian', locale: 'ar-EG' },
    ],
    supportedModels: ['eleven_multilingual_v2', 'eleven_turbo_v2_5', 'eleven_flash_v2_5', 'eleven_v4'],
    rate: 1,
    clonedByCount: 19892,
    usageCharacterCount1y: 30553139,
    freeUsersAllowed: true,
    liveModerationEnabled: false,
    noticePeriod: 730,
    requiresAccountEnrollment: true,
    enrolledInAccount: false,
    curationStatus: 'discovered',
  },
];

export function findSeededEgyptianVoice(voiceId?: string | null): EgyptianCatalogVoice | undefined {
  if (!voiceId) return undefined;
  return SEEDED_EGYPTIAN_VOICES.find((v) => v.voiceId === voiceId);
}
