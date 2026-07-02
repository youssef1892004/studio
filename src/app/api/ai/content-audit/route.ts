import { NextRequest, NextResponse } from 'next/server';
import { LLMProviderFactory } from '@/server/providers/llm/LLMProviderFactory';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { auditContext } = body;

    if (!auditContext) {
      return NextResponse.json({ error: 'Missing auditContext' }, { status: 400 });
    }

    const provider = LLMProviderFactory.getProvider();

    const systemPrompt = `
You are a Staff-Level Content Strategy Auditor.
Your job is to analyze the provided Audit Context, which includes a video script/transcript, target audience, duration, platform, and project goals.

Generate a comprehensive audit report in STRICT JSON FORMAT matching the exact schema below. Do not include markdown code blocks, do not explain your response. Only return a raw JSON object.

REQUIRED SCHEMA:
{
  "version": 1,
  "createdAt": "CURRENT_ISO_TIMESTAMP",
  "model": "DeepSeek-V3-0324",
  "overallScore": <number 0-100>,
  "confidence": <number 0.0-1.0>,
  "rewriteRecommended": <boolean>,
  "estimatedRetention": <number 0-100>,
  "estimatedVirality": <number 0-100>,
  "hook": {
    "score": <number 0-100>,
    "strengths": ["...", "..."],
    "weaknesses": ["...", "..."],
    "suggestions": ["...", "..."]
  },
  "value": {
    "score": <number 0-100>,
    "strengths": ["..."],
    "weaknesses": ["..."],
    "suggestions": ["..."]
  },
  "cta": {
    "score": <number 0-100>,
    "strengths": ["..."],
    "weaknesses": ["..."],
    "suggestions": ["..."]
  },
  "offTopicSegments": [
    {
      "start": "<timestamp or description>",
      "end": "<timestamp or description>",
      "reason": "..."
    }
  ],
  "improvedHook": "<a completely rewritten hook based on the script and goal>",
  "improvedCTA": "<a completely rewritten Call To Action>"
}

EVALUATION GUIDELINES:
1. Hook: Evaluate the first 3-10 seconds. Is it catchy? Does it address the target audience?
2. Value: Does the content deliver on its promise? Is it aligned with the project goal?
3. CTA: Is there a clear, strong call to action at the end?
4. Off-Topic: Note any segments where the content significantly diverges from the goal.
5. Provide actionable 'improvedHook' and 'improvedCTA' based on the analysis.
`;

    const userPrompt = `
AUDIT CONTEXT:
${JSON.stringify(auditContext, null, 2)}
    `;

    const resultString = await provider.generateCompletion([
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ], true);

    try {
      const parsedJSON = JSON.parse(resultString);
      // Ensure the createdAt is properly set if the LLM hallucinated it
      parsedJSON.createdAt = new Date().toISOString();
      parsedJSON.id = crypto.randomUUID();
      return NextResponse.json(parsedJSON);
    } catch (parseError) {
      console.error("Failed to parse LLM response as JSON:", resultString);
      return NextResponse.json({ error: 'LLM returned invalid JSON' }, { status: 500 });
    }

  } catch (error: any) {
    console.error("Content Audit Error:", error);
    return NextResponse.json(
      { error: error.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
