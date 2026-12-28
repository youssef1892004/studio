'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  FileAudio,
  Globe,
  History,
  Subtitles,
  Upload,
} from 'lucide-react';
import { AIToolLayout } from './AIToolLayout';
import {
  AIToolContextPanel,
  AIToolEmptyState,
  AIToolHero,
  AIToolInputCard,
  AIToolPrimaryButton,
  AIToolResultPanel,
  AIToolSectionLabel,
} from './AIToolPrimitives';

interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
}

function toSrt(segments: TranscriptSegment[]): string {
  const fmt = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    const ms = Math.floor((sec - Math.floor(sec)) * 1000);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
  };
  return segments
    .map((seg, idx) => `${idx + 1}\n${fmt(seg.start)} --> ${fmt(seg.end)}\n${seg.text.trim()}\n`)
    .join('\n');
}

export const TranscriptionToolPage: React.FC<{
  locale: 'ar' | 'en';
  currentProjectId?: string | null;
  devLedgerBanner?: React.ReactNode;
}> = ({ locale, currentProjectId, devLedgerBanner }) => {
  const isAr = locale === 'ar';
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [language, setLanguage] = useState<'auto' | 'ar' | 'en'>('auto');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [fullText, setFullText] = useState('');
  const [copied, setCopied] = useState(false);
  const [history, setHistory] = useState<
    Array<{ id: string; title: string; fullText: string; segments: TranscriptSegment[]; createdAt: string }>
  >([]);

  const loadHistory = async () => {
    try {
      const res = await fetch('/api/tools/generations?toolId=stt-transcript&limit=12');
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data?.generations)) {
        setHistory(
          data.generations.map((item: any) => ({
            id: String(item.id),
            title: String(item.title || 'Transcript'),
            fullText: String(item.outputJson?.fullText || ''),
            segments: Array.isArray(item.outputJson?.segments) ? item.outputJson.segments : [],
            createdAt: String(item.createdAt || ''),
          }))
        );
      }
    } catch {
      // ignore on mount
    }
  };

  useEffect(() => {
    void loadHistory();
  }, []);

  const handleTranscribe = async () => {
    if (!file) {
      setError(isAr ? 'ارفع ملف صوت أو فيديو أولاً.' : 'Please upload an audio or video file first.');
      return;
    }
    setRunning(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      if (language !== 'auto') form.append('language', language);
      const res = await fetch('/api/transcript', { method: 'POST', body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || data?.message || `HTTP ${res.status}`);
      }
      const rawSegs = Array.isArray(data?.segments) ? data.segments : [];
      const parsed: TranscriptSegment[] = rawSegs.map((s: any) => ({
        start: Number(s.start ?? s.startSec ?? 0),
        end: Number(s.end ?? s.endSec ?? 0),
        text: String(s.text || ''),
      }));
      setSegments(parsed);
      const textOut = String(data?.text || parsed.map((s) => s.text).join(' ')).trim();
      setFullText(textOut);

      // Persist completed transcription in PostgreSQL
      if (textOut) {
        fetch('/api/tools/generations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            toolId: 'stt-transcript',
            projectId: currentProjectId || null,
            title: file.name || 'Audio Transcript',
            inputJson: { language, fileName: file.name, fileSize: file.size },
            outputJson: { fullText: textOut, segments: parsed.slice(0, 200) },
            assetUrls: [],
            creditsUsed: 0,
            provider: 'stt-transcript',
            status: 'completed',
          }),
        })
          .then(() => void loadHistory())
          .catch(() => {});
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  const downloadFile = (content: string, name: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const contextPanel = (
    <AIToolContextPanel
      locale={locale}
      aboutText={
        isAr
          ? 'حوّل ملفات الصوت أو الفيديو إلى نص دقيق بتوقيتات الكلمات مع إمكانية التصدير بصيغتي TXT وSRT.'
          : 'Transcribe audio or video into accurate, timestamped text and export as TXT or SRT.'
      }
      tips={
        isAr
          ? [
              'الصيغ المدعومة: MP3, WAV, M4A, MP4, WebM.',
              'الصوت الواضح بدون ضوضاء خلفية يعطي أعلى دقة تفريغ.',
              'اختر اللغة يدوياً عندما يكون الصوت بلهجة محددة.',
            ]
          : [
              'Supported formats: MP3, WAV, M4A, MP4, WebM.',
              'Clear narration with minimal background noise yields the best accuracy.',
              'Select the language explicitly for single-language recordings.',
            ]
      }
    />
  );

  return (
    <AIToolLayout
      locale={locale}
      activeToolId="stt-transcript"
      contextPanel={contextPanel}
      devLedgerBanner={devLedgerBanner}
    >
      <div data-testid="tool-page-stt-transcript" className="space-y-5">
        <AIToolHero
          locale={locale}
          toolTitle={isAr ? 'تفريغ الصوت إلى نص (STT)' : 'Transcription (STT)'}
          toolDescription={
            isAr
              ? 'ارفع تسجيلاً صوتياً أو فيديو واحصل على نص متزامن بالوقت جاهز للنسخ والتصدير.'
              : 'Upload audio or video and get a timestamped transcript ready to copy or export.'
          }
          icon={<Subtitles className="w-6 h-6" />}
        />

        <AIToolInputCard>
          <AIToolSectionLabel icon={<Upload className="w-4 h-4" />}>
            {isAr ? '1. رفع الملف الصوتي أو المرئي' : '1. Upload Audio / Video'}
          </AIToolSectionLabel>

          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="w-full rounded-2xl border border-dashed border-sky-400/35 bg-[#061326] hover:bg-[#091D38] hover:border-cyan-400/60 px-6 py-10 text-center transition space-y-2"
          >
            <FileAudio className="w-8 h-8 text-cyan-400 mx-auto" />
            <p className="text-sm font-semibold text-white">
              {file
                ? file.name
                : isAr
                  ? 'اضغط لاختيار ملف صوت أو فيديو'
                  : 'Click to select an audio or video file'}
            </p>
            <p className="text-xs text-slate-400">
              {file
                ? `${(file.size / (1024 * 1024)).toFixed(2)} MB`
                : 'MP3, WAV, M4A, MP4, WebM'}
            </p>
          </button>

          <input
            ref={fileRef}
            type="file"
            accept="audio/*,video/*"
            className="hidden"
            onChange={(e) => {
              const picked = e.target.files?.[0] || null;
              setFile(picked);
              setError(null);
            }}
          />

          <label className="block space-y-2 max-w-xs">
            <span className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
              <Globe className="w-3.5 h-3.5 text-cyan-400" />
              <span>{isAr ? '2. لغة الصوت' : '2. Spoken Language'}</span>
            </span>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as 'auto' | 'ar' | 'en')}
              className="w-full rounded-xl border border-sky-400/20 bg-[#061326] px-3 py-2.5 text-xs sm:text-sm text-white focus:border-cyan-400/70 focus:outline-none"
            >
              <option value="auto">{isAr ? 'تحديد تلقائي' : 'Auto detect'}</option>
              <option value="ar">{isAr ? 'العربية' : 'Arabic'}</option>
              <option value="en">{isAr ? 'الإنجليزية' : 'English'}</option>
            </select>
          </label>

          {error && (
            <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <AIToolPrimaryButton
            type="button"
            loading={running}
            disabled={!file}
            onClick={() => void handleTranscribe()}
          >
            <span>
              {running
                ? isAr
                  ? 'جارٍ تفريغ الصوت...'
                  : 'Transcribing...'
                : isAr
                  ? 'بدء التفريغ'
                  : 'Start Transcription'}
            </span>
          </AIToolPrimaryButton>
        </AIToolInputCard>

        {fullText ? (
          <AIToolResultPanel
            title={
              <>
                <Subtitles className="w-4 h-4 text-cyan-400" />
                <span>{isAr ? 'النص المفرّغ' : 'Transcript'}</span>
              </>
            }
            actions={
              <>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(fullText);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1800);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/20 bg-[#08182E] hover:bg-[#102746] px-2.5 py-1.5 text-xs text-slate-200"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? (isAr ? 'تم النسخ' : 'Copied') : isAr ? 'نسخ' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadFile(fullText, 'transcript.txt', 'text/plain;charset=utf-8')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/20 bg-[#08182E] hover:bg-[#102746] px-2.5 py-1.5 text-xs text-slate-200"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>TXT</span>
                </button>
                {segments.length > 0 && (
                  <button
                    type="button"
                    onClick={() => downloadFile(toSrt(segments), 'transcript.srt', 'text/plain;charset=utf-8')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/20 bg-[#08182E] hover:bg-[#102746] px-2.5 py-1.5 text-xs text-slate-200"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>SRT</span>
                  </button>
                )}
              </>
            }
          >
            {segments.length > 0 ? (
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {segments.map((seg, i) => (
                  <div
                    key={i}
                    className="flex items-start gap-3 rounded-xl border border-sky-400/12 bg-[#061326] px-3.5 py-2.5 text-xs"
                  >
                    <span className="font-mono text-cyan-300 shrink-0 tabular-nums">
                      {seg.start.toFixed(1)}s
                    </span>
                    <span className="text-slate-200 leading-relaxed">{seg.text}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="whitespace-pre-wrap text-sm text-slate-200 leading-relaxed">{fullText}</p>
            )}
          </AIToolResultPanel>
        ) : (
          <AIToolEmptyState
            icon={<Subtitles className="w-7 h-7" />}
            title={isAr ? 'سيظهر النص المفرّغ هنا مع التوقيتات.' : 'Your timestamped transcript will appear here.'}
          />
        )}

        {history.length > 0 && (
          <AIToolResultPanel
            title={
              <span className="flex items-center gap-2">
                <History className="w-4 h-4 text-cyan-400" />
                <span>{isAr ? 'سجل التفريغ الصوتي المحفوظ' : 'Saved Transcription History'}</span>
              </span>
            }
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {history.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setFullText(item.fullText);
                    setSegments(item.segments);
                  }}
                  className="text-start rounded-xl border border-sky-400/15 bg-[#061326] hover:border-cyan-400/50 p-3 transition space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white truncate">{item.title}</span>
                    <span className="text-[10px] font-mono text-cyan-300 shrink-0">
                      {item.segments.length} {isAr ? 'مقطع' : 'segs'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 line-clamp-2">{item.fullText}</p>
                </button>
              ))}
            </div>
          </AIToolResultPanel>
        )}
      </div>
    </AIToolLayout>
  );
};
