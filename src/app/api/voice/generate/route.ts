import { NextResponse } from "next/server";
import { ElevenLabsAdapter, VoiceUnavailableError } from "@/server/adapters/ElevenLabsAdapter";
import { AudioAssetService } from "@/server/services/AudioAssetService";
import { getUserId } from "@/lib/server-auth";
import { calculateVoiceGenerationCredits } from "@/server/credits/credits.pricing";
import { reserveCredits, settleCredits, releaseCredits } from "@/server/credits/credits.service";
import { getCatalogRowByVoiceId } from "@/server/voice/voice-catalog-db";
import type { NarrationControlSettings } from "@/lib/types";

export async function POST(request: Request) {
  const userId = getUserId(request);

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let reservationId: string | undefined = undefined;

  try {
    const body = await request.json();
    const { text, voiceId, voiceName, projectId, publicOwnerId, modelId, narrationControls } = body as {
      text?: string;
      voiceId?: string;
      voiceName?: string;
      projectId?: string;
      publicOwnerId?: string;
      modelId?: string;
      narrationControls?: NarrationControlSettings;
    };

    if (!text || !voiceId || !projectId) {
      return NextResponse.json({ error: "Missing required fields (text, voiceId, projectId)" }, { status: 400 });
    }

    // 1. Calculate required credits
    const requiredCredits = calculateVoiceGenerationCredits(text);

    // 2. Pre-flight Credit Reservation
    const reservation = await reserveCredits(userId, 'voice_generation', requiredCredits);
    if (!reservation.allowed) {
      return NextResponse.json(
        {
          error: "CREDITS_LIMIT_REACHED",
          message: "You don't have enough credits for this voice generation.",
          usage: reservation.status,
        },
        { status: 429 }
      );
    }

    reservationId = reservation.reservationId;

    const adapter = new ElevenLabsAdapter();
    const assetService = new AudioAssetService();

    let resolvedOwnerId = publicOwnerId;
    let resolvedVoiceName = voiceName;
    if (!resolvedOwnerId) {
      const catRow = await getCatalogRowByVoiceId(voiceId).catch(() => null);
      if (catRow) {
        resolvedOwnerId = catRow.publicOwnerId;
        resolvedVoiceName = resolvedVoiceName || catRow.name;
      }
    }

    const effectiveModelId = modelId || narrationControls?.modelId || "eleven_multilingual_v2";

    // 3. Generate Audio (ONLY after successful reservation)
    let audioBuffer: Buffer;
    try {
      audioBuffer = await adapter.generateSpeech({
        text,
        voiceId,
        voiceName: resolvedVoiceName,
        publicOwnerId: resolvedOwnerId,
        modelId: effectiveModelId,
        stability: narrationControls?.stability,
        similarityBoost: narrationControls?.similarityBoost,
        style: narrationControls?.style,
        speed: narrationControls?.speed,
        useSpeakerBoost: narrationControls?.useSpeakerBoost,
        languageCode: narrationControls?.languageCode,
        allowAutoEnroll: true,
        explicitSelection: true,
      });
    } catch (elevenLabsError) {
      if (reservationId) {
        await releaseCredits(reservationId, "voice_generation_failed");
        reservationId = undefined;
      }
      if (elevenLabsError instanceof VoiceUnavailableError) {
        return NextResponse.json(
          {
            error: elevenLabsError.messageEn,
            messageAr: elevenLabsError.messageAr,
            code: elevenLabsError.code,
            voiceId: elevenLabsError.voiceId,
          },
          { status: 422 }
        );
      }
      throw elevenLabsError;
    }

    // 4. Save to Wasabi S3 & DB
    const approximateDuration = (text.split(' ').length / 150) * 60;

    let result;
    try {
      result = await assetService.saveGeneratedAudio({
        projectId,
        userId: userId || undefined,
        textContent: text,
        voiceId,
        voiceName: resolvedVoiceName,
        audioBuffer,
        duration: approximateDuration
      });
    } catch (saveError) {
      if (reservationId) {
        await releaseCredits(reservationId, "storage_persistence_failed");
        reservationId = undefined;
      }
      throw saveError;
    }

    // 5. Settle credits upon full pipeline success
    if (reservationId) {
      await settleCredits(reservationId, requiredCredits, {
        characterCount: text.length,
        voiceId,
        voiceName: resolvedVoiceName || null,
        modelId: effectiveModelId,
        generationId: result.generationId,
      });
      reservationId = undefined;
    }

    return NextResponse.json({
      success: true,
      url: result.url,
      generationId: result.generationId,
      assetId: result.assetId
    });
  } catch (error: any) {
    if (reservationId) {
      await releaseCredits(reservationId, "voice_generation_failed");
    }
    console.error("[API] Voice generation error:", error);
    return NextResponse.json({ error: error.message || "Internal server error" }, { status: 500 });
  }
}
