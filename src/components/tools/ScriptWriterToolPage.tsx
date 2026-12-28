'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  BookOpen,
  Check,
  Clock,
  Copy,
  Download,
  Eye,
  FileText,
  Film,
  GraduationCap,
  Lightbulb,
  Megaphone,
  Package,
  PenLine,
  PlaySquare,
  RotateCcw,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { buildToolHref } from '@/lib/tools/registry';
import type { ToolJob } from '@/lib/tools/types';
import { AddToProjectButton } from './AddToProjectButton';
import { AIToolLayout } from './workspace/AIToolLayout';
import {
  AIToolContextPanel,
  AIToolEmptyState,
  AIToolHero,
  AIToolHistoryPanel,
  AIToolInputCard,
  AIToolPrimaryButton,
  AIToolResultPanel,
  AIToolSectionLabel,
  type AIToolPreset,
} from './workspace/AIToolPrimitives';

export interface ScriptWriterToolPageProps {
  locale: 'ar' | 'en';
  currentProjectId?: string | null;
  initialJobId?: string | null;
  initialBrief?: string | null;
  devLedgerBanner?: React.ReactNode;
}

const VIDEO_TYPES = [
  { id: 'educational', labelAr: 'فيديو تعليمي', labelEn: 'Educational Video' },
  { id: 'product_review', labelAr: 'مراجعة منتج', labelEn: 'Product Review' },
  { id: 'promo', labelAr: 'فيديو ترويجي', labelEn: 'Promotional Ad' },
  { id: 'shorts', labelAr: 'محتوى قصير (ريلز / شورتس)', labelEn: 'Short-form (Reels / Shorts)' },
  { id: 'story', labelAr: 'قصة ملهمة', labelEn: 'Inspiring Story' },
] as const;

const TONES = [
  { id: 'professional_simple', labelAr: 'احترافي ومبسّط', labelEn: 'Professional & Simple' },
  { id: 'energetic', labelAr: 'حماسي وإعلاني', labelEn: 'Energetic & Commercial' },
  { id: 'friendly', labelAr: 'ودي وعفوي', labelEn: 'Friendly & Conversational' },
  { id: 'formal', labelAr: 'رسمي وموثوق', labelEn: 'Formal & Authoritative' },
] as const;

const DURATIONS: Array<{ sec: 15 | 30 | 45 | 60; labelAr: string; labelEn: string }> = [
  { sec: 15, labelAr: 'حوالي 15 ثانية', labelEn: '~15 seconds' },
  { sec: 30, labelAr: 'حوالي 30 ثانية', labelEn: '~30 seconds' },
  { sec: 45, labelAr: 'حوالي 45 ثانية', labelEn: '~45 seconds' },
  { sec: 60, labelAr: 'حوالي 60 ثانية', labelEn: '~60 seconds' },
];

export const ScriptWriterToolPage: React.FC<ScriptWriterToolPageProps> = ({
  locale,
  currentProjectId,
  initialJobId,
  initialBrief,
  devLedgerBanner,
}) => {
  const isAr = locale === 'ar';
  const [brief, setBrief] = useState(initialBrief ? String(initialBrief) : '');
  const [videoType, setVideoType] = useState<string>('educational');
  const [tone, setTone] = useState<string>('professional_simple');
  const [targetDurationSec, setTargetDurationSec] = useState<15 | 30 | 45 | 60>(30);
  const [editableOutput, setEditableOutput] = useState('');
  const [copied, setCopied] = useState(false);

  const [estimateCredits, setEstimateCredits] = useState<number | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeJob, setActiveJob] = useState<ToolJob | null>(null);
  const [recentJobs, setRecentJobs] = useState<ToolJob[]>([]);

  const loadJobs = async () => {
    try {
      const [jobsRes, dbRes] = await Promise.all([
        fetch('/api/tools/jobs?toolId=script-writer'),
        fetch('/api/tools/generations?toolId=script-writer&limit=12'),
      ]);
      const jobsData = await jobsRes.json().catch(() => ({}));
      const dbData = await dbRes.json().catch(() => ({}));
      const merged: ToolJob[] = jobsRes.ok && Array.isArray(jobsData?.jobs) ? [...jobsData.jobs] : [];
      const seenIds = new Set(merged.map((j) => j.id));
      if (dbRes.ok && Array.isArray(dbData?.generations)) {
        for (const item of dbData.generations) {
          const jobId = String(item.inputJson?.jobId || item.id);
          if (seenIds.has(jobId)) continue;
          seenIds.add(jobId);
          merged.push({
            id: jobId,
            userId: String(item.userId || ''),
            projectId: item.projectId ? String(item.projectId) : undefined,
            toolId: 'script-writer',
            status: 'completed',
            input: {
              brief: String(item.inputJson?.prompt || item.title || ''),
              targetDurationSec: Number(item.inputJson?.targetDurationSec || 30),
            },
            output: {
              ...(item.outputJson && typeof item.outputJson === 'object' ? item.outputJson : {}),
              scriptText: String(item.outputJson?.scriptText || ''),
              suggestedTitle: String(item.title || ''),
            },
            estimatedCredits: Number(item.creditsUsed || 0),
            chargedCredits: Number(item.creditsUsed || 0),
            providerCalls: [],
            createdAt: String(item.createdAt || new Date().toISOString()),
          });
        }
      }
      setRecentJobs(merged);
    } catch {}
  };

  useEffect(() => {
    void loadJobs();
  }, []);

  // Re-run / link-back seed from ?jobId=...
  useEffect(() => {
    if (!initialJobId) return;
    fetch(`/api/tools/jobs/${encodeURIComponent(initialJobId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const j = data?.job as ToolJob | undefined;
        if (!j) return;
        seedFromJob(j);
      })
      .catch(() => {});
  }, [initialJobId]);

  const seedFromJob = (j: ToolJob) => {
    setActiveJob(j);
    if (typeof j.input?.brief === 'string') setBrief(j.input.brief);
    const len = Number(j.input?.targetDurationSec);
    if (len === 15 || len === 30 || len === 45 || len === 60) setTargetDurationSec(len);
    if (typeof j.output?.scriptText === 'string') setEditableOutput(j.output.scriptText);
    setError(null);
  };

  const handleGenerate = async () => {
    const cleanBrief = brief.trim();
    if (!cleanBrief) {
      setError(
        isAr ? 'يرجى كتابة فكرة الفيديو أولاً.' : 'Please enter a video idea first.'
      );
      return;
    }

    setRunning(true);
    setError(null);
    try {
      // Estimate real credits first (fail-closed wallet!)
      const estRes = await fetch('/api/tools/jobs/estimate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toolId: 'script-writer',
          input: { brief: cleanBrief, mode: 'draft', targetDurationSec },
        }),
      });
      const estData = await estRes.json().catch(() => ({}));
      if (estRes.status === 503 || estData?.code === 'WALLET_UNAVAILABLE') {
        throw new Error(
          isAr
            ? 'المحفظة غير متاحة حالياً — لا يمكن بدء التوليد بدون التحقق من رصيد الحساب.'
            : `Wallet unavailable — cannot start generation (${estData?.detail || 'balance check failed'}).`
        );
      }
      if (!estRes.ok || !estData?.ok) {
        throw new Error(estData?.error || `HTTP ${estRes.status}`);
      }
      setEstimateCredits(Number(estData.estimatedCredits ?? 8));

      const typeLabel = VIDEO_TYPES.find((v) => v.id === videoType)?.[isAr ? 'labelAr' : 'labelEn'] || '';
      const toneLabel = TONES.find((t) => t.id === tone)?.[isAr ? 'labelAr' : 'labelEn'] || '';
      const enrichedBrief = `${cleanBrief}\n\n[${isAr ? 'النوع' : 'Type'}: ${typeLabel} | ${
        isAr ? 'النبرة' : 'Tone'
      }: ${toneLabel}]`;

      const res = await fetch('/api/tools/jobs/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toolId: 'script-writer',
          projectId: currentProjectId || undefined,
          estimatedCredits: estData.estimatedCredits,
          input: {
            brief: enrichedBrief,
            rawIdea: cleanBrief,
            videoType,
            tone,
            mode: 'draft',
            targetDurationSec,
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 503 || data?.code === 'WALLET_UNAVAILABLE') {
        throw new Error(
          isAr
            ? 'المحفظة غير متاحة — لم يبدأ التوليد.'
            : `Wallet unavailable — generation aborted (${data?.detail || 'account wallet unreachable'}).`
        );
      }
      if (!res.ok || !data?.job) {
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      setActiveJob(data.job);
      setEditableOutput(
        typeof data.job.output?.scriptText === 'string' ? data.job.output.scriptText : ''
      );
      await loadJobs();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  const handleDownloadTxt = (text: string, title = 'script') => {
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.replace(/\s+/g, '-').slice(0, 40) || 'script'}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const presets: AIToolPreset[] = [
    {
      id: 'edu',
      label: isAr ? 'فيديو تعليمي' : 'Educational Video',
      icon: <GraduationCap className="w-4 h-4" />,
      onSelect: () => {
        setVideoType('educational');
        setTone('professional_simple');
        setTargetDurationSec(45);
        setBrief(
          isAr
            ? 'فيديو تعليمي مبسط عن فوائد الذكاء الاصطناعي في صناعة المحتوى وكيف يختصر وقت المونتاج.'
            : 'An easy-to-follow educational video explaining how AI speeds up content creation and video editing.'
        );
      },
    },
    {
      id: 'review',
      label: isAr ? 'مراجعة منتج' : 'Product Review',
      icon: <Package className="w-4 h-4" />,
      onSelect: () => {
        setVideoType('product_review');
        setTone('friendly');
        setTargetDurationSec(30);
        setBrief(
          isAr
            ? 'مراجعة سريعة لأبرز ثلاث مميزات في منتجي الجديد مع مقارنة عملية وخاتمة واضحة.'
            : 'A quick review highlighting the top 3 features of my product with a clear verdict.'
        );
      },
    },
    {
      id: 'promo',
      label: isAr ? 'فيديو ترويجي' : 'Promotional Video',
      icon: <Megaphone className="w-4 h-4" />,
      onSelect: () => {
        setVideoType('promo');
        setTone('energetic');
        setTargetDurationSec(30);
        setBrief(
          isAr
            ? 'إعلان ترويجي سريع يبدأ بسؤال خاطف ثم يعرض الحل والقيمة وينتهي بدعوة للتجربة.'
            : 'A punchy promo ad opening with a strong hook, showcasing the solution, and closing with a CTA.'
        );
      },
    },
    {
      id: 'shorts',
      label: isAr ? 'محتوى قصير (ريلز / شورتس)' : 'Short-form (Reels / Shorts)',
      icon: <PlaySquare className="w-4 h-4" />,
      onSelect: () => {
        setVideoType('shorts');
        setTone('energetic');
        setTargetDurationSec(15);
        setBrief(
          isAr
            ? 'ريل سريع من 3 جمل خاطفة يقدم نصيحة عملية قابلة للتطبيق فوراً.'
            : 'A fast 3-sentence vertical short delivering one immediately actionable tip.'
        );
      },
    },
    {
      id: 'story',
      label: isAr ? 'قصة ملهمة' : 'Inspiring Story',
      icon: <BookOpen className="w-4 h-4" />,
      onSelect: () => {
        setVideoType('story');
        setTone('friendly');
        setTargetDurationSec(60);
        setBrief(
          isAr
            ? 'قصة قصيرة ملهمة عن تحويل فكرة بسيطة إلى مشروع ناجح بخطوات واقعية.'
            : 'A short inspiring story about turning a simple idea into a working product step by step.'
        );
      },
    },
  ];

  const tips = isAr
    ? [
        'اكتب فكرة واضحة ومحددة للفيديو.',
        'حدد نوع الفيديو والجمهور المستهدف.',
        'اختر النبرة المناسبة (رسمية، ودية، حماسية...).',
        'حدد مدة تقريبية للفيديو.',
      ]
    : [
        'Write a clear, specific video idea.',
        'Choose the video type and target audience.',
        'Pick a tone that fits your brand voice.',
        'Set an approximate target duration.',
      ];

  const contextPanel = (
    <AIToolContextPanel
      locale={locale}
      aboutText={
        isAr
          ? 'تساعدك هذه الأداة على كتابة سكربت احترافي لفيديوهاتك (تعليمية، ترويجية، شرح، أو محتوى سوشيال ميديا) باستخدام الذكاء الاصطناعي.'
          : 'Write crisp, ready-to-narrate video scripts (educational, promotional, explainers, or social reels) powered by AI.'
      }
      presets={presets}
      tips={tips}
    />
  );

  return (
    <AIToolLayout
      locale={locale}
      activeToolId="script-writer"
      contextPanel={contextPanel}
      devLedgerBanner={devLedgerBanner}
    >
      <div data-testid="tool-page-script-writer" className="space-y-5">
        <AIToolHero
          locale={locale}
          toolTitle={isAr ? 'كاتب السكربت بالذكاء الاصطناعي' : 'AI Script Writer'}
          toolDescription={
            isAr
              ? 'أنشئ سكربت احترافي ومناسب لفيديوك خلال ثوانٍ باستخدام الذكاء الاصطناعي.'
              : 'Generate a polished, ready-to-record script tailored to your video in seconds.'
          }
          icon={<PenLine className="w-6 h-6" />}
          heroImageSrc="/assets/tool-script-writer.jpg"
        />

        {/* Main Input Card (mirrors reference layout) */}
        <AIToolInputCard>
          {/* 1. Video Idea */}
          <div className="space-y-2.5">
            <AIToolSectionLabel
              icon={<Lightbulb className="w-4 h-4" />}
              hint={
                isAr
                  ? 'اكتب فكرة الفيديو أو الموضوع الذي تريد إنشاء سكربت له.'
                  : 'Write the idea or topic you want to turn into a video script.'
              }
            >
              {isAr ? '1. فكرة الفيديو' : '1. Video Idea'}
            </AIToolSectionLabel>

            <div className="relative rounded-xl border border-sky-400/20 bg-[#061326] focus-within:border-cyan-400/70 focus-within:ring-2 focus-within:ring-cyan-400/15 transition">
              <textarea
                rows={4}
                maxLength={2000}
                value={brief}
                data-testid="script-writer-brief"
                onChange={(e) => {
                  setBrief(e.target.value);
                  if (error) setError(null);
                }}
                placeholder={
                  isAr
                    ? 'مثال: فيديو عن فوائد الذكاء الاصطناعي في التعليم...'
                    : 'e.g. A video about how AI transforms modern education...'
                }
                className="w-full resize-none bg-transparent px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none leading-relaxed"
              />
              <div className="flex justify-end px-3 pb-2 text-[11px] font-mono text-slate-400 tabular-nums">
                {brief.length} / 2,000
              </div>
            </div>
          </div>

          {/* 2, 3, 4 Controls Row */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="block space-y-2">
              <span className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
                <Film className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span>{isAr ? '2. نوع الفيديو' : '2. Video Type'}</span>
              </span>
              <select
                value={videoType}
                onChange={(e) => setVideoType(e.target.value)}
                className="w-full rounded-xl border border-sky-400/20 bg-[#061326] px-3 py-2.5 text-xs sm:text-sm text-white focus:border-cyan-400/70 focus:outline-none"
              >
                {VIDEO_TYPES.map((vt) => (
                  <option key={vt.id} value={vt.id}>
                    {isAr ? vt.labelAr : vt.labelEn}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-2">
              <span className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
                <Volume2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span>{isAr ? '3. النبرة والأسلوب' : '3. Tone & Style'}</span>
              </span>
              <select
                value={tone}
                onChange={(e) => setTone(e.target.value)}
                className="w-full rounded-xl border border-sky-400/20 bg-[#061326] px-3 py-2.5 text-xs sm:text-sm text-white focus:border-cyan-400/70 focus:outline-none"
              >
                {TONES.map((tn) => (
                  <option key={tn.id} value={tn.id}>
                    {isAr ? tn.labelAr : tn.labelEn}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-2">
              <span className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
                <Clock className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span>{isAr ? '4. المدة التقريبية' : '4. Target Duration'}</span>
              </span>
              <select
                value={targetDurationSec}
                onChange={(e) =>
                  setTargetDurationSec(Number(e.target.value) as 15 | 30 | 45 | 60)
                }
                className="w-full rounded-xl border border-sky-400/20 bg-[#061326] px-3 py-2.5 text-xs sm:text-sm text-white focus:border-cyan-400/70 focus:outline-none"
              >
                {DURATIONS.map((d) => (
                  <option key={d.sec} value={d.sec}>
                    {isAr ? d.labelAr : d.labelEn}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Full-width Electric Blue Primary Action */}
          <AIToolPrimaryButton
            type="button"
            data-testid="script-writer-run-btn"
            loading={running}
            disabled={!brief.trim()}
            onClick={() => void handleGenerate()}
          >
            {!running && <Sparkles className="w-4 h-4 shrink-0" />}
            <span>
              {running
                ? isAr
                  ? 'جارٍ إنشاء السكربت...'
                  : 'Generating script...'
                : isAr
                  ? 'إنشاء السكربت'
                  : 'Generate Script'}
            </span>
          </AIToolPrimaryButton>

          {estimateCredits !== null && (
            <p className="text-center text-[11px] font-mono text-slate-400">
              {isAr
                ? `التكلفة التقديرية: ${estimateCredits} رصيد (لا يُخصم رصيد عند استخدام البديل)`
                : `Est. ${estimateCredits} credits (0 charged on fallback)`}
            </p>
          )}
        </AIToolInputCard>

        {/* Generated Result Panel */}
        {activeJob && (
          <AIToolResultPanel
            testId="script-writer-result"
            title={
              <>
                <FileText className="w-4 h-4 text-cyan-400" />
                <span>
                  {String(
                    activeJob.output?.suggestedTitle ||
                      (isAr ? 'السكربت المولّد' : 'Generated Script')
                  )}
                </span>
              </>
            }
            actions={
              <>
                <button
                  type="button"
                  onClick={() => void handleCopy(editableOutput)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/20 bg-[#08182E] hover:bg-[#102746] px-2.5 py-1.5 text-xs text-slate-200 transition"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? (isAr ? 'تم النسخ' : 'Copied') : isAr ? 'نسخ' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleDownloadTxt(
                      editableOutput,
                      String(activeJob.output?.suggestedTitle || 'script')
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/20 bg-[#08182E] hover:bg-[#102746] px-2.5 py-1.5 text-xs text-slate-200 transition"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isAr ? 'تحميل' : 'Download'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleGenerate()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/20 bg-[#08182E] hover:bg-[#102746] px-2.5 py-1.5 text-xs text-slate-200 transition"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{isAr ? 'إعادة التوليد' : 'Regenerate'}</span>
                </button>
              </>
            }
          >
            {activeJob.fallbackUsed && activeJob.fallbackReason && (
              <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-100">
                {activeJob.fallbackReason}
              </div>
            )}

            <textarea
              rows={7}
              value={editableOutput}
              onChange={(e) => setEditableOutput(e.target.value)}
              className="w-full rounded-xl border border-sky-400/15 bg-[#061326] px-4 py-3 text-sm text-white leading-relaxed focus:border-cyan-400/60 focus:outline-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-[11px] font-mono text-slate-400">
                {activeJob.chargedCredits} cr ·{' '}
                {editableOutput.trim().split(/\s+/).filter(Boolean).length}{' '}
                {isAr ? 'كلمة' : 'words'}
              </span>
              {activeJob.status === 'completed' && (
                <AddToProjectButton
                  locale={locale}
                  jobId={activeJob.id}
                  currentProjectId={currentProjectId}
                  title={String(activeJob.output?.suggestedTitle || 'Script')}
                  summary={editableOutput.slice(0, 140)}
                />
              )}
            </div>
          </AIToolResultPanel>
        )}

        {/* Previous Results History (mirrors reference bottom card) */}
        <AIToolHistoryPanel title={isAr ? 'النتائج السابقة' : 'Previous Results'}>
          {recentJobs.length === 0 ? (
            <AIToolEmptyState
              icon={<FileText className="w-7 h-7" />}
              title={isAr ? 'لا توجد نتائج سابقة بعد.' : 'No previous scripts yet.'}
              description={
                isAr
                  ? 'ابدأ بكتابة فكرة الفيديو بالأعلى واضغط إنشاء السكربت.'
                  : 'Enter a video idea above and click Generate Script.'
              }
            />
          ) : (
            <div className="space-y-2.5">
              {recentJobs.slice(0, 6).map((j) => {
                const title = String(
                  j.output?.suggestedTitle || j.input?.rawIdea || j.input?.brief || j.id
                ).slice(0, 72);
                const text = String(j.output?.scriptText || '');
                const words = text.trim() ? text.trim().split(/\s+/).length : 0;
                const dateLabel = new Date(j.createdAt).toLocaleDateString(
                  isAr ? 'ar-EG' : 'en-US',
                  { month: 'short', day: 'numeric' }
                );
                return (
                  <div
                    key={j.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-400/15 bg-[#061326]/90 px-4 py-3 hover:border-sky-400/35 transition"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 border border-sky-400/20 text-cyan-300">
                        <FileText className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-semibold text-white truncate">
                          {title}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {dateLabel}
                          {words > 0 ? ` • ${words} ${isAr ? 'كلمة' : 'words'}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Link
                        href={buildToolHref({
                          locale,
                          toolId: 'script-writer',
                          projectId: currentProjectId,
                          jobId: j.id,
                        })}
                        onClick={() => seedFromJob(j)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/25 bg-[#0A1F3A] hover:bg-[#112B4E] px-3 py-1.5 text-xs font-semibold text-cyan-200 transition"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{isAr ? 'عرض' : 'View'}</span>
                      </Link>
                      {text && (
                        <button
                          type="button"
                          onClick={() => handleDownloadTxt(text, title)}
                          title={isAr ? 'تحميل' : 'Download'}
                          className="p-1.5 rounded-lg border border-sky-400/20 bg-[#0A1F3A] hover:bg-[#112B4E] text-slate-300 hover:text-white transition"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </AIToolHistoryPanel>
      </div>
    </AIToolLayout>
  );
};
