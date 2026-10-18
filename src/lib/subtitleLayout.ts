import { SubtitleSegment, TranscriptWord, detectTextDirection } from './subtitleSegmentation';

/**
 * Technical compound terms that must remain atomic and never split across lines or segments
 */
export const TECHNICAL_TERMS = [
  'CI/CD', 'DevOps', 'Developers', 'Operations',
  'Backend', 'Frontend', 'Fullstack', 'Microservices',
  'Monitoring Tools', 'Error Logging', 'Request Tracing',
  'Sentry', 'Jaeger', 'Feature Flag', 'Feature Flags',
  'Android', 'iOS', 'App Store', 'Play Store',
  'DLL', 'AAB', 'IPA', 'Docker', 'Kubernetes', 'API Gateway'
];

const ARABIC_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

/**
 * Calculates visual weight for string layout fitting.
 * Arabic glyphs with diacritics/ligatures take ~1.25x visual width compared to Latin chars.
 */
export function getTextVisualWeight(text: string): number {
  let weight = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (ARABIC_REGEX.test(char)) {
      weight += 1.25;
    } else if (/[A-Z]/.test(char)) {
      weight += 1.1;
    } else if (/[a-z0-9]/.test(char)) {
      weight += 0.95;
    } else {
      weight += 0.5;
    }
  }
  return weight;
}

/**
 * Formats a text block into at most 2 balanced lines without dropping ANY text.
 */
export function formatSubtitleLinesWidthAware(text: string, maxLineWeight: number = 32): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (getTextVisualWeight(trimmed) <= maxLineWeight) {
    return [trimmed];
  }

  const words = trimmed.split(/\s+/);
  if (words.length <= 3) {
    return [trimmed];
  }

  // Find optimal mid-point to split into 2 balanced lines without breaking protected technical phrases
  const totalWeight = getTextVisualWeight(trimmed);
  const targetWeight = totalWeight / 2;

  let bestSplitIndex = -1;
  let minDiff = Infinity;
  let currentWeight = 0;

  for (let i = 0; i < words.length - 1; i++) {
    currentWeight += getTextVisualWeight(words[i]) + 0.5;

    // Check if splitting after words[i] breaks a protected multi-word technical term
    const nextPair = `${words[i]} ${words[i + 1]}`.toLowerCase();
    const isProtected = TECHNICAL_TERMS.some(term => term.toLowerCase() === nextPair);
    if (isProtected) continue;

    const diff = Math.abs(currentWeight - targetWeight);

    // Prefer splitting after punctuation
    const endsWithPunctuation = /[.,!?:،؛]$/.test(words[i]);
    const adjustedDiff = endsWithPunctuation ? diff * 0.6 : diff;

    if (adjustedDiff < minDiff) {
      minDiff = adjustedDiff;
      bestSplitIndex = i;
    }
  }

  if (bestSplitIndex !== -1 && bestSplitIndex < words.length - 1) {
    const line1 = words.slice(0, bestSplitIndex + 1).join(' ');
    const line2 = words.slice(bestSplitIndex + 1).join(' ');
    return [line1, line2];
  }

  // Fallback: split at midpoint
  const midIndex = Math.floor(words.length / 2);
  const line1 = words.slice(0, midIndex).join(' ');
  const line2 = words.slice(midIndex).join(' ');
  return [line1, line2];
}

/**
 * Calculates visual font size responsive to player container height.
 * Export Resolution Targets:
 * 1080x1920 -> ~48-54px
 * 720x1280  -> ~32-38px
 * 1920x1080 -> ~32-38px
 */
export function calculateResponsiveFontSize(
  containerHeight: number,
  customFontSize?: number,
  aspectRatio: number = 9 / 16
): number {
  if (!containerHeight || containerHeight <= 0) {
    return customFontSize || 24;
  }

  if (customFontSize && customFontSize !== 22 && customFontSize !== 24) {
    const divisor = aspectRatio < 1 ? 650 : 450;
    const scale = containerHeight / divisor;
    return Math.max(14, Math.round(customFontSize * scale));
  }

  // Base responsive calculation: ~2.7% of container height
  const baseSize = containerHeight * 0.027;
  return Math.max(16, Math.min(40, Math.round(baseSize)));
}

/**
 * Ensures a SubtitleSegment NEVER exceeds 2 visual lines.
 * Zero-truncation guarantee: If a segment exceeds 2 lines capacity, it splits words
 * into 2 consecutive SubtitleSegment objects preserving 100% of words and exact timestamps.
 */
export function ensureMaxTwoLines(
  segment: SubtitleSegment,
  maxLineWeight: number = 32
): SubtitleSegment[] {
  if (!segment) return [];
  const words = segment.words || [];

  const maxCapacity = maxLineWeight * 2;
  const currentWeight = getTextVisualWeight(segment.text || '');

  // If text fits in 2 lines capacity AND words <= 6, return segment
  if (currentWeight <= maxCapacity && words.length <= 6 && (segment.lines || []).length <= 2) {
    return [segment];
  }

  if (words.length <= 3) {
    const lines = formatSubtitleLinesWidthAware(segment.text || '', maxLineWeight);
    return [{
      ...segment,
      words,
      lines,
    }];
  }

  // Split words into 2 balanced sub-segments
  const midIndex = Math.ceil(words.length / 2);
  const words1 = words.slice(0, midIndex);
  const words2 = words.slice(midIndex);

  const text1 = words1.map(w => w.word).join(' ');
  const text2 = words2.map(w => w.word).join(' ');

  const seg1Start = words1[0]?.start ?? segment.start;
  const seg1End = words1[words1.length - 1]?.end ?? segment.end;

  const seg2Start = words2[0]?.start ?? seg1End;
  const seg2End = words2[words2.length - 1]?.end ?? segment.end;

  const seg1: SubtitleSegment = {
    id: `${segment.id}_1`,
    start: seg1Start,
    end: seg1End,
    text: text1,
    words: words1,
    direction: detectTextDirection(text1),
    lines: formatSubtitleLinesWidthAware(text1, maxLineWeight),
  };

  const seg2: SubtitleSegment = {
    id: `${segment.id}_2`,
    start: seg2Start,
    end: seg2End,
    text: text2,
    words: words2,
    direction: detectTextDirection(text2),
    lines: formatSubtitleLinesWidthAware(text2, maxLineWeight),
  };

  // Recursively enforce <= 2 lines on sub-segments
  return [
    ...ensureMaxTwoLines(seg1, maxLineWeight),
    ...ensureMaxTwoLines(seg2, maxLineWeight),
  ];
}

/**
 * Guarantees every SubtitleSegment in array has lines.length <= 2 with zero text loss.
 */
export function enforceTwoLinesLayout(
  segments: SubtitleSegment[],
  maxLineWeight: number = 32
): SubtitleSegment[] {
  const result: SubtitleSegment[] = [];
  for (const seg of segments) {
    result.push(...ensureMaxTwoLines(seg, maxLineWeight));
  }
  return result;
}
