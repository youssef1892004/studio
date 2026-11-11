'use client';

import React from 'react';
import {
  X,
  Sparkles,
  Layers,
  Clock,
  Mic,
  Calendar,
  AlertTriangle,
  ShieldCheck,
  CheckCircle2,
  Copy,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { AIGenerationJob } from '@/lib/director/ai-generation-jobs-db';

interface GenerationDetailsModalProps {
  job: AIGenerationJob | null;
  isOpen: boolean;
  onClose: () => void;
  onApplyToTimeline: (job: AIGenerationJob) => void;
}

export default function GenerationDetailsModal({
  job,
  isOpen,
  onClose,
  onApplyToTimeline,
}: GenerationDetailsModalProps) {
  if (!isOpen || !job) return null;

  const plan = job.result?.plan;
  const scenes = plan?.scenes || [];
  const diagnostics = plan?.assetSelectionDiagnostics || [];

  const copyPrompt = () => {
    navigator.clipboard.writeText(job.prompt);
    toast.success('تم نسخ النص الأصلي بنجاح');
  };

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-3xl max-h-[90vh] bg-[#0c1523] border border-white/15 rounded-3xl shadow-2xl flex flex-col overflow-hidden text-white">
        {/* Header */}
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between bg-[#111c2e]/70">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-[#00B4D8] to-[#90E0EF] flex items-center justify-center text-[#06101B] font-bold shadow-lg shadow-[#00B4D8]/20 shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-sm sm:text-base text-white truncate">
                تفاصيل عملية التوليد
              </h3>
              <span className="text-xs text-gray-400 font-mono">
                ID: {job.id.slice(0, 8)}... • {new Date(job.createdAt).toLocaleString('ar-SA')}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Status & Timing Banner */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 space-y-1">
              <span className="text-[10px] text-gray-400 block">الحالة</span>
              <span
                className={`text-xs font-bold ${
                  job.status === 'completed'
                    ? 'text-emerald-400'
                    : job.status === 'running'
                    ? 'text-[#00B4D8]'
                    : job.status === 'failed'
                    ? 'text-red-400'
                    : 'text-amber-400'
                }`}
              >
                {job.stageLabel || job.status}
              </span>
            </div>

            <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 space-y-1">
              <span className="text-[10px] text-gray-400 block">المقاس والمدة</span>
              <span className="text-xs font-bold text-white font-mono">
                {job.configuration.aspectRatio} • {job.configuration.targetDuration}s
              </span>
            </div>

            <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 space-y-1">
              <span className="text-[10px] text-gray-400 block">الأسلوب البصري</span>
              <span className="text-xs font-bold text-white capitalize">
                {job.configuration.stylePreset}
              </span>
            </div>

            <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 space-y-1">
              <span className="text-[10px] text-gray-400 block">التعليق الصوتي</span>
              <span className="text-xs font-bold text-white">
                {job.configuration.voiceName || 'افتراضي'}
              </span>
            </div>
          </div>

          {/* Original Prompt */}
          <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/10 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-white">النص / الفكرة الأصلية</span>
              <button
                type="button"
                onClick={copyPrompt}
                className="text-[11px] text-[#00B4D8] hover:underline flex items-center gap-1"
              >
                <Copy className="w-3 h-3" />
                <span>نسخ النص</span>
              </button>
            </div>
            <p className="text-xs text-gray-300 leading-relaxed whitespace-pre-wrap">
              {job.prompt}
            </p>
          </div>

          {/* Error Message if failed */}
          {job.errorMessage && (
            <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold block">سبب الخطأ:</span>
                <p className="mt-0.5 text-[11px] text-red-200">{job.errorMessage}</p>
              </div>
            </div>
          )}

          {/* Asset Selection Diagnostics */}
          {diagnostics.length > 0 && (
            <div className="space-y-2">
              <span className="text-xs font-bold text-white block">
                تقرير مطابقة أصول المشروع ({diagnostics.filter((d) => d.wasSelected).length} مستخدمة)
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {diagnostics.map((diag) => (
                  <div
                    key={diag.assetId}
                    className={`p-2.5 rounded-xl border text-xs space-y-1 ${
                      diag.wasSelected
                        ? 'bg-emerald-500/[0.06] border-emerald-500/30'
                        : 'bg-white/[0.02] border-white/10 opacity-70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-bold text-white truncate">{diag.assetName}</span>
                      <span
                        className={`text-[10px] px-1.5 py-0.2 rounded font-semibold ${
                          diag.wasSelected ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/10 text-gray-400'
                        }`}
                      >
                        {diag.wasSelected ? 'مختار' : 'مستبعد'}
                      </span>
                    </div>
                    <p className="text-[10px] text-gray-400 line-clamp-2">{diag.reason}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Scenes List */}
          {scenes.length > 0 && (
            <div className="space-y-2.5">
              <span className="text-xs font-bold text-white block">
                المشاهد المُولّدة ({scenes.length} مشاهد)
              </span>
              <div className="space-y-2">
                {scenes.map((sc, idx) => (
                  <div
                    key={sc.sceneId}
                    className="p-3 rounded-xl bg-white/[0.02] border border-white/10 space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-white">
                        {idx + 1}. {sc.name}
                      </span>
                      <span className="font-mono text-gray-400 text-[11px]">{sc.duration}s</span>
                    </div>
                    {sc.scriptSegment && (
                      <p className="text-[11px] text-gray-300 leading-snug">{sc.scriptSegment}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-white/10 flex items-center justify-end gap-2 bg-[#111c2e]/60">
          <button
            type="button"
            onClick={onClose}
            className="py-2 px-4 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-semibold text-gray-300"
          >
            إغلاق
          </button>
          {job.status === 'completed' && (
            <button
              type="button"
              onClick={() => {
                onApplyToTimeline(job);
                onClose();
              }}
              className="py-2 px-5 rounded-xl bg-gradient-to-r from-[#00B4D8] to-[#0096C7] hover:brightness-110 text-[#06101B] font-extrabold text-xs flex items-center gap-1.5 shadow-md shadow-[#00B4D8]/20"
            >
              <Sparkles className="w-4 h-4" />
              <span>تطبيق على التايم لاين</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

