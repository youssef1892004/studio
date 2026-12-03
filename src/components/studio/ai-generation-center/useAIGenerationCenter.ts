'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import toast from 'react-hot-toast';
import { v4 as uuidv4 } from 'uuid';
import {
  AIGenerationJob,
  AIGenerationJobConfig,
} from '@/lib/director/ai-generation-jobs-db';
import type { ReferenceStyleStrength } from '@/lib/director/reference-style-types';
import { DirectorProjectBuilder, BuiltDirectorProjectResult } from '@/lib/director/director-project-builder';
import type { StudioController } from '../studio-page/hooks/useStudioController';

export interface UseAIGenerationCenterOptions {
  projectId?: string;
  token?: string | null;
}

export function useAIGenerationCenter({ projectId, token }: UseAIGenerationCenterOptions) {
  const [jobs, setJobs] = useState<AIGenerationJob[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isCenterOpen, setIsCenterOpen] = useState(false);
  const [selectedJobForPreview, setSelectedJobForPreview] = useState<AIGenerationJob | null>(null);
  const [selectedJobForDetails, setSelectedJobForDetails] = useState<AIGenerationJob | null>(null);

  const pollTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isPollingRef = useRef(false);

  const getAuthHeaders = useCallback(() => {
    const activeToken = token || (typeof window !== 'undefined' ? localStorage.getItem('token') : null);
    return {
      'Content-Type': 'application/json',
      ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
    };
  }, [token]);

  /**
   * Fetch all generation jobs for the current project
   */
  const fetchJobs = useCallback(async () => {
    if (!projectId) return;

    try {
      const res = await fetch(`/api/ai/director/jobs?projectId=${encodeURIComponent(projectId)}`, {
        headers: getAuthHeaders(),
      });
      if (!res.ok) return;

      const data = await res.json();
      if (data.success && Array.isArray(data.jobs)) {
        setJobs(data.jobs);
      }
    } catch (err) {
      console.warn('[useAIGenerationCenter] Error fetching jobs:', err);
    }
  }, [projectId, getAuthHeaders]);

  // Initial load on projectId change
  useEffect(() => {
    if (projectId) {
      setIsLoading(true);
      fetchJobs().finally(() => setIsLoading(false));
    }
  }, [projectId, fetchJobs]);

  // Active polling: poll every 2.5s whenever there are active jobs (queued, running, saving)
  const hasActiveJobs = jobs.some(
    (j) => j.status === 'queued' || j.status === 'running' || j.status === 'waiting_provider' || j.status === 'saving' || j.status === 'cancel_requested'
  );

  useEffect(() => {
    if (!hasActiveJobs || !projectId) {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      return;
    }

    const interval = setInterval(() => {
      if (isPollingRef.current) return;
      isPollingRef.current = true;
      fetchJobs().finally(() => {
        isPollingRef.current = false;
      });
    }, 2500);

    pollTimerRef.current = interval;

    return () => {
      clearInterval(interval);
      pollTimerRef.current = null;
    };
  }, [hasActiveJobs, projectId, fetchJobs]);

  /**
   * Start a new independent generation job in the background
   */
  const startGeneration = useCallback(
    async (params: {
      prompt: string;
      idempotencyKey?: string;
      targetDuration: number;
      aspectRatio: string;
      stylePreset: string;
      language?: string;
      voiceId?: string;
      voiceName?: string;
      generateNarrationAudio?: boolean;
      includeStockMedia?: boolean;
      brandAssets?: any[];
      generateVisualFallbacks?: boolean;
      backgroundMusicUrl?: string;
      backgroundMusicName?: string;
      referenceStyleProfile?: any;
      referenceStyleStrength?: ReferenceStyleStrength | number | string;
      enableReferenceStyling?: boolean;
      autoBuildTimeline?: boolean;
    }): Promise<(AIGenerationJob & { deduplicated?: boolean }) | null> => {
      if (!projectId) {
        toast.error('لم يتم العثور على معرّف المشروع');
        return null;
      }

      try {
        const res = await fetch('/api/ai/director/jobs', {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({
            projectId,
            ...params,
            idempotencyKey: params.idempotencyKey || uuidv4(),
          }),
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'فشل في بدء عملية الإنشاء');
        }

        const newJob: AIGenerationJob = data.job;
        setJobs((prev) => [newJob, ...prev.filter((j) => j.id !== newJob.id)]);
        const deduplicated = Boolean(data.deduplicated);
        if (deduplicated) {
          toast('هناك عملية Director جارية بالفعل لهذا المشروع؛ لم يتم إنشاء عملية أو حجز جديد.', { icon: 'ℹ️' });
        } else {
          toast.success('تم إطلاق عملية إنشاء الفيديو بالخلفية! يمكنك متابعة العمل بحرية.');
        }
        // Keep the historical job-shaped return value for existing callers.
        return { ...newJob, deduplicated };
      } catch (err: any) {
        toast.error(err.message || 'حدث خطأ أثناء بدء العملية');
        return null;
      }
    },
    [projectId, getAuthHeaders]
  );

  /**
   * Cancel an active or queued generation job
   */
  const cancelJob = useCallback(
    async (jobId: string) => {
      try {
        const res = await fetch(`/api/ai/director/jobs/${encodeURIComponent(jobId)}/cancel`, {
          method: 'POST',
          headers: getAuthHeaders(),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'فشل في طلب الإلغاء');
        }
        setJobs((prev) =>
          prev.map((j) =>
            j.id === jobId ? { ...j, status: 'cancel_requested', stageLabel: 'جارٍ الإلغاء...' } : j
          )
        );
        toast.success('تم طلب إلغاء عملية الإنشاء');
      } catch (err: any) {
        toast.error(err.message || 'تعذر إلغاء العملية');
      }
    },
    [getAuthHeaders]
  );

  /**
   * Retry a failed or partial job
   */
  const retryJob = useCallback(
    async (jobId: string) => {
      try {
        const res = await fetch(`/api/ai/director/jobs/${encodeURIComponent(jobId)}/retry`, {
          method: 'POST',
          headers: getAuthHeaders(),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'فشل في إعادة محاولة العملية');
        }
        const newJob: AIGenerationJob = data.job;
        setJobs((prev) => [newJob, ...prev.filter((j) => j.id !== newJob.id)]);
        toast.success('تمت إعادة إطلاق العملية بالخلفية!');
      } catch (err: any) {
        toast.error(err.message || 'تعذر إعادة المحاولة');
      }
    },
    [getAuthHeaders]
  );

  /**
   * Delete a historical generation job from the list
   */
  const deleteJob = useCallback(
    async (jobId: string) => {
      try {
        const res = await fetch(`/api/ai/director/jobs/${encodeURIComponent(jobId)}`, {
          method: 'DELETE',
          headers: getAuthHeaders(),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'فشل في حذف سجل التوليد');
        }
        setJobs((prev) => prev.filter((j) => j.id !== jobId));
        toast.success('تم حذف سجل التوليد بنجاح');
      } catch (err: any) {
        toast.error(err.message || 'تعذر حذف سجل التوليد');
      }
    },
    [getAuthHeaders]
  );

  /**
   * Apply a completed generation's result onto the active Timeline
   * Performs a single atomic Undo/Redo operation and preserves project state.
   */
  const applyJobToTimeline = useCallback(
    async (job: AIGenerationJob, studio: StudioController) => {
      const plan = job.result?.plan;
      if (!plan || !plan.scenes || plan.scenes.length === 0) {
        toast.error('لا توجد خطة مشاهد صالحة في هذه العملية');
        return;
      }

      try {
        // Pre-compiled timeline bundle or compile on the fly
        let bundle: BuiltDirectorProjectResult | undefined = job.result?.timelineBundle;
        if (!bundle || !bundle.timelineItems || bundle.timelineItems.length === 0) {
          bundle = DirectorProjectBuilder.buildProject({
            plan,
            projectId: studio.projectId,
            activePresetId:
              job.configuration.aspectRatio === '9:16'
                ? 'tiktok'
                : job.configuration.aspectRatio === '1:1'
                ? 'square'
                : 'youtube',
            mode: 'replace',
          });
        }

        const before = {
          videoTrackItems: studio.videoTrackItems,
          layers: studio.layersState,
        };

        // Update layers, tracks, and aspect ratio preset
        const targetPresetId =
          job.configuration.aspectRatio === '9:16'
            ? 'tiktok'
            : job.configuration.aspectRatio === '1:1'
            ? 'square'
            : 'youtube';
        studio.setActivePresetId?.(bundle.activePresetId || targetPresetId);
        studio.setLayersState(bundle.layers);
        studio.setVideoTrackItems(bundle.timelineItems);
        studio.setScenes(bundle.scenes);
        studio.setCards(bundle.cards);
        studio.setAssetSlots(bundle.assetSlots);
        studio.setStyleTokens(bundle.styleTokens);
        studio.setAiMetadata(bundle.aiMetadata);

        // Record single atomic undo/redo history snapshot
        studio.handleVideoTrackUpdate?.(bundle.timelineItems, {
          action: 'APPLY_AI_GENERATION',
          before,
          nextLayers: bundle.layers,
          nextLayerCount: bundle.manualLayerCount,
        });

        // Trigger persistence save
        studio.handleManualSave?.();

        setIsCenterOpen(false);
        setSelectedJobForPreview(null);
        toast.success(`تم تطبيق الفيديو "${job.prompt.slice(0, 30)}..." على التايم لاين بنجاح!`);
      } catch (err: any) {
        console.error('[applyJobToTimeline] Error:', err);
        toast.error(err.message || 'فشل في تطبيق النتيجة على التايم لاين');
      }
    },
    []
  );

  const activeJobs = jobs.filter(
    (j) => j.status === 'queued' || j.status === 'running' || j.status === 'waiting_provider' || j.status === 'saving' || j.status === 'cancel_requested'
  );
  const completedJobs = jobs.filter((j) => j.status === 'completed');
  const failedJobs = jobs.filter((j) => j.status === 'failed' || j.status === 'partial');

  return {
    jobs,
    activeJobs,
    completedJobs,
    failedJobs,
    activeJobCount: activeJobs.length,
    isLoading,
    isCenterOpen,
    openCenter: (jobId?: string) => {
      setIsCenterOpen(true);
      if (jobId) {
        const target = jobs.find((j) => j.id === jobId);
        if (target) setSelectedJobForDetails(target);
      }
    },
    closeCenter: () => {
      setIsCenterOpen(false);
      setSelectedJobForDetails(null);
    },
    selectedJobForPreview,
    setSelectedJobForPreview,
    selectedJobForDetails,
    setSelectedJobForDetails,
    startGeneration,
    cancelJob,
    retryJob,
    deleteJob,
    applyJobToTimeline,
    refreshJobs: fetchJobs,
  };
}

export type AIGenerationCenterController = ReturnType<typeof useAIGenerationCenter>;
