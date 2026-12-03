'use client';

import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardPaste,
  FileText,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Music,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import type { CreationChatAttachment, CreationChatAttachmentRole } from '@/lib/types';
import {
  ALLOWED_CHAT_FILE_ACCEPT,
  resolveChatMediaDisplayUrl,
} from '@/lib/creation-chat/chat-helpers';
import { formatAttachmentStageLabel } from '@/lib/creation-chat/media-analyzer';
import { AudioRecorderButton } from './AudioRecorderButton';

export interface AssetAttachmentTrayProps {
  uiLocale: 'ar' | 'en';
  attachments: CreationChatAttachment[];
  disabled?: boolean;
  onSelectFiles: (files: FileList | File[], preferredRole?: CreationChatAttachmentRole) => void;
  onRemoveAttachment: (attachmentId: string) => void;
  onChangeRole: (attachmentId: string, role: CreationChatAttachmentRole) => void;
  onRetryAttachment?: (attachmentId: string) => void;
  onClipboardPasteClick?: () => void;
  onPreviewMedia?: (attachment: CreationChatAttachment) => void;
  onOpenProjectAssets?: () => void;
}

const ROLE_OPTIONS: Array<{ value: CreationChatAttachmentRole; ar: string; en: string }> = [
  { value: 'logo', ar: 'شعار', en: 'Logo' },
  { value: 'product_image', ar: 'صورة منتج', en: 'Product' },
  { value: 'ui_screenshot', ar: 'لقطة واجهة', en: 'UI Screen' },
  { value: 'supporting_visual', ar: 'صورة مساعدة', en: 'Image' },
  { value: 'main_footage', ar: 'فيديو / لقطة', en: 'Video' },
  { value: 'voiceover', ar: 'تعليق / تسجيل صوتي', en: 'Voice Audio' },
  { value: 'music', ar: 'موسيقى', en: 'Music' },
  { value: 'reference', ar: 'ملف مرجعي', en: 'Reference' },
];

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function AttachmentThumb({
  att,
  onClick,
}: {
  att: CreationChatAttachment;
  onClick?: () => void;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const [vidFailed, setVidFailed] = useState(false);

  const primarySrc = att.mediaType === 'image'
    ? resolveChatMediaDisplayUrl(att.url, att.previewUrl)
    : resolveChatMediaDisplayUrl(att.url, att.previewUrl);

  const videoPoster = att.mediaMetadata?.thumbnailDataUrl;

  return (
    <button
      type="button"
      onClick={onClick}
      className="w-12 h-12 rounded-xl bg-black/50 border border-white/10 overflow-hidden shrink-0 flex items-center justify-center hover:border-cyan-400/50 transition-colors"
    >
      {att.mediaType === 'image' && primarySrc && !imgFailed ? (
        <img
          src={primarySrc}
          alt={att.name}
          onError={() => setImgFailed(true)}
          className="w-full h-full object-contain bg-[#060B14]"
        />
      ) : att.mediaType === 'video' && videoPoster && !imgFailed ? (
        <img
          src={videoPoster}
          alt={att.name}
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : att.mediaType === 'video' && primarySrc && !vidFailed ? (
        <video
          src={primarySrc}
          muted
          playsInline
          preload="metadata"
          onError={() => setVidFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : att.mediaType === 'image' ? (
        <ImageIcon className="w-5 h-5 text-cyan-300" />
      ) : att.mediaType === 'video' ? (
        <Film className="w-5 h-5 text-emerald-300" />
      ) : att.mediaType === 'audio' ? (
        <Music className="w-5 h-5 text-amber-400" />
      ) : (
        <FileText className="w-5 h-5 text-sky-300" />
      )}
    </button>
  );
}

export const AssetAttachmentTray: React.FC<AssetAttachmentTrayProps> = ({
  uiLocale,
  attachments,
  disabled = false,
  onSelectFiles,
  onRemoveAttachment,
  onChangeRole,
  onRetryAttachment,
  onClipboardPasteClick,
  onPreviewMedia,
  onOpenProjectAssets,
}) => {
  const isAr = uiLocale === 'ar';
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const preferredRoleRef = useRef<CreationChatAttachmentRole | undefined>(undefined);

  const openPicker = (accept: string, preferredRole?: CreationChatAttachmentRole) => {
    if (!fileInputRef.current || disabled) return;
    preferredRoleRef.current = preferredRole;
    fileInputRef.current.accept = accept;
    fileInputRef.current.click();
  };

  return (
    <div className="space-y-2">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ALLOWED_CHAT_FILE_ACCEPT}
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onSelectFiles(Array.from(e.target.files), preferredRoleRef.current);
          }
          e.target.value = '';
          preferredRoleRef.current = undefined;
        }}
        className="hidden"
        data-testid="creation-chat-file-input"
      />

      {/* Attached Files Preview Strip inside Composer BEFORE sending (sleek horizontal strip, no vertical nested scroll) */}
      {attachments.length > 0 && (
        <div
          data-testid="attachment-preview-tray"
          className="flex flex-nowrap gap-2 overflow-x-auto pb-1"
        >
          {attachments.map((att) => {
            const isBusy = att.status === 'uploading' || att.status === 'analyzing';
            const summaryText = isAr ? att.analysisSummaryAr : att.analysisSummaryEn;
            const audioSrc = att.mediaType === 'audio' ? resolveChatMediaDisplayUrl(att.url, att.previewUrl) : '';
            const swatches = att.analysis?.dominantColors?.slice(0, 3) || [];

            return (
              <div
                key={att.id}
                data-testid={`attachment-item-${att.name}`}
                className="group relative flex items-start gap-2 p-2 pe-7 rounded-xl bg-[#091322] border border-white/10 shrink-0 w-56 sm:w-64"
              >
                <AttachmentThumb
                  att={att}
                  onClick={() => onPreviewMedia?.(att)}
                />

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-white truncate" title={att.name} dir="auto">
                      {att.name}
                    </span>
                    {att.sourceOrigin === 'project_library' && (
                      <span
                        title={isAr ? 'مُعاد استخدامه من أصول المشروع' : 'Reused from Project Asset Library'}
                        className="text-[9px] px-1 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-400/25 shrink-0"
                      >
                        {isAr ? 'من المشروع' : 'Library'}
                      </span>
                    )}
                    {att.sizeBytes ? (
                      <span className="text-[10px] text-gray-400 font-mono shrink-0">
                        {formatBytes(att.sizeBytes)}
                      </span>
                    ) : null}
                  </div>

                  {/* Stepped status */}
                  {isBusy && (
                    <div className="flex items-center gap-1.5 text-[11px] text-cyan-300">
                      <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                      <span className="truncate">
                        {formatAttachmentStageLabel(
                          att.analysisStage || (att.status === 'uploading' ? 'uploading' : 'analyzing_image'),
                          uiLocale
                        )}
                      </span>
                    </div>
                  )}

                  {att.status === 'ready' && (
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                        <select
                          value={att.role}
                          disabled={disabled}
                          onChange={(e) =>
                            onChangeRole(att.id, e.target.value as CreationChatAttachmentRole)
                          }
                          aria-label={isAr ? 'دور الملف' : 'Asset role'}
                          className="bg-white/5 border border-white/10 rounded px-1.5 py-0.5 text-xs sm:text-[11px] text-gray-200 outline-none focus:border-cyan-400"
                        >
                          {ROLE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value} className="bg-[#0B1524]">
                              {isAr ? opt.ar : opt.en}
                            </option>
                          ))}
                        </select>
                        {swatches.length > 0 && (
                          <div className="flex items-center gap-0.5">
                            {swatches.map((hex, i) => (
                              <span
                                key={`${hex}_${i}`}
                                title={hex}
                                className="w-2.5 h-2.5 rounded-full border border-white/25"
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                          </div>
                        )}
                      </div>

                      {summaryText && (
                        <div className="text-[10px] text-gray-300 leading-snug line-clamp-2" dir="auto">
                          {summaryText}
                        </div>
                      )}
                    </div>
                  )}

                  {att.status === 'error' && (
                    <div className="space-y-1">
                      <div className="inline-flex items-center gap-1 text-[10px] text-rose-300">
                        <AlertCircle className="w-3 h-3 shrink-0" />
                        <span className="line-clamp-2" dir="auto">
                          {att.errorMessage || (isAr ? 'فشل رفع أو تحليل الملف' : 'Upload or analysis failed')}
                        </span>
                      </div>
                      {onRetryAttachment && (
                        <button
                          type="button"
                          onClick={() => onRetryAttachment(att.id)}
                          className="text-[10px] text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1"
                        >
                          <RefreshCw className="w-2.5 h-2.5" />
                          <span>{isAr ? 'إعادة التحليل' : 'Retry'}</span>
                        </button>
                      )}
                    </div>
                  )}

                  {att.mediaType === 'audio' && audioSrc && att.status === 'ready' && (
                    <audio controls src={audioSrc} className="w-full h-7 mt-1" />
                  )}
                </div>

                {!disabled && (
                  <button
                    type="button"
                    data-testid={`remove-attachment-${att.name}`}
                    onClick={() => onRemoveAttachment(att.id)}
                    aria-label={isAr ? 'إزالة المرفق' : 'Remove attachment'}
                    className="absolute top-1.5 end-1.5 p-1 rounded-lg text-gray-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Quick Category Attach Bar + Clipboard Paste + Voice Recording */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={disabled}
          onClick={() => openPicker('image/png,image/jpeg,image/webp', 'logo')}
          className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white text-xs font-medium flex items-center gap-1.5 transition-colors disabled:opacity-40"
        >
          <Sparkles className="w-3.5 h-3.5 text-violet-300" />
          <span>{isAr ? 'شعار' : 'Logo'}</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => openPicker('image/png,image/jpeg,image/webp,image/gif')}
          className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white text-xs font-medium flex items-center gap-1.5 transition-colors disabled:opacity-40"
        >
          <ImageIcon className="w-3.5 h-3.5 text-cyan-300" />
          <span>{isAr ? 'صور' : 'Images'}</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => openPicker('video/mp4,video/webm,video/quicktime', 'main_footage')}
          className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white text-xs font-medium flex items-center gap-1.5 transition-colors disabled:opacity-40"
        >
          <Film className="w-3.5 h-3.5 text-emerald-300" />
          <span>{isAr ? 'فيديو' : 'Videos'}</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => openPicker('audio/*', 'voiceover')}
          className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white text-xs font-medium flex items-center gap-1.5 transition-colors disabled:opacity-40"
        >
          <Music className="w-3.5 h-3.5 text-amber-300" />
          <span>{isAr ? 'صوتيات' : 'Audio'}</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => openPicker('.pdf,.txt,.md,.csv,.json,.docx,.pptx', 'reference')}
          className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white text-xs font-medium flex items-center gap-1.5 transition-colors disabled:opacity-40"
        >
          <FileText className="w-3.5 h-3.5 text-sky-300" />
          <span>{isAr ? 'مرجع' : 'Docs'}</span>
        </button>

        {onClipboardPasteClick && (
          <button
            type="button"
            data-testid="clipboard-paste-btn"
            disabled={disabled}
            onClick={onClipboardPasteClick}
            title={isAr ? 'لصق صورة أو ملف من الحافظة (Ctrl+V)' : 'Paste image or file from clipboard (Ctrl+V)'}
            className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white text-xs font-medium flex items-center gap-1.5 transition-colors disabled:opacity-40"
          >
            <ClipboardPaste className="w-3.5 h-3.5 text-cyan-300" />
            <span>{isAr ? 'لصق (Ctrl+V)' : 'Paste'}</span>
          </button>
        )}

        <AudioRecorderButton
          uiLocale={uiLocale}
          disabled={disabled}
          onRecorded={(file) => onSelectFiles([file], 'voiceover')}
        />

        {onOpenProjectAssets && (
          <button
            type="button"
            data-testid="open-project-assets-btn"
            disabled={disabled}
            onClick={onOpenProjectAssets}
            title={isAr ? 'استعراض وإعادة استخدام أصول المشروع المحفوظة' : 'Browse & reuse saved project assets'}
            className="px-2.5 py-1.5 rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-400/25 text-cyan-200 text-xs font-medium flex items-center gap-1.5 transition-colors disabled:opacity-40"
          >
            <FolderOpen className="w-3.5 h-3.5 text-cyan-300" />
            <span>{isAr ? 'أصول المشروع' : 'Project Assets'}</span>
          </button>
        )}
      </div>
    </div>
  );
};
