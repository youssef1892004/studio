'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  Brain,
  CheckCircle2,
  ExternalLink,
  Loader2,
  MessageSquarePlus,
  Paperclip,
  Send,
  Sparkles,
  UploadCloud,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { validateCreativeProductionPlan } from '@/lib/creative-brain/validator';
import type { CreativeAspectRatio, CreativeLanguage, CreativeProductionPlan } from '@/lib/creative-brain/types';
import type { CompiledCreativeProject } from '@/lib/creative-brain/compiler/types';
import type {
  AssetVisionAnalysis,
  CreationChatAttachment,
  CreationChatAttachmentRole,
  CreationChatMessage,
  CreationChatState,
  Project,
} from '@/lib/types';
import { isSupportedRasterImageUrl } from '@/lib/director/asset-intelligence-manager';
import {
  buildCreativeBriefFromChat,
  inferAttachmentCategoryAndRole,
  mapAttachmentRoleFromVision,
  prepareAssetsForCreativeBrain,
  readTextSnippetFromFile,
} from '@/lib/creation-chat/chat-helpers';
import {
  hydrateProjectCreationContext,
  persistCreationChatProjectState,
} from '@/lib/creation-chat/project-sync';
import type { LoadedTimeline } from '@/components/studio/studio-page/utils/projectLoading';
import { AssetAttachmentTray } from './AssetAttachmentTray';
import { StoryboardApprovalCard } from './StoryboardApprovalCard';
import { ProductionPreviewCard } from './ProductionPreviewCard';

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

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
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
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const [chatState, setChatState] = useState<CreationChatState>({
    version: '1.0',
    stage: 'collecting_brief',
    attachments: [],
    messages: [],
  });
  const [plan, setPlan] = useState<CreativeProductionPlan | null>(null);
  const [compiledProject, setCompiledProject] = useState<CompiledCreativeProject | null>(null);

  const [composerText, setComposerText] = useState('');
  const [durationSec, setDurationSec] = useState<number>(30);
  const [aspectRatio, setAspectRatio] = useState<CreativeAspectRatio>('16:9');
  const [contentLang, setContentLang] = useState<CreativeLanguage>(isAr ? 'ar' : 'en');

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisStepIndex, setAnalysisStepIndex] = useState(0);
  const [isProducing, setIsProducing] = useState(false);
  const [productionStepIndex, setProductionStepIndex] = useState(0);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  // Redirect cleanly if unauthenticated
  useEffect(() => {
    if (!isAuthLoading && !user) {
      router.push(`/${uiLocale}/login`);
    }
  }, [isAuthLoading, user, router, uiLocale]);

  // Hydrate persistent project state + conversation history + existing assets
  useEffect(() => {
    if (!projectId || !user || (!token && typeof window !== 'undefined' && !localStorage.getItem('token'))) {
      return;
    }

    let cancelled = false;
    setIsLoadingProject(true);
    setLoadError(null);

    hydrateProjectCreationContext(projectId)
      .then((ctx) => {
        if (cancelled) return;
        setProject(ctx.project);
        rawBlocksRef.current = ctx.rawBlocksJson;
        parsedTimelineRef.current = ctx.parsedTimeline;
        analysesRef.current = ctx.assetAnalyses;
        setPlan(ctx.creativeProductionPlan);
        setCompiledProject(ctx.compiledCreativeProject);
        setChatState(ctx.creationChat);

        if (ctx.creationChat.activeBrief) {
          setDurationSec(ctx.creationChat.activeBrief.durationSec || 30);
          setAspectRatio(ctx.creationChat.activeBrief.aspectRatio || '16:9');
          setContentLang(ctx.creationChat.activeBrief.language || (isAr ? 'ar' : 'en'));
        }
      })
      .catch((err: any) => {
        if (cancelled) return;
        setLoadError(err?.message || (isAr ? 'تعذّر تحميل المشروع' : 'Failed to load project'));
      })
      .finally(() => {
        if (!cancelled) setIsLoadingProject(false);
      });

    return () => {
      cancelled = true;
    };
  }, [projectId, user, token, isAr]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chatState.messages.length, isAnalyzing, isProducing]);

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
          token,
          existingRawBlocksJson: rawBlocksRef.current,
          parsedTimeline: parsedTimelineRef.current,
          creationChat: nextChat,
          creativeProductionPlan: nextPlan,
          compiledCreativeProject: nextCompiled,
          assetAnalyses: analysesRef.current,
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
    [projectId, token, isAr]
  );

  // Upload & Vision Analyze attached files
  const handleSelectFiles = useCallback(
    async (fileInput: FileList | File[], preferredRole?: CreationChatAttachmentRole) => {
      const files = Array.from(fileInput);
      if (files.length === 0) return;

      const authTok = token || (typeof window !== 'undefined' ? localStorage.getItem('token') : null);
      const createdPlaceholders: CreationChatAttachment[] = [];

      for (const file of files) {
        const { mediaType, defaultRole } = inferAttachmentCategoryAndRole(
          file.name,
          file.type,
          preferredRole
        );
        const tempId = makeId('att');
        const previewUrl =
          mediaType === 'image' || mediaType === 'video' || mediaType === 'audio'
            ? URL.createObjectURL(file)
            : '';

        createdPlaceholders.push({
          id: tempId,
          name: file.name,
          url: previewUrl,
          mimeType: file.type || 'application/octet-stream',
          mediaType,
          role: defaultRole,
          sizeBytes: file.size,
          status: 'uploading',
          createdAt: new Date().toISOString(),
        });
      }

      setChatState((prev) => ({
        ...prev,
        attachments: [...prev.attachments, ...createdPlaceholders],
      }));

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const placeholder = createdPlaceholders[i];
        const textSnippet =
          placeholder.mediaType === 'reference' ? await readTextSnippetFromFile(file) : undefined;

        try {
          const form = new FormData();
          form.append('file', file);
          form.append('project_id', projectId);

          const uploadRes = await fetch('/api/upload', {
            method: 'POST',
            headers: authTok ? { Authorization: `Bearer ${authTok}` } : undefined,
            body: form,
          });
          const uploadData = await uploadRes.json();
          if (!uploadRes.ok || !uploadData.url) {
            throw new Error(uploadData.error || `Upload HTTP ${uploadRes.status}`);
          }

          if (placeholder.url && placeholder.url.startsWith('blob:')) {
            URL.revokeObjectURL(placeholder.url);
          }

          const persistedId = String(uploadData.id || placeholder.id);
          let finalAtt: CreationChatAttachment = {
            ...placeholder,
            id: persistedId,
            assetId: persistedId,
            url: uploadData.url,
            mimeType: uploadData.type || placeholder.mimeType,
            extractedTextSnippet: textSnippet,
            status:
              placeholder.mediaType === 'image' && isSupportedRasterImageUrl(uploadData.url, file.name)
                ? 'analyzing'
                : 'ready',
          };

          setChatState((prev) => ({
            ...prev,
            attachments: prev.attachments.map((a) => (a.id === placeholder.id ? finalAtt : a)),
          }));

          // Run existing Vision Intelligence automatically on uploaded raster images/logos
          if (finalAtt.status === 'analyzing') {
            try {
              const analyzeRes = await fetch('/api/ai/director/analyze-asset', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  ...(authTok ? { Authorization: `Bearer ${authTok}` } : {}),
                },
                body: JSON.stringify({
                  assetId: persistedId,
                  assetUrl: uploadData.url,
                  assetName: file.name,
                  userRole: finalAtt.role,
                  aspectRatio,
                }),
              });
              const analyzeJson = await analyzeRes.json();
              if (analyzeRes.ok && analyzeJson.assetVisionAnalysis) {
                const vision: AssetVisionAnalysis = analyzeJson.assetVisionAnalysis;
                analysesRef.current = {
                  ...analysesRef.current,
                  [persistedId]: vision,
                };
                finalAtt = {
                  ...finalAtt,
                  analysis: vision,
                  role: mapAttachmentRoleFromVision(vision, finalAtt.role),
                  status: 'ready',
                };
              } else {
                finalAtt = { ...finalAtt, status: 'ready' };
              }
            } catch {
              finalAtt = { ...finalAtt, status: 'ready' };
            }
          }

          setChatState((prev) => {
            const updated: CreationChatState = {
              ...prev,
              attachments: prev.attachments.map((a) =>
                a.id === placeholder.id || a.id === persistedId ? finalAtt : a
              ),
            };
            void persistState(updated, undefined, undefined);
            return updated;
          });
        } catch (err: any) {
          setChatState((prev) => ({
            ...prev,
            attachments: prev.attachments.map((a) =>
              a.id === placeholder.id
                ? { ...a, status: 'error', errorMessage: err?.message || 'Upload error' }
                : a
            ),
          }));
          toast.error(err?.message || (isAr ? `فشل رفع ${file.name}` : `Failed uploading ${file.name}`));
        }
      }
    },
    [token, projectId, aspectRatio, persistState, isAr]
  );

  const handleRemoveAttachment = useCallback(
    (attachmentId: string) => {
      setChatState((prev) => {
        const nextChat: CreationChatState = {
          ...prev,
          attachments: prev.attachments.filter((a) => a.id !== attachmentId),
        };
        void persistState(nextChat, undefined, undefined);
        return nextChat;
      });
    },
    [persistState]
  );

  const handleChangeAttachmentRole = useCallback(
    (attachmentId: string, role: CreationChatAttachmentRole) => {
      setChatState((prev) => {
        const nextChat: CreationChatState = {
          ...prev,
          attachments: prev.attachments.map((a) => (a.id === attachmentId ? { ...a, role } : a)),
        };
        void persistState(nextChat, undefined, undefined);
        return nextChat;
      });
    },
    [persistState]
  );

  // Send brief or revision request -> DeepSeek V4 Pro CreativeBrainService
  const runCreativeAnalysis = useCallback(
    async (rawText: string, isRevision = false) => {
      const trimmed = rawText.trim();
      if (trimmed.length < 5) {
        toast.error(
          isAr
            ? 'يرجى كتابة وصف أو تعديل واضح (5 أحرف على الأقل).'
            : 'Please enter a brief or feedback (at least 5 characters).'
        );
        return;
      }

      const authTok = token || (typeof window !== 'undefined' ? localStorage.getItem('token') : null);
      const baseBriefText =
        isRevision && chatState.activeBrief?.brief ? chatState.activeBrief.brief : trimmed;

      const userMsg: CreationChatMessage = {
        id: makeId('msg_u'),
        role: 'user',
        kind: 'brief_submission',
        content: trimmed,
        createdAt: new Date().toISOString(),
        attachments: chatState.attachments.filter((a) => a.status === 'ready'),
        revisionNote: isRevision ? trimmed : undefined,
      };

      const analyzingChat: CreationChatState = {
        ...chatState,
        stage: 'analyzing',
        activeBrief: {
          brief: baseBriefText,
          durationSec,
          aspectRatio,
          language: contentLang,
          brandName: project?.name,
        },
        messages: [...chatState.messages, userMsg],
      };

      setChatState(analyzingChat);
      if (!isRevision) setComposerText('');
      setIsAnalyzing(true);
      setAnalysisStepIndex(1);

      const stepTimer1 = setTimeout(() => setAnalysisStepIndex(2), 1800);
      const stepTimer2 = setTimeout(() => setAnalysisStepIndex(3), 5000);

      try {
        await persistState(analyzingChat, undefined, undefined, baseBriefText);

        const { input } = buildCreativeBriefFromChat({
          projectId,
          projectTitle: project?.name,
          briefText: baseBriefText,
          attachments: chatState.attachments,
          durationSec,
          aspectRatio,
          language: contentLang,
          previousPlan: isRevision ? plan : null,
          revisionFeedback: isRevision ? trimmed : undefined,
        });

        const res = await fetch('/api/ai/creative-brain/plan', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(authTok ? { Authorization: `Bearer ${authTok}` } : {}),
          },
          body: JSON.stringify(input),
        });

        const data = await res.json();
        if (!res.ok || !data.success || !data.plan) {
          throw new Error(
            data.error ||
              (isAr
                ? 'تعذّر تحليل الفكرة وإعداد خطة الإنتاج.'
                : 'Failed to analyze brief and generate creative plan.')
          );
        }

        const nextPlan: CreativeProductionPlan = data.plan;
        const validation = validateCreativeProductionPlan(nextPlan);
        if (!validation.valid) {
          throw new Error(validation.errors.map((e) => e.message).join('; '));
        }

        const assistantMsg: CreationChatMessage = {
          id: makeId('msg_a'),
          role: 'assistant',
          kind: 'creative_analysis',
          content: isAr
            ? `تم تحليل طلبك${chatState.attachments.length ? ' والأصول المرفقة' : ''} وإعداد خطة قصة مكونة من ${nextPlan.scenes.length} مشاهد (${nextPlan.totalDurationSec} ثانية). راجع لوحة القصة أدناه للموافقة أو طلب أي تعديلات.`
            : `I analyzed your brief${chatState.attachments.length ? ' and attached assets' : ''} and designed a ${nextPlan.scenes.length}-scene storyboard (${nextPlan.totalDurationSec}s). Review the proposal below to approve or request changes.`,
          createdAt: new Date().toISOString(),
          planId: nextPlan.planId,
        };

        const readyForApprovalChat: CreationChatState = {
          ...analyzingChat,
          stage: 'awaiting_approval',
          messages: [...analyzingChat.messages, assistantMsg],
        };

        setPlan(nextPlan);
        setCompiledProject(null);
        setChatState(readyForApprovalChat);
        await persistState(readyForApprovalChat, nextPlan, null, baseBriefText);
      } catch (err: any) {
        const errText =
          err?.message || (isAr ? 'حدث خطأ أثناء التحليل الإبداعي.' : 'Creative analysis error.');
        const errMsg: CreationChatMessage = {
          id: makeId('msg_e'),
          role: 'assistant',
          kind: 'error',
          content: errText,
          createdAt: new Date().toISOString(),
        };
        const recovered: CreationChatState = {
          ...analyzingChat,
          stage: plan ? 'awaiting_approval' : 'collecting_brief',
          messages: [...analyzingChat.messages, errMsg],
        };
        setChatState(recovered);
        await persistState(recovered, undefined, undefined);
      } finally {
        clearTimeout(stepTimer1);
        clearTimeout(stepTimer2);
        setIsAnalyzing(false);
        setAnalysisStepIndex(0);
      }
    },
    [
      chatState,
      durationSec,
      aspectRatio,
      contentLang,
      project,
      projectId,
      token,
      plan,
      persistState,
      isAr,
    ]
  );

  // Approve plan -> Reuse AssetIntelligence + SceneCompiler + AIMotionDirectorEngine
  const handleApproveAndProduce = useCallback(async () => {
    if (!plan || isProducing) return;
    const authTok = token || (typeof window !== 'undefined' ? localStorage.getItem('token') : null);

    const approvalMsg: CreationChatMessage = {
      id: makeId('msg_appr'),
      role: 'user',
      kind: 'approval_action',
      content: isAr
        ? 'تمت الموافقة على الخطة. ابدأ إنتاج الفيديو وتجهيز الوسائط والصوت.'
        : 'Approved the storyboard. Start producing visuals, audio, and video.',
      createdAt: new Date().toISOString(),
      planId: plan.planId,
    };

    const producingChat: CreationChatState = {
      ...chatState,
      stage: 'producing',
      approvedPlanId: plan.planId,
      approvedAt: new Date().toISOString(),
      messages: [...chatState.messages, approvalMsg],
    };

    setChatState(producingChat);
    setIsProducing(true);
    setProductionStepIndex(1);
    const pTimer1 = setTimeout(() => setProductionStepIndex(2), 2500);
    const pTimer2 = setTimeout(() => setProductionStepIndex(3), 6500);

    try {
      await persistState(producingChat, plan, undefined);

      const { existingResolvedAssets } = prepareAssetsForCreativeBrain(chatState.attachments);
      const res = await fetch('/api/ai/creative-brain/resolve-assets', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authTok ? { Authorization: `Bearer ${authTok}` } : {}),
        },
        body: JSON.stringify({
          plan,
          projectId,
          includeStockMedia: true,
          includeSfx: true,
          generateVoiceover: true,
          adjustDurationToVoiceover: true,
          existingResolvedAssets,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success || !data.compiledProject) {
        throw new Error(
          data.error ||
            (isAr ? 'تعذّر تنفيذ مرحلة الإنتاج وتجميع الفيديو.' : 'Failed to produce compiled video.')
        );
      }

      const nextCompiled: CompiledCreativeProject = data.compiledProject;
      const sum = data.resolutionReport?.summary;
      const summaryText = sum
        ? `${sum.realVisualsBound} media • ${sum.voiceoversGenerated} voice • ${sum.sfxBound} SFX`
        : `${nextCompiled.scenes.length} scenes compiled`;

      const resultMsg: CreationChatMessage = {
        id: makeId('msg_res'),
        role: 'assistant',
        kind: 'production_result',
        content: isAr
          ? 'تم إنتاج مشروعك بنجاح! يمكنك معاينة الفيديو أدناه، تصديره بصيغة MP4 مباشرة، أو فتحه في الاستوديو الاحترافي.'
          : 'Your video production is ready! Preview the sequence below, export it directly to MP4, or open the same project in the professional Studio.',
        createdAt: new Date().toISOString(),
        planId: plan.planId,
      };

      const doneChat: CreationChatState = {
        ...producingChat,
        stage: 'ready',
        lastProductionCompletedAt: new Date().toISOString(),
        lastProductionSummary: summaryText,
        messages: [...producingChat.messages, resultMsg],
      };

      setCompiledProject(nextCompiled);
      setChatState(doneChat);
      await persistState(doneChat, plan, nextCompiled);
      toast.success(isAr ? 'اكتمل إنتاج الفيديو!' : 'Video production completed!', { icon: '🎬' });
    } catch (err: any) {
      const errMsg: CreationChatMessage = {
        id: makeId('msg_pe'),
        role: 'assistant',
        kind: 'error',
        content:
          err?.message || (isAr ? 'حدث خطأ أثناء تجهيز الإنتاج.' : 'Production pipeline error.'),
        createdAt: new Date().toISOString(),
      };
      const recovered: CreationChatState = {
        ...producingChat,
        stage: 'awaiting_approval',
        messages: [...producingChat.messages, errMsg],
      };
      setChatState(recovered);
      await persistState(recovered, plan, undefined);
    } finally {
      clearTimeout(pTimer1);
      clearTimeout(pTimer2);
      setIsProducing(false);
      setProductionStepIndex(0);
    }
  }, [plan, isProducing, token, chatState, persistState, projectId, isAr]);

  const latestPlanMessageId = useMemo(() => {
    const rev = [...chatState.messages].reverse();
    return rev.find((m) => m.kind === 'creative_analysis')?.id || null;
  }, [chatState.messages]);

  const latestProductionMessageId = useMemo(() => {
    const rev = [...chatState.messages].reverse();
    return rev.find((m) => m.kind === 'production_result')?.id || null;
  }, [chatState.messages]);

  if (isAuthLoading || isLoadingProject) {
    return (
      <div
        dir={isAr ? 'rtl' : 'ltr'}
        className="min-h-screen bg-[#060A13] text-white flex flex-col items-center justify-center gap-3 p-6"
      >
        <Loader2 className="w-8 h-8 text-cyan-400 animate-spin" />
        <p className="text-sm text-gray-300">
          {isAr ? 'جاري فتح مساحة الإنشاء بالذكاء الاصطناعي...' : 'Loading AI Creation Workspace...'}
        </p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div
        dir={isAr ? 'rtl' : 'ltr'}
        className="min-h-screen bg-[#060A13] text-white flex flex-col items-center justify-center gap-4 p-6 text-center"
      >
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 max-w-md space-y-2">
          <div className="font-bold text-rose-200">{isAr ? 'تعذّر تحميل المشروع' : 'Could Not Load Project'}</div>
          <p className="text-xs text-rose-300/90">{loadError}</p>
        </div>
        <Link
          href={`/${uiLocale}/projects`}
          className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white"
        >
          {isAr ? 'العودة إلى المشاريع' : 'Back to Projects'}
        </Link>
      </div>
    );
  }

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className="min-h-screen bg-[#060A13] text-slate-100 flex flex-col font-sans"
    >
      {/* Top Workspace Header */}
      <header className="sticky top-0 z-30 bg-[#080F1D]/95 backdrop-blur-md border-b border-white/10 px-4 sm:px-6 py-3">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href={`/${uiLocale}/projects`}
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white transition-colors shrink-0"
              title={isAr ? 'العودة للمشاريع' : 'Back to Projects'}
            >
              {isAr ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
            </Link>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Brain className="w-4 h-4 text-cyan-400 shrink-0" />
                <h1 className="text-sm sm:text-base font-bold text-white truncate">
                  {project?.name || (isAr ? 'مشروع جديد' : 'Untitled Project')}
                </h1>
                <span className="hidden sm:inline-flex text-[10px] font-semibold px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-400/25">
                  {isAr ? 'الإنشاء بالمحادثة' : 'AI Creation Chat'}
                </span>
              </div>
              <div className="text-[11px] text-gray-400 flex items-center gap-2">
                {saveStatus === 'saving' && (
                  <span className="text-cyan-300">{isAr ? 'جاري الحفظ...' : 'Saving...'}</span>
                )}
                {saveStatus === 'saved' && (
                  <span className="text-emerald-300 inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" />
                    {isAr ? 'محفوظ داخل المشروع' : 'Saved to project'}
                  </span>
                )}
                {saveStatus === 'error' && (
                  <span className="text-rose-300">{isAr ? 'خطأ في الحفظ' : 'Save warning'}</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              href={`/${uiLocale === 'ar' ? 'en' : 'ar'}/projects/${projectId}/create`}
              className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-gray-300"
            >
              {isAr ? 'EN' : 'عربي'}
            </Link>
            <Link
              href={`/${uiLocale}/studio/${projectId}?tool=ai_director&mode=creative_brain`}
              data-testid="header-open-studio-link"
              className="px-3.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5 text-cyan-400" />
              <span>{isAr ? 'فتح في الاستوديو' : 'Open in Studio'}</span>
            </Link>
          </div>
        </div>
      </header>

      {/* Main Conversational Stream */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6 pb-8">
        {/* Welcome Banner */}
        <section className="p-5 sm:p-6 rounded-2xl bg-gradient-to-br from-[#0F1E36] via-[#0A1324] to-[#081A24] border border-cyan-400/20 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-cyan-300" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base sm:text-lg font-bold text-white">
                {isAr
                  ? 'مرحباً! صِف الفيديو الذي تريد إنشاءه وسيتولى الاستوديو الذكي التخطيط والإنتاج.'
                  : 'Tell me about the video you want to create, attach your brand assets, and I will plan and produce it for you.'}
              </h2>
              <p className="text-xs sm:text-sm text-gray-300 leading-relaxed">
                {isAr
                  ? 'يمكنك إرفاق الشعار، الصور، مقاطع الفيديو، الصوتيات، أو ملفات مرجعية. سنحلّل كل شيء ونعرض لك لوحة القصة للموافقة قبل إنتاج الفيديو ومعاينته.'
                  : 'Attach logos, product shots, videos, voice recordings, or reference docs. I will analyze everything, propose a visual storyboard for your approval, and build the final video ready for preview and Studio refinement.'}
              </p>
            </div>
          </div>

          {/* Starter Example Prompts (shown cleanly when chat is fresh or anytime user wants inspiration) */}
          {chatState.messages.length === 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              {EXAMPLE_PROMPTS.map((ex) => (
                <button
                  key={ex.id}
                  type="button"
                  onClick={() => setComposerText(isAr ? ex.ar : ex.en)}
                  className="text-start p-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 hover:border-cyan-400/35 transition-all space-y-1"
                >
                  <div className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
                    <MessageSquarePlus className="w-3.5 h-3.5" />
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

        {/* Conversation History */}
        <div className="space-y-4">
          {chatState.messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <div key={msg.id} className="space-y-3">
                <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-3xl rounded-2xl px-4 py-3 text-xs sm:text-sm leading-relaxed space-y-2 ${
                      msg.kind === 'error'
                        ? 'bg-rose-950/60 border border-rose-500/40 text-rose-200'
                        : isUser
                          ? 'bg-gradient-to-br from-[#0077B6] to-[#023E8A] text-white border border-cyan-300/20 shadow-md'
                          : 'bg-[#0D1829] text-gray-100 border border-white/10'
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {msg.attachments.map((att) => (
                          <span
                            key={att.id}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/25 border border-white/15 text-[10px] text-gray-200"
                          >
                            <Paperclip className="w-2.5 h-2.5" />
                            <span>{att.name}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Inline Storyboard Proposal Card aligned with the latest creative_analysis message */}
                {msg.id === latestPlanMessageId && plan && (
                  <StoryboardApprovalCard
                    uiLocale={uiLocale}
                    plan={plan}
                    isApproved={Boolean(compiledProject && compiledProject.sourcePlanId === plan.planId)}
                    isProducing={isProducing}
                    isRevising={isAnalyzing}
                    onApproveAndProduce={handleApproveAndProduce}
                    onRequestChanges={(fb) => runCreativeAnalysis(fb, true)}
                  />
                )}

                {/* Inline Remotion Preview + Export + Open in Studio Card */}
                {msg.id === latestProductionMessageId && compiledProject && (
                  <ProductionPreviewCard
                    uiLocale={uiLocale}
                    projectId={projectId}
                    compiledProject={compiledProject}
                  />
                )}
              </div>
            );
          })}

          {/* Fallback display if hydrated project had plan/compiledProject created directly in Studio without chat message */}
          {!latestPlanMessageId && plan && (
            <StoryboardApprovalCard
              uiLocale={uiLocale}
              plan={plan}
              isApproved={Boolean(compiledProject && compiledProject.sourcePlanId === plan.planId)}
              isProducing={isProducing}
              isRevising={isAnalyzing}
              onApproveAndProduce={handleApproveAndProduce}
              onRequestChanges={(fb) => runCreativeAnalysis(fb, true)}
            />
          )}
          {!latestProductionMessageId && compiledProject && (
            <ProductionPreviewCard
              uiLocale={uiLocale}
              projectId={projectId}
              compiledProject={compiledProject}
            />
          )}

          {/* Visible Analysis Progress Card */}
          {isAnalyzing && (
            <div className="p-4 rounded-2xl bg-[#0D1829] border border-cyan-400/30 space-y-2.5 max-w-xl">
              <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-cyan-200">
                <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
                <span>
                  {isAr ? 'يعمل المخرج الإبداعي على تحليل مشروعك...' : 'AI Creative Brain is designing your storyboard...'}
                </span>
              </div>
              <div className="space-y-1 text-xs text-gray-300">
                <div className={analysisStepIndex >= 1 ? 'text-cyan-300 font-medium' : 'text-gray-500'}>
                  1. {isAr ? 'قراءة الفكرة وتحليل أصول العلامة التجارية' : 'Analyzing brief and attached brand visuals'}
                </div>
                <div className={analysisStepIndex >= 2 ? 'text-cyan-300 font-medium' : 'text-gray-500'}>
                  2. {isAr ? 'ابتكار الرؤية البصرية وتوزيع المشاهد (DeepSeek V4 Pro)' : 'Devising narrative arc & visual direction (DeepSeek V4 Pro)'}
                </div>
                <div className={analysisStepIndex >= 3 ? 'text-cyan-300 font-medium' : 'text-gray-500'}>
                  3. {isAr ? 'تجهيز لوحة القصة وتحديد الوسائط المطلوبة' : 'Assembling scenes, narration, and asset plan'}
                </div>
              </div>
            </div>
          )}

          {/* Visible Production Progress Card */}
          {isProducing && (
            <div className="p-4 rounded-2xl bg-[#0B1726] border border-emerald-400/30 space-y-2.5 max-w-xl">
              <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-emerald-200">
                <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                <span>{isAr ? 'جارٍ إنتاج الفيديو وتجهيز المعاينة...' : 'Producing media, voiceover, and motion sequence...'}</span>
              </div>
              <div className="space-y-1 text-xs text-gray-300">
                <div className={productionStepIndex >= 1 ? 'text-emerald-300 font-medium' : 'text-gray-500'}>
                  1. {isAr ? 'مطابقة أصولك واختيار أفضل اللقطات البصرية' : 'Binding your uploads & selecting top visual media'}
                </div>
                <div className={productionStepIndex >= 2 ? 'text-emerald-300 font-medium' : 'text-gray-500'}>
                  2. {isAr ? 'توليد التعليق الصوتي وتنسيق المؤثرات الصوتية' : 'Synthesizing narration & aligning sound effects'}
                </div>
                <div className={productionStepIndex >= 3 ? 'text-emerald-300 font-medium' : 'text-gray-500'}>
                  3. {isAr ? 'ترجمة الحركة الإخراجية وبناء معاينة Remotion' : 'Compiling cinematic motion & Remotion video preview'}
                </div>
              </div>
            </div>
          )}

          <div ref={chatEndRef} />
        </div>
      </main>

      {/* Sticky Bottom Composer + Attachment Tray */}
      <footer className="sticky bottom-0 z-20 bg-[#070E1A]/95 backdrop-blur-md border-t border-white/10 px-4 sm:px-6 py-3.5">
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
          className={`max-w-5xl mx-auto rounded-2xl p-3 sm:p-4 border transition-colors space-y-3 ${
            isDraggingOver
              ? 'bg-cyan-500/10 border-cyan-400'
              : 'bg-[#0C1628] border-white/10'
          }`}
        >
          {isDraggingOver && (
            <div className="text-xs font-semibold text-cyan-300 flex items-center gap-2">
              <UploadCloud className="w-4 h-4" />
              <span>{isAr ? 'أفلت الملفات هنا لإرفاقها بالمشروع' : 'Drop files here to attach to project'}</span>
            </div>
          )}

          {/* Attachments Row */}
          <AssetAttachmentTray
            uiLocale={uiLocale}
            attachments={chatState.attachments}
            disabled={isAnalyzing || isProducing}
            onSelectFiles={handleSelectFiles}
            onRemoveAttachment={handleRemoveAttachment}
            onChangeRole={handleChangeAttachmentRole}
          />

          {/* Compact Preferences + Brief Textarea */}
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <select
              value={aspectRatio}
              onChange={(e) => setAspectRatio(e.target.value as CreativeAspectRatio)}
              disabled={isAnalyzing || isProducing}
              aria-label={isAr ? 'نسبة العرض' : 'Aspect Ratio'}
              className="rounded-lg bg-[#070E1A] border border-white/10 px-2.5 py-1 text-gray-200 outline-none focus:border-cyan-400"
            >
              <option value="16:9">16:9 {isAr ? 'عريض' : 'Landscape'}</option>
              <option value="9:16">9:16 {isAr ? 'طولي ريلز' : 'Vertical'}</option>
              <option value="1:1">1:1 {isAr ? 'مربع' : 'Square'}</option>
            </select>

            <select
              value={durationSec}
              onChange={(e) => setDurationSec(Number(e.target.value))}
              disabled={isAnalyzing || isProducing}
              aria-label={isAr ? 'المدة' : 'Duration'}
              className="rounded-lg bg-[#070E1A] border border-white/10 px-2.5 py-1 text-gray-200 outline-none focus:border-cyan-400"
            >
              {[15, 30, 45, 60].map((d) => (
                <option key={d} value={d}>
                  {d}s
                </option>
              ))}
            </select>

            <select
              value={contentLang}
              onChange={(e) => setContentLang(e.target.value as CreativeLanguage)}
              disabled={isAnalyzing || isProducing}
              aria-label={isAr ? 'لغة الفيديو' : 'Video Language'}
              className="rounded-lg bg-[#070E1A] border border-white/10 px-2.5 py-1 text-gray-200 outline-none focus:border-cyan-400"
            >
              <option value="ar">{isAr ? 'محتوى عربي' : 'Arabic Video'}</option>
              <option value="en">{isAr ? 'محتوى إنجليزي' : 'English Video'}</option>
              <option value="bilingual">{isAr ? 'ثنائي اللغة' : 'Bilingual'}</option>
              <option value="auto">{isAr ? 'تلقائي' : 'Auto'}</option>
            </select>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runCreativeAnalysis(
                composerText,
                Boolean(plan && chatState.stage === 'awaiting_approval')
              );
            }}
            className="flex items-end gap-2"
          >
            <textarea
              data-testid="creation-chat-input"
              rows={2}
              value={composerText}
              disabled={isAnalyzing || isProducing}
              onChange={(e) => setComposerText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void runCreativeAnalysis(
                    composerText,
                    Boolean(plan && chatState.stage === 'awaiting_approval')
                  );
                }
              }}
              placeholder={
                isAr
                  ? 'صِف فكرة الفيديو، الجمهور المستهدف، والرسالة الرئيسية...'
                  : 'Describe your video idea, target audience, and key message...'
              }
              className="flex-1 rounded-xl bg-[#070E1A] border border-white/15 focus:border-cyan-400 px-3.5 py-2.5 text-xs sm:text-sm text-white placeholder-gray-500 outline-none resize-none"
            />
            <button
              type="submit"
              data-testid="creation-chat-submit"
              disabled={!composerText.trim() || isAnalyzing || isProducing}
              className="px-4 py-3 rounded-xl bg-gradient-to-r from-[#00B4D8] to-blue-600 hover:from-[#00C4EB] hover:to-blue-500 text-white text-xs sm:text-sm font-bold flex items-center gap-2 shrink-0 shadow-lg shadow-cyan-950/50 transition-all disabled:opacity-40"
            >
              {isAnalyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span className="hidden sm:inline">{isAr ? 'تحليل وتخطيط' : 'Plan Video'}</span>
            </button>
          </form>
        </div>
      </footer>
    </div>
  );
};

export default CreationChatWorkspace;
