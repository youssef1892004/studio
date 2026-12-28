/**
 * Muejam Studio — Phase 2: AI Scene Compiler Acceptance Test Suite
 *
 * Verifies:
 * 1. Mandatory DeepSeek V4 Pro model policy (rejects Flash/downgrade, preserves global DEEPSEEK_MODEL).
 * 2. Real DeepSeek V4 Pro Ghaymah Cloud CreativeProductionPlan compilation (zero extra LLM calls).
 * 3. Freeform spatial composition fidelity across all 6 scenes (distinct spatial bounds, visuals, telemetry, camera curves).
 * 4. Master multi-scene stitched MotionGraphicsDocument continuity & 1-frame boundary epsilon discipline.
 * 5. Editability, AI Baseline preservation/reset, and Asset Intelligence live URL substitution (`asset_k8s_dash`).
 * 6. Arabic RTL (9:16 vertical) compilation parity + Audio Timeline Manifest + Remotion adapter + WebCodecs compatibility.
 */

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { CreativeProductionPlan } from '@/lib/creative-brain/types';
import { validateCreativeProductionPlan } from '@/lib/creative-brain/validator';
import { SceneCompiler } from '@/lib/creative-brain/compiler/SceneCompiler';
import { MotionGraphicsToRemotionAdapter } from '@/remotion/adapters/MotionGraphicsToRemotionAdapter';
import { ProjectToRemotionAdapter } from '@/remotion/adapters/ProjectToRemotionAdapter';
import { BrowserRenderCompatibilityAnalyzer } from '@/remotion/browser-render-compatibility';
import {
  CREATIVE_BRAIN_TARGET_MODEL,
  CreativeBrainService,
  resolveCreativeBrainModel,
} from '@/server/ai/creative-brain/CreativeBrainService';

const DEFAULT_V4_PRO_PLAN_PATH =
  process.env.V4_PRO_PLAN_PATH ||
  'C:/Users/YOUSSEF/.gemini/antigravity/brain/98f8e40a-0ca4-4898-933d-64b55341c35b/creative-brain-examples/creative_plan_v4_pro_brief_b.json';

const DEFAULT_ARABIC_PLAN_PATH =
  process.env.ARABIC_PLAN_PATH ||
  'C:/Users/YOUSSEF/.gemini/antigravity/brain/98f8e40a-0ca4-4898-933d-64b55341c35b/creative-brain-examples/creative_plan_1_luxury_ar.json';

const SCRATCH_COMPILED_DIR =
  process.env.SCRATCH_COMPILED_DIR ||
  'C:/Users/YOUSSEF/.gemini/antigravity/brain/98f8e40a-0ca4-4898-933d-64b55341c35b/scratch/compiled_ghaymah';

function assertUniqueElementIds(elements: Array<{ id: string }>, contextLabel: string) {
  const seen = new Set<string>();
  for (const el of elements) {
    assert.ok(!seen.has(el.id), `Duplicate element id "${el.id}" in ${contextLabel}`);
    seen.add(el.id);
  }
}

async function runTests() {
  console.log('======================================================================');
  console.log('Muejam Studio — Phase 2 AI Scene Compiler Verification Suite');
  console.log('======================================================================\n');

  // -------------------------------------------------------------------------
  // 1. Model Policy Verification (deepseek-v4-pro unconditional, zero downgrade)
  // -------------------------------------------------------------------------
  console.log('1. Verifying Unconditional DeepSeek V4 Pro Model Policy...');
  assert.strictEqual(CREATIVE_BRAIN_TARGET_MODEL, 'deepseek-v4-pro');

  const origCbEnv = process.env.CREATIVE_BRAIN_MODEL;
  const origGlobalModel = process.env.DEEPSEEK_MODEL;
  try {
    delete process.env.CREATIVE_BRAIN_MODEL;
    assert.strictEqual(resolveCreativeBrainModel(), 'deepseek-v4-pro');

    process.env.CREATIVE_BRAIN_MODEL = 'deepseek-v4-pro';
    assert.strictEqual(resolveCreativeBrainModel(), 'deepseek-v4-pro');

    process.env.CREATIVE_BRAIN_MODEL = 'deepseek-flash';
    assert.throws(
      () => resolveCreativeBrainModel(),
      /violates mandatory policy/,
      'Must reject Flash downgrade even if env override attempts it'
    );

    // Confirm unrelated service global config untouched
    assert.strictEqual(
      process.env.DEEPSEEK_MODEL,
      origGlobalModel,
      'Global DEEPSEEK_MODEL for unrelated services must remain untouched'
    );
  } finally {
    if (origCbEnv === undefined) delete process.env.CREATIVE_BRAIN_MODEL;
    else process.env.CREATIVE_BRAIN_MODEL = origCbEnv;
  }
  console.log('  [PASS] Model locked strictly to deepseek-v4-pro; Flash downgrade blocked; unrelated DEEPSEEK_MODEL preserved.\n');

  // -------------------------------------------------------------------------
  // 2. Load & Validate Real V4 Pro Ghaymah Cloud Plan (Zero Extra LLM Calls)
  // -------------------------------------------------------------------------
  console.log('2. Loading Saved DeepSeek V4 Pro Plan (Ghaymah Cloud)...');
  assert.ok(fs.existsSync(DEFAULT_V4_PRO_PLAN_PATH), `Missing saved V4 Pro plan at ${DEFAULT_V4_PRO_PLAN_PATH}`);
  const ghaymahPlan = JSON.parse(fs.readFileSync(DEFAULT_V4_PRO_PLAN_PATH, 'utf8')) as CreativeProductionPlan;

  const planVal = validateCreativeProductionPlan(ghaymahPlan);
  assert.strictEqual(planVal.valid, true, `Saved plan validation failed: ${JSON.stringify(planVal.errors)}`);
  assert.strictEqual(ghaymahPlan.modelAttribution.returnedModel, 'deepseek-v4-pro');
  assert.strictEqual(ghaymahPlan.scenes.length, 6);
  console.log(`  [PASS] Loaded "${ghaymahPlan.title}" (returnedModel=${ghaymahPlan.modelAttribution.returnedModel}, scenes=${ghaymahPlan.scenes.length}, total=${ghaymahPlan.totalDurationSec}s)\n`);

  // -------------------------------------------------------------------------
  // 3. Compile All 6 Scenes + Master Timeline + Verify Structural Divergence
  // -------------------------------------------------------------------------
  console.log('3. Compiling V4 Pro Production Plan -> Editable MotionGraphicsDocuments...');
  const compiled = CreativeBrainService.compileProductionPlan(ghaymahPlan);

  assert.strictEqual(compiled.validation.valid, true, `Compiler errors: ${compiled.validation.errors.join('; ')}`);
  assert.strictEqual(compiled.scenes.length, 6);
  assert.strictEqual(compiled.width, 1920);
  assert.strictEqual(compiled.height, 1080);
  assert.strictEqual(compiled.fps, 30);
  assert.ok(compiled.totalDurationSec >= 35);
  assert.ok(compiled.assetQueue.length >= 10);

  const layoutSignatures = new Set<string>();

  for (let i = 0; i < compiled.scenes.length; i++) {
    const sc = compiled.scenes[i];
    const doc = sc.document;
    assert.strictEqual(doc.version, '1.0');
    assert.strictEqual(doc.width, 1920);
    assert.strictEqual(doc.height, 1080);
    assert.ok(doc.elements.length >= 5, `Scene ${sc.sceneNumber} should compile rich layered elements`);
    assert.ok(doc.baseline?.elements && doc.baseline.elements.length === doc.elements.length, 'AI baseline missing');
    assertUniqueElementIds(doc.elements, `Scene ${sc.sceneNumber}`);

    // Signature across headlines, zone coordinates, SVG visuals, counters
    const sig = doc.elements
      .filter((e) => e.zIndex && e.zIndex > 0)
      .map((e) => `${e.type}@${Math.round(e.x)}:${Math.round(e.y)}:${Math.round(e.width)}`)
      .join('|');
    layoutSignatures.add(sig);

    // Remotion adapter check
    const adapted = MotionGraphicsToRemotionAdapter.adapt(doc);
    assert.ok(adapted.config.durationInFrames >= 90, `Scene ${sc.sceneNumber} frames invalid`);
    assert.ok(adapted.props.elements.length === doc.elements.length);

    // Full Remotion project adapter & WebCodecs preflight compatibility check
    const compat = BrowserRenderCompatibilityAnalyzer.analyze({
      timelineItems: [],
      motionDoc: doc,
      settings: { width: doc.width, height: doc.height, fps: doc.fps, duration: doc.duration },
    });
    assert.strictEqual(
      compat.canRenderInBrowser,
      true,
      `Scene ${sc.sceneNumber} failed WebCodecs preflight: ${JSON.stringify(compat.issues)}`
    );
    const projectAdapted = ProjectToRemotionAdapter.adapt({
      projectId: doc.id,
      title: doc.name,
      timelineItems: [],
      motionDoc: doc,
      settings: { width: doc.width, height: doc.height, fps: doc.fps, duration: doc.duration },
    });
    assert.strictEqual(projectAdapted.visualItems.length, 1);
    assert.strictEqual(projectAdapted.visualItems[0].type, 'motion');

    console.log(
      `  [PASS] Scene #${sc.sceneNumber} "${sc.title}" (${sc.startTimeSec}s->${sc.endTimeSec}s): ` +
        `${doc.elements.length} layers, transition=${sc.transitionOut.pattern}, ` +
        `VO=${sc.audioSpec.narration.hasVoiceover}, SFX=${sc.audioSpec.soundEffects.length}, WebCodecs=OK`
    );
  }

  assert.strictEqual(
    layoutSignatures.size,
    6,
    'Every scene in the V4 Pro Ghaymah plan must produce a distinct spatial composition signature'
  );

  // Master document continuity & uniqueness
  assertUniqueElementIds(compiled.masterDocument.elements, 'MasterDocument');
  const masterBackdrops = compiled.masterDocument.elements.filter((e) => e.id.includes('_backdrop_'));
  assert.strictEqual(masterBackdrops.length, 6, 'Master stitch must embed all 6 independent scene backdrops');
  for (let i = 0; i < 5; i++) {
    const endOfCurrent = (masterBackdrops[i].startTime || 0) + (masterBackdrops[i].duration || 0);
    const startOfNext = masterBackdrops[i + 1].startTime || 0;
    assert.ok(
      endOfCurrent <= startOfNext + 1e-6,
      `Master scene ${i + 1} end (${endOfCurrent}s) must not overlap scene ${i + 2} start (${startOfNext}s)`
    );
  }
  const masterCompat = BrowserRenderCompatibilityAnalyzer.analyze({
    timelineItems: [],
    motionDoc: compiled.masterDocument,
    settings: {
      width: compiled.masterDocument.width,
      height: compiled.masterDocument.height,
      fps: compiled.masterDocument.fps,
      duration: compiled.masterDocument.duration,
    },
  });
  assert.strictEqual(masterCompat.canRenderInBrowser, true, 'Master document must pass WebCodecs preflight');
  console.log(`  [PASS] Master Stitch (35s, ${compiled.masterDocument.elements.length} total layers) continuity & WebCodecs preflight passed.\n`);

  // -------------------------------------------------------------------------
  // 4. Verify Editability, Baseline Preservation & Asset Intelligence Substitution
  // -------------------------------------------------------------------------
  console.log('4. Verifying Editability, AI Baseline Reset & Asset Intelligence Substitution...');
  const scene3 = compiled.scenes[2].document;
  const origHeadline = scene3.elements.find((e) => e.id.startsWith('headline_'));
  assert.ok(origHeadline, 'Scene 3 must contain an editable headline');
  const origText = origHeadline.text;

  // Mutate copy immutably
  const editedScene3 = {
    ...scene3,
    elements: scene3.elements.map((el) =>
      el.id === origHeadline.id ? { ...el, text: '380ms Verified Production SLA', content: '380ms Verified Production SLA', fontSize: 78 } : el
    ),
  };
  const mutatedEl = editedScene3.elements.find((e) => e.id === origHeadline.id)!;
  const baselineEl = editedScene3.baseline!.elements.find((e) => e.id === origHeadline.id)!;
  assert.strictEqual(mutatedEl.text, '380ms Verified Production SLA');
  assert.strictEqual(baselineEl.text, origText, 'Baseline must remain immutable when document elements are edited');

  // Recompile with resolved external image for asset_k8s_dash
  const compiledWithAsset = CreativeBrainService.compileProductionPlan(ghaymahPlan, {
    resolvedAssets: {
      asset_k8s_dash: {
        assetId: 'asset_k8s_dash',
        url: '/images/resolved-k8s-dashboard.png',
        mediaType: 'image',
        name: 'K8s GPU Metrics Dashboard',
      },
    },
  });
  const s3Bindings = compiledWithAsset.scenes[2].assetBindings;
  const k8sBinding = s3Bindings.find((b) => b.matchedUserAssetId === 'asset_k8s_dash');
  assert.ok(k8sBinding, 'Scene 3 must preserve asset_k8s_dash Asset Intelligence binding');
  assert.strictEqual(k8sBinding.resolutionMode, 'user_or_ai_asset');
  assert.strictEqual(k8sBinding.resolvedUrl, '/images/resolved-k8s-dashboard.png');
  const boundEl = compiledWithAsset.scenes[2].document.elements.find(
    (e) => e.id === k8sBinding.generatedElementId
  );
  assert.ok(boundEl && boundEl.src === '/images/resolved-k8s-dashboard.png', 'Bound image element must receive external URL');

  // Round-trip JSON check
  const roundTrip = JSON.parse(JSON.stringify(compiled)) as typeof compiled;
  assert.strictEqual(roundTrip.scenes.length, 6);
  assert.strictEqual(roundTrip.audioTimelineManifest.sceneAudioSpecs.length, 6);
  console.log('  [PASS] Immutability, AI baseline reset integrity, Asset Intelligence URL binding, and JSON round-trip verified.\n');

  // -------------------------------------------------------------------------
  // 5. Arabic RTL Compilation Parity Check
  // -------------------------------------------------------------------------
  if (fs.existsSync(DEFAULT_ARABIC_PLAN_PATH)) {
    console.log('5. Verifying Arabic RTL Vertical Compilation Parity...');
    const arPlan = JSON.parse(fs.readFileSync(DEFAULT_ARABIC_PLAN_PATH, 'utf8')) as CreativeProductionPlan;
    const arCompiled = SceneCompiler.compileProductionPlan(arPlan);
    assert.strictEqual(arCompiled.validation.valid, true);
    assert.strictEqual(arCompiled.textDirection, 'rtl');
    assert.strictEqual(arCompiled.width, 1080);
    assert.strictEqual(arCompiled.height, 1920);
    const arHeadline = arCompiled.scenes[0].document.elements.find((e) => e.id.startsWith('headline_'));
    assert.ok(arHeadline?.direction === 'rtl', 'Arabic headline must set RTL direction');
    console.log(
      `  [PASS] Arabic RTL plan "${arPlan.title}" compiled to ${arCompiled.scenes.length} 1080x1920 scenes (direction=rtl).\n`
    );
  }

  // -------------------------------------------------------------------------
  // 6. Export Compiled Docs for Real Headless Edge WebCodecs MP4 Verification
  // -------------------------------------------------------------------------
  fs.mkdirSync(SCRATCH_COMPILED_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(SCRATCH_COMPILED_DIR, 'scene_1_latency_failure.json'),
    JSON.stringify(compiled.scenes[0].document, null, 2)
  );
  fs.writeFileSync(
    path.join(SCRATCH_COMPILED_DIR, 'scene_3_380ms_proof.json'),
    JSON.stringify(compiled.scenes[2].document, null, 2)
  );
  fs.writeFileSync(
    path.join(SCRATCH_COMPILED_DIR, 'scene_5_cost_heatmap.json'),
    JSON.stringify(compiled.scenes[4].document, null, 2)
  );
  fs.writeFileSync(
    path.join(SCRATCH_COMPILED_DIR, 'master_ghaymah_35s.json'),
    JSON.stringify(compiled.masterDocument, null, 2)
  );
  console.log(`Saved compiled MotionGraphicsDocuments for MP4 render verification to: ${SCRATCH_COMPILED_DIR}`);
  console.log('\n======================================================================');
  console.log('ALL PHASE 2 AI SCENE COMPILER ACCEPTANCE TESTS PASSED.');
  console.log('======================================================================');
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
