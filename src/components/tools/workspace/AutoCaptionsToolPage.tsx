'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Captions,
  Check,
  Copy,
  Download,
  FileAudio,
  History,
  Play,
  Pause,
  Save,
  Sparkles,
  Upload,
} from 'lucide-react';
import {
  CAPTION_TEMPLATES_LIST,
  type CaptionTemplateDefinition,
  type CaptionTemplateId,
} from '@/lib/caption-templates';
import { AIToolLayout } from './AIToolLayout';
import {
  AIToolContextPanel,
  AIToolHero,
  AIToolInputCard,
  AIToolPrimaryButton,
  AIToolResultPanel,
  AIToolSectionLabel,
} from './AIToolPrimitives';

interface CaptionChunk {
  start: number;
  end: number;
  text: string;
}

interface SavedCaptionRecord {
  id: string;
  title: string;
  prompt: string;
  templateId: CaptionTemplateId;
  accentColor: string;
  srtText: string;
  chunkCount: number;
  createdAt: string;
}

const ACCENT_SWATCHES = [
  { id: 'electric_blue', hex: '#0EA5E9', labelAr: 'أزرق كهربائي', labelEn: 'Electric Blue' },
  { id: 'cyan', hex: '#22D3EE', labelAr: 'سماوي', labelEn: 'Cyan' },
  { id: 'gold', hex: '#FACC15', labelAr: 'ذهبي ساطع', labelEn: 'Bright Gold' },
  { id: 'emerald', hex: '#10B981', labelAr: 'زمردي', labelEn: 'Emerald' },
  { id: 'white', hex: '#FFFFFF', labelAr: 'أبيض ناصع', labelEn: 'Pure White' },
] as const;

function sanitizeAccentColor(template: CaptionTemplateDefinition): string {
  const candidate = template.defaultStyle.pillBgColor || template.defaultStyle.highlightColor || '#0EA5E9';
  // Keep strictly inside Muejam's Electric Blue / Cyan / Gold / Emerald palette (no purple/indigo)
  if (candidate.toUpperCase() === '#6366F1' || candidate.toUpperCase() === '#7C3AED') {
    return '#0EA5E9';
  }
  return candidate;
}

function formatSrtTime(sec: number): string {
  const safe = Math.max(0, sec);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.floor((safe - Math.floor(safe)) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export const AutoCaptionsToolPage: React.FC<{
  locale: 'ar' | 'en';
  currentProjectId?: string | null;
  devLedgerBanner?: React.ReactNode;
}> = ({ locale, currentProjectId, devLedgerBanner }) => {
  const isAr = locale === 'ar';
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [inputMode, setInputMode] = useState<'script' | 'audio'>('script');
  const [rawText, setRawText] = useState(
    isAr
      ? 'كل ما تحتاجه لصناعة فيديو احترافي بسرعة. اكتب فكرتك، أضف صوتك، وصدّر بجودة عالية.'
      : 'Everything you need to create polished videos fast. Write your idea, add narration, and export in HD.'
  );
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [transcriptChunks, setTranscriptChunks] = useState<CaptionChunk[] | null>(null);

  const [selectedTemplateId, setSelectedTemplateId] = useState<CaptionTemplateId>('caption_moving_pill');
  const [accentColor, setAccentColor] = useState<string>('#0EA5E9');
  const [fontSize, setFontSize] = useState<number>(30);
  const [wordsPerChunk, setWordsPerChunk] = useState(5);
  const [secPerChunk, setSecPerChunk] = useState(2.5);
  const [isPlayingPreview, setIsPlayingPreview] = useState(true);
  const [activeWordIdx, setActiveWordIdx] = useState(0);

  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<SavedCaptionRecord[]>([]);

  const selectedTemplate = useMemo(
    () => CAPTION_TEMPLATES_LIST.find((t) => t.id === selectedTemplateId) || CAPTION_TEMPLATES_LIST[0],
    [selectedTemplateId]
  );

  const handleSelectTemplate = (tpl: CaptionTemplateDefinition) => {
    setSelectedTemplateId(tpl.id);
    setAccentColor(sanitizeAccentColor(tpl));
    setFontSize(tpl.defaultStyle.fontSize || 30);
  };

  const loadHistory = async () => {
    try {
      const res = await fetch('/api/tools/generations?toolId=auto-captions&limit=12');
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data?.generations)) {
        setHistory(
          data.generations.map((item: any) => ({
            id: String(item.id),
            title: String(item.title || 'Captions'),
            prompt: String(item.inputJson?.prompt || ''),
            templateId: (item.inputJson?.templateId as CaptionTemplateId) || 'caption_moving_pill',
            accentColor: String(item.inputJson?.accentColor || '#0EA5E9'),
            srtText: String(item.outputJson?.srtText || ''),
            chunkCount: Number(item.outputJson?.chunkCount || 0),
            createdAt: String(item.createdAt || ''),
          }))
        );
      }
    } catch {
      // ignore network error on mount
    }
  };

  useEffect(() => {
    void loadHistory();
  }, []);

  const chunks: CaptionChunk[] = useMemo(() => {
    if (inputMode === 'audio' && transcriptChunks && transcriptChunks.length > 0) {
      return transcriptChunks;
    }
    const words = rawText.trim().split(/\s+/).filter(Boolean);
    const out: CaptionChunk[] = [];
    for (let i = 0; i < words.length; i += wordsPerChunk) {
      const start = (i / wordsPerChunk) * secPerChunk;
      out.push({
        start,
        end: start + secPerChunk,
        text: words.slice(i, i + wordsPerChunk).join(' '),
      });
    }
    return out;
  }, [inputMode, transcriptChunks, rawText, wordsPerChunk, secPerChunk]);

  const previewWords = useMemo(() => {
    const sample = chunks[0]?.text || rawText;
    return sample.trim().split(/\s+/).filter(Boolean);
  }, [chunks, rawText]);

  useEffect(() => {
    if (!isPlayingPreview || previewWords.length <= 1) return;
    const timer = setInterval(() => {
      setActiveWordIdx((prev) => (prev + 1) % previewWords.length);
    }, 520);
    return () => clearInterval(timer);
  }, [isPlayingPreview, previewWords.length]);

  const srtText = useMemo(() => {
    return chunks
      .map((c, idx) => `${idx + 1}\n${formatSrtTime(c.start)} --> ${formatSrtTime(c.end)}\n${c.text}\n`)
      .join('\n');
  }, [chunks]);

  const handleTranscribeAudio = async () => {
    if (!audioFile) {
      setError(isAr ? 'اختر ملف صوت أو فيديو أولاً.' : 'Select an audio or video file first.');
      return;
    }
    setTranscribing(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', audioFile);
      form.append('language', isAr ? 'ar' : 'en');
      const res = await fetch('/api/transcript', { method: 'POST', body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || data?.message || `HTTP ${res.status}`);
      }
      const rawSegs = Array.isArray(data?.segments) ? data.segments : [];
      const parsed: CaptionChunk[] = rawSegs.map((s: any) => ({
        start: Number(s.start ?? s.startSec ?? 0),
        end: Number(s.end ?? s.endSec ?? 0),
        text: String(s.text || '').trim(),
      })).filter((c: CaptionChunk) => c.text.length > 0);

      if (parsed.length === 0 && typeof data?.text === 'string' && data.text.trim()) {
        setRawText(data.text.trim());
        setTranscriptChunks(null);
      } else {
        setTranscriptChunks(parsed);
        setRawText(parsed.map((p) => p.text).join(' '));
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setTranscribing(false);
    }
  };

  const handleSaveToDatabase = async () => {
    if (!rawText.trim() || chunks.length === 0) {
      setError(isAr ? 'لا يوجد نص لحفظه.' : 'Nothing to save yet.');
      return;
    }
    setSaving(true);
    setError(null);
    setSavedNotice(null);
    try {
      const res = await fetch('/api/tools/generations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toolId: 'auto-captions',
          projectId: currentProjectId || null,
          title: `${isAr ? selectedTemplate.nameArabic : selectedTemplate.name} — ${rawText.trim().slice(0, 42)}`,
          inputJson: {
            prompt: rawText.trim(),
            templateId: selectedTemplate.id,
            accentColor,
            fontSize,
            wordsPerChunk,
            secPerChunk,
            inputMode,
          },
          outputJson: {
            srtText,
            chunkCount: chunks.length,
            chunks: chunks.slice(0, 120),
          },
          assetUrls: [],
          creditsUsed: 0,
          provider: inputMode === 'audio' ? 'stt-transcript' : 'studio-caption-templates',
          status: 'completed',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      setSavedNotice(isAr ? 'تم حفظ الكابشن في قاعدة البيانات.' : 'Caption preset saved to database.');
      void loadHistory();
      setTimeout(() => setSavedNotice(null), 2600);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const contextPanel = (
    <AIToolContextPanel
      locale={locale}
      aboutText={
        isAr
          ? 'يستخدم نفس قوالب الكابشن الاحترافية من استوديو الفيديو (5 قوالب مع مزامنة الكلمات) مع دعم تفريغ الصوت وتصدير SRT والحفظ في قاعدة البيانات.'
          : 'Reuses the exact Studio Caption Templates engine (5 word-sync & broadcast templates) with real audio transcription, SRT export, and database persistence.'
      }
      tips={
        isAr
          ? [
              'استخدم 4 إلى 6 كلمات لكل سطر لضمان سهولة القراءة على الهاتف.',
              'قالب «كبسولة الكلمة المنطوقة» و«كلمات قافزة» مثاليان لريلز وشورتس.',
              'يمكنك رفع ملف صوتي لاستخراج التوقيتات الفعلية عبر محرك التفريغ.',
            ]
          : [
              'Aim for 4–6 words per caption chunk for mobile legibility.',
              'Moving Pill and Popping Word templates excel on Reels & Shorts.',
              'Upload audio/video to extract real timestamps via /api/transcript.',
            ]
      }
    />
  );

  return (
    <AIToolLayout
      locale={locale}
      activeToolId="auto-captions"
      contextPanel={contextPanel}
      devLedgerBanner={devLedgerBanner}
    >
      <div data-testid="tool-page-auto-captions" className="space-y-5">
        <AIToolHero
          locale={locale}
          toolTitle={isAr ? 'الكابشن التلقائي وقوالب الاستوديو' : 'Auto Captions & Studio Templates'}
          toolDescription={
            isAr
              ? 'اختر من قوالب الكابشن الرسمية للاستوديو، أو فرّغ ملفاً صوتياً، وصدّر ملف SRT جاهزاً.'
              : 'Choose from official Studio caption templates, transcribe real audio, and export SRT.'
          }
          icon={<Captions className="w-6 h-6" />}
          badge={isAr ? `${CAPTION_TEMPLATES_LIST.length} قوالب رسمية` : `${CAPTION_TEMPLATES_LIST.length} Studio Templates`}
        />

        <AIToolInputCard>
          {/* Input Mode Switch */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <AIToolSectionLabel icon={<Sparkles className="w-4 h-4" />}>
              {isAr ? '1. مصدر النص والتوقيت' : '1. Caption Source'}
            </AIToolSectionLabel>
            <div className="inline-flex rounded-xl border border-sky-400/20 bg-[#061326] p-1 text-xs">
              <button
                type="button"
                onClick={() => setInputMode('script')}
                className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                  inputMode === 'script'
                    ? 'bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {isAr ? 'نص مباشر' : 'Direct Script'}
              </button>
              <button
                type="button"
                onClick={() => setInputMode('audio')}
                className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                  inputMode === 'audio'
                    ? 'bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {isAr ? 'من ملف صوت/فيديو (STT)' : 'From Audio/Video (STT)'}
              </button>
            </div>
          </div>

          {inputMode === 'audio' && (
            <div className="rounded-2xl border border-dashed border-sky-400/35 bg-[#061326] p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <FileAudio className="w-6 h-6 text-cyan-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white truncate">
                    {audioFile
                      ? audioFile.name
                      : isAr
                        ? 'ارفع ملفاً صوتياً أو مرئياً لاستخراج توقيتات حقيقية'
                        : 'Upload audio or video for real timestamp extraction'}
                  </p>
                  <p className="text-[11px] text-slate-400">MP3, WAV, M4A, MP4, WebM</p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <input
                  ref={fileRef}
                  type="file"
                  accept="audio/*,video/*"
                  className="hidden"
                  onChange={(e) => setAudioFile(e.target.files?.[0] || null)}
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/25 bg-[#0A1E3A] px-3 py-2 text-xs font-semibold text-sky-200 hover:bg-[#0F2C52]"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{isAr ? 'اختر ملفاً' : 'Choose File'}</span>
                </button>
                <AIToolPrimaryButton
                  loading={transcribing}
                  disabled={!audioFile}
                  onClick={() => void handleTranscribeAudio()}
                  className="w-auto px-4 py-2 text-xs"
                >
                  {isAr ? 'استخراج التوقيت' : 'Extract Timings'}
                </AIToolPrimaryButton>
              </div>
            </div>
          )}

          <textarea
            rows={3}
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              if (inputMode === 'audio') setTranscriptChunks(null);
            }}
            className="w-full rounded-xl border border-sky-400/20 bg-[#061326] px-4 py-3 text-sm text-white leading-relaxed focus:border-cyan-400/70 focus:outline-none"
          />

          {/* Official Studio Caption Templates Gallery */}
          <div className="space-y-2.5">
            <span className="text-xs font-bold text-slate-200 block">
              {isAr ? '2. قوالب الكابشن الرسمية (Studio Caption Engine)' : '2. Official Studio Caption Templates'}
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {CAPTION_TEMPLATES_LIST.map((tpl) => {
                const active = tpl.id === selectedTemplateId;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => handleSelectTemplate(tpl)}
                    className={`text-start rounded-xl border p-3 transition space-y-1.5 ${
                      active
                        ? 'border-cyan-400/70 bg-gradient-to-br from-[#0E3A66]/90 to-[#081D38] shadow-[0_0_18px_rgba(14,165,233,0.22)]'
                        : 'border-sky-400/15 bg-[#061326] hover:border-sky-400/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white truncate">
                        {isAr ? tpl.nameArabic : tpl.name}
                      </span>
                      <span className="rounded-md bg-sky-500/15 border border-sky-400/25 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-300 shrink-0">
                        {isAr ? tpl.tagArabic : tpl.tag}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 line-clamp-2 leading-relaxed">
                      {isAr ? tpl.descriptionArabic : tpl.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Style Controls */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
            <div className="space-y-2">
              <span className="text-xs font-bold text-slate-200 block">
                {isAr ? 'لون التمييز / الكبسولة' : 'Highlight / Pill Accent'}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {ACCENT_SWATCHES.map((sw) => (
                  <button
                    key={sw.id}
                    type="button"
                    title={isAr ? sw.labelAr : sw.labelEn}
                    onClick={() => setAccentColor(sw.hex)}
                    className={`h-7 w-7 rounded-full border-2 transition ${
                      accentColor === sw.hex ? 'border-white scale-110' : 'border-sky-400/30'
                    }`}
                    style={{ backgroundColor: sw.hex }}
                  />
                ))}
              </div>
            </div>

            <label className="block space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="font-bold text-slate-200">{isAr ? 'كلمات لكل سطر' : 'Words per chunk'}</span>
                <span className="font-mono text-cyan-300">{wordsPerChunk}</span>
              </div>
              <input
                type="range"
                min={3}
                max={8}
                value={wordsPerChunk}
                onChange={(e) => setWordsPerChunk(Number(e.target.value))}
                className="w-full accent-[#0EA5E9]"
              />
            </label>

            <label className="block space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="font-bold text-slate-200">{isAr ? 'حجم الخط / المدة' : 'Font Size'}</span>
                <span className="font-mono text-cyan-300">{fontSize}px · {secPerChunk.toFixed(1)}s</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={22}
                  max={42}
                  value={fontSize}
                  onChange={(e) => setFontSize(Number(e.target.value))}
                  className="w-full accent-[#0EA5E9]"
                />
                <input
                  type="range"
                  min={1.5}
                  max={5}
                  step={0.5}
                  value={secPerChunk}
                  onChange={(e) => setSecPerChunk(Number(e.target.value))}
                  className="w-24 accent-[#22D3EE]"
                />
              </div>
            </label>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {savedNotice && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
              <Check className="w-4 h-4 shrink-0" />
              <span>{savedNotice}</span>
            </div>
          )}
        </AIToolInputCard>

        <AIToolResultPanel
          title={
            <span className="flex items-center gap-2">
              <span>{isAr ? 'معاينة حية وتصدير SRT' : 'Live Studio Preview & SRT Export'}</span>
              <span className="rounded-md bg-sky-500/15 border border-sky-400/25 px-2 py-0.5 text-[11px] font-mono text-cyan-300">
                {chunks.length} {isAr ? 'سطر' : 'chunks'}
              </span>
            </span>
          }
          actions={
            <>
              <button
                type="button"
                onClick={() => setIsPlayingPreview((p) => !p)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/20 bg-[#08182E] px-2.5 py-1.5 text-xs text-slate-200"
              >
                {isPlayingPreview ? <Pause className="w-3.5 h-3.5 text-cyan-300" /> : <Play className="w-3.5 h-3.5 text-cyan-300" />}
                <span>{isPlayingPreview ? (isAr ? 'إيقاف' : 'Pause') : isAr ? 'تشغيل' : 'Play'}</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveToDatabase()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/35 bg-[#0A2542] px-2.5 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-[#0D325A] disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? (isAr ? 'جاري الحفظ...' : 'Saving...') : isAr ? 'حفظ في السجل' : 'Save'}</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(srtText);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/20 bg-[#08182E] px-2.5 py-1.5 text-xs text-slate-200"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? (isAr ? 'تم النسخ' : 'Copied') : isAr ? 'نسخ SRT' : 'Copy SRT'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const blob = new Blob([srtText], { type: 'text/plain;charset=utf-8' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `muejam-captions-${selectedTemplate.id}.srt`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] px-3 py-1.5 text-xs font-bold text-white"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{isAr ? 'تحميل SRT' : 'Download SRT'}</span>
              </button>
            </>
          }
        >
          {/* Live Studio Caption Template Preview Stage */}
          <div className="relative aspect-video w-full max-w-2xl mx-auto rounded-2xl overflow-hidden border border-sky-400/25 bg-gradient-to-br from-[#06172E] via-[#040E1D] to-[#0B2848] flex items-end justify-center p-6 sm:p-8 shadow-2xl">
            <div
              className="max-w-[92%] text-center leading-snug transition-all duration-200"
              style={{
                fontSize: `${Math.max(16, Math.round(fontSize * 0.72))}px`,
                fontWeight: selectedTemplate.defaultStyle.fontWeight,
                backgroundColor:
                  selectedTemplate.id === 'caption_rounded'
                    ? 'rgba(4, 11, 22, 0.88)'
                    : 'rgba(4, 11, 22, 0.72)',
                borderRadius:
                  selectedTemplate.id === 'caption_rounded'
                    ? '9999px'
                    : `${selectedTemplate.defaultStyle.borderRadius || 10}px`,
                padding: '10px 20px',
                border:
                  selectedTemplate.id === 'caption_rounded'
                    ? `1px solid ${accentColor}66`
                    : '1px solid rgba(56,189,248,0.18)',
              }}
            >
              <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
                {previewWords.map((word, idx) => {
                  const isActive = idx === activeWordIdx % Math.max(1, previewWords.length);
                  if (selectedTemplate.id === 'caption_moving_pill') {
                    return (
                      <span
                        key={`${word}-${idx}`}
                        className="px-2 py-0.5 rounded-lg transition-all duration-150"
                        style={{
                          backgroundColor: isActive ? accentColor : 'transparent',
                          color: isActive ? '#04101F' : '#E2E8F0',
                        }}
                      >
                        {word}
                      </span>
                    );
                  }
                  if (selectedTemplate.id === 'caption_popping_word') {
                    return (
                      <span
                        key={`${word}-${idx}`}
                        className="inline-block transition-transform duration-150"
                        style={{
                          color: isActive ? accentColor : '#FFFFFF',
                          transform: isActive ? 'scale(1.18)' : 'scale(1)',
                        }}
                      >
                        {word}
                      </span>
                    );
                  }
                  if (selectedTemplate.id === 'caption_word_highlight') {
                    return (
                      <span
                        key={`${word}-${idx}`}
                        className="transition-colors duration-150"
                        style={{
                          color: isActive ? accentColor : '#CBD5E1',
                          textShadow: isActive ? `0 0 14px ${accentColor}88` : 'none',
                        }}
                      >
                        {word}
                      </span>
                    );
                  }
                  return (
                    <span key={`${word}-${idx}`} className="text-white">
                      {word}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Timed Chunks List */}
          <div className="space-y-1.5 pt-2 max-h-64 overflow-y-auto">
            {chunks.map((c, idx) => (
              <div
                key={idx}
                className="flex items-center gap-3 rounded-xl border border-sky-400/12 bg-[#061326] px-3.5 py-2 text-xs"
              >
                <span className="font-mono text-cyan-300 shrink-0 tabular-nums">
                  {c.start.toFixed(1)}s → {c.end.toFixed(1)}s
                </span>
                <span className="text-slate-200">{c.text}</span>
              </div>
            ))}
          </div>
        </AIToolResultPanel>

        {/* Persisted Database History */}
        {history.length > 0 && (
          <AIToolResultPanel
            title={
              <span className="flex items-center gap-2">
                <History className="w-4 h-4 text-cyan-400" />
                <span>{isAr ? 'سجل الكابشن المحفوظ' : 'Saved Caption History'}</span>
              </span>
            }
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {history.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setRawText(item.prompt);
                    setSelectedTemplateId(item.templateId);
                    setAccentColor(item.accentColor);
                    setInputMode('script');
                  }}
                  className="text-start rounded-xl border border-sky-400/15 bg-[#061326] hover:border-cyan-400/50 p-3 transition space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white truncate">{item.title}</span>
                    <span className="text-[10px] font-mono text-cyan-300 shrink-0">
                      {item.chunkCount} {isAr ? 'سطر' : 'lines'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 line-clamp-1">{item.prompt}</p>
                </button>
              ))}
            </div>
          </AIToolResultPanel>
        )}
      </div>
    </AIToolLayout>
  );
};
