/**
 * Muejam Studio — Durable Background Job Runner for AI Creation Chat
 *
 * Orchestrates `creative_analysis` (DeepSeek V4 Pro) and `video_production`
 * (Asset Intelligence + Pixabay + ElevenLabs + SFXMint + Wasabi S3 + SceneCompiler + Motion Director)
 * inside server worker loops decoupled from any HTTP response or browser tab lifecycle.
 */

import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import type {
  ClassicDirectorProductionSnapshot,
  CreationAIEngine,
  CreationChatAttachment,
  CreationChatMessage,
  CreationChatState,
  CreationJobStep,
  CreationJobStepKey,
  CreationProductionJobRecord,
} from '@/lib/types';
import type { CreativeBriefInput, CreativeProductionPlan } from '@/lib/creative-brain/types';
import {
  buildInitialJobSteps,
  computeOverallJobProgress,
} from '@/lib/creation-chat/job-steps';
import {
  buildCreativeBriefFromChat,
  buildFriendlyStoryboardView,
} from '@/lib/creation-chat/chat-helpers';
import {
  buildFriendlyClassicStoryboardView,
  extractUserMusicAttachment,
  mapChatAttachmentsToBrandAssets,
} from '@/lib/creation-chat/classic-director-adapter';
import { SceneDirectorService, type GeneratedDirectorPlan } from '@/server/ai/director/SceneDirectorService';
import { DirectorProjectBuilder } from '@/lib/director/director-project-builder';
import {
  CreativeBrainError,
  CreativeBrainService,
  resolveCreativeBrainModel,
} from '@/server/ai/creative-brain/CreativeBrainService';
import {
  acquireOrJoinPlanRequest,
  computeCreativePlanFingerprint,
  findCachedCompletedPlan,
  markPlanRequestCompleted,
} from '@/server/ai/creative-brain/creative-plan-idempotency';
import { calculateDeepSeekCost, recordAIUsage } from '@/server/ai/usage';
import {
  CreativeAssetIntelligenceService,
} from '@/server/ai/creative-brain/CreativeAssetIntelligenceService';
import {
  claimNextCreationJob,
  claimSpecificCreationJob,
  getCreationJobById,
  isCreationJobCancellationRequested,
  mergeProjectAiMetadataAtomic,
  persistClassicDirectorProjectBlocksAtomic,
  prepareRetryCreationJob,
  readProjectBlocksRawSql,
  renewCreationJobLease,
  requestCreationJobCancellation,
  updateCreationJobProgress,
} from './creation-jobs-db';

const MAX_CONCURRENT_JOBS = 2;
const WORKER_ID = `node_worker_${process.pid}_${crypto.randomBytes(3).toString('hex')}`;

// Persist active singleton across Next.js HMR reloads cleanly via globalThis
const globalState = globalThis as unknown as {
  __muejamCreationJobEvents?: EventEmitter;
  __muejamActiveCreationJobs?: Map<string, AbortController>;
  __muejamWorkerStarted?: boolean;
  __muejamWorkerInterval?: ReturnType<typeof setInterval>;
};

export const creationJobEvents: EventEmitter =
  globalState.__muejamCreationJobEvents ||
  (() => {
    const em = new EventEmitter();
    em.setMaxListeners(100);
    globalState.__muejamCreationJobEvents = em;
    return em;
  })();

const activeAbortControllers: Map<string, AbortController> =
  globalState.__muejamActiveCreationJobs ||
  (() => {
    const m = new Map<string, AbortController>();
    globalState.__muejamActiveCreationJobs = m;
    return m;
  })();

function broadcastJobUpdate(job: CreationProductionJobRecord) {
  creationJobEvents.emit(`job:${job.id}`, job);
  creationJobEvents.emit(`project:${job.projectId}`, job);
}

function withStepPatch(
  steps: CreationJobStep[],
  key: CreationJobStepKey,
  updater: (step: CreationJobStep) => CreationJobStep
): CreationJobStep[] {
  return steps.map((s) => (s.key === key ? updater(s) : s));
}

function nowIso(): string {
  return new Date().toISOString();
}

export class CreationJobRunner {
  /**
   * Starts periodic recovery loop (idempotent across HMR & multiple callers).
   */
  public static ensureStarted(): void {
    if (globalState.__muejamWorkerStarted) return;
    globalState.__muejamWorkerStarted = true;

    // Slight startup delay so server boot is completely non-blocking
    setTimeout(() => {
      void CreationJobRunner.pumpQueue();
    }, 600);

    globalState.__muejamWorkerInterval = setInterval(() => {
      void CreationJobRunner.pumpQueue();
    }, 15_000);
  }

  /**
   * Kick immediate background execution of a newly created or retried job.
   */
  public static kickJob(jobId: string): void {
    CreationJobRunner.ensureStarted();
    setImmediate(() => {
      void CreationJobRunner.tryRunSpecificOrNext(jobId);
    });
  }

  public static async cancelJob(jobId: string): Promise<CreationProductionJobRecord | null> {
    const updated = await requestCreationJobCancellation(jobId);
    const ctrl = activeAbortControllers.get(jobId);
    if (ctrl) {
      ctrl.abort();
    }
    if (updated) {
      broadcastJobUpdate(updated);
    }
    return updated;
  }

  public static async retryJob(jobId: string): Promise<CreationProductionJobRecord | null> {
    const existing = await getCreationJobById(jobId);
    if (!existing) return null;

    // Retain previously completed steps, reset failed/running steps back to pending
    const resetSteps = existing.steps.map((s) => {
      if (s.status === 'completed') return s;
      return {
        ...s,
        status: 'pending' as const,
        progressPercent: undefined,
        startedAt: undefined,
        endedAt: undefined,
        errorMessage: undefined,
      };
    });

    const retried = await prepareRetryCreationJob(jobId, resetSteps);
    if (!retried) return null;

    // Reflect activeJobId cleanly on project metadata
    try {
      const blocks = await readProjectBlocksRawSql(retried.projectId);
      const chat = blocks?.aiMetadata?.creationChat as CreationChatState | undefined;
      if (chat) {
        await mergeProjectAiMetadataAtomic(retried.projectId, {
          creationChat: {
            ...chat,
            stage: retried.jobType === 'creative_analysis' ? 'analyzing' : 'producing',
            activeJobId: retried.id,
            lastJobId: retried.id,
          },
        });
      }
    } catch (syncErr) {
      console.warn('[CreationJobRunner] Non-fatal retry metadata sync warning:', syncErr);
    }

    broadcastJobUpdate(retried);
    CreationJobRunner.kickJob(retried.id);
    return retried;
  }

  public static async pumpQueue(): Promise<void> {
    if (activeAbortControllers.size >= MAX_CONCURRENT_JOBS) return;

    while (activeAbortControllers.size < MAX_CONCURRENT_JOBS) {
      let claimed: CreationProductionJobRecord | null = null;
      try {
        claimed = await claimNextCreationJob(WORKER_ID, 90);
      } catch (err) {
        console.warn('[CreationJobRunner] Queue claim check skipped:', err);
        return;
      }
      if (!claimed) break;
      void CreationJobRunner.executeClaimedJob(claimed);
    }
  }

  private static async tryRunSpecificOrNext(jobId: string): Promise<void> {
    if (activeAbortControllers.size >= MAX_CONCURRENT_JOBS) return;
    try {
      const claimed = await claimSpecificCreationJob(jobId, WORKER_ID, 90);
      if (claimed) {
        void CreationJobRunner.executeClaimedJob(claimed);
        return;
      }
    } catch (err) {
      console.warn(`[CreationJobRunner] Claim specific job ${jobId} warning:`, err);
    }
    await CreationJobRunner.pumpQueue();
  }

  private static async executeClaimedJob(job: CreationProductionJobRecord): Promise<void> {
    if (activeAbortControllers.has(job.id)) return;

    const controller = new AbortController();
    activeAbortControllers.set(job.id, controller);

    let steps = [...(job.steps || [])];
    if (steps.length === 0) {
      steps = buildInitialJobSteps(job.jobType, {
        hasAttachments: Boolean(job.inputPayload?.attachments?.length),
        plan: job.inputPayload?.plan || null,
      });
    }

    const leaseInterval = setInterval(async () => {
      try {
        await renewCreationJobLease(job.id, WORKER_ID, 90);
        const cancelReq = await isCreationJobCancellationRequested(job.id);
        if (cancelReq) {
          controller.abort();
        }
      } catch {
        // Keep trying while running
      }
    }, 5000);

    const commitProgress = async (patch: {
      steps?: CreationJobStep[];
      currentStepKey?: CreationJobStepKey | null;
      checkpoint?: Record<string, any>;
    }) => {
      if (patch.steps) steps = patch.steps;
      const pct = computeOverallJobProgress(steps);
      const updated = await updateCreationJobProgress(job.id, {
        steps,
        currentStepKey: patch.currentStepKey ?? job.currentStepKey,
        progressPercent: pct,
        checkpoint: patch.checkpoint,
      });
      if (updated) {
        broadcastJobUpdate(updated);
      }
      return updated;
    };

    try {
      if (job.jobType === 'creative_analysis') {
        await CreationJobRunner.runCreativeAnalysisJob({
          job,
          steps,
          signal: controller.signal,
          commitProgress,
        });
      } else {
        await CreationJobRunner.runVideoProductionJob({
          job,
          steps,
          signal: controller.signal,
          commitProgress,
        });
      }
    } catch (err: any) {
      const isCancelled =
        controller.signal.aborted ||
        err instanceof CreativeBrainError && err.code === 'CANCELLED' ||
        err?.message === 'JOB_CANCELLED';

      const ts = nowIso();
      if (isCancelled) {
        steps = steps.map((s) =>
          s.status === 'running' ? { ...s, status: 'failed', endedAt: ts, errorMessage: 'Cancelled by user' } : s
        );
        const cancelledJob = await updateCreationJobProgress(job.id, {
          status: 'cancelled',
          steps,
          completedAt: ts,
          errorCode: 'CANCELLED',
          errorMessage: 'Cancelled by user',
        });
        await CreationJobRunner.syncChatOnFailureOrCancel(job, 'cancelled', 'Cancelled by user');
        if (cancelledJob) broadcastJobUpdate(cancelledJob);
      } else {
        const message = err?.message || 'Background execution failed unexpectedly.';
        const activeKey =
          steps.find((s) => s.status === 'running')?.key || job.currentStepKey || steps[0]?.key;
        steps = steps.map((s) =>
          s.status === 'running' || (s.key === activeKey && s.status === 'pending')
            ? { ...s, status: 'failed', endedAt: ts, errorMessage: message }
            : s
        );
        const failedJob = await updateCreationJobProgress(job.id, {
          status: 'failed',
          steps,
          completedAt: ts,
          errorCode: err?.code || 'JOB_EXECUTION_FAILED',
          errorMessage: message,
        });
        await CreationJobRunner.syncChatOnFailureOrCancel(job, 'failed', message);
        if (failedJob) broadcastJobUpdate(failedJob);
      }
    } finally {
      clearInterval(leaseInterval);
      activeAbortControllers.delete(job.id);
      setImmediate(() => {
        void CreationJobRunner.pumpQueue();
      });
    }
  }

  private static async runCreativeAnalysisJob(params: {
    job: CreationProductionJobRecord;
    steps: CreationJobStep[];
    signal: AbortSignal;
    commitProgress: (patch: {
      steps?: CreationJobStep[];
      currentStepKey?: CreationJobStepKey | null;
      checkpoint?: Record<string, any>;
    }) => Promise<CreationProductionJobRecord | null>;
  }) {
    const { job, signal, commitProgress } = params;
    let steps = [...params.steps];
    const payload = job.inputPayload || {};
    const engine: CreationAIEngine =
      payload.engine === 'classic_director' || job.engine === 'classic_director'
        ? 'classic_director'
        : 'creative_brain';
    const briefInput: CreativeBriefInput = payload.briefInput;
    const uiLocale: 'ar' | 'en' = payload.uiLocale === 'en' ? 'en' : 'ar';

    if (!briefInput?.brief) {
      throw new Error('Missing video brief input inside queued creative analysis job.');
    }

    // Step 1: Understanding brief
    if (steps.some((s) => s.key === 'understanding_brief' && s.status !== 'completed')) {
      steps = withStepPatch(steps, 'understanding_brief', (s) => ({
        ...s,
        status: 'running',
        progressPercent: 40,
        startedAt: s.startedAt || nowIso(),
        detailAr: 'قراءة الفكرة والهدف ونوع الفيديو المطلوب...',
        detailEn: 'Reading brief prompt, goals, and formatting specs...',
      }));
      await commitProgress({ steps, currentStepKey: 'understanding_brief' });

      steps = withStepPatch(steps, 'understanding_brief', (s) => ({
        ...s,
        status: 'completed',
        progressPercent: 100,
        endedAt: nowIso(),
      }));
      await commitProgress({ steps });
    }

    // Step 2: Analyzing/mapping attachments (only if present in job steps)
    if (steps.some((s) => s.key === 'analyzing_attachments' && s.status !== 'completed')) {
      const attachments: CreationChatAttachment[] = Array.isArray(payload.attachments) ? payload.attachments : [];
      const prep = buildCreativeBriefFromChat({
        projectId: job.projectId,
        projectTitle: payload.projectTitle,
        briefText: briefInput.brief,
        attachments,
        durationSec: briefInput.durationSec,
        aspectRatio: briefInput.aspectRatio,
        language: briefInput.language,
      });

      steps = withStepPatch(steps, 'analyzing_attachments', (s) => ({
        ...s,
        status: 'running',
        progressPercent: 50,
        startedAt: s.startedAt || nowIso(),
        detailAr: `ربط ${attachments.length} ملف مرفق بالرؤية الإبداعية`,
        detailEn: `Connecting ${attachments.length} attached file(s) with creative brief`,
      }));
      await commitProgress({ steps, currentStepKey: 'analyzing_attachments' });

      steps = withStepPatch(steps, 'analyzing_attachments', (s) => ({
        ...s,
        status: 'completed',
        progressPercent: 100,
        endedAt: nowIso(),
        detailAr: prep.preparedAssets.inferredBrandIdentity.brandName
          ? `هوية العلامة: ${prep.preparedAssets.inferredBrandIdentity.brandName}`
          : undefined,
      }));
      await commitProgress({ steps });
    }

    // -------------------------------------------------------------------------
    // Engine Branch A: Classic AI Director Storyboard Draft
    // -------------------------------------------------------------------------
    if (engine === 'classic_director') {
      const attachments: CreationChatAttachment[] = Array.isArray(payload.attachments) ? payload.attachments : [];
      const mappedBrandAssets = mapChatAttachmentsToBrandAssets(attachments);
      const userMusic = extractUserMusicAttachment(attachments);
      const isClassicRevision = Boolean(
        payload.isRevision && (payload.previousClassicPlan || payload.previousPlan) && payload.revisionFeedback
      );

      steps = withStepPatch(steps, 'building_creative_vision', (s) => ({
        ...s,
        status: 'running',
        progressPercent: 35,
        startedAt: s.startedAt || nowIso(),
        detailAr: 'تحليل هيكلة المشاهد والنبرة في المخرج الذكي الكلاسيكي...',
        detailEn: 'Structuring scenes and pacing with Classic AI Director...',
      }));
      await commitProgress({ steps, currentStepKey: 'building_creative_vision' });

      let draftPlan: GeneratedDirectorPlan | null = job.checkpoint?.completedClassicPlan || null;
      if (!draftPlan) {
        const classicAspect: '16:9' | '9:16' | '1:1' =
          briefInput.aspectRatio === '9:16' || briefInput.aspectRatio === '1:1'
            ? briefInput.aspectRatio
            : '16:9';
        const classicLang: 'ar' | 'en' | 'auto' =
          briefInput.language === 'ar' || briefInput.language === 'en' ? briefInput.language : 'auto';

        draftPlan = await SceneDirectorService.generateStoryboardDraft({
          prompt: briefInput.brief,
          targetDuration: Number(briefInput.durationSec) || 30,
          aspectRatio: classicAspect,
          stylePreset: 'cinematic',
          language: classicLang,
          projectId: job.projectId,
          includeStockMedia: true,
          brandAssets: mappedBrandAssets,
          generateVisualFallbacks: true,
          backgroundMusicUrl: userMusic?.url,
          backgroundMusicName: userMusic?.name,
          previousPlan: isClassicRevision ? payload.previousClassicPlan : undefined,
          revisionFeedback: isClassicRevision ? String(payload.revisionFeedback || '') : undefined,
        });

        await commitProgress({
          checkpoint: {
            ...(job.checkpoint || {}),
            completedClassicPlan: draftPlan,
          },
        });
      }

      const ts = nowIso();
      steps = steps.map((s) =>
        s.status === 'completed' ? s : { ...s, status: 'completed', progressPercent: 100, startedAt: s.startedAt || ts, endedAt: ts }
      );

      const friendlyClassic = buildFriendlyClassicStoryboardView(draftPlan, uiLocale);
      await CreationJobRunner.persistAnalysisResultToProject({
        projectId: job.projectId,
        jobId: job.id,
        engine: 'classic_director',
        classicPlan: draftPlan,
        uiLocale,
        storyboardTitle: friendlyClassic.title,
        sceneCount: draftPlan.scenes.length,
      });

      const completedJob = await updateCreationJobProgress(job.id, {
        status: 'completed',
        currentStepKey: steps[steps.length - 1]?.key || null,
        steps,
        progressPercent: 100,
        completedAt: ts,
        resultSummary: {
          engine: 'classic_director',
          planId: draftPlan.planId,
          title: draftPlan.title,
          sceneCount: draftPlan.scenes.length,
          totalDurationSec: draftPlan.totalDuration,
        },
      });
      if (completedJob) broadcastJobUpdate(completedJob);
      return;
    }

    // -------------------------------------------------------------------------
    // Engine Branch B: AI Creative Brain Storyboard Plan
    // -------------------------------------------------------------------------

    // Reuse completed plan from checkpoint if failure happened solely while persisting project state
    let generatedPlan: CreativeProductionPlan | null = job.checkpoint?.completedPlan || null;
    let usedPlanCache = false;
    let singleSceneNumber: number | null = null;
    const isRevision = Boolean(payload.isRevision && payload.previousPlan && payload.revisionFeedback);
    const forceRegenerate = Boolean(payload.forceRegenerate);

    if (isRevision && typeof payload.revisionFeedback === 'string') {
      const match = payload.revisionFeedback.match(/(?:scene|المشهد|مشهد)\s*#?\s*(\d+)/i);
      if (match) {
        const parsedNum = Number(match[1]);
        const prevScenes = Array.isArray(payload.previousPlan?.scenes) ? payload.previousPlan.scenes : [];
        if (Number.isInteger(parsedNum) && prevScenes.some((s: any) => s.sceneNumber === parsedNum)) {
          singleSceneNumber = parsedNum;
        }
      }
    }

    const planFingerprint = computeCreativePlanFingerprint({
      userId: job.userId,
      projectId: job.projectId,
      input: briefInput,
    });

    // Plan Cache: reuse identical completed plan when inputs unchanged and user didn't force regeneration
    if (!generatedPlan && !isRevision && !forceRegenerate) {
      const cached = await findCachedCompletedPlan({
        userId: job.userId,
        projectId: job.projectId,
        fingerprint: planFingerprint,
      }).catch(() => null);
      if (cached?.plan) {
        generatedPlan = cached.plan;
        usedPlanCache = true;
      }
    }

    if (!generatedPlan) {
      const requestedModel = resolveCreativeBrainModel();
      const result = singleSceneNumber && payload.previousPlan
        ? await CreativeBrainService.reviseSingleScene({
            existingPlan: payload.previousPlan,
            input: briefInput,
            sceneNumber: singleSceneNumber,
            revisionInstruction: String(payload.revisionFeedback || ''),
            signal,
          })
        : await CreativeBrainService.generateProductionPlan(briefInput, {
        requestedModel,
        signal,
        resumeCheckpoint: job.checkpoint?.creativeBrainCheckpoint || null,
        onEvent: async (ev) => {
          if (ev.stage === 'vision_started') {
            steps = withStepPatch(steps, 'building_creative_vision', (s) => ({
              ...s,
              status: 'running',
              progressPercent: 15,
              startedAt: s.startedAt || nowIso(),
              detailAr: ev.detailAr,
              detailEn: ev.detailEn,
            }));
            await commitProgress({ steps, currentStepKey: 'building_creative_vision' });
          } else if (ev.stage === 'vision_completed') {
            steps = withStepPatch(steps, 'building_creative_vision', (s) => ({
              ...s,
              status: 'completed',
              progressPercent: 100,
              endedAt: nowIso(),
              detailAr: ev.detailAr,
              detailEn: ev.detailEn,
            }));
            await commitProgress({
              steps,
              currentStepKey: 'designing_storyboard',
              checkpoint: {
                ...(job.checkpoint || {}),
                creativeBrainCheckpoint: ev.checkpoint,
              },
            });
          } else if (ev.stage === 'storyboard_started' || ev.stage === 'storyboard_progress') {
            steps = withStepPatch(steps, 'designing_storyboard', (s) => ({
              ...s,
              status: 'running',
              progressPercent: ev.progressPercent ?? 0,
              startedAt: s.startedAt || nowIso(),
              detailAr: ev.detailAr,
              detailEn: ev.detailEn,
            }));
            await commitProgress({
              steps,
              currentStepKey: 'designing_storyboard',
              checkpoint: ev.checkpoint
                ? { ...(job.checkpoint || {}), creativeBrainCheckpoint: ev.checkpoint }
                : undefined,
            });
          } else if (ev.stage === 'storyboard_completed') {
            steps = withStepPatch(steps, 'designing_storyboard', (s) => ({
              ...s,
              status: 'completed',
              progressPercent: 100,
              endedAt: nowIso(),
              detailAr: ev.detailAr,
              detailEn: ev.detailEn,
            }));
            await commitProgress({ steps });
          }
        },
      });
      generatedPlan = result.plan;

      // Record accurate DeepSeek V4 Pro usage (with prompt_cache_hit_tokens) + populate Plan Cache
      const usagePayload = {
        prompt_tokens: result.telemetry?.promptTokens ?? generatedPlan.modelAttribution?.promptTokens ?? 0,
        completion_tokens: result.telemetry?.completionTokens ?? generatedPlan.modelAttribution?.completionTokens ?? 0,
        total_tokens: result.telemetry?.totalTokens ?? generatedPlan.modelAttribution?.totalTokens ?? 0,
        prompt_cache_hit_tokens: result.telemetry?.promptCacheHitTokens ?? 0,
        prompt_cache_miss_tokens:
          result.telemetry?.promptCacheMissTokens ?? (generatedPlan.modelAttribution?.promptTokens ?? 0),
      };
      const costBreakdown = calculateDeepSeekCost(usagePayload);
      void recordAIUsage({
        userId: job.userId,
        projectId: job.projectId,
        operation: singleSceneNumber ? 'creative_brain_scene_revision' : 'creative_brain_plan',
        model: generatedPlan.modelAttribution?.returnedModel || requestedModel,
        usage: usagePayload,
      });

      const cacheIdemKey = `job_plan_${job.id}`;
      await acquireOrJoinPlanRequest({
        idempotencyKey: cacheIdemKey,
        requestFingerprint: planFingerprint,
        userId: job.userId,
        projectId: job.projectId,
        isExplicitRegeneration: forceRegenerate || isRevision,
      })
        .then(() =>
          markPlanRequestCompleted({
            idempotencyKey: cacheIdemKey,
            plan: generatedPlan!,
            validation: result.validation,
            telemetry: {
              requestedModel,
              returnedModel: generatedPlan!.modelAttribution?.returnedModel || requestedModel,
              promptTokens: usagePayload.prompt_tokens,
              completionTokens: usagePayload.completion_tokens,
              reasoningTokens: result.telemetry?.reasoningTokens ?? generatedPlan!.modelAttribution?.reasoningTokens ?? 0,
              promptCacheHitTokens: usagePayload.prompt_cache_hit_tokens,
              promptCacheMissTokens: usagePayload.prompt_cache_miss_tokens,
              totalTokens: usagePayload.total_tokens,
              retryCount: result.telemetry?.retryCount ?? Math.max(0, result.attempts - 1),
              providerCalls: result.telemetry?.providerCalls ?? result.attempts,
              cacheHit: false,
              deduplicated: false,
              costUsd: costBreakdown.totalCost,
              latencyMs: result.telemetry?.latencyMs ?? generatedPlan!.modelAttribution?.latencyMs ?? 0,
            },
          })
        )
        .catch(() => {});

      await commitProgress({
        checkpoint: {
          ...(job.checkpoint || {}),
          completedPlan: generatedPlan,
        },
      });
    }

    // Ensure final storyboard step is marked completed cleanly
    steps = steps.map((s) =>
      s.status === 'completed'
        ? s
        : { ...s, status: 'completed', progressPercent: 100, endedAt: s.endedAt || nowIso() }
    );

    const completedAt = nowIso();
    const storyboardSummary = buildFriendlyStoryboardView(generatedPlan, uiLocale);

    // Atomically write plan + chat assistant response directly to PostgreSQL Voice_Studio.projects
    await CreationJobRunner.persistAnalysisResultToProject({
      projectId: job.projectId,
      jobId: job.id,
      engine: 'creative_brain',
      plan: generatedPlan,
      uiLocale,
      storyboardTitle: storyboardSummary.title,
      sceneCount: generatedPlan.scenes.length,
    });

    const completedJob = await updateCreationJobProgress(job.id, {
      status: 'completed',
      currentStepKey: steps[steps.length - 1]?.key || null,
      steps,
      progressPercent: 100,
      completedAt,
      resultSummary: {
        engine: 'creative_brain',
        planId: generatedPlan.planId,
        title: generatedPlan.title,
        sceneCount: generatedPlan.scenes.length,
        totalDurationSec: generatedPlan.totalDurationSec,
        requestedModel: generatedPlan.modelAttribution?.requestedModel,
        returnedModel: generatedPlan.modelAttribution?.returnedModel,
      },
    });
    if (completedJob) broadcastJobUpdate(completedJob);
  }

  private static async runVideoProductionJob(params: {
    job: CreationProductionJobRecord;
    steps: CreationJobStep[];
    signal: AbortSignal;
    commitProgress: (patch: {
      steps?: CreationJobStep[];
      currentStepKey?: CreationJobStepKey | null;
      checkpoint?: Record<string, any>;
    }) => Promise<CreationProductionJobRecord | null>;
  }) {
    const { job, signal, commitProgress } = params;
    let steps = [...params.steps];
    const payload = job.inputPayload || {};
    const engine: CreationAIEngine =
      payload.engine === 'classic_director' || job.engine === 'classic_director'
        ? 'classic_director'
        : 'creative_brain';
    const uiLocale: 'ar' | 'en' = payload.uiLocale === 'en' ? 'en' : 'ar';

    // -------------------------------------------------------------------------
    // Engine Branch A: Classic AI Director Media Production & Timeline Build
    // -------------------------------------------------------------------------
    if (engine === 'classic_director') {
      let draftPlan: GeneratedDirectorPlan | null = payload.classicPlan || null;
      if (!draftPlan) {
        const blocks = await readProjectBlocksRawSql(job.projectId);
        draftPlan = (blocks?.aiMetadata?.classicDirectorPlan as GeneratedDirectorPlan) || null;
      }
      if (!draftPlan) {
        throw new Error('Missing Classic AI Director storyboard draft for video production job.');
      }

      const attachments: CreationChatAttachment[] = Array.isArray(payload.attachments) ? payload.attachments : [];
      const mappedBrandAssets = mapChatAttachmentsToBrandAssets(attachments);
      const userMusic = extractUserMusicAttachment(attachments);

      if (steps.some((s) => s.key === 'searching_visual_assets')) {
        steps = withStepPatch(steps, 'searching_visual_assets', (s) => ({
          ...s,
          status: 'running',
          progressPercent: 15,
          startedAt: s.startedAt || nowIso(),
        }));
        await commitProgress({ steps, currentStepKey: 'searching_visual_assets' });
      }

      let builtSnapshot: ClassicDirectorProductionSnapshot | null =
        job.checkpoint?.completedClassicProduction || null;
      let summaryCounts = job.checkpoint?.completedClassicCounts || {
        visualsCount: 0,
        voCount: 0,
        sfxCount: 0,
      };
      let builtResultForDb: any = job.checkpoint?.completedClassicBuilt || null;

      if (!builtSnapshot || !builtResultForDb) {
        const producedPlan = await SceneDirectorService.produceMediaForPlan({
          draftPlan,
          request: {
            prompt: draftPlan.aiMetadata?.generationPrompt || draftPlan.title,
            targetDuration: draftPlan.targetDuration,
            aspectRatio: draftPlan.aspectRatio,
            stylePreset: (draftPlan.stylePreset as any) || 'cinematic',
            language: draftPlan.language || (uiLocale === 'ar' ? 'ar' : 'en'),
            generateNarrationAudio: payload.generateVoiceover !== false,
            includeStockMedia: payload.includeStockMedia !== false,
            generateVisualFallbacks: true,
            projectId: job.projectId,
            brandAssets: mappedBrandAssets.length > 0 ? mappedBrandAssets : draftPlan.brandAssets,
            backgroundMusicUrl: userMusic?.url || draftPlan.musicPlan?.audioUrl,
            backgroundMusicName: userMusic?.name,
          },
          onProgress: async (ev) => {
            const ts = nowIso();
            if (ev.phase === 'visuals') {
              steps = withStepPatch(steps, 'searching_visual_assets', (s) => ({
                ...s,
                status: 'running',
                progressPercent: ev.progressPercent,
                startedAt: s.startedAt || ts,
                detailAr: ev.detailAr,
                detailEn: ev.detailEn,
              }));
              await commitProgress({ steps, currentStepKey: 'searching_visual_assets' });
            } else if (ev.phase === 'audio') {
              steps = withStepPatch(steps, 'searching_visual_assets', (s) => ({
                ...s,
                status: 'completed',
                progressPercent: 100,
                endedAt: s.endedAt || ts,
              }));
              steps = withStepPatch(steps, 'assembling_video', (s) => ({
                ...s,
                status: 'running',
                progressPercent: ev.progressPercent,
                startedAt: s.startedAt || ts,
                detailAr: ev.detailAr,
                detailEn: ev.detailEn,
              }));
              await commitProgress({ steps, currentStepKey: 'assembling_video' });
            }
          },
        });

        builtResultForDb = DirectorProjectBuilder.buildProject({
          plan: producedPlan,
          projectId: job.projectId,
          mode: 'replace',
        });

        builtSnapshot = {
          planId: producedPlan.planId,
          title: producedPlan.title,
          aspectRatio: producedPlan.aspectRatio,
          totalDuration: producedPlan.totalDuration,
          scenes: builtResultForDb.scenes,
          timelineItems: builtResultForDb.timelineItems,
          layers: builtResultForDb.layers,
          assetSlots: builtResultForDb.assetSlots,
          styleTokens: builtResultForDb.styleTokens,
          activePresetId: builtResultForDb.activePresetId,
          builtAt: nowIso(),
        };

        summaryCounts = {
          visualsCount: builtResultForDb.timelineItems.filter(
            (i: any) => i.type === 'image' || i.type === 'video' || i.type === 'scene'
          ).length,
          voCount: builtResultForDb.timelineItems.filter((i: any) => i.type === 'voice').length,
          sfxCount: builtResultForDb.timelineItems.filter((i: any) => i.type === 'sfx').length,
        };

        await commitProgress({
          checkpoint: {
            ...(job.checkpoint || {}),
            completedClassicProduction: builtSnapshot,
            completedClassicBuilt: builtResultForDb,
            completedClassicCounts: summaryCounts,
          },
        });
      }

      const ts = nowIso();
      steps = steps.map((s) =>
        s.status === 'completed'
          ? s
          : { ...s, status: 'completed', progressPercent: 100, startedAt: s.startedAt || ts, endedAt: ts }
      );

      await CreationJobRunner.persistProductionResultToProject({
        projectId: job.projectId,
        jobId: job.id,
        engine: 'classic_director',
        classicPlan: draftPlan,
        classicProduction: builtSnapshot,
        classicBuiltResult: builtResultForDb,
        summaryCounts,
        uiLocale,
      });

      const completedJob = await updateCreationJobProgress(job.id, {
        status: 'completed',
        currentStepKey: steps[steps.length - 1]?.key || null,
        steps,
        progressPercent: 100,
        completedAt: ts,
        resultSummary: {
          engine: 'classic_director',
          planId: draftPlan.planId,
          sceneCount: builtSnapshot.scenes.length,
          totalDurationSec: builtSnapshot.totalDuration,
          realVisualsBound: summaryCounts.visualsCount,
          voiceoversGenerated: summaryCounts.voCount,
          sfxBound: summaryCounts.sfxCount,
        },
      });
      if (completedJob) broadcastJobUpdate(completedJob);
      return;
    }

    // -------------------------------------------------------------------------
    // Engine Branch B: AI Creative Brain Production & Scene Compilation
    // -------------------------------------------------------------------------
    // Prefer passed plan or latest plan stored in project blocks_json
    let plan: CreativeProductionPlan | null = payload.plan || null;
    if (!plan) {
      const blocks = await readProjectBlocksRawSql(job.projectId);
      plan = blocks?.aiMetadata?.creativeProductionPlan || null;
    }
    if (!plan) {
      throw new Error('Missing CreativeProductionPlan for video production job.');
    }

    const userMusic = extractUserMusicAttachment(Array.isArray(payload.attachments) ? payload.attachments : []);

    // Reuse completed compilation from checkpoint if previous attempt failed during final DB flush
    let resolutionResult: {
      compiledProject: any;
      resolutionReport: any;
    } | null = job.checkpoint?.completedProduction || null;

    if (!resolutionResult) {
      if (steps.some((s) => s.key === 'searching_visual_assets')) {
        steps = withStepPatch(steps, 'searching_visual_assets', (s) => ({
          ...s,
          status: s.status === 'completed' ? 'completed' : 'running',
          startedAt: s.startedAt || nowIso(),
          progressPercent: s.status === 'completed' ? 100 : 0,
        }));
        await commitProgress({ steps, currentStepKey: 'searching_visual_assets' });
      }

      let activeAssetCheckpoint = job.checkpoint?.assetResolutionCheckpoint || null;

      resolutionResult = await CreativeAssetIntelligenceService.resolveAndCompilePlan(plan, {
        projectId: job.projectId,
        includeStockMedia: payload.includeStockMedia !== false,
        includeSfx: payload.includeSfx !== false,
        generateVoiceover: payload.generateVoiceover !== false,
        adjustDurationToVoiceover: true,
        userMusicUrl: userMusic?.url,
        userMusicTitle: userMusic?.name,
        userMusicDurationSec: userMusic?.durationSec,
        existingResolvedAssets: payload.existingResolvedAssets || undefined,
        signal,
        resumeCheckpoint: activeAssetCheckpoint,
        onProgress: async (ev) => {
          if (ev.checkpoint) {
            activeAssetCheckpoint = ev.checkpoint;
          }
          const ts = nowIso();
          if (ev.phase === 'visuals') {
            if (steps.some((s) => s.key === 'searching_visual_assets')) {
              steps = withStepPatch(steps, 'searching_visual_assets', (s) => ({
                ...s,
                status: ev.progressPercent >= 100 ? 'completed' : 'running',
                startedAt: s.startedAt || ts,
                endedAt: ev.progressPercent >= 100 ? ts : undefined,
                progressPercent: ev.progressPercent,
                detailAr: ev.detailAr,
                detailEn: ev.detailEn,
              }));
            }
            if (steps.some((s) => s.key === 'preparing_scenes')) {
              steps = withStepPatch(steps, 'preparing_scenes', (s) => ({
                ...s,
                status: ev.progressPercent >= 100 ? 'completed' : 'running',
                startedAt: s.startedAt || ts,
                endedAt: ev.progressPercent >= 100 ? ts : undefined,
                progressPercent: ev.progressPercent,
              }));
            }
            await commitProgress({
              steps,
              currentStepKey: ev.progressPercent >= 100 ? 'motion_and_camera' : 'searching_visual_assets',
              checkpoint: ev.checkpoint
                ? { ...(job.checkpoint || {}), assetResolutionCheckpoint: ev.checkpoint }
                : undefined,
            });
          } else if (ev.phase === 'sfx' && steps.some((s) => s.key === 'generating_sfx')) {
            steps = withStepPatch(steps, 'generating_sfx', (s) => ({
              ...s,
              status: 'running',
              startedAt: s.startedAt || ts,
              progressPercent: ev.progressPercent,
              detailAr: ev.detailAr,
              detailEn: ev.detailEn,
            }));
            await commitProgress({ steps, currentStepKey: 'generating_sfx' });
          } else if (ev.phase === 'voiceover' && steps.some((s) => s.key === 'generating_voiceover')) {
            steps = withStepPatch(steps, 'generating_voiceover', (s) => ({
              ...s,
              status: 'running',
              startedAt: s.startedAt || ts,
              progressPercent: ev.progressPercent,
              detailAr: ev.detailAr,
              detailEn: ev.detailEn,
            }));
            await commitProgress({ steps, currentStepKey: 'generating_voiceover' });
          } else if (ev.phase === 'compiling_motion') {
            for (const audioKey of ['generating_voiceover', 'generating_sfx'] as CreationJobStepKey[]) {
              steps = withStepPatch(steps, audioKey, (s) =>
                s.status === 'completed'
                  ? s
                  : { ...s, status: 'completed', progressPercent: 100, startedAt: s.startedAt || ts, endedAt: ts }
              );
            }
            steps = withStepPatch(steps, 'motion_and_camera', (s) => ({
              ...s,
              status: 'running',
              startedAt: s.startedAt || ts,
              progressPercent: 70,
              detailAr: ev.detailAr,
              detailEn: ev.detailEn,
            }));
            await commitProgress({ steps, currentStepKey: 'motion_and_camera' });
          } else if (ev.phase === 'assembled') {
            const finishKeys: CreationJobStepKey[] = [
              'motion_and_camera',
              'syncing_audio',
              'assembling_video',
            ];
            for (const fk of finishKeys) {
              steps = withStepPatch(steps, fk, (s) => ({
                ...s,
                status: 'completed',
                startedAt: s.startedAt || ts,
                endedAt: ts,
                progressPercent: 100,
              }));
            }
            steps = withStepPatch(steps, 'preparing_preview', (s) => ({
              ...s,
              status: 'running',
              startedAt: ts,
              progressPercent: 50,
              detailAr: 'حفظ النتائج وتجهيز المعاينة...',
              detailEn: 'Saving assets and preparing player preview...',
            }));
            await commitProgress({ steps, currentStepKey: 'preparing_preview' });
          }
        },
      });

      await commitProgress({
        checkpoint: {
          ...(job.checkpoint || {}),
          completedProduction: resolutionResult,
        },
      });
    }

    const { compiledProject, resolutionReport } = resolutionResult;
    const ts = nowIso();
    steps = steps.map((s) =>
      s.status === 'completed' ? s : { ...s, status: 'completed', progressPercent: 100, startedAt: s.startedAt || ts, endedAt: ts }
    );

    await CreationJobRunner.persistProductionResultToProject({
      projectId: job.projectId,
      jobId: job.id,
      engine: 'creative_brain',
      plan,
      compiledProject,
      resolutionReport,
      uiLocale,
    });

    const completedJob = await updateCreationJobProgress(job.id, {
      status: 'completed',
      currentStepKey: steps[steps.length - 1]?.key || null,
      steps,
      progressPercent: 100,
      completedAt: ts,
      resultSummary: {
        engine: 'creative_brain',
        planId: plan.planId,
        sceneCount: compiledProject.scenes.length,
        totalDurationSec: compiledProject.totalDurationSec,
        realVisualsBound: resolutionReport.summary?.realVisualsBound || 0,
        voiceoversGenerated: resolutionReport.summary?.voiceoversGenerated || 0,
        sfxBound: resolutionReport.summary?.sfxBound || 0,
      },
    });
    if (completedJob) broadcastJobUpdate(completedJob);
  }

  private static async persistAnalysisResultToProject(params: {
    projectId: string;
    jobId: string;
    engine: CreationAIEngine;
    plan?: CreativeProductionPlan;
    classicPlan?: GeneratedDirectorPlan;
    uiLocale: 'ar' | 'en';
    storyboardTitle: string;
    sceneCount: number;
  }) {
    const blocks = (await readProjectBlocksRawSql(params.projectId)) || {};
    const existingMeta = blocks.aiMetadata || {};
    const existingChat: CreationChatState = existingMeta.creationChat || {
      version: '1.0',
      stage: 'awaiting_approval',
      selectedEngine: params.engine,
      attachments: [],
      messages: [],
    };

    const planId = params.engine === 'classic_director' ? params.classicPlan?.planId : params.plan?.planId;
    const msgId = `msg_analysis_${params.jobId}`;
    const alreadyHasMsg = existingChat.messages.some((m) => m.id === msgId);
    const assistantMsg: CreationChatMessage = {
      id: msgId,
      role: 'assistant',
      kind: 'creative_analysis',
      engine: params.engine,
      content:
        params.uiLocale === 'ar'
          ? `أنهى محرك الإنتاج تحليل مشروعك ووضع مقترح "${params.storyboardTitle}" (${params.sceneCount} مشاهد). راجع المشاهد واضغط "الموافقة وإنتاج الفيديو" أو اطلب أي تعديل.`
          : `Designed a ${params.sceneCount}-scene storyboard for "${params.storyboardTitle}". Review the scenes below, request changes if needed, or approve & produce.`,
      createdAt: nowIso(),
      planId,
      jobId: params.jobId,
    };

    if (params.engine === 'classic_director' && params.classicPlan) {
      await mergeProjectAiMetadataAtomic(params.projectId, {
        activeCreationEngine: 'classic_director',
        classicDirectorPlan: params.classicPlan as any,
        creationChat: {
          ...existingChat,
          selectedEngine: 'classic_director',
          stage: 'awaiting_approval',
          activeJobId: undefined,
          lastJobId: params.jobId,
          messages: alreadyHasMsg ? existingChat.messages : [...existingChat.messages, assistantMsg],
        },
      });
      return;
    }

    const creativePlan = params.plan;
    if (creativePlan) {
      const prevHistory = Array.isArray(existingMeta.creativePlanHistory) ? existingMeta.creativePlanHistory : [];
      const nextHistory = [
        {
          planId: creativePlan.planId,
          title: creativePlan.title,
          createdAt: creativePlan.createdAt,
          sceneCount: creativePlan.scenes.length,
          schemaVersion: creativePlan.schemaVersion,
        },
        ...prevHistory.filter((h: any) => h?.planId !== creativePlan.planId),
      ].slice(0, 12);

      await mergeProjectAiMetadataAtomic(params.projectId, {
        activeCreationEngine: 'creative_brain',
        creativeProductionPlan: creativePlan,
        creativePlanHistory: nextHistory,
        creationChat: {
          ...existingChat,
          selectedEngine: 'creative_brain',
          stage: 'awaiting_approval',
          activeJobId: undefined,
          lastJobId: params.jobId,
          messages: alreadyHasMsg ? existingChat.messages : [...existingChat.messages, assistantMsg],
        },
      });
    }
  }

  private static async persistProductionResultToProject(params: {
    projectId: string;
    jobId: string;
    engine: CreationAIEngine;
    plan?: CreativeProductionPlan;
    compiledProject?: any;
    resolutionReport?: any;
    classicPlan?: GeneratedDirectorPlan;
    classicProduction?: ClassicDirectorProductionSnapshot;
    classicBuiltResult?: any;
    summaryCounts?: { visualsCount: number; voCount: number; sfxCount: number };
    uiLocale: 'ar' | 'en';
  }) {
    const blocks = (await readProjectBlocksRawSql(params.projectId)) || {};
    const existingMeta = blocks.aiMetadata || {};
    const existingChat: CreationChatState = existingMeta.creationChat || {
      version: '1.0',
      stage: 'ready',
      selectedEngine: params.engine,
      attachments: [],
      messages: [],
    };

    const msgId = `msg_production_${params.jobId}`;
    const alreadyHasMsg = existingChat.messages.some((m) => m.id === msgId);

    if (params.engine === 'classic_director' && params.classicProduction && params.classicBuiltResult) {
      const visualsCount = params.summaryCounts?.visualsCount ?? 0;
      const voCount = params.summaryCounts?.voCount ?? 0;
      const sfxCount = params.summaryCounts?.sfxCount ?? 0;
      const assistantMsg: CreationChatMessage = {
        id: msgId,
        role: 'assistant',
        kind: 'production_result',
        engine: 'classic_director',
        content:
          params.uiLocale === 'ar'
            ? `تم إنشاء الفيديو بنجاح! تم بناء ${params.classicProduction.scenes.length} مشاهد على التايملاين (${visualsCount} وسائط، ${voCount} تعليق صوتي، ${sfxCount} مؤثرات). يمكنك المعاينة الآن أو التصدير أو الفتح في الاستوديو.`
            : `Video production complete! Built ${params.classicProduction.scenes.length} timeline scenes (${visualsCount} media visuals, ${voCount} voiceovers, ${sfxCount} SFX). Preview, export MP4, or open in Studio.`,
        createdAt: nowIso(),
        planId: params.classicProduction.planId,
        jobId: params.jobId,
      };
      const summaryStr =
        params.uiLocale === 'ar'
          ? `${visualsCount} وسائط • ${voCount} تعليق صوتي • ${sfxCount} مؤثرات`
          : `${visualsCount} media • ${voCount} voiceovers • ${sfxCount} SFX`;

      await persistClassicDirectorProjectBlocksAtomic({
        projectId: params.projectId,
        builtProject: params.classicBuiltResult,
        aiMetadataPatch: {
          activeCreationEngine: 'classic_director',
          classicDirectorPlan: params.classicPlan as any,
          classicDirectorProduction: params.classicProduction,
          creationChat: {
            ...existingChat,
            selectedEngine: 'classic_director',
            stage: 'ready',
            activeJobId: undefined,
            lastJobId: params.jobId,
            approvedPlanId: params.classicProduction.planId,
            approvedAt: existingChat.approvedAt || nowIso(),
            lastProductionCompletedAt: nowIso(),
            lastProductionSummary: summaryStr,
            messages: alreadyHasMsg ? existingChat.messages : [...existingChat.messages, assistantMsg],
          },
        },
      });
      return;
    }

    if (params.plan && params.compiledProject) {
      const visualsCount = params.resolutionReport?.summary?.realVisualsBound || 0;
      const voCount = params.resolutionReport?.summary?.voiceoversGenerated || 0;
      const sfxCount = params.resolutionReport?.summary?.sfxBound || 0;

      const assistantMsg: CreationChatMessage = {
        id: msgId,
        role: 'assistant',
        kind: 'production_result',
        engine: 'creative_brain',
        content:
          params.uiLocale === 'ar'
            ? `تم إنشاء الفيديو بنجاح! تم تجهيز ${params.compiledProject.scenes.length} مشاهد وربط ${visualsCount} وسائط و${voCount} تعليق صوتي. يمكنك المعاينة الآن أو التصدير أو الفتح في الاستوديو.`
            : `Video production complete! Compiled ${params.compiledProject.scenes.length} scenes (${visualsCount} bound visuals, ${voCount} voiceovers, ${sfxCount} SFX). Preview, export MP4 in your browser, or open in Studio.`,
        createdAt: nowIso(),
        planId: params.plan.planId,
        jobId: params.jobId,
      };

      const summaryStr =
        params.uiLocale === 'ar'
          ? `${visualsCount} وسائط • ${voCount} تعليق صوتي • ${sfxCount} مؤثرات`
          : `${visualsCount} media • ${voCount} voiceovers • ${sfxCount} SFX`;

      await mergeProjectAiMetadataAtomic(params.projectId, {
        activeCreationEngine: 'creative_brain',
        creativeProductionPlan: params.plan,
        compiledCreativeProject: params.compiledProject,
        creationChat: {
          ...existingChat,
          selectedEngine: 'creative_brain',
          stage: 'ready',
          activeJobId: undefined,
          lastJobId: params.jobId,
          approvedPlanId: params.plan.planId,
          approvedAt: existingChat.approvedAt || nowIso(),
          lastProductionCompletedAt: nowIso(),
          lastProductionSummary: summaryStr,
          messages: alreadyHasMsg ? existingChat.messages : [...existingChat.messages, assistantMsg],
        },
      });
    }
  }

  private static async syncChatOnFailureOrCancel(
    job: CreationProductionJobRecord,
    outcome: 'failed' | 'cancelled',
    errorText: string
  ) {
    try {
      const blocks = await readProjectBlocksRawSql(job.projectId);
      const existingChat = blocks?.aiMetadata?.creationChat as CreationChatState | undefined;
      if (!existingChat) return;

      const uiLocale = job.inputPayload?.uiLocale === 'en' ? 'en' : 'ar';
      const fallbackStage =
        blocks?.aiMetadata?.compiledCreativeProject
          ? 'ready'
          : blocks?.aiMetadata?.creativeProductionPlan
            ? 'awaiting_approval'
            : 'collecting_brief';

      const noteId = `msg_job_err_${job.id}_${job.retryCount}`;
      const alreadyHas = existingChat.messages.some((m) => m.id === noteId);
      const errMsg: CreationChatMessage = {
        id: noteId,
        role: 'assistant',
        kind: 'error',
        content:
          outcome === 'cancelled'
            ? uiLocale === 'ar'
              ? 'تم إيقاف عملية التنفيذ بناءً على طلبك.'
              : 'Production job was cancelled.'
            : uiLocale === 'ar'
              ? `تعذّر إكمال المهمة الخلفية: ${errorText}`
              : `Background job could not finish: ${errorText}`,
        createdAt: nowIso(),
        jobId: job.id,
      };

      await mergeProjectAiMetadataAtomic(job.projectId, {
        creationChat: {
          ...existingChat,
          stage: fallbackStage,
          activeJobId: undefined,
          lastJobId: job.id,
          messages: alreadyHas ? existingChat.messages : [...existingChat.messages, errMsg],
        },
      });
    } catch (err) {
      console.warn('[CreationJobRunner] Non-fatal sync on job failure warning:', err);
    }
  }
}
