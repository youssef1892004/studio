import { NextRequest, NextResponse } from 'next/server';
import { LLMProviderFactory } from '@/server/providers/llm/LLMProviderFactory';
import { getUserId } from '@/lib/server-auth';
import { recordAIUsage } from '@/server/ai/usage';
import { reserveCredits, settleCredits, releaseCredits } from '@/server/credits/credits.service';

export async function POST(req: NextRequest) {
  const userId = getUserId(req);

  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const requiredCredits = 10;
  let reservationId: string | undefined = undefined;

  try {
    const body = await req.json();
    const { rewriteContext, mode, languageProfile, projectId } = body;

    if (!rewriteContext || !rewriteContext.transcriptText) {
      return NextResponse.json({ error: 'Missing rewriteContext or transcriptText' }, { status: 400 });
    }

    if (!['improve', 'aggressive', 'hook_only', 'cta_only'].includes(mode)) {
      return NextResponse.json({ error: 'Invalid mode' }, { status: 400 });
    }

    const resolvedProjectId = projectId || rewriteContext?.projectId || null;
    const speakerDialect = languageProfile?.dialect || rewriteContext?.languageProfile?.dialect || 'egyptian';
    const speakerLanguage = languageProfile?.language || rewriteContext?.languageProfile?.language || 'ar';

    // Pre-flight Atomic Credit Reservation Guard
    const reservation = await reserveCredits(userId, 'rewrite_script', requiredCredits);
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

    let modeInstructions = '';
    switch (mode) {
      case 'improve':
        modeInstructions = `MODE: IMPROVE
Your goal is to surgically fix script weaknesses (identified in the context) while strictly preserving the original dialect, natural rhythm, and approximate length. Do not rewrite unaffected sentences.`;
        break;
      case 'aggressive':
        modeInstructions = `MODE: AGGRESSIVE REWRITE
Your goal is to dynamically rewrite the script for viral retention and crisp pacing while STRICTLY preserving the speaker's original dialect and identity.`;
        break;
      case 'hook_only':
        modeInstructions = `MODE: HOOK ONLY
Replace ONLY the opening 3-8 seconds (the hook). Generate a powerful hook that fits the detected dialect. Keep all subsequent lines unchanged.`;
        break;
      case 'cta_only':
        modeInstructions = `MODE: CTA ONLY
Replace ONLY the ending Call to Action with a compelling, contextual CTA tailored in the speaker's dialect. Keep preceding lines unchanged.`;
        break;
    }

    const systemPrompt = `
You are a Staff-Level AI Content Editor and Director.
You will rewrite the provided script based on the weaknesses and recommendations from an AI Content Audit.

==================================================
HARD INVARIANTS & DIALECT PRESERVATION (NON-NEGOTIABLE)
==================================================
1. DETECTED SPEAKER DIALECT: "${speakerDialect}" (Language: "${speakerLanguage}").
2. STRICT DIALECT PRESERVATION:
   - If Egyptian Arabic -> The rewrite MUST remain natural Egyptian Arabic ("بص يا معلم", "هقولك", "علشان"). NEVER convert to formal MSA!
   - If Saudi / Gulf -> The rewrite MUST remain Saudi / Gulf ("شوف يا طويل العمر", "إذا ودك"). NEVER convert to formal MSA!
   - If English -> Keep natural English.
   - If Mixed Arabic/English -> Preserve natural code-switching (keep technical terms like "Docker", "DevOps", "CI/CD", "Backend" in English).
3. TRUTHFULNESS & ACCURACY:
   - Never invent statistics, fake numbers, or unsupported claims.
   - Never alter product names or brand promises.

${modeInstructions}

==================================================
OUTPUT SCHEMA
==================================================
Return a STRICT, RAW JSON object matching this exact schema without markdown codeblocks:

{
  "rewrittenScript": "<The final script text. Natural spoken audio only, no stage directions>",
  "changesSummary": ["Specific change 1", "Specific change 2"],
  "estimatedBeforeScore": <number 0-100>,
  "estimatedAfterScore": <number 0-100>,
  "estimatedDuration": <number in seconds>,
  "dialectPreserved": "${speakerDialect}"
}
`;

    const userPrompt = `
REWRITE CONTEXT & ORIGINAL TRANSCRIPT:
${JSON.stringify(rewriteContext, null, 2)}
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
      await settleCredits(reservationId, requiredCredits, { operation: 'rewrite_script' });
      reservationId = undefined;
    }

    // Record usage telemetry asynchronously
    recordAIUsage({
      userId,
      projectId: resolvedProjectId,
      operation: 'rewrite_script',
      model: process.env.DEEPSEEK_MODEL || 'deepseek-flash',
      usage: completionResult.usage,
    });

    try {
      const parsedJSON = JSON.parse(completionResult.content);
      return NextResponse.json(parsedJSON);
    } catch (parseError) {
      console.error('Failed to parse LLM response as JSON:', completionResult.content);
      return NextResponse.json({ error: 'LLM returned invalid JSON' }, { status: 500 });
    }

  } catch (error: any) {
    if (reservationId) {
      await releaseCredits(reservationId, 'rewrite_script_failed');
    }
    console.error('Rewrite Script Error:', error);
    return NextResponse.json(
      { error: error.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
