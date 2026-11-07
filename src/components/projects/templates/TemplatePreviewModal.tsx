'use client';

import React, { useEffect, useState } from 'react';
import {
  X,
  Play,
  ArrowUpRight,
  Layers,
  Clock,
  Sparkles,
  Film,
  Tag,
  CheckCircle2,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import { PersonalTemplate, PersonalTemplateSummary } from '@/lib/templates/types';
import { fetchPersonalTemplateById } from '@/lib/templates/templates-client';

export interface TemplatePreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  templateSummary: PersonalTemplateSummary | null;
  onUse: (summary: PersonalTemplateSummary) => void;
  token?: string;
}

export function TemplatePreviewModal({
  isOpen,
  onClose,
  templateSummary,
  onUse,
  token,
}: TemplatePreviewModalProps) {
  const [template, setTemplate] = useState<PersonalTemplate | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!isOpen || !templateSummary) {
      setTemplate(null);
      return;
    }

    let isMounted = true;
    setIsLoading(true);

    fetchPersonalTemplateById(templateSummary.id, token)
      .then((fullTpl) => {
        if (isMounted) setTemplate(fullTpl);
      })
      .catch((err) => {
        console.warn('Failed to fetch full template details, using summary:', err);
      })
      .finally(() => {
        if (isMounted) setIsLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen, templateSummary, token]);

  if (!isOpen || !templateSummary) return null;

  const scenes = template?.projectData?.scenes || [];
  const slots = Object.values(template?.projectData?.assetSlots || template?.assetSlots || {});

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fadeIn">
      <div
        className="relative w-full max-w-3xl bg-[#091522] border border-[#1E3A5F] rounded-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden text-slate-100"
        dir="rtl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#1E3A5F] flex items-center justify-between bg-[#0B1E32]/70">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#00A6FB]/20 border border-[#00A6FB]/40 flex items-center justify-center text-[#00A6FB]">
              <Film className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                {templateSummary.name}
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#00A6FB]/20 text-[#00A6FB] border border-[#00A6FB]/30">
                  {templateSummary.aspectRatio}
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                {templateSummary.description || 'معاينة القالب الأصلي واستعراض تفاصيل المشاهد وخانات الاستبدال'}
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

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6 custom-scrollbar">
          {/* Main Visual Poster & Core Specs */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
            {/* Visual Poster */}
            <div className="relative aspect-video rounded-xl overflow-hidden bg-black/60 border border-slate-700 shadow-inner flex items-center justify-center">
              {templateSummary.thumbnailUrl ? (
                <img
                  src={templateSummary.thumbnailUrl}
                  alt={templateSummary.name}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="text-center p-4">
                  <Film className="w-10 h-10 text-slate-600 mx-auto" />
                  <span className="text-xs text-slate-500 mt-2 block">Native Studio Project</span>
                </div>
              )}
              <div className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-md bg-black/80 backdrop-blur-md text-[11px] font-mono font-bold text-white flex items-center gap-1 border border-white/10">
                <Clock className="w-3.5 h-3.5 text-[#00A6FB]" />
                <span>{templateSummary.duration.toFixed(1)} ثانية</span>
              </div>
            </div>

            {/* Specifications Summary */}
            <div className="space-y-3">
              <div className="p-3.5 rounded-xl bg-[#030D16] border border-[#1E3A5F]/60 space-y-2">
                <div className="text-xs font-semibold text-[#00A6FB] flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" />
                  <span>خصائص القالب الأصلي</span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs text-slate-300">
                  <div>
                    <span className="text-slate-500 block text-[10px]">الأبعاد (Aspect Ratio)</span>
                    <span className="font-mono font-bold">{templateSummary.aspectRatio}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px]">المدة المقدرة</span>
                    <span className="font-mono font-bold">{templateSummary.duration} ثانية</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px]">عدد المشاهد</span>
                    <span className="font-bold">{templateSummary.scenesCount} مشاهد</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px]">خانات الاستبدال</span>
                    <span className="font-bold text-purple-400">{templateSummary.slotsCount} خانات ذكية</span>
                  </div>
                </div>
              </div>

              {templateSummary.tags && templateSummary.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {templateSummary.tags.map((t) => (
                    <span
                      key={t}
                      className="px-2 py-0.5 rounded-md bg-[#00A6FB]/10 border border-[#00A6FB]/25 text-[#00A6FB] text-[11px]"
                    >
                      #{t}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Loading Indicator for Deep Details */}
          {isLoading && (
            <div className="p-6 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#00A6FB]" />
              <span>جاري تحميل هيكل المشاهد وخانات الاستبدال...</span>
            </div>
          )}

          {/* Section: Scenes Breakdown */}
          {!isLoading && scenes.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-sm font-bold text-white flex items-center gap-2 border-b border-[#1E3A5F]/50 pb-2">
                <Film className="w-4 h-4 text-[#00A6FB]" />
                <span>هيكل المشاهد ({scenes.length} مشاهد)</span>
              </h3>
              <div className="space-y-2">
                {scenes.map((scene, idx) => (
                  <div
                    key={scene.id || scene.sceneId || idx}
                    className="p-3 rounded-xl bg-[#030D16] border border-[#1E3A5F]/50 flex items-center justify-between text-xs"
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-6 h-6 rounded-lg bg-[#00A6FB]/20 text-[#00A6FB] font-bold text-[11px] flex items-center justify-center">
                        {idx + 1}
                      </span>
                      <div>
                        <span className="font-bold text-white block">{scene.name || `المشهد ${idx + 1}`}</span>
                        <span className="text-[11px] text-slate-400">
                          المرحلة السردية: {scene.narrativeStage || 'core'}
                        </span>
                      </div>
                    </div>
                    <div className="font-mono text-slate-300">
                      {scene.duration ? `${scene.duration.toFixed(1)}ث` : 'مخصص'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Section: Replaceable Slots Breakdown */}
          {!isLoading && slots.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-sm font-bold text-white flex items-center gap-2 border-b border-[#1E3A5F]/50 pb-2">
                <Layers className="w-4 h-4 text-purple-400" />
                <span>خانات الاستبدال الجاهزة ({slots.length} خانة)</span>
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {slots.map((slot) => (
                  <div
                    key={slot.id || slot.slotId}
                    className="p-3 rounded-xl bg-[#0A1A2B] border border-[#1E3A5F]/60 flex items-center gap-3 text-xs"
                  >
                    <div className="w-10 h-10 rounded-lg bg-black/60 border border-slate-700 overflow-hidden shrink-0 flex items-center justify-center">
                      {slot.defaultAssetUrl || slot.currentAssetUrl ? (
                        <img
                          src={slot.defaultAssetUrl || slot.currentAssetUrl}
                          alt=""
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Layers className="w-4 h-4 text-purple-400" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-white truncate">{slot.label || slot.slotId}</div>
                      <div className="text-[10px] text-slate-400">النوع: {slot.allowedTypes.join(' أو ')}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-[#1E3A5F] bg-[#0B1E32]/70 flex items-center justify-between">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-[#1E3A5F] text-slate-300 hover:text-white hover:bg-white/5 text-xs font-medium transition-colors"
          >
            إغلاق
          </button>

          <button
            onClick={() => {
              onClose();
              onUse(templateSummary);
            }}
            className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#00A6FB] to-blue-600 hover:from-[#0095e0] hover:to-blue-700 text-white font-bold text-xs flex items-center gap-2 shadow-lg shadow-[#00A6FB]/25 transition-all hover:scale-[1.02] active:scale-95"
          >
            <span>استخدام القالب لإنشاء مشروع جديد</span>
            <ArrowUpRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
