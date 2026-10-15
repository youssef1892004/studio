import { enforceTwoLinesLayout, formatSubtitleLinesWidthAware, TECHNICAL_TERMS } from './subtitleLayout';

export interface TranscriptWord {
  word: string;
  start: number;
  end: number;
  confidence?: number;
}

export interface InputSegment {
  id?: string;
  start: number;
  end: number;
  text: string;
  words?: TranscriptWord[];
}

export interface SubtitleSegment {
  id: string;
  start: number;
  end: number;
  text: string;
  words: TranscriptWord[];
  direction: 'rtl' | 'ltr';
  lines: string[];
}

// Regex to detect Arabic Unicode characters
const ARABIC_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

/**
 * Hanging Arabic prepositions, conjunctions, and particles that should NOT end a caption segment
 */
const HANGING_TOKENS = ['في', 'مع', 'عبر', 'من', 'عن', 'على', 'إلى', 'و', 'أو', 'بـ', 'الـ', 'ما', 'بين'];

/**
 * Detects whether a string contains Arabic characters for RTL alignment.
 */
export function detectTextDirection(text: string): 'rtl' | 'ltr' {
  let arabicCount = 0;

  for (let i = 0; i < text.length; i++) {
    if (ARABIC_REGEX.test(text[i])) {
      arabicCount++;
    }
  }

  return arabicCount > 0 ? 'rtl' : 'ltr';
}

export { formatSubtitleLinesWidthAware as formatSubtitleLines };

/**
 * Aligns canonical words from segment text with raw timestamps from Whisper words.
 * Merges any subword tokens (e.g. ['تع', 'تبر'] -> 'تعتبر') and aligns AI-corrected words.
 */
export function alignWordsToText(
  textWords: string[],
  rawWords: TranscriptWord[] | undefined,
  segStart: number,
  segEnd: number
): TranscriptWord[] {
  if (!textWords.length) return [];

  // Fallback if rawWords is empty: evenly interpolate across segment duration
  if (!rawWords || rawWords.length === 0) {
    const totalDur = Math.max(0.3, segEnd - segStart);
    const timePerWord = totalDur / textWords.length;
    return textWords.map((w, i) => ({
      word: w,
      start: segStart + i * timePerWord,
      end: i === textWords.length - 1 ? segEnd : segStart + (i + 1) * timePerWord,
    }));
  }

  // Normalize helper: strip punctuation and diacritics for matching
  const norm = (s: string) =>
    s
      .replace(/[.,!?:،؛؟]/g, '')
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .trim()
      .toLowerCase();

  // If word counts match exactly: direct 1-to-1 pairing
  if (textWords.length === rawWords.length) {
    return textWords.map((tw, idx) => ({
      word: tw,
      start: rawWords[idx].start,
      end: rawWords[idx].end,
      confidence: rawWords[idx].confidence,
    }));
  }

  const result: TranscriptWord[] = [];
  let rawIdx = 0;

  for (let tIdx = 0; tIdx < textWords.length; tIdx++) {
    const targetWord = textWords[tIdx];
    const targetNorm = norm(targetWord);
    const remainingTextWords = textWords.length - tIdx;

    if (rawIdx >= rawWords.length) {
      // Remaining words without raw entries: distribute smoothly to segEnd
      const prevEnd = result.length > 0 ? result[result.length - 1].end : segStart;
      const remDur = Math.max(0.2, segEnd - prevEnd);
      const step = remDur / remainingTextWords;
      for (let j = tIdx; j < textWords.length; j++) {
        result.push({
          word: textWords[j],
          start: prevEnd + (j - tIdx) * step,
          end: prevEnd + (j - tIdx + 1) * step,
        });
      }
      break;
    }

    const startRaw = rawWords[rawIdx];
    let collectedNorm = norm(startRaw.word);
    let endRaw = startRaw;
    rawIdx++;

    // Merge subword tokens (e.g. Whisper splitting 'تعتبر' into 'تع' and 'تبر')
    while (
      rawIdx < rawWords.length &&
      rawWords.length - rawIdx >= textWords.length - (tIdx + 1) &&
      collectedNorm.length < targetNorm.length &&
      targetNorm.startsWith(collectedNorm)
    ) {
      collectedNorm += norm(rawWords[rawIdx].word);
      endRaw = rawWords[rawIdx];
      rawIdx++;
    }

    const wStart = startRaw.start;
    const wEnd = Math.max(wStart + 0.05, endRaw.end);

    result.push({
      word: targetWord,
      start: wStart,
      end: wEnd,
      confidence: startRaw.confidence,
    });
  }

  return result;
}

/**
 * Groups raw transcript segments/words into human-readable short-form captions.
 * Prioritizes semantic phrase quality > visual balance > word count target.
 * Target: 4 to 8 words per segment (flexible 3-10 words allowed for semantic integrity).
 */
export function buildSubtitleSegments(
  rawSegments: InputSegment[],
  options: {
    minWordsPerSegment?: number;
    maxWordsPerSegment?: number;
    maxPauseSec?: number;
    maxCharsPerLine?: number;
  } = {}
): SubtitleSegment[] {
  const minWords = options.minWordsPerSegment ?? 4;
  const maxWords = options.maxWordsPerSegment ?? 8;
  const maxPause = options.maxPauseSec ?? 0.55;
  const maxCharsPerLine = options.maxCharsPerLine ?? 32;
  const maxCharsPerSegment = maxCharsPerLine * 2; // Hard cap for 2 lines capacity

  // Flatten all words with valid timing
  const allWords: TranscriptWord[] = [];

  for (const seg of rawSegments) {
    if (seg.text && seg.text.trim()) {
      const textWords = seg.text.trim().split(/\s+/).filter(Boolean);
      const aligned = alignWordsToText(textWords, seg.words, seg.start, seg.end);
      allWords.push(...aligned);
    } else if (seg.words && seg.words.length > 0) {
      for (const w of seg.words) {
        if (w.word && w.word.trim()) {
          allWords.push({
            word: w.word.trim(),
            start: w.start,
            end: w.end,
            confidence: w.confidence,
          });
        }
      }
    }
  }

  if (allWords.length === 0) return [];

  const subtitleSegments: SubtitleSegment[] = [];
  let currentGroup: TranscriptWord[] = [];
  let groupStartIndex = 0;

  for (let i = 0; i < allWords.length; i++) {
    const currentWord = allWords[i];
    const prevWord = currentGroup.length > 0 ? currentGroup[currentGroup.length - 1] : null;

    // Look ahead to remaining words to prevent orphan words
    const remainingWordsCount = allWords.length - i;
    
    // Dynamic target chunk size (flexible word count)
    let dynamicMaxWords = maxWords;
    if (remainingWordsCount > 0 && remainingWordsCount <= 12) {
      dynamicMaxWords = Math.min(maxWords + 1, Math.ceil(remainingWordsCount / 2));
      if (dynamicMaxWords < 3) dynamicMaxWords = 3;
    }

    let shouldFlush = false;

    if (prevWord) {
      const pauseSec = currentWord.start - prevWord.end;
      const wordCount = currentGroup.length;
      const currentCharLen = currentGroup.reduce((acc, w) => acc + w.word.length + 1, 0) + currentWord.word.length;
      const endsWithSentencePunctuation = /[.!?؛]$/.test(prevWord.word);
      const endsWithClausePunctuation = /[,:،]$/.test(prevWord.word);

      // Check if prevWord and currentWord form a protected multi-word technical term
      const cleanPrev = prevWord.word.replace(/[.,!?:،؛]/g, '').toLowerCase();
      const cleanCurr = currentWord.word.replace(/[.,!?:،؛]/g, '').toLowerCase();
      const pairText = `${cleanPrev} ${cleanCurr}`;
      
      const isTechTerm = TECHNICAL_TERMS.some(term => {
        const t = term.toLowerCase();
        return t.includes(cleanCurr) || t.includes(pairText) || pairText.includes(t);
      });

      const isConjunctionPrefix = HANGING_TOKENS.includes(cleanPrev) && isTechTerm;
      const isProtectedPair = isTechTerm && (TECHNICAL_TERMS.some(term => term.toLowerCase().includes(pairText) || pairText.includes(term.toLowerCase())) || isConjunctionPrefix);

      if (isProtectedPair && wordCount < maxWords + 2) {
        shouldFlush = false;
      } else {
        // Force flush if pause exceeds threshold (0.55s)
        if (pauseSec >= maxPause) {
          shouldFlush = true;
        }
        // Force flush if max words reached
        else if (wordCount >= dynamicMaxWords) {
          shouldFlush = true;
        }
        // Force flush if adding this word exceeds max 2-line capacity (~64 chars)
        else if (currentCharLen > maxCharsPerSegment) {
          shouldFlush = true;
        }
        // Flush at sentence boundary if 3+ words reached
        else if (wordCount >= 3 && endsWithSentencePunctuation) {
          shouldFlush = true;
        }
        // Flush at clause boundary if 4+ words reached
        else if (wordCount >= 4 && endsWithClausePunctuation) {
          shouldFlush = true;
        }
      }
    }

    if (shouldFlush && currentGroup.length > 0) {
      // SEMANTIC QUALITY IMPROVEMENT:
      // If trailing word in currentGroup is a hanging preposition/conjunction, pop it to start the next group
      const lastWord = currentGroup[currentGroup.length - 1];
      const cleanLastWord = lastWord.word.replace(/[.,!?:،؛]/g, '').toLowerCase();

      if (currentGroup.length > 2 && HANGING_TOKENS.includes(cleanLastWord)) {
        // Pop hanging token out of currentGroup so it starts the next group cleanly
        const poppedWord = currentGroup.pop()!;

        const segStart = currentGroup[0].start;
        const segEnd = currentGroup[currentGroup.length - 1].end;
        const rawText = currentGroup.map(w => w.word).join(' ');
        const direction = detectTextDirection(rawText);
        const lines = formatSubtitleLinesWidthAware(rawText, maxCharsPerLine);

        subtitleSegments.push({
          id: `sub_${groupStartIndex}_${segStart.toFixed(2)}`,
          start: segStart,
          end: segEnd,
          text: rawText,
          words: [...currentGroup],
          direction,
          lines,
        });

        // Start new group with popped hanging token and currentWord
        currentGroup = [poppedWord];
        groupStartIndex = i - 1;
      } else {
        const segStart = currentGroup[0].start;
        const segEnd = currentGroup[currentGroup.length - 1].end;
        const rawText = currentGroup.map(w => w.word).join(' ');
        const direction = detectTextDirection(rawText);
        const lines = formatSubtitleLinesWidthAware(rawText, maxCharsPerLine);

        subtitleSegments.push({
          id: `sub_${groupStartIndex}_${segStart.toFixed(2)}`,
          start: segStart,
          end: segEnd,
          text: rawText,
          words: [...currentGroup],
          direction,
          lines,
        });

        currentGroup = [];
        groupStartIndex = i;
      }
    }

    currentGroup.push(currentWord);
  }

  // Flush remaining group
  if (currentGroup.length > 0) {
    const segStart = currentGroup[0].start;
    const segEnd = currentGroup[currentGroup.length - 1].end;
    const rawText = currentGroup.map(w => w.word).join(' ');
    const direction = detectTextDirection(rawText);
    const lines = formatSubtitleLinesWidthAware(rawText, maxCharsPerLine);

    subtitleSegments.push({
      id: `sub_${groupStartIndex}_${segStart.toFixed(2)}`,
      start: segStart,
      end: segEnd,
      text: rawText,
      words: [...currentGroup],
      direction,
      lines,
    });
  }

  return enforceTwoLinesLayout(subtitleSegments, maxCharsPerLine);
}
