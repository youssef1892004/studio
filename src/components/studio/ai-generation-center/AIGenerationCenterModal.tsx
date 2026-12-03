'use client';

import React, { useState } from 'react';
import {
  X,
  Sparkles,
  Play,
  Eye,
  Info,
  RotateCcw,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Clock,
  Layers,
  Wand2,
  Search,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { AIGenerationJob } from '@/lib/director/ai-generation-jobs-db';
import { AIGenerationCenterController } from './useAIGenerationCenter';
import GenerationPreviewModal from './GenerationPreviewModal';
import GenerationDetailsModal from './GenerationDetailsModal';
import type { StudioController } from '../studio-page/hooks/useStudioController';

interface AIGenerationCenterModalProps {
  controller: AIGenerationCenterController;
  studio: StudioController;
}

type FilterTab = 'all' | 'running' | 'completed' | 'failed';

export default function AIGenerationCenterModal({
  controller,
  studio,
}: AIGenerationCenterModalProps) {
  const {
    jobs,
    activeJobs,
    completedJobs,
    failedJobs,
    isCenterOpen,
    closeCenter,
    selectedJobForPreview,
    setSelectedJobForPreview,
    selectedJobForDetails,
    setSelectedJobForDetails,
    cancelJob,
    retryJob,
    deleteJob,
    applyJobToTimeline,
  } = controller;

  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedPromptJobIds, setExpandedPromptJobIds] = useState<Set<string>>(new Set());
  const [confirmDeleteJobId, setConfirmDeleteJobId] = useState<string | null>(null);

  if (!isCenterOpen) return null;

  const toggleExpandPrompt = (id: string) => {
    setExpandedPromptJobIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCreateVariation = (job: AIGenerationJob) => {
    // Switch to AI Director panel and prefill prompt
    studio.setActiveLeftTool('ai_director');
    closeCenter();
    toast.success('تم فتح المخرج الذكي، يمكنك الآن تعديل الوصف وإنشاء تنويع جديد ومستقل!');
  };

  // Filter jobs by active tab and search query
  const filteredJobs = jobs.filter((job) => {
    if (activeTab === 'running') {
      if (job.status !== 'queued' && job.status !== 'running' && job.status !== 'waiting_provider' && job.status !== 'saving' && job.status !== 'cancel_requested') {
        return false;
      }
    } else if (activeTab === 'completed') {
      if (job.status !== 'completed') return false;
    } else if (activeTab === 'failed') {
      if (job.status !== 'failed' && job.status !== 'partial') return false;
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchPrompt = job.prompt.toLowerCase().includes(q);
      const matchTitle = job.result?.plan?.title?.toLowerCase().includes(q);
      const matchStyle = job.configuration.stylePreset.toLowerCase().includes(q);
      if (!matchPrompt && !matchTitle && !matchStyle) return false;
    }

    return true;
  });

  return (
    <>
      <div className="fixed inset-0 z-[140] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
        <div className="relative w-full max-w-4xl max-h-[88vh] bg-[#0c1523] border border-white/15 rounded-3xl shadow-2xl flex flex-col overflow-hidden text-white">
          {/* Header */}
          <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between bg-[#111c2e]/70">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-[#00B4D8] via-[#0077B6] to-[#90E0EF] flex items-center justify-center text-[#06101B] font-bold shadow-lg shadow-[#00B4D8]/20 shrink-0">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-extrabold text-base text-white flex items-center gap-2">
                  <span>مركز عمليات الذكاء الاصطناعي</span>
                  <span className="text-xs font-normal text-gray-400 font-mono hidden sm:inline">
                    (AI Generation Center)
                  </span>
                </h3>
                <p className="text-xs text-gray-400 mt-0.5">
                  سجل التوليدات السابقة والعمليات الجارية في الخلفية — تصفح، عاين، وطبّق بحرية
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={closeCenter}
              className="p-2 rounded-xl text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Subheader: Tabs & Search */}
          <div className="px-6 py-3 border-b border-white/10 flex flex-wrap items-center justify-between gap-3 bg-[#0a111c]/50">
            {/* Filter Tabs */}
            <div className="flex items-center gap-1.5 p-1 rounded-xl bg-black/40 border border-white/5">
              <button
                type="button"
                onClick={() => setActiveTab('all')}
                className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-all ${
                  activeTab === 'all'
                    ? 'bg-[#00B4D8]/20 text-[#90E0EF] border border-[#00B4D8]/40 shadow-sm'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                الكل ({jobs.length})
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('running')}
                className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                  activeTab === 'running'
                    ? 'bg-[#00B4D8]/20 text-[#90E0EF] border border-[#00B4D8]/40 shadow-sm'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                {activeJobs.length > 0 && <span className="w-2 h-2 rounded-full bg-[#00B4D8] animate-ping" />}
                <span>قيد التنفيذ ({activeJobs.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('completed')}
                className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-all ${
                  activeTab === 'completed'
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shadow-sm'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                مكتملة ({completedJobs.length})
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('failed')}
                className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-all ${
                  activeTab === 'failed'
                    ? 'bg-red-500/20 text-red-300 border border-red-500/40 shadow-sm'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                فاشلة ({failedJobs.length})
              </button>
            </div>

            {/* Search Input */}
            <div className="relative min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-gray-400 absolute start-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث في التوليدات..."
                className="w-full py-1.5 ps-8 pe-3 rounded-xl bg-black/40 border border-white/10 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-[#00B4D8]/50"
              />
            </div>
          </div>

          {/* Job Cards List */}
          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            {filteredJobs.length === 0 ? (
              <div className="py-16 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-white/[0.03] border border-white/10 flex items-center justify-center mx-auto text-gray-500">
                  <Sparkles className="w-6 h-6" />
                </div>
                <h4 className="text-sm font-bold text-gray-300">لا توجد عمليات في هذا القسم</h4>
                <p className="text-xs text-gray-500 max-w-sm mx-auto">
                  عند إطلاق أي عملية عبر المخرج الذكي، ستظهر هنا تلقائياً وتستمر بالعمل حتى لو تنقلت داخل الأستوديو.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    studio.setActiveLeftTool('ai_director');
                    closeCenter();
                  }}
                  className="py-2 px-4 rounded-xl bg-[#00B4D8]/15 hover:bg-[#00B4D8]/25 border border-[#00B4D8]/30 text-[#90E0EF] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors mt-2"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>بدء إنشاء فيديو جديد</span>
                </button>
              </div>
            ) : (
              filteredJobs.map((job, idx) => {
                const isRunning =
                  job.status === 'queued' ||
                  job.status === 'running' ||
                  job.status === 'waiting_provider' ||
                  job.status === 'saving';
                const isCompleted = job.status === 'completed';
                const isFailed = job.status === 'failed' || job.status === 'partial';
                const isExpanded = expandedPromptJobIds.has(job.id);
                const plan = job.result?.plan;
                const scenesCount = plan?.scenes?.length || job.result?.summary?.sceneCount || 0;
                const duration = plan?.totalDuration || job.configuration.targetDuration;

                return (
                  <div
                    key={job.id}
                    className={`p-4 rounded-2xl border transition-all space-y-3.5 ${
                      isRunning
                        ? 'bg-[#101b2b] border-[#00B4D8]/40 shadow-lg shadow-[#00B4D8]/5'
                        : isCompleted
                        ? 'bg-[#0f1725]/90 border-white/10 hover:border-white/20'
                        : 'bg-[#150f14]/80 border-red-500/20'
                    }`}
                  >
                    {/* Top Row: Title, Status Badge, Time */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {isRunning ? (
                          <div className="w-7 h-7 rounded-lg bg-[#00B4D8]/20 text-[#00B4D8] flex items-center justify-center shrink-0">
                            <Loader2 className="w-4 h-4 animate-spin" />
                          </div>
                        ) : isCompleted ? (
                          <div className="w-7 h-7 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                            <CheckCircle2 className="w-4 h-4" />
                          </div>
                        ) : (
                          <div className="w-7 h-7 rounded-lg bg-red-500/20 text-red-400 flex items-center justify-center shrink-0">
                            <AlertTriangle className="w-4 h-4" />
                          </div>
                        )}

                        <div className="min-w-0">
                          <h4 className="text-sm font-bold text-white truncate">
                            {plan?.title || `توليد #${String(jobs.length - idx).padStart(3, '0')}: ${job.prompt.slice(0, 40)}`}
                          </h4>
                          <span className="text-[10px] text-gray-400 font-mono">
                            {new Date(job.createdAt).toLocaleString('ar-SA')}
                          </span>
                        </div>
                      </div>

                      {/* Status Badge */}
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold border flex items-center gap-1.5 ${
                            isRunning
                              ? 'bg-[#00B4D8]/15 border-[#00B4D8]/40 text-[#90E0EF]'
                              : isCompleted
                              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                              : 'bg-red-500/15 border-red-500/40 text-red-300'
                          }`}
                        >
                          {isRunning && <span className="w-1.5 h-1.5 rounded-full bg-[#00B4D8] animate-ping" />}
                          <span>{job.stageLabel || job.status}</span>
                        </span>
                      </div>
                    </div>

                    {/* Running Progress Bar */}
                    {isRunning && (
                      <div className="space-y-1.5 p-3 rounded-xl bg-black/40 border border-white/5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-gray-300 font-medium flex items-center gap-1.5">
                            <Loader2 className="w-3 h-3 text-[#00B4D8] animate-spin" />
                            <span>{job.stageLabel}</span>
                          </span>
                          <span className="font-mono text-[#90E0EF] font-bold">{job.progress}%</span>
                        </div>
                        <div className="w-full h-2 bg-white/5 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-[#00B4D8] to-[#90E0EF] transition-all duration-500 rounded-full shadow-sm shadow-[#00B4D8]"
                            style={{ width: `${Math.max(5, job.progress)}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Prompt Preview */}
                    <div className="text-xs text-gray-300 leading-relaxed bg-black/30 p-2.5 rounded-xl border border-white/5">
                      <p className={isExpanded ? '' : 'line-clamp-2'}>{job.prompt}</p>
                      {job.prompt.length > 120 && (
                        <button
                          type="button"
                          onClick={() => toggleExpandPrompt(job.id)}
                          className="mt-1 text-[11px] text-[#00B4D8] hover:underline flex items-center gap-1"
                        >
                          {isExpanded ? (
                            <>
                              <span>طي النص</span>
                              <ChevronUp className="w-3 h-3" />
                            </>
                          ) : (
                            <>
                              <span>عرض النص كاملاً</span>
                              <ChevronDown className="w-3 h-3" />
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    {/* Metadata Badges */}
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-gray-300 font-mono">
                        {job.configuration.aspectRatio}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-gray-300 font-mono">
                        ⏱️ {duration}s
                      </span>
                      {scenesCount > 0 && (
                        <span className="px-2 py-0.5 rounded bg-[#00B4D8]/10 border border-[#00B4D8]/25 text-[#90E0EF]">
                          🎬 {scenesCount} مشاهد
                        </span>
                      )}
                      {job.configuration.voiceName && (
                        <span className="px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/25 text-emerald-300">
                          🎙️ {job.configuration.voiceName}
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-gray-400 capitalize">
                        {job.configuration.stylePreset}
                      </span>
                    </div>

                    {/* Action Buttons */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/5">
                      <div className="flex items-center gap-1.5">
                        {/* Preview Result */}
                        {(isCompleted || job.status === 'partial') && (
                          <button
                            type="button"
                            onClick={() => setSelectedJobForPreview(job)}
                            className="py-1.5 px-3 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-semibold text-gray-200 flex items-center gap-1.5 transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#00B4D8]" />
                            <span>معاينة النتيجة</span>
                          </button>
                        )}

                        {/* View Details */}
                        <button
                          type="button"
                          onClick={() => setSelectedJobForDetails(job)}
                          className="py-1.5 px-2.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-semibold text-gray-400 hover:text-white flex items-center gap-1 transition-colors"
                          title="عرض تفاصيل التوليد والأصول"
                        >
                          <Info className="w-3.5 h-3.5" />
                          <span>التفاصيل</span>
                        </button>

                        {/* Create Variation */}
                        <button
                          type="button"
                          onClick={() => handleCreateVariation(job)}
                          className="py-1.5 px-2.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-semibold text-gray-400 hover:text-white flex items-center gap-1 transition-colors"
                          title="إنشاء تنويع جديد ومستقل بناءً على هذا النص"
                        >
                          <Wand2 className="w-3.5 h-3.5 text-purple-400" />
                          <span>تنويع جديد</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {/* Cancel Button */}
                        {isRunning && (
                          <button
                            type="button"
                            onClick={() => cancelJob(job.id)}
                            className="py-1.5 px-3 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-300 text-xs font-semibold transition-colors"
                          >
                            إلغاء العملية
                          </button>
                        )}

                        {/* Retry Button */}
                        {isFailed && (
                          <button
                            type="button"
                            onClick={() => retryJob(job.id)}
                            className="py-1.5 px-3 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>إعادة المحاولة</span>
                          </button>
                        )}

                        {/* Delete Button */}
                        {confirmDeleteJobId === job.id ? (
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] text-red-300">تأكيد الحذف؟</span>
                            <button
                              type="button"
                              onClick={() => {
                                deleteJob(job.id);
                                setConfirmDeleteJobId(null);
                              }}
                              className="px-2 py-1 rounded bg-red-600 hover:bg-red-700 text-white text-[10px] font-bold"
                            >
                              نعم
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteJobId(null)}
                              className="px-2 py-1 rounded bg-white/10 text-gray-300 text-[10px]"
                            >
                              لا
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteJobId(job.id)}
                            className="p-1.5 rounded-lg text-gray-500 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                            title="حذف هذا السجل"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}

                        {/* Apply to Timeline */}
                        {isCompleted && (
                          <button
                            type="button"
                            onClick={() => applyJobToTimeline(job, studio)}
                            className="py-1.5 px-3.5 rounded-xl bg-gradient-to-r from-[#00B4D8] to-[#0096C7] hover:brightness-110 text-[#06101B] font-extrabold text-xs flex items-center gap-1.5 shadow-sm shadow-[#00B4D8]/20 transition-all"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>تطبيق على التايم لاين</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Footer */}
          <div className="px-6 py-3 border-t border-white/10 flex items-center justify-between text-xs text-gray-400 bg-[#111c2e]/60">
            <span>
              إجمالي السجلات: {jobs.length} ({completedJobs.length} مكتملة • {activeJobs.length} جارية)
            </span>
            <button
              type="button"
              onClick={closeCenter}
              className="py-1.5 px-4 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-semibold text-gray-300"
            >
              إغلاق
            </button>
          </div>
        </div>
      </div>

      {/* Standalone Preview Modal */}
      <GenerationPreviewModal
        job={selectedJobForPreview}
        isOpen={Boolean(selectedJobForPreview)}
        onClose={() => setSelectedJobForPreview(null)}
        onApplyToTimeline={(j) => applyJobToTimeline(j, studio)}
      />

      {/* Details Modal */}
      <GenerationDetailsModal
        job={selectedJobForDetails}
        isOpen={Boolean(selectedJobForDetails)}
        onClose={() => setSelectedJobForDetails(null)}
        onApplyToTimeline={(j) => applyJobToTimeline(j, studio)}
      />
    </>
  );
}

