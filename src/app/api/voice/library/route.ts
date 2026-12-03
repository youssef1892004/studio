import { NextResponse } from "next/server";
import { ElevenLabsAdapter } from "@/server/adapters/ElevenLabsAdapter";
import { CURATED_ARABIC_VOICE_PROFILES } from "@/lib/director/voice-profiles";
import { EgyptianVoiceCatalogService } from "@/server/voice/EgyptianVoiceCatalogService";
import { getUserId } from "@/lib/server-auth";

export async function GET(request: Request) {
  try {
    const userId = getUserId(request);
    const { searchParams } = new URL(request.url);
    const projectId = searchParams.get("projectId") || undefined;

    const [catalogPayload, rawVoices] = await Promise.all([
      EgyptianVoiceCatalogService.getVoiceLibraryPayload({
        userId,
        projectId,
        includeLiveDiscovery: false,
      }).catch(() => null),
      new ElevenLabsAdapter().getVoices().catch(() => []),
    ]);

    const curatedIds = new Set(CURATED_ARABIC_VOICE_PROFILES.map((c) => c.voiceId));
    const voices = [...rawVoices].sort((a, b) => {
      const aCurated = curatedIds.has(a.voiceId);
      const bCurated = curatedIds.has(b.voiceId);
      if (aCurated && !bCurated) return -1;
      if (!aCurated && bCurated) return 1;
      return 0;
    });

    return NextResponse.json({
      voices,
      curatedArabicVoices: CURATED_ARABIC_VOICE_PROFILES,
      egyptianVoices: catalogPayload?.curatedVoices || [],
      favoriteIds: catalogPayload?.favoriteIds || [],
      projectVoiceSettings: catalogPayload?.projectVoiceSettings || null,
    });
  } catch (error: any) {
    console.error("[API] Voice library error:", error);
    return NextResponse.json({
      voices: CURATED_ARABIC_VOICE_PROFILES.map((v) => ({
        voiceId: v.voiceId,
        name: v.name,
        previewUrl: v.previewUrl,
      })),
      curatedArabicVoices: CURATED_ARABIC_VOICE_PROFILES,
      egyptianVoices: [],
    });
  }
}
