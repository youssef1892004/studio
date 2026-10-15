'use client';

import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { 
  X, 
  Check, 
  Sparkles, 
  Sliders, 
  Eye, 
  Type, 
  Palette, 
  Square, 
  Layers, 
  Clock,
  RotateCcw,
  BookmarkPlus,
  Save
} from 'lucide-react';
import toast from 'react-hot-toast';
import { 
  CaptionTemplateDefinition, 
  CaptionStyleConfig 
} from '@/lib/caption-templates/types';

interface CaptionTemplateCustomizeModalProps {
  isOpen: boolean;
  onClose: () => void;
  template: CaptionTemplateDefinition;
  sampleText?: string;
  onApply: (config: CaptionStyleConfig, scope: 'selected' | 'all') => void;
  hasSelectedCaption: boolean;
  onSaveCustomPreset?: (name: string, templateId: string, config: CaptionStyleConfig) => void;
}

export const CaptionTemplateCustomizeModal: React.FC<CaptionTemplateCustomizeModalProps> = ({
  isOpen,
  onClose,
  template,
  sampleText = 'هذا نموذج لتطبيق قالب الكابشن الاحترافي في استوديو معجم',
  onApply,
  hasSelectedCaption,
  onSaveCustomPreset,
}) => {
  const [config, setConfig] = useState<CaptionStyleConfig>({ ...template.defaultStyle });
  const [isSavingPreset, setIsSavingPreset] = useState(false);
  const [customPresetName, setCustomPresetName] = useState('');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Update config when template changes
  useEffect(() => {
    setConfig({ ...template.defaultStyle });
  }, [template]);

  // Handle ESC key and prevent body scroll when modal is open
  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) {
      window.addEventListener('keydown', handleEsc);
      document.body.style.overflow = 'hidden';
    }
    return () => {
      window.removeEventListener('keydown', handleEsc);
      document.body.style.overflow = 'unset';
    };
  }, [isOpen, onClose]);

  if (!isOpen || !mounted || typeof document === 'undefined') return null;

  const handleReset = () => {
    setConfig({ ...template.defaultStyle });
  };

  const handleSavePreset = () => {
    const name = customPresetName.trim();
    if (!name) {
      toast.error('يرجى إدخال اسم للقالب المخصص');
      return;
    }
    if (onSaveCustomPreset) {
      onSaveCustomPreset(name, template.id, config);
    } else {
      // Local fallback
      try {
        const raw = localStorage.getItem('muejam_custom_caption_presets') || '[]';
        const list = JSON.parse(raw);
        list.push({
          id: `preset_${Date.now()}`,
          name,
          baseTemplateId: template.id,
          config,
          createdAt: new Date().toISOString(),
        });
        localStorage.setItem('muejam_custom_caption_presets', JSON.stringify(list));
        toast.success(`تم حفظ القالب المخصص "${name}" بنجاح! ⭐`);
      } catch (err) {
        toast.error('فشل حفظ القالب المخصص');
      }
    }
    setIsSavingPreset(false);
    setCustomPresetName('');
  };

  const isRtl = /[\u0600-\u06FF]/.test(sampleText);
  const words = sampleText.trim().split(/\s+/);
  const activeWordIndex = Math.min(words.length - 1, 2);

  return createPortal(
    <div 
      className="fixed inset-0 z-[9999999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div 
        dir="rtl"
        className="w-full max-w-2xl bg-[#0F1117] border border-white/15 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-white/10 bg-white/[0.02]">
          <div className="flex items-center gap-3">
            <div className={`w-9 h-9 rounded-xl bg-gradient-to-br ${template.tagColor} flex items-center justify-center text-white shadow-md`}>
              <Sliders className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <span>تخصيص {template.nameArabic}</span>
                <span className="text-[10px] bg-white/10 text-gray-300 px-2 py-0.5 rounded-full font-mono">
                  {template.id}
                </span>
              </h3>
              <p className="text-xs text-gray-400 mt-0.5">{template.descriptionArabic}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-white p-1.5 rounded-lg hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto space-y-6 custom-scrollbar">
          
          {/* Live Preview Canvas Box */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-gray-400 font-semibold">
              <span className="flex items-center gap-1.5">
                <Eye className="w-4 h-4 text-purple-400" />
                معاينة حية للقالب (Live Style Preview)
              </span>
              <span className="text-[11px] text-gray-500">نفس المظهر تماماً في العرض والتصدير</span>
            </div>

            <div 
              className="relative w-full h-44 rounded-xl border border-white/15 overflow-hidden flex items-center justify-center p-4 shadow-inner"
              style={{
                backgroundImage: 'radial-gradient(circle at center, #1E1B4B 0%, #030712 100%)',
              }}
            >
              {/* Grid Background Indicator */}
              <div 
                className="absolute inset-0 opacity-15 pointer-events-none"
                style={{
                  backgroundImage: 'linear-gradient(to right, rgba(255,255,255,0.1) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.1) 1px, transparent 1px)',
                  backgroundSize: '24px 24px',
                }}
              />

              {/* Rendered Caption Container */}
              <div
                className="inline-block transition-all duration-200 select-none max-w-full"
                style={{
                  backgroundColor: config.backgroundColor || undefined,
                  opacity: config.backgroundOpacity ?? 1,
                  borderRadius: `${config.borderRadius ?? 12}px`,
                  padding: `${config.paddingY ?? 10}px ${config.paddingX ?? 20}px`,
                  fontFamily: config.fontFamily || 'Cairo, sans-serif',
                  fontSize: `${Math.min(config.fontSize, 32)}px`,
                  fontWeight: config.fontWeight || 700,
                  color: config.textColor || '#FFFFFF',
                  direction: isRtl ? 'rtl' : 'ltr',
                  textAlign: config.textAlign || 'center',
                  boxShadow: '0 10px 25px -5px rgba(0,0,0,0.5)',
                }}
              >
                {template.id === 'caption_moving_pill' ? (
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {words.map((w, idx) => {
                      const isActive = idx === activeWordIndex;
                      return (
                        <span
                          key={idx}
                          dir="auto"
                          className={`inline-block px-3 py-1 rounded-full transition-all duration-150 ${
                            isActive ? 'shadow-md scale-105' : 'opacity-85'
                          }`}
                          style={{
                            backgroundColor: isActive ? (config.pillBgColor || '#6366F1') : 'transparent',
                            color: isActive ? (config.pillTextColor || '#FFFFFF') : (config.textColor || '#FFFFFF'),
                            fontWeight: isActive ? 900 : (config.fontWeight || 700),
                            unicodeBidi: 'isolate',
                          }}
                        >
                          {w}
                        </span>
                      );
                    })}
                  </div>
                ) : template.id === 'caption_popping_word' ? (
                  <div className="flex flex-wrap items-center justify-center gap-1.5 font-black">
                    {words.map((w, idx) => {
                      const isActive = idx === activeWordIndex;
                      return (
                        <span
                          key={idx}
                          dir="auto"
                          className="inline-block transition-transform duration-150"
                          style={{
                            color: isActive ? (config.highlightColor || '#FACC15') : (config.textColor || '#FFFFFF'),
                            transform: isActive ? `scale(${config.popScale || 1.18})` : 'scale(1)',
                            textShadow: isActive ? '0 0 16px rgba(250, 204, 21, 0.5)' : undefined,
                            unicodeBidi: 'isolate',
                          }}
                        >
                          {w}
                        </span>
                      );
                    })}
                  </div>
                ) : template.id === 'caption_word_highlight' ? (
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    {words.map((w, idx) => {
                      const isActive = idx === activeWordIndex;
                      return (
                        <span
                          key={idx}
                          dir="auto"
                          className="inline-block transition-colors duration-150"
                          style={{
                            color: isActive ? (config.highlightColor || '#38BDF8') : (config.textColor || '#FFFFFF'),
                            fontWeight: isActive ? 900 : (config.fontWeight || 700),
                            textShadow: isActive ? '0 0 12px rgba(56, 189, 248, 0.45)' : undefined,
                            unicodeBidi: 'isolate',
                          }}
                        >
                          {w}
                        </span>
                      );
                    })}
                  </div>
                ) : (
                  <div className="whitespace-pre-wrap">{sampleText}</div>
                )}
              </div>
            </div>
          </div>

          {/* Controls Grid */}
          <div className="grid grid-cols-2 gap-4">
            
            {/* Font Family */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-gray-300 flex items-center gap-1.5">
                <Type className="w-3.5 h-3.5 text-blue-400" />
                نوع الخط (Font Family)
              </label>
              <select
                value={config.fontFamily}
                onChange={(e) => setConfig({ ...config, fontFamily: e.target.value })}
                className="w-full bg-[#181B24] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-purple-500"
              >
                <option value="Cairo, sans-serif">Cairo (عربي واحترافي)</option>
                <option value="Inter, sans-serif">Inter (عالمي ونظيف)</option>
                <option value="'Readex Pro', sans-serif">Readex Pro (حديث وجذاب)</option>
                <option value="Amiri, serif">Amiri (أنيق وكلاسيكي)</option>
              </select>
            </div>

            {/* Font Size */}
            <div className="space-y-1.5">
              <div className="flex justify-between items-center text-xs font-semibold text-gray-300">
                <span>حجم الخط: {config.fontSize}px</span>
              </div>
              <input
                type="range"
                min="20"
                max="60"
                step="2"
                value={config.fontSize}
                onChange={(e) => setConfig({ ...config, fontSize: Number(e.target.value) })}
                className="w-full accent-purple-500 cursor-pointer"
              />
            </div>

            {/* Text Color */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-gray-300 flex items-center gap-1.5">
                <Palette className="w-3.5 h-3.5 text-amber-400" />
                لون النص الرئيسي
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={config.textColor}
                  onChange={(e) => setConfig({ ...config, textColor: e.target.value })}
                  className="w-8 h-8 rounded-lg border-0 cursor-pointer bg-transparent"
                />
                <input
                  type="text"
                  value={config.textColor}
                  onChange={(e) => setConfig({ ...config, textColor: e.target.value })}
                  className="flex-1 bg-[#181B24] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono uppercase"
                />
              </div>
            </div>

            {/* Pill or Highlight Color */}
            {(template.id === 'caption_moving_pill' || template.id === 'caption_popping_word' || template.id === 'caption_word_highlight') && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-gray-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-yellow-400" />
                  {template.id === 'caption_moving_pill' ? 'لون الكبسولة المميزة' : 'لون الكلمة المميزة (Highlight)'}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={template.id === 'caption_moving_pill' ? (config.pillBgColor || '#6366F1') : (config.highlightColor || '#FACC15')}
                    onChange={(e) => {
                      if (template.id === 'caption_moving_pill') {
                        setConfig({ ...config, pillBgColor: e.target.value });
                      } else {
                        setConfig({ ...config, highlightColor: e.target.value });
                      }
                    }}
                    className="w-8 h-8 rounded-lg border-0 cursor-pointer bg-transparent"
                  />
                  <input
                    type="text"
                    value={template.id === 'caption_moving_pill' ? (config.pillBgColor || '#6366F1') : (config.highlightColor || '#FACC15')}
                    onChange={(e) => {
                      if (template.id === 'caption_moving_pill') {
                        setConfig({ ...config, pillBgColor: e.target.value });
                      } else {
                        setConfig({ ...config, highlightColor: e.target.value });
                      }
                    }}
                    className="flex-1 bg-[#181B24] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono uppercase"
                  />
                </div>
              </div>
            )}

            {/* Background Color */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-gray-300 flex items-center gap-1.5">
                <Square className="w-3.5 h-3.5 text-zinc-400" />
                لون الخلفية
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={config.backgroundColor || '#000000'}
                  onChange={(e) => setConfig({ ...config, backgroundColor: e.target.value })}
                  className="w-8 h-8 rounded-lg border-0 cursor-pointer bg-transparent"
                />
                <input
                  type="text"
                  value={config.backgroundColor || '#000000'}
                  onChange={(e) => setConfig({ ...config, backgroundColor: e.target.value })}
                  className="flex-1 bg-[#181B24] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono uppercase"
                />
              </div>
            </div>

            {/* Background Opacity */}
            <div className="space-y-1.5">
              <div className="flex justify-between items-center text-xs font-semibold text-gray-300">
                <span>شفافية الخلفية: {Math.round((config.backgroundOpacity ?? 0.8) * 100)}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={config.backgroundOpacity ?? 0.8}
                onChange={(e) => setConfig({ ...config, backgroundOpacity: Number(e.target.value) })}
                className="w-full accent-purple-500 cursor-pointer"
              />
            </div>

            {/* Border Radius */}
            <div className="space-y-1.5">
              <div className="flex justify-between items-center text-xs font-semibold text-gray-300">
                <span>استدارة الزوايا (Corner Radius): {config.borderRadius ?? 12}px</span>
              </div>
              <input
                type="range"
                min="0"
                max="32"
                step="2"
                value={config.borderRadius ?? 12}
                onChange={(e) => setConfig({ ...config, borderRadius: Number(e.target.value) })}
                className="w-full accent-purple-500 cursor-pointer"
              />
            </div>

            {/* Vertical Y Position */}
            <div className="space-y-1.5">
              <div className="flex justify-between items-center text-xs font-semibold text-gray-300">
                <span>موقع الكابشن الرأسي: {config.yPosition ?? 82}%</span>
              </div>
              <input
                type="range"
                min="50"
                max="92"
                step="1"
                value={config.yPosition ?? 82}
                onChange={(e) => setConfig({ ...config, yPosition: Number(e.target.value) })}
                className="w-full accent-purple-500 cursor-pointer"
              />
            </div>

            {/* Padding Controls */}
            <div className="space-y-1.5">
              <div className="flex justify-between items-center text-xs font-semibold text-gray-300">
                <span>الهامش الأفقي (Padding X): {config.paddingX ?? 16}px</span>
              </div>
              <input
                type="range"
                min="8"
                max="40"
                step="2"
                value={config.paddingX ?? 16}
                onChange={(e) => setConfig({ ...config, paddingX: Number(e.target.value) })}
                className="w-full accent-purple-500 cursor-pointer"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between items-center text-xs font-semibold text-gray-300">
                <span>الهامش الرأسي (Padding Y): {config.paddingY ?? 8}px</span>
              </div>
              <input
                type="range"
                min="4"
                max="28"
                step="2"
                value={config.paddingY ?? 8}
                onChange={(e) => setConfig({ ...config, paddingY: Number(e.target.value) })}
                className="w-full accent-purple-500 cursor-pointer"
              />
            </div>

            {/* Popping Word Scale Control */}
            {template.id === 'caption_popping_word' && (
              <div className="space-y-1.5">
                <div className="flex justify-between items-center text-xs font-semibold text-gray-300">
                  <span>قوة القفز (Pop Scale): {config.popScale ?? 1.18}x</span>
                </div>
                <input
                  type="range"
                  min="1.05"
                  max="1.35"
                  step="0.02"
                  value={config.popScale ?? 1.18}
                  onChange={(e) => setConfig({ ...config, popScale: Number(e.target.value) })}
                  className="w-full accent-purple-500 cursor-pointer"
                />
              </div>
            )}

            {/* Animation Duration Control */}
            <div className="space-y-1.5">
              <div className="flex justify-between items-center text-xs font-semibold text-gray-300">
                <span>سرعة الحركة: {(config.animationDuration ?? 0.22).toFixed(2)}s</span>
              </div>
              <input
                type="range"
                min="0.10"
                max="0.50"
                step="0.02"
                value={config.animationDuration ?? 0.22}
                onChange={(e) => setConfig({ ...config, animationDuration: Number(e.target.value) })}
                className="w-full accent-purple-500 cursor-pointer"
              />
            </div>
          </div>

          {/* Save As Custom Preset Inline Box */}
          {isSavingPreset ? (
            <div className="p-3.5 rounded-xl bg-purple-950/30 border border-purple-500/40 space-y-2">
              <div className="text-xs font-bold text-purple-200 flex items-center gap-1.5">
                <BookmarkPlus className="w-4 h-4 text-purple-400" />
                <span>حفظ هذا النمط كقالب مخصص قابل لإعادة الاستخدام</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={customPresetName}
                  onChange={(e) => setCustomPresetName(e.target.value)}
                  placeholder="اسم القالب (مثال: ستايل البودكاست المفضل)..."
                  className="flex-1 bg-black/60 border border-white/20 rounded-lg px-3 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-purple-500"
                />
                <button
                  type="button"
                  onClick={handleSavePreset}
                  className="px-3 py-1.5 bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold rounded-lg flex items-center gap-1 transition-all"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>تأكيد الحفظ</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsSavingPreset(false)}
                  className="px-2.5 py-1.5 bg-white/10 hover:bg-white/20 text-gray-300 text-xs rounded-lg transition-all"
                >
                  إلغاء
                </button>
              </div>
            </div>
          ) : (
            <div className="flex justify-start">
              <button
                type="button"
                onClick={() => setIsSavingPreset(true)}
                className="text-xs text-purple-300 hover:text-purple-200 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-950/40 border border-purple-500/30 hover:border-purple-500/60 transition-all"
              >
                <BookmarkPlus className="w-3.5 h-3.5 text-purple-400" />
                <span>حفظ كقالب مخصص جديد</span>
              </button>
            </div>
          )}

        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-white/10 bg-white/[0.02] flex items-center justify-between">
          <button
            type="button"
            onClick={handleReset}
            className="flex items-center gap-1.5 text-xs text-gray-400 hover:text-white px-3 py-2 rounded-lg hover:bg-white/5 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>إعادة ضبط للافتراضي</span>
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-gray-300 hover:text-white bg-white/5 hover:bg-white/10 rounded-xl transition-all"
            >
              إلغاء
            </button>

            {hasSelectedCaption && (
              <button
                type="button"
                onClick={() => onApply(config, 'selected')}
                className="px-4 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 rounded-xl shadow-md flex items-center gap-1.5 transition-all"
              >
                <Check className="w-4 h-4" />
                <span>تطبيق على المحدد</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onApply(config, 'all')}
              className="px-4 py-2 text-xs font-bold text-white bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 rounded-xl shadow-lg flex items-center gap-1.5 transition-all"
            >
              <Check className="w-4 h-4" />
              <span>تطبيق على كافة الكابشنات</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
