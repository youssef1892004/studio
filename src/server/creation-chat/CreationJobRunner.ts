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
import type {
  CreativeBriefInput,
  CreativeProductionPlan,
  CreativeScenePlan,
} from '@/lib/creative-brain/types';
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
  appendCreationJobSessionEventAtomic,
  finalizePausedCreationJob,
  getCreationJobById,
  isCreationJobCancellationRequested,
  isCreationJobPauseRequested,
  listCreationJobsForProject,
  mergeProjectAiMetadataAtomic,
  persistClassicDirectorProjectBlocksAtomic,
  prepareRetryCreationJob,
  readProjectBlocksRawSql,
  renewCreationJobLease,
  requestCreationJobCancellation,
  updateCreationJobProgress,
} from './creation-jobs-db';
import {
  createEmptySessionTelemetry,
  type CreationSessionEvent,
  type CreationSessionEventInput,
  type SceneSlotStatus,
  type SessionPerformanceTelemetry,
} from '@/lib/creation-chat/session-events';
import { normalizeProvisionalStoryboard } from '@/lib/creative-plan-contract';
import {
  SceneCompiler,
  type ProvisionalPlanStub,
} from '@/lib/creative-brain/compiler/SceneCompiler';
import type {
  CompiledSceneResult,
  ResolvedExternalAsset,
  ResolvedSfxTrack,
  ResolvedVoiceoverTrack,
} from '@/lib/creative-brain/compiler/types';
import { TargetedSceneCorrector } from '@/server/ai/creative-brain/TargetedSceneCorrector';
import type {
  AssetResolutionContext,
  AssetResolutionEvent,
  SceneAssetReadinessReport,
  SceneReadinessStatus,
  SfxProvenance,
  VisualAssetProvenance,
  VoiceoverProvenance,
} from '@/server/ai/creative-brain/CreativeAssetIntelligenceService';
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

class JobPausedInterrupt extends Error {
  public readonly code = 'JOB_PAUSED';
  constructor() {
    super('JOB_PAUSED');
    this.name = 'JobPausedInterrupt';
  }
}

function mapReadinessToSceneStatus(status: SceneReadinessStatus | string | undefined): SceneSlotStatus {
  switch (status) {
    case 'ready':
      return 'READY';
    case 'ready_with_optional_degradation':
      return 'DEGRADED_OPTIONAL';
    case 'blocked_critical':
      return 'BLOCKED_REQUIRED';
    case 'provisional':
      return 'PREVIEWABLE';
    default:
      return 'ASSET_PENDING';
  }
}

function mapAssetEventToSlotPatch(
  ev: Extract<AssetResolutionEvent, { type: 'asset_resolved' }>,
  generationSessionId: string
): import('@/lib/creative-brain/compiler/SceneCompiler').SceneAssetSlotPatch | null {
  const isVo =
    ev.requirementId === 'voiceover' ||
    ev.requirementId === `voiceover_${ev.sceneId}` ||
    'spokenScript' in (ev.provenance || {});
  if (isVo) {
    const voAsset = ev.asset as ResolvedVoiceoverTrack;
    const url = (voAsset?.proxyUrl || voAsset?.url || '').trim();
    if (!url) return null;
    return {
      kind: 'voiceover',
      requirementId: ev.requirementId,
      url: voAsset.url || url,
      proxyUrl: voAsset.proxyUrl,
      mediaType: 'audio',
      provider: ev.provider,
      durationSec: voAsset.durationSec,
      generationSessionId,
    };
  }

  const isSfx =
    'cueIndex' in (ev.provenance || {}) || ev.requirementId.includes('sfx');
  if (isSfx) {
    const sfxAsset = ev.asset as ResolvedSfxTrack;
    const sfxProv = ev.provenance as SfxProvenance;
    const url = (sfxAsset?.proxyUrl || sfxAsset?.url || '').trim();
    if (!url) return null;
    return {
      kind: 'sfx',
      requirementId: ev.requirementId,
      url: sfxAsset.url || url,
      proxyUrl: sfxAsset.proxyUrl,
      mediaType: 'audio',
      provider: ev.provider,
      providerAssetId: sfxProv.providerAssetId,
      title: sfxAsset.title || sfxProv.title,
      license: sfxAsset.license || sfxProv.license,
      rankingScore: sfxProv.rankingScore,
      matchReasons: sfxProv.matchReasons,
      durationSec: sfxAsset.durationSec,
      sfxIndex: sfxProv.cueIndex,
      sfxDescription: sfxProv.description,
      cueTimeOffsetSec: sfxProv.cueTimeOffsetSec,
      generationSessionId,
    };
  }

  const ext = ev.asset as ResolvedExternalAsset;
  const visProv = ev.provenance as VisualAssetProvenance;
  const url = (ext?.proxyUrl || ext?.url || '').trim();
  if (!url) return null;

  let kind: import('@/lib/creative-brain/compiler/SceneCompiler').SceneAssetSlotPatch['kind'] = 'visual';
  if (
    ev.requirementId.startsWith('atmospheric_broll_') ||
    ev.requirementId.startsWith('art_plate_') ||
    visProv?.layerRole === 'atmospheric_backdrop'
  ) {
    kind = 'backdrop';
  } else if (visProv?.layerRole === 'motion_overlay' || ev.requirementId.startsWith('motion_video_')) {
    kind = 'motion_video';
  } else if (ev.requirementId.includes('logo')) {
    kind = 'brand_logo';
  } else if (visProv?.decision === 'product_ui') {
    kind = 'product_media';
  }

  return {
    kind,
    requirementId: ev.requirementId,
    url: ext.url || url,
    proxyUrl: ext.proxyUrl,
    mediaType: ext.mediaType,
    provider: ev.provider || ext.provider,
    providerAssetId: ext.providerAssetId,
    sourcePageUrl: ext.sourcePageUrl,
    title: ext.title,
    rankingScore: ext.rankingScore,
    matchReasons: ext.matchReasons,
    generationSessionId,
  };
}

function buildAssetCheckpointFromContext(ctx: AssetResolutionContext) {
  const mergedVisuals: VisualAssetProvenance[] = [...ctx.visualDecisions];
  const mergedSfx: SfxProvenance[] = [...ctx.sfxResolutions];
  const mergedVos: VoiceoverProvenance[] = [...ctx.voiceoverResolutions];

  const coveredSceneNums = new Set<number>(Array.from(ctx.perSceneResults.keys()));
  const baseVisuals = mergedVisuals.filter((d) => !coveredSceneNums.has(d.sceneNumber));
  const baseSfx = mergedSfx.filter((s) => !coveredSceneNums.has(s.sceneNumber));
  const baseVos = mergedVos.filter((v) => !coveredSceneNums.has(v.sceneNumber));

  const sortedSceneNums = Array.from(ctx.perSceneResults.keys()).sort((a, b) => a - b);
  for (const num of sortedSceneNums) {
    const res = ctx.perSceneResults.get(num);
    if (!res) continue;
    baseVisuals.push(...res.visualDecisions);
    baseSfx.push(...res.sfxResolutions);
    baseVos.push(...res.voiceoverResolutions);
  }

  return {
    resolvedAssets: { ...ctx.resolvedAssets },
    resolvedSceneBackdrops: { ...ctx.resolvedSceneBackdrops },
    resolvedSceneMotionVideos: { ...ctx.resolvedSceneMotionVideos },
    resolvedVoiceovers: { ...ctx.resolvedVoiceovers },
    resolvedSfx: { ...ctx.resolvedSfx },
    ...(ctx.resolvedMusic ? { resolvedMusic: ctx.resolvedMusic } : {}),
    processedSceneNumbers: Array.from(ctx.alreadyDoneScenes).sort((a, b) => a - b),
    visualDecisions: baseVisuals,
    sfxResolutions: baseSfx,
    voiceoverResolutions: baseVos,
    usedStockIds: [...ctx.usedStockIds],
    usedSfxIds: [...ctx.usedSfxIds],
    sceneVisualAudits: { ...ctx.sceneVisualAudits },
  };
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

  public static nudge(): void {
    CreationJobRunner.ensureStarted();
    setImmediate(() => {
      void CreationJobRunner.pumpQueue();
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
      const cp = (updated.checkpoint || {}) as Record<string, any>;
      if (cp.generationSessionId || updated.inputPayload?.pipelineMode === 'progressive_live') {
        const genSessionId = String(
          cp.generationSessionId || updated.inputPayload?.generationSessionId || updated.id
        );
        const evRes = await appendCreationJobSessionEventAtomic(
          updated.id,
          {
            generationSessionId: genSessionId,
            jobId: updated.id,
            projectId: updated.projectId,
            type: 'generation_cancelled',
            payload: { cancelledAt: nowIso(), immediate: true },
          },
          undefined,
          { sessionState: 'cancelled' }
        ).catch(() => null);
        if (evRes) {
          updated = evRes.job;
          creationJobEvents.emit(`job_event:${updated.id}`, evRes.event);
        }
      }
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
        engine: job.engine,
        pipelineMode: job.inputPayload?.pipelineMode,
        hasAttachments: Boolean(job.inputPayload?.attachments?.length),
        plan: job.inputPayload?.plan || null,
        classicPlan: job.inputPayload?.classicPlan || null,
        briefInput: job.inputPayload?.briefInput || null,
        includeStockMedia: job.inputPayload?.includeStockMedia,
        includeSfx: job.inputPayload?.includeSfx,
        generateVoiceover: job.inputPayload?.generateVoiceover,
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
    let jobPaused = false;
    let progressChain: Promise<CreationProductionJobRecord | null> = Promise.resolve(null);
    let sessionEventChain: Promise<void> = Promise.resolve();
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

    const emitSessionEvent = (
      eventWithoutSeq: CreationSessionEventInput,
      extraCheckpointPatch?: Record<string, any>,
      options?: { bypassAbortGuard?: boolean }
    ): Promise<CreationSessionEvent | null> => {
      let emitted: CreationSessionEvent | null = null;
      const next = sessionEventChain
        .then(async () => {
          if (leaseLost || (!options?.bypassAbortGuard && controller.signal.aborted)) {
            return;
          }
          await progressChain.catch(() => null);
          const mergedExtra =
            extraCheckpointPatch || currentCheckpoint
              ? {
                  ...(currentCheckpoint || {}),
                  ...(extraCheckpointPatch || {}),
                }
              : undefined;
          const res = await appendCreationJobSessionEventAtomic(
            job.id,
            eventWithoutSeq,
            WORKER_ID,
            mergedExtra
          );
          if (res) {
            emitted = res.event;
            if (res.job.checkpoint) {
              currentCheckpoint = { ...res.job.checkpoint };
            }
            job = res.job;
            creationJobEvents.emit(`job_event:${job.id}`, res.event);
            broadcastJobUpdate(res.job);
          }
        })
        .catch((err) => {
          console.warn(`[CreationJobRunner] Session event warning for job ${job.id}:`, err);
        });
      sessionEventChain = next;
      return next.then(() => emitted);
    };

    try {
      const markTerminalReady = async () => {
        await Promise.all([progressChain, sessionEventChain]);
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
          emitSessionEvent,
          syncCheckpoint: (cpPatch: Record<string, any>) => {
            currentCheckpoint = { ...(currentCheckpoint || {}), ...cpPatch };
          },
          markTerminalReady,
        });
      }
    } catch (err: any) {
      await Promise.all([progressChain.catch(() => null), sessionEventChain.catch(() => null)]);
      const isPaused =
        err instanceof JobPausedInterrupt ||
        err?.code === 'JOB_PAUSED' ||
        err?.message === 'JOB_PAUSED';

      if (!leaseLost && isPaused) {
        // Cooperative pause yields safely back to queued state while preserving active credit reservation.
        jobPaused = true;
        jobFinalized = true;
        const latestPaused = await getCreationJobById(job.id).catch(() => null);
        if (latestPaused) {
          const latestCp = (latestPaused.checkpoint || {}) as Record<string, any>;
          const events = Array.isArray(latestCp.sessionEvents) ? latestCp.sessionEvents : [];
          const pausedEv = events[events.length - 1];
          if (pausedEv?.type === 'generation_paused') {
            creationJobEvents.emit(`job_event:${job.id}`, pausedEv);
          }
          broadcastJobUpdate(latestPaused);
        }
      } else {
        jobFinalized = true;
      }

      if (!leaseLost && !isPaused) {
        const isCancelled =
          controller.signal.aborted ||
          (err instanceof CreativeBrainError && err.code === 'CANCELLED') ||
          err?.name === 'AbortError' ||
          err?.code === 'CANCELLED' ||
          err?.message === 'JOB_CANCELLED';

        const isProgressive = Boolean(
          currentCheckpoint?.generationSessionId || job.inputPayload?.pipelineMode === 'progressive_live'
        );
        const genSessionId = String(
          currentCheckpoint?.generationSessionId ||
            job.inputPayload?.generationSessionId ||
            job.id
        );

        const ts = nowIso();
        if (isCancelled) {
          if (isProgressive) {
            // Preserve already-completed plan/scenes on cancel so no user work is lost
            if (currentCheckpoint?.completedPlan) {
              await mergeProjectAiMetadataAtomic(job.projectId, {
                activeCreationEngine: 'creative_brain',
                creativeProductionPlan: currentCheckpoint.completedPlan,
              }).catch(() => null);
            }
            await emitSessionEvent(
              {
                generationSessionId: genSessionId,
                jobId: job.id,
                projectId: job.projectId,
                type: 'generation_cancelled',
                payload: {
                  cancelledAt: ts,
                  preservedSceneCount: Object.keys(currentCheckpoint?.compiledScenes || {}).length,
                },
              },
              { sessionState: 'cancelled' },
              { bypassAbortGuard: true }
            );
          }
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
          if (isProgressive) {
            await emitSessionEvent(
              {
                generationSessionId: genSessionId,
                jobId: job.id,
                projectId: job.projectId,
                type: 'generation_failed',
                payload: {
                  errorCode,
                  errorMessage: message,
                  failedAt: ts,
                },
              },
              { sessionState: 'failed' },
              { bypassAbortGuard: true }
            );
          }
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
      if (!leaseLost && !jobPaused) {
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
    const rawBriefInput: CreativeBriefInput = payload.briefInput;
    const uiLocale: 'ar' | 'en' = payload.uiLocale === 'en' ? 'en' : 'ar';

    if (!rawBriefInput?.brief) {
      throw new Error('Missing video brief input inside queued creative analysis job.');
    }

    const attachments: CreationChatAttachment[] = Array.isArray(payload.attachments) ? payload.attachments : [];
    const prep = buildCreativeBriefFromChat({
      projectId: job.projectId,
      projectTitle: payload.projectTitle,
      briefText: rawBriefInput.brief,
      attachments,
      durationSec: rawBriefInput.durationSec,
      aspectRatio: rawBriefInput.aspectRatio || payload.aspectRatio,
      language: rawBriefInput.language,
      targetAudience: rawBriefInput.targetAudience,
      videoPurpose: rawBriefInput.creativeIntent || payload.creativeIntent || rawBriefInput.videoPurpose,
      brandName: rawBriefInput.brandIdentity?.brandName,
      primaryColor: rawBriefInput.brandIdentity?.primaryColor,
      accentColor: rawBriefInput.brandIdentity?.accentColor,
    });

    const mergeBrandIdentity = (
      inferred?: CreativeBriefInput['brandIdentity'],
      explicit?: CreativeBriefInput['brandIdentity']
    ): CreativeBriefInput['brandIdentity'] | undefined => {
      const merged = {
        ...(inferred || {}),
        ...(explicit
          ? Object.fromEntries(
              Object.entries(explicit).filter(
                ([, v]) => v !== undefined && v !== null && (typeof v !== 'string' || v.trim().length > 0)
              )
            )
          : {}),
      };
      return Object.keys(merged).length > 0 ? merged : undefined;
    };

    const mergedAvailableAssetsMap = new Map<string, NonNullable<CreativeBriefInput['availableAssets']>[number]>();
    for (const a of prep.input.availableAssets || []) {
      if (a?.id) mergedAvailableAssetsMap.set(a.id, a);
    }
    for (const a of rawBriefInput.availableAssets || []) {
      if (a?.id) mergedAvailableAssetsMap.set(a.id, a);
    }
    const mergedAvailableAssets = Array.from(mergedAvailableAssetsMap.values());

    const resolvedAspectRatio =
      rawBriefInput.aspectRatio || payload.aspectRatio || prep.input.aspectRatio || '16:9';
    const resolvedTargetPlatform =
      rawBriefInput.targetPlatform ||
      payload.targetPlatform ||
      rawBriefInput.platform ||
      prep.input.platform ||
      'youtube';
    const resolvedCreativeIntent =
      rawBriefInput.creativeIntent ||
      payload.creativeIntent ||
      rawBriefInput.videoPurpose ||
      prep.input.videoPurpose;

    const briefInput: CreativeBriefInput = {
      ...prep.input,
      ...rawBriefInput,
      aspectRatio: resolvedAspectRatio,
      platform: rawBriefInput.platform || resolvedTargetPlatform,
      targetPlatform: resolvedTargetPlatform,
      creativeIntent: resolvedCreativeIntent,
      videoPurpose: rawBriefInput.videoPurpose || resolvedCreativeIntent,
      brandIdentity: mergeBrandIdentity(prep.input.brandIdentity, rawBriefInput.brandIdentity),
      visualPreferences:
        rawBriefInput.visualPreferences || prep.input.visualPreferences
          ? {
              ...(prep.input.visualPreferences || {}),
              ...(rawBriefInput.visualPreferences || {}),
            }
          : undefined,
      availableAssets: mergedAvailableAssets.length > 0 ? mergedAvailableAssets : undefined,
      projectId: rawBriefInput.projectId || job.projectId,
    };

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
      progressPercent?: number;
      checkpoint?: Record<string, any>;
    }) => Promise<CreationProductionJobRecord | null>;
    emitSessionEvent?: (
      eventWithoutSeq: CreationSessionEventInput,
      extraCheckpointPatch?: Record<string, any>,
      options?: { bypassAbortGuard?: boolean }
    ) => Promise<CreationSessionEvent | null>;
    syncCheckpoint?: (cpPatch: Record<string, any>) => void;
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
    if (payload.pipelineMode === 'progressive_live') {
      return CreationJobRunner.executeProgressiveLiveProduction(params);
    }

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

  private static async executeProgressiveLiveProduction(params: {
    job: CreationProductionJobRecord;
    steps: CreationJobStep[];
    signal: AbortSignal;
    commitProgress: (patch: {
      steps?: CreationJobStep[];
      currentStepKey?: CreationJobStepKey | null;
      progressPercent?: number;
      checkpoint?: Record<string, any>;
    }) => Promise<CreationProductionJobRecord | null>;
    emitSessionEvent?: (
      eventWithoutSeq: CreationSessionEventInput,
      extraCheckpointPatch?: Record<string, any>,
      options?: { bypassAbortGuard?: boolean }
    ) => Promise<CreationSessionEvent | null>;
    syncCheckpoint?: (cpPatch: Record<string, any>) => void;
    markTerminalReady?: () => Promise<void>;
  }) {
    const { job, signal, commitProgress } = params;
    const payload = job.inputPayload || {};
    const uiLocale: 'ar' | 'en' = payload.uiLocale === 'en' ? 'en' : 'ar';
    const generationSessionId = String(
      job.checkpoint?.generationSessionId || payload.generationSessionId || job.id
    );
    const sessionStartedAtMs = Date.now();
    const blocksSnapshot = (await readProjectBlocksRawSql(job.projectId)) || {};

    let steps: CreationJobStep[] = [...params.steps];
    if (!steps.some((s) => s.key === 'understanding_brief') && !(payload.plan || job.checkpoint?.completedPlan)) {
      steps = buildInitialJobSteps('video_production', {
        engine: 'creative_brain',
        pipelineMode: 'progressive_live',
        hasAttachments: Boolean(payload.attachments?.length),
        plan: null,
        briefInput: payload.briefInput || null,
        includeStockMedia: payload.includeStockMedia,
        includeSfx: payload.includeSfx,
        generateVoiceover: payload.generateVoiceover,
      });
    }

    let ttfsMs: number | null = job.checkpoint?.telemetry?.ttfsMs ?? null;
    let ttfpMs: number | null = job.checkpoint?.telemetry?.ttfpMs ?? null;
    let stage1CompletedMs = 0;
    let stage2StartedMs = 0;
    let stage2CompletedMs = 0;
    let stage3CompletedMs = 0;

    let completedPlan: CreativeProductionPlan | null =
      payload.plan || job.checkpoint?.completedPlan || null;
    let analysisCostAccounting: JobCostAccounting | null =
      job.checkpoint?.completedAnalysisCostAccounting || null;
    const compiledScenesById: Record<string, CompiledSceneResult> = {
      ...(job.checkpoint?.compiledScenes || {}),
    };
    const sceneStatuses: Record<string, SceneSlotStatus> = {
      ...(job.checkpoint?.sceneStatuses || {}),
    };
    let latestCreativeCheckpoint: any = job.checkpoint?.creativeBrainCheckpoint || null;
    let activeAssetCtx: AssetResolutionContext | null = null;

    const emitEvent = async (
      type: CreationSessionEvent['type'],
      eventPayload: Record<string, any>,
      extra?: {
        sceneId?: string;
        requirementId?: string;
        checkpointPatch?: Record<string, any>;
        bypassAbortGuard?: boolean;
      }
    ) => {
      if (params.emitSessionEvent) {
        return params.emitSessionEvent(
          {
            generationSessionId,
            jobId: job.id,
            projectId: job.projectId,
            type,
            ...(extra?.sceneId ? { sceneId: extra.sceneId } : {}),
            ...(extra?.requirementId ? { requirementId: extra.requirementId } : {}),
            payload: eventPayload,
          },
          extra?.checkpointPatch,
          extra?.bypassAbortGuard ? { bypassAbortGuard: true } : undefined
        );
      }
      const res = await appendCreationJobSessionEventAtomic(
        job.id,
        {
          generationSessionId,
          jobId: job.id,
          projectId: job.projectId,
          type,
          ...(extra?.sceneId ? { sceneId: extra.sceneId } : {}),
          ...(extra?.requirementId ? { requirementId: extra.requirementId } : {}),
          payload: eventPayload,
        },
        WORKER_ID,
        extra?.checkpointPatch
      );
      if (res) {
        creationJobEvents.emit(`job_event:${job.id}`, res.event);
        broadcastJobUpdate(res.job);
        return res.event;
      }
      return null;
    };

    const buildTelemetrySnapshot = (
      combinedCostAcc?: JobCostAccounting,
      ctx?: AssetResolutionContext | null
    ): SessionPerformanceTelemetry => {
      const seenFreshStockQueries = new Set<string>();
      let duplicateStockQueries = 0;
      const allVisualDecisions = ctx
        ? buildAssetCheckpointFromContext(ctx).visualDecisions
        : (job.checkpoint?.assetResolutionCheckpoint?.visualDecisions as VisualAssetProvenance[] | undefined) || [];
      for (const vd of allVisualDecisions) {
        if (vd.reusedFromS3 || vd.decision !== 'pixabay_stock_to_s3') continue;
        for (const q of vd.queriesSearched || []) {
          const norm = q.trim().toLowerCase();
          if (!norm) continue;
          if (seenFreshStockQueries.has(norm)) {
            duplicateStockQueries += 1;
          } else {
            seenFreshStockQueries.add(norm);
          }
        }
      }
      const snap = ctx ? buildAssetCheckpointFromContext(ctx) : job.checkpoint?.assetResolutionCheckpoint;
      const reusedVisuals = (snap?.visualDecisions || []).filter((v: any) => Boolean(v?.reusedFromS3)).length;
      const reusedVos = (snap?.voiceoverResolutions || []).filter((v: any) => Boolean(v?.reusedFromS3)).length;
      const reusedSfx = (snap?.sfxResolutions || []).filter((s: any) => Boolean(s?.reusedFromS3)).length;
      const cooldownHits = (ctx?.warnings || []).filter((w) => w.toLowerCase().includes('cooldown')).length;

      return {
        ...createEmptySessionTelemetry(generationSessionId, sessionStartedAtMs),
        ttfsMs,
        ttfpMs,
        totalElapsedMs: Date.now() - sessionStartedAtMs,
        stageLatenciesMs: {
          ...(stage1CompletedMs > 0 ? { stage1Ms: stage1CompletedMs } : {}),
          ...(stage2CompletedMs > 0 && stage2StartedMs > 0
            ? { stage2Ms: stage2CompletedMs - stage2StartedMs }
            : {}),
          ...(stage3CompletedMs > 0 && stage1CompletedMs > 0
            ? { stage3AssetsAndCompileMs: stage3CompletedMs - stage1CompletedMs }
            : {}),
        },
        duplicateStockQueries,
        duplicateVisionAudits: 0,
        cacheHits: {
          planCacheHit: Boolean(analysisCostAccounting?.deepseek?.planCacheHit),
          s3AssetsReused: reusedVisuals + reusedVos + reusedSfx + (ctx?.musicCacheHit ? 1 : 0),
          sfxCooldownFastPaths: cooldownHits,
        },
        ...(combinedCostAcc ? { costAccounting: combinedCostAcc } : {}),
      };
    };

    const assertNotCancelled = async () => {
      if (signal.aborted || (await isCreationJobCancellationRequested(job.id))) {
        throw new Error('JOB_CANCELLED');
      }
    };

    const yieldPausedCleanly = async (
      activePlan: CreativeProductionPlan | null,
      ctx: AssetResolutionContext | null
    ): Promise<never> => {
      // Cooperative pause: any already-started paid HTTP request settled cleanly before reaching this boundary.
      const assetCp = ctx
        ? buildAssetCheckpointFromContext(ctx)
        : job.checkpoint?.assetResolutionCheckpoint;
      const pausePatch: Record<string, any> = {
        generationSessionId,
        compiledScenes: { ...compiledScenesById },
        sceneStatuses: { ...sceneStatuses },
        sceneReadinessBySceneId: ctx
          ? { ...ctx.sceneReadinessBySceneId }
          : job.checkpoint?.sceneReadinessBySceneId || {},
        ...(activePlan ? { completedPlan: activePlan } : {}),
        ...(latestCreativeCheckpoint ? { creativeBrainCheckpoint: latestCreativeCheckpoint } : {}),
        ...(assetCp ? { assetResolutionCheckpoint: assetCp } : {}),
        ...(analysisCostAccounting ? { completedAnalysisCostAccounting: analysisCostAccounting } : {}),
        telemetry: buildTelemetrySnapshot(analysisCostAccounting || undefined, ctx),
      };
      params.syncCheckpoint?.(pausePatch);
      await finalizePausedCreationJob(job.id, WORKER_ID, pausePatch);
      throw new JobPausedInterrupt();
    };

    const attachments: CreationChatAttachment[] = Array.isArray(payload.attachments)
      ? payload.attachments
      : [];
    const userMusic = extractUserMusicAttachment(attachments);
    const effectiveVoiceSettings =
      payload.voiceSettings || blocksSnapshot?.aiMetadata?.voiceSettings || undefined;

    const requestedDurationSec = Math.max(
      5,
      Number(
        payload.requestedDurationSec ??
          payload.briefInput?.durationSec ??
          completedPlan?.requestedDurationSec ??
          blocksSnapshot?.aiMetadata?.creationChat?.activeBrief?.durationSec ??
          completedPlan?.totalDurationSec
      ) || 30
    );

    const buildAssetOptions = (resumeAssetCp?: any) => ({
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
      ...(payload.providers ? { providers: payload.providers } : {}),
      signal,
      resumeCheckpoint: resumeAssetCp,
      onAssetEvent: async (ev: AssetResolutionEvent) => {
        if (ev.type === 'asset_resolution_started') {
          sceneStatuses[ev.sceneId] = 'ASSET_PENDING';
          await emitEvent(
            'asset_resolution_started',
            {
              sceneNumber: ev.sceneNumber,
              assetKind: ev.assetKind,
              required: ev.required,
              tier: ev.tier,
            },
            { sceneId: ev.sceneId, requirementId: ev.requirementId }
          );
          return;
        }
        if (ev.type === 'asset_resolved') {
          const patch = mapAssetEventToSlotPatch(ev, generationSessionId);
          if (patch && compiledScenesById[ev.sceneId]) {
            compiledScenesById[ev.sceneId] = SceneCompiler.patchSceneResolvedAsset(
              compiledScenesById[ev.sceneId],
              patch
            );
          }
          await emitEvent(
            'asset_resolved',
            {
              sceneNumber: ev.sceneNumber,
              required: ev.required,
              patchKind: patch?.kind,
              assetKind:
                patch?.kind === 'sfx'
                  ? 'sfx'
                  : patch?.kind === 'voiceover'
                    ? 'voiceover'
                    : (ev.provenance as { assetKind?: string } | undefined)?.assetKind,
              provider: ev.provider,
              asset: ev.asset,
              provenance: ev.provenance,
            },
            { sceneId: ev.sceneId, requirementId: ev.requirementId }
          );
          return;
        }
        if (ev.type === 'asset_rejected') {
          await emitEvent(
            'asset_rejected',
            {
              sceneNumber: ev.sceneNumber,
              required: ev.required,
              candidateId: ev.candidateId,
              reason: ev.reason,
              hardBlockers: ev.hardBlockers,
              willRetry: ev.willRetry,
            },
            { sceneId: ev.sceneId, requirementId: ev.requirementId }
          );
          return;
        }
        if (ev.type === 'scene_updated') {
          sceneStatuses[ev.sceneId] =
            ev.unresolvedRequiredCount === 0 ? 'PREVIEWABLE' : 'ASSET_PENDING';
          await emitEvent(
            'scene_updated',
            {
              sceneNumber: ev.sceneNumber,
              patchKind: ev.patchKind,
              unresolvedRequiredCount: ev.unresolvedRequiredCount,
              unresolvedOptionalCount: ev.unresolvedOptionalCount,
              compiledScene: compiledScenesById[ev.sceneId],
            },
            {
              sceneId: ev.sceneId,
              checkpointPatch: {
                compiledScenes: { ...compiledScenesById },
                sceneStatuses: { ...sceneStatuses },
              },
            }
          );
          return;
        }
        if (ev.type === 'scene_ready') {
          const mappedStatus = mapReadinessToSceneStatus(ev.status);
          sceneStatuses[ev.sceneId] = mappedStatus;
          const assetCpSnap = activeAssetCtx
            ? buildAssetCheckpointFromContext(activeAssetCtx)
            : undefined;
          await emitEvent(
            'scene_ready',
            {
              sceneNumber: ev.sceneNumber,
              status: mappedStatus,
              readinessStatus: ev.status,
              unresolvedRequiredIds: ev.unresolvedRequiredIds,
              degradedOptionalIds: ev.degradedOptionalIds,
              summary: ev.summary,
              compiledScene: compiledScenesById[ev.sceneId],
            },
            {
              sceneId: ev.sceneId,
              checkpointPatch: {
                compiledScenes: { ...compiledScenesById },
                sceneStatuses: { ...sceneStatuses },
                ...(assetCpSnap ? { assetResolutionCheckpoint: assetCpSnap } : {}),
                ...(activeAssetCtx
                  ? { sceneReadinessBySceneId: { ...activeAssetCtx.sceneReadinessBySceneId } }
                  : {}),
              },
            }
          );
        }
      },
    });

    const retryScope = job.checkpoint?.retryScope as
      | { scope?: 'scene' | 'asset' | 'full'; sceneId?: string; requirementId?: string }
      | undefined;

    await emitEvent('generation_started', {
      pipelineMode: 'progressive_live',
      generationSessionId,
      resumed: Boolean(completedPlan || latestCreativeCheckpoint),
      ...(retryScope ? { retryScope } : {}),
    });

    await assertNotCancelled();
    if (await isCreationJobPauseRequested(job.id).catch(() => false)) {
      await yieldPausedCleanly(completedPlan, activeAssetCtx);
    }

    // -------------------------------------------------------------------------
    // Path 1: Scoped single-scene / single-asset retry without re-running Stage 1/2 or healthy scenes
    // -------------------------------------------------------------------------
    if (
      completedPlan &&
      retryScope &&
      (retryScope.scope === 'scene' || retryScope.scope === 'asset') &&
      retryScope.sceneId
    ) {
      const targetScene = (completedPlan.scenes || []).find((s) => s.sceneId === retryScope.sceneId);
      if (!targetScene) {
        throw new Error(`Retry scene "${retryScope.sceneId}" not found in checkpointed plan.`);
      }

      if (!compiledScenesById[targetScene.sceneId]) {
        const sceneIdx = Math.max(0, targetScene.sceneNumber - 1);
        compiledScenesById[targetScene.sceneId] = SceneCompiler.compileProvisionalScene(
          completedPlan,
          targetScene,
          {
            sceneIndex: sceneIdx,
            expectedSceneCount: completedPlan.scenes.length,
            generationSessionId,
            aiSourceRevision: 1,
            provisional: true,
            isFinalScene: sceneIdx === completedPlan.scenes.length - 1,
          }
        );
      }

      const opts = buildAssetOptions(job.checkpoint?.assetResolutionCheckpoint || null);
      const ctx = CreativeAssetIntelligenceService.createAssetResolutionContext(completedPlan, opts);
      activeAssetCtx = ctx;

      if (retryScope.scope === 'asset' && retryScope.requirementId) {
        await CreativeAssetIntelligenceService.retrySingleAssetRequirement(
          completedPlan,
          retryScope.sceneId,
          retryScope.requirementId,
          ctx,
          opts
        );
      } else {
        ctx.alreadyDoneScenes.delete(targetScene.sceneNumber);
        await CreativeAssetIntelligenceService.resolveSingleSceneAssets(
          completedPlan,
          targetScene,
          ctx,
          opts
        );
      }
      ctx.alreadyDoneScenes.add(targetScene.sceneNumber);

      for (const sc of completedPlan.scenes || []) {
        if (sc.sceneNumber !== targetScene.sceneNumber && !ctx.alreadyDoneScenes.has(sc.sceneNumber)) {
          ctx.alreadyDoneScenes.add(sc.sceneNumber);
        }
      }
    } else {
      // -----------------------------------------------------------------------
      // Path 2: Fresh or Paused-Resumed Full Progressive Generation
      // -----------------------------------------------------------------------
      const rawBriefInput: CreativeBriefInput | undefined =
        payload.briefInput ||
        blocksSnapshot?.aiMetadata?.creationChat?.activeBrief ||
        undefined;

      if (!completedPlan && !rawBriefInput?.brief) {
        throw new Error('Missing CreativeBriefInput or CreativeProductionPlan for progressive job.');
      }

      // Maintain incremental provisional plan stub for concurrent provisional scene compilation & asset queue
      const macroForStub = latestCreativeCheckpoint?.macro || null;
      let planStub: CreativeProductionPlan | null = completedPlan
        ? { ...completedPlan }
        : macroForStub
          ? {
              schemaVersion: '1.0.0',
              planId: latestCreativeCheckpoint.planId || `plan_${job.id}`,
              createdAt: nowIso(),
              title: macroForStub.title || payload.projectTitle || 'Untitled Video',
              logline: macroForStub.logline || '',
              briefSummary: rawBriefInput?.brief || '',
              language:
                macroForStub.language ||
                (rawBriefInput?.language === 'en' ? 'en' : 'ar'),
              textDirection:
                (macroForStub.language || rawBriefInput?.language) === 'en' ? 'ltr' : 'rtl',
              platform: rawBriefInput?.platform || 'youtube',
              aspectRatio: rawBriefInput?.aspectRatio || '16:9',
              resolution:
                (rawBriefInput?.aspectRatio || '16:9') === '9:16'
                  ? { width: 1080, height: 1920, fps: 30 }
                  : (rawBriefInput?.aspectRatio || '16:9') === '1:1'
                    ? { width: 1080, height: 1080, fps: 30 }
                    : { width: 1920, height: 1080, fps: 30 },
              requestedDurationSec,
              totalDurationSec: Number(latestCreativeCheckpoint.timeCursor) || requestedDurationSec,
              modelAttribution: {
                provider: 'deepinfra',
                model: resolveCreativeBrainModel(),
                requestedModel: resolveCreativeBrainModel(),
                returnedModel: resolveCreativeBrainModel(),
                latencyMs: 0,
                attempts: 1,
              },
              creativeDirection: macroForStub.creativeDirection,
              storyboard: macroForStub.storyboard,
              scenes: Array.isArray(latestCreativeCheckpoint.expandedScenes)
                ? [...latestCreativeCheckpoint.expandedScenes]
                : [],
              audioDirection: macroForStub.audioDirection,
              downstreamIntegrationPath: {
                engine: 'remotion_direct',
                motionEngine: 'AIMotionDirectorEngine',
                compiler: 'SceneCompiler',
              } as any,
            }
          : null;

      const pendingAssetQueue: Array<{ scene: CreativeScenePlan; sceneIndex: number }> = [];
      const enqueuedSceneNumbers = new Set<number>();
      let activeWorkerCount = 0;
      let pauseTriggered = false;
      let workerFatalError: unknown = null;
      let drainResolvers: Array<() => void> = [];

      const baseOpts = buildAssetOptions(job.checkpoint?.assetResolutionCheckpoint || null);
      const ensureAssetContext = (): AssetResolutionContext => {
        if (activeAssetCtx) return activeAssetCtx;
        const seedPlan = planStub || completedPlan;
        if (!seedPlan) {
          throw new Error('Cannot initialize AssetResolutionContext before storyboard is ready.');
        }
        activeAssetCtx = CreativeAssetIntelligenceService.createAssetResolutionContext(
          seedPlan,
          baseOpts
        );
        return activeAssetCtx;
      };

      const checkNotifyDrain = () => {
        if (activeWorkerCount === 0 && (pendingAssetQueue.length === 0 || pauseTriggered)) {
          const resolvers = drainResolvers;
          drainResolvers = [];
          for (const r of resolvers) r();
        }
      };

      const ASSET_CONCURRENCY = 2;
      const pumpAssetWorkers = () => {
        if (workerFatalError || pauseTriggered || signal.aborted) {
          checkNotifyDrain();
          return;
        }
        const ctx = ensureAssetContext();
        while (
          !pauseTriggered &&
          !signal.aborted &&
          !workerFatalError &&
          activeWorkerCount < ASSET_CONCURRENCY &&
          pendingAssetQueue.length > 0
        ) {
          const item = pendingAssetQueue.shift()!;
          if (ctx.alreadyDoneScenes.has(item.scene.sceneNumber)) {
            continue;
          }
          activeWorkerCount += 1;
          void (async () => {
            try {
              if (await isCreationJobPauseRequested(job.id).catch(() => false)) {
                pauseTriggered = true;
                pendingAssetQueue.unshift(item);
                return;
              }
              await assertNotCancelled();
              const currentPlan = completedPlan || planStub!;
              await CreativeAssetIntelligenceService.resolveSingleSceneAssets(
                currentPlan,
                item.scene,
                ctx,
                baseOpts
              );
              ctx.alreadyDoneScenes.add(item.scene.sceneNumber);
            } catch (err) {
              if (!workerFatalError) {
                workerFatalError = err;
              }
            } finally {
              activeWorkerCount -= 1;
              pumpAssetWorkers();
            }
          })();
        }
        checkNotifyDrain();
      };

      const enqueueSceneForAssets = (scene: CreativeScenePlan, sceneIndex: number) => {
        if (enqueuedSceneNumbers.has(scene.sceneNumber)) return;
        enqueuedSceneNumbers.add(scene.sceneNumber);
        pendingAssetQueue.push({ scene, sceneIndex });
        pumpAssetWorkers();
      };

      const waitForAssetQueueDrain = async () => {
        pumpAssetWorkers();
        if (activeWorkerCount === 0 && (pendingAssetQueue.length === 0 || pauseTriggered)) {
          return;
        }
        await new Promise<void>((resolve) => {
          drainResolvers.push(resolve);
        });
      };

      const processedSceneNumSet = new Set<number>(
        Array.isArray(job.checkpoint?.assetResolutionCheckpoint?.processedSceneNumbers)
          ? job.checkpoint.assetResolutionCheckpoint.processedSceneNumbers
          : []
      );

      const enqueueCompiledSceneMaterialization = async (
        scene: CreativeScenePlan,
        sceneIndex: number,
        totalScenes: number
      ) => {
        if (planStub) {
          const withoutDup = (planStub.scenes || []).filter((s) => s.sceneId !== scene.sceneId);
          planStub.scenes = [...withoutDup, scene].sort((a, b) => a.sceneNumber - b.sceneNumber);
        }
        if (compiledScenesById[scene.sceneId] && processedSceneNumSet.has(scene.sceneNumber)) {
          enqueuedSceneNumbers.add(scene.sceneNumber);
          return;
        }
        sceneStatuses[scene.sceneId] = 'COMPOSING';
        const compiledScene =
          compiledScenesById[scene.sceneId] ||
          SceneCompiler.compileProvisionalScene(planStub || completedPlan!, scene, {
            sceneIndex,
            expectedSceneCount: totalScenes,
            generationSessionId,
            aiSourceRevision: 1,
            provisional: true,
            isFinalScene: sceneIndex === totalScenes - 1,
          });
        compiledScenesById[scene.sceneId] = compiledScene;
        sceneStatuses[scene.sceneId] = 'ASSET_PENDING';
        if (ttfpMs === null) {
          ttfpMs = Date.now() - sessionStartedAtMs;
        }
        await emitEvent(
          'scene_materialized',
          {
            sceneNumber: scene.sceneNumber,
            sceneIndex,
            totalScenes,
            compiledScene,
          },
          {
            sceneId: scene.sceneId,
            checkpointPatch: {
              compiledScenes: { ...compiledScenesById },
              sceneStatuses: { ...sceneStatuses },
              telemetry: buildTelemetrySnapshot(analysisCostAccounting || undefined, activeAssetCtx),
            },
          }
        );
        enqueueSceneForAssets(scene, sceneIndex);
      };

      // If resuming cleanly from an already-completed or partial checkpoint, materialize any ready scenes first
      if (completedPlan) {
        const scenes = completedPlan.scenes || [];
        for (let i = 0; i < scenes.length; i++) {
          await enqueueCompiledSceneMaterialization(scenes[i], i, scenes.length);
        }
      } else {
        if (latestCreativeCheckpoint?.expandedScenes?.length && planStub) {
          const total =
            latestCreativeCheckpoint.timedBeats?.length ||
            latestCreativeCheckpoint.expandedScenes.length;
          for (const sc of latestCreativeCheckpoint.expandedScenes as CreativeScenePlan[]) {
            await enqueueCompiledSceneMaterialization(
              sc,
              Math.max(0, sc.sceneNumber - 1),
              total
            );
          }
        }

        // Prepare CreativeBriefInput cleanly using the same chat/attachment helper as analysis jobs
        const prep = buildCreativeBriefFromChat({
          projectId: job.projectId,
          projectTitle: payload.projectTitle,
          briefText: rawBriefInput!.brief,
          attachments,
          durationSec: rawBriefInput!.durationSec ?? requestedDurationSec,
          aspectRatio: rawBriefInput!.aspectRatio || payload.aspectRatio,
          language: rawBriefInput!.language,
          targetAudience: rawBriefInput!.targetAudience,
          videoPurpose:
            rawBriefInput!.creativeIntent || payload.creativeIntent || rawBriefInput!.videoPurpose,
          brandName: rawBriefInput!.brandIdentity?.brandName,
          primaryColor: rawBriefInput!.brandIdentity?.primaryColor,
          accentColor: rawBriefInput!.brandIdentity?.accentColor,
        });
        const briefInput: CreativeBriefInput = {
          ...prep.input,
          ...rawBriefInput!,
          aspectRatio:
            rawBriefInput!.aspectRatio || payload.aspectRatio || prep.input.aspectRatio || '16:9',
          availableAssets:
            rawBriefInput!.availableAssets || prep.input.availableAssets,
        };

        const tsStart = nowIso();
        steps = withStepPatch(steps, 'understanding_brief', (s) => ({
          ...s,
          status: 'running',
          startedAt: tsStart,
          progressPercent: 40,
        }));
        await commitProgress({ steps, currentStepKey: 'understanding_brief' });

        // Local abort controller separates cooperative pause from user cancel so settled batches survive pause cleanly
        const stageAbortController = new AbortController();
        const onParentAbort = () => stageAbortController.abort();
        signal.addEventListener('abort', onParentAbort, { once: true });

        try {
          const planResult = await CreativeBrainService.generateProductionPlan(briefInput, {
            generationSessionId,
            modelOverride: resolveCreativeBrainModel(),
            provider: payload.llmProvider,
            signal: stageAbortController.signal,
            resumeCheckpoint: latestCreativeCheckpoint,
            onProgressiveEvent: async (ev) => {
              const evTs = nowIso();
              if (ev.type === 'brief_analyzed') {
                steps = withStepPatch(steps, 'understanding_brief', (s) => ({
                  ...s,
                  status: 'completed',
                  startedAt: s.startedAt || evTs,
                  endedAt: evTs,
                  progressPercent: 100,
                }));
                steps = withStepPatch(steps, 'building_creative_vision', (s) => ({
                  ...s,
                  status: 'completed',
                  startedAt: s.startedAt || evTs,
                  endedAt: evTs,
                  progressPercent: 100,
                }));
                steps = withStepPatch(steps, 'designing_storyboard', (s) => ({
                  ...s,
                  status: 'running',
                  startedAt: s.startedAt || evTs,
                  progressPercent: 25,
                }));
                await emitEvent('brief_analyzed', {
                  title: ev.title,
                  logline: ev.logline,
                  aspectRatio: ev.aspectRatio,
                  language: ev.language,
                  totalDurationSec: ev.totalDurationSec,
                  requiresVoiceover: ev.requiresVoiceover,
                  creativeDirection: ev.creativeDirection,
                });
                return;
              }

              if (ev.type === 'storyboard_ready') {
                stage1CompletedMs = Date.now() - sessionStartedAtMs;
                ttfsMs = stage1CompletedMs;
                stage2StartedMs = Date.now();
                const ar = briefInput.aspectRatio || '16:9';
                planStub = {
                  schemaVersion: '1.0.0',
                  planId: ev.planId,
                  createdAt: evTs,
                  title: ev.macro.title,
                  logline: ev.macro.logline,
                  briefSummary: briefInput.brief,
                  language:
                    ev.macro.language || (briefInput.language === 'en' ? 'en' : 'ar'),
                  textDirection:
                    (ev.macro.language || briefInput.language) === 'en' ? 'ltr' : 'rtl',
                  platform: briefInput.platform || 'youtube',
                  aspectRatio: ar,
                  resolution:
                    ar === '9:16'
                      ? { width: 1080, height: 1920, fps: 30 }
                      : ar === '1:1'
                        ? { width: 1080, height: 1080, fps: 30 }
                        : { width: 1920, height: 1080, fps: 30 },
                  requestedDurationSec,
                  totalDurationSec: ev.timedBeats.reduce((sum, b) => sum + b.durationSec, 0),
                  modelAttribution: {
                    provider: 'deepinfra',
                    model: resolveCreativeBrainModel(),
                    requestedModel: resolveCreativeBrainModel(),
                    returnedModel: resolveCreativeBrainModel(),
                    latencyMs: stage1CompletedMs,
                    attempts: 1,
                  },
                  creativeDirection: ev.macro.creativeDirection,
                  storyboard: ev.macro.storyboard,
                  scenes: [],
                  audioDirection: ev.macro.audioDirection,
                  downstreamIntegrationPath: {
                    engine: 'remotion_direct',
                    motionEngine: 'AIMotionDirectorEngine',
                    compiler: 'SceneCompiler',
                  } as any,
                };
                for (const beat of ev.timedBeats) {
                  const sid =
                    (beat as { sceneId?: string }).sceneId ||
                    `scene_${String(beat.sceneNumber).padStart(2, '0')}`;
                  sceneStatuses[sid] = 'PLANNED';
                }
                if (!latestCreativeCheckpoint) {
                  latestCreativeCheckpoint = {
                    macro: ev.macro,
                    timedBeats: ev.timedBeats,
                    timeCursor: ev.timedBeats.reduce((sum, b) => sum + b.durationSec, 0),
                    expandedScenes: [],
                    acc: {
                      promptTokens: 0,
                      completionTokens: 0,
                      reasoningTokens: 0,
                      promptCacheHitTokens: 0,
                      promptCacheMissTokens: 0,
                      totalTokens: 0,
                      providerCalls: 1,
                      retryCount: 0,
                      latencyMs: stage1CompletedMs,
                      costUsd: 0,
                    },
                  };
                  params.syncCheckpoint?.({ creativeBrainCheckpoint: latestCreativeCheckpoint });
                }
                await emitEvent(
                  'storyboard_ready',
                  {
                    planId: ev.planId,
                    macro: ev.macro,
                    timedBeats: ev.timedBeats,
                    requiresVoiceover: ev.requiresVoiceover,
                    provisionalContract: ev.provisionalContract,
                  },
                  {
                    checkpointPatch: {
                      sceneStatuses: { ...sceneStatuses },
                      telemetry: buildTelemetrySnapshot(),
                    },
                  }
                );
                await emitEvent(
                  'scene_slots_created',
                  {
                    planId: ev.planId,
                    slots: ev.timedBeats.map((b) => ({
                      sceneId:
                        (b as { sceneId?: string }).sceneId ||
                        `scene_${String(b.sceneNumber).padStart(2, '0')}`,
                      sceneNumber: b.sceneNumber,
                      durationSec: b.durationSec,
                      startTimeSec: b.startTimeSec,
                      endTimeSec: b.endTimeSec,
                      status: 'PLANNED',
                    })),
                  },
                  { checkpointPatch: { sceneStatuses: { ...sceneStatuses } } }
                );
                if (await isCreationJobPauseRequested(job.id).catch(() => false)) {
                  pauseTriggered = true;
                  stageAbortController.abort();
                }
                return;
              }

              if (ev.type === 'scene_planning_started') {
                await emitEvent('scene_planning_started', {
                  batchIndex: ev.batchIndex,
                  sceneNumbers: ev.sceneNumbers,
                  sceneIds: ev.sceneIds,
                });
                return;
              }

              if (ev.type === 'scene_plan_ready') {
                if (latestCreativeCheckpoint) {
                  const prevExpanded = Array.isArray(latestCreativeCheckpoint.expandedScenes)
                    ? latestCreativeCheckpoint.expandedScenes
                    : [];
                  latestCreativeCheckpoint = {
                    ...latestCreativeCheckpoint,
                    expandedScenes: [
                      ...prevExpanded.filter((s: CreativeScenePlan) => s.sceneId !== ev.scene.sceneId),
                      ev.scene,
                    ].sort((a: CreativeScenePlan, b: CreativeScenePlan) => a.sceneNumber - b.sceneNumber),
                  };
                }
                await emitEvent(
                  'scene_plan_ready',
                  {
                    sceneNumber: ev.scene.sceneNumber,
                    sceneIndex: ev.sceneIndex,
                    totalScenes: ev.totalScenes,
                    batchIndex: ev.batchIndex,
                    scene: ev.scene,
                  },
                  { sceneId: ev.scene.sceneId }
                );
                await enqueueCompiledSceneMaterialization(
                  ev.scene,
                  ev.sceneIndex,
                  ev.totalScenes
                );
                return;
              }

              if (ev.type === 'scene_batch_ready') {
                if (await isCreationJobPauseRequested(job.id).catch(() => false)) {
                  pauseTriggered = true;
                  stageAbortController.abort();
                }
              }
            },
            onEvent: async (legacyEv) => {
              if (legacyEv.checkpoint) {
                latestCreativeCheckpoint = legacyEv.checkpoint;
                params.syncCheckpoint?.({ creativeBrainCheckpoint: legacyEv.checkpoint });
              }
            },
          });

          stage2CompletedMs = Date.now();
          completedPlan = planResult.plan;
          const tStats = planResult.telemetry;
          const pTok = tStats?.promptTokens || 0;
          const cTok = tStats?.completionTokens || 0;
          const totTok = tStats?.totalTokens || pTok + cTok;
          const hitTok = tStats?.promptCacheHitTokens || 0;
          const missTok = tStats?.promptCacheMissTokens ?? Math.max(0, pTok - hitTok);
          const deepseekEst = calculateDeepSeekCost({
            prompt_tokens: pTok,
            completion_tokens: cTok,
            total_tokens: totTok,
            prompt_cache_hit_tokens: hitTok,
            prompt_cache_miss_tokens: missTok,
          });
          const acc = createEmptyJobCostAccounting();
          acc.deepseek = {
            calls: tStats?.providerCalls || planResult.attempts || 1,
            retries: tStats?.retryCount ?? Math.max(0, (planResult.attempts || 1) - 1),
            promptTokens: pTok,
            completionTokens: cTok,
            reasoningTokens: tStats?.reasoningTokens || 0,
            promptCacheHitTokens: hitTok,
            promptCacheMissTokens: missTok,
            totalTokens: totTok,
            planCacheHit: false,
            costUsd: deepseekEst.totalCost,
          };
          analysisCostAccounting = finalizeJobCostAccounting(acc);

          const tsDonePlan = nowIso();
          steps = withStepPatch(steps, 'designing_storyboard', (s) => ({
            ...s,
            status: 'completed',
            startedAt: s.startedAt || tsDonePlan,
            endedAt: tsDonePlan,
            progressPercent: 100,
          }));
          await commitProgress({
            steps,
            currentStepKey: 'searching_visual_assets',
            checkpoint: {
              completedPlan,
              completedAnalysisCostAccounting: analysisCostAccounting,
            },
          });

          // Ensure any scene not yet queued is queued now
          for (let i = 0; i < completedPlan.scenes.length; i++) {
            const sc = completedPlan.scenes[i];
            if (!enqueuedSceneNumbers.has(sc.sceneNumber)) {
              await enqueueCompiledSceneMaterialization(sc, i, completedPlan.scenes.length);
            }
          }
        } catch (stageErr) {
          if (pauseTriggered && !signal.aborted) {
            await waitForAssetQueueDrain();
            await yieldPausedCleanly(completedPlan, activeAssetCtx);
          }
          throw stageErr;
        } finally {
          signal.removeEventListener('abort', onParentAbort);
        }
      }

      await waitForAssetQueueDrain();
      if (workerFatalError) {
        throw workerFatalError;
      }
      if (pauseTriggered || (await isCreationJobPauseRequested(job.id).catch(() => false))) {
        await yieldPausedCleanly(completedPlan, activeAssetCtx);
      }
    }

    if (!completedPlan) {
      throw new Error('Completed production plan unavailable after Stage 2.');
    }

    await assertNotCancelled();
    if (await isCreationJobPauseRequested(job.id).catch(() => false)) {
      await yieldPausedCleanly(completedPlan, activeAssetCtx);
    }

    // Build authoritative AssetResolutionCheckpoint from progressive context so resolveAndCompilePlan
    // reuses 100% of already-resolved assets while completing music synthesis, duration fit,
    // PreRenderSceneReviewer, TargetedSceneCorrector, and master document assembly.
    const ctxRef = activeAssetCtx as AssetResolutionContext | null;
    const mergedResumeCheckpoint = ctxRef
      ? buildAssetCheckpointFromContext(ctxRef)
      : job.checkpoint?.assetResolutionCheckpoint || null;

    const finalCompileOpts = {
      ...buildAssetOptions(mergedResumeCheckpoint),
      ...(ctxRef && !payload.providers
        ? {
            providers: {
              stockProvider: ctxRef.stockProvider,
              imageProvider: ctxRef.deepInfraImage,
              visionProvider: ctxRef.deepInfraVision,
              sfxProvider: ctxRef.sfxProvider,
              elevenLabs: ctxRef.elevenLabs,
            },
          }
        : {}),
    };

    const { compiledProject, resolutionReport, assetState } =
      await CreativeAssetIntelligenceService.resolveAndCompilePlan(
        completedPlan,
        finalCompileOpts
      );

    stage3CompletedMs = Date.now();
    const combinedCostAccounting = mergeJobCostAccounting(
      analysisCostAccounting,
      resolutionReport?.costAccounting
    );
    const telemetrySnapshot = buildTelemetrySnapshot(combinedCostAccounting, ctxRef);

    const qualityGate = compiledProject?.qualityGate || resolutionReport?.qualityGate;
    const audioPassed = compiledProject?.audioAudit?.passed !== false;
    const readyForDelivery =
      (qualityGate ? qualityGate.readyForDelivery && qualityGate.passed : true) && audioPassed;

    const finalCheckpointPatch = {
      generationSessionId,
      completedPlan,
      ...(analysisCostAccounting ? { completedAnalysisCostAccounting: analysisCostAccounting } : {}),
      compiledScenes: { ...compiledScenesById },
      sceneStatuses: { ...sceneStatuses },
      sceneReadinessBySceneId: resolutionReport?.sceneReadinessBySceneId || ctxRef?.sceneReadinessBySceneId || {},
      completedProduction: { compiledProject, resolutionReport },
      ...(assetState ? { assetState } : {}),
      ...(mergedResumeCheckpoint ? { assetResolutionCheckpoint: mergedResumeCheckpoint } : {}),
      failingSceneIds: qualityGate?.failingSceneIds || [],
      recommendedRepairsByScene: qualityGate?.recommendedRepairsByScene || {},
      unresolvedCriticalDefects: qualityGate?.unresolvedCriticalDefects || [],
      retryScope: null,
      telemetry: telemetrySnapshot,
      sessionState: readyForDelivery ? 'completed' : 'failed',
    };

    await emitEvent('telemetry', { telemetry: telemetrySnapshot }, { checkpointPatch: finalCheckpointPatch });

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

      await CreationJobRunner.persistBlockedQualityResultToProject({
        projectId: job.projectId,
        jobId: job.id,
        plan: completedPlan,
        compiledProject,
        costAccounting: combinedCostAccounting,
        message: friendlyBlockerMsg,
      });

      await emitEvent(
        'generation_failed',
        {
          errorCode: 'CRITICAL_VISUAL_DEFECT_UNRESOLVED',
          errorMessage: friendlyBlockerMsg,
          failingSceneIds: qualityGate?.failingSceneIds || [],
          telemetry: telemetrySnapshot,
        },
        { checkpointPatch: finalCheckpointPatch }
      );

      steps = withStepPatch(steps, 'preparing_preview', (s) => ({
        ...s,
        status: 'failed',
        endedAt: ts,
        progressPercent: 95,
        detailAr: friendlyBlockerMsg,
        detailEn: friendlyBlockerMsg,
      }));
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
          pipelineMode: 'progressive_live',
          planId: completedPlan.planId,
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
          telemetry: telemetrySnapshot,
        },
      });
      if (failedJob) broadcastJobUpdate(failedJob);
      return;
    }

    await params.markTerminalReady?.();
    steps = steps.map((s) =>
      s.status === 'completed'
        ? s
        : {
            ...s,
            status: 'completed',
            progressPercent: 100,
            startedAt: s.startedAt || ts,
            endedAt: ts,
          }
    );

    await CreationJobRunner.persistProductionResultToProject({
      projectId: job.projectId,
      jobId: job.id,
      engine: 'creative_brain',
      plan: completedPlan,
      compiledProject,
      resolutionReport,
      costAccounting: combinedCostAccounting,
      uiLocale,
    });

    const resolvedMusicObj: any =
      assetState?.resolvedMusic ||
      (() => {
        const musicIt = (compiledProject.masterTimelineItems || []).find(
          (it: any) => it.type === 'music' && (it.audioUrl || it.url)
        );
        return musicIt
          ? {
              url: musicIt.audioUrl || musicIt.url,
              name: musicIt.name || 'Background Music',
              content: musicIt.content || 'Background Music',
              durationSec: musicIt.sourceDuration || musicIt.duration,
              volume: musicIt.volume ?? 0.3,
            }
          : undefined;
      })();

    await emitEvent(
      'generation_completed',
      {
        planId: completedPlan.planId,
        plan: completedPlan,
        compiledScenes: compiledProject.scenes,
        ...(resolvedMusicObj?.url
          ? {
              masterMusic: {
                url: resolvedMusicObj.proxyUrl || resolvedMusicObj.url,
                name: resolvedMusicObj.title || resolvedMusicObj.name || 'Background Music',
                content: resolvedMusicObj.content || 'Background Music',
                durationSec: resolvedMusicObj.durationSec,
                volume: resolvedMusicObj.volume ?? 0.3,
              },
            }
          : {}),
        sceneCount: compiledProject.scenes.length,
        totalDurationSec: compiledProject.totalDurationSec,
        telemetry: telemetrySnapshot,
      },
      { checkpointPatch: finalCheckpointPatch, bypassAbortGuard: true }
    );

    const completedJob = await updateCreationJobProgress(job.id, {
      status: 'completed',
      currentStepKey: steps[steps.length - 1]?.key || null,
      steps,
      progressPercent: 100,
      completedAt: ts,
      expectedWorkerId: WORKER_ID,
      resultSummary: {
        engine: 'creative_brain',
        pipelineMode: 'progressive_live',
        planId: completedPlan.planId,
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
        telemetry: telemetrySnapshot,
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
