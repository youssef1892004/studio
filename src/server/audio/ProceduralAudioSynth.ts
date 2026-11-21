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
import { headS3Object, uploadDeterministicToS3 } from '@/lib/s3-server';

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
      await execFileAsync(bin, args, { timeout: 25_000, maxBuffer: 4 * 1024 * 1024 });
      return;
    } catch (err: any) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('FFmpeg executable unavailable for procedural audio synthesis.');
}

function classifySfxFamily(
  description: string
): 'typing' | 'whoosh' | 'impact' | 'chime' | 'tick' | 'glitch' {
  const low = (description || '').toLowerCase();
  if (/type|typing|keyboard|keystroke|terminal|command/i.test(low)) return 'typing';
  if (/glitch|jitter|error|alert|red|spike|flash|static/i.test(low)) return 'glitch';
  if (/boom|thud|impact|bass|sub|drop|slam|power/i.test(low)) return 'impact';
  if (/chime|ping|success|emerald|confirm|bell|unlock|bright/i.test(low)) return 'chime';
  if (/tick|click|ui|counter|node|chip/i.test(low)) return 'tick';
  return 'whoosh';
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
  const bpm = bpmMatch ? Math.max(70, Math.min(150, Number(bpmMatch[1]))) : 112;
  const beatHz = Number((bpm / 60 / 2).toFixed(3));

  const hash = crypto
    .createHash('sha1')
    .update(`ambient_v1|${dur.toFixed(1)}|${bpm}|${moodNorm}`)
    .digest('hex')
    .slice(0, 14);
  const key = `studio-cache/music/ambient-${hash}.mp3`;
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
          title: `Ambient Score (${bpm} BPM)`,
        };
      }
    } catch {}
  }

  // Choose musical tonic/chord progression tuned to brief energy
  const isUpbeat = /upbeat|warm|bright|luxury|inspiring|clean/i.test(moodNorm);
  const fRoot = isUpbeat ? 146.83 : 110.0; // D3 vs A2
  const fFifth = Number((fRoot * 1.498).toFixed(2));
  const fThird = Number((fRoot * (isUpbeat ? 1.26 : 1.189)).toFixed(2)); // major vs minor 3rd
  const fHigh = Number((fRoot * 2.0).toFixed(2));
  const fadeOutStart = Math.max(0.5, Number((dur - 1.3).toFixed(2)));

  const tmpOut = path.join(os.tmpdir(), `muejam-amb-${hash}-${Date.now()}.mp3`);
  try {
    // Stereo warm ambient pad + soft rhythmic pulse + high shimmer harmonic, cleanly lowpassed & faded
    const filterComplex = [
      `sine=frequency=${fRoot}:duration=${dur},volume=0.38[v1]`,
      `sine=frequency=${fFifth}:duration=${dur},volume=0.26[v2]`,
      `sine=frequency=${fThird}:duration=${dur},volume=0.22[v3]`,
      `sine=frequency=${fHigh}:duration=${dur},tremolo=f=${beatHz}:d=0.65,volume=0.14[v4]`,
      `[v1][v2][v3][v4]amix=inputs=4:normalize=0,lowpass=f=1800,highpass=f=55,afade=t=in:st=0:d=0.8,afade=t=out:st=${fadeOutStart}:d=1.2,pan=stereo|c0=0.9*c0|c1=0.9*c0,volume=-18dB[out]`,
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
          bpm: String(bpm),
          'duration-sec': String(dur),
        },
      });
      return {
        url: uploaded.url,
        durationSec: dur,
        reused: uploaded.reused,
        provider: 'synthesized_ambient_score',
        title: `Ambient Score (${bpm} BPM)`,
      };
    }

    return {
      url: `data:audio/mpeg;base64,${buffer.toString('base64')}`,
      durationSec: dur,
      reused: false,
      provider: 'synthesized_ambient_score',
      title: `Ambient Score (${bpm} BPM)`,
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
    .update(`synth_sfx_v1|${family}|${params.intensity || 'medium'}`)
    .digest('hex')
    .slice(0, 12);
  const key = `studio-cache/sfx/synth-${family}-${hash}.mp3`;
  const bucket = process.env.AWS_S3_BUCKET_NAME || process.env.S3_BUCKET_NAME || '';

  const defaultDurMap: Record<typeof family, number> = {
    typing: 1.1,
    whoosh: 0.9,
    impact: 1.25,
    chime: 1.0,
    tick: 0.45,
    glitch: 0.65,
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
          title: `Synthesized ${family.toUpperCase()} SFX`,
        };
      }
    } catch {}
  }

  let filterExpr = '';
  if (family === 'impact') {
    filterExpr = `sine=frequency=92:duration=${dur},lowpass=f=220,afade=t=in:st=0:d=0.02,afade=t=out:st=0.12:d=1.05,pan=stereo|c0=c0|c1=c0,volume=-10dB[out]`;
  } else if (family === 'chime') {
    filterExpr = [
      `sine=frequency=587.33:duration=${dur},volume=0.45[c1]`,
      `sine=frequency=880.0:duration=${dur},volume=0.32[c2]`,
      `sine=frequency=1174.66:duration=${dur},volume=0.2[c3]`,
      `[c1][c2][c3]amix=inputs=3:normalize=0,afade=t=in:st=0:d=0.015,afade=t=out:st=0.08:d=0.88,pan=stereo|c0=c0|c1=c0,volume=-12dB[out]`,
    ].join(';');
  } else if (family === 'tick') {
    filterExpr = `sine=frequency=1480:duration=${dur},highpass=f=700,afade=t=in:st=0:d=0.005,afade=t=out:st=0.03:d=0.18,pan=stereo|c0=c0|c1=c0,volume=-14dB[out]`;
  } else if (family === 'typing') {
    filterExpr = `sine=frequency=1050:duration=${dur},tremolo=f=9.5:d=0.95,highpass=f=450,lowpass=f=2800,afade=t=in:st=0:d=0.02,afade=t=out:st=0.65:d=0.42,pan=stereo|c0=c0|c1=c0,volume=-15dB[out]`;
  } else if (family === 'glitch') {
    filterExpr = `sine=frequency=340:duration=${dur},tremolo=f=18:d=0.9,bandpass=f=900:width_type=h:width=650,afade=t=in:st=0:d=0.01,afade=t=out:st=0.2:d=0.4,pan=stereo|c0=c0|c1=c0,volume=-13dB[out]`;
  } else {
    // whoosh: sculpted warm pink noise air sweep
    filterExpr = `anoisesrc=color=pink:duration=${dur}:sample_rate=48000,bandpass=f=680:width_type=h:width=600,afade=t=in:st=0:d=0.35,afade=t=out:st=0.35:d=0.52,pan=stereo|c0=c0|c1=c0,volume=-13dB[out]`;
  }

  const tmpOut = path.join(os.tmpdir(), `muejam-sfx-${family}-${hash}-${Date.now()}.mp3`);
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
          family,
          'duration-sec': String(dur),
        },
      });
      return {
        url: uploaded.url,
        durationSec: dur,
        reused: uploaded.reused,
        provider: 'synthesized_sfx',
        title: `Synthesized ${family.toUpperCase()} SFX`,
      };
    }
    return {
      url: `data:audio/mpeg;base64,${buffer.toString('base64')}`,
      durationSec: dur,
      reused: false,
      provider: 'synthesized_sfx',
      title: `Synthesized ${family.toUpperCase()} SFX`,
    };
  } finally {
    await fs.unlink(tmpOut).catch(() => {});
  }
}
