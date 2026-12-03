import { ElevenLabsAdapter } from '../../adapters/ElevenLabsAdapter';
import {
  CuratedVoiceProfile,
  defaultMaleArabicVoice,
  defaultFemaleArabicVoice,
  CURATED_ARABIC_VOICE_PROFILES,
  getRecommendedVoiceForBrief,
} from '../../../lib/director/voice-profiles';
import { listCatalogRows } from '../../voice/voice-catalog-db';
import type { EgyptianCatalogVoice } from '../../../lib/voice/egyptian-voice-catalog';

export interface VoiceDiscoveryResult {
  readonly curatedArabicVoices: CuratedVoiceProfile[];
  readonly egyptianCatalogVoices: EgyptianCatalogVoice[];
  readonly recommendedMale: CuratedVoiceProfile;
  readonly recommendedFemale: CuratedVoiceProfile;
  readonly aiRecommendedVoice: CuratedVoiceProfile;
  readonly allAccountVoices: Array<{
    voiceId: string;
    name: string;
    previewUrl?: string;
    isArabicSupported: boolean;
  }>;
}

export class VoiceDiscoveryService {
  /**
   * Retrieves and ranks voices accessible from the configured voice provider
   * alongside the curated Egyptian Arabic catalog.
   */
  public static async discoverVoices(params?: {
    creativeBrief?: string;
    stylePreset?: string;
  }): Promise<VoiceDiscoveryResult> {
    const curated = [...CURATED_ARABIC_VOICE_PROFILES];
    const [egyptianCatalogVoices, accountResult] = await Promise.all([
      listCatalogRows().catch(() => [] as EgyptianCatalogVoice[]),
      (async () => {
        if (!process.env.ELEVENLABS_API_KEY) return [];
        try {
          const adapter = new ElevenLabsAdapter();
          return await adapter.getVoices();
        } catch (err) {
          console.warn('[VoiceDiscoveryService] Failed to fetch live account voices:', err);
          return [];
        }
      })(),
    ]);

    const arabicVoiceIdSet = new Set([
      ...curated.map((v) => v.voiceId),
      ...egyptianCatalogVoices.map((v) => v.voiceId),
    ]);

    const allAccountVoices = accountResult.map((v) => ({
      voiceId: v.voiceId,
      name: v.name,
      previewUrl: v.previewUrl,
      isArabicSupported: arabicVoiceIdSet.has(v.voiceId),
    }));

    const aiRecommended = getRecommendedVoiceForBrief(params?.creativeBrief, params?.stylePreset);

    return {
      curatedArabicVoices: curated,
      egyptianCatalogVoices,
      recommendedMale: defaultMaleArabicVoice,
      recommendedFemale: defaultFemaleArabicVoice,
      aiRecommendedVoice: aiRecommended,
      allAccountVoices,
    };
  }
}

