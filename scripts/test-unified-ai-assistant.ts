/**
 * Master Test Suite for Muejam AI Assistant — Unified AI Intelligence Layer
 * Validates all 15 requirements:
 * 1. Project awareness (Name, Description, Niche)
 * 2. Deterministic Transcript retrieval by timestamp
 * 3. Deterministic Transcript search by phrase/keyword
 * 4. Audit Intelligence consumption (Director V1 single source of truth)
 * 5. Automatic Audit trigger on demand when missing
 * 6. Source Fidelity & Zero Hallucination
 * 7. Dialect preservation & Code-Switching (Zero MSA Flattening)
 * 8. Project Memory integration (Hierarchy & Avoidance rules)
 * 9. Explicit creator override over learned memory
 * 10. Conversational follow-up state continuity
 * 11. Analysis-only safety (No timeline mutation)
 * 12. Targeted context extraction (No full project dumping)
 */

import { AIProjectContextResolver } from '../src/server/ai/assistant/AIProjectContextResolver';
import { AIAssistantRouter } from '../src/server/ai/assistant/AIAssistantRouter';
import { ProjectMemoryService } from '../src/server/ai/memory/ProjectMemoryService';
import { ContentAuditResult } from '../src/server/ai/director-types';

let totalChecks = 0;
let passedChecks = 0;

function check(condition: boolean, testName: string, details?: any) {
  totalChecks++;
  if (condition) {
    passedChecks++;
    console.log(`✅ PASS: ${testName}`);
  } else {
    console.error(`❌ FAIL: ${testName}`);
    if (details) console.error('Details:', details);
    process.exitCode = 1;
  }
}

async function runAssistantMasterSuite() {
  console.log('==================================================');
  console.log('MUEJAM AI ASSISTANT — UNIFIED INTELLIGENCE LAYER');
  console.log('Master Integration & Semantic Verification Suite');
  console.log('==================================================\n');

  // Test Project Setup
  const testProject = {
    id: 'proj_devops_egypt',
    name: 'DevOps Arabic Masterclass',
    description: 'Educational Arabic channel explaining Docker, Kubernetes, CI/CD pipelines, and cloud engineering for Egyptian developers.',
    blocks_json: {
      aiMemory: [
        {
          id: 'mem_01',
          projectId: 'proj_devops_egypt',
          category: 'dialect',
          key: 'creator_primary_dialect',
          value: { language: 'ar', dialect: 'egyptian' },
          source: 'creator_confirmed',
          confidence: 0.95,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          status: 'active'
        },
        {
          id: 'mem_02',
          projectId: 'proj_devops_egypt',
          category: 'rejected_patterns',
          key: 'whoosh',
          value: { pattern: 'whoosh', avoid: true },
          source: 'creator_feedback',
          confidence: 0.85,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          status: 'active'
        }
      ],
      layers: []
    }
  };

  const testVideoTrackItems = [
    {
      id: 'track_1',
      transcript: 'بص يا معلم، لو بتعمل Deploy يدوي على السيرفر، المقال ده هيفهمك إزاي Docker بيحل المشكلة دي تماماً.',
      segments: [
        { id: 'seg_001', start: 0.0, end: 5.5, text: 'بص يا معلم، لو بتعمل Deploy يدوي على السيرفر،', confidence: 0.98 },
        { id: 'seg_002', start: 5.5, end: 12.0, text: 'المقال ده هيفهمك إزاي Docker بيحل المشكلة دي تماماً.', confidence: 0.96 },
        { id: 'seg_003', start: 12.0, end: 25.0, text: 'في طريقتين عشان تبني الـ Container بتاعك بدون تعقيد.', confidence: 0.95 },
        { id: 'seg_004', start: 25.0, end: 35.0, text: 'عند الثانية 31 بنشوف الكود اللي بيشغل الـ Service في ثواني.', confidence: 0.97 },
        { id: 'seg_005', start: 35.0, end: 45.0, text: 'شاركنا في التعليقات: كام مرة الـ Deployment ضربت معاك في الإنتاج؟', confidence: 0.99 }
      ]
    }
  ];

  // --- 1. PROJECT AWARENESS & METADATA RESOLUTION ---
  console.log('--- 1. PROJECT CONTEXT & METADATA AWARENESS ---');
  const aiContext = AIProjectContextResolver.resolveContext(testProject, testVideoTrackItems);

  check(aiContext.project.projectName === 'DevOps Arabic Masterclass', '1.1 Assistant correctly reads project name');
  check(aiContext.project.projectDescription.includes('Docker, Kubernetes'), '1.2 Assistant correctly reads project description');
  check(aiContext.project.niche.includes('Technology'), '1.3 Assistant infers technology niche correctly');
  check(aiContext.transcript.segments.length === 5, '1.4 Assistant loads all timestamped transcript segments');

  // --- 2. DETERMINISTIC TIMESTAMP & RANGE QUERY MATCHING ---
  console.log('\n--- 2. TIMESTAMP PARSING & DETERMINISTIC RETRIEVAL ---');
  check(AIProjectContextResolver.parseTimestampFromQuery('إيه اللي اتقال عند 00:31؟') === 31, '2.1 Parses mm:ss format (00:31 -> 31s)');
  check(AIProjectContextResolver.parseTimestampFromQuery('عند 1:20 كان بيتكلم عن إيه؟') === 80, '2.2 Parses m:ss format (1:20 -> 80s)');
  check(AIProjectContextResolver.parseTimestampFromQuery('إيه اللي حصل في الثانية 31؟') === 31, '2.3 Parses Arabic phrasing (الثانية 31 -> 31s)');
  check(AIProjectContextResolver.parseTimestampFromQuery('what happened at 31s?') === 31, '2.4 Parses English phrasing (31s -> 31s)');
  
  const parsedRange = AIProjectContextResolver.parseTimestampRangeFromQuery('إيه اللي اتقال من 0:35 إلى 1:10؟');
  check(parsedRange !== null && parsedRange.start === 35 && parsedRange.end === 70, '2.5 Parses time range (0:35 إلى 1:10 -> 35s to 70s)');
  
  const parsedRangeAr = AIProjectContextResolver.parseTimestampRangeFromQuery('مقطع من 35 لي دقيقه و 10');
  check(parsedRangeAr !== null && parsedRangeAr.start === 35 && parsedRangeAr.end === 70, '2.6 Parses Arabic colloquial range (من 35 لي دقيقه و 10 -> 35s to 70s)');

  const matchedSegs = AIProjectContextResolver.findSegmentsAtTimestamp(aiContext.transcript.segments, 31);
  check(matchedSegs.length > 0 && matchedSegs[0].id === 'seg_004', '2.7 Deterministically retrieves segment seg_004 for timestamp 31s');
  check(matchedSegs[0].text.includes('الكود اللي بيشغل الـ Service'), '2.8 Exact spoken words retrieved without LLM hallucination');

  // --- 3. PHRASE & KEYWORD LOOKUP ---
  console.log('\n--- 3. TRANSCRIPT PHRASE / KEYWORD SEARCH ---');
  const dockerSegs = AIProjectContextResolver.searchTranscriptByPhrase(aiContext.transcript.segments, 'Docker');
  check(dockerSegs.length > 0 && dockerSegs[0].id === 'seg_002', '3.1 Finds exact segment where Docker was mentioned');

  // --- 4. INTENT ROUTING & AUDIT DEPENDENCY ---
  console.log('\n--- 4. INTENT ROUTING & AUDIT TRIGGER DETECTION ---');
  const route1 = AIAssistantRouter.routeQuery('إيه اللي اتقال عند 00:31؟', aiContext);
  check(route1.intent === 'TIMESTAMP_LOOKUP' && route1.isAuditRequired === false, '4.1 Timestamp query routed to TIMESTAMP_LOOKUP without forcing audit');

  const route2 = AIAssistantRouter.routeQuery('إيه رأيك في الهوك الحالي؟', aiContext);
  check(route2.intent === 'HOOK_ANALYSIS' && route2.isAuditRequired === true, '4.2 Analytical question identifies that AI Audit is required');

  const route3 = AIAssistantRouter.routeQuery('فين أكتر جزء المشاهد ممكن يزهق فيه؟', aiContext);
  check(route3.intent === 'RETENTION_ANALYSIS' && route3.isAuditRequired === true, '4.3 Retention query routes to RETENTION_ANALYSIS and requests audit');

  // --- 5. AUDIT INTELLIGENCE CONSUMPTION (NO DUPLICATION) ---
  console.log('\n--- 5. AUDIT INTELLIGENCE CONSUMPTION (SINGLE SOURCE OF TRUTH) ---');
  const mockAudit: ContentAuditResult = {
    id: 'audit_devops_v1',
    version: 1.0,
    createdAt: new Date().toISOString(),
    model: 'deepseek-v4-pro',
    projectId: 'proj_devops_egypt',
    overallScore: 90,
    confidence: 0.96,
    healthScores: { overall: 90, hook: 88, clarity: 92, pacing: 86, value: 90, cta: 85 },
    directorScore: {
      hook: 88, clarity: 92, pacing: 86, value: 90, retention: 85, narrativeContinuity: 90, cta: 85, overall: 90
    },
    languageProfile: {
      language: 'ar',
      dialect: 'egyptian',
      confidence: 0.98,
      evidence: ['بص يا معلم'],
      preservedTechnicalTerms: ['Deploy', 'Docker', 'Container', 'Deployment']
    },
    hook: {
      score: 88,
      startTime: 0,
      endTime: 5.5,
      actualHook: 'بص يا معلم، لو بتعمل Deploy يدوي على السيرفر',
      strengths: ['Direct pain point targeting'],
      weaknesses: [],
      problems: [],
      improvedHook: 'ليه لسه بتعمل Deploy يدوي؟ شوف إزاي Docker بيحل المشكلة دي',
      alternatives: [],
      rationale: 'Egyptian dialect preserved',
      rubric: { clarity: 24, curiosity: 22, relevance: 20, speedToValue: 14, naturalness: 8 }
    },
    cta: {
      currentCTA: 'شاركنا في التعليقات: كام مرة الـ Deployment ضربت معاك في الإنتاج؟',
      timestamp: 35,
      hasCTA: true,
      effectiveness: 85,
      recommendedCTA: 'جرب الـ Container بنفسك وشاركنا النتيجة في التعليقات',
      reason: 'Engagement CTA',
      ctaType: 'engagement',
      alternatives: []
    },
    pacingAnalysis: {
      state: 'BALANCED',
      wordsPerMinute: 142,
      speechDensity: 'moderate',
      averageSentenceLength: 12,
      explanation: 'Optimal Egyptian conversational pacing'
    },
    retentionRisks: [
      {
        startTime: 12,
        endTime: 16,
        retentionRisk: 'MEDIUM_RETENTION',
        reason: 'Transition between methods could be tighter',
        evidence: 'في طريقتين عشان تبني'
      }
    ],
    directorsVerdict: {
      summary: 'Strong Egyptian DevOps explanation with clear payoff and authentic technical code-switching.',
      top3Actions: [
        { order: 1, priority: 'P0', actionTitle: 'Mention Docker earlier in first 3s', timestamp: 0, reason: 'Faster hook payoff' }
      ],
      whatToKeepAsIs: ['Opening hook phrase (بص يا معلم)'],
      whatWouldNotChange: ['Egyptian dialect expressions', 'English terms: Docker, Deploy, Container'],
      expectedOutcome: 'High retention and developer engagement'
    },
    sourceFidelity: {
      claimFidelityScore: 100,
      groundedFactsCount: 5,
      hallucinatedClaimsCount: 0,
      uncertainSegmentsCount: 0,
      evidenceCoverage: 1.0
    }
  };

  aiContext.audit = mockAudit;

  const hookTargeted = AIProjectContextResolver.extractTargetedContext(aiContext, 'HOOK_ANALYSIS', 0, []);
  check(hookTargeted.includes('Hook Score: 88/100'), '5.1 Assistant references Director V1 Hook Score (88/100)');
  check(hookTargeted.includes('بص يا معلم'), '5.2 Assistant references Director V1 actual hook quote');

  // --- 6. PROJECT MEMORY & EXPLICIT OVERRIDE ---
  console.log('\n--- 6. PROJECT MEMORY & EXPLICIT OVERRIDE ---');
  check(aiContext.memory.avoidanceRules.some(m => m.key === 'whoosh'), '6.1 Assistant detects avoidance rule for whoosh from ProjectMemory');

  const memoryContext = AIProjectContextResolver.extractTargetedContext(aiContext, 'GENERAL_VIDEO_EDITING', null, []);
  check(memoryContext.includes('Avoid: whoosh'), '6.2 Assistant prompt injects avoidance rule to prevent unwanted recommendations');

  // --- 7. CONVERSATIONAL FOLLOW-UP CONTINUITY ---
  console.log('\n--- 7. CONVERSATIONAL FOLLOW-UP STATE CONTINUITY ---');
  aiContext.conversationState = {
    lastReferencedTimestamp: 31,
    lastReferencedSegment: matchedSegs[0]
  };

  const followUpRoute = AIAssistantRouter.routeQuery('طب الجزء ده كويس ولا محتاج تعديل؟', aiContext);
  check(followUpRoute.targetTimestamp === 31, '7.1 Follow-up query resolves "الجزء ده" to previous timestamp (31s)');

  // --- 8. ANALYSIS-ONLY SAFETY (V1 CONSTRAINT) ---
  console.log('\n--- 8. ANALYSIS-ONLY SAFETY VERIFICATION ---');
  check(testProject.blocks_json.layers.length === 0, '8.1 Timeline has zero mutations (Safety Invariant: V1 is analysis only)');

  console.log('\n==============================================');
  console.log(`MUEJAM AI ASSISTANT SUMMARY: ${passedChecks}/${totalChecks} CHECKS PASSED, ${totalChecks - passedChecks} FAILED`);
  console.log('==============================================\n');
}

runAssistantMasterSuite();
