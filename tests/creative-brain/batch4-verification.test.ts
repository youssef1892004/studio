import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildProgressiveQueryLadder,
  decomposeAssetSearchSpec,
  extractSynthesizableFx,
} from '@/lib/creative-brain/asset-search-spec';
import { SceneCompiler } from '@/lib/creative-brain/compiler/SceneCompiler';
import type { CreativeProductionPlan, CreativeScenePlan, SceneRequiredAsset } from '@/lib/creative-brain/types';
import type { ResolvedExternalAsset } from '@/lib/creative-brain/compiler/types';
import { CreativeAssetIntelligenceService } from '@/server/ai/creative-brain/CreativeAssetIntelligenceService';
import type { RawStockItem, StockSearchParams } from '@/server/providers/stock/IStockMediaProvider';
import {
  evaluateVisionRubricDecision,
  type VisionCandidateRubricInput,
  type VisionCandidateRubricResult,
} from '@/server/providers/vision/DeepInfraVisionProvider';

const FIXTURE_PATH = path.resolve(__dirname, '../fixtures/cp_v1_mxcr30by_6fa6fe4f.json');

function loadFixture(): CreativeProductionPlan {
  return JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf8'));
}

function makeCleanPlan(overrides?: {
  planId?: string;
  title?: string;
  logline?: string;
  aspectRatio?: '9:16' | '16:9';
  scenes?: CreativeScenePlan[];
}): CreativeProductionPlan {
  const base = loadFixture();
  const plan = structuredClone(base);
  const aspectRatio = overrides?.aspectRatio || '9:16';
  plan.planId = overrides?.planId || 'cp_batch4_test';
  plan.aspectRatio = aspectRatio;
  plan.resolution =
    aspectRatio === '16:9' ? { width: 1920, height: 1080, fps: 30 } : { width: 1080, height: 1920, fps: 30 };
  plan.language = 'en';
  plan.textDirection = 'ltr';
  plan.title = overrides?.title || 'PayFlow Instant Transfer';
  plan.logline = overrides?.logline || 'Send money in seconds from your smartphone.';
  plan.brandIdentity = {
    brandName: 'PayFlow',
    tagline: 'Tap. Send. Done.',
    primaryColor: '#0EA5E9',
    accentColor: '#F59E0B',
  };
  plan.creativeDirection = {
    ...plan.creativeDirection,
    overallCreativeConcept: 'Fast consumer mobile payment story with warm human moments',
  };
  if (overrides?.scenes) {
    plan.scenes = overrides.scenes;
  } else {
    plan.scenes = [structuredClone(base.scenes[0])];
  }
  plan.totalDurationSec = plan.scenes.reduce((sum, s) => sum + s.durationSec, 0);
  plan.requestedDurationSec = plan.totalDurationSec;
  return plan;
}

function makeStockItem(overrides: Partial<RawStockItem> & { id: string; title: string; tags: string[] }): RawStockItem {
  const mediaType = overrides.mediaType || 'video';
  return {
    provider: overrides.provider || 'pixabay',
    providerAssetId: overrides.providerAssetId || overrides.id,
    mediaType,
    previewUrl:
      overrides.previewUrl ||
      `https://cdn.mock-stock.local/media/${overrides.id}.${mediaType === 'image' ? 'jpg' : 'mp4'}`,
    thumbnailUrl: overrides.thumbnailUrl || `https://cdn.mock-stock.local/thumbs/${overrides.id}.jpg`,
    downloadUrl:
      overrides.downloadUrl ||
      `https://cdn.mock-stock.local/media/${overrides.id}.${mediaType === 'image' ? 'jpg' : 'mp4'}`,
    duration: overrides.duration ?? (mediaType === 'video' ? 6 : undefined),
    width: overrides.width ?? 1080,
    height: overrides.height ?? 1920,
    aspectRatio: overrides.aspectRatio ?? 9 / 16,
    sourcePageUrl: overrides.sourcePageUrl || `https://stock.mock.local/item/${overrides.id}`,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 1. 4-Layer AssetSearchSpec & Domain Isolation
// ---------------------------------------------------------------------------
async function testAssetSearchSpecAndDomainIsolation(): Promise<void> {
  const base = loadFixture();
  const payPlan = makeCleanPlan({
    title: 'PayFlow Tap',
    logline: 'Instant mobile wallet checkout',
  });
  const s1 = structuredClone(base.scenes[0]);
  s1.sceneNumber = 1;
  s1.sceneId = 'scene_pay_1';
  s1.title = 'Tap to Pay';
  s1.visualConcept = 'Person making a mobile phone payment on a sunlit cafe table with a subtle golden ripple';
  s1.artDirection = {
    environmentSetting: 'warm sunlit cafe table',
    lightingDesign: 'warm morning sunlight',
    visualMetaphor: 'instant tap payment',
    negativeSpaceZone: s1.artDirection?.negativeSpaceZone || 'top',
    compositionRole: 'split_editorial',
  };
  s1.requiredAssets = [
    {
      assetRequirementId: 'req_pay_1',
      assetKind: 'video_footage',
      role: 'hero_subject',
      description: 'phone payment with golden ripple',
      searchKeywords: ['phone payment with golden ripple', 'hand tapping smartphone screen'],
      visualStyleNotes: 'warm daylight minimal',
      priority: 'essential',
    },
  ];

  const paySpec = decomposeAssetSearchSpec(s1.requiredAssets[0], s1, payPlan);
  assert.ok(
    paySpec.synthesizableFx.some((fx) => fx.includes('golden ripple')),
    `Expected synthesizableFx to extract 'golden ripple', got: ${JSON.stringify(paySpec.synthesizableFx)}`
  );
  assert.strictEqual(
    paySpec.coreSubjectAction,
    'person paying with smartphone',
    `Expected clean smartphone payment subject, got "${paySpec.coreSubjectAction}"`
  );
  assert.ok(
    !/golden|ripple|glow|ghaymah|kubernetes|380ms|server|gpu/i.test(paySpec.coreSubjectAction),
    `coreSubjectAction leaked FX or domain jargon: "${paySpec.coreSubjectAction}"`
  );

  // Preserve physical gold thread / navy fabric while stripping golden ripple FX
  const fabricFx = extractSynthesizableFx('gold thread on navy fabric with golden ripple');
  assert.ok(fabricFx.fx.some((f) => f.includes('golden ripple')));
  const fabricReq: SceneRequiredAsset = {
    assetRequirementId: 'req_fabric_1',
    assetKind: 'video_footage',
    role: 'hero_subject',
    description: 'gold thread on navy fabric with golden ripple',
    searchKeywords: ['gold thread navy fabric'],
    visualStyleNotes: 'warm tungsten close-up',
    priority: 'essential',
  };
  const fabricScene = structuredClone(s1);
  fabricScene.visualConcept = 'Macro view of fine gold thread embroidery over dark navy woven fabric';
  const fabricPlan = makeCleanPlan({
    title: 'Al-Noor Atelier',
    logline: 'Handcrafted bespoke thobe tailoring with Japanese wool and gold thread',
  });
  const fabricSpec = decomposeAssetSearchSpec(fabricReq, fabricScene, fabricPlan);
  assert.ok(
    fabricSpec.coreSubjectAction.includes('gold') &&
      fabricSpec.coreSubjectAction.includes('thread') &&
      fabricSpec.coreSubjectAction.includes('navy') &&
      fabricSpec.coreSubjectAction.includes('fabric'),
    `Physical subject tokens must survive FX stripping, got "${fabricSpec.coreSubjectAction}"`
  );
  assert.ok(!/ripple/i.test(fabricSpec.coreSubjectAction), 'FX token ripple leaked into coreSubjectAction');

  const ladder = buildProgressiveQueryLadder(paySpec, 'vertical');
  assert.strictEqual(ladder.length, 3, 'Expected 3-tier progressive query ladder');
  assert.strictEqual(ladder[0].mediaType, 'video');
  assert.strictEqual(ladder[0].orientation, 'vertical');
  assert.strictEqual(ladder[1].mediaType, 'video');
  assert.strictEqual(ladder[1].orientation, 'all');
  assert.strictEqual(ladder[2].mediaType, 'image');
  for (const tier of ladder) {
    assert.ok(!/golden\s+ripple|ghaymah|kubernetes|380ms/i.test(tier.query), `Tier query leaked FX/jargon: ${tier.query}`);
  }

  // Domain isolation audit across both Pixabay search queries and FLUX.2 prompts
  const capturedQueries: string[] = [];
  const capturedFluxPrompts: string[] = [];
  await CreativeAssetIntelligenceService.resolveAndCompilePlan(
    makeCleanPlan({
      title: 'Atelier Embroidery',
      logline: 'Tailored garments with fine gold thread and woven navy wool',
      scenes: [fabricScene],
    }),
    {
      includeBackgroundMusic: false,
      includeSfx: false,
      generateVoiceover: false,
      disableS3Persistence: true,
      providers: {
        stockProvider: {
          name: 'mock-stock',
          searchVideos: async (p: StockSearchParams) => {
            capturedQueries.push(p.query);
            return [];
          },
          searchImages: async (p: StockSearchParams) => {
            capturedQueries.push(p.query);
            return [];
          },
        },
        imageProvider: {
          resolveDimensions: () => ({ width: 720, height: 1280, aspectRatio: '9:16' }),
          generateImage: async ({ prompt }) => {
            capturedFluxPrompts.push(prompt);
            return {
              provider: 'deepinfra',
              imageBuffer: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
              mimeType: 'image/png',
              width: 720,
              height: 1280,
              aspectRatio: '9:16',
              costUsd: 0.003,
              model: 'mock-flux',
              sourceType: 'b64_json',
            };
          },
        },
        visionProvider: null,
      },
    }
  );

  assert.ok(capturedQueries.length >= 2, 'Expected progressive ladder queries to run');
  assert.ok(capturedFluxPrompts.length >= 1, 'Expected FLUX.2 prompt when stock returned empty');
  const combinedText = [...capturedQueries, ...capturedFluxPrompts].join(' \n ').toLowerCase();
  for (const banned of ['ghaymah', 'kubernetes', '380ms', 'server rack', 'datacenter', 'obsidian monolith']) {
    assert.ok(!combinedText.includes(banned), `Unrelated domain term "${banned}" leaked into queries/FLUX prompt!`);
  }
  console.log(
    `  [PASS 1] 4-Layer AssetSearchSpec & Domain Isolation verified (subject="${paySpec.coreSubjectAction}", ladder=3 tiers, 0 Ghaymah/server leaks)`
  );
}

// ---------------------------------------------------------------------------
// 2. Calibrated Vision Rubric, Fail-Closed Error & FLUX.2 Rejection Guard
// ---------------------------------------------------------------------------
async function testCalibratedVisionAndFailClosed(): Promise<void> {
  // Deterministic rubric evaluator check (overrides LLM boolean drift)
  const cleanApproved = evaluateVisionRubricDecision({
    approved: false, // Even if raw boolean drifted, deterministic threshold approves clean 8/7/8/9 scores
    scores: {
      subjectRelevance: 8,
      actionRelevance: 7,
      framingAngleMatch: 8,
      compositionFit: 8,
      cleanlinessNoTextWatermark: 9,
      moodSuitability: 7,
    },
    hasBakedInText: false,
    hardBlockers: [],
    reason: 'Clean close-up of person tapping smartphone screen (compositor FX added later)',
  });
  assert.strictEqual(cleanApproved.approved, true, 'Clean candidate without compositor FX must be approved');

  const wrongAngleRejected = evaluateVisionRubricDecision({
    approved: true, // LLM hallucinated true despite wrong angle & blocker
    scores: {
      subjectRelevance: 7,
      actionRelevance: 6,
      framingAngleMatch: 3,
      compositionFit: 5,
      cleanlinessNoTextWatermark: 9,
      moodSuitability: 7,
    },
    hasBakedInText: false,
    hardBlockers: ['wrong_angle_back_of_device'],
    reason: 'Only back of phone visible',
  });
  assert.strictEqual(wrongAngleRejected.approved, false, 'wrong_angle_back_of_device must override LLM approved drift');

  const scene = structuredClone(loadFixture().scenes[0]);
  scene.sceneNumber = 1;
  scene.sceneId = 'scene_vision_1';
  scene.visualExecutionMode = 'stock_footage_broll';
  scene.visualConcept = 'Screen-facing close-up of person paying with smartphone and subtle golden ripple';
  scene.requiredAssets = [
    {
      assetRequirementId: 'req_phone_pay',
      assetKind: 'video_footage',
      role: 'hero_subject',
      description: 'phone payment with golden ripple',
      searchKeywords: ['person paying smartphone screen'],
      visualStyleNotes: 'screen-facing daylight',
      priority: 'essential',
    },
  ];
  const plan = makeCleanPlan({ scenes: [scene] });

  // 2a. Clean candidate WITHOUT golden ripples approved; back_of_phone & aerial_clouds rejected
  const backOfPhone = makeStockItem({
    id: 'stk_back_phone',
    title: 'Person holding smartphone back camera view',
    tags: ['person', 'paying', 'smartphone', 'back view', 'screen'],
  });
  const aerialClouds = makeStockItem({
    id: 'stk_clouds',
    title: 'Aerial clouds mountain sunset landscape',
    tags: ['clouds', 'sky', 'nature', 'warm', 'sunlight'],
  });
  const cleanPay = makeStockItem({
    id: 'stk_clean_pay',
    title: 'Close-up person paying with smartphone screen front view',
    tags: ['person', 'paying', 'smartphone', 'screen', 'front'],
  });

  const approvedRun = await CreativeAssetIntelligenceService.resolveAndCompilePlan(plan, {
    includeBackgroundMusic: false,
    includeSfx: false,
    generateVoiceover: false,
    includeGeneratedVisuals: false,
    disableS3Persistence: true,
    providers: {
      stockProvider: {
        name: 'pixabay',
        searchVideos: async () => [backOfPhone, aerialClouds, cleanPay],
        searchImages: async () => [],
      },
      visionProvider: {
        auditCandidateVisualRubric: async (input: VisionCandidateRubricInput): Promise<VisionCandidateRubricResult> => {
          if (input.imageUrl.includes('stk_back_phone')) {
            return {
              approved: false,
              relevant: false,
              confidence: 0.9,
              scores: {
                subjectRelevance: 7,
                actionRelevance: 6,
                framingAngleMatch: 2,
                compositionFit: 5,
                cleanlinessNoTextWatermark: 9,
                moodSuitability: 7,
              },
              hasBakedInText: false,
              detectedText: [],
              hardBlockers: ['wrong_angle_back_of_device'],
              reason: 'Shows back of phone instead of screen',
            };
          }
          if (input.imageUrl.includes('stk_clouds')) {
            return {
              approved: false,
              relevant: false,
              confidence: 0.95,
              scores: {
                subjectRelevance: 1,
                actionRelevance: 1,
                framingAngleMatch: 1,
                compositionFit: 3,
                cleanlinessNoTextWatermark: 9,
                moodSuitability: 5,
              },
              hasBakedInText: false,
              detectedText: [],
              hardBlockers: ['unrelated_subject'],
              reason: 'Unrelated aerial clouds landscape',
            };
          }
          return {
            approved: true,
            relevant: true,
            confidence: 0.94,
            scores: {
              subjectRelevance: 9,
              actionRelevance: 9,
              framingAngleMatch: 9,
              compositionFit: 8,
              cleanlinessNoTextWatermark: 9,
              moodSuitability: 8,
            },
            hasBakedInText: false,
            detectedText: [],
            hardBlockers: [],
            reason: 'Clear front-facing phone payment (no raw golden ripple needed)',
          };
        },
      },
    },
  });

  const boundPay = approvedRun.assetState.resolvedAssets['scene_vision_1::req_phone_pay'];
  assert.ok(boundPay, 'Expected clean phone payment clip to bind');
  assert.strictEqual(boundPay.providerAssetId, 'stk_clean_pay', 'Clean clip without golden ripple should win');
  const payDecision = approvedRun.resolutionReport.visualDecisions.find((d) => d.requirementId === 'req_phone_pay');
  assert.strictEqual(payDecision?.visionStatus, 'approved');

  // 2b. Vision throws 503 error on candidate with angle conflict (back view) -> fail closed (visionStatus='error', never bound)
  const lowConfBackPhone = makeStockItem({
    id: 'stk_503_back',
    title: 'Person paying with smartphone back view',
    tags: ['person', 'paying', 'smartphone', 'back view'],
  });
  const errorRun = await CreativeAssetIntelligenceService.resolveAndCompilePlan(plan, {
    includeBackgroundMusic: false,
    includeSfx: false,
    generateVoiceover: false,
    includeGeneratedVisuals: false,
    disableS3Persistence: true,
    providers: {
      stockProvider: {
        name: 'pixabay',
        searchVideos: async () => [lowConfBackPhone],
        searchImages: async () => [],
      },
      visionProvider: {
        auditCandidateVisualRubric: async () => {
          throw new Error('503 Service Unavailable');
        },
      },
    },
  });
  assert.strictEqual(
    errorRun.assetState.resolvedAssets['scene_vision_1::req_phone_pay'],
    undefined,
    'Fail-closed invariant: unrelated/conflicting stock must NOT bind when Vision throws 503'
  );
  assert.strictEqual(
    errorRun.assetState.resolvedSceneBackdrops['scene_vision_1'],
    undefined,
    'Fail-closed invariant: Pass 4 must not silently bind unrelated backdrop on Vision 503'
  );
  const errDecision = errorRun.resolutionReport.visualDecisions.find(
    (d) => d.visionStatus === 'error'
  );
  assert.ok(errDecision, 'Expected provenance to record explicit visionStatus="error" on Vision 503');
  assert.notStrictEqual(errDecision?.decision, 'pixabay_stock_to_s3');

  // 2c. Failed FLUX.2 plate must NEVER be silently bound
  const fluxFailRun = await CreativeAssetIntelligenceService.resolveAndCompilePlan(plan, {
    includeBackgroundMusic: false,
    includeSfx: false,
    generateVoiceover: false,
    includeStockMedia: false,
    disableS3Persistence: true,
    providers: {
      stockProvider: null,
      imageProvider: {
        resolveDimensions: () => ({ width: 720, height: 1280, aspectRatio: '9:16' }),
        generateImage: async () => ({
          provider: 'deepinfra',
          imageBuffer: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]),
          mimeType: 'image/png',
          width: 720,
          height: 1280,
          aspectRatio: '9:16',
          costUsd: 0.003,
          model: 'mock-flux',
          sourceType: 'b64_json',
        }),
      },
      visionProvider: {
        auditCandidateImageRelevance: async () => ({
          relevant: false,
          confidence: 0.92,
          hasBakedInText: true,
          detectedText: ['LOREM IPSUM 99%'],
          reason: 'Baked fake UI promo text inside FLUX plate',
        }),
      },
    },
  });
  assert.strictEqual(
    fluxFailRun.assetState.resolvedAssets['scene_vision_1::req_phone_pay'],
    undefined,
    'Rejected FLUX.2 plate must NOT be bound to resolvedAssets'
  );
  const fluxDecision = fluxFailRun.resolutionReport.visualDecisions.find((d) => d.provider === 'deepinfra_flux');
  assert.strictEqual(fluxDecision?.decision, 'skipped');
  assert.strictEqual(fluxDecision?.visionStatus, 'rejected');

  console.log(
    '  [PASS 2] Calibrated Vision Rubric, 503 Fail-Closed & FLUX.2 Rejection Guardrail verified'
  );
}

// ---------------------------------------------------------------------------
// 3. Rejection Cache & Zero Duplicate Audits Across Pass 2 / Pass 4 / Sibling Scenes
// ---------------------------------------------------------------------------
async function testRejectionCacheZeroDuplicateAudits(): Promise<void> {
  const base = loadFixture();
  const makeFabricScene = (num: number, id: string): CreativeScenePlan => {
    const sc = structuredClone(base.scenes[0]);
    sc.sceneNumber = num;
    sc.sceneId = id;
    sc.title = `Craft Scene ${num}`;
    sc.visualExecutionMode = 'stock_footage_broll';
    sc.visualConcept = 'Close-up of gold thread stitched on dark navy fabric';
    sc.requiredAssets = [
      {
        assetRequirementId: `req_fab_${num}`,
        assetKind: 'video_footage',
        role: 'hero_subject',
        description: 'gold thread on navy fabric',
        searchKeywords: ['gold thread navy fabric'],
        visualStyleNotes: 'close up detail',
        priority: 'essential',
      },
    ];
    return sc;
  };

  const plan = makeCleanPlan({
    title: 'Navy & Gold Atelier',
    scenes: [makeFabricScene(1, 'scene_cache_1'), makeFabricScene(2, 'scene_cache_2')],
  });

  const sharedBadCandidate = makeStockItem({
    id: 'stk_bad_vision_1',
    title: 'Gold thread navy fabric close up macro',
    tags: ['gold', 'thread', 'navy', 'fabric', 'close up'],
  });
  const sharedGoodCandidate1 = makeStockItem({
    id: 'stk_good_1',
    title: 'Artisan gold thread navy fabric close up',
    tags: ['gold', 'thread', 'navy', 'fabric', 'close up'],
  });
  const sharedGoodCandidate2 = makeStockItem({
    id: 'stk_good_2',
    title: 'Tailor stitching gold thread navy fabric close up',
    tags: ['gold', 'thread', 'navy', 'fabric', 'close up'],
  });

  const auditCallsByUrl = new Map<string, number>();
  const run = await CreativeAssetIntelligenceService.resolveAndCompilePlan(plan, {
    concurrency: 1, // Force sequential Pass2->Pass4->Scene2 traversal of exact same candidate pool
    includeBackgroundMusic: false,
    includeSfx: false,
    generateVoiceover: false,
    includeGeneratedVisuals: false,
    disableS3Persistence: true,
    providers: {
      stockProvider: {
        name: 'pixabay',
        searchVideos: async () => [sharedBadCandidate, sharedGoodCandidate1, sharedGoodCandidate2],
        searchImages: async () => [sharedBadCandidate],
      },
      visionProvider: {
        auditCandidateVisualRubric: async (input) => {
          auditCallsByUrl.set(input.imageUrl, (auditCallsByUrl.get(input.imageUrl) || 0) + 1);
          if (input.imageUrl.includes('stk_bad_vision_1')) {
            return {
              approved: false,
              relevant: false,
              confidence: 0.95,
              scores: {
                subjectRelevance: 7,
                actionRelevance: 6,
                framingAngleMatch: 7,
                compositionFit: 6,
                cleanlinessNoTextWatermark: 2,
                moodSuitability: 7,
              },
              hasBakedInText: true,
              detectedText: ['STOCK WATERMARK'],
              hardBlockers: ['watermark'],
              reason: 'Stock candidate has baked-in watermark',
            };
          }
          return {
            approved: true,
            relevant: true,
            confidence: 0.92,
            scores: {
              subjectRelevance: 9,
              actionRelevance: 8,
              framingAngleMatch: 8,
              compositionFit: 8,
              cleanlinessNoTextWatermark: 9,
              moodSuitability: 8,
            },
            hasBakedInText: false,
            detectedText: [],
            hardBlockers: [],
            reason: 'Clean macro craft footage',
          };
        },
      },
    },
  });

  const badThumbUrl = sharedBadCandidate.thumbnailUrl;
  assert.strictEqual(
    auditCallsByUrl.get(badThumbUrl),
    1,
    `Rejected candidate ${badThumbUrl} must be Vision-audited at most once across Pass 2 / Pass 4 / sibling scenes, got ${auditCallsByUrl.get(badThumbUrl)}`
  );

  // Also ensure winning stock clip is not duplicated across scenes 1 & 2
  const b1 = run.assetState.resolvedAssets['scene_cache_1::req_fab_1'];
  const b2 = run.assetState.resolvedAssets['scene_cache_2::req_fab_2'];
  assert.ok(b1 && b2, 'Both sibling scenes should resolve distinct approved stock clips');
  assert.notStrictEqual(b1.providerAssetId, b2.providerAssetId, 'Sibling scenes must not duplicate winning stock ID');

  // Verify same-scene Pass 2 -> Pass 4 duplicate protection when all stock fails
  const singleFailPlan = makeCleanPlan({ scenes: [makeFabricScene(1, 'scene_fail_once')] });
  const pass2Pass4AuditCounts = new Map<string, number>();
  await CreativeAssetIntelligenceService.resolveAndCompilePlan(singleFailPlan, {
    includeBackgroundMusic: false,
    includeSfx: false,
    generateVoiceover: false,
    includeGeneratedVisuals: false,
    disableS3Persistence: true,
    providers: {
      stockProvider: {
        name: 'pixabay',
        searchVideos: async () => [sharedBadCandidate],
        searchImages: async () => [sharedBadCandidate],
      },
      visionProvider: {
        auditCandidateVisualRubric: async (input) => {
          pass2Pass4AuditCounts.set(input.imageUrl, (pass2Pass4AuditCounts.get(input.imageUrl) || 0) + 1);
          return {
            approved: false,
            relevant: false,
            confidence: 0.9,
            scores: {
              subjectRelevance: 6,
              actionRelevance: 5,
              framingAngleMatch: 5,
              compositionFit: 5,
              cleanlinessNoTextWatermark: 2,
              moodSuitability: 5,
            },
            hasBakedInText: true,
            detectedText: ['DEMO'],
            hardBlockers: ['watermark'],
            reason: 'Rejected once',
          };
        },
      },
    },
  });
  assert.strictEqual(
    pass2Pass4AuditCounts.get(badThumbUrl),
    1,
    `Pass 4 must reuse Pass 2 rejection cache without re-auditing ${badThumbUrl}`
  );

  console.log(
    `  [PASS 3] Per-Job Rejection Cache & Zero Duplicate Audits verified (badAudits=${auditCallsByUrl.get(badThumbUrl)}, Pass2->Pass4=${pass2Pass4AuditCounts.get(badThumbUrl)})`
  );
}

// ---------------------------------------------------------------------------
// 4. User Media Priority & Product UI Grounding + SceneCompiler Mockup Check
// ---------------------------------------------------------------------------
async function testUserMediaPriorityAndProductGrounding(): Promise<void> {
  const base = loadFixture();
  const uiScene1 = structuredClone(base.scenes[3]);
  uiScene1.sceneNumber = 1;
  uiScene1.sceneId = 'scene_ui_uploaded';
  uiScene1.visualExecutionMode = 'editorial_ui_showcase';
  uiScene1.layoutArchetype = 'product_showcase';
  uiScene1.requiredAssets = [
    {
      assetRequirementId: 'req_dashboard_ui',
      assetKind: 'ui_screen',
      role: 'hero_subject',
      description: 'Live analytics dashboard UI screen showing weekly retention charts',
      searchKeywords: ['analytics dashboard', 'ui screen'],
      visualStyleNotes: 'clean product screenshot',
      // Note: matchedUserAssetId intentionally OMITTED to verify Pass 1 auto-grounding!
      priority: 'essential',
    },
  ];

  const uiScene2 = structuredClone(uiScene1);
  uiScene2.sceneNumber = 2;
  uiScene2.sceneId = 'scene_ui_procedural';
  uiScene2.requiredAssets = [
    {
      assetRequirementId: 'req_ui_no_upload',
      assetKind: 'ui_screen',
      role: 'hero_subject',
      description: 'Secondary settings screen overview',
      searchKeywords: ['settings ui'],
      visualStyleNotes: 'clean product ui mockup',
      priority: 'essential',
    },
  ];

  const uploadedScreenshot: ResolvedExternalAsset = {
    assetRequirementId: 'upload_user_1',
    url: 'https://assets.mock.local/user/live-dashboard-screenshot.png',
    proxyUrl: '/api/asset-proxy?url=https%3A%2F%2Fassets.mock.local%2Fuser%2Flive-dashboard-screenshot.png',
    mediaType: 'image',
    layerRole: 'replace_zone',
    name: 'Live Dashboard ui_screenshot',
    title: 'Analytics UI Dashboard Screen',
  };

  let fluxCalled = 0;
  let stockCalled = 0;

  const uiPlan169 = makeCleanPlan({
    aspectRatio: '16:9',
    title: 'MetricPulse UI',
    scenes: [uiScene1, uiScene2],
  });

  const uiResult = await CreativeAssetIntelligenceService.resolveAndCompilePlan(uiPlan169, {
    includeBackgroundMusic: false,
    includeSfx: false,
    generateVoiceover: false,
    disableS3Persistence: true,
    existingResolvedAssets: {
      upload_user_1: uploadedScreenshot,
    },
    providers: {
      stockProvider: {
        name: 'pixabay',
        searchVideos: async () => {
          stockCalled += 1;
          return [];
        },
        searchImages: async () => {
          stockCalled += 1;
          return [];
        },
      },
      imageProvider: {
        resolveDimensions: () => ({ width: 1280, height: 720, aspectRatio: '16:9' }),
        generateImage: async () => {
          fluxCalled += 1;
          return {
            provider: 'deepinfra',
            imageBuffer: Buffer.from([137, 80, 78, 71]),
            mimeType: 'image/png',
            width: 1280,
            height: 720,
            aspectRatio: '16:9',
            costUsd: 0.003,
            model: 'mock-flux',
            sourceType: 'b64_json',
          };
        },
      },
      visionProvider: null,
    },
  });

  assert.strictEqual(fluxCalled, 0, 'Product/UI scenes must NEVER hallucinate fake FLUX.2 UI plates');
  assert.strictEqual(stockCalled, 0, 'Product/UI scenes must skip stock B-roll queries');

  const d1 = uiResult.resolutionReport.visualDecisions.find((d) => d.sceneId === 'scene_ui_uploaded');
  assert.strictEqual(d1?.decision, 'existing_user_asset', 'Uploaded UI screenshot must auto-bind in Pass 1');
  const d2 = uiResult.resolutionReport.visualDecisions.find((d) => d.sceneId === 'scene_ui_procedural');
  assert.strictEqual(d2?.decision, 'product_ui', 'UI scene without upload must route to product_ui composition');

  // Compile through SceneCompiler for both 16:9 (browser_window) and 9:16 (mobile_phone)
  const compiled169Elements = uiResult.compiledProject.scenes[0].document.elements;
  const hasBrowserWindowAndImg169 =
    compiled169Elements.some((el) => el.id.includes('mockup') || el.name?.toLowerCase().includes('browser')) &&
    compiled169Elements.some(
      (el) =>
        el.type === 'image' &&
        String(el.src || el.mediaUrl || el.url || '').includes('live-dashboard-screenshot.png')
    );
  assert.ok(hasBrowserWindowAndImg169, 'Expected 16:9 SceneCompiler output to frame uploaded screenshot inside browser_window');

  const uiPlan916 = makeCleanPlan({
    aspectRatio: '9:16',
    title: 'MetricPulse Mobile',
    scenes: [structuredClone(uiScene1)],
  });
  const compiled916 = SceneCompiler.compileProductionPlan(uiPlan916, {
    resolvedAssets: {
      'scene_ui_uploaded::req_dashboard_ui': uploadedScreenshot,
    },
  });
  const compiled916Elements = compiled916.scenes[0].document.elements;
  const hasPhoneBezelAndImg916 =
    compiled916Elements.some((el) => el.id.includes('mockup') || el.id.includes('notch')) &&
    compiled916Elements.some(
      (el) =>
        el.type === 'image' &&
        String(el.src || el.mediaUrl || el.url || '').includes('live-dashboard-screenshot.png')
    );
  assert.ok(hasPhoneBezelAndImg916, 'Expected 9:16 SceneCompiler output to frame uploaded screenshot inside mobile_phone mockup');

  console.log(
    `  [PASS 4] User Media Auto-Grounding & Product UI Mockups verified (fluxCalled=${fluxCalled}, stockCalled=${stockCalled}, 16:9=browser_window, 9:16=mobile_phone)`
  );
}

// ---------------------------------------------------------------------------
// 5. Bounded Concurrency, Batched Checkpoints & Deterministic Ascending Order
// ---------------------------------------------------------------------------
async function testBoundedConcurrencyAndDeterminism(): Promise<void> {
  const base = loadFixture();
  const sixScenes: CreativeScenePlan[] = Array.from({ length: 6 }, (_, i) => {
    const num = i + 1;
    const sc = structuredClone(base.scenes[i % base.scenes.length]);
    sc.sceneNumber = num;
    sc.sceneId = `scene_conc_${num}`;
    sc.title = `Step ${num}`;
    sc.visualExecutionMode = 'stock_footage_broll';
    sc.layoutArchetype = 'split_editorial';
    sc.artDirection = {
      environmentSetting: sc.artDirection?.environmentSetting || 'clean bright studio warehouse',
      lightingDesign: sc.artDirection?.lightingDesign || 'crisp commercial daylight',
      visualMetaphor: sc.artDirection?.visualMetaphor || 'reliable fulfillment',
      negativeSpaceZone: sc.artDirection?.negativeSpaceZone || 'top',
      compositionRole: 'split_editorial',
    };
    sc.visualConcept = `Worker inspecting package box ${num} in bright studio`;
    sc.requiredAssets = [
      {
        assetRequirementId: `req_conc_${num}`,
        assetKind: 'video_footage',
        role: 'hero_subject',
        description: `worker packing box ${num}`,
        searchKeywords: [`worker packing box ${num}`],
        visualStyleNotes: 'crisp daylight',
        priority: 'essential',
      },
    ];
    return sc;
  });

  const plan = makeCleanPlan({
    title: 'SwiftShip Logistics',
    scenes: sixScenes,
  });

  const SIMULATED_DELAY_MS = 90;
  let sequentialSumMs = 0;
  let maxConcurrentStockCalls = 0;
  let activeStockCalls = 0;
  const progressEvents: Array<{ phase: string; sceneNumber?: number; hasCheckpoint: boolean; processed?: number[] }> = [];

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const tStart = Date.now();
  const result = await CreativeAssetIntelligenceService.resolveAndCompilePlan(plan, {
    concurrency: 3,
    includeBackgroundMusic: false,
    includeSfx: false,
    generateVoiceover: false,
    includeGeneratedVisuals: false,
    disableS3Persistence: true,
    onProgress: (ev) => {
      progressEvents.push({
        phase: ev.phase,
        sceneNumber: ev.sceneNumber,
        hasCheckpoint: Boolean(ev.checkpoint),
        processed: ev.checkpoint?.processedSceneNumbers,
      });
    },
    providers: {
      stockProvider: {
        name: 'pixabay',
        searchVideos: async (params) => {
          activeStockCalls += 1;
          maxConcurrentStockCalls = Math.max(maxConcurrentStockCalls, activeStockCalls);
          sequentialSumMs += SIMULATED_DELAY_MS;
          await sleep(SIMULATED_DELAY_MS);
          activeStockCalls -= 1;
          const m = params.query.match(/(\d+)/);
          const idx = m ? m[1] : String(sequentialSumMs);
          return [
            makeStockItem({
              id: `stk_conc_${idx}_${Math.random().toString(36).slice(2, 6)}`,
              title: `Worker packing box ${idx} in warehouse`,
              tags: ['worker', 'packing', 'box', String(idx)],
            }),
          ];
        },
        searchImages: async () => [],
      },
      visionProvider: {
        auditCandidateVisualRubric: async () => {
          sequentialSumMs += SIMULATED_DELAY_MS;
          await sleep(SIMULATED_DELAY_MS);
          return {
            approved: true,
            relevant: true,
            confidence: 0.9,
            scores: {
              subjectRelevance: 8,
              actionRelevance: 8,
              framingAngleMatch: 8,
              compositionFit: 8,
              cleanlinessNoTextWatermark: 9,
              moodSuitability: 8,
            },
            hasBakedInText: false,
            detectedText: [],
            hardBlockers: [],
            reason: 'Clean match',
          };
        },
      },
    },
  });
  const wallClockMs = Date.now() - tStart;

  assert.ok(
    wallClockMs < sequentialSumMs * 0.7,
    `Expected concurrency=3 wallClock (${wallClockMs}ms) < 0.7 * sequentialSum (${(sequentialSumMs * 0.7).toFixed(0)}ms)`
  );
  assert.ok(maxConcurrentStockCalls >= 2 && maxConcurrentStockCalls <= 3, `Expected bounded concurrency 2..3, observed ${maxConcurrentStockCalls}`);

  const checkpointEvents = progressEvents.filter((e) => e.phase === 'visuals' && e.hasCheckpoint);
  assert.strictEqual(checkpointEvents.length, 6, `Expected <=1 batched checkpoint per scene (6 total), got ${checkpointEvents.length}`);
  for (const ev of checkpointEvents) {
    const nums = ev.processed || [];
    const sorted = [...nums].sort((a, b) => a - b);
    assert.deepStrictEqual(nums, sorted, `Checkpoint processedSceneNumbers not sorted ascending: ${JSON.stringify(nums)}`);
  }

  assert.deepStrictEqual(
    result.resolutionReport.processedSceneNumbers,
    [1, 2, 3, 4, 5, 6],
    'processedSceneNumbers must preserve deterministic ascending order [1..6]'
  );
  const decisionSceneNums = result.resolutionReport.visualDecisions.map((d) => d.sceneNumber);
  const sortedDecisionNums = [...decisionSceneNums].sort((a, b) => a - b);
  assert.deepStrictEqual(
    decisionSceneNums,
    sortedDecisionNums,
    `visualDecisions must merge in deterministic ascending sceneNumber order, got ${JSON.stringify(decisionSceneNums)}`
  );

  console.log(
    `  [PASS 5] Bounded Concurrency & Determinism verified (wall=${wallClockMs}ms vs seqSum=${sequentialSumMs}ms, ratio=${(wallClockMs / sequentialSumMs).toFixed(2)}, maxConcurrent=${maxConcurrentStockCalls}, checkpoints=${checkpointEvents.length}/6)`
  );
}

async function runAllBatch4Verification(): Promise<void> {
  console.log('=== Running Batch 4 Asset Intelligence Verification Suite (Zero Paid APIs) ===');
  await testAssetSearchSpecAndDomainIsolation();
  await testCalibratedVisionAndFailClosed();
  await testRejectionCacheZeroDuplicateAudits();
  await testUserMediaPriorityAndProductGrounding();
  await testBoundedConcurrencyAndDeterminism();
  console.log('=== ALL 5 BATCH 4 VERIFICATION PILLARS PASSED ===');
}

runAllBatch4Verification().catch((err) => {
  console.error('Batch 4 verification failed:', err);
  process.exit(1);
});
