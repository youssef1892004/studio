/**
 * Muejam Studio — Phase 4 AI Motion Director Engine
 *
 * Converts AI CreativeProductionPlan motion specifications (cameraMovement,
 * layeringAndDepth, animationInstructions, transitionToNext, audioInstructions)
 * into deterministic Remotion camera rigs, keyframe choreography, multi-plane
 * parallax weights, synced FX layers, and scene transitions.
 */

import { hexToRgba } from '@/lib/motion-graphics/composition-builders';
import { MotionPresetEngine } from '@/lib/motion-graphics/scene-engine/MotionPresetEngine';
import { EasingType, MotionElement, MotionKeyframe } from '@/lib/motion-graphics/types';
import {
  CreativeColorPaletteSpec,
  CreativeScenePlan,
  SceneAnimationBeat,
} from '../types';
import { mapEasingFeelToType, mapTransitionPattern } from '../compiler/TimingAndMotionMapper';
import {
  AIMotionDirectorResult,
  AudioSyncCue,
  CameraPulseBeat,
  CameraRigSegment,
  CinematicCameraRig,
  DirectSceneMotionParams,
  SceneMotionReport,
  TransitionFxSpec,
  TransitionFxStyle,
} from './types';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function round3(val: number): number {
  return Number(val.toFixed(3));
}

function toUtf8SvgUri(svg: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function buildRackGhostSilhouetteSvg(width: number, height: number, accentHex: string): string {
  const cols = 4;
  const rows = 2;
  let rects = '';
  const startX = Math.round(width * 0.14);
  const startY = Math.round(height * 0.16);
  const cellW = Math.round((width * 0.72) / cols);
  const cellH = Math.round((height * 0.68) / rows);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const rx = startX + c * cellW + 18;
      const ry = startY + r * cellH + 14;
      const rw = cellW - 36;
      const rh = cellH - 28;
      rects += `
        <rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" rx="10"
              fill="${accentHex}" fill-opacity="0.06"
              stroke="${accentHex}" stroke-width="2.2" stroke-opacity="0.88"
              stroke-dasharray="10 6" />
        <line x1="${rx + 18}" y1="${ry + 44}" x2="${rx + rw - 18}" y2="${ry + 44}"
              stroke="${accentHex}" stroke-width="1.5" stroke-opacity="0.65" />
        <line x1="${rx + 18}" y1="${ry + 82}" x2="${rx + rw - 18}" y2="${ry + 82}"
              stroke="${accentHex}" stroke-width="1.5" stroke-opacity="0.55" />
        <circle cx="${rx + rw - 28}" cy="${ry + 24}" r="5" fill="${accentHex}" fill-opacity="0.95" />
      `;
    }
  }

  return toUtf8SvgUri(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      <rect x="0" y="0" width="${width}" height="${height}" fill="none" />
      ${rects}
    </svg>`
  );
}

function buildClusterExpansionGridSvg(
  width: number,
  height: number,
  primaryHex: string,
  accentHex: string
): string {
  const marginX = 48;
  const marginY = 36;
  const innerW = width - marginX * 2;
  const innerH = height - marginY * 2;
  return toUtf8SvgUri(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      <rect x="${marginX}" y="${marginY}" width="${innerW}" height="${innerH}" rx="20"
            fill="none" stroke="${primaryHex}" stroke-width="2" stroke-opacity="0.72"
            stroke-dasharray="18 10" />
      <rect x="${marginX + 24}" y="${marginY + 20}" width="${innerW - 48}" height="${innerH - 40}" rx="14"
            fill="none" stroke="${accentHex}" stroke-width="1.4" stroke-opacity="0.45" />
      <path d="M ${marginX} ${marginY + 60} L ${marginX} ${marginY} L ${marginX + 60} ${marginY}" fill="none" stroke="${accentHex}" stroke-width="4" />
      <path d="M ${width - marginX - 60} ${marginY} L ${width - marginX} ${marginY} L ${width - marginX} ${marginY + 60}" fill="none" stroke="${accentHex}" stroke-width="4" />
      <path d="M ${marginX} ${height - marginY - 60} L ${marginX} ${height - marginY} L ${marginX + 60} ${height - marginY}" fill="none" stroke="${accentHex}" stroke-width="4" />
      <path d="M ${width - marginX - 60} ${height - marginY} L ${width - marginX} ${height - marginY} L ${width - marginX} ${height - marginY - 60}" fill="none" stroke="${accentHex}" stroke-width="4" />
    </svg>`
  );
}

function extractAudioSyncCues(
  scene: CreativeScenePlan,
  effectiveDurationSec: number
): AudioSyncCue[] {
  const cues: AudioSyncCue[] = [];
  const beats = scene.animationInstructions?.timingBeats || [];

  const voSyncText = scene.audioInstructions?.narration?.syncWithVisualCue || '';
  if (voSyncText) {
    const numMatch = voSyncText.match(/(?:at\s+)?(\d+(?:\.\d+)?)\s*s\b/i);
    if (numMatch) {
      cues.push({
        timeSec: clamp(Number(numMatch[1]), 0.1, Math.max(0.2, effectiveDurationSec - 0.15)),
        source: 'voiceover',
        label: voSyncText.slice(0, 64),
        intensity: 'prominent',
      });
    } else if (/error flash|destroys|lands/i.test(voSyncText)) {
      const errorBeat = beats.find((b) => /error|flash|glitch/i.test(`${b.target} ${b.action}`));
      if (errorBeat) {
        cues.push({
          timeSec: clamp(errorBeat.offsetSec, 0.1, Math.max(0.2, effectiveDurationSec - 0.15)),
          source: 'voiceover',
          label: voSyncText.slice(0, 64),
          intensity: 'prominent',
        });
      }
    }
  }

  for (const sfx of scene.audioInstructions?.soundEffects || []) {
    cues.push({
      timeSec: clamp(Number(sfx.cueTimeOffsetSec) || 0, 0.05, Math.max(0.2, effectiveDurationSec - 0.15)),
      source: 'sfx',
      label: sfx.sfxDescription || sfx.sonicPurpose || 'SFX cue',
      intensity: sfx.intensity || 'medium',
    });
  }

  return cues;
}

function resolveTransitionFxSpec(
  scene: CreativeScenePlan,
  palette: CreativeColorPaletteSpec
): TransitionFxSpec {
  const pattern = mapTransitionPattern(scene.transitionToNext);
  const orig = scene.transitionToNext?.type || 'cross_dissolve';
  const combined = `${orig} ${scene.transitionToNext?.visualBridgeDescription || ''}`.toLowerCase();
  const durationSec = clamp(Number(scene.transitionToNext?.durationSec) || 0.45, 0.18, 1.2);

  let fxStyle: TransitionFxStyle = 'crossfade';
  if (/glitch|fracture|shard/i.test(combined)) {
    fxStyle = 'glitch_morph';
  } else if (/flash|emerald.*bloom|flash cut/i.test(combined)) {
    fxStyle = 'flash_cut';
  } else if (/zoom.*out|rack expansion|pull.*back|cluster expands/i.test(combined)) {
    fxStyle = 'zoom_pullback';
  } else if (/grid|horizon|wipe/i.test(combined)) {
    fxStyle = 'grid_wipe';
  }

  const accentHex =
    fxStyle === 'glitch_morph'
      ? '#FB7185'
      : /emerald|green/i.test(combined)
        ? palette.accent || '#10B981'
        : palette.primary || '#00B4D8';

  return {
    pattern,
    originalType: orig,
    durationSec,
    fxStyle,
    accentHex,
  };
}

function buildSceneCameraRig(
  scene: CreativeScenePlan,
  effectiveDurationSec: number,
  timeOffset: number,
  audioCues: AudioSyncCue[],
  transitionFx: TransitionFxSpec
): { rig: CinematicCameraRig; summary: string } {
  const cam = scene.cameraMovement;
  const desc = `${cam.movementType} ${cam.motionPathDescription}`.toLowerCase();
  const speedCurve = cam.speedCurve || '';
  const easing = mapEasingFeelToType(speedCurve, 'easeInOutCubic');

  // Parse explicit scales from motionPathDescription (e.g. "from 1.05 scale to 1.12 scale")
  let startScale = 1.0;
  let endScale = 1.05;
  const scalePairMatch = desc.match(/from\s*(\d+(?:\.\d+)?)\s*(?:scale|x)?\s*to\s*(\d+(?:\.\d+)?)\s*(?:scale|x)?/i);
  if (scalePairMatch) {
    startScale = clamp(Number(scalePairMatch[1]), 0.92, 1.25);
    endScale = clamp(Number(scalePairMatch[2]), 0.9, 1.25);
  } else {
    const pctCloser = desc.match(/(\d+(?:\.\d+)?)\s*%\s*closer/i);
    if (pctCloser) {
      endScale = round3(1.0 + clamp(Number(pctCloser[1]) * 0.014, 0.03, 0.14));
    } else if (/pull-?back|zoom out|recede/i.test(desc)) {
      startScale = cam.intensity === 'dynamic' ? 1.12 : 1.07;
      endScale = 0.98;
    } else {
      endScale = cam.intensity === 'dynamic' ? 1.1 : cam.intensity === 'moderate' ? 1.065 : 1.045;
    }
  }

  // Parse explicit lateral drift / rise
  let endXPercent = 0;
  let endYPercent = 0;
  const driftLeftMatch = desc.match(/(\d+(?:\.\d+)?)\s*%\s*left|drift(?:ing|s)?\s*(\d+(?:\.\d+)?)\s*%\s*left/i);
  const driftRightMatch = desc.match(/(\d+(?:\.\d+)?)\s*%\s*right|drift(?:ing|s)?\s*(\d+(?:\.\d+)?)\s*%\s*right/i);
  if (driftLeftMatch) {
    endXPercent = -clamp(Number(driftLeftMatch[1] || driftLeftMatch[2] || 2.5), 1, 4.5);
  } else if (driftRightMatch) {
    endXPercent = clamp(Number(driftRightMatch[1] || driftRightMatch[2] || 2.5), 1, 4.5);
  } else if (/lateral drift|parallax/i.test(desc)) {
    endXPercent = /right/i.test(desc) ? 2.2 : -2.2;
  }
  if (/vertical rise|rises/i.test(desc)) {
    const risePct = desc.match(/rises?\s*(\d+(?:\.\d+)?)\s*%/i);
    endYPercent = -clamp(risePct ? Number(risePct[1]) * 0.35 : 2.0, 1, 3.5);
  }

  const beats = scene.animationInstructions?.timingBeats || [];
  const segments: CameraRigSegment[] = [];
  const mainEndRel =
    transitionFx.fxStyle === 'zoom_pullback'
      ? Math.max(effectiveDurationSec * 0.65, effectiveDurationSec - transitionFx.durationSec - 0.15)
      : effectiveDurationSec;

  const isLockedHoldThenSnap = /hold|locked/i.test(desc) && /then|push|snap/i.test(desc);
  if (isLockedHoldThenSnap) {
    const camBeat = beats.find((b) => /camera/i.test(b.target) && b.offsetSec > 0.5);
    const snapAtRel = clamp(camBeat ? camBeat.offsetSec : mainEndRel * 0.72, 1.0, mainEndRel - 0.35);
    const midAtRel = clamp(snapAtRel * 0.52, 0.6, snapAtRel - 0.25);

    segments.push(
      {
        startSec: round3(timeOffset),
        endSec: round3(timeOffset + midAtRel),
        startScale,
        endScale: round3(startScale + (endScale - startScale) * 0.14),
        startXPercent: 0,
        endXPercent: round3(endXPercent * 0.15),
        easing: 'linear',
      },
      {
        startSec: round3(timeOffset + midAtRel),
        endSec: round3(timeOffset + snapAtRel),
        startScale: round3(startScale + (endScale - startScale) * 0.14),
        endScale: round3(startScale + (endScale - startScale) * 0.48),
        startXPercent: round3(endXPercent * 0.15),
        endXPercent: round3(endXPercent * 0.5),
        easing: 'easeInOutQuad',
      },
      {
        startSec: round3(timeOffset + snapAtRel),
        endSec: round3(timeOffset + mainEndRel),
        startScale: round3(startScale + (endScale - startScale) * 0.48),
        endScale,
        startXPercent: round3(endXPercent * 0.5),
        endXPercent,
        easing: 'easeOutCubic',
      }
    );
  } else {
    segments.push({
      startSec: round3(timeOffset),
      endSec: round3(timeOffset + mainEndRel),
      startScale,
      endScale,
      startXPercent: 0,
      endXPercent,
      startYPercent: 0,
      endYPercent,
      easing,
    });
  }

  if (transitionFx.fxStyle === 'zoom_pullback' && mainEndRel < effectiveDurationSec) {
    segments.push({
      startSec: round3(timeOffset + mainEndRel),
      endSec: round3(timeOffset + effectiveDurationSec),
      startScale: endScale,
      endScale: 0.96,
      startXPercent: endXPercent,
      endXPercent: 0,
      startYPercent: endYPercent,
      endYPercent: 0,
      easing: 'easeOutCubic',
    });
  }

  // Construct audio + beat synced micro-pulses
  const pulses: CameraPulseBeat[] = [];
  for (const beat of beats) {
    const txt = `${beat.target} ${beat.action}`.toLowerCase();
    const isGlitchImpact = /error|glitch|flash|rack|scramble|snap/i.test(txt);
    const isMetricPulse = /pulse|bloom|overshoot|380ms|metric|elastic|scale/i.test(txt);

    if (isGlitchImpact && beat.offsetSec > 0.25 && beat.offsetSec < effectiveDurationSec - 0.2) {
      pulses.push({
        startSec: round3(timeOffset + beat.offsetSec),
        durationSec: clamp(beat.durationSec || 0.35, 0.22, 0.5),
        scaleDelta: 0.024,
        jitterPx: 7.5,
        easing: 'easeOutCubic',
      });
    } else if (isMetricPulse && beat.offsetSec >= 0.4 && beat.offsetSec < effectiveDurationSec - 0.25) {
      pulses.push({
        startSec: round3(timeOffset + beat.offsetSec),
        durationSec: clamp(beat.durationSec || 0.55, 0.35, 0.75),
        scaleDelta: 0.028,
        xDeltaPercent: -0.55,
        easing: 'easeOutBack',
      });
    }
  }

  // Fallback prominent SFX pulse if no timing beat triggered one
  if (pulses.length === 0) {
    const strongSfx = audioCues.find((c) => c.source === 'sfx' && c.intensity !== 'subtle');
    if (strongSfx) {
      pulses.push({
        startSec: round3(timeOffset + strongSfx.timeSec),
        durationSec: 0.42,
        scaleDelta: 0.022,
        easing: 'easeOutBack',
      });
    }
  }

  const rig: CinematicCameraRig = {
    enabled: true,
    startScale,
    endScale: transitionFx.fxStyle === 'zoom_pullback' ? 0.96 : endScale,
    startXPercent: 0,
    endXPercent,
    startYPercent: 0,
    endYPercent,
    easing,
    originXPercent: /left/i.test(desc) ? 46 : /right/i.test(desc) ? 54 : 50,
    originYPercent: 50,
    parallaxByLayer: true,
    segments,
    pulses,
  };

  const summary = `${cam.movementType} [scale ${startScale.toFixed(2)}->${(rig.endScale ?? endScale).toFixed(2)}, dx 0%->${endXPercent}%, pulses=${pulses.length}]`;
  return { rig, summary };
}

function findMatchingBeats(
  beats: SceneAnimationBeat[],
  textToMatch: string
): SceneAnimationBeat[] {
  const hay = textToMatch.toLowerCase();
  return beats.filter((b) => {
    const tokens = b.target
      .toLowerCase()
      .split(/[^a-z0-9\u0600-\u06FF]+/)
      .filter((t) => t.length >= 3);
    return tokens.some((tok) => hay.includes(tok));
  });
}

function appendKeyframes(el: MotionElement, added: MotionKeyframe[]): void {
  const existing = Array.isArray(el.keyframes) ? el.keyframes : [];
  el.keyframes = [...existing, ...added].sort((a, b) => a.time - b.time);
}

export class AIMotionDirectorEngine {
  /**
   * Directs scene-level camera motion, keyframe choreography, layer depth parallax,
   * beat-synced continuous ambiance, and transition FX directly from V4 Pro instructions.
   */
  public static directScene(params: DirectSceneMotionParams): AIMotionDirectorResult {
    const {
      scene,
      palette,
      elements,
      canvasW,
      canvasH,
      timeOffset,
      effectiveDurationSec,
      idPrefix,
      isErrorScene,
      isStandaloneScene,
    } = params;

    const cloned = structuredClone(elements);
    const beats = scene.animationInstructions?.timingBeats || [];
    const contNotes = (scene.animationInstructions?.continuousMotionNotes || '').toLowerCase();
    const layerSummary = (scene.layeringAndDepth?.layers || [])
      .map((l) => `${l.layerName} ${l.treatment} ${l.blendOrOpacityNote || ''}`)
      .join(' ')
      .toLowerCase();

    const audioCues = extractAudioSyncCues(scene, effectiveDurationSec);
    const transitionFx = resolveTransitionFxSpec(scene, palette);
    const { rig: cameraRig, summary: cameraTrajectorySummary } = buildSceneCameraRig(
      scene,
      effectiveDurationSec,
      timeOffset,
      audioCues,
      transitionFx
    );

    const keyframedElementIds = new Set<string>();
    const continuousEffectsApplied = new Set<string>();
    let antiBlackOpeningApplied = false;

    const glitchBeatTimesAbs = beats
      .filter((b) => /glitch|scramble|error|flash/i.test(`${b.target} ${b.action}`))
      .map((b) => round3(timeOffset + clamp(b.offsetSec, 0.2, effectiveDurationSec - 0.3)));

    // Normalize opening presence: ensure at least the atmospheric video & primary visual shell establish on frame 0
    const zoneElements = cloned.filter((e) => e.id.startsWith(`${idPrefix}zone_`));
    const earliestZoneStart =
      zoneElements.length > 0
        ? Math.min(...zoneElements.map((z) => z.startTime ?? timeOffset))
        : timeOffset;

    // 1. Direct existing compiled elements
    const cardLike = cloned.filter((e) => e.id.includes('callout_card_') || e.id.includes('callout_badge_'));
    const calloutTotal = Math.max(1, cardLike.length);

    for (const el of cloned) {
      const id = el.id;
      const elDescriptor = `${el.name || ''} ${el.text || el.content || ''} ${el.id}`;
      const matchedBeats = findMatchingBeats(beats, elDescriptor);

      // A. Zero Black Opening Gap Guarantee on base & establishing elements
      if (id.startsWith(`${idPrefix}backdrop_`)) {
        (el as any).role = 'canvas_backdrop';
        el.animation = undefined;
        el.opacity = 1;
        antiBlackOpeningApplied = true;
      }

      if (id.startsWith(`${idPrefix}scrim_`)) {
        (el as any).role = 'canvas_backdrop';
      }

      if (id.startsWith(`${idPrefix}broll_media_`) || (id.startsWith(`${idPrefix}zone_`) && el.type === 'video')) {
        el.startTime = round3(timeOffset);
        el.duration = effectiveDurationSec;
        el.animation = {
          entrance: {
            type: 'fade_in',
            startTime: 0,
            duration: 0.45,
            easing: 'easeOutCubic',
            initialOpacity: 0.58,
          },
        };
        antiBlackOpeningApplied = true;
        continue;
      }

      // B. Remove generic 1-size-fits-all SVG midground float and apply purpose-built AI motion
      if (id.startsWith(`${idPrefix}zone_`) && el.zIndex !== undefined && el.zIndex <= 10) {
        if (el.animation?.continuous?.type === 'float') {
          delete el.animation.continuous;
        }
        const rawStart = el.startTime ?? timeOffset;
        const startsAtOpening = rawStart <= Math.max(timeOffset + 0.25, earliestZoneStart + 0.05);
        if (startsAtOpening) {
          el.startTime = round3(timeOffset);
          el.duration = effectiveDurationSec;
          const openBeat = beats.find((b) => b.offsetSec <= 0.25);
          const openTxt = `${openBeat?.action || ''} ${el.name || ''}`.toLowerCase();
          const expands = /0\.96|expand|scale/i.test(openTxt);
          el.animation = {
            ...(el.animation || {}),
            entrance: {
              type: expands ? 'pop_in' : 'fade_in',
              startTime: 0,
              duration: clamp(openBeat?.durationSec || 0.55, 0.3, 0.9),
              easing: mapEasingFeelToType(openBeat?.easingFeel, 'easeOutCubic'),
              initialOpacity: /30%|from 30/i.test(scene.animationInstructions?.choreographyConcept || '') ? 0.35 : 0.45,
              ...(expands ? { scaleStart: 0.95 } : {}),
            },
          };
          antiBlackOpeningApplied = true;
        }

        // Scroll reveal for sidebar / dashboard curves
        const scrollBeat = matchedBeats.find((b) => /scroll|curve|sidebar/i.test(`${b.target} ${b.action}`));
        if (scrollBeat && el.type !== 'video') {
          const beatAbs = round3(timeOffset + scrollBeat.offsetSec);
          const beatDur = clamp(scrollBeat.durationSec || 0.75, 0.35, 1.3);
          const baseY = el.y;
          appendKeyframes(el, [
            { id: `${id}_scroll_0`, time: beatAbs, properties: { y: baseY + 26, scale: 0.99 }, easing: 'easeInOutQuad' },
            { id: `${id}_scroll_1`, time: round3(beatAbs + beatDur), properties: { y: baseY, scale: 1.0 }, easing: 'easeOutCubic' },
          ]);
          keyframedElementIds.add(id);
        }

        // Heatmap / pulse nodes breathing glow & elastic pulse
        const isHeatmapOrNodes = /heatmap|node|cluster|pulse|grid|rack/i.test(elDescriptor);
        if (
          isHeatmapOrNodes &&
          (/heatmap|breathing|pulse|node/i.test(contNotes) ||
            matchedBeats.some((b) => /pulse|elastic|heatmap|edge/i.test(`${b.action} ${b.easingFeel}`)))
        ) {
          el.animation = {
            ...(el.animation || {}),
            continuous: {
              type: 'breathing_glow',
              duration: 2.6,
              intensity: 1.15,
              minOpacity: 0.78,
              maxOpacity: 1.0,
            },
          };
          continuousEffectsApplied.add('breathing_glow');

          const elasticBeat = beats.find((b) => /elastic|node|three nodes/i.test(`${b.target} ${b.action} ${b.easingFeel}`));
          if (elasticBeat) {
            const pT = round3(timeOffset + elasticBeat.offsetSec);
            appendKeyframes(el, [
              { id: `${id}_el0`, time: round3(pT - 0.04), properties: { scale: 1.0 } },
              { id: `${id}_el1`, time: round3(pT + 0.28), properties: { scale: 1.06 }, easing: 'easeOutElastic' },
              { id: `${id}_el2`, time: round3(pT + 0.95), properties: { scale: 1.0 }, easing: 'easeOutCubic' },
            ]);
            keyframedElementIds.add(id);
          }
        }
      }

      // C. Headlines & Terminal Typography Beats (typewriter, glitch jitter, proof overshoot pulse)
      if (id.startsWith(`${idPrefix}headline_`)) {
        const typeBeat = beats.find(
          (b) =>
            /typewriter|types\s*['"]|cursor|mechanical linear/i.test(`${b.action} ${b.easingFeel}`) &&
            (containsMatchingWord(el.text || '', b.action) || /terminal|headline/i.test(b.target))
        );
        if (typeBeat) {
          el.startTime = round3(timeOffset + Math.min(0.25, typeBeat.offsetSec));
          el.duration = Math.max(0.5, round3(effectiveDurationSec - (el.startTime - timeOffset)));
          el.animation = {
            ...(el.animation || {}),
            entrance: {
              type: 'typewriter_reveal',
              startTime: 0,
              duration: clamp(typeBeat.durationSec || 1.65, 0.7, 2.2),
              easing: 'linear',
              initialOpacity: 1,
              cursorHoldSec: 0.65,
            },
          };
          keyframedElementIds.add(id);
        } else {
          // Non-typewriter headlines appear smoothly inside first 0.25s without black hole
          el.animation = {
            ...(el.animation || {}),
            entrance: {
              ...(el.animation?.entrance || {}),
              easing: el.animation?.entrance?.easing || 'easeOutCubic',
              initialOpacity: 0.25,
            },
          };
        }

        // Glitch jitter / scramble keyframes on terminal headlines
        if (glitchBeatTimesAbs.length > 0 && (isErrorScene || /terminal/i.test(elDescriptor))) {
          for (let gi = 0; gi < glitchBeatTimesAbs.length; gi++) {
            const gt = glitchBeatTimesAbs[gi];
            appendKeyframes(el, [
              { id: `${id}_g${gi}_0`, time: round3(gt - 0.03), properties: { dx: 0, scale: 1.0 } },
              { id: `${id}_g${gi}_1`, time: round3(gt + 0.04), properties: { dx: -16, dy: 2, scale: 1.025 }, easing: 'linear' },
              { id: `${id}_g${gi}_2`, time: round3(gt + 0.11), properties: { dx: 13, dy: -2, scale: 0.99 }, easing: 'linear' },
              { id: `${id}_g${gi}_3`, time: round3(gt + 0.19), properties: { dx: -7, scale: 1.015 }, easing: 'linear' },
              { id: `${id}_g${gi}_4`, time: round3(gt + 0.30), properties: { dx: 0, dy: 0, scale: 1.0 }, easing: 'easeOutCubic' },
            ]);
          }
          el.animation = {
            ...(el.animation || {}),
            continuous: {
              type: 'glitch_jitter',
              duration: 1.0,
              intensity: 7,
              beatTimesSec: glitchBeatTimesAbs,
            },
          };
          keyframedElementIds.add(id);
          continuousEffectsApplied.add('glitch_jitter');
        }

        // Metric proof pulse synced to beat + audio VO/SFX (e.g. 380ms metric pulse @2.0s)
        const proofBeat = beats.find(
          (b) =>
            b.offsetSec >= 0.6 &&
            /pulse|bloom|overshoot|380ms|metric/i.test(`${b.target} ${b.action} ${b.easingFeel}`) &&
            !/node/i.test(b.target)
        );
        if (proofBeat) {
          const pt = round3(timeOffset + proofBeat.offsetSec);
          const pd = clamp(proofBeat.durationSec || 0.6, 0.35, 0.9);
          appendKeyframes(el, [
            { id: `${id}_pr0`, time: round3(pt - 0.05), properties: { scale: 1.0 } },
            { id: `${id}_pr1`, time: round3(pt + pd * 0.34), properties: { scale: 1.11 }, easing: 'easeOutBack' },
            { id: `${id}_pr2`, time: round3(pt + pd * 0.72), properties: { scale: 0.985 }, easing: 'easeOutQuad' },
            { id: `${id}_pr3`, time: round3(pt + pd), properties: { scale: 1.0 }, easing: 'easeOutCubic' },
          ]);
          keyframedElementIds.add(id);
        }
      }

      // D. Staggered Callout Cards, Counters & Badges using MotionPresetEngine
      if (
        id.includes('callout_card_') ||
        id.includes('callout_counter_') ||
        id.includes('callout_caption_') ||
        id.includes('callout_badge_')
      ) {
        const idxMatch = id.match(/_(\d+)$/);
        const cardIdx = Math.max(0, Number(idxMatch?.[1] || 1) - 1);
        const calloutBeat = beats.find((b) =>
          /callout|counter|cost|pricing|metric|badge/i.test(`${b.target} ${b.action}`)
        );
        const baseStartRel = calloutBeat ? clamp(calloutBeat.offsetSec, 0.2, effectiveDurationSec - 1.2) : 0.55;
        const staggerStartRel = round3(Math.min(effectiveDurationSec - 0.9, baseStartRel + cardIdx * 0.22));
        const choreo = id.includes('callout_badge_')
          ? MotionPresetEngine.getBadgeChoreography('snappy')
          : MotionPresetEngine.getCardChoreography(Math.min(cardIdx, calloutTotal), 'editorial', false);

        el.startTime = round3(timeOffset + staggerStartRel);
        el.duration = Math.max(0.5, round3(effectiveDurationSec - staggerStartRel));
        el.animation = {
          ...(el.animation || {}),
          entrance: {
            ...(choreo.entrance || { type: 'slide_in_up' }),
            startTime: 0,
            duration: 0.42,
            easing: mapEasingFeelToType(calloutBeat?.easingFeel, 'easeOutCubic'),
          },
        };

        if (el.type === 'counter') {
          (el as any).counterDelaySec = 0.08;
          (el as any).counterDurationSec = clamp(Math.min(1.45, (el.duration ?? 2) * 0.58), 0.75, 1.5);
          (el as any).counterEasing = 'easeOutCubic';
        }
        keyframedElementIds.add(id);
      }

      // E. Telemetry / Verification Progress Bars synced to late verification beat
      if (el.type === 'progress_bar' || el.type === 'progressBar') {
        const barBeat = beats.find((b) =>
          /bar|verif|column|wipe upward|stagger/i.test(`${b.target} ${b.action}`)
        );
        const barStartRel = barBeat ? clamp(barBeat.offsetSec, 0.35, effectiveDurationSec - 0.8) : 0.7;
        el.startTime = round3(timeOffset + barStartRel);
        el.duration = Math.max(0.5, round3(effectiveDurationSec - barStartRel));
        el.animation = {
          ...(el.animation || {}),
          entrance: {
            type: barBeat && /upward|up/i.test(barBeat.action) ? 'wipe_reveal_up' : 'wipe_reveal_left',
            startTime: 0,
            duration: 0.45,
            easing: 'easeOutCubic',
          },
        };
        (el as any).progressDelaySec = 0.08;
        (el as any).progressDurationSec = clamp((el.duration ?? 1.5) * 0.65, 0.55, 1.2);
        (el as any).progressEasing = 'easeOutCubic';
        keyframedElementIds.add(id);
      }

      // F. Divider line draws via MotionPresetEngine
      if (el.type === 'divider') {
        const divAnim = MotionPresetEngine.getDividerDraw(false);
        el.animation = {
          ...(el.animation || {}),
          entrance: { ...divAnim.entrance, duration: 0.6 },
        };
      }
    }

    // 2. Synthesize Dedicated AI-Directed Specialty FX Layers (Strictly when instructed by AI plan)
    // 2A. Strobing Rack Silhouette Ghost (e.g. Scene 1 "background rack ghost appears ... strobing red outline")
    const ghostBeat = beats.find((b) => /rack ghost|silhouette|hidden context/i.test(`${b.target} ${b.action}`));
    if (ghostBeat || /rack ghost|strobing red outline/i.test(`${layerSummary} ${scene.animationInstructions?.choreographyConcept || ''}`)) {
      const gStart = clamp(ghostBeat?.offsetSec ?? 2.5, 0.5, effectiveDurationSec - 0.45);
      const gDur = clamp(ghostBeat?.durationSec ?? 0.42, 0.25, 0.8);
      const ghostId = `${idPrefix}fx_rack_ghost_${scene.sceneId}`;
      cloned.push({
        id: ghostId,
        type: 'image',
        name: 'AI FX: Strobing Rack Ghost Silhouette',
        src: buildRackGhostSilhouetteSvg(canvasW, canvasH, '#EF4444'),
        mediaUrl: buildRackGhostSilhouetteSvg(canvasW, canvasH, '#EF4444'),
        mediaFit: 'contain',
        x: 0,
        y: 0,
        width: canvasW,
        height: canvasH,
        coordinateSpace: 'px',
        opacity: 0.95,
        zIndex: 14,
        startTime: round3(timeOffset + gStart),
        duration: round3(gDur),
        ...({ role: 'hero_rack_ghost' } as Record<string, unknown>),
        animation: {
          continuous: {
            type: 'strobe_flash',
            duration: 0.5,
            frequencyHz: 9,
            minOpacity: 0.08,
            maxOpacity: 0.92,
            idleOpacity: 0.1,
            windowStartSec: round3(timeOffset + gStart),
            windowEndSec: round3(timeOffset + gStart + gDur),
          },
        },
      } as MotionElement);
      continuousEffectsApplied.add('strobe_flash');
    }

    // 2B. Error Flash & Horizontal Scanline Overlay (e.g. "red error overlay flashes full-frame")
    const errorFlashBeat = beats.find((b) => /error overlay|flashes full-frame/i.test(`${b.target} ${b.action}`));
    if (errorFlashBeat) {
      const fStart = round3(timeOffset + errorFlashBeat.offsetSec);
      const fDur = clamp(errorFlashBeat.durationSec || 0.4, 0.22, 0.75);
      const flashElId = `${idPrefix}fx_error_flash_${scene.sceneId}`;
      cloned.push({
        id: flashElId,
        type: 'shape',
        shapeKind: 'rectangle',
        name: 'AI FX: Error Pulse Streak Overlay',
        x: 0,
        y: 0,
        width: canvasW,
        height: canvasH,
        coordinateSpace: 'px',
        opacity: 0,
        zIndex: 18,
        startTime: round3(Math.max(timeOffset, fStart - 0.04)),
        duration: round3(fDur + 0.08),
        ...({
          role: 'fx_overlay',
          background:
            'repeating-linear-gradient(0deg, rgba(225,29,72,0.34) 0px, rgba(225,29,72,0.34) 4px, rgba(225,29,72,0.06) 4px, rgba(225,29,72,0.06) 14px)',
        } as Record<string, unknown>),
        keyframes: [
          { id: `${flashElId}_0`, time: round3(Math.max(timeOffset, fStart - 0.03)), properties: { opacity: 0 } },
          { id: `${flashElId}_1`, time: round3(fStart + 0.04), properties: { opacity: 0.85 }, easing: 'linear' },
          { id: `${flashElId}_2`, time: round3(fStart + fDur * 0.45), properties: { opacity: 0.35 }, easing: 'linear' },
          { id: `${flashElId}_3`, time: round3(fStart + fDur * 0.65), properties: { opacity: 0.75 }, easing: 'linear' },
          { id: `${flashElId}_4`, time: round3(fStart + fDur), properties: { opacity: 0 }, easing: 'easeOutQuad' },
        ],
      } as MotionElement);
      keyframedElementIds.add(flashElId);
    }

    // 2C. Proof Metric Bloom Halo synced to VO/SFX (e.g. emerald bloom halo @2.0s)
    const bloomBeat = beats.find(
      (b) => b.offsetSec >= 0.6 && /bloom|380ms|proof/i.test(`${b.target} ${b.action}`)
    );
    if (bloomBeat) {
      const bT = round3(timeOffset + bloomBeat.offsetSec);
      const bDur = clamp(bloomBeat.durationSec || 0.65, 0.35, 1.0);
      const bloomId = `${idPrefix}fx_proof_bloom_${scene.sceneId}`;
      cloned.push({
        id: bloomId,
        type: 'shape',
        shapeKind: 'circle',
        name: 'AI FX: Proof Metric Bloom Halo',
        x: Math.round(canvasW * 0.25),
        y: Math.round(canvasH * 0.14),
        width: Math.round(canvasW * 0.5),
        height: Math.round(canvasH * 0.72),
        coordinateSpace: 'px',
        opacity: 0,
        zIndex: 13,
        startTime: round3(Math.max(timeOffset, bT - 0.05)),
        duration: round3(bDur + 0.15),
        ...({
          role: 'fx_overlay',
          background: `radial-gradient(circle, ${hexToRgba(palette.accent || '#10B981', 0.42)} 0%, transparent 68%)`,
        } as Record<string, unknown>),
        keyframes: [
          { id: `${bloomId}_0`, time: round3(bT - 0.04), properties: { opacity: 0, scale: 0.8 } },
          { id: `${bloomId}_1`, time: round3(bT + bDur * 0.32), properties: { opacity: 0.85, scale: 1.15 }, easing: 'easeOutBack' },
          { id: `${bloomId}_2`, time: round3(bT + bDur + 0.05), properties: { opacity: 0, scale: 1.28 }, easing: 'easeOutCubic' },
        ],
      } as MotionElement);
      keyframedElementIds.add(bloomId);
    }

    // 2D. Continuous Subtle Rolling Scanline Ribbon when described in continuousMotionNotes
    if (/scanline/i.test(`${contNotes} ${layerSummary}`)) {
      const scanId = `${idPrefix}fx_scanline_sweep_${scene.sceneId}`;
      cloned.push({
        id: scanId,
        type: 'shape',
        shapeKind: 'rectangle',
        name: 'AI FX: Rolling Telemetry Scanline',
        x: 0,
        y: -40,
        width: canvasW,
        height: 44,
        coordinateSpace: 'px',
        opacity: 0.26,
        zIndex: 17,
        startTime: round3(timeOffset),
        duration: effectiveDurationSec,
        ...({
          role: 'fx_overlay',
          background: `linear-gradient(180deg, transparent 0%, ${hexToRgba(
            isErrorScene ? '#FB7185' : palette.primary,
            0.32
          )} 50%, transparent 100%)`,
        } as Record<string, unknown>),
        animation: {
          continuous: {
            type: 'scanline_sweep',
            duration: 3.4,
            sweepRangePx: canvasH + 60,
          },
        },
      } as MotionElement);
      continuousEffectsApplied.add('scanline_sweep');
    }

    // 3. Apply Closing Scene Transition Choreography & Bridge FX
    const transDur = Math.min(transitionFx.durationSec, Math.max(0.18, effectiveDurationSec * 0.25));
    const transStartRel = round3(Math.max(0.2, effectiveDurationSec - transDur));
    const transStartAbs = round3(timeOffset + transStartRel);
    const transEndAbs = round3(timeOffset + effectiveDurationSec);

    if (transitionFx.fxStyle === 'glitch_morph') {
      // Foreground cards & text fracture smoothly into closing glitch morph
      for (const el of cloned) {
        if (el.zIndex !== undefined && el.zIndex >= 14 && (el as any).role !== 'fx_overlay') {
          el.animation = {
            ...(el.animation || {}),
            exit: { type: 'glitch_out', duration: transDur, easing: 'easeInQuad' },
          };
        }
      }
      // Cyan/crimson shard fracture wipe bar
      const shardId = `${idPrefix}fx_trans_glitch_${scene.sceneId}`;
      cloned.push({
        id: shardId,
        type: 'shape',
        shapeKind: 'rectangle',
        name: 'AI Transition: Glitch Morph Shard Wash',
        x: 0,
        y: 0,
        width: canvasW,
        height: canvasH,
        coordinateSpace: 'px',
        opacity: 0,
        zIndex: 25,
        startTime: transStartAbs,
        duration: round3(transDur + 0.04),
        ...({
          role: 'fx_overlay',
          background: `repeating-linear-gradient(90deg, ${hexToRgba('#00B4D8', 0.34)} 0px, ${hexToRgba(
            '#00B4D8',
            0.34
          )} 24px, ${hexToRgba('#E11D48', 0.24)} 24px, ${hexToRgba('#E11D48', 0.24)} 36px, transparent 36px, transparent 64px)`,
        } as Record<string, unknown>),
        keyframes: [
          { id: `${shardId}_0`, time: transStartAbs, properties: { opacity: 0, dx: -40 } },
          { id: `${shardId}_1`, time: round3(transStartAbs + transDur * 0.55), properties: { opacity: 0.72, dx: 22 }, easing: 'easeOutCubic' },
          { id: `${shardId}_2`, time: transEndAbs, properties: { opacity: 0.38, dx: 0 }, easing: 'easeOutQuad' },
        ],
      } as MotionElement);
      keyframedElementIds.add(shardId);
    } else if (transitionFx.fxStyle === 'flash_cut') {
      // Emerald flash bloom wash (visible inside frame before cut, preserving clean ending silhouette)
      for (const el of cloned) {
        if (el.zIndex !== undefined && el.zIndex >= 14 && (el as any).role !== 'fx_overlay') {
          el.animation = {
            ...(el.animation || {}),
            exit: { type: 'zoom_out', duration: transDur, easing: 'easeInOutQuad' },
          };
        }
      }
      const flashOutId = `${idPrefix}fx_trans_flash_${scene.sceneId}`;
      cloned.push({
        id: flashOutId,
        type: 'shape',
        shapeKind: 'rectangle',
        name: `AI Transition: ${transitionFx.originalType}`,
        x: 0,
        y: 0,
        width: canvasW,
        height: canvasH,
        coordinateSpace: 'px',
        opacity: 0,
        zIndex: 25,
        startTime: transStartAbs,
        duration: round3(transDur + 0.04),
        ...({
          role: 'fx_overlay',
          background: `radial-gradient(circle, ${hexToRgba(transitionFx.accentHex, 0.78)} 0%, ${hexToRgba(
            transitionFx.accentHex,
            0.34
          )} 70%, transparent 100%)`,
        } as Record<string, unknown>),
        keyframes: [
          { id: `${flashOutId}_0`, time: transStartAbs, properties: { opacity: 0, scale: 0.92 } },
          { id: `${flashOutId}_1`, time: round3(transStartAbs + transDur * 0.65), properties: { opacity: 0.74, scale: 1.06 }, easing: 'easeOutCubic' },
          { id: `${flashOutId}_2`, time: transEndAbs, properties: { opacity: 0.42, scale: 1.1 }, easing: 'easeOutQuad' },
        ],
      } as MotionElement);
      keyframedElementIds.add(flashOutId);
    } else if (transitionFx.fxStyle === 'zoom_pullback') {
      // Expanding isometric rack cluster perimeter frame during camera zoom-out pullback
      const expandId = `${idPrefix}fx_trans_expand_${scene.sceneId}`;
      const frameSvg = buildClusterExpansionGridSvg(canvasW, canvasH, palette.primary, palette.accent);
      cloned.push({
        id: expandId,
        type: 'image',
        name: 'AI Transition: Rack Cluster Expansion Grid',
        src: frameSvg,
        mediaUrl: frameSvg,
        mediaFit: 'contain',
        x: 0,
        y: 0,
        width: canvasW,
        height: canvasH,
        coordinateSpace: 'px',
        opacity: 0,
        zIndex: 12,
        startTime: round3(Math.max(timeOffset, transStartAbs - 0.15)),
        duration: round3(transDur + 0.2),
        ...({ role: 'fx_overlay' } as Record<string, unknown>),
        keyframes: [
          { id: `${expandId}_0`, time: round3(transStartAbs - 0.12), properties: { opacity: 0, scale: 0.86 } },
          { id: `${expandId}_1`, time: round3(transStartAbs + transDur * 0.55), properties: { opacity: 0.92, scale: 0.98 }, easing: 'easeOutCubic' },
          { id: `${expandId}_2`, time: transEndAbs, properties: { opacity: 0.78, scale: 1.04 }, easing: 'easeOutQuad' },
        ],
      } as MotionElement);
      keyframedElementIds.add(expandId);
      for (const el of cloned) {
        if (el.id.includes('callout_') && (el as any).role !== 'fx_overlay') {
          el.animation = {
            ...(el.animation || {}),
            exit: { type: 'fade_out', duration: Math.min(0.35, transDur), easing: 'easeOutQuad' },
          };
        }
      }
    } else if (!isStandaloneScene) {
      // Graceful exit dissolve inside stitched master sequence
      for (const el of cloned) {
        if ((el as any).role !== 'canvas_backdrop' && (el as any).role !== 'fx_overlay' && el.zIndex !== 0) {
          el.animation = {
            ...(el.animation || {}),
            exit: { type: 'fade_out', duration: Math.min(0.35, transDur), easing: 'easeInOutQuad' },
          };
        }
      }
    }

    const report: SceneMotionReport = {
      sceneId: scene.sceneId,
      sceneNumber: scene.sceneNumber,
      cameraTrajectorySummary,
      cameraStartScale: cameraRig.startScale ?? 1,
      cameraEndScale: cameraRig.endScale ?? 1,
      cameraStartXPercent: cameraRig.startXPercent ?? 0,
      cameraEndXPercent: cameraRig.endXPercent ?? 0,
      cameraStartYPercent: cameraRig.startYPercent ?? 0,
      cameraEndYPercent: cameraRig.endYPercent ?? 0,
      keyframedElementIds: Array.from(keyframedElementIds),
      syncedAudioCueTimesSec: audioCues.map((c) => c.timeSec),
      transitionFx,
      continuousEffectsApplied: Array.from(continuousEffectsApplied),
      antiBlackOpeningApplied,
    };

    return {
      cameraRig,
      transitionFx,
      elements: cloned,
      report,
    };
  }
}

function containsMatchingWord(text: string, action: string): boolean {
  const quoted = action.match(/['"]([^'"]+)['"]/);
  if (quoted && text.toLowerCase().includes(quoted[1].toLowerCase())) {
    return true;
  }
  const cleanTokens = text
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((t) => t.length >= 3);
  return cleanTokens.some((tok) => action.toLowerCase().includes(tok));
}
