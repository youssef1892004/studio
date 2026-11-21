'use client';

import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Clock,
  Loader2,
  RefreshCw,
  Server,
  XCircle,
} from 'lucide-react';
import type { CreationAIEngine, CreationJobStep, CreationProductionJobRecord } from '@/lib/types';
import { getEngineDisplayLabel } from './AIEngineSelector';

export interface ProductionProgressCardProps {
  uiLocale: 'ar' | 'en';
  job: CreationProductionJobRecord;
  isRetrying?: boolean;
  isCancelling?: boolean;
  onRetry?: (jobId: string) => void;
  onCancel?: (jobId: string) => void;
}

function formatStepTime(iso?: string, locale: 'ar' | 'en' = 'ar'): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString(locale === 'ar' ? 'ar-EG' : 'en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '';
  }
}

function formatDurationMs(startIso?: string, endIso?: string, locale: 'ar' | 'en' = 'ar'): string {
  if (!startIso || !endIso) return '';
  const diff = new Date(endIso).getTime() - new Date(startIso).getTime();
  if (!Number.isFinite(diff) || diff < 0) return '';
  const sec = (diff / 1000).toFixed(1);
  return locale === 'ar' ? `${sec} ث` : `${sec}s`;
}

function StepRow({ step, uiLocale }: { step: CreationJobStep; uiLocale: 'ar' | 'en' }) {
  const isAr = uiLocale === 'ar';
  const label = isAr ? step.labelAr : step.labelEn;
  const detail = isAr ? step.detailAr : step.detailEn;
  const dur = formatDurationMs(step.startedAt, step.endedAt, uiLocale);
  const startText = formatStepTime(step.startedAt, uiLocale);

  return (
    <div
      data-testid={`job-step-${step.key}`}
      data-status={step.status}
      className={`p-2.5 rounded-xl border text-xs transition-colors ${
        step.status === 'running'
          ? 'bg-cyan-500/10 border-cyan-400/35 text-cyan-100'
          : step.status === 'completed'
            ? 'bg-emerald-500/[0.06] border-emerald-400/20 text-gray-200'
            : step.status === 'failed'
              ? 'bg-rose-500/10 border-rose-400/35 text-rose-200'
              : 'bg-white/[0.02] border-white/5 text-gray-400'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          {step.status === 'running' ? (
            <Loader2 className="w-4 h-4 text-cyan-400 animate-spin shrink-0 mt-0.5" />
          ) : step.status === 'completed' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          ) : step.status === 'failed' ? (
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          ) : (
            <Circle className="w-4 h-4 text-gray-500 shrink-0 mt-0.5" />
          )}

          <div className="min-w-0 space-y-0.5">
            <div className="font-semibold leading-snug" dir="auto">
              {label}
            </div>
            {detail && (
              <div className="text-[11px] text-gray-300/90 leading-snug" dir="auto">
                {detail}
              </div>
            )}
            {step.errorMessage && (
              <div className="text-[11px] text-rose-300 leading-snug" dir="auto">
                {step.errorMessage}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col items-end gap-0.5 shrink-0 text-[10px] font-mono">
          <span
            className={`px-1.5 py-0.5 rounded-full font-sans font-semibold ${
              step.status === 'running'
                ? 'bg-cyan-500/20 text-cyan-200'
                : step.status === 'completed'
                  ? 'bg-emerald-500/20 text-emerald-200'
                  : step.status === 'failed'
                    ? 'bg-rose-500/20 text-rose-200'
                    : 'bg-white/5 text-gray-400'
            }`}
          >
            {step.status === 'running'
              ? typeof step.progressPercent === 'number' && step.progressPercent > 0
                ? `${Math.round(step.progressPercent)}%`
                : isAr
                  ? 'قيد التنفيذ'
                  : 'Running'
              : step.status === 'completed'
                ? isAr
                  ? 'مكتمل'
                  : 'Completed'
                : step.status === 'failed'
                  ? isAr
                    ? 'فشل'
                    : 'Failed'
                  : isAr
                    ? 'في الانتظار'
                    : 'Pending'}
          </span>

          {(dur || startText) && (
            <span className="text-gray-400 flex items-center gap-1">
              <Clock className="w-2.5 h-2.5" />
              {dur || startText}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

export const ProductionProgressCard: React.FC<ProductionProgressCardProps> = ({
  uiLocale,
  job,
  isRetrying = false,
  isCancelling = false,
  onRetry,
  onCancel,
}) => {
  const isAr = uiLocale === 'ar';
  const [expanded, setExpanded] = useState(true);

  const jobEngine: CreationAIEngine =
    job.engine === 'classic_director' || job.inputPayload?.engine === 'classic_director'
      ? 'classic_director'
      : 'creative_brain';
  const engineLabel = getEngineDisplayLabel(jobEngine, uiLocale);

  const isActive =
    job.status === 'queued' || job.status === 'running' || job.status === 'cancel_requested';
  const pct = Math.max(0, Math.min(100, Math.round(job.progressPercent || 0)));

  const title =
    job.jobType === 'creative_analysis'
      ? isAr
        ? 'تحليل المشروع وتصميم لوحة القصة'
        : 'Brief Analysis & Storyboard Planning'
      : isAr
        ? 'تجهيز الوسائط والصوت وبناء الفيديو'
        : 'Server Media, Audio & Video Assembly';

  const statusBadge =
    job.status === 'queued'
      ? isAr
        ? 'في قائمة التنفيذ'
        : 'Queued'
      : job.status === 'running'
        ? isAr
          ? 'قيد التنفيذ'
          : 'In progress'
        : job.status === 'cancel_requested'
          ? isAr
            ? 'جاري الإيقاف...'
            : 'Stopping...'
          : job.status === 'completed'
            ? isAr
              ? 'اكتمل بنجاح'
              : 'Completed'
            : job.status === 'cancelled'
              ? isAr
                ? 'تم الإلغاء'
                : 'Cancelled'
              : isAr
                ? 'توقف بسبب خطأ'
                : 'Failed';

  const activeStep =
    job.steps.find((s) => s.status === 'running') ||
    job.steps.find((s) => s.key === job.currentStepKey) ||
    null;

  return (
    <div
      data-testid="production-progress-card"
      data-job-id={job.id}
      data-job-status={job.status}
      className={`rounded-2xl border overflow-hidden transition-colors shadow-lg ${
        job.status === 'failed'
          ? 'bg-[#190D16] border-rose-500/35'
          : job.status === 'completed'
            ? 'bg-[#09181A] border-emerald-500/30'
            : 'bg-[#0B1628] border-cyan-400/30'
      }`}
    >
      {/* Card Header */}
      <div className="p-3.5 sm:p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {isActive ? (
              <Loader2 className="w-4 h-4 text-cyan-400 animate-spin shrink-0" />
            ) : job.status === 'completed' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-bold text-white truncate">{title}</div>
              <div className="text-[11px] text-gray-400 truncate">
                {activeStep
                  ? isAr
                    ? activeStep.labelAr
                    : activeStep.labelEn
                  : job.status === 'completed'
                    ? isAr
                      ? 'تم إنشاء الفيديو بنجاح'
                      : 'Your video is ready'
                    : statusBadge}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              data-testid="job-engine-badge"
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                jobEngine === 'classic_director'
                  ? 'bg-violet-500/15 text-violet-200 border-violet-400/30'
                  : 'bg-cyan-500/15 text-cyan-200 border-cyan-400/30'
              }`}
            >
              {engineLabel}
            </span>
            <span
              className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${
                isActive
                  ? 'bg-cyan-500/15 text-cyan-200 border-cyan-400/30'
                  : job.status === 'completed'
                    ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/30'
                    : 'bg-rose-500/15 text-rose-200 border-rose-400/30'
              }`}
            >
              {statusBadge} {isActive || job.status === 'completed' ? `(${pct}%)` : ''}
            </span>
          </div>
        </div>

        {/* Genuine Progress Bar */}
        <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
          <div
            className={`h-full transition-all duration-300 rounded-full ${
              job.status === 'failed'
                ? 'bg-rose-500'
                : job.status === 'completed'
                  ? 'bg-emerald-400'
                  : 'bg-gradient-to-r from-[#00B4D8] to-blue-500'
            }`}
            style={{ width: `${Math.max(isActive ? 4 : 0, pct)}%` }}
          />
        </div>

        {/* Persistence Assurance + Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-1.5 text-cyan-200/80">
            <Server className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span>
              {isActive
                ? isAr
                  ? 'يستمر التنفيذ في الخلفية تلقائياً حتى إذا أغلقت هذه الصفحة أو فتحت المشروع من جهاز آخر.'
                  : 'Continues automatically in the background even if you close this tab or switch devices.'
                : isAr
                  ? 'تم حفظ النتائج في مشروعك بنجاح'
                  : 'Results saved to your project'}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {isActive && onCancel && job.status !== 'cancel_requested' && (
              <button
                type="button"
                disabled={isCancelling}
                onClick={() => onCancel(job.id)}
                className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-rose-500/15 border border-white/10 hover:border-rose-400/40 text-gray-300 hover:text-rose-200 flex items-center gap-1 transition-colors disabled:opacity-50"
              >
                <XCircle className="w-3 h-3" />
                <span>{isAr ? 'إيقاف' : 'Stop'}</span>
              </button>
            )}

            {(job.status === 'failed' || job.status === 'cancelled') && onRetry && (
              <button
                type="button"
                data-testid="retry-job-btn"
                disabled={isRetrying}
                onClick={() => onRetry(job.id)}
                className="px-3 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 font-semibold flex items-center gap-1 transition-colors disabled:opacity-50"
              >
                {isRetrying ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <RefreshCw className="w-3 h-3" />
                )}
                <span>{isAr ? 'إعادة المحاولة' : 'Retry'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 flex items-center gap-1 transition-colors"
            >
              <span>{expanded ? (isAr ? 'إخفاء المراحل' : 'Hide Steps') : isAr ? 'عرض المراحل' : 'Show Steps'}</span>
              {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
          </div>
        </div>

        {/* Job Error Alert */}
        {job.status === 'failed' && job.errorMessage && (
          <div className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/35 text-xs text-rose-200" dir="auto">
            {job.errorMessage}
          </div>
        )}
      </div>

      {/* Expandable Live Steps List */}
      {expanded && job.steps.length > 0 && (
        <div className="px-3.5 pb-3.5 sm:px-4 sm:pb-4 space-y-1.5 border-t border-white/10 pt-3">
          {job.steps.map((step) => (
            <StepRow key={step.key} step={step} uiLocale={uiLocale} />
          ))}
        </div>
      )}
    </div>
  );
};
