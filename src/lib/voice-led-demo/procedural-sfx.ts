/**
 * Procedural CC0 UI & Transition SFX Generator for Voice-Led Demo
 *
 * Generates clean 16-bit PCM WAV data URIs in pure TypeScript so shot transitions
 * (whoosh/click) and CTA accents remain audible under voiceover even when
 * external SFX APIs rate-limit (HTTP 429) or run offline.
 */

export type ProceduralSfxKind = 'whoosh' | 'click' | 'cta_accent';

function encodePcm16MonoWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const numSamples = samples.length;
  const dataBytes = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i] || 0));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }
  return new Uint8Array(buffer);
}

function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function buildProceduralSfxSamples(kind: ProceduralSfxKind, sampleRate = 44100): Float32Array {
  if (kind === 'click') {
    const dur = 0.085;
    const len = Math.max(1, Math.floor(sampleRate * dur));
    const out = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const env = Math.exp(-t * 58) * Math.min(1, t / 0.002);
      const tone = 0.65 * Math.sin(2 * Math.PI * 1350 * t) + 0.35 * Math.sin(2 * Math.PI * 2400 * t);
      out[i] = tone * env * 0.42;
    }
    return out;
  }

  if (kind === 'cta_accent') {
    const dur = 0.55;
    const len = Math.max(1, Math.floor(sampleRate * dur));
    const out = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const env = Math.sin(Math.PI * Math.min(1, t / dur)) * Math.exp(-t * 3.8);
      const f1 = 523.25; // C5
      const f2 = 659.25; // E5
      const f3 = 783.99; // G5
      const chord =
        0.45 * Math.sin(2 * Math.PI * f1 * t) +
        0.35 * Math.sin(2 * Math.PI * f2 * t) +
        0.25 * Math.sin(2 * Math.PI * f3 * t);
      out[i] = chord * env * 0.38;
    }
    return out;
  }

  // Soft filtered air whoosh
  const dur = 0.36;
  const len = Math.max(1, Math.floor(sampleRate * dur));
  const out = new Float32Array(len);
  let seed = 1337;
  let lp = 0;
  for (let i = 0; i < len; i++) {
    const p = i / len;
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const white = ((seed / 0xffffffff) * 2 - 1);
    const alpha = 0.04 + 0.12 * Math.sin(Math.PI * p);
    lp = lp + alpha * (white - lp);
    const env = Math.sin(Math.PI * p) ** 1.6;
    const sub = Math.sin(2 * Math.PI * (140 + 180 * p) * (i / sampleRate)) * 0.18;
    out[i] = (lp * 0.72 + sub) * env * 0.45;
  }
  return out;
}

const cachedProceduralUrls: Partial<Record<ProceduralSfxKind, string>> = {};

export function getProceduralSfxWavDataUrl(kind: ProceduralSfxKind): string {
  const hit = cachedProceduralUrls[kind];
  if (hit) return hit;
  const samples = buildProceduralSfxSamples(kind, 44100);
  const wav = encodePcm16MonoWav(samples, 44100);
  const url = `data:audio/wav;base64,${uint8ToBase64(wav)}`;
  cachedProceduralUrls[kind] = url;
  return url;
}
