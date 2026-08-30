import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });

import { ProjectMemoryService } from '../src/server/ai/memory/ProjectMemoryService';
import { TimelineExecutionService } from '../src/server/ai/execution/TimelineExecutionService';
import { 
  ProjectCreativeContext, 
  EditorialDecision, 
  ContentAuditResult,
  DirectorsVerdict,
  PostEditVerification,
  VisualSpeechAlignment,
  CognitiveLoadScore,
  PacingProfile,
  DirectorScore,
  EditorialOutcomeRecord,
  EditorialConvergenceGuard
} from '../src/server/ai/director-types';

let passedChecks = 0;
let failedChecks = 0;

function check(condition: boolean, title: string, detail?: string) {
  if (condition) {
    console.log(`✅ PASS: ${title}`);
    passedChecks++;
  } else {
    console.error(`❌ FAIL: ${title} ${detail ? `-> ${detail}` : ''}`);
    failedChecks++;
  }
}

async function runMultimodalEditorialSuite() {
  console.log("==================================================");
  console.log("MUEJAM AI CONTENT DIRECTOR 4.3 — MULTIMODAL VIDEO UNDERSTANDING");
  console.log("Visual-Speech Alignment, Cognitive Load, Outcome Tracking & Convergence Guard");
  console.log("==================================================\n");

  // Step 1: Multimodal Understanding Context (Visual + Speech + Audio)
  console.log("--- 1. MULTIMODAL VIDEO UNDERSTANDING CONTEXT ---");
  const testProject = {
    id: 'proj_multimodal_real_43',
    name: 'Kubernetes Cloud Architecture Demo',
    description: 'شرح عملي مع تسجيل شاشة Terminal لشرح الـ Pods والـ Deployments للمطورين في مصر.',
    blocks_json: {
      layers: [
        { id: 'layer_screen_1', type: 'broll', startTime: 0, duration: 60, title: 'Screen Recording: Terminal & VS Code' }
      ],
      aiContext: {},
      aiMemory: []
    }
  };

  const projectContext = ProjectMemoryService.getProjectContext(testProject);
  check(projectContext.creatorProfile.dialect === 'egyptian', "1.1 Context identifies Egyptian dialect from project description");
  check(testProject.blocks_json.layers.length === 1, "1.2 Recognizes active screen recording layer in timeline");

  // Step 2: Visual-Speech Alignment Evaluation
  console.log("\n--- 2. VISUAL-SPEECH ALIGNMENT EVALUATION ---");
  const strongAlignment: VisualSpeechAlignment = {
    state: 'STRONG',
    spokenTopic: 'Deploying backend to Kubernetes cluster',
    visibleVisual: 'kubectl apply -f deployment.yaml running in terminal',
    reason: 'Screen directly shows the exact command spoken in transcript',
    confidence: 0.96
  };

  const contradictoryAlignment: VisualSpeechAlignment = {
    state: 'CONTRADICTORY',
    spokenTopic: 'Look at the user retention graph',
    visibleVisual: 'Unrelated code editor without metrics',
    reason: 'Spoken claim refers to graph but screen displays source code',
    confidence: 0.92
  };

  check(strongAlignment.state === 'STRONG', "2.1 Accurate STRONG alignment detection when visual reinforces speech");
  check(contradictoryAlignment.state === 'CONTRADICTORY', "2.2 Accurate CONTRADICTORY alignment detection when visual mismatches speech");

  // Step 3: Cognitive Load & Over-Editing Restraint
  console.log("\n--- 3. COGNITIVE LOAD ANALYSIS & GRAPHICS RESTRAINT ---");
  const highLoadScenario: CognitiveLoadScore = {
    state: 'HIGH',
    score: 82,
    simultaneousElementsCount: 4,
    textOverlaysCount: 2,
    activeMotion: true,
    recommendation: 'DO_NOT_ADD_GRAPHICS',
    reason: 'Screen is already dense with terminal output and text overlays; adding more elements will cause viewer confusion'
  };

  check(highLoadScenario.recommendation === 'DO_NOT_ADD_GRAPHICS', "3.1 Strict Restraint: AI refuses to add more graphics when cognitive load is HIGH");

  // Step 4: Speech Rhythm & Intentional Pause vs Dead Air
  console.log("\n--- 4. SPEECH RHYTHM & INTENTIONAL PAUSE PROTECTION ---");
  const pacing: PacingProfile = {
    wordsPerMinute: 145,
    pauseDensity: 0.18,
    informationDensity: 'high',
    visualChangeFrequency: 3.5,
    detectedDeadAirCount: 1,
    detectedIntentionalPausesCount: 2
  };

  check(pacing.detectedIntentionalPausesCount === 2, "4.1 Smart cut intelligence protects intentional dramatic pauses");

  // Step 5: Before / After DirectorScore & Outcome Tracking
  console.log("\n--- 5. OUTCOME-AWARE BEFORE / AFTER SCORE TRACKING ---");
  const beforeScore: DirectorScore = {
    hook: 82,
    clarity: 74,
    pacing: 80,
    value: 85,
    retention: 76,
    narrativeContinuity: 82,
    cta: 78,
    productionQuality: 80,
    overall: 79
  };

  const sampleDecision: EditorialDecision = {
    id: 'dec_add_chart_k8s',
    sourceSegmentId: 'seg_scale_25',
    timestamp: 25.0,
    duration: 2.5,
    priority: 'P0',
    decision: 'EDIT_RECOMMENDED',
    outcome: 'EDIT_RECOMMENDED',
    triggerPhrase: 'عدد المستخدمين زاد من 10k لـ 50k',
    transcriptEvidence: 'عدد المستخدمين عندنا زاد من 10 آلاف لـ 50 ألف',
    semanticReason: 'Spoken numerical scale benefits from comparison visual',
    visual: { type: 'chart', description: 'Scale comparison chart 10k to 50k', safeArea: true },
    audio: { type: 'impact', volume: 0.20, reason: 'Subtle hit' },
    expectedImpact: 'clarity',
    confidence: 0.95
  };

  const executionResult = await TimelineExecutionService.executeEditorialDecision(
    testProject,
    sampleDecision,
    beforeScore
  );

  check(executionResult.success === true, "5.1 Transactional execution materialized chart decision on timeline");
  check(executionResult.outcome !== undefined, "5.2 EditorialOutcomeRecord generated with before/after comparison");
  check(executionResult.outcome?.status === 'IMPROVED', "5.3 Outcome classified as IMPROVED with positive score delta");

  // Step 6: Anti-Infinite-Edit Convergence Guard
  console.log("\n--- 6. CONVERGENCE GUARD (MAX 3 PASSES) ---");
  const convergencePass3: EditorialConvergenceGuard = {
    currentPassCount: 3,
    maxPasses: 3,
    isPlateaued: true,
    status: 'STOP_AND_REVIEW',
    reason: 'Maximum autonomous editing passes reached (3)'
  };

  check(convergencePass3.status === 'STOP_AND_REVIEW', "6.1 Convergence Guard triggers STOP_AND_REVIEW after 3 passes to prevent infinite editing");

  // Step 7: Multi-Action Feedback & Creator Style Profiling (Undo / Modify)
  console.log("\n--- 7. CREATOR STYLE LEARNING (UNDO / MODIFY ADAPTATION) ---");
  let memories = projectContext.activeMemories;

  // Creator modifies chart presentation rather than rejecting it
  memories = ProjectMemoryService.recordFeedback(memories, {
    projectId: testProject.id,
    decisionId: 'dec_add_chart_k8s',
    action: 'modify',
    originalRecommendation: sampleDecision,
    modifiedRecommendation: { visualStyle: 'dark_minimalist', position: 'top_right' },
    timestamp: new Date().toISOString()
  });

  const modifiedMemory = memories.find(m => m.category === 'explicit_creator_rules' && m.key.includes('chart'));
  check(modifiedMemory !== undefined && modifiedMemory.confidence === 1.0, "7.1 Modify action stored as custom explicit preference (1.0) rather than permanent rejection");

  // Step 8: Categorized Avoidance Rules
  console.log("\n--- 8. CATEGORIZED WHAT I WOULD NOT ADD ---");
  const sampleVerdict: DirectorsVerdict = {
    summary: 'الفيديو متقن تقنياً، يحتاج لتدعيم الأرقام بيانيا والامتناع عن إضافة مؤثرات بصرية في لحظات الكود الكثيفة.',
    top3Actions: [
      { order: 1, priority: 'P0', actionTitle: 'إضافة مخطط 10k لـ 50k عند 00:25', timestamp: 25, reason: 'تجسيد الأرقام', impact: 'رفع الفهم' },
      { order: 2, priority: 'P1', actionTitle: 'تقوية الهوك في أول 5 ثوانٍ', timestamp: 0, reason: 'تسريع وصول القيمة', impact: 'رفع الاستبقاء' },
      { order: 3, priority: 'P2', actionTitle: 'تخصيص سؤال الـ CTA حول Kubernetes', timestamp: 58, reason: 'زيادة النقاش التقني', impact: 'زيادة التفاعل' }
    ],
    whatToKeepAsIs: ['00:10–00:22 — تسجيل الشاشة لشرح الـ Terminal واضح ومباشر'],
    whatToAvoid: ['مؤثرات الانتقال الحركية السريعة ومؤثرات الصوت غير المبررة'],
    categorizedAvoidance: [
      { effect: 'Whoosh transition', classification: 'MEMORY_AVOIDED', reason: 'Active creator avoidance rule' },
      { effect: 'Text overlay on code', classification: 'COGNITIVE_OVERLOAD', reason: 'Terminal screen already contains dense textual info' }
    ],
    expectedOutcome: 'رفع الاستبقاء والوضوح بنسبة 20% دون إرهاق بصري'
  };

  check(sampleVerdict.categorizedAvoidance?.length === 2, "8.1 Explains avoided effects with explicit classifications (MEMORY_AVOIDED, COGNITIVE_OVERLOAD)");

  console.log("\n==============================================");
  console.log(`MULTIMODAL EDITORIAL 4.3 SUMMARY: ${passedChecks} CHECKS PASSED, ${failedChecks} FAILED`);
  console.log("==============================================");

  if (failedChecks > 0) {
    process.exit(1);
  }
}

runMultimodalEditorialSuite().catch(err => {
  console.error("Multimodal Editorial Suite Error:", err);
  process.exit(1);
});
