'use client';

import React, { useRef } from 'react';
import {
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  Music,
  Sparkles,
  X,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import type { CreationChatAttachment, CreationChatAttachmentRole } from '@/lib/types';
import { ALLOWED_CHAT_FILE_ACCEPT } from '@/lib/creation-chat/chat-helpers';
import { AudioRecorderButton } from './AudioRecorderButton';

export interface AssetAttachmentTrayProps {
  uiLocale: 'ar' | 'en';
  attachments: CreationChatAttachment[];
  disabled?: boolean;
  onSelectFiles: (files: FileList | File[], preferredRole?: CreationChatAttachmentRole) => void;
  onRemoveAttachment: (attachmentId: string) => void;
  onChangeRole: (attachmentId: string, role: CreationChatAttachmentRole) => void;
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

export const AssetAttachmentTray: React.FC<AssetAttachmentTrayProps> = ({
  uiLocale,
  attachments,
  disabled = false,
  onSelectFiles,
  onRemoveAttachment,
  onChangeRole,
}) => {
  const isAr = uiLocale === 'ar';
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const preferredRoleRef = useRef<CreationChatAttachmentRole | undefined>(undefined);
  const acceptOverrideRef = useRef<string>(ALLOWED_CHAT_FILE_ACCEPT);

  const openPicker = (accept: string, preferredRole?: CreationChatAttachmentRole) => {
    if (!fileInputRef.current || disabled) return;
    preferredRoleRef.current = preferredRole;
    acceptOverrideRef.current = accept;
    fileInputRef.current.accept = accept;
    fileInputRef.current.click();
  };

  return (
    <div className="space-y-2.5">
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

      {/* Quick Category Attach Bar */}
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
          <ImageIcon className="w-3.5 h-3.5 text-cyan-400" />
          <span>{isAr ? 'صور' : 'Images'}</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => openPicker('video/mp4,video/webm,video/quicktime', 'main_footage')}
          className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white text-xs font-medium flex items-center gap-1.5 transition-colors disabled:opacity-40"
        >
          <Film className="w-3.5 h-3.5 text-emerald-400" />
          <span>{isAr ? 'فيديو' : 'Videos'}</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => openPicker('audio/*', 'voiceover')}
          className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white text-xs font-medium flex items-center gap-1.5 transition-colors disabled:opacity-40"
        >
          <Music className="w-3.5 h-3.5 text-amber-400" />
          <span>{isAr ? 'صوتيات' : 'Audio'}</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => openPicker('.pdf,.txt,.md,.csv,.json,.docx,.pptx', 'reference')}
          className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white text-xs font-medium flex items-center gap-1.5 transition-colors disabled:opacity-40"
        >
          <FileText className="w-3.5 h-3.5 text-sky-300" />
          <span>{isAr ? 'ملف مرجعي' : 'Reference'}</span>
        </button>

        <AudioRecorderButton
          uiLocale={uiLocale}
          disabled={disabled}
          onRecorded={(file) => onSelectFiles([file], 'voiceover')}
        />
      </div>

      {/* Attached Files Preview List */}
      {attachments.length > 0 && (
        <div className="flex flex-wrap gap-2.5 pt-1">
          {attachments.map((att) => (
            <div
              key={att.id}
              data-testid={`attachment-item-${att.name}`}
              className="group relative flex items-center gap-2.5 p-2 pe-8 rounded-xl bg-[#0B1524] border border-white/10 max-w-xs"
            >
              {/* Preview Thumbnail */}
              <div className="w-11 h-11 rounded-lg bg-black/50 border border-white/10 overflow-hidden shrink-0 flex items-center justify-center">
                {att.mediaType === 'image' && att.url ? (
                  <img src={att.url} alt={att.name} className="w-full h-full object-cover" />
                ) : att.mediaType === 'video' && att.url ? (
                  <video src={att.url} muted className="w-full h-full object-cover" />
                ) : att.mediaType === 'audio' ? (
                  <Music className="w-5 h-5 text-amber-400" />
                ) : (
                  <FileText className="w-5 h-5 text-sky-300" />
                )}
              </div>

              {/* Meta & Role */}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="text-xs font-semibold text-white truncate" title={att.name}>
                  {att.name}
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {att.status === 'uploading' && (
                    <span className="inline-flex items-center gap-1 text-[10px] text-cyan-300">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      {isAr ? 'جاري الرفع...' : 'Uploading...'}
                    </span>
                  )}
                  {att.status === 'analyzing' && (
                    <span className="inline-flex items-center gap-1 text-[10px] text-violet-300">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      {isAr ? 'جاري الفهم البصري...' : 'Analyzing visual...'}
                    </span>
                  )}
                  {att.status === 'ready' && (
                    <>
                      <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                      <select
                        value={att.role}
                        disabled={disabled}
                        onChange={(e) =>
                          onChangeRole(att.id, e.target.value as CreationChatAttachmentRole)
                        }
                        aria-label={isAr ? 'دور الملف' : 'Asset role'}
                        className="bg-white/5 border border-white/10 rounded px-1.5 py-0.5 text-[10px] text-gray-200 outline-none focus:border-cyan-400"
                      >
                        {ROLE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value} className="bg-[#0B1524]">
                            {isAr ? opt.ar : opt.en}
                          </option>
                        ))}
                      </select>
                      {att.sizeBytes ? (
                        <span className="text-[10px] text-gray-400 font-mono">
                          {formatBytes(att.sizeBytes)}
                        </span>
                      ) : null}
                    </>
                  )}
                  {att.status === 'error' && (
                    <span className="inline-flex items-center gap-1 text-[10px] text-rose-300">
                      <AlertCircle className="w-3 h-3 shrink-0" />
                      <span className="truncate">{att.errorMessage || (isAr ? 'فشل الرفع' : 'Failed')}</span>
                    </span>
                  )}
                </div>

                {att.mediaType === 'audio' && att.url && att.status === 'ready' && (
                  <audio controls src={att.url} className="w-full h-6 mt-1" />
                )}
              </div>

              {/* Remove Button */}
              {!disabled && (
                <button
                  type="button"
                  onClick={() => onRemoveAttachment(att.id)}
                  aria-label={isAr ? 'إزالة المرفق' : 'Remove attachment'}
                  className="absolute top-1.5 end-1.5 p-1 rounded-lg text-gray-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
