/**
 * Normalizes text to count spoken characters accurately without leading/trailing whitespace.
 */
export function normalizeTextForCreditCalculation(text: string): string {
  if (!text) return "";
  return text.trim().replace(/\s+/g, " ");
}

/**
 * Calculates required credits for ElevenLabs Voice Generation.
 * Rule: 1 Credit per 10 characters (rounded up using CEILING).
 * Example: 1-10 chars = 1, 11-20 chars = 2, 100 chars = 10.
 */
export function calculateVoiceGenerationCredits(text: string): number {
  const normalized = normalizeTextForCreditCalculation(text);
  if (!normalized) return 0;
  return Math.max(1, Math.ceil(normalized.length / 10));
}

/**
 * Calculates required credits for transcription based on media duration in seconds.
 * Rule: 10 Credits per minute (or 1 Credit per 6 seconds, rounded up).
 */
export function calculateTranscriptionCredits(mediaDurationSeconds: number): number {
  if (!mediaDurationSeconds || mediaDurationSeconds <= 0) return 10; // Default 1 minute minimum
  return Math.max(1, Math.ceil((mediaDurationSeconds / 60) * 10));
}

export interface FeaturePricingInfo {
  operation: string;
  displayName: string;
  creditsDisplay: string;
  baseCredits: number;
  isVariable: boolean;
}

export const FEATURE_PRICING_TABLE: FeaturePricingInfo[] = [
  { operation: "content_audit", displayName: "فحص وتقييم المحتوى (AI Feedback)", creditsDisplay: "10 رصيد", baseCredits: 10, isVariable: false },
  { operation: "analyze_transcript", displayName: "تحليل التفريغ والنقاط السلبية", creditsDisplay: "10 رصيد", baseCredits: 10, isVariable: false },
  { operation: "post_render_review", displayName: "مراجعة جودة الفيديو بعد التصدير", creditsDisplay: "10 رصيد", baseCredits: 10, isVariable: false },
  { operation: "rewrite_script", displayName: "إعادة كتابة السكربت", creditsDisplay: "10 رصيد", baseCredits: 10, isVariable: false },
  { operation: "chat", displayName: "المساعد الذكي (AI Chat)", creditsDisplay: "5 رصيد / طلب", baseCredits: 5, isVariable: false },
  { operation: "transcription", displayName: "تفريغ الصوت والفيديو إلى نص", creditsDisplay: "10 رصيد / دقيقة", baseCredits: 10, isVariable: true },
  { operation: "voice_generation", displayName: "توليد الصوت الذكي (ElevenLabs)", creditsDisplay: "1 رصيد / 10 حروف", baseCredits: 1, isVariable: true },
];

/**
 * Centralized feature pricing calculator for all Muejam Studio operations.
 */
export function calculateOperationCredits(operation: string, metadata?: any): number {
  switch (operation) {
    case "voice_generation":
      return calculateVoiceGenerationCredits(metadata?.text || "");
    case "transcription":
      return calculateTranscriptionCredits(metadata?.mediaDurationSeconds || 0);
    case "content_audit":
    case "analyze_transcript":
    case "post_render_review":
    case "rewrite_script":
      return 10;
    case "chat":
      return 5;
    default:
      return 10;
  }
}
