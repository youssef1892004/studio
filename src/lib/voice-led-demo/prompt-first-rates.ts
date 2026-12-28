import { GEMMA_VISION_RATES_USD_PER_TOKEN } from '@/lib/creation-chat/cost-accounting';
import { SEEDED_EGYPTIAN_VOICES } from '@/lib/voice/egyptian-voice-catalog';

export { GEMMA_VISION_RATES_USD_PER_TOKEN };

// Matches calculateVoiceoverCostUsd default ($0.22 / 1k chars) when ELEVENLABS_USD_PER_1K_CHARS is unset on client
export const VOICE_COST_RATE_PER_1K = 0.22;

export const SEEDED_EGYPTIAN_VOICES_FALLBACK = SEEDED_EGYPTIAN_VOICES;
