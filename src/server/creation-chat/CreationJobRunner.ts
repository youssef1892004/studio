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
import { StudioDirectorProcessor } from '@/server/ai/director/StudioDirectorProcessor';
import { VoiceUnavailableError } from '@/server/adapters/ElevenLabsAdapter';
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
  listCreationJobsForProject,
  mergeProjectAiMetadataAtomic,
  persistClassicDirectorProjectBlocksAtomic,
  prepareRetryCreationJob,
  readProjectBlocksRawSql,
  renewCreationJobLease,
  requestCreationJobCancellation,
  updateCreationJobProgress,
} from './creation-jobs-db';
import { TargetedSceneCorrector } from '@/server/ai/creative-brain/TargetedSceneCorrector';
import {
  calculateVisionCostUsd,
  createEmptyJobCostAccounting,
  finalizeJobCostAccounting,
  mergeJobCostAccounting,
  type JobCostAccounting,
} from '@/lib/creation-chat/cost-accounting';
import {
  prepareReservationForCreationJobRetry,
  reconcileAllUnsettledAndAbandonedCreationJobs,
  reconcileCreationJobBillingOnce,
  verifyOrRecoverJobReservationBeforeExecution,
} from '@/server/credits/background-job-billing';
import {
  extendCreditReservationExpiry,
  releaseCredits,
} from '@/server/credits/credits.service';

const MAX_CONCURRENT_JOBS = 2;
const WORKER_ID = `node_worker_${process.pid}_${crypto.randomBytes(3).toString('hex')}`;

// Persist active singleton across Next.js HMR reloads cleanly via globalThis
const globalState = globalThis as unknown as {
  __muejamCreationJobEvents?: EventEmitter;
  __muejamActiveCreationJobs?: Map<string, AbortController>;
  __muejamWorkerStarted?: boolean;
  __muejamWorkerInterval?: ReturnType<typeof setInterval>;
  __muejamLastQueueClaimWarnAt?: number;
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

    const pollIntervalMs = process.env.NODE_ENV === 'production' ? 15_000 : 45_000;
    globalState.__muejamWorkerInterval = setInterval(() => {
      void CreationJobRunner.pumpQueue();
    }, pollIntervalMs);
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
    let updated = await requestCreationJobCancellation(jobId);
    const ctrl = activeAbortControllers.get(jobId);
    if (ctrl) {
      ctrl.abort();
    }
    // If the job was still 'queued', it transitioned directly to terminal 'cancelled'
    // without an active worker — immediately release its credit reservation.
    if (updated?.status === 'cancelled') {
      const reconciled = await reconcileCreationJobBillingOnce(jobId, WORKER_ID);
      if (reconciled) {
        updated = reconciled;
      }
    }
    if (updated) {
      broadcastJobUpdate(updated);
    }
    return updated;
  }

  public static async retryJob(jobId: string): Promise<CreationProductionJobRecord | null> {
    const existing = await getCreationJobById(jobId);
    if (!existing) return null;
    if (existing.status !== 'failed' && existing.status !== 'cancelled') {
      return null;
    }

    // Phase 3: Reconcile prior reservation if needed & preserve/create valid reservation before requeue
    const { nextBilling, createdNewReservation } =
      await prepareReservationForCreationJobRetry(existing);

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

    const nextInputPayload = {
      ...(existing.inputPayload || {}),
      billing: nextBilling,
    };

    const retried = await prepareRetryCreationJob(jobId, resetSteps, nextInputPayload);
    if (!retried) {
      if (createdNewReservation) {
        await releaseCredits(nextBilling.reservationId, 'concurrent_retry_conflict');
      }
      return null;
    }

    // Reflect activeJobId cleanly on project metadata for Creation Chat jobs only
    if (retried.jobType !== 'studio_director_generation') {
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
    }

    broadcastJobUpdate(retried);
    CreationJobRunner.kickJob(retried.id);
    return retried;
  }

  public static async pumpQueue(): Promise<void> {
    // Reconcile crash-abandoned jobs & any terminal jobs with unsettled reservations on startup/poll
    await reconcileAllUnsettledAndAbandonedCreationJobs().catch((err) => {
      console.warn('[CreationJobRunner] Billing reconciliation sweep warning:', err);
    });

    if (activeAbortControllers.size >= MAX_CONCURRENT_JOBS) return;

    while (activeAbortControllers.size < MAX_CONCURRENT_JOBS) {
      let claimed: CreationProductionJobRecord | null = null;
      try {
        claimed = await claimNextCreationJob(WORKER_ID, 90);
        globalState.__muejamLastQueueClaimWarnAt = 0;
      } catch (err) {
        const now = Date.now();
        const lastWarn = globalState.__muejamLastQueueClaimWarnAt || 0;
        if (now - lastWarn >= 60_000) {
          globalState.__muejamLastQueueClaimWarnAt = now;
          const msg = err instanceof Error ? err.message : String(err);
          const causeMsg =
            err && typeof err === 'object' && 'cause' in err && (err as { cause?: unknown }).cause
              ? (() => {
                  const c = (err as { cause: unknown }).cause;
                  return c instanceof Error ? c.message : String(c);
                })()
              : '';
          console.warn(
            `[CreationJobRunner] Queue claim check skipped: ${msg}${causeMsg ? ` (${causeMsg})` : ''}`
          );
        }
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

    // Phase 2 & 3 Pre-Execution Billing Gate:
    // A job must NEVER begin paid provider execution without an active confirmed reservation.
    const reservationGate = await verifyOrRecoverJobReservationBeforeExecution(job);
    if (!reservationGate.ok) {
      const ts = nowIso();
      steps = steps.map((s) =>
        s.status === 'completed'
          ? s
          : { ...s, status: 'failed', endedAt: ts, errorMessage: reservationGate.errorMessage }
      );
      const blockedJob = await updateCreationJobProgress(job.id, {
        status: 'failed',
        steps,
        completedAt: ts,
        errorCode: reservationGate.errorCode,
        errorMessage: reservationGate.errorMessage,
        expectedWorkerId: WORKER_ID,
      });
      await CreationJobRunner.syncChatOnFailureOrCancel(job, 'failed', reservationGate.errorMessage);
      if (blockedJob) broadcastJobUpdate(blockedJob);
      activeAbortControllers.delete(job.id);
      setImmediate(() => {
        void CreationJobRunner.pumpQueue();
      });
      return;
    }

    const activeReservationId = reservationGate.reservationId;
    job = {
      ...job,
      inputPayload: {
        ...(job.inputPayload || {}),
        billing: reservationGate.billing,
      },
    };

    let currentCheckpoint: Record<string, any> | null = job.checkpoint
      ? { ...job.checkpoint }
      : null;
    let leaseLost = false;
    let jobFinalized = false;
    let progressChain: Promise<CreationProductionJobRecord | null> = Promise.resolve(null);
    let heartbeatTicks = 0;

    const leaseInterval = setInterval(async () => {
      try {
        const renewed = await renewCreationJobLease(job.id, WORKER_ID, 90);
        if (!renewed) {
          leaseLost = true;
          controller.abort();
          return;
        }
        heartbeatTicks += 1;
        if (heartbeatTicks % 6 === 0) {
          await extendCreditReservationExpiry(activeReservationId, 15).catch(() => false);
        }
        const cancelReq = await isCreationJobCancellationRequested(job.id);
        if (cancelReq) {
          controller.abort();
        }
      } catch {
        // Keep trying while running
      }
    }, 5000);

    const commitProgress = (patch: {
      steps?: CreationJobStep[];
      currentStepKey?: CreationJobStepKey | null;
      progressPercent?: number;
      checkpoint?: Record<string, any>;
    }): Promise<CreationProductionJobRecord | null> => {
      const nextOp = progressChain.then(async () => {
        if (leaseLost || jobFinalized || controller.signal.aborted) {
          return null;
        }
        if (patch.steps) steps = patch.steps;
        if (patch.checkpoint !== undefined) {
          currentCheckpoint = patch.checkpoint
            ? { ...(currentCheckpoint || {}), ...patch.checkpoint }
            : null;
          job = { ...job, checkpoint: currentCheckpoint };
        }
        const pct =
          typeof patch.progressPercent === 'number'
            ? Math.max(0, Math.min(99, Math.round(patch.progressPercent)))
            : computeOverallJobProgress(steps);
        if (patch.currentStepKey !== undefined) {
          job = { ...job, currentStepKey: patch.currentStepKey };
        }
        const updated = await updateCreationJobProgress(job.id, {
          steps,
          currentStepKey: patch.currentStepKey ?? job.currentStepKey,
          progressPercent: pct,
          checkpoint: patch.checkpoint !== undefined ? currentCheckpoint : undefined,
          expectedWorkerId: WORKER_ID,
        });
        if (updated) {
          broadcastJobUpdate(updated);
        }
        return updated;
      }).catch((err) => {
        console.warn(`[CreationJobRunner] Progress commit warning for job ${job.id}:`, err);
        return null;
      });
      progressChain = nextOp;
      return nextOp;
    };

    try {
      const markTerminalReady = async () => {
        await progressChain;
        if (controller.signal.aborted || (await isCreationJobCancellationRequested(job.id))) {
          throw new Error('JOB_CANCELLED');
        }
        jobFinalized = true;
      };

      if (job.jobType === 'studio_director_generation') {
        await StudioDirectorProcessor.run({
          job,
          steps,
          workerId: WORKER_ID,
          signal: controller.signal,
          commitProgress,
          markTerminalReady,
        });
        const latestCompleted = await getCreationJobById(job.id);
        if (latestCompleted) {
          broadcastJobUpdate(latestCompleted);
        }
      } else if (job.jobType === 'creative_analysis') {
        await CreationJobRunner.runCreativeAnalysisJob({
          job,
          steps,
          signal: controller.signal,
          commitProgress,
          markTerminalReady,
        });
      } else {
        await CreationJobRunner.runVideoProductionJob({
          job,
          steps,
          signal: controller.signal,
          commitProgress,
          markTerminalReady,
        });
      }
    } catch (err: any) {
      await progressChain.catch(() => null);
      jobFinalized = true;
      if (!leaseLost) {
        const isCancelled =
          controller.signal.aborted ||
          (err instanceof CreativeBrainError && err.code === 'CANCELLED') ||
          err?.name === 'AbortError' ||
          err?.code === 'CANCELLED' ||
          err?.message === 'JOB_CANCELLED';

        const ts = nowIso();
        if (isCancelled) {
          steps = steps.map((s) =>
            s.status === 'running' ? { ...s, status: 'failed', endedAt: ts, errorMessage: 'Cancelled by user' } : s
          );
          const cancelledJob = await updateCreationJobProgress(job.id, {
            status: 'cancelled',
            steps,
            checkpoint: currentCheckpoint,
            completedAt: ts,
            errorCode: 'CANCELLED',
            errorMessage: 'Cancelled by user',
            expectedWorkerId: WORKER_ID,
          });
          if (cancelledJob) {
            await CreationJobRunner.syncChatOnFailureOrCancel(job, 'cancelled', 'Cancelled by user');
            broadcastJobUpdate(cancelledJob);
          }
        } else {
          const jobLocale = job.inputPayload?.uiLocale === 'en' ? 'en' : 'ar';
          const isVoiceErr =
            err instanceof VoiceUnavailableError ||
            err?.name === 'VoiceUnavailableError' ||
            err?.code === 'VOICE_UNAVAILABLE' ||
            err?.code === 'VOICE_SLOTS_FULL' ||
            err?.code === 'VOICE_NOT_FOUND';
          const message = isVoiceErr
            ? (jobLocale === 'ar' ? err?.messageAr : err?.messageEn) ||
              err?.message ||
              'Selected voice is unavailable.'
            : err?.message || 'Background execution failed unexpectedly.';
          const errorCode = isVoiceErr
            ? err?.code || 'VOICE_UNAVAILABLE'
            : err?.code || 'JOB_EXECUTION_FAILED';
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
            checkpoint: currentCheckpoint,
            completedAt: ts,
            errorCode,
            errorMessage: message,
            expectedWorkerId: WORKER_ID,
          });
          if (failedJob) {
            await CreationJobRunner.syncChatOnFailureOrCancel(job, 'failed', message);
            broadcastJobUpdate(failedJob);
          }
        }
      }
    } finally {
      clearInterval(leaseInterval);
      activeAbortControllers.delete(job.id);
      if (!leaseLost) {
        // Settle or release reservation ONLY AFTER final output and terminal job state are persisted
        try {
          const reconciledJob = await reconcileCreationJobBillingOnce(job.id, WORKER_ID);
          if (reconciledJob) {
            broadcastJobUpdate(reconciledJob);
          }
        } catch (billErr) {
          console.error(`[CreationJobRunner] Billing reconciliation error for job ${job.id}:`, billErr);
        }
      }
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
    markTerminalReady?: () => Promise<void>;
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

        draftPlan = await SceneDirectorService.generateStoryboardDraft(
          {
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
          },
          { signal }
        );

        await commitProgress({
          checkpoint: {
            completedClassicPlan: draftPlan,
          },
        });
      }

      await params.markTerminalReady?.();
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
        expectedWorkerId: WORKER_ID,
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
    let analysisCostAccounting: JobCostAccounting | null =
      job.checkpoint?.completedAnalysisCostAccounting || null;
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
        generatedPlan = {
          ...cached.plan,
          requestedDurationSec:
            cached.plan.requestedDurationSec ?? briefInput.durationSec ?? cached.plan.totalDurationSec,
        };
        usedPlanCache = true;
        const hitAcc = createEmptyJobCostAccounting();
        hitAcc.deepseek = {
          calls: 0,
          retries: 0,
          promptTokens: generatedPlan.modelAttribution?.promptTokens ?? 0,
          completionTokens: generatedPlan.modelAttribution?.completionTokens ?? 0,
          reasoningTokens: generatedPlan.modelAttribution?.reasoningTokens ?? 0,
          promptCacheHitTokens: 0,
          promptCacheMissTokens: 0,
          totalTokens: generatedPlan.modelAttribution?.totalTokens ?? 0,
          planCacheHit: true,
          costUsd: 0,
        };
        analysisCostAccounting = finalizeJobCostAccounting(hitAcc);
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
      const freshAcc = createEmptyJobCostAccounting();
      freshAcc.deepseek = {
        calls: result.telemetry?.providerCalls ?? result.attempts,
        retries: result.telemetry?.retryCount ?? Math.max(0, result.attempts - 1),
        promptTokens: usagePayload.prompt_tokens,
        completionTokens: usagePayload.completion_tokens,
        reasoningTokens:
          result.telemetry?.reasoningTokens ?? generatedPlan.modelAttribution?.reasoningTokens ?? 0,
        promptCacheHitTokens: usagePayload.prompt_cache_hit_tokens,
        promptCacheMissTokens: usagePayload.prompt_cache_miss_tokens,
        totalTokens: usagePayload.total_tokens,
        planCacheHit: false,
        costUsd: costBreakdown.totalCost,
      };
      analysisCostAccounting = finalizeJobCostAccounting(freshAcc);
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
          completedPlan: generatedPlan,
          completedAnalysisCostAccounting: analysisCostAccounting,
        },
      });
    }

    if (!analysisCostAccounting) {
      analysisCostAccounting = finalizeJobCostAccounting(createEmptyJobCostAccounting());
    }

    // Ensure final storyboard step is marked completed cleanly
    steps = steps.map((s) =>
      s.status === 'completed'
        ? s
        : { ...s, status: 'completed', progressPercent: 100, endedAt: s.endedAt || nowIso() }
    );

    await params.markTerminalReady?.();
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
      expectedWorkerId: WORKER_ID,
      resultSummary: {
        engine: 'creative_brain',
        planId: generatedPlan.planId,
        title: generatedPlan.title,
        sceneCount: generatedPlan.scenes.length,
        requestedDurationSec: generatedPlan.requestedDurationSec ?? briefInput.durationSec,
        totalDurationSec: generatedPlan.totalDurationSec,
        requestedModel: generatedPlan.modelAttribution?.requestedModel,
        returnedModel: generatedPlan.modelAttribution?.returnedModel,
        usedPlanCache,
        costAccounting: analysisCostAccounting,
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
    markTerminalReady?: () => Promise<void>;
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

      const projectBlocksForVoice = await readProjectBlocksRawSql(job.projectId).catch(() => null);
      const effectiveVoiceSettings =
        payload.voiceSettings || projectBlocksForVoice?.aiMetadata?.voiceSettings || undefined;

      if (!builtSnapshot || !builtResultForDb) {
        const classicUsageEvents: Array<{
          operationId?: string;
          attemptNumber: number;
          kind: 'elevenlabs_tts' | 'flux_image';
          sceneId?: string;
          sceneIndex: number;
          contentFingerprint?: string;
          assetKey?: string;
          text?: string;
          reused?: boolean;
        }> = Array.isArray(job.checkpoint?.classicUsageEvents)
          ? [...job.checkpoint.classicUsageEvents]
          : [];
        const seenClassicOpIds = new Set<string>(
          classicUsageEvents.map((e) => e.operationId).filter((id): id is string => Boolean(id))
        );
        const attemptNum = Number(job.inputPayload?.billing?.attemptNumber ?? job.retryCount ?? 0);

        const producedPlan = await SceneDirectorService.produceMediaForPlan({
          draftPlan,
          jobId: job.id,
          attemptNumber: attemptNum,
          signal,
          resumeCheckpoint: job.checkpoint?.classicDirectorCheckpoint || null,
          onSceneCheckpoint: async (directorCheckpoint) => {
            await commitProgress({
              checkpoint: {
                classicDirectorCheckpoint: directorCheckpoint,
                classicUsageEvents: [...classicUsageEvents],
              },
            });
          },
          onProviderUsage: async (usageEv) => {
            if (usageEv.reused) return;
            if (usageEv.operationId && seenClassicOpIds.has(usageEv.operationId)) {
              return;
            }
            if (usageEv.operationId) {
              seenClassicOpIds.add(usageEv.operationId);
            }
            classicUsageEvents.push({
              operationId: usageEv.operationId,
              attemptNumber: attemptNum,
              kind: usageEv.kind,
              sceneId: usageEv.sceneId,
              sceneIndex: usageEv.sceneIndex,
              contentFingerprint: usageEv.contentFingerprint,
              assetKey: usageEv.assetKey,
              text: usageEv.text,
              reused: false,
            });
            await commitProgress({
              checkpoint: { classicUsageEvents: [...classicUsageEvents] },
            });
          },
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
            voiceId: effectiveVoiceSettings?.defaultVoiceId,
            voiceName: effectiveVoiceSettings?.defaultVoiceName,
            voicePublicOwnerId: effectiveVoiceSettings?.defaultPublicOwnerId,
            narrationControls: effectiveVoiceSettings?.narrationControls,
            perSceneVoiceOverrides: effectiveVoiceSettings?.perSceneOverrides,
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
            completedClassicProduction: builtSnapshot,
            completedClassicBuilt: builtResultForDb,
            completedClassicCounts: summaryCounts,
          },
        });
      }

      await params.markTerminalReady?.();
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
        expectedWorkerId: WORKER_ID,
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
    const blocksSnapshot = (await readProjectBlocksRawSql(job.projectId)) || {};
    let plan: CreativeProductionPlan | null = payload.plan || null;
    if (!plan) {
      plan = blocksSnapshot?.aiMetadata?.creativeProductionPlan || null;
    }
    if (!plan) {
      throw new Error('Missing CreativeProductionPlan for video production job.');
    }

    const requestedDurationSec = Math.max(
      5,
      Number(
        payload.requestedDurationSec ??
          plan.requestedDurationSec ??
          blocksSnapshot?.aiMetadata?.creationChat?.activeBrief?.durationSec ??
          plan.totalDurationSec
      ) || 30
    );

    const userMusic = extractUserMusicAttachment(Array.isArray(payload.attachments) ? payload.attachments : []);

    // Lookup project jobs to aggregate prior DeepSeek planning cost & support single-scene repairs
    const projectJobs = await listCreationJobsForProject(job.projectId, 20).catch(() => []);
    const matchingAnalysisJob = projectJobs.find(
      (j) =>
        j.jobType === 'creative_analysis' &&
        j.status === 'completed' &&
        (j.resultSummary?.planId === plan?.planId || j.resultSummary?.costAccounting)
    );
    let analysisCostAccounting: JobCostAccounting | null =
      (matchingAnalysisJob?.resultSummary?.costAccounting as JobCostAccounting | undefined) || null;
    if (!analysisCostAccounting && plan.modelAttribution) {
      const pTok = plan.modelAttribution.promptTokens || 0;
      const cTok = plan.modelAttribution.completionTokens || 0;
      const est = calculateDeepSeekCost({
        prompt_tokens: pTok,
        completion_tokens: cTok,
        total_tokens: plan.modelAttribution.totalTokens || pTok + cTok,
        prompt_cache_hit_tokens: 0,
        prompt_cache_miss_tokens: pTok,
      });
      const baseAcc = createEmptyJobCostAccounting();
      baseAcc.deepseek = {
        calls: plan.modelAttribution.attempts || 1,
        retries: Math.max(0, (plan.modelAttribution.attempts || 1) - 1),
        promptTokens: pTok,
        completionTokens: cTok,
        reasoningTokens: plan.modelAttribution.reasoningTokens || 0,
        promptCacheHitTokens: 0,
        promptCacheMissTokens: pTok,
        totalTokens: plan.modelAttribution.totalTokens || pTok + cTok,
        planCacheHit: false,
        costUsd: est.totalCost,
      };
      analysisCostAccounting = finalizeJobCostAccounting(baseAcc);
    }

    // Determine if this run is a targeted single-scene repair rather than full project regeneration
    const explicitRepairIds: string[] = Array.isArray(payload.repairSceneIds)
      ? payload.repairSceneIds.filter((s: any) => typeof s === 'string' && s.trim().length > 0)
      : [];
    const checkpointRepairIds: string[] = Array.isArray(job.checkpoint?.failingSceneIds)
      ? job.checkpoint.failingSceneIds.filter((s: any) => typeof s === 'string' && s.trim().length > 0)
      : [];
    const repairSceneIdsToFix =
      explicitRepairIds.length > 0 ? explicitRepairIds : checkpointRepairIds;

    let resolutionResult: {
      compiledProject: any;
      resolutionReport: any;
      assetState?: any;
    } | null = null;

    if (repairSceneIdsToFix.length > 0) {
      const sourceCheckpointJob =
        job.checkpoint?.assetState && job.checkpoint?.completedProduction
          ? job
          : projectJobs.find((j) => j.checkpoint?.assetState && j.checkpoint?.completedProduction);

      if (sourceCheckpointJob?.checkpoint?.assetState && sourceCheckpointJob?.checkpoint?.completedProduction) {
        const prevProd = sourceCheckpointJob.checkpoint.completedProduction;
        const prevAssetState = sourceCheckpointJob.checkpoint.assetState;
        const repairHints: Record<string, string> = {
          ...(payload.repairHintsByScene || {}),
        };
        const prevRecs: Record<string, any> =
          sourceCheckpointJob.checkpoint.recommendedRepairsByScene ||
          prevProd.compiledProject?.qualityGate?.recommendedRepairsByScene ||
          {};
        for (const sid of repairSceneIdsToFix) {
          if (!prevRecs[sid]) prevRecs[sid] = 'regenerate_scene_visual';
          if (!repairHints[sid]) {
            const targetScene = plan.scenes.find((s: any) => s.sceneId === sid);
            const isBrandReveal =
              targetScene?.artDirection?.compositionRole === 'brand_reveal' ||
              targetScene?.sceneNumber === plan.scenes.length;
            repairHints[sid] = isBrandReveal
              ? 'Ultra-clean dark obsidian glass architectural backdrop plate ONLY with subtle emerald/cyan rim light and empty smooth center surface, ZERO fake logos, ZERO emblems, ZERO baked-in text, ZERO placeholder blur.'
              : 'Regenerate clean physical architectural or product visual plate from scratch with zero baked-in text or placeholder blur.';
          }
        }

        const repaired = await TargetedSceneCorrector.applyTargetedRepairs({
          plan,
          compiledProject: prevProd.compiledProject,
          failingSceneIds: repairSceneIdsToFix,
          recommendedRepairsByScene: prevRecs,
          repairNotesByScene: repairHints,
          requestedDurationSec,
          sceneVisualAudits: prevAssetState.sceneVisualAudits,
          resolvedAssets: prevAssetState.resolvedAssets,
          resolvedSceneBackdrops: prevAssetState.resolvedSceneBackdrops,
          resolvedSceneMotionVideos: prevAssetState.resolvedSceneMotionVideos,
          resolvedVoiceovers: prevAssetState.resolvedVoiceovers,
          resolvedSfx: prevAssetState.resolvedSfx,
          resolvedMusic: prevAssetState.resolvedMusic,
        });

        plan = repaired.plan;
        const deltaAcc = createEmptyJobCostAccounting();
        deltaAcc.imageGeneration.generatedCount = repaired.repairCostDelta.generatedImages;
        deltaAcc.imageGeneration.regeneratedCount = repaired.repairCostDelta.regeneratedImages;
        deltaAcc.imageGeneration.costUsd = repaired.repairCostDelta.imageCostUsd;
        deltaAcc.vision = {
          calls: repaired.repairCostDelta.visionCalls,
          promptTokens: repaired.repairCostDelta.visionPromptTokens,
          completionTokens: repaired.repairCostDelta.visionCompletionTokens,
          totalTokens: repaired.repairCostDelta.visionTotalTokens,
          costUsd: repaired.repairCostDelta.visionCostUsd || calculateVisionCostUsd(
            repaired.repairCostDelta.visionPromptTokens,
            repaired.repairCostDelta.visionCompletionTokens
          ),
        };

        const mergedProdCost = mergeJobCostAccounting(
          prevProd.resolutionReport?.costAccounting,
          deltaAcc
        );

        const nextAssetState = {
          ...prevAssetState,
          resolvedAssets: repaired.workingAssets,
          resolvedSceneBackdrops: repaired.workingBackdrops,
          sceneVisualAudits: repaired.workingVisualAudits,
        };
        const nextReport = {
          ...prevProd.resolutionReport,
          planId: repaired.plan.planId,
          qualityGate: repaired.compiledProject.qualityGate,
          costAccounting: mergedProdCost,
          summary: {
            ...(prevProd.resolutionReport?.summary || {}),
            preRenderPassed: repaired.preRenderReport.passed,
            preRenderScore: repaired.preRenderReport.score,
            audioAuditPassed: repaired.compiledProject.audioAudit?.passed,
            warnings: Array.from(
              new Set([...(prevProd.resolutionReport?.summary?.warnings || []), ...repaired.notes])
            ),
          },
        };
        resolutionResult = {
          compiledProject: repaired.compiledProject,
          resolutionReport: nextReport,
          assetState: nextAssetState,
        };
      }
    }

    // Reuse completed passing checkpoint if failure happened solely during final DB flush
    if (
      !resolutionResult &&
      job.checkpoint?.completedProduction?.compiledProject?.qualityGate?.readyForDelivery === true
    ) {
      resolutionResult = {
        ...job.checkpoint.completedProduction,
        assetState: job.checkpoint.assetState,
      };
    }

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
      const effectiveVoiceSettings =
        payload.voiceSettings || blocksSnapshot?.aiMetadata?.voiceSettings || undefined;

      resolutionResult = await CreativeAssetIntelligenceService.resolveAndCompilePlan(plan, {
        projectId: job.projectId,
        requestedDurationSec,
        includeStockMedia: payload.includeStockMedia !== false,
        includeSfx: payload.includeSfx !== false,
        generateVoiceover: payload.generateVoiceover !== false,
        adjustDurationToVoiceover: true,
        voiceId: effectiveVoiceSettings?.defaultVoiceId,
        voiceName: effectiveVoiceSettings?.defaultVoiceName,
        voicePublicOwnerId: effectiveVoiceSettings?.defaultPublicOwnerId,
        narrationControls: effectiveVoiceSettings?.narrationControls,
        perSceneVoiceOverrides: effectiveVoiceSettings?.perSceneOverrides,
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
                ? { assetResolutionCheckpoint: ev.checkpoint }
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
              detailAr: 'فحص جودة المشاهد وحفظ النتائج...',
              detailEn: 'Checking scene visual quality & saving project state...',
            }));
            await commitProgress({ steps, currentStepKey: 'preparing_preview' });
          }
        },
      });
    }

    const { compiledProject, resolutionReport, assetState } = resolutionResult;
    const combinedCostAccounting = mergeJobCostAccounting(
      analysisCostAccounting,
      resolutionReport?.costAccounting
    );

    const qualityGate = compiledProject?.qualityGate || resolutionReport?.qualityGate;
    const audioPassed = compiledProject?.audioAudit?.passed !== false;
    const readyForDelivery =
      (qualityGate ? qualityGate.readyForDelivery && qualityGate.passed : true) && audioPassed;

    await commitProgress({
      checkpoint: {
        completedProduction: { compiledProject, resolutionReport },
        ...(assetState ? { assetState } : {}),
        failingSceneIds: qualityGate?.failingSceneIds || [],
        recommendedRepairsByScene: qualityGate?.recommendedRepairsByScene || {},
        unresolvedCriticalDefects: qualityGate?.unresolvedCriticalDefects || [],
      },
    });

    const ts = nowIso();
    if (!readyForDelivery) {
      const failingNums = (qualityGate?.unresolvedCriticalDefects || [])
        .map((d: any) => (d.sceneNumber > 0 ? `#${d.sceneNumber}` : null))
        .filter(Boolean);
      const uniqueNumsStr = Array.from(new Set(failingNums)).join(', ');
      const friendlyBlockerMsg =
        uiLocale === 'ar'
          ? `توقّف تجهيز الفيديو النهائي لأن ${uniqueNumsStr ? `المشهد (${uniqueNumsStr})` : 'أحد المشاهد'} يحتوي على خلل بصري أو صوتي حرج لم يُعالج بعد. اضغط "إعادة المحاولة" لإصلاح المشهد المتأثر فقط دون إعادة إنشاء المشروع بالكامل.`
          : `Final delivery was paused because ${uniqueNumsStr ? `scene(s) ${uniqueNumsStr}` : 'one or more scenes'} still has an unresolved critical quality defect. Retry to repair only the affected scene(s).`;

      steps = withStepPatch(steps, 'preparing_preview', (s) => ({
        ...s,
        status: 'failed',
        endedAt: ts,
        progressPercent: 95,
        detailAr: friendlyBlockerMsg,
        detailEn: friendlyBlockerMsg,
      }));

      await CreationJobRunner.persistBlockedQualityResultToProject({
        projectId: job.projectId,
        jobId: job.id,
        plan,
        compiledProject,
        costAccounting: combinedCostAccounting,
        message: friendlyBlockerMsg,
      });

      const failedJob = await updateCreationJobProgress(job.id, {
        status: 'failed',
        currentStepKey: 'preparing_preview',
        steps,
        progressPercent: 95,
        completedAt: ts,
        expectedWorkerId: WORKER_ID,
        errorCode: 'CRITICAL_VISUAL_DEFECT_UNRESOLVED',
        errorMessage: friendlyBlockerMsg,
        resultSummary: {
          engine: 'creative_brain',
          planId: plan.planId,
          sceneCount: compiledProject.scenes.length,
          requestedDurationSec,
          totalDurationSec: compiledProject.totalDurationSec,
          qualityGatePassed: false,
          readyForDelivery: false,
          preRenderScore: qualityGate?.score ?? 0,
          failingSceneIds: qualityGate?.failingSceneIds || [],
          unresolvedCriticalDefects: qualityGate?.unresolvedCriticalDefects || [],
          repairableSingleSceneOnly: true,
          costAccounting: combinedCostAccounting,
        },
      });
      if (failedJob) broadcastJobUpdate(failedJob);
      return;
    }

    await params.markTerminalReady?.();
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
      costAccounting: combinedCostAccounting,
      uiLocale,
    });

    const completedJob = await updateCreationJobProgress(job.id, {
      status: 'completed',
      currentStepKey: steps[steps.length - 1]?.key || null,
      steps,
      progressPercent: 100,
      completedAt: ts,
      expectedWorkerId: WORKER_ID,
      resultSummary: {
        engine: 'creative_brain',
        planId: plan.planId,
        sceneCount: compiledProject.scenes.length,
        requestedDurationSec,
        totalDurationSec: compiledProject.totalDurationSec,
        qualityGatePassed: true,
        readyForDelivery: true,
        preRenderScore: qualityGate?.score ?? resolutionReport?.summary?.preRenderScore ?? 100,
        voiceoverCoveragePercent: compiledProject.audioAudit?.voiceoverCoveragePercent ?? 100,
        realVisualsBound: resolutionReport.summary?.realVisualsBound || 0,
        voiceoversGenerated: resolutionReport.summary?.voiceoversGenerated || 0,
        sfxBound: resolutionReport.summary?.sfxBound || 0,
        costAccounting: combinedCostAccounting,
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
    costAccounting?: JobCostAccounting;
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
        ...(params.costAccounting ? { lastJobCostAccounting: params.costAccounting } : {}),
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

  private static async persistBlockedQualityResultToProject(params: {
    projectId: string;
    jobId: string;
    plan: CreativeProductionPlan;
    compiledProject: any;
    costAccounting?: JobCostAccounting;
    message: string;
  }) {
    const blocks = (await readProjectBlocksRawSql(params.projectId)) || {};
    const existingMeta = blocks.aiMetadata || {};
    const existingChat: CreationChatState = existingMeta.creationChat || {
      version: '1.0',
      stage: 'awaiting_approval',
      selectedEngine: 'creative_brain',
      attachments: [],
      messages: [],
    };
    const msgId = `msg_quality_block_${params.jobId}`;
    const alreadyHasMsg = existingChat.messages.some((m) => m.id === msgId);
    const errMsg: CreationChatMessage = {
      id: msgId,
      role: 'assistant',
      kind: 'error',
      engine: 'creative_brain',
      content: params.message,
      createdAt: nowIso(),
      planId: params.plan.planId,
      jobId: params.jobId,
    };
    await mergeProjectAiMetadataAtomic(params.projectId, {
      activeCreationEngine: 'creative_brain',
      creativeProductionPlan: params.plan,
      compiledCreativeProject: params.compiledProject,
      ...(params.costAccounting ? { lastJobCostAccounting: params.costAccounting } : {}),
      creationChat: {
        ...existingChat,
        selectedEngine: 'creative_brain',
        stage: 'awaiting_approval',
        activeJobId: undefined,
        lastJobId: params.jobId,
        messages: alreadyHasMsg ? existingChat.messages : [...existingChat.messages, errMsg],
      },
    });
  }

  private static async syncChatOnFailureOrCancel(
    job: CreationProductionJobRecord,
    outcome: 'failed' | 'cancelled',
    errorText: string
  ) {
    if (job.jobType === 'studio_director_generation') return;
    try {
      const blocks = await readProjectBlocksRawSql(job.projectId);
      const existingChat = blocks?.aiMetadata?.creationChat as CreationChatState | undefined;
      if (!existingChat) return;

      const uiLocale = job.inputPayload?.uiLocale === 'en' ? 'en' : 'ar';
      const existingCompiled = blocks?.aiMetadata?.compiledCreativeProject;
      const fallbackStage =
        existingCompiled && existingCompiled.qualityGate?.readyForDelivery !== false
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
