import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const STOCK_VIDEO_TARGET_WIDTH = 1080;
export const STOCK_VIDEO_TARGET_HEIGHT = 1920;
export const STOCK_VIDEO_TARGET_FPS = 30;
export const STOCK_VIDEO_MAX_DURATION_SEC = 6.0;
export const MAX_STOCK_VIDEO_BYTES = 20 * 1024 * 1024; // 20 MB hard cap after transcode

export class StockVideoTooLargeError extends Error {
  public readonly code = 'STOCK_VIDEO_TOO_LARGE';
  public readonly sizeBytes: number;
  public readonly maxBytes: number;

  constructor(sizeBytes: number, maxBytes: number = MAX_STOCK_VIDEO_BYTES) {
    const mb = (sizeBytes / (1024 * 1024)).toFixed(2);
    const maxMb = (maxBytes / (1024 * 1024)).toFixed(0);
    super(`Stock video exceeds ${maxMb} MB limit after 1080 vertical transcode (${mb} MB).`);
    this.name = 'StockVideoTooLargeError';
    this.sizeBytes = sizeBytes;
    this.maxBytes = maxBytes;
  }
}

export interface TranscodedStockVideoResult {
  readonly buffer: Buffer;
  readonly mimeType: 'video/mp4';
  readonly width: number;
  readonly height: number;
  readonly sizeBytes: number;
  readonly inputSizeBytes: number;
  readonly crfUsed: number;
  readonly sha256: string;
}

export type StockVideoTranscoderFn = (params: {
  buffer: Buffer;
  maxDurationSec?: number;
  width?: number;
  height?: number;
}) => Promise<TranscodedStockVideoResult>;

let testTranscoderOverride: StockVideoTranscoderFn | null = null;

export function setStockVideoTranscoderForTests(fn: StockVideoTranscoderFn | null): void {
  testTranscoderOverride = fn;
}

export function resolveStockFfmpegBinary(): string {
  const envBin = (process.env.FFMPEG_PATH || '').trim();
  if (envBin && fs.existsSync(envBin)) return envBin;

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const staticBin = require('ffmpeg-static');
    if (typeof staticBin === 'string' && staticBin && fs.existsSync(staticBin)) {
      return staticBin;
    }
  } catch {}

  const localStatic = path.join(
    process.cwd(),
    'node_modules',
    'ffmpeg-static',
    process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
  );
  if (fs.existsSync(localStatic)) return localStatic;

  return 'ffmpeg';
}

async function runFfmpegTranscode(params: {
  inputPath: string;
  outputPath: string;
  width: number;
  height: number;
  fps: number;
  maxDurationSec: number;
  crf: number;
  maxRateMbps?: number;
}): Promise<void> {
  const ffmpegBin = resolveStockFfmpegBinary();
  const vf = `scale=${params.width}:${params.height}:force_original_aspect_ratio=increase,crop=${params.width}:${params.height},setsar=1`;
  const args = [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    params.inputPath,
    '-t',
    params.maxDurationSec.toFixed(2),
    '-vf',
    vf,
    '-r',
    String(params.fps),
    '-an',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-pix_fmt',
    'yuv420p',
    '-crf',
    String(params.crf),
    ...(params.maxRateMbps
      ? [
          '-maxrate',
          `${params.maxRateMbps}M`,
          '-bufsize',
          `${params.maxRateMbps * 2}M`,
        ]
      : []),
    '-movflags',
    '+faststart',
    params.outputPath,
  ];

  await execFileAsync(ffmpegBin, args, {
    timeout: 90_000,
    maxBuffer: 8 * 1024 * 1024,
  });
}

/**
 * Transcodes every ingested stock video to 1080×1920 vertical H.264 MP4 (muted, faststart, <= 6s)
 * and rejects any output file larger than 20 MB after transcode.
 */
export async function transcodeStockVideoTo1080Vertical(params: {
  buffer: Buffer;
  maxDurationSec?: number;
  width?: number;
  height?: number;
  fps?: number;
  maxBytes?: number;
}): Promise<TranscodedStockVideoResult> {
  if (testTranscoderOverride) {
    const mocked = await testTranscoderOverride(params);
    const limit = params.maxBytes ?? MAX_STOCK_VIDEO_BYTES;
    if (mocked.sizeBytes > limit || mocked.buffer.byteLength > limit) {
      throw new StockVideoTooLargeError(Math.max(mocked.sizeBytes, mocked.buffer.byteLength), limit);
    }
    return mocked;
  }

  const inputBuf = params.buffer;
  if (!inputBuf || inputBuf.byteLength < 64) {
    throw new Error('Cannot transcode empty or invalid stock video buffer.');
  }

  const width = params.width ?? STOCK_VIDEO_TARGET_WIDTH;
  const height = params.height ?? STOCK_VIDEO_TARGET_HEIGHT;
  const fps = params.fps ?? STOCK_VIDEO_TARGET_FPS;
  const maxDurationSec = Math.max(0.5, Math.min(STOCK_VIDEO_MAX_DURATION_SEC, params.maxDurationSec ?? STOCK_VIDEO_MAX_DURATION_SEC));
  const maxBytes = params.maxBytes ?? MAX_STOCK_VIDEO_BYTES;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'muejam-stock-transcode-'));
  const inputPath = path.join(tmpDir, 'input.bin');
  const outputPath = path.join(tmpDir, 'output_1080v.mp4');

  try {
    fs.writeFileSync(inputPath, inputBuf);

    // Pass 1: clean quality (CRF 24)
    let crfUsed = 24;
    await runFfmpegTranscode({
      inputPath,
      outputPath,
      width,
      height,
      fps,
      maxDurationSec,
      crf: crfUsed,
    });
    let outBuf = fs.readFileSync(outputPath);

    // Pass 2: tighter bitrate cap if Pass 1 exceeded the 20 MB cap
    if (outBuf.byteLength > maxBytes) {
      crfUsed = 28;
      await runFfmpegTranscode({
        inputPath,
        outputPath,
        width,
        height,
        fps,
        maxDurationSec,
        crf: crfUsed,
        maxRateMbps: 6,
      });
      outBuf = fs.readFileSync(outputPath);
    }

    if (outBuf.byteLength > maxBytes) {
      throw new StockVideoTooLargeError(outBuf.byteLength, maxBytes);
    }

    return {
      buffer: outBuf,
      mimeType: 'video/mp4',
      width,
      height,
      sizeBytes: outBuf.byteLength,
      inputSizeBytes: inputBuf.byteLength,
      crfUsed,
      sha256: crypto.createHash('sha256').update(outBuf).digest('hex'),
    };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
}
