'use client';

import React, { useState, useRef, useMemo } from 'react';
import {
  X,
  Layers,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Image as ImageIcon,
  Video,
  FileCheck,
  RefreshCw,
  ExternalLink,
  Sparkles,
  Loader2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { AssetSlot, TimelineItem } from '@/lib/types';
import { replaceSlotAsset } from '@/lib/asset-slots';
import { isActualMediaUrl } from '@/lib/media-streaming';

export interface AssetReplacementModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectId?: string;
  items: TimelineItem[];
  slots: Record<string, AssetSlot>;
  onItemsUpdated: (updatedItems: TimelineItem[]) => void;
  onSlotsUpdated: (updatedSlots: Record<string, AssetSlot>) => void;
}

export default function AssetReplacementModal({
  isOpen,
  onClose,
  projectId,
  items,
  slots,
  onItemsUpdated,
  onSlotsUpdated,
}: AssetReplacementModalProps) {
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const slotList = useMemo(() => {
    return Object.values(slots);
  }, [slots]);

  // Determine slot status: original vs preserved vs replaced vs needs_replacement vs missing
  const getSlotStatus = (slot: AssetSlot) => {
    const boundItem = items.find(
      (item) =>
        item.slotId === slot.slotId ||
        item.id === slot.targetClipId ||
        item.id === slot.timelineItemId
    );

    const rawUrl = slot.currentAssetUrl || slot.assignedContent || boundItem?.url;
    const currentUrl = isActualMediaUrl(rawUrl)
      ? rawUrl
      : isActualMediaUrl(boundItem?.content)
      ? boundItem?.content
      : undefined;

    if (!currentUrl) {
      return {
        code: 'needs_replacement',
        label: 'بحاجة لاستبدال',
        badgeClass: 'bg-amber-500/15 border-amber-500/40 text-amber-400',
        icon: AlertTriangle,
      };
    }

    if (slot.isReplaced) {
      return {
        code: 'replaced',
        label: 'تم الاستبدال',
        badgeClass: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400',
        icon: CheckCircle2,
      };
    }

    if (slot.defaultAssetUrl && currentUrl === slot.defaultAssetUrl) {
      return {
        code: 'original',
        label: 'أصل القالب الأصلي',
        badgeClass: 'bg-blue-500/15 border-blue-500/40 text-blue-400',
        icon: FileCheck,
      };
    }

    return {
      code: 'preserved',
      label: 'مُحافظ عليه',
      badgeClass: 'bg-purple-500/15 border-purple-500/40 text-purple-400',
      icon: Sparkles,
    };
  };

  const handleSelectFileForSlot = (slotId: string) => {
    setSelectedSlotId(slotId);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedSlotId) return;

    const targetSlot = slots[selectedSlotId];
    if (!targetSlot) return;

    setIsUploading(true);
    const toastId = toast.loading(`جاري رفع واستبدال الأصل في خانة "${targetSlot.label}"...`);

    try {
      const formData = new FormData();
      formData.append('file', file);
      if (projectId) formData.append('project_id', projectId);

      const res = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `HTTP ${res.status}`);
      }

      const uploadData = await res.json();
      const durableUrl = uploadData.url || uploadData.fileUrl;
      const mediaType = file.type.startsWith('video/') ? 'video' : 'image';

      // Perform safe slot asset replacement preserving timings, transforms, animations
      const result = replaceSlotAsset({
        items,
        slots,
        slotId: selectedSlotId,
        newAsset: {
          url: durableUrl,
          mediaType,
          title: file.name,
        },
      });

      if (!result.success) {
        throw new Error(result.error || 'فشل استبدال الأصل في الخانة.');
      }

      onItemsUpdated(result.updatedItems);
      onSlotsUpdated(result.updatedSlots);

      if (result.warnings && result.warnings.length > 0) {
        toast.success(`تم استبدال الأصل بنجاح (${result.warnings[0].message})`, { id: toastId });
      } else {
        toast.success(`تم استبدال أصل "${targetSlot.label}" بنجاح!`, { id: toastId });
      }
    } catch (err: any) {
      console.error('Asset replacement error:', err);
      toast.error(err?.message || 'فشل رفع أو استبدال الملف.', { id: toastId });
    } finally {
      setIsUploading(false);
      setSelectedSlotId(null);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn">
      <div
        className="relative w-full max-w-2xl bg-[#091522] border border-[#1E3A5F] rounded-2xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden text-slate-100"
        dir="rtl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Hidden File Input */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/*"
          className="hidden"
          onChange={handleFileUpload}
        />

        {/* Header */}
        <div className="px-6 py-4 border-b border-[#1E3A5F] flex items-center justify-between bg-[#0B1E32]/70">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#00A6FB]/20 border border-[#00A6FB]/40 flex items-center justify-center text-[#00A6FB]">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                استبدال أصول القالب الذكية
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#00A6FB]/20 text-[#00A6FB] border border-[#00A6FB]/30">
                  {slotList.length} خانات متاحة
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                استبدل الشعارات، صور المنتجات، أو الفيديوهات مع الحفاظ التام على المقاييس والتحريكات والتوقيت
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4 custom-scrollbar">
          {slotList.length === 0 ? (
            <div className="p-8 text-center space-y-3 rounded-2xl bg-[#030D16] border border-[#1E3A5F]/40">
              <Layers className="w-12 h-12 text-slate-600 mx-auto" />
              <h3 className="text-sm font-bold text-slate-300">لا توجد خانات استبدال مسبقة في هذا المشروع</h3>
              <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
                هذا المشروع لا يحتوي على خانات أصول معرفة مسبقًا. يمكنك تحرير أي مقطع مباشرة على الخط الزمني، أو فتح &quot;حفظ كقالب&quot; لتعيين المقاطع كخانات استبدال.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {slotList.map((slot) => {
                const status = getSlotStatus(slot);
                const StatusIcon = status.icon;
                const boundItem = items.find(
                  (item) =>
                    item.slotId === slot.slotId ||
                    item.id === slot.targetClipId ||
                    item.id === slot.timelineItemId
                );
                const rawCandidateUrl =
                  slot.currentAssetUrl || slot.assignedContent || boundItem?.url;
                const currentMediaUrl = isActualMediaUrl(rawCandidateUrl)
                  ? rawCandidateUrl
                  : isActualMediaUrl(boundItem?.content)
                  ? boundItem?.content
                  : undefined;
                const isVideo = slot.allowedTypes.includes('video') && currentMediaUrl?.match(/\.(mp4|webm|mov)($|\?)/i);

                return (
                  <div
                    key={slot.slotId || slot.id}
                    className="p-4 rounded-xl bg-[#0A1A2B] border border-[#1E3A5F] hover:border-[#00A6FB]/50 transition-all flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
                  >
                    {/* Media Thumbnail */}
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-16 h-16 rounded-xl bg-black/60 border border-slate-700 overflow-hidden shrink-0 flex items-center justify-center relative group">
                        {currentMediaUrl ? (
                          isVideo ? (
                            <video src={currentMediaUrl} className="w-full h-full object-cover" muted />
                          ) : (
                            <img src={currentMediaUrl} alt="" className="w-full h-full object-cover" />
                          )
                        ) : (
                          <div className="text-center p-2">
                            <AlertTriangle className="w-6 h-6 text-amber-400 mx-auto" />
                            <span className="text-[9px] text-amber-300 block mt-1">فارغ</span>
                          </div>
                        )}
                      </div>

                      {/* Info & Badges */}
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-white truncate">
                            {slot.label || slot.slotId}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${status.badgeClass}`}
                          >
                            <StatusIcon className="w-3 h-3" />
                            <span>{status.label}</span>
                          </span>
                        </div>

                        <div className="text-xs text-slate-400 flex items-center gap-3">
                          <span>النوع: {slot.allowedTypes.join(' أو ')}</span>
                          {typeof slot.metadata?.slotRole === 'string' && (
                            <span className="text-[#00A6FB] font-medium">#{slot.metadata.slotRole}</span>
                          )}
                          {boundItem && (
                            <span>
                              المدة: {boundItem.duration.toFixed(1)}ث (البداية: {boundItem.start.toFixed(1)}ث)
                            </span>
                          )}
                        </div>

                        {slot.description && (
                          <p className="text-[11px] text-slate-400 italic line-clamp-1">{slot.description}</p>
                        )}
                      </div>
                    </div>

                    {/* Replace Action Button */}
                    <div className="shrink-0 w-full sm:w-auto flex justify-end">
                      <button
                        type="button"
                        onClick={() => handleSelectFileForSlot(slot.slotId || slot.id || '')}
                        disabled={isUploading}
                        className="w-full sm:w-auto px-4 py-2 rounded-xl bg-[#00A6FB]/15 hover:bg-[#00A6FB]/25 border border-[#00A6FB]/40 hover:border-[#00A6FB] text-[#00A6FB] hover:text-white text-xs font-bold transition-all flex items-center justify-center gap-2 shadow-sm disabled:opacity-50"
                      >
                        {isUploading && selectedSlotId === (slot.slotId || slot.id) ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        <span>استبدال هذا الأصل</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[#1E3A5F] bg-[#0B1E32]/70 flex items-center justify-between">
          <p className="text-xs text-slate-400">
            يتم تطبيق التعديلات فورًا وتحديث الخط الزمني مع حفظ كامل الخصائص والمؤثرات.
          </p>
          <button
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-[#1E3A5F] hover:bg-[#2A4D7A] text-white text-xs font-bold transition-colors"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
}
