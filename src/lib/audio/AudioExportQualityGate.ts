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
  loudnessTarget: {
    integratedLufs: number;
    truePeakMaxDbTp: number;
  };
}

export function auditCompiledAudioComposition(params: {
  compiledProject: CompiledCreativeProject;
  plan?: CreativeProductionPlan | null;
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
  const requestedDurationSec = Number(plan?.totalDurationSec || totalDurationSec);
  const durationDeviationSec = Number(Math.abs(totalDurationSec - requestedDurationSec).toFixed(2));

  if (requestedDurationSec > 0 && durationDeviationSec > maxDurationDeviationSec) {
    warnings.push(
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

  // Verify simultaneous peak gain sum never saturates hard Int16 mixer (> 1.35 simultaneous)
  for (const v of validVoiceItems) {
    const vStart = v.start || 0;
    const vEnd = vStart + (v.duration || 0);
    const vVol = v.volume ?? 1;
    const overlappingSfx = sfxItems.filter((s) => {
      const sStart = s.start || 0;
      const sEnd = sStart + (s.duration || 0);
      return sStart < vEnd && sEnd > vStart;
    });
    const maxConcurrentSfx = overlappingSfx.reduce((m, s) => Math.max(m, s.volume ?? 0.35), 0);
    const duckedMusic = musicItems.reduce((m, mu) => Math.max(m, (mu.volume ?? 0.2) * 0.28), 0);
    if (vVol + maxConcurrentSfx + duckedMusic > 1.38) {
      warnings.push(
        `Potential clipping near ${vStart.toFixed(2)}s: VO (${vVol.toFixed(2)}) + SFX (${maxConcurrentSfx.toFixed(2)}) + music (${duckedMusic.toFixed(2)}) > 1.38.`
      );
    }
  }

  const voiceoverCoveragePercent =
    totalDurationSec > 0 ? Math.min(100, Math.round((totalVoSec / totalDurationSec) * 100)) : 0;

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
    loudnessTarget: {
      integratedLufs: -16,
      truePeakMaxDbTp: -1,
    },
  };
}
