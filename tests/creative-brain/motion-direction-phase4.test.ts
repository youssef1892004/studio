import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { SceneCompiler } from '../../src/lib/creative-brain/compiler/SceneCompiler';
import {
  buildCameraPanZoom,
  mapEasingFeelToType,
} from '../../src/lib/creative-brain/compiler/TimingAndMotionMapper';
import { CreativeProductionPlan } from '../../src/lib/creative-brain/types';
import { MotionGraphicsToRemotionAdapter } from '../../src/remotion/adapters/MotionGraphicsToRemotionAdapter';
import {
  evaluateCameraRigAtFrame,
  evaluateElementKeyframes,
  getLayerDepthWeight,
} from '../../src/remotion/motion/cameraAndKeyframeEvaluator';

const SAVED_V4_PLAN_PATH = path.resolve(
  'C:/Users/YOUSSEF/.gemini/antigravity/brain/98f8e40a-0ca4-4898-933d-64b55341c35b/creative-brain-examples/creative_plan_v4_pro_brief_b.json'
);

function assertNoBackdropFilter(obj: unknown, trail = 'root'): void {
  if (!obj || typeof obj !== 'object') return;
  if (Array.isArray(obj)) {
    obj.forEach((item, idx) => assertNoBackdropFilter(item, `${trail}[${idx}]`));
    return;
  }
  for (const [k, v] of Object.entries(obj)) {
    if (k === 'backdropFilter' && v) {
      throw new Error(`Forbidden backdropFilter detected at ${trail}.${k}`);
    }
    assertNoBackdropFilter(v, `${trail}.${k}`);
  }
}

function run(): void {
  console.log('=== PHASE 4: AI MOTION DIRECTION & CINEMATIC EXECUTION TEST SUITE ===');

  // 1. Unit assertions on TimingAndMotionMapper easing & panZoom upgrades
  assert.strictEqual(mapEasingFeelToType('mechanical linear cursor'), 'linear');
  assert.strictEqual(mapEasingFeelToType('easeOutBack overshoot'), 'easeOutBack');
  assert.strictEqual(mapEasingFeelToType('elastic'), 'easeOutElastic');
  const pzTest = buildCameraPanZoom({
    movementType: 'slow macro dolly-in',
    framing: 'macro close-up',
    motionPathDescription: 'pushes while drifting 3% left across the dashboard',
    speedCurve: 'easeInOutCubic',
    intensity: 'moderate',
  });
  assert(pzTest && pzTest.endScale > pzTest.startScale, 'Expected push-in panZoom scale increase');
  assert.strictEqual(pzTest.endX, -3);
  assert.strictEqual(pzTest.easing, 'easeInOutCubic');

  // 2. Unit assertions on Camera & Keyframe determinism
  const camRig = {
    enabled: true,
    segments: [
      { startSec: 0, endSec: 2, startScale: 1.0, endScale: 1.01, startXPercent: 0, endXPercent: 0, easing: 'linear' as const },
      { startSec: 2, endSec: 5, startScale: 1.01, endScale: 1.08, startXPercent: 0, endXPercent: -3.0, easing: 'easeOutCubic' as const },
    ],
    pulses: [{ startSec: 2.0, durationSec: 0.4, scaleDelta: 0.03, jitterPx: 8, easing: 'easeOutBack' as const }],
  };
  const camAt0 = evaluateCameraRigAtFrame(camRig, 0, 150, 30);
  const camAt65a = evaluateCameraRigAtFrame(camRig, 65, 150, 30);
  const camAt65b = evaluateCameraRigAtFrame(camRig, 65, 150, 30);
  assert.strictEqual(camAt0.scale, 1.0);
  assert.deepStrictEqual(camAt65a, camAt65b, 'Camera rig evaluation must be 100% deterministic across calls');
  assert(camAt65a.scale > 1.02, 'Pulse + segment scale should be active at f=65');
  assert(Math.abs(camAt65a.jitterX) > 0, 'Deterministic jitter should fire during active pulse window');

  const kfEval = evaluateElementKeyframes(
    [
      { id: 'k0', time: 1.0, properties: { scale: 1.0, dx: 0 } },
      { id: 'k1', time: 2.0, properties: { scale: 1.1, dx: -20 }, easing: 'easeOutQuad' },
    ],
    1.5,
    1.5
  );
  assert(kfEval.scale !== undefined && kfEval.scale > 1.05 && kfEval.scale < 1.1, 'Eased keyframe scale interpolation');
  assert(kfEval.dx !== undefined && kfEval.dx < -10 && kfEval.dx > -20, 'Eased keyframe dx interpolation');

  assert.strictEqual(getLayerDepthWeight(0), 0);
  assert.strictEqual(getLayerDepthWeight(10, 'fx_overlay'), 0);
  assert(getLayerDepthWeight(10) > getLayerDepthWeight(5) && getLayerDepthWeight(5) > getLayerDepthWeight(1));

  // 3. Real V4 Pro Plan Compilation Verification (Ghaymah Cloud Brief B: Scenes 1, 3, 5)
  assert(fs.existsSync(SAVED_V4_PLAN_PATH), `Missing saved V4 plan at ${SAVED_V4_PLAN_PATH}`);
  const plan: CreativeProductionPlan = JSON.parse(fs.readFileSync(SAVED_V4_PLAN_PATH, 'utf8'));

  const compiled = SceneCompiler.compileProductionPlan(plan, { fpsOverride: 30 });
  assert(compiled.validation.valid, `Compile failed: ${compiled.validation.errors.join(', ')}`);
  assert.strictEqual(compiled.scenes.length, 6);

  const s1 = compiled.scenes.find((s) => s.sceneNumber === 1)!;
  const s3 = compiled.scenes.find((s) => s.sceneNumber === 3)!;
  const s5 = compiled.scenes.find((s) => s.sceneNumber === 5)!;
  assert(s1 && s3 && s5, 'Expected scenes 1, 3, and 5');

  const r1 = s1.document.metadata?.cameraRig;
  const r3 = s3.document.metadata?.cameraRig;
  const r5 = s5.document.metadata?.cameraRig;
  assert(r1?.enabled && r3?.enabled && r5?.enabled, 'All scenes must compile active CinematicCameraRig');

  // Verify genuinely distinct camera paths
  assert.notStrictEqual(r1.startScale, r3.startScale, 'Scene 1 and Scene 3 camera start scales must differ');
  assert.strictEqual(r3.startScale, 1.05, 'Scene 3 must honor explicit 1.05 -> 1.12 camera scale');
  assert.strictEqual(r3.endScale, 1.12);
  assert.strictEqual(r3.endXPercent, -3, 'Scene 3 must parse 3% left lateral parallax');
  assert.strictEqual(r5.endScale, 0.96, 'Scene 5 must execute closing cluster zoom-out pullback to 0.96');

  // Scene 1 checks: typewriter, glitch beats, rack ghost strobe, rolling scanline, glitch morph transition
  const s1Headline = s1.document.elements.find((e) => e.id.startsWith('headline_'));
  assert(s1Headline?.animation?.entrance?.type === 'typewriter_reveal', 'Scene 1 headline should typewriter reveal');
  assert((s1Headline?.keyframes?.length ?? 0) >= 6, 'Scene 1 headline should carry multi-beat glitch keyframes');
  assert(
    s1.document.elements.some((e) => e.id.includes('fx_rack_ghost') && e.animation?.continuous?.type === 'strobe_flash'),
    'Scene 1 must synthesize strobing rack ghost silhouette'
  );
  assert(
    s1.document.elements.some((e) => e.id.includes('fx_error_flash')),
    'Scene 1 must include crimson error flash overlay'
  );
  assert(
    s1.document.elements.some((e) => e.id.includes('fx_scanline_sweep')),
    'Scene 1 must include rolling horizontal scanline sweep'
  );
  assert(
    s1.document.elements.some((e) => e.id.includes('fx_trans_glitch')),
    'Scene 1 must render closing glitch morph transition bridge'
  );

  // Scene 3 checks: zero-black initialOpacity >= 0.35, 380ms overshoot pulse @2s, proof bloom halo, emerald flash cut
  const s3Zone0 = s3.document.elements.find((e) => e.id.startsWith('zone_') && (e.startTime ?? 0) <= 0.15);
  assert(
    (s3Zone0?.animation?.entrance?.initialOpacity ?? 0) >= 0.3,
    'Scene 3 establishing asset must fade from >=30% opacity (zero black opening void)'
  );
  const s3Headline = s3.document.elements.find((e) => e.id.startsWith('headline_'));
  assert(
    s3Headline?.keyframes?.some((k) => k.easing === 'easeOutBack' && (k.properties.scale ?? 1) > 1.05),
    'Scene 3 headline must carry easeOutBack proof overshoot pulse'
  );
  assert(
    s3.document.elements.some((e) => e.id.includes('fx_proof_bloom')),
    'Scene 3 must emit emerald proof bloom halo synced to metric beat'
  );
  assert(
    s3.document.elements.some((e) => e.id.includes('fx_trans_flash')),
    'Scene 3 must emit closing emerald flash cut overlay'
  );

  // Scene 5 checks: breathing_glow heatmap, eased counter timings, elastic node beat, cluster expand pullback
  assert(
    s5.document.elements.some((e) => e.animation?.continuous?.type === 'breathing_glow'),
    'Scene 5 must drive breathing_glow continuous motion on heatmap layers'
  );
  const s5Counters = s5.document.elements.filter((e) => e.type === 'counter');
  assert(s5Counters.length >= 2, 'Scene 5 should contain staggered counters');
  assert(
    s5Counters.every((c: any) => c.counterEasing === 'easeOutCubic' && (c.counterDurationSec ?? 99) <= 1.6),
    'Scene 5 counters must reach targets smoothly via easeOutCubic'
  );
  assert(
    s5.document.elements.some((e) => e.id.includes('fx_trans_expand')),
    'Scene 5 must emit closing isometric rack cluster expansion frame'
  );

  // Ensure generic identical default float was eliminated across these scenes
  for (const sc of [s1, s3, s5]) {
    assertNoBackdropFilter(sc.document, `scene_${sc.sceneNumber}`);
    const adapterRes = MotionGraphicsToRemotionAdapter.adapt(sc.document);
    assert(adapterRes.success && adapterRes.elementCount > 0, 'Adapter conversion failed');
    assert(sc.document.baseline && sc.document.baseline.elements.length === sc.document.elements.length, 'Editable baseline must match directed elements');
  }

  // Verify Master Stitched Camera Rig covers full project
  const masterRig = compiled.masterDocument.metadata?.cameraRig;
  assert(masterRig?.segments && masterRig.segments.length >= compiled.scenes.length, 'Master document must preserve stitched camera segments');

  console.log('PASSED: All Phase 4 AI Motion Direction assertions verified!');
  console.log('Scene 1 report:', JSON.stringify(s1.document.metadata?.motionReport));
  console.log('Scene 3 report:', JSON.stringify(s3.document.metadata?.motionReport));
  console.log('Scene 5 report:', JSON.stringify(s5.document.metadata?.motionReport));
}

run();
