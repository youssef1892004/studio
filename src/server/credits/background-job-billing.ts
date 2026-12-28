import crypto from 'node:crypto';
import {
  calculateOperationCredits,
  calculateVoiceGenerationCredits,
  normalizeTextForCreditCalculation,
} from './credits.pricing';
import {
  extendCreditReservationExpiry,
  getCreditReservationById,
  getUserWalletStatus,
  releaseCreditsStrict,
  reserveCredits,
  settleCreditsStrict,
} from './credits.service';
import type { CreditWalletStatus } from './credits.types';
import {
  claimCreationJobBillingFinalization,
  completeCreationJobBillingFinalization,
  failCrashAbandonedCreationJobs,
  getCreationJobById,
  listCreationJobsNeedingBillingReconciliation,
  runSql as runCreationJobSql,
  updateCreationJobBillingPayload,
  verifyStudioDirectorJobTypeMigrationReady,
} from '@/server/creation-chat/creation-jobs-db';
import type {
  CreationAIEngine,
  CreationProductionJobRecord,
  CreationProductionJobType,
} from '@/lib/types';
import { computeDirectorNarrationFingerprint } from '@/lib/director/scene-director-fingerprints';

export class InsufficientCreditsForJobError extends Error {
  public readonly code = 'CREDITS_LIMIT_REACHED';
  public readonly statusCode = 429;
  public readonly requiredCredits: number;
  public readonly walletStatus: CreditWalletStatus;

  constructor(message: string, requiredCredits: number, walletStatus: CreditWalletStatus) {
    super(message);
    this.name = 'InsufficientCreditsForJobError';
    this.requiredCredits = requiredCredits;
    this.walletStatus = walletStatus;
  }
}

export class BillingServiceUnavailableError extends Error {
  public readonly code: string;
  public readonly statusCode = 503;
  public readonly retryable = true;

  constructor(message: string, code = 'BILLING_SERVICE_UNAVAILABLE') {
    super(message);
    this.name = 'BillingServiceUnavailableError';
    this.code = code;
  }
}

export interface JobBillingAttemptHistoryEntry {
  attemptNumber: number;
  reservationId: string;
  reservedCredits: number;
  settledCredits: number;
  unusedReleasedCredits: number;
  finalStatus: 'settled' | 'released';
  reason: string;
  finalizedAt: string;
}

export interface JobCreditCalculationBreakdown {
  operation: CreationProductionJobType | 'ai_director';
  baseOperationCredits: number;
  estimatedVoiceoverCredits: number;
  estimatedVoiceoverChars: number;
  sceneCount: number;
  totalRequiredCredits: number;
}

export interface VerifiedJobUsageSummary {
  aiOperationIncurredCredits: number;
  freshVoiceoverIncurredCredits: number;
  freshVoiceoverChars: number;
  freshGeneratedImagesCount: number;
  visionCallsCount: number;
  deepseekCallsCount: number;
  planCacheHit: boolean;
  uncappedVerifiedCredits: number;
  totalVerifiedCredits: number;
  nextBilledCheckpointPatch: Record<string, any>;
}

export interface JobBillingRecord {
  version: '1.0';
  operation: CreationProductionJobType;
  reservationId: string;
  reservedCredits: number;
  billingStatus: 'reserved' | 'finalizing' | 'settled' | 'released';
  attemptNumber: number;
  reservedAt: string;
  finalizingBy?: string;
  finalizingAt?: string;
  finalizingUntil?: string;
  settledCredits?: number | null;
  unusedReleasedCredits?: number | null;
  settledAt?: string | null;
  releaseReason?: string | null;
  breakdown: JobCreditCalculationBreakdown;
  verifiedUsage?: Omit<VerifiedJobUsageSummary, 'nextBilledCheckpointPatch'>;
  history: JobBillingAttemptHistoryEntry[];
}

export function extractJobBillingRecord(
  job: Pick<CreationProductionJobRecord, 'inputPayload'> | null | undefined
): JobBillingRecord | null {
  const raw = job?.inputPayload?.billing;
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.reservationId !== 'string' || !raw.reservationId.trim()) return null;
  return raw as JobBillingRecord;
}

/**
 * Calculates required credit reservation for Creation Chat jobs strictly using
 * existing `credits.pricing.ts` rules (`calculateOperationCredits` + `calculateVoiceGenerationCredits`).
 */
export function calculateCreationJobRequiredCredits(params: {
  jobType: CreationProductionJobType;
  engine?: CreationAIEngine;
  pipelineMode?: 'standard' | 'progressive_live';
  plan?: any;
  classicPlan?: any;
  briefInput?: { durationSec?: number; language?: string; brief?: string } | null;
  directorPrompt?: string;
  directorVoiceId?: string;
  generateVoiceover?: boolean;
  repairSceneIds?: string[];
  resumeCheckpoint?: Record<string, any> | null;
}): JobCreditCalculationBreakdown {
  const { jobType, classicPlan, resumeCheckpoint } = params;
  const plan = params.plan || resumeCheckpoint?.completedPlan || null;
  const isProgressiveLive = params.pipelineMode === 'progressive_live';
  const engine: CreationAIEngine =
    params.engine === 'classic_director' ? 'classic_director' : 'creative_brain';
  const generateVoiceover = params.generateVoiceover !== false;

  if (jobType === 'studio_director_generation') {
    if (resumeCheckpoint?.completedDirectorBundle?.plan) {
      return {
        operation: 'ai_director',
        baseOperationCredits: 0,
        estimatedVoiceoverCredits: 0,
        estimatedVoiceoverChars: 0,
        sceneCount: Array.isArray(resumeCheckpoint.completedDirectorBundle.plan.scenes)
          ? resumeCheckpoint.completedDirectorBundle.plan.scenes.length
          : 0,
        totalRequiredCredits: 1,
      };
    }

    const alreadyBilledBaseOp = Boolean(resumeCheckpoint?.billedStudioDirectorBaseOp);
    const baseOperationCredits = alreadyBilledBaseOp ? 0 : calculateOperationCredits('ai_director');
    const dirCp = resumeCheckpoint?.directorCheckpoint;

    if (dirCp?.llmPlanCompleted && Array.isArray(dirCp.rawPlanSnapshot?.scenes)) {
      const rawScenes: any[] = dirCp.rawPlanSnapshot.scenes;
      const cpScenes = dirCp.scenes || {};
      const billedVoScenes = new Set<string>(
        Array.isArray(resumeCheckpoint?.billedVoiceoverSceneIds)
          ? resumeCheckpoint.billedVoiceoverSceneIds
          : []
      );
      let estimatedVoiceoverCredits = 0;
      let estimatedVoiceoverChars = 0;

      if (generateVoiceover) {
        for (let i = 0; i < rawScenes.length; i++) {
          const sc = rawScenes[i];
          const sid = String(sc?.sceneId || `scene_${i + 1}`);
          const text = String(sc?.scriptSegment || '').trim();
          if (!text) continue;

          const cpScene = cpScenes[sid];
          if (cpScene?.tts?.status === 'completed' && cpScene.tts.verifiedInS3 !== false) {
            const currentFp = computeDirectorNarrationFingerprint({
              text,
              voiceId: cpScene.tts.voiceId || params.directorVoiceId || sc?.voiceId,
            });
            if (!cpScene.tts.narrationFingerprint || cpScene.tts.narrationFingerprint === currentFp) {
              continue;
            }
          } else if (billedVoScenes.has(sid) && cpScene?.tts?.status === 'completed') {
            continue;
          }

          const norm = normalizeTextForCreditCalculation(text);
          if (norm) {
            estimatedVoiceoverChars += norm.length;
            estimatedVoiceoverCredits += calculateVoiceGenerationCredits(norm);
          }
        }
      }

      return {
        operation: 'ai_director',
        baseOperationCredits,
        estimatedVoiceoverCredits,
        estimatedVoiceoverChars,
        sceneCount: rawScenes.length,
        totalRequiredCredits: Math.max(1, baseOperationCredits + estimatedVoiceoverCredits),
      };
    }

    const normPrompt = normalizeTextForCreditCalculation(params.directorPrompt || '');
    const estimatedVoiceoverCredits =
      generateVoiceover && normPrompt ? calculateVoiceGenerationCredits(normPrompt) : 0;

    return {
      operation: 'ai_director',
      baseOperationCredits,
      estimatedVoiceoverCredits,
      estimatedVoiceoverChars: generateVoiceover ? normPrompt.length : 0,
      sceneCount: 0,
      totalRequiredCredits: Math.max(1, baseOperationCredits + estimatedVoiceoverCredits),
    };
  }

  if (jobType === 'creative_analysis') {
    const alreadyHasPlanInCheckpoint = Boolean(
      (engine === 'creative_brain' && resumeCheckpoint?.completedPlan) ||
        (engine === 'classic_director' && resumeCheckpoint?.completedClassicPlan)
    );
    const baseOp = alreadyHasPlanInCheckpoint ? 0 : calculateOperationCredits('creative_analysis');
    return {
      operation: 'creative_analysis',
      baseOperationCredits: baseOp,
      estimatedVoiceoverCredits: 0,
      estimatedVoiceoverChars: 0,
      sceneCount: 0,
      totalRequiredCredits: Math.max(1, baseOp),
    };
  }

  // video_production
  const completedInCheckpoint = Boolean(
    (engine === 'creative_brain' &&
      resumeCheckpoint?.completedProduction?.compiledProject?.qualityGate?.readyForDelivery === true) ||
      (engine === 'classic_director' && resumeCheckpoint?.completedClassicProduction)
  );
  if (completedInCheckpoint) {
    return {
      operation: 'video_production',
      baseOperationCredits: 0,
      estimatedVoiceoverCredits: 0,
      estimatedVoiceoverChars: 0,
      sceneCount: 0,
      totalRequiredCredits: 1,
    };
  }

  const retryScope = resumeCheckpoint?.retryScope as
    | {
        scope?: 'scene' | 'asset' | 'full';
        type?: 'retry_scene' | 'retry_asset';
        sceneId?: string;
        requirementId?: string;
      }
    | undefined;
  const scopedRepairIds =
    Array.isArray(params.repairSceneIds) && params.repairSceneIds.length > 0
      ? params.repairSceneIds
      : retryScope?.sceneId && retryScope?.scope !== 'full'
        ? [retryScope.sceneId]
        : [];
  const repairSet = scopedRepairIds.length > 0 ? new Set(scopedRepairIds) : null;

  const alreadyBilledAnalysis = Boolean(
    resumeCheckpoint?.progressiveAnalysisBilled ||
      resumeCheckpoint?.completedPlan ||
      Number(resumeCheckpoint?.billedDeepseekCalls ?? 0) > 0
  );
  const analysisOperationCredits =
    engine === 'creative_brain' && isProgressiveLive && !plan && !alreadyBilledAnalysis
      ? calculateOperationCredits('creative_analysis')
      : 0;
  const retryTargetsNonVoAsset =
    (retryScope?.scope === 'asset' || retryScope?.type === 'retry_asset') &&
    Boolean(retryScope.requirementId) &&
    retryScope.requirementId !== 'voiceover' &&
    retryScope.requirementId !== `voiceover_${retryScope.sceneId || ''}`;
  const baseOperationCredits =
    analysisOperationCredits + calculateOperationCredits('video_production');

  const alreadyResolvedVos = new Set<string>([
    ...Object.keys(resumeCheckpoint?.assetResolutionCheckpoint?.resolvedVoiceovers || {}),
    ...Object.keys(resumeCheckpoint?.assetState?.resolvedVoiceovers || {}),
    ...(Array.isArray(resumeCheckpoint?.billedVoiceoverSceneIds)
      ? resumeCheckpoint.billedVoiceoverSceneIds
      : []),
  ]);

  let estimatedVoiceoverCredits = 0;
  let estimatedVoiceoverChars = 0;
  let sceneCount = 0;

  if (engine === 'classic_director') {
    const scenes = Array.isArray(classicPlan?.scenes) ? classicPlan.scenes : [];
    const cpScenes = resumeCheckpoint?.classicDirectorCheckpoint?.scenes || {};
    sceneCount = scenes.length;
    if (generateVoiceover) {
      for (let i = 0; i < scenes.length; i++) {
        const sc = scenes[i];
        const sid = String(sc?.sceneId || sc?.id || `classic_scene_${i}`);
        if (repairSet && !repairSet.has(sid)) continue;
        const text = String(sc?.scriptSegment || sc?.audioIntent?.narration?.text || '').trim();
        const cpScene = cpScenes[sid];
        if (cpScene?.tts?.status === 'completed' && cpScene.tts.verifiedInS3 !== false) {
          const currentFp = computeDirectorNarrationFingerprint({
            text,
            voiceId: cpScene.tts.voiceId || sc?.audioIntent?.narration?.voiceId,
          });
          if (cpScene.tts.narrationFingerprint === currentFp) {
            continue;
          }
        } else if (alreadyResolvedVos.has(sid) && !cpScene) {
          continue;
        }
        const norm = normalizeTextForCreditCalculation(text);
        if (norm) {
          estimatedVoiceoverChars += norm.length;
          estimatedVoiceoverCredits += calculateVoiceGenerationCredits(norm);
        }
      }
    }
  } else {
    const scenes = Array.isArray(plan?.scenes) ? plan.scenes : [];
    sceneCount = scenes.length;
    if (generateVoiceover && !retryTargetsNonVoAsset) {
      if (scenes.length > 0) {
        for (const sc of scenes) {
          const sid = String(sc?.sceneId || '');
          if (repairSet && !repairSet.has(sid)) continue;
          if (sid && alreadyResolvedVos.has(sid)) continue;
          const narration = sc?.audioInstructions?.narration || sc?.narration;
          if (narration?.hasVoiceover && narration?.spokenScript) {
            const norm = normalizeTextForCreditCalculation(String(narration.spokenScript));
            if (norm) {
              estimatedVoiceoverChars += norm.length;
              estimatedVoiceoverCredits += calculateVoiceGenerationCredits(norm);
            }
          }
        }
      } else if (isProgressiveLive && params.briefInput?.language) {
        const estDurationSec = Math.max(5, Number(params.briefInput.durationSec) || 30);
        const estVoChars = Math.max(60, Math.round(estDurationSec * 14));
        estimatedVoiceoverChars = estVoChars;
        estimatedVoiceoverCredits = calculateVoiceGenerationCredits('a'.repeat(estVoChars));
      }
    }
  }

  return {
    operation: 'video_production',
    baseOperationCredits,
    estimatedVoiceoverCredits,
    estimatedVoiceoverChars,
    sceneCount,
    totalRequiredCredits: Math.max(1, baseOperationCredits + estimatedVoiceoverCredits),
  };
}

/**
 * Calculates required credit reservation for AI Video Director background jobs
 * strictly using existing `credits.pricing.ts` rules.
 */
export function calculateDirectorJobRequiredCredits(params: {
  prompt: string;
  generateNarrationAudio?: boolean;
}): JobCreditCalculationBreakdown {
  const baseOperationCredits = calculateOperationCredits('ai_director');
  const generateNarration = params.generateNarrationAudio !== false;
  const normPrompt = normalizeTextForCreditCalculation(params.prompt || '');
  const estimatedVoiceoverCredits =
    generateNarration && normPrompt ? calculateVoiceGenerationCredits(normPrompt) : 0;

  return {
    operation: 'ai_director',
    baseOperationCredits,
    estimatedVoiceoverCredits,
    estimatedVoiceoverChars: generateNarration ? normPrompt.length : 0,
    sceneCount: 0,
    totalRequiredCredits: Math.max(1, baseOperationCredits + estimatedVoiceoverCredits),
  };
}

/**
 * Reserves credits for a brand-new Creation Chat job before database insertion or dispatch.
 */
export async function reserveCreditsForNewCreationJob(params: {
  userId: string;
  candidateJobId: string;
  jobType: CreationProductionJobType;
  breakdown: JobCreditCalculationBreakdown;
}): Promise<JobBillingRecord> {
  const { userId, candidateJobId, jobType, breakdown } = params;
  const reservation = await reserveCredits(
    userId,
    jobType,
    breakdown.totalRequiredCredits,
    candidateJobId
  );

  if (!reservation.allowed) {
    if (reservation.reason === 'CREDITS_LIMIT_REACHED' || reservation.reason === 'UNAUTHENTICATED') {
      throw new InsufficientCreditsForJobError(
        'You do not have enough credits to start this AI background job.',
        breakdown.totalRequiredCredits,
        reservation.status
      );
    }
    throw new BillingServiceUnavailableError(
      'Credit reservation service is temporarily unavailable. No job was started and no credits were charged.'
    );
  }

  if (!reservation.reservationId) {
    throw new BillingServiceUnavailableError(
      'Credit reservation could not be confirmed. Refusing to start unmetered background job.'
    );
  }

  await extendCreditReservationExpiry(reservation.reservationId, 15).catch(() => false);

  return {
    version: '1.0',
    operation: jobType,
    reservationId: reservation.reservationId,
    reservedCredits: reservation.requestedCredits,
    billingStatus: 'reserved',
    attemptNumber: 0,
    reservedAt: new Date().toISOString(),
    settledCredits: null,
    unusedReleasedCredits: null,
    settledAt: null,
    releaseReason: null,
    breakdown,
    history: [],
  };
}

/**
 * Computes confirmed provider usage incurred during the current job attempt,
 * preventing double-billing of cached S3/plan outputs or prior retry attempts.
 */
export function computeVerifiedCreationJobCredits(
  job: CreationProductionJobRecord
): VerifiedJobUsageSummary {
  const billing = extractJobBillingRecord(job);
  const reservedCredits = Math.max(0, Number(billing?.reservedCredits ?? 0));
  const checkpoint = job.checkpoint || {};
  const summary = job.resultSummary || {};
  const payload = job.inputPayload || {};
  const engine: CreationAIEngine =
    payload.engine === 'classic_director' || job.engine === 'classic_director'
      ? 'classic_director'
      : 'creative_brain';
  const attemptNumber = Number(billing?.attemptNumber ?? job.retryCount ?? 0);

  if (job.jobType === 'studio_director_generation') {
    const rawUsageEvents: Array<{
      operationId?: string;
      attemptNumber?: number;
      kind: 'elevenlabs_tts' | 'flux_image' | 'deepseek_llm';
      sceneId?: string;
      sceneIndex?: number;
      contentFingerprint?: string;
      text?: string;
      reused?: boolean;
    }> = [
      ...(Array.isArray(checkpoint.directorUsageEvents) ? checkpoint.directorUsageEvents : []),
      ...(Array.isArray(checkpoint.directorCheckpoint?.providerUsageRecords)
        ? checkpoint.directorCheckpoint.providerUsageRecords
        : []),
    ];

    const priorBilledOpIds = new Set<string>(
      Array.isArray(checkpoint.billedStudioDirectorOperationIds)
        ? checkpoint.billedStudioDirectorOperationIds
        : []
    );
    const priorBilledVoSceneIds = new Set<string>(
      Array.isArray(checkpoint.billedVoiceoverSceneIds)
        ? checkpoint.billedVoiceoverSceneIds
        : []
    );
    const alreadyBilledBaseOp = Boolean(checkpoint.billedStudioDirectorBaseOp);
    const settledAttempts = new Set<number>(
      (billing?.history || [])
        .filter((h) => h.finalStatus === 'settled')
        .map((h) => Number(h.attemptNumber))
    );

    const seenOpIds = new Set<string>(priorBilledOpIds);
    const nextBilledOpIds = new Set<string>(priorBilledOpIds);
    const nextBilledVoSceneIds = new Set<string>(priorBilledVoSceneIds);

    let freshVoCredits = 0;
    let freshVoChars = 0;
    let freshImages = 0;
    let freshDeepseekCalls = 0;
    let freshObservedEvents = 0;

    for (const ev of rawUsageEvents) {
      if (ev?.reused) continue;
      const evAttempt = Number(ev?.attemptNumber ?? attemptNumber);
      if (settledAttempts.has(evAttempt) && evAttempt !== attemptNumber) {
        continue;
      }
      const opKey =
        ev.operationId ||
        `director:${evAttempt}:${ev.sceneId || (ev.sceneIndex ?? -1)}:${ev.kind}:${ev.contentFingerprint || ev.text || ''}`;
      if (seenOpIds.has(opKey)) {
        continue;
      }
      seenOpIds.add(opKey);
      nextBilledOpIds.add(opKey);
      freshObservedEvents += 1;

      if (ev.kind === 'deepseek_llm') {
        freshDeepseekCalls += 1;
      } else if (ev.kind === 'elevenlabs_tts' && ev.text) {
        const norm = normalizeTextForCreditCalculation(ev.text);
        if (norm) {
          freshVoChars += norm.length;
          freshVoCredits += calculateVoiceGenerationCredits(norm);
        }
        if (ev.sceneId) {
          nextBilledVoSceneIds.add(ev.sceneId);
        }
      } else if (ev.kind === 'flux_image') {
        freshImages += 1;
      }
    }

    const completedPlan = checkpoint.completedDirectorBundle?.plan || summary?.plan || null;
    if (
      freshObservedEvents === 0 &&
      !checkpoint.directorCheckpoint &&
      rawUsageEvents.length === 0 &&
      completedPlan &&
      !alreadyBilledBaseOp
    ) {
      freshDeepseekCalls = 1;
      const completedScenes: any[] = Array.isArray(completedPlan.scenes) ? completedPlan.scenes : [];
      for (const sc of completedScenes) {
        const sid = String(sc?.sceneId || '');
        if (sid && nextBilledVoSceneIds.has(sid)) continue;
        if (sc?.audioIntent?.narration?.audioUrl && sc?.scriptSegment) {
          const norm = normalizeTextForCreditCalculation(String(sc.scriptSegment));
          if (norm) {
            freshVoChars += norm.length;
            freshVoCredits += calculateVoiceGenerationCredits(norm);
          }
          if (sid) nextBilledVoSceneIds.add(sid);
        }
      }
    }

    const aiOpCredits =
      !alreadyBilledBaseOp && (freshDeepseekCalls > 0 || freshImages > 0)
        ? calculateOperationCredits('ai_director')
        : 0;
    const uncapped = aiOpCredits + freshVoCredits;
    const totalVerifiedCredits = Math.min(reservedCredits, uncapped);

    return {
      aiOperationIncurredCredits: aiOpCredits,
      freshVoiceoverIncurredCredits: freshVoCredits,
      freshVoiceoverChars: freshVoChars,
      freshGeneratedImagesCount: freshImages,
      visionCallsCount: 0,
      deepseekCallsCount: freshDeepseekCalls,
      planCacheHit: false,
      uncappedVerifiedCredits: uncapped,
      totalVerifiedCredits,
      nextBilledCheckpointPatch: {
        billedStudioDirectorOperationIds: Array.from(nextBilledOpIds),
        billedVoiceoverSceneIds: Array.from(nextBilledVoSceneIds),
        ...(alreadyBilledBaseOp || aiOpCredits > 0 ? { billedStudioDirectorBaseOp: true } : {}),
      },
    };
  }

  if (job.jobType === 'creative_analysis') {
    if (engine === 'classic_director') {
      const completedPlanId =
        checkpoint.completedClassicPlan?.planId || summary.planId || null;
      const alreadyBilledPlanId = checkpoint.billedClassicAnalysisPlanId || null;
      const incurred =
        completedPlanId && completedPlanId !== alreadyBilledPlanId
          ? calculateOperationCredits('creative_analysis')
          : 0;
      const totalVerifiedCredits = Math.min(reservedCredits, incurred);
      return {
        aiOperationIncurredCredits: incurred,
        freshVoiceoverIncurredCredits: 0,
        freshVoiceoverChars: 0,
        freshGeneratedImagesCount: 0,
        visionCallsCount: 0,
        deepseekCallsCount: incurred > 0 ? 1 : 0,
        planCacheHit: false,
        uncappedVerifiedCredits: incurred,
        totalVerifiedCredits,
        nextBilledCheckpointPatch: completedPlanId
          ? { billedClassicAnalysisPlanId: completedPlanId }
          : {},
      };
    }

    // creative_brain analysis
    const planCacheHit = Boolean(
      summary.usedPlanCache ||
        summary.costAccounting?.deepseek?.planCacheHit ||
        checkpoint.completedAnalysisCostAccounting?.deepseek?.planCacheHit
    );
    const observedDeepseekCalls = Number(
      summary.costAccounting?.deepseek?.calls ??
        checkpoint.completedAnalysisCostAccounting?.deepseek?.calls ??
        checkpoint.creativeBrainCheckpoint?.acc?.providerCalls ??
        0
    );
    const priorBilledCalls = Number(checkpoint.billedDeepseekCalls ?? 0);
    const deltaCalls = Math.max(0, observedDeepseekCalls - priorBilledCalls);
    const incurred =
      !planCacheHit && deltaCalls > 0 ? calculateOperationCredits('creative_analysis') : 0;
    const totalVerifiedCredits = Math.min(reservedCredits, incurred);

    return {
      aiOperationIncurredCredits: incurred,
      freshVoiceoverIncurredCredits: 0,
      freshVoiceoverChars: 0,
      freshGeneratedImagesCount: 0,
      visionCallsCount: 0,
      deepseekCallsCount: deltaCalls,
      planCacheHit,
      uncappedVerifiedCredits: incurred,
      totalVerifiedCredits,
      nextBilledCheckpointPatch: {
        billedDeepseekCalls: Math.max(priorBilledCalls, observedDeepseekCalls),
      },
    };
  }

  // video_production
  if (engine === 'classic_director') {
    const rawUsageEvents: Array<{
      operationId?: string;
      attemptNumber?: number;
      kind: 'elevenlabs_tts' | 'flux_image' | 'deepseek_llm';
      sceneId?: string;
      sceneIndex?: number;
      contentFingerprint?: string;
      text?: string;
      reused?: boolean;
    }> = [
      ...(Array.isArray(checkpoint.classicUsageEvents) ? checkpoint.classicUsageEvents : []),
      ...(Array.isArray(checkpoint.classicDirectorCheckpoint?.providerUsageRecords)
        ? checkpoint.classicDirectorCheckpoint.providerUsageRecords
        : []),
    ];

    const priorBilledOpIds = new Set<string>(
      Array.isArray(checkpoint.billedClassicOperationIds)
        ? checkpoint.billedClassicOperationIds
        : []
    );
    const priorBilledVoSceneIds = new Set<string>(
      Array.isArray(checkpoint.billedVoiceoverSceneIds)
        ? checkpoint.billedVoiceoverSceneIds
        : []
    );
    const settledAttempts = new Set<number>(
      (billing?.history || [])
        .filter((h) => h.finalStatus === 'settled')
        .map((h) => Number(h.attemptNumber))
    );

    const seenOpIds = new Set<string>(priorBilledOpIds);
    const nextBilledOpIds = new Set<string>(priorBilledOpIds);
    const nextBilledVoSceneIds = new Set<string>(priorBilledVoSceneIds);

    let freshVoCredits = 0;
    let freshVoChars = 0;
    let freshImages = 0;
    let freshObservedEvents = 0;

    for (const ev of rawUsageEvents) {
      if (ev?.reused) continue;
      const evAttempt = Number(ev?.attemptNumber ?? attemptNumber);
      if (settledAttempts.has(evAttempt) && evAttempt !== attemptNumber) {
        continue;
      }
      const opKey =
        ev.operationId ||
        `legacy:${evAttempt}:${ev.sceneId || (ev.sceneIndex ?? -1)}:${ev.kind}:${ev.contentFingerprint || ev.text || ''}`;
      if (seenOpIds.has(opKey)) {
        continue;
      }
      seenOpIds.add(opKey);
      nextBilledOpIds.add(opKey);
      freshObservedEvents += 1;

      if (ev.kind === 'elevenlabs_tts' && ev.text) {
        const norm = normalizeTextForCreditCalculation(ev.text);
        if (norm) {
          freshVoChars += norm.length;
          freshVoCredits += calculateVoiceGenerationCredits(norm);
        }
        if (ev.sceneId) {
          nextBilledVoSceneIds.add(ev.sceneId);
        }
      } else if (ev.kind === 'flux_image') {
        freshImages += 1;
      }
    }

    // Fallback ONLY if completedClassicProduction succeeded without any checkpointed scene/event telemetry
    const hasSceneTelemetry = Boolean(checkpoint.classicDirectorCheckpoint);
    if (
      freshObservedEvents === 0 &&
      !hasSceneTelemetry &&
      rawUsageEvents.length === 0 &&
      checkpoint.completedClassicProduction &&
      !checkpoint.billedClassicProductionPlanId
    ) {
      const builtItems: any[] = checkpoint.completedClassicBuilt?.timelineItems || [];
      const hasGeneratedImg = (checkpoint.completedClassicProduction?.scenes || []).some(
        (s: any) => s?.assetSlot?.sourceType === 'generated' && s?.assetSlot?.mediaType === 'image'
      );
      if (hasGeneratedImg) freshImages = 1;
      const voScenes = (payload.classicPlan?.scenes || []).filter(
        (s: any) => s?.scriptSegment && builtItems.some((i: any) => i.type === 'voice')
      );
      for (const s of voScenes) {
        const norm = normalizeTextForCreditCalculation(String(s.scriptSegment || ''));
        if (norm) {
          freshVoChars += norm.length;
          freshVoCredits += calculateVoiceGenerationCredits(norm);
        }
      }
    }

    const aiOpCredits = freshImages > 0 ? calculateOperationCredits('video_production') : 0;
    const uncapped = aiOpCredits + freshVoCredits;
    const totalVerifiedCredits = Math.min(reservedCredits, uncapped);

    return {
      aiOperationIncurredCredits: aiOpCredits,
      freshVoiceoverIncurredCredits: freshVoCredits,
      freshVoiceoverChars: freshVoChars,
      freshGeneratedImagesCount: freshImages,
      visionCallsCount: 0,
      deepseekCallsCount: 0,
      planCacheHit: false,
      uncappedVerifiedCredits: uncapped,
      totalVerifiedCredits,
      nextBilledCheckpointPatch: {
        billedClassicOperationIds: Array.from(nextBilledOpIds),
        billedVoiceoverSceneIds: Array.from(nextBilledVoSceneIds),
        ...(checkpoint.completedClassicProduction?.planId
          ? { billedClassicProductionPlanId: checkpoint.completedClassicProduction.planId }
          : {}),
      },
    };
  }

  // creative_brain video_production
  const report =
    checkpoint.completedProduction?.resolutionReport || summary || null;
  const partialCheckpoint = checkpoint.assetResolutionCheckpoint || null;

  const voiceoverResolutions: any[] =
    report?.voiceoverResolutions || partialCheckpoint?.voiceoverResolutions || [];
  const visualDecisions: any[] =
    report?.visualDecisions || partialCheckpoint?.visualDecisions || [];
  const costAcc = report?.costAccounting || summary?.costAccounting || null;

  const priorBilledVoIds = new Set<string>(
    Array.isArray(checkpoint.billedVoiceoverSceneIds) ? checkpoint.billedVoiceoverSceneIds : []
  );
  const priorBilledVisualKeys = new Set<string>(
    Array.isArray(checkpoint.billedVisualKeys) ? checkpoint.billedVisualKeys : []
  );
  const priorBilledVisionCalls = Number(checkpoint.billedVisionCalls ?? 0);
  const priorBilledRegenImages = Number(checkpoint.billedRegeneratedImages ?? 0);

  let freshVoCredits = 0;
  let freshVoChars = 0;
  const nextBilledVoIds = new Set<string>(priorBilledVoIds);

  for (const vo of voiceoverResolutions) {
    if (vo?.status === 'resolved' && !vo?.reusedFromS3) {
      const sid = String(vo.sceneId || `scene_${vo.sceneNumber}`);
      if (!priorBilledVoIds.has(sid)) {
        const norm = normalizeTextForCreditCalculation(String(vo.spokenScript || ''));
        if (norm) {
          freshVoChars += norm.length;
          freshVoCredits += calculateVoiceGenerationCredits(norm);
        }
        nextBilledVoIds.add(sid);
      }
    }
  }

  let freshGeneratedImagesCount = 0;
  const nextBilledVisualKeys = new Set<string>(priorBilledVisualKeys);
  for (const vd of visualDecisions) {
    if (vd?.decision === 'generated_image_to_s3' && !vd?.reusedFromS3) {
      const vKey = `${vd.sceneId || vd.sceneNumber}::${vd.requirementId || 'hero'}`;
      if (!priorBilledVisualKeys.has(vKey)) {
        freshGeneratedImagesCount += 1;
        nextBilledVisualKeys.add(vKey);
      }
    }
  }

  const observedVisionCalls = Number(costAcc?.vision?.calls ?? 0);
  const observedRegenImages = Number(costAcc?.imageGeneration?.regeneratedCount ?? 0);
  const deltaVisionCalls = Math.max(0, observedVisionCalls - priorBilledVisionCalls);
  const deltaRegenImages = Math.max(0, observedRegenImages - priorBilledRegenImages);

  const isProgressiveLive = payload.pipelineMode === 'progressive_live';
  const planCacheHit = Boolean(
    summary.usedPlanCache ||
      summary.costAccounting?.deepseek?.planCacheHit ||
      checkpoint.completedAnalysisCostAccounting?.deepseek?.planCacheHit
  );
  const observedDeepseekCalls = Number(
    summary.costAccounting?.deepseek?.calls ??
      costAcc?.deepseek?.calls ??
      checkpoint.completedAnalysisCostAccounting?.deepseek?.calls ??
      checkpoint.creativeBrainCheckpoint?.acc?.providerCalls ??
      0
  );
  const priorBilledDeepseekCalls = Number(checkpoint.billedDeepseekCalls ?? 0);
  const deltaDeepseekCalls = Math.max(0, observedDeepseekCalls - priorBilledDeepseekCalls);
  const alreadyBilledAnalysis = Boolean(checkpoint.progressiveAnalysisBilled);
  const analysisIncurredCredits =
    isProgressiveLive && !alreadyBilledAnalysis && !planCacheHit && deltaDeepseekCalls > 0
      ? calculateOperationCredits('creative_analysis')
      : 0;

  const hasFreshNonVoicePaidWork =
    freshGeneratedImagesCount > 0 || deltaVisionCalls > 0 || deltaRegenImages > 0;
  const videoProdCredits = hasFreshNonVoicePaidWork
    ? calculateOperationCredits('video_production')
    : 0;
  const aiOperationIncurredCredits = analysisIncurredCredits + videoProdCredits;

  const uncapped = aiOperationIncurredCredits + freshVoCredits;
  const totalVerifiedCredits = Math.min(reservedCredits, uncapped);

  return {
    aiOperationIncurredCredits,
    freshVoiceoverIncurredCredits: freshVoCredits,
    freshVoiceoverChars: freshVoChars,
    freshGeneratedImagesCount: freshGeneratedImagesCount + deltaRegenImages,
    visionCallsCount: deltaVisionCalls,
    deepseekCallsCount: isProgressiveLive ? deltaDeepseekCalls : 0,
    planCacheHit: isProgressiveLive ? planCacheHit : false,
    uncappedVerifiedCredits: uncapped,
    totalVerifiedCredits,
    nextBilledCheckpointPatch: {
      billedVoiceoverSceneIds: Array.from(nextBilledVoIds),
      billedVisualKeys: Array.from(nextBilledVisualKeys),
      billedVisionCalls: Math.max(priorBilledVisionCalls, observedVisionCalls),
      billedRegeneratedImages: Math.max(priorBilledRegenImages, observedRegenImages),
      ...(isProgressiveLive || deltaDeepseekCalls > 0
        ? {
            billedDeepseekCalls: Math.max(priorBilledDeepseekCalls, observedDeepseekCalls),
            ...(alreadyBilledAnalysis || analysisIncurredCredits > 0
              ? { progressiveAnalysisBilled: true }
              : {}),
          }
        : {}),
    },
  };
}

/**
 * Pre-execution worker gate: guarantees no job ever begins paid AI provider execution
 * without an active, confirmed `'reserved'` row in `Voice_Studio.credit_reservations`.
 * On crash recovery (`retryCount > 0`), if the old reservation expired while all servers
 * were offline, attempts to acquire a fresh reservation for remaining uncompleted work.
 */
export async function verifyOrRecoverJobReservationBeforeExecution(
  job: CreationProductionJobRecord
): Promise<{ ok: true; reservationId: string; billing: JobBillingRecord } | { ok: false; errorCode: string; errorMessage: string }> {
  const billing = extractJobBillingRecord(job);
  if (!billing || !billing.reservationId || billing.reservedCredits <= 0) {
    return {
      ok: false,
      errorCode: 'BILLING_RESERVATION_MISSING',
      errorMessage: 'Refusing to execute background AI job without a persisted credit reservation.',
    };
  }

  const persistedRes = await getCreditReservationById(billing.reservationId).catch(() => null);
  if (!persistedRes) {
    return {
      ok: false,
      errorCode: 'BILLING_RESERVATION_NOT_FOUND',
      errorMessage: 'Credit reservation record was not found in database; provider execution blocked.',
    };
  }

  if (persistedRes.userId !== job.userId) {
    return {
      ok: false,
      errorCode: 'BILLING_RESERVATION_OWNERSHIP_MISMATCH',
      errorMessage: 'Credit reservation ownership mismatch; provider execution blocked.',
    };
  }

  if (persistedRes.status === 'reserved') {
    await extendCreditReservationExpiry(billing.reservationId, 15).catch(() => false);
    if (billing.billingStatus !== 'reserved') {
      const normalized: JobBillingRecord = {
        ...billing,
        billingStatus: 'reserved',
      };
      await updateCreationJobBillingPayload(job.id, normalized);
      return { ok: true, reservationId: normalized.reservationId, billing: normalized };
    }
    return { ok: true, reservationId: billing.reservationId, billing };
  }

  // If this is a crash-recovered execution (`job.retryCount > 0`) and the prior reservation
  // was auto-released by stale timeout while containers were offline, re-reserve remaining work.
  if (job.retryCount > 0 && persistedRes.status === 'released') {
    const payload = job.inputPayload || {};
    const engine: CreationAIEngine =
      payload.engine === 'classic_director' ? 'classic_director' : 'creative_brain';
    const remainingBreakdown = calculateCreationJobRequiredCredits({
      jobType: job.jobType,
      engine,
      pipelineMode: payload.pipelineMode,
      plan: payload.plan || job.checkpoint?.completedPlan,
      classicPlan: payload.classicPlan,
      briefInput: payload.briefInput,
      directorPrompt: typeof payload.prompt === 'string' ? payload.prompt : undefined,
      directorVoiceId: payload.configuration?.voiceId,
      generateVoiceover:
        job.jobType === 'studio_director_generation'
          ? payload.configuration?.generateNarrationAudio !== false
          : payload.generateVoiceover !== false,
      repairSceneIds: payload.repairSceneIds,
      resumeCheckpoint: job.checkpoint,
    });

    const freshRes = await reserveCredits(
      job.userId,
      job.jobType,
      remainingBreakdown.totalRequiredCredits,
      job.id
    );
    if (!freshRes.allowed || !freshRes.reservationId) {
      return {
        ok: false,
        errorCode: freshRes.reason === 'CREDITS_LIMIT_REACHED' ? 'CREDITS_LIMIT_REACHED' : 'BILLING_RESERVATION_EXPIRED',
        errorMessage:
          freshRes.reason === 'CREDITS_LIMIT_REACHED'
            ? 'Insufficient credits to resume crash-recovered background job.'
            : 'Previous credit reservation expired and could not be re-established.',
      };
    }

    await extendCreditReservationExpiry(freshRes.reservationId, 15).catch(() => false);
    const updatedBilling: JobBillingRecord = {
      ...billing,
      reservationId: freshRes.reservationId,
      reservedCredits: freshRes.requestedCredits,
      billingStatus: 'reserved',
      attemptNumber: job.retryCount,
      reservedAt: new Date().toISOString(),
      settledCredits: null,
      unusedReleasedCredits: null,
      settledAt: null,
      releaseReason: null,
      breakdown: remainingBreakdown,
      history: [
        ...(billing.history || []),
        {
          attemptNumber: billing.attemptNumber,
          reservationId: billing.reservationId,
          reservedCredits: billing.reservedCredits,
          settledCredits: 0,
          unusedReleasedCredits: billing.reservedCredits,
          finalStatus: 'released',
          reason: 'stale_timeout_before_crash_resume',
          finalizedAt: persistedRes.settledAt || new Date().toISOString(),
        },
      ],
    };
    await updateCreationJobBillingPayload(job.id, updatedBilling);
    return { ok: true, reservationId: updatedBilling.reservationId, billing: updatedBilling };
  }

  return {
    ok: false,
    errorCode: 'BILLING_RESERVATION_NOT_ACTIVE',
    errorMessage: `Credit reservation is in terminal state "${persistedRes.status}"; refusing paid execution.`,
  };
}

/**
 * Atomically settles or releases a terminal Creation Chat job's credit reservation
 * **exactly once**, only AFTER terminal state and outputs are already persisted.
 */
export async function reconcileCreationJobBillingOnce(
  jobId: string,
  claimantId = `reconciler_${process.pid}_${crypto.randomBytes(2).toString('hex')}`
): Promise<CreationProductionJobRecord | null> {
  const claimedJob = await claimCreationJobBillingFinalization(jobId, claimantId);
  if (!claimedJob) {
    return getCreationJobById(jobId);
  }

  const billing = extractJobBillingRecord(claimedJob);
  if (!billing) {
    return claimedJob;
  }

  const usage = computeVerifiedCreationJobCredits(claimedJob);
  const actualCredits = usage.totalVerifiedCredits;
  const unusedReleased = Math.max(0, billing.reservedCredits - actualCredits);
  const finalizedAt = new Date().toISOString();

  // Check authoritative reservation status in PostgreSQL first (handles crash after DB settle/release)
  const dbRes = await getCreditReservationById(billing.reservationId).catch(() => null);

  let finalStatus: 'settled' | 'released';
  let finalReason: string;

  if (actualCredits > 0) {
    if (dbRes?.status === 'released') {
      // Reservation was already released externally (e.g. stale sweep); record accurately without double-mutating
      finalStatus = 'released';
      finalReason = 'already_released_in_db';
    } else {
      const settleRes = await settleCreditsStrict(billing.reservationId, actualCredits, {
        jobId: claimedJob.id,
        projectId: claimedJob.projectId,
        jobType: claimedJob.jobType,
        terminalJobStatus: claimedJob.status,
        attemptNumber: billing.attemptNumber,
        reservedCredits: billing.reservedCredits,
        settledCredits: actualCredits,
        unusedReleasedCredits: unusedReleased,
        verifiedUsage: {
          aiOperationIncurredCredits: usage.aiOperationIncurredCredits,
          freshVoiceoverIncurredCredits: usage.freshVoiceoverIncurredCredits,
          freshVoiceoverChars: usage.freshVoiceoverChars,
          freshGeneratedImagesCount: usage.freshGeneratedImagesCount,
          visionCallsCount: usage.visionCallsCount,
          deepseekCallsCount: usage.deepseekCallsCount,
          planCacheHit: usage.planCacheHit,
        },
      });
      if (!settleRes.success && settleRes.reason !== 'RESERVATION_RELEASED') {
        // Leave `finalizingUntil` to expire so periodic reconciler safely retries transient DB blips
        return claimedJob;
      }
      finalStatus = settleRes.reason === 'RESERVATION_RELEASED' ? 'released' : 'settled';
      finalReason =
        claimedJob.status === 'completed'
          ? 'completed_verified_usage'
          : `${claimedJob.status}_partial_verified_usage`;
    }
  } else {
    const releaseReason =
      claimedJob.status === 'completed'
        ? 'completed_cache_reuse_zero_provider_cost'
        : claimedJob.status === 'cancelled'
          ? 'job_cancelled_unused'
          : claimedJob.errorCode?.toLowerCase() || 'job_failed_unused';

    if (dbRes?.status === 'settled') {
      finalStatus = 'settled';
      finalReason = 'already_settled_in_db';
    } else {
      const relRes = await releaseCreditsStrict(billing.reservationId, releaseReason);
      if (!relRes.success && relRes.reason !== 'RESERVATION_SETTLED') {
        return claimedJob;
      }
      finalStatus = relRes.reason === 'RESERVATION_SETTLED' ? 'settled' : 'released';
      finalReason = releaseReason;
    }
  }

  const effectiveSettled = finalStatus === 'settled' ? actualCredits : 0;
  const effectiveReleased =
    finalStatus === 'settled' ? unusedReleased : billing.reservedCredits;

  const { nextBilledCheckpointPatch, ...verifiedUsageWithoutPatch } = usage;
  const nextCheckpoint =
    Object.keys(nextBilledCheckpointPatch).length > 0 || claimedJob.checkpoint
      ? {
          ...(claimedJob.checkpoint || {}),
          ...nextBilledCheckpointPatch,
        }
      : null;

  const finalBilling: JobBillingRecord = {
    ...billing,
    billingStatus: finalStatus,
    finalizingBy: undefined,
    finalizingAt: undefined,
    finalizingUntil: undefined,
    settledCredits: effectiveSettled,
    unusedReleasedCredits: effectiveReleased,
    settledAt: finalizedAt,
    releaseReason: finalStatus === 'released' ? finalReason : null,
    verifiedUsage: verifiedUsageWithoutPatch,
    history: [
      ...(billing.history || []),
      {
        attemptNumber: billing.attemptNumber,
        reservationId: billing.reservationId,
        reservedCredits: billing.reservedCredits,
        settledCredits: effectiveSettled,
        unusedReleasedCredits: effectiveReleased,
        finalStatus,
        reason: finalReason,
        finalizedAt,
      },
    ],
  };

  return completeCreationJobBillingFinalization({
    jobId: claimedJob.id,
    finalBilling,
    updatedCheckpoint: nextCheckpoint,
  });
}

/**
 * Prepares a valid reservation for `POST /api/creation-chat/jobs/[jobId]/retry`:
 * 1. Reconciles any unfinalized prior reservation first if needed.
 * 2. Preserves an active unexpired reservation ONLY if `status === 'reserved'`, zero usage was incurred,
 *    and its reserved amount covers remaining work; otherwise never reuses a released/settled reservation
 *    and creates a fresh reservation sized strictly to remaining uncompleted work.
 */
export async function prepareReservationForCreationJobRetry(
  existingJob: CreationProductionJobRecord
): Promise<{
  nextBilling: JobBillingRecord;
  createdNewReservation: boolean;
}> {
  let latestJob = existingJob;
  let prevBilling = extractJobBillingRecord(latestJob);

  // If prior terminal attempt was interrupted before billing finalization, reconcile it first
  if (
    prevBilling &&
    (prevBilling.billingStatus === 'reserved' || prevBilling.billingStatus === 'finalizing')
  ) {
    const dbRes = await getCreditReservationById(prevBilling.reservationId).catch(() => null);
    const pendingUsage = computeVerifiedCreationJobCredits(latestJob);
    const payload = latestJob.inputPayload || {};
    const engine: CreationAIEngine =
      payload.engine === 'classic_director' ? 'classic_director' : 'creative_brain';
    const remainingBreakdown = calculateCreationJobRequiredCredits({
      jobType: latestJob.jobType,
      engine,
      pipelineMode: payload.pipelineMode,
      plan: payload.plan || latestJob.checkpoint?.completedPlan,
      classicPlan: payload.classicPlan,
      briefInput: payload.briefInput,
      directorPrompt: typeof payload.prompt === 'string' ? payload.prompt : undefined,
      directorVoiceId: payload.configuration?.voiceId,
      generateVoiceover:
        latestJob.jobType === 'studio_director_generation'
          ? payload.configuration?.generateNarrationAudio !== false
          : payload.generateVoiceover !== false,
      repairSceneIds: payload.repairSceneIds,
      resumeCheckpoint: latestJob.checkpoint,
    });

    // Preserve active unexpired reservation ONLY when 0 usage occurred and amount covers retry
    if (
      dbRes &&
      dbRes.status === 'reserved' &&
      new Date(dbRes.expiresAt).getTime() > Date.now() &&
      pendingUsage.totalVerifiedCredits === 0 &&
      dbRes.reservedCredits >= remainingBreakdown.totalRequiredCredits
    ) {
      await extendCreditReservationExpiry(dbRes.id, 15).catch(() => false);
      return {
        createdNewReservation: false,
        nextBilling: {
          ...prevBilling,
          billingStatus: 'reserved',
          attemptNumber: latestJob.retryCount + 1,
          finalizingBy: undefined,
          finalizingAt: undefined,
          finalizingUntil: undefined,
          breakdown: remainingBreakdown,
        },
      };
    }

    const reconciled = await reconcileCreationJobBillingOnce(latestJob.id);
    if (reconciled) {
      latestJob = reconciled;
      prevBilling = extractJobBillingRecord(latestJob);
    }
  }

  const payload = latestJob.inputPayload || {};
  const engine: CreationAIEngine =
    payload.engine === 'classic_director' ? 'classic_director' : 'creative_brain';
  const retryBreakdown = calculateCreationJobRequiredCredits({
    jobType: latestJob.jobType,
    engine,
    pipelineMode: payload.pipelineMode,
    plan: payload.plan || latestJob.checkpoint?.completedPlan,
    classicPlan: payload.classicPlan,
    briefInput: payload.briefInput,
    directorPrompt: typeof payload.prompt === 'string' ? payload.prompt : undefined,
    directorVoiceId: payload.configuration?.voiceId,
    generateVoiceover:
      latestJob.jobType === 'studio_director_generation'
        ? payload.configuration?.generateNarrationAudio !== false
        : payload.generateVoiceover !== false,
    repairSceneIds: payload.repairSceneIds,
    resumeCheckpoint: latestJob.checkpoint,
  });

  const newRes = await reserveCredits(
    latestJob.userId,
    latestJob.jobType,
    retryBreakdown.totalRequiredCredits,
    latestJob.id
  );

  if (!newRes.allowed) {
    if (newRes.reason === 'CREDITS_LIMIT_REACHED' || newRes.reason === 'UNAUTHENTICATED') {
      throw new InsufficientCreditsForJobError(
        'You do not have enough credits to retry this background job.',
        retryBreakdown.totalRequiredCredits,
        newRes.status
      );
    }
    throw new BillingServiceUnavailableError(
      'Credit reservation service is temporarily unavailable. Retry was not started.'
    );
  }

  if (!newRes.reservationId) {
    throw new BillingServiceUnavailableError(
      'Could not confirm a new credit reservation for job retry.'
    );
  }

  await extendCreditReservationExpiry(newRes.reservationId, 15).catch(() => false);

  return {
    createdNewReservation: true,
    nextBilling: {
      version: '1.0',
      operation: latestJob.jobType,
      reservationId: newRes.reservationId,
      reservedCredits: newRes.requestedCredits,
      billingStatus: 'reserved',
      attemptNumber: latestJob.retryCount + 1,
      reservedAt: new Date().toISOString(),
      settledCredits: null,
      unusedReleasedCredits: null,
      settledAt: null,
      releaseReason: null,
      breakdown: retryBreakdown,
      history: prevBilling?.history || [],
    },
  };
}

/**
 * Startup & periodic crash/restart reconciler:
 * 1. Transitions crash-abandoned jobs (`retry_count >= MAX_AUTO_CRASH_RECOVERIES` and expired lease)
 *    to `failed` (`WORKER_CRASH_ABANDONED`) or `cancelled`.
 * 2. Reconciles any terminal job (`completed`, `failed`, `cancelled`) whose credit reservation
 *    was not yet settled or released before a server restart.
 */
export async function reconcileAllUnsettledAndAbandonedCreationJobs(): Promise<{
  abandonedJobsFailed: number;
  reservationsReconciled: number;
}> {
  let abandonedJobsFailed = 0;
  let reservationsReconciled = 0;

  try {
    const abandoned = await failCrashAbandonedCreationJobs(20);
    abandonedJobsFailed = abandoned.length;
  } catch (err) {
    console.warn('[BackgroundJobBilling] failCrashAbandonedCreationJobs warning:', err);
  }

  try {
    const unsettled = await listCreationJobsNeedingBillingReconciliation(25);
    for (const job of unsettled) {
      const res = await reconcileCreationJobBillingOnce(job.id);
      const afterBilling = extractJobBillingRecord(res);
      if (afterBilling && (afterBilling.billingStatus === 'settled' || afterBilling.billingStatus === 'released')) {
        reservationsReconciled += 1;
      }
    }
  } catch (err) {
    console.warn('[BackgroundJobBilling] listCreationJobsNeedingBillingReconciliation warning:', err);
  }

  return { abandonedJobsFailed, reservationsReconciled };
}

// ============================================================================
// Phase 4: AIGenerationWorker Persistence & Billing Safety Guard
// ============================================================================

export interface DirectorBillingSafetyStatus {
  safeToExecute: boolean;
  reasonCode: 'READY' | 'BILLING_PERSISTENCE_UNAVAILABLE';
  message: string;
}

let directorSafetyOverrideForTests: (() => Promise<DirectorBillingSafetyStatus>) | null = null;
let studioDirectorQueueSafetyOverrideForTests: (() => Promise<DirectorBillingSafetyStatus>) | null = null;

export function setDirectorBillingSafetyOverrideForTests(
  fn: (() => Promise<DirectorBillingSafetyStatus>) | null
): void {
  directorSafetyOverrideForTests = fn;
}

export function setStudioDirectorQueueSafetyOverrideForTests(
  fn: (() => Promise<DirectorBillingSafetyStatus>) | null
): void {
  studioDirectorQueueSafetyOverrideForTests = fn;
}

/**
 * Verifies that the durable `Voice_Studio.creation_production_jobs` queue exists
 * AND has the additive `006_add_studio_director_job_type.sql` constraint enabling
 * `job_type = 'studio_director_generation'`.
 *
 * Fails closed (`safeToExecute: false`, `BILLING_PERSISTENCE_UNAVAILABLE`) before
 * migration 006 is deployed, and automatically opens (`safeToExecute: true`) once
 * migration 006 is applied in PostgreSQL.
 */
export async function checkStudioDirectorDurableQueueReady(): Promise<DirectorBillingSafetyStatus> {
  if (studioDirectorQueueSafetyOverrideForTests) {
    return studioDirectorQueueSafetyOverrideForTests();
  }

  const ready = await verifyStudioDirectorJobTypeMigrationReady();
  if (!ready) {
    return {
      safeToExecute: false,
      reasonCode: 'BILLING_PERSISTENCE_UNAVAILABLE',
      message:
        'Studio AI Director durable queue migration (006_add_studio_director_job_type.sql) is not yet active on PostgreSQL. Paid AI execution is safely paused until deployment migration completes.',
    };
  }

  return {
    safeToExecute: true,
    reasonCode: 'READY',
    message: 'Studio AI Director durable queue is ready.',
  };
}

/**
 * Pre-flight wallet sufficiency + durable queue migration gate for `/api/ai/director/jobs`:
 * 1. Rejects zero/insufficient-credit users with HTTP 429 `CREDITS_LIMIT_REACHED`.
 * 2. Fails closed with HTTP 503 `BILLING_PERSISTENCE_UNAVAILABLE` (retryable) without
 *    locking user credits or invoking paid providers if migration 006 is not yet deployed.
 */
export async function enforceStudioDirectorQueuePreFlightGate(params: {
  userId: string;
  breakdown: JobCreditCalculationBreakdown;
}): Promise<void> {
  const walletStatus = await getUserWalletStatus(params.userId);
  if (
    !walletStatus.allowed ||
    (!walletStatus.unlimited && walletStatus.wallet.remainingCredits < params.breakdown.totalRequiredCredits)
  ) {
    throw new InsufficientCreditsForJobError(
      'You do not have enough credits for this AI Video Director generation.',
      params.breakdown.totalRequiredCredits,
      { ...walletStatus, allowed: false }
    );
  }

  const safety = await checkStudioDirectorDurableQueueReady();
  if (!safety.safeToExecute) {
    throw new BillingServiceUnavailableError(safety.message, safety.reasonCode);
  }
}

/**
 * Verifies whether `AIGenerationWorker` has an authoritative non-memory relational job
 * table AND restart-recoverable lease/billing lifecycle.
 *
 * Per Phase 4 audit:
 * - `Voice_Studio.ai_generation_jobs` & `ai_generation_outputs` are absent in production.
 * - `blocks_json.aiDirectorJobs` cannot be queried by `jobId` without `inMemoryJobsCache`
 *   (`getGenerationJobById` returns `null` after restart) and `AIGenerationWorker` lacks
 *   a startup lease/recovery loop to reconcile `running` jobs after a crash.
 * Therefore, paid execution via `AIGenerationWorker` is blocked fail-closed until P1-C
 * migrates Studio AI Director jobs onto the durable `creation_production_jobs` queue kernel.
 */
export async function checkAIGenerationWorkerDurableBillingReady(): Promise<DirectorBillingSafetyStatus> {
  if (directorSafetyOverrideForTests) {
    return directorSafetyOverrideForTests();
  }

  try {
    const tableCheck = await runCreationJobSql(
      `SELECT to_regclass('"Voice_Studio"."ai_generation_jobs"')::text AS rel;`,
      true
    );
    const relName = tableCheck.rows?.[0]?.[0];
    if (!relName) {
      return {
        safeToExecute: false,
        reasonCode: 'BILLING_PERSISTENCE_UNAVAILABLE',
        message:
          'Studio AI Director background jobs are temporarily unavailable while durable billing persistence is being finalized. Please retry shortly or use AI Creation Chat.',
      };
    }
  } catch {
    return {
      safeToExecute: false,
      reasonCode: 'BILLING_PERSISTENCE_UNAVAILABLE',
      message:
        'Unable to verify durable AI Director job persistence. Paid AI execution was safely blocked.',
    };
  }

  // Even if table is created later, AIGenerationWorker has no startup crash-recovery loop (`tick()` is no-op)
  // or non-memory billing column until P1-C queue migration completes.
  return {
    safeToExecute: false,
    reasonCode: 'BILLING_PERSISTENCE_UNAVAILABLE',
    message:
      'Studio AI Director background worker lacks durable restart-recovery lease reconciliation. Paid AI execution is temporarily disabled to prevent unmetered or unrecoverable billing.',
  };
}

/**
 * Pre-flight wallet check + durable persistence gate for `/api/ai/director/jobs` and `/retry`.
 * 1. Rejects zero/insufficient-credit users with standard HTTP 429 `CREDITS_LIMIT_REACHED`.
 * 2. Fails closed with HTTP 503 `BILLING_PERSISTENCE_UNAVAILABLE` (retryable) without
 *    locking user credits or invoking paid AI providers when durable recovery is unavailable.
 */
export async function enforceDirectorJobBillingGate(params: {
  userId: string;
  prompt: string;
  generateNarrationAudio?: boolean;
}): Promise<JobCreditCalculationBreakdown> {
  const breakdown = calculateDirectorJobRequiredCredits({
    prompt: params.prompt,
    generateNarrationAudio: params.generateNarrationAudio,
  });

  const walletStatus = await getUserWalletStatus(params.userId);
  if (
    !walletStatus.allowed ||
    (!walletStatus.unlimited && walletStatus.wallet.remainingCredits < breakdown.totalRequiredCredits)
  ) {
    throw new InsufficientCreditsForJobError(
      'You do not have enough credits for this AI Video Director generation.',
      breakdown.totalRequiredCredits,
      { ...walletStatus, allowed: false }
    );
  }

  const safety = await checkAIGenerationWorkerDurableBillingReady();
  if (!safety.safeToExecute) {
    throw new BillingServiceUnavailableError(safety.message, safety.reasonCode);
  }

  return breakdown;
}

/**
 * Defense-in-depth worker-level check inside `AIGenerationWorker.processJob(jobId)`:
 * Never trusts `inMemoryJobsCache` or unindexed `blocks_json.aiDirectorJobs`.
 * Queries PostgreSQL directly to verify BOTH durable job existence AND an active
 * `'reserved'` row in `Voice_Studio.credit_reservations`.
 */
export async function verifyAuthoritativeDirectorJobReservation(jobId: string): Promise<{
  allowed: boolean;
  reservationId?: string;
  reason: string;
}> {
  const safety = await checkAIGenerationWorkerDurableBillingReady();
  if (!safety.safeToExecute) {
    return { allowed: false, reason: safety.reasonCode };
  }

  try {
    const cleanId = String(jobId || '').trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanId)) {
      return { allowed: false, reason: 'INVALID_JOB_ID' };
    }
    const res = await runCreationJobSql(
      `
      SELECT j.user_id, j.configuration->'billing'->>'reservationId' AS reservation_id
      FROM "Voice_Studio"."ai_generation_jobs" j
      WHERE j.id = '${cleanId}'::uuid
      LIMIT 1;
      `,
      true
    );
    if (!res.rows || res.rows.length === 0) {
      return { allowed: false, reason: 'DURABLE_JOB_NOT_FOUND' };
    }
    const userId = String(res.rows[0][0] || '');
    const reservationId = String(res.rows[0][1] || '');
    if (!reservationId) {
      return { allowed: false, reason: 'BILLING_RESERVATION_MISSING' };
    }
    const creditRes = await getCreditReservationById(reservationId);
    if (!creditRes || creditRes.userId !== userId || creditRes.status !== 'reserved') {
      return { allowed: false, reason: 'BILLING_RESERVATION_NOT_ACTIVE' };
    }
    return { allowed: true, reservationId, reason: 'OK' };
  } catch {
    return { allowed: false, reason: 'AUTHORITATIVE_VERIFICATION_FAILED' };
  }
}
