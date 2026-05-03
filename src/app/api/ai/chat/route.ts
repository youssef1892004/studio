import { NextRequest, NextResponse } from "next/server";
import { OpenAI } from "openai";

const openai = new OpenAI({
    apiKey: process.env.GHAYMAH_GENAI_API_KEY || "sk-f7mc51j2k0Gkbu-r_iwHTQ",
    baseURL: "https://genai.ghaymah.systems",
});

export async function POST(req: NextRequest) {
    try {
        const body = await req.json();
        const { messages, context, stream } = body;

        if (!messages || !Array.isArray(messages)) {
            return NextResponse.json({ error: "Missing messages array" }, { status: 400 });
        }

        // Build system prompt based on available context
        let systemPrompt = `أنت مساعد ذكي ومتخصص في كتابة وتعديل وتحسين نصوص الفيديوهات (السكربت).
رد دائماً باللغة العربية بأسلوب احترافي وداعم.`;

        if (context) {
            systemPrompt += `\n\nالسياق الحالي لمشروع المستخدم:`;
            if (context.projectDescription) {
                systemPrompt += `\n- وصف المشروع ورؤيته: "${context.projectDescription}"`;
            }
            if (context.transcripts && context.transcripts.length > 0) {
                systemPrompt += `\n- تفريغ الفيديوهات المرفوعة حالياً (السكربت الحالي):\n`;
                // Append up to 3 transcripts
                context.transcripts.slice(0, 3).forEach((tr: string, i: number) => {
                    systemPrompt += `\nفيديو ${i + 1}:\n${tr}\n`;
                });
            }
        }

        const apiMessages = [
            { role: "system", content: systemPrompt },
            ...messages.map((m: any) => ({
                role: m.role,
                content: m.content
            }))
        ];

        if (stream) {
            const responseStream = await openai.chat.completions.create({
                model: "DeepSeek-V3-0324",
                messages: apiMessages,
                max_tokens: 1500,
                temperature: 0.7,
                stream: true,
            });

            const readableStream = new ReadableStream({
                async start(controller) {
                    for await (const chunk of responseStream) {
                        const content = chunk.choices[0]?.delta?.content || "";
                        if (content) {
                            controller.enqueue(new TextEncoder().encode(content));
                        }
                    }
                    controller.close();
                }
            });

            return new Response(readableStream, {
                headers: { 'Content-Type': 'text/plain; charset=utf-8' }
            });
        }

        // Default non-streaming response for backward compatibility
        const response = await openai.chat.completions.create({
            model: "DeepSeek-V3-0324",
            messages: apiMessages,
            max_tokens: 1500,
            temperature: 0.7,
        });

        const content = response.choices[0].message.content;
        
        return NextResponse.json({ response: content });
    } catch (error: any) {
        console.error("[AI Chat Error]:", error);
        return NextResponse.json({ error: error.message || "Failed to process chat" }, { status: 500 });
    }
}
