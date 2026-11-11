/**
 * Deterministic Audio Generator for Waveform & Sync Stress Testing
 * Produces valid 48kHz Stereo 16-bit PCM WAV data URIs.
 */

export function generateSineWavDataUri(options: {
  frequency: number;
  durationSec: number;
  sampleRate?: number;
  volume?: number;
}): string {
  const sampleRate = options.sampleRate || 48000;
  const numChannels = 2;
  const bitsPerSample = 16;
  const numSamples = Math.floor(sampleRate * options.durationSec);
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numSamples * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  // RIFF Chunk
  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(view, 8, 'WAVE');

  // fmt Subchunk
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM header size
  view.setUint16(20, 1, true); // Linear PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);

  // data Subchunk
  writeString(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  // Write Audio Samples (Stereo Sine Wave)
  const vol = options.volume ?? 0.8;
  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const sample = Math.sin(2 * Math.PI * options.frequency * t) * vol;
    const intSample = Math.max(-32768, Math.min(32767, Math.floor(sample * 32767)));

    // Left channel
    view.setInt16(offset, intSample, true);
    // Right channel
    view.setInt16(offset + 2, intSample, true);
    offset += 4;
  }

  // Efficient encoding: prefer Blob URL in browser to prevent V8 string exhaustion on long audio
  if (typeof URL !== 'undefined' && typeof Blob !== 'undefined') {
    const blob = new Blob([buffer], { type: 'audio/wav' });
    return URL.createObjectURL(blob);
  }

  // Node.js fallback
  if (typeof Buffer !== 'undefined') {
    return `data:audio/wav;base64,${Buffer.from(buffer).toString('base64')}`;
  }

  // Browser fallback with chunked string conversion
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 16384;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode.apply(null, chunk as any);
  }
  return `data:audio/wav;base64,${btoa(binary)}`;
}

function writeString(view: DataView, offset: number, string: string) {
  for (let i = 0; i < string.length; i++) {
    view.setUint8(offset + i, string.charCodeAt(i));
  }
}
