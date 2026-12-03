'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  FileText,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Music,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  CreationChatAttachment,
  CreationChatAttachmentRole,
} from '@/lib/types';
import { resolveChatMediaDisplayUrl } from '@/lib/creation-chat/chat-helpers';

export type ProjectLibraryCategory =
  | 'all'
  | 'logo'
  | 'image'
  | 'video'
  | 'audio'
  | 'reference'
  | 'generated';

export interface ProjectLibraryApiItem {
  id: string;
  assetId?: string;
  contentHash?: string;
  name: string;
  url: string;
  previewUrl: string;
  mimeType: string;
  mediaType: 'image' | 'video' | 'audio' | 'reference';
  category:
    | 'logo'
    | 'image'
    | 'video'
    | 'audio'
    | 'reference'
    | 'generated_visual'
    | 'generated_audio';
  role: CreationChatAttachmentRole;
  sizeBytes?: number;
  createdAt?: string;
  analysis?: CreationChatAttachment['analysis'];
  analysisStatus: 'completed' | 'pending' | 'failed';
  analysisVersion?: string;
  analysisSummary?: string;
  dominantColors?: string[];
  width?: number;
  height?: number;
  durationSec?: number;
  usedInCount: number;
  sourceOrigin: 'project_library';
}

interface ProjectAssetLibraryModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectId: string;
  uiLocale: 'ar' | 'en';
  authToken: string | null;
  attachedIdentityKeys: Set<string>;
  onConfirmSelect: (attachments: CreationChatAttachment[]) => void;
}

function formatBytesShort(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDateShort(iso: string | undefined, isAr: boolean): string {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat(isAr ? 'ar-EG' : 'en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

export const ProjectAssetLibraryModal: React.FC<ProjectAssetLibraryModalProps> = ({
  isOpen,
  onClose,
  projectId,
  uiLocale,
  authToken,
  attachedIdentityKeys,
  onConfirmSelect,
}) => {
  const isAr = uiLocale === 'ar';
  const [items, setItems] = useState<ProjectLibraryApiItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<ProjectLibraryCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!isOpen || !projectId) return;
    let cancelled = false;
    setSelectedIds(new Set());
    setIsLoading(true);
    setErrorMsg(null);

    fetch(`/api/creation-chat/projects/${encodeURIComponent(projectId)}/assets`, {
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
      credentials: 'include',
    })
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json?.error || `Failed (${res.status})`);
        if (!cancelled) {
          setItems(Array.isArray(json.items) ? json.items : []);
        }
      })
      .catch((err) => {
        if (!cancelled) setErrorMsg(err?.message || 'Error loading assets');
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, projectId, authToken]);

  const categoryCounts = useMemo(() => {
    const counts: Record<ProjectLibraryCategory, number> = {
      all: items.length,
      logo: 0,
      image: 0,
      video: 0,
      audio: 0,
      reference: 0,
      generated: 0,
    };
    for (const item of items) {
      if (item.category === 'generated_visual' || item.category === 'generated_audio') {
        counts.generated += 1;
      } else if (item.category in counts) {
        counts[item.category as ProjectLibraryCategory] += 1;
      }
    }
    return counts;
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (activeCategory === 'generated') {
        if (item.category !== 'generated_visual' && item.category !== 'generated_audio') {
          return false;
        }
      } else if (activeCategory !== 'all' && item.category !== activeCategory) {
        return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.analysisSummary || '').toLowerCase().includes(q) ||
        item.role.toLowerCase().includes(q)
      );
    });
  }, [items, activeCategory, searchQuery]);

  if (!isOpen) return null;

  const toggleItem = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleConfirm = () => {
    const selectedItems = items.filter((i) => selectedIds.has(i.id));
    if (selectedItems.length === 0) return;

    const toAttach: CreationChatAttachment[] = selectedItems.map((item) => ({
      id: item.assetId || item.id,
      assetId: item.assetId || item.id,
      contentHash: item.contentHash,
      analysisVersion: item.analysisVersion,
      sourceOrigin: 'project_library',
      name: item.name,
      url: item.url,
      previewUrl: resolveChatMediaDisplayUrl(item.url, item.previewUrl),
      mimeType: item.mimeType,
      mediaType: item.mediaType,
      role: item.role,
      sizeBytes: item.sizeBytes,
      status: 'ready',
      analysisStage: 'ready',
      analysisSummaryAr:
        item.analysis?.description ||
        (isAr ? 'مُعاد استخدامه من أصول المشروع المحفوظة' : undefined),
      analysisSummaryEn: item.analysis?.description || item.analysisSummary,
      mediaMetadata: {
        width: item.width,
        height: item.height,
        durationSec: item.durationSec,
        videoStyleProfile: item.analysis?.videoStyleProfile,
      },
      analysis: item.analysis,
      createdAt: item.createdAt,
    }));

    onConfirmSelect(toAttach);
    onClose();
  };

  const tabs: Array<{ key: ProjectLibraryCategory; labelAr: string; labelEn: string }> = [
    { key: 'all', labelAr: 'الكل', labelEn: 'All' },
    { key: 'logo', labelAr: 'الشعارات', labelEn: 'Logos' },
    { key: 'image', labelAr: 'الصور واللقطات', labelEn: 'Images' },
    { key: 'video', labelAr: 'الفيديو', labelEn: 'Videos' },
    { key: 'audio', labelAr: 'الصوتيات', labelEn: 'Audio' },
    { key: 'reference', labelAr: 'المراجع', labelEn: 'Docs' },
    { key: 'generated', labelAr: 'المُنشأة', labelEn: 'Generated' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      data-testid="project-asset-library-modal"
    >
      <div
        dir={isAr ? 'rtl' : 'ltr'}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-3xl max-h-[88vh] rounded-t-2xl sm:rounded-2xl bg-[#0A1324] border border-white/15 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <FolderOpen className="w-4 h-4 text-cyan-400" />
            <h2 className="text-sm font-bold text-white">
              {isAr ? 'أصول المشروع المحفوظة' : 'Project Asset Library'}
            </h2>
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/10 text-gray-300 font-mono">
              {items.length}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isAr ? 'إغلاق' : 'Close'}
            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-gray-300 hover:text-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search + Category Filter Bar */}
        <div className="p-3 sm:px-4 space-y-2.5 border-b border-white/10 bg-[#08101E]">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-gray-400 absolute top-1/2 -translate-y-1/2 start-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                isAr
                  ? 'ابحث بالاسم أو الوصف أو الدور...'
                  : 'Search assets by filename, analysis, or role...'
              }
              className="w-full ps-9 pe-3 py-2 rounded-xl bg-[#060C18] border border-white/10 focus:border-cyan-400 text-xs text-white placeholder-gray-500 outline-none"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {tabs.map((tab) => {
              const count = categoryCounts[tab.key];
              const isActive = activeCategory === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveCategory(tab.key)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors flex items-center gap-1 ${
                    isActive
                      ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                      : 'bg-white/5 text-gray-400 hover:text-gray-200 border border-white/10'
                  }`}
                >
                  <span>{isAr ? tab.labelAr : tab.labelEn}</span>
                  <span className="opacity-70 font-mono">{count}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4">
          {isLoading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-gray-400 text-xs">
              <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
              <span>{isAr ? 'جاري تحميل أصول المشروع...' : 'Loading project assets...'}</span>
            </div>
          ) : errorMsg ? (
            <div className="py-8 text-center text-xs text-rose-300">{errorMsg}</div>
          ) : filteredItems.length === 0 ? (
            <div className="py-10 text-center text-xs text-gray-400">
              {isAr
                ? 'لا توجد أصول مطابقة في هذا المشروع بعد.'
                : 'No matching assets found in this project yet.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {filteredItems.map((item) => {
                const hashKey = item.contentHash ? `hash:${item.contentHash.toLowerCase()}` : '';
                const assetKey = item.assetId ? `asset:${item.assetId}` : '';
                const alreadyAttached = Boolean(
                  (hashKey && attachedIdentityKeys.has(hashKey)) ||
                    (assetKey && attachedIdentityKeys.has(assetKey)) ||
                    attachedIdentityKeys.has(`id:${item.id}`)
                );
                const isSelected = selectedIds.has(item.id);

                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={alreadyAttached}
                    onClick={() => toggleItem(item.id)}
                    className={`text-start flex items-start gap-2.5 p-2.5 rounded-xl border transition-all ${
                      alreadyAttached
                        ? 'bg-emerald-950/20 border-emerald-500/30 opacity-75 cursor-default'
                        : isSelected
                          ? 'bg-cyan-500/15 border-cyan-400 shadow-sm shadow-cyan-950/50'
                          : 'bg-[#070E1B] border-white/10 hover:border-white/25'
                    }`}
                  >
                    {/* Thumbnail */}
                    <div className="w-14 h-14 rounded-lg bg-black/60 border border-white/10 overflow-hidden shrink-0 flex items-center justify-center">
                      {item.mediaType === 'image' ? (
                        <img
                          src={item.previewUrl}
                          alt={item.name}
                          className="w-full h-full object-contain"
                        />
                      ) : item.mediaType === 'video' ? (
                        <Film className="w-5 h-5 text-emerald-300" />
                      ) : item.mediaType === 'audio' ? (
                        <Music className="w-5 h-5 text-amber-300" />
                      ) : (
                        <FileText className="w-5 h-5 text-sky-300" />
                      )}
                    </div>

                    {/* Metadata */}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white truncate" dir="auto">
                          {item.name}
                        </span>
                        {alreadyAttached ? (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 shrink-0">
                            {isAr ? 'مرفق حالياً' : 'Attached'}
                          </span>
                        ) : isSelected ? (
                          <span className="w-4 h-4 rounded-full bg-cyan-400 text-[#06101E] flex items-center justify-center shrink-0">
                            <Check className="w-3 h-3 stroke-[3]" />
                          </span>
                        ) : (
                          <span className="w-4 h-4 rounded-full border border-white/25 shrink-0" />
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-gray-400">
                        <span className="px-1.5 py-0.5 rounded bg-white/5 text-gray-200 inline-flex items-center gap-1">
                          {item.category === 'logo' && <Sparkles className="w-2.5 h-2.5 text-violet-300" />}
                          {item.category === 'image' && <ImageIcon className="w-2.5 h-2.5 text-cyan-300" />}
                          <span>{item.role}</span>
                        </span>
                        {item.analysisStatus === 'completed' ? (
                          <span className="inline-flex items-center gap-0.5 text-emerald-300">
                            <CheckCircle2 className="w-2.5 h-2.5" />
                            <span>{isAr ? 'محلل' : 'Analyzed'}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 text-amber-300">
                            <Clock className="w-2.5 h-2.5" />
                            <span>{isAr ? 'غير محلل' : 'Pending'}</span>
                          </span>
                        )}
                        {item.sizeBytes ? <span className="font-mono">{formatBytesShort(item.sizeBytes)}</span> : null}
                        {item.createdAt ? <span>{formatDateShort(item.createdAt, isAr)}</span> : null}
                      </div>

                      {item.analysisSummary && (
                        <p className="text-[10px] text-gray-300 line-clamp-1" dir="auto">
                          {item.analysisSummary}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-white/10 bg-[#08101E] flex items-center justify-between gap-3">
          <div className="text-[11px] text-gray-400">
            {isAr
              ? 'تُعاد استخدام الأصول بدون إعادة رفع أو تكلفة تحليل مكررة.'
              : 'Selected assets are reused directly without re-uploading or re-billing analysis.'}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-gray-300"
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={selectedIds.size === 0}
              onClick={handleConfirm}
              data-testid="confirm-library-assets-btn"
              className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-[#00B4D8] to-blue-600 hover:from-[#00C4EB] hover:to-blue-500 text-xs font-bold text-white disabled:opacity-40"
            >
              {isAr
                ? `إرفاق (${selectedIds.size})`
                : `Attach (${selectedIds.size})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
