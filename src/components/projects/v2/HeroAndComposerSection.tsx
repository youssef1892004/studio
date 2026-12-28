'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  FileAudio,
  FileText,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Megaphone,
  Music,
  Paperclip,
  Play,
  Presentation,
  Sparkles,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { uploadFileDirectToWasabi } from '@/lib/direct-upload-client';
import { insertProject } from '@/lib/graphql';
import {
  ALLOWED_CHAT_FILE_ACCEPT,
  inferAttachmentCategoryAndRole,
  resolveChatMediaDisplayUrl,
} from '@/lib/creation-chat/chat-helpers';
import { persistCreationChatProjectState } from '@/lib/creation-chat/project-sync';
import {
  buildInitialDraftChatState,
  deriveProjectTitleFromBrief,
} from '@/lib/creation-chat/landing-helpers';
import type { CreationChatAttachment, Project } from '@/lib/types';

interface LocalDraftAttachment {
  id: string;
  file: File;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  mediaType: CreationChatAttachment['mediaType'];
  role: CreationChatAttachment['role'];
  previewUrl: string;
}

type SubmitPhase = 'idle' | 'creating_project' | 'uploading_assets' | 'preparing_chat';
type DirectorMode = 'ai-director' | 'video-studio';

export interface HeroAndComposerSectionProps {
  locale: 'ar' | 'en';
  userId?: string;
  token?: string | null;
  projectsCount: number;
  maxProjects: number | null;
  focusTrigger?: number;
  onProjectCreated?: (project: Project) => void;
}

const QUICK_IDEAS = [
  {
    id: 'youtube',
    icon: Play,
    labelEn: 'YouTube video',
    labelAr: 'فيديو يوتيوب',
    promptEn: 'Create a high-retention YouTube video about my topic with a strong hook, clear sections, and call to action.',
    promptAr: 'أنشئ فيديو يوتيوب جذاباً بمقدمة قوية وأقسام واضحة وخاتمة مع دعوة لاتخاذ إجراء.',
  },
  {
    id: 'social-ad',
    icon: Megaphone,
    labelEn: 'Social media ad',
    labelAr: 'إعلان سوشيال ميديا',
    promptEn: 'Create a punchy 30-second vertical social media ad showcasing our key benefit and call to action.',
    promptAr: 'اصنع إعلاناً عمودياً سريعاً لمدة 30 ثانية لمنصات التواصل يبرز أهم ميزة وينتهي بدعوة واضحة.',
  },
  {
    id: 'explainer',
    icon: Presentation,
    labelEn: 'Explainer video',
    labelAr: 'فيديو تعريفي',
    promptEn: 'Create a clean animated explainer video that introduces the problem, solution, and how it works in 3 steps.',
    promptAr: 'أنشئ فيديو تعريفياً منظماً يشرح المشكلة والحل وطريقة العمل في 3 خطوات واضحة.',
  },
  {
    id: 'product-promo',
    icon: ImageIcon,
    labelEn: 'Product promotion',
    labelAr: 'ترويج منتج',
    promptEn: 'Turn my product screenshots and highlights into a polished promotional video with clear captions.',
    promptAr: 'حوّل لقطات المنتج وأهم مميزاته إلى فيديو ترويجي احترافي مع كابشن واضح.',
  },
  {
    id: 'from-assets',
    icon: FolderOpen,
    labelEn: 'From my assets',
    labelAr: 'من ملفاتي',
    promptEn: '',
    promptAr: '',
  },
] as const;

export const HeroAndComposerSection: React.FC<HeroAndComposerSectionProps> = ({
  locale,
  userId,
  token,
  projectsCount,
  maxProjects,
  focusTrigger = 0,
  onProjectCreated,
}) => {
  const router = useRouter();
  const isAr = locale === 'ar';
  const DirArrow = isAr ? ArrowLeft : ArrowRight;

  const [brief, setBrief] = useState('');
  const [attachments, setAttachments] = useState<LocalDraftAttachment[]>([]);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitPhase, setSubmitPhase] = useState<SubmitPhase>('idle');
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [directorMode, setDirectorMode] = useState<DirectorMode>('ai-director');
  const [modeMenuOpen, setModeMenuOpen] = useState(false);

  const submittingRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const objectUrlsRef = useRef<Set<string>>(new Set());
  const lastPasteSignatureRef = useRef<{ sig: string; at: number } | null>(null);

  const quotaReached = maxProjects !== null && projectsCount >= maxProjects;

  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  useEffect(() => {
    if (focusTrigger > 0) textareaRef.current?.focus();
  }, [focusTrigger]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 76), 190)}px`;
  }, [brief]);

  useEffect(() => {
    if (!modeMenuOpen) return;
    const onDocClick = () => setModeMenuOpen(false);
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, [modeMenuOpen]);

  const addFiles = useCallback(
    (incomingFiles: File[]) => {
      if (!incomingFiles.length) return;
      const accepted: LocalDraftAttachment[] = [];
      for (const file of incomingFiles) {
        if (!file || file.size <= 0) continue;
        const mimeType =
          file.type ||
          (file.name.toLowerCase().endsWith('.png')
            ? 'image/png'
            : file.name.toLowerCase().endsWith('.jpg') || file.name.toLowerCase().endsWith('.jpeg')
              ? 'image/jpeg'
              : file.name.toLowerCase().endsWith('.mp4')
                ? 'video/mp4'
                : file.name.toLowerCase().endsWith('.mp3')
                  ? 'audio/mpeg'
                  : 'application/octet-stream');
        if (file.size > 120 * 1024 * 1024) {
          toast.error(
            isAr
              ? `الملف "${file.name}" أكبر من الحد المسموح (120MB).`
              : `File "${file.name}" exceeds the 120MB limit.`
          );
          continue;
        }
        const { mediaType, defaultRole } = inferAttachmentCategoryAndRole(file.name, mimeType);
        const previewUrl = URL.createObjectURL(file);
        objectUrlsRef.current.add(previewUrl);
        accepted.push({
          id: `draft_att_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          file,
          fileName: file.name || `asset-${Date.now()}`,
          mimeType,
          sizeBytes: file.size,
          mediaType,
          role: defaultRole,
          previewUrl,
        });
      }
      if (accepted.length > 0) {
        setAttachments((prev) => [...prev, ...accepted].slice(0, 12));
        setValidationError(null);
      }
    },
    [isAr]
  );

  const handleRemoveAttachment = useCallback((id: string) => {
    setAttachments((prev) => {
      const target = prev.find((a) => a.id === id);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
        objectUrlsRef.current.delete(target.previewUrl);
      }
      return prev.filter((a) => a.id !== id);
    });
  }, []);

  const handlePaste = useCallback(
    (e: React.ClipboardEvent<HTMLDivElement>) => {
      const items = Array.from(e.clipboardData?.items || []);
      const filesFromItems: File[] = [];
      for (const item of items) {
        if (item.kind === 'file') {
          const f = item.getAsFile();
          if (f) filesFromItems.push(f);
        }
      }
      const filesList = filesFromItems.length > 0 ? filesFromItems : Array.from(e.clipboardData?.files || []);
      if (filesList.length === 0) return;

      const sig = filesList.map((f) => `${f.name}:${f.size}:${f.type}`).join('|');
      const now = Date.now();
      if (lastPasteSignatureRef.current && lastPasteSignatureRef.current.sig === sig && now - lastPasteSignatureRef.current.at < 500) {
        return;
      }
      lastPasteSignatureRef.current = { sig, at: now };
      addFiles(filesList);
    },
    [addFiles]
  );

  const uploadAttachmentsForProject = async (
    projectId: string,
    drafts: LocalDraftAttachment[],
    authToken: string | null
  ): Promise<{ uploaded: CreationChatAttachment[]; failedNames: string[] }> => {
    const uploaded: CreationChatAttachment[] = [];
    const failedNames: string[] = [];
    for (const draft of drafts) {
      try {
        const data = await uploadFileDirectToWasabi({
          file: draft.file,
          projectId,
          role: draft.role,
          token: authToken,
        });
        if (!data?.url) {
          failedNames.push(draft.fileName);
          continue;
        }
        const canonicalUrl = String(data.url);
        uploaded.push({
          id: String(data.id || draft.id),
          assetId: data.id ? String(data.id) : undefined,
          name: draft.fileName,
          mimeType: String(data.type || draft.mimeType),
          sizeBytes: draft.sizeBytes,
          mediaType: draft.mediaType,
          role: draft.role,
          url: canonicalUrl,
          previewUrl: resolveChatMediaDisplayUrl(canonicalUrl),
          status: 'ready',
          analysisStage: 'ready',
        });
      } catch {
        failedNames.push(draft.fileName);
      }
    }
    return { uploaded, failedNames };
  };

  const handleSubmit = useCallback(async () => {
    if (submittingRef.current) return;

    const trimmed = brief.trim();
    if (trimmed.length < 5) {
      setValidationError(
        isAr
          ? 'يرجى كتابة وصف للفيديو الذي تريد إنشاءه (5 أحرف على الأقل).'
          : 'Please describe the video you want to create (at least 5 characters).'
      );
      textareaRef.current?.focus();
      return;
    }

    if (directorMode === 'video-studio') {
      router.push(`/${locale}/tools/video-studio?brief=${encodeURIComponent(trimmed)}`);
      return;
    }

    if (!userId) {
      toast.error(isAr ? 'يرجى تسجيل الدخول للمتابعة.' : 'Please sign in to continue.');
      router.push(`/${locale}/login`);
      return;
    }

    if (quotaReached) {
      setValidationError(
        isAr
          ? `وصلت إلى حد الخطة الحالية (${maxProjects} مشاريع). قم بالترقية لإضافة مشاريع جديدة.`
          : `You reached your current plan limit (${maxProjects} projects). Upgrade to create more projects.`
      );
      return;
    }

    const authToken = token || (typeof window !== 'undefined' ? localStorage.getItem('token') : null);
    submittingRef.current = true;
    setIsSubmitting(true);
    setSubmitPhase('creating_project');
    setValidationError(null);

    try {
      const title = deriveProjectTitleFromBrief(trimmed, locale);
      const createdProject = await insertProject(title, trimmed, userId);

      let uploadedAttachments: CreationChatAttachment[] = [];
      if (attachments.length > 0) {
        setSubmitPhase('uploading_assets');
        const result = await uploadAttachmentsForProject(createdProject.id, attachments, authToken);
        uploadedAttachments = result.uploaded;
        if (result.failedNames.length > 0) {
          toast.error(
            isAr
              ? `تعذّر رفع بعض الملفات: ${result.failedNames.join('، ')}`
              : `Some files failed to upload: ${result.failedNames.join(', ')}`
          );
        }
      }

      setSubmitPhase('preparing_chat');
      const initialChatState = buildInitialDraftChatState({
        draftBrief: trimmed,
        attachments: uploadedAttachments,
      });
      await persistCreationChatProjectState({
        projectId: createdProject.id,
        token: authToken,
        existingRawBlocksJson: {},
        parsedTimeline: null,
        creationChat: initialChatState,
        generationPrompt: trimmed,
      });

      onProjectCreated?.(createdProject);
      router.push(`/${locale}/projects/${createdProject.id}/create`);
    } catch (err: any) {
      setValidationError(
        err?.message ||
          (isAr ? 'تعذّر إنشاء المشروع. حاول مرة أخرى.' : 'Failed to create project. Please try again.')
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
      setSubmitPhase('idle');
    }
  }, [attachments, brief, directorMode, isAr, locale, maxProjects, onProjectCreated, quotaReached, router, token, userId]);

  const phaseLabel =
    submitPhase === 'creating_project'
      ? isAr
        ? 'جارٍ الإنشاء...'
        : 'Creating...'
      : submitPhase === 'uploading_assets'
        ? isAr
          ? 'جارٍ الرفع...'
          : 'Uploading...'
        : submitPhase === 'preparing_chat'
          ? isAr
            ? 'جارٍ التحضير...'
            : 'Preparing...'
          : '';

  return (
    <section className="relative overflow-visible rounded-3xl" data-testid="dashboard-hero-composer">
      {/* Cinematic Hero Surface with Seamless Right/Left Visual Blend */}
      <div className="relative overflow-hidden rounded-3xl border border-sky-400/15 bg-[#061326] min-h-[300px] sm:min-h-[330px] flex flex-col justify-between p-5 sm:p-8">
        {/* Background generated visual blended smoothly into deep navy */}
        <div
          className={`pointer-events-none absolute inset-y-0 w-full sm:w-[72%] ${
            isAr ? 'left-0 -scale-x-100' : 'right-0'
          }`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/assets/dashboard-hero-visual.jpg"
            alt=""
            className="h-full w-full object-cover object-[center_28%] opacity-90"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#061326] via-[#061326]/55 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#061326] via-[#061326]/15 to-transparent" />
        </div>

        {/* Hero Copy */}
        <div className="relative z-10 max-w-2xl space-y-3 pb-6 sm:pb-8">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/30 bg-[#0A2542]/80 px-3 py-1 text-[11px] font-semibold text-cyan-200 backdrop-blur-sm">
            <Sparkles className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
            <span>
              {isAr ? 'مساحة عمل إنشاء الفيديو بالذكاء الاصطناعي' : 'AI Video Creation Workspace'}
            </span>
          </div>

          <h1 className="text-2xl sm:text-3xl lg:text-[32px] xl:text-[36px] font-extrabold text-white tracking-tight leading-[1.14]">
            {isAr ? (
              <>
                اصنع فيديوهات احترافية
                <br />
                <span className="bg-gradient-to-r from-[#22D3EE] to-[#38BDF8] bg-clip-text text-transparent">
                  بقوة الذكاء الاصطناعي
                </span>
              </>
            ) : (
              <>
                Create professional videos
                <br />
                with the{' '}
                <span className="bg-gradient-to-r from-[#22D3EE] to-[#38BDF8] bg-clip-text text-transparent">
                  power of AI
                </span>
              </>
            )}
          </h1>

          <p className="text-xs sm:text-sm text-slate-300/90 leading-relaxed max-w-md">
            {isAr
              ? 'من الفكرة إلى الفيديو النهائي — سكربت، صوت، مشاهد، مونتاج وأكثر، كل ذلك في مكان واحد.'
              : 'From idea to final video — script, voice, visuals, editing, and more, all in one place.'}
          </p>
        </div>

        {/* Prominent AI Creation Input Card */}
        <div
          onPaste={handlePaste}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingOver(true);
          }}
          onDragLeave={() => setIsDraggingOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingOver(false);
            const dropped = Array.from(e.dataTransfer.files || []);
            if (dropped.length > 0) addFiles(dropped);
          }}
          data-testid="landing-composer-card"
          className={`relative z-20 rounded-2xl border backdrop-blur-xl bg-[#09182E]/88 shadow-[0_14px_40px_rgba(2,10,28,0.65)] p-3.5 sm:p-4 transition-all ${
            isDraggingOver
              ? 'border-cyan-400 ring-2 ring-cyan-400/30'
              : validationError
                ? 'border-rose-500/60 ring-1 ring-rose-500/30'
                : 'border-sky-400/35 focus-within:border-cyan-400/80 focus-within:ring-2 focus-within:ring-cyan-400/20'
          }`}
        >
          {isDraggingOver && (
            <div className="mb-3 rounded-xl border border-dashed border-cyan-400/70 bg-cyan-500/10 py-2.5 px-4 flex items-center justify-center gap-2 text-xs font-semibold text-cyan-200">
              <Upload className="w-4 h-4" />
              <span>{isAr ? 'أفلت الملفات هنا لإرفاقها' : 'Drop files here to attach'}</span>
            </div>
          )}

          {/* Attachments Preview Strip */}
          {attachments.length > 0 && (
            <div
              data-testid="landing-attachments-strip"
              className="flex flex-wrap gap-2 mb-3 pb-3 border-b border-sky-400/15"
            >
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="relative flex items-center gap-2 max-w-[200px] rounded-xl bg-[#0D213B] border border-sky-400/20 p-1.5 pe-6"
                >
                  <div className="w-9 h-9 rounded-lg overflow-hidden bg-slate-900 shrink-0 flex items-center justify-center">
                    {att.mediaType === 'image' ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={att.previewUrl} alt={att.fileName} className="w-full h-full object-cover" />
                    ) : att.mediaType === 'video' ? (
                      <Film className="w-4 h-4 text-cyan-400" />
                    ) : att.mediaType === 'audio' ? (
                      <FileAudio className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <FileText className="w-4 h-4 text-amber-400" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-medium text-white truncate">{att.fileName}</p>
                    <p className="text-[9px] text-slate-400 uppercase">{att.mediaType}</p>
                  </div>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => handleRemoveAttachment(att.id)}
                    aria-label={isAr ? `حذف ${att.fileName}` : `Remove ${att.fileName}`}
                    className="absolute top-1 end-1 w-4 h-4 rounded-full bg-slate-800 hover:bg-rose-500 text-slate-300 hover:text-white flex items-center justify-center"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Textarea Row */}
          <div className="flex items-start gap-3">
            <div className="hidden sm:flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 border border-cyan-400/30 mt-0.5">
              <Sparkles className="w-4 h-4 text-cyan-300" />
            </div>
            <textarea
              ref={textareaRef}
              rows={2}
              value={brief}
              disabled={isSubmitting}
              data-testid="landing-prompt-input"
              onChange={(e) => {
                setBrief(e.target.value);
                if (validationError) setValidationError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void handleSubmit();
                }
              }}
              placeholder={
                isAr
                  ? 'صف الفيديو الذي تريد إنشاءه...'
                  : 'Describe the video you want to create...'
              }
              className="flex-1 min-h-[68px] max-h-[190px] resize-none bg-transparent border-0 text-sm sm:text-[15px] text-white placeholder:text-slate-400/75 focus:outline-none focus:ring-0 py-1 leading-relaxed disabled:opacity-60"
            />
          </div>

          {/* Hidden File Inputs */}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={ALLOWED_CHAT_FILE_ACCEPT}
            data-testid="landing-file-input"
            className="hidden"
            onChange={(e) => {
              const list = e.target.files ? Array.from(e.target.files) : [];
              if (list.length > 0) addFiles(list);
              e.target.value = '';
            }}
          />
          <input
            ref={imageInputRef}
            type="file"
            multiple
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const list = e.target.files ? Array.from(e.target.files) : [];
              if (list.length > 0) addFiles(list);
              e.target.value = '';
            }}
          />
          <input
            ref={videoInputRef}
            type="file"
            multiple
            accept="video/*"
            className="hidden"
            onChange={(e) => {
              const list = e.target.files ? Array.from(e.target.files) : [];
              if (list.length > 0) addFiles(list);
              e.target.value = '';
            }}
          />
          <input
            ref={audioInputRef}
            type="file"
            multiple
            accept="audio/*"
            className="hidden"
            onChange={(e) => {
              const list = e.target.files ? Array.from(e.target.files) : [];
              if (list.length > 0) addFiles(list);
              e.target.value = '';
            }}
          />

          {/* Bottom Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 mt-2 border-t border-sky-400/12">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                disabled={isSubmitting}
                data-testid="landing-attach-btn"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/20 bg-[#0C213D]/90 hover:bg-[#132E52] px-3 py-1.5 text-xs font-medium text-slate-200 transition disabled:opacity-50"
              >
                <Paperclip className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span>{isAr ? 'إرفاق' : 'Attach'}</span>
              </button>

              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => imageInputRef.current?.click()}
                title={isAr ? 'إرفاق صورة' : 'Attach image'}
                className="p-2 rounded-lg text-slate-300 hover:text-cyan-300 hover:bg-[#0E2646] transition disabled:opacity-50"
              >
                <ImageIcon className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => videoInputRef.current?.click()}
                title={isAr ? 'إرفاق فيديو' : 'Attach video'}
                className="p-2 rounded-lg text-slate-300 hover:text-cyan-300 hover:bg-[#0E2646] transition disabled:opacity-50"
              >
                <Video className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => audioInputRef.current?.click()}
                title={isAr ? 'إرفاق صوت' : 'Attach audio'}
                className="p-2 rounded-lg text-slate-300 hover:text-cyan-300 hover:bg-[#0E2646] transition disabled:opacity-50"
              >
                <Music className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2 sm:gap-3">
              {/* Mode selector */}
              <div className="relative" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  onClick={() => setModeMenuOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#0E2646] transition"
                >
                  <Sparkles className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span>
                    {directorMode === 'ai-director'
                      ? isAr
                        ? 'المخرج الذكي'
                        : 'AI Director'
                      : isAr
                        ? 'استوديو الفيديو'
                        : 'Video Studio'}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                </button>
                {modeMenuOpen && (
                  <div
                    dir={isAr ? 'rtl' : 'ltr'}
                    className={`absolute bottom-10 z-30 w-48 rounded-xl border border-sky-400/20 bg-[#08172B] p-1 shadow-2xl ${
                      isAr ? 'left-0' : 'right-0'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setDirectorMode('ai-director');
                        setModeMenuOpen(false);
                      }}
                      className={`w-full text-start rounded-lg px-3 py-2 text-xs transition ${
                        directorMode === 'ai-director'
                          ? 'bg-[#0E4D82] text-white font-semibold'
                          : 'text-slate-300 hover:bg-[#0E2440]'
                      }`}
                    >
                      {isAr ? 'المخرج الذكي' : 'AI Director'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDirectorMode('video-studio');
                        setModeMenuOpen(false);
                      }}
                      className={`w-full text-start rounded-lg px-3 py-2 text-xs transition ${
                        directorMode === 'video-studio'
                          ? 'bg-[#0E4D82] text-white font-semibold'
                          : 'text-slate-300 hover:bg-[#0E2440]'
                      }`}
                    >
                      {isAr ? 'استوديو الفيديو' : 'Video Studio'}
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={isSubmitting}
                data-testid="landing-prompt-submit"
                onClick={() => void handleSubmit()}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] hover:from-[#38BDF8] hover:to-[#3B82F6] px-4 sm:px-6 py-2.5 text-xs sm:text-sm font-bold text-white shadow-[0_6px_22px_rgba(14,165,233,0.35)] transition disabled:opacity-60"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    <span>{phaseLabel}</span>
                  </>
                ) : (
                  <>
                    <span>{isAr ? 'إنشاء الفيديو' : 'Create Video'}</span>
                    <DirArrow className="w-4 h-4 shrink-0" />
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Inline validation or non-dead-end quota message */}
          {(validationError || quotaReached) && (
            <div
              role="alert"
              data-testid={quotaReached ? 'landing-quota-warning' : 'landing-validation-error'}
              className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-100"
            >
              <span>
                {validationError ||
                  (isAr
                    ? `وصلت إلى حد الخطة الحالية (${maxProjects} مشاريع). قم بالترقية لإضافة مشاريع جديدة.`
                    : `Plan limit reached (${maxProjects} projects). Upgrade to create more projects.`)}
              </span>
              {quotaReached && (
                <Link
                  href={`/${locale}/pricing`}
                  className="rounded-lg bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] px-3 py-1 text-[11px] font-bold text-white shrink-0"
                >
                  {isAr ? 'ترقية الخطة' : 'Upgrade'}
                </Link>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Quick Idea Suggestions */}
      <div className="mt-5 space-y-2.5" data-testid="dashboard-quick-ideas">
        <p className="text-xs sm:text-sm font-semibold text-slate-200 px-1">
          {isAr ? 'ابدأ بفكرة سريعة' : 'Start with a quick idea'}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {QUICK_IDEAS.map((idea) => {
            const Icon = idea.icon;
            return (
              <button
                key={idea.id}
                type="button"
                disabled={isSubmitting}
                data-testid={`quick-idea-${idea.id}`}
                onClick={() => {
                  if (idea.id === 'from-assets') {
                    fileInputRef.current?.click();
                    return;
                  }
                  setBrief(isAr ? idea.promptAr : idea.promptEn);
                  setValidationError(null);
                  textareaRef.current?.focus();
                }}
                className="inline-flex items-center gap-2 rounded-full border border-sky-400/18 bg-[#0A1A30]/85 hover:bg-[#102746] hover:border-cyan-400/45 px-3.5 py-2 text-xs font-medium text-slate-200 hover:text-white transition"
              >
                <Icon className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span>{isAr ? idea.labelAr : idea.labelEn}</span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};
