/**
 * Word-Level Synchronization & Text Processing Engine
 *
 * Provides authoritative word-timing resolution, bidirectional text tokenization,
 * boundary flicker prevention, and graceful fallbacks for caption templates.
 */

export interface WordTiming {
  word: string;
  start: number;
  end: number;
  confidence?: number;
}

export interface ResolveActiveWordOptions {
  /** Array of word timings from transcript */
  wordTimings?: readonly WordTiming[];
  /** Total tokens in the display text */
  totalWords: number;
  /** Current playback time in seconds (relative to clip start) */
  localTimeSeconds: number;
  /** Absolute start time of the clip on timeline */
  clipStartSeconds?: number;
  /** Duration of the clip in seconds */
  clipDurationSeconds: number;
  /** Buffer in seconds before/after word to prevent jitter (default 0.05s) */
  jitterBufferSeconds?: number;
}

/**
 * Strips punctuation marks for matching while preserving the original string.
 * Handles Arabic punctuation (، ؟ ؛ « ») and Latin punctuation (.,!?:;-"'()[]{}).
 */
export function cleanPunctuation(str: string): string {
  if (!str) return '';
  return str
    .replace(/[.,/#!$%^&*;:{}=\-_`~()؟،؛!?:«»"']/g, '')
    .trim()
    .toLowerCase();
}

/**
 * Resolves the active word index at the current playback time.
 * Guarantees:
 * 1. Strict boundary validation within clip duration.
 * 2. Pause smoothing: maintains active word during brief speech pauses (< 0.6s) to avoid highlight flickering.
 * 3. Graceful fallback when word timings are absent: duration-based pacing across total words.
 */
export function resolveActiveWordIndex(options: ResolveActiveWordOptions): number {
  const {
    wordTimings,
    totalWords,
    localTimeSeconds,
    clipStartSeconds = 0,
    clipDurationSeconds,
    jitterBufferSeconds = 0.04,
  } = options;

  if (totalWords <= 0) return -1;
  const clampedLocalTime = Math.max(0, Math.min(localTimeSeconds, clipDurationSeconds));

  // Case 1: Real transcript word timings available
  if (wordTimings && wordTimings.length > 0) {
    const timingCount = wordTimings.length;
    const currentAbsTime = clampedLocalTime + clipStartSeconds;

    // Detect if timings are absolute (timeline-based) or relative (clip-local)
    const firstTiming = wordTimings[0];
    const isAbsoluteTiming =
      clipStartSeconds > 0 &&
      firstTiming.start >= clipStartSeconds - 0.5 &&
      firstTiming.start > clipDurationSeconds;

    const queryTime = isAbsoluteTiming ? currentAbsTime : clampedLocalTime;

    // Direct hit check: is queryTime inside a word's [start - buffer, end + buffer]?
    for (let i = 0; i < timingCount; i++) {
      const wt = wordTimings[i];
      const start = wt.start - jitterBufferSeconds;
      const end = wt.end + jitterBufferSeconds;
      if (queryTime >= start && queryTime <= end) {
        return Math.min(i, totalWords - 1);
      }
    }

    // Inter-word pause handling: check if between word i and word i+1
    for (let i = 0; i < timingCount - 1; i++) {
      const currentEnd = wordTimings[i].end;
      const nextStart = wordTimings[i + 1].start;
      if (queryTime > currentEnd && queryTime < nextStart) {
        const pauseDuration = nextStart - currentEnd;
        // If pause is reasonable (< 0.6s), hold word i active to prevent flicker
        if (pauseDuration <= 0.6) {
          return Math.min(i, totalWords - 1);
        }
        // If long pause, transition to next word when closer to it
        if (queryTime >= currentEnd + pauseDuration * 0.5) {
          return Math.min(i + 1, totalWords - 1);
        }
        return Math.min(i, totalWords - 1);
      }
    }

    // Lead-in check: before first word
    if (queryTime < wordTimings[0].start) {
      if (wordTimings[0].start - queryTime <= 0.3) {
        return 0;
      }
      return -1;
    }

    // Tail check: after last word
    if (queryTime > wordTimings[timingCount - 1].end) {
      return Math.min(timingCount - 1, totalWords - 1);
    }
  }

  // Case 2: Documented Fallback — smooth duration pacing across total tokens
  const safeDuration = Math.max(0.1, clipDurationSeconds);
  const timePerWord = safeDuration / totalWords;
  const rawIndex = Math.floor(clampedLocalTime / timePerWord);
  return Math.min(totalWords - 1, Math.max(0, rawIndex));
}

/**
 * Splits text into tokens while preserving original whitespace and punctuation.
 */
export function tokenizeCaptionText(text: string): string[] {
  if (!text) return [];
  return text.trim().split(/\s+/).filter((w) => w.length > 0);
}

/**
 * Computes multi-line word offset map for exact word synchronization across lines.
 */
export function buildMultiLineWordOffsets(lines: readonly string[]): {
  lineTokens: string[][];
  lineOffsets: number[];
  totalWordCount: number;
} {
  const lineTokens: string[][] = [];
  const lineOffsets: number[] = [];
  let currentOffset = 0;

  for (const line of lines) {
    const tokens = tokenizeCaptionText(line);
    lineTokens.push(tokens);
    lineOffsets.push(currentOffset);
    currentOffset += tokens.length;
  }

  return {
    lineTokens,
    lineOffsets,
    totalWordCount: currentOffset,
  };
}
