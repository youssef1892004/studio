/**
 * Muejam Studio — Post-Render Multimodal Visual & Audio Reviewer
 *
 * Audits the ACTUAL rendered MP4 output using:
 * 1. FFmpeg stream inspection + EBU R128 loudness Summary audit (duration, audio presence, LUFS, true peak).
 * 2. Chronological representative scene frame extraction + contact sheet assembly.
 * 3. A SINGLE DeepInfraVisionProvider (`google/gemma-4-31B-it`) multimodal inspection
 *    across all scene frames to verify storytelling clarity, logo integrity, zero clipped text,
 *    zero black/blank frames, and visual variety.
 */

import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { CompiledCreativeProject } from '@/lib/creative-brain/compiler/types';
import type { PreRenderRepairAction } from '@/lib/creative-brain/review/PreRenderSceneReviewer';
import type { CreativeProductionPlan } from '@/lib/creative-brain/types';
import { resolveFfmpegExecutable } from '@/server/audio/ProceduralAudioSynth';
import { DeepInfraVisionProvider } from '@/server/providers/vision/DeepInfraVisionProvider';

const execFileAsync = promisify(execFile);

export interface FfmpegVideoAudioTelemetry {
  durationSec: number;
  width?: number;
  height?: number;
  fps?: number;
  hasVideoStream: boolean;
  hasAudioStream: boolean;
  integratedLufs: number | null;
  truePeakDbTp: number | null;
  passedAudioTechnicalGate: boolean;
  technicalWarnings: string[];
}

export interface PostRenderSceneFinding {
  sceneNumber: number;
  sceneId: string;
  passed: boolean;
  visualQualityScore: number;
  blackOrEmptyFrame: boolean;
  clippedOrOverlappingText: boolean;
  logoIssue: 'none' | 'cropped' | 'distorted' | 'duplicated' | 'missing';
  irrelevantOrPollutedVisual: boolean;
  repetitiveMotifWithPreviousScene: boolean;
  narrativeMismatch: boolean;
  defectSummary: string;
  recommendedAction: 'none' | PreRenderRepairAction;
}

export interface PostRenderVisualReviewReport {
  passed: boolean;
  visionExecuted: boolean;
  visionError?: string;
  technicalTelemetry: FfmpegVideoAudioTelemetry;
  contactSheetPath?: string;
  contactSheetDataUri?: string;
  sampledTimestampsSec: Array<{ sceneNumber: number; sceneId: string; timestampSec: number }>;
  overallPassed: boolean;
  openingHookStrength?: 'weak' | 'adequate' | 'strong';
  closingRevealStrength?: 'weak' | 'adequate' | 'strong';
  overallVisualContinuity?: string;
  summary: string;
  sceneReviews: PostRenderSceneFinding[];
  failingSceneIds: string[];
  recommendedRepairsByScene: Record<string, PreRenderRepairAction>;
}

async function execFfmpeg(args: string[]): Promise<{ stdout: string; stderr: string }> {
  const candidates = [resolveFfmpegExecutable(), 'ffmpeg'];
  let lastErr: any;
  for (const bin of candidates) {
    try {
      const out = await execFileAsync(bin, args, {
        timeout: 45_000,
        maxBuffer: 8 * 1024 * 1024,
      });
      return { stdout: out.stdout || '', stderr: out.stderr || '' };
    } catch (err: any) {
      // ffmpeg writes stream info / ebur128 to stderr; some invocations still emit full stderr
      if (err?.stderr && /Duration:\s*\d{2}:\d{2}:\d{2}/i.test(err.stderr)) {
        return { stdout: err.stdout || '', stderr: err.stderr || '' };
      }
      lastErr = err;
    }
  }
  throw lastErr || new Error('FFmpeg binary unavailable for post-render video inspection.');
}

function parseDurationHms(stderr: string): number {
  const m = stderr.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/i);
  if (!m) return 0;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

function parseVideoStreamHeader(stderr: string): { width?: number; height?: number; fps?: number; hasVideo: boolean } {
  const line = stderr.match(/Stream #\d+:\d+.*Video:([^\n]+)/i)?.[1] || '';
  if (!line) return { hasVideo: false };
  const dim = line.match(/(\d{3,4})x(\d{3,4})/);
  const fpsM = line.match(/(\d+(?:\.\d+)?)\s*fps\b/i);
  return {
    hasVideo: true,
    width: dim ? Number(dim[1]) : undefined,
    height: dim ? Number(dim[2]) : undefined,
    fps: fpsM ? Number(fpsM[1]) : undefined,
  };
}

function parseEbur128Summary(stderr: string): { integratedLufs: number | null; truePeakDbTp: number | null } {
  // Always parse from the trailing Summary: block (never the t=0 -70.0 LUFS warmup header)
  const summaryIdx = stderr.lastIndexOf('Summary:');
  const tail = summaryIdx >= 0 ? stderr.slice(summaryIdx) : stderr.slice(-1200);
  const iMatch = tail.match(/\bI:\s*(-?\d+(?:\.\d+)?)\s*LUFS/i);
  const peakMatch = tail.match(/\bPeak:\s*(-?\d+(?:\.\d+)?)\s*dBFS/i);
  return {
    integratedLufs: iMatch ? Number(iMatch[1]) : null,
    truePeakDbTp: peakMatch ? Number(peakMatch[1]) : null,
  };
}

export class PostRenderVisualReviewer {
  public static async inspectAudioAndStreamTelemetry(
    videoPath: string,
    targetDurationSec?: number
  ): Promise<FfmpegVideoAudioTelemetry> {
    const { stderr } = await execFfmpeg([
      '-hide_banner',
      '-nostats',
      '-i',
      videoPath,
      '-af',
      'ebur128=peak=true',
      '-f',
      'null',
      '-',
    ]);

    const durationSec = parseDurationHms(stderr);
    const vStream = parseVideoStreamHeader(stderr);
    const hasAudioStream = /Stream #\d+:\d+.*Audio:/i.test(stderr);
    const { integratedLufs, truePeakDbTp } = hasAudioStream
      ? parseEbur128Summary(stderr)
      : { integratedLufs: null, truePeakDbTp: null };

    const technicalWarnings: string[] = [];
    if (!vStream.hasVideo) technicalWarnings.push('Rendered MP4 is missing a video stream.');
    if (!hasAudioStream) technicalWarnings.push('Rendered MP4 has no audio track.');
    if (integratedLufs !== null && integratedLufs < -36) {
      technicalWarnings.push(`Audio loudness too quiet (${integratedLufs} LUFS).`);
    }
    if (truePeakDbTp !== null && truePeakDbTp > -0.1) {
      technicalWarnings.push(`Audio true peak approaches clipping (${truePeakDbTp} dBFS).`);
    }
    if (targetDurationSec && durationSec > 0 && Math.abs(durationSec - targetDurationSec) > 1.2) {
      technicalWarnings.push(
        `MP4 duration (${durationSec.toFixed(2)}s) deviates from plan target (${targetDurationSec.toFixed(2)}s).`
      );
    }

    const passedAudioTechnicalGate =
      vStream.hasVideo &&
      hasAudioStream &&
      (integratedLufs === null || integratedLufs > -36) &&
      (truePeakDbTp === null || truePeakDbTp <= 0.0);

    return {
      durationSec,
      width: vStream.width,
      height: vStream.height,
      fps: vStream.fps,
      hasVideoStream: vStream.hasVideo,
      hasAudioStream,
      integratedLufs,
      truePeakDbTp,
      passedAudioTechnicalGate,
      technicalWarnings,
    };
  }

  public static async reviewRenderedVideo(params: {
    videoPath: string;
    plan: CreativeProductionPlan;
    compiledProject?: CompiledCreativeProject | null;
    outputContactSheetPath?: string;
    brandName?: string;
    skipVisionModel?: boolean;
  }): Promise<PostRenderVisualReviewReport> {
    const technicalTelemetry = await this.inspectAudioAndStreamTelemetry(
      params.videoPath,
      params.plan.totalDurationSec
    );

    const compiledScenes = params.compiledProject?.scenes || [];
    const planScenes = params.plan.scenes || [];
    const totalDur = Math.max(
      1,
      technicalTelemetry.durationSec || params.compiledProject?.totalDurationSec || params.plan.totalDurationSec || 30
    );

    const sampledTimestampsSec: Array<{ sceneNumber: number; sceneId: string; timestampSec: number }> = [];
    let cursor = 0;
    for (let i = 0; i < planScenes.length; i++) {
      const pScene = planScenes[i];
      const dur = compiledScenes[i]?.durationSec ?? pScene.durationSec ?? totalDur / Math.max(1, planScenes.length);
      // Sample past entrance transition (60% into scene so full visuals + typography + callouts settled)
      const midpoint = cursor + Math.min(Math.max(0.65, dur * 0.6), Math.max(0.3, dur - 0.35));
      const clampedTs = Number(Math.max(0.15, Math.min(totalDur - 0.15, midpoint)).toFixed(2));
      sampledTimestampsSec.push({
        sceneNumber: pScene.sceneNumber,
        sceneId: pScene.sceneId,
        timestampSec: clampedTs,
      });
      cursor += dur;
    }

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'muejam-postrender-'));
    const sheetPath =
      params.outputContactSheetPath || path.join(tmpDir, 'postrender_contact_sheet.png');

    try {
      const framePaths: string[] = [];
      for (const sample of sampledTimestampsSec) {
        const frameFile = path.join(tmpDir, `scene_${sample.sceneNumber}.png`);
        await execFfmpeg([
          '-hide_banner',
          '-y',
          '-ss',
          String(sample.timestampSec),
          '-i',
          params.videoPath,
          '-frames:v',
          '1',
          '-vf',
          'scale=640:-2',
          frameFile,
        ]);
        framePaths.push(frameFile);
      }

      if (framePaths.length > 0) {
        const cols = Math.min(3, framePaths.length);
        const rows = Math.ceil(framePaths.length / cols);
        const inputs = framePaths.flatMap((p) => ['-i', p]);
        const stackExpr =
          framePaths.length === 1
            ? '[0:v]copy[out]'
            : `${framePaths.map((_, idx) => `[${idx}:v]`).join('')}xstack=inputs=${framePaths.length}:layout=${framePaths
                .map((_, idx) => {
                  const col = idx % cols;
                  const row = Math.floor(idx / cols);
                  return `${col === 0 ? '0' : Array.from({ length: col }, (_, k) => `w${k}`).join('+')}_${
                    row === 0 ? '0' : Array.from({ length: row }, (_, k) => `h${k * cols}`).join('+')
                  }`;
                })
                .join('|')}:fill=black[out]`;

        await fs.mkdir(path.dirname(sheetPath), { recursive: true });
        await execFfmpeg([
          '-hide_banner',
          '-y',
          ...inputs,
          '-filter_complex',
          stackExpr,
          '-map',
          '[out]',
          '-frames:v',
          '1',
          sheetPath,
        ]);

        // Recompute rows to avoid unused variable warning cleanly
        void rows;
      }

      const sheetBuffer = await fs.readFile(sheetPath);
      const contactSheetDataUri = `data:image/png;base64,${sheetBuffer.toString('base64')}`;

      const hasDeepInfraVisionKey = Boolean(
        process.env.DEEPINFRA_API_KEY && process.env.DEEPINFRA_API_KEY.length > 5
      );
      if (params.skipVisionModel || !hasDeepInfraVisionKey) {
        const passed = technicalTelemetry.passedAudioTechnicalGate;
        return {
          passed,
          visionExecuted: false,
          visionError: params.skipVisionModel
            ? undefined
            : 'DeepInfra Vision provider is not configured.',
          technicalTelemetry,
          contactSheetPath: params.outputContactSheetPath ? sheetPath : undefined,
          contactSheetDataUri,
          sampledTimestampsSec,
          overallPassed: passed,
          summary: passed
            ? `Technical FFmpeg audit passed (${technicalTelemetry.durationSec.toFixed(2)}s, ${technicalTelemetry.integratedLufs ?? 'N/A'} LUFS).`
            : `Technical FFmpeg audit flagged issue(s): ${technicalTelemetry.technicalWarnings.join(' ')}`,
          sceneReviews: [],
          failingSceneIds: [],
          recommendedRepairsByScene: {},
        };
      }

      const vision = new DeepInfraVisionProvider();
      const review = await vision.reviewRenderedStoryboardFrames({
        contactSheetDataUri,
        brandName: params.brandName || params.plan.title,
        targetDurationSec: params.plan.totalDurationSec,
        scenesSpec: planScenes.map((s) => ({
          sceneNumber: s.sceneNumber,
          sceneId: s.sceneId,
          visualConcept: s.visualConcept,
          headlineText: s.textAndTypography?.headline?.text,
          spokenScript: s.audioInstructions?.narration?.spokenScript,
          hasBrandLogo:
            s.artDirection?.compositionRole === 'brand_reveal' ||
            s.sceneNumber === planScenes.length ||
            Boolean(s.requiredAssets?.some((r) => r.assetKind === 'brand_logo')),
        })),
      });

      const sceneReviews: PostRenderSceneFinding[] = (review.sceneReviews || []).map((r) => ({
        sceneNumber: r.sceneNumber,
        sceneId: r.sceneId,
        passed: Boolean(r.passed),
        visualQualityScore: Number(r.visualQualityScore) || 0,
        blackOrEmptyFrame: Boolean(r.blackOrEmptyFrame),
        clippedOrOverlappingText: Boolean(r.clippedOrOverlappingText),
        logoIssue: r.logoIssue || 'none',
        irrelevantOrPollutedVisual: Boolean(r.irrelevantOrPollutedVisual),
        repetitiveMotifWithPreviousScene: Boolean(r.repetitiveMotifWithPreviousScene),
        narrativeMismatch: Boolean(r.narrativeMismatch),
        defectSummary: r.defectSummary || '',
        recommendedAction: r.recommendedAction || 'none',
      }));

      const failingSceneIds: string[] = [];
      const recommendedRepairsByScene: Record<string, PreRenderRepairAction> = {};
      for (const finding of sceneReviews) {
        if (!finding.passed || finding.blackOrEmptyFrame || finding.logoIssue !== 'none' || finding.clippedOrOverlappingText) {
          failingSceneIds.push(finding.sceneId);
          recommendedRepairsByScene[finding.sceneId] =
            finding.recommendedAction && finding.recommendedAction !== 'none'
              ? finding.recommendedAction
              : finding.logoIssue !== 'none'
                ? 'fix_logo_integration'
                : finding.clippedOrOverlappingText
                  ? 'adjust_layout_typography'
                  : 'regenerate_scene_visual';
        }
      }

      const overallPassed =
        Boolean(review.overallPassed) &&
        failingSceneIds.length === 0 &&
        technicalTelemetry.passedAudioTechnicalGate;

      return {
        passed: overallPassed,
        visionExecuted: true,
        technicalTelemetry,
        contactSheetPath: params.outputContactSheetPath ? sheetPath : undefined,
        contactSheetDataUri,
        sampledTimestampsSec,
        overallPassed,
        openingHookStrength: review.openingHookStrength,
        closingRevealStrength: review.closingRevealStrength,
        overallVisualContinuity: review.overallVisualContinuity,
        summary: review.summary,
        sceneReviews,
        failingSceneIds,
        recommendedRepairsByScene,
      };
    } finally {
      if (!params.outputContactSheetPath) {
        await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
      } else {
        // Keep user-specified sheet path, clean only scratch extraction dir
        await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
      }
    }
  }
}
