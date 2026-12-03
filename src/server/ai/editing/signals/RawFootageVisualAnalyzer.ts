import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { parseS3Reference, streamS3ObjectToFile } from '@/lib/s3-server';
import { resolveFfmpegExecutable } from '@/server/audio/ProceduralAudioSynth';
import { DeepInfraVisionProvider } from '@/server/providers/vision/DeepInfraVisionProvider';

const execFileAsync = promisify(execFile);
const MAX_SOURCES = 8;
const MAX_SOURCE_BYTES = 512 * 1024 * 1024;

export interface RawFootageObservation {
  id: string;
  assetId: string;
  sourceUrl: string;
  sourceTime: number;
  timestampBasis: 'ffmpeg_seek_target';
  timelineTime: number;
  description: string;
  objects: string[];
  tags: string[];
  confidence: number;
}

export interface RawFootageAnalysis {
  status: 'analyzed' | 'transcript_only' | 'disabled';
  reason?: string;
  observations: RawFootageObservation[];
}

type VisionAnalyzer = Pick<DeepInfraVisionProvider, 'analyzeImage'>;
type FrameExtractor = (filePath: string, at: number) => Promise<Buffer>;

export async function extractVideoFrame(filePath: string, at: number): Promise<Buffer> {
  const output = path.join(path.dirname(filePath), `frame-${crypto.randomBytes(6).toString('hex')}.jpg`);
  try {
    await execFileAsync(resolveFfmpegExecutable(), [
      '-hide_banner', '-loglevel', 'error', '-ss', String(Math.max(0, at)), '-i', filePath,
      '-frames:v', '1', '-vf', 'scale=512:512:force_original_aspect_ratio=decrease',
      '-q:v', '4', '-y', output,
    ], { timeout: 20_000, maxBuffer: 1024 * 1024 });
    const frame = await fs.readFile(output);
    if (!frame.length || frame.length > 8 * 1024 * 1024) throw new Error('Invalid or oversized extracted frame.');
    return frame;
  } finally {
    await fs.rm(output, { force: true }).catch(() => undefined);
  }
}

function getVideoSources(project: any, items: any[]): any[] {
  const layers = Array.isArray(project?.blocks_json?.layers) ? project.blocks_json.layers : [];
  const sources = [...layers, ...items].filter((item) => {
    const type = String(item?.type || 'video').toLowerCase();
    return type === 'video' && Number(item?.duration) > 0 && Boolean(item?.url || item?.src || item?.source || item?.content);
  });
  const seen = new Set<string>();
  return sources.filter((item) => {
    const url = item.url || item.src || item.source || item.content;
    if (typeof url !== 'string' || seen.has(url)) return false;
    seen.add(url);
    return true;
  }).slice(0, MAX_SOURCES);
}

export class RawFootageVisualAnalyzer {
  public static async analyze(params: {
    project: any;
    videoTrackItems?: any[];
    transcriptText?: string;
    enabled?: boolean;
    vision?: VisionAnalyzer;
    extractFrame?: FrameExtractor;
    sourceDownloader?: (url: string, destinationPath: string) => Promise<void>;
  }): Promise<RawFootageAnalysis> {
    if (!params.enabled) return { status: 'disabled', observations: [] };
    if (!process.env.DEEPINFRA_API_KEY && !params.vision) {
      return { status: 'transcript_only', reason: 'vision_provider_unconfigured', observations: [] };
    }
    const sources = getVideoSources(params.project, params.videoTrackItems || []);
    if (!sources.length) return { status: 'transcript_only', reason: 'no_video_sources', observations: [] };

    const vision = params.vision || new DeepInfraVisionProvider();
    const extractFrame = params.extractFrame || extractVideoFrame;
    const observations: RawFootageObservation[] = [];
    const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'muejam-raw-frames-'));
    try {
      for (let index = 0; index < sources.length; index++) {
        const source = sources[index];
        const url = source.url || source.src || source.source || source.content;
        const s3 = parseS3Reference(url);
        if (!s3?.key) continue;
        const timelineStart = Number(source.start ?? source.startTime ?? 0);
        const timelineDuration = Number(source.duration);
        const sourceOffset = Number(source.mediaStartOffset ?? source.trimStart ?? 0);
        // One midpoint sample per visible source clip, capped to eight clips.
        const sampleDelta = Math.min(timelineDuration / 2, 2);
        const sourceTime = Math.max(0, sourceOffset + sampleDelta);
        const filePath = path.join(workDir, `source-${index}.media`);
        if (params.sourceDownloader) {
          await params.sourceDownloader(url, filePath);
        } else {
          await streamS3ObjectToFile({ key: s3.key, bucketName: s3.bucket, destinationPath: filePath, maxBytes: MAX_SOURCE_BYTES });
        }
        const frame = await extractFrame(filePath, sourceTime);
        const contentHash = crypto.createHash('sha256').update(frame).digest('hex');
        if (observations.some((observation) => observation.id === contentHash)) continue;
        const result = await vision.analyzeImage({
          imageData: frame.toString('base64'),
          assetName: String(source.name || source.title || `Source clip ${index + 1}`),
          scriptContext: params.transcriptText?.slice(0, 800),
        });
        observations.push({
          id: contentHash,
          assetId: String(source.id || s3.key),
          sourceUrl: url,
          sourceTime: Number(sourceTime.toFixed(3)),
          timestampBasis: 'ffmpeg_seek_target',
          timelineTime: Number((timelineStart + sampleDelta).toFixed(3)),
          description: result.description,
          objects: result.objects.slice(0, 8),
          tags: result.semanticTags.slice(0, 8),
          confidence: result.confidence,
        });
      }
    } catch (error: any) {
      return observations.length
        ? { status: 'analyzed', reason: `partial_visual_analysis:${error?.message || 'visual_analysis_failed'}`, observations }
        : { status: 'transcript_only', reason: error?.message || 'visual_analysis_failed', observations: [] };
    } finally {
      await fs.rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    }
    return observations.length
      ? { status: 'analyzed', observations }
      : { status: 'transcript_only', reason: 'no_supported_s3_video_sources', observations: [] };
  }
}
