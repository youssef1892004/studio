import { TranscriptWord } from '../../../transcription/ITranscriptProvider';
import { SilenceInterval, SilenceCategory } from '../editing-intelligence.types';

/**
 * Deterministic Silence & Pause Detection
 * Calculates speech intervals mathematically without LLM hallucination.
 */
export class SilenceClassifier {
  private static readonly DRAMATIC_TRIGGERS_AR = [
    'لكن', 'فجأة', 'السر', 'اكتشف', 'الحقيقة', 'أبدا', 'صدمة', 'كارثة', 
    'مليون', 'مليار', 'أخطر', 'مستحيل', 'انتبه', 'تخيل'
  ];

  private static readonly DRAMATIC_TRIGGERS_EN = [
    'suddenly', 'secret', 'discovered', 'truth', 'shocking',
    'disaster', 'million', 'billion', 'dangerous', 'impossible', 'imagine'
  ];

  /**
   * Classifies all speech gaps from an ordered list of timestamped words.
   * Gaps < 0.20s are deemed natural fluid phoneme transitions and ignored.
   */
  public static classifyFromWords(words: TranscriptWord[]): SilenceInterval[] {
    if (!words || words.length < 2) {
      return [];
    }

    const silences: SilenceInterval[] = [];

    for (let i = 0; i < words.length - 1; i++) {
      const prevWord = words[i];
      const nextWord = words[i + 1];

      // Guard against bad or zero timestamps
      if (prevWord.end === undefined || nextWord.start === undefined) continue;

      const gap = Number((nextWord.start - prevWord.end).toFixed(3));
      if (gap < 0.20) continue; // Natural phoneme transition

      // Gather contextual tokens for explainability
      const precedingSlice = words.slice(Math.max(0, i - 4), i + 1).map(w => w.word).join(' ');
      const followingSlice = words.slice(i + 1, Math.min(words.length, i + 6)).map(w => w.word).join(' ');

      const classified = this.classifySingleGap(gap, precedingSlice, followingSlice);
      silences.push(classified);
    }

    return silences;
  }

  /**
   * Evaluates a single silence gap deterministically with context and timeline media awareness.
   */
  public static classifySingleGap(
    gap: number,
    precedingText: string = '',
    followingText: string = '',
    hasActiveTimelineMedia: boolean = false
  ): SilenceInterval {
    let category: SilenceCategory = 'micro_pause';
    let reason = 'Normal speech cadence pause.';

    const prevLower = precedingText.toLowerCase().trim();
    const hasTerminalPeriod = prevLower.endsWith('.') || prevLower.endsWith('...');
    const hasExclamationOrQuestion = prevLower.endsWith('!') || prevLower.endsWith('؟') || prevLower.endsWith('?');
    const hasDramaticTrigger = this.containsDramaticTrigger(prevLower);

    // Rule: If active visual or audio media exists on the timeline during speech pause,
    // it is an intended visual demonstration, B-roll showcase, or musical sequence — NOT dead air!
    if (hasActiveTimelineMedia && gap >= 1.0) {
      category = 'topic_transition';
      reason = `Visual demonstration / media sequence on timeline (${gap.toFixed(2)}s). Active video/music present; preserved as intentional pacing hold.`;
    } else if (gap > 8.0) {
      // Very long pauses (> 8.0s) without continuous speech represent chapter transitions or section breaks
      category = 'topic_transition';
      reason = `Major chapter / section intermission (${gap.toFixed(2)}s). Preserved as structural transition.`;
    } else if (gap > 2.5) {
      // True awkward dead air without active media or continuous speech
      category = 'dead_air';
      reason = `Excessive speech silence (${gap.toFixed(2)}s) with no active visual media. Recommended for trimming or pacing cut.`;
    } else if (gap >= 0.8 && gap <= 2.5 && (hasTerminalPeriod || gap >= 1.3) && !hasExclamationOrQuestion) {
      category = 'topic_transition';
      reason = `Topic/clause transition pause (${gap.toFixed(2)}s) at thought boundary. Ideal for scene transition.`;
    } else if (gap >= 0.6 && gap <= 1.2 && (hasDramaticTrigger || hasExclamationOrQuestion)) {
      category = 'dramatic_pause';
      reason = `Dramatic pause (${gap.toFixed(2)}s) following high-impact statement/statistic. Ideal for visual hold or subtle SFX.`;
    } else if (gap < 0.5) {
      category = 'micro_pause';
      reason = `Natural intra-sentence breath/micro-pause (${gap.toFixed(2)}s).`;
    } else {
      // 0.5 to 0.8s without explicit trigger
      category = 'micro_pause';
      reason = `Standard cadence pause (${gap.toFixed(2)}s).`;
    }

    return {
      start: 0, // Assigned by caller if relative, or caller sets absolute
      end: gap,
      duration: gap,
      category,
      precedingText,
      followingText,
      reason,
    };
  }

  private static containsDramaticTrigger(text: string): boolean {
    const hasAr = this.DRAMATIC_TRIGGERS_AR.some(t => text.includes(t));
    if (hasAr) return true;
    const words = text.split(/\s+/);
    return words.some(w => this.DRAMATIC_TRIGGERS_EN.includes(w.toLowerCase()));
  }
}
