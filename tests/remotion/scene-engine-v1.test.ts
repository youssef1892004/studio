import assert from 'node:assert';
import {
  SceneGenerator,
  SCENE_STRATEGIES,
  SceneGenerationResult,
  SceneStrategyId,
} from '../../src/lib/motion-graphics/scene-engine';
import { MotionGraphicsToRemotionAdapter } from '../../src/remotion/adapters/MotionGraphicsToRemotionAdapter';
import { ProjectToRemotionAdapter } from '../../src/remotion/adapters/ProjectToRemotionAdapter';
import { BrowserRenderCompatibilityAnalyzer } from '../../src/remotion/browser-render-compatibility';

console.log('=== PHASE 7: DYNAMIC SCENE GENERATION ENGINE v1 — AUTOMATED TEST SUITE ===\n');

// -----------------------------------------------------------------------------
// 1. 10-SCENE CONSECUTIVE VARIATION TEST (Identical Content, Sequential Seeds)
// -----------------------------------------------------------------------------
console.log('[Test 1] Generating 10 consecutive scenes with identical Arabic content...');
const results10: SceneGenerationResult[] = [];
let prevStrategy: SceneStrategyId | undefined = undefined;
let recentStrategies: SceneStrategyId[] = [];

for (let i = 1; i <= 10; i++) {
  const res = SceneGenerator.generate({
    title: 'مستقبل صناعة الفيديو بالذكاء الاصطناعي',
    content: 'توليد تلقائي: بناء التخطيط ديناميكياً | رندرة المتصفح: تصدير MP4 محلي سريع | جودة احترافية: دعم كامل للعربية RTL',
    primaryColor: '#16A085',
    duration: 10,
    width: 1920,
    height: 1080,
    fps: 30,
    seed: `variation_run_${i}_alpha`,
    previousStrategy: prevStrategy,
    recentStrategies: recentStrategies.slice(-5),
  });

  recentStrategies = [...recentStrategies.filter((s) => s !== res.strategy).slice(-5), res.strategy];

  assert.strictEqual(res.validation.valid, true, `Run ${i} failed validation: ${res.validation.errors.join(', ')}`);
  assert.strictEqual(res.validation.stats.overlapConflicts, 0, `Run ${i} had overlap conflicts`);
  assert.strictEqual(res.validation.stats.outOfBoundsCount, 0, `Run ${i} had out-of-bounds elements`);
  assert.strictEqual(res.validation.stats.isSerializable, true, `Run ${i} is not JSON serializable`);

  if (prevStrategy) {
    assert.notStrictEqual(
      res.strategy,
      prevStrategy,
      `Immediate consecutive repetition detected at iteration ${i}: ${res.strategy}`
    );
  }

  prevStrategy = res.strategy;
  results10.push(res);

  // Verify Remotion adapters handle the document
  const mgAdapt = MotionGraphicsToRemotionAdapter.adapt(res.document);
  assert.strictEqual(mgAdapt.success, true);
  assert.strictEqual(mgAdapt.elementCount, res.document.elements.length);

  const projAdapt = ProjectToRemotionAdapter.adapt({
    projectId: `proj-${i}`,
    title: res.document.name,
    timelineItems: [],
    motionDoc: res.document,
    settings: { width: 1920, height: 1080, fps: 30, duration: 10 },
  });
  assert.strictEqual(projAdapt.visualItems.length, 1);
  assert.strictEqual(projAdapt.visualItems[0].type, 'motion');
  assert.strictEqual(projAdapt.visualItems[0].motionDoc?.id, res.document.id);

  // Browser compatibility check
  const compat = BrowserRenderCompatibilityAnalyzer.analyze({
    timelineItems: [],
    motionDoc: res.document,
    settings: { width: 1920, height: 1080, fps: 30, duration: 10 },
  });
  assert.strictEqual(compat.canRenderInBrowser, true, `Run ${i} failed WebCodecs preflight: ${compat.issues.map(x => x.messageEn).join('; ')}`);

  console.log(
    `  #${String(i).padStart(2, '0')} | Strategy: ${res.strategy.padEnd(20)} | Variant: ${res.variantName.padEnd(32)} | Elements: ${String(res.document.elements.length).padStart(2)} | Valid: ✅`
  );
}

const distinctStrategies = new Set(results10.map((r) => r.strategy));
console.log(`\n  Distinct strategies generated in 10 runs: ${distinctStrategies.size}/6 (${Array.from(distinctStrategies).join(', ')})`);
assert.ok(distinctStrategies.size >= 4, `Expected >= 4 distinct strategies across 10 runs, got ${distinctStrategies.size}`);

// Verify distinct element signatures across strategies
const structureSignatures = results10.map((r) =>
  r.document.elements.map((e) => `${e.type}@${e.x},${e.y}`).join('|')
);
const distinctSignatures = new Set(structureSignatures);
assert.ok(distinctSignatures.size >= 6, `Expected structural coordinate differences, got ${distinctSignatures.size} unique geometries`);
console.log(`✅ [Test 1 Passed] 10/10 runs valid, 0 consecutive repeats, ${distinctStrategies.size} distinct composition strategies, 0 collisions.\n`);

// -----------------------------------------------------------------------------
// 2. EXHAUSTIVE CHECK OF ALL 6 STRATEGIES (ARABIC RTL & ENGLISH LTR)
// -----------------------------------------------------------------------------
console.log('[Test 2] Exhaustively verifying all 6 Composition Strategies in both Arabic RTL & English LTR...');
for (const strat of SCENE_STRATEGIES) {
  for (const langCase of [
    { label: 'AR-RTL', title: 'تصميم موشن جرافيك بالذكاء الاصطناعي', primary: '#16A085', expectedDir: 'rtl' },
    { label: 'EN-LTR', title: 'Muejam Studio — AI Video Editor', primary: '#E63946', expectedDir: 'ltr' },
  ]) {
    // Test multiple seeds per strategy to cover different sub-variants
    for (let v = 0; v < 4; v++) {
      const gen = SceneGenerator.generate({
        title: langCase.title,
        primaryColor: langCase.primary,
        duration: 10,
        width: 1920,
        height: 1080,
        fps: 30,
        seed: `strat_cov_${strat.id}_${langCase.label}_${v}`,
        forceStrategy: strat.id,
      });

      assert.strictEqual(gen.strategy, strat.id);
      assert.strictEqual(gen.validation.valid, true, `${strat.id} (${langCase.label}, v=${v}) failed validation: ${gen.validation.errors.join(' | ')}`);
      assert.strictEqual(gen.validation.stats.overlapConflicts, 0);
      assert.strictEqual(gen.validation.stats.outOfBoundsCount, 0);
      assert.strictEqual(gen.document.metadata?.direction, langCase.expectedDir);

      const textEls = gen.document.elements.filter((e) => e.type === 'text');
      assert.ok(textEls.length >= 1, `${strat.id} must have headline text elements`);
      for (const te of textEls) {
        assert.strictEqual(te.direction, langCase.expectedDir, `${strat.id} element ${te.id} missing expected direction`);
      }
    }
  }
  console.log(`  Strategy [${strat.id}] verified across Arabic RTL & English LTR variants ✅`);
}
console.log('✅ [Test 2 Passed] All 6 strategies validated across multiple seeds in RTL & LTR.\n');

// -----------------------------------------------------------------------------
// 3. DETERMINISTIC REPRODUCIBILITY CHECK
// -----------------------------------------------------------------------------
console.log('[Test 3] Verifying bit-for-bit deterministic seed reproducibility...');
const deterministicInput = {
  title: 'Create Professional Videos with Remotion',
  content: 'Fast Render: Browser native MP4 | Precision: Frame accurate',
  primaryColor: '#E63946',
  duration: 10,
  width: 1920,
  height: 1080,
  fps: 30,
  seed: 'fixed_seed_repro_check_777',
  previousStrategy: 'floating_cards' as SceneStrategyId,
};

const runA = SceneGenerator.generate(deterministicInput);
const runB = SceneGenerator.generate(deterministicInput);

assert.strictEqual(
  JSON.stringify(runA.document),
  JSON.stringify(runB.document),
  'Same seed + inputs must produce byte-for-byte identical MotionGraphicsDocument'
);
assert.strictEqual(runA.strategy, runB.strategy);
assert.strictEqual(runA.variantName, runB.variantName);
assert.strictEqual(runA.seedHash, runB.seedHash);
console.log(`✅ [Test 3 Passed] Exact reproducibility confirmed (docId: ${runA.document.id}, seedHash: ${runA.seedHash}).\n`);

// -----------------------------------------------------------------------------
// 4. RESPONSIVE DURATION & RESOLUTION SCALING CHECK
// -----------------------------------------------------------------------------
console.log('[Test 4] Verifying 5s & 15s duration scaling and 1280x720 geometry adaptation...');
for (const cfg of [
  { width: 1280, height: 720, duration: 5, fps: 30 },
  { width: 1920, height: 1080, duration: 15, fps: 60 },
]) {
  for (const strat of SCENE_STRATEGIES) {
    const scaled = SceneGenerator.generate({
      title: 'Scale Test Composition Strategy',
      primaryColor: '#0062A8',
      ...cfg,
      seed: `scale_${cfg.width}_${cfg.duration}_${strat.id}`,
      forceStrategy: strat.id,
    });
    assert.strictEqual(scaled.validation.valid, true, `Scaled ${strat.id} (${cfg.width}x${cfg.height} @ ${cfg.duration}s) failed: ${scaled.validation.errors.join(', ')}`);
  }
}
console.log('✅ [Test 4 Passed] Responsive resolution (720p/1080p) and duration (5s/15s) validated across all strategies.\n');
console.log('=== ALL PHASE 7 SCENE ENGINE TESTS PASSED SUCCESSFULLY ===');
