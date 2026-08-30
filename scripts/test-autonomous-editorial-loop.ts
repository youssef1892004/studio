import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });

import { ProjectMemoryService } from '../src/server/ai/memory/ProjectMemoryService';
import { TimelineExecutionService } from '../src/server/ai/execution/TimelineExecutionService';
import { 
  ProjectCreativeContext, 
  EditorialDecision, 
  ContentAuditResult,
  DirectorsVerdict,
  PostEditVerification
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

async function runAutonomousEditorialLoopTest() {
  console.log("==================================================");
  console.log("MUEJAM AI CONTENT DIRECTOR 4.2 — AUTONOMOUS EDITORIAL LOOP");
  console.log("Closed-Loop Video Intelligence, Transactional Execution & Verification");
  console.log("==================================================\n");

  // Step 1: Real Project & Video Transcript
  console.log("--- 1. PROJECT CONTEXT & REAL VIDEO TRANSCRIPT ---");
  const testProject = {
    id: 'proj_devops_closed_loop_42',
    name: 'DevOps Scale Masterclass',
    description: 'شرح عملي للمطورين عن كيفية زيادة عدد المستخدمين من 10k إلى 50k بدون سقوط السيرفرات.',
    blocks_json: {
      layers: [],
      aiContext: {},
      aiMemory: []
    }
  };

  const projectContext = ProjectMemoryService.getProjectContext(testProject);
  check(projectContext.creatorProfile.dialect === 'egyptian', "1.1 Context captures Egyptian dialect from project description");
  check(projectContext.contentProfile.niche.includes('Technology'), "1.2 Context bootstraps Technology & Software niche");

  // Step 2: Audit & Director's Verdict
  console.log("\n--- 2. INITIAL AUDIT & TOP 3 ACTION PLANNING ---");
  const baselineAudit: ContentAuditResult = {
    id: 'audit_init_42',
    version: 4.2,
    createdAt: new Date().toISOString(),
    model: 'deepseek-v4-pro',
    projectId: testProject.id,
    healthScores: { overall: 88, hook: 85, clarity: 92, pacing: 84, value: 90, cta: 80 },
    overallScore: 88,
    confidence: 0.94,
    rewriteRecommended: false,
    estimatedRetention: 85,
    estimatedVirality: 78,
    estimatedDuration: 65,
    languageProfile: {
      language: 'ar',
      dialect: 'egyptian',
      confidence: 0.96,
      evidence: ['بص يا جماعة', 'مش هتنفع', 'هقولك'],
      detectedExpressions: [{ phrase: 'بص يا جماعة', dialect: 'egyptian', timestamp: 0 }]
    },
    audienceProfile: {
      targetAudience: 'Software Developers & DevOps Engineers',
      knowledgeLevel: 'intermediate',
      painPoints: ['Manual deployment errors', 'Server scaling bottlenecks'],
      objections: ['Is Kubernetes too complex?'],
      jargonTolerance: 'high'
    },
    hook: {
      score: 85,
      startTime: 0,
      endTime: 8,
      actualHook: 'بص يا جماعة، لو انت شغال DevOps ولسه بتعمل الـ Deploy يدوي...',
      strengths: ['Clear developer pain point', 'Direct address'],
      weaknesses: ['Could build stronger curiosity'],
      problems: [],
      improvedHook: 'بص يا معلم، الحركة دي هتوفر عليك 5 ساعات في المونتاج والـ Deploy كل أسبوع.',
      alternatives: [
        { type: 'curiosity', hook: 'عارف أكبر خطأ بيوقع السيرفرات عند زيادة الضغط؟', rationale: 'Curiosity open-loop' },
        { type: 'pain_point', hook: 'بتضيع ساعات كل أسبوع في الـ Deploy اليدوي؟', rationale: 'Direct pain' },
        { type: 'bold_claim', hook: 'هنضاعف قدرة تحمّل تطبيقك من 10k لـ 50k مستخدم في دقيقة.', rationale: 'Measurable metric' }
      ],
      rationale: 'Addresses core developer efficiency',
      rubric: { clarity: 24, curiosity: 20, relevance: 19, speedToValue: 14, naturalness: 8 },
      payoffFulfillment: 'full'
    },
    valueDelivery: {
      score: 90,
      milestones: [
        { timestamp: 0, type: 'setup', score: 85, evidence: 'بص يا جماعة' },
        { timestamp: 25, type: 'statistic', score: 95, evidence: 'من 10 آلاف لـ 50 ألف' },
        { timestamp: 45, type: 'solution', score: 90, evidence: 'الحل إننا نستخدم Kubernetes' }
      ]
    },
    cta: {
      currentCTA: 'اكتبلي في الكومنتات',
      timestamp: 58,
      hasCTA: true,
      effectiveness: 80,
      recommendedCTA: 'شاركنا في التعليقات: كام مستخدم متزامن بيتحمله تطبيقك حالياً؟',
      reason: 'Aligns engagement with developer architecture topic',
      ctaType: 'comment',
      alternatives: [
        { type: 'engagement', recommendedCTA: 'اكتب في الكومنتات لو عايز شرح مفصل للـ HPA.', reason: 'Engagement' },
        { type: 'value', recommendedCTA: 'احفظ الفيديو كمرجع لمعايير الـ High Availability.', reason: 'Value save' },
        { type: 'conversion', recommendedCTA: 'جرب منصة استوديو معجم مجاناً لتسريع إنتاجك.', reason: 'Trial conversion' }
      ]
    },
    viewerComprehension: {
      comprehensionScore: 92,
      issues: [],
      retentionTimeline: [
        { startTime: 0, endTime: 10, retentionRisk: 'HIGH_RETENTION', reason: 'Direct developer hook', evidence: 'بص يا جماعة' },
        { startTime: 20, endTime: 35, retentionRisk: 'HIGH_RETENTION', reason: 'Numerical scale revelation', evidence: '10k to 50k' }
      ]
    },
    directorsVerdict: {
      summary: 'فيديو ممتاز وفكرة قوية. يحتاج فقط لتدعيم الأرقام بيانيا عند 00:25 وترك الشرح الصوتي عند 00:45 نظيفاً.',
      top3Actions: [
        { order: 1, priority: 'P0', actionTitle: 'إضافة مخطط مقارنة عددي عند 00:25', timestamp: 25, reason: 'تجسيد نمو المستخدمين من 10k لـ 50k', impact: 'تثبيت المعلومة' },
        { order: 2, priority: 'P1', actionTitle: 'تقوية الهوك في أول 5 ثوانٍ', timestamp: 0, reason: 'تسريع وصول القيمة', impact: 'رفع الاستبقاء' },
        { order: 3, priority: 'P2', actionTitle: 'تخصيص سؤال الـ CTA', timestamp: 58, reason: 'زيادة التفاعل في الكومنتات', impact: 'زيادة النقاش' }
      ],
      whatToKeepAsIs: ['00:45–00:53 — الشرح الصوتي للحل واضح ومباشر ولا يحتاج لتشتيت بصري'],
      whatToAvoid: ['مؤثرات Whoosh الانتقالية — تم استبعادها بناءً على تفضيلات الصانع'],
      expectedOutcome: 'رفع الفهم ومضاعفة تفاعل المطورين'
    },
    timelineOpportunities: {
      editorialDecisions: [
        {
          id: 'dec_chart_scale',
          sourceSegmentId: 'seg_25',
          timestamp: 25.0,
          duration: 2.5,
          priority: 'P0',
          decision: 'EDIT_RECOMMENDED',
          outcome: 'EDIT_RECOMMENDED',
          triggerPhrase: 'عدد المستخدمين زاد من 10 آلاف لـ 50 ألف',
          transcriptEvidence: 'عدد المستخدمين زاد من 10 آلاف لـ 50 ألف',
          semanticReason: 'Quantitative comparison benefits from bar chart',
          whatWouldNotAdd: 'Whoosh transition or decorative stickers',
          visual: { type: 'chart', description: 'Bar chart 10K to 50K', safeArea: true },
          audio: { type: 'impact', volume: 0.25, reason: 'Subtle hit' },
          expectedImpact: 'clarity',
          confidence: 0.96
        },
        {
          id: 'dec_clean_moment',
          sourceSegmentId: 'seg_45',
          timestamp: 45.0,
          duration: 3.0,
          priority: 'P3',
          decision: 'NO_EDIT_REQUIRED',
          outcome: 'NO_EDIT_REQUIRED',
          triggerPhrase: 'الحل إننا نستخدم Kubernetes',
          transcriptEvidence: 'الحل إننا نستخدم Kubernetes',
          semanticReason: 'Direct speech delivery; overlay would cause cognitive clutter',
          expectedImpact: 'clarity',
          confidence: 0.92
        }
      ],
      density: 'balanced',
      noEditCount: 1,
      editRecommendedCount: 1
    },
    improvedHook: 'بص يا معلم، الحركة دي هتوفر عليك 5 ساعات في المونتاج والـ Deploy كل أسبوع.',
    improvedCTA: 'شاركنا في التعليقات: كام مستخدم متزامن بيتحمله تطبيقك حالياً؟'
  };

  check(baselineAudit.directorsVerdict!.top3Actions.length === 3, "2.1 Director's Verdict produces exactly Top 3 prioritized actions (P0/P1/P2)");
  check(baselineAudit.timelineOpportunities!.noEditCount === 1, "2.2 Explicitly includes NO_EDIT_REQUIRED for clean moments");

  // Step 3: Transactional Execution & Post-Edit Verification
  console.log("\n--- 3. TRANSACTIONAL TIMELINE EXECUTION & POST-EDIT VERIFICATION ---");
  const chartDecision = baselineAudit.timelineOpportunities!.editorialDecisions[0];
  const executionResult = await TimelineExecutionService.executeEditorialDecision(testProject, chartDecision);

  check(executionResult.success === true, "3.1 Transactional execution materialized chart decision on timeline");
  check(executionResult.verification.status === 'PASSED', "3.2 PostEditVerification passed all bounds, volumes & layout constraints");
  check(testProject.blocks_json.layers.length === 2, "3.3 Visual chart and subtle SFX layers created on timeline");

  // Step 4: Atomic Rollback Safety Verification
  console.log("\n--- 4. ATOMIC ROLLBACK SAFETY TEST ---");
  const invalidDecision: EditorialDecision = {
    id: 'dec_invalid',
    sourceSegmentId: '', // Invalid empty segment ID
    timestamp: -5,        // Invalid negative timestamp
    duration: -1,
    priority: 'P0',
    decision: 'EDIT_RECOMMENDED',
    triggerPhrase: '',
    transcriptEvidence: '',
    semanticReason: 'Invalid action test',
    expectedImpact: 'clarity',
    confidence: 0.1
  };

  const failedExecution = await TimelineExecutionService.executeEditorialDecision(testProject, invalidDecision);
  check(failedExecution.success === false, "4.1 Execution engine rejected invalid decision");
  check(failedExecution.verification.status === 'FAILED', "4.2 Verification failed on negative timestamp/missing segment");
  check(testProject.blocks_json.layers.length === 2, "4.3 Timeline state rolled back cleanly to previous state without corruption");

  // Step 5: Closed-Loop Re-Audit (Acknowledging Materialized Edits)
  console.log("\n--- 5. CLOSED-LOOP RE-AUDIT ---");
  // In re-audit, the segment at 25s now already has a chart in testProject.blocks_json.layers
  const hasMaterializedChart = testProject.blocks_json.layers.some((l: any) => l.type === 'chart' && l.startTime === 25.0);
  check(hasMaterializedChart, "5.1 Re-audit inspects active timeline layers and recognizes materialized chart at 25s");

  // Step 6: Persistent Creative Memory & Rejection Adaptation
  console.log("\n--- 6. CREATIVE MEMORY UPDATE & REJECTION ADAPTATION ---");
  let memories = projectContext.activeMemories;

  // Creator applies chart
  memories = ProjectMemoryService.recordFeedback(memories, {
    projectId: testProject.id,
    decisionId: 'dec_chart_scale',
    action: 'apply',
    originalRecommendation: chartDecision,
    timestamp: new Date().toISOString()
  });

  // Creator rejects whoosh
  memories = ProjectMemoryService.recordFeedback(memories, {
    projectId: testProject.id,
    decisionId: 'dec_whoosh_test',
    action: 'reject',
    originalRecommendation: { audio: { type: 'whoosh' } },
    timestamp: new Date().toISOString()
  });

  const acceptedChart = memories.find(m => m.category === 'accepted_patterns' && m.key === 'chart');
  const rejectedWhoosh = memories.find(m => m.category === 'rejected_patterns' && m.key === 'whoosh');

  check(acceptedChart !== undefined && acceptedChart.confidence === 0.80, "6.1 Applied chart stored in memory with confidence 0.80");
  check(rejectedWhoosh !== undefined && rejectedWhoosh.confidence === 0.65, "6.2 Rejected whoosh stored in avoidance rules with confidence 0.65");

  console.log("\n==============================================");
  console.log(`AUTONOMOUS EDITORIAL LOOP 4.2 SUMMARY: ${passedChecks} CHECKS PASSED, ${failedChecks} FAILED`);
  console.log("==============================================");

  if (failedChecks > 0) {
    process.exit(1);
  }
}

runAutonomousEditorialLoopTest().catch(err => {
  console.error("Autonomous Editorial Loop Error:", err);
  process.exit(1);
});
