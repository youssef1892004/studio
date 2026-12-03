/**
 * Muejam Studio — Durable Studio AI Director Job Processor (P1-C)
 *
 * Executes `job_type = 'studio_director_generation'` jobs inside the durable
 * `CreationJobRunner` + `Voice_Studio.creation_production_jobs` queue infrastructure
 * while preserving specialized `SceneDirectorService` + `DirectorProjectBuilder` logic
 * and exact `AIGenerationJob` response contracts expected by `useAIGenerationCenter.ts`.
 */

import {
  SceneDirectorCheckpointState,
  DirectorProviderUsageEvent,
  SceneDirectorService,
  GeneratedDirectorPlan,
} from './SceneDirectorService';
import {
  BuiltDirectorProjectResult,
  DirectorProjectBuilder,
} from '@/lib/director/director-project-builder';
import { defaultMaleArabicVoice } from '@/lib/director/voice-profiles';
import type {
  AIGenerationJob,
  AIGenerationJobConfig,
  AIGenerationJobResult,
  AIGenerationJobStage,
  AIGenerationJobStatus,
  AIGenerationOutput,
} from '@/lib/director/ai-generation-jobs-db';
import type {
  CreationJobStep,
  CreationJobStepKey,
  CreationProductionJobRecord,
} from '@/lib/types';
import {
  persistClassicDirectorProjectBlocksAtomic,
  updateCreationJobProgress,
} from '@/server/creation-chat/creation-jobs-db';

function nowIso(): string {
  return new Date().toISOString();
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const err = new Error('JOB_CANCELLED');
    (err as any).code = 'CANCELLED';
    err.name = 'AbortError';
    throw err;
  }
}

function markStepsState(
  steps: CreationJobStep[],
  key: CreationJobStepKey,
  status: CreationJobStep['status'],
  extra?: Partial<CreationJobStep>
): CreationJobStep[] {
  const ts = nowIso();
  return steps.map((s) => {
    if (s.key !== key) return s;
    return {
      ...s,
      status,
      ...(status === 'running' ? { startedAt: s.startedAt || ts } : {}),
      ...(status === 'completed' || status === 'failed'
        ? {
            startedAt: s.startedAt || ts,
            endedAt: ts,
            ...(status === 'completed' ? { progressPercent: 100 } : {}),
          }
        : {}),
      ...(extra || {}),
    };
  });
}

export function normalizeDirectorJobConfig(raw: Record<string, any> | undefined | null): AIGenerationJobConfig {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    targetDuration: src.targetDuration ? Number(src.targetDuration) : 30,
    aspectRatio: src.aspectRatio || '16:9',
    stylePreset: src.stylePreset || 'cinematic',
    language: src.language || 'auto',
    voiceId: src.voiceId,
    voiceName: src.voiceName,
    generateNarrationAudio: src.generateNarrationAudio !== false,
    includeStockMedia: src.includeStockMedia !== false,
    brandAssets: Array.isArray(src.brandAssets) ? src.brandAssets : undefined,
    generateVisualFallbacks: src.generateVisualFallbacks !== false,
    backgroundMusicUrl: src.backgroundMusicUrl,
    backgroundMusicName: src.backgroundMusicName,
    referenceStyleProfile: src.referenceStyleProfile,
    referenceStyleStrength: src.referenceStyleStrength,
    enableReferenceStyling: src.enableReferenceStyling,
    autoBuildTimeline: Boolean(src.autoBuildTimeline),
  };
}

function buildOutputsFromPlan(params: {
  jobId: string;
  projectId: string;
  plan: GeneratedDirectorPlan;
  config: AIGenerationJobConfig;
  createdAt: string;
}): { outputs: AIGenerationOutput[]; voiceoverUrls: string[] } {
  const { jobId, projectId, plan, config, createdAt } = params;
  const outputs: AIGenerationOutput[] = [];
  const voiceoverUrls: string[] = [];

  for (let idx = 0; idx < (plan.scenes || []).length; idx++) {
    const scene = plan.scenes[idx];
    const sceneId = scene.sceneId || `scene_${idx + 1}`;
    const audioUrl = scene.audioIntent?.narration?.audioUrl;
    if (audioUrl) {
      voiceoverUrls.push(audioUrl);
      outputs.push({
        id: `${jobId}:vo:${sceneId}`,
        jobId,
        projectId,
        outputType: 'narration_audio',
        storageUrl: audioUrl,
        duration: scene.audioIntent?.narration?.targetDuration,
        mediaMetadata: {
          sceneId,
          sceneName: scene.name,
          voiceId: config.voiceId,
          voiceName: config.voiceName,
        },
        createdAt,
      });
    }

    if (
      scene.assetSlot?.sourceType === 'generated' &&
      scene.assetSlot?.mediaType === 'image' &&
      scene.assetSlot?.defaultAssetUrl
    ) {
      outputs.push({
        id: `${jobId}:img:${sceneId}`,
        jobId,
        projectId,
        outputType: 'generated_image',
        storageUrl: scene.assetSlot.defaultAssetUrl,
        duration: scene.duration,
        mediaMetadata: {
          sceneId,
          sceneName: scene.name,
        },
        createdAt,
      });
    }

    if (scene.motionGraphics) {
      outputs.push({
        id: `${jobId}:motion:${sceneId}`,
        jobId,
        projectId,
        outputType: 'motion_document',
        duration: scene.duration,
        mediaMetadata: {
          sceneId,
          sceneName: scene.name,
          layoutId: scene.motionGraphics.layoutId,
        },
        createdAt,
      });
    }
  }

  return { outputs, voiceoverUrls };
}

function deriveStageFromCreationJob(job: CreationProductionJobRecord): {
  stage: AIGenerationJobStage;
  stageLabel: string;
} {
  const cp = job.checkpoint || {};
  const rs = job.resultSummary || {};

  if (job.status === 'completed') {
    return {
      stage: 'completed',
      stageLabel: rs.stageLabel || cp.stageLabel || 'اكتمل إنشاء الفيديو بنجاح',
    };
  }
  if (job.status === 'cancelled') {
    return {
      stage: 'cancelled',
      stageLabel: 'تم إلغاء عملية الإنشاء بناءً على طلب المستخدم',
    };
  }
  if (job.status === 'cancel_requested') {
    return {
      stage: (cp.stage as AIGenerationJobStage) || 'planning_scenes',
      stageLabel: 'جارٍ إلغاء عملية الإنشاء...',
    };
  }
  if (job.status === 'failed') {
    const hasSavedScenes = Boolean(
      (cp.intermediateOutputs?.savedScenesCount || 0) > 0 ||
        Object.values(cp.directorCheckpoint?.scenes || {}).some((s: any) => s?.status === 'completed')
    );
    return {
      stage: 'failed',
      stageLabel: hasSavedScenes ? 'فشل جزئي مع حفظ المقاطع المُنجزة' : 'فشلت عملية الإنشاء',
    };
  }
  if (job.status === 'queued') {
    return {
      stage: 'understanding',
      stageLabel:
        job.inputPayload?.initialStageLabel ||
        (job.retryCount > 0
          ? 'إعادة المحاولة: فهم فكرة الفيديو والأسلوب'
          : 'في قائمة الانتظار: تجهيز عملية الإنشاء'),
    };
  }

  if (cp.stage && cp.stageLabel) {
    return {
      stage: cp.stage as AIGenerationJobStage,
      stageLabel: String(cp.stageLabel),
    };
  }

  switch (job.currentStepKey) {
    case 'understanding_brief':
      return { stage: 'understanding', stageLabel: 'فهم فكرة الفيديو والأسلوب الإبداعي' };
    case 'analyzing_attachments':
      return { stage: 'analyzing_assets', stageLabel: 'تحليل صور وأصول المشروع ومطابقتها' };
    case 'designing_storyboard':
      return { stage: 'planning_scenes', stageLabel: 'تخطيط المشاهد والسيناريو والتعليق الصوتي' };
    case 'generating_voiceover':
      return { stage: 'generating_voiceover', stageLabel: 'حفظ المقاطع الصوتية والتعليقات الصوتية المسجلة' };
    case 'motion_and_camera':
      return { stage: 'generating_motion', stageLabel: 'تصميم قوالب الموشن جرافيك والمؤثرات البصرية' };
    case 'assembling_video':
      return { stage: 'assembling_timeline', stageLabel: 'تجميع مشروع الفيديو وتجهيز التايم لاين' };
    default:
      return { stage: 'understanding', stageLabel: 'فهم فكرة الفيديو والأسلوب الإبداعي' };
  }
}

/**
 * Adapts a durable `CreationProductionJobRecord` (`job_type = 'studio_director_generation'`)
 * to the exact `AIGenerationJob` shape expected by `useAIGenerationCenter.ts` and Studio modals.
 */
export function mapCreationJobToAIGenerationJob(
  job: CreationProductionJobRecord
): AIGenerationJob & { appliedAt?: string; appliedMode?: 'replace' | 'append' } {
  const payload = job.inputPayload || {};
  const cp = job.checkpoint || {};
  const rs = job.resultSummary || {};
  const config = normalizeDirectorJobConfig(payload.configuration);
  const { stage, stageLabel } = deriveStageFromCreationJob(job);

  let mappedStatus: AIGenerationJobStatus;
  switch (job.status) {
    case 'queued':
      mappedStatus = 'queued';
      break;
    case 'running':
      mappedStatus = 'running';
      break;
    case 'cancel_requested':
      mappedStatus = 'cancel_requested';
      break;
    case 'cancelled':
      mappedStatus = 'cancelled';
      break;
    case 'completed':
      mappedStatus = 'completed';
      break;
    case 'failed':
    default:
      mappedStatus = 'failed';
      break;
  }

  const plan: GeneratedDirectorPlan | undefined =
    rs.plan || cp.completedDirectorBundle?.plan || cp.plan || undefined;
  const timelineBundle: BuiltDirectorProjectResult | undefined =
    rs.timelineBundle || cp.completedDirectorBundle?.timelineBundle || undefined;

  const completedSceneCountFromCp = Object.values(cp.directorCheckpoint?.scenes || {}).filter(
    (s: any) => s?.status === 'completed'
  ).length;
  const savedScenesCount =
    rs.intermediateOutputs?.savedScenesCount ??
    cp.intermediateOutputs?.savedScenesCount ??
    completedSceneCountFromCp;
  const voiceoverUrls: string[] | undefined =
    rs.intermediateOutputs?.voiceoverUrls || cp.intermediateOutputs?.voiceoverUrls;

  const hasAnyResultData = Boolean(
    plan ||
      timelineBundle ||
      rs.summary ||
      savedScenesCount > 0 ||
      (Array.isArray(voiceoverUrls) && voiceoverUrls.length > 0)
  );

  const result: AIGenerationJobResult | undefined = hasAnyResultData
    ? {
        ...(plan ? { plan } : {}),
        ...(timelineBundle ? { timelineBundle } : {}),
        ...(rs.summary || cp.completedDirectorBundle?.summary
          ? { summary: rs.summary || cp.completedDirectorBundle?.summary }
          : {}),
        ...(savedScenesCount > 0 || (Array.isArray(voiceoverUrls) && voiceoverUrls.length > 0)
          ? {
              intermediateOutputs: {
                savedScenesCount,
                ...(Array.isArray(voiceoverUrls) ? { voiceoverUrls } : {}),
              },
            }
          : {}),
      }
    : undefined;

  const progress =
    job.status === 'completed'
      ? 100
      : Math.max(0, Math.min(99, Math.round(Number(job.progressPercent || 0))));

  return {
    id: job.id,
    projectId: job.projectId,
    userId: job.userId,
    type: 'ai_director',
    status: mappedStatus,
    stage,
    stageLabel,
    progress,
    prompt: String(payload.prompt || ''),
    configuration: config,
    ...(result ? { result } : {}),
    ...(job.errorCode ? { errorCode: job.errorCode } : {}),
    ...(job.errorMessage ? { errorMessage: job.errorMessage } : {}),
    ...(job.workerId ? { workerId: job.workerId } : {}),
    ...(job.workerLease ? { workerLease: job.workerLease } : {}),
    createdAt: job.createdAt,
    ...(job.startedAt ? { startedAt: job.startedAt } : {}),
    updatedAt: job.updatedAt,
    ...(job.completedAt ? { completedAt: job.completedAt } : {}),
    ...(rs.appliedAt ? { appliedAt: String(rs.appliedAt) } : {}),
    ...(rs.appliedMode ? { appliedMode: rs.appliedMode } : {}),
  };
}

export function extractAIGenerationOutputsFromCreationJob(
  job: CreationProductionJobRecord
): AIGenerationOutput[] {
  const rs = job.resultSummary || {};
  const cp = job.checkpoint || {};
  if (Array.isArray(rs.outputs)) {
    return rs.outputs as AIGenerationOutput[];
  }
  if (Array.isArray(cp.outputs)) {
    return cp.outputs as AIGenerationOutput[];
  }
  const plan: GeneratedDirectorPlan | undefined =
    rs.plan || cp.completedDirectorBundle?.plan || cp.plan;
  if (!plan) return [];
  const config = normalizeDirectorJobConfig(job.inputPayload?.configuration);
  return buildOutputsFromPlan({
    jobId: job.id,
    projectId: job.projectId,
    plan,
    config,
    createdAt: job.completedAt || job.updatedAt || job.createdAt,
  }).outputs;
}

export class StudioDirectorProcessor {
  public static async run(params: {
    job: CreationProductionJobRecord;
    steps: CreationJobStep[];
    workerId: string;
    signal: AbortSignal;
    commitProgress: (patch: {
      steps?: CreationJobStep[];
      currentStepKey?: CreationJobStepKey | null;
      progressPercent?: number;
      checkpoint?: Record<string, any>;
    }) => Promise<CreationProductionJobRecord | null>;
    markTerminalReady: () => Promise<void>;
  }): Promise<void> {
    const { job, workerId, signal, commitProgress, markTerminalReady } = params;
    let steps = [...params.steps];
    const payload = job.inputPayload || {};
    const prompt = String(payload.prompt || '').trim();
    if (!prompt) {
      throw new Error('Studio AI Director job prompt is empty.');
    }

    const config = normalizeDirectorJobConfig(payload.configuration);
    const attemptNumber = Number(payload.billing?.attemptNumber ?? job.retryCount ?? 0);

    let latestDirectorCheckpoint: SceneDirectorCheckpointState | null =
      (job.checkpoint?.directorCheckpoint as SceneDirectorCheckpointState | undefined) || null;
    const directorUsageEvents: Array<DirectorProviderUsageEvent & { attemptNumber: number }> =
      Array.isArray(job.checkpoint?.directorUsageEvents)
        ? [...job.checkpoint.directorUsageEvents]
        : [];
    const seenUsageOpIds = new Set<string>(
      directorUsageEvents.map((e) => e.operationId).filter(Boolean)
    );

    assertNotAborted(signal);

    // ── Stage 1: Understanding ──────────────────────────────────────────
    steps = markStepsState(steps, 'understanding_brief', 'running', { progressPercent: 50 });
    await commitProgress({
      steps,
      currentStepKey: 'understanding_brief',
      progressPercent: 15,
      checkpoint: {
        stage: 'understanding',
        stageLabel: 'فهم فكرة الفيديو والأسلوب الإبداعي',
      },
    });
    steps = markStepsState(steps, 'understanding_brief', 'completed');

    assertNotAborted(signal);

    // ── Stage 2: Analyzing Assets ───────────────────────────────────────
    steps = markStepsState(steps, 'analyzing_attachments', 'running', { progressPercent: 50 });
    await commitProgress({
      steps,
      currentStepKey: 'analyzing_attachments',
      progressPercent: 30,
      checkpoint: {
        stage: 'analyzing_assets',
        stageLabel: 'تحليل صور وأصول المشروع ومطابقتها',
      },
    });
    steps = markStepsState(steps, 'analyzing_attachments', 'completed');

    assertNotAborted(signal);

    // ── Stage 3: Scene Planning, Visuals & Voiceover ────────────────────
    steps = markStepsState(steps, 'designing_storyboard', 'running', { progressPercent: 25 });
    await commitProgress({
      steps,
      currentStepKey: 'designing_storyboard',
      progressPercent: 50,
      checkpoint: {
        stage: 'planning_scenes',
        stageLabel: 'تخطيط المشاهد والسيناريو والتعليق الصوتي',
      },
    });

    let plan: GeneratedDirectorPlan;
    if (job.checkpoint?.completedDirectorBundle?.plan) {
      plan = job.checkpoint.completedDirectorBundle.plan as GeneratedDirectorPlan;
    } else {
      plan = await SceneDirectorService.generateScenePlan(
        {
          prompt,
          targetDuration: config.targetDuration || 30,
          aspectRatio: (config.aspectRatio as any) || '16:9',
          stylePreset: (config.stylePreset as any) || 'cinematic',
          language: (config.language as any) || 'auto',
          voiceId: config.voiceId || defaultMaleArabicVoice.voiceId,
          voiceName: config.voiceName || defaultMaleArabicVoice.name,
          generateNarrationAudio: config.generateNarrationAudio !== false,
          projectId: job.projectId,
          includeStockMedia: config.includeStockMedia !== false,
          brandAssets: config.brandAssets,
          generateVisualFallbacks: config.generateVisualFallbacks !== false,
          backgroundMusicUrl: config.backgroundMusicUrl,
          backgroundMusicName: config.backgroundMusicName,
          referenceStyleProfile: config.referenceStyleProfile,
          referenceStyleStrength: config.referenceStyleStrength as any,
          enableReferenceStyling: config.enableReferenceStyling,
        },
        {
          jobId: job.id,
          attemptNumber,
          signal,
          resumeCheckpoint: latestDirectorCheckpoint,
          onProviderUsage: async (ev) => {
            if (ev.operationId && seenUsageOpIds.has(ev.operationId)) return;
            if (ev.operationId) seenUsageOpIds.add(ev.operationId);
            directorUsageEvents.push({ ...ev, attemptNumber });
            await commitProgress({
              checkpoint: {
                directorUsageEvents: [...directorUsageEvents],
              },
            });
          },
          onSceneCheckpoint: async (cp) => {
            if (signal.aborted) return;
            latestDirectorCheckpoint = cp;
            const totalScenes = Math.max(1, cp.rawPlanSnapshot?.scenes?.length || 4);
            const completedScenesCount = Object.values(cp.scenes || {}).filter(
              (s) => s.status === 'completed'
            ).length;
            const sceneProgress = Math.min(
              72,
              50 + Math.round((completedScenesCount / totalScenes) * 22)
            );
            await commitProgress({
              progressPercent: sceneProgress,
              checkpoint: {
                stage: 'planning_scenes',
                stageLabel: 'تخطيط المشاهد والسيناريو والتعليق الصوتي',
                directorCheckpoint: cp,
                directorUsageEvents: [...directorUsageEvents],
                intermediateOutputs: {
                  savedScenesCount: completedScenesCount,
                },
              },
            });
          },
        }
      );
    }

    assertNotAborted(signal);
    steps = markStepsState(steps, 'designing_storyboard', 'completed');

    // ── Stage 4: Voiceover & Audio Outputs ──────────────────────────────
    if (steps.some((s) => s.key === 'generating_voiceover')) {
      steps = markStepsState(steps, 'generating_voiceover', 'running', { progressPercent: 80 });
    }
    const { outputs, voiceoverUrls } = buildOutputsFromPlan({
      jobId: job.id,
      projectId: job.projectId,
      plan,
      config,
      createdAt: nowIso(),
    });

    await commitProgress({
      steps,
      currentStepKey: steps.some((s) => s.key === 'generating_voiceover')
        ? 'generating_voiceover'
        : 'designing_storyboard',
      progressPercent: 78,
      checkpoint: {
        stage: 'generating_voiceover',
        stageLabel: 'حفظ المقاطع الصوتية والتعليقات الصوتية المسجلة',
        plan,
        ...(latestDirectorCheckpoint ? { directorCheckpoint: latestDirectorCheckpoint } : {}),
        directorUsageEvents: [...directorUsageEvents],
        outputs,
        intermediateOutputs: {
          savedScenesCount: plan.scenes.length,
          voiceoverUrls,
        },
      },
    });
    if (steps.some((s) => s.key === 'generating_voiceover')) {
      steps = markStepsState(steps, 'generating_voiceover', 'completed');
    }

    assertNotAborted(signal);

    // ── Stage 5: Motion Graphics Documents ──────────────────────────────
    steps = markStepsState(steps, 'motion_and_camera', 'running', { progressPercent: 80 });
    await commitProgress({
      steps,
      currentStepKey: 'motion_and_camera',
      progressPercent: 86,
      checkpoint: {
        stage: 'generating_motion',
        stageLabel: 'تصميم قوالب الموشن جرافيك والمؤثرات البصرية',
      },
    });
    steps = markStepsState(steps, 'motion_and_camera', 'completed');

    assertNotAborted(signal);

    // ── Stage 6: Pre-compiling Complete Timeline Bundle ─────────────────
    steps = markStepsState(steps, 'assembling_video', 'running', { progressPercent: 60 });
    await commitProgress({
      steps,
      currentStepKey: 'assembling_video',
      progressPercent: 95,
      checkpoint: {
        stage: 'assembling_timeline',
        stageLabel: 'تجميع مشروع الفيديو وتجهيز التايم لاين',
      },
    });

    const timelineBundle: BuiltDirectorProjectResult =
      job.checkpoint?.completedDirectorBundle?.timelineBundle ||
      DirectorProjectBuilder.buildProject({
        plan,
        projectId: job.projectId,
        activePresetId:
          config.aspectRatio === '9:16'
            ? 'tiktok'
            : config.aspectRatio === '1:1'
              ? 'square'
              : 'youtube',
        mode: 'replace',
      });

    const matchedAssetsCount = plan.assetSelectionDiagnostics
      ? plan.assetSelectionDiagnostics.filter((d) => d.wasSelected).length
      : 0;
    const summary = {
      sceneCount: plan.scenes.length,
      totalDuration: plan.totalDuration,
      narrationCount: plan.audioSummary?.generatedNarrationCount || voiceoverUrls.length,
      matchedAssetsCount,
    };

    let autoAppliedAt: string | undefined;
    if (config.autoBuildTimeline) {
      assertNotAborted(signal);
      try {
        const applied = await persistClassicDirectorProjectBlocksAtomic({
          projectId: job.projectId,
          builtProject: timelineBundle,
          aiMetadataPatch: timelineBundle.aiMetadata || {},
        });
        if (applied) {
          autoAppliedAt = nowIso();
        }
      } catch (applyErr) {
        console.warn(
          `[StudioDirectorProcessor] Non-fatal autoBuildTimeline persistence warning for job ${job.id}:`,
          applyErr
        );
      }
    }

    // Drain queued progress writes & enforce terminal cancellation fence
    await markTerminalReady();

    const completedAt = nowIso();
    steps = steps.map((s) => ({
      ...s,
      status: 'completed' as const,
      progressPercent: 100,
      startedAt: s.startedAt || completedAt,
      endedAt: s.endedAt || completedAt,
    }));

    const finalCheckpoint = {
      ...(job.checkpoint || {}),
      stage: 'completed',
      stageLabel: 'اكتمل إنشاء الفيديو بنجاح',
      ...(latestDirectorCheckpoint ? { directorCheckpoint: latestDirectorCheckpoint } : {}),
      directorUsageEvents: [...directorUsageEvents],
      outputs,
      intermediateOutputs: {
        savedScenesCount: plan.scenes.length,
        voiceoverUrls,
      },
      completedDirectorBundle: {
        plan,
        timelineBundle,
        summary,
      },
    };

    const resultSummary = {
      stage: 'completed',
      stageLabel: 'اكتمل إنشاء الفيديو بنجاح',
      plan,
      timelineBundle,
      summary,
      outputs,
      intermediateOutputs: {
        savedScenesCount: plan.scenes.length,
        voiceoverUrls,
      },
      ...(autoAppliedAt ? { appliedAt: autoAppliedAt, appliedMode: 'replace' as const } : {}),
    };

    const completedRecord = await updateCreationJobProgress(job.id, {
      status: 'completed',
      steps,
      currentStepKey: 'assembling_video',
      progressPercent: 100,
      checkpoint: finalCheckpoint,
      resultSummary,
      completedAt,
      expectedWorkerId: workerId,
    });

    if (!completedRecord) {
      // Fence rejected completion because cancellation or lease transfer arrived simultaneously
      assertNotAborted(signal);
      const cancelErr = new Error('JOB_CANCELLED');
      (cancelErr as any).code = 'CANCELLED';
      throw cancelErr;
    }
  }
}
