import { TimelineItem } from '../../../lib/types';
import { VideoSceneDefinition } from '../../../lib/types';
import { redistributeDurationSlack } from '../../../lib/creative-brain/pacing-engine';

export interface AudioGapDiagnostic {
  readonly sceneIndex: number;
  readonly sceneId?: string;
  readonly previousClipEnd: number;
  readonly nextClipStart: number;
  readonly gapDurationSec: number;
  readonly isUnacceptableSilence: boolean;
  readonly correctedNextClipStart?: number;
}

export interface AudioContinuityReport {
  readonly totalNarrationClips: number;
  readonly totalNarrationDurationSec: number;
  readonly totalSilenceDurationSec: number;
  readonly maxSilenceIntervalSec: number;
  readonly silentGaps: AudioGapDiagnostic[];
  readonly hasMusicBed: boolean;
  readonly musicBedDurationSec?: number;
  readonly isContinuous: boolean;
  readonly issues: string[];
}

export class AudioContinuityValidator {
  /**
   * Maximum acceptable pause between consecutive voiceover sentences
   * in professional commercial narration (250–350ms).
   */
  public static readonly MAX_NATURAL_PAUSE_SEC = 0.35;
  public static readonly TARGET_NATURAL_PAUSE_SEC = 0.25;

  /**
   * Evaluates audio continuity across all voiceover and music clips.
   */
  public static validate(items: TimelineItem[], projectDuration: number): AudioContinuityReport {
    const voiceClips = items
      .filter((i) => i.type === 'voice' || i.sourceType === 'ai_voice')
      .sort((a, b) => a.start - b.start);

    const musicClip = items.find((i) => i.type === 'music');
    const gaps: AudioGapDiagnostic[] = [];
    const issues: string[] = [];

    let totalVoiceDuration = 0;
    let totalSilence = 0;
    let maxSilence = 0;

    for (let i = 0; i < voiceClips.length; i++) {
      const clip = voiceClips[i];
      totalVoiceDuration += clip.duration;

      // Check for clip placed outside composition
      if (clip.start + clip.duration > projectDuration + 0.5) {
        issues.push(`مقطع التعليق الصوتي [${clip.id}] يتجاوز مدة المشروع (${(clip.start + clip.duration).toFixed(2)}s > ${projectDuration}s)`);
      }

      // Check gap with subsequent clip
      if (i < voiceClips.length - 1) {
        const nextClip = voiceClips[i + 1];
        const clipEnd = clip.start + clip.duration;
        const gap = Number((nextClip.start - clipEnd).toFixed(2));

        if (gap < -0.05) {
          issues.push(`تداخل في التعليق الصوتي بين المقطعين [${clip.id}] و [${nextClip.id}] بمقدار ${Math.abs(gap)}s`);
        } else if (gap > this.MAX_NATURAL_PAUSE_SEC) {
          totalSilence += gap;
          maxSilence = Math.max(maxSilence, gap);
          gaps.push({
            sceneIndex: i,
            sceneId: clip.sceneId,
            previousClipEnd: clipEnd,
            nextClipStart: nextClip.start,
            gapDurationSec: gap,
            isUnacceptableSilence: true,
            correctedNextClipStart: Number((clipEnd + this.TARGET_NATURAL_PAUSE_SEC).toFixed(2)),
          });
        }
      }
    }

    if (!musicClip) {
      issues.push('لا يوجد مقطع موسيقى خلفية لتغطية فترات التوقف الصوتي بين المشاهد');
    } else if (musicClip.duration < projectDuration - 0.5) {
      issues.push(`موسيقى الخلفية تنتهي قبل نهاية المشروع (${musicClip.duration.toFixed(2)}s < ${projectDuration}s)`);
    }

    const isContinuous = gaps.length === 0 && issues.length === 0;

    return {
      totalNarrationClips: voiceClips.length,
      totalNarrationDurationSec: Number(totalVoiceDuration.toFixed(2)),
      totalSilenceDurationSec: Number(totalSilence.toFixed(2)),
      maxSilenceIntervalSec: Number(maxSilence.toFixed(2)),
      silentGaps: gaps,
      hasMusicBed: Boolean(musicClip),
      musicBedDurationSec: musicClip?.duration,
      isContinuous,
      issues,
    };
  }

  /**
   * Adjusts voiceover and scene timings so no inter-scene silence gap exceeds 350ms.
   * Maintains strict synchronization with visual scenes, eliminates visual overlaps,
   * and ensures total composition duration exactly matches targetDuration (e.g. 30.0s).
   */
  public static tightenVoiceoverPacing(
    items: TimelineItem[],
    scenes: VideoSceneDefinition[],
    targetNaturalPause: number = 0.25,
    targetDuration?: number
  ): { items: TimelineItem[]; scenes: VideoSceneDefinition[] } {
    const voiceClips = items
      .filter((i) => i.type === 'voice' || i.sourceType === 'ai_voice')
      .sort((a, b) => a.start - b.start);

    if (scenes.length === 0) {
      return { items, scenes };
    }

    // Map scene to its voice clip
    const sceneToVoice = new Map<string, TimelineItem>();
    for (const v of voiceClips) {
      if (v.sceneId) sceneToVoice.set(v.sceneId, v);
    }

    let runningTime = scenes.length > 0 ? scenes[0].start : 0;

    for (let idx = 0; idx < scenes.length; idx++) {
      const scene = scenes[idx];
      const sId = scene.sceneId || scene.id || '';
      const voice = sId ? sceneToVoice.get(sId) : undefined;

      if (idx === 0) {
        if (voice) {
          voice.start = runningTime + 0.10;
        }
        const sceneDur = voice && voice.duration > 0
          ? Math.max(1.5, Number((0.10 + voice.duration + 0.20).toFixed(2)))
          : Math.max(1.5, scene.duration);
        scene.start = runningTime;
        scene.duration = sceneDur;
        runningTime += sceneDur;
      } else {
        const prevScene = scenes[idx - 1];
        const prevSId = prevScene.sceneId || prevScene.id || '';
        const prevVoice = prevSId ? sceneToVoice.get(prevSId) : undefined;

        if (prevVoice && voice) {
          // Voice starts exactly 250ms after previous voice finishes
          const desiredVoiceStart = Number((prevVoice.start + prevVoice.duration + targetNaturalPause).toFixed(2));
          // Scene starts 100ms before voice
          const desiredSceneStart = Math.max(0, Number((desiredVoiceStart - 0.10).toFixed(2)));

          // Synchronize previous scene duration to end exactly where next scene begins (eliminates dead visual padding & overlap)
          prevScene.duration = Math.max(1.0, Number((desiredSceneStart - prevScene.start).toFixed(2)));

          // Synchronize current scene bounds
          scene.start = desiredSceneStart;
          voice.start = desiredVoiceStart;

          const sceneDur = voice.duration > 0
            ? Math.max(1.5, Number((0.10 + voice.duration + 0.20).toFixed(2)))
            : Math.max(1.5, scene.duration);
          scene.duration = sceneDur;
          runningTime = scene.start + scene.duration;
        } else {
          scene.start = runningTime;
          if (voice) {
            voice.start = scene.start + 0.10;
          }
          runningTime += scene.duration;
        }
      }
    }

    // If a targetDuration is specified (e.g. 30s) and we tightened below it,
    // redistribute slack proportionally across core scenes (never dumping surplus onto the closing/CTA card)
    if (typeof targetDuration === 'number' && targetDuration > 0 && scenes.length > 0) {
      if (runningTime < targetDuration - 0.02) {
        const roles = scenes.map((s, i) =>
          s.narrativeStage || (i === scenes.length - 1 ? 'cta' : i === 0 ? 'hook' : 'other')
        );
        const redistributed = redistributeDurationSlack(
          scenes.map((s) => s.duration),
          roles,
          targetDuration,
          { hasVoiceover: voiceClips.length > 0 }
        );
        let cursor = scenes[0].start;
        for (let i = 0; i < scenes.length; i++) {
          const sc = scenes[i];
          const sId = sc.sceneId || sc.id || '';
          const voice = sId ? sceneToVoice.get(sId) : undefined;
          sc.start = Number(cursor.toFixed(2));
          sc.duration = Number((redistributed[i] ?? sc.duration).toFixed(2));
          if (voice) {
            voice.start = Number((sc.start + 0.10).toFixed(2));
          }
          cursor += sc.duration;
        }
        runningTime = Number(cursor.toFixed(2));
      }
    }

    // Synchronize visual and text clips bound to each scene
    const sceneMap = new Map(scenes.map((s) => [s.sceneId || s.id, s]));
    for (const item of items) {
      if (item.type === 'music') {
        // Continuous music spanning entire project duration with graceful exit fade
        item.start = 0;
        item.duration = Math.max(item.duration, runningTime, targetDuration || 0);
        item.sourceDuration = item.duration;
        item.trimEnd = item.duration;
        item.fadeOut = 1.0;
        continue;
      }

      if (item.sceneId && sceneMap.has(item.sceneId)) {
        const sc = sceneMap.get(item.sceneId)!;
        if (item.type !== 'voice') {
          item.start = sc.start;
          item.duration = sc.duration;
          item.sourceDuration = sc.duration;
          if (item.trimEnd) item.trimEnd = sc.duration;
        }
      }
    }

    return { items, scenes };
  }

  /**
   * Final Audio Coverage Check:
   * Detects inaudible/silent intervals across the mixed project timeline.
   */
  public static detectInaudibleGaps(items: TimelineItem[], projectDuration: number): AudioGapDiagnostic[] {
    const audioItems = items.filter(
      (i) => (i.type === 'voice' || i.type === 'music' || i.type === 'audio' || i.type === 'sfx') && !i.isMuted && (i.volume ?? 1) > 0
    );

    const hasMusic = audioItems.some((i) => i.type === 'music' && (i.duration || 0) >= projectDuration - 0.5);
    if (hasMusic) {
      // Continuous background music bed covers the entire timeline
      return [];
    }

    const gaps: AudioGapDiagnostic[] = [];
    const voiceClips = audioItems.filter((i) => i.type === 'voice').sort((a, b) => a.start - b.start);

    for (let i = 0; i < voiceClips.length - 1; i++) {
      const curr = voiceClips[i];
      const next = voiceClips[i + 1];
      const gapDuration = next.start - (curr.start + curr.duration);
      if (gapDuration > this.MAX_NATURAL_PAUSE_SEC) {
        gaps.push({
          sceneIndex: i,
          sceneId: curr.sceneId,
          previousClipEnd: curr.start + curr.duration,
          nextClipStart: next.start,
          gapDurationSec: Number(gapDuration.toFixed(2)),
          isUnacceptableSilence: true,
        });
      }
    }

    // Final gap before video ends
    if (voiceClips.length > 0) {
      const lastVoice = voiceClips[voiceClips.length - 1];
      const finalGap = projectDuration - (lastVoice.start + lastVoice.duration);
      if (finalGap > 1.2) {
        gaps.push({
          sceneIndex: voiceClips.length - 1,
          sceneId: lastVoice.sceneId,
          previousClipEnd: lastVoice.start + lastVoice.duration,
          nextClipStart: projectDuration,
          gapDurationSec: Number(finalGap.toFixed(2)),
          isUnacceptableSilence: true,
        });
      }
    }

    return gaps;
  }
}
