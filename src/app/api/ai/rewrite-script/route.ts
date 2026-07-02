import { NextRequest, NextResponse } from 'next/server';
import { LLMProviderFactory } from '@/server/providers/llm/LLMProviderFactory';
import crypto from 'crypto';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { rewriteContext, mode } = body;

    if (!rewriteContext || !rewriteContext.transcriptText) {
      return NextResponse.json({ error: 'Missing rewriteContext or transcriptText' }, { status: 400 });
    }

    if (!['improve', 'aggressive', 'hook_only', 'cta_only'].includes(mode)) {
      return NextResponse.json({ error: 'Invalid mode' }, { status: 400 });
    }

    const provider = LLMProviderFactory.getProvider();

    let modeInstructions = '';
    switch (mode) {
      case 'improve':
        modeInstructions = `MODE: IMPROVE
Your goal is to gently fix the script's weaknesses (identified in the context) while preserving the original meaning, tone, and approximate length. Do not rewrite everything; only fix what is broken.`;
        break;
      case 'aggressive':
        modeInstructions = `MODE: AGGRESSIVE REWRITE
Your goal is to completely rewrite the script for maximum viewer retention and virality.
CRITICAL GUARDRAILS (DO NOT VIOLATE):
- DO NOT change the core offer or the product name.
- DO NOT change the brand identity.
- DO NOT invent factual claims or promises that are not present in the original script.
You MUST change the hook, the structure, the phrasing, and the CTA to make it as engaging and high-performing as possible.`;
        break;
      case 'hook_only':
        modeInstructions = `MODE: HOOK ONLY
Your goal is to replace ONLY the first 3-10 seconds of the script (the hook) with a highly engaging new hook (use the 'improvedHook' from the context as inspiration or directly). Keep the rest of the script exactly the same as the original.`;
        break;
      case 'cta_only':
        modeInstructions = `MODE: CTA ONLY
Your goal is to replace ONLY the ending (the Call to Action) with a much stronger CTA (use the 'improvedCTA' from the context). Keep the rest of the script exactly the same as the original.`;
        break;
    }

    const systemPrompt = `
You are a Staff-Level AI Content Writer.
You will be provided with a Rewrite Context containing the original script, weaknesses, and recommendations from an AI Audit.

${modeInstructions}

Generate the rewritten script in STRICT JSON FORMAT matching the exact schema below. Do not include markdown code blocks, do not explain your response. Only return a raw JSON object.

REQUIRED SCHEMA:
{
  "rewrittenScript": "<The final script text. No stage directions, just spoken text>",
  "changesSummary": ["Summarize change 1", "Summarize change 2"],
  "estimatedBeforeScore": <number 0-100, the estimated score of the original script>,
  "estimatedAfterScore": <number 0-100, the estimated score of the new script>,
  "estimatedDuration": <number, the estimated duration in seconds of the spoken text at normal reading speed (e.g. 150 words per minute)>
}
`;

    const userPrompt = `
REWRITE CONTEXT:
${JSON.stringify(rewriteContext, null, 2)}
    `;

    const resultString = await provider.generateCompletion([
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ], true);

    try {
      const parsedJSON = JSON.parse(resultString);
      return NextResponse.json(parsedJSON);
    } catch (parseError) {
      console.error("Failed to parse LLM response as JSON:", resultString);
      return NextResponse.json({ error: 'LLM returned invalid JSON' }, { status: 500 });
    }

  } catch (error: any) {
    console.error("Rewrite Script Error:", error);
    return NextResponse.json(
      { error: error.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
