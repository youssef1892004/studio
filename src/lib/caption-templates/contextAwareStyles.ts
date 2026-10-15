/**
 * Context-Aware Caption Styling & Semantic Analysis Engine
 *
 * Provides conservative, deterministic role classification and keyword emphasis
 * extraction without modifying, rewriting, or translating any original text.
 */

export type SemanticCaptionRole =
  | 'normal'
  | 'hook'
  | 'statistic'
  | 'technical_term'
  | 'important_point'
  | 'question'
  | 'conclusion'
  | 'call_to_action';

export interface SemanticClassificationResult {
  role: SemanticCaptionRole;
  emphasisWords: string[];
  explanationArabic: string;
}

// Arabic question starters
const ARABIC_QUESTION_STARTERS = [
  'هل', 'كيف', 'لماذا', 'ماذا', 'متى', 'أين', 'كم', 'من', 'ما', 'أي', 'أيهما'
];

// Arabic emphatic keywords (important statements)
const ARABIC_EMPHATIC_KEYWORDS = [
  'الأهم', 'السر', 'الحقيقة', 'الأساس', 'تذكر أن', 'المفتاح', 'السبب الرئيسي',
  'أهم نقطة', 'انتبه', 'ببساطة', 'باختصار', 'ركز'
];

// Call to action keywords
const CALL_TO_ACTION_KEYWORDS = [
  'اشترك', 'تابع', 'سجل', 'لا تنسى', 'شارك', 'انقر', 'حمّل', 'اكتشف',
  'subscribe', 'follow', 'share', 'comment', 'like'
];

/**
 * Classifies a caption's semantic role and extracts verbatim emphasis targets.
 * Invariant: All returned emphasis words MUST be verbatim substrings of the original text.
 */
export function classifyCaptionContext(
  text: string,
  captionIndex: number = 0,
  totalCaptions: number = 1
): SemanticClassificationResult {
  if (!text || !text.trim()) {
    return {
      role: 'normal',
      emphasisWords: [],
      explanationArabic: 'نص سردي عادي',
    };
  }

  const trimmed = text.trim();
  const lower = trimmed.toLowerCase();

  // 1. Call to Action / Conclusion check (especially towards end of video)
  const isCtaMatch = CALL_TO_ACTION_KEYWORDS.some((k) => lower.includes(k.toLowerCase()));
  if (isCtaMatch) {
    const matchedKeyword = CALL_TO_ACTION_KEYWORDS.find((k) => lower.includes(k.toLowerCase()))!;
    // Find verbatim casing in original text
    const verbatim = extractVerbatimMatch(trimmed, matchedKeyword);
    return {
      role: 'call_to_action',
      emphasisWords: verbatim ? [verbatim] : [],
      explanationArabic: 'دعوة لاتخاذ إجراء (Call to Action)',
    };
  }

  // 2. Question check: Contains '؟' or '?' or starts with Arabic question particle
  const hasQuestionMark = trimmed.includes('؟') || trimmed.includes('?');
  const firstWord = trimmed.split(/\s+/)[0]?.replace(/[.,/#!$%^&*;:{}=\-_`~()؟،؛!?:«»"']/g, '');
  const isQuestionStarter = firstWord ? ARABIC_QUESTION_STARTERS.includes(firstWord) : false;

  if (hasQuestionMark || isQuestionStarter) {
    // Emphasize question starter if found, or first key word
    const qWord = isQuestionStarter ? firstWord : undefined;
    return {
      role: 'question',
      emphasisWords: qWord ? [qWord] : [],
      explanationArabic: 'سؤال محفز لفضول المشاهد',
    };
  }

  // 3. Numbers and Statistics check: contains digits or percentages (\d+%, \d+٪)
  const numberRegex = /(\d+(?:[.,]\d+)?\s*(?:%|٪|k|m|b|مليون|مليار|ألف|بالمئة)?)/gi;
  const numberMatches = trimmed.match(numberRegex);
  if (numberMatches && numberMatches.length > 0) {
    const verifiedNumbers = numberMatches
      .map((n) => n.trim())
      .filter((n) => n.length > 0 && trimmed.includes(n));

    if (verifiedNumbers.length > 0) {
      return {
        role: 'statistic',
        emphasisWords: verifiedNumbers.slice(0, 2),
        explanationArabic: 'إبراز الأرقام والإحصائيات الهامة',
      };
    }
  }

  // 4. Technical Terms & Acronyms check: uppercase Latin acronyms (e.g. CI/CD, API, AI, SEO) or quotes
  const acronymRegex = /\b[A-Z]{2,}(?:\/[A-Z]+)?\b/g;
  const acronymMatches = trimmed.match(acronymRegex);
  if (acronymMatches && acronymMatches.length > 0) {
    const verifiedAcronyms = acronymMatches
      .map((a) => a.trim())
      .filter((a) => a.length >= 2 && trimmed.includes(a));

    if (verifiedAcronyms.length > 0) {
      return {
        role: 'technical_term',
        emphasisWords: verifiedAcronyms.slice(0, 2),
        explanationArabic: 'إبراز مصطلحات ومفاهيم تقنية',
      };
    }
  }

  // 5. Emphatic Key Statement check
  for (const emp of ARABIC_EMPHATIC_KEYWORDS) {
    if (trimmed.includes(emp)) {
      return {
        role: 'important_point',
        emphasisWords: [emp],
        explanationArabic: 'تأكيد على رسالة ونقطة جوهرية',
      };
    }
  }

  // 6. Hook check: first caption of the video (clip 0)
  if (captionIndex === 0) {
    const words = trimmed.split(/\s+/);
    const hookKeyword = words.length > 0 ? words[0] : '';
    return {
      role: 'hook',
      emphasisWords: hookKeyword ? [hookKeyword] : [],
      explanationArabic: 'خطاف البداية الجذاب للمشهد',
    };
  }

  // 7. Conclusion check: last caption of the video
  if (totalCaptions > 3 && captionIndex === totalCaptions - 1) {
    return {
      role: 'conclusion',
      emphasisWords: [],
      explanationArabic: 'خلاصة وختام المشهد',
    };
  }

  // Standard narration
  return {
    role: 'normal',
    emphasisWords: [],
    explanationArabic: 'نص سردي متناسق',
  };
}

/**
 * Helper to extract verbatim substring matching target keyword ignoring case.
 */
function extractVerbatimMatch(original: string, target: string): string | null {
  const index = original.toLowerCase().indexOf(target.toLowerCase());
  if (index === -1) return null;
  return original.slice(index, index + target.length);
}
