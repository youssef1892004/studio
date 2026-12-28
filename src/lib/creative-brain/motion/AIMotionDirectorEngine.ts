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
  const durationSec = clamp(Number(scene.transitionToNext?.durationSec) || 0.45, 0.25, 1.0);

  let fxStyle: TransitionFxStyle = 'crossfade';
  if (/\b(glitch|fracture|shard)\b/i.test(combined)) {
    fxStyle = 'glitch_morph';
  } else if (/\b(fade\s*to\s*black|fades\s*to\s*black)\b/i.test(combined)) {
    fxStyle = 'fade_to_black';
  } else if (/\b(iris|converg|collapses\s*into)\b/i.test(combined)) {
    fxStyle = 'iris_portal';
  } else if (/\b(thermal|overheat|heat\s*glow|match\s*cut|light\s*burst|flares?)\b/i.test(combined)) {
    fxStyle = 'light_burst';
  } else if (/\b(glow|bloom|energy|cyan|coolant|liquid|fog|expand|horizon|cloud)\b/i.test(combined)) {
    fxStyle = 'glow_bloom';
  } else if (/\b(flash\s*cut|flash)\b/i.test(combined)) {
    fxStyle = 'flash_cut';
  } else if (/\b(zoom\s*out|pull\s*back|pullback)\b/i.test(combined)) {
    fxStyle = 'zoom_pullback';
  } else if (/\b(grid|wipe|sweep)\b/i.test(combined)) {
    fxStyle = 'grid_wipe';
  }

  const accentHex =
    fxStyle === 'glitch_morph'
      ? '#EF4444'
      : fxStyle === 'light_burst'
        ? /\b(red|crimson|heat|thermal|overheat|orange)\b/i.test(combined)
          ? '#EF4444'
          : palette.primary || '#06B6D4'
        : /\b(emerald|green)\b/i.test(combined)
          ? palette.accent || '#10B981'
          : palette.primary || '#06B6D4';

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
): { rig: CinematicCameraRig; summary: string; cameraDirectives: string[] } {
  const cam = scene.cameraMovement;
  const desc = `${cam.movementType} ${cam.motionPathDescription} ${cam.framing || ''} ${cam.cameraStyle || ''}`.toLowerCase();
  const speedCurve = cam.speedCurve || '';
  const easing = mapEasingFeelToType(speedCurve, 'easeInOutCubic');
  const directives: string[] = [];

  const isTrackingPan =
    cam.cameraStyle === 'tracking_pan' ||
    /\b(tracking|lateral\s*pan|left\s*to\s*right|panning\s*along|manifold)\b/i.test(desc);
  const isOrbital = cam.cameraStyle === 'orbital_shift' || /\b(orbit|orbital|arc|around)\b/i.test(desc);
  const isAerialPull =
    cam.cameraStyle === 'crane_aerial' ||
    cam.cameraStyle === 'dolly_pull' ||
    /\b(crane|aerial|pull-?back|pull\s*back|zoom\s*out|recede)\b/i.test(desc);
  const isHandheldTension =
    cam.cameraStyle === 'handheld_tension' || /\b(handheld|micro-?\s*shake|unstable|tension|strain)\b/i.test(desc);
  const isLockOffReveal =
    cam.cameraStyle === 'controlled_reveal' || /\b(static\s*lock-?off|controlled\s*reveal|end\s*card)\b/i.test(desc);

  let startScale = 1.0;
  let endScale = 1.22;
  let startXPercent = 0;
  let endXPercent = 0;
  let startYPercent = 0;
  let endYPercent = 0;
  let startRotateXDeg = 0;
  let endRotateXDeg = 0;
  let startRotateYDeg = 0;
  let endRotateYDeg = 0;
  let handheldAmpPx = 0;
  let handheldFreqHz = 2.2;

  const scalePairMatch = desc.match(/from\s*(\d+(?:\.\d+)?)\s*(?:scale|x)?\s*to\s*(\d+(?:\.\d+)?)\s*(?:scale|x)?/i);
  if (scalePairMatch) {
    startScale = clamp(Number(scalePairMatch[1]), 0.92, 1.32);
    endScale = clamp(Number(scalePairMatch[2]), 0.92, 1.32);
  } else if (isAerialPull) {
    startScale = 1.24;
    endScale = 1.03;
    startYPercent = 3.0;
    endYPercent = -3.2;
    startRotateXDeg = Number(cam.perspectiveTiltDeg ?? 4.2);
    endRotateXDeg = 0.6;
    directives.push('camera:crane_aerial_sweep');
  } else if (isLockOffReveal) {
    startScale = 1.0;
    endScale = 1.06;
    startRotateXDeg = Number(cam.perspectiveTiltDeg ?? 1.0);
    endRotateXDeg = 0;
    directives.push('camera:controlled_reveal');
  } else if (isHandheldTension) {
    startScale = 1.04;
    endScale = 1.22;
    endXPercent = /right/i.test(desc) ? 2.8 : -2.8;
    handheldAmpPx = cam.intensity === 'dynamic' ? 3.2 : 2.6;
    handheldFreqHz = 2.6;
    directives.push('camera:macro_handheld_tension');
  } else if (isOrbital) {
    startScale = 1.02;
    endScale = 1.18;
    startRotateYDeg = -4.2;
    endRotateYDeg = 2.4;
    startRotateXDeg = 1.8;
    endRotateXDeg = 0;
    startXPercent = -2.5;
    endXPercent = 2.0;
    directives.push('camera:orbital_shift');
  } else if (isTrackingPan) {
    startScale = 1.08;
    endScale = 1.20;
    startXPercent = /\bright\s*to\s*left\b/i.test(desc) ? 4.2 : -4.2;
    endXPercent = /\bright\s*to\s*left\b/i.test(desc) ? -4.2 : 4.2;
    startYPercent = 1.2;
    endYPercent = -1.0;
    directives.push('camera:tracking_pan');
  } else {
    // Enterprise data-center / hardware dolly push-in
    startScale = 1.0;
    endScale = cam.intensity === 'dynamic' ? 1.26 : 1.24;
    startRotateXDeg = Number(cam.perspectiveTiltDeg ?? 2.0);
    endRotateXDeg = 0;
    directives.push('camera:dolly_push');
  }

  // Explicit directional modifiers when not already overridden cleanly
  const driftLeftMatch = desc.match(/(\d+(?:\.\d+)?)\s*%\s*left|drift(?:ing|s)?\s*(\d+(?:\.\d+)?)\s*%\s*left/i);
  const driftRightMatch = desc.match(/(\d+(?:\.\d+)?)\s*%\s*right|drift(?:ing|s)?\s*(\d+(?:\.\d+)?)\s*%\s*right/i);
  if (driftLeftMatch) {
    endXPercent = -clamp(Number(driftLeftMatch[1] || driftLeftMatch[2] || 3.0), 1.5, 4.8);
  } else if (driftRightMatch) {
    endXPercent = clamp(Number(driftRightMatch[1] || driftRightMatch[2] || 3.0), 1.5, 4.8);
  } else if (endXPercent === 0 && /lateral\s*drift|tracking|pan/i.test(desc)) {
    endXPercent = /right/i.test(desc) ? 3.0 : -3.0;
  }
  if (/vertical rise|rises|rising slightly/i.test(desc) && endYPercent === 0) {
    const risePct = desc.match(/rises?\s*(\d+(?:\.\d+)?)\s*%/i);
    startYPercent = 1.0;
    endYPercent = -clamp(risePct ? Number(risePct[1]) * 0.4 : 2.2, 1.4, 3.6);
  }

  const beats = scene.animationInstructions?.timingBeats || [];
  const segments: CameraRigSegment[] = [];
  const mainEndRel =
    transitionFx.fxStyle === 'zoom_pullback'
      ? Math.max(effectiveDurationSec * 0.65, effectiveDurationSec - transitionFx.durationSec - 0.15)
      : effectiveDurationSec;

  const isLockedHoldThenSnap = /initial\s*hold|hold|locked/i.test(`${desc} ${speedCurve}`) && /push|snap|rise/i.test(`${desc} ${beats.map((b) => b.action).join(' ')}`);
  if (isLockedHoldThenSnap && !isLockOffReveal) {
    const camBeat = beats.find((b) => /camera/i.test(b.target) && b.offsetSec >= 0.25);
    const holdEnd = clamp(camBeat ? camBeat.offsetSec : 0.45, 0.25, Math.min(1.2, mainEndRel * 0.3));
    segments.push(
      {
        startSec: round3(timeOffset),
        endSec: round3(timeOffset + holdEnd),
        startScale,
        endScale: round3(startScale + (endScale - startScale) * 0.08),
        startXPercent,
        endXPercent: round3(startXPercent + (endXPercent - startXPercent) * 0.08),
        startYPercent,
        endYPercent: round3(startYPercent + (endYPercent - startYPercent) * 0.08),
        startRotateXDeg,
        endRotateXDeg: round3(startRotateXDeg + (endRotateXDeg - startRotateXDeg) * 0.1),
        startRotateYDeg,
        endRotateYDeg: round3(startRotateYDeg + (endRotateYDeg - startRotateYDeg) * 0.1),
        easing: 'linear',
      },
      {
        startSec: round3(timeOffset + holdEnd),
        endSec: round3(timeOffset + mainEndRel),
        startScale: round3(startScale + (endScale - startScale) * 0.08),
        endScale,
        startXPercent: round3(startXPercent + (endXPercent - startXPercent) * 0.08),
        endXPercent,
        startYPercent: round3(startYPercent + (endYPercent - startYPercent) * 0.08),
        endYPercent,
        startRotateXDeg: round3(startRotateXDeg + (endRotateXDeg - startRotateXDeg) * 0.1),
        endRotateXDeg,
        startRotateYDeg: round3(startRotateYDeg + (endRotateYDeg - startRotateYDeg) * 0.1),
        endRotateYDeg,
        easing,
      }
    );
  } else {
    segments.push({
      startSec: round3(timeOffset),
      endSec: round3(timeOffset + mainEndRel),
      startScale,
      endScale,
      startXPercent,
      endXPercent,
      startYPercent,
      endYPercent,
      startRotateXDeg,
      endRotateXDeg,
      startRotateYDeg,
      endRotateYDeg,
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
      startRotateXDeg: endRotateXDeg,
      endRotateXDeg: 0,
      startRotateYDeg: endRotateYDeg,
      endRotateYDeg: 0,
      easing: 'easeOutCubic',
    });
  }

  // Construct audio + beat synced micro-pulses
  const pulses: CameraPulseBeat[] = [];
  for (const beat of beats) {
    const txt = `${beat.target} ${beat.action}`.toLowerCase();
    const isGlitchImpact = /error|glitch|flash|rack|scramble|snap|flex|overload/i.test(txt);
    const isMetricPulse = /pulse|bloom|overshoot|380ms|metric|elastic|glow\s*pulse|explosion|surge/i.test(txt);

    if (isGlitchImpact && beat.offsetSec >= 0.2 && beat.offsetSec < effectiveDurationSec - 0.2) {
      pulses.push({
        startSec: round3(timeOffset + beat.offsetSec),
        durationSec: clamp(beat.durationSec || 0.4, 0.22, 0.65),
        scaleDelta: 0.028,
        jitterPx: 7.5,
        easing: 'easeOutCubic',
      });
    } else if (isMetricPulse && beat.offsetSec >= 0.4 && beat.offsetSec < effectiveDurationSec - 0.25) {
      pulses.push({
        startSec: round3(timeOffset + beat.offsetSec),
        durationSec: clamp(beat.durationSec || 0.6, 0.35, 0.85),
        scaleDelta: 0.028,
        xDeltaPercent: -0.45,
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
        scaleDelta: 0.024,
        easing: 'easeOutBack',
      });
    }
  }

  const rig: CinematicCameraRig = {
    enabled: true,
    startScale,
    endScale: transitionFx.fxStyle === 'zoom_pullback' ? 0.96 : endScale,
    startXPercent,
    endXPercent,
    startYPercent,
    endYPercent,
    startRotateXDeg,
    endRotateXDeg,
    startRotateYDeg,
    endRotateYDeg,
    perspectivePx: 1350,
    handheldAmpPx: handheldAmpPx > 0 ? handheldAmpPx : undefined,
    handheldFreqHz: handheldAmpPx > 0 ? handheldFreqHz : undefined,
    easing,
    originXPercent: /left/i.test(desc) ? 45 : /right/i.test(desc) ? 55 : 50,
    originYPercent: 48,
    parallaxByLayer: true,
    segments,
    pulses,
  };

  const summary = `${cam.movementType} [scale ${startScale.toFixed(2)}->${(rig.endScale ?? endScale).toFixed(2)}, dx ${startXPercent}%->${endXPercent}%, dy ${startYPercent}%->${endYPercent}%, tiltX ${startRotateXDeg}->${endRotateXDeg}, orbitY ${startRotateYDeg}->${endRotateYDeg}, hh=${handheldAmpPx}px, pulses=${pulses.length}]`;
  return { rig, summary, cameraDirectives: directives };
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

function detectUnsupportedMotionInstructions(scene: CreativeScenePlan): Array<{
  source: string;
  instruction: string;
  reason: string;
}> {
  const unsupported: Array<{ source: string; instruction: string; reason: string }> = [];
  const checks: Array<{ source: string; text: string }> = [
    { source: 'visualConcept', text: scene.visualConcept || '' },
    { source: 'environmentSetting', text: scene.artDirection?.environmentSetting || '' },
    { source: 'motionPathDescription', text: scene.cameraMovement?.motionPathDescription || '' },
    { source: 'choreographyConcept', text: scene.animationInstructions?.choreographyConcept || '' },
    ...(scene.layeringAndDepth?.layers || []).map((l) => ({
      source: `layer:${l.layerName}`,
      text: `${l.treatment} ${l.layerRole}`,
    })),
  ];

  const seen = new Set<string>();
  for (const entry of checks) {
    if (
      /metal\s*casing\s*(?:bending|flexing)|chassis\s*flexing|3d\s*mesh\s*deform/i.test(entry.text) &&
      !seen.has('mesh_flex')
    ) {
      seen.add('mesh_flex');
      unsupported.push({
        source: entry.source,
        instruction: entry.text.slice(0, 140),
        reason:
          '2D/2.5D Remotion canvas cannot bend physical 3D metal geometry in-mesh; approximated using keyframed micro-scale/shear tension + pulsing circuitry.',
      });
    }
    if (
      /refractive\s*distortion|optical\s*refraction\s*shader/i.test(entry.text) &&
      !seen.has('refraction_shader')
    ) {
      seen.add('refraction_shader');
      unsupported.push({
        source: entry.source,
        instruction: entry.text.slice(0, 140),
        reason:
          'Pixel-displacement refraction shaders are unsupported by WebCodecs DOM rasterizer; represented with animated additive heat-shimmer bands.',
      });
    }
    if (/360\s*(?:deg|degree)?\s*orbit|full\s*3d\s*fly/i.test(entry.text) && !seen.has('orbit_360')) {
      seen.add('orbit_360');
      unsupported.push({
        source: entry.source,
        instruction: entry.text.slice(0, 140),
        reason:
          'Full 360-degree 3D camera geometry rotation is unsupported; executed via perspective tilt + lateral multi-plane orbital parallax.',
      });
    }
  }
  return unsupported;
}

function depthToZAndParallax(depth: string): { zIndex: number; depthFactor: number } {
  switch (depth) {
    case 'background':
      return { zIndex: 4, depthFactor: 0.9 };
    case 'midground':
      return { zIndex: 7, depthFactor: 1.28 };
    case 'foreground':
      return { zIndex: 11, depthFactor: 1.62 };
    case 'overlay':
    default:
      return { zIndex: 12, depthFactor: 1.72 };
  }
}

function computeProceduralFxBand(
  elements: MotionElement[],
  canvasW: number,
  canvasH: number,
  fxKind: string
): { x: number; y: number; width: number; height: number; opacityCap: number } {
  // Brand logo stage & underline sweep are self-positioned around the logo/CTA lockup
  if (fxKind === 'logo_reveal_stage' || fxKind === 'kinetic_underline_sweep') {
    return { x: 0, y: 0, width: canvasW, height: canvasH, opacityCap: 0.88 };
  }

  // Locate headline / subtext / wordmark vertical bands so bright procedural lines never cross copy
  const textEls = elements.filter(
    (e) =>
      e.type === 'text' &&
      (e.id.includes('headline_') || e.id.includes('subtext_') || e.id.includes('brand_wordmark_'))
  );
  if (textEls.length === 0) {
    return { x: 0, y: 0, width: canvasW, height: canvasH, opacityCap: 0.34 };
  }

  let textMinY = canvasH;
  let textMaxY = 0;
  for (const t of textEls) {
    const ty = Number(t.y) || 0;
    const th = Number(t.height) || 80;
    textMinY = Math.min(textMinY, ty);
    textMaxY = Math.max(textMaxY, ty + th);
  }

  const pad = Math.round(canvasH * 0.03);
  const aboveH = Math.max(0, textMinY - pad);
  const belowY = Math.min(canvasH, textMaxY + pad);
  const belowH = Math.max(0, canvasH - belowY);

  // If there is a clear non-text band >= 36% of canvas height, confine streaks to that clean band
  if (aboveH >= canvasH * 0.36 && aboveH >= belowH) {
    return { x: 0, y: 0, width: canvasW, height: Math.round(aboveH), opacityCap: 0.28 };
  }
  if (belowH >= canvasH * 0.36) {
    return { x: 0, y: Math.round(belowY), width: canvasW, height: Math.round(belowH), opacityCap: 0.28 };
  }

  // Otherwise keep full-bleed ambient atmosphere strictly subtle behind typography
  return { x: 0, y: 0, width: canvasW, height: canvasH, opacityCap: 0.18 };
}

function buildProceduralFxLayers(params: {
  scene: CreativeScenePlan;
  palette: CreativeColorPaletteSpec;
  elements: MotionElement[];
  canvasW: number;
  canvasH: number;
  timeOffset: number;
  effectiveDurationSec: number;
  idPrefix: string;
  isErrorScene: boolean;
}): { fxElements: MotionElement[]; appliedDirectives: string[]; effectNames: string[] } {
  const { scene, palette, elements, canvasW, canvasH, timeOffset, effectiveDurationSec, idPrefix, isErrorScene } = params;
  const fxElements: MotionElement[] = [];
  const appliedDirectives: string[] = [];
  const effectNames: string[] = [];

  const isBrandReveal =
    scene.artDirection?.compositionRole === 'brand_reveal' ||
    /\b(brand\s*reveal|end\s*card|ghaymah\s*logo|logo\s*reveal)\b/i.test(
      `${scene.title} ${scene.narrativeRole} ${scene.visualConcept}`
    );

  const explicitPrimitives = scene.animationInstructions?.motionPrimitives;
  if (Array.isArray(explicitPrimitives) && explicitPrimitives.length > 0) {
    const filteredPrims = explicitPrimitives
      .filter((d) => !(isBrandReveal && d.primitive === 'particle_field'))
      .slice(0, 2);
    const hasHardwareContext = /\b(pcb|processor|cpu|gpu|chip|circuit|server|rack|hardware|motherboard|silicon)\b/i.test(
      `${scene.title} ${scene.visualConcept} ${scene.artDirection?.environmentSetting || ''}`
    );
    filteredPrims.forEach((dir, idx) => {
      const { zIndex, depthFactor } = depthToZAndParallax(dir.layerDepth);
      const startOffset = clamp(Number(dir.startSec) || 0, 0, Math.max(0, effectiveDurationSec - 0.5));
      const endOffset = dir.endSec !== undefined
        ? clamp(Number(dir.endSec), startOffset + 0.4, effectiveDurationSec)
        : effectiveDurationSec;
      const elId = `${idPrefix}fx_prim_${scene.sceneId}_${idx}_${dir.primitive}`;
      const isNonHardwarePulse =
        dir.primitive === 'heat_stress_pulse' &&
        !hasHardwareContext &&
        !/\b(pcb|processor|cpu|gpu|chip|circuit|thermal)\b/i.test(dir.description || '');
      const band = computeProceduralFxBand(elements, canvasW, canvasH, dir.primitive);
      const rawInt = Number(dir.intensity ?? 0.65);
      const normInt = clamp(rawInt > 1.5 ? rawInt / 10 : rawInt, 0.15, 1.0);
      const baseOp = dir.primitive === 'volumetric_light_rays' ? 0.26 : 0.42;
      fxElements.push({
        id: elId,
        type: 'procedural_fx',
        name: `Motion Primitive: ${dir.primitive}`,
        groupId: 'background',
        x: band.x,
        y: band.y,
        width: band.width,
        height: band.height,
        coordinateSpace: 'px',
        opacity: Number(Math.min(baseOp, band.opacityCap).toFixed(3)),
        zIndex: Math.min(zIndex, 6),
        startTime: round3(timeOffset + startOffset),
        duration: round3(endOffset - startOffset),
        mixBlendMode: 'screen',
        depthFactor,
        fxKind: dir.primitive,
        fxConfig: {
          seedId: `${scene.sceneId}_${idx}_${dir.primitive}`,
          intensity: normInt,
          direction: dir.direction || 'upward',
          primaryColor: dir.primaryColor || palette.primary,
          secondaryColor: dir.secondaryColor || palette.secondary,
          accentColor: palette.accent,
          ...(isNonHardwarePulse ? { variant: 'radial_tension_pulse' } : {}),
        },
        fillColor: dir.primaryColor || palette.primary,
        strokeColor: dir.secondaryColor || palette.secondary,
        highlightColor: palette.accent,
      });
      appliedDirectives.push(`primitive:${dir.primitive}@${dir.layerDepth}`);
      effectNames.push(dir.primitive);
    });
    return { fxElements, appliedDirectives, effectNames };
  }

  // Infer strictly targeted, non-cluttered procedural motion layers (max 2 per scene, ZERO confetti fallbacks)
  const semanticHay = [
    scene.title,
    scene.narrativeRole,
    scene.visualConcept,
    scene.artDirection?.environmentSetting,
    scene.artDirection?.visualMetaphor,
    scene.artDirection?.compositionRole,
    scene.animationInstructions?.choreographyConcept,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  const pushLayer = (spec: {
    suffix: string;
    fxKind: string;
    zIndex: number;
    depthFactor: number;
    opacity?: number;
    fxConfig?: Record<string, any>;
    directiveLabel: string;
  }) => {
    if (fxElements.length >= 2) return;
    const id = `${idPrefix}fx_${spec.suffix}_${scene.sceneId}`;
    const band = computeProceduralFxBand(elements, canvasW, canvasH, spec.fxKind);
    fxElements.push({
      id,
      type: 'procedural_fx',
      name: `AI Motion: ${spec.fxKind}`,
      x: band.x,
      y: band.y,
      width: band.width,
      height: band.height,
      coordinateSpace: 'px',
      opacity: Number(Math.min(spec.opacity ?? 0.42, band.opacityCap).toFixed(3)),
      zIndex: spec.fxKind === 'kinetic_underline_sweep' ? spec.zIndex : Math.min(spec.zIndex, 6),
      startTime: round3(timeOffset),
      duration: effectiveDurationSec,
      mixBlendMode: 'screen',
      depthFactor: spec.depthFactor,
      fxKind: spec.fxKind,
      fxConfig: {
        seedId: `${scene.sceneId}_${spec.suffix}`,
        primaryColor: palette.primary,
        secondaryColor: palette.secondary,
        accentColor: palette.accent,
        intensity: 0.75,
        ...(spec.fxConfig || {}),
      },
      fillColor: palette.primary,
      strokeColor: palette.secondary,
      highlightColor: palette.accent,
    });
    appliedDirectives.push(spec.directiveLabel);
    effectNames.push(spec.fxKind);
  };

  const hasStormTransform = /\b(chaos|storm|shards|coalesc|turn\s+chaos|chaos\s+to\s+clarity)\b/i.test(semanticHay);
  const hasHeatOverload =
    !hasStormTransform &&
    /\b(heat\s*(ripple|distortion|indicator|buildup)?|thermal|overheat|pcb|processor|cpu|gpu|chip|circuit)\b/i.test(
      semanticHay
    );
  const hasCoolantStreams =
    !hasHeatOverload &&
    !hasStormTransform &&
    /\b(liquid[- ]cool|coolant|manifold|laminar|cooling\s+and\s+performance)\b/i.test(semanticHay);
  const hasCityExpansion =
    !hasHeatOverload &&
    !hasStormTransform &&
    !hasCoolantStreams &&
    /\b(connected\s+cloud|cloud\s*city|aerial|horizon|network\s+nodes|data\s+packets|connected\s+horizon|expand\w*)\b/i.test(semanticHay);
  const hasServerHallLights =
    !hasHeatOverload &&
    !hasStormTransform &&
    !hasCoolantStreams &&
    !hasCityExpansion &&
    /\b(server\s*(hall|cabinet|rack|aisle|corridor|infrastructure)|corridor|data\s*center|datacenter)\b/i.test(semanticHay);

  if (isBrandReveal) {
    pushLayer({
      suffix: 'logo_stage',
      fxKind: 'logo_reveal_stage',
      zIndex: 6,
      depthFactor: 0.35,
      opacity: 0.9,
      directiveLabel: 'semantic:logo_reveal_stage(brand)',
    });
    if ((scene.textAndTypography?.calloutElements?.length || 0) > 0 || scene.textAndTypography?.subtext?.text) {
      pushLayer({
        suffix: 'cta_underline',
        fxKind: 'kinetic_underline_sweep',
        zIndex: 12,
        depthFactor: 0,
        opacity: 0.88,
        fxConfig: { delaySec: Math.max(0.8, Math.min(1.8, effectiveDurationSec * 0.25)) },
        directiveLabel: 'semantic:kinetic_underline_sweep(overlay)',
      });
    }
    return { fxElements, appliedDirectives, effectNames };
  }

  if (hasHeatOverload) {
    pushLayer({
      suffix: 'heat_stress',
      fxKind: 'heat_stress_pulse',
      zIndex: 7,
      depthFactor: 1.28,
      opacity: 0.88,
      fxConfig: { stressColor: '#EF4444', amberColor: '#F59E0B', intensity: 1.05 },
      directiveLabel: 'semantic:heat_stress_pulse(midground)',
    });
  } else if (hasStormTransform) {
    pushLayer({
      suffix: 'storm_transform',
      fxKind: 'energy_storm_transform',
      zIndex: 7,
      depthFactor: 1.26,
      opacity: 0.92,
      directiveLabel: 'semantic:energy_storm_transform(midground)',
    });
  } else if (hasCoolantStreams) {
    pushLayer({
      suffix: 'coolant_streams',
      fxKind: 'data_streams',
      zIndex: 7,
      depthFactor: 1.32,
      opacity: 0.9,
      directiveLabel: 'semantic:data_streams(midground)',
    });
  } else if (hasCityExpansion) {
    pushLayer({
      suffix: 'network_expand',
      fxKind: 'network_expansion',
      zIndex: 7,
      depthFactor: 1.25,
      opacity: 0.9,
      directiveLabel: 'semantic:network_expansion(midground)',
    });
  } else if (hasServerHallLights) {
    pushLayer({
      suffix: 'rack_lights',
      fxKind: 'server_rack_lights',
      zIndex: 7,
      depthFactor: 1.28,
      opacity: 0.9,
      directiveLabel: 'semantic:server_rack_lights(midground)',
    });
    if (/\b(volumetric|light\s*ray|ray|god\s*ray)\b/i.test(semanticHay)) {
      pushLayer({
        suffix: 'light_rays',
        fxKind: 'volumetric_light_rays',
        zIndex: 10,
        depthFactor: 1.45,
        opacity: 0.48,
        directiveLabel: 'semantic:volumetric_light_rays(foreground)',
      });
    }
  }

  return { fxElements, appliedDirectives, effectNames };
}

export class AIMotionDirectorEngine {
  /**
   * Directs scene-level camera motion, multi-plane procedural visual motion layers,
   * keyframe choreography, beat-synced continuous ambiance, and transition FX.
   */
  public static directScene(
    params: DirectSceneMotionParams & {
      prevScene?: CreativeScenePlan;
      nextScene?: CreativeScenePlan;
      isFinalScene?: boolean;
    }
  ): AIMotionDirectorResult {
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
      isFinalScene,
    } = params;
    const isOpeningScene = scene.sceneNumber === 1;

    const cloned = structuredClone(elements);
    const beats = scene.animationInstructions?.timingBeats || [];
    const contNotes = (scene.animationInstructions?.continuousMotionNotes || '').toLowerCase();
    const layerSummary = (scene.layeringAndDepth?.layers || [])
      .map((l) => `${l.layerName} ${l.treatment} ${l.blendOrOpacityNote || ''}`)
      .join(' ')
      .toLowerCase();

    const audioCues = extractAudioSyncCues(scene, effectiveDurationSec);
    const transitionFx = resolveTransitionFxSpec(scene, palette);
    const {
      rig: cameraRig,
      summary: cameraTrajectorySummary,
      cameraDirectives,
    } = buildSceneCameraRig(scene, effectiveDurationSec, timeOffset, audioCues, transitionFx);
    const executedDirectives: string[] = [...cameraDirectives];
    const unsupportedMotionInstructions = detectUnsupportedMotionInstructions(scene);

    const isRtl =
      /[\u0600-\u06FF]/.test(`${scene.title || ''} ${scene.textAndTypography?.headline?.text || ''}`) ||
      cloned.some((e) => /[\u0600-\u06FF]/.test(`${e.text || ''} ${e.content || ''}`));

    const keyframedElementIds = new Set<string>();
    const continuousEffectsApplied = new Set<string>();
    let antiBlackOpeningApplied = false;

    const glitchBeatTimesAbs = beats
      .filter((b) => /glitch|scramble|error|flash/i.test(`${b.target} ${b.action}`))
      .map((b) => round3(timeOffset + clamp(b.offsetSec, 0.2, effectiveDurationSec - 0.3)));

    const isRackFlexScene = /flex|bending|pressure/i.test(
      `${scene.visualConcept} ${beatSummaryOrEmpty(beats)}`
    );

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

      // Avoid double-zooming elements when scene cameraRig already drives parallax & camera scale,
      // except when an element carries an explicit crop/focusRegion zoom that requires panZoom parity.
      if (cameraRig.enabled && (el as any).panZoom && !(el as any).crop && !(el as any).preservePanZoom) {
        delete (el as any).panZoom;
      }

      // A. Zero Black Opening Gap Guarantee on base & establishing elements
      if (id.startsWith(`${idPrefix}backdrop_`)) {
        (el as any).role = 'canvas_backdrop';
        el.animation = undefined;
        el.opacity = 1;
        antiBlackOpeningApplied = true;
      }

      if (id.startsWith(`${idPrefix}scrim_`) || id.startsWith(`${idPrefix}zone_scrim_`)) {
        (el as any).role = 'canvas_backdrop';
      }

      if (id.startsWith(`${idPrefix}broll_media_`) || id.startsWith(`${idPrefix}motion_vid_`) || (id.startsWith(`${idPrefix}zone_`) && el.type === 'video')) {
        el.startTime = round3(timeOffset);
        el.duration = effectiveDurationSec;
        el.animation = isOpeningScene
          ? undefined
          : {
              entrance: {
                type: 'fade_in',
                startTime: 0,
                duration: 0.45,
                easing: 'easeOutCubic',
                initialOpacity: 0.72,
              },
            };
        antiBlackOpeningApplied = true;
        if (el.type === 'video') {
          executedDirectives.push(`video_layer:${id}`);
        }
        continue;
      }

      // A2. Choreographed Brand Logo Hero Reveal & Glow Pulse
      const isLogo =
        (el as any).role === 'brand_logo_hero' ||
        (el.type === 'image' && /logo|شعار|brand_logo/i.test(`${el.name || ''} ${el.slotId || ''}`));
      if (isLogo) {
        (el as any).role = 'brand_logo_hero';
        const logoBeat = beats.find((b) => /logo/i.test(`${b.target} ${b.action}`));
        const revealOffset = isOpeningScene
          ? 0
          : clamp(logoBeat ? Math.min(logoBeat.offsetSec, 0.9) : 0.25, 0, Math.max(0, effectiveDurationSec - 0.8));
        el.startTime = round3(timeOffset + revealOffset);
        el.duration = round3(Math.max(0.6, effectiveDurationSec - revealOffset));
        el.springConfig = { stiffness: 190, damping: 18, mass: 1 };
        el.animation = {
          entrance: {
            type: /accretion|particle|materialize/i.test(logoBeat?.action || '') ? 'overshoot_in' : 'pop_in',
            startTime: 0,
            duration: clamp(logoBeat?.durationSec || 0.72, 0.45, 1.25),
            easing: 'spring',
            scaleStart: 0.84,
            initialOpacity: isOpeningScene ? 0.92 : 0.15,
          },
        };
        const glowPulseBeat = beats.find((b) => /glow\s*pulse|focus/i.test(`${b.target} ${b.action}`));
        const pulseStart = round3(timeOffset + clamp(glowPulseBeat?.offsetSec ?? revealOffset + 0.85, 0.6, Math.max(0.8, effectiveDurationSec - 0.9)));
        appendKeyframes(el, [
          { id: `${id}_logo_p0`, time: pulseStart, composeMode: 'delta', properties: { scaleMultiplier: 1.0, opacityMultiplier: 0.98 } },
          { id: `${id}_logo_p1`, time: round3(pulseStart + 0.55), composeMode: 'delta', properties: { scaleMultiplier: 1.06, opacityMultiplier: 1.0 }, easing: 'spring' },
          { id: `${id}_logo_p2`, time: round3(pulseStart + 1.25), composeMode: 'delta', properties: { scaleMultiplier: 1.0, opacityMultiplier: 1.0 }, easing: 'easeInOutCubic' },
        ]);
        keyframedElementIds.add(id);
        executedDirectives.push('subject:brand_logo_materialization_and_glow_pulse');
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
              duration: clamp(openBeat?.durationSec || 0.5, 0.3, 0.85),
              easing: mapEasingFeelToType(openBeat?.easingFeel, 'easeOutExpo'),
              initialOpacity: isOpeningScene
                ? 1.0
                : /30%|from 30/i.test(scene.animationInstructions?.choreographyConcept || '')
                  ? 0.35
                  : 0.48,
              ...(expands ? { scaleStart: 0.95 } : {}),
            },
          };
          antiBlackOpeningApplied = true;
        }

        // Physical pressure rack-flex tension keyframes on Scene 2 style plates
        if (el.type === 'image' && isRackFlexScene) {
          const flexBeat = beats.find((b) => /flex|snap|rack/i.test(`${b.target} ${b.action}`));
          const fT = round3(timeOffset + clamp(flexBeat?.offsetSec ?? 0.2, 0.1, effectiveDurationSec - 1.2));
          appendKeyframes(el, [
            { id: `${id}_flx0`, time: fT, properties: { scaleX: 1.0, scaleY: 1.0, dx: 0 } },
            { id: `${id}_flx1`, time: round3(fT + 0.28), properties: { scaleX: 0.985, scaleY: 1.015, dx: -10 }, easing: 'easeOutBack' },
            { id: `${id}_flx2`, time: round3(fT + 0.85), properties: { scaleX: 1.008, scaleY: 0.994, dx: 6 }, easing: 'easeInOutQuad' },
            { id: `${id}_flx3`, time: round3(Math.min(timeOffset + effectiveDurationSec - 0.15, fT + 2.2)), properties: { scaleX: 0.992, scaleY: 1.01, dx: -4 }, easing: 'easeInOutQuad' },
          ]);
          keyframedElementIds.add(id);
          executedDirectives.push('subject:rack_pressure_tension_keyframes');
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
              { id: `${id}_el0`, time: round3(pT - 0.04), composeMode: 'delta', properties: { scaleMultiplier: 1.0 } },
              { id: `${id}_el1`, time: round3(pT + 0.28), composeMode: 'delta', properties: { scaleMultiplier: 1.06 }, easing: 'spring' },
              { id: `${id}_el2`, time: round3(pT + 0.95), composeMode: 'delta', properties: { scaleMultiplier: 1.0 }, easing: 'easeOutCubic' },
            ]);
            keyframedElementIds.add(id);
          }
        }
      }

      // C. Headlines & Subtext Kinetic Typography Choreography
      if (id.startsWith(`${idPrefix}headline_`) || id.startsWith(`${idPrefix}subtext_`)) {
        const isHeadline = id.startsWith(`${idPrefix}headline_`);
        const typeBeat = beats.find(
          (b) =>
            /typewriter|types\s*['"]|cursor|mechanical linear/i.test(`${b.action} ${b.easingFeel}`) &&
            (containsMatchingWord(el.text || '', b.action) || /terminal|headline/i.test(b.target))
        );
        if (typeBeat && isHeadline && !isOpeningScene) {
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
          executedDirectives.push(`typography:typewriter_${id}`);
        } else {
          // Kinetic reveal with immediate Scene 1 opening hook visibility (t <= 0.08s, opacity >= 0.9)
          const currentType = el.animation?.entrance?.type;
          const kineticEntranceType =
            currentType && currentType !== 'fade_in' && currentType !== 'fade'
              ? currentType
              : isHeadline
                ? isRtl
                  ? 'slide_in_right'
                  : 'slide_in_up'
                : 'slide_in_up';
          if (isOpeningScene && isHeadline) {
            el.startTime = round3(timeOffset);
            el.duration = effectiveDurationSec;
          }
          el.springConfig = { stiffness: 200, damping: 22, mass: 1 };
          el.animation = {
            ...(el.animation || {}),
            entrance: {
              ...(el.animation?.entrance || {}),
              type: kineticEntranceType,
              easing: el.animation?.entrance?.easing && el.animation.entrance.easing !== 'easeOutCubic'
                ? el.animation.entrance.easing
                : isHeadline
                  ? 'easeOutExpo'
                  : 'easeOutQuint',
              duration: clamp(el.animation?.entrance?.duration || 0.52, 0.32, 0.85),
              distance: isHeadline ? 46 : 30,
              initialOpacity: isOpeningScene && isHeadline ? 0.94 : 0.0,
            },
          };
          executedDirectives.push(`typography:${kineticEntranceType}_${id}`);
        }

        // Glitch jitter / scramble keyframes on terminal headlines
        if (isHeadline && glitchBeatTimesAbs.length > 0 && (isErrorScene || /terminal/i.test(elDescriptor))) {
          for (let gi = 0; gi < glitchBeatTimesAbs.length; gi++) {
            const gt = glitchBeatTimesAbs[gi];
            appendKeyframes(el, [
              { id: `${id}_g${gi}_0`, time: round3(gt - 0.03), composeMode: 'delta', properties: { dx: 0, scaleMultiplier: 1.0 } },
              { id: `${id}_g${gi}_1`, time: round3(gt + 0.04), composeMode: 'delta', properties: { dx: -16, dy: 2, scaleMultiplier: 1.025 }, easing: 'linear' },
              { id: `${id}_g${gi}_2`, time: round3(gt + 0.11), composeMode: 'delta', properties: { dx: 13, dy: -2, scaleMultiplier: 0.99 }, easing: 'linear' },
              { id: `${id}_g${gi}_3`, time: round3(gt + 0.19), composeMode: 'delta', properties: { dx: -7, scaleMultiplier: 1.015 }, easing: 'linear' },
              { id: `${id}_g${gi}_4`, time: round3(gt + 0.30), composeMode: 'delta', properties: { dx: 0, dy: 0, scaleMultiplier: 1.0 }, easing: 'easeOutCubic' },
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

        // Metric proof pulse synced to beat + audio VO/SFX (delta-composed so entrance is never clobbered)
        const proofBeat = isHeadline
          ? beats.find(
              (b) =>
                b.offsetSec >= 0.6 &&
                /pulse|bloom|overshoot|metric/i.test(`${b.target} ${b.action} ${b.easingFeel}`) &&
                !/node|logo/i.test(b.target)
            )
          : undefined;
        if (proofBeat) {
          const pt = round3(timeOffset + proofBeat.offsetSec);
          const pd = clamp(proofBeat.durationSec || 0.6, 0.35, 0.9);
          appendKeyframes(el, [
            { id: `${id}_pr0`, time: round3(pt - 0.05), composeMode: 'delta', properties: { scaleMultiplier: 1.0 } },
            { id: `${id}_pr1`, time: round3(pt + pd * 0.34), composeMode: 'delta', properties: { scaleMultiplier: 1.08 }, easing: 'spring' },
            { id: `${id}_pr2`, time: round3(pt + pd * 0.72), composeMode: 'delta', properties: { scaleMultiplier: 0.99 }, easing: 'easeOutQuad' },
            { id: `${id}_pr3`, time: round3(pt + pd), composeMode: 'delta', properties: { scaleMultiplier: 1.0 }, easing: 'easeOutCubic' },
          ]);
          keyframedElementIds.add(id);
        }
      }

      // D. Coordinated Staggered Callout Cards, Counters & Badges (parentId + motionGroup + spring)
      if (
        id.includes('callout_card_') ||
        id.includes('callout_counter_') ||
        id.includes('callout_caption_') ||
        id.includes('callout_badge_')
      ) {
        const idxMatch = id.match(/_(\d+)_(\d+)$/) || id.match(/_(\d+)$/);
        const cardNum = idxMatch ? Number(idxMatch[idxMatch.length - 1] || 1) : 1;
        const cardIdx = Math.max(0, cardNum - 1);
        const calloutBeat = beats.find((b) =>
          /callout|counter|cost|pricing|metric|badge|url/i.test(`${b.target} ${b.action}`)
        );
        const baseStartRel = calloutBeat ? clamp(calloutBeat.offsetSec, 0.25, effectiveDurationSec - 1.0) : 0.45;
        const cardStartRel = round3(Math.min(effectiveDurationSec - 0.85, baseStartRel + cardIdx * 0.14));
        const isCounterChild = id.includes('callout_counter_');
        const isCaptionChild = id.includes('callout_caption_');
        const isCardParent = id.includes('callout_card_');
        const groupId = `${idPrefix}callout_group_${scene.sceneId}_${cardNum}`;

        if (isCounterChild || isCaptionChild) {
          const parentCardId = id
            .replace('callout_counter_', 'callout_card_')
            .replace('callout_caption_', 'callout_card_');
          const hasParentCard = cloned.some((c) => c.id === parentCardId);
          if (hasParentCard) {
            el.parentId = parentCardId;
          }
          const subOffset = isCounterChild ? 0.08 : 0.14;
          const childStartRel = round3(Math.min(effectiveDurationSec - 0.65, cardStartRel + subOffset));
          el.startTime = round3(timeOffset + childStartRel);
          el.duration = Math.max(0.5, round3(effectiveDurationSec - childStartRel));
          el.motionGroup = {
            id: groupId,
            staggerIndex: isCounterChild ? 1 : 2,
            staggerDelaySec: 0.08,
            inheritTransform: true,
          };
          el.animation = {
            ...(el.animation || {}),
            entrance: {
              type: isCounterChild ? 'pop_in' : 'fade_in',
              startTime: 0,
              duration: 0.36,
              easing: isCounterChild ? 'spring' : 'easeOutExpo',
              scaleStart: isCounterChild ? 0.9 : undefined,
            },
          };
        } else {
          const choreo = id.includes('callout_badge_')
            ? MotionPresetEngine.getBadgeChoreography('snappy')
            : MotionPresetEngine.getCardChoreography(Math.min(cardIdx, calloutTotal), 'editorial', false);
          el.startTime = round3(timeOffset + cardStartRel);
          el.duration = Math.max(0.5, round3(effectiveDurationSec - cardStartRel));
          el.springConfig = { stiffness: 210, damping: 20, mass: 1 };
          el.motionGroup = {
            id: groupId,
            staggerIndex: cardIdx,
            staggerDelaySec: 0.14,
            inheritTransform: true,
          };
          el.animation = {
            ...(el.animation || {}),
            entrance: {
              type: isCardParent ? 'slide_in_up' : (choreo.entrance?.type || 'pop_in'),
              startTime: 0,
              duration: 0.46,
              easing: 'spring',
              distance: 32,
            },
          };
        }

        if (el.type === 'counter') {
          (el as any).counterDelaySec = 0.06;
          (el as any).counterDurationSec = clamp(Math.min(1.4, (el.duration ?? 2) * 0.56), 0.7, 1.45);
          (el as any).counterEasing = 'easeOutExpo';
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
        const divAnim = MotionPresetEngine.getDividerDraw(isRtl);
        el.animation = {
          ...(el.animation || {}),
          entrance: { ...divAnim.entrance, duration: 0.6 },
        };
      }
    }

    // 2. Inject Multi-Plane Procedural Animated Scene Primitives (aware of headline/subtext bands)
    const { fxElements, appliedDirectives, effectNames } = buildProceduralFxLayers({
      scene,
      palette,
      elements: cloned,
      canvasW,
      canvasH,
      timeOffset,
      effectiveDurationSec,
      idPrefix,
      isErrorScene,
    });
    for (const fxEl of fxElements) {
      cloned.push(fxEl);
    }
    for (const d of appliedDirectives) executedDirectives.push(d);
    for (const eName of effectNames) continuousEffectsApplied.add(eName);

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

    // 2C. Proof Metric Bloom Halo synced to VO/SFX
    const bloomBeat = beats.find(
      (b) => b.offsetSec >= 0.6 && /bloom|metric\s*highlight|proof/i.test(`${b.target} ${b.action}`)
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

    // 3. Apply Closing Scene Transition Choreography & Coordinated Staggered Exits
    const transDur = Math.min(transitionFx.durationSec, Math.max(0.22, effectiveDurationSec * 0.25));
    const transStartRel = round3(Math.max(0.2, effectiveDurationSec - transDur));
    const transStartAbs = round3(timeOffset + transStartRel);
    const transEndAbs = round3(timeOffset + effectiveDurationSec);

    const isHoldOrEndCard = /hold|end\s*card|no\s*further/i.test(
      `${transitionFx.originalType} ${scene.transitionToNext?.visualBridgeDescription || ''}`
    );
    const effectiveIsFinalScene = isFinalScene === true || isHoldOrEndCard;
    // Suppress redundant full-screen fx_trans_* overlays on standalone Native Timeline scenes
    // so paired Native Timeline transitions (Layer 0 + Layer 1) own scene-to-scene cuts cleanly.
    const emitStitchedTransitionOverlays = !isStandaloneScene;

    if (transitionFx.fxStyle === 'glitch_morph') {
      for (const el of cloned) {
        if (!el.parentId && el.zIndex !== undefined && el.zIndex >= 14 && (el as any).role !== 'fx_overlay') {
          el.animation = {
            ...(el.animation || {}),
            exit: { type: 'glitch_out', duration: transDur, easing: 'easeInQuad' },
          };
        }
      }
      if (emitStitchedTransitionOverlays) {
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
      }
    } else if (
      emitStitchedTransitionOverlays &&
      (transitionFx.fxStyle === 'flash_cut' ||
        transitionFx.fxStyle === 'light_burst' ||
        transitionFx.fxStyle === 'glow_bloom')
    ) {
      const burstId = `${idPrefix}fx_trans_burst_${scene.sceneId}`;
      const isBurst = transitionFx.fxStyle === 'light_burst';
      const maxOp = isBurst ? 0.88 : 0.72;
      cloned.push({
        id: burstId,
        type: 'shape',
        shapeKind: 'circle',
        name: `AI Transition: ${transitionFx.originalType}`,
        x: 0,
        y: 0,
        width: canvasW,
        height: canvasH,
        coordinateSpace: 'px',
        opacity: 0,
        zIndex: 25,
        mixBlendMode: 'screen',
        startTime: transStartAbs,
        duration: round3(transDur + 0.04),
        ...({
          role: 'fx_overlay',
          background: `radial-gradient(circle at 50% 45%, ${hexToRgba(
            isBurst ? '#FFFFFF' : transitionFx.accentHex,
            0.9
          )} 0%, ${hexToRgba(transitionFx.accentHex, 0.42)} 52%, transparent 88%)`,
        } as Record<string, unknown>),
        keyframes: [
          { id: `${burstId}_0`, time: transStartAbs, properties: { opacity: 0, scale: 0.78 } },
          { id: `${burstId}_1`, time: round3(transStartAbs + transDur * 0.65), properties: { opacity: maxOp, scale: 1.18 }, easing: 'easeOutCubic' },
          { id: `${burstId}_2`, time: transEndAbs, properties: { opacity: maxOp * 0.58, scale: 1.32 }, easing: 'easeOutQuad' },
        ],
      } as MotionElement);
      keyframedElementIds.add(burstId);
      executedDirectives.push(`transition:${transitionFx.fxStyle}`);
    } else if (emitStitchedTransitionOverlays && transitionFx.fxStyle === 'iris_portal') {
      const irisId = `${idPrefix}fx_trans_iris_${scene.sceneId}`;
      cloned.push({
        id: irisId,
        type: 'shape',
        shapeKind: 'circle',
        name: 'AI Transition: Iris Portal Resolve',
        x: Math.round(canvasW * 0.25),
        y: Math.round(canvasH * 0.15),
        width: Math.round(canvasW * 0.5),
        height: Math.round(canvasH * 0.7),
        coordinateSpace: 'px',
        opacity: 0,
        zIndex: 25,
        mixBlendMode: 'screen',
        startTime: transStartAbs,
        duration: round3(transDur + 0.04),
        ...({
          role: 'fx_overlay',
          background: `radial-gradient(circle, ${hexToRgba('#E0F7FA', 0.92)} 0%, ${hexToRgba(palette.primary, 0.48)} 48%, transparent 78%)`,
        } as Record<string, unknown>),
        keyframes: [
          { id: `${irisId}_0`, time: transStartAbs, properties: { opacity: 0, scale: 1.55 } },
          { id: `${irisId}_1`, time: round3(transStartAbs + transDur * 0.55), properties: { opacity: 0.85, scale: 0.45 }, easing: 'easeInOutCubic' },
          { id: `${irisId}_2`, time: transEndAbs, properties: { opacity: 0.9, scale: 1.35 }, easing: 'easeOutCubic' },
        ],
      } as MotionElement);
      keyframedElementIds.add(irisId);
      executedDirectives.push('transition:iris_portal');
    } else if (emitStitchedTransitionOverlays && transitionFx.fxStyle === 'fade_to_black') {
      const fadeBlackId = `${idPrefix}fx_trans_black_${scene.sceneId}`;
      cloned.push({
        id: fadeBlackId,
        type: 'shape',
        shapeKind: 'rectangle',
        name: 'AI Transition: Closing Fade To Black',
        x: 0,
        y: 0,
        width: canvasW,
        height: canvasH,
        coordinateSpace: 'px',
        opacity: 0,
        zIndex: 26,
        fillColor: '#000000',
        backgroundColor: '#000000',
        startTime: round3(Math.max(timeOffset, transEndAbs - transDur)),
        duration: round3(transDur + 0.04),
        ...({ role: 'fx_overlay' } as Record<string, unknown>),
        keyframes: [
          { id: `${fadeBlackId}_0`, time: round3(Math.max(timeOffset, transEndAbs - transDur)), properties: { opacity: 0 } },
          { id: `${fadeBlackId}_1`, time: transEndAbs, properties: { opacity: 0.96 }, easing: 'easeInOutQuad' },
        ],
      } as MotionElement);
      keyframedElementIds.add(fadeBlackId);
      executedDirectives.push('transition:fade_to_black');
    } else if (emitStitchedTransitionOverlays && transitionFx.fxStyle === 'zoom_pullback') {
      const vignetteId = `${idPrefix}fx_trans_pullback_${scene.sceneId}`;
      cloned.push({
        id: vignetteId,
        type: 'shape',
        shapeKind: 'rectangle',
        name: 'AI Transition: Camera Pullback Vignette',
        x: 0,
        y: 0,
        width: canvasW,
        height: canvasH,
        coordinateSpace: 'px',
        opacity: 0,
        zIndex: 12,
        startTime: round3(Math.max(timeOffset, transStartAbs - 0.15)),
        duration: round3(transDur + 0.2),
        ...({
          role: 'fx_overlay',
          background: `radial-gradient(circle at 50% 50%, transparent 56%, ${hexToRgba(palette.background, 0.58)} 100%)`,
        } as Record<string, unknown>),
        keyframes: [
          { id: `${vignetteId}_0`, time: round3(transStartAbs - 0.12), properties: { opacity: 0, scale: 0.96 } },
          { id: `${vignetteId}_1`, time: round3(transStartAbs + transDur * 0.55), properties: { opacity: 0.82, scale: 1.0 }, easing: 'easeOutCubic' },
          { id: `${vignetteId}_2`, time: transEndAbs, properties: { opacity: 0.65, scale: 1.03 }, easing: 'easeOutQuad' },
        ],
      } as MotionElement);
      keyframedElementIds.add(vignetteId);
    }

    // Coordinated staggered element exits for ALL non-final scenes (including Native Timeline standalone scenes!)
    // Children with parentId inherit their parent's exit transform & opacity automatically.
    if (!effectiveIsFinalScene) {
      const exitDurBase = Math.min(0.36, Math.max(0.22, transDur));
      const directionalExit =
        transitionFx.pattern === 'slide_left'
          ? 'slide_out_left'
          : transitionFx.pattern === 'slide_right'
            ? 'slide_out_right'
            : transitionFx.pattern === 'slide_up'
              ? 'slide_out_up'
              : transitionFx.pattern === 'slide_down'
                ? 'slide_out_down'
                : 'fade_out';
      for (const el of cloned) {
        if (
          el.parentId ||
          (el as any).role === 'canvas_backdrop' ||
          (el as any).role === 'fx_overlay' ||
          el.zIndex === 0 ||
          el.id.startsWith(`${idPrefix}broll_media_`) ||
          el.id.startsWith(`${idPrefix}motion_vid_`) ||
          el.id.startsWith(`${idPrefix}scrim_`) ||
          el.id.startsWith(`${idPrefix}zone_scrim_`) ||
          el.animation?.exit
        ) {
          continue;
        }
        const elDur = Math.max(0.3, el.duration ?? effectiveDurationSec);
        const isSecondary =
          el.id.includes('subtext_') || el.id.includes('callout_') || el.type === 'badge';
        const exitLead = isSecondary ? 0.06 : 0;
        const exitStartLocal = round3(Math.max(0, elDur - exitDurBase - exitLead));
        const exitType =
          el.id.includes('headline_') || el.id.includes('subtext_') || el.id.includes('callout_')
            ? directionalExit === 'fade_out'
              ? 'slide_out_up'
              : directionalExit
            : 'fade_out';
        el.animation = {
          ...(el.animation || {}),
          exit: {
            type: exitType,
            startTime: exitStartLocal,
            duration: exitDurBase,
            easing: 'easeInCubic',
            timeSpace: 'local',
            ...(exitType.startsWith('slide_out_') ? { distance: 26 } : {}),
          },
        };
      }
      executedDirectives.push(`exit:coordinated_stagger_${directionalExit}`);
    }

    const motionRichnessScore = Math.min(
      100,
      Math.round(
        22 +
          fxElements.length * 18 +
          Math.min(20, keyframedElementIds.size * 6) +
          (cloned.some((e) => e.type === 'video') ? 16 : 0) +
          (Math.abs((cameraRig.endScale ?? 1) - (cameraRig.startScale ?? 1)) >= 0.05 ? 12 : 6) +
          (cameraRig.handheldAmpPx || Math.abs(cameraRig.startRotateYDeg ?? 0) > 0.5 ? 8 : 0)
      )
    );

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
      executedMotionDirectives: executedDirectives,
      unsupportedMotionInstructions,
      motionRichnessScore,
    };

    return {
      cameraRig,
      transitionFx,
      elements: cloned,
      report,
    };
  }
}

function beatSummaryOrEmpty(beats: SceneAnimationBeat[]): string {
  return (beats || []).map((b) => `${b.target} ${b.action}`).join(' ');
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
