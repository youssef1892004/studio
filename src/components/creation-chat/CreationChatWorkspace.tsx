'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Brain,
  CheckCircle2,
  ExternalLink,
  FileText,
  Film,
  Loader2,
  MessageSquarePlus,
  Send,
  Server,
  Sparkles,
  UploadCloud,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import type { CreativeAspectRatio, CreativeLanguage, CreativeProductionPlan } from '@/lib/creative-brain/types';
import type { CompiledCreativeProject } from '@/lib/creative-brain/compiler/types';
import type {
  AssetVisionAnalysis,
  ClassicDirectorProductionSnapshot,
  CreationAIEngine,
  CreationChatAttachment,
  CreationChatAttachmentRole,
  CreationChatMessage,
  CreationChatState,
  CreationProductionJobRecord,
  Project,
} from '@/lib/types';
import {
  buildCreativeBriefFromChat,
  inferAttachmentCategoryAndRole,
  prepareAssetsForCreativeBrain,
  resolveChatMediaDisplayUrl,
} from '@/lib/creation-chat/chat-helpers';
import { processAndAnalyzeChatFile } from '@/lib/creation-chat/media-analyzer';
import {
  hydrateProjectCreationContext,
  persistCreationChatProjectState,
} from '@/lib/creation-chat/project-sync';
import type { LoadedTimeline } from '@/components/studio/studio-page/utils/projectLoading';
import { AssetAttachmentTray } from './AssetAttachmentTray';
import { AIEngineSelector } from './AIEngineSelector';
import { StoryboardApprovalCard } from './StoryboardApprovalCard';
import { ProductionPreviewCard } from './ProductionPreviewCard';
import { ProductionProgressCard } from './ProductionProgressCard';

export interface CreationChatWorkspaceProps {
  projectId: string;
}

const EXAMPLE_PROMPTS = [
  {
    id: 'product_launch',
    ar: 'فيديو إطلاق احترافي لمنتجنا يبرز المشكلة ثم الحل والنتائج مع دعوة واضحة للتجربة الآن.',
    en: 'Create a sharp product launch video showing the customer pain point, live solution, key metrics, and a clear call to action.',
    labelAr: 'إطلاق منتج',
    labelEn: 'Product Launch',
  },
  {
    id: 'brand_story',
    ar: 'فيديو تعريفي يعكس قصة علامتنا التجارية وهويتنا البصرية وما يميز خدماتنا لعملائنا.',
    en: 'Tell our brand story with cohesive identity colors, clear narration, and strong visual pacing.',
    labelAr: 'قصة علامة تجارية',
    labelEn: 'Brand Story',
  },
  {
    id: 'explainer',
    ar: 'فيديو شرح مبسط من 4 خطوات يوضح كيف يعمل نظامنا بسرعة ووضوح لجمهور غير تقني.',
    en: 'Break down how our platform works in 4 crisp steps designed for decision-makers.',
    labelAr: 'شرح تعليمي',
    labelEn: 'Explainer',
  },
  {
    id: 'social_ad',
    ar: 'إعلان سوشيال ميديا سريع بخطاف بصري قوي في أول 3 ثوانٍ وإيقاع مشوق حتى النهاية.',
    en: 'Produce a high-retention social ad with a bold 3-second hook and energetic visual rhythm.',
    labelAr: 'إعلان سوشيال سريع',
    labelEn: 'Social Hook Ad',
  },
];

const TERMINAL_JOB_STATUSES = new Set(['completed', 'failed', 'cancelled']);

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function getFileExtensionFromMime(mime: string): string {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/jpeg' || mime === 'image/jpg') return 'jpg';
  if (mime === 'image/webp') return 'webp';
  if (mime === 'image/gif') return 'gif';
  if (mime === 'video/mp4') return 'mp4';
  if (mime === 'video/webm') return 'webm';
  if (mime === 'video/quicktime') return 'mov';
  if (mime === 'audio/mpeg') return 'mp3';
  if (mime === 'audio/wav') return 'wav';
  if (mime === 'audio/webm') return 'webm';
  return 'bin';
}

function SafeMessageImage({
  att,
  onClick,
}: {
  att: CreationChatAttachment;
  onClick?: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const src = resolveChatMediaDisplayUrl(att.url, att.previewUrl);

  if (!src || failed) {
    return (
      <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-black/25 border border-white/15 text-[11px] text-gray-200">
        <FileText className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
        <span className="truncate max-w-[160px]" dir="auto">
          {att.name}
        </span>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className="group relative rounded-xl overflow-hidden border border-white/15 bg-black/40 hover:border-cyan-400/50 transition-colors"
    >
      <img
        src={src}
        alt={att.name}
        onError={() => setFailed(true)}
        className="w-24 h-20 sm:w-28 sm:h-24 object-contain bg-[#060C18]"
      />
      <div className="px-1.5 py-0.5 text-[10px] text-gray-200 bg-black/75 truncate max-w-[112px]" dir="auto">
        {att.name}
      </div>
    </button>
  );
}

export const CreationChatWorkspace: React.FC<CreationChatWorkspaceProps> = ({ projectId }) => {
  const { locale } = useLanguage();
  const uiLocale: 'ar' | 'en' = locale === 'en' ? 'en' : 'ar';
  const isAr = uiLocale === 'ar';
  const router = useRouter();
  const { user, token, isLoading: isAuthLoading } = useAuth();

  const [project, setProject] = useState<Project | null>(null);
  const [isLoadingProject, setIsLoadingProject] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  const rawBlocksRef = useRef<Record<string, any>>({});
  const parsedTimelineRef = useRef<LoadedTimeline | null>(null);
  const analysesRef = useRef<Record<string, AssetVisionAnalysis>>({});
  const excludedAssetIdsRef = useRef<string[]>([]);
  const fileObjectsRef = useRef<Map<string, File>>(new Map());
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef<boolean>(true);
  const hasInitialScrolledRef = useRef<boolean>(false);
  const hydratedDraftProjectIdRef = useRef<string | null>(null);
  const lastPasteSignatureRef = useRef<{ sig: string; at: number } | null>(null);
  const analysisSubmitRef = useRef<boolean>(false);
  const produceSubmitRef = useRef<boolean>(false);

  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const [viewportHeightPx, setViewportHeightPx] = useState<number | null>(null);
  const [previewModalAtt, setPreviewModalAtt] = useState<CreationChatAttachment | null>(null);

  const [chatState, setChatState] = useState<CreationChatState>({
    version: '1.0',
    stage: 'collecting_brief',
    selectedEngine: 'creative_brain',
    attachments: [],
    messages: [],
  });
  const [plan, setPlan] = useState<CreativeProductionPlan | null>(null);
  const [compiledProject, setCompiledProject] = useState<CompiledCreativeProject | null>(null);
  const [classicPlan, setClassicPlan] = useState<Record<string, any> | null>(null);
  const [classicProduction, setClassicProduction] = useState<ClassicDirectorProductionSnapshot | null>(null);
  const [jobsById, setJobsById] = useState<Record<string, CreationProductionJobRecord>>({});

  const [composerText, setComposerText] = useState('');
  const [durationSec, setDurationSec] = useState<number>(30);
  const [aspectRatio, setAspectRatio] = useState<CreativeAspectRatio>('16:9');
  const [contentLang, setContentLang] = useState<CreativeLanguage>(isAr ? 'ar' : 'en');
  const [isSubmittingJob, setIsSubmittingJob] = useState(false);
  const [retryingJobId, setRetryingJobId] = useState<string | null>(null);
  const [cancellingJobId, setCancellingJobId] = useState<string | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  const getAuthToken = useCallback(() => {
    if (token) return token;
    if (typeof window !== 'undefined') return localStorage.getItem('token');
    return null;
  }, [token]);

  // Mobile soft-keyboard & visualViewport responsive adjustment so sticky composer never disappears
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const syncViewport = () => {
      // Only constrain explicit height when virtual keyboard materially shrinks viewport
      if (vv.height < window.innerHeight - 80) {
        setViewportHeightPx(Math.round(vv.height));
      } else {
        setViewportHeightPx(null);
      }
    };
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
    };
  }, []);

  // Cleanup active object URLs cleanly only on workspace unmount
  useEffect(() => {
    const mapSnapshot = fileObjectsRef.current;
    return () => {
      mapSnapshot.clear();
    };
  }, []);

  // Redirect cleanly if unauthenticated
  useEffect(() => {
    if (!isAuthLoading && !user) {
      router.push(`/${uiLocale}/login`);
    }
  }, [isAuthLoading, user, router, uiLocale]);

  const fetchProjectAndJobs = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!projectId) return;
      if (!opts?.silent) {
        setIsLoadingProject(true);
        setLoadError(null);
      }
      try {
        const authTok = getAuthToken();
        const [ctx, jobsRes] = await Promise.all([
          hydrateProjectCreationContext(projectId),
          fetch(`/api/creation-chat/jobs?projectId=${encodeURIComponent(projectId)}`, {
            headers: authTok ? { Authorization: `Bearer ${authTok}` } : undefined,
          })
            .then((r) => (r.ok ? r.json() : { jobs: [] }))
            .catch(() => ({ jobs: [] })),
        ]);

        setProject(ctx.project);
        rawBlocksRef.current = ctx.rawBlocksJson;
        parsedTimelineRef.current = ctx.parsedTimeline;
        analysesRef.current = ctx.assetAnalyses;
        excludedAssetIdsRef.current = Array.isArray(ctx.excludedAssetIds) ? ctx.excludedAssetIds : [];
        setPlan(ctx.creativeProductionPlan);
        setCompiledProject(ctx.compiledCreativeProject);
        setClassicPlan(ctx.classicDirectorPlan);
        setClassicProduction(ctx.classicDirectorProduction);

        // Preserve any in-flight local uploads/analyzing cards in composer tray during silent background resync
        setChatState((prev) => {
          if (!opts?.silent) return ctx.creationChat;
          const busyLocalAtts = prev.attachments.filter(
            (a) => a.status === 'uploading' || a.status === 'analyzing'
          );
          const mergedAttMap = new Map<string, CreationChatAttachment>();
          for (const a of ctx.creationChat.attachments) mergedAttMap.set(a.id, a);
          for (const a of busyLocalAtts) mergedAttMap.set(a.id, a);
          return {
            ...ctx.creationChat,
            attachments: Array.from(mergedAttMap.values()),
          };
        });

        if (!opts?.silent && ctx.creationChat.activeBrief) {
          setDurationSec(ctx.creationChat.activeBrief.durationSec || 30);
          setAspectRatio(ctx.creationChat.activeBrief.aspectRatio || '16:9');
          setContentLang(ctx.creationChat.activeBrief.language || (isAr ? 'ar' : 'en'));
        }

        if (
          !opts?.silent &&
          hydratedDraftProjectIdRef.current !== projectId &&
          ctx.creationChat.draftBrief &&
          ctx.creationChat.messages.length === 0
        ) {
          hydratedDraftProjectIdRef.current = projectId;
          const initialDraft = ctx.creationChat.draftBrief;
          setComposerText((curr) => (curr.trim().length > 0 ? curr : initialDraft));
        }

        const fetchedJobs: CreationProductionJobRecord[] = Array.isArray(jobsRes?.jobs)
          ? jobsRes.jobs
          : [];
        if (fetchedJobs.length > 0) {
          setJobsById((prev) => {
            const next = { ...prev };
            for (const j of fetchedJobs) next[j.id] = j;
            return next;
          });
        }
      } catch (err: any) {
        if (!opts?.silent) {
          const msg =
            err?.message === 'PROJECT_NOT_FOUND'
              ? isAr
                ? 'لم يتم العثور على المشروع أو ليس لديك صلاحية الوصول إليه.'
                : 'Project not found or you do not have access to it.'
              : err?.message || (isAr ? 'تعذّر تحميل بيانات المشروع.' : 'Failed to load project context.');
          setLoadError(msg);
        }
      } finally {
        if (!opts?.silent) setIsLoadingProject(false);
      }
    },
    [projectId, getAuthToken, isAr]
  );

  // Initial authoritative DB hydration
  useEffect(() => {
    if (!projectId || !user || !getAuthToken()) return;
    void fetchProjectAndJobs({ silent: false });
  }, [projectId, user, getAuthToken, fetchProjectAndJobs]);

  // Automatic cross-tab / cross-device sync when returning to tab or focusing window
  useEffect(() => {
    if (!projectId || !user) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void fetchProjectAndJobs({ silent: true });
      }
    };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [projectId, user, fetchProjectAndJobs]);

  const activeJobsList = useMemo(
    () => Object.values(jobsById).filter((j) => !TERMINAL_JOB_STATUSES.has(j.status)),
    [jobsById]
  );

  const activeJobIdsKey = useMemo(
    () => activeJobsList.map((j) => j.id).sort().join(','),
    [activeJobsList]
  );

  const primaryActiveJob = useMemo(() => {
    if (chatState.activeJobId && jobsById[chatState.activeJobId]) {
      return jobsById[chatState.activeJobId];
    }
    return activeJobsList[0] || null;
  }, [chatState.activeJobId, jobsById, activeJobsList]);

  // Subscribe via SSE (`text/event-stream`) + Polling fallback for any active server job
  useEffect(() => {
    const jobIds = activeJobIdsKey ? activeJobIdsKey.split(',').filter(Boolean) : [];
    if (jobIds.length === 0) return;

    const cleanups: Array<() => void> = [];

    for (const jobId of jobIds) {
      let closed = false;
      let fallbackTimer: ReturnType<typeof setInterval> | null = null;
      let es: EventSource | null = null;

      const handleJobSnapshot = (job: CreationProductionJobRecord) => {
        setJobsById((prev) => ({ ...prev, [job.id]: job }));
        if (TERMINAL_JOB_STATUSES.has(job.status)) {
          void fetchProjectAndJobs({ silent: true });
        }
      };

      const startPollingFallback = () => {
        if (fallbackTimer || closed) return;
        fallbackTimer = setInterval(async () => {
          if (closed) return;
          try {
            const authTok = getAuthToken();
            const res = await fetch(`/api/creation-chat/jobs/${encodeURIComponent(jobId)}`, {
              headers: authTok ? { Authorization: `Bearer ${authTok}` } : undefined,
            });
            if (res.ok) {
              const data = await res.json();
              if (data?.job) {
                handleJobSnapshot(data.job);
                if (TERMINAL_JOB_STATUSES.has(data.job.status) && fallbackTimer) {
                  clearInterval(fallbackTimer);
                  fallbackTimer = null;
                }
              }
            }
          } catch {
            // Keep polling until connectivity returns
          }
        }, 2500);
      };

      if (typeof EventSource !== 'undefined') {
        try {
          es = new EventSource(`/api/creation-chat/jobs/${encodeURIComponent(jobId)}/events`);
          const onMsg = (ev: MessageEvent) => {
            try {
              const data = JSON.parse(ev.data);
              if (data?.job) handleJobSnapshot(data.job);
            } catch { }
          };
          es.addEventListener('snapshot', onMsg as EventListener);
          es.addEventListener('job', onMsg as EventListener);
          es.addEventListener('done', () => {
            if (es) es.close();
            if (fallbackTimer) {
              clearInterval(fallbackTimer);
              fallbackTimer = null;
            }
            void fetchProjectAndJobs({ silent: true });
          });
          es.onerror = () => {
            if (es) {
              es.close();
              es = null;
            }
            startPollingFallback();
          };
        } catch {
          startPollingFallback();
        }
      } else {
        startPollingFallback();
      }

      cleanups.push(() => {
        closed = true;
        if (es) es.close();
        if (fallbackTimer) clearInterval(fallbackTimer);
      });
    }

    return () => {
      for (const fn of cleanups) fn();
    };
  }, [activeJobIdsKey, getAuthToken, fetchProjectAndJobs]);

  // Smart ChatGPT-style auto-scroll (only scrolls if user is already at the bottom!)
  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    isNearBottomRef.current = true;
    setShowScrollToBottom(false);
  }, []);

  const handleContainerScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distFromBottom < 120;
    isNearBottomRef.current = nearBottom;
    setShowScrollToBottom(!nearBottom);
  }, []);

  useEffect(() => {
    if (isAuthLoading || isLoadingProject) return;
    if (!hasInitialScrolledRef.current && scrollContainerRef.current) {
      hasInitialScrolledRef.current = true;
      const raf = requestAnimationFrame(() => scrollToBottom('auto'));
      return () => cancelAnimationFrame(raf);
    }
    if (isNearBottomRef.current) {
      scrollToBottom('smooth');
    }
  }, [
    isAuthLoading,
    isLoadingProject,
    chatState.messages.length,
    primaryActiveJob?.progressPercent,
    primaryActiveJob?.status,
    plan?.planId,
    compiledProject?.compiledAt,
    classicPlan?.planId,
    classicProduction?.builtAt,
    scrollToBottom,
  ]);

  const persistState = useCallback(
    async (
      nextChat: CreationChatState,
      nextPlan: CreativeProductionPlan | null | undefined,
      nextCompiled: CompiledCreativeProject | null | undefined,
      promptStr?: string
    ) => {
      if (!projectId) return;
      setSaveStatus('saving');
      try {
        const mergedBlocks = await persistCreationChatProjectState({
          projectId,
          token: getAuthToken(),
          existingRawBlocksJson: rawBlocksRef.current,
          parsedTimeline: parsedTimelineRef.current,
          creationChat: nextChat,
          activeCreationEngine: nextChat.selectedEngine || 'creative_brain',
          creativeProductionPlan: nextPlan,
          compiledCreativeProject: nextCompiled,
          assetAnalyses: analysesRef.current,
          excludedAssetIds: excludedAssetIdsRef.current,
          generationPrompt: promptStr,
        });
        rawBlocksRef.current = mergedBlocks;
        if (mergedBlocks?.aiMetadata) {
          parsedTimelineRef.current = {
            ...(parsedTimelineRef.current || { items: [], layers: [], layerCount: 2 }),
            aiMetadata: mergedBlocks.aiMetadata,
          };
        }
        setSaveStatus('saved');
      } catch (err: any) {
        console.error('[CreationChatWorkspace] Save error:', err);
        setSaveStatus('error');
        toast.error(err?.message || (isAr ? 'تعذّر حفظ التقدم داخل المشروع' : 'Failed to save progress'));
      }
    },
    [projectId, getAuthToken, isAr]
  );

  // Run upload + genuine stepped media analysis
  const runFileAnalysisPipeline = useCallback(
    async (file: File, tempId: string, placeholder: CreationChatAttachment, preferredRole?: CreationChatAttachmentRole) => {
      const authTok = getAuthToken();
      fileObjectsRef.current.set(tempId, file);

      let latestAtt = placeholder;
      const finalAtt = await processAndAnalyzeChatFile({
        file,
        attachmentId: tempId,
        projectId,
        token: authTok,
        preferredRole,
        initialAttachment: placeholder,
        onUpdate: (patch) => {
          setChatState((prev) => ({
            ...prev,
            attachments: prev.attachments.map((a) => {
              if (a.id !== tempId) return a;
              latestAtt = { ...a, ...patch };
              return latestAtt;
            }),
          }));
        },
        onAnalysisPersisted: (assetId, analysis) => {
          analysesRef.current[assetId] = analysis;
        },
      });

      // Persist finished attachments cleanly into DB so other tabs/devices immediately see them
      if (finalAtt.status === 'ready') {
        if (excludedAssetIdsRef.current.includes(tempId)) {
          const lateExcluded = [finalAtt.id, finalAtt.assetId, finalAtt.url].filter(
            (x): x is string => Boolean(x && !x.startsWith('blob:'))
          );
          excludedAssetIdsRef.current = Array.from(
            new Set([...excludedAssetIdsRef.current, ...lateExcluded])
          );
          setChatState((prev) => {
            void persistState(prev, undefined, undefined);
            return prev;
          });
          return;
        }
        setChatState((prev) => {
          const updatedAtts = prev.attachments.map((a) => (a.id === tempId ? finalAtt : a));
          const updatedState = { ...prev, attachments: updatedAtts };
          void persistState(updatedState, undefined, undefined);
          return updatedState;
        });
      }
    },
    [getAuthToken, projectId, persistState]
  );

  const handleSelectFiles = useCallback(
    async (fileInput: FileList | File[], preferredRole?: CreationChatAttachmentRole) => {
      const files = Array.from(fileInput);
      if (files.length === 0) return;

      const createdPlaceholders: CreationChatAttachment[] = [];

      for (const file of files) {
        const { mediaType, defaultRole } = inferAttachmentCategoryAndRole(
          file.name,
          file.type,
          preferredRole
        );
        const tempId = makeId('att');
        const localObjUrl =
          mediaType === 'image' || mediaType === 'video' || mediaType === 'audio'
            ? URL.createObjectURL(file)
            : '';

        createdPlaceholders.push({
          id: tempId,
          name: file.name,
          url: localObjUrl,
          previewUrl: localObjUrl,
          mimeType: file.type || 'application/octet-stream',
          mediaType,
          role: defaultRole,
          sizeBytes: file.size,
          status: 'uploading',
          analysisStage: 'received',
          createdAt: new Date().toISOString(),
        });
      }

      setChatState((prev) => ({
        ...prev,
        attachments: [...prev.attachments, ...createdPlaceholders],
      }));

      // Process attached files concurrently in clean bounded promises
      await Promise.all(
        files.map((file, idx) =>
          runFileAnalysisPipeline(file, createdPlaceholders[idx].id, createdPlaceholders[idx], preferredRole)
        )
      );
    },
    [runFileAnalysisPipeline]
  );

  const handleRetryAttachment = useCallback(
    async (attachmentId: string) => {
      const file = fileObjectsRef.current.get(attachmentId);
      const current = chatState.attachments.find((a) => a.id === attachmentId);
      if (!file || !current) {
        toast.error(
          isAr
            ? 'يرجى إرفاق الملف مجدداً لإعادة التحليل.'
            : 'Please re-attach the file to retry analysis.'
        );
        return;
      }
      await runFileAnalysisPipeline(file, attachmentId, { ...current, status: 'uploading', errorMessage: undefined });
    },
    [chatState.attachments, runFileAnalysisPipeline, isAr]
  );

  const handleRemoveAttachment = useCallback(
    (attachmentId: string) => {
      fileObjectsRef.current.delete(attachmentId);
      setChatState((prev) => {
        const target = prev.attachments.find((a) => a.id === attachmentId);
        if (target?.previewUrl?.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(target.previewUrl);
          } catch { }
        }
        const removedKeys = [attachmentId, target?.assetId, target?.url].filter(
          (x): x is string => Boolean(x && !x.startsWith('blob:'))
        );
        if (removedKeys.length > 0) {
          excludedAssetIdsRef.current = Array.from(
            new Set([...excludedAssetIdsRef.current, ...removedKeys])
          );
        }
        const nextState = {
          ...prev,
          attachments: prev.attachments.filter((a) => a.id !== attachmentId),
        };
        void persistState(nextState, undefined, undefined);
        return nextState;
      });
    },
    [persistState]
  );

  const handleChangeAttachmentRole = useCallback(
    (attachmentId: string, role: CreationChatAttachmentRole) => {
      setChatState((prev) => {
        const nextState = {
          ...prev,
          attachments: prev.attachments.map((a) => (a.id === attachmentId ? { ...a, role } : a)),
        };
        void persistState(nextState, undefined, undefined);
        return nextState;
      });
    },
    [persistState]
  );

  // ChatGPT-style Ctrl+V Clipboard Paste (handles images & files cleanly while preserving native text paste)
  const handlePastedFilesWithDedupe = useCallback(
    (rawFiles: File[]) => {
      if (rawFiles.length === 0) return;

      const normalized = rawFiles.map((f, idx) => {
        if (f.name && f.name !== 'image.png' && f.name.includes('.')) {
          return f;
        }
        const ext = getFileExtensionFromMime(f.type);
        const generatedName = `pasted-media-${Date.now()}-${idx + 1}.${ext}`;
        return new File([f], f.name && f.name.includes('.') ? f.name : generatedName, {
          type: f.type || 'image/png',
          lastModified: f.lastModified || Date.now(),
        });
      });

      const sig = normalized.map((f) => `${f.type}:${f.size}`).sort().join('|');
      const now = Date.now();
      if (
        lastPasteSignatureRef.current &&
        lastPasteSignatureRef.current.sig === sig &&
        now - lastPasteSignatureRef.current.at < 350
      ) {
        return; // Prevent duplicate attachment from double browser paste dispatches
      }
      lastPasteSignatureRef.current = { sig, at: now };

      toast.success(
        isAr
          ? `تم إرفاق ${normalized.length} ملف من الحافظة`
          : `Attached ${normalized.length} file(s) from clipboard`
      );
      void handleSelectFiles(normalized);
    },
    [handleSelectFiles, isAr]
  );

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const cd = e.clipboardData;
      if (!cd) return;

      const filesFromItems: File[] = [];
      if (cd.items) {
        for (let i = 0; i < cd.items.length; i++) {
          const item = cd.items[i];
          if (item.kind === 'file') {
            const f = item.getAsFile();
            if (f) filesFromItems.push(f);
          }
        }
      }

      const fallbackFiles =
        filesFromItems.length === 0 && cd.files && cd.files.length > 0
          ? Array.from(cd.files)
          : filesFromItems;

      if (fallbackFiles.length === 0) {
        // Pure text clipboard: preserve default native Ctrl+V inside inputs/textareas cleanly
        return;
      }

      e.preventDefault();
      handlePastedFilesWithDedupe(fallbackFiles);
    };

    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handlePastedFilesWithDedupe]);

  const handleClipboardButtonClick = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.read) {
      toast.error(
        isAr
          ? 'قراءة الحافظة المباشرة غير مدعومة هنا — اضغط Ctrl+V للصق الصور مباشرة.'
          : 'Clipboard read button unavailable here — press Ctrl+V directly to paste images.'
      );
      return;
    }

    try {
      const clipItems = await navigator.clipboard.read();
      const extractedFiles: File[] = [];
      for (const item of clipItems) {
        const mediaMime = item.types.find(
          (t) => t.startsWith('image/') || t.startsWith('video/') || t.startsWith('audio/')
        );
        if (mediaMime) {
          const blob = await item.getType(mediaMime);
          const ext = getFileExtensionFromMime(mediaMime);
          extractedFiles.push(
            new File([blob], `pasted-media-${Date.now()}-${extractedFiles.length + 1}.${ext}`, {
              type: mediaMime,
            })
          );
        }
      }

      if (extractedFiles.length === 0) {
        toast.error(
          isAr
            ? 'لا توجد صورة أو ملف وسائط في الحافظة حالياً.'
            : 'No image or media file detected in clipboard right now.'
        );
        return;
      }

      handlePastedFilesWithDedupe(extractedFiles);
    } catch {
      toast.error(
        isAr
          ? 'تم رفض إذن الحافظة من المتصفح — يمكنك استخدام Ctrl+V أو سحب الملف مباشرة.'
          : 'Clipboard permission denied — press Ctrl+V directly or drag files into the chat.'
      );
    }
  }, [handlePastedFilesWithDedupe, isAr]);

  // Aggregate ready attachments across tray + conversation messages so prior uploads stay bound cleanly
  const gatherAllConversationAttachments = useCallback(
    (currentTray: CreationChatAttachment[], messages: CreationChatMessage[]): CreationChatAttachment[] => {
      const byUrl = new Map<string, CreationChatAttachment>();
      for (const m of messages) {
        for (const a of m.attachments || []) {
          if (a.url && a.status === 'ready') byUrl.set(a.url, a);
        }
      }
      for (const a of currentTray) {
        if (a.url && a.status === 'ready') byUrl.set(a.url, a);
      }
      return Array.from(byUrl.values());
    },
    []
  );

  const selectedEngine: CreationAIEngine =
    chatState.selectedEngine === 'classic_director' ? 'classic_director' : 'creative_brain';

  const handleSelectEngine = useCallback(
    (nextEngine: CreationAIEngine) => {
      if (nextEngine === selectedEngine) return;
      setChatState((prev) => {
        const nextState: CreationChatState = {
          ...prev,
          selectedEngine: nextEngine,
        };
        void persistState(nextState, undefined, undefined);
        return nextState;
      });
    },
    [selectedEngine, persistState]
  );

  // Enqueue persistent Creative Analysis Job (Brief OR Storyboard Revision) on Server Worker
  const runCreativeAnalysisJob = useCallback(
    async (briefText: string, isRevision = false, overrideEngine?: CreationAIEngine) => {
      if (analysisSubmitRef.current || isSubmittingJob) return;
      const trimmed = briefText.trim();
      if (trimmed.length < 5) {
        toast.error(
          isAr
            ? 'اكتب وصفاً أو توجيهاً لا يقل عن 5 أحرف.'
            : 'Please enter a description or feedback of at least 5 characters.'
        );
        return;
      }

      const pendingUploads = chatState.attachments.some(
        (a) => a.status === 'uploading' || a.status === 'analyzing'
      );
      if (pendingUploads) {
        toast.error(
          isAr
            ? 'يرجى الانتظار بضع ثوانٍ حتى يكتمل رفع وتحليل الملفات المرفقة.'
            : 'Please wait until attached file uploads & analysis complete.'
        );
        return;
      }

      if (chatState.attachments.some((a) => a.status === 'error')) {
        toast.error(
          isAr
            ? 'أزل الملفات التي فشل تحليلها أو أعد المحاولة قبل الإرسال.'
            : 'Remove or retry failed attachments before sending.'
        );
        return;
      }

      analysisSubmitRef.current = true;
      setIsSubmittingJob(true);
      isNearBottomRef.current = true;

      try {
        const activeEngine: CreationAIEngine = overrideEngine || selectedEngine;
        const trayAtts = chatState.attachments.filter((a) => a.status === 'ready');
        const allAvailableAtts = gatherAllConversationAttachments(trayAtts, chatState.messages);

        const baseBrief = isRevision && chatState.activeBrief?.brief ? chatState.activeBrief.brief : trimmed;
        const { input } = buildCreativeBriefFromChat({
          projectId,
          projectTitle: project?.name,
          briefText: baseBrief,
          attachments: allAvailableAtts,
          durationSec,
          aspectRatio,
          language: contentLang,
          previousPlan: isRevision && activeEngine === 'creative_brain' ? plan : null,
          revisionFeedback: isRevision ? trimmed : undefined,
        });

        const userMsg: CreationChatMessage = {
          id: makeId('msg_u'),
          role: 'user',
          kind: 'brief_submission',
          engine: activeEngine,
          content: trimmed,
          createdAt: new Date().toISOString(),
          attachments: trayAtts.length > 0 ? trayAtts : undefined,
          revisionNote: isRevision ? trimmed : undefined,
        };

        const activeBrief = {
          brief: baseBrief,
          durationSec,
          aspectRatio,
          language: contentLang,
        };

        const { computeStableChatIdempotencyKey } = await import('@/lib/creation-chat/chat-helpers');
        const activeRevPlanId =
          activeEngine === 'classic_director' ? classicPlan?.planId : plan?.planId;
        const stableIdemKey = computeStableChatIdempotencyKey({
          scope: 'plan',
          projectId,
          primaryText: trimmed,
          attachmentKeys: allAvailableAtts.map((a) => a.assetId || a.url || a.id),
          settingsKey: `${activeEngine}|${durationSec}|${aspectRatio}|${contentLang}|${isRevision ? activeRevPlanId || 'rev' : 'init'}`,
          revisionNonce: chatState.messages.filter((m) => m.role === 'user').length,
        });

        const authTok = getAuthToken();
        const res = await fetch('/api/creation-chat/jobs', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(authTok ? { Authorization: `Bearer ${authTok}` } : {}),
          },
          body: JSON.stringify({
            projectId,
            projectTitle: project?.name,
            jobType: 'creative_analysis',
            engine: activeEngine,
            idempotencyKey: stableIdemKey,
            briefInput: input,
            isRevision,
            previousPlan: isRevision && activeEngine === 'creative_brain' ? plan : undefined,
            previousClassicPlan:
              isRevision && activeEngine === 'classic_director' ? classicPlan : undefined,
            revisionFeedback: isRevision ? trimmed : undefined,
            attachments: allAvailableAtts,
            activeBrief,
            userMessage: userMsg,
            assetAnalyses: analysesRef.current,
            uiLocale,
          }),
        });

        const data = await res.json();
        if (!res.ok || !data?.job) {
          throw new Error(data?.error || `Job creation failed (${res.status})`);
        }

        const job = data.job as CreationProductionJobRecord;
        if (!isRevision) setComposerText('');

        setJobsById((prev) => ({ ...prev, [job.id]: job }));
        setChatState((prev) => ({
          ...prev,
          selectedEngine: activeEngine,
          stage: 'analyzing',
          activeJobId: job.id,
          lastJobId: job.id,
          activeBrief,
          draftBrief: undefined,
          attachments: [],
          messages: [...prev.messages, { ...userMsg, jobId: job.id }],
        }));
      } catch (err: any) {
        toast.error(err?.message || (isAr ? 'تعذّر بدء التحليل على الخادم' : 'Failed to enqueue analysis job'));
      } finally {
        analysisSubmitRef.current = false;
        setIsSubmittingJob(false);
      }
    },
    [
      chatState.attachments,
      chatState.messages,
      chatState.activeBrief,
      gatherAllConversationAttachments,
      projectId,
      project?.name,
      durationSec,
      aspectRatio,
      contentLang,
      plan,
      classicPlan,
      selectedEngine,
      getAuthToken,
      uiLocale,
      isAr,
      isSubmittingJob,
    ]
  );

  // Enqueue persistent Server Video Production Job
  const handleApproveAndProduce = useCallback(
    async (overrideEngine?: CreationAIEngine) => {
      const targetEngine: CreationAIEngine = overrideEngine || selectedEngine;
      const activePlanObj = targetEngine === 'classic_director' ? classicPlan : plan;
      if (!activePlanObj || produceSubmitRef.current || isSubmittingJob) return;
      produceSubmitRef.current = true;
      setIsSubmittingJob(true);
      isNearBottomRef.current = true;

      try {
        const allReadyAtts = gatherAllConversationAttachments(chatState.attachments, chatState.messages);
        const { existingResolvedAssets } = prepareAssetsForCreativeBrain(allReadyAtts);
        const { computeStableChatIdempotencyKey } = await import('@/lib/creation-chat/chat-helpers');
        const prodIdemKey = computeStableChatIdempotencyKey({
          scope: 'prod',
          projectId,
          primaryText: String(activePlanObj.planId || 'plan'),
          attachmentKeys: allReadyAtts.map((a) => a.assetId || a.url || a.id),
          settingsKey: `${targetEngine}|${activePlanObj.aspectRatio}|${(activePlanObj as any).totalDurationSec ?? (activePlanObj as any).totalDuration ?? 30}`,
        });

        const approvalMsg: CreationChatMessage = {
          id: makeId('msg_u_approve'),
          role: 'user',
          kind: 'approval_action',
          engine: targetEngine,
          content: isAr
            ? 'أوافق على لوحة القصة، ابدأ تجهيز الوسائط والصوت وبناء الفيديو'
            : 'Approve storyboard and start video production',
          createdAt: new Date().toISOString(),
          planId: activePlanObj.planId,
        };

        const authTok = getAuthToken();
        const res = await fetch('/api/creation-chat/jobs', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(authTok ? { Authorization: `Bearer ${authTok}` } : {}),
          },
          body: JSON.stringify({
            projectId,
            projectTitle: project?.name,
            jobType: 'video_production',
            engine: targetEngine,
            idempotencyKey: prodIdemKey,
            plan: targetEngine === 'creative_brain' ? plan : undefined,
            classicPlan: targetEngine === 'classic_director' ? classicPlan : undefined,
            attachments: allReadyAtts,
            existingResolvedAssets,
            includeStockMedia: true,
            includeSfx: true,
            generateVoiceover: true,
            userMessage: approvalMsg,
            assetAnalyses: analysesRef.current,
            uiLocale,
          }),
        });

        const data = await res.json();
        if (!res.ok || !data?.job) {
          throw new Error(data?.error || `Production job failed (${res.status})`);
        }

        const job = data.job as CreationProductionJobRecord;
        setJobsById((prev) => ({ ...prev, [job.id]: job }));
        setChatState((prev) => ({
          ...prev,
          selectedEngine: targetEngine,
          stage: 'producing',
          activeJobId: job.id,
          lastJobId: job.id,
          approvedPlanId: activePlanObj.planId,
          approvedAt: prev.approvedAt || new Date().toISOString(),
          messages: [...prev.messages, { ...approvalMsg, jobId: job.id }],
        }));
      } catch (err: any) {
        toast.error(err?.message || (isAr ? 'تعذّر بدء عملية الإنتاج' : 'Failed to start production job'));
      } finally {
        produceSubmitRef.current = false;
        setIsSubmittingJob(false);
      }
    },
    [
      selectedEngine,
      plan,
      classicPlan,
      isSubmittingJob,
      chatState.attachments,
      chatState.messages,
      gatherAllConversationAttachments,
      projectId,
      project?.name,
      getAuthToken,
      uiLocale,
      isAr,
    ]
  );

  const handleRetryJob = useCallback(
    async (jobId: string) => {
      setRetryingJobId(jobId);
      try {
        const authTok = getAuthToken();
        const res = await fetch(`/api/creation-chat/jobs/${encodeURIComponent(jobId)}/retry`, {
          method: 'POST',
          headers: authTok ? { Authorization: `Bearer ${authTok}` } : undefined,
        });
        const data = await res.json();
        if (!res.ok || !data?.job) {
          throw new Error(data?.error || (isAr ? 'فشل إعادة المحاولة' : 'Retry failed'));
        }
        setJobsById((prev) => ({ ...prev, [data.job.id]: data.job }));
      } catch (err: any) {
        toast.error(err?.message || (isAr ? 'تعذّرت إعادة تشغيل المهمة' : 'Could not retry job'));
      } finally {
        setRetryingJobId(null);
      }
    },
    [getAuthToken, isAr]
  );

  const handleCancelJob = useCallback(
    async (jobId: string) => {
      setCancellingJobId(jobId);
      try {
        const authTok = getAuthToken();
        const res = await fetch(`/api/creation-chat/jobs/${encodeURIComponent(jobId)}/cancel`, {
          method: 'POST',
          headers: authTok ? { Authorization: `Bearer ${authTok}` } : undefined,
        });
        const data = await res.json();
        if (res.ok && data?.job) {
          setJobsById((prev) => ({ ...prev, [data.job.id]: data.job }));
        }
      } catch (err: any) {
        toast.error(err?.message || (isAr ? 'تعذّر إيقاف المهمة' : 'Failed to stop job'));
      } finally {
        setCancellingJobId(null);
      }
    },
    [getAuthToken, isAr]
  );

  const latestCreativePlanMsgId = useMemo(() => {
    for (let i = chatState.messages.length - 1; i >= 0; i--) {
      const m = chatState.messages[i];
      if (m.kind === 'creative_analysis' && m.engine !== 'classic_director') return m.id;
    }
    return null;
  }, [chatState.messages]);

  const latestClassicPlanMsgId = useMemo(() => {
    for (let i = chatState.messages.length - 1; i >= 0; i--) {
      const m = chatState.messages[i];
      if (m.kind === 'creative_analysis' && m.engine === 'classic_director') return m.id;
    }
    return null;
  }, [chatState.messages]);

  const latestCreativeProdMsgId = useMemo(() => {
    for (let i = chatState.messages.length - 1; i >= 0; i--) {
      const m = chatState.messages[i];
      if (m.kind === 'production_result' && m.engine !== 'classic_director') return m.id;
    }
    return null;
  }, [chatState.messages]);

  const latestClassicProdMsgId = useMemo(() => {
    for (let i = chatState.messages.length - 1; i >= 0; i--) {
      const m = chatState.messages[i];
      if (m.kind === 'production_result' && m.engine === 'classic_director') return m.id;
    }
    return null;
  }, [chatState.messages]);

  // Associate orphaned latest jobId neatly even if message stream hasn't attached it
  const matchedJobIdsInMessages = useMemo(
    () => new Set(chatState.messages.map((m) => m.jobId).filter(Boolean) as string[]),
    [chatState.messages]
  );

  const hasBusyJob = activeJobsList.length > 0 || isSubmittingJob;
  const hasBusyUpload = chatState.attachments.some(
    (a) => a.status === 'uploading' || a.status === 'analyzing'
  );

  if (isAuthLoading || isLoadingProject) {
    return (
      <div
        dir={isAr ? 'rtl' : 'ltr'}
        className="h-[100dvh] w-full bg-[#060A13] text-white flex flex-col items-center justify-center gap-3"
      >
        <Loader2 className="w-8 h-8 animate-spin text-cyan-400" />
        <p className="text-sm text-gray-300">
          {isAr ? 'جاري تحميل محادثة الإنشاء والبيانات المحفوظة...' : 'Loading persistent project chat...'}
        </p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div
        dir={isAr ? 'rtl' : 'ltr'}
        className="h-[100dvh] w-full bg-[#060A13] text-white flex flex-col items-center justify-center gap-4 p-6 text-center"
      >
        <div className="max-w-md p-6 rounded-2xl bg-rose-950/30 border border-rose-500/30 space-y-3">
          <h2 className="text-base font-bold text-rose-200">
            {isAr ? 'تعذّر فتح محادثة المشروع' : 'Unable to open project chat'}
          </h2>
          <p className="text-xs text-rose-100/80" dir="auto">
            {loadError}
          </p>
          <div className="flex items-center justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => void fetchProjectAndJobs({ silent: false })}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold"
            >
              {isAr ? 'إعادة المحاولة' : 'Retry'}
            </button>
            <Link
              href={`/${uiLocale}/projects`}
              className="px-4 py-2 rounded-xl bg-cyan-500 text-slate-950 text-xs font-bold"
            >
              {isAr ? 'العودة للمشاريع' : 'Back to Projects'}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      style={viewportHeightPx ? { height: `${viewportHeightPx}px` } : undefined}
      className="h-[100dvh] w-full bg-[#060A13] text-slate-100 flex flex-col overflow-hidden"
    >
      {/* Compact Slim Fixed Top Bar */}
      <header
        data-testid="creation-chat-header"
        className="shrink-0 z-20 bg-[#080F1D]/95 backdrop-blur-md border-b border-white/10 px-3 sm:px-5 py-2.5"
      >
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link
              href={`/${uiLocale}/projects`}
              className="p-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white transition-colors shrink-0"
              title={isAr ? 'العودة للمشاريع' : 'Back to Projects'}
            >
              {isAr ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
            </Link>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Brain className="w-4 h-4 text-cyan-400 shrink-0" />
                <h1 className="text-xs sm:text-sm font-bold text-white truncate" dir="auto">
                  {project?.name || (isAr ? 'مشروع جديد' : 'Untitled Project')}
                </h1>
                <span className="hidden md:inline-flex text-[10px] font-semibold px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-400/25 shrink-0">
                  {isAr ? 'محادثة الإنشاء' : 'AI Creation Chat'}
                </span>
              </div>

              <div className="text-[10px] text-gray-400 flex items-center gap-2">
                {primaryActiveJob && !TERMINAL_JOB_STATUSES.has(primaryActiveJob.status) ? (
                  <span className="text-cyan-300 inline-flex items-center gap-1">
                    <Server className="w-3 h-3 animate-pulse" />
                    {isAr
                      ? `جاري العمل (${Math.round(primaryActiveJob.progressPercent)}%)`
                      : `Working (${Math.round(primaryActiveJob.progressPercent)}%)`}
                  </span>
                ) : saveStatus === 'saving' ? (
                  <span className="text-cyan-300">{isAr ? 'جاري الحفظ...' : 'Saving...'}</span>
                ) : saveStatus === 'error' ? (
                  <span className="text-rose-300">{isAr ? 'تحذير حفظ' : 'Save warning'}</span>
                ) : (
                  <span className="text-emerald-300/90 inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" />
                    {isAr ? 'محفوظ في المشروع' : 'Saved'}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <Link
              href={`/${uiLocale === 'ar' ? 'en' : 'ar'}/projects/${projectId}/create`}
              className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-gray-200"
            >
              {isAr ? 'EN' : 'عربي'}
            </Link>
          </div>
        </div>
      </header>

      {/* Single Primary Chat Scroll Container (NO nested scrollbars!) */}
      <main
        ref={scrollContainerRef}
        onScroll={handleContainerScroll}
        data-testid="creation-chat-scroll-pane"
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain relative"
      >
        <div className="max-w-3xl mx-auto px-3 sm:px-6 py-5 sm:py-7 space-y-5">
          {/* Natural Conversational Welcome + Starter Prompts (hidden once conversation starts) */}
          {chatState.messages.length === 0 && !plan && !compiledProject && (
            <section className="p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-[#0F1E36]/90 via-[#0A1324]/90 to-[#081A24]/90 border border-cyan-400/20 space-y-3.5">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4 text-cyan-300" />
                </div>
                <div className="space-y-1 min-w-0">
                  <h2 className="text-sm sm:text-base font-bold text-white leading-snug">
                    {isAr
                      ? 'أهلاً بك! صِف فكرة الفيديو وأرفق ملفاتك أو الصق صورة بـ Ctrl+V.'
                      : 'Tell me about your video, attach brand files, or press Ctrl+V to paste images directly.'}
                  </h2>
                  <p className="text-xs text-gray-300 leading-relaxed">
                    {isAr
                      ? 'يحلّل مساعد معجم الشعار والصور والفيديو تلقائياً، ويصمم خطة مشاهد واضحة، ثم ينتج الفيديو في الخلفية حتى إذا غادرت الصفحة.'
                      : 'Muejam AI automatically inspects your logos, photos, and videos, builds an editable storyboard, and continues production in the background even if you leave.'}
                  </p>
                </div>
              </div>

              {chatState.messages.length === 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  {EXAMPLE_PROMPTS.map((ex) => (
                    <button
                      key={ex.id}
                      type="button"
                      onClick={() => setComposerText(isAr ? ex.ar : ex.en)}
                      className="text-start p-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 hover:border-cyan-400/35 transition-all space-y-1"
                    >
                      <div className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
                        <MessageSquarePlus className="w-3.5 h-3.5 shrink-0" />
                        <span>{isAr ? ex.labelAr : ex.labelEn}</span>
                      </div>
                      <p className="text-[11px] text-gray-300 line-clamp-2 leading-relaxed">
                        {isAr ? ex.ar : ex.en}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Conversational Message Stream */}
          <div className="space-y-4">
            {chatState.messages.map((msg) => {
              const isUser = msg.role === 'user';
              const linkedJob = msg.jobId ? jobsById[msg.jobId] : undefined;

              return (
                <div key={msg.id} className="space-y-3">
                  <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`max-w-[92%] sm:max-w-[85%] rounded-2xl px-4 py-3 text-xs sm:text-sm leading-relaxed space-y-2.5 ${msg.kind === 'error'
                          ? 'bg-rose-950/60 border border-rose-500/40 text-rose-200'
                          : isUser
                            ? 'bg-gradient-to-br from-[#0077B6] to-[#023E8A] text-white border border-cyan-300/20 shadow-md'
                            : 'bg-[#0D1829] text-gray-100 border border-white/10'
                        }`}
                    >
                      <p dir="auto" className="whitespace-pre-wrap break-words">
                        {msg.content}
                      </p>

                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {msg.attachments.map((att) => {
                            const safeMediaUrl = resolveChatMediaDisplayUrl(att.url, att.previewUrl);
                            if (att.mediaType === 'image') {
                              return (
                                <SafeMessageImage
                                  key={att.id}
                                  att={att}
                                  onClick={() => setPreviewModalAtt(att)}
                                />
                              );
                            }
                            if (att.mediaType === 'video' && safeMediaUrl) {
                              return (
                                <div
                                  key={att.id}
                                  className="rounded-xl overflow-hidden border border-white/15 bg-black/50 w-44"
                                >
                                  <video
                                    src={safeMediaUrl}
                                    poster={att.mediaMetadata?.thumbnailDataUrl}
                                    controls
                                    playsInline
                                    preload="metadata"
                                    className="w-full h-24 object-cover"
                                  />
                                  <div className="px-2 py-1 text-[10px] text-gray-200 truncate flex items-center gap-1" dir="auto">
                                    <Film className="w-3 h-3 text-emerald-300 shrink-0" />
                                    <span>{att.name}</span>
                                  </div>
                                </div>
                              );
                            }
                            if (att.mediaType === 'audio' && safeMediaUrl) {
                              return (
                                <div
                                  key={att.id}
                                  className="rounded-xl border border-white/15 bg-black/30 p-2 w-56 space-y-1"
                                >
                                  <div className="text-[10px] text-gray-200 truncate" dir="auto">
                                    {att.name}
                                  </div>
                                  <audio controls src={safeMediaUrl} className="w-full h-7" />
                                </div>
                              );
                            }
                            return (
                              <span
                                key={att.id}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-black/25 border border-white/15 text-[11px] text-gray-200"
                              >
                                <FileText className="w-3 h-3 text-sky-300 shrink-0" />
                                <span dir="auto">{att.name}</span>
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Live Expandable Server Job Progress Card right inside Conversation */}
                  {linkedJob &&
                    (!TERMINAL_JOB_STATUSES.has(linkedJob.status) ||
                      linkedJob.status === 'failed' ||
                      linkedJob.id === primaryActiveJob?.id ||
                      linkedJob.id === chatState.lastJobId) && (
                      <ProductionProgressCard
                        uiLocale={uiLocale}
                        job={linkedJob}
                        isRetrying={retryingJobId === linkedJob.id}
                        isCancelling={cancellingJobId === linkedJob.id}
                        onRetry={handleRetryJob}
                        onCancel={handleCancelJob}
                      />
                    )}

                  {/* Inline Friendly Storyboard Proposal Card (Engine-isolated) */}
                  {msg.id === latestCreativePlanMsgId && plan && (
                    <StoryboardApprovalCard
                      uiLocale={uiLocale}
                      engine="creative_brain"
                      plan={plan}
                      isApproved={Boolean(compiledProject && compiledProject.sourcePlanId === plan.planId)}
                      isProducing={hasBusyJob && chatState.stage === 'producing'}
                      isRevising={hasBusyJob && chatState.stage === 'analyzing'}
                      onApproveAndProduce={() => void handleApproveAndProduce('creative_brain')}
                      onRequestChanges={(fb) => void runCreativeAnalysisJob(fb, true, 'creative_brain')}
                    />
                  )}
                  {msg.id === latestClassicPlanMsgId && classicPlan && (
                    <StoryboardApprovalCard
                      uiLocale={uiLocale}
                      engine="classic_director"
                      classicPlan={classicPlan}
                      isApproved={Boolean(
                        classicProduction && classicProduction.planId === classicPlan.planId
                      )}
                      isProducing={hasBusyJob && chatState.stage === 'producing'}
                      isRevising={hasBusyJob && chatState.stage === 'analyzing'}
                      onApproveAndProduce={() => void handleApproveAndProduce('classic_director')}
                      onRequestChanges={(fb) => void runCreativeAnalysisJob(fb, true, 'classic_director')}
                    />
                  )}

                  {/* Inline Remotion Preview + Client Export + Open in Studio Card */}
                  {msg.id === latestCreativeProdMsgId && compiledProject && (
                    <ProductionPreviewCard
                      uiLocale={uiLocale}
                      projectId={projectId}
                      engine="creative_brain"
                      compiledProject={compiledProject}
                    />
                  )}
                  {msg.id === latestClassicProdMsgId && classicProduction && (
                    <ProductionPreviewCard
                      uiLocale={uiLocale}
                      projectId={projectId}
                      engine="classic_director"
                      classicDirectorProduction={classicProduction}
                    />
                  )}
                </div>
              );
            })}

            {/* Show unlinked active/recent server job (e.g., after reopening from another device mid-run) */}
            {primaryActiveJob && !matchedJobIdsInMessages.has(primaryActiveJob.id) && (
              <ProductionProgressCard
                uiLocale={uiLocale}
                job={primaryActiveJob}
                isRetrying={retryingJobId === primaryActiveJob.id}
                isCancelling={cancellingJobId === primaryActiveJob.id}
                onRetry={handleRetryJob}
                onCancel={handleCancelJob}
              />
            )}

            {/* Fallback display if hydrated project had plan/compiledProject without linked chat messages */}
            {!latestCreativePlanMsgId && plan && (
              <StoryboardApprovalCard
                uiLocale={uiLocale}
                engine="creative_brain"
                plan={plan}
                isApproved={Boolean(compiledProject && compiledProject.sourcePlanId === plan.planId)}
                isProducing={hasBusyJob && chatState.stage === 'producing'}
                isRevising={hasBusyJob && chatState.stage === 'analyzing'}
                onApproveAndProduce={() => void handleApproveAndProduce('creative_brain')}
                onRequestChanges={(fb) => void runCreativeAnalysisJob(fb, true, 'creative_brain')}
              />
            )}
            {!latestClassicPlanMsgId && classicPlan && (
              <StoryboardApprovalCard
                uiLocale={uiLocale}
                engine="classic_director"
                classicPlan={classicPlan}
                isApproved={Boolean(
                  classicProduction && classicProduction.planId === classicPlan.planId
                )}
                isProducing={hasBusyJob && chatState.stage === 'producing'}
                isRevising={hasBusyJob && chatState.stage === 'analyzing'}
                onApproveAndProduce={() => void handleApproveAndProduce('classic_director')}
                onRequestChanges={(fb) => void runCreativeAnalysisJob(fb, true, 'classic_director')}
              />
            )}
            {!latestCreativeProdMsgId && compiledProject && (
              <ProductionPreviewCard
                uiLocale={uiLocale}
                projectId={projectId}
                engine="creative_brain"
                compiledProject={compiledProject}
              />
            )}
            {!latestClassicProdMsgId && classicProduction && (
              <ProductionPreviewCard
                uiLocale={uiLocale}
                projectId={projectId}
                engine="classic_director"
                classicDirectorProduction={classicProduction}
              />
            )}
          </div>
        </div>
      </main>

      {/* Jump to Latest Floating Pill (shown ONLY when scrolled up reading older messages) */}
      {showScrollToBottom && (
        <div className="relative z-20 flex justify-center h-0 pointer-events-none">
          <button
            type="button"
            data-testid="jump-to-latest-btn"
            onClick={() => scrollToBottom('smooth')}
            className="pointer-events-auto -translate-y-11 px-3.5 py-1.5 rounded-full bg-[#0F1E36]/95 hover:bg-[#172B4B] border border-cyan-400/40 text-xs font-semibold text-cyan-200 shadow-lg shadow-black/60 flex items-center gap-1.5 transition-all"
          >
            <ArrowDown className="w-3.5 h-3.5" />
            <span>{isAr ? 'العودة لأحدث رسالة' : 'Jump to latest'}</span>
          </button>
        </div>
      )}

      {/* Fixed Responsive Composer Bar (Safe Area & Mobile Keyboard Friendly) */}
      <footer className="relative shrink-0 z-50 bg-[#070E1A]/95 backdrop-blur-md border-t border-white/10 px-3 sm:px-5 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingOver(true);
          }}
          onDragLeave={() => setIsDraggingOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingOver(false);
            if (e.dataTransfer.files?.length) {
              void handleSelectFiles(e.dataTransfer.files);
            }
          }}
          className={`max-w-3xl mx-auto rounded-2xl p-2.5 sm:p-3.5 border transition-colors space-y-2.5 ${isDraggingOver
              ? 'bg-cyan-500/10 border-cyan-400'
              : 'bg-[#0C1628] border-white/10'
            }`}
        >
          {isDraggingOver && (
            <div className="text-xs font-semibold text-cyan-300 flex items-center gap-2">
              <UploadCloud className="w-4 h-4" />
              <span>{isAr ? 'أفلت الملفات هنا لإرفاقها بالمشروع' : 'Drop files here to attach to chat'}</span>
            </div>
          )}

          {/* Attachments Row BEFORE Sending */}
          <AssetAttachmentTray
            uiLocale={uiLocale}
            attachments={chatState.attachments}
            disabled={hasBusyJob}
            onSelectFiles={handleSelectFiles}
            onRemoveAttachment={handleRemoveAttachment}
            onChangeRole={handleChangeAttachmentRole}
            onRetryAttachment={handleRetryAttachment}
            onClipboardPasteClick={handleClipboardButtonClick}
            onPreviewMedia={(att) => setPreviewModalAtt(att)}
          />

          {/* Compact Preferences & AI Engine Row (text-base on touch prevents iOS Safari input zoom) */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-xs">
            <AIEngineSelector
              uiLocale={uiLocale}
              value={selectedEngine}
              disabled={hasBusyJob}
              onChange={handleSelectEngine}
            />

            <select
              value={aspectRatio}
              onChange={(e) => setAspectRatio(e.target.value as CreativeAspectRatio)}
              disabled={hasBusyJob}
              aria-label={isAr ? 'نسبة العرض' : 'Aspect Ratio'}
              className="rounded-lg bg-[#070E1A] border border-white/10 px-2.5 py-1 text-base sm:text-xs text-gray-200 outline-none focus:border-cyan-400"
            >
              <option value="16:9">{isAr ? '16:9 يوتيوب' : '16:9 Landscape'}</option>
              <option value="9:16">{isAr ? '9:16 ريلز' : '9:16 Vertical'}</option>
              <option value="1:1">{isAr ? '1:1 مربع' : '1:1 Square'}</option>
            </select>

            <select
              value={durationSec}
              onChange={(e) => setDurationSec(Number(e.target.value))}
              disabled={hasBusyJob}
              aria-label={isAr ? 'المدة' : 'Duration'}
              className="rounded-lg bg-[#070E1A] border border-white/10 px-2.5 py-1 text-base sm:text-xs text-gray-200 outline-none focus:border-cyan-400"
            >
              {[15, 30, 45, 60].map((d) => (
                <option key={d} value={d}>
                  {d}
                  {isAr ? ' ث' : 's'}
                </option>
              ))}
            </select>

            <select
              value={contentLang}
              onChange={(e) => setContentLang(e.target.value as CreativeLanguage)}
              disabled={hasBusyJob}
              aria-label={isAr ? 'لغة الفيديو' : 'Video Language'}
              className="rounded-lg bg-[#070E1A] border border-white/10 px-2.5 py-1 text-base sm:text-xs text-gray-200 outline-none focus:border-cyan-400"
            >
              <option value="ar">{isAr ? 'محتوى عربي' : 'Arabic Video'}</option>
              <option value="en">{isAr ? 'محتوى إنجليزي' : 'English Video'}</option>
              <option value="bilingual">{isAr ? 'ثنائي اللغة' : 'Bilingual'}</option>
              <option value="auto">{isAr ? 'تلقائي' : 'Auto'}</option>
            </select>
          </div>

          {/* Prompt Composer Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const activeEnginePlan = selectedEngine === 'classic_director' ? classicPlan : plan;
              void runCreativeAnalysisJob(
                composerText,
                Boolean(activeEnginePlan && chatState.stage === 'awaiting_approval')
              );
            }}
            className="flex items-end gap-2"
          >
            <textarea
              data-testid="creation-chat-input"
              rows={2}
              value={composerText}
              disabled={hasBusyJob}
              onChange={(e) => setComposerText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  if (hasBusyJob || hasBusyUpload || isSubmittingJob || analysisSubmitRef.current) return;
                  const activeEnginePlan = selectedEngine === 'classic_director' ? classicPlan : plan;
                  void runCreativeAnalysisJob(
                    composerText,
                    Boolean(activeEnginePlan && chatState.stage === 'awaiting_approval')
                  );
                }
              }}
              placeholder={
                isAr
                  ? 'صِف فكرة الفيديو، أو الصق صورة بـ Ctrl+V، أو اكتب تعديلاتك...'
                  : 'Describe your video idea, press Ctrl+V to paste screenshots, or ask for revisions...'
              }
              className="flex-1 rounded-xl bg-[#070E1A] border border-white/15 focus:border-cyan-400 px-3.5 py-2 text-base sm:text-sm text-white placeholder-gray-500 outline-none resize-none leading-relaxed"
            />
            <button
              type="submit"
              data-testid="creation-chat-submit"
              disabled={!composerText.trim() || hasBusyJob || hasBusyUpload}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#00B4D8] to-blue-600 hover:from-[#00C4EB] hover:to-blue-500 text-white text-xs sm:text-sm font-bold flex items-center gap-2 shrink-0 shadow-lg shadow-cyan-950/50 transition-all disabled:opacity-40"
            >
              {hasBusyJob ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span className="hidden sm:inline">
                {(selectedEngine === 'classic_director' ? classicPlan : plan) &&
                  chatState.stage === 'awaiting_approval'
                  ? isAr
                    ? 'تحديث الخطة'
                    : 'Revise'
                  : isAr
                    ? 'إرسال'
                    : 'Send'}
              </span>
            </button>
          </form>
        </div>
      </footer>

      {/* Lightbox Media Preview Modal */}
      {previewModalAtt && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewModalAtt(null)}
        >
          <div
            className="relative max-w-2xl w-full rounded-2xl bg-[#0A1324] border border-white/15 p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="text-sm font-bold text-white truncate" dir="auto">
                {previewModalAtt.name}
              </div>
              <button
                type="button"
                onClick={() => setPreviewModalAtt(null)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="rounded-xl overflow-hidden bg-black flex items-center justify-center max-h-[65vh]">
              {previewModalAtt.mediaType === 'image' ? (
                <img
                  src={resolveChatMediaDisplayUrl(previewModalAtt.url, previewModalAtt.previewUrl)}
                  alt={previewModalAtt.name}
                  className="max-h-[62vh] object-contain"
                />
              ) : previewModalAtt.mediaType === 'video' ? (
                <video
                  src={resolveChatMediaDisplayUrl(previewModalAtt.url, previewModalAtt.previewUrl)}
                  poster={previewModalAtt.mediaMetadata?.thumbnailDataUrl}
                  controls
                  autoPlay
                  className="max-h-[62vh] w-full object-contain"
                />
              ) : previewModalAtt.mediaType === 'audio' ? (
                <div className="p-8 w-full">
                  <audio
                    controls
                    src={resolveChatMediaDisplayUrl(previewModalAtt.url, previewModalAtt.previewUrl)}
                    className="w-full"
                  />
                </div>
              ) : (
                <div className="p-6 text-xs text-gray-200 whitespace-pre-wrap max-h-[60vh] overflow-y-auto" dir="auto">
                  {previewModalAtt.extractedTextSnippet || previewModalAtt.name}
                </div>
              )}
            </div>
            {(isAr ? previewModalAtt.analysisSummaryAr : previewModalAtt.analysisSummaryEn) && (
              <div className="text-xs text-cyan-200 bg-cyan-500/10 border border-cyan-400/20 rounded-xl p-2.5" dir="auto">
                {isAr ? previewModalAtt.analysisSummaryAr : previewModalAtt.analysisSummaryEn}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default CreationChatWorkspace;
