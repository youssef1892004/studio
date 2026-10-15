import { 
  SuggestionEvidence, 
  VisualPlacement, 
  VisualPlacementMode, 
  VisualTreatmentType,
  ProjectSignals,
  SemanticScene,
  ExistingClipSignal
} from '../editing-intelligence.types';

export interface PlacementCalculationOptions {
  treatmentType?: VisualTreatmentType;
  conceptId?: string;
  projectDuration?: number;
  lastEditTime?: number;
  existingClips?: ExistingClipSignal[];
  minSpacing?: number;
  maxPreRoll?: number; // Default 0.3s, max 0.5s
  maxPostRoll?: number; // Default 0.4s
}

export interface TimingValidationResult {
  valid: boolean;
  correctedPlacement?: VisualPlacement;
  reason?: string;
}

/**
 * Placement Calculator (Phase 3)
 * Deterministic placement calculation layer and timing validation gate.
 * 
 * Rules:
 * - Every placement must be anchored to an exact transcript evidence span.
 * - Does NOT simply set placement.start = evidence.start.
 * - Calculates a safe visual window around the evidence.
 * - Maximum pre-roll is small and strictly bounded (<= 0.5s).
 * - Prevents timing drift: rejects or corrects suggestions placed significantly earlier than evidence.
 * - Provides layout heuristics based on visual treatment and editorial intent.
 */
export class PlacementCalculator {
  public static readonly DEFAULT_PRE_ROLL = 0.3; // seconds
  public static readonly MAX_PRE_ROLL = 0.5; // seconds
  public static readonly DEFAULT_POST_ROLL = 0.4; // seconds
  public static readonly MIN_BROLL_DURATION = 2.5; // seconds
  public static readonly MAX_BROLL_DURATION = 5.5; // seconds

  /**
   * Deterministically calculates a safe visual window around an evidence span.
   */
  public static calculatePlacement(
    evidence: SuggestionEvidence,
    options: PlacementCalculationOptions = {}
  ): VisualPlacement {
    const maxPreRoll = Math.min(options.maxPreRoll ?? this.DEFAULT_PRE_ROLL, this.MAX_PRE_ROLL);
    const postRoll = options.maxPostRoll ?? this.DEFAULT_POST_ROLL;

    // 1. Safe Pre-roll bounded so placement never starts significantly before evidence
    let start = Number(Math.max(0, evidence.start - maxPreRoll).toFixed(2));

    // 2. Safe spacing from previous edits if applicable
    if (options.lastEditTime !== undefined && options.lastEditTime > 0) {
      const minSpacing = options.minSpacing ?? 0.5;
      if (start < options.lastEditTime + minSpacing) {
        start = Number(Math.max(start, options.lastEditTime + minSpacing).toFixed(2));
      }
    }

    // 3. Calculate safe duration covering the evidence phrase
    const rawSpan = Math.max(1.0, evidence.end - evidence.start);
    let duration = Number(Math.min(
      this.MAX_BROLL_DURATION,
      Math.max(this.MIN_BROLL_DURATION, rawSpan + maxPreRoll + postRoll)
    ).toFixed(2));

    // 4. Project duration bounds
    if (options.projectDuration && options.projectDuration > 0) {
      if (start >= options.projectDuration) {
        start = Math.max(0, options.projectDuration - 2.5);
      }
      if (start + duration > options.projectDuration) {
        duration = Number(Math.max(1.5, options.projectDuration - start).toFixed(2));
      }
    }

    // 5. Layout Heuristics based on Treatment Type and Semantic Intent
    const layout = this.resolveLayoutHeuristic(options.treatmentType, options.conceptId);

    return {
      start,
      duration,
      mode: layout.mode,
      position: layout.position,
      size: layout.size,
      fit: layout.fit,
    };
  }

  /**
   * Layout Heuristics:
   * - Infrastructure / server → full_screen
   * - Cinematic contextual B-roll / abstract → full_screen
   * - Dashboard / Sentry → picture_in_picture or split_screen
   * - Code / developer → picture_in_picture or full_screen
   * - Supporting image → picture_in_picture
   * - Diagram → split_screen or full_screen
   */
  public static resolveLayoutHeuristic(
    treatment?: VisualTreatmentType,
    conceptId?: string
  ): {
    mode: VisualPlacementMode;
    position?: { x: number; y: number };
    size?: { width: number; height: number };
    fit?: 'cover' | 'contain';
  } {
    if (conceptId === 'monitoring' || treatment === 'dashboard') {
      return {
        mode: 'picture_in_picture',
        position: { x: 0.65, y: 0.60 },
        size: { width: 0.32, height: 0.32 },
        fit: 'contain',
      };
    }

    if (treatment === 'code') {
      return {
        mode: 'picture_in_picture',
        position: { x: 0.64, y: 0.58 },
        size: { width: 0.33, height: 0.35 },
        fit: 'contain',
      };
    }

    if (treatment === 'diagram') {
      return {
        mode: 'split_screen',
        position: { x: 0.5, y: 0 },
        size: { width: 0.5, height: 1 },
        fit: 'cover',
      };
    }

    if (treatment === 'ui') {
      return {
        mode: 'picture_in_picture',
        position: { x: 0.65, y: 0.60 },
        size: { width: 0.32, height: 0.32 },
        fit: 'contain',
      };
    }

    // Default for server, infrastructure, person, abstract_visual, and cinematic B-roll
    return {
      mode: 'full_screen',
      position: { x: 0, y: 0 },
      size: { width: 1, height: 1 },
      fit: 'cover',
    };
  }

  /**
   * Timing Drift Validation Gate:
   * Rejects or corrects suggestions if placement.start is significantly earlier than evidence.start.
   * E.g. Evidence starts at 45s, suggestion start = 23s -> MUST FAIL validation and be corrected/rejected.
   */
  public static validateTiming(
    placement: VisualPlacement,
    evidence: SuggestionEvidence,
    maxAllowedPreRoll: number = 0.8
  ): TimingValidationResult {
    // Check if placement starts significantly earlier than evidence
    const preRoll = evidence.start - placement.start;
    if (preRoll > maxAllowedPreRoll) {
      const correctedStart = Number(Math.max(0, evidence.start - this.DEFAULT_PRE_ROLL).toFixed(2));
      const correctedPlacement: VisualPlacement = {
        ...placement,
        start: correctedStart,
      };

      return {
        valid: false,
        correctedPlacement,
        reason: `Timing drift detected: Placement starts at ${placement.start.toFixed(1)}s which is ${(preRoll).toFixed(1)}s before evidence start (${evidence.start.toFixed(1)}s). Maximum allowed pre-roll is ${maxAllowedPreRoll}s.`,
      };
    }

    // Check if placement starts after evidence has already concluded
    if (placement.start > evidence.end) {
      const correctedStart = Number(Math.max(0, evidence.start - this.DEFAULT_PRE_ROLL).toFixed(2));
      return {
        valid: false,
        correctedPlacement: {
          ...placement,
          start: correctedStart,
        },
        reason: `Timing drift detected: Placement starts at ${placement.start.toFixed(1)}s after evidence ended (${evidence.end.toFixed(1)}s).`,
      };
    }

    return { valid: true };
  }

  /**
   * Helper that checks evidence alignment given numeric start and duration.
   */
  public static validateEvidenceAlignment(
    start: number,
    duration: number,
    evidence: SuggestionEvidence,
    maxAllowedPreRoll: number = 0.8
  ): TimingValidationResult {
    const placement: VisualPlacement = { start, duration, mode: 'full_screen' };
    return this.validateTiming(placement, evidence, maxAllowedPreRoll);
  }

  /**
   * Extracts exact transcript evidence span for a concept within spoken words or transcript segments.
   * Strictly prioritizes words and segments within the target scene window to prevent temporal drift.
   */
  public static extractEvidenceSpan(
    signals: ProjectSignals,
    triggerPhrases: string[],
    conceptName: string,
    fallbackWindow: { start: number; end: number; text?: string },
    options: { strictWindow?: boolean } = {}
  ): SuggestionEvidence {
    const cleanTriggers = triggerPhrases
      .map(t => t.toLowerCase().trim())
      .filter(t => t.length > 1);

    // 1. Try matching spoken words specifically within or adjacent to fallbackWindow first!
    if (signals.words && signals.words.length > 0) {
      const windowMin = Math.max(0, fallbackWindow.start - 1.2);
      const windowMax = fallbackWindow.end + 1.2;

      const localWords = signals.words.filter(w => w.start >= windowMin && w.end <= windowMax);
      if (localWords.length > 0) {
        for (const trigger of cleanTriggers) {
          const match = this.matchWordsSequence(localWords, trigger);
          if (match) {
            return {
              start: match.start,
              end: match.end,
              text: match.text,
              matchedConcept: conceptName,
            };
          }
        }
      }
    }

    // 2. Try matching transcript segments that intersect fallbackWindow
    if (signals.transcriptSegments && signals.transcriptSegments.length > 0) {
      const localSegments = signals.transcriptSegments.filter(s => 
        (s.start <= fallbackWindow.end + 1.0) && (s.end >= fallbackWindow.start - 1.0)
      );

      for (const seg of localSegments) {
        const segText = (seg.text || '').toLowerCase();
        for (const trigger of cleanTriggers) {
          if (segText.includes(trigger)) {
            return {
              start: Number(seg.start.toFixed(2)),
              end: Number(seg.end.toFixed(2)),
              text: seg.text.trim(),
              matchedConcept: conceptName,
            };
          }
        }
      }
    }

    // 3. If strictWindow is false and not found locally, allow searching global words
    if (!options.strictWindow && signals.words && signals.words.length > 0) {
      for (const trigger of cleanTriggers) {
        const match = this.matchWordsSequence(signals.words, trigger);
        if (match) {
          return {
            start: match.start,
            end: match.end,
            text: match.text,
            matchedConcept: conceptName,
          };
        }
      }
    }

    // 4. Fallback to provided window
    return {
      start: Number(fallbackWindow.start.toFixed(2)),
      end: Number(fallbackWindow.end.toFixed(2)),
      text: fallbackWindow.text || conceptName,
      matchedConcept: conceptName,
    };
  }

  /**
   * Discovers all timestamped mention spans for a concept across the entire transcript.
   * Used to construct the authoritative Temporal Concept Map.
   */
  public static findMentionSpans(
    signals: ProjectSignals,
    triggerPhrases: string[],
    conceptName: string
  ): SuggestionEvidence[] {
    const cleanTriggers = triggerPhrases
      .map(t => t.toLowerCase().trim())
      .filter(t => t.length > 1);

    const mentions: SuggestionEvidence[] = [];

    // Scan words for exact token sequence matches
    if (signals.words && signals.words.length > 0) {
      const words = signals.words;
      for (const trigger of cleanTriggers) {
        const triggerTokens = trigger.split(/\s+/).filter(Boolean);
        if (triggerTokens.length === 0) continue;

        for (let i = 0; i <= words.length - triggerTokens.length; i++) {
          let matches = true;
          for (let j = 0; j < triggerTokens.length; j++) {
            const wordText = words[i + j].word.toLowerCase().replace(/[^\w\u0600-\u06FF]/g, '');
            const triggerToken = triggerTokens[j].replace(/[^\w\u0600-\u06FF]/g, '');
            if (!wordText.includes(triggerToken) && !triggerToken.includes(wordText)) {
              matches = false;
              break;
            }
          }

          if (matches) {
            const matchedWords = words.slice(i, i + triggerTokens.length);
            const start = Number(matchedWords[0].start.toFixed(2));
            const end = Number(matchedWords[matchedWords.length - 1].end.toFixed(2));
            const text = matchedWords.map(w => w.word).join(' ');

            // Avoid duplicate overlapping mentions
            if (!mentions.some(m => Math.abs(m.start - start) < 1.0)) {
              mentions.push({
                start,
                end,
                text,
                matchedConcept: conceptName,
              });
            }
          }
        }
      }
    }

    // Also scan segments if words were sparse
    if (mentions.length === 0 && signals.transcriptSegments) {
      for (const seg of signals.transcriptSegments) {
        const segText = (seg.text || '').toLowerCase();
        for (const trigger of cleanTriggers) {
          if (segText.includes(trigger)) {
            if (!mentions.some(m => Math.abs(m.start - seg.start) < 1.0)) {
              mentions.push({
                start: Number(seg.start.toFixed(2)),
                end: Number(seg.end.toFixed(2)),
                text: seg.text.trim(),
                matchedConcept: conceptName,
              });
            }
          }
        }
      }
    }

    return mentions.sort((a, b) => a.start - b.start);
  }

  private static matchWordsSequence(
    words: ProjectSignals['words'],
    trigger: string
  ): { start: number; end: number; text: string } | null {
    const triggerTokens = trigger.split(/\s+/).filter(Boolean);
    if (triggerTokens.length === 0 || words.length < triggerTokens.length) return null;

    for (let i = 0; i <= words.length - triggerTokens.length; i++) {
      let matches = true;
      for (let j = 0; j < triggerTokens.length; j++) {
        const wordText = words[i + j].word.toLowerCase().replace(/[^\w\u0600-\u06FF]/g, '');
        const triggerToken = triggerTokens[j].replace(/[^\w\u0600-\u06FF]/g, '');
        if (!wordText.includes(triggerToken) && !triggerToken.includes(wordText)) {
          matches = false;
          break;
        }
      }

      if (matches) {
        const matched = words.slice(i, i + triggerTokens.length);
        return {
          start: Number(matched[0].start.toFixed(2)),
          end: Number(matched[matched.length - 1].end.toFixed(2)),
          text: matched.map(w => w.word).join(' '),
        };
      }
    }

    return null;
  }
}
