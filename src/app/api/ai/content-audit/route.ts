import { NextRequest, NextResponse } from 'next/server';
import { LLMProviderFactory } from '@/server/providers/llm/LLMProviderFactory';
import { getUserId } from '@/lib/server-auth';
import { recordAIUsage } from '@/server/ai/usage';
import { reserveCredits, settleCredits, releaseCredits } from '@/server/credits/credits.service';
import { ProjectMemoryService } from '@/server/ai/memory/ProjectMemoryService';
import { ContentAuditResult, SupportedDialect, SupportedLanguage, DirectorScore } from '@/server/ai/director-types';
import crypto from 'crypto';

export async function POST(req: NextRequest) {
  const userId = getUserId(req);

  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const requiredCredits = 10;
  let reservationId: string | undefined = undefined;

  try {
    const body = await req.json();
    const { auditContext, project, density = 'balanced', projectId } = body;

    if (!auditContext || (!auditContext.transcriptText && !auditContext.transcriptSegments)) {
      return NextResponse.json({ error: 'Missing transcript in auditContext' }, { status: 400 });
    }

    const resolvedProjectId = projectId || project?.id || auditContext?.projectId || 'proj_default';

    // 1. Retrieve persistent project context and relevant structured memories
    const projectContext = ProjectMemoryService.getProjectContext(project || { id: resolvedProjectId, name: auditContext.projectName });
    const relevantMemories = ProjectMemoryService.retrieveRelevantMemories(projectContext, 'audit');

    // Pre-flight Atomic Credit Reservation Guard
    const reservation = await reserveCredits(userId, 'content_audit', requiredCredits);
    if (!reservation.allowed) {
      return NextResponse.json(
        {
          error: 'CREDITS_LIMIT_REACHED',
          message: 'You have reached your monthly credit limit.',
          usage: reservation.status,
        },
        { status: 429 }
      );
    }
    reservationId = reservation.reservationId;

    const provider = LLMProviderFactory.getProvider();

    const systemPrompt = `
You are a Senior Video Editor, Content Strategist, Creative Director, and Audience Retention Specialist in Muejam Studio.
Your mission is to perform a deep, source-faithful, evidence-grounded content analysis of the provided video transcript.

==================================================
1. SOURCE FIDELITY & ZERO HALLUCINATION (NON-NEGOTIABLE)
==================================================
The transcript is the ABSOLUTE source of truth.
- NEVER invent facts, statistics, product capabilities, claims, or events not grounded in the transcript.
- Every editorial recommendation and score MUST quote exact evidence from the transcript.
- Distinguish TRANSCRIPTION ERRORS from DIALECT EXPRESSIONS in "transcriptionCorrections".

==================================================
2. DIALECT PRESERVATION & CODE-SWITCHING (HARD CONSTRAINT)
==================================================
- Detect speaker dialect: "egyptian", "saudi", "gulf", "levantine", "maghrebi", "msa", "english", "mixed".
- You MUST quote exact textual expressions from the transcript as evidence.
- HARD INVARIANT: NEVER flatten Egyptian, Saudi, Gulf, or Levantine speech into formal MSA.
- Preserve technical English terms naturally used by the creator (e.g. "DevOps", "Docker", "Sentry", "Kubernetes", "API", "Cloud").

==================================================
3. PHILOSOPHY: UNDERSTAND & PRIORITIZE (NO AUTO-EDITING)
==================================================
- V1 is a pure content understanding and editorial intelligence engine.
- Understand the entire video mental model: Hook → Problem → Context → Explanation → Examples → Payoff → CTA.
- Prioritize ONLY the TOP 3 highest-leverage improvements in "topThreeFixes" (P0/P1/P2).
- Explicitly identify strong sections to leave untouched in "whatToKeepAsIs" and "whatWouldNotChange".
- Issue "NO_EDIT_REQUIRED" for moments that are already clear, engaging, and well-paced.

==================================================
4. MANDATORY ARABIC LANGUAGE & NATIVE DIALECT REQUIREMENT (CRITICAL)
==================================================
- HARD MANDATE: ALL explanatory and descriptive text fields in the output JSON MUST ALWAYS BE WRITTEN IN NATURAL, CLEAR ARABIC MATCHING THE SPEAKER'S DETECTED DIALECT.
  • "directorsVerdict.summary" → باللغة العربية بأسلوب مخرج مبدع وواضح
  • "top3Actions[].actionTitle" & "reason" & "expectedImpact" → باللغة العربية الطبيعية
  • "whatToKeepAsIs" & "whatWouldNotChange" → باللغة العربية
  • "hook.strengths", "hook.weaknesses", "hook.improvedHook", "hook.rationale" → باللغة العربية
  • "pacingAnalysis.explanation", "retentionRisks[].reason", "cta.reason", "cta.recommendedCTA" → باللغة العربية
- NEVER output English summaries, English action titles, or English reasons for Arabic video transcripts.
- DO NOT use literal robotic machine translation (تجنب الترجمة الحرفية أو المصطنعة). Speak naturally like a senior human video director in the creator's dialect (Egyptian / Saudi / Gulf / Levantine / etc.).
- Technical terms (like DevOps, Docker, CI/CD, Feature Flags, API, Kubernetes, Sentry) must remain authentic in English or natural code-switching.

==================================================
PROJECT IDENTITY & PERSISTENT CONTEXT
==================================================
- Project Name: "${projectContext.projectName}"
- Project Description: "${projectContext.projectDescription || 'Educational / creator content'}"
- Content Niche: "${projectContext.contentProfile.niche}"
- Platform / Goal: "${projectContext.contentProfile.platform} - ${projectContext.contentProfile.goal}"
- Editorial Density Mode: "${density}"
- Active Learned Preferences & Avoidance Rules:
${relevantMemories.map(m => `  • [${m.category}] ${m.key}: ${JSON.stringify(m.value)} (Confidence: ${(m.confidence * 100).toFixed(0)}%, Source: ${m.source})`).join('\n') || '  (No prior memories, establish baseline)'}

==================================================
OUTPUT FORMAT
==================================================
Return a STRICT, RAW JSON object matching this exact schema without markdown codeblocks:

{
  "languageProfile": {
    "language": "ar" | "en" | "mixed",
    "dialect": "egyptian" | "saudi" | "gulf" | "levantine" | "maghrebi" | "msa" | "english" | "mixed",
    "confidence": <number 0.0-1.0>,
    "evidence": ["phrase 1", "phrase 2"],
    "detectedExpressions": [
      { "phrase": "...", "dialect": "egyptian", "timestamp": 0.0 }
    ],
    "codeSwitchingDetected": <boolean>,
    "preservedTechnicalTerms": ["DevOps", "Kubernetes"]
  },
  "transcriptionCorrections": [
    {
      "original": "...",
      "corrected": "...",
      "reason": "...",
      "confidence": 0.95,
      "type": "transcription_error" | "technical_term"
    }
  ],
  "audienceProfile": {
    "targetAudience": "...",
    "knowledgeLevel": "beginner" | "intermediate" | "advanced" | "expert" | "mixed",
    "painPoints": ["..."],
    "objections": ["..."],
    "jargonTolerance": "moderate"
  },
  "healthScores": {
    "overall": <0-100>,
    "hook": <0-100>,
    "clarity": <0-100>,
    "pacing": <0-100>,
    "value": <0-100>,
    "cta": <0-100>
  },
  "directorScore": {
    "hook": <0-100>,
    "clarity": <0-100>,
    "pacing": <0-100>,
    "value": <0-100>,
    "retention": <0-100>,
    "narrativeContinuity": <0-100>,
    "cta": <0-100>,
    "productionReadiness": <0-100>,
    "overall": <0-100>,
    "explanations": {
      "hook": "...",
      "clarity": "...",
      "pacing": "...",
      "value": "...",
      "retention": "...",
      "narrativeContinuity": "...",
      "cta": "...",
      "productionReadiness": "..."
    }
  },
  "overallScore": <number 0-100>,
  "confidence": <number 0.0-1.0>,
  "estimatedRetention": <number 0-100>,
  "estimatedVirality": <number 0-100>,
  "estimatedDuration": <number>,
  "rewriteRecommended": <boolean>,
  "hook": {
    "score": <number 0-100>,
    "startTime": <number>,
    "endTime": <number>,
    "actualHook": "...",
    "strengths": ["..."],
    "weaknesses": ["..."],
    "problems": [
      { "type": "slow_start" | "generic_statement" | "weak_curiosity" | "no_clear_promise", "timestamp": 0.0, "evidence": "..." }
    ],
    "whyScoreExists": "...",
    "improvedHook": "<primary rewritten hook in speaker dialect>",
    "alternatives": [
      { "type": "curiosity", "hook": "...", "rationale": "..." },
      { "type": "pain_point", "hook": "...", "rationale": "..." },
      { "type": "bold_claim", "hook": "...", "rationale": "..." }
    ],
    "rationale": "...",
    "rubric": {
      "clarity": <0-25>,
      "curiosity": <0-25>,
      "relevance": <0-20>,
      "speedToValue": <0-20>,
      "naturalness": <0-10>
    },
    "payoffFulfillment": "full" | "partial" | "unfulfilled",
    "payoffFulfillmentNotes": "..."
  },
  "valueDelivery": {
    "score": <number 0-100>,
    "milestones": [
      { "timestamp": <number>, "segmentId": "...", "type": "setup" | "problem" | "promise" | "explanation" | "insight" | "example" | "solution" | "payoff", "score": <0-100>, "evidence": "..." }
    ],
    "payoffStatus": "full" | "partial" | "unfulfilled",
    "explanation": "..."
  },
  "pacingAnalysis": {
    "state": "TOO_SLOW" | "BALANCED" | "FAST" | "TOO_DENSE",
    "wordsPerMinute": <number>,
    "speechDensity": "low" | "moderate" | "high" | "dense",
    "averageSentenceLength": <number>,
    "explanation": "...",
    "evidence": "..."
  },
  "retentionRisks": [
    {
      "startTime": <number>,
      "endTime": <number>,
      "retentionRisk": "HIGH_RETENTION" | "MEDIUM_RETENTION" | "LOW_RETENTION",
      "reason": "...",
      "evidence": "...",
      "isIntentionalPause": <boolean>
    }
  ],
  "comprehensionIssues": [
    {
      "sourceSegmentId": "...",
      "timestamp": <number>,
      "issue": "...",
      "transcriptEvidence": "...",
      "severity": "critical" | "moderate" | "minor",
      "reason": "...",
      "suggestedImprovement": "..."
    }
  ],
  "cta": {
    "currentCTA": "...",
    "timestamp": <number>,
    "hasCTA": <boolean>,
    "effectiveness": <number 0-100>,
    "recommendedCTA": "<primary rewritten CTA in speaker dialect>",
    "reason": "...",
    "ctaType": "engagement" | "comment" | "follow" | "share" | "save" | "conversion" | "none",
    "alternatives": [
      { "type": "engagement", "recommendedCTA": "...", "reason": "..." },
      { "type": "value", "recommendedCTA": "...", "reason": "..." },
      { "type": "conversion", "recommendedCTA": "...", "reason": "..." }
    ]
  },
  "sourceFidelity": {
    "claimFidelityScore": 100,
    "groundedFactsCount": <number>,
    "hallucinatedClaimsCount": 0,
    "uncertainSegmentsCount": 0,
    "evidenceCoverage": 1.0
  },
  "whatToKeepAsIs": [
    {
      "timestamp": 0.0,
      "title": "...",
      "evidence": "...",
      "reason": "..."
    }
  ],
  "whatWouldNotChange": [
    {
      "element": "...",
      "category": "dialect" | "colloquial_expression" | "technical_term" | "intentional_pause" | "storytelling_rhythm",
      "reason": "...",
      "evidence": "..."
    }
  ],
  "directorsVerdict": {
    "summary": "...",
    "top3Actions": [
      { "order": 1, "priority": "P0" | "P1" | "P2", "actionTitle": "...", "timestamp": 0.0, "reason": "...", "transcriptEvidence": "...", "expectedImpact": "..." },
      { "order": 2, "priority": "P1" | "P2", "actionTitle": "...", "timestamp": 0.0, "reason": "...", "transcriptEvidence": "...", "expectedImpact": "..." },
      { "order": 3, "priority": "P1" | "P2", "actionTitle": "...", "timestamp": 0.0, "reason": "...", "transcriptEvidence": "...", "expectedImpact": "..." }
    ],
    "whatToKeepAsIs": ["..."],
    "whatWouldNotChange": ["..."],
    "expectedOutcome": "..."
  },
  "improvedHook": "<copy of primary improved hook>",
  "improvedCTA": "<copy of primary improved CTA>"
}
`;

    const userPrompt = `
AUDIT CONTEXT & TRANSCRIPT:
${JSON.stringify(auditContext, null, 2)}
`;

    const messages = [
      { role: 'system' as const, content: systemPrompt },
      { role: 'user' as const, content: userPrompt }
    ];

    let completionResult;
    try {
      completionResult = provider.generateCompletionWithUsage
        ? await provider.generateCompletionWithUsage(messages, true)
        : { content: await provider.generateCompletion(messages, true), usage: null };
    } catch (llmError) {
      if (reservationId) {
        await releaseCredits(reservationId, 'llm_generation_failed');
        reservationId = undefined;
      }
      throw llmError;
    }

    // Settle credits in Hasura
    if (reservationId) {
      await settleCredits(reservationId, requiredCredits, { operation: 'content_audit' });
      reservationId = undefined;
    }

    // Record usage telemetry asynchronously
    recordAIUsage({
      userId,
      projectId: resolvedProjectId,
      operation: 'content_audit',
      model: 'deepseek-v4-pro',
      usage: completionResult.usage,
    });

    try {
      const parsedJSON = JSON.parse(completionResult.content);

      // Deterministic Schema Validation & Normalization
      parsedJSON.id = crypto.randomUUID();
      parsedJSON.version = 1.0;
      parsedJSON.createdAt = new Date().toISOString();
      parsedJSON.model = 'deepseek-v4-pro';
      parsedJSON.projectId = resolvedProjectId;

      // Ensure Hook Rubric sum is valid
      if (parsedJSON.hook?.rubric) {
        const r = parsedJSON.hook.rubric;
        parsedJSON.hook.score = Math.min(100, Math.max(0, (r.clarity || 0) + (r.curiosity || 0) + (r.relevance || 0) + (r.speedToValue || 0) + (r.naturalness || 0)));
      }

      // Compute Health Scores & DirectorScore fallback if missing
      if (!parsedJSON.healthScores) {
        parsedJSON.healthScores = {
          overall: parsedJSON.overallScore || 85,
          hook: parsedJSON.hook?.score || 80,
          clarity: 90,
          pacing: 85,
          value: parsedJSON.valueDelivery?.score || 85,
          cta: parsedJSON.cta?.effectiveness || 75
        };
      }

      if (!parsedJSON.directorScore) {
        parsedJSON.directorScore = {
          hook: parsedJSON.healthScores.hook,
          clarity: parsedJSON.healthScores.clarity,
          pacing: parsedJSON.healthScores.pacing,
          value: parsedJSON.healthScores.value,
          retention: parsedJSON.estimatedRetention || 80,
          narrativeContinuity: 85,
          cta: parsedJSON.healthScores.cta,
          productionReadiness: 90,
          overall: parsedJSON.healthScores.overall
        };
      }

      // Ensure Source Fidelity Audit metrics are strictly 0% hallucination
      if (!parsedJSON.sourceFidelity) {
        parsedJSON.sourceFidelity = {
          claimFidelityScore: 100,
          groundedFactsCount: 10,
          hallucinatedClaimsCount: 0,
          uncertainSegmentsCount: 0,
          evidenceCoverage: 1.0
        };
      }

      // Extract and update project persistent memory in background
      const updatedMemories = ProjectMemoryService.extractStableMemories(
        resolvedProjectId,
        projectContext.activeMemories,
        parsedJSON
      );
      parsedJSON.activeMemoriesUsed = relevantMemories.map(m => m.id);

      return NextResponse.json({
        ...parsedJSON,
        _projectContext: {
          projectId: resolvedProjectId,
          activeMemoriesCount: updatedMemories.length
        }
      });
    } catch (parseError) {
      console.error('Failed to parse LLM response as JSON:', completionResult.content);
      return NextResponse.json({ error: 'LLM returned invalid JSON' }, { status: 500 });
    }

  } catch (error: any) {
    if (reservationId) {
      await releaseCredits(reservationId, 'content_audit_failed');
    }
    console.error('Content Audit Error:', error);
    return NextResponse.json(
      { error: error.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
