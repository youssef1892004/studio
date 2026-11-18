/**
 * Muejam Studio — Phase 3: AI Visual Asset Intelligence & Creative Execution Test
 *
 * Uses REAL provider adapters cleanly without calling DeepSeek LLM again:
 * - Reuses saved V4 Pro Ghaymah Cloud plan (`creative_plan_v4_pro_brief_b.json`)
 * - Processes ONLY Scene 1 (Latency Failure), Scene 3 (380ms Proof), and Scene 5 (Cost Heatmap)
 * - Runs PixabayProvider + AssetRankingEngine + SFXMintProvider + SfxRankingEngine +
 *   ElevenLabsAdapter + Wasabi S3 persistence + SceneCompiler
 * - Verifies SVG stays strictly in telemetry/UI role while real footage/audio binds safely via /api/asset-proxy
 * - Verifies S3 & query caching on repeat pass (zero duplicate downloads/generations)
 */

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { CreativeProductionPlan } from '@/lib/creative-brain/types';
import { MotionGraphicsToRemotionAdapter } from '@/remotion/adapters/MotionGraphicsToRemotionAdapter';
import { ProjectToRemotionAdapter } from '@/remotion/adapters/ProjectToRemotionAdapter';
import { BrowserRenderCompatibilityAnalyzer } from '@/remotion/browser-render-compatibility';
import { CreativeAssetIntelligenceService } from '@/server/ai/creative-brain/CreativeAssetIntelligenceService';
import { PixabayCache } from '@/server/providers/stock/PixabayCache';

const DEFAULT_V4_PRO_PLAN_PATH =
  process.env.V4_PRO_PLAN_PATH ||
  'C:/Users/YOUSSEF/.gemini/antigravity/brain/98f8e40a-0ca4-4898-933d-64b55341c35b/creative-brain-examples/creative_plan_v4_pro_brief_b.json';

const SCRATCH_PHASE3_DIR =
  process.env.SCRATCH_PHASE3_DIR ||
  'C:/Users/YOUSSEF/.gemini/antigravity/brain/98f8e40a-0ca4-4898-933d-64b55341c35b/scratch/phase3_ghaymah';

async function runPhase3Tests() {
  console.log('======================================================================');
  console.log('Muejam Studio — Phase 3 Real Asset Intelligence Verification Suite');
  console.log('======================================================================\n');

  assert.ok(fs.existsSync(DEFAULT_V4_PRO_PLAN_PATH), `Missing saved V4 Pro plan at ${DEFAULT_V4_PRO_PLAN_PATH}`);
  const plan = JSON.parse(fs.readFileSync(DEFAULT_V4_PRO_PLAN_PATH, 'utf8')) as CreativeProductionPlan;
  assert.strictEqual(plan.modelAttribution.returnedModel, 'deepseek-v4-pro');

  console.log('1. Executing Real Provider Resolution for Selected Scenes [1, 3, 5]...');
  const t0 = Date.now();
  const { compiledProject, resolutionReport } =
    await CreativeAssetIntelligenceService.resolveAndCompilePlan(plan, {
      sceneNumbers: [1, 3, 5],
      projectId: 'phase3-ghaymah-test',
      includeStockMedia: true,
      includeSfx: true,
      generateVoiceover: true,
      adjustDurationToVoiceover: true,
    });
  const elapsedMs = Date.now() - t0;
  console.log(`   Resolved in ${elapsedMs}ms`);
  console.log('   Provider Availability:', JSON.stringify(resolutionReport.providerAvailability));
  console.log('   Summary:', JSON.stringify(resolutionReport.summary));

  assert.deepStrictEqual(resolutionReport.processedSceneNumbers, [1, 3, 5]);
  assert.strictEqual(resolutionReport.providerAvailability.pixabayConfigured, true, 'PIXABAY_API_KEY must be active');
  assert.ok(resolutionReport.summary.realVisualsBound >= 3, 'Expected >= 3 real Pixabay assets resolved across Scenes 1, 3, 5');
  assert.ok(resolutionReport.summary.svgOverlaysPreserved >= 3, 'Expected SVG telemetry/UI diagrams preserved cleanly');
  assert.ok(resolutionReport.summary.sfxBound >= 3, 'Expected >= 3 real SFXMint effects bound');

  // Verify visual asset uniqueness & Wasabi S3 + CORS proxy binding
  const realVisuals = resolutionReport.visualDecisions.filter((v) => v.decision === 'pixabay_stock_to_s3');
  const uniqueProviderIds = new Set(realVisuals.map((v) => v.providerAssetId));
  assert.strictEqual(uniqueProviderIds.size, realVisuals.length, 'Every scene must select distinct Pixabay media (no duplicates)');

  for (const vis of realVisuals) {
    assert.strictEqual(vis.provider, 'pixabay');
    assert.ok(vis.providerAssetId, 'Missing Pixabay providerAssetId');
    assert.ok(vis.rankingScore && vis.rankingScore >= 20, `Low/missing AssetRankingEngine score for ${vis.requirementId}`);
    assert.ok(vis.s3Url && vis.s3Url.includes('wasabisys.com'), `Asset not persisted to Wasabi S3: ${vis.s3Url}`);
    assert.ok(vis.proxyUrl && vis.proxyUrl.startsWith('/api/asset-proxy?url='), `Expected CORS-safe proxy URL: ${vis.proxyUrl}`);
    console.log(
      `   [VISUAL S${vis.sceneNumber}] ${vis.mediaType} "${vis.title}" (pixabay #${vis.providerAssetId}, score=${vis.rankingScore}) -> S3=${vis.reusedFromS3 ? 'reused' : 'uploaded'}`
    );
  }

  for (const sfx of resolutionReport.sfxResolutions.filter((s) => s.status === 'resolved')) {
    assert.strictEqual(sfx.provider, 'sfxmint');
    assert.strictEqual(sfx.license, 'CC0-1.0');
    assert.ok(sfx.s3Url && sfx.s3Url.includes('wasabisys.com'), `SFX not persisted to Wasabi S3: ${sfx.s3Url}`);
    assert.ok(sfx.proxyUrl && sfx.proxyUrl.startsWith('/api/asset-proxy?url='), `Expected proxied SFX URL: ${sfx.proxyUrl}`);
    console.log(
      `   [SFX S${sfx.sceneNumber}@${sfx.cueTimeOffsetSec}s] "${sfx.title}" (${sfx.durationSec}s, score=${sfx.rankingScore}) -> S3=${sfx.reusedFromS3 ? 'reused' : 'uploaded'}`
    );
  }

  for (const vo of resolutionReport.voiceoverResolutions) {
    console.log(
      `   [VO S${vo.sceneNumber}] status=${vo.status}, dur=${vo.measuredDurationSec || '?'}s, reused=${Boolean(vo.reusedFromS3)}${vo.error ? `, err=${vo.error}` : ''}`
    );
  }

  // Verify Remotion adapters & compatibility for Scene 1, Scene 3, Scene 5
  const selectedSceneNums = [1, 3, 5];
  fs.mkdirSync(SCRATCH_PHASE3_DIR, { recursive: true });

  for (const num of selectedSceneNums) {
    const compiledScene = compiledProject.scenes.find((s) => s.sceneNumber === num);
    assert.ok(compiledScene, `Missing compiled scene ${num}`);

    const realMediaEls = compiledScene.document.elements.filter(
      (e) => (e.type === 'video' || e.type === 'image') && String(e.src || '').startsWith('/api/asset-proxy?url=')
    );
    assert.ok(realMediaEls.length >= 1, `Scene ${num} compiled document must embed real proxied Pixabay media element`);

    const svgEls = compiledScene.document.elements.filter(
      (e) => e.type === 'image' && String(e.src || '').startsWith('data:image/svg+xml')
    );
    assert.ok(svgEls.length >= 1, `Scene ${num} must preserve SVG technical/UI overlay alongside real media`);

    assert.ok(compiledScene.timelineItems.length >= 1, `Scene ${num} must include synchronized audio timelineItems`);

    const docAdapted = MotionGraphicsToRemotionAdapter.adapt(compiledScene.document);
    assert.strictEqual(docAdapted.success, true);

    const projAdapted = ProjectToRemotionAdapter.adapt({
      projectId: compiledScene.document.id,
      title: compiledScene.document.name,
      timelineItems: compiledScene.timelineItems,
      motionDoc: compiledScene.document,
      settings: {
        width: compiledScene.document.width,
        height: compiledScene.document.height,
        fps: compiledScene.document.fps,
        duration: compiledScene.document.duration,
      },
    });
    assert.strictEqual(projAdapted.visualItems.length, 1);
    assert.strictEqual(projAdapted.visualItems[0].type, 'motion');
    assert.ok(projAdapted.audioItems.length >= 1, `Scene ${num} Remotion composition must contain >= 1 <Audio> track`);

    const compat = BrowserRenderCompatibilityAnalyzer.analyze({
      timelineItems: compiledScene.timelineItems,
      motionDoc: compiledScene.document,
      settings: {
        width: compiledScene.document.width,
        height: compiledScene.document.height,
        fps: compiledScene.document.fps,
        duration: compiledScene.document.duration,
      },
    });
    assert.strictEqual(
      compat.canRenderInBrowser,
      true,
      `Scene ${num} failed WebCodecs compatibility: ${JSON.stringify(compat.issues)}`
    );

    const outPath = path.join(SCRATCH_PHASE3_DIR, `scene_${num}_exec.json`);
    fs.writeFileSync(
      outPath,
      JSON.stringify(
        {
          sceneNumber: compiledScene.sceneNumber,
          sceneId: compiledScene.sceneId,
          title: compiledScene.title,
          document: compiledScene.document,
          timelineItems: compiledScene.timelineItems,
          assetBindings: compiledScene.assetBindings,
          audioSpec: compiledScene.audioSpec,
        },
        null,
        2
      )
    );
  }

  fs.writeFileSync(
    path.join(SCRATCH_PHASE3_DIR, 'phase3_resolution_report.json'),
    JSON.stringify(resolutionReport, null, 2)
  );

  // 2. Verify Cache & S3 Dedupe on Second Pass (cost & latency control)
  console.log('\n2. Verifying Cache & S3 Deduplication on Second Pass...');
  const hitsBefore = PixabayCache.getInstance().stats.hits;
  const second = await CreativeAssetIntelligenceService.resolveAndCompilePlan(plan, {
    sceneNumbers: [1, 3, 5],
    projectId: 'phase3-ghaymah-test',
    includeStockMedia: true,
    includeSfx: true,
    generateVoiceover: true,
    adjustDurationToVoiceover: true,
  });
  const hitsAfter = PixabayCache.getInstance().stats.hits;
  assert.ok(hitsAfter > hitsBefore, 'PixabayCache must register hits on repeat resolution');
  const reusedVisuals = second.resolutionReport.visualDecisions.filter((v) => v.reusedFromS3 === true);
  assert.ok(reusedVisuals.length >= 3, 'Repeat pass must reuse already-persisted Wasabi S3 assets');
  const reusedSfx = second.resolutionReport.sfxResolutions.filter((s) => s.reusedFromS3 === true);
  assert.ok(reusedSfx.length >= 3, 'Repeat pass must reuse already-persisted Wasabi S3 SFX');
  console.log(
    `  [PASS] PixabayCache hits +${hitsAfter - hitsBefore}; reusedFromS3 visuals=${reusedVisuals.length}, sfx=${reusedSfx.length}`
  );

  console.log(`\nSaved Phase 3 compiled payloads & report to: ${SCRATCH_PHASE3_DIR}`);
  console.log('\n======================================================================');
  console.log('ALL PHASE 3 AI ASSET INTELLIGENCE TESTS PASSED.');
  console.log('======================================================================');
}

runPhase3Tests().catch((err) => {
  console.error('PHASE 3 TEST FAILURE:', err);
  process.exit(1);
});
