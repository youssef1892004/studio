/**
 * Muejam Studio — Audio Composition & Export Quality Gate
 *
 * Pre-export deterministic audit guaranteeing that:
 * 1. Every scene requiring narration has a bound, audible voiceover track aligned to its scene window.
 * 2. Voiceovers never silently drop after Scene 1, never overlap unexpectedly, and have valid durations.
 * 3. Required SFX and background music tracks are accounted for.
 * 4. Output duration respects the requested plan duration within tolerance (±1.0s default).
 */

import type { CompiledCreativeProject } from '@/lib/creative-brain/compiler/types';
import type { CreativeProductionPlan } from '@/lib/creative-brain/types';
import type { TimelineItem } from '@/lib/types';
import { AudioCurveEngine } from '@/lib/composition/audio-curves';

export interface AudioQualityGateResult {
  passed: boolean;
  fatalErrors: string[];
  warnings: string[];
  expectedVoiceovers: number;
  boundVoiceovers: number;
  boundSfx: number;
  hasBackgroundMusic: boolean;
  voiceoverCoveragePercent: number;
  totalDurationSec: number;
  requestedDurationSec: number;
  durationDeviationSec: number;
  audioEndGapSec: number;
  trailingSilenceSec: number;
  loudnessTarget: {
    integratedLufs: number;
    truePeakMaxDbTp: number;
  };
}

export function auditCompiledAudioComposition(params: {
  compiledProject: CompiledCreativeProject;
  plan?: CreativeProductionPlan | null;
  requestedDurationSec?: number;
  maxDurationDeviationSec?: number;
  requireAllPlannedVoiceovers?: boolean;
}): AudioQualityGateResult {
  const {
    compiledProject,
    plan,
    maxDurationDeviationSec = 1.0,
    requireAllPlannedVoiceovers = true,
  } = params;

  const fatalErrors: string[] = [];
  const warnings: string[] = [];

  const items: TimelineItem[] = compiledProject.masterTimelineItems || [];
  const voiceItems = items
    .filter((i) => i.type === 'voice')
    .sort((a, b) => (a.start || 0) - (b.start || 0));
  const sfxItems = items.filter((i) => i.type === 'sfx');
  const musicItems = items.filter((i) => i.type === 'music');

  const plannedScenes = plan?.scenes || [];
  const expectedVoScenes = plannedScenes.filter(
    (s) => s.audioInstructions?.narration?.hasVoiceover && (s.audioInstructions?.narration?.spokenScript || '').trim().length > 0
  );
  const expectedVoiceovers = expectedVoScenes.length;

  // Validate every bound voice item has non-empty URL, positive duration, audible volume
  const validVoiceItems = voiceItems.filter((v) => {
    const src = (v.audioUrl || v.url || '').trim();
    const dur = Number(v.duration) || 0;
    const vol = v.volume ?? 1;
    if (!src) {
      fatalErrors.push(`Voiceover track "${v.name || v.id}" is missing an audio URL.`);
      return false;
    }
    if (dur <= 0.15) {
      fatalErrors.push(`Voiceover track "${v.name || v.id}" has invalid duration (${dur}s).`);
      return false;
    }
    if (vol <= 0 || v.isMuted) {
      fatalErrors.push(`Voiceover track "${v.name || v.id}" is muted or has zero volume.`);
      return false;
    }
    return true;
  });

  if (requireAllPlannedVoiceovers && expectedVoiceovers > 0 && validVoiceItems.length < expectedVoiceovers) {
    fatalErrors.push(
      `Missing voiceovers in compiled composition: expected ${expectedVoiceovers} scene voiceovers, found ${validVoiceItems.length}.`
    );
  }

  // Check voiceover coverage across scenes (detect missing narration after Scene 1)
  let sceneCursor = 0;
  for (const sc of compiledProject.scenes || []) {
    const scStart = sceneCursor;
    const scEnd = sceneCursor + sc.durationSec;
    const matchingPlanScene = plannedScenes.find((ps) => ps.sceneId === sc.sceneId || ps.sceneNumber === sc.sceneNumber);
    const needsVo =
      matchingPlanScene?.audioInstructions?.narration?.hasVoiceover &&
      (matchingPlanScene?.audioInstructions?.narration?.spokenScript || '').trim().length > 0;
    if (needsVo) {
      const hasVoInWindow = validVoiceItems.some(
        (v) => v.start >= scStart - 0.35 && v.start < scEnd - 0.1
      );
      if (!hasVoInWindow) {
        fatalErrors.push(
          `Scene #${sc.sceneNumber} (${scStart.toFixed(2)}s–${scEnd.toFixed(2)}s) is missing its synchronized voiceover track.`
        );
      }
    }
    sceneCursor = scEnd;
  }

  // Check voiceover overlap
  for (let i = 1; i < validVoiceItems.length; i++) {
    const prev = validVoiceItems[i - 1];
    const curr = validVoiceItems[i];
    const prevEnd = (prev.start || 0) + (prev.duration || 0);
    if (prevEnd > (curr.start || 0) + 0.25) {
      warnings.push(
        `Voiceover overlap detected between "${prev.name || prev.id}" (ends ${prevEnd.toFixed(2)}s) and "${curr.name || curr.id}" (starts ${(curr.start || 0).toFixed(2)}s).`
      );
    }
  }

  const totalVoSec = validVoiceItems.reduce((sum, v) => sum + (Number(v.duration) || 0), 0);
  const totalDurationSec = Number(compiledProject.totalDurationSec || compiledProject.masterDocument?.duration || 0);
  const requestedDurationSec = Number(
    params.requestedDurationSec ??
      compiledProject.requestedDurationSec ??
      plan?.requestedDurationSec ??
      plan?.totalDurationSec ??
      totalDurationSec
  );
  const durationDeviationSec = Number(Math.abs(totalDurationSec - requestedDurationSec).toFixed(2));

  if (requestedDurationSec > 0 && durationDeviationSec > maxDurationDeviationSec) {
    fatalErrors.push(
      `Compiled duration (${totalDurationSec.toFixed(2)}s) deviates from requested duration (${requestedDurationSec.toFixed(2)}s) by ${durationDeviationSec.toFixed(2)}s (tolerance ±${maxDurationDeviationSec}s).`
    );
  }

  // Check planned SFX & Music presence plus non-clipping gain staging
  const plannedSfxCount = plannedScenes.reduce(
    (sum, s) => sum + (s.audioInstructions?.soundEffects?.length || 0),
    0
  );
  if (plannedSfxCount > 0 && sfxItems.length === 0) {
    warnings.push(
      `Plan scheduled ${plannedSfxCount} SFX cues but 0 SFX tracks were bound to the compiled audio timeline.`
    );
  }
  const hasMusicCue = plannedScenes.some((s) => Boolean(s.audioInstructions?.musicCue?.roleInScene)) ||
    Boolean(plan?.audioDirection?.musicDirection?.genreAndStyle);
  if (hasMusicCue && musicItems.length === 0) {
    warnings.push('Plan specifies a background music score, but no music track is bound.');
  }
  if (musicItems.some((m) => !m.isMuted && (m.volume ?? 0.3) < 0.18)) {
    warnings.push('Background music bed volume is below 0.18 and may become nearly inaudible after auto-ducking.');
  }

  // Verify simultaneous peak gain sum never saturates hard Int16 mixer (> 1.72 accounting for headroom & ducking)
  for (const v of validVoiceItems) {
    const vStart = v.start || 0;
    const vEnd = vStart + (v.duration || 0);
    const vVol = v.volume ?? 1;
    const vRate = Number(v.playbackRate) || 1;
    if (vVol < 0.9) {
      warnings.push(`Voiceover track "${v.name || v.id}" gain (${vVol.toFixed(2)}) may under-shoot -16 LUFS clarity target.`);
    }
    if (vRate > 1.22) {
      warnings.push(`Voiceover track "${v.name || v.id}" playbackRate (${vRate.toFixed(2)}x) exceeds 1.22x natural cadence cap.`);
    }
    const overlappingSfx = sfxItems.filter((s) => {
      const sStart = s.start || 0;
      const sEnd = sStart + (s.duration || 0);
      return sStart < vEnd && sEnd > vStart;
    });
    const maxConcurrentSfx = overlappingSfx.reduce((m, s) => Math.max(m, s.volume ?? 0.38), 0);
    const duckedMusic = musicItems.reduce((m, mu) => Math.max(m, (mu.volume ?? 0.34) * 0.34), 0);
    if (vVol + maxConcurrentSfx + duckedMusic > 1.72) {
      warnings.push(
        `Potential clipping near ${vStart.toFixed(2)}s: VO (${vVol.toFixed(2)}) + SFX (${maxConcurrentSfx.toFixed(2)}) + music (${duckedMusic.toFixed(2)}) > 1.72.`
      );
    }
  }

  const voiceoverCoveragePercent =
    totalDurationSec > 0 ? Math.min(100, Math.round((totalVoSec / totalDurationSec) * 100)) : 0;

  if (expectedVoiceovers > 0 && expectedVoiceovers === plannedScenes.length && voiceoverCoveragePercent < 98) {
    warnings.push(
      `Voiceover coverage is ${voiceoverCoveragePercent}% across continuously narrated scenes (${totalVoSec.toFixed(2)}s of ${totalDurationSec.toFixed(2)}s).`
    );
  }

  // Enforce audio-end alignment (> 0.5s short of video end when music is bound/expected)
  // and trailing silence (> 1.5s when VO or music is active).
  const audibleAudioItems = [...validVoiceItems, ...musicItems, ...sfxItems].filter(
    (a) => !a.isMuted && (a.volume ?? 1) > 0 && (Number(a.duration) || 0) > 0
  );
  let latestAudioEndSec = 0;
  for (const item of audibleAudioItems) {
    const start = Math.max(0, Number(item.start) || 0);
    const dur = Math.max(0, Number(item.duration) || 0);
    const rate = Number(item.playbackRate) > 0 ? Number(item.playbackRate) : 1.0;
    const isLoopingMusic = item.type === 'music' || Boolean((item as any).loop);
    const effectiveDur =
      !isLoopingMusic && typeof item.sourceDuration === 'number' && item.sourceDuration > 0
        ? Math.min(dur, AudioCurveEngine.evaluateEffectivePlaybackDuration(item.sourceDuration, rate))
        : dur;
    latestAudioEndSec = Math.max(latestAudioEndSec, start + effectiveDur);
  }

  const audioEndGapSec =
    totalDurationSec > 0 && audibleAudioItems.length > 0
      ? Number(Math.max(0, totalDurationSec - latestAudioEndSec).toFixed(3))
      : 0;

  // Measure trailing silence from latest audible audio end (or latest VO end if no music covers the tail)
  const trailingSilenceSec = audioEndGapSec;

  if (totalDurationSec > 0 && musicItems.length > 0) {
    const latestMusicEnd = musicItems
      .filter((m) => !m.isMuted && (m.volume ?? 1) > 0)
      .reduce((max, m) => Math.max(max, (Number(m.start) || 0) + (Number(m.duration) || 0)), 0);
    const musicGap = Number(Math.max(0, totalDurationSec - latestMusicEnd).toFixed(3));
    if (musicGap > 0.5) {
      fatalErrors.push(
        `Background music ends ${musicGap.toFixed(2)}s before video end (${latestMusicEnd.toFixed(2)}s vs ${totalDurationSec.toFixed(2)}s; max allowed gap 0.50s).`
      );
    }
  } else if (totalDurationSec > 0 && hasMusicCue && audibleAudioItems.length > 0 && audioEndGapSec > 0.5) {
    warnings.push(
      `Audio ends ${audioEndGapSec.toFixed(2)}s before video end (${latestAudioEndSec.toFixed(2)}s vs ${totalDurationSec.toFixed(2)}s).`
    );
  }

  if (totalDurationSec > 2.0 && audibleAudioItems.length > 0 && trailingSilenceSec > 1.5) {
    const msg = `Excessive trailing silence at end of video (${trailingSilenceSec.toFixed(2)}s > 1.50s limit).`;
    if (musicItems.length > 0 || (requireAllPlannedVoiceovers && expectedVoiceovers > 0)) {
      fatalErrors.push(msg);
    } else {
      warnings.push(msg);
    }
  }

  return {
    passed: fatalErrors.length === 0,
    fatalErrors,
    warnings,
    expectedVoiceovers,
    boundVoiceovers: validVoiceItems.length,
    boundSfx: sfxItems.length,
    hasBackgroundMusic: musicItems.length > 0,
    voiceoverCoveragePercent,
    totalDurationSec,
    requestedDurationSec,
    durationDeviationSec,
    audioEndGapSec,
    trailingSilenceSec,
    loudnessTarget: {
      integratedLufs: -16,
      truePeakMaxDbTp: -1,
    },
  };
}
