import { NextRequest, NextResponse } from "next/server";
import { OpenAI } from "openai";
import { getUserId } from "@/lib/server-auth";
import { recordAIUsage } from "@/server/ai/usage";
import { reserveCredits, settleCredits, releaseCredits } from "@/server/credits/credits.service";

const openai = new OpenAI({
    apiKey: process.env.DEEPSEEK_API_KEY || "",
    baseURL: "https://api.deepseek.com/v1",
});

export async function POST(req: NextRequest) {
    const userId = getUserId(req);

    if (!userId) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const requiredCredits = 5;
    let reservationId: string | undefined = undefined;

    try {
        const body = await req.json();
        const { messages, context, stream, projectId } = body;

        if (!messages || !Array.isArray(messages)) {
            return NextResponse.json({ error: "Missing messages array" }, { status: 400 });
        }

        const resolvedProjectId = projectId || context?.projectId || null;

        // Pre-flight Atomic Credit Reservation Guard
        const reservation = await reserveCredits(userId, 'chat', requiredCredits);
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
            let responseStream;
            try {
                responseStream = await openai.chat.completions.create({
                    model: process.env.DEEPSEEK_MODEL || "deepseek-v4-pro",
                    messages: apiMessages,
                    max_tokens: 1500,
                    temperature: 0.7,
                    stream: true,
                });
            } catch (streamError) {
                if (reservationId) {
                    await releaseCredits(reservationId, "chat_stream_failed");
                    reservationId = undefined;
                }
                throw streamError;
            }

            // Settle credits for streaming
            if (reservationId) {
                await settleCredits(reservationId, requiredCredits, { operation: 'chat', stream: true });
                reservationId = undefined;
            }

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

        // Default non-streaming response
        let response;
        try {
            response = await openai.chat.completions.create({
                model: process.env.DEEPSEEK_MODEL || "deepseek-v4-pro",
                messages: apiMessages,
                max_tokens: 1500,
                temperature: 0.7,
            });
        } catch (llmError) {
            if (reservationId) {
                await releaseCredits(reservationId, "chat_failed");
                reservationId = undefined;
            }
            throw llmError;
        }

        // Settle credits in Hasura
        if (reservationId) {
            await settleCredits(reservationId, requiredCredits, { operation: 'chat' });
            reservationId = undefined;
        }

        // Record usage metadata asynchronously (non-blocking)
        recordAIUsage({
            userId,
            projectId: resolvedProjectId,
            operation: 'chat',
            model: process.env.DEEPSEEK_MODEL || "deepseek-v4-pro",
            usage: response.usage,
        });

        const content = response.choices[0].message.content;
        
        return NextResponse.json({ response: content });
    } catch (error: any) {
        if (reservationId) {
            await releaseCredits(reservationId, "chat_failed");
        }
        console.error("[AI Chat Error]:", error);
        return NextResponse.json({ error: error.message || "Failed to process chat" }, { status: 500 });
    }
}
