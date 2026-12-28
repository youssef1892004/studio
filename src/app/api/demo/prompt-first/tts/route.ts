import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import getMP3Duration from 'get-mp3-duration';
import { getUserId } from '@/lib/server-auth';
import { ElevenLabsAdapter, VoiceUnavailableError } from '@/server/adapters/ElevenLabsAdapter';
import { defaultMaleArabicVoice } from '@/lib/director/voice-profiles';
import { findSeededEgyptianVoice, NARRATION_PRESETS } from '@/lib/voice/egyptian-voice-catalog';
import { getCatalogRowByVoiceId } from '@/server/voice/voice-catalog-db';
import { calculateVoiceoverCostUsd } from '@/lib/creation-chat/cost-accounting';
import { isS3StorageConfigured, uploadDeterministicToS3 } from '@/lib/s3-server';
import {
  buildSentenceSegmentsFromElevenLabsAlignment,
  buildWordsFromElevenLabsAlignment,
  estimateSttSavingsForDuration,
} from '@/lib/voice-led-demo/transcript-timing';
import type { PromptFirstTone } from '@/lib/voice-led-demo/prompt-first';

export const runtime = 'nodejs';
export const maxDuration = 60;

function pickPresetControlsForTone(tone?: PromptFirstTone) {
  switch (tone) {
    case 'conversational':
      return NARRATION_PRESETS.natural_egyptian.controls;
    case 'documentary_calm':
      return NARRATION_PRESETS.documentary.controls;
    case 'corporate_authoritative':
      return NARRATION_PRESETS.corporate.controls;
    case 'commercial_energetic':
      return NARRATION_PRESETS.energetic_social.controls;
    case 'tech_saas':
    default:
      return NARRATION_PRESETS.premium_ad.controls;
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = getUserId(req);
    if (!userId && process.env.NODE_ENV === 'production') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    const requestedVoiceId =
      typeof body?.voiceId === 'string' && body.voiceId.trim()
        ? body.voiceId.trim()
        : defaultMaleArabicVoice.voiceId;
    const requestedVoiceName =
      typeof body?.voiceName === 'string' ? body.voiceName.trim() : undefined;
    const requestedOwnerId =
      typeof body?.publicOwnerId === 'string' ? body.publicOwnerId.trim() : undefined;
    const language: 'ar' | 'en' = body?.language === 'en' ? 'en' : 'ar';
    const tone = body?.tone as PromptFirstTone | undefined;

    if (!text) {
      return NextResponse.json(
        { success: false, error: 'Narration script text cannot be empty.' },
        { status: 400 }
      );
    }

    const apiKey = process.env.ELEVENLABS_API_KEY || '';
    if (!apiKey || apiKey === 'dummy' || apiKey.length < 5) {
      return NextResponse.json(
        {
          success: false,
          code: 'PROVIDER_NOT_CONFIGURED',
          error: 'ELEVENLABS_API_KEY is not configured on the server.',
        },
        { status: 503 }
      );
    }

    let resolvedOwnerId = requestedOwnerId;
    let resolvedVoiceName = requestedVoiceName;
    const seededMatch = findSeededEgyptianVoice(requestedVoiceId);
    if (seededMatch) {
      resolvedOwnerId = resolvedOwnerId || seededMatch.publicOwnerId;
      resolvedVoiceName = resolvedVoiceName || seededMatch.displayNameAr;
    } else if (!resolvedOwnerId) {
      const catRow = await getCatalogRowByVoiceId(requestedVoiceId).catch(() => null);
      if (catRow) {
        resolvedOwnerId = catRow.publicOwnerId;
        resolvedVoiceName = resolvedVoiceName || catRow.displayNameAr || catRow.name;
      }
    }

    const controls = pickPresetControlsForTone(tone);
    const adapter = new ElevenLabsAdapter();
    const ttsStartMs = Date.now();
    const { audioBuffer, alignment, normalizedAlignment } =
      await adapter.generateSpeechWithTimestamps({
        text,
        voiceId: requestedVoiceId,
        voiceName: resolvedVoiceName,
        publicOwnerId: resolvedOwnerId,
        modelId: 'eleven_multilingual_v2',
        languageCode: language,
        stability: controls.stability,
        similarityBoost: controls.similarityBoost,
        style: controls.style,
        speed: 1.0,
        useSpeakerBoost: controls.useSpeakerBoost,
        allowAutoEnroll: true,
        explicitSelection: true,
      });
    const ttsLatencyMs = Date.now() - ttsStartMs;

    let durationSec = 0;
    try {
      const ms = getMP3Duration(audioBuffer);
      if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0) {
        durationSec = Number((ms / 1000).toFixed(3));
      }
    } catch {}
    const alignEnds =
      alignment?.character_end_times_seconds?.length
        ? alignment.character_end_times_seconds
        : normalizedAlignment?.character_end_times_seconds || [];
    if (!durationSec && alignEnds.length > 0) {
      const lastEnd = Number(alignEnds[alignEnds.length - 1]);
      if (Number.isFinite(lastEnd) && lastEnd > 0) {
        durationSec = Number(lastEnd.toFixed(3));
      }
    }
    if (!durationSec) {
      const wordsCount = text.split(/\s+/).filter(Boolean).length;
      durationSec = Math.max(1.5, Number(((wordsCount / 130) * 60).toFixed(3)));
    }

    const words = buildWordsFromElevenLabsAlignment(alignment, {
      normalizedAlignment,
      totalAudioDurationSec: durationSec,
    });
    const segments = buildSentenceSegmentsFromElevenLabsAlignment(alignment, durationSec, {
      normalizedAlignment,
    });
    const hasAlignment = words.length > 0 && segments.length > 0;
    const timingSource = hasAlignment ? 'elevenlabs_alignment' : 'script_fallback';
    const sttRateOverride = process.env.STT_EST_USD_PER_MIN
      ? Number(process.env.STT_EST_USD_PER_MIN)
      : undefined;
    const sttSavings = estimateSttSavingsForDuration(durationSec, sttRateOverride);

    const characters = text.length;
    const costUsd = calculateVoiceoverCostUsd(characters);

    let s3Url: string | undefined;
    if (isS3StorageConfigured()) {
      try {
        const hash = crypto
          .createHash('sha256')
          .update(`${requestedVoiceId}|${language}|${text}`)
          .digest('hex')
          .slice(0, 24);
        const uploaded = await uploadDeterministicToS3({
          key: `studio-cache/demo-prompt-first-tts/${hash}.mp3`,
          buffer: audioBuffer,
          contentType: 'audio/mpeg',
          metadata: {
            provider: 'elevenlabs',
            voiceId: requestedVoiceId,
            language,
          },
        });
        s3Url = uploaded.url;
      } catch (s3Err) {
        console.warn('[API /api/demo/prompt-first/tts] Optional S3 cache skipped:', s3Err);
      }
    }

    return NextResponse.json({
      success: true,
      voiceId: requestedVoiceId,
      voiceName: resolvedVoiceName || requestedVoiceId,
      modelId: 'eleven_multilingual_v2',
      language,
      characters,
      durationSec,
      costUsd,
      ttsLatencyMs,
      timingSource,
      sttCalled: false,
      savedSttLatencyMs: sttSavings.savedSttLatencyMs,
      savedSttCostUsd: sttSavings.savedSttCostUsd,
      savedSttCredits: sttSavings.savedSttCredits,
      alignment,
      normalizedAlignment,
      words,
      segments,
      s3Url,
      mimeType: 'audio/mpeg',
      audioBase64: audioBuffer.toString('base64'),
    });
  } catch (err: unknown) {
    if (err instanceof VoiceUnavailableError) {
      return NextResponse.json(
        {
          success: false,
          code: err.code,
          error: err.messageEn,
          messageAr: err.messageAr,
        },
        { status: 422 }
      );
    }
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[API /api/demo/prompt-first/tts POST] Error:', msg);
    return NextResponse.json(
      { success: false, error: msg || 'Failed to synthesize voiceover' },
      { status: 500 }
    );
  }
}
