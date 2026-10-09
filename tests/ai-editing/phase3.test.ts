import assert from 'assert';
import { 
  PlacementCalculator 
} from '../../src/server/ai/editing/execution/PlacementCalculator';
import { 
  TimelineExecutionService, 
  TimelineActionCommand 
} from '../../src/server/ai/execution/TimelineExecutionService';
import { 
  EditPlanGenerator 
} from '../../src/server/ai/editing/planner/EditPlanGenerator';
import { 
  CreativeIntentEngine 
} from '../../src/server/ai/editing/planner/CreativeIntentEngine';
import { 
  SemanticVisualClassifier 
} from '../../src/server/ai/editing/signals/SemanticVisualClassifier';
import { 
  PixabayProvider 
} from '../../src/server/providers/stock/PixabayProvider';
import { 
  AssetSearchEngine 
} from '../../src/server/ai/editing/search/AssetSearchEngine';
import { 
  ProjectSignals, 
  SemanticScene, 
  SuggestionEvidence, 
  VisualPlacement,
  AnalyzePlanRequest
} from '../../src/server/ai/editing/editing-intelligence.types';

console.log('================================================================');
console.log('Muejam Studio — Phase 3: Context-Grounded Placement & Timeline Apply');
console.log('================================================================\n');

let passedTests = 0;
let failedTests = 0;

async function runTest(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    console.log(`  ✓ [PASS] ${name}`);
    passedTests++;
  } catch (err: any) {
    console.error(`  ✗ [FAIL] ${name}:`, err.message);
    failedTests++;
  }
}

async function runAllPhase3Tests() {
  console.log('1. Evidence Grounding & Timing Calibration');

  await runTest('Evidence timing: Server mentioned at 45.1s -> evidence.start ≈ 45.1s, NOT 23s', () => {
    const signals: ProjectSignals = {
      projectId: 'proj_devops',
      duration: 180,
      aspectRatio: '16:9',
      transcriptText: 'في هذه المرحلة نقوم بعملية توفير السيرفرات وتثبيت البرامج',
      transcriptSegments: [
        { start: 20.0, end: 40.0, text: 'مقدمة عن إدارة البنية التحتية والمشروع' },
        { start: 44.0, end: 50.0, text: 'في هذه المرحلة نقوم بعملية توفير السيرفرات وتثبيت البرامج' },
      ],
      words: [
        { word: 'في', start: 44.0, end: 44.3 },
        { word: 'هذه', start: 44.3, end: 44.6 },
        { word: 'المرحلة', start: 44.6, end: 45.0 },
        { word: 'توفير', start: 45.1, end: 45.6 },
        { word: 'السيرفرات', start: 45.7, end: 46.5 },
        { word: 'وتثبيت', start: 46.6, end: 47.1 },
        { word: 'البرامج', start: 47.2, end: 47.8 },
      ],
      silences: [],
      existingClips: [],
      visualCoverage: 0,
      signalsHash: 'hash_test_1',
    };

    const scene: SemanticScene = {
      id: 'scene_servers',
      start: 23.0, // Scene starts at 23s!
      end: 60.0,
      topic: 'إدارة السيرفرات والبنية التحتية',
      stage: 'core_explanation',
      entities: ['سيرفرات'],
      visualOpportunities: ['توفير السيرفرات وتثبيت البرامج'],
      currentVisualDensity: 0,
    };

    const evidence = PlacementCalculator.extractEvidenceSpan(
      signals,
      ['سيرفرات', 'توفير السيرفرات', 'خوادم'],
      'Cloud server infrastructure and datacenter operations',
      { start: scene.start, end: scene.end, text: scene.topic }
    );

    assert.ok(evidence, 'Evidence was extracted');
    assert.ok(evidence.start >= 44.0 && evidence.start <= 46.0, `Evidence start should be around 45s, got ${evidence.start}s`);
    assert.notStrictEqual(evidence.start, 23.0, 'Evidence must NOT be anchored to scene start 23s');
    assert.ok(evidence.text.includes('السيرفرات') || evidence.text.includes('توفير'), 'Evidence text captures the spoken server keywords');
  });

  await runTest('Deterministic placement window: safe pre-roll <= 0.5s around evidence', () => {
    const evidence: SuggestionEvidence = {
      start: 45.1,
      end: 49.3,
      text: 'توفير السيرفرات وتثبيت البرامج',
      matchedConcept: 'server infrastructure',
    };

    const placement = PlacementCalculator.calculatePlacement(evidence, {
      treatmentType: 'server',
      conceptId: 'servers',
      projectDuration: 180,
    });

    assert.ok(placement.start <= evidence.start, 'Placement starts at or slightly before evidence');
    assert.ok(placement.start >= evidence.start - 0.5, `Pre-roll must be small (<= 0.5s), start=${placement.start}`);
    assert.ok(placement.duration >= 2.5, 'Duration is at least 2.5s');
    assert.ok(placement.start + placement.duration >= evidence.end, 'Placement covers the evidence phrase');
    assert.strictEqual(placement.mode, 'full_screen', 'Server treatment defaults to full_screen');
  });

  console.log('\n2. Timing Drift Gate & Validation');

  await runTest('Evidence validation: Drifted placement (23s) with evidence at 45s fails validation and corrects', () => {
    const badPlacement: VisualPlacement = {
      start: 23.0,
      duration: 4.5,
      mode: 'full_screen',
    };

    const evidence: SuggestionEvidence = {
      start: 45.0,
      end: 49.0,
      text: 'توفير السيرفرات',
      matchedConcept: 'server infrastructure',
    };

    const validation = PlacementCalculator.validateTiming(badPlacement, evidence, 0.8);
    assert.strictEqual(validation.valid, false, 'Validation must fail when placement starts 22s earlier than evidence');
    assert.ok(validation.correctedPlacement, 'Corrected placement must be provided');
    assert.ok(validation.correctedPlacement!.start >= 44.0, `Corrected start must be near evidence start (~44.7s), got ${validation.correctedPlacement!.start}`);
    assert.ok(validation.reason?.includes('Timing drift detected'), 'Provides clear diagnostic reason');
  });

  console.log('\n3. Image Candidates, Dimensions & Aspect Ratio');

  await runTest('Image search: searchImages returns candidates with width, height, and aspectRatio', async () => {
    const provider = new PixabayProvider();
    const images = await provider.searchImages({
      query: 'datacenter server cloud',
      orientation: 'horizontal',
      perPage: 4,
    });

    assert.ok(Array.isArray(images), 'Returns array of items');
    assert.ok(images.length > 0, 'Returns at least one candidate image');

    const img = images[0];
    assert.strictEqual(img.mediaType, 'image', 'Media type is image');
    assert.ok(typeof img.width === 'number' && img.width > 0, 'Preserves valid width');
    assert.ok(typeof img.height === 'number' && img.height > 0, 'Preserves valid height');
    assert.ok(typeof img.aspectRatio === 'number' && img.aspectRatio > 0, 'Preserves valid numeric aspect ratio');
    assert.strictEqual(img.duration, undefined, 'Image duration is undefined (static)');
  });

  await runTest('AssetSearchEngine: finds and ranks image candidates when mediaType is image', async () => {
    const searchEngine = new AssetSearchEngine();
    const result = await searchEngine.findCandidatesForSuggestion({
      id: 'sug_test_image',
      type: 'visual_broll',
      start: 10.0,
      duration: 4.0,
      intent: 'Software architecture diagram',
      reason: 'Architecture overview',
      evidence: { start: 10.0, end: 14.0, text: 'بنية النظام', matchedConcept: 'diagram' },
      placement: { start: 10.0, duration: 4.0, mode: 'split_screen' },
      search: {
        queries: ['software architecture diagram', 'cloud architecture network'],
        mediaType: 'image',
        orientation: 'horizontal',
      },
      visualTreatment: 'diagram',
      confidence: 0.9,
      priority: 'high',
      status: 'suggested',
    }, '16:9', 4);

    assert.ok(result.candidates.length > 0, 'Returns ranked candidates');
    assert.strictEqual(result.candidates[0].item.mediaType, 'image', 'Returned candidate is an image');
    assert.ok(result.candidates[0].item.width! > 0, 'Candidate has width');
    assert.ok(result.candidates[0].item.height! > 0, 'Candidate has height');
  });

  console.log('\n4. Visual Placement Modes & Layout Heuristics');

  await runTest('Layout Heuristics: Infrastructure/Server -> full_screen', () => {
    const layout = PlacementCalculator.resolveLayoutHeuristic('server', 'servers');
    assert.strictEqual(layout.mode, 'full_screen');
    assert.strictEqual(layout.fit, 'cover');
  });

  await runTest('Layout Heuristics: Dashboard/Sentry -> picture_in_picture', () => {
    const layout = PlacementCalculator.resolveLayoutHeuristic('dashboard', 'monitoring');
    assert.strictEqual(layout.mode, 'picture_in_picture');
    assert.strictEqual(layout.fit, 'contain');
    assert.ok(layout.position && layout.position.x > 0.5, 'PiP position is anchored near bottom-right');
  });

  await runTest('Layout Heuristics: Developer/Code -> picture_in_picture', () => {
    const layout = PlacementCalculator.resolveLayoutHeuristic('code', 'developers');
    assert.strictEqual(layout.mode, 'picture_in_picture');
  });

  await runTest('Layout Heuristics: Diagram -> split_screen', () => {
    const layout = PlacementCalculator.resolveLayoutHeuristic('diagram', 'ci_cd');
    assert.strictEqual(layout.mode, 'split_screen');
    assert.strictEqual(layout.fit, 'cover');
    assert.ok(layout.size && layout.size.width === 0.5, 'Split screen covers 50% width');
  });

  console.log('\n5. Media Types & Duration Validation');

  await runTest('Video duration: target duration <= source duration preserves source duration', async () => {
    const project = { id: 'p1', blocks_json: { layers: [] } };
    const command: TimelineActionCommand = {
      commandId: 'cmd_vid_1',
      type: 'INSERT_VISUAL_ASSET',
      projectId: 'p1',
      suggestionId: 'sug_vid_1',
      asset: {
        id: 'vid_12s',
        url: 'https://example.com/video12s.mp4',
        mediaType: 'video',
        title: 'Server Room Footage',
        sourceDuration: 12.0, // Source video is 12 seconds
      },
      placement: {
        start: 45.0,
        duration: 4.5, // Target duration is 4.5 seconds
        mode: 'full_screen',
      },
      evidence: {
        start: 45.0,
        end: 49.0,
        text: 'سيرفرات',
        matchedConcept: 'servers',
      },
    };

    const result = await TimelineExecutionService.executeTimelineCommand(project, command);
    assert.strictEqual(result.success, true, 'Command executed successfully');
    assert.strictEqual(result.materializedItem.duration, 4.5, 'Trimmed to target duration of 4.5s');
    assert.strictEqual(result.materializedItem.sourceDuration, 12.0, 'Source duration preserved');
  });

  await runTest('Video duration: requested duration exceeding source duration is clamped', async () => {
    const project = { id: 'p2', blocks_json: { layers: [] } };
    const command: TimelineActionCommand = {
      commandId: 'cmd_vid_2',
      type: 'INSERT_VISUAL_ASSET',
      projectId: 'p2',
      suggestionId: 'sug_vid_2',
      asset: {
        id: 'vid_short',
        url: 'https://example.com/video3s.mp4',
        mediaType: 'video',
        title: 'Brief Code Transition',
        sourceDuration: 3.0, // Only 3 seconds available
      },
      placement: {
        start: 10.0,
        duration: 5.5, // Requested 5.5s
        mode: 'full_screen',
      },
      evidence: {
        start: 10.0,
        end: 13.0,
        text: 'كود',
        matchedConcept: 'code',
      },
    };

    const result = await TimelineExecutionService.executeTimelineCommand(project, command);
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.materializedItem.duration, 3.0, 'Duration was clamped to source duration of 3.0s');
  });

  await runTest('Image display: static image gets explicit timeline duration and preserved dimensions', async () => {
    const project = { id: 'p3', blocks_json: { layers: [] } };
    const command: TimelineActionCommand = {
      commandId: 'cmd_img_1',
      type: 'INSERT_VISUAL_ASSET',
      projectId: 'p3',
      suggestionId: 'sug_img_1',
      asset: {
        id: 'img_arch',
        url: 'https://example.com/arch.jpg',
        mediaType: 'image',
        title: 'Architecture Blueprint',
        width: 4000,
        height: 2667,
        aspectRatio: 1.5,
      },
      placement: {
        start: 20.0,
        duration: 4.0,
        mode: 'picture_in_picture',
      },
      evidence: {
        start: 20.0,
        end: 23.5,
        text: 'مخطط النظام',
        matchedConcept: 'diagram',
      },
    };

    const result = await TimelineExecutionService.executeTimelineCommand(project, command);
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.materializedItem.type, 'image');
    assert.strictEqual(result.materializedItem.duration, 4.0, 'Explicit display duration of 4.0s');
    assert.strictEqual(result.materializedItem.width, 4000, 'Original width 4000 preserved');
    assert.strictEqual(result.materializedItem.height, 2667, 'Original height 2667 preserved');
    assert.strictEqual(result.materializedItem.aspectRatio, 1.5, 'Aspect ratio 1.5 preserved');
    assert.strictEqual(result.materializedItem.placementMode, 'picture_in_picture');
  });

  console.log('\n6. Timeline Safety, Collision Prevention & Transactional Undo');

  await runTest('Collision Engine: Allocates non-colliding visual layerIndex >= 1', async () => {
    const project = {
      id: 'p4',
      blocks_json: {
        layers: [
          // Layer 1 already has a clip from 40s to 50s
          { id: 'existing_clip_1', type: 'video', layerIndex: 1, start: 40.0, duration: 10.0 }
        ]
      }
    };

    const command: TimelineActionCommand = {
      commandId: 'cmd_collision_test',
      type: 'INSERT_VISUAL_ASSET',
      projectId: 'p4',
      suggestionId: 'sug_coll',
      asset: {
        id: 'new_clip',
        url: 'https://example.com/broll.mp4',
        mediaType: 'video',
        title: 'New B-roll',
      },
      placement: {
        start: 44.0, // Overlaps [40s, 50s] on layer 1!
        duration: 4.0,
        mode: 'full_screen',
      },
      evidence: { start: 44.0, end: 48.0, text: 'سيرفر', matchedConcept: 'servers' },
    };

    const result = await TimelineExecutionService.executeTimelineCommand(project, command);
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.materializedItem.layerIndex, 2, 'Allocates next safe layerIndex (2) to prevent collision with layer 1');
  });

  await runTest('Undo / Rollback: Snapshot restores timeline to exact prior state', async () => {
    const initialLayers = [
      { id: 'talking_head_0', type: 'video', layerIndex: 0, start: 0, duration: 60 }
    ];
    const project = {
      id: 'p5',
      blocks_json: {
        layers: JSON.parse(JSON.stringify(initialLayers))
      }
    };

    const command: TimelineActionCommand = {
      commandId: 'cmd_undo_test',
      type: 'INSERT_VISUAL_ASSET',
      projectId: 'p5',
      suggestionId: 'sug_undo',
      asset: {
        id: 'asset_temp',
        url: 'https://example.com/asset.mp4',
        mediaType: 'video',
        title: 'Temporary Asset',
      },
      placement: { start: 15.0, duration: 4.0, mode: 'full_screen' },
      evidence: { start: 15.0, end: 19.0, text: 'test', matchedConcept: 'test' },
    };

    // Apply
    const result = await TimelineExecutionService.executeTimelineCommand(project, command);
    assert.strictEqual(result.success, true);
    assert.strictEqual(project.blocks_json.layers.length, 2, 'Layer was added');

    // Rollback
    const restored = TimelineExecutionService.rollbackSnapshot(project, result.snapshot!);
    assert.strictEqual(restored.blocks_json.layers.length, 1, 'Restored to exactly 1 layer');
    assert.strictEqual(restored.blocks_json.layers[0].id, 'talking_head_0', 'Original layer remains intact');
  });

  await runTest('Custom Placement Mode: Materializes with custom transform and coordinates', async () => {
    const project = {
      id: 'p_custom',
      blocks_json: {
        layers: [{ id: 'talking_head_0', type: 'video', layerIndex: 0, start: 0, duration: 60 }]
      }
    };

    const command: TimelineActionCommand = {
      commandId: 'cmd_custom_test',
      type: 'INSERT_VISUAL_ASSET',
      projectId: 'p_custom',
      suggestionId: 'sug_custom',
      asset: {
        id: 'asset_custom',
        url: 'https://example.com/asset.mp4',
        mediaType: 'video',
        title: 'Custom B-roll',
      },
      placement: {
        start: 20.0,
        duration: 5.0,
        mode: 'custom',
        position: { x: 0.8, y: 0.75 },
        size: { scale: 0.85 },
        transform: { x: 80, y: 75, scale: 0.85, rotation: 0 },
      },
      evidence: { start: 20.0, end: 25.0, text: 'custom move and scale', matchedConcept: 'custom' },
    };

    const result = await TimelineExecutionService.executeTimelineCommand(project, command);
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.materializedItem.placementMode, 'custom');
    assert.strictEqual(result.materializedItem.transform.x, 80);
    assert.strictEqual(result.materializedItem.transform.y, 75);
    assert.strictEqual(result.materializedItem.transform.scale, 0.85);
  });

  console.log('\n7. Real Arabic DevOps Project Pipeline Validation');

  await runTest('Real Arabic DevOps Video: All B-roll suggestions have valid evidence and placement grounding', async () => {
    const request: AnalyzePlanRequest = {
      projectId: 'devops_real_project',
      density: 'balanced',
      transcriptText: `
        أهلاً بكم في هذا الفيديو عن جودة وسرعة تسليم البرمجيات في الشركات التقنية.
        فريق الـdevelopers يقوم بكتابة الكود والتعاون المشترك.
        وبعد ذلك نقوم في الديف أوبس بعملية توفير السيرفرات وتثبيت البرامج في الداتا سنتر.
        ثم نقوم بمراقبة الأنظمة باستخدام Monitoring Tools مثل Sentry لتتبع الأخطاء بدقة.
        وأخيراً نعتمد على أدوات CI/CD لنشر التطبيقات بسلاسة.
      `,
      transcriptSegments: [
        { start: 0.0, end: 15.0, text: 'جودة وسرعة تسليم البرمجيات في الشركات التقنية' },
        { start: 20.0, end: 38.0, text: 'فريق الـdevelopers يقوم بكتابة الكود والتعاون المشترك' },
        { start: 44.0, end: 65.0, text: 'وبعد ذلك نقوم في الديف أوبس بعملية توفير السيرفرات وتثبيت البرامج في الداتا سنتر' },
        { start: 110.0, end: 130.0, text: 'ثم نقوم بمراقبة الأنظمة باستخدام Monitoring Tools مثل Sentry لتتبع الأخطاء بدقة' },
        { start: 135.0, end: 155.0, text: 'وأخيراً نعتمد على أدوات CI/CD لنشر التطبيقات بسلاسة' },
      ],
      videoTrackItems: [
        { id: 'main_video_1', type: 'video', layerIndex: 0, start: 0, duration: 160 }
      ],
    };

    const plan = await EditPlanGenerator.generatePlan(request);
    assert.ok(plan.suggestions.length > 0, 'Plan generated suggestions');

    const brolls = plan.suggestions.filter(s => s.type === 'visual_broll');
    assert.ok(brolls.length >= 2, `Generated at least 2 B-roll suggestions, got ${brolls.length}`);

    // Check evidence grounding and placement for every suggestion
    for (const sug of plan.suggestions) {
      assert.ok(sug.evidence, `Suggestion ${sug.id} must have evidence`);
      assert.ok(sug.placement, `Suggestion ${sug.id} must have placement`);
      assert.ok(typeof sug.evidence.start === 'number', 'Evidence start is number');
      assert.ok(typeof sug.evidence.end === 'number', 'Evidence end is number');
      assert.ok(sug.evidence.text.length > 0, 'Evidence text is non-empty');
      assert.ok(sug.evidence.matchedConcept.length > 0, 'Matched concept is non-empty');

      // Crucial Gate: Placement must NOT start significantly before evidence
      const preRoll = sug.evidence.start - sug.placement.start;
      assert.ok(
        preRoll <= 0.8,
        `Suggestion ${sug.id} placement starts too early! placement=${sug.placement.start}s vs evidence=${sug.evidence.start}s (pre-roll: ${preRoll}s)`
      );
    }

    // Verify servers B-roll timing:
    const serverBroll = brolls.find(b => b.conceptId === 'servers' || b.intent.toLowerCase().includes('server'));
    if (serverBroll) {
      assert.ok(
        serverBroll.evidence.start >= 40.0 && serverBroll.evidence.start <= 70.0,
        `Server B-roll evidence should be anchored around 44-65s narration, got ${serverBroll.evidence.start}s`
      );
      assert.ok(
        serverBroll.placement.start >= 39.0,
        `Server B-roll placement must NOT be placed at 23s! Got ${serverBroll.placement.start}s`
      );
    }

    // Verify Sentry / Monitoring B-roll timing:
    const sentryBroll = brolls.find(b => b.conceptId === 'monitoring' || b.treatmentType === 'dashboard');
    if (sentryBroll) {
      assert.ok(
        sentryBroll.evidence.start >= 100.0,
        `Monitoring/Sentry B-roll evidence must be at 110s+ narration, got ${sentryBroll.evidence.start}s`
      );
      assert.strictEqual(sentryBroll.placement.mode, 'picture_in_picture', 'Sentry/Monitoring uses picture_in_picture mode');
    }
  });

  console.log('\n================================================================');
  console.log(`Phase 3 Test Summary: ${passedTests} Passed, ${failedTests} Failed`);
  console.log('================================================================\n');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runAllPhase3Tests().catch(err => {
  console.error('Test execution error:', err);
  process.exit(1);
});
