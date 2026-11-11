import { ElevenLabsAdapter } from '../../adapters/ElevenLabsAdapter';
import {
  CuratedVoiceProfile,
  defaultMaleArabicVoice,
  defaultFemaleArabicVoice,
  alternativeMaleArabicVoice,
  alternativeFemaleArabicVoice,
  CURATED_ARABIC_VOICE_PROFILES,
  getRecommendedVoiceForBrief,
} from '../../../lib/director/voice-profiles';

export interface VoiceDiscoveryResult {
  readonly curatedArabicVoices: CuratedVoiceProfile[];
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
   * Retrieves and ranks voices accessible from ElevenLabs.
   * Prioritizes verified Arabic voices for Arabic video production.
   */
  public static async discoverVoices(params?: {
    creativeBrief?: string;
    stylePreset?: string;
  }): Promise<VoiceDiscoveryResult> {
    const curated = [...CURATED_ARABIC_VOICE_PROFILES];
    let allAccountVoices: Array<{
      voiceId: string;
      name: string;
      previewUrl?: string;
      isArabicSupported: boolean;
    }> = [];

    try {
      if (process.env.ELEVENLABS_API_KEY) {
        const adapter = new ElevenLabsAdapter();
        const rawVoices = await adapter.getVoices();

        const arabicVoiceIdSet = new Set(curated.map((v) => v.voiceId));

        allAccountVoices = rawVoices.map((v) => ({
          voiceId: v.voiceId,
          name: v.name,
          previewUrl: v.previewUrl,
          isArabicSupported: arabicVoiceIdSet.has(v.voiceId),
        }));
      }
    } catch (err) {
      console.warn('[VoiceDiscoveryService] Failed to fetch live account voices, falling back to curated profiles:', err);
    }

    // Determine AI recommendation based on brief & style
    const aiRecommended = getRecommendedVoiceForBrief(params?.creativeBrief, params?.stylePreset);

    return {
      curatedArabicVoices: curated,
      recommendedMale: defaultMaleArabicVoice,
      recommendedFemale: defaultFemaleArabicVoice,
      aiRecommendedVoice: aiRecommended,
      allAccountVoices,
    };
  }
}

