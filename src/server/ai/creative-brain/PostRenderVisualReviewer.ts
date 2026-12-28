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
import type { CreativePlanContract } from '@/lib/creative-plan-contract';
import type { PacingAllocationConfig } from '@/lib/creative-brain/pacing-engine';
import {
  buildApprovedTextRepairProposal,
  buildDeterministicAudioFindings,
  buildDeterministicBlackFrameFinding,
  buildDeterministicEndingDurationFinding,
  buildDeterministicMetadataLeakFindings,
  buildDeterministicStaticSceneFinding,
  buildDeterministicTransitionDefectFinding,
  localizePostRenderFinding,
  type PostRenderAudioSummary,
  type PostRenderFinding,
  type PostRenderFrameEvidence,
  type PostRenderReviewResult,
  type PostRenderRepairProposal,
} from '@/lib/post-render-quality';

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
  legibility?: {
    mustReadElement?: string;
    legible: boolean;
    subjectPercentOfHeight: number;
  };
  reframe?: {
    focusRegion: { x: number; y: number; width: number; height: number };
    suggestedMove?: 'push_in' | 'pan_lr' | 'pan_rl' | 'pull_out' | 'hold';
  };
  defectSummary: string;
  recommendedAction: 'none' | PreRenderRepairAction;
}

export interface PostRenderVisualReviewReport {
  passed: boolean;
  visionExecuted: boolean;
  visionError?: string;
  visionUsage?: {
    calls: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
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
  recommendedReframesByScene?: Record<
    string,
    {
      focusRegion: { x: number; y: number; width: number; height: number };
      suggestedMove?: 'push_in' | 'pan_lr' | 'pan_rl' | 'pull_out' | 'hold';
      readableElement?: string;
    }
  >;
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
  /** Reviews frames sampled from the exact browser-exported Blob. */
  public static async reviewFrameSamples(params: {
    contactSheetDataUri: string;
    durationSec?: number;
    samples: Array<PostRenderFrameEvidence & { sceneId: string | null }>;
    contract?: CreativePlanContract;
    timelineItems?: Array<{
      id: string;
      type: string;
      locked?: boolean;
      visible?: boolean;
      hidden?: boolean;
      start?: number;
      duration?: number;
      content?: string;
      sceneId?: string;
      textStyle?: { fontSize?: number };
      motionGraphics?: any;
      opacity?: number;
      trimStart?: number;
      trimEnd?: number;
    }>;
    audioSummary?: PostRenderAudioSummary | null;
    pacingConfig?: Partial<PacingAllocationConfig>;
    language?: string;
    direction?: 'rtl' | 'ltr';
    skipVisionModel?: boolean;
    visionProvider?: Pick<DeepInfraVisionProvider, 'reviewRenderedStoryboardFrames'>;
    attempts?: number;
    maxAttempts?: number;
    triedFindingIds?: string[];
    coverageComplete?: boolean;
    omittedSceneIds?: string[];
  }): Promise<PostRenderReviewResult> {
    const attempts = Math.max(0, Math.min(2, Math.floor(params.attempts || 0)));
    const maxAttempts = Math.max(0, Math.min(2, Math.floor(params.maxAttempts ?? 2)));
    const findings: PostRenderFinding[] = [];
    const pushFindingUnique = (finding: PostRenderFinding | null | undefined) => {
      if (!finding) return;
      if (
        !findings.some(
          (existing) =>
            existing.findingId === finding.findingId ||
            (existing.category === finding.category &&
              existing.sceneId === finding.sceneId &&
              Math.abs(existing.timestampSec - finding.timestampSec) < 0.05)
        )
      ) {
        findings.push(finding);
      }
    };

    const mappedSceneIds = (params.contract?.scenes || [])
      .filter((scene) => scene.timelineMapping?.items.length)
      .map((scene) => scene.sceneId);
    const sampledSceneIds = new Set(params.samples.map((sample) => sample.sceneId).filter((id): id is string => Boolean(id)));
    const coverageComplete = params.coverageComplete ?? (mappedSceneIds.length > 0 && mappedSceneIds.every((id) => sampledSceneIds.has(id)));
    const omittedSceneIds = params.omittedSceneIds || mappedSceneIds.filter((id) => !sampledSceneIds.has(id));

    // 1. Deterministic black-frame & opening-frame checks
    for (const sample of params.samples) {
      pushFindingUnique(buildDeterministicBlackFrameFinding(sample, params.contract));
    }

    // 2. Deterministic static-scene checks on paired static_start / static_end samples
    const staticStarts = new Map<string, PostRenderFrameEvidence & { sceneId: string | null }>();
    const staticEnds = new Map<string, PostRenderFrameEvidence & { sceneId: string | null }>();
    const transBefore = new Map<string, PostRenderFrameEvidence & { sceneId: string | null }>();
    const transAfter = new Map<string, PostRenderFrameEvidence & { sceneId: string | null }>();
    for (const sample of params.samples) {
      if (sample.pairId && sample.sampleRole === 'static_start') staticStarts.set(sample.pairId, sample);
      if (sample.pairId && sample.sampleRole === 'static_end') staticEnds.set(sample.pairId, sample);
      if (sample.pairId && sample.sampleRole === 'transition_before') transBefore.set(sample.pairId, sample);
      if (sample.pairId && sample.sampleRole === 'transition_after') transAfter.set(sample.pairId, sample);
    }

    for (const [pairId, startSample] of staticStarts.entries()) {
      const endSample = staticEnds.get(pairId);
      if (!endSample) continue;
      const mappedScene = startSample.sceneId
        ? params.contract?.scenes.find((s) => s.sceneId === startSample.sceneId)
        : undefined;
      const mappedDur = mappedScene?.timelineMapping?.items?.reduce(
        (max, item) => Math.max(max, item.durationSec),
        0
      );
      const sceneDur = mappedDur && mappedDur > 0 ? mappedDur : endSample.timestampSec - startSample.timestampSec + 0.8;
      pushFindingUnique(
        buildDeterministicStaticSceneFinding({
          startSample,
          endSample,
          sceneId: startSample.sceneId,
          sceneDurationSec: sceneDur,
          contract: params.contract,
        })
      );
    }

    // 3. Deterministic transition-boundary checks (dip to black / frozen cut)
    for (const [pairId, beforeSample] of transBefore.entries()) {
      const afterSample = transAfter.get(pairId);
      if (!afterSample) continue;
      pushFindingUnique(
        buildDeterministicTransitionDefectFinding({
          beforeSample,
          afterSample,
          fromSceneId: beforeSample.sceneId,
          toSceneId: afterSample.sceneId,
          contract: params.contract,
        })
      );
    }

    // 4. Deterministic audio alignment & trailing silence checks
    const contractDurationSec = (params.contract?.scenes || []).reduce((maxEnd, sc) => {
      const itemsEnd = (sc.timelineMapping?.items || []).reduce(
        (m, it) => Math.max(m, it.startSec + it.durationSec),
        0
      );
      return Math.max(maxEnd, itemsEnd);
    }, 0);
    const effectiveTotalDurationSec = Number(
      params.durationSec ||
        params.audioSummary?.durationSec ||
        contractDurationSec ||
        0
    );
    if (params.audioSummary && effectiveTotalDurationSec > 0) {
      for (const audioFinding of buildDeterministicAudioFindings({
        audioSummary: params.audioSummary,
        totalDurationSec: effectiveTotalDurationSec,
        contract: params.contract,
        samples: params.samples,
      })) {
        pushFindingUnique(audioFinding);
      }
    }

    // 5. Deterministic format-aware ending/CTA duration check via resolvePacingProfile
    if (params.contract?.scenes?.length && effectiveTotalDurationSec > 0) {
      const lastScene = params.contract.scenes[params.contract.scenes.length - 1];
      const mappedItems = lastScene?.timelineMapping?.items || [];
      if (lastScene && mappedItems.length > 0) {
        const closingStart = Math.min(...mappedItems.map((i) => i.startSec));
        const closingEnd = Math.max(...mappedItems.map((i) => i.startSec + i.durationSec));
        const closingDur = Number(Math.max(0, closingEnd - closingStart).toFixed(3));
        const closingSample =
          params.samples.find((s) => s.sampleRole === 'closing') ||
          params.samples.find((s) => s.sceneId === lastScene.sceneId);
        const closingVoItem = (params.timelineItems || []).find(
          (i) => i.type === 'voice' && i.sceneId === lastScene.sceneId && (i.duration ?? 0) > 0
        );
        const inferredAspectRatio = (() => {
          const refSample = params.samples.find((s) => s.width && s.height);
          if (refSample?.width && refSample?.height) {
            return refSample.width < refSample.height ? '9:16' : '16:9';
          }
          return (params.contract as any)?.aspectRatio || '16:9';
        })();
        pushFindingUnique(
          buildDeterministicEndingDurationFinding({
            closingSceneId: lastScene.sceneId,
            closingSceneStartSec: closingStart,
            closingSceneDurationSec: closingDur,
            closingVoiceoverDurationSec: closingVoItem?.duration,
            pacingConfig: {
              totalDurationSec: effectiveTotalDurationSec,
              aspectRatio: params.pacingConfig?.aspectRatio || inferredAspectRatio,
              platform: params.pacingConfig?.platform || (params.contract as any)?.platform,
              creativeIntent:
                params.pacingConfig?.creativeIntent ||
                params.contract.direction?.creativeIntent ||
                (params.contract as any)?.creativeIntent ||
                undefined,
              language: params.pacingConfig?.language || params.language || (params.contract as any)?.language,
              hasVoiceover: params.pacingConfig?.hasVoiceover ?? Boolean(closingVoItem),
            },
            closingSample,
            contract: params.contract,
          })
        );
      }
    }

    // 6. Deterministic metadata leak check via copy-sanitizer
    if (Array.isArray(params.timelineItems) && params.timelineItems.length > 0) {
      for (const leakFinding of buildDeterministicMetadataLeakFindings({
        timelineItems: params.timelineItems as any,
        contract: params.contract,
        language: params.language || (params.contract as any)?.language,
        direction: params.direction,
        samples: params.samples,
      })) {
        pushFindingUnique(leakFinding);
      }
    }

    const hasVision = !params.skipVisionModel && Boolean(
      params.visionProvider || (process.env.DEEPINFRA_API_KEY && process.env.DEEPINFRA_API_KEY.length > 5)
    );
    let reason: string | undefined;
    let visionCompleted = false;
    if (hasVision && params.samples.length) {
      try {
        const provider = params.visionProvider || new DeepInfraVisionProvider();
        const sceneSampleCounts = new Map<string, number>();
        for (const sample of params.samples) {
          if (sample.sceneId) sceneSampleCounts.set(sample.sceneId, (sceneSampleCounts.get(sample.sceneId) || 0) + 1);
        }
        const sceneSpecs = params.samples.map((sample, index) => {
          const scene = sample.sceneId
            ? params.contract?.scenes.find((entry) => entry.sceneId === sample.sceneId)
            : undefined;
          const sourceSceneId = scene?.sceneId || null;
          const specSceneId = sourceSceneId && sceneSampleCounts.get(sourceSceneId) === 1
            ? sourceSceneId
            : `${sourceSceneId || 'unmapped'}__${sample.frameId}`;
          return {
            sceneNumber: index + 1,
            sceneId: specSceneId,
            sourceSceneId,
            visualConcept: scene?.visualConcept || `Rendered frame at ${sample.timestampSec.toFixed(2)} seconds; no reliable scene instruction is mapped.`,
            headlineText: undefined,
            spokenScript: scene?.coreMessage || undefined,
            hasBrandLogo: Boolean(scene?.assetDecisionIds.some((id) => /logo|brand/i.test(id))),
            timestampSec: sample.timestampSec,
          };
        });
        const vision = await provider.reviewRenderedStoryboardFrames({
          contactSheetDataUri: params.contactSheetDataUri,
          targetDurationSec: params.durationSec,
          scenesSpec: sceneSpecs,
        });
        visionCompleted = Array.isArray(vision.sceneReviews) && vision.sceneReviews.length > 0;
        if (!visionCompleted) reason = 'vision_returned_no_scene_reviews';
        const allowed = new Map(sceneSpecs.map((spec, index) => [spec.sceneId, { sample: params.samples[index], spec }]));
        for (const review of vision.sceneReviews || []) {
          const context = allowed.get(review.sceneId);
          if (!context) continue;
          const { sample, spec } = context;
          const categories: Array<{ active: boolean; category: PostRenderFinding['category']; severity: PostRenderFinding['severity']; explanation: string; observed: boolean }> = [
            { active: review.blackOrEmptyFrame, category: 'black_frame', severity: 'critical', explanation: review.defectSummary || 'Rendered frame appears black or empty.', observed: true },
            { active: review.clippedOrOverlappingText, category: 'text_clipping', severity: 'high', explanation: review.defectSummary || 'Rendered text is clipped or overlaps other content.', observed: true },
            { active: review.logoIssue !== 'none', category: 'logo_issue', severity: 'high', explanation: `${review.logoIssue} logo issue: ${review.defectSummary || 'logo differs from the scene instruction.'}`, observed: true },
            { active: review.irrelevantOrPollutedVisual, category: 'visual_mismatch', severity: 'medium', explanation: review.defectSummary || 'Rendered visual conflicts with the scene instruction.', observed: true },
            { active: review.narrativeMismatch, category: 'visual_mismatch', severity: 'medium', explanation: review.defectSummary || 'Rendered frame does not clearly match its scene instruction.', observed: true },
            { active: review.repetitiveMotifWithPreviousScene, category: 'repetitive_visuals', severity: 'medium', explanation: review.defectSummary || 'Adjacent scenes repeat a visual motif or framing.', observed: true },
          ];
          for (const item of categories) {
            if (!item.active) continue;
            const finding = localizePostRenderFinding({
              category: item.category,
              severity: item.severity,
              explanation: item.explanation,
              confidence: Math.max(0.5, Math.min(0.95, (Number(review.visualQualityScore) || 5) / 10)),
              sample,
              contract: params.contract,
              sceneId: spec.sourceSceneId,
              observedDefect: item.observed,
            });
            if (!findings.some((existing) =>
              existing.findingId === finding.findingId ||
              (existing.category === finding.category && existing.sceneId === finding.sceneId && Math.abs(existing.timestampSec - finding.timestampSec) < 0.02)
            )) findings.push(finding);
          }
        }
      } catch (error: any) {
        reason = error?.message || 'vision_review_failed';
      }
    } else {
      reason = params.skipVisionModel ? 'vision_review_disabled' : 'vision_provider_unavailable';
    }

    const tried = new Set(params.triedFindingIds || []);
    const repairProposals: PostRenderRepairProposal[] = findings
      .filter((finding) => !tried.has(finding.findingId))
      .map((finding) => buildApprovedTextRepairProposal(finding, (params.timelineItems || []) as any))
      .filter((proposal): proposal is PostRenderRepairProposal => Boolean(proposal));
    if (visionCompleted && !coverageComplete && !reason) reason = mappedSceneIds.length ? 'bounded_sample_omitted_scenes' : 'no_reliable_scene_mapping';
    const status: PostRenderReviewResult['status'] = visionCompleted && coverageComplete ? 'reviewed' : 'partial';
    return {
      status,
      reason,
      visionExecuted: visionCompleted,
      findings,
      repairProposals: attempts >= maxAttempts ? [] : repairProposals.slice(0, maxAttempts - attempts),
      omittedSceneIds,
      attempts,
      maxAttempts,
      audioSummary: params.audioSummary ?? null,
    };
  }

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
    if (integratedLufs !== null && integratedLufs < -28) {
      technicalWarnings.push(`Audio loudness too quiet (${integratedLufs} LUFS; minimum gate -28 LUFS).`);
    } else if (integratedLufs !== null && (integratedLufs < -20.5 || integratedLufs > -12.0)) {
      technicalWarnings.push(
        `Audio mix loudness (${integratedLufs} LUFS) outside ideal -14 to -20 LUFS range (target -16 LUFS).`
      );
    }
    if (truePeakDbTp !== null && truePeakDbTp > -0.5) {
      technicalWarnings.push(`Audio true peak approaches clipping (${truePeakDbTp} dBFS; limit -0.5 dBTP).`);
    }
    const durationOutOfRange = Boolean(
      targetDurationSec && durationSec > 0 && Math.abs(durationSec - targetDurationSec) > 1.0
    );
    if (durationOutOfRange && targetDurationSec) {
      technicalWarnings.push(
        `MP4 duration (${durationSec.toFixed(2)}s) deviates from requested target (${targetDurationSec.toFixed(2)}s) by ${Math.abs(durationSec - targetDurationSec).toFixed(2)}s.`
      );
    }

    const passedAudioTechnicalGate =
      vStream.hasVideo &&
      hasAudioStream &&
      !durationOutOfRange &&
      (integratedLufs === null || integratedLufs >= -28) &&
      (truePeakDbTp === null || truePeakDbTp <= -0.5);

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
    requestedDurationSec?: number;
    outputContactSheetPath?: string;
    brandName?: string;
    skipVisionModel?: boolean;
  }): Promise<PostRenderVisualReviewReport> {
    const targetDurationSec = Number(
      params.requestedDurationSec ??
        params.compiledProject?.requestedDurationSec ??
        params.plan.requestedDurationSec ??
        params.plan.totalDurationSec ??
        30
    );
    const technicalTelemetry = await this.inspectAudioAndStreamTelemetry(
      params.videoPath,
      targetDurationSec
    );

    const compiledScenes = params.compiledProject?.scenes || [];
    const planScenes = params.plan.scenes || [];
    const totalDur = Math.max(
      1,
      technicalTelemetry.durationSec || params.compiledProject?.totalDurationSec || params.plan.totalDurationSec || 30
    );

    const sampledTimestampsSec: Array<{ sceneNumber: number; sceneId: string; timestampSec: number }> = [];
    if (planScenes.length > 0) {
      sampledTimestampsSec.push({
        sceneNumber: planScenes[0].sceneNumber,
        sceneId: planScenes[0].sceneId,
        timestampSec: Number(Math.min(0.04, Math.max(0.01, totalDur * 0.02)).toFixed(2)),
      });
    }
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
        targetDurationSec,
        scenesSpec: planScenes.map((s) => ({
          sceneNumber: s.sceneNumber,
          sceneId: s.sceneId,
          visualConcept: s.visualConcept,
          headlineText: s.textAndTypography?.headline?.text,
          spokenScript: s.audioInstructions?.narration?.spokenScript,
          mustReadElement:
            s.screenshotPlan?.readableElement || s.artDirection?.focalSubject || undefined,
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
        ...(r.legibility ? { legibility: r.legibility } : {}),
        ...(r.reframe ? { reframe: r.reframe } : {}),
        defectSummary: r.defectSummary || '',
        recommendedAction: r.recommendedAction || 'none',
      }));

      const failingSceneIds: string[] = [];
      const recommendedRepairsByScene: Record<string, PreRenderRepairAction> = {};
      const recommendedReframesByScene: NonNullable<PostRenderVisualReviewReport['recommendedReframesByScene']> = {};
      for (const finding of sceneReviews) {
        const defectText = finding.defectSummary || '';
        const failedLegibility = Boolean(
          finding.legibility &&
            (!finding.legibility.legible ||
              (Number.isFinite(finding.legibility.subjectPercentOfHeight) &&
                finding.legibility.subjectPercentOfHeight < 38))
        );
        const hasBakedInPollution =
          finding.irrelevantOrPollutedVisual ||
          finding.blackOrEmptyFrame ||
          /hallucinat|gibberish|lorem|baked.?in|placeholder|blurred text|illegible|visual pollution|corrupt/i.test(
            defectText
          );
        if (failedLegibility && !hasBakedInPollution) {
          finding.recommendedAction = 'reframe_shot';
        } else if (hasBakedInPollution && finding.recommendedAction !== 'regenerate_scene_visual') {
          finding.recommendedAction = 'regenerate_scene_visual';
        }
        if (
          !finding.passed ||
          finding.blackOrEmptyFrame ||
          finding.logoIssue !== 'none' ||
          finding.clippedOrOverlappingText ||
          finding.irrelevantOrPollutedVisual ||
          failedLegibility ||
          hasBakedInPollution
        ) {
          finding.passed = false;
          failingSceneIds.push(finding.sceneId);
          recommendedRepairsByScene[finding.sceneId] =
            failedLegibility && !hasBakedInPollution
              ? 'reframe_shot'
              : hasBakedInPollution
                ? 'regenerate_scene_visual'
                : finding.recommendedAction && finding.recommendedAction !== 'none'
                  ? finding.recommendedAction
                  : finding.logoIssue !== 'none'
                    ? 'fix_logo_integration'
                    : finding.clippedOrOverlappingText
                      ? 'adjust_layout_typography'
                      : 'regenerate_scene_visual';
          if (recommendedRepairsByScene[finding.sceneId] === 'reframe_shot') {
            recommendedReframesByScene[finding.sceneId] = {
              focusRegion: finding.reframe?.focusRegion || { x: 12, y: 15, width: 76, height: 60 },
              suggestedMove: finding.reframe?.suggestedMove || 'push_in',
              readableElement: finding.legibility?.mustReadElement,
            };
          }
        }
      }

      const overallPassed =
        Boolean(review.overallPassed) &&
        failingSceneIds.length === 0 &&
        technicalTelemetry.passedAudioTechnicalGate;

      return {
        passed: overallPassed,
        visionExecuted: true,
        visionUsage: vision.getUsageStats(),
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
        ...(Object.keys(recommendedReframesByScene).length > 0 ? { recommendedReframesByScene } : {}),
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
