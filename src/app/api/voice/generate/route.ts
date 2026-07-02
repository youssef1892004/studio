import { NextResponse } from "next/server";
import { ElevenLabsAdapter } from "@/server/adapters/ElevenLabsAdapter";
import { AudioAssetService } from "@/server/services/AudioAssetService";
import { getUserId } from "@/lib/server-auth";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { text, voiceId, voiceName, projectId } = body;

    if (!text || !voiceId || !projectId) {
      return NextResponse.json({ error: "Missing required fields (text, voiceId, projectId)" }, { status: 400 });
    }

    const adapter = new ElevenLabsAdapter();
    const assetService = new AudioAssetService();

    // 1. Get user ID from session
    const userId = getUserId(request);

    // 2. Generate Audio via ElevenLabs
    const audioBuffer = await adapter.generateSpeech({
      text,
      voiceId
    });

    // 3. Save to Wasabi S3 & DB
    // Assuming an average words per minute calculation to approximate duration (since we don't parse it server-side)
    // Front-end metadata loading will resolve the real duration.
    const approximateDuration = (text.split(' ').length / 150) * 60; 

    const result = await assetService.saveGeneratedAudio({
      projectId,
      userId: userId || undefined,
      textContent: text,
      voiceId,
      voiceName,
      audioBuffer,
      duration: approximateDuration
    });

    return NextResponse.json({
      success: true,
      url: result.url,
      generationId: result.generationId,
      assetId: result.assetId
    });
  } catch (error: any) {
    console.error("[API] Voice generation error:", error);
    return NextResponse.json({ error: error.message || "Internal server error" }, { status: 500 });
  }
}
