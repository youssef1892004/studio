import type { DetectedRegionBounds, MediaCropRect } from '@/lib/composition/media-crop';
import type { ProductProfile } from './products';
import {
  CURATED_ARABIC_VOICE_PROFILES,
  type CuratedVoiceProfile,
} from '@/lib/director/voice-profiles';
import {
  GEMMA_VISION_RATES_USD_PER_TOKEN,
  SEEDED_EGYPTIAN_VOICES_FALLBACK,
  VOICE_COST_RATE_PER_1K,
} from './prompt-first-rates';

export type PromptFirstTargetLengthSec = 15 | 30 | 45 | 60;

export type PromptFirstTone =
  | 'commercial_energetic'
  | 'tech_saas'
  | 'conversational'
  | 'documentary_calm'
  | 'corporate_authoritative';

export interface PromptFirstVoiceCandidate {
  readonly voiceId: string;
  readonly publicOwnerId?: string;
  readonly name: string;
  readonly displayNameAr: string;
  readonly displayNameEn: string;
  readonly gender: 'male' | 'female';
  readonly accent: string;
  readonly languageLabelAr: string;
  readonly languageLabelEn: string;
  readonly styleTags: readonly string[];
  readonly descriptionAr: string;
  readonly descriptionEn: string;
  readonly previewUrl: string;
  readonly sourceCategory: 'egyptian_catalog' | 'curated_arabic' | 'account';
  readonly fitScore: number;
  readonly fitReasonAr: string;
  readonly fitReasonEn: string;
}

export interface PromptFirstScreenshotVisionSummary {
  readonly shotId: string;
  readonly assetName: string;
  readonly regionSource: 'vision' | 'deterministic';
  readonly visionModel?: string;
  readonly visionReason: string;
  readonly description: string;
  readonly extractedText: string;
  readonly visibleText: readonly string[];
  readonly objects: readonly string[];
  readonly detectedRegions: readonly DetectedRegionBounds[];
  readonly suggestedFocusRegion?: MediaCropRect;
  readonly detectedRole?: string;
  readonly canonicalRole?: string;
  readonly isLogoCandidate?: boolean;
  readonly isEndCardAsset?: boolean;
}

export interface PromptFirstCostEstimate {
  readonly visionUsd: number;
  readonly scriptLlmUsd: number;
  readonly ttsUsd: number;
  readonly stockVisionUsd: number;
  readonly totalEstimatedUsd: number;
  readonly estimatedChars: number;
}

export interface PromptFirstProviderUsageEntry {
  readonly step: 'vision' | 'script_llm' | 'tts' | 'stock_vision' | 'sfx';
  readonly provider: string;
  readonly model: string;
  readonly unitsLabel: string;
  readonly costUsd: number;
  readonly detail: string;
}

export interface PromptFirstActualCost {
  readonly visionUsd: number;
  readonly scriptLlmUsd: number;
  readonly ttsUsd: number;
  readonly stockVisionUsd: number;
  readonly sfxUsd: number;
  readonly totalUsd: number;
  readonly entries: readonly PromptFirstProviderUsageEntry[];
  readonly timingSource?: 'elevenlabs_alignment' | 'api_transcript' | 'script_fallback' | 'none';
  readonly sttCalls?: number;
  readonly savedSttLatencyMs?: number;
  readonly savedSttCostUsd?: number;
  readonly savedSttCredits?: number;
}

export interface PromptFirstPrepareResponse {
  readonly success: boolean;
  readonly scriptText: string;
  readonly detectedLanguage: 'ar' | 'en';
  readonly detectedTone: PromptFirstTone;
  readonly suggestedTitle: string;
  readonly unsupportedNotice: string;
  readonly sentenceCount?: number;
  readonly parsePath?: PromptFirstParsePath;
  readonly productProfile?: ProductProfile;
  readonly parseWarning?: string;
  readonly degraded?: boolean;
  readonly screenshotAnalyses: readonly PromptFirstScreenshotVisionSummary[];
  readonly suggestedVoices: readonly PromptFirstVoiceCandidate[];
  readonly allArabicVoices: readonly PromptFirstVoiceCandidate[];
  readonly usage: {
    readonly vision: {
      readonly calls: number;
      readonly promptTokens: number;
      readonly completionTokens: number;
      readonly costUsd: number;
      readonly model: string;
    };
    readonly deepseek: {
      readonly calls: number;
      readonly promptTokens: number;
      readonly completionTokens: number;
      readonly cacheHitTokens: number;
      readonly costUsd: number;
      readonly model: string;
    };
    readonly totalCostUsd: number;
  };
}

export function roundPromptFirstUsd(val: number): number {
  if (!Number.isFinite(val) || val <= 0) return 0;
  return Math.round(val * 1_000_000) / 1_000_000;
}

/**
 * Target spoken word & sentence budget at 1.0x narration speed for Arabic & English.
 */
export function computeScriptWordBudgetForLength(
  lengthSec: PromptFirstTargetLengthSec,
  language: 'ar' | 'en'
): {
  readonly minWords: number;
  readonly maxWords: number;
  readonly targetSentences: number;
  readonly estimatedChars: number;
} {
  // Arabic conversational/ad speech averages ~2.0–2.3 words/sec (~130 wpm);
  // English averages ~2.35–2.65 words/sec (~150 wpm).
  const wordsPerSec = language === 'ar' ? 2.15 : 2.45;
  const centerWords = Math.round(lengthSec * wordsPerSec);
  const minWords = Math.max(12, Math.round(centerWords * 0.86));
  const maxWords = Math.max(minWords + 6, Math.round(centerWords * 1.1));
  const targetSentences =
    lengthSec <= 15 ? 3 : lengthSec <= 30 ? 6 : lengthSec <= 45 ? 8 : 10;
  const charsPerWord = language === 'ar' ? 6.2 : 6.0;
  const estimatedChars = Math.round(centerWords * charsPerWord);
  return { minWords, maxWords, targetSentences, estimatedChars };
}

/**
 * Returns true ONLY when the user's brief explicitly requests real/stock video footage.
 * Product, UI, brand, and kinetic motion briefs default to real screenshots + procedural motion.
 */
export function promptExplicitlyRequestsFootage(brief: string): boolean {
  const clean = (brief || '').trim();
  if (!clean) return false;
  return /لقطات حقيقية|لقطة حقيقية|فيديو واقعي|مشاهد خارجية|لقطات خارجية|لقطات سينمائية|تصوير حي|تصوير حقيقي|مقاطع ستوك|ستوك|بشر|أشخاص|ممثلين|\b(stock\s*footage|stock\s*video|real\s*footage|live[\s-]action|b[\s-]?roll|filmed\s*scene|cinematic\s*footage|external\s*footage)\b/i.test(
    clean
  );
}

export function detectBriefLanguageAndTone(brief: string): {
  readonly language: 'ar' | 'en';
  readonly tone: PromptFirstTone;
} {
  const clean = (brief || '').trim();
  const arMatches = clean.match(/[\u0600-\u06FF]/g) || [];
  const enMatches = clean.match(/[A-Za-z]/g) || [];
  const language: 'ar' | 'en' =
    arMatches.length >= Math.max(3, enMatches.length * 0.35) ? 'ar' : 'en';

  const lower = clean.toLowerCase();
  let tone: PromptFirstTone = 'tech_saas';

  if (
    /وثائق|هادئ|قصة|ملهم|سرد|تاريخ|documentary|story|calm|narrat|brand story/.test(lower)
  ) {
    tone = 'documentary_calm';
  } else if (
    /حماس|إعلان|عاجل|جرب|ريلز|تيك توك|سوشيال|energetic|promo|viral|tiktok|reel|launch|ad\b/.test(
      lower
    )
  ) {
    tone = 'commercial_energetic';
  } else if (
    /ودود|تلقائي|مصري|صديق|شباب|ببساطة|conversational|friendly|casual|everyday|vlog/.test(
      lower
    )
  ) {
    tone = 'conversational';
  } else if (
    /مؤسس|رسمي|شركات|بنك|أعمال|ثقة|executive|corporate|enterprise|b2b/.test(lower)
  ) {
    tone = 'corporate_authoritative';
  }

  return { language, tone };
}

export function estimatePromptFirstCost(params: {
  readonly screenshotCount: number;
  readonly targetLengthSec: PromptFirstTargetLengthSec;
  readonly scriptText?: string;
  readonly brief?: string;
  readonly hasCustomAudio: boolean;
  readonly allowStockFill: boolean;
}): PromptFirstCostEstimate {
  const safeShots = Math.max(0, Math.min(20, params.screenshotCount));
  // Gemma-4 Vision ~1550 input + 420 output tokens per screenshot
  const visionUsd = roundPromptFirstUsd(
    safeShots *
      (1550 * GEMMA_VISION_RATES_USD_PER_TOKEN.INPUT +
        420 * GEMMA_VISION_RATES_USD_PER_TOKEN.OUTPUT)
  );

  // DeepSeek script synthesis ~2400 input (prompt_cache_miss) + 550 output
  const scriptLlmUsd = roundPromptFirstUsd(
    2400 * (0.435 / 1_000_000) + 550 * (0.87 / 1_000_000)
  );

  const lang = detectBriefLanguageAndTone(params.brief || '').language;
  const budget = computeScriptWordBudgetForLength(params.targetLengthSec, lang);
  const editedChars = (params.scriptText || '').trim().replace(/\s+/g, '').length;
  const estimatedChars = editedChars > 0 ? (params.scriptText || '').trim().length : budget.estimatedChars;

  const ttsUsd = params.hasCustomAudio
    ? 0
    : roundPromptFirstUsd((estimatedChars / 1000) * VOICE_COST_RATE_PER_1K);

  // Optional Pixabay Vision safety screening (up to ~4 stock slots * ~900 in + 120 out)
  const stockVisionUsd = params.allowStockFill
    ? roundPromptFirstUsd(
        4 *
          (900 * GEMMA_VISION_RATES_USD_PER_TOKEN.INPUT +
            120 * GEMMA_VISION_RATES_USD_PER_TOKEN.OUTPUT)
      )
    : 0;

  return {
    visionUsd,
    scriptLlmUsd,
    ttsUsd,
    stockVisionUsd,
    totalEstimatedUsd: roundPromptFirstUsd(
      visionUsd + scriptLlmUsd + ttsUsd + stockVisionUsd
    ),
    estimatedChars,
  };
}

export function calculateDeepSeekCostUsdFromUsage(usage?: {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_cache_hit_tokens?: number;
  prompt_cache_miss_tokens?: number;
} | null): number {
  if (!usage) return 0;
  const totalIn = Math.max(0, Number(usage.prompt_tokens) || 0);
  const hitIn = Math.max(0, Math.min(totalIn, Number(usage.prompt_cache_hit_tokens) || 0));
  const missIn =
    typeof usage.prompt_cache_miss_tokens === 'number'
      ? Math.max(0, usage.prompt_cache_miss_tokens)
      : Math.max(0, totalIn - hitIn);
  const out = Math.max(0, Number(usage.completion_tokens) || 0);
  return roundPromptFirstUsd(
    hitIn * (0.003625 / 1_000_000) +
      missIn * (0.435 / 1_000_000) +
      out * (0.87 / 1_000_000)
  );
}

function mapCuratedToCandidate(v: CuratedVoiceProfile): Omit<
  PromptFirstVoiceCandidate,
  'fitScore' | 'fitReasonAr' | 'fitReasonEn'
> {
  return {
    voiceId: v.voiceId,
    name: v.name,
    displayNameAr: v.name,
    displayNameEn: v.name,
    gender: v.gender,
    accent: v.accent,
    languageLabelAr: v.languageLabelAr,
    languageLabelEn: v.languageLabelEn,
    styleTags: [...v.bestFor, v.style],
    descriptionAr: v.descriptionAr,
    descriptionEn: v.descriptionEn,
    previewUrl: v.previewUrl,
    sourceCategory: 'curated_arabic',
  };
}

export interface RawAccountVoiceItem {
  readonly voiceId: string;
  readonly name: string;
  readonly previewUrl?: string;
  readonly isArabicSupported?: boolean;
}

export interface RawEgyptianVoiceItem {
  readonly voiceId: string;
  readonly publicOwnerId?: string;
  readonly name: string;
  readonly displayNameAr: string;
  readonly displayNameEn: string;
  readonly gender: 'male' | 'female';
  readonly accent: string;
  readonly styleTags: readonly string[];
  readonly descriptionAr: string;
  readonly descriptionEn: string;
  readonly previewUrl: string;
  readonly proxiedPreviewUrl?: string;
  readonly curationStatus?: string;
}

/**
 * Merges all available repo ElevenLabs Arabic voices (curated Arabic profiles,
 * Egyptian Arabic catalog, and verified Arabic account voices) and selects 3
 * tone-matched recommendations while preserving the full searchable/selectable list.
 */
export function rankArabicVoicesForBrief(params: {
  readonly brief: string;
  readonly tone?: PromptFirstTone;
  readonly language?: 'ar' | 'en';
  readonly egyptianVoices?: readonly RawEgyptianVoiceItem[];
  readonly curatedVoices?: readonly CuratedVoiceProfile[];
  readonly accountVoices?: readonly RawAccountVoiceItem[];
}): {
  readonly suggestedVoices: PromptFirstVoiceCandidate[];
  readonly allArabicVoices: PromptFirstVoiceCandidate[];
} {
  const detected = detectBriefLanguageAndTone(params.brief);
  const tone = params.tone || detected.tone;
  const briefLower = (params.brief || '').toLowerCase();

  const wantsFemale =
    /نسائي|بنت|امرأة|مذيعة|معلقة|فتاة|female|woman|she\b/.test(briefLower);
  const wantsMale =
    /رجالي|رجل|شاب|مذيع|معلق|male|man|guy|he\b/.test(briefLower);
  const wantsEgyptian =
    /مصري|مصرية|عامية|egypt|egyptian|cairo|مصراوي/.test(briefLower);
  const wantsMsa =
    /فصحى|فصيح|إخباري|رسمي|standard arabic|msa|formal/.test(briefLower);

  const byId = new Map<
    string,
    Omit<PromptFirstVoiceCandidate, 'fitScore' | 'fitReasonAr' | 'fitReasonEn'>
  >();

  // 1. Egyptian Arabic voices (DB catalog merged with seeded verified ElevenLabs list)
  const egSource =
    params.egyptianVoices && params.egyptianVoices.length > 0
      ? params.egyptianVoices
      : SEEDED_EGYPTIAN_VOICES_FALLBACK;
  for (const ev of egSource) {
    if (ev.curationStatus === 'rejected') continue;
    byId.set(ev.voiceId, {
      voiceId: ev.voiceId,
      publicOwnerId: ev.publicOwnerId,
      name: ev.name,
      displayNameAr: ev.displayNameAr,
      displayNameEn: ev.displayNameEn,
      gender: ev.gender,
      accent: ev.accent || 'egyptian',
      languageLabelAr: 'عربي مصري (ElevenLabs)',
      languageLabelEn: 'Egyptian Arabic (ElevenLabs)',
      styleTags: ev.styleTags,
      descriptionAr: ev.descriptionAr,
      descriptionEn: ev.descriptionEn,
      previewUrl: ev.proxiedPreviewUrl || ev.previewUrl,
      sourceCategory: 'egyptian_catalog',
    });
  }

  // 2. Curated MSA/Multi Arabic voice profiles (Bill, Sarah, Chris, Alice)
  const curated = params.curatedVoices || CURATED_ARABIC_VOICE_PROFILES;
  for (const cv of curated) {
    if (!byId.has(cv.voiceId)) {
      byId.set(cv.voiceId, mapCuratedToCandidate(cv));
    }
  }

  // 3. Any additional Arabic-compatible account voices discovered live
  for (const av of params.accountVoices || []) {
    if (byId.has(av.voiceId)) continue;
    if (av.isArabicSupported || /arabic|egypt|msa|عرب|مصر/i.test(av.name)) {
      byId.set(av.voiceId, {
        voiceId: av.voiceId,
        name: av.name,
        displayNameAr: av.name,
        displayNameEn: av.name,
        gender: /female|sarah|alice|fatima|layla|nour/i.test(av.name) ? 'female' : 'male',
        accent: 'account_arabic',
        languageLabelAr: 'حساب ElevenLabs عربي',
        languageLabelEn: 'Account Arabic Voice',
        styleTags: ['advertisement', 'conversational'],
        descriptionAr: 'صوت عربي متاح في حساب ElevenLabs المتصل.',
        descriptionEn: 'Arabic-capable voice available on connected ElevenLabs account.',
        previewUrl: av.previewUrl || '',
        sourceCategory: 'account',
      });
    }
  }

  const toneTargetTags: Record<PromptFirstTone, string[]> = {
    commercial_energetic: ['advertisement', 'energetic', 'crisp_authoritative'],
    tech_saas: ['saas_tech', 'advertisement', 'conversational', 'energetic'],
    conversational: ['conversational', 'explainer', 'energetic', 'calm'],
    documentary_calm: ['documentary', 'calm', 'deep', 'warm_confident'],
    corporate_authoritative: ['corporate', 'advertisement', 'crisp_authoritative', 'deep'],
  };

  const targets = toneTargetTags[tone];
  const scored: PromptFirstVoiceCandidate[] = Array.from(byId.values()).map((voice) => {
    let score = voice.sourceCategory === 'curated_arabic' ? 58 : 56;
    const tagStr = `${voice.styleTags.join(' ')} ${voice.descriptionEn} ${voice.name}`.toLowerCase();

    for (let i = 0; i < targets.length; i++) {
      if (tagStr.includes(targets[i].toLowerCase())) {
        score += 18 - i * 3;
      }
    }

    if (wantsEgyptian && voice.accent === 'egyptian') score += 22;
    if (wantsMsa && voice.accent !== 'egyptian') score += 20;
    if (wantsFemale && voice.gender === 'female') score += 24;
    if (wantsMale && voice.gender === 'male') score += 24;

    // Slight boost to standard MSA voices when no Egyptian accent cue was asked in a SaaS brief
    if (!wantsEgyptian && !wantsMsa && tone === 'tech_saas' && voice.sourceCategory === 'curated_arabic') {
      score += 4;
    }

    const fitReasonsAr: string[] = [];
    const fitReasonsEn: string[] = [];
    if (tone === 'commercial_energetic' || tagStr.includes('advertisement')) {
      fitReasonsAr.push('نبرة إعلانية واضحة');
      fitReasonsEn.push('crisp ad delivery');
    }
    if (tone === 'tech_saas' && (tagStr.includes('saas') || tagStr.includes('energetic') || tagStr.includes('advertisement'))) {
      fitReasonsAr.push('مناسب لعروض المنتجات التقنية');
      fitReasonsEn.push('tuned for SaaS product demos');
    }
    if (voice.accent === 'egyptian') {
      fitReasonsAr.push('لهجة مصرية طبيعية');
      fitReasonsEn.push('natural Egyptian Arabic');
    } else {
      fitReasonsAr.push('فصحى احترافية');
      fitReasonsEn.push('clean Modern Standard Arabic');
    }
    if (tone === 'documentary_calm' && (tagStr.includes('documentary') || tagStr.includes('calm') || tagStr.includes('deep'))) {
      fitReasonsAr.push('إيقاع سردي هادئ');
      fitReasonsEn.push('measured storytelling cadence');
    }

    return {
      ...voice,
      fitScore: score,
      fitReasonAr: fitReasonsAr.slice(0, 2).join(' · ') || 'متوافق مع اللغة العربية',
      fitReasonEn: fitReasonsEn.slice(0, 2).join(' · ') || 'Arabic-verified profile',
    };
  });

  scored.sort((a, b) => b.fitScore - a.fitScore || a.displayNameEn.localeCompare(b.displayNameEn));

  // Pick top 3 ensuring diversity when possible (at least one female or accent contrast if close in score)
  const suggested: PromptFirstVoiceCandidate[] = [];
  if (scored.length > 0) {
    suggested.push(scored[0]);
    const remaining = scored.slice(1);
    // Second slot: prefer complementary accent or gender among top candidates
    const contrast = remaining.find(
      (c) =>
        (c.gender !== suggested[0].gender || c.accent !== suggested[0].accent) &&
        c.fitScore >= suggested[0].fitScore - 22
    );
    if (contrast) {
      suggested.push(contrast);
    }
    for (const c of remaining) {
      if (suggested.length >= 3) break;
      if (!suggested.some((s) => s.voiceId === c.voiceId)) {
        suggested.push(c);
      }
    }
  }

  return {
    suggestedVoices: suggested.slice(0, 3),
    allArabicVoices: scored,
  };
}

export const PROMPT_FIRST_VALID_TONES = new Set<PromptFirstTone>([
  'commercial_energetic',
  'tech_saas',
  'conversational',
  'documentary_calm',
  'corporate_authoritative',
]);

export const PROMPT_FIRST_SCRIPT_DELIMITER = '---SCRIPT---';

export function cleanPromptFirstScriptLines(rawScript: string): string {
  return rawScript
    .replace(/^```(?:text|txt|markdown|json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .replace(/\[[^\]]+\]\s*/g, '')
    .replace(/\*\*/g, '')
    .split(/\r?\n+/)
    .map((line) => line.replace(/^\s*(?:scene|shot|المشهد)\s*\d+\s*[:\-–—]\s*/i, '').trim())
    .filter((line) => {
      if (!line) return false;
      if (/^META\s*:/i.test(line)) return false;
      if (line === PROMPT_FIRST_SCRIPT_DELIMITER) return false;
      // Strip markdown horizontal rules / separator-only / punctuation-only lines (e.g. "---", "***", "___")
      if (/^[-_*=—–~`•·\s]+$/.test(line)) return false;
      if (/^[\s\p{P}\p{S}]+$/u.test(line)) return false;
      return true;
    })
    .join('\n');
}

function unescapePartialJsonString(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length) {
      const next = raw[i + 1];
      if (next === 'n') {
        out += '\n';
        i++;
      } else if (next === 'r') {
        i++;
      } else if (next === 't') {
        out += ' ';
        i++;
      } else if (next === '"' || next === '\\' || next === '/') {
        out += next;
        i++;
      } else {
        out += next;
        i++;
      }
    } else if (ch === '"') {
      break;
    } else {
      out += ch;
    }
  }
  return out;
}

function tryExtractPartialJsonField(raw: string, field: string): string | undefined {
  const re = new RegExp(`"${field}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)`);
  const match = raw.match(re);
  if (!match?.[1]) return undefined;
  return unescapePartialJsonString(match[1]).trim();
}

export type PromptFirstParsePath =
  | 'direct_json'
  | 'fenced_json'
  | 'sliced_json'
  | 'repair_json'
  | 'meta_delimited'
  | 'raw_fallback';

export interface ParsedPromptFirstScriptResult {
  readonly scriptText: string;
  readonly detectedLanguage: 'ar' | 'en';
  readonly detectedTone: PromptFirstTone;
  readonly suggestedTitle: string;
  readonly unsupportedNotice: string;
  readonly sentenceCount: number;
  readonly parseWarning: string;
  readonly degraded: boolean;
  readonly parsePath?: PromptFirstParsePath;
}

/**
 * Strips markdown code fences and extracts the outermost JSON object slice for tolerant parsing.
 */
export function tryParseTolerantJsonObject(raw: string): {
  parsed: Record<string, unknown> | null;
  path: 'direct_json' | 'fenced_json' | 'sliced_json' | null;
} {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return { parsed: null, path: null };

  // 1) Direct JSON.parse
  try {
    const obj = JSON.parse(trimmed);
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      return { parsed: obj as Record<string, unknown>, path: 'direct_json' };
    }
  } catch {}

  // 2) Strip markdown code fences (```json ... ``` or ``` ... ```)
  const fenceMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const unfenced = fenceMatch
    ? fenceMatch[1].trim()
    : trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  if (unfenced !== trimmed) {
    try {
      const obj = JSON.parse(unfenced);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        return { parsed: obj as Record<string, unknown>, path: 'fenced_json' };
      }
    } catch {}
  }

  // 3) Slice from first "{" to last "}"
  const firstBrace = unfenced.indexOf('{');
  const lastBrace = unfenced.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    const sliced = unfenced.slice(firstBrace, lastBrace + 1);
    try {
      const obj = JSON.parse(sliced);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        return { parsed: obj as Record<string, unknown>, path: 'sliced_json' };
      }
    } catch {}
  }

  return { parsed: null, path: null };
}

function extractScriptFromJsonObject(obj: Record<string, unknown>): string {
  if (Array.isArray(obj.scriptLines)) {
    const joined = obj.scriptLines
      .map((l) => (typeof l === 'string' ? l.trim() : ''))
      .filter(Boolean)
      .join('\n');
    return cleanPromptFirstScriptLines(joined);
  }
  if (typeof obj.scriptText === 'string') {
    return cleanPromptFirstScriptLines(obj.scriptText);
  }
  if (typeof obj.script === 'string') {
    return cleanPromptFirstScriptLines(obj.script);
  }
  return '';
}

/**
 * Parses Prompt-First LLM output (strict JSON object with scriptLines/scriptText, or legacy
 * META + delimiter format) with tolerant fence-stripping and brace-slicing before falling back
 * to cleaned raw text.
 */
export function parsePromptFirstScriptCompletion(params: {
  readonly rawContent: string;
  readonly finishReason?: string | null;
  readonly heuristicLanguage: 'ar' | 'en';
  readonly heuristicTone: PromptFirstTone;
  readonly brief: string;
}): ParsedPromptFirstScriptResult {
  const raw = String(params.rawContent || '').trim();
  const wasTruncated = params.finishReason === 'length';
  const defaultTitle = params.brief.trim().slice(0, 48) || 'Video Draft';

  let detectedLanguage: 'ar' | 'en' = params.heuristicLanguage;
  let detectedTone: PromptFirstTone = params.heuristicTone;
  let suggestedTitle = defaultTitle;
  let unsupportedNotice = '';
  let declaredSentenceCount = 0;
  let scriptText = '';
  const warnings: string[] = [];
  let degraded = false;
  let parsePath: PromptFirstParsePath = 'raw_fallback';

  const applyMetaObject = (meta: Record<string, unknown>) => {
    if (meta.detectedLanguage === 'ar' || meta.detectedLanguage === 'en') {
      detectedLanguage = meta.detectedLanguage;
    }
    if (typeof meta.detectedTone === 'string' && PROMPT_FIRST_VALID_TONES.has(meta.detectedTone as PromptFirstTone)) {
      detectedTone = meta.detectedTone as PromptFirstTone;
    }
    if (typeof meta.suggestedTitle === 'string' && meta.suggestedTitle.trim()) {
      suggestedTitle = meta.suggestedTitle.trim();
    }
    if (typeof meta.unsupportedNotice === 'string') {
      unsupportedNotice = meta.unsupportedNotice.trim();
    }
    if (typeof meta.sentenceCount === 'number' && Number.isFinite(meta.sentenceCount) && meta.sentenceCount > 0) {
      declaredSentenceCount = Math.round(meta.sentenceCount);
    }
  };

  const formatWarning = (kind: 'truncated' | 'meta_fallback' | 'raw_fallback'): string => {
    const isAr = detectedLanguage === 'ar';
    if (kind === 'truncated') {
      return isAr
        ? 'تم قطع رد النموذج قبل اكتماله، لذا عُرض النص المتاح للمراجعة والتعديل قبل التوليد.'
        : 'The model output was truncated before finishing; please review and edit the script before generating.';
    }
    if (kind === 'meta_fallback') {
      return isAr
        ? 'تعذّرت قراءة بيانات السكربت الإضافية بالكامل، فتم استخدام القيم الافتراضية مع الحفاظ على النص.'
        : 'Could not parse full script metadata; default settings were applied while keeping the script text.';
    }
    return isAr
      ? 'تعذّر تحليل تنسيق رد النموذج، فتم استخدام النص الخام كسكربت قابل للتعديل.'
      : 'Could not parse the structured response; the raw text was loaded as an editable script.';
  };

  const delimiterIdx = raw.indexOf(PROMPT_FIRST_SCRIPT_DELIMITER);
  if (delimiterIdx >= 0) {
    parsePath = 'meta_delimited';
    const metaSection = raw.slice(0, delimiterIdx).trim();
    const scriptSection = raw.slice(delimiterIdx + PROMPT_FIRST_SCRIPT_DELIMITER.length).trim();

    const jsonCandidate = tryParseTolerantJsonObject(metaSection);
    if (jsonCandidate.parsed) {
      applyMetaObject(jsonCandidate.parsed);
    } else if (metaSection) {
      degraded = true;
      warnings.push(formatWarning('meta_fallback'));
      const partialLang = tryExtractPartialJsonField(metaSection, 'detectedLanguage');
      if (partialLang === 'ar' || partialLang === 'en') detectedLanguage = partialLang;
      const partialTone = tryExtractPartialJsonField(metaSection, 'detectedTone');
      if (partialTone && PROMPT_FIRST_VALID_TONES.has(partialTone as PromptFirstTone)) {
        detectedTone = partialTone as PromptFirstTone;
      }
      const partialTitle = tryExtractPartialJsonField(metaSection, 'suggestedTitle');
      if (partialTitle) suggestedTitle = partialTitle;
      const partialNotice = tryExtractPartialJsonField(metaSection, 'unsupportedNotice');
      if (partialNotice) unsupportedNotice = partialNotice;
    }

    scriptText = cleanPromptFirstScriptLines(scriptSection);
    if (!scriptText && metaSection && !jsonCandidate.parsed) {
      scriptText = cleanPromptFirstScriptLines(metaSection);
    }
  } else {
    // Primary JSON path: direct -> strip fences -> slice first "{" to last "}"
    const tolerant = tryParseTolerantJsonObject(raw);
    let parsedWholeJson = false;
    if (tolerant.parsed && tolerant.path) {
      applyMetaObject(tolerant.parsed);
      const extracted = extractScriptFromJsonObject(tolerant.parsed);
      if (extracted) {
        scriptText = extracted;
        parsedWholeJson = true;
        parsePath = tolerant.path;
      }
    }

    // Truncated JSON recovery before falling back to raw text
    if (!parsedWholeJson && raw.includes('{')) {
      degraded = true;
      warnings.push(formatWarning('raw_fallback'));
      const partialLang = tryExtractPartialJsonField(raw, 'detectedLanguage');
      if (partialLang === 'ar' || partialLang === 'en') detectedLanguage = partialLang;
      const partialTone = tryExtractPartialJsonField(raw, 'detectedTone');
      if (partialTone && PROMPT_FIRST_VALID_TONES.has(partialTone as PromptFirstTone)) {
        detectedTone = partialTone as PromptFirstTone;
      }
      const partialTitle = tryExtractPartialJsonField(raw, 'suggestedTitle');
      if (partialTitle) suggestedTitle = partialTitle;
      const partialNotice = tryExtractPartialJsonField(raw, 'unsupportedNotice');
      if (partialNotice) unsupportedNotice = partialNotice;
      const partialScript = tryExtractPartialJsonField(raw, 'scriptText');
      if (partialScript) {
        scriptText = cleanPromptFirstScriptLines(partialScript);
      }
    }

    // Final fallback: cleaned raw plain text (dividers stripped)
    if (!parsedWholeJson && !scriptText) {
      degraded = true;
      parsePath = 'raw_fallback';
      if (warnings.length === 0) {
        warnings.push(formatWarning('raw_fallback'));
      }
      scriptText = cleanPromptFirstScriptLines(raw);
    }
  }

  if (wasTruncated) {
    degraded = true;
    warnings.unshift(formatWarning('truncated'));
  }

  const linesCount = scriptText
    ? scriptText.split(/\r?\n+/).map((l) => l.trim()).filter(Boolean).length
    : 0;

  return {
    scriptText,
    detectedLanguage,
    detectedTone,
    suggestedTitle,
    unsupportedNotice,
    sentenceCount: linesCount || declaredSentenceCount,
    parseWarning: warnings.join(' '),
    degraded,
    parsePath,
  };
}
