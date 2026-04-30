import { NextRequest, NextResponse } from "next/server";
import { OpenAI } from "openai";

// Initialize OpenAI client pointing to Ghaymah GenAI
const openai = new OpenAI({
    apiKey: process.env.GHAYMAH_GENAI_API_KEY || "sk-f7mc51j2k0Gkbu-r_iwHTQ",
    baseURL: "https://genai.ghaymah.systems",
});

export async function POST(req: NextRequest) {
    try {
        const body = await req.json();
        const { surveyDescription, transcriptSegments } = body;

        if (!transcriptSegments || !Array.isArray(transcriptSegments)) {
            return NextResponse.json({ error: "Missing or invalid transcriptSegments" }, { status: 400 });
        }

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

        const response = await openai.chat.completions.create({
            model: "DeepSeek-V3-0324",
            messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: userPrompt }
            ],
            response_format: { type: "json_object" },
            // DeepSeek configuration
            max_tokens: 1500,
            temperature: 0.1, // Keep it deterministic for JSON structure
        });

        const content = response.choices[0].message.content;
        
        if (!content) {
            throw new Error("AI returned no content.");
        }

        const parsedContent = JSON.parse(content);
        return NextResponse.json(parsedContent);
    } catch (error: any) {
        console.error("[AI Analyze Error]:", error);
        return NextResponse.json({ error: error.message || "Failed to analyze transcript" }, { status: 500 });
    }
}
