'use client';

import React, { useState } from 'react';
import {
  MoreVertical,
  Play,
  Copy,
  Trash2,
  Edit,
  Clock,
  Layers,
  Sparkles,
  ArrowUpRight,
  ExternalLink,
  ShieldCheck,
} from 'lucide-react';
import { PersonalTemplateSummary } from '@/lib/templates/types';
import { useLanguage } from '@/contexts/LanguageContext';

export interface TemplateCardProps {
  template: PersonalTemplateSummary;
  onUse: (template: PersonalTemplateSummary) => void;
  onPreview: (template: PersonalTemplateSummary) => void;
  onEdit: (template: PersonalTemplateSummary) => void;
  onDuplicate: (template: PersonalTemplateSummary) => void;
  onDelete: (template: PersonalTemplateSummary) => void;
  viewMode?: 'grid' | 'list';
}

export function TemplateCard({
  template,
  onUse,
  onPreview,
  onEdit,
  onDuplicate,
  onDelete,
  viewMode = 'grid',
}: TemplateCardProps) {
  const [showMenu, setShowMenu] = useState(false);
  const { locale } = useLanguage();

  // Format date cleanly
  const formattedDate = new Date(template.updatedAt || template.createdAt).toLocaleDateString(
    locale === 'ar' ? 'ar-SA' : 'en-US',
    {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }
  );

  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  if (viewMode === 'list') {
    return (
      <div className="relative group bg-[#0A1826] hover:bg-[#0E2236] border border-[#1E3A5F]/60 hover:border-[#00A6FB]/50 rounded-xl p-3.5 transition-all flex items-center justify-between gap-4">
        {/* Left / Start: Thumbnail & info */}
        <div className="flex items-center gap-4 min-w-0">
          <div
            onClick={() => onPreview(template)}
            className="w-20 h-14 rounded-lg bg-black/60 border border-slate-700 overflow-hidden shrink-0 cursor-pointer relative group/thumb"
          >
            {template.thumbnailUrl ? (
              <img src={template.thumbnailUrl} alt="" className="w-full h-full object-cover group-hover/thumb:scale-105 transition-transform" />
            ) : (
              <div className="w-full h-full flex items-center justify-center bg-gradient-to-tr from-slate-900 to-slate-800 text-slate-500">
                <Layers className="w-5 h-5" />
              </div>
            )}
            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/thumb:opacity-100 flex items-center justify-center transition-opacity">
              <Play className="w-4 h-4 text-white fill-white" />
            </div>
            <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/80 text-[9px] font-mono font-bold text-white">
              {formatDuration(template.duration)}
            </span>
          </div>

          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2">
              <h3
                onClick={() => onPreview(template)}
                className="text-sm font-bold text-white hover:text-[#00A6FB] transition-colors cursor-pointer truncate"
              >
                {template.name}
              </h3>
              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-[#00A6FB]/15 border border-[#00A6FB]/30 text-[#00A6FB] shrink-0">
                {template.aspectRatio}
              </span>
              {template.slotsCount > 0 && (
                <span className="text-[10px] px-1.5 py-0.2 rounded bg-purple-500/15 border border-purple-500/30 text-purple-300 shrink-0">
                  {template.slotsCount} خانات استبدال
                </span>
              )}
            </div>

            {template.description && (
              <p className="text-xs text-slate-400 truncate max-w-lg">{template.description}</p>
            )}

            <div className="text-[10px] text-slate-500 flex items-center gap-3">
              <span>آخر تعديل: {formattedDate}</span>
              {template.tags && template.tags.length > 0 && (
                <span>#{template.tags.slice(0, 2).join(' #')}</span>
              )}
            </div>
          </div>
        </div>

        {/* Right / End: Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => onUse(template)}
            className="px-3 py-1.5 rounded-lg bg-[#00A6FB] hover:bg-[#0095e0] text-white text-xs font-bold transition-all flex items-center gap-1.5 shadow-md shadow-[#00A6FB]/20"
          >
            <span>استخدام القالب</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>

          {/* Menu Dropdown */}
          <div className="relative">
            <button
              onClick={() => setShowMenu(!showMenu)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
            >
              <MoreVertical className="w-4 h-4" />
            </button>
            {showMenu && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setShowMenu(false)} />
                <div className="absolute left-0 mt-1 w-44 rounded-xl bg-[#091522] border border-[#1E3A5F] shadow-2xl py-1 z-50 text-xs">
                  <button
                    onClick={() => {
                      setShowMenu(false);
                      onPreview(template);
                    }}
                    className="w-full px-3 py-2 text-right hover:bg-[#00A6FB]/10 hover:text-[#00A6FB] text-slate-300 flex items-center gap-2 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>معاينة القالب</span>
                  </button>
                  <button
                    onClick={() => {
                      setShowMenu(false);
                      onEdit(template);
                    }}
                    className="w-full px-3 py-2 text-right hover:bg-[#00A6FB]/10 hover:text-[#00A6FB] text-slate-300 flex items-center gap-2 transition-colors"
                  >
                    <Edit className="w-3.5 h-3.5" />
                    <span>تعديل البيانات</span>
                  </button>
                  <button
                    onClick={() => {
                      setShowMenu(false);
                      onDuplicate(template);
                    }}
                    className="w-full px-3 py-2 text-right hover:bg-[#00A6FB]/10 hover:text-[#00A6FB] text-slate-300 flex items-center gap-2 transition-colors"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>نسخ القالب</span>
                  </button>
                  <div className="border-t border-[#1E3A5F]/60 my-1" />
                  <button
                    onClick={() => {
                      setShowMenu(false);
                      onDelete(template);
                    }}
                    className="w-full px-3 py-2 text-right hover:bg-red-500/10 text-red-400 flex items-center gap-2 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>حذف القالب</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Grid View Mode
  return (
    <div className="group relative bg-[#0A1826] hover:bg-[#0D2135] border border-[#1E3A5F]/60 hover:border-[#00A6FB]/50 rounded-2xl overflow-hidden transition-all duration-300 flex flex-col shadow-lg hover:shadow-[#00A6FB]/10 hover:-translate-y-1">
      {/* Thumbnail Aspect Container */}
      <div
        onClick={() => onPreview(template)}
        className="relative w-full aspect-video bg-[#030D16] overflow-hidden cursor-pointer group/thumb"
      >
        {template.thumbnailUrl ? (
          <img
            src={template.thumbnailUrl}
            alt={template.name}
            className="w-full h-full object-cover group-hover/thumb:scale-105 transition-transform duration-500"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-gradient-to-tr from-[#030D16] to-[#0A2238] text-slate-500">
            <Layers className="w-8 h-8 text-[#00A6FB]/40" />
            <span className="text-[10px] text-slate-400 font-mono">Native Studio Template</span>
          </div>
        )}

        {/* Hover overlay with preview trigger */}
        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/thumb:opacity-100 flex items-center justify-center transition-opacity backdrop-blur-[2px]">
          <div className="w-12 h-12 rounded-full bg-[#00A6FB] text-white flex items-center justify-center shadow-lg shadow-[#00A6FB]/40 transform scale-90 group-hover/thumb:scale-100 transition-transform">
            <Play className="w-5 h-5 fill-white ml-0.5" />
          </div>
        </div>

        {/* Top Badges */}
        <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between pointer-events-none">
          <span className="px-2 py-0.5 rounded-full bg-black/75 backdrop-blur-md text-[10px] font-mono font-bold text-white border border-white/10 shadow">
            {template.aspectRatio}
          </span>

          {template.slotsCount > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-purple-950/80 backdrop-blur-md text-[10px] font-semibold text-purple-300 border border-purple-500/30 shadow flex items-center gap-1">
              <Layers className="w-3 h-3 text-purple-400" />
              <span>{template.slotsCount} خانات</span>
            </span>
          )}
        </div>

        {/* Bottom Duration Badge */}
        <div className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-md bg-black/80 backdrop-blur-md text-[10px] font-mono font-bold text-white flex items-center gap-1 border border-white/10">
          <Clock className="w-3 h-3 text-[#00A6FB]" />
          <span>{formatDuration(template.duration)}</span>
        </div>
      </div>

      {/* Card Body */}
      <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
        <div className="space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <h3
              onClick={() => onPreview(template)}
              className="text-sm font-bold text-white hover:text-[#00A6FB] transition-colors cursor-pointer line-clamp-1"
              title={template.name}
            >
              {template.name}
            </h3>

            {/* Menu Button */}
            <div className="relative shrink-0">
              <button
                onClick={() => setShowMenu(!showMenu)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
                title="خيارات إضافية"
              >
                <MoreVertical className="w-4 h-4" />
              </button>

              {showMenu && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setShowMenu(false)} />
                  <div className="absolute left-0 mt-1 w-44 rounded-xl bg-[#091522] border border-[#1E3A5F] shadow-2xl py-1 z-50 text-xs text-right">
                    <button
                      onClick={() => {
                        setShowMenu(false);
                        onPreview(template);
                      }}
                      className="w-full px-3 py-2 hover:bg-[#00A6FB]/10 hover:text-[#00A6FB] text-slate-300 flex items-center gap-2 transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>معاينة القالب</span>
                    </button>
                    <button
                      onClick={() => {
                        setShowMenu(false);
                        onEdit(template);
                      }}
                      className="w-full px-3 py-2 hover:bg-[#00A6FB]/10 hover:text-[#00A6FB] text-slate-300 flex items-center gap-2 transition-colors"
                    >
                      <Edit className="w-3.5 h-3.5" />
                      <span>تعديل البيانات</span>
                    </button>
                    <button
                      onClick={() => {
                        setShowMenu(false);
                        onDuplicate(template);
                      }}
                      className="w-full px-3 py-2 hover:bg-[#00A6FB]/10 hover:text-[#00A6FB] text-slate-300 flex items-center gap-2 transition-colors"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>نسخ القالب</span>
                    </button>
                    <div className="border-t border-[#1E3A5F]/60 my-1" />
                    <button
                      onClick={() => {
                        setShowMenu(false);
                        onDelete(template);
                      }}
                      className="w-full px-3 py-2 hover:bg-red-500/10 text-red-400 flex items-center gap-2 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف القالب</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>

          <p className="text-xs text-slate-400 line-clamp-2 min-h-[32px]">
            {template.description || 'قالب فيديو أصلي محفوظ بجميع المشاهد والطبقات والمؤثرات.'}
          </p>
        </div>

        {/* Tags & Metadata */}
        <div className="pt-2 border-t border-[#1E3A5F]/50 flex items-center justify-between text-[11px] text-slate-400">
          <span className="truncate max-w-[120px]">
            {template.tags && template.tags.length > 0 ? `#${template.tags[0]}` : formattedDate}
          </span>
          <span className="text-[10px] text-slate-500">{formattedDate}</span>
        </div>

        {/* CTA Use Button */}
        <button
          onClick={() => onUse(template)}
          className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#00A6FB] to-blue-600 hover:from-[#0095e0] hover:to-blue-700 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md shadow-[#00A6FB]/20 transition-all hover:scale-[1.02] active:scale-95"
        >
          <span>إنشاء مشروع من القالب</span>
          <ArrowUpRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
