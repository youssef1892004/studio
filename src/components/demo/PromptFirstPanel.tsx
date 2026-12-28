'use client';

import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  DollarSign,
  FileAudio,
  ImagePlus,
  Loader2,
  Mic,
  Play,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
  Wand2,
} from 'lucide-react';
import type {
  PromptFirstActualCost,
  PromptFirstCostEstimate,
  PromptFirstScreenshotVisionSummary,
  PromptFirstTargetLengthSec,
  PromptFirstTone,
  PromptFirstVoiceCandidate,
} from '@/lib/voice-led-demo/prompt-first';
import type { VoiceLedDemoShotInput } from '@/lib/voice-led-demo/types';

export interface PromptFirstPanelProps {
  uiLocale: 'ar' | 'en';
  brief: string;
  onBriefChange: (val: string) => void;
  targetLengthSec: PromptFirstTargetLengthSec;
  onTargetLengthChange: (val: PromptFirstTargetLengthSec) => void;
  shots: readonly VoiceLedDemoShotInput[];
  onScreenshotsFiles: (files: File[]) => void;
  onRemoveShot: (shotId: string) => void;
  customAudioFile: { name: string; durationSec: number } | null;
  onCustomAudioFile: (file: File) => void;
  onClearCustomAudio: () => void;
  allowStockFill: boolean;
  onAllowStockFillChange: (val: boolean) => void;
  sfxLevel: number;
  onSfxLevelChange: (val: number) => void;
  sfxMuted: boolean;
  onSfxMutedChange: (val: boolean) => void;
  stage: 'idle' | 'preparing' | 'prepared' | 'building' | 'built';
  errorMsg: string | null;
  parseWarning?: string;
  unsupportedNotice: string;
  detectedLanguage: 'ar' | 'en';
  detectedTone: PromptFirstTone;
  visionSummaries: readonly PromptFirstScreenshotVisionSummary[];
  scriptText: string;
  onScriptChange: (val: string) => void;
  suggestedVoices: readonly PromptFirstVoiceCandidate[];
  allArabicVoices: readonly PromptFirstVoiceCandidate[];
  selectedVoiceId: string;
  onSelectVoiceId: (voiceId: string) => void;
  estimatedCost: PromptFirstCostEstimate;
  actualCost: PromptFirstActualCost;
  onPrimaryAction: () => void;
  onReprepare: () => void;
}

const LENGTH_OPTIONS: readonly PromptFirstTargetLengthSec[] = [15, 30, 45, 60];

export const PromptFirstPanel: React.FC<PromptFirstPanelProps> = ({
  uiLocale,
  brief,
  onBriefChange,
  targetLengthSec,
  onTargetLengthChange,
  shots,
  onScreenshotsFiles,
  onRemoveShot,
  customAudioFile,
  onCustomAudioFile,
  onClearCustomAudio,
  allowStockFill,
  onAllowStockFillChange,
  sfxLevel,
  onSfxLevelChange,
  sfxMuted,
  onSfxMutedChange,
  stage,
  errorMsg,
  parseWarning,
  unsupportedNotice,
  detectedLanguage,
  detectedTone,
  visionSummaries,
  scriptText,
  onScriptChange,
  suggestedVoices,
  allArabicVoices,
  selectedVoiceId,
  onSelectVoiceId,
  estimatedCost,
  actualCost,
  onPrimaryAction,
  onReprepare,
}) => {
  const isAr = uiLocale === 'ar';
  const [isDragging, setIsDragging] = useState(false);
  const [showAllVoices, setShowAllVoices] = useState(false);
  const [playingPreviewId, setPlayingPreviewId] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  const isBusy = stage === 'preparing' || stage === 'building';
  const hasPrepared = stage === 'prepared' || stage === 'building' || stage === 'built';

  const wordCount = scriptText.trim() ? scriptText.trim().split(/\s+/).filter(Boolean).length : 0;

  const toggleVoicePreview = (voice: PromptFirstVoiceCandidate, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!voice.previewUrl) return;
    if (playingPreviewId === voice.voiceId) {
      previewAudioRef.current?.pause();
      setPlayingPreviewId(null);
      return;
    }
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
    }
    const audio = new Audio(voice.previewUrl);
    previewAudioRef.current = audio;
    setPlayingPreviewId(voice.voiceId);
    audio.onended = () => setPlayingPreviewId(null);
    audio.onerror = () => setPlayingPreviewId(null);
    void audio.play().catch(() => setPlayingPreviewId(null));
  };

  const primaryButtonLabel = (() => {
    if (stage === 'preparing') {
      return isAr ? 'جارٍ قراءة اللقطات وكتابة السكربت...' : 'Analyzing screenshots & writing script...';
    }
    if (stage === 'building') {
      return customAudioFile
        ? isAr
          ? 'جارٍ بناء المونتاج والمشاهد...'
          : 'Building timeline & scenes...'
        : isAr
          ? 'جارٍ توليد الصوت وبناء الفيديو...'
          : 'Generating voice & building video...';
    }
    if (stage === 'prepared') {
      return customAudioFile
        ? isAr
          ? 'بناء الفيديو من التسجيل المرفوع'
          : 'Build Video from Uploaded Audio'
        : isAr
          ? 'توليد الصوت وبناء الفيديو'
          : 'Generate Narration & Build Video';
    }
    if (stage === 'built') {
      return isAr ? 'تحديث الصوت وبناء الفيديو' : 'Update Voice & Rebuild Video';
    }
    return isAr ? 'تحليل اللقطات وإعداد السكربت' : 'Analyze Screenshots & Draft Script';
  })();

  const handleDrop = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer?.files || []).filter((f) =>
      f.type.startsWith('image/')
    );
    if (files.length > 0) {
      onScreenshotsFiles(files);
    }
  };

  const summaryByShotId = new Map(visionSummaries.map((s) => [s.shotId, s]));

  return (
    <div className="space-y-4" dir={isAr ? 'rtl' : 'ltr'} data-testid="prompt-first-panel">
      {/* Unified One-Screen Prompt Card */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/75 p-4 space-y-4">
        {/* 1. Brief */}
        <div className="space-y-1.5">
          <label
            htmlFor="prompt-first-brief-input"
            className="flex items-center justify-between text-xs font-semibold text-white"
          >
            <span className="flex items-center gap-1.5">
              <Wand2 className="w-4 h-4 text-cyan-400" />
              {isAr ? 'فكرة الفيديو / الوصف (عربي أو إنجليزي)' : 'Video Brief (Arabic or English)'}
            </span>
            <span className="text-[11px] font-normal text-slate-400">
              {shots.length === 0
                ? isAr
                  ? 'بدون لقطات: مشاهد حركة قابلة للتعديل بالكامل'
                  : 'No screenshots: fully editable animated motion scenes'
                : isAr
                  ? 'يلتزم النص بما يظهر في اللقطات فقط'
                  : 'Strictly grounded in uploaded screenshots'}
            </span>
          </label>
          <textarea
            id="prompt-first-brief-input"
            rows={3}
            data-testid="prompt-first-brief"
            value={brief}
            onChange={(e) => onBriefChange(e.target.value)}
            placeholder={
              isAr
                ? 'مثال: إعلان سريع واحترافي لمدة 30 ثانية يستعرض تجربة المستخدم في اللقطات المرفوعة بنبرة واثقة وحماسية...'
                : 'Example: 30s crisp commercial showcasing the product workflow visible in the screenshots...'
            }
            className="w-full rounded-lg bg-slate-950 border border-slate-800 px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
          />
        </div>

        {/* 2. Screenshots Drop Zone */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-white">
            <span className="flex items-center gap-1.5">
              <ImagePlus className="w-4 h-4 text-cyan-400" />
              {isAr
                ? `لقطات المنتج (${shots.length})`
                : `Product Screenshots (${shots.length})`}
            </span>
            <label className="inline-flex items-center gap-1.5 text-[11px] font-normal text-cyan-300 hover:text-cyan-200 cursor-pointer">
              <FileAudio className="w-3.5 h-3.5" />
              <input
                type="file"
                accept="audio/*"
                data-testid="prompt-first-custom-audio-input"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onCustomAudioFile(file);
                }}
              />
              {customAudioFile
                ? isAr
                  ? 'تغيير التسجيل الصوتي'
                  : 'Replace audio recording'
                : isAr
                  ? 'أو ارفع تسجيلاً صوتياً خاصاً (تخطي TTS)'
                  : 'Or upload own recording (skip TTS)'}
            </label>
          </div>

          <label
            data-testid="prompt-first-screenshots-dropzone"
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`flex flex-col items-center justify-center rounded-lg border border-dashed px-4 py-4 cursor-pointer transition text-center ${
              isDragging
                ? 'border-cyan-400 bg-cyan-500/10'
                : 'border-slate-700 bg-slate-950/60 hover:border-cyan-500/60'
            }`}
          >
            <input
              type="file"
              accept="image/*"
              multiple
              data-testid="prompt-first-screenshots-input"
              className="hidden"
              onChange={(e) => {
                const files = Array.from(e.target.files || []);
                if (files.length > 0) onScreenshotsFiles(files);
              }}
            />
            <span className="text-xs text-slate-300">
              {isAr
                ? 'اسحب وأفلت لقطات الشاشة هنا أو اضغط للاختيار (PNG / JPG / WebP)'
                : 'Drag & drop screenshots here, or click to select (PNG / JPG / WebP)'}
            </span>
          </label>

          {shots.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {shots.map((s, idx) => {
                const vis = summaryByShotId.get(s.id);
                return (
                  <div
                    key={s.id}
                    data-testid={`prompt-first-shot-chip-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/80 p-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={s.imageUrl}
                        alt={s.name}
                        className="w-12 h-9 object-cover rounded border border-slate-700 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-white truncate">
                          {idx + 1}. {s.name}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400 truncate">
                          {s.naturalWidth || '?'}×{s.naturalHeight || '?'}
                          {vis ? ` · ${vis.regionSource}` : ''}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveShot(s.id)}
                      aria-label={`Remove ${s.name}`}
                      className="text-slate-500 hover:text-rose-400 p-1 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {customAudioFile && (
            <div
              data-testid="prompt-first-custom-audio-badge"
              className="flex items-center justify-between rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-200"
            >
              <span>
                {isAr ? 'تسجيل صوتي مرفوع:' : 'Custom recording:'} {customAudioFile.name} (
                {customAudioFile.durationSec.toFixed(2)}s — TTS $0.00)
              </span>
              <button
                type="button"
                onClick={onClearCustomAudio}
                className="text-[11px] underline hover:text-white"
              >
                {isAr ? 'إزالة واستخدام صوت ذكي' : 'Remove & use AI voice'}
              </button>
            </div>
          )}
        </div>

        {/* 3. Length Selector + Stock/SFX quick preferences */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-2" data-testid="prompt-first-length">
            <span className="text-xs text-slate-300 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-cyan-400" />
              {isAr ? 'المدة:' : 'Length:'}
            </span>
            <div className="flex rounded-lg border border-slate-700 bg-slate-950 p-0.5">
              {LENGTH_OPTIONS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  data-testid={`prompt-first-length-${sec}`}
                  onClick={() => onTargetLengthChange(sec)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition ${
                    targetLengthSec === sec
                      ? 'bg-cyan-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-300">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                data-testid="prompt-first-allow-stock"
                checked={allowStockFill}
                onChange={(e) => onAllowStockFillChange(e.target.checked)}
                className="accent-cyan-500"
              />
              <span>{isAr ? 'ملء Stock مسموح فقط' : 'Stock fill where allowed'}</span>
            </label>

            <label className="inline-flex items-center gap-1.5">
              <span>{isAr ? 'SFX:' : 'SFX:'}</span>
              <input
                type="range"
                min={0}
                max={100}
                value={sfxMuted ? 0 : Math.round(sfxLevel * 100)}
                onChange={(e) => {
                  const pct = Number(e.target.value) / 100;
                  onSfxMutedChange(pct === 0);
                  if (pct > 0) onSfxLevelChange(pct);
                }}
                className="w-16 accent-cyan-500"
              />
            </label>
          </div>
        </div>

        {/* 4. Estimated Cost BEFORE Paid Calls */}
        <div
          data-testid="prompt-first-estimated-cost"
          className="rounded-lg border border-slate-800 bg-slate-950/75 px-3 py-2 text-[11px] font-mono text-slate-300 flex flex-wrap items-center justify-between gap-2"
        >
          <span className="flex items-center gap-1.5 text-cyan-300 font-semibold">
            <DollarSign className="w-3.5 h-3.5" />
            {isAr ? 'التكلفة التقديرية قبل التشغيل:' : 'Estimated cost before paid calls:'} $
            {estimatedCost.totalEstimatedUsd.toFixed(4)}
          </span>
          <span className="text-slate-400">
            Vision ${estimatedCost.visionUsd.toFixed(4)} · LLM ${estimatedCost.scriptLlmUsd.toFixed(4)} · TTS{' '}
            {customAudioFile ? '$0.0000' : `$${estimatedCost.ttsUsd.toFixed(4)}`}
            {allowStockFill ? ` · Stock Screen $${estimatedCost.stockVisionUsd.toFixed(4)}` : ''}
          </span>
        </div>

        {/* Step 1 Outputs Inline: Unsupported Notice + Editable Script + Voice Picker */}
        {hasPrepared && (
          <div className="space-y-4 pt-2 border-t border-slate-800">
            {parseWarning && (
              <div
                data-testid="prompt-first-parse-warning"
                className="flex items-start gap-2 rounded-lg border border-orange-500/45 bg-orange-500/10 px-3 py-2 text-xs text-orange-200"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-orange-400" />
                <span>{parseWarning}</span>
              </div>
            )}

            {unsupportedNotice && (
              <div
                data-testid="prompt-first-unsupported-notice"
                className="flex items-start gap-2 rounded-lg border border-amber-500/45 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                <span>{unsupportedNotice}</span>
              </div>
            )}

            {/* Editable Script Field */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <label htmlFor="prompt-first-script-editor" className="font-semibold text-white">
                  {isAr ? 'السكربت المقترح (قابل للتعديل قبل التوليد)' : 'Editable Narration Script'}
                </label>
                <span className="font-mono text-[11px] text-slate-400">
                  {detectedLanguage.toUpperCase()} · {detectedTone} · {wordCount}{' '}
                  {isAr ? 'كلمة' : 'words'} ({scriptText.length} chars)
                </span>
              </div>
              <textarea
                id="prompt-first-script-editor"
                rows={4}
                data-testid="prompt-first-script-editor"
                value={scriptText}
                onChange={(e) => onScriptChange(e.target.value)}
                dir={detectedLanguage === 'ar' ? 'rtl' : 'ltr'}
                className="w-full rounded-lg bg-slate-950 border border-cyan-500/35 px-3 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none leading-relaxed"
              />
            </div>

            {/* ElevenLabs Arabic Voice Picker (3 Suggested + Full List) */}
            {!customAudioFile && (
              <div className="space-y-2" data-testid="prompt-first-voice-picker">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white flex items-center gap-1.5">
                    <Mic className="w-4 h-4 text-cyan-400" />
                    {isAr
                      ? 'اختيار الصوت العربي (3 أصوات مقترحة لنبرة الوصف)'
                      : 'Arabic Voice (Top 3 Tone Matches)'}
                  </span>
                  {allArabicVoices.length > 3 && (
                    <button
                      type="button"
                      data-testid="prompt-first-toggle-all-voices"
                      onClick={() => setShowAllVoices((v) => !v)}
                      className="text-[11px] text-cyan-300 hover:underline"
                    >
                      {showAllVoices
                        ? isAr
                          ? 'إخفاء القائمة الكاملة'
                          : 'Hide full voice list'
                        : isAr
                          ? `عرض كل الأصوات (${allArabicVoices.length})`
                          : `All Arabic voices (${allArabicVoices.length})`}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {suggestedVoices.map((voice, idx) => {
                    const selected = selectedVoiceId === voice.voiceId;
                    const isPreviewing = playingPreviewId === voice.voiceId;
                    return (
                      <div
                        key={voice.voiceId}
                        role="button"
                        tabIndex={0}
                        data-testid={`prompt-first-voice-card-${idx}`}
                        onClick={() => onSelectVoiceId(voice.voiceId)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelectVoiceId(voice.voiceId);
                          }
                        }}
                        className={`rounded-lg border p-2.5 text-xs transition cursor-pointer space-y-1.5 ${
                          selected
                            ? 'border-cyan-400 bg-cyan-500/15'
                            : 'border-slate-800 bg-slate-950/70 hover:border-slate-600'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="min-w-0">
                            <div className="font-semibold text-white truncate">
                              {isAr ? voice.displayNameAr : voice.displayNameEn}
                            </div>
                            <div className="text-[10px] text-cyan-300 truncate">
                              {isAr ? voice.fitReasonAr : voice.fitReasonEn}
                            </div>
                          </div>
                          {selected && (
                            <CheckCircle2 className="w-4 h-4 text-cyan-400 shrink-0" />
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
                          <span>{voice.accent === 'egyptian' ? 'مصري / ar-EG' : 'فصحى / MSA'}</span>
                          {voice.previewUrl && (
                            <button
                              type="button"
                              onClick={(e) => toggleVoicePreview(voice, e)}
                              className="inline-flex items-center gap-1 rounded bg-slate-800 px-1.5 py-0.5 text-slate-200 hover:bg-slate-700"
                            >
                              {isPreviewing ? (
                                <Square className="w-2.5 h-2.5" />
                              ) : (
                                <Play className="w-2.5 h-2.5" />
                              )}
                              {isPreviewing ? (isAr ? 'إيقاف' : 'Stop') : isAr ? 'استماع' : 'Sample'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {showAllVoices && (
                  <select
                    aria-label={isAr ? 'جميع أصوات ElevenLabs العربية' : 'All ElevenLabs Arabic Voices'}
                    data-testid="prompt-first-all-voices-select"
                    value={selectedVoiceId}
                    onChange={(e) => onSelectVoiceId(e.target.value)}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white"
                  >
                    {allArabicVoices.map((v) => (
                      <option key={v.voiceId} value={v.voiceId}>
                        {isAr ? v.displayNameAr : v.displayNameEn} — {v.accent === 'egyptian' ? 'Egyptian Arabic' : 'Arabic'} ({v.voiceId.slice(0, 8)})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
          </div>
        )}

        {errorMsg && (
          <div
            data-testid="prompt-first-error"
            className="rounded-xl border border-rose-500/40 bg-rose-950/60 px-4 py-2.5 text-xs text-rose-100 leading-relaxed"
          >
            {errorMsg}
          </div>
        )}

        {/* Primary Action Button */}
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            data-testid="prompt-first-primary-btn"
            disabled={isBusy || !brief.trim()}
            onClick={onPrimaryAction}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-cyan-500 to-sky-400 px-4 py-3 text-sm font-bold text-slate-950 hover:from-cyan-400 hover:to-sky-300 disabled:opacity-45 disabled:cursor-not-allowed transition"
          >
            {isBusy ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            {primaryButtonLabel}
          </button>

          {hasPrepared && (
            <button
              type="button"
              data-testid="prompt-first-reprepare-btn"
              disabled={isBusy}
              onClick={onReprepare}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-3 text-xs font-medium text-slate-300 hover:text-white hover:border-slate-500 disabled:opacity-45"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {isAr ? 'إعادة التحضير' : 'Re-prepare'}
            </button>
          )}
        </div>
      </section>

      {/* Actual Cost After Paid Calls */}
      {actualCost.entries.length > 0 && (
        <section
          data-testid="prompt-first-actual-cost"
          className="rounded-xl border border-emerald-500/30 bg-slate-900/70 p-3.5 space-y-2 text-[11px] font-mono text-slate-300"
        >
          <div className="flex items-center justify-between font-semibold text-white">
            <span>
              {isAr ? 'التكلفة الفعلية المسجلة' : 'Actual Recorded Cost'}
            </span>
            <span className="text-emerald-300">
              ${actualCost.totalUsd.toFixed(6)} total
            </span>
          </div>
          <div className="space-y-1 text-slate-400">
            {actualCost.entries.map((entry, idx) => (
              <div key={`${entry.step}_${idx}`} className="flex items-center justify-between gap-2">
                <span className="truncate">
                  [{entry.step.toUpperCase()}] {entry.provider} · {entry.model} ({entry.unitsLabel})
                </span>
                <span className="text-slate-200 shrink-0">${entry.costUsd.toFixed(6)}</span>
              </div>
            ))}
          </div>
          {actualCost.timingSource && actualCost.timingSource !== 'none' && (
            <div
              data-testid="prompt-first-timing-source"
              className="mt-1.5 rounded bg-slate-950/70 px-2.5 py-1.5 text-[11px] text-cyan-200 border border-cyan-500/20"
            >
              {actualCost.timingSource === 'elevenlabs_alignment' ? (
                <span>
                  {isAr
                    ? `مصدر التوقيت: محاذاة ElevenLabs مباشرة (${actualCost.sttCalls ?? 0} مكالمات STT)`
                    : `Timing Source: ElevenLabs alignment (${actualCost.sttCalls ?? 0} STT calls)`}
                  {(actualCost.savedSttLatencyMs ?? 0) > 0 &&
                    ` · ${isAr ? 'توفير مقدّر' : 'est. saved'}: ~${((actualCost.savedSttLatencyMs ?? 0) / 1000).toFixed(1)}s / ~$${(actualCost.savedSttCostUsd ?? 0).toFixed(5)} / ${actualCost.savedSttCredits ?? 0} credits`}
                </span>
              ) : actualCost.timingSource === 'api_transcript' ? (
                <span>
                  {isAr
                    ? `مصدر التوقيت: تفريغ صوت خارجي عبر /api/transcript (${actualCost.sttCalls ?? 1} مكالمة STT)`
                    : `Timing Source: external upload via /api/transcript (${actualCost.sttCalls ?? 1} STT call)`}
                </span>
              ) : (
                <span>
                  {isAr
                    ? `مصدر التوقيت: تقسيم السكربت (${actualCost.sttCalls ?? 0} مكالمات STT)`
                    : `Timing Source: script_fallback (${actualCost.sttCalls ?? 0} STT calls)`}
                </span>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
