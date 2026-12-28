import type { VoiceLedDemoTranscriptSegment, VoiceLedDemoTranscriptWord } from './types';

function countWords(text: string): number {
  return (text || '').trim().split(/\s+/).filter(Boolean).length;
}

export interface CaptionPhraseChunk {
  readonly text: string;
  readonly start: number;
  readonly end: number;
  readonly wordCount: number;
  readonly words?: Array<{ word: string; start: number; end: number }>;
}

const SENTENCE_END_RE = /[.!?؟؛\n]$/;
const PHRASE_BREAK_RE = /[.!?؟؛،,:—–-]$/;

export interface ElevenLabsCharAlignment {
  readonly characters: readonly string[];
  readonly character_start_times_seconds: readonly number[];
  readonly character_end_times_seconds: readonly number[];
}

export type DemoTimingSource =
  | 'elevenlabs_alignment'
  | 'api_transcript'
  | 'script_fallback'
  | 'none';

export interface EstimatedSttSavings {
  readonly savedSttCalls: number;
  readonly savedSttCredits: number;
  readonly savedSttLatencyMs: number;
  readonly savedSttCostUsd: number;
  readonly estimateBasis: string;
}

/**
 * Estimates upload + GPU Whisper STT latency, internal credits, and USD avoided when
 * ElevenLabs character alignment supplies word timings directly in the TTS response.
 * Mirrors calculateTranscriptionCredits (10 credits/min, 1 credit/6s) in credits.pricing.ts.
 */
export function estimateSttSavingsForDuration(
  durationSec: number,
  usdPerMinOverride?: number
): EstimatedSttSavings {
  const safeDur = Math.max(0, Number(durationSec) || 0);
  const savedSttCredits = safeDur > 0 ? Math.max(1, Math.ceil((safeDur / 60) * 10)) : 0;
  // Conservative estimate: ~1.5s upload/session overhead + ~3.5s RunPod warm queue/decode + ~0.12x realtime
  const savedSttLatencyMs =
    safeDur > 0 ? Math.round(5000 + safeDur * 120) : 0;
  // Conservative RunPod Whisper GPU cost estimate (~$0.004/min default unless overridden by STT_EST_USD_PER_MIN)
  const ratePerMin =
    typeof usdPerMinOverride === 'number' && Number.isFinite(usdPerMinOverride) && usdPerMinOverride >= 0
      ? usdPerMinOverride
      : 0.004;
  const savedSttCostUsd =
    safeDur > 0 ? Number(((safeDur / 60) * ratePerMin).toFixed(6)) : 0;
  return {
    savedSttCalls: safeDur > 0 ? 1 : 0,
    savedSttCredits,
    savedSttLatencyMs,
    savedSttCostUsd,
    estimateBasis: `est. upload + RunPod Whisper (~$${ratePerMin.toFixed(4)}/min, 10 credits/min)`,
  };
}

/**
 * Converts ElevenLabs character-level alignment arrays into word-level timestamps
 * compatible with buildSentenceSegmentsFromWords & chunkWordsIntoCaptionPhrases.
 * Prefers raw `alignment` (preserving original Arabic punctuation and words); falls back
 * to `normalizedAlignment` only if raw alignment is missing or empty.
 */
export function buildWordsFromElevenLabsAlignment(
  alignment: ElevenLabsCharAlignment | null | undefined,
  options?: {
    readonly normalizedAlignment?: ElevenLabsCharAlignment | null;
    readonly totalAudioDurationSec?: number;
  }
): VoiceLedDemoTranscriptWord[] {
  const pickUsable = (
    raw: ElevenLabsCharAlignment | null | undefined
  ): ElevenLabsCharAlignment | null => {
    if (
      raw &&
      Array.isArray(raw.characters) &&
      raw.characters.length > 0 &&
      Array.isArray(raw.character_start_times_seconds) &&
      raw.character_start_times_seconds.length > 0 &&
      Array.isArray(raw.character_end_times_seconds) &&
      raw.character_end_times_seconds.length > 0
    ) {
      return raw;
    }
    return null;
  };

  const chosen = pickUsable(alignment) || pickUsable(options?.normalizedAlignment);
  if (!chosen) return [];

  const len = Math.min(
    chosen.characters.length,
    chosen.character_start_times_seconds.length,
    chosen.character_end_times_seconds.length
  );
  const maxDur =
    typeof options?.totalAudioDurationSec === 'number' &&
    Number.isFinite(options.totalAudioDurationSec) &&
    options.totalAudioDurationSec > 0
      ? options.totalAudioDurationSec
      : Infinity;

  const words: VoiceLedDemoTranscriptWord[] = [];
  let buf = '';
  let wordStart: number | null = null;
  let wordEnd = 0;
  let cursor = 0;

  const flush = () => {
    const trimmed = buf.trim();
    if (!trimmed) {
      buf = '';
      wordStart = null;
      return;
    }
    const safeStart = Math.min(maxDur, Math.max(cursor, wordStart ?? cursor));
    const safeEnd = Math.min(maxDur, Math.max(safeStart, wordEnd));
    words.push({
      word: trimmed,
      start: Number(safeStart.toFixed(3)),
      end: Number(Math.max(safeStart, safeEnd).toFixed(3)),
    });
    cursor = safeEnd;
    buf = '';
    wordStart = null;
  };

  for (let i = 0; i < len; i++) {
    const ch = String(chosen.characters[i] ?? '');
    const tStart = Number(chosen.character_start_times_seconds[i]);
    const tEnd = Number(chosen.character_end_times_seconds[i]);
    const safeS = Number.isFinite(tStart) && tStart >= 0 ? tStart : cursor;
    const safeE = Number.isFinite(tEnd) && tEnd >= safeS ? tEnd : safeS;

    if (!ch || /^\s+$/.test(ch)) {
      flush();
      continue;
    }
    if (wordStart === null) {
      wordStart = safeS;
      wordEnd = safeE;
    } else {
      wordEnd = Math.max(wordEnd, safeE);
    }
    buf += ch;
  }
  flush();

  return words;
}

/**
 * Converts ElevenLabs character-level alignment directly into sentence-level master segments
 * using the exact same sentence grouper as /api/transcript, so generated narration and
 * uploaded recordings feed chunkWordsIntoCaptionPhrases identically.
 */
export function buildSentenceSegmentsFromElevenLabsAlignment(
  alignment: ElevenLabsCharAlignment | null | undefined,
  totalAudioDurationSec: number,
  options?: {
    readonly normalizedAlignment?: ElevenLabsCharAlignment | null;
    readonly pauseSplitSec?: number;
    readonly minWordsPerSentence?: number;
    readonly maxWordsPerSentence?: number;
  }
): VoiceLedDemoTranscriptSegment[] {
  // If the script explicitly separates scenes with newlines (\n), honor those exact line breaks
  // while preserving every real ElevenLabs character/word timestamp!
  const chosenAlign =
    alignment &&
    Array.isArray(alignment.characters) &&
    alignment.characters.length > 0 &&
    Array.isArray(alignment.character_start_times_seconds) &&
    Array.isArray(alignment.character_end_times_seconds)
      ? alignment
      : options?.normalizedAlignment;
  if (
    chosenAlign &&
    Array.isArray(chosenAlign.characters) &&
    chosenAlign.characters.includes('\n')
  ) {
    const len = Math.min(
      chosenAlign.characters.length,
      chosenAlign.character_start_times_seconds.length,
      chosenAlign.character_end_times_seconds.length
    );
    const maxDur = Math.max(0.5, Number(totalAudioDurationSec) || 0.5);
    const lineGroups: Array<{ words: VoiceLedDemoTranscriptWord[] }> = [];
    let curWords: VoiceLedDemoTranscriptWord[] = [];
    let buf = '';
    let wStart: number | null = null;
    let wEnd = 0;
    let cursor = 0;
    const flushWord = () => {
      const t = buf.trim();
      if (t) {
        const s = Math.min(maxDur, Math.max(cursor, wStart ?? cursor));
        const e = Math.min(maxDur, Math.max(s, wEnd));
        curWords.push({
          word: t,
          start: Number(s.toFixed(3)),
          end: Number(e.toFixed(3)),
        });
        cursor = e;
      }
      buf = '';
      wStart = null;
    };
    const flushLine = () => {
      flushWord();
      if (curWords.length > 0) {
        lineGroups.push({ words: curWords });
        curWords = [];
      }
    };
    for (let i = 0; i < len; i++) {
      const ch = String(chosenAlign.characters[i] ?? '');
      const ts = Number(chosenAlign.character_start_times_seconds[i]);
      const te = Number(chosenAlign.character_end_times_seconds[i]);
      const safeS = Number.isFinite(ts) && ts >= 0 ? ts : cursor;
      const safeE = Number.isFinite(te) && te >= safeS ? te : safeS;
      if (ch === '\n') {
        flushLine();
        continue;
      }
      if (!ch || /^\s+$/.test(ch)) {
        flushWord();
        continue;
      }
      if (wStart === null) {
        wStart = safeS;
        wEnd = safeE;
      } else {
        wEnd = Math.max(wEnd, safeE);
      }
      buf += ch;
    }
    flushLine();
    if (lineGroups.length >= 2) {
      return lineGroups.map((g, idx) => {
        const isFirst = idx === 0;
        const isLast = idx === lineGroups.length - 1;
        const prevEnd = idx > 0 ? lineGroups[idx - 1].words[lineGroups[idx - 1].words.length - 1].end : 0;
        const startSec = isFirst ? 0 : Number(prevEnd.toFixed(3));
        const rawEnd = g.words[g.words.length - 1].end;
        const endSec = isLast ? Number(Math.max(rawEnd, maxDur).toFixed(3)) : Number(rawEnd.toFixed(3));
        return {
          id: `el_sent_${idx + 1}`,
          text: g.words.map((w) => w.word).join(' ').trim(),
          startSec,
          endSec: Math.max(Number((startSec + 0.3).toFixed(3)), endSec),
          words: g.words,
        };
      });
    }
  }

  const words = buildWordsFromElevenLabsAlignment(alignment, {
    normalizedAlignment: options?.normalizedAlignment,
    totalAudioDurationSec,
  });
  if (words.length === 0) return [];
  const lastWordEnd = words[words.length - 1].end;
  const resolvedDur = Math.max(0.5, Number(totalAudioDurationSec) || 0, lastWordEnd || 0);
  const segs = buildSentenceSegmentsFromWords(words, resolvedDur, {
    pauseSplitSec: options?.pauseSplitSec,
    minWordsPerSentence: options?.minWordsPerSentence,
    maxWordsPerSentence: options?.maxWordsPerSentence,
  });
  return segs.map((s, idx) => ({
    ...s,
    id: `el_sent_${idx + 1}`,
  }));
}

/**
 * Groups word-timed STT words strictly into sentence-level intervals aligned on
 * sentence-ending punctuation and natural long pauses, preserving every word timestamp.
 */
export function buildSentenceSegmentsFromWords(
  allWords: readonly VoiceLedDemoTranscriptWord[],
  totalAudioDurationSec: number,
  options?: {
    readonly pauseSplitSec?: number;
    readonly minWordsPerSentence?: number;
    readonly maxWordsPerSentence?: number;
  }
): VoiceLedDemoTranscriptSegment[] {
  const safeDur = Math.max(0.5, Number(totalAudioDurationSec) || 1);
  const cleanWords = allWords
    .map((w) => ({
      word: String(w.word || '').trim(),
      start: Math.max(0, Number(w.start) || 0),
      end: Math.max(Number(w.start) || 0, Number(w.end) || (Number(w.start) || 0) + 0.12),
      ...(typeof w.probability === 'number' ? { probability: w.probability } : {}),
    }))
    .filter((w) => w.word.length > 0);

  if (cleanWords.length === 0) return [];

  const pauseSplitSec = options?.pauseSplitSec ?? 0.55;
  const minWords = options?.minWordsPerSentence ?? 3;
  const maxWords = options?.maxWordsPerSentence ?? 16;

  const groups: VoiceLedDemoTranscriptWord[][] = [];
  let current: VoiceLedDemoTranscriptWord[] = [];

  for (let i = 0; i < cleanWords.length; i++) {
    const w = cleanWords[i];
    current.push(w);
    const next = cleanWords[i + 1];
    const pauseGap = next ? next.start - w.end : 0;
    const isSentenceEnd = SENTENCE_END_RE.test(w.word);
    const isClauseEndOnLongRun =
      current.length >= 10 && PHRASE_BREAK_RE.test(w.word) && (!next || cleanWords.length - (i + 1) >= minWords);
    const hitPause = pauseGap >= pauseSplitSec && current.length >= minWords;
    const hitMaxRun =
      current.length >= maxWords &&
      next &&
      cleanWords.length - (i + 1) >= minWords &&
      (PHRASE_BREAK_RE.test(w.word) || pauseGap >= 0.22);

    if (next && ((isSentenceEnd && current.length >= minWords) || hitPause || isClauseEndOnLongRun || hitMaxRun)) {
      groups.push(current);
      current = [];
    }
  }
  if (current.length > 0) {
    if (groups.length > 0 && current.length < minWords) {
      groups[groups.length - 1].push(...current);
    } else {
      groups.push(current);
    }
  }

  return groups.map((grp, idx) => {
    const isFirst = idx === 0;
    const isLast = idx === groups.length - 1;
    const prevEnd = idx > 0 ? groups[idx - 1][groups[idx - 1].length - 1].end : 0;
    const rawStart = isFirst ? 0 : Math.min(grp[0].start, (prevEnd + grp[0].start) / 2);
    const nextFirstStart = !isLast ? groups[idx + 1][0].start : safeDur;
    const rawEnd = isLast
      ? Math.max(grp[grp.length - 1].end, safeDur)
      : Math.max(grp[grp.length - 1].end, (grp[grp.length - 1].end + nextFirstStart) / 2);
    const startSec = Number(Math.max(0, isFirst ? 0 : rawStart).toFixed(3));
    const endSec = Number(Math.max(startSec + 0.25, Math.min(safeDur, rawEnd)).toFixed(3));
    return {
      id: `stt_sent_${idx + 1}`,
      text: grp.map((w) => w.word).join(' ').trim(),
      startSec,
      endSec: isLast ? Number(Math.max(endSec, safeDur).toFixed(3)) : endSec,
      words: grp,
    };
  });
}

/**
 * Chunks a sentence segment into full readable caption phrases (~3 to 7 words),
 * breaking on punctuation and natural pauses, never producing single-word fragments,
 * and strictly bounded inside [segment.startSec, segment.endSec] so picture and text cut together.
 */
export function chunkWordsIntoCaptionPhrases(
  segment: VoiceLedDemoTranscriptSegment,
  options?: {
    readonly minWords?: number;
    readonly maxWords?: number;
    readonly maxChars?: number;
    readonly pauseBreakSec?: number;
  }
): CaptionPhraseChunk[] {
  const minWords = Math.max(2, options?.minWords ?? 3);
  const maxWords = Math.max(minWords, options?.maxWords ?? 7);
  const maxChars = Math.max(24, options?.maxChars ?? 46);
  const pauseBreakSec = options?.pauseBreakSec ?? 0.24;

  const segStart = Number(segment.startSec) || 0;
  const segEnd = Math.max(segStart + 0.25, Number(segment.endSec) || segStart + 0.5);
  const segDur = segEnd - segStart;

  const hasWords = Array.isArray(segment.words) && segment.words.length > 0;
  const tokens: Array<{ word: string; start?: number; end?: number }> = hasWords
    ? segment.words!
        .map((w) => ({
          word: String(w.word || '').trim(),
          start: Number(w.start),
          end: Number(w.end),
        }))
        .filter((w) => w.word.length > 0)
    : (segment.text || '')
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map((word) => ({ word }));

  if (tokens.length === 0) return [];

  // Single clean phrase when the entire sentence already fits comfortably within 3..7 words & maxChars
  const fullText = tokens.map((t) => t.word).join(' ');
  if (tokens.length <= maxWords && fullText.length <= maxChars) {
    return [
      {
        text: fullText,
        start: Number(segStart.toFixed(3)),
        end: Number(segEnd.toFixed(3)),
        wordCount: tokens.length,
        ...(hasWords
          ? {
              words: tokens.map((t) => ({
                word: t.word,
                start: Math.max(0, Number(((t.start ?? segStart) - segStart).toFixed(3))),
                end: Math.max(0.05, Number(((t.end ?? segStart + 0.12) - segStart).toFixed(3))),
              })),
            }
          : {}),
      },
    ];
  }

  // Greedy phrase grouping breaking preferentially on punctuation & speech pauses
  const rawChunks: Array<typeof tokens> = [];
  let cur: typeof tokens = [];

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const next = tokens[i + 1];
    cur.push(tok);

    const remaining = tokens.length - (i + 1);
    const curLen = cur.map((t) => t.word).join(' ').length;
    const nextLen = next ? curLen + 1 + next.word.length : curLen;
    const endsPunct = PHRASE_BREAK_RE.test(tok.word);
    const pauseGap =
      next && typeof next.start === 'number' && typeof tok.end === 'number'
        ? next.start - tok.end
        : 0;

    const shouldBreak =
      next &&
      remaining >= 1 &&
      ((endsPunct && cur.length >= minWords && remaining >= minWords) ||
        (pauseGap >= pauseBreakSec && cur.length >= minWords && remaining >= minWords) ||
        (cur.length >= maxWords) ||
        (nextLen > maxChars && cur.length >= minWords));

    if (shouldBreak) {
      rawChunks.push(cur);
      cur = [];
    }
  }
  if (cur.length > 0) rawChunks.push(cur);

  // Eliminate 1-2 word orphan fragments by merging or rebalancing with the preceding chunk
  for (let idx = rawChunks.length - 1; idx >= 1; idx--) {
    const tail = rawChunks[idx];
    if (tail.length < minWords) {
      const prev = rawChunks[idx - 1];
      const combined = [...prev, ...tail];
      const combinedLen = combined.map((t) => t.word).join(' ').length;
      if (combined.length <= maxWords && combinedLen <= maxChars + 8) {
        rawChunks[idx - 1] = combined;
        rawChunks.splice(idx, 1);
      } else {
        const splitAt = Math.ceil(combined.length / 2);
        if (splitAt >= minWords && combined.length - splitAt >= minWords) {
          rawChunks[idx - 1] = combined.slice(0, splitAt);
          rawChunks[idx] = combined.slice(splitAt);
        } else {
          // Last resort merge rather than shipping a 1-2 word fragment
          rawChunks[idx - 1] = combined;
          rawChunks.splice(idx, 1);
        }
      }
    }
  }

  // Convert groups into exact monotonic timestamps strictly inside [segStart, segEnd]
  const totalWords = Math.max(1, tokens.length);
  let cursorSec = segStart;
  return rawChunks.map((grp, cIdx) => {
    const isFirst = cIdx === 0;
    const isLast = cIdx === rawChunks.length - 1;
    let cStart: number;
    let cEnd: number;

    if (hasWords && typeof grp[0].start === 'number' && typeof grp[grp.length - 1].end === 'number') {
      const firstWordStart = grp[0].start as number;
      const lastWordEnd = grp[grp.length - 1].end as number;
      cStart = isFirst ? segStart : Math.max(cursorSec, Math.min(segEnd - 0.2, firstWordStart));
      cEnd = isLast
        ? segEnd
        : Math.min(segEnd, Math.max(cStart + 0.25, lastWordEnd));
      cursorSec = cEnd;
      return {
        text: grp.map((t) => t.word).join(' '),
        start: Number(cStart.toFixed(3)),
        end: Number(Math.max(cStart + 0.2, cEnd).toFixed(3)),
        wordCount: grp.length,
        words: grp.map((t) => ({
          word: t.word,
          start: Math.max(0, Number(((t.start ?? cStart) - cStart).toFixed(3))),
          end: Math.max(0.05, Number(((t.end ?? cStart + 0.12) - cStart).toFixed(3))),
        })),
      };
    }

    const share = (grp.length / totalWords) * segDur;
    cStart = isFirst ? segStart : cursorSec;
    cEnd = isLast ? segEnd : Math.min(segEnd, cStart + Math.max(0.25, share));
    cursorSec = cEnd;
    return {
      text: grp.map((t) => t.word).join(' '),
      start: Number(cStart.toFixed(3)),
      end: Number(Math.max(cStart + 0.2, cEnd).toFixed(3)),
      wordCount: grp.length,
    };
  });
}

/**
 * Splits STT segments using exact word timestamps when a recording is grouped into fewer
 * Whisper segments than desired sentence/phrase cuts, keeping every word timestamp untouched.
 */
export function buildWordTimedTranscriptSegments(
  rawSegments: ReadonlyArray<{
    id?: string;
    start: number;
    end: number;
    text: string;
    words?: readonly VoiceLedDemoTranscriptWord[];
  }>,
  totalAudioDurationSec: number,
  targetMinSegments = 1
): VoiceLedDemoTranscriptSegment[] {
  const safeDur = Math.max(0.5, Number(totalAudioDurationSec) || 1);
  const allWords: VoiceLedDemoTranscriptWord[] = [];
  for (const seg of rawSegments) {
    if (Array.isArray(seg.words) && seg.words.length > 0) {
      for (const w of seg.words) {
        const text = String(w.word || '').trim();
        if (!text) continue;
        allWords.push({
          word: text,
          start: Number(w.start) || 0,
          end: Number(w.end) || (Number(w.start) || 0) + 0.15,
          ...(typeof w.probability === 'number' ? { probability: w.probability } : {}),
        });
      }
    }
  }

  // Preserve explicit ElevenLabs line-aligned sentence cuts (el_sent_*) without re-splitting on internal ? / .
  if (
    rawSegments.length >= 2 &&
    rawSegments.every((s) => String(s.id || '').startsWith('el_sent_'))
  ) {
    return rawSegments.map((s, idx) => ({
      id: s.id || `el_sent_${idx + 1}`,
      text: String(s.text || '').trim(),
      startSec: Number(s.start) || 0,
      endSec: Math.max((Number(s.start) || 0) + 0.2, Number(s.end) || safeDur),
      ...(Array.isArray(s.words) ? { words: s.words.map((w) => ({ ...w })) } : {}),
    }));
  }

  // Whenever real word timestamps are returned by /api/transcript, derive exact sentence cuts from punctuation & pauses
  if (allWords.length >= 3) {
    const sentenceSegs = buildSentenceSegmentsFromWords(allWords, safeDur);
    if (sentenceSegs.length >= Math.min(2, Math.max(1, targetMinSegments))) {
      return sentenceSegs;
    }
  }

  // Fallback: preserve punctuation / natural pause splitting when segments are fewer than targetMinSegments
  if (rawSegments.length < targetMinSegments && allWords.length >= Math.max(4, targetMinSegments * 2)) {
    const groups: VoiceLedDemoTranscriptWord[][] = [];
    let current: VoiceLedDemoTranscriptWord[] = [];
    const targetWordsPerCut = Math.max(2, Math.ceil(allWords.length / Math.max(1, targetMinSegments)));

    for (let i = 0; i < allWords.length; i++) {
      const w = allWords[i];
      current.push(w);
      const next = allWords[i + 1];
      const endsSentence = /[.!?؟؛،]$/.test(w.word);
      const pauseGap = next ? next.start - w.end : 0;
      const hitTargetClause =
        current.length >= targetWordsPerCut &&
        allWords.length - (i + 1) >= 2 &&
        groups.length + 1 < targetMinSegments;

      if (next && ((endsSentence && current.length >= 2) || pauseGap >= 0.22 || hitTargetClause)) {
        groups.push(current);
        current = [];
      }
    }
    if (current.length > 0) groups.push(current);

    if (groups.length >= 2) {
      return groups.map((grp, idx) => {
        const isFirst = idx === 0;
        const isLast = idx === groups.length - 1;
        const prevEnd = idx > 0 ? groups[idx - 1][groups[idx - 1].length - 1].end : 0;
        const startSec = isFirst ? 0 : Number(prevEnd.toFixed(3));
        const endSec = isLast
          ? Number(Math.max(grp[grp.length - 1].end, safeDur).toFixed(3))
          : Number(grp[grp.length - 1].end.toFixed(3));
        return {
          id: `stt_seg_${idx + 1}`,
          text: grp.map((w) => w.word).join(' ').trim(),
          startSec,
          endSec: Math.max(Number((startSec + 0.25).toFixed(3)), endSec),
          words: grp,
        };
      });
    }
  }

  // Otherwise preserve Whisper segments with their word arrays intact
  return rawSegments.map((seg, idx) => ({
    id: seg.id || `stt_seg_${idx + 1}`,
    text: (seg.text || '').trim(),
    startSec: idx === 0 ? 0 : Number(seg.start.toFixed(3)),
    endSec:
      idx === rawSegments.length - 1
        ? Number(Math.max(seg.end, safeDur).toFixed(3))
        : Number(seg.end.toFixed(3)),
    ...(Array.isArray(seg.words) && seg.words.length > 0 ? { words: seg.words } : {}),
  }));
}

/**
 * Splits optional narration script into sentence-level timing boundaries pinned
 * cleanly across the uploaded voiceover audio duration without stretching audio.
 */
export function splitScriptIntoSentenceSegments(
  scriptText: string | undefined,
  totalAudioDurationSec: number,
  fallbackSegmentCount = 1
): VoiceLedDemoTranscriptSegment[] {
  const safeDur = Math.max(0.5, Number(totalAudioDurationSec) || 1);
  const cleaned = (scriptText || '').trim();

  if (!cleaned) {
    const count = Math.max(1, fallbackSegmentCount);
    const slice = safeDur / count;
    return Array.from({ length: count }, (_, idx) => {
      const startSec = Number((idx * slice).toFixed(3));
      const endSec = idx === count - 1 ? Number(safeDur.toFixed(3)) : Number(((idx + 1) * slice).toFixed(3));
      return {
        id: `seg_${idx + 1}`,
        text: '',
        startSec,
        endSec,
      };
    });
  }

  const rawSentences = cleaned
    .split(/(?<=[.!?؟؛\n])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const sentences = rawSentences.length > 0 ? rawSentences : [cleaned];

  const weights = sentences.map((s) => Math.max(1, countWords(s)));
  const totalWeight = weights.reduce((a, b) => a + b, 0);

  let cursor = 0;
  return sentences.map((text, idx) => {
    const startSec = idx === 0 ? 0 : Number(cursor.toFixed(3));
    const share = (weights[idx] / totalWeight) * safeDur;
    const nextEnd =
      idx === sentences.length - 1
        ? Number(safeDur.toFixed(3))
        : Number(Math.min(safeDur, cursor + share).toFixed(3));
    cursor = nextEnd;
    return {
      id: `seg_${idx + 1}`,
      text,
      startSec,
      endSec: Math.max(Number((startSec + 0.25).toFixed(3)), nextEnd),
    };
  });
}

/**
 * Normalizes caller-supplied transcript segments or derives them from script text
 * so the uploaded voiceover audio remains the exact monotonic master clock.
 */
export function resolveVoiceLedMasterSegments(params: {
  readonly audioDurationSec: number;
  readonly scriptText?: string;
  readonly transcriptSegments?: readonly VoiceLedDemoTranscriptSegment[];
  readonly shotCount: number;
}): VoiceLedDemoTranscriptSegment[] {
  const safeDur = Math.max(0.5, Number(params.audioDurationSec) || 1);
  const valid = (params.transcriptSegments || [])
    .filter(
      (s) =>
        typeof s.startSec === 'number' &&
        typeof s.endSec === 'number' &&
        Number.isFinite(s.startSec) &&
        Number.isFinite(s.endSec) &&
        s.endSec > s.startSec
    )
    .sort((a, b) => a.startSec - b.startSec);

  if (valid.length === 0) {
    return splitScriptIntoSentenceSegments(params.scriptText, safeDur, Math.max(1, params.shotCount));
  }

  return valid.map((seg, idx) => {
    const isFirst = idx === 0;
    const isLast = idx === valid.length - 1;
    const prevEnd = idx > 0 ? valid[idx - 1].endSec : 0;
    const startSec = isFirst ? 0 : Number(prevEnd.toFixed(3));
    const endSec = isLast
      ? Number(Math.max(seg.endSec, safeDur).toFixed(3))
      : Number(seg.endSec.toFixed(3));
    return {
      id: seg.id || `seg_${idx + 1}`,
      text: (seg.text || '').trim(),
      startSec,
      endSec: Math.max(Number((startSec + 0.2).toFixed(3)), endSec),
      ...(Array.isArray(seg.words) && seg.words.length > 0 ? { words: seg.words } : {}),
    };
  });
}
