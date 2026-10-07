import assert from 'assert';
import { SilenceClassifier } from '../../src/server/ai/editing/signals/SilenceClassifier';
import { SignalAggregator } from '../../src/server/ai/editing/signals/SignalAggregator';
import { SceneAnalyzer } from '../../src/server/ai/editing/signals/SceneAnalyzer';
import { CreativeIntentEngine } from '../../src/server/ai/editing/planner/CreativeIntentEngine';
import { EditPlanGenerator } from '../../src/server/ai/editing/planner/EditPlanGenerator';
import { 
  ProjectSignals, 
  SemanticScene, 
  EditPlan 
} from '../../src/server/ai/editing/editing-intelligence.types';

console.log('=====================================================');
console.log('Muejam Studio — AI Editing Intelligence Phase 1 Tests');
console.log('=====================================================\n');

let passedTests = 0;
let failedTests = 0;

function runTest(name: string, fn: () => void | Promise<void>) {
  try {
    const result = fn();
    if (result instanceof Promise) {
      return result
        .then(() => {
          console.log(`  ✓ [PASS] ${name}`);
          passedTests++;
        })
        .catch((err) => {
          console.error(`  ✗ [FAIL] ${name}:`, err.message);
          failedTests++;
        });
    }
    console.log(`  ✓ [PASS] ${name}`);
    passedTests++;
  } catch (err: any) {
    console.error(`  ✗ [FAIL] ${name}:`, err.message);
    failedTests++;
  }
}

async function runAllTests() {
  // -------------------------------------------------------------------------
  // 1. SILENCE CLASSIFIER TESTS
  // -------------------------------------------------------------------------
  console.log('1. Silence Classifier (Deterministic Detection)');

  runTest('0.2s pause is classified as micro_pause', () => {
    const result = SilenceClassifier.classifySingleGap(0.25, 'Hello world', 'next sentence');
    assert.strictEqual(result.category, 'micro_pause');
  });

  runTest('1.0s pause at sentence punctuation is classified as topic_transition', () => {
    const result = SilenceClassifier.classifySingleGap(1.1, 'This is our first chapter.', 'Now moving on to chapter two');
    assert.strictEqual(result.category, 'topic_transition');
    assert.ok(result.duration >= 0.8);
  });

  runTest('0.8s pause after dramatic trigger ("اكتشف" / "secret") is classified as dramatic_pause', () => {
    const resultAr = SilenceClassifier.classifySingleGap(0.85, 'واكتشف مقبرة توت عنخ آمون!', 'كانت مليئة بالذهب');
    assert.strictEqual(resultAr.category, 'dramatic_pause');

    const resultEn = SilenceClassifier.classifySingleGap(0.75, 'This is the hidden secret!', 'Look what happened');
    assert.strictEqual(resultEn.category, 'dramatic_pause');
  });

  runTest('3.0s pause is classified as dead_air', () => {
    const result = SilenceClassifier.classifySingleGap(3.2, 'Speaker stopped talking', 'Speaker resumed');
    assert.strictEqual(result.category, 'dead_air');
    assert.ok(result.reason?.includes('Excessive speech silence'));
  });

  // -------------------------------------------------------------------------
  // 2. SIGNAL AGGREGATOR TESTS
  // -------------------------------------------------------------------------
  console.log('\n2. Signal Aggregator');

  runTest('Aggregates project, calculates visual coverage and hashes signals', () => {
    const mockProject = {
      id: 'proj_test_123',
      name: 'Archaeology Documentary',
      blocks_json: {
        aspectRatio: '9:16',
        layers: [
          {
            items: [
              { id: 'clip_1', start: 0, duration: 5.0, type: 'video' }
            ]
          }
        ],
        transcript: {
          text: 'في سنة 1922 اكتشف هوارد كارتر مقبرة توت عنخ آمون في وادي الملوك',
          segments: [
            {
              start: 0,
              end: 10,
              text: 'في سنة 1922 اكتشف هوارد كارتر مقبرة توت عنخ آمون في وادي الملوك',
              words: [
                { word: 'في', start: 0.0, end: 0.3 },
                { word: 'سنة', start: 0.35, end: 0.8 },
                { word: '1922', start: 0.85, end: 1.5 },
                { word: 'اكتشف', start: 1.55, end: 2.2 },
                { word: 'هوارد', start: 2.25, end: 2.8 },
                { word: 'كارتر', start: 2.85, end: 3.5 },
                // Gap of 0.9s dramatic pause
                { word: 'مقبرة', start: 4.4, end: 5.0 },
                { word: 'توت', start: 5.05, end: 5.5 },
                { word: 'عنخ', start: 5.55, end: 5.9 },
                { word: 'آمون', start: 5.95, end: 6.8 },
              ]
            }
          ]
        }
      }
    };

    const signals = SignalAggregator.aggregate({ project: mockProject });
    assert.strictEqual(signals.projectId, 'proj_test_123');
    assert.strictEqual(signals.aspectRatio, '9:16');
    assert.strictEqual(signals.existingClips.length, 1);
    assert.ok(signals.visualCoverage > 0, 'Visual coverage calculated');
    assert.ok(signals.signalsHash.length === 16, 'Signals hash generated');
    assert.ok(signals.words.length >= 10, 'Words extracted');
    assert.ok(signals.silences.length >= 1, 'Silences detected');
  });

  // -------------------------------------------------------------------------
  // 3. SCENE EXTRACTION & VISUAL DENSITY TESTS
  // -------------------------------------------------------------------------
  console.log('\n3. Scene Analyzer & Visual Density');

  runTest('Calculates visual density correctly for overlapping clips', () => {
    const clips = [
      { start: 0, duration: 4, type: 'video' as const, layerIndex: 0 },
      { start: 10, duration: 5, type: 'image' as const, layerIndex: 0 }
    ];

    // Scene 0..10 has 4s clip -> density 4/10 = 0.40
    const density1 = SceneAnalyzer.calculateVisualDensity(0, 10, clips);
    assert.strictEqual(density1, 0.4);

    // Scene 4..10 has 0s clip -> density 0
    const density2 = SceneAnalyzer.calculateVisualDensity(4, 10, clips);
    assert.strictEqual(density2, 0.0);

    // Scene 10..15 has 5s clip -> density 5/5 = 1.00
    const density3 = SceneAnalyzer.calculateVisualDensity(10, 15, clips);
    assert.strictEqual(density3, 1.0);
  });

  // -------------------------------------------------------------------------
  // 4. CREATIVE INTENT ENGINE TESTS (CONSERVATIVE EDITING)
  // -------------------------------------------------------------------------
  console.log('\n4. Creative Intent Engine (Anti-Overediting & High-Value Suggestions)');

  runTest('Suggests B-roll for strong visual scene with low visual coverage', () => {
    const signals: ProjectSignals = {
      projectId: 'proj_tut',
      duration: 30,
      aspectRatio: '16:9',
      transcriptText: 'Tutankhamun discovery',
      transcriptSegments: [],
      words: [],
      silences: [],
      existingClips: [], // zero clips, sparse!
      visualCoverage: 0,
      signalsHash: 'abcdef1234567890',
    };

    const scenes: SemanticScene[] = [
      {
        id: 'scene_01',
        start: 0,
        end: 12,
        topic: 'Tutankhamun tomb discovery in Luxor',
        stage: 'hook',
        entities: ['Howard Carter', 'Tutankhamun', 'Egypt'],
        visualOpportunities: ['ancient tomb', 'golden mask', 'Luxor valley'],
        currentVisualDensity: 0.1, // low visual density
      }
    ];

    const suggestions = CreativeIntentEngine.evaluate(signals, scenes, 'balanced');
    const broll = suggestions.find(s => s.type === 'visual_broll');
    assert.ok(broll, 'Visual B-roll suggested');
    assert.strictEqual(broll?.priority, 'critical');
    assert.ok(broll?.search.queries.includes('ancient tomb'));
    assert.ok(broll?.confidence >= 0.72);
  });

  runTest('Suppresses B-roll when scene is already visually dense (density > 0.50)', () => {
    const signals: ProjectSignals = {
      projectId: 'proj_tut_covered',
      duration: 30,
      aspectRatio: '16:9',
      transcriptText: 'Tutankhamun discovery',
      transcriptSegments: [],
      words: [],
      silences: [],
      existingClips: [{ start: 0, duration: 10, type: 'video', layerIndex: 0 }],
      visualCoverage: 0.8,
      signalsHash: 'abcdef1234567890',
    };

    const scenes: SemanticScene[] = [
      {
        id: 'scene_01',
        start: 0,
        end: 10,
        topic: 'Tutankhamun tomb discovery',
        stage: 'core_explanation',
        entities: ['Tutankhamun'],
        visualOpportunities: ['golden mask'],
        currentVisualDensity: 0.85, // Already fully covered!
      }
    ];

    const suggestions = CreativeIntentEngine.evaluate(signals, scenes, 'balanced');
    const broll = suggestions.find(s => s.type === 'visual_broll');
    assert.strictEqual(broll, undefined, 'B-roll suppressed due to high existing visual density');
  });

  runTest('Dead air triggers pacing cut suggestion', () => {
    const signals: ProjectSignals = {
      projectId: 'proj_deadair',
      duration: 40,
      aspectRatio: '16:9',
      transcriptText: 'test',
      transcriptSegments: [],
      words: [],
      silences: [
        {
          start: 15.0,
          end: 18.2,
          duration: 3.2,
          category: 'dead_air',
          reason: 'Excessive speech silence (3.2s).'
        }
      ],
      existingClips: [],
      visualCoverage: 0,
      signalsHash: 'abcdef1234567890',
    };

    const suggestions = CreativeIntentEngine.evaluate(signals, [], 'balanced');
    const cut = suggestions.find(s => s.type === 'pacing_cut');
    assert.ok(cut, 'Pacing cut generated for dead air');
    assert.strictEqual(cut?.start, 15.0);
    assert.strictEqual(cut?.duration, 3.2);
    assert.strictEqual(cut?.priority, 'critical');
  });

  // -------------------------------------------------------------------------
  // 5. EDIT PLAN GENERATOR & SCHEMA INTEGRATION
  // -------------------------------------------------------------------------
  console.log('\n5. Edit Plan Generator (Full Pipeline Integration)');

  await runTest('Generates validated EditPlan with schema conformance & zero timeline mutation', async () => {
    const mockOriginalLayers = [
      {
        items: [
          { id: 'user_clip_1', start: 0, duration: 8.0, type: 'video' }
        ]
      }
    ];

    const mockProject = {
      id: 'proj_phase1_validation',
      name: 'Phase 1 Production Validation',
      blocks_json: {
        layers: JSON.parse(JSON.stringify(mockOriginalLayers)),
        transcript: {
          text: 'Welcome to this complete masterclass on artificial intelligence and neural networks. In this video we will explore backpropagation.',
          segments: [
            {
              start: 0,
              end: 6.0,
              text: 'Welcome to this complete masterclass on artificial intelligence and neural networks.',
              words: [
                { word: 'Welcome', start: 0, end: 0.5 },
                { word: 'to', start: 0.55, end: 0.7 },
                { word: 'this', start: 0.75, end: 0.9 },
                { word: 'complete', start: 0.95, end: 1.4 },
                { word: 'masterclass', start: 1.45, end: 2.1 },
                { word: 'on', start: 2.15, end: 2.3 },
                { word: 'artificial', start: 2.35, end: 2.9 },
                { word: 'intelligence', start: 2.95, end: 3.8 },
                { word: 'and', start: 3.85, end: 4.0 },
                { word: 'neural', start: 4.05, end: 4.6 },
                { word: 'networks.', start: 4.65, end: 5.8 },
              ]
            },
            {
              start: 8.5, // 2.7s dead air between segments
              end: 14.0,
              text: 'In this video we will explore backpropagation in depth.',
              words: [
                { word: 'In', start: 8.5, end: 8.7 },
                { word: 'this', start: 8.75, end: 8.9 },
                { word: 'video', start: 8.95, end: 9.3 },
                { word: 'we', start: 9.35, end: 9.5 },
                { word: 'will', start: 9.55, end: 9.8 },
                { word: 'explore', start: 9.85, end: 10.4 },
                { word: 'backpropagation', start: 10.45, end: 11.5 },
                { word: 'in', start: 11.55, end: 11.8 },
                { word: 'depth.', start: 11.85, end: 12.5 },
              ]
            }
          ]
        }
      }
    };

    const plan: EditPlan = await EditPlanGenerator.generatePlan({
      projectId: mockProject.id,
      project: mockProject,
      density: 'balanced',
    });

    // Validate Plan Contract
    assert.strictEqual(plan.version, '1.0');
    assert.strictEqual(plan.projectId, 'proj_phase1_validation');
    assert.ok(plan.id.startsWith('plan_'));
    assert.ok(plan.signalsHash.length === 16);
    assert.strictEqual(plan.density, 'balanced');
    assert.ok(Array.isArray(plan.scenes));
    assert.ok(Array.isArray(plan.suggestions));
    assert.ok(plan.summary.totalSuggestions >= 1);
    assert.strictEqual(
      plan.summary.totalSuggestions,
      plan.summary.brollCount + plan.summary.sfxCount + plan.summary.transitionCount + plan.summary.otherCount
    );

    // Validate Every Suggestion Meets Contract
    for (const sug of plan.suggestions) {
      assert.ok(typeof sug.id === 'string' && sug.id.length > 0);
      assert.ok(sug.start >= 0);
      assert.ok(sug.duration > 0);
      assert.ok(sug.confidence >= 0 && sug.confidence <= 1.0);
      assert.ok(['visual_broll', 'sound_effect', 'transition', 'text_emphasis', 'pacing_cut'].includes(sug.type));
      assert.ok(['critical', 'high', 'medium', 'low'].includes(sug.priority));
      assert.strictEqual(sug.status, 'suggested');
      assert.ok(Array.isArray(sug.search.queries));
    }

    // REGRESSION TEST: Verify project and timeline layers were NOT mutated
    assert.deepStrictEqual(
      mockProject.blocks_json.layers,
      mockOriginalLayers,
      'CRITICAL: Project timeline layers must NOT be mutated by AI Editing Director!'
    );
  });

  console.log('\n=====================================================');
  console.log(`Results: ${passedTests} Passed, ${failedTests} Failed`);
  console.log('=====================================================');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runAllTests().catch((err) => {
  console.error('Unhandled test failure:', err);
  process.exit(1);
});
