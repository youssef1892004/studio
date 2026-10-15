import { TranscriptWord } from '../../../transcription/ITranscriptProvider';
import { SilenceInterval, SilenceCategory } from '../editing-intelligence.types';

export interface GapClassificationOptions {
  hasActiveTimelineMedia?: boolean; // Base video or any clip on timeline
  hasActiveOverlayMedia?: boolean;  // Overlay clips (Layer > 0, B-roll, screen recording)
  hasAudioTrackMedia?: boolean;    // Music, sound effect, or ambience tracks
  isVisualDemoContext?: boolean;   // Text indicates screen demo / visual explanation
  isEndOfTranscript?: boolean;     // Trailing gap after last word to video end
  isStartOfVideo?: boolean;        // Leading gap before first word
  hasConfirmedSilence?: boolean;   // Audio waveform / metering confirms actual silence
  uncertainTranscript?: boolean;   // Transcript missing, unverified or uncertain
}

/**
 * Deterministic Silence & Gap Classifier
 * 
 * Critical Principle: Long gaps between transcript words are NOT automatically dead air.
 * A transcript gap is proof only of absence of transcribed words, not proof of audio silence
 * or absence of visual intent (e.g. screen recording, terminal demonstration, UI walk-through).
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

  private static readonly DEMO_TRIGGERS_AR = [
    'شاهد', 'انظر', 'شايف', 'الكود', 'الشاشة', 'الترمينال', 'الأمر', 'البرنامج',
    'الموقع', 'الخطوات', 'الرابط', 'الداشبورد', 'السيرفر', 'النتيجة'
  ];

  private static readonly DEMO_TRIGGERS_EN = [
    'look', 'see', 'screen', 'code', 'terminal', 'command', 'app', 'dashboard',
    'demo', 'watch', 'result', 'steps'
  ];

  /**
   * Classifies all speech gaps from an ordered list of timestamped words.
   * Gaps < 0.20s are deemed natural fluid phoneme transitions and ignored.
   */
  public static classifyFromWords(
    words: TranscriptWord[],
    optionsProvider?: (gapStart: number, gapEnd: number) => GapClassificationOptions
  ): SilenceInterval[] {
    if (!words || words.length < 2) {
      return [];
    }

    const silences: SilenceInterval[] = [];

    for (let i = 0; i < words.length - 1; i++) {
      const prevWord = words[i];
      const nextWord = words[i + 1];

      if (prevWord.end === undefined || nextWord.start === undefined) continue;

      const gap = Number((nextWord.start - prevWord.end).toFixed(3));
      if (gap < 0.20) continue; // Natural phoneme transition

      const silenceStart = prevWord.end;
      const silenceEnd = nextWord.start;

      const precedingSlice = words.slice(Math.max(0, i - 4), i + 1).map(w => w.word).join(' ');
      const followingSlice = words.slice(i + 1, Math.min(words.length, i + 6)).map(w => w.word).join(' ');

      const options = optionsProvider ? optionsProvider(silenceStart, silenceEnd) : {};
      const classified = this.classifySingleGap(gap, precedingSlice, followingSlice, options);
      classified.start = silenceStart;
      classified.end = silenceEnd;
      silences.push(classified);
    }

    return silences;
  }

  /**
   * Evaluates a single silence/gap interval deterministically with context, audio, and visual awareness.
   */
  public static classifySingleGap(
    gap: number,
    precedingText: string = '',
    followingText: string = '',
    options: GapClassificationOptions | boolean = false
  ): SilenceInterval {
    const isLegacyBoolean = typeof options === 'boolean';
    const opts: GapClassificationOptions = isLegacyBoolean
      ? { hasActiveTimelineMedia: options }
      : options;

    let category: SilenceCategory = 'micro_pause';
    let reason = 'Natural cadence speech pause.';
    let requiresReview = false;
    let assessment: string | undefined = undefined;

    const prevLower = precedingText.toLowerCase().trim();
    const hasTerminalPeriod = prevLower.endsWith('.') || prevLower.endsWith('...');
    const hasExclamationOrQuestion = prevLower.endsWith('!') || prevLower.endsWith('؟') || prevLower.endsWith('?');
    const hasDramaticTrigger = this.containsDramaticTrigger(prevLower);
    const hasDemoTrigger = this.containsDemoTrigger(prevLower);

    const hasTimelineMedia = Boolean(opts.hasActiveTimelineMedia);
    const hasAudioTrack = Boolean(opts.hasAudioTrackMedia);
    const hasOverlay = Boolean(opts.hasActiveOverlayMedia);
    const isDemoContext = Boolean(opts.isVisualDemoContext || hasDemoTrigger);

    // 1. Natural micro-pauses (< 0.5s)
    if (gap < 0.5) {
      category = 'micro_pause';
      reason = `Natural intra-sentence breath/micro-pause (${gap.toFixed(2)}s).`;
    }
    // 2. Dramatic pauses (0.5s - 1.5s following high-impact statement/question)
    else if (gap <= 1.5 && (hasDramaticTrigger || hasExclamationOrQuestion)) {
      category = 'dramatic_pause';
      reason = `Dramatic pause (${gap.toFixed(2)}s) following high-impact statement or question. Ideal for visual hold or subtle SFX.`;
    }
    // 3. Clause/Topic transitions (0.5s - 2.5s at thought or sentence boundaries)
    else if (gap <= 2.5 && (hasTerminalPeriod || gap >= 0.8) && !hasExclamationOrQuestion) {
      category = 'topic_transition';
      reason = `Topic/clause transition pause (${gap.toFixed(2)}s) at thought boundary. Ideal for scene transition.`;
    }
    // 4. Music or Ambient Audio Track present without speech
    else if (hasAudioTrack && gap > 1.5) {
      category = 'audio_present_no_speech';
      reason = `Audio soundtrack/ambience sequence (${gap.toFixed(2)}s). Music or sound design active; preserved.`;
      assessment = 'Background audio or music track active. No cutting warranted.';
    }
    // 5. Confirmed Audio Silence (Waveform or audio metering confirms true dead air)
    else if (opts.hasConfirmedSilence && gap > 2.0) {
      category = 'probable_dead_air';
      reason = `Confirmed audio silence (${gap.toFixed(2)}s). Audio waveform and metering confirm absence of speech and ambience.`;
      assessment = 'Confirmed audio silence. Review before trimming.';
      requiresReview = true;
    }
    // 6. Visual Demo / Screen Recording / Active Overlay Media (Rich options mode)
    else if (!isLegacyBoolean && (hasOverlay || isDemoContext) && gap > 1.5) {
      category = 'intentional_visual_demo_candidate';
      reason = `Intentional visual demonstration candidate (${gap.toFixed(2)}s). Preceding speech indicates screen walk-through or overlay media active.`;
      assessment = 'Potential intentional visual/screen demo interval. Do not cut without review.';
      requiresReview = true;
    }
    // 7. Active Timeline Media (Legacy boolean true or timeline media hold)
    else if (isLegacyBoolean && hasTimelineMedia && gap >= 1.0) {
      category = 'topic_transition';
      reason = `Visual demonstration / media sequence on timeline (${gap.toFixed(2)}s). Active video/music present; preserved as intentional pacing hold.`;
    }
    // 8. Missing or Incomplete Transcription at boundary or explicit flag
    else if (opts.isEndOfTranscript || opts.isStartOfVideo || opts.uncertainTranscript) {
      category = 'transcript_missing_or_uncertain';
      reason = `Transcript gap (${gap.toFixed(2)}s) at video boundary or uncertain transcription. Speech transcription may be missing or video contains silent footage.`;
      assessment = 'Transcript data incomplete or unverified in this interval. Review required.';
      requiresReview = true;
    }
    // 9. Legacy boolean false: direct dead_air for unit tests
    else if (isLegacyBoolean && gap > 2.5) {
      category = 'dead_air';
      reason = `Excessive speech silence (${gap.toFixed(2)}s) with no active visual media. Recommended for trimming or pacing cut.`;
    }
    // 10. Unverified Long Gap (> 2.5s in full-video intelligence mode)
    else if (!isLegacyBoolean && gap >= 2.5) {
      category = 'unverified_long_gap';
      reason = `Potential speech gap detected (${gap.toFixed(2)}s). No transcript words found in this interval; audio and visual intent unconfirmed.`;
      assessment = 'Unverified long gap: No transcript words found in this interval. Audio and visual intent are not yet confirmed. Review before deciding whether to trim.';
      requiresReview = true;
    }
    // 9. Standard fallback pause
    else {
      category = 'micro_pause';
      reason = `Standard cadence pause (${gap.toFixed(2)}s).`;
    }

    return {
      start: 0,
      end: gap,
      duration: gap,
      category,
      precedingText,
      followingText,
      reason,
      hasActiveTimelineMedia: opts.hasActiveTimelineMedia,
      hasAudioTrackMedia: opts.hasAudioTrackMedia,
      requiresReview,
      assessment,
    };
  }

  private static containsDramaticTrigger(text: string): boolean {
    const hasAr = this.DRAMATIC_TRIGGERS_AR.some(t => text.includes(t));
    if (hasAr) return true;
    const words = text.split(/\s+/);
    return words.some(w => this.DRAMATIC_TRIGGERS_EN.includes(w.toLowerCase()));
  }

  private static containsDemoTrigger(text: string): boolean {
    const hasAr = this.DEMO_TRIGGERS_AR.some(t => text.includes(t));
    if (hasAr) return true;
    const words = text.split(/\s+/);
    return words.some(w => this.DEMO_TRIGGERS_EN.includes(w.toLowerCase()));
  }
}
