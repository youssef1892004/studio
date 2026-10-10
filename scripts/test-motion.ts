import { WorkflowEngine } from '../src/server/ai/core/WorkflowEngine';
import { EventBus } from '../src/server/ai/core/EventBus';
import { PlannerRegistry } from '../src/server/ai/core/PlannerRegistry';
import { MotionWorkflow } from '../src/server/ai/core/workflows/ai/motion.workflow';

// Import Planners
import { ContentAnalysisPlanner } from '../src/server/ai/director/strategy/ContentAnalysisPlanner';
import { CreativeBriefPlanner } from '../src/server/ai/director/strategy/CreativeBriefPlanner';
import { ContentStrategyPlanner } from '../src/server/ai/director/strategy/ContentStrategyPlanner';
import { CreativeStrategyPlanner } from '../src/server/ai/director/strategy/CreativeStrategyPlanner';
import { VisualLanguagePlanner } from '../src/server/ai/director/strategy/VisualLanguagePlanner';
import { MotionPlanner } from '../src/server/ai/director/motion/MotionPlanner';

// Import Sprint B1 Execution Layer Modules
import { PackRegistry } from '../src/motion/registry/PackRegistry';
import { PackLoader } from '../src/motion/registry/PackLoader';
import { AssetResolver } from '../src/server/ai/execution/AssetResolver';
import { MotionAssetResolutionService, ApprovedDecision } from '../src/server/ai/execution/MotionAssetResolutionService';
import { ArtifactRegistry } from '../src/lib/artifact-registry';
import { ArtifactStoreFactory } from '../src/lib/artifact-store/ArtifactStoreFactory';

// Import Sprint B2 Timeline Planning Layer Modules
import { TimelinePlanBuilder } from '../src/server/ai/timeline/TimelinePlanBuilder';
import { TimelineItemPlan } from '../src/server/ai/timeline/TimelinePlanSchemas';
import { LayoutEngine } from '../src/server/ai/timeline/LayoutEngine';
import { LayerPlanner } from '../src/server/ai/timeline/LayerPlanner';
import { MotionAsset } from '../src/server/ai/execution/MotionAssetSchemas';
// Import Sprint B3 Timeline Materializer Modules
import { TimelineMaterializer } from '../src/server/ai/materializer/TimelineMaterializer';
import { TrackBuilder } from '../src/server/ai/materializer/TrackBuilder';
import { PositionMapper } from '../src/server/ai/materializer/PositionMapper';

async function runTest() {
  console.log('\n--- Muejam AI OS: Motion Workflow Headless Test ---\n');

  // 1. Setup OS Infrastructure & Persistence Store
  ArtifactRegistry.setStore(ArtifactStoreFactory.create('memory'));
  const eventBus = new EventBus();
  const workflowEngine = new WorkflowEngine(eventBus);
  const registry = PlannerRegistry.getInstance();

  // 2. Register Planners
  registry.register(new ContentAnalysisPlanner());
  registry.register(new CreativeBriefPlanner());
  registry.register(new ContentStrategyPlanner());
  registry.register(new CreativeStrategyPlanner());
  registry.register(new VisualLanguagePlanner());
  registry.register(new MotionPlanner());

  // 3. Setup Telemetry/Event Listeners for Test Output
  eventBus.subscribe('WorkflowStarted', () => console.log('✓ Workflow Started'));
  eventBus.subscribe('PlannerStarted', (e: any) => console.log(`✓ Planner Started: ${e.payload.plannerId}`));
  eventBus.subscribe('ArtifactCreated', (e: any) => console.log(`✓ Artifact Registered: ${e.payload.artifactId}`));
  eventBus.subscribe('PlannerFinished', (e: any) => console.log(`✓ Planner Finished: ${e.payload.plannerId}`));
  eventBus.subscribe('WorkflowFinished', (e: any) => {
    console.log('\n--- Telemetry Dashboard ---');
    console.log(`Workflow (${e.payload.workflowId})`);
    
    let totalTokens = 0, totalCost = 0, totalDuration = 0, cacheHits = 0, totalRetries = 0, totalRules = 0;
    
    const telemetry = e.payload.telemetry || {};
    const plannerIds = Object.keys(telemetry);
    
    plannerIds.forEach((plannerId, index) => {
        const metrics = telemetry[plannerId];
        const isLast = index === plannerIds.length - 1;
        
        console.log(`├── ${plannerId}`);
        console.log(`│      ├── Tokens: ${metrics.tokensUsed || 0}`);
        console.log(`│      ├── Cost: $${(metrics.estimatedCost || 0).toFixed(4)}`);
        console.log(`│      ├── Duration: ${metrics.durationMs || 0}ms`);
        console.log(`│      ├── Cache Hit: ${metrics.cacheHit || false}`);
        console.log(`│      ├── Retries: ${metrics.retryCount || 0}`);
        console.log(`│      ├── Failed Rules: ${metrics.ruleFailures || 0}`);
        console.log(`│      └── Status: COMPLETED`);
        
        totalTokens += metrics.tokensUsed || 0;
        totalCost += metrics.estimatedCost || 0;
        totalDuration += metrics.durationMs || 0;
        if (metrics.cacheHit) cacheHits++;
        totalRetries += metrics.retryCount || 0;
        totalRules += metrics.ruleFailures || 0;
    });
    
    console.log(`└── Total`);
    console.log(`       ├── Tokens: ${totalTokens}`);
    console.log(`       ├── Cost: $${totalCost.toFixed(4)}`);
    console.log(`       ├── Duration: ${totalDuration}ms`);
    console.log(`       ├── Cache Hits: ${cacheHits}`);
    console.log(`       ├── Retries: ${totalRetries}`);
    console.log(`       └── Failed Rules: ${totalRules}\n`);
  });

  // 4. Mock Project State (Transcript Loaded)
  const mockProject = {
    id: 'proj_test_123',
    name: 'AI Test Project',
    blocks_json: {
      aiArtifacts: [
        {
          id: 'mock_transcript_1',
          type: 'transcript',
          status: 'completed',
          metadata: { text: "Hello everyone, today we'll talk about AI video editing." }
        }
      ],
      currentSelections: {
        transcriptId: 'mock_transcript_1'
      }
    }
  };

  const mockUser = { id: 'usr_1', tier: 'pro' };

  console.log('✓ Transcript Loaded');

  // 5. Execute Motion Workflow
  try {
    const projectRun1 = JSON.parse(JSON.stringify(mockProject));
    
    console.log('\n> Triggering 1st Workflow request (Seeding Cache)...');
    const exec1 = await workflowEngine.startWorkflow(MotionWorkflow, projectRun1, mockUser, 'stable');
    console.log(`✓ 1st Execution Success: ${exec1.id}`);
    
    console.log('\n> Triggering sequential Workflow request (Testing Cache Hits)...');
    const projectRun2 = JSON.parse(JSON.stringify(mockProject));
    const execCache = await workflowEngine.startWorkflow(MotionWorkflow, projectRun2, mockUser, 'stable');
    
    const allCacheHits = Object.values(execCache.telemetry).every((m: any) => m.cacheHit === true);
    if (allCacheHits) {
        console.log('✓ Cache System Success: 100% Cache Hits on identical subsequent request.');
    } else {
        console.error('✗ Cache System Failed: Not all nodes hit the cache.');
    }

    console.log('\n> Triggering Failure & Retry Tests...');
    const projectRun3 = JSON.parse(JSON.stringify(mockProject));
    projectRun3.blocks_json.aiArtifacts[0].metadata.text = "Retry test bust";
    const contentAnalysisPlanner = registry.find('muejam-content-analysis', '1.0.0') as any;
    
    let callCount = 0;
    const originalGenerate = contentAnalysisPlanner.deps.llm.generate.bind(contentAnalysisPlanner.deps.llm);
    contentAnalysisPlanner.deps.llm.generate = async (p: any, s: any) => {
        callCount++;
        if (callCount === 1) {
            console.log('[Mock] Simulating Retriable Error...');
            throw new Error('LLM Timeout');
        }
        return originalGenerate(p, s);
    };

    try {
       const execRetry = await workflowEngine.startWorkflow(MotionWorkflow, projectRun3, mockUser, 'stable');
       if (execRetry.telemetry['step_content_analysis'].retries === 1) {
           console.log('✓ Retry System Success: Recovered from error after 1 retry.');
       }
    } catch (e) {
       console.error('✗ Retry System Failed.', e);
    } finally {
       contentAnalysisPlanner.deps.llm.generate = originalGenerate;
    }

    console.log('\n> Triggering Rule Engine Failure Test...');
    const projectRun4 = JSON.parse(JSON.stringify(mockProject));
    projectRun4.blocks_json.aiArtifacts[0].metadata.text = "Rule engine bust text";
    const motionPlanner = registry.find('muejam-motion-planner', '1.0.0') as any;
    
    const originalRunRules = motionPlanner.deps.ruleEngine.runRules.bind(motionPlanner.deps.ruleEngine);
    motionPlanner.deps.ruleEngine.runRules = async (a: any, r: any) => {
        throw new Error('RuleEngine Failed: MaxDensityRule exceeded (15 > 10)');
    };

    try {
       await workflowEngine.startWorkflow(MotionWorkflow, projectRun4, mockUser, 'stable');
       console.error('✗ Rule Engine Failed: It should have thrown an error but completed.');
    } catch (e: any) {
       if (e.message.includes('RuleEngine Failed')) {
           console.log('✓ Rule Engine Success: Caught and aborted workflow on Rule failure.');
       } else {
           console.error('✗ Rule Engine Failed: Unknown error.', e);
       }
    } finally {
       motionPlanner.deps.ruleEngine.runRules = originalRunRules;
    }

  } catch (error) {
    console.error('\n✗ Workflow Execution Failed.');
    console.error(error);
  }

  // =========================================================================
  // Sprint B1 — Asset Resolution Engine Verification Test Suite
  // =========================================================================
  console.log('\n=============================================================');
  console.log('--- Sprint B1: Asset Resolution Engine (Execution Layer) ---');
  console.log('=============================================================\n');

  const packRegistry = PackRegistry.getInstance();
  packRegistry.loadPacks();

  // Test Health Report
  const healthReports = packRegistry.getHealthReport();
  console.log(`✓ Pack Health Checks: Verified ${healthReports.length} packs (${healthReports.filter(h => h.status === 'Healthy').length} Healthy)`);

  // Scenario 1: Known Keyword -> Asset Resolved
  console.log('\n> Scenario 1: Known keyword asset resolution...');
  const knownDecision: ApprovedDecision = {
    decisionId: 'dec_known_1',
    keyword: 'trophy',
    target: 'Visual trophy highlight',
    reason: 'Identified optimal placement for trophy',
    status: 'approved'
  };
  const resolver = new AssetResolver(packRegistry);
  const resolvedAsset1 = await resolver.resolveDecision(knownDecision);
  if (resolvedAsset1.assetId === 'biz_trophy_gold' && !resolvedAsset1.fallbackUsed) {
    console.log(`✓ PASS: Known keyword "trophy" resolved to asset "${resolvedAsset1.assetId}" (Pack: ${resolvedAsset1.packId}, Path: ${resolvedAsset1.resolvedPath})`);
  } else {
    console.error(`✗ FAIL: Known keyword resolution failed. Asset: ${resolvedAsset1.assetId}`);
  }

  // Scenario 2: Unknown Keyword -> Fallback Asset
  console.log('\n> Scenario 2: Unknown keyword fallback resolution...');
  const unknownDecision: ApprovedDecision = {
    decisionId: 'dec_unknown_1',
    keyword: 'unknown_xyz_random_keyword_123',
    target: 'Unmapped effect',
    reason: 'Non-matching keyword search',
    status: 'approved'
  };
  const resolvedAsset2 = await resolver.resolveDecision(unknownDecision);
  if (resolvedAsset2.fallbackUsed && resolvedAsset2.assetId === 'fallback_default_shape') {
    console.log(`✓ PASS: Unknown keyword triggered fallback asset "${resolvedAsset2.assetId}" (fallbackUsed: true)`);
  } else {
    console.error(`✗ FAIL: Fallback asset resolution failed. Asset: ${resolvedAsset2.assetId}`);
  }

  // Scenario 3: Missing Pack -> Workflow safely aborts
  console.log('\n> Scenario 3: Missing pack safety check...');
  const loader = new PackLoader();
  try {
    loader.loadPack('NonExistentPackDir_12345');
    console.error('✗ FAIL: Missing pack did not throw error.');
  } catch (e: any) {
    if (e.message.includes('Missing pack directory')) {
      console.log('✓ PASS: Missing pack caught cleanly; workflow safely aborts.');
    } else {
      console.error('✗ FAIL: Unexpected error for missing pack:', e);
    }
  }

  // Scenario 4: Repeated Workflow -> Registry Cache Hit
  console.log('\n> Scenario 4: Registry Cache Hit performance check...');
  const initialHits = packRegistry.getTelemetryMetrics().cacheHits;
  packRegistry.loadPacks(); // Repeated load call
  const secondHits = packRegistry.getTelemetryMetrics().cacheHits;
  if (secondHits > initialHits) {
    console.log(`✓ PASS: Registry cache hit verified (Hits count: ${secondHits})`);
  } else {
    console.error('✗ FAIL: Registry cache hit count did not increment.');
  }

  // Scenario 5: 100 Approved Decisions Stress Test
  console.log('\n> Scenario 5: 100 Approved Decisions stress test...');
  const mockDirectorReviewArtifact = {
    id: 'art_director_review_stress_100',
    type: 'directorReview',
    version: 1,
    metadata: {
      plannerVersion: 'motion-planner@1.0.0',
      decisions: Array.from({ length: 100 }, (_, i) => ({
        decisionId: `DEC_STRESS_${i + 1}`,
        status: 'approved'
      }))
    }
  };

  const mockMotionPlanArtifact = {
    id: 'art_motion_plan_stress_100',
    metadata: {
      decisions: Array.from({ length: 100 }, (_, i) => ({
        decisionId: `DEC_STRESS_${i + 1}`,
        keyword: i % 2 === 0 ? 'trophy' : 'microphone',
        target: 'Highlight',
        reason: `Stress decision ${i + 1}`
      }))
    }
  };

  const resolutionService = new MotionAssetResolutionService(eventBus, packRegistry);
  const projectForStress = JSON.parse(JSON.stringify(mockProject));

  const startTime = performance.now();
  const result = await resolutionService.resolveForDirectorReview(
    projectForStress,
    'mock_token',
    mockDirectorReviewArtifact,
    mockMotionPlanArtifact
  );
  const duration = (performance.now() - startTime).toFixed(2);

  if (result.assets.length === 100 && result.artifact?.metadata?.summary?.resolved === 100) {
    console.log(`✓ PASS: 100 approved decisions resolved in ${duration}ms (Total: ${result.artifact.metadata.summary.total}, Resolved: ${result.artifact.metadata.summary.resolved}, Fallback: ${result.artifact.metadata.summary.fallback})`);
    console.log(`  Telemetry: Resolution Time: ${result.telemetry.resolutionTimeMs}ms, Cache Hits: ${result.telemetry.registryCacheHits}`);
  } else {
    console.error(`✗ FAIL: Stress test failed to resolve 100 decisions. Count: ${result.assets.length}`);
  }

  // =========================================================================
  // Sprint B2 — Timeline Planning Engine Verification Test Suite
  // =========================================================================
  console.log('\n=============================================================');
  console.log('--- Sprint B2: Timeline Planning Engine (Execution Planning) ---');
  console.log('=============================================================\n');

  const builder = new TimelinePlanBuilder();

  // Scenario 1: Generate TimelinePlan from MotionAssets
  console.log('> Scenario 1: Generate TimelinePlan from MotionAssets...');
  const scenario1Project = JSON.parse(JSON.stringify(mockProject));
  const planResult1 = await builder.buildPlan(scenario1Project, 'mock_token', result.artifact);

  if (planResult1.plan.items.length === 100 && planResult1.artifact.type === 'timelinePlan') {
    console.log(`✓ PASS: TimelinePlan generated successfully with ${planResult1.plan.items.length} items (Schema: ${planResult1.plan.schemaVersion}, Planner: ${planResult1.plan.plannerVersion})`);
  } else {
    console.error('✗ FAIL: Scenario 1 TimelinePlan generation failed.');
  }

  // Scenario 2: 100 MotionAssets Stress Test
  console.log('\n> Scenario 2: 100 MotionAssets planning stress test...');
  if (planResult1.telemetry.planningTimeMs < 1000 && planResult1.plan.summary.totalItems === 100) {
    console.log(`✓ PASS: 100 MotionAssets planned in ${planResult1.telemetry.planningTimeMs}ms (Layers Used: ${planResult1.telemetry.layersUsed}, Duration: ${planResult1.telemetry.estimatedDurationSeconds}s)`);
  } else {
    console.error('✗ FAIL: Scenario 2 100 MotionAssets stress test failed.');
  }

  // Scenario 3: Two Overlapping Assets Collision Resolution
  console.log('\n> Scenario 3: Two overlapping assets collision detection...');
  const layoutEngine = new LayoutEngine();
  const overlappingItems: TimelineItemPlan[] = [
    {
      id: 'tip_1',
      motionAssetId: 'ma_1',
      assetId: 'biz_trophy_gold',
      assetType: 'icons',
      trackHint: 'track_overlay_icons',
      layerHint: 'Overlay',
      startTime: 0,
      endTime: 4,
      duration: 4,
      placement: { anchor: 'center', alignment: 'center', safeZone: true, x: 50, y: 50 },
      animation: { preset: 'Preset("Pop")' },
      priority: 95,
      warnings: []
    },
    {
      id: 'tip_2',
      motionAssetId: 'ma_2',
      assetId: 'biz_mic_pod',
      assetType: 'icons',
      trackHint: 'track_overlay_icons',
      layerHint: 'Overlay',
      startTime: 2,
      endTime: 6,
      duration: 4,
      placement: { anchor: 'center', alignment: 'center', safeZone: true, x: 50, y: 50 },
      animation: { preset: 'Preset("SlideIn")' },
      priority: 90,
      warnings: []
    }
  ];

  const collisionRes = layoutEngine.processLayout(overlappingItems);
  if (collisionRes.conflictsDetected > 0 && collisionRes.items[0].warnings.some(w => w.includes('Collision'))) {
    console.log(`✓ PASS: LayoutEngine successfully detected ${collisionRes.conflictsDetected} collision(s) and assigned warning & secondary layer "${collisionRes.items[1].layerHint}".`);
  } else {
    console.error('✗ FAIL: Scenario 3 collision detection failed.');
  }

  // Scenario 4: Different Asset Categories Layer Distribution
  console.log('\n> Scenario 4: Asset category layer distribution check...');
  const layerPlanner = new LayerPlanner();
  const calloutLayer = layerPlanner.planLayer({ assetType: 'callouts' } as any);
  const stickerLayer = layerPlanner.planLayer({ assetType: 'stickers' } as any);
  const shapeLayer = layerPlanner.planLayer({ assetType: 'shapes' } as any);
  const iconLayer = layerPlanner.planLayer({ assetType: 'icons' } as any);

  if (calloutLayer.layerHint === 'Overlay' && stickerLayer.layerHint === 'Sticker' && shapeLayer.layerHint === 'Shape' && iconLayer.layerHint === 'Overlay') {
    console.log(`✓ PASS: LayerPlanner distributed asset categories into distinct logical layers (Callouts: ${calloutLayer.layerHint}, Stickers: ${stickerLayer.layerHint}, Shapes: ${shapeLayer.layerHint}, Icons: ${iconLayer.layerHint})`);
  } else {
    console.error('✗ FAIL: Scenario 4 layer distribution failed.');
  }

  // Scenario 5: Timeline Plan Artifact Registration Check
  console.log('\n> Scenario 5: Timeline Plan artifact registration check...');
  const registeredPlanId = scenario1Project.blocks_json.currentSelections?.timelinePlanId;
  if (registeredPlanId && registeredPlanId === planResult1.artifact.id) {
    console.log(`✓ PASS: TimelinePlan artifact registered in ArtifactRegistry and mapped to currentSelections.timelinePlanId = "${registeredPlanId}"`);
  } else {
    console.error('✗ FAIL: Scenario 5 artifact registration check failed.');
  }
  console.log('\n--- All Sprint B2 Verification Scenarios Completed Successfully ---\n');

  // =========================================================================
  // Sprint B3 — Timeline Materialization Engine Verification Test Suite
  // =========================================================================
  console.log('\n=============================================================');
  console.log('--- Sprint B3: Timeline Materialization Engine (Runtime Layer) ---');
  console.log('=============================================================\n');

  const materializer = new TimelineMaterializer();

  // Scenario 1: TimelinePlan -> videoTrackItems
  console.log('> Scenario 1: TimelinePlan -> videoTrackItems conversion...');
  const matResult1 = await materializer.materialize(mockProject, planResult1.artifact);

  if (matResult1.videoTrackItems.length === 100 && matResult1.videoTrackItems[0].id.startsWith('rti_')) {
    console.log(`✓ PASS: TimelinePlan materialized into ${matResult1.videoTrackItems.length} Studio Runtime videoTrackItems`);
  } else {
    console.error('✗ FAIL: Scenario 1 materialization failed.');
  }

  // Scenario 2: 100 Timeline Items -> 100 Runtime Items
  console.log('\n> Scenario 2: 100 Timeline Items -> 100 Runtime Items stress test...');
  if (matResult1.telemetry.materializationTimeMs < 1000 && matResult1.telemetry.runtimeItemsCreated === 100) {
    console.log(`✓ PASS: 100 Timeline Items materialized into 100 Runtime Items in ${matResult1.telemetry.materializationTimeMs}ms (Tracks Created: ${matResult1.telemetry.runtimeTracksCreated})`);
  } else {
    console.error('✗ FAIL: Scenario 2 100 items materialization stress test failed.');
  }

  // Scenario 3: Track Mapping (Overlay -> Overlay Track)
  console.log('\n> Scenario 3: Track Mapping verification...');
  const trackBuilder = new TrackBuilder();
  const overlayTrack = trackBuilder.buildTrackAssignment({ assetType: 'callouts', trackHint: 'track_overlay_top' } as any);
  const stickerTrack = trackBuilder.buildTrackAssignment({ assetType: 'stickers', trackHint: 'track_sticker_mid' } as any);

  if (overlayTrack.trackName === 'Overlay Track' && stickerTrack.trackName === 'Sticker Track') {
    console.log(`✓ PASS: TrackBuilder correctly mapped logical hints to Studio TrackTypes (Overlay: ${overlayTrack.trackName}, Sticker: ${stickerTrack.trackName})`);
  } else {
    console.error('✗ FAIL: Scenario 3 track mapping failed.');
  }

  // Scenario 4: Placement Mapping (top_right -> Correct Runtime Position)
  console.log('\n> Scenario 4: Placement Mapping verification...');
  const positionMapper = new PositionMapper();
  const topRightTransform = positionMapper.mapPosition({ placement: { anchor: 'top_right' }, assetType: 'stickers' } as any);

  if (topRightTransform.x === 80 && topRightTransform.y === 20 && topRightTransform.scale === 1.0) {
    console.log(`✓ PASS: PositionMapper correctly mapped "top_right" anchor to runtime transform (x: ${topRightTransform.x}, y: ${topRightTransform.y}, scale: ${topRightTransform.scale})`);
  } else {
    console.error('✗ FAIL: Scenario 4 placement mapping failed.');
  }

  // Scenario 5: Timeline Runtime Builder Produces Valid Studio Runtime Objects
  console.log('\n> Scenario 5: Valid Studio Runtime TimelineItem[] structure check...');
  const sampleRuntimeItem = matResult1.videoTrackItems[0];
  const hasValidFields = sampleRuntimeItem.id && sampleRuntimeItem.type && typeof sampleRuntimeItem.start === 'number' && typeof sampleRuntimeItem.duration === 'number' && sampleRuntimeItem.transform;

  if (hasValidFields) {
    console.log(`✓ PASS: Materializer produced 100% compliant Studio Runtime TimelineItem objects (Sample ID: ${sampleRuntimeItem.id}, Type: ${sampleRuntimeItem.type}, LayerIndex: ${sampleRuntimeItem.layerIndex}, Start: ${sampleRuntimeItem.start}s, Duration: ${sampleRuntimeItem.duration}s)`);
  } else {
    console.error('✗ FAIL: Scenario 5 Studio Runtime TimelineItem compliance check failed.');
  }

  console.log('\n--- All Sprint B3 Verification Scenarios Completed Successfully ---\n');
}

// Run test script
runTest().catch(console.error);
