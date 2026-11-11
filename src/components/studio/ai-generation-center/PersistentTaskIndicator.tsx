'use client';

import React from 'react';
import { Sparkles, Loader2, Wand2 } from 'lucide-react';
import { AIGenerationCenterController } from './useAIGenerationCenter';

interface PersistentTaskIndicatorProps {
  controller: AIGenerationCenterController;
}

export default function PersistentTaskIndicator({ controller }: PersistentTaskIndicatorProps) {
  const { activeJobs, activeJobCount, completedJobs, openCenter } = controller;
  const runningJob = activeJobs[0];

  if (activeJobCount > 0 && runningJob) {
    return (
      <button
        type="button"
        onClick={() => openCenter(runningJob.id)}
        className="h-8 px-3 rounded-xl bg-gradient-to-r from-[#00B4D8]/20 via-purple-500/20 to-[#00B4D8]/20 border border-[#00B4D8]/50 hover:border-[#00B4D8] text-white flex items-center gap-2 text-xs font-semibold shadow-lg shadow-[#00B4D8]/10 animate-pulse transition-all shrink-0"
        title="انقر لفتح مركز عمليات الذكاء الاصطناعي ومتابعة التقدم"
      >
        <Loader2 className="w-3.5 h-3.5 text-[#00B4D8] animate-spin shrink-0" />
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-extrabold text-[#90E0EF]">
            {activeJobCount} {activeJobCount === 1 ? 'عملية جارية' : 'عمليات جارية'}
          </span>
          <span className="text-gray-300 hidden sm:inline">
            ({runningJob.stageLabel || 'قيد المعالجة'} {runningJob.progress}%)
          </span>
        </div>
      </button>
    );
  }

  // Idle state button
  return (
    <button
      type="button"
      onClick={() => openCenter()}
      className="h-8 px-2.5 rounded-lg bg-[#111620] hover:bg-[#182030] border border-[#1e2636] hover:border-[#2c384e] text-slate-200 flex items-center gap-1.5 text-xs font-medium transition-colors shrink-0"
      title="مركز عمليات الذكاء الاصطناعي وسجل التوليدات السابقة (AI Generation Center)"
    >
      <Sparkles className="w-3.5 h-3.5 text-[#00B4D8] shrink-0" />
      <span className="hidden md:inline font-semibold">مركز التوليد</span>
      {completedJobs.length > 0 && (
        <span className="px-1.5 py-0.2 rounded-full bg-[#00B4D8]/20 text-[#90E0EF] text-[10px] font-mono font-bold border border-[#00B4D8]/30">
          {completedJobs.length}
        </span>
      )}
    </button>
  );
}

