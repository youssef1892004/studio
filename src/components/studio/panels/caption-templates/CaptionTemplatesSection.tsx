'use client';

import React, { useState, useEffect } from 'react';
import { 
  Sparkles, 
  Check, 
  Sliders, 
  Eye, 
  Layers, 
  Zap, 
  Play, 
  ShieldCheck,
  ChevronRight,
  ExternalLink,
  BookmarkCheck,
  Trash2
} from 'lucide-react';
import toast from 'react-hot-toast';
import { 
  CAPTION_TEMPLATES_LIST, 
  CaptionTemplateDefinition, 
  CaptionTemplateId,
  CaptionStyleConfig 
} from '@/lib/caption-templates';
import { applyCaptionTemplateToItems } from '@/lib/caption-templates/applyTemplate';
import { CaptionTemplateCustomizeModal } from './CaptionTemplateCustomizeModal';
import { TimelineItem } from '@/lib/types';

interface SavedCustomPreset {
  id: string;
  name: string;
  baseTemplateId: CaptionTemplateId;
  config: CaptionStyleConfig;
  createdAt: string;
}

interface CaptionTemplatesSectionProps {
  timelineItems?: TimelineItem[];
  selectedItem?: any;
  onApplyCaptionDesignPlan?: (plan: any, selectedIds?: string[]) => void;
  onAddText?: (type: string, customStyle?: any, customContent?: string) => void;
  onSeek?: (time: number) => void;
  onSelectItem?: (id: string) => void;
}

export const CaptionTemplatesSection: React.FC<CaptionTemplatesSectionProps> = ({
  timelineItems = [],
  selectedItem,
  onApplyCaptionDesignPlan,
  onAddText,
  onSeek,
  onSelectItem,
}) => {
  const [selectedTemplateForCustomizing, setSelectedTemplateForCustomizing] = useState<CaptionTemplateDefinition | null>(null);
  const [savedPresets, setSavedPresets] = useState<SavedCustomPreset[]>([]);

  // Load saved custom presets from localStorage
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem('muejam_custom_caption_presets');
      if (raw) {
        setSavedPresets(JSON.parse(raw));
      }
    } catch {
      // ignore
    }
  }, []);

  const handleSaveCustomPreset = (name: string, templateId: string, config: CaptionStyleConfig) => {
    const newPreset: SavedCustomPreset = {
      id: `preset_${Date.now()}`,
      name,
      baseTemplateId: templateId as CaptionTemplateId,
      config,
      createdAt: new Date().toISOString(),
    };
    const updated = [newPreset, ...savedPresets];
    setSavedPresets(updated);
    try {
      localStorage.setItem('muejam_custom_caption_presets', JSON.stringify(updated));
      toast.success(`تم حفظ القالب المخصص "${name}" بنجاح! ⭐`);
    } catch {
      toast.error('تعذر حفظ القالب في التخزين المحلي');
    }
  };

  const handleDeleteSavedPreset = (id: string, name: string) => {
    const updated = savedPresets.filter((p) => p.id !== id);
    setSavedPresets(updated);
    try {
      localStorage.setItem('muejam_custom_caption_presets', JSON.stringify(updated));
      toast.success(`تم حذف القالب "${name}"`);
    } catch {
      // ignore
    }
  };

  // Filter caption items from timeline
  const captionClips = timelineItems.filter(
    (item) => (item.type === 'text' || item.type === 'subtitle') && item.content
  );

  const isCurrentItemSelectedCaption = Boolean(
    selectedItem && (selectedItem.type === 'text' || selectedItem.type === 'subtitle') && selectedItem.content
  );

  const sampleCaptionText = isCurrentItemSelectedCaption
    ? selectedItem.content
    : captionClips[0]?.content || 'كابشن تجريبي متحرك وسلس للمحتوى';

  // Apply template action handler
  const handleApplyTemplate = (
    template: CaptionTemplateDefinition,
    scope: 'selected' | 'all',
    customConfig?: Partial<CaptionStyleConfig>
  ) => {
    if (!onApplyCaptionDesignPlan) {
      toast.error('ميزة تطبيق القوالب غير متوفرة حالياً');
      return;
    }

    if (captionClips.length === 0) {
      // If no captions exist on the timeline, add one as new clip
      if (onAddText) {
        onAddText('custom', {
          ...template.defaultStyle,
          captionTemplate: template.id,
          templateConfig: customConfig || template.defaultStyle,
        }, 'كابشن جديد');
        toast.success(`تمت إضافة كابشن جديد بنمط "${template.nameArabic}" إلى التايملاين! 🎨`);
        return;
      }
      toast.error('لا توجد نصوص أو كابشنات في التايملاين لتطبيق القالب عليها');
      return;
    }

    const targetIds = scope === 'selected' && isCurrentItemSelectedCaption
      ? [selectedItem.id]
      : undefined;

    const { plan, appliedCount } = applyCaptionTemplateToItems(
      timelineItems,
      template.id,
      customConfig,
      targetIds,
      true // Enable context-aware semantic emphasis
    );

    if (appliedCount === 0) {
      toast.error('لم يتم العثور على كابشنات مستهدفة للتطبيق');
      return;
    }

    onApplyCaptionDesignPlan(plan, targetIds);

    // Jump preview playhead to first applied caption
    if (captionClips[0]?.start !== undefined && onSeek) {
      onSeek(captionClips[0].start);
    }

    toast.success(
      scope === 'selected'
        ? `✅ تم تطبيق قالب "${template.nameArabic}" على الكابشن المحدد وحفظ التعديلات!`
        : `🎉 تم تطبيق قالب "${template.nameArabic}" على كافة كابشنات الفيديو (${appliedCount}) وحفظها!`
    );

    setSelectedTemplateForCustomizing(null);
  };

  return (
    <div className="space-y-4">
      {/* Category Header */}
      <div className="flex items-center justify-between pb-1">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-lg bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center text-white shadow-sm">
            <Sparkles className="w-3.5 h-3.5" />
          </div>
          <div>
            <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
              <span>Caption Templates • قوالب الكابشن</span>
              <span className="text-[9px] bg-purple-500/20 text-purple-300 px-1.5 py-0.2 rounded border border-purple-500/30">
                Remotion Styles
              </span>
            </h3>
            <p className="text-[10px] text-gray-400">
              قوالب كابشن احترافية جاهزة بأسلوب Remotion لا تغير نص الكابشن الأصلي
            </p>
          </div>
        </div>

        {captionClips.length > 0 && (
          <span className="text-[10px] bg-white/5 border border-white/10 px-2 py-0.5 rounded-full text-gray-300 font-mono">
            {captionClips.length} كابشن
          </span>
        )}
      </div>

      {/* Saved Custom Presets Section (if any) */}
      {savedPresets.length > 0 && (
        <div className="p-3 rounded-xl bg-purple-950/20 border border-purple-500/30 space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-purple-300">
            <span className="flex items-center gap-1.5">
              <BookmarkCheck className="w-3.5 h-3.5 text-amber-400" />
              <span>قوالبي المخصصة المحفوظة ({savedPresets.length})</span>
            </span>
          </div>
          <div className="space-y-1.5">
            {savedPresets.map((saved) => (
              <div
                key={saved.id}
                className="flex items-center justify-between p-2 rounded-lg bg-black/40 border border-white/10 hover:border-purple-500/40 transition-all text-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-purple-400" />
                  <span className="font-semibold text-white">{saved.name}</span>
                  <span className="text-[10px] text-gray-400 font-mono">({saved.baseTemplateId})</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const baseTpl = CAPTION_TEMPLATES_LIST.find((t) => t.id === saved.baseTemplateId) || CAPTION_TEMPLATES_LIST[0];
                      handleApplyTemplate(baseTpl, 'all', saved.config);
                    }}
                    className="px-2 py-1 bg-purple-600/80 hover:bg-purple-600 text-white rounded text-[10px] font-bold"
                  >
                    تطبيق
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteSavedPreset(saved.id, saved.name)}
                    className="p-1 text-gray-400 hover:text-red-400 transition-colors"
                    title="حذف القالب"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Templates Cards Grid */}
      <div className="space-y-3">
        {CAPTION_TEMPLATES_LIST.map((template) => {
          const isSelected = selectedItem?.textStyle?.captionTemplate === template.id;

          return (
            <div
              key={template.id}
              className={`p-3.5 rounded-xl bg-gradient-to-br from-white/[0.04] to-white/[0.01] border transition-all duration-200 group ${
                isSelected
                  ? 'border-purple-500 shadow-[0_0_20px_rgba(168,85,247,0.25)] bg-purple-950/20'
                  : 'border-white/10 hover:border-white/30 hover:bg-white/[0.06]'
              }`}
            >
              {/* Card Header & Preview Mini Box */}
              <div className="flex items-start justify-between gap-3 mb-2.5">
                <div className="flex items-center gap-2.5">
                  <div className={`w-8 h-8 rounded-lg bg-gradient-to-br ${template.tagColor} flex items-center justify-center text-white font-bold text-xs shadow-md shrink-0`}>
                    {template.tag.slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-white group-hover:text-purple-200 transition-colors flex items-center gap-1.5">
                      <span>{template.nameArabic}</span>
                      <span className="text-[10px] text-gray-400 font-normal">({template.name})</span>
                    </h4>
                    <p className="text-[10px] text-gray-400 line-clamp-1 mt-0.5" title={template.descriptionArabic}>
                      {template.descriptionArabic}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <span className="text-[9px] px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-gray-300 font-medium">
                    {template.tagArabic}
                  </span>
                </div>
              </div>

              {/* Visual Live Demonstration Banner */}
              <div
                className="w-full h-14 rounded-lg bg-black/60 border border-white/5 flex items-center justify-center p-2 mb-3 overflow-hidden select-none"
                style={{
                  backgroundImage: 'radial-gradient(circle at center, rgba(30,27,75,0.4) 0%, rgba(3,7,18,0.8) 100%)',
                }}
              >
                {template.id === 'caption_moving_pill' ? (
                  <div className="flex items-center gap-1.5 text-xs font-bold" dir="rtl">
                    <span className="text-white/80">هذا كابشن</span>
                    <span className="bg-indigo-600 text-white px-2 py-0.5 rounded-full text-[11px] shadow-sm font-black animate-pulse">
                      متحرك
                    </span>
                    <span className="text-white/80">بالكامل</span>
                  </div>
                ) : template.id === 'caption_popping_word' ? (
                  <div className="flex items-center gap-1.5 text-xs font-black text-white" dir="rtl">
                    <span>كلمات</span>
                    <span className="text-yellow-400 text-sm scale-110 drop-shadow-[0_0_8px_rgba(250,204,21,0.6)]">
                      تقفز
                    </span>
                    <span>بدقة</span>
                  </div>
                ) : template.id === 'caption_rounded' ? (
                  <div className="bg-slate-900/90 text-slate-100 text-xs font-extrabold px-4 py-1.5 rounded-full border border-slate-700/60 shadow-md" dir="rtl">
                    كبسولة مستديرة مريحة
                  </div>
                ) : template.id === 'caption_word_highlight' ? (
                  <div className="flex items-center gap-1.5 text-xs font-bold text-white" dir="rtl">
                    <span>تمييز</span>
                    <span className="text-cyan-400 font-black drop-shadow-[0_0_8px_rgba(6,182,212,0.6)]">
                      لوني
                    </span>
                    <span>فوري</span>
                  </div>
                ) : (
                  <div className="bg-black/70 text-white text-xs font-bold px-3 py-1 rounded-md border border-white/10" dir="rtl">
                    كابشن كلاسيكي أنيق
                  </div>
                )}
              </div>

              {/* Action Buttons Row */}
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/5">
                <button
                  type="button"
                  onClick={() => setSelectedTemplateForCustomizing(template)}
                  className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white text-[11px] font-medium flex items-center gap-1 transition-all"
                  title="تعديل الخط والألوان والحركات"
                >
                  <Sliders className="w-3 h-3 text-purple-400" />
                  <span>تخصيص</span>
                </button>

                <div className="flex items-center gap-1.5">
                  {isCurrentItemSelectedCaption && (
                    <button
                      type="button"
                      onClick={() => handleApplyTemplate(template, 'selected')}
                      className="px-2.5 py-1.5 rounded-lg bg-indigo-600/30 hover:bg-indigo-600 text-indigo-200 hover:text-white border border-indigo-500/40 text-[11px] font-bold flex items-center gap-1 transition-all shadow-sm"
                      title="تطبيق على الكابشن المحدد في التايملاين"
                    >
                      <Check className="w-3 h-3" />
                      <span>للمحدد</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleApplyTemplate(template, 'all')}
                    className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white text-[11px] font-bold flex items-center gap-1 transition-all shadow-md"
                    title="تطبيق على كافة الكابشنات في التايملاين"
                  >
                    <Check className="w-3 h-3" />
                    <span>تطبيق على الكل</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Customization Modal */}
      {selectedTemplateForCustomizing && (
        <CaptionTemplateCustomizeModal
          isOpen={Boolean(selectedTemplateForCustomizing)}
          onClose={() => setSelectedTemplateForCustomizing(null)}
          template={selectedTemplateForCustomizing}
          sampleText={sampleCaptionText}
          hasSelectedCaption={isCurrentItemSelectedCaption}
          onSaveCustomPreset={handleSaveCustomPreset}
          onApply={(config, scope) => {
            if (selectedTemplateForCustomizing) {
              handleApplyTemplate(selectedTemplateForCustomizing, scope, config);
            }
          }}
        />
      )}
    </div>
  );
};
