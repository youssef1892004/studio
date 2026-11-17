/**
 * Muejam Studio — AI Creative Brain Phase 1 Acceptance & Validation Suite
 *
 * Tests:
 * 1. Strict schema validation & zero silent mock fallback when API key is invalid/missing.
 * 2. Live real-AI generation via connected DeepSeek model for 3 significantly different creative briefs:
 *    - Brief A: Luxury Arabic Perfume Brand Film (Arabic RTL, 9:16 Reels, 25s, contemplative)
 *    - Brief B: Cloud GPU Orchestrator Developer Launch (English LTR, 16:9 YouTube, 35s, energetic)
 *    - Brief C: Bilingual Educational Robotics Mini-Documentary (Bilingual RTL, 1:1 Square, 40s, balanced)
 * 3. Structural divergence, dynamic scene count, freeform composition (non-6-template), JSON serialization,
 *    and downstream Asset Intelligence / Scene Compiler handoff contracts.
 */

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import {
  CREATIVE_PRODUCTION_PLAN_SCHEMA_VERSION,
  CreativeBriefInput,
  CreativeProductionPlan,
} from '@/lib/creative-brain/types';
import {
  deserializeCreativeProductionPlan,
  serializeCreativeProductionPlan,
  validateCreativeProductionPlan,
} from '@/lib/creative-brain/validator';
import {
  buildSceneCompilerContract,
  extractAssetRequirements,
  summarizeCreativePlanMetrics,
} from '@/lib/creative-brain/handoff';
import {
  CreativeBrainError,
  CreativeBrainService,
} from '@/server/ai/creative-brain/CreativeBrainService';

const ARTIFACT_OUT_DIR =
  process.env.CREATIVE_BRAIN_OUT_DIR ||
  path.resolve(__dirname, 'output');

async function runTests() {
  console.log('==================================================================');
  console.log('Muejam Studio — AI Creative Brain Phase 1 Acceptance Tests');
  console.log('==================================================================\n');

  fs.mkdirSync(ARTIFACT_OUT_DIR, { recursive: true });

  // -------------------------------------------------------------------------
  // 1. Fail-Loud Provider Guard & Schema Validator Tests (No Fake Fallbacks)
  // -------------------------------------------------------------------------
  console.log('1. Schema Validator & Zero-Mock-Fallback Guardrails');

  const invalidValidation = validateCreativeProductionPlan({ schemaVersion: '0.9', scenes: [] });
  assert.strictEqual(invalidValidation.valid, false, 'Malformed object must fail validation');
  assert.ok(invalidValidation.errors.length >= 3, 'Should report multiple missing contract paths');
  console.log(`  [PASS] Invalid plan rejected cleanly (${invalidValidation.errors.length} explicit errors)`);

  const savedKey = process.env.DEEPSEEK_API_KEY;
  try {
    process.env.DEEPSEEK_API_KEY = '';
    let caughtProviderError = false;
    try {
      await CreativeBrainService.generateProductionPlan({
        brief: 'Test brief checking real AI enforcement',
        targetAudience: 'Engineers',
        videoPurpose: 'Verification',
        language: 'en',
        durationSec: 20,
        platform: 'youtube',
        aspectRatio: '16:9',
      });
    } catch (err) {
      caughtProviderError =
        err instanceof CreativeBrainError && err.code === 'PROVIDER_NOT_CONFIGURED';
    }
    assert.strictEqual(
      caughtProviderError,
      true,
      'Must throw PROVIDER_NOT_CONFIGURED rather than substituting fake mock JSON'
    );
    console.log('  [PASS] Unconfigured API key fails loudly (PROVIDER_NOT_CONFIGURED, zero silent mock fallback)\n');
  } finally {
    process.env.DEEPSEEK_API_KEY = savedKey;
  }

  // -------------------------------------------------------------------------
  // 2. Three Significantly Different Real Creative Briefs via DeepSeek AI
  // -------------------------------------------------------------------------
  console.log('2. Live Real-AI Generation Across 3 Distinct Creative Briefs...');
  assert.ok(
    savedKey && savedKey.startsWith('sk-'),
    'DEEPSEEK_API_KEY must be configured in .env.local to execute real AI acceptance tests'
  );

  const scenarios: Array<{ id: string; filename: string; input: CreativeBriefInput }> = [
    {
      id: 'Brief A (Luxury Perfume Film — AR RTL 9:16 25s)',
      filename: 'creative_plan_1_luxury_ar.json',
      input: {
        brief:
          'فيلم قصير لعلامة عطور عربية فاخرة اسمها "سُرى للعطور" يبرز رحلة تقطير دهن العود المعتق والورد الطائفي والزجاج الكريستالي المنحوت يدوياً بأسلوب شاعري حسي دافئ وبطيء يوقظ الذاكرة.',
        targetAudience: 'عشاق العطور النادرة والفخامة الهادئة في الخليج ومصر',
        videoPurpose: 'Sensory luxury brand film & artisanal craft storytelling',
        language: 'ar',
        durationSec: 25,
        platform: 'instagram_reels',
        aspectRatio: '9:16',
        brandIdentity: {
          brandName: 'سُرى للعطور',
          toneOfVoice: 'شاعري، عميق، هادئ واثق بدون صخب إعلاني',
          primaryColor: '#C59B48',
          accentColor: '#3A1F14',
          avoid: ['العروض التجارية الصاخبة', 'نسب الخصومات', 'الخطوط التقنية القاسية'],
        },
        visualPreferences: {
          aestheticDirection: 'Chiaroscuro warm amber lighting, macro botanical mist & sculptural glass reflections',
          pacingPreference: 'contemplative',
          colorMood: 'Deep espresso obsidian with molten gold highlights',
        },
      },
    },
    {
      id: 'Brief B (Cloud GPU Orchestrator Launch — EN LTR 16:9 35s)',
      filename: 'creative_plan_2_saas_en.json',
      input: {
        brief:
          'Product launch announcement for Ghaymah Cloud GPU Orchestrator: sub-second cold-start autoscaling for AI inference clusters, live telemetry cost heatmaps, and single-command Kubernetes H100 deployment without DevOps bottlenecks.',
        targetAudience: 'Staff Infrastructure Engineers, ML Platform Leads, and Startup CTOs',
        videoPurpose: 'Technical developer product launch & architectural proof',
        language: 'en',
        durationSec: 35,
        platform: 'youtube',
        aspectRatio: '16:9',
        brandIdentity: {
          brandName: 'Ghaymah Cloud',
          websiteUrl: 'https://ghaymah.cloud',
          toneOfVoice: 'Crisp, engineering-first, empirically grounded',
          primaryColor: '#00B4D8',
          accentColor: '#10B981',
        },
        visualPreferences: {
          aestheticDirection: 'Architectural Swiss telemetry grids, terminal typography, sharp isometric depth cues',
          pacingPreference: 'energetic',
          colorMood: 'Midnight slate canvas with electric cyan and emerald status pulse',
        },
        availableAssets: [
          {
            id: 'asset_k8s_dash',
            name: 'gpu-cluster-telemetry-ui.png',
            mediaType: 'image',
            role: 'ui_screen',
            description: 'Live cluster autoscaler dashboard showing 380ms cold start and GPU utilization curves',
          },
        ],
      },
    },
    {
      id: 'Brief C (Youth Robotics Documentary Initiative — Bilingual 1:1 40s)',
      filename: 'creative_plan_3_edu_doc.json',
      input: {
        brief:
          'مبادرة مجتمعية في صعيد مصر اسمها "مهندسو الغد" لتعليم طلاب المدارس الثانوية بناء الروبوتات والذكاء الاصطناعي من الصفر، وتروي قصة فريق طلابي صمّم روبوتاً ذكياً لترشيد مياه الري الزراعي وتأهل لنهائيات مسابقة عالمية.',
        targetAudience: 'أولياء الأمور والمعلمون والمؤسسات التعليمية والجهات الداعمة للشباب',
        videoPurpose: 'Human-centric mini-documentary & community impact showcase',
        language: 'bilingual',
        durationSec: 40,
        platform: 'linkedin',
        aspectRatio: '1:1',
        brandIdentity: {
          brandName: 'مهندسو الغد | Future Builders EG',
          toneOfVoice: 'إنساني صادق، ملهم، يجمع دفء القصة الواقعية بدقة العلم',
        },
        visualPreferences: {
          aestheticDirection: 'Natural documentary daylight mixed with subtle hand-sketched robotics schematic overlays',
          pacingPreference: 'balanced',
          preferRealFootage: true,
        },
      },
    },
  ];

  const generatedPlans: CreativeProductionPlan[] = [];

  for (const scenario of scenarios) {
    console.log(`  Generating: ${scenario.id}...`);
    const result = await CreativeBrainService.generateProductionPlan(scenario.input, {
      maxAttempts: 3,
    });
    const { plan, validation } = result;

    assert.strictEqual(
      validation.valid,
      true,
      `Validation must pass for ${scenario.id}: ${JSON.stringify(validation.errors)}`
    );
    assert.strictEqual(plan.schemaVersion, CREATIVE_PRODUCTION_PLAN_SCHEMA_VERSION);
    assert.strictEqual(plan.modelAttribution.provider, 'deepseek');
    assert.ok(
      (plan.modelAttribution.completionTokens || 0) > 250,
      `Expected rich real model output (>250 tokens), got ${plan.modelAttribution.completionTokens}`
    );

    // Serialization / deserialization round-trip
    const serialized = serializeCreativeProductionPlan(plan);
    const deserialized = deserializeCreativeProductionPlan(serialized);
    assert.deepStrictEqual(
      deserialized,
      plan,
      `Round-trip JSON serialization mismatch for ${scenario.id}`
    );

    // Save inspected output JSON artifact
    const outFile = path.join(ARTIFACT_OUT_DIR, scenario.filename);
    fs.writeFileSync(outFile, serialized, 'utf8');

    // Downstream contracts check (Asset Intelligence + Scene Compiler)
    const assetReqs = extractAssetRequirements(plan);
    const compilerTarget = buildSceneCompilerContract(plan);
    assert.ok(assetReqs.length >= plan.scenes.length, 'Should extract required assets for Asset Intelligence');
    assert.strictEqual(compilerTarget.sceneSpecs.length, plan.scenes.length);

    generatedPlans.push(plan);

    const summary = summarizeCreativePlanMetrics(plan);
    console.log(
      `  [PASS] Generated "${summary.title}" | model=${summary.modelUsed} | scenes=${summary.sceneCount} | dur=${summary.totalDurationSec}s | arc="${summary.narrativeArc.slice(0, 60)}..." | saved=${outFile}`
    );
  }

  // -------------------------------------------------------------------------
  // 3. Verify Genuine Creative & Structural Divergence Across Plans
  // -------------------------------------------------------------------------
  console.log('\n3. Verifying Structural & Creative Differentiation...');

  const [planA, planB, planC] = generatedPlans;
  const uniqueConcepts = new Set(
    generatedPlans.map((p) => p.creativeDirection.overallCreativeConcept.trim())
  );
  const uniqueArcs = new Set(generatedPlans.map((p) => p.storyboard.narrativeArc.trim()));
  const uniquePacingProfiles = new Set(
    generatedPlans.map((p) => p.creativeDirection.editingRhythm.pacingProfile.trim())
  );
  const uniquePalettes = new Set(
    generatedPlans.map((p) =>
      `${p.creativeDirection.colorStrategy.palette.primary}|${p.creativeDirection.colorStrategy.palette.background}`
    )
  );
  const uniqueTextDirs = new Set(generatedPlans.map((p) => p.textDirection));

  assert.strictEqual(uniqueConcepts.size, 3, 'All 3 plans must have distinct overallCreativeConcept');
  assert.strictEqual(uniqueArcs.size, 3, 'All 3 plans must devise distinct narrativeArcs');
  assert.strictEqual(uniquePacingProfiles.size, 3, 'All 3 plans must devise distinct pacingProfiles');
  assert.strictEqual(uniquePalettes.size, 3, 'All 3 plans must derive distinct color palettes');
  assert.ok(uniqueTextDirs.has('rtl') && uniqueTextDirs.has('ltr'), 'Plans must handle RTL & LTR');

  // Verify compositions are freeform, NOT restricted to hardcoded 6-layout enum names
  const legacyFixedIds = new Set([
    'cinematic_hero',
    'animated_typography',
    'split_screen',
    'floating_cards',
    'infographic_data',
    'timeline_process',
  ]);
  for (const p of generatedPlans) {
    for (const s of p.scenes) {
      assert.ok(
        !legacyFixedIds.has(s.layoutDecisions.compositionApproach.trim().toLowerCase()),
        `Scene compositionApproach should be original freeform direction, got fixed enum "${s.layoutDecisions.compositionApproach}"`
      );
      assert.ok(s.layoutDecisions.spatialZones.length >= 1, 'Scene must have spatialZones');
      assert.ok(s.creativeRationale.trim().length > 15, 'Scene must include substantive creativeRationale');
    }
  }

  // Verify brief content fidelity
  assert.ok(
    /سُرى|عود|ورد|عطور/i.test(JSON.stringify(planA)),
    'Brief A plan must deeply reflect Arabic luxury fragrance subject matter'
  );
  assert.ok(
    /ghaymah|gpu|kubernetes|inference|cluster/i.test(JSON.stringify(planB)),
    'Brief B plan must reflect Cloud GPU engineering subject matter'
  );
  assert.ok(
    /مهندسو|روبوت|صعيد|ري|robot|water/i.test(JSON.stringify(planC)),
    'Brief C plan must reflect youth robotics irrigation documentary subject matter'
  );

  console.log(`  [PASS] Scene counts: A=${planA.scenes.length}, B=${planB.scenes.length}, C=${planC.scenes.length}`);
  console.log(`  [PASS] Unique creative concepts: ${uniqueConcepts.size}/3`);
  console.log(`  [PASS] Unique narrative arcs: ${uniqueArcs.size}/3`);
  console.log(`  [PASS] Unique editing rhythms: ${uniquePacingProfiles.size}/3`);
  console.log(`  [PASS] Unique color strategies: ${uniquePalettes.size}/3`);
  console.log('  [PASS] Zero fixed-template composition enums detected across all generated scenes');

  console.log('\n✅ ALL AI CREATIVE BRAIN PHASE 1 ACCEPTANCE TESTS PASSED.');
}

runTests().catch((err) => {
  console.error('\n❌ TEST SUITE FAILED:', err);
  process.exit(1);
});
