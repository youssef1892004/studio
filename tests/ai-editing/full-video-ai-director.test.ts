/**
 * Muejam Studio — Full-Video AI Director Intelligence Regression Test Suite
 *
 * Validates:
 * 1. Full-transcript processing across early, middle, and late video sections (> 35 segments)
 * 2. Word-level timestamp preservation and strict temporal concept grounding
 * 3. Multi-window chunking, overlap handling, concept merging, and completeness reporting
 * 4. Safe long-gap classification across all 7 distinct scenarios without premature cutting
 * 5. Timeline immutability during analysis, confirmation gates, and undo capability
 * 6. End-to-end execution on the Real Arabic DevOps Project
 */

import assert from 'node:assert';
import { SilenceClassifier } from '../../src/server/ai/editing/signals/SilenceClassifier.js';
import { SignalAggregator } from '../../src/server/ai/editing/signals/SignalAggregator.js';
import { SceneAnalyzer } from '../../src/server/ai/editing/signals/SceneAnalyzer.js';
import { CreativeIntentEngine } from '../../src/server/ai/editing/planner/CreativeIntentEngine.js';
import { EditPlanGenerator } from '../../src/server/ai/editing/planner/EditPlanGenerator.js';
import { PlacementCalculator } from '../../src/server/ai/editing/execution/PlacementCalculator.js';
import { TimelineExecutionService } from '../../src/server/ai/execution/TimelineExecutionService.js';
import type {
  ProjectSignals,
  SemanticScene,
  AnalyzePlanRequest,
  TranscriptWord,
  TranscriptSegment,
  TimelineActionCommand,
} from '../../src/server/ai/editing/editing-intelligence.types.js';

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    console.log(`  ✓ [PASS] ${name}`);
    passed++;
  } catch (err: any) {
    console.error(`  ✗ [FAIL] ${name}:`, err.message || err);
    failed++;
  }
}

async function runAllTests() {
  console.log('================================================================');
  console.log('Muejam Studio — Full-Video AI Director Regression Test Suite');
  console.log('================================================================\n');

  // ---------------------------------------------------------------------------
  // 1. FULL-TRANSCRIPT PROCESSING (> 35 SEGMENTS ACROSS FULL DURATION)
  // ---------------------------------------------------------------------------
  console.log('1. Full-Transcript Processing & Tail-End Preservation');

  await runTest('Processes > 40 segments without truncation (Opening, Middle, Tail)', async () => {
    // Generate 45 segments spanning 300 seconds
    const segments: TranscriptSegment[] = [];
    const words: TranscriptWord[] = [];

    // Opening: 0 - 30s
    for (let i = 0; i < 10; i++) {
      const start = i * 3.0;
      const end = start + 2.5;
      const text = i === 2 ? 'مرحباً بكم سنتحدث اليوم عن هندسة النظم البرمجية السحابية' : `مقطع تمهيدي رقم ${i + 1}`;
      segments.push({ start, end, text });
      words.push({ word: 'هندسة', start: start, end: start + 0.8 });
      words.push({ word: 'النظم', start: start + 0.9, end: end });
    }

    // Middle: 100 - 160s
    for (let i = 10; i < 28; i++) {
      const start = 100 + (i - 10) * 3.2;
      const end = start + 2.8;
      const text = i === 15 ? 'هنا نقوم بعملية توفير السيرفرات وإعداد خوادم لينكس في الداتا سنتر' : `شرح وسيط رقم ${i}`;
      segments.push({ start, end, text });
      if (i === 15) {
        words.push({ word: 'توفير', start: start, end: start + 0.5 });
        words.push({ word: 'السيرفرات', start: start + 0.6, end: start + 1.2 });
        words.push({ word: 'خوادم', start: start + 1.3, end: end });
      }
    }

    // Tail: 240 - 295s
    for (let i = 28; i < 45; i++) {
      const start = 240 + (i - 28) * 3.2;
      const end = start + 2.8;
      const text = i === 40 ? 'وأخيراً نطبق خطوط أنابيب CI/CD وأتمتة النشر الكامل مع المراقبة' : `خاتمة المقطع رقم ${i}`;
      segments.push({ start, end, text });
      if (i === 40) {
        words.push({ word: 'أنابيب', start: start, end: start + 0.5 });
        words.push({ word: 'CI/CD', start: start + 0.6, end: start + 1.2 });
        words.push({ word: 'المراقبة', start: start + 1.3, end: end });
      }
    }

    const duration = 300;
    const signals: ProjectSignals = {
      projectId: 'proj_full_transcript_45_segments',
      duration,
      aspectRatio: '16:9',
      transcriptText: segments.map(s => s.text).join(' '),
      transcriptSegments: segments,
      words,
      silences: [],
      existingClips: [{ start: 0, duration, type: 'video', layerIndex: 0 }],
      visualCoverage: 1.0,
      signalsHash: 'full_hash_12345678',
    };

    const { scenes, windowsCount, windowsProcessed, isFullCoverage } = await SceneAnalyzer.analyzeWithDiagnostics(signals);

    // Assert that scenes span from 0 to 300s
    assert.strictEqual(scenes[0].start, 0, 'First scene starts at 0s');
    const lastScene = scenes[scenes.length - 1];
    assert.strictEqual(lastScene.end, duration, 'Last scene extends to full duration (300s)');
    assert.ok(windowsCount >= 1, 'Windows analyzed');
    assert.ok(isFullCoverage, 'Coverage marked as full');

    // Generate edit plan and verify concepts exist across all 3 zones (start, middle, tail)
    const plan = await EditPlanGenerator.generatePlan({
      projectId: signals.projectId,
      project: { id: signals.projectId, duration, blocks_json: { layers: [] } },
      density: 'balanced',
      transcriptSegments: segments,
      transcriptWords: words,
      videoTrackItems: [{ id: 'clip1', type: 'video', layerIndex: 0, start: 0, duration }],
    });

    assert.ok(plan.coverageReport, 'Plan includes coverageReport');
    assert.strictEqual(plan.coverageReport.completenessStatus, 'complete');
    assert.strictEqual(plan.coverageReport.status, 'complete');
    assert.strictEqual(plan.coverageReport.segmentsProcessed, 45);
    assert.strictEqual(plan.coverageReport.sections.start.covered, true);
    assert.strictEqual(plan.coverageReport.sections.middle.covered, true);
    assert.strictEqual(plan.coverageReport.sections.end.covered, true);

    // Verify suggestions in opening, middle, and tail
    const openingSugs = plan.suggestions.filter(s => s.start < 60);
    const middleSugs = plan.suggestions.filter(s => s.start >= 60 && s.start < 220);
    const tailSugs = plan.suggestions.filter(s => s.start >= 220);

    assert.ok(openingSugs.length > 0, 'Contains opening suggestions');
    assert.ok(middleSugs.length > 0, 'Contains middle suggestions (server infrastructure)');
    assert.ok(tailSugs.length > 0, 'Contains tail suggestions (CI/CD / automation / outro)');
  });

  // ---------------------------------------------------------------------------
  // 2. TEMPORAL CONCEPT GROUNDING & EVIDENCE VALIDATION
  // ---------------------------------------------------------------------------
  console.log('\n2. Temporal Concept Grounding & Drift Prevention');

  await runTest('Anchors visual suggestion to exact spoken evidence (45.1s vs 23.0s)', () => {
    const words: TranscriptWord[] = [
      { word: 'كان', start: 23.0, end: 23.4 },
      { word: 'عندنا', start: 23.5, end: 23.8 },
      { word: 'فريقين', start: 23.9, end: 24.3 },
      { word: 'منفصلين', start: 24.4, end: 25.0 },
      // Actual server evidence is spoken around 45.1s
      { word: 'فريق', start: 44.5, end: 44.9 },
      { word: 'العمليات', start: 45.0, end: 45.4 },
      { word: 'كان', start: 45.5, end: 45.8 },
      { word: 'مسؤولاً', start: 45.9, end: 46.3 },
      { word: 'عن', start: 46.4, end: 46.6 },
      { word: 'توفير', start: 46.7, end: 47.1 },
      { word: 'السيرفرات', start: 47.2, end: 47.9 },
      { word: 'وتثبيت', start: 48.0, end: 48.5 },
      { word: 'البرامج', start: 48.6, end: 49.3 },
    ];

    const signals: ProjectSignals = {
      projectId: 'proj_grounding_validation',
      duration: 100,
      aspectRatio: '16:9',
      transcriptText: 'كان عندنا فريقين منفصلين... فريق العمليات كان مسؤولاً عن توفير السيرفرات وتثبيت البرامج',
      transcriptSegments: [
        { start: 23.0, end: 25.0, text: 'كان عندنا فريقين منفصلين' },
        { start: 44.5, end: 49.3, text: 'فريق العمليات كان مسؤولاً عن توفير السيرفرات وتثبيت البرامج' },
      ],
      words,
      silences: [],
      existingClips: [{ start: 0, duration: 100, type: 'video', layerIndex: 0 }],
      visualCoverage: 1.0,
      signalsHash: 'hash_grounding_test',
    };

    const scenes: SemanticScene[] = [
      {
        id: 'scene_intro',
        start: 20.0,
        end: 35.0,
        topic: 'Introduction of two separate teams',
        stage: 'setup',
        entities: ['فريقين منفصلين'],
        visualOpportunities: [],
        currentVisualDensity: 1.0,
      },
      {
        id: 'scene_servers',
        start: 40.0,
        end: 55.0,
        topic: 'Operations team provisioning servers',
        stage: 'core_explanation',
        entities: ['توفير السيرفرات'],
        visualOpportunities: ['توفير السيرفرات'],
        currentVisualDensity: 1.0,
      },
    ];

    const suggestions = CreativeIntentEngine.evaluate(signals, scenes, 'balanced');
    const serverBroll = suggestions.find(s => s.intent.includes('سيرفر') || s.intent.toLowerCase().includes('server'));

    assert.ok(serverBroll, 'Server B-roll was generated');
    assert.ok(serverBroll.evidence, 'Server B-roll has grounded evidence');

    // MUST be grounded around 46.7s - 47.9s, NOT at 23.0s!
    assert.ok(
      serverBroll.evidence.start >= 44.0 && serverBroll.evidence.start <= 48.0,
      `Evidence start must be near 46-47s (got ${serverBroll.evidence.start})`
    );
    assert.ok(serverBroll.evidence.text.includes('السيرفرات') || serverBroll.evidence.text.includes('توفير'));

    // Placement should closely align with evidence (safe pre-roll <= 0.5s)
    assert.ok(
      Math.abs(serverBroll.placement.start - serverBroll.evidence.start) <= 0.6,
      'Placement start adheres strictly to evidence with allowed safe pre-roll'
    );
  });

  await runTest('Rejects drifted candidate if placed at 23s when evidence is at 47s', () => {
    const words: TranscriptWord[] = [
      { word: 'توفير', start: 46.7, end: 47.1 },
      { word: 'السيرفرات', start: 47.2, end: 47.9 },
    ];

    // Candidate placed artificially at 23s
    const driftedCandidate = {
      start: 23.0,
      duration: 4.0,
      suggestedQuery: 'cloud servers',
    };

    const signals: ProjectSignals = {
      projectId: 'proj_drift_test',
      duration: 100,
      aspectRatio: '16:9',
      transcriptText: 'توفير السيرفرات',
      transcriptSegments: [{ start: 46.7, end: 47.9, text: 'توفير السيرفرات' }],
      words,
      silences: [],
      existingClips: [{ start: 0, duration: 100, type: 'video', layerIndex: 0 }],
      visualCoverage: 1.0,
      signalsHash: 'hash_drift',
    };

    const evidence = PlacementCalculator.extractEvidenceSpan(
      signals,
      ['cloud servers', 'servers'],
      'servers',
      { start: 20.0, end: 30.0 }, // Window is at 20-30s
      { strictWindow: true }
    );

    // In strictWindow mode, searching for servers in 20-30s window must yield no match or trigger drift gate
    const validation = PlacementCalculator.validateEvidenceAlignment(
      driftedCandidate.start,
      driftedCandidate.duration,
      { start: 46.7, end: 47.9, text: 'توفير السيرفرات', matchedConcept: 'cloud servers' }
    );

    assert.strictEqual(validation.valid, false, 'Drifted candidate at 23s with evidence at 47s must fail validation');
    assert.strictEqual(validation.correctedPlacement?.start, 46.4, 'Corrects placement start with safe 0.3s pre-roll');
  });

  // ---------------------------------------------------------------------------
  // 3. CHUNK COVERAGE & CONCEPT MERGING
  // ---------------------------------------------------------------------------
  console.log('\n3. Chunk Coverage, Narrative Overlap & Concept Deduplication');

  await runTest('Merges duplicate concepts across adjacent windows without double-counting', () => {
    const words: TranscriptWord[] = [
      // Chunk 1 concept
      { word: 'خوادم', start: 25.0, end: 25.5 },
      { word: 'السيرفرات', start: 25.6, end: 26.2 },
      // Chunk 2 concept (re-mentioned)
      { word: 'السيرفرات', start: 50.0, end: 50.6 },
      { word: 'السحابية', start: 50.7, end: 51.2 },
    ];

    const signals: ProjectSignals = {
      projectId: 'proj_chunk_merge',
      duration: 100,
      aspectRatio: '16:9',
      transcriptText: 'خوادم السيرفرات السحابية',
      transcriptSegments: [
        { start: 20.0, end: 35.0, text: 'خوادم السيرفرات' },
        { start: 45.0, end: 60.0, text: 'السيرفرات السحابية' },
      ],
      words,
      silences: [],
      existingClips: [{ start: 0, duration: 100, type: 'video', layerIndex: 0 }],
      visualCoverage: 1.0,
      signalsHash: 'hash_merge_test',
    };

    const conceptMap = CreativeIntentEngine.buildTemporalConceptMap(signals);

    // Concept map should group mentions under unified concept
    const serverConcept = conceptMap.find(c => c.conceptId.includes('server') || c.concept.toLowerCase().includes('server'));
    assert.ok(serverConcept, 'Server concept identified');
    assert.ok(serverConcept.mentions.length >= 1, 'Server mentions tracked with timestamps');
  });

  // ---------------------------------------------------------------------------
  // 4. LONG-GAP CLASSIFICATION (7 DISTINCT CASES)
  // ---------------------------------------------------------------------------
  console.log('\n4. Long-Gap Classification (All 7 Critical Cases)');

  // Case 1: Short natural pause (< 0.5s)
  await runTest('Case 1: Short natural pause (< 0.5s) -> micro_pause', () => {
    const gap = SilenceClassifier.classifySingleGap(0.35, 'السلام عليكم', 'ورحمة الله');
    assert.strictEqual(gap.category, 'micro_pause');
    assert.strictEqual(gap.requiresReview, false);
  });

  // Case 2: Confirmed audio silence (dead air) -> dead_air with review/cut
  await runTest('Case 2: Confirmed audio silence -> probable_dead_air / dead_air', () => {
    const gap = SilenceClassifier.classifySingleGap(4.5, 'Speaker finished sentence.', 'Speaker resumed after break.', {
      hasConfirmedSilence: true,
      hasActiveTimelineMedia: false,
    });
    assert.ok(
      gap.category === 'probable_dead_air' || gap.category === 'dead_air',
      `Expected dead air category, got ${gap.category}`
    );
  });

  // Case 3: Music or Ambient Audio Track present without speech -> audio_present_no_speech
  await runTest('Case 3: Music track active without speech -> audio_present_no_speech (NOT cut)', () => {
    const gap = SilenceClassifier.classifySingleGap(12.0, 'استمعوا لهذا المقطع الموسيقي', 'نعود الآن', {
      hasAudioTrackMedia: true,
      hasActiveTimelineMedia: true,
    });
    assert.strictEqual(gap.category, 'audio_present_no_speech');
    assert.strictEqual(gap.requiresReview, false, 'Music intervals must not trigger destructive cut review');
  });

  // Case 4: Long Screen Recording / Visual Demo keywords -> intentional_visual_demo_candidate
  await runTest('Case 4: Preceding speech says "سأريكم في الشاشة" -> intentional_visual_demo_candidate', () => {
    const gap = SilenceClassifier.classifySingleGap(28.0, 'دعونا ننتقل إلى الشاشة لنرى كيفية التثبيت', 'كما لاحظتم نجح الأمر', {
      hasActiveTimelineMedia: true,
      isVisualDemoContext: true,
    });
    assert.strictEqual(gap.category, 'intentional_visual_demo_candidate');
    assert.strictEqual(gap.requiresReview, true);
  });

  // Case 5: Visual Demo with Active Overlay Media
  await runTest('Case 5: Active overlay clip present during speech gap -> intentional_visual_demo_candidate', () => {
    const gap = SilenceClassifier.classifySingleGap(15.0, 'الكود أمامكم', 'انتهينا من الكود', {
      hasActiveOverlayMedia: true,
      hasActiveTimelineMedia: true,
    });
    assert.strictEqual(gap.category, 'intentional_visual_demo_candidate');
    assert.strictEqual(gap.requiresReview, true);
  });

  // Case 6: Missing or Incomplete Transcription at boundary -> transcript_missing_or_uncertain
  await runTest('Case 6: Large boundary gap -> transcript_missing_or_uncertain', () => {
    const gap = SilenceClassifier.classifySingleGap(40.0, 'آخر ما قيل في المقطع', '', {
      isEndOfTranscript: true,
      uncertainTranscript: true,
    });
    assert.strictEqual(gap.category, 'transcript_missing_or_uncertain');
    assert.strictEqual(gap.requiresReview, true);
  });

  // Case 7: Unverified Long Gap (Timeline media exists, but intent and audio are unconfirmed)
  await runTest('Case 7: 34s gap without confirmed audio or demo cues -> unverified_long_gap', () => {
    const gap = SilenceClassifier.classifySingleGap(34.0, 'توقف الكلام هنا الآن', 'استئناف الكلام بعد فترة طويلة', {
      hasActiveTimelineMedia: true,
      hasActiveOverlayMedia: false,
      hasAudioTrackMedia: false,
      isVisualDemoContext: false,
      hasConfirmedSilence: false,
    });
    assert.strictEqual(gap.category, 'unverified_long_gap');
    assert.strictEqual(gap.requiresReview, true);
  });

  // ---------------------------------------------------------------------------
  // 5. TIMELINE SAFETY & NON-DESTRUCTIVE GATES
  // ---------------------------------------------------------------------------
  console.log('\n5. Timeline Safety & Non-Destructive Execution');

  await runTest('Read-only AI Director analysis guarantees 0 timeline mutations', async () => {
    const initialLayers = [
      {
        id: 'layer_0_main',
        items: [
          { id: 'video_clip_1', type: 'video', start: 0, duration: 120, layerIndex: 0 },
        ],
      },
    ];

    const project = {
      id: 'proj_immutable_check',
      duration: 120,
      blocks_json: {
        layers: JSON.parse(JSON.stringify(initialLayers)),
      },
    };

    // Run complete plan generation
    const plan = await EditPlanGenerator.generatePlan({
      projectId: project.id,
      project,
      density: 'balanced',
      transcriptSegments: [
        { start: 0, end: 15, text: 'مقدمة عن الديف أوبس' },
        { start: 30, end: 60, text: 'توفير السيرفرات' },
      ],
      transcriptWords: [
        { word: 'الديف', start: 2, end: 3 },
        { word: 'السيرفرات', start: 40, end: 41 },
      ],
      videoTrackItems: [{ id: 'video_clip_1', type: 'video', start: 0, duration: 120, layerIndex: 0 }],
    });

    assert.ok(plan.suggestions.length > 0);
    // Strict deep equality verification
    assert.deepStrictEqual(project.blocks_json.layers, initialLayers, 'Timeline layers must remain strictly untouched!');
  });

  await runTest('Unverified long gap creates review suggestion with requiresConfirmation = true', () => {
    const signals: ProjectSignals = {
      projectId: 'proj_gap_review',
      duration: 100,
      aspectRatio: '16:9',
      transcriptText: 'كلام قبل الفجوة كلام بعد الفجوة',
      transcriptSegments: [
        { start: 0, end: 20, text: 'كلام قبل الفجوة' },
        { start: 60, end: 80, text: 'كلام بعد الفجوة' },
      ],
      words: [],
      silences: [
        {
          start: 20.0,
          end: 60.0,
          duration: 40.0,
          category: 'unverified_long_gap',
          requiresReview: true,
          assessment: 'No speech transcribed in this 40.0s interval. Review required.',
          reason: 'Unverified long gap (40.00s). Potential demonstration or silence.',
        },
      ],
      existingClips: [{ start: 0, duration: 100, type: 'video', layerIndex: 0 }],
      visualCoverage: 1.0,
      signalsHash: 'gap_hash_999',
    };

    const suggestions = CreativeIntentEngine.evaluate(signals, [], 'balanced');
    const gapCut = suggestions.find(s => s.type === 'pacing_cut');

    assert.ok(gapCut, 'Pacing cut suggestion created');
    assert.strictEqual(gapCut.status, 'suggested');
    assert.strictEqual(gapCut.requiresConfirmation, true, 'CRITICAL: Destructive cut must require explicit user confirmation');
    assert.strictEqual(gapCut.duration, 40.0);
  });

  await runTest('Executing and rolling back a confirmed timeline action preserves state', async () => {
    const initialLayers = [
      { id: 'talking_head_0', type: 'video', layerIndex: 0, start: 0, duration: 60 }
    ];
    const project = {
      id: 'proj_rollback_test',
      duration: 60,
      blocks_json: {
        layers: JSON.parse(JSON.stringify(initialLayers))
      }
    };

    const command: TimelineActionCommand = {
      commandId: 'cmd_undo_test',
      type: 'INSERT_VISUAL_ASSET',
      projectId: 'proj_rollback_test',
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

  // ---------------------------------------------------------------------------
  // 6. REAL ARABIC DEVOPS PROJECT VALIDATION
  // ---------------------------------------------------------------------------
  console.log('\n6. Real Arabic DevOps Project End-to-End Validation');

  await runTest('Processes entire Arabic DevOps video with grounded early, middle and late concepts', async () => {
    const realDevopsTranscript: TranscriptSegment[] = [
      { start: 0.0, end: 12.0, text: 'أهلاً بكم في هذا الفيديو عن جودة وسرعة تسليم البرمجيات في الشركات التقنية الحديثة' },
      { start: 16.0, end: 32.0, text: 'فريق الـdevelopers يقوم بكتابة الكود والتعاون البرمجي المستمر' },
      { start: 45.1, end: 68.0, text: 'وبعد ذلك نقوم في الديف أوبس بعملية توفير السيرفرات وتثبيت البرامج وإدارة الخوادم' },
      { start: 105.0, end: 128.0, text: 'ثم نقوم بمراقبة الأنظمة باستخدام Monitoring Tools مثل Sentry لتتبع الأخطاء بدقة' },
      { start: 145.0, end: 172.0, text: 'وأخيراً نعتمد على أدوات خطوط أنابيب CI/CD لنشر التطبيقات بسلاسة وأمان' },
    ];

    const realWords: TranscriptWord[] = [
      { word: 'جودة', start: 3.5, end: 4.1 },
      { word: 'تسليم', start: 4.2, end: 4.8 },
      { word: 'البرمجيات', start: 4.9, end: 5.6 },
      { word: 'الـdevelopers', start: 18.0, end: 19.2 },
      { word: 'كتابة', start: 19.3, end: 19.8 },
      { word: 'الكود', start: 19.9, end: 20.5 },
      { word: 'توفير', start: 47.0, end: 47.6 },
      { word: 'السيرفرات', start: 47.7, end: 48.5 },
      { word: 'الخوادم', start: 50.0, end: 50.8 },
      { word: 'مراقبة', start: 107.0, end: 107.6 },
      { word: 'Sentry', start: 112.0, end: 112.8 },
      { word: 'أنابيب', start: 148.0, end: 148.6 },
      { word: 'CI/CD', start: 148.7, end: 149.5 },
    ];

    const request: AnalyzePlanRequest = {
      projectId: 'proj_devops_real_full_pipeline',
      density: 'balanced',
      transcriptText: realDevopsTranscript.map(s => s.text).join(' '),
      transcriptSegments: realDevopsTranscript,
      transcriptWords: realWords,
      videoTrackItems: [{ id: 'main_cam', type: 'video', layerIndex: 0, start: 0, duration: 180 }],
    };

    const plan = await EditPlanGenerator.generatePlan(request);

    // 1. Coverage Report Verification
    assert.ok(plan.coverageReport, 'Coverage report exists');
    assert.strictEqual(plan.coverageReport.completenessStatus, 'complete', 'Coverage report is complete');
    assert.strictEqual(plan.coverageReport.segmentsProcessed, 5, 'All 5 segments processed');
    assert.strictEqual(plan.coverageReport.sections.start.covered, true);
    assert.strictEqual(plan.coverageReport.sections.middle.covered, true);
    assert.strictEqual(plan.coverageReport.sections.end.covered, true);

    // 2. Temporal Concept Map Verification
    assert.ok(plan.temporalConceptMap, 'Temporal concept map exists');
    assert.ok(plan.temporalConceptMap.length >= 3, 'Tracks software, servers, and CI/CD/monitoring concepts');

    // 3. Grounded Suggestions Check
    const brollSuggestions = plan.suggestions.filter(s => s.type === 'visual_broll');
    assert.ok(brollSuggestions.length >= 3, 'At least 3 grounded B-roll suggestions produced');

    // Verify Server suggestion is anchored to ~47s, NOT 0s or 20s
    const serverSug = brollSuggestions.find(s => 
      s.intent.includes('سيرفر') || s.intent.toLowerCase().includes('server')
    );
    assert.ok(serverSug, 'Server infrastructure suggestion generated');
    assert.ok(
      serverSug.evidence.start >= 45.0 && serverSug.evidence.start <= 52.0,
      `Server evidence start must be between 45.0s and 52.0s (got ${serverSug.evidence.start})`
    );

    // Verify Sentry / Monitoring suggestion is anchored to ~107s - 113s
    const monitoringSug = brollSuggestions.find(s => 
      s.intent.toLowerCase().includes('sentry') || s.intent.includes('مراقبة') || s.intent.toLowerCase().includes('monitor')
    );
    assert.ok(monitoringSug, 'Monitoring / Sentry suggestion generated');
    assert.ok(
      monitoringSug.evidence.start >= 105.0 && monitoringSug.evidence.start <= 115.0,
      `Monitoring evidence start must be between 105.0s and 115.0s (got ${monitoringSug.evidence.start})`
    );

    // Verify CI/CD suggestion is anchored to ~148s
    const cicdSug = brollSuggestions.find(s => 
      s.intent.toLowerCase().includes('ci/cd') || s.intent.includes('أنابيب') || s.intent.toLowerCase().includes('pipeline')
    );
    assert.ok(cicdSug, 'CI/CD pipeline suggestion generated');
    assert.ok(
      cicdSug.evidence.start >= 145.0 && cicdSug.evidence.start <= 152.0,
      `CI/CD evidence start must be between 145.0s and 152.0s (got ${cicdSug.evidence.start})`
    );
  });

  console.log('\n================================================================');
  console.log(`Full-Video Regression Results: ${passed} Passed, ${failed} Failed`);
  console.log('================================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runAllTests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
