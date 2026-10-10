import { NextRequest, NextResponse } from "next/server";
import { OpenAI } from "openai";
import { getUserId } from "@/lib/server-auth";
import { recordAIUsage } from "@/server/ai/usage";
import { reserveCredits, settleCredits, releaseCredits } from "@/server/credits/credits.service";

// Initialize OpenAI client pointing to DeepSeek API
const openai = new OpenAI({
    apiKey: process.env.DEEPSEEK_API_KEY || "",
    baseURL: "https://api.deepseek.com/v1",
});

export async function POST(req: NextRequest) {
    const userId = getUserId(req);

    if (!userId) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const requiredCredits = 10;
    let reservationId: string | undefined = undefined;

    try {
        const body = await req.json();
        const { surveyDescription, transcriptSegments, projectId } = body;

        if (!transcriptSegments || !Array.isArray(transcriptSegments)) {
            return NextResponse.json({ error: "Missing or invalid transcriptSegments" }, { status: 400 });
        }

        // Pre-flight Atomic Credit Reservation Guard
        const reservation = await reserveCredits(userId, 'analyze_transcript', requiredCredits);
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

        // Format segments cleanly for the AI to read with timestamps
        const textToAnalyze = transcriptSegments
            .map((seg: any) => `[${seg.start.toFixed(2)}s - ${seg.end.toFixed(2)}s] ${seg.text}`)
            .join("\n");

        const systemPrompt = `You are an expert Video Editor and Content Strategist AI.
Your goal is to analyze a video transcript using its exact timestamped segments.
The user's original objective/survey details for this video are: "${surveyDescription || 'No specific description provided.'}"

Task:
1. Identify any "stumbles", "filler words" (urn, uh, ah), "repeated phrases", or "long silences" that break the flow.
2. Provide constructive feedback on how well the video script matches the original survey description.
3. You must ONLY reply in valid JSON format. Do not use markdown blocks like \`\`\`json. Return a raw JSON object with the exact structure below.

Expected JSON Structure:
{
  "feedback": "string (your overall review and suggestions)",
  "stumblesToCut": [
    {
      "start": number (start time of the stumble),
      "end": number (end time of the stumble),
      "reason": "string (why this should be cut, e.g. 'Filler word (uh)')",
      "text": "string (the text of the stumble)"
    }
  ]
}`;

        const userPrompt = `Here is the transcript with timestamps:\n\n${textToAnalyze}`;

        let response;
        try {
            response = await openai.chat.completions.create({
                model: process.env.DEEPSEEK_MODEL || "deepseek-v4-pro",
                messages: [
                    { role: "system", content: systemPrompt },
                    { role: "user", content: userPrompt }
                ],
                response_format: { type: "json_object" },
                max_tokens: 1500,
                temperature: 0.1,
            });
        } catch (llmError) {
            if (reservationId) {
                await releaseCredits(reservationId, "llm_generation_failed");
                reservationId = undefined;
            }
            throw llmError;
        }

        // Settle credits in Hasura
        if (reservationId) {
            await settleCredits(reservationId, requiredCredits, { operation: 'analyze_transcript' });
            reservationId = undefined;
        }

        // Record usage metadata asynchronously (non-blocking)
        recordAIUsage({
            userId,
            projectId: projectId || null,
            operation: 'analyze_transcript',
            model: process.env.DEEPSEEK_MODEL || "deepseek-v4-pro",
            usage: response.usage,
        });

        const content = response.choices[0].message.content;
        
        if (!content) {
            throw new Error("AI returned no content.");
        }

        const parsedContent = JSON.parse(content);
        return NextResponse.json(parsedContent);
    } catch (error: any) {
        if (reservationId) {
            await releaseCredits(reservationId, "analyze_transcript_failed");
        }
        console.error("[AI Analyze Error]:", error);
        return NextResponse.json({ error: error.message || "Failed to analyze transcript" }, { status: 500 });
    }
}
