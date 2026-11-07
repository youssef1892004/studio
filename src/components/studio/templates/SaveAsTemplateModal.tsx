'use client';

import React, { useState, useMemo } from 'react';
import {
  X,
  LayoutTemplate,
  CheckCircle2,
  AlertTriangle,
  Upload,
  Sparkles,
  Layers,
  Tag,
  ShieldCheck,
  FolderOpen,
  Loader2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  PersonalTemplate,
  SaveTemplatePayload,
  TemplateCategory,
  TemplateSlotConfig,
  SlotRoleType,
} from '@/lib/templates/types';
import { saveCurrentProjectAsTemplate } from '@/lib/templates/templates-client';
import { isActualMediaUrl } from '@/lib/media-streaming';
import { AssetSlot, ProjectDataV2, StudioBlock, TimelineItem, VideoSceneDefinition } from '@/lib/types';
import { structureTimelineData } from '@/lib/timeline-adapters';

export interface SaveAsTemplateModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectId?: string;
  projectTitle: string;
  projectDescription?: string;
  activePresetId: string;
  items: TimelineItem[];
  layersState: any[];
  manualLayerCount: number;
  scenes?: VideoSceneDefinition[];
  assetSlots?: Record<string, AssetSlot>;
  styleTokens?: any;
  aiMetadata?: any;
  cards?: StudioBlock[];
  token?: string;
  onTemplateSaved?: (template: PersonalTemplate) => void;
}

const CATEGORIES: { id: TemplateCategory; label: string; icon: string }[] = [
  { id: 'promotional', label: 'ترويجي وإعلاني (Promotional)', icon: '📢' },
  { id: 'social_media', label: 'سوشيال ميديا (Social Media)', icon: '📱' },
  { id: 'ecommerce', label: 'متاجر وتجارة إلكترونية (E-Commerce)', icon: '🛍️' },
  { id: 'educational', label: 'تعليمي وشروحات (Educational)', icon: '🎓' },
  { id: 'youtube', label: 'يوتيوب وريلز (YouTube & Reels)', icon: '▶️' },
  { id: 'corporate', label: 'شركات وأعمال (Corporate)', icon: '💼' },
  { id: 'other', label: 'قالب عام (Other)', icon: '✨' },
];

const SLOT_ROLES: { id: SlotRoleType; label: string }[] = [
  { id: 'logo', label: 'شعار (Logo)' },
  { id: 'product_image', label: 'صورة منتج (Product Image)' },
  { id: 'main_footage', label: 'فيديو رئيسي (Main Footage)' },
  { id: 'supporting_visual', label: 'مرئي داعم (Supporting Visual)' },
  { id: 'ui_screenshot', label: 'لقطة شاشة واجهة (UI Screenshot)' },
  { id: 'custom', label: 'عنصر مخصص (Custom Slot)' },
];

export default function SaveAsTemplateModal({
  isOpen,
  onClose,
  projectId,
  projectTitle,
  projectDescription,
  activePresetId,
  items,
  layersState,
  manualLayerCount,
  scenes,
  assetSlots = {},
  styleTokens,
  aiMetadata,
  cards = [],
  token,
  onTemplateSaved,
}: SaveAsTemplateModalProps) {
  const [name, setName] = useState(projectTitle ? `${projectTitle} (قالب)` : 'قالب جديد');
  const [description, setDescription] = useState(projectDescription || '');
  const [category, setCategory] = useState<TemplateCategory>('promotional');
  const [tagInput, setTagInput] = useState('');
  const [tags, setTags] = useState<string[]>(['Muejam', 'Studio']);
  const [preserveBrandAssets, setPreserveBrandAssets] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingBlobs, setIsUploadingBlobs] = useState(false);

  // Eligible visual clips that can be designated as slots
  const visualClips = useMemo(() => {
    return items.filter((item) => item.type === 'image' || item.type === 'video');
  }, [items]);

  // Selected slot configuration state (clipId -> slot role)
  const [slotSelections, setSlotSelections] = useState<
    Record<string, { enabled: boolean; role: SlotRoleType; label: string }>
  >(() => {
    const initial: Record<string, { enabled: boolean; role: SlotRoleType; label: string }> = {};
    for (const clip of visualClips) {
      // Check if this clip is already an existing slot
      const existingSlot = Object.values(assetSlots).find(
        (s) => s.targetClipId === clip.id || s.slotId === clip.slotId
      );

      let defaultRole: SlotRoleType = 'supporting_visual';
      const lowerName = (clip.name || '').toLowerCase();
      if (lowerName.includes('logo') || lowerName.includes('شعار')) {
        defaultRole = 'logo';
      } else if (lowerName.includes('product') || lowerName.includes('منتج')) {
        defaultRole = 'product_image';
      } else if (lowerName.includes('ui') || lowerName.includes('screen')) {
        defaultRole = 'ui_screenshot';
      }

      initial[clip.id] = {
        enabled: Boolean(existingSlot || defaultRole === 'logo' || defaultRole === 'product_image'),
        role: (existingSlot?.metadata?.slotRole as SlotRoleType) || defaultRole,
        label: existingSlot?.label || clip.name || `Asset Slot (${defaultRole})`,
      };
    }
    return initial;
  });

  // Calculate project duration
  const totalDuration = useMemo(() => {
    let max = 0;
    for (const item of items) {
      const end = (item.start || 0) + (item.duration || 0);
      if (end > max) max = end;
    }
    return Math.round(max * 10) / 10;
  }, [items]);

  // Pre-save audit: check for transient blob URLs
  const transientBlobItems = useMemo(() => {
    const blobs: { id: string; name: string; url: string; field: string }[] = [];
    for (const item of items) {
      if (item.content?.startsWith('blob:')) {
        blobs.push({ id: item.id, name: item.name || item.id, url: item.content, field: 'content' });
      } else if (item.url?.startsWith('blob:')) {
        blobs.push({ id: item.id, name: item.name || item.id, url: item.url, field: 'url' });
      }
    }
    return blobs;
  }, [items]);

  const handleAddTag = () => {
    const trimmed = tagInput.trim();
    if (trimmed && !tags.includes(trimmed)) {
      setTags([...tags, trimmed]);
      setTagInput('');
    }
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setTags(tags.filter((t) => t !== tagToRemove));
  };

  // Auto-upload transient blob URLs before saving
  const handleAutoFixBlobs = async () => {
    if (transientBlobItems.length === 0) return;
    setIsUploadingBlobs(true);
    const toastId = toast.loading(`جاري رفع ${transientBlobItems.length} أصل محلي إلى التخزين السحابي...`);

    try {
      for (const blobItem of transientBlobItems) {
        const response = await fetch(blobItem.url);
        const blob = await response.blob();
        const file = new File([blob], `asset-${blobItem.id}.bin`, { type: blob.type });

        const formData = new FormData();
        formData.append('file', file);
        if (projectId) formData.append('project_id', projectId);

        const uploadRes = await fetch('/api/upload', {
          method: 'POST',
          body: formData,
        });

        if (uploadRes.ok) {
          const data = await uploadRes.json();
          const durableUrl = data.url || data.fileUrl;
          if (durableUrl) {
            // Update item in place
            const target = items.find((i) => i.id === blobItem.id);
            if (target) {
              if (blobItem.field === 'content') target.content = durableUrl;
              if (blobItem.field === 'url') target.url = durableUrl;
            }
          }
        }
      }
      toast.success('تم رفع جميع الأصول بنجاح إلى التخزين السحابي!', { id: toastId });
    } catch (err) {
      console.error('Blob upload error:', err);
      toast.error('تعذر رفع بعض الأصول المحلية.', { id: toastId });
    } finally {
      setIsUploadingBlobs(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error('يرجى تحديد اسم للقالب');
      return;
    }

    if (transientBlobItems.length > 0) {
      toast.error('يوجد ملفات مؤقتة (blob:). يرجى الضغط على زر رفع الأصول السحابية أولاً.');
      return;
    }

    setIsSaving(true);
    const toastId = toast.loading('جاري حفظ القالب الشخصي...');

    try {
      // 1. Build updated asset slots mapping based on user selection
      const updatedSlots: Record<string, AssetSlot> = { ...assetSlots };
      const slotsConfig: TemplateSlotConfig[] = [];

      for (const clip of visualClips) {
        const sel = slotSelections[clip.id];
        if (sel && sel.enabled) {
          const slotId = clip.slotId || `slot_${clip.id.slice(0, 8)}`;
          clip.slotId = slotId;

          const slot: AssetSlot = {
            id: slotId,
            slotId,
            label: sel.label || clip.name || `Slot ${sel.role}`,
            allowedTypes: clip.type === 'video' ? ['video', 'image'] : ['image', 'video'],
            targetClipId: clip.id,
            timelineItemId: clip.id,
            defaultAssetUrl: (typeof clip.url === 'string' && isActualMediaUrl(clip.url) ? clip.url : '') || (typeof clip.content === 'string' && isActualMediaUrl(clip.content) ? clip.content : undefined),
            defaultContent: (typeof clip.url === 'string' && isActualMediaUrl(clip.url) ? clip.url : '') || (typeof clip.content === 'string' && isActualMediaUrl(clip.content) ? clip.content : undefined),
            currentAssetUrl: (typeof clip.url === 'string' && isActualMediaUrl(clip.url) ? clip.url : '') || (typeof clip.content === 'string' && isActualMediaUrl(clip.content) ? clip.content : undefined),
            assignedContent: (typeof clip.url === 'string' && isActualMediaUrl(clip.url) ? clip.url : '') || (typeof clip.content === 'string' && isActualMediaUrl(clip.content) ? clip.content : undefined),
            fit: (clip.transform?.fit as any) || 'cover',
            isReplaced: false,
            metadata: {
              slotRole: sel.role,
              sceneId: clip.sceneId,
              originalClipName: clip.name,
            },
          };

          updatedSlots[slotId] = slot;

          slotsConfig.push({
            slotId,
            label: slot.label,
            slotRole: sel.role,
            allowedTypes: slot.allowedTypes,
            targetClipId: clip.id,
            isReplaceable: true,
            required: sel.role === 'logo' || sel.role === 'product_image',
            originalAssetUrl: slot.defaultAssetUrl,
          });
        }
      }

      // 2. Structure native ProjectDataV2
      const structuredData: ProjectDataV2 = structureTimelineData(
        items,
        manualLayerCount,
        activePresetId,
        layersState,
        {
          scenes,
          assetSlots: updatedSlots,
          styleTokens,
          aiMetadata,
        }
      );

      // Find first visual clip for poster thumbnail
      const thumbClip = visualClips.find((c) => isActualMediaUrl(c.url) || isActualMediaUrl(c.content));
      const thumbUrl = (typeof thumbClip?.url === 'string' && isActualMediaUrl(thumbClip.url) ? thumbClip.url : '') || (typeof thumbClip?.content === 'string' && isActualMediaUrl(thumbClip.content) ? thumbClip.content : undefined);

      // 3. Save via Template API
      const payload: SaveTemplatePayload = {
        name: name.trim(),
        description: description.trim(),
        category,
        tags,
        preserveBrandAssets,
        slotsConfig,
        projectData: structuredData,
        voiceBlocks: cards,
        sourceProjectId: projectId,
        thumbnailUrl: thumbUrl,
        aspectRatio: activePresetId,
        duration: totalDuration,
      };

      const saved = await saveCurrentProjectAsTemplate(payload, token);

      toast.success(`تم حفظ القالب "${saved.name}" في مكتبتك الشخصية بنجاح!`, { id: toastId });
      if (onTemplateSaved) onTemplateSaved(saved);
      onClose();
    } catch (err: any) {
      console.error('Save template error:', err);
      toast.error(err?.message || 'فشل حفظ القالب.', { id: toastId });
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn">
      <div
        className="relative w-full max-w-2xl bg-[#091522] border border-[#1E3A5F] rounded-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden text-slate-100"
        dir="rtl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#1E3A5F] flex items-center justify-between bg-[#0B1E32]/70">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-[#00A6FB]/20 to-purple-500/20 border border-[#00A6FB]/40 flex items-center justify-center text-[#00A6FB]">
              <LayoutTemplate className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                حفظ المشروع كقالب شخصي
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#00A6FB]/20 text-[#00A6FB] border border-[#00A6FB]/30">
                  {activePresetId} • {totalDuration} ثانية
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                احفظ جميع المشاهد والطبقات والمؤثرات كقالب قابل لإعادة الاستخدام مع خانات استبدال ذكية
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

        {/* Content Form */}
        <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-6 space-y-6 custom-scrollbar">
          {/* Pre-save Transient Blob Warning */}
          {transientBlobItems.length > 0 && (
            <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                <span>تنبيه أمان التخزين السحابي: تم العثور على أصول محلية مؤقتة (blob:)</span>
              </div>
              <p className="text-xs text-amber-200/80 leading-relaxed">
                يحتوي المشروع على {transientBlobItems.length} ملف محلي لم يتم رفعه بعد إلى وحدة التخزين الدائمة (Wasabi S3).
                لا يمكن حفظ القالب بروابط مؤقتة حتى تكون متاحة دائمًا عند إنشاء مشاريع جديدة.
              </p>
              <button
                type="button"
                onClick={handleAutoFixBlobs}
                disabled={isUploadingBlobs}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs flex items-center gap-2 transition-all disabled:opacity-50"
              >
                {isUploadingBlobs ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Upload className="w-4 h-4" />
                )}
                <span>رفع الأصول تلقائيًا إلى السحابة وتثبيتها</span>
              </button>
            </div>
          )}

          {/* Section 1: Basic Metadata */}
          <div className="space-y-4">
            <h3 className="text-sm font-semibold text-[#00A6FB] flex items-center gap-2 border-b border-[#1E3A5F]/50 pb-2">
              <Sparkles className="w-4 h-4" />
              <span>البيانات الأساسية للقالب</span>
            </h3>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">اسم القالب *</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="مثال: إعلان ترويجي لتطبيق توصيل 30 ثانية"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#030D16] border border-[#1E3A5F] text-sm text-white focus:outline-none focus:border-[#00A6FB] transition-colors"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">الوصف (اختياري)</label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="اكتب ملاحظات حول أسلوب القالب، الجمهور المستهدف، أو نصائح الاستخدام..."
                rows={2}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#030D16] border border-[#1E3A5F] text-sm text-white focus:outline-none focus:border-[#00A6FB] transition-colors resize-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">التصنيف</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as TemplateCategory)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#030D16] border border-[#1E3A5F] text-sm text-white focus:outline-none focus:border-[#00A6FB] transition-colors"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.icon} {cat.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">الوسوم (Tags)</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddTag();
                      }
                    }}
                    placeholder="أضف وسم ثم اضغط Enter..."
                    className="flex-1 px-3 py-2 rounded-xl bg-[#030D16] border border-[#1E3A5F] text-xs text-white focus:outline-none focus:border-[#00A6FB]"
                  />
                  <button
                    type="button"
                    onClick={handleAddTag}
                    className="px-3 py-2 rounded-xl bg-[#1E3A5F] hover:bg-[#2A4D7A] text-xs font-bold text-white transition-colors"
                  >
                    إضافة
                  </button>
                </div>
                {tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {tags.map((t) => (
                      <span
                        key={t}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#00A6FB]/15 border border-[#00A6FB]/30 text-[#00A6FB] text-[11px]"
                      >
                        #{t}
                        <button
                          type="button"
                          onClick={() => handleRemoveTag(t)}
                          className="hover:text-red-400 transition-colors"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Section 2: Brand Assets Preservation */}
          <div className="p-4 rounded-xl bg-[#071320] border border-[#1E3A5F] space-y-3">
            <div className="flex items-start gap-3">
              <input
                type="checkbox"
                id="preserveBrand"
                checked={preserveBrandAssets}
                onChange={(e) => setPreserveBrandAssets(e.target.checked)}
                className="mt-1 w-4 h-4 rounded text-[#00A6FB] focus:ring-[#00A6FB] border-[#1E3A5F] bg-[#030D16] cursor-pointer"
              />
              <label htmlFor="preserveBrand" className="text-xs cursor-pointer select-none space-y-1">
                <span className="font-bold text-white block">حفظ أصول العلامة التجارية الحالية كافتراضية</span>
                <span className="text-slate-400 block text-[11px] leading-relaxed">
                  إذا تم التفعيل، سيحتفظ القالب بالشعار الحالي وصور المنتج كأصول مرئية افتراضية في أي مشروع جديد يُنشأ منه.
                  إذا تم إلغاء التفعيل، سيتم إفراغ خانات الشعار والمنتج ليقوم المستخدم بتعيين أصول علامته التجارية فورًا.
                </span>
              </label>
            </div>
          </div>

          {/* Section 3: Replaceable Asset Slots Setup */}
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-[#1E3A5F]/50 pb-2">
              <h3 className="text-sm font-semibold text-[#00A6FB] flex items-center gap-2">
                <Layers className="w-4 h-4" />
                <span>تعيين خانات الاستبدال الذكية (Asset Slots)</span>
              </h3>
              <span className="text-[11px] text-slate-400">
                {Object.values(slotSelections).filter((s) => s.enabled).length} خانة محددة
              </span>
            </div>

            <p className="text-xs text-slate-400 leading-relaxed">
              اختر المقاطع والصور التي ترغب في جعلها خانات قابلة للاستبدال (مثل الشعار، لقطات الشاشة، صور المنتجات).
              سيتمكن المستخدم من استبدالها بضغطة زر دون المساس بتوقيت المشهد أو التحريكات.
            </p>

            {visualClips.length === 0 ? (
              <div className="p-4 rounded-xl bg-[#030D16] border border-[#1E3A5F]/40 text-center text-xs text-slate-400">
                لا توجد مقاطع فيديو أو صور على الخط الزمني لتحويلها إلى خانات استبدال.
              </div>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto custom-scrollbar pr-1">
                {visualClips.map((clip) => {
                  const sel = slotSelections[clip.id] || {
                    enabled: false,
                    role: 'supporting_visual',
                    label: clip.name || 'Slot',
                  };

                  return (
                    <div
                      key={clip.id}
                      className={`p-3 rounded-xl border transition-all flex items-center gap-3 ${
                        sel.enabled
                          ? 'bg-[#0A2540]/60 border-[#00A6FB]/40'
                          : 'bg-[#030D16]/50 border-[#1E3A5F]/40 opacity-75'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={sel.enabled}
                        onChange={(e) => {
                          setSlotSelections({
                            ...slotSelections,
                            [clip.id]: { ...sel, enabled: e.target.checked },
                          });
                        }}
                        className="w-4 h-4 rounded text-[#00A6FB] focus:ring-[#00A6FB] border-[#1E3A5F] bg-[#030D16] cursor-pointer"
                      />

                      {/* Mini Thumbnail */}
                      <div className="w-10 h-10 rounded-lg bg-black/60 border border-slate-700 overflow-hidden shrink-0 flex items-center justify-center">
                        {(() => {
                          const mediaUrl = isActualMediaUrl(clip.url)
                            ? clip.url
                            : isActualMediaUrl(clip.content)
                            ? clip.content
                            : null;
                          if (!mediaUrl) {
                            return <Layers className="w-4 h-4 text-slate-500" />;
                          }
                          return clip.type === 'video' ? (
                            <video src={mediaUrl} className="w-full h-full object-cover" muted />
                          ) : (
                            <img src={mediaUrl} alt="" className="w-full h-full object-cover" />
                          );
                        })()}
                      </div>

                      {/* Clip & Slot Details */}
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-semibold text-slate-200 truncate">
                          {clip.name || `Clip (${clip.type})`}
                        </div>
                        <div className="text-[10px] text-slate-400 flex items-center gap-2">
                          <span>البداية: {clip.start.toFixed(1)}ث</span>
                          <span>المدة: {clip.duration.toFixed(1)}ث</span>
                        </div>
                      </div>

                      {/* Slot Role Picker */}
                      {sel.enabled && (
                        <select
                          value={sel.role}
                          onChange={(e) => {
                            setSlotSelections({
                              ...slotSelections,
                              [clip.id]: { ...sel, role: e.target.value as SlotRoleType },
                            });
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[#030D16] border border-[#1E3A5F] text-xs text-[#00A6FB] focus:outline-none cursor-pointer"
                        >
                          {SLOT_ROLES.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.label}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </form>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-[#1E3A5F] bg-[#0B1E32]/70 flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-[#1E3A5F] text-slate-300 hover:text-white hover:bg-white/5 text-xs font-medium transition-colors"
          >
            إلغاء
          </button>

          <button
            onClick={handleSave}
            disabled={isSaving || transientBlobItems.length > 0}
            className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#00A6FB] to-blue-600 hover:from-[#0095e0] hover:to-blue-700 text-white font-bold text-xs flex items-center gap-2 shadow-lg shadow-[#00A6FB]/25 transition-all disabled:opacity-50 disabled:cursor-not-allowed hover:scale-[1.02] active:scale-95"
          >
            {isSaving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>جاري الحفظ...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>حفظ القالب في مكتبتي</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
