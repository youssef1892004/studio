/**
 * Muejam Studio — Deterministic Procedural Audio & Ambient Score Synthesizer
 *
 * Uses local `ffmpeg-static` / system `ffmpeg` (zero new paid APIs) to synthesize:
 * 1. Harmonic stereo ambient music beds synchronized to plan duration and tempo.
 * 2. Clean acoustic SFX fallback beds (whoosh, sub-impact, harmonic chime, digital tick,
 *    mechanical keystrokes, riser) when external SFX APIs return 429 rate limits.
 *
 * Every asset is labeled honestly in provenance (`synthesized_ambient_score` / `synthesized_sfx`)
 * and cached deterministically in Wasabi S3 for zero-cost reuse across renders.
 */

import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import getMP3Duration from 'get-mp3-duration';
import {
  downloadFromS3,
  headS3Object,
  parseS3Reference,
  uploadDeterministicToS3,
} from '@/lib/s3-server';

const execFileAsync = promisify(execFile);

export function resolveFfmpegExecutable(): string {
  const envBin = (process.env.FFMPEG_PATH || '').trim();
  if (envBin) return envBin;

  const localStatic = path.join(
    process.cwd(),
    'node_modules',
    'ffmpeg-static',
    process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
  );
  return localStatic;
}

async function runFfmpegSafe(args: string[]): Promise<void> {
  const candidates = [resolveFfmpegExecutable(), 'ffmpeg'];
  let lastErr: any;
  for (const bin of candidates) {
    try {
      await execFileAsync(bin, args, { timeout: 30_000, maxBuffer: 6 * 1024 * 1024 });
      return;
    } catch (err: any) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('FFmpeg executable unavailable for procedural audio synthesis.');
}

function classifySfxFamily(
  description: string
):
  | 'server_ambience'
  | 'thermal_pressure'
  | 'mechanical_impact'
  | 'data_transition'
  | 'cooling_flow'
  | 'network_connect'
  | 'brand_resolve'
  | 'typing'
  | 'glitch'
  | 'tick' {
  const low = (description || '').toLowerCase();
  if (/\b(type|typing|keyboard|keystroke|command)\b/i.test(low)) return 'typing';
  if (/\b(glitch|jitter|error|alert|static|crackle)\b/i.test(low)) return 'glitch';
  if (/\b(cool|cooling|coolant|liquid|fluid|flow|water|manifold)\b/i.test(low)) return 'cooling_flow';
  if (/\b(thermal|heat|pressure|overheat|hiss|strain|creak)\b/i.test(low)) return 'thermal_pressure';
  if (/\b(network|node|connect|packet|mesh|link|cloud|hub)\b/i.test(low)) return 'network_connect';
  if (/\b(brand|logo|reveal|resolve|finish|final|ethereal|warm resonance|signature)\b/i.test(low)) {
    return 'brand_resolve';
  }
  if (/\b(server|rack|fan|airflow|hum|ambience|room|corridor)\b/i.test(low)) return 'server_ambience';
  if (/\b(boom|thud|impact|bass|sub|drop|slam|power|mechanical|lock)\b/i.test(low)) {
    return 'mechanical_impact';
  }
  if (/\b(tick|click|ui|counter|chip|blip)\b/i.test(low)) return 'tick';
  return 'data_transition';
}

export async function synthesizeOrReuseAmbientMusicScore(params: {
  durationSec: number;
  moodPrompt: string;
  tempoBpmRange?: string;
  hasWasabi: boolean;
}): Promise<{
  url: string;
  durationSec: number;
  reused: boolean;
  provider: 'synthesized_ambient_score';
  title: string;
}> {
  const dur = Math.max(4, Math.min(180, Number(params.durationSec) || 30));
  const moodNorm = (params.moodPrompt || 'cinematic dark minimal electronic')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  const bpmMatch = (params.tempoBpmRange || '').match(/(\d{2,3})/);
  const bpm = bpmMatch ? Math.max(84, Math.min(128, Number(bpmMatch[1]))) : 108;
  const pulseHz = Number((bpm / 60).toFixed(3));
  const slowBreathHz = Number((bpm / 60 / 4).toFixed(3));

  const hash = crypto
    .createHash('sha1')
    .update(`ambient_v3|${dur.toFixed(1)}|${bpm}|${moodNorm}`)
    .digest('hex')
    .slice(0, 14);
  const key = `studio-cache/music/ambient-v3-${hash}.mp3`;
  const bucket = process.env.AWS_S3_BUCKET_NAME || process.env.S3_BUCKET_NAME || '';

  if (params.hasWasabi && bucket) {
    try {
      const head = await headS3Object(key, bucket);
      if (head.exists && (head.contentLength ?? 0) > 1024) {
        return {
          url: `https://s3.eu-south-1.wasabisys.com/${bucket}/${key}`,
          durationSec: dur,
          reused: true,
          provider: 'synthesized_ambient_score',
          title: `Enterprise Tech Score (${bpm} BPM)`,
        };
      }
    } catch {}
  }

  // Cohesive B2B enterprise technology score in D-minor -> D-major9 resolution:
  // Multi-voiced warm detuned pads + sub anchor + restrained muted tech pulse
  const isWarmResolve = !/dark only|minimal silence/i.test(moodNorm);
  const dLow = 73.42; // D2 sub foundation
  const aLow = 110.0; // A2 fifth anchor
  const dMid = 146.83; // D3 tonic
  const aMid = 220.0; // A3 open fifth
  const eHigh = 329.63; // E4 suspended 9th texture (clean modern B2B cloud shimmer)
  const fsResolve = isWarmResolve ? 369.99 : 293.66; // F#4 warm lift in final section
  const resolveStart = Number(Math.max(4, dur * 0.72).toFixed(2));
  const resolveDur = Number(Math.max(1, dur - resolveStart).toFixed(2));
  const fadeOutStart = Math.max(0.5, Number((dur - 1.6).toFixed(2)));

  const tmpOut = path.join(os.tmpdir(), `muejam-amb-v3-${hash}-${Date.now()}.mp3`);
  try {
    const filterComplex = [
      `sine=frequency=${dLow}:duration=${dur},lowpass=f=180,volume=0.42[sub]`,
      `sine=frequency=${aLow}:duration=${dur},lowpass=f=480,volume=0.28[fifthLow]`,
      `sine=frequency=${dMid}:duration=${dur},volume=0.22[t1]`,
      `sine=frequency=${(dMid * 1.004).toFixed(2)}:duration=${dur},volume=0.18[t2]`,
      `sine=frequency=${aMid}:duration=${dur},tremolo=f=${slowBreathHz}:d=0.45,volume=0.16[padA]`,
      `sine=frequency=${eHigh}:duration=${dur},tremolo=f=${pulseHz}:d=0.68,lowpass=f=1400,volume=0.10[pulse9]`,
      `sine=frequency=${fsResolve}:duration=${resolveDur},afade=t=in:st=0:d=1.4,afade=t=out:st=${Math.max(0.2, resolveDur - 1.4).toFixed(2)}:d=1.2,adelay=${Math.round(resolveStart * 1000)}|${Math.round(resolveStart * 1000)},volume=0.09[lift]`,
      `[sub][fifthLow][t1][t2][padA][pulse9][lift]amix=inputs=7:normalize=0,lowpass=f=1900,highpass=f=42,afade=t=in:st=0:d=0.5,afade=t=out:st=${fadeOutStart}:d=1.4,pan=stereo|c0=0.95*c0|c1=0.95*c0,loudnorm=I=-20.5:TP=-2.0:LRA=6[out]`,
    ].join(';');

    await runFfmpegSafe([
      '-y',
      '-filter_complex',
      filterComplex,
      '-map',
      '[out]',
      '-c:a',
      'libmp3lame',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      tmpOut,
    ]);

    const buffer = await fs.readFile(tmpOut);
    if (params.hasWasabi && bucket) {
      const uploaded = await uploadDeterministicToS3({
        key,
        buffer,
        contentType: 'audio/mpeg',
        metadata: {
          provider: 'synthesized_ambient_score',
          version: 'ambient_v3',
          bpm: String(bpm),
          'duration-sec': String(dur),
        },
      });
      return {
        url: uploaded.url,
        durationSec: dur,
        reused: uploaded.reused,
        provider: 'synthesized_ambient_score',
        title: `Enterprise Tech Score (${bpm} BPM)`,
      };
    }

    return {
      url: `data:audio/mpeg;base64,${buffer.toString('base64')}`,
      durationSec: dur,
      reused: false,
      provider: 'synthesized_ambient_score',
      title: `Enterprise Tech Score (${bpm} BPM)`,
    };
  } finally {
    await fs.unlink(tmpOut).catch(() => {});
  }
}

export async function synthesizeOrReuseCinematicSfx(params: {
  description: string;
  intensity?: 'subtle' | 'medium' | 'prominent';
  hasWasabi: boolean;
}): Promise<{
  url: string;
  durationSec: number;
  reused: boolean;
  provider: 'synthesized_sfx';
  title: string;
}> {
  const family = classifySfxFamily(params.description);
  const hash = crypto
    .createHash('sha1')
    .update(`synth_sfx_v3|${family}|${params.intensity || 'medium'}`)
    .digest('hex')
    .slice(0, 12);
  const key = `studio-cache/sfx/synth-v3-${family}-${hash}.mp3`;
  const bucket = process.env.AWS_S3_BUCKET_NAME || process.env.S3_BUCKET_NAME || '';

  const defaultDurMap: Record<ReturnType<typeof classifySfxFamily>, number> = {
    server_ambience: 2.2,
    thermal_pressure: 1.5,
    mechanical_impact: 0.9,
    data_transition: 1.1,
    cooling_flow: 1.8,
    network_connect: 1.15,
    brand_resolve: 1.65,
    typing: 0.9,
    glitch: 0.65,
    tick: 0.4,
  };
  const dur = defaultDurMap[family];

  if (params.hasWasabi && bucket) {
    try {
      const head = await headS3Object(key, bucket);
      if (head.exists && (head.contentLength ?? 0) > 400) {
        return {
          url: `https://s3.eu-south-1.wasabisys.com/${bucket}/${key}`,
          durationSec: dur,
          reused: true,
          provider: 'synthesized_sfx',
          title: `Engineering SFX (${family})`,
        };
      }
    } catch {}
  }

  let filterExpr = '';
  if (family === 'server_ambience') {
    // Low controlled turbine/airflow bed with soft filtered sub warmth
    filterExpr = [
      `anoisesrc=color=brown:duration=${dur}:sample_rate=48000,bandpass=f=220:width_type=h:width=240,volume=0.55[air]`,
      `sine=frequency=82:duration=${dur},lowpass=f=140,volume=0.32[hum]`,
      `[air][hum]amix=inputs=2:normalize=0,afade=t=in:st=0:d=0.35,afade=t=out:st=${(dur - 0.55).toFixed(2)}:d=0.5,pan=stereo|c0=c0|c1=c0,loudnorm=I=-22.0:TP=-2.0:LRA=4[out]`,
    ].join(';');
  } else if (family === 'thermal_pressure') {
    // Controlled rising industrial pressure swell + restrained heat sizzle
    filterExpr = [
      `anoisesrc=color=pink:duration=${dur}:sample_rate=48000,bandpass=f=1250:width_type=h:width=850,volume=0.35[hiss]`,
      `sine=frequency=118:duration=${dur},lowpass=f=320,volume=0.45[sub]`,
      `[hiss][sub]amix=inputs=2:normalize=0,afade=t=in:st=0:d=0.3,afade=t=out:st=${(dur - 0.45).toFixed(2)}:d=0.4,pan=stereo|c0=c0|c1=c0,loudnorm=I=-21.0:TP=-2.0:LRA=5[out]`,
    ].join(';');
  } else if (family === 'mechanical_impact') {
    // Tight muted damped sub-punch (never booming club/party bass)
    filterExpr = `sine=frequency=76:duration=${dur},lowpass=f=190,afade=t=in:st=0:d=0.015,afade=t=out:st=0.08:d=${(dur - 0.1).toFixed(2)},pan=stereo|c0=c0|c1=c0,loudnorm=I=-20.0:TP=-2.0:LRA=5[out]`;
  } else if (family === 'cooling_flow') {
    // Smooth laminar liquid-coolant rush (sculpted pink noise through narrow dual bandpass)
    filterExpr = `anoisesrc=color=pink:duration=${dur}:sample_rate=48000,lowpass=f=1600,highpass=f=240,tremolo=f=1.6:d=0.3,afade=t=in:st=0:d=0.4,afade=t=out:st=${(dur - 0.55).toFixed(2)}:d=0.5,pan=stereo|c0=c0|c1=c0,loudnorm=I=-22.0:TP=-2.0:LRA=4[out]`;
  } else if (family === 'network_connect') {
    // Clean enterprise two-tone fiber lock (D5 -> A5 soft harmonic interval, lowpassed)
    filterExpr = [
      `sine=frequency=587.33:duration=0.45,afade=t=in:st=0:d=0.02,afade=t=out:st=0.15:d=0.28,volume=0.38[n1]`,
      `sine=frequency=880.0:duration=0.75,afade=t=in:st=0:d=0.02,afade=t=out:st=0.2:d=0.5,adelay=180|180,volume=0.32[n2]`,
      `[n1][n2]amix=inputs=2:normalize=0,lowpass=f=2200,pan=stereo|c0=c0|c1=c0,loudnorm=I=-21.5:TP=-2.0:LRA=4[out]`,
    ].join(';');
  } else if (family === 'brand_resolve') {
    // Warm modern enterprise triad swell + soft air settle (D4-A4-E5)
    filterExpr = [
      `sine=frequency=293.66:duration=${dur},volume=0.38[b1]`,
      `sine=frequency=440.0:duration=${dur},volume=0.28[b2]`,
      `sine=frequency=659.25:duration=${dur},volume=0.18[b3]`,
      `[b1][b2][b3]amix=inputs=3:normalize=0,lowpass=f=2100,afade=t=in:st=0:d=0.12,afade=t=out:st=0.25:d=${(dur - 0.3).toFixed(2)},pan=stereo|c0=c0|c1=c0,loudnorm=I=-21.0:TP=-2.0:LRA=4[out]`,
    ].join(';');
  } else if (family === 'tick') {
    filterExpr = `sine=frequency=960:duration=${dur},lowpass=f=1800,afade=t=in:st=0:d=0.005,afade=t=out:st=0.03:d=0.16,pan=stereo|c0=c0|c1=c0,loudnorm=I=-22.0:TP=-2.0:LRA=4[out]`;
  } else if (family === 'typing') {
    filterExpr = `sine=frequency=880:duration=${dur},tremolo=f=9.0:d=0.9,lowpass=f=2200,highpass=f=320,afade=t=in:st=0:d=0.02,afade=t=out:st=0.5:d=0.35,pan=stereo|c0=c0|c1=c0,loudnorm=I=-22.0:TP=-2.0:LRA=4[out]`;
  } else if (family === 'glitch') {
    filterExpr = `sine=frequency=280:duration=${dur},tremolo=f=16:d=0.85,bandpass=f=750:width_type=h:width=520,afade=t=in:st=0:d=0.01,afade=t=out:st=0.18:d=0.38,pan=stereo|c0=c0|c1=c0,loudnorm=I=-21.0:TP=-2.0:LRA=4[out]`;
  } else {
    // data_transition: soft laminar air sweep
    filterExpr = `anoisesrc=color=pink:duration=${dur}:sample_rate=48000,bandpass=f=540:width_type=h:width=480,afade=t=in:st=0:d=0.35,afade=t=out:st=0.4:d=${(dur - 0.45).toFixed(2)},pan=stereo|c0=c0|c1=c0,loudnorm=I=-22.0:TP=-2.0:LRA=4[out]`;
  }

  const tmpOut = path.join(os.tmpdir(), `muejam-sfx-v3-${family}-${hash}-${Date.now()}.mp3`);
  try {
    await runFfmpegSafe([
      '-y',
      '-filter_complex',
      filterExpr,
      '-map',
      '[out]',
      '-c:a',
      'libmp3lame',
      '-b:a',
      '128k',
      '-ar',
      '48000',
      tmpOut,
    ]);
    const buffer = await fs.readFile(tmpOut);
    if (params.hasWasabi && bucket) {
      const uploaded = await uploadDeterministicToS3({
        key,
        buffer,
        contentType: 'audio/mpeg',
        metadata: {
          provider: 'synthesized_sfx',
          version: 'synth_sfx_v3',
          family,
          'duration-sec': String(dur),
        },
      });
      return {
        url: uploaded.url,
        durationSec: dur,
        reused: uploaded.reused,
        provider: 'synthesized_sfx',
        title: `Engineering SFX (${family})`,
      };
    }
    return {
      url: `data:audio/mpeg;base64,${buffer.toString('base64')}`,
      durationSec: dur,
      reused: false,
      provider: 'synthesized_sfx',
      title: `Engineering SFX (${family})`,
    };
  } finally {
    await fs.unlink(tmpOut).catch(() => {});
  }
}

/**
 * Normalizes a voiceover MP3 stem to consistent commercial speech loudness (-14.5 LUFS, -1.2 dBTP)
 * with gentle warmth/presence EQ so multi-scene narration never swings in level or sits too quietly.
 */
export async function normalizeVoiceoverToBroadcastLufs(params: {
  sourceUrl: string;
  hasWasabi: boolean;
}): Promise<{ url: string; durationSec?: number; reused: boolean }> {
  const { sourceUrl, hasWasabi } = params;
  const trimmed = (sourceUrl || '').trim();
  if (!trimmed || trimmed.startsWith('data:')) {
    return { url: trimmed, reused: false };
  }

  const bucket = process.env.AWS_S3_BUCKET_NAME || process.env.S3_BUCKET_NAME || '';
  const hash = crypto
    .createHash('sha1')
    .update(`vo_norm_v1|${trimmed}`)
    .digest('hex')
    .slice(0, 16);
  const key = `studio-cache/voiceovers/norm-v1-${hash}.mp3`;

  if (hasWasabi && bucket) {
    try {
      const head = await headS3Object(key, bucket);
      if (head.exists && (head.contentLength ?? 0) > 512) {
        const metaDur = Number(head.metadata?.['duration-sec']);
        return {
          url: `https://s3.eu-south-1.wasabisys.com/${bucket}/${key}`,
          durationSec: Number.isFinite(metaDur) && metaDur > 0.2 ? metaDur : undefined,
          reused: true,
        };
      }
    } catch {}
  }

  const tmpIn = path.join(os.tmpdir(), `muejam-vo-in-${hash}-${Date.now()}.mp3`);
  const tmpOut = path.join(os.tmpdir(), `muejam-vo-norm-${hash}-${Date.now()}.mp3`);
  try {
    let rawBuf: Buffer | null = null;
    const s3Ref = parseS3Reference(trimmed);
    if (s3Ref && hasWasabi) {
      const obj = await downloadFromS3(s3Ref.key, s3Ref.bucket);
      rawBuf = obj.buffer;
    } else if (/^https?:\/\//i.test(trimmed)) {
      const resp = await fetch(trimmed);
      if (resp.ok) rawBuf = Buffer.from(await resp.arrayBuffer());
    }

    if (!rawBuf || rawBuf.length < 256) {
      return { url: trimmed, reused: false };
    }

    await fs.writeFile(tmpIn, rawBuf);
    await runFfmpegSafe([
      '-y',
      '-i',
      tmpIn,
      '-af',
      'highpass=f=75,equalizer=f=3200:t=q:w=1.2:g=1.5,loudnorm=I=-14.5:TP=-1.2:LRA=6',
      '-c:a',
      'libmp3lame',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      tmpOut,
    ]);

    const normBuf = await fs.readFile(tmpOut);
    let measuredDur: number | undefined;
    try {
      const ms = getMP3Duration(normBuf);
      if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0) {
        measuredDur = Number((ms / 1000).toFixed(2));
      }
    } catch {}

    if (hasWasabi && bucket) {
      const uploaded = await uploadDeterministicToS3({
        key,
        buffer: normBuf,
        contentType: 'audio/mpeg',
        metadata: {
          provider: 'elevenlabs_normalized',
          'duration-sec': measuredDur ? String(measuredDur) : '',
        },
      });
      return {
        url: uploaded.url,
        durationSec: measuredDur,
        reused: uploaded.reused,
      };
    }

    return {
      url: `data:audio/mpeg;base64,${normBuf.toString('base64')}`,
      durationSec: measuredDur,
      reused: false,
    };
  } catch (err: any) {
    console.warn('[ProceduralAudioSynth] VO normalization skipped:', err?.message || err);
    return { url: trimmed, reused: false };
  } finally {
    await fs.unlink(tmpIn).catch(() => {});
    await fs.unlink(tmpOut).catch(() => {});
  }
}
