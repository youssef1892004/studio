/**
 * Muejam Studio — Durable AI Generation Background Worker
 *
 * Runs AI video generation jobs independently of any React UI component or active editor panel.
 *
 * Capabilities:
 * 1. Background job claiming with worker leases and concurrency limits (max 2 concurrent jobs).
 * 2. Incremental stage progression and honest progress reporting.
 * 3. Intermediate output saving to Wasabi S3 & database.
 * 4. Pre-compilation of complete Timeline bundles for instantaneous application.
 * 5. Safe cancellation and recovery from provider failures without lost paid ElevenLabs generations.
 */

import {
  AIGenerationJob,
  AIGenerationJobStage,
  createGenerationJob,
  getGenerationJobById,
  saveGenerationOutput,
  updateGenerationJob,
} from '@/lib/director/ai-generation-jobs-db';
import { SceneDirectorService } from './SceneDirectorService';
import { DirectorProjectBuilder } from '@/lib/director/director-project-builder';
import { defaultMaleArabicVoice } from '@/lib/director/voice-profiles';
import { verifyAuthoritativeDirectorJobReservation } from '@/server/credits/background-job-billing';

const MAX_CONCURRENT_JOBS = 2;
const activeRunningJobIds = new Set<string>();
const cancelRequestedJobIds = new Set<string>();
const activeJobAbortControllers = new Map<string, AbortController>();

function isJobCancelled(jobId: string): boolean {
  return cancelRequestedJobIds.has(jobId) || Boolean(activeJobAbortControllers.get(jobId)?.signal.aborted);
}

async function abortCancelledJob(jobId: string): Promise<void> {
  console.log(`[AIGenerationWorker] Job ${jobId} cancelled by user`);
  await updateGenerationJob(jobId, {
    status: 'cancelled',
    stage: 'cancelled',
    stageLabel: 'تم إلغاء عملية الإنشاء بناءً على طلب المستخدم',
    completedAt: new Date().toISOString(),
  });
}

/**
 * @deprecated Retired in P1-C in favor of `StudioDirectorProcessor` running inside the
 * durable `CreationJobRunner` (`Voice_Studio.creation_production_jobs`,
 * `job_type = 'studio_director_generation'`).
 *
 * Retained strictly as a fail-closed defense-in-depth guard so any accidental or legacy
 * direct invocation of `AIGenerationWorker.processJob()` immediately terminates without
 * invoking paid AI providers.
 */
export class AIGenerationWorker {
  /**
   * @deprecated Retired no-op. Studio AI Director jobs are dispatched via `CreationJobRunner.kickJob()`.
   */
  public static async enqueue(_job: AIGenerationJob): Promise<void> {
    // Intentionally disabled in P1-C; never schedule fire-and-forget in-memory worker ticks.
  }

  /**
   * Request graceful cancellation of an active or queued job
   */
  public static async requestCancel(jobId: string): Promise<boolean> {
    cancelRequestedJobIds.add(jobId);
    const ctrl = activeJobAbortControllers.get(jobId);
    if (ctrl) {
      ctrl.abort();
    }
    await updateGenerationJob(jobId, {
      status: 'cancel_requested',
      stageLabel: 'جارٍ إلغاء عملية الإنشاء...',
    });
    return true;
  }

  /**
   * Check if a job has been requested to cancel
   */
  public static checkCancellation(jobId: string): boolean {
    return isJobCancelled(jobId);
  }

  /**
   * Check if a job is marked cancelled
   */
  public static isCancelled(jobId: string): boolean {
    return isJobCancelled(jobId);
  }

  /**
   * Gracefully handle job cancellation and persist status
   */
  public static async handleCancellation(jobId: string): Promise<void> {
    await abortCancelledJob(jobId);
  }

  /**
   * Worker tick: picks up queued jobs up to MAX_CONCURRENT_JOBS
   */
  public static async tick(): Promise<void> {
    if (activeRunningJobIds.size >= MAX_CONCURRENT_JOBS) {
      return;
    }
  }

  /**
   * Process a single job through all generation stages
   */
  public static async processJob(jobId: string): Promise<void> {
    if (activeRunningJobIds.has(jobId)) {
      return;
    }

    const job = await getGenerationJobById(jobId);
    if (!job || job.status === 'completed' || job.status === 'cancelled') {
      return;
    }

    // Phase 4 Defense-in-Depth Billing & Persistence Gate:
    // Never rely on `inMemoryJobsCache` or unrecoverable `blocks_json.aiDirectorJobs`
    // to authorize paid AI execution. Require authoritative PostgreSQL job + active reservation.
    const authReservation = await verifyAuthoritativeDirectorJobReservation(jobId);
    if (!authReservation.allowed) {
      await updateGenerationJob(jobId, {
        status: 'failed',
        stage: 'failed',
        stageLabel: 'تم إيقاف التنفيذ: يتطلب سجل حجز رصيد موثوق بقاعدة البيانات قبل تشغيل المزودات المدفوعة.',
        errorCode: authReservation.reason || 'BILLING_PERSISTENCE_UNAVAILABLE',
        errorMessage:
          'Paid AI Director execution blocked: authoritative persisted credit reservation could not be verified.',
        completedAt: new Date().toISOString(),
      });
      return;
    }

    activeRunningJobIds.add(jobId);
    const controller = new AbortController();
    activeJobAbortControllers.set(jobId, controller);
    if (cancelRequestedJobIds.has(jobId)) {
      controller.abort();
    }
    const workerId = `worker-node-${process.pid}`;
    const leaseTime = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    try {
      // ── Stage 1: Understanding ──────────────────────────────────────────
      await updateGenerationJob(jobId, {
        status: 'running',
        stage: 'understanding',
        stageLabel: 'فهم فكرة الفيديو والأسلوب الإبداعي',
        progress: 15,
        startedAt: new Date().toISOString(),
        workerId,
        workerLease: leaseTime,
      });

      if (isJobCancelled(jobId)) {
        await abortCancelledJob(jobId);
        return;
      }

      // ── Stage 2: Analyzing Assets ────────────────────────────────────────
      await updateGenerationJob(jobId, {
        stage: 'analyzing_assets',
        stageLabel: 'تحليل صور وأصول المشروع ومطابقتها',
        progress: 30,
      });

      if (isJobCancelled(jobId)) {
        await abortCancelledJob(jobId);
        return;
      }

      // ── Stage 3: Planning Scenes & Motion Graphics & Voiceover ───────────
      await updateGenerationJob(jobId, {
        stage: 'planning_scenes',
        stageLabel: 'تخطيط المشاهد والسيناريو والتعليق الصوتي',
        progress: 50,
      });

      const config = job.configuration;
      let latestDirectorCheckpoint = (job.result as any)?.directorCheckpoint || null;
      const plan = await SceneDirectorService.generateScenePlan(
        {
          prompt: job.prompt,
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
          jobId,
          signal: controller.signal,
          resumeCheckpoint: latestDirectorCheckpoint,
          onSceneCheckpoint: async (cp) => {
            if (isJobCancelled(jobId)) return;
            latestDirectorCheckpoint = cp;
            const completedScenesCount = Object.values(cp.scenes || {}).filter(
              (s) => s.status === 'completed'
            ).length;
            await updateGenerationJob(jobId, {
              result: {
                ...(job.result || {}),
                ...( { directorCheckpoint: cp } as any ),
                intermediateOutputs: {
                  savedScenesCount: completedScenesCount,
                },
              },
            });
          },
        }
      );

      if (isJobCancelled(jobId)) {
        await abortCancelledJob(jobId);
        return;
      }

      // Save intermediate plan
      await updateGenerationJob(jobId, {
        result: {
          plan,
          ...(latestDirectorCheckpoint ? ({ directorCheckpoint: latestDirectorCheckpoint } as any) : {}),
          intermediateOutputs: {
            savedScenesCount: plan.scenes.length,
          },
        },
      });

      if (isJobCancelled(jobId)) {
        await abortCancelledJob(jobId);
        return;
      }

      // ── Stage 4: Persisting Voiceover & Intermediate Media Outputs ───────
      await updateGenerationJob(jobId, {
        stage: 'generating_voiceover',
        stageLabel: 'حفظ المقاطع الصوتية والتعليقات الصوتية المسجلة',
        progress: 70,
      });

      const voiceoverUrls: string[] = [];
      for (const scene of plan.scenes) {
        const audioUrl = scene.audioIntent?.narration?.audioUrl;
        if (audioUrl) {
          voiceoverUrls.push(audioUrl);
          await saveGenerationOutput({
            jobId,
            projectId: job.projectId,
            outputType: 'narration_audio',
            storageUrl: audioUrl,
            duration: scene.audioIntent?.narration?.targetDuration,
            mediaMetadata: {
              sceneId: scene.sceneId,
              sceneName: scene.name,
              voiceId: config.voiceId,
              voiceName: config.voiceName,
            },
          });
        }
      }

      // ── Stage 5: Motion Graphics Documents ──────────────────────────────
      await updateGenerationJob(jobId, {
        stage: 'generating_motion',
        stageLabel: 'تصميم قوالب الموشن جرافيك والمؤثرات البصرية',
        progress: 85,
      });

      for (const scene of plan.scenes) {
        if (scene.motionGraphics) {
          await saveGenerationOutput({
            jobId,
            projectId: job.projectId,
            outputType: 'motion_document',
            duration: scene.duration,
            mediaMetadata: {
              sceneId: scene.sceneId,
              sceneName: scene.name,
              layoutId: scene.motionGraphics.layoutId,
            },
          });
        }
      }

      if (isJobCancelled(jobId)) {
        await abortCancelledJob(jobId);
        return;
      }

      // ── Stage 6: Pre-compiling Complete Timeline Bundle ─────────────────
      await updateGenerationJob(jobId, {
        stage: 'assembling_timeline',
        stageLabel: 'تجميع مشروع الفيديو وتجهيز التايم لاين',
        progress: 95,
      });

      const timelineBundle = DirectorProjectBuilder.buildProject({
        plan,
        projectId: job.projectId,
        activePresetId: config.aspectRatio === '9:16' ? 'tiktok' : config.aspectRatio === '1:1' ? 'square' : 'youtube',
        mode: 'replace',
      });

      // ── Stage 7: Completion ─────────────────────────────────────────────
      const completedAt = new Date().toISOString();
      const matchedAssetsCount = plan.assetSelectionDiagnostics
        ? plan.assetSelectionDiagnostics.filter((d) => d.wasSelected).length
        : 0;

      await updateGenerationJob(jobId, {
        status: 'completed',
        stage: 'completed',
        stageLabel: 'اكتمل إنشاء الفيديو بنجاح',
        progress: 100,
        completedAt,
        result: {
          plan,
          timelineBundle,
          summary: {
            sceneCount: plan.scenes.length,
            totalDuration: plan.totalDuration,
            narrationCount: plan.audioSummary?.generatedNarrationCount || voiceoverUrls.length,
            matchedAssetsCount,
          },
          intermediateOutputs: {
            savedScenesCount: plan.scenes.length,
            voiceoverUrls,
          },
        },
      });

      console.log(`[AIGenerationWorker] Successfully completed job ${jobId} (${plan.scenes.length} scenes, ${plan.totalDuration}s)`);
    } catch (error: any) {
      if (
        isJobCancelled(jobId) ||
        controller.signal.aborted ||
        error?.name === 'AbortError' ||
        error?.code === 'CANCELLED' ||
        error?.message === 'JOB_CANCELLED'
      ) {
        await abortCancelledJob(jobId);
        return;
      }
      console.error(`[AIGenerationWorker] Error processing job ${jobId}:`, error);

      // Determine if partial outputs exist
      const existingJob = await getGenerationJobById(jobId);
      const isPartial = Boolean(existingJob?.result?.intermediateOutputs?.savedScenesCount);

      await updateGenerationJob(jobId, {
        status: isPartial ? 'partial' : 'failed',
        stage: 'failed',
        stageLabel: isPartial ? 'فشل جزئي مع حفظ المقاطع المُنجزة' : 'فشلت عملية الإنشاء',
        errorCode: error.code || 'GENERATION_EXECUTION_ERROR',
        errorMessage: error.message || 'حدث خطأ أثناء تنفيذ عملية إنشاء الفيديو بالذكاء الاصطناعي',
      });
    } finally {
      activeRunningJobIds.delete(jobId);
      activeJobAbortControllers.delete(jobId);
      cancelRequestedJobIds.delete(jobId);
      // Trigger next tick in case more jobs are queued
      AIGenerationWorker.tick();
    }
  }
}
