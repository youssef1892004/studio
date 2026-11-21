'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import {
  ArrowLeft,
  ArrowRight,
  FileAudio,
  FileText,
  Film,
  Loader2,
  Paperclip,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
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

export interface LandingPromptComposerProps {
  locale: 'ar' | 'en' | string;
  userId?: string;
  token?: string | null;
  projectsCount: number;
  maxProjects?: number;
  focusTrigger?: number;
  onProjectCreated?: (project: Project) => void;
}

type SubmitPhase = 'idle' | 'creating_project' | 'uploading_assets' | 'preparing_chat';

const EXAMPLE_PROMPTS = {
  en: [
    'Create a cinematic advertisement for my brand.',
    'Turn my product photos into a promotional video.',
    'Create an animated explainer video.',
    'Make a professional social media video.',
  ],
  ar: [
    'أنشئ إعلاناً سينمائياً لعلامتي التجارية.',
    'حوّل صور منتجاتي إلى فيديو ترويجي احترافي.',
    'أنشئ فيديو تعريفي بتقنية الموشن جرافيك.',
    'اصنع فيديو احترافي لمنصات التواصل الاجتماعي.',
  ],
} as const;

export function LandingPromptComposer({
  locale,
  userId,
  token,
  projectsCount,
  maxProjects = 3,
  focusTrigger = 0,
  onProjectCreated,
}: LandingPromptComposerProps) {
  const router = useRouter();
  const uiLocale: 'ar' | 'en' = locale === 'en' ? 'en' : 'ar';
  const isAr = uiLocale === 'ar';

  const [brief, setBrief] = useState('');
  const [attachments, setAttachments] = useState<LocalDraftAttachment[]>([]);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitPhase, setSubmitPhase] = useState<SubmitPhase>('idle');
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  const submittingRef = useRef<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const objectUrlsRef = useRef<Set<string>>(new Set());
  const lastPasteSignatureRef = useRef<{ sig: string; at: number } | null>(null);

  const quotaReached = projectsCount >= maxProjects;

  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  useEffect(() => {
    if (focusTrigger > 0) {
      textareaRef.current?.focus();
    }
  }, [focusTrigger]);

  // Auto-resize multiline textarea gently up to a comfortable max height
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 84), 220)}px`;
  }, [brief]);

  const addFiles = useCallback(
    (incoming: File[]) => {
      if (!incoming || incoming.length === 0) return;

      const added: LocalDraftAttachment[] = [];
      for (let i = 0; i < incoming.length; i++) {
        const file = incoming[i];
        const mimeType = file.type || 'application/octet-stream';
        const { mediaType, defaultRole } = inferAttachmentCategoryAndRole(file.name, mimeType);
        const objectUrl = URL.createObjectURL(file);
        objectUrlsRef.current.add(objectUrl);

        added.push({
          id: `draft_att_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 7)}`,
          file,
          fileName: file.name || `attachment-${i + 1}`,
          mimeType,
          sizeBytes: file.size,
          mediaType,
          role: defaultRole,
          previewUrl: objectUrl,
        });
      }

      if (added.length > 0) {
        setAttachments((prev) => [...prev, ...added]);
        setValidationError(null);
      }
    },
    []
  );

  const addPastedFilesWithDedupe = useCallback(
    (rawFiles: File[]) => {
      if (rawFiles.length === 0) return;
      const normalized = rawFiles.map((file, idx) => {
        if (file.name && file.name.includes('.')) return file;
        const ext = (file.type?.split('/')[1] || 'png').replace('jpeg', 'jpg');
        return new File([file], `pasted-${Date.now()}-${idx + 1}.${ext}`, {
          type: file.type || 'image/png',
          lastModified: file.lastModified || Date.now(),
        });
      });

      const sig = normalized.map((f) => `${f.type}:${f.size}`).sort().join('|');
      const now = Date.now();
      if (
        lastPasteSignatureRef.current &&
        lastPasteSignatureRef.current.sig === sig &&
        now - lastPasteSignatureRef.current.at < 350
      ) {
        return;
      }
      lastPasteSignatureRef.current = { sig, at: now };

      toast.success(
        isAr
          ? `تم إرفاق ${normalized.length} ملف من الحافظة`
          : `Attached ${normalized.length} file(s) from clipboard`
      );
      addFiles(normalized);
    },
    [addFiles, isAr]
  );

  const handleRemoveAttachment = useCallback((id: string) => {
    setAttachments((prev) => {
      const target = prev.find((a) => a.id === id);
      if (target?.previewUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(target.previewUrl);
        objectUrlsRef.current.delete(target.previewUrl);
      }
      return prev.filter((a) => a.id !== id);
    });
  }, []);

  const handlePaste = useCallback(
    (e: React.ClipboardEvent) => {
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

      const files =
        filesFromItems.length === 0 && cd.files && cd.files.length > 0
          ? Array.from(cd.files)
          : filesFromItems;

      if (files.length === 0) return;
      e.preventDefault();
      addPastedFilesWithDedupe(files);
    },
    [addPastedFilesWithDedupe]
  );

  const uploadAttachmentsForProject = async (
    projectId: string,
    drafts: LocalDraftAttachment[],
    authToken: string | null | undefined
  ): Promise<{ uploaded: CreationChatAttachment[]; failedCount: number }> => {
    const uploaded: CreationChatAttachment[] = [];
    let failedCount = 0;

    for (const draft of drafts) {
      try {
        const formData = new FormData();
        formData.append('file', draft.file);
        formData.append('project_id', projectId);

        const res = await fetch('/api/upload', {
          method: 'POST',
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
          body: formData,
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.url) {
          failedCount++;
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
        failedCount++;
      }
    }

    return { uploaded, failedCount };
  };

  const handleSubmit = useCallback(async () => {
    if (submittingRef.current) return;

    const trimmed = brief.trim();
    if (trimmed.length < 5) {
      const msg = isAr
        ? 'يرجى كتابة وصف للفيديو الذي تريد إنشاءه (5 أحرف على الأقل).'
        : 'Please describe the video you want to create (at least 5 characters).';
      setValidationError(msg);
      textareaRef.current?.focus();
      return;
    }

    if (!userId) {
      toast.error(isAr ? 'يرجى تسجيل الدخول للمتابعة.' : 'Please sign in to continue.');
      router.push(`/${uiLocale}/login`);
      return;
    }

    if (quotaReached) {
      const msg = isAr
        ? `لقد وصلت للحد الأقصى (${maxProjects} مشاريع). يرجى حذف مشروع قديم للمتابعة.`
        : `You reached the maximum limit (${maxProjects} projects). Please delete an existing project to continue.`;
      setValidationError(msg);
      toast.error(msg);
      return;
    }

    const authToken =
      token || (typeof window !== 'undefined' ? localStorage.getItem('token') : null);

    submittingRef.current = true;
    setIsSubmitting(true);
    setSubmitPhase('creating_project');
    setValidationError(null);

    try {
      const title = deriveProjectTitleFromBrief(trimmed, uiLocale);
      const createdProject = await insertProject(title, trimmed, userId);

      let uploadedAttachments: CreationChatAttachment[] = [];
      if (attachments.length > 0) {
        setSubmitPhase('uploading_assets');
        const result = await uploadAttachmentsForProject(
          createdProject.id,
          attachments,
          authToken
        );
        uploadedAttachments = result.uploaded;
        if (result.failedCount > 0) {
          toast.error(
            isAr
              ? `تعذّر رفع ${result.failedCount} من الملفات المرفقة، يمكنك إعادة رفعها داخل المحادثة.`
              : `${result.failedCount} attachment(s) failed to upload; you can retry inside the chat.`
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
      router.push(`/${uiLocale}/projects/${createdProject.id}/create`);
    } catch (err: any) {
      submittingRef.current = false;
      setIsSubmitting(false);
      setSubmitPhase('idle');
      const errMsg =
        err?.message ||
        (isAr
          ? 'تعذّر إنشاء المشروع. حاول مرة أخرى.'
          : 'Failed to create project. Please try again.');
      setValidationError(errMsg);
      toast.error(errMsg);
    }
  }, [
    brief,
    isAr,
    userId,
    router,
    uiLocale,
    quotaReached,
    maxProjects,
    token,
    attachments,
    onProjectCreated,
  ]);

  const phaseLabel =
    submitPhase === 'creating_project'
      ? isAr
        ? 'جاري إنشاء المشروع...'
        : 'Creating project...'
      : submitPhase === 'uploading_assets'
        ? isAr
          ? 'جاري رفع الملفات...'
          : 'Uploading files...'
        : isAr
          ? 'جاري فتح محادثة الإنشاء...'
          : 'Opening AI chat...';

  const exampleList = isAr ? EXAMPLE_PROMPTS.ar : EXAMPLE_PROMPTS.en;

  return (
    <section
      dir={isAr ? 'rtl' : 'ltr'}
      data-testid="landing-prompt-section"
      className="w-full max-w-3xl mx-auto pt-4 pb-8 sm:pt-8 sm:pb-12"
    >
      {/* Centered Hero Copy */}
      <div className="text-center mb-6 sm:mb-8 px-1">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/25 text-cyan-300 text-xs font-semibold mb-3.5">
          <Sparkles className="w-3.5 h-3.5" />
          <span>{isAr ? 'استوديو الإنشاء بالذكاء الاصطناعي' : 'AI Video Creation Workspace'}</span>
        </div>

        <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white leading-tight mb-3">
          {isAr ? 'ماذا تريد أن تصنع اليوم؟' : 'What would you like to create today?'}
        </h1>

        <p className="text-sm sm:text-base text-slate-300 max-w-2xl mx-auto leading-relaxed">
          {isAr
            ? 'صف فكرتك، ارفع ملفاتك، ودع معجم يحوّل رؤيتك إلى واقع.'
            : 'Describe your idea, upload your assets, and let Muejam bring your vision to life.'}
        </p>
      </div>

      {/* ChatGPT-Inspired Multiline Composer Card */}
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
        className={`relative rounded-3xl border transition-all bg-[#0B1220]/95 shadow-2xl shadow-black/40 p-3 sm:p-4 ${
          isDraggingOver
            ? 'border-cyan-400 ring-2 ring-cyan-400/25 bg-cyan-950/20'
            : validationError
              ? 'border-rose-500/60 ring-1 ring-rose-500/30'
              : 'border-slate-700/80 focus-within:border-cyan-500/70 focus-within:ring-2 focus-within:ring-cyan-500/20'
        }`}
      >
        {/* Drag overlay */}
        {isDraggingOver && (
          <div className="mb-3 rounded-2xl border border-dashed border-cyan-400/70 bg-cyan-500/10 py-3 px-4 flex items-center justify-center gap-2 text-xs font-semibold text-cyan-200">
            <Upload className="w-4 h-4" />
            <span>{isAr ? 'أفلت الملفات هنا لإرفاقها' : 'Drop files here to attach'}</span>
          </div>
        )}

        {/* Attachment Previews Strip */}
        {attachments.length > 0 && (
          <div
            data-testid="landing-attachments-strip"
            className="flex flex-wrap gap-2 mb-3 pb-3 border-b border-slate-800/80"
          >
            {attachments.map((att) => (
              <div
                key={att.id}
                data-testid={`landing-attachment-item-${att.id}`}
                className="group relative flex items-center gap-2.5 max-w-[210px] sm:max-w-[230px] rounded-2xl bg-slate-900/90 border border-slate-700/80 p-1.5 pe-7"
              >
                <div className="w-10 h-10 rounded-xl overflow-hidden bg-slate-800 shrink-0 flex items-center justify-center">
                  {att.mediaType === 'image' ? (
                    <img
                      src={att.previewUrl}
                      alt={att.fileName}
                      className="w-full h-full object-cover"
                    />
                  ) : att.mediaType === 'video' ? (
                    <Film className="w-4 h-4 text-cyan-400" />
                  ) : att.mediaType === 'audio' ? (
                    <FileAudio className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <FileText className="w-4 h-4 text-amber-400" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-slate-100 truncate">{att.fileName}</p>
                  <p className="text-[10px] text-slate-400 uppercase tracking-wide">
                    {att.role === 'logo'
                      ? isAr
                        ? 'شعار'
                        : 'Logo'
                      : att.mediaType}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => handleRemoveAttachment(att.id)}
                  data-testid={`landing-remove-attachment-${att.id}`}
                  aria-label={isAr ? `حذف ${att.fileName}` : `Remove ${att.fileName}`}
                  className="absolute top-1 end-1 w-5 h-5 rounded-full bg-slate-800 hover:bg-rose-500/80 text-slate-300 hover:text-white flex items-center justify-center transition-colors disabled:opacity-40"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Multiline Prompt Textarea */}
        <textarea
          ref={textareaRef}
          rows={3}
          value={brief}
          disabled={isSubmitting}
          data-testid="landing-prompt-input"
          onChange={(e) => {
            setBrief(e.target.value);
            if (validationError) setValidationError(null);
          }}
          onKeyDown={(e) => {
            if (
              e.key === 'Enter' &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              void handleSubmit();
            }
          }}
          placeholder={
            isAr
              ? 'صف الفيديو الذي تريد إنشاءه...'
              : 'Describe the video you want to create...'
          }
          className="w-full min-h-[84px] max-h-[220px] resize-none bg-transparent border-0 text-sm sm:text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-0 px-1.5 py-1 leading-relaxed disabled:opacity-60"
        />

        {/* Hidden File Picker */}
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

        {/* Bottom Composer Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 mt-2 border-t border-slate-800/80">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              disabled={isSubmitting}
              data-testid="landing-attach-btn"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-xs font-medium text-slate-200 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Paperclip className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span>{isAr ? 'إرفاق ملفات' : 'Attach'}</span>
            </button>

            <span className="hidden sm:inline text-[11px] text-slate-500 truncate">
              {isAr
                ? 'صور، شعارات، فيديو، صوت • Ctrl+V للصق'
                : 'Images, logos, video, audio • Ctrl+V to paste'}
            </span>
          </div>

          <button
            type="button"
            disabled={isSubmitting}
            data-testid="landing-prompt-submit"
            onClick={() => void handleSubmit()}
            className="inline-flex items-center gap-2 px-4 sm:px-5 py-2 rounded-xl bg-gradient-to-r from-[#00A6FB] to-blue-600 hover:from-[#1DB2FF] hover:to-blue-500 text-white text-xs sm:text-sm font-bold shadow-lg shadow-[#00A6FB]/25 transition-all disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>{phaseLabel}</span>
              </>
            ) : (
              <>
                <span>{isAr ? 'ابدأ الإنشاء' : 'Create'}</span>
                {isAr ? (
                  <ArrowLeft className="w-4 h-4 shrink-0" />
                ) : (
                  <ArrowRight className="w-4 h-4 shrink-0" />
                )}
              </>
            )}
          </button>
        </div>

        {/* Inline Validation / Quota Error */}
        {(validationError || quotaReached) && (
          <div
            data-testid={quotaReached ? 'landing-quota-warning' : 'landing-validation-error'}
            role="alert"
            className="mt-2.5 px-3 py-2 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200"
          >
            {validationError ||
              (isAr
                ? `وصلت للحد الأقصى (${maxProjects} مشاريع). احذف مشروعاً قديماً لبدء مشروع جديد.`
                : `Project limit reached (${maxProjects} projects). Delete an old project to create a new one.`)}
          </div>
        )}
      </div>

      {/* Example Prompt Pills */}
      <div
        data-testid="landing-example-prompts"
        className="mt-4 flex flex-wrap items-center justify-center gap-2"
      >
        {exampleList.map((promptText, idx) => (
          <button
            key={idx}
            type="button"
            disabled={isSubmitting}
            data-testid={`landing-example-prompt-${idx}`}
            onClick={() => {
              setBrief(promptText);
              setValidationError(null);
              textareaRef.current?.focus();
            }}
            className="text-start px-3.5 py-2 rounded-2xl bg-slate-900/75 hover:bg-slate-800/90 border border-slate-800 hover:border-cyan-500/40 text-xs text-slate-300 hover:text-white transition-all cursor-pointer disabled:opacity-50"
          >
            {promptText}
          </button>
        ))}
      </div>
    </section>
  );
}
