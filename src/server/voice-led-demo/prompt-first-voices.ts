import { VoiceDiscoveryService } from '@/server/ai/director/VoiceDiscoveryService';
import {
  SEEDED_EGYPTIAN_VOICES,
  toVoicePreviewProxyUrl,
} from '@/lib/voice/egyptian-voice-catalog';
import {
  rankArabicVoicesForBrief,
  type PromptFirstTone,
  type PromptFirstVoiceCandidate,
} from '@/lib/voice-led-demo/prompt-first';

export async function discoverAndRankArabicVoicesForDemo(params: {
  brief: string;
  tone?: PromptFirstTone;
  language?: 'ar' | 'en';
}): Promise<{
  suggestedVoices: PromptFirstVoiceCandidate[];
  allArabicVoices: PromptFirstVoiceCandidate[];
}> {
  const discovery = await VoiceDiscoveryService.discoverVoices({
    creativeBrief: params.brief,
  });

  // Merge DB catalog rows with seeded Egyptian voices so all curated profiles stay available
  // even when DB catalog lookup is empty in local/test runs.
  const egMap = new Map<string, typeof SEEDED_EGYPTIAN_VOICES[number]>();
  for (const s of SEEDED_EGYPTIAN_VOICES) {
    egMap.set(s.voiceId, s);
  }
  for (const row of discovery.egyptianCatalogVoices || []) {
    egMap.set(row.voiceId, row);
  }

  const ranked = rankArabicVoicesForBrief({
    brief: params.brief,
    tone: params.tone,
    language: params.language,
    egyptianVoices: Array.from(egMap.values()),
    curatedVoices: discovery.curatedArabicVoices,
    accountVoices: discovery.allAccountVoices,
  });

  const withSafePreview = (v: PromptFirstVoiceCandidate): PromptFirstVoiceCandidate => ({
    ...v,
    previewUrl: toVoicePreviewProxyUrl(v.previewUrl) || v.previewUrl,
  });

  return {
    suggestedVoices: ranked.suggestedVoices.map(withSafePreview),
    allArabicVoices: ranked.allArabicVoices.map(withSafePreview),
  };
}
