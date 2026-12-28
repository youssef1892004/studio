/**
 * Mixes all visible, non-muted audio/video clips on the Studio Timeline into a single
 * 16kHz Mono 16-bit PCM WAV File (optimal for Whisper / RunPod STT).
 *
 * Benefits:
 * 1. Sends ONE single STT request instead of N requests (faster & cheaper).
 * 2. Preserves exact timeline timing across splits, trims, overlaps, and mute states.
 * 3. Fetches & decodes each unique source file ONCE.
 */

import { getLocalMediaRecord } from '@/lib/local-media-store';

export interface TimelineMixClip {
  id: string;
  type?: string;
  url?: string;
  audioUrl?: string;
  localMediaId?: string;
  start?: number;
  duration?: number;
  mediaStartOffset?: number;
  trimStart?: number;
  playbackRate?: number;
  volume?: number;
  visible?: boolean;
  isMuted?: boolean;
}

const TARGET_SAMPLE_RATE = 16000;

function resolveProxyUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('blob:') || trimmed.startsWith('data:') || trimmed.startsWith('/api/')) {
    return trimmed;
  }
  if (
    trimmed.includes('wasabisys.com') ||
    trimmed.includes('amazonaws.com') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://')
  ) {
    return `/api/asset-proxy?url=${encodeURIComponent(trimmed)}`;
  }
  return trimmed;
}

function encodeMonoWav16Bit(samples: Float32Array, sampleRate: number): Blob {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export async function mixTimelineAudioToFile(
  clips: TimelineMixClip[],
  options?: { onProgress?: (message: string) => void }
): Promise<{ file: File; durationSec: number; mixedClipsCount: number }> {
  const activeClips = clips
    .filter((c) => {
      const isMedia =
        c.type === 'video' ||
        c.type === 'audio' ||
        c.type === 'voice' ||
        c.type === 'music';
      const hasSource = Boolean(c.localMediaId || c.url || c.audioUrl);
      return isMedia && hasSource && c.visible !== false && !c.isMuted && (Number(c.duration) || 0) > 0.1;
    })
    .sort((a, b) => (Number(a.start) || 0) - (Number(b.start) || 0));

  if (activeClips.length === 0) {
    throw new Error('لا توجد مقاطع صوت أو فيديو غير مكتومة في التايم لاين.');
  }

  const totalDurationSec = activeClips.reduce(
    (max, c) => Math.max(max, (Number(c.start) || 0) + (Number(c.duration) || 0)),
    0
  );
  if (totalDurationSec <= 0.1) {
    throw new Error('مدة التايم لاين قصيرة جداً للتفريغ.');
  }

  // Decode each UNIQUE source file ONCE
  const decodeCtx = new AudioContext();
  const decodedCache = new Map<string, AudioBuffer | null>();
  const uniqueKeys: Array<{ key: string; clip: TimelineMixClip }> = [];
  const seen = new Set<string>();

  for (const clip of activeClips) {
    const key = clip.localMediaId ? `local:${clip.localMediaId}` : String(clip.url || clip.audioUrl || '');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    uniqueKeys.push({ key, clip });
  }

  try {
    for (let i = 0; i < uniqueKeys.length; i++) {
      const { key, clip } = uniqueKeys[i];
      options?.onProgress?.(`جارٍ تجهيز الصوت (${i + 1} من ${uniqueKeys.length})...`);
      try {
        let arrayBuffer: ArrayBuffer | null = null;
        if (clip.localMediaId) {
          const rec = await getLocalMediaRecord(clip.localMediaId);
          if (rec?.blob) {
            arrayBuffer = await rec.blob.arrayBuffer();
          }
        }
        if (!arrayBuffer) {
          const rawUrl = clip.url || clip.audioUrl || '';
          const proxied = resolveProxyUrl(rawUrl);
          if (!proxied) {
            decodedCache.set(key, null);
            continue;
          }
          const res = await fetch(proxied, { cache: 'no-store' });
          if (!res.ok) {
            decodedCache.set(key, null);
            continue;
          }
          arrayBuffer = await res.arrayBuffer();
        }
        const decoded = await decodeCtx.decodeAudioData(arrayBuffer);
        decodedCache.set(key, decoded);
      } catch {
        // Silently skip silent video files or undecodable tracks
        decodedCache.set(key, null);
      }
    }
  } finally {
    try {
      await decodeCtx.close();
    } catch {}
  }

  const playableClips = activeClips.filter((c) => {
    const key = c.localMediaId ? `local:${c.localMediaId}` : String(c.url || c.audioUrl || '');
    return Boolean(decodedCache.get(key));
  });

  if (playableClips.length === 0) {
    throw new Error('لم يتم العثور على أي مسار صوتي قابل للتفريغ في مقاطع التايم لاين.');
  }

  options?.onProgress?.('جارٍ دمج صوت التايم لاين بالكامل في ملف واحد...');

  const totalFrames = Math.ceil(totalDurationSec * TARGET_SAMPLE_RATE);
  const offlineCtx = new OfflineAudioContext(1, totalFrames, TARGET_SAMPLE_RATE);

  for (const clip of playableClips) {
    const key = clip.localMediaId ? `local:${clip.localMediaId}` : String(clip.url || clip.audioUrl || '');
    const buffer = decodedCache.get(key);
    if (!buffer) continue;

    const start = Math.max(0, Number(clip.start) || 0);
    const offset = Math.max(0, Number(clip.mediaStartOffset ?? clip.trimStart ?? 0) || 0);
    const dur = Math.max(0, Number(clip.duration) || 0);
    const rate = Math.max(0.25, Math.min(4, Number(clip.playbackRate) || 1));
    const vol = Math.max(0, Math.min(3, clip.volume ?? 1));

    if (offset >= buffer.duration || dur <= 0) continue;

    const src = offlineCtx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;

    const gain = offlineCtx.createGain();
    gain.gain.value = vol;

    src.connect(gain);
    gain.connect(offlineCtx.destination);

    const maxSourceDur = Math.max(0, buffer.duration - offset);
    const playableDur = Math.min(dur, maxSourceDur / rate);
    if (playableDur > 0.02) {
      src.start(start, offset, playableDur * rate);
    }
  }

  const rendered = await offlineCtx.startRendering();
  const monoSamples = rendered.getChannelData(0);
  const wavBlob = encodeMonoWav16Bit(monoSamples, TARGET_SAMPLE_RATE);
  const file = new File([wavBlob], `timeline_audio_${Date.now()}.wav`, { type: 'audio/wav' });

  return {
    file,
    durationSec: totalDurationSec,
    mixedClipsCount: playableClips.length,
  };
}
