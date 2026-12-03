'use client';

import React, { useRef, useState, useCallback, useEffect } from 'react';
import { executeGraphQL, GET_ASSETS } from '@/lib/graphql';
import posthog from 'posthog-js';
import {
  UploadCloud, FileVideo, Loader2, CheckCircle2, XCircle,
  Copy, Clock, HardDrive, FileText, RefreshCw, AlertCircle,
  ListVideo, Plus, ChevronDown, Zap, Sparkles, Languages, Globe, StopCircle, Cpu, FileAudio, CheckCheck
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '@/contexts/AuthContext';
import { emitProjectEvent } from '@/lib/project-events';
import { uploadFileDirectToWasabi } from '@/lib/direct-upload-client';

export interface TranscriptWord {
  word: string;
  start: number;
  end: number;
  probability?: number;
}

export interface Segment {
  start: number;
  end: number;
  text: string;
  words?: TranscriptWord[];
}

export interface TranscriptResult {
  uploadId: string;
  url: string;
  size: number;
  duration: string;
  fileName: string;
  uploadedAt: string;
  transcriptStatus?: 'processing' | 'done' | 'error' | 'cancelled' | 'cancelling';
  progress?: number;
  currentChunk?: number;
  totalChunks?: number;
  transcriptText?: string;
  transcriptSegments?: Segment[];
  transcriptError?: string;
  mode?: 'pro';
  language?: string;
}

type UploadStatus = 'idle' | 'uploading' | 'success' | 'error';
type InputMode = 'upload' | 'library';
type TranscriptionMode = 'pro';
type LanguageOption = 'ar' | 'en' | 'auto';
type ProStage = 'idle' | 'preparing' | 'starting_engine' | 'transcribing' | 'finalizing';

interface ProjectAsset {
  id: string;
  url: string;
  name?: string;
  type?: string;
  size?: number;
}

interface TranscriptPanelProps {
  project?: any;
  projectId?: string;
  projectAssets?: ProjectAsset[];
  onAddVideo?: (file: { url: string; type: string; duration?: number }) => void;
  onAddSubtitles?: (segments: Segment[]) => void;
  videoTrackItems?: any[];
  onApplyCaptionDesignPlan?: (plan: any, selectedIds?: string[]) => void;
}

const TranscriptPanel: React.FC<TranscriptPanelProps> = ({
  project,
  projectId,
  projectAssets = [],
  onAddVideo,
  onAddSubtitles,
  videoTrackItems = [],
  onApplyCaptionDesignPlan,
}) => {
  const { token } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const elapsedRef = useRef<Record<string, number>>({});
  const abortControllerRef = useRef<AbortController | null>(null);
  const proTimerRef = useRef<NodeJS.Timeout | null>(null);

  const [status, setStatus] = useState<UploadStatus>('idle');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [results, setResults] = useState<TranscriptResult[]>([]);
  const [resultsLoaded, setResultsLoaded] = useState(false);
  const [correctingUploadId, setCorrectingUploadId] = useState<string | null>(null);
  const [correctionReport, setCorrectionReport] = useState<Record<string, { correctedCount: number; highlights: string[] }>>({});

  // Pro Mode State Machine & Timer
  const [proStage, setProStage] = useState<ProStage>('idle');
  const [proElapsedTime, setProElapsedTime] = useState(0);

  // User Product Selections
  const [inputMode, setInputMode] = useState<InputMode>('upload');
  const [mode] = useState<TranscriptionMode>('pro');
  const [language, setLanguage] = useState<LanguageOption>('ar');

  const [selectedAsset, setSelectedAsset] = useState<ProjectAsset | null>(null);
  const [fetchedAssets, setFetchedAssets] = useState<ProjectAsset[]>([]);
  const [loadingAssets, setLoadingAssets] = useState(false);
  const [userLimits, setUserLimits] = useState<{ max: number; used: number; remaining: number } | null>(null);

  const fetchLimits = useCallback(async () => {
    try {
      const res = await fetch('/api/user/limits');
      if (res.ok) {
        const data = await res.json();
        if (data.limits?.transcriptions) {
          setUserLimits(data.limits.transcriptions);
        }
      }
    } catch (e) {
      console.warn('[TranscriptPanel] Failed to fetch user limits:', e);
    }
  }, []);

  useEffect(() => {
    fetchLimits();
  }, [fetchLimits]);

  // Sync historical transcripts from timeline state (which persists from DB on refresh)
  useEffect(() => {
    if (!videoTrackItems.length) return;

    const historicalResults: TranscriptResult[] = videoTrackItems
      .filter(item => item.type === 'video' && (item.transcript || item.transcriptStatus))
      .map(item => ({
        uploadId: item.transcriptJobId || item.id,
        url: item.url,
        size: 0,
        duration: item.sourceDuration ? `${item.sourceDuration.toFixed(1)}s` : 'Unknown',
        fileName: item.url?.split('/').pop()?.split('?')[0] || `video_${item.id.substring(0, 5)}.mp4`,
        uploadedAt: new Date().toISOString(),
        transcriptStatus: item.transcriptStatus || (item.transcript ? 'done' : 'processing'),
        transcriptText: item.transcript,
        transcriptSegments: item.transcriptSegments,
        mode: 'pro',
      }));

    if (historicalResults.length > 0) {
      setResults(prev => {
        const next = [...prev];
        let hasChanges = false;

        historicalResults.forEach(hr => {
          const existingIdx = next.findIndex(r => r.uploadId === hr.uploadId);
          if (existingIdx === -1) {
            next.push(hr);
            hasChanges = true;
          } else if (hr.transcriptStatus === 'done' && next[existingIdx].transcriptStatus !== 'done') {
            next[existingIdx] = hr;
            hasChanges = true;
          }
        });

        return hasChanges ? next : prev;
      });
    }
  }, [videoTrackItems]);

  // Load history from localStorage on initial mount
  useEffect(() => {
    if (!projectId || resultsLoaded) return;
    try {
      const stored = localStorage.getItem(`studo_transcripts_${projectId}`);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setResults(prev => {
            const next = [...prev];
            parsed.forEach((hr: TranscriptResult) => {
              if (hr.transcriptStatus === 'processing') return;

              const existingIdx = next.findIndex(r => r.uploadId === hr.uploadId);
              if (existingIdx === -1) {
                next.push(hr);
              }
            });
            return next;
          });
        }
      }
    } catch (e) {
      console.warn("Failed to parse local transcript history", e);
    } finally {
      setResultsLoaded(true);
    }
  }, [projectId, resultsLoaded]);

  // Save history to localStorage whenever it changes
  useEffect(() => {
    if (!projectId || !resultsLoaded || results.length === 0) return;
    try {
      localStorage.setItem(`studo_transcripts_${projectId}`, JSON.stringify(results));
    } catch (e) {}
  }, [results, projectId, resultsLoaded]);

  // Fetch video assets directly from GraphQL when projectId is available
  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    setLoadingAssets(true);

    const fetchAssets = async () => {
      try {
        const res = await executeGraphQL<any>({
          query: GET_ASSETS,
          variables: { project_id: projectId },
        });

        if (cancelled) return;

        const items: ProjectAsset[] = (res.data?.Voice_Studio_Asset || [])
          .map((a: any) => {
            let rawUrl = a.video_url;
            if (Array.isArray(rawUrl)) rawUrl = rawUrl[0];
            if (!rawUrl || typeof rawUrl !== 'string' || rawUrl.length === 0) return null;
            const url = rawUrl.startsWith('http') ? rawUrl : `https://s3.eu-south-1.wasabisys.com/voicestudio/${rawUrl}`;
            return {
              id: a.id,
              url,
              name: rawUrl.split('/').pop() || a.id,
              type: 'video/mp4',
            };
          })
          .filter(Boolean) as ProjectAsset[];

        setFetchedAssets(items);
      } catch (e) {
        console.warn('[TranscriptPanel] Failed to fetch assets:', e);
      } finally {
        if (!cancelled) setLoadingAssets(false);
      }
    };

    fetchAssets();
    return () => { cancelled = true; };
  }, [projectId]);

  const videoAssets = fetchedAssets.length > 0
    ? fetchedAssets
    : projectAssets.filter(a =>
        a.type?.startsWith('video/') || a.url?.match(/\.(mp4|mov|webm)$/i)
      );

  const formatSize = (bytes: number) => {
    if (!bytes) return '—';
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(1024));
    return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${sizes[i]}`;
  };

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = (secs % 60).toFixed(1);
    return m > 0 ? `${m}:${s.padStart(4, '0')}` : `${s}s`;
  };

  // Adaptive polling for async providers (Basic / Kimi)
  const startPolling = useCallback((jobId: string, uploadId: string) => {
    let cancelled = false;

    const poll = async () => {
      if (cancelled) return;

      try {
        const res = await fetch(`/api/transcript/status/${encodeURIComponent(jobId)}`);
        const data = await res.json();

        if (data.status === 'CANCELLED') {
          setResults(prev => prev.map(r => r.uploadId === uploadId ? { ...r, transcriptStatus: 'cancelled' } : r));
          return;
        }

        if (data.status === 'FAILED') {
          setResults(prev => prev.map(r => r.uploadId === uploadId ? { ...r, transcriptStatus: 'error', transcriptError: data.error || 'Processing failed' } : r));
          return;
        }

        setResults(prev => prev.map(r => r.uploadId === uploadId ? {
          ...r,
          progress: data.progress || 0,
          currentChunk: data.currentChunk || 0,
          totalChunks: data.totalChunks || 0
        } : r));

        if (data.resultReady || data.status === 'COMPLETED' || data.status === 'completed') {
          if (!cancelled) {
            try {
              const resultRes = await fetch(`/api/transcript/result/${encodeURIComponent(uploadId)}`);
              const resultData = await resultRes.json();

              setResults(prev => prev.map(r =>
                r.uploadId === uploadId
                  ? { ...r, transcriptStatus: 'done', transcriptText: resultData.text, transcriptSegments: resultData.segments }
                  : r
              ));

              posthog.capture("transcript_generated", { upload_id: uploadId, mode });
              toast.success('Transcript ready! ⚠️ Please review for accuracy.', { duration: 6000 });
            } catch (err) {
              setResults(prev => prev.map(r => r.uploadId === uploadId ? { ...r, transcriptStatus: 'error', transcriptError: 'Failed to read result' } : r));
            }
          }
          return;
        }

        let interval = 5000;
        if (data.status === 'SPLITTING' || data.status === 'TRANSCRIBING') interval = 3000;
        if (!cancelled) setTimeout(poll, interval);
      } catch {
        if (!cancelled) setTimeout(poll, 5000);
      }
    };

    setTimeout(poll, 3000);
    return () => { cancelled = true; };
  }, [mode]);

  // Cancel Handler (Aborts request, stops timers, resets UI without timeline corruption)
  const handleCancelTranscription = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (proTimerRef.current) {
      clearInterval(proTimerRef.current);
      proTimerRef.current = null;
    }
    setStatus('idle');
    setProStage('idle');
    setProElapsedTime(0);
    setProgress(0);
    setError(null);
    toast.dismiss();
    toast.success('تم إلغاء عملية التفريغ.');
  }, []);

  // Main Submit Handler (Direct-to-Wasabi + Verified-Asset Transcription; hardened against duplicate submissions)
  const handleStartTranscription = useCallback(
    async (sourceInput: { file?: File; existingAsset?: ProjectAsset }) => {
      if (status === 'uploading') {
        toast.error('هناك عملية تفريغ قيد المعالجة بالفعل.');
        return;
      }

      if (!sourceInput.file && !sourceInput.existingAsset) {
        return;
      }

      if (userLimits && userLimits.remaining <= 0) {
        toast.error('لقد استنفذت الحد الأقصى المسموح به للتفريغ الصوتي (3 مرات).');
        return;
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;

      setStatus('uploading');
      setProgress(0);
      setError(null);
      setProElapsedTime(0);
      setProStage('preparing');

      const startTime = Date.now();
      proTimerRef.current = setInterval(() => {
        const secs = Math.floor((Date.now() - startTime) / 1000);
        setProElapsedTime(secs);

        if (secs >= 1.5 && secs < 15) {
          setProStage('starting_engine');
        } else if (secs >= 15) {
          setProStage('transcribing');
        }
      }, 1000);

      const toastId = toast.loading('جاري تفريغ الصوت واستخراج النصوص...');

      try {
        let requestPayload: Record<string, any>;
        let fallbackUrl = '';
        let fallbackSize = 0;
        let fallbackName = 'media.mp4';

        if (sourceInput.file) {
          const file = sourceInput.file;
          fallbackSize = file.size;
          fallbackName = file.name;

          const uploaded = await uploadFileDirectToWasabi({
            file,
            projectId: projectId || 'temp',
            token,
            signal: controller.signal,
            onProgress: (loaded, total) => {
              const pct = Math.round((loaded / Math.max(1, total)) * 55);
              setProgress(Math.min(55, Math.max(0, pct)));
            },
          });

          fallbackUrl = uploaded.url || '';
          setProgress(60);

          requestPayload = {
            ...(uploaded.uploadSessionId ? { uploadSessionId: uploaded.uploadSessionId } : {}),
            ...(projectId ? { projectId } : {}),
            ...(uploaded.id ? { assetId: uploaded.id } : {}),
            ...(uploaded.contentHash ? { contentHash: uploaded.contentHash } : {}),
            mode: 'pro',
            ...(language !== 'auto' ? { language } : {}),
          };
        } else {
          const asset = sourceInput.existingAsset!;
          if (!projectId || !asset.id) {
            throw new Error('تعذر التحقق من معرّف المشروع أو الملف المختار.');
          }
          fallbackUrl = asset.url || '';
          fallbackSize = asset.size || 0;
          fallbackName = asset.name || 'video.mp4';

          if (onAddVideo && asset.url) {
            const isAlreadyInTimeline = videoTrackItems?.some((item) => item.url === asset.url);
            if (!isAlreadyInTimeline) {
              onAddVideo({ url: asset.url, type: asset.type || 'video/mp4' });
            }
          }

          setProgress(40);
          requestPayload = {
            projectId,
            assetId: asset.id,
            mode: 'pro',
            ...(language !== 'auto' ? { language } : {}),
          };
        }

        const authToken =
          token ?? (typeof window !== 'undefined' ? window.localStorage?.getItem('token') : null);
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (authToken && authToken !== 'undefined' && authToken !== 'null') {
          headers['Authorization'] = `Bearer ${authToken}`;
        }

        const res = await fetch('/api/transcript', {
          method: 'POST',
          headers,
          body: JSON.stringify(requestPayload),
          signal: controller.signal,
        });

        if (proTimerRef.current) {
          clearInterval(proTimerRef.current);
          proTimerRef.current = null;
        }

        setProStage('finalizing');
        setProgress(100);

        if (!res.ok) {
          const errJson = await res.json().catch(() => ({ error: 'Transcription failed' }));
          if (res.status === 403) {
            fetchLimits();
          }
          throw new Error(errJson.message || errJson.detail || errJson.error || `Server error ${res.status}`);
        }

        const data = await res.json();
        const isSyncCompleted = typeof data.transcript === 'string';

        const newResult: TranscriptResult = {
          uploadId: data.uploadId || data.jobId,
          url: data.url || fallbackUrl,
          size: data.size || fallbackSize,
          duration: data.duration || 'Unknown',
          fileName: data.fileName || fallbackName,
          uploadedAt: new Date().toISOString(),
          transcriptStatus: isSyncCompleted ? 'done' : 'processing',
          transcriptText: data.transcript || undefined,
          transcriptSegments: data.segments?.length ? data.segments : undefined,
          mode: 'pro',
          language: language,
        };

        setResults((prev) => [newResult, ...prev]);

        // Direct Sync Return
        if (isSyncCompleted) {
          toast.success('تم استخراج نصوص التفريغ بنجاح!', { id: toastId, duration: 5000 });
          if (data.segments?.length && onAddSubtitles) {
            onAddSubtitles(data.segments);
          }
        } else {
          // Fallback Async Polling if queued
          startPolling(data.jobId || data.uploadId, data.uploadId || data.jobId);
          toast.success('تم إرسال الملف للمعالجة...', { id: toastId });
        }

        setStatus('success');
        setProStage('idle');
        fetchLimits();
      } catch (err: any) {
        if (proTimerRef.current) {
          clearInterval(proTimerRef.current);
          proTimerRef.current = null;
        }
        setProgress(0);
        setProStage('idle');

        if (err.name === 'AbortError') {
          toast.dismiss(toastId);
          setError('تم إلغاء عملية التفريغ.');
          setStatus('idle');
          return;
        }

        // Safe Error Normalization (No Cloudflare HTML, URLs, secrets, or raw server traces)
        let cleanErrorMsg = 'حدث خطأ أثناء تفريغ الصوت. حاول مرة أخرى.';
        const rawMessage = String(err.message || '').toLowerCase();

        if (rawMessage.includes('502') || rawMessage.includes('503') || rawMessage.includes('504') || rawMessage.includes('unavailable')) {
          cleanErrorMsg = 'خدمة التفريغ غير متاحة مؤقتًا. حاول مرة أخرى.';
        } else if (rawMessage.includes('timeout') || rawMessage.includes('timed out')) {
          cleanErrorMsg = 'انتهت مهلة التفريغ. حاول مرة أخرى.';
        } else if (rawMessage.includes('rate limit') || rawMessage.includes('429')) {
          cleanErrorMsg = 'خدمة التفريغ مشغولة حاليًا. حاول مرة أخرى بعد قليل.';
        } else if (rawMessage.includes('large') || rawMessage.includes('413')) {
          cleanErrorMsg = 'حجم ملف الوسائط كبير جدًا.';
        } else if (err.message && !err.message.includes('http') && !err.message.includes('fetch') && !err.message.includes('<html>') && !err.message.includes('runpod')) {
          cleanErrorMsg = err.message;
        }

        setError(cleanErrorMsg);
        setStatus('error');
        toast.error(cleanErrorMsg, { id: toastId });
      } finally {
        if (proTimerRef.current) {
          clearInterval(proTimerRef.current);
          proTimerRef.current = null;
        }
        abortControllerRef.current = null;
      }
    },
    [status, mode, language, projectId, token, onAddVideo, onAddSubtitles, videoTrackItems, startPolling, userLimits, fetchLimits]
  );

  const handleUploadFile = (file: File) => {
    handleStartTranscription({ file });
  };

  const handleTranscribeSelectedAsset = async () => {
    if (!selectedAsset?.id || !selectedAsset?.url || status === 'uploading') return;
    await handleStartTranscription({ existingAsset: selectedAsset });
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleUploadFile(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (status === 'uploading') return;
    const file = e.dataTransfer.files?.[0];
    if (file) handleUploadFile(file);
  };

  const copyToClipboard = (text: string, label = 'تم النسخ!') => {
    navigator.clipboard.writeText(text).then(() => toast.success(label));
  };

  const handleAddToTimeline = (r: TranscriptResult) => {
    // 1. Always retrieve latest item from results state to prevent stale closures
    const currentItem = results.find((item) => item.uploadId === r.uploadId) || r;
    if (currentItem.transcriptSegments?.length && onAddSubtitles) {
      let segmentsToInsert = currentItem.transcriptSegments;

      // 2. If user edited the transcriptText in the textarea, synchronize into segmentsToInsert
      if (
        currentItem.transcriptText &&
        currentItem.transcriptText.trim() !==
          currentItem.transcriptSegments.map((s) => s.text).join(' ').trim()
      ) {
        const editedWords = currentItem.transcriptText.trim().split(/\s+/).filter(Boolean);
        if (segmentsToInsert.length === 1) {
          segmentsToInsert = [
            {
              ...segmentsToInsert[0],
              text: currentItem.transcriptText.trim(),
            },
          ];
        } else if (editedWords.length > 0) {
          const totalDur = segmentsToInsert.reduce(
            (sum, s) => sum + Math.max(0.2, s.end - s.start),
            0
          );
          let wPointer = 0;
          segmentsToInsert = segmentsToInsert.map((seg, idx) => {
            const segDur = Math.max(0.2, seg.end - seg.start);
            const proportion = segDur / Math.max(0.1, totalDur);
            const isLast = idx === segmentsToInsert.length - 1;
            const count = isLast
              ? editedWords.length - wPointer
              : Math.max(1, Math.round(editedWords.length * proportion));
            const allocated = editedWords.slice(wPointer, wPointer + count);
            wPointer += count;
            return {
              ...seg,
              text: allocated.join(' '),
            };
          });
        }
      }

      onAddSubtitles(segmentsToInsert);
      toast.success('تم إدراج نصوص الكابشن في التايملاين بنجاح!');
    }
  };

  const handleCorrectTranscript = async (r: TranscriptResult) => {
    if (!r.transcriptSegments || r.transcriptSegments.length === 0) {
      toast.error('لا توجد مقاطع تفريغ صوتي لتدقيقها');
      return;
    }

    setCorrectingUploadId(r.uploadId);
    const abortController = new AbortController();
    const timeoutId = setTimeout(() => abortController.abort(), 120000);

    try {
      const formattedSegments = r.transcriptSegments.map((s, idx) => ({
        index: idx,
        text: s.text,
        start: s.start,
        end: s.end,
      }));

      const res = await fetch('/api/ai/editing/text/correct-transcript', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: abortController.signal,
        body: JSON.stringify({
          projectId,
          segments: formattedSegments,
          language: r.language || 'ar',
        }),
      });

      clearTimeout(timeoutId);

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'فشل تدقيق وتصحيح التفريغ');
      }

      // Update transcriptSegments in state
      const correctedList = (data.correctedSegments || []) as { index: number; text: string; originalText: string }[];
      const newSegments = r.transcriptSegments.map((origSeg, idx) => {
        const item = correctedList.find((c) => c.index === idx);
        const correctedText = item?.text?.trim() || origSeg.text;

        // If AI corrected the text, regenerate words array so buildSubtitleSegments uses the new corrected words
        if (item && item.text && item.text !== origSeg.text) {
          const wordsArr = correctedText.split(/\s+/).filter(Boolean);
          const totalDur = Math.max(0.3, origSeg.end - origSeg.start);
          const timePerWord = totalDur / Math.max(1, wordsArr.length);
          const newWords = wordsArr.map((w, wIdx) => ({
            word: w,
            start: origSeg.start + wIdx * timePerWord,
            end: origSeg.start + (wIdx + 1) * timePerWord,
          }));
          return {
            ...origSeg,
            text: correctedText,
            words: newWords,
          };
        }

        return origSeg;
      });

      const newFullText = newSegments.map((s) => s.text).join(' ');

      setResults((prev) =>
        prev.map((item) =>
          item.uploadId === r.uploadId
            ? {
                ...item,
                transcriptText: newFullText,
                transcriptSegments: newSegments,
              }
            : item
        )
      );

      setCorrectionReport((prev) => ({
        ...prev,
        [r.uploadId]: {
          correctedCount: data.summary?.correctedCount || 0,
          highlights: data.summary?.highlights || [],
        },
      }));

      if ((data.summary?.correctedCount || 0) > 0) {
        toast.success(`تم تدقيق وتصحيح ${data.summary.correctedCount} خطأ بنجاح!`);
      } else {
        toast.success('تم التدقيق: النص دقيق وسليم 100%!');
      }
    } catch (err: any) {
      clearTimeout(timeoutId);
      console.error('[TranscriptPanel] Correction error:', err);
      if (err.name === 'AbortError') {
        toast.error('استغرق التدقيق وقتاً أطول من المتوقع، تم إلغاء العملية للحفاظ على استجابة النظام. يرجى المحاولة مجدداً.');
      } else {
        toast.error(err.message || 'حدث خطأ أثناء تدقيق التفريغ');
      }
    } finally {
      setCorrectingUploadId(null);
    }
  };

  const isUploading = status === 'uploading';
  const processingResult = results.find(r => r.transcriptStatus === 'processing');
  const hasActiveOperation = isUploading || !!processingResult;
  const isLimitReached = userLimits !== null && userLimits.remaining <= 0;
  const isInputDisabled = hasActiveOperation || isLimitReached;

  return (
    <div className="h-full flex flex-col overflow-hidden bg-background text-foreground dir-auto select-none">

      {/* Header */}
      <div className="shrink-0 p-4 border-b border-border/30 bg-muted/10">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-primary shrink-0" />
            <div>
              <h2 className="text-sm font-bold tracking-wide">تفريغ الصوت والنصوص</h2>
              <p className="text-[12px] text-muted-foreground">تحويل وتسجيل الصوت إلى نصوص متزامنة</p>
            </div>
          </div>
          {hasActiveOperation && (
            <button
              onClick={handleCancelTranscription}
              className="text-[12px] flex items-center gap-1 text-red-400 hover:text-red-300 bg-red-500/10 hover:bg-red-500/20 px-2.5 py-1 rounded-md border border-red-500/20 transition-all font-medium"
            >
              <StopCircle className="w-3.5 h-3.5" /> إلغاء
            </button>
          )}
        </div>
      </div>

      {/* Active Processing Banner */}
      {hasActiveOperation && (
        <div className="shrink-0 mx-4 mt-3 bg-slate-900/90 border border-amber-500/40 rounded-xl p-3.5 space-y-2.5 shadow-md">
          {isUploading ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold text-xs text-amber-400">
                  {proStage === 'preparing' && <Loader2 className="w-4 h-4 animate-spin text-amber-400" />}
                  {proStage === 'starting_engine' && <Cpu className="w-4 h-4 animate-pulse text-amber-400" />}
                  {proStage === 'transcribing' && <Zap className="w-4 h-4 animate-bounce text-amber-400" />}
                  {proStage === 'finalizing' && <Loader2 className="w-4 h-4 animate-spin text-amber-400" />}
                  <span>
                    {proStage === 'preparing' && 'جاري تحضير ملف الوسائط واستخراج الصوت...'}
                    {proStage === 'starting_engine' && 'جاري تشغيل محرك التفريغ الصوتي...'}
                    {proStage === 'transcribing' && 'جاري تفريغ الصوت ومزامنة الكلمات...'}
                    {proStage === 'finalizing' && 'جاري استخراج التوقيتات والصياغة النهائية...'}
                  </span>
                </div>
                <span className="text-[11px] font-mono font-medium text-amber-300 bg-amber-500/20 px-2 py-0.5 rounded-full border border-amber-500/30">
                  {proElapsedTime} ثانية
                </span>
              </div>

              <div className="w-full bg-slate-950 rounded-full h-1.5 overflow-hidden relative border border-slate-700/60">
                <div className="h-full bg-gradient-to-r from-amber-500 to-amber-300 rounded-full animate-pulse w-full" />
              </div>
            </div>
          ) : processingResult ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-amber-300">
                <span className="flex items-center gap-1.5 font-semibold">
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  جاري استخراج النصوص والمزامنة...
                </span>
                <span className="font-mono text-[11px]">
                  {formatTime(elapsedRef.current[processingResult.uploadId] ?? 0)}
                </span>
              </div>
              <div className="w-full bg-slate-950 rounded-full h-1.5 overflow-hidden border border-slate-700/60">
                <div className="h-full bg-amber-400 rounded-full animate-pulse" style={{ width: `${processingResult.progress || 40}%` }} />
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-4">

        {/* TRANSCRIPTION ENGINE INFO */}
        <div className="rounded-xl border border-slate-700/70 bg-slate-900/70 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-400 shrink-0">
                <FileAudio className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-slate-100">تفريغ دقيق للكلمات (Word-Level)</h3>
                <p className="text-[11px] text-slate-400">توقيت متزامن لكل كلمة لتوليد الكابشن آلياً</p>
              </div>
            </div>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-medium flex items-center gap-1 shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              GPU فائق السرعة
            </span>
          </div>

          {/* User Quota Status Bar */}
          <div className="flex items-center justify-between pt-1 border-t border-slate-800/80 text-[11px]">
            <span className="text-slate-400 font-medium">رصيد التفريغ المتاح:</span>
            {userLimits ? (
              <span className={`px-2 py-0.5 rounded-md font-semibold border ${
                userLimits.remaining > 0
                  ? 'bg-blue-500/10 border-blue-500/30 text-blue-300'
                  : 'bg-red-500/10 border-red-500/30 text-red-300'
              }`}>
                المتبقي: {userLimits.remaining} من {userLimits.max} مرات
              </span>
            ) : (
              <span className="text-slate-500 font-mono">جاري التحقق...</span>
            )}
          </div>
        </div>

        {/* Quota Exceeded Warning Banner */}
        {userLimits && userLimits.remaining <= 0 && (
          <div className="p-3 bg-red-950/30 border border-red-500/30 rounded-xl text-xs text-red-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-red-300">تم استهلاك الحد الأقصى للتفريغ (3 / 3)</p>
              <p className="text-[11px] text-red-300/80 mt-0.5">
                لقد استخدمت كافة المرات المتاحة لحسابك. يرجى التواصل مع الإدارة لزيادة الرصيد أو الترقية.
              </p>
            </div>
          </div>
        )}

        {/* LANGUAGE SELECTOR */}
        <div className="space-y-2">
          <label className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
            <Languages className="w-4 h-4 text-blue-400" />
            <span>لغة الصوت (Language)</span>
          </label>

          <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900/80 p-1">
            <button
              type="button"
              disabled={hasActiveOperation}
              onClick={() => setLanguage('ar')}
              className={`py-2 rounded-lg text-xs font-semibold transition-all ${
                hasActiveOperation ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
              } ${
                language === 'ar'
                  ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/40 border border-blue-400/40'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
              }`}
            >
              العربية
            </button>
            <button
              type="button"
              disabled={hasActiveOperation}
              onClick={() => setLanguage('en')}
              className={`py-2 rounded-lg text-xs font-semibold transition-all ${
                hasActiveOperation ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
              } ${
                language === 'en'
                  ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/40 border border-blue-400/40'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
              }`}
            >
              English
            </button>
            <button
              type="button"
              disabled={hasActiveOperation}
              onClick={() => setLanguage('auto')}
              className={`py-2 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${
                hasActiveOperation ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
              } ${
                language === 'auto'
                  ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/40 border border-blue-400/40'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>تلقائي</span>
            </button>
          </div>
        </div>

        {/* INPUT SOURCE TABS */}
        <div className="space-y-2 pt-1">
          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900/80 p-1">
            <button
              type="button"
              disabled={hasActiveOperation}
              onClick={() => setInputMode('upload')}
              className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                hasActiveOperation ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
              } ${
                inputMode === 'upload'
                  ? 'bg-slate-800 text-white font-bold shadow-xs border border-slate-600/60'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>رفع جديد</span>
            </button>
            <button
              type="button"
              disabled={hasActiveOperation}
              onClick={() => setInputMode('library')}
              className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                hasActiveOperation ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
              } ${
                inputMode === 'library'
                  ? 'bg-slate-800 text-white font-bold shadow-xs border border-slate-600/60'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40'
              }`}
            >
              <ListVideo className="w-3.5 h-3.5" />
              <span>من المكتبة</span>
            </button>
          </div>

          {/* Upload Dropzone */}
          {inputMode === 'upload' && (
            <div
              onDrop={(e) => { if (!isInputDisabled) handleDrop(e); else e.preventDefault(); }}
              onDragOver={(e) => { e.preventDefault(); if (!isInputDisabled) setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onClick={() => !isInputDisabled && fileInputRef.current?.click()}
              className={`
                border-2 border-dashed rounded-xl p-6 flex flex-col items-center justify-center text-center transition-all
                ${isInputDisabled ? 'border-slate-800 cursor-not-allowed opacity-50 bg-slate-900/20' : isDragging ? 'border-blue-500 bg-blue-500/10 cursor-pointer' : 'border-slate-700 hover:border-blue-500/70 hover:bg-blue-500/5 bg-slate-900/40 cursor-pointer'}
              `}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="video/*,audio/*,.mp4,.mov,.webm,.mkv,.mp3,.wav,.m4a,.flac"
                className="hidden"
                onChange={handleFileSelect}
                disabled={isInputDisabled}
              />
              <div className="w-10 h-10 rounded-full bg-blue-500/10 border border-blue-500/25 text-blue-400 flex items-center justify-center mb-2">
                <UploadCloud className="w-5 h-5" />
              </div>
              <p className="text-xs font-bold text-slate-100">
                {isLimitReached ? 'تم استهلاك رصيد التفريغ (3/3)' : isDragging ? 'أسقط الملف هنا' : 'اضغط لاختيار ملف أو اسحبه إلى هنا'}
              </p>
              <p className="text-[11px] text-slate-400 mt-1">
                {isLimitReached ? 'لا يمكن رفع ملفات جديدة' : 'يدعم صيغ الفيديو والصوت (MP4, MOV, WebM, MP3, WAV, M4A)'}
              </p>
            </div>
          )}

          {/* Library Picker */}
          {inputMode === 'library' && (
            <div className="space-y-2">
              {loadingAssets ? (
                <div className="flex items-center justify-center py-6 text-slate-400 gap-2 text-xs">
                  <Loader2 className="w-4 h-4 animate-spin text-blue-400" /> تحميل عناصر الفيديو...
                </div>
              ) : videoAssets.length === 0 ? (
                <div className="text-center py-6 text-xs text-slate-400 bg-slate-900/30 rounded-xl border border-slate-800">
                  <FileVideo className="w-7 h-7 mx-auto mb-1 opacity-40 text-slate-400" />
                  <p>لا توجد ملفات ميديا في هذا المشروع</p>
                </div>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto custom-scrollbar">
                  {videoAssets.map(asset => (
                    <div
                      key={asset.id}
                      onClick={() => !isInputDisabled && setSelectedAsset(asset)}
                      className={`flex items-center gap-2.5 p-2.5 rounded-lg border transition-colors text-xs ${isInputDisabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'} ${selectedAsset?.id === asset.id ? 'border-blue-500 bg-blue-500/15' : 'border-slate-800 hover:border-slate-700 bg-slate-900/40'}`}
                    >
                      <FileVideo className="w-4 h-4 text-blue-400 shrink-0" />
                      <span className="truncate flex-1 font-medium text-slate-200">{asset.name || 'Video Asset'}</span>
                    </div>
                  ))}
                </div>
              )}

              {selectedAsset && (
                <button
                  type="button"
                  onClick={handleTranscribeSelectedAsset}
                  disabled={isInputDisabled}
                  className={`w-full py-2.5 text-white text-xs font-bold rounded-lg transition-all shadow-md ${isInputDisabled ? 'bg-blue-600/40 text-slate-400 cursor-not-allowed' : 'bg-blue-600 hover:bg-blue-500 cursor-pointer'}`}
                >
                  {isLimitReached ? 'تم استهلاك رصيد التفريغ (3/3)' : 'بدء تفريغ الفيديو المحدد'}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Error Message Display */}
        {status === 'error' && error && (
          <div className="flex gap-2 p-2.5 bg-red-500/10 border border-red-500/30 rounded-lg text-xs">
            <XCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span className="text-red-400">{error}</span>
          </div>
        )}

        {/* RESULTS SECTION */}
        {results.length > 0 && (
          <div className="space-y-3 pt-2">
            <h3 className="text-xs font-bold text-foreground flex items-center justify-between">
              <span>النتائج المستخرجة ({results.length})</span>
            </h3>

            {results.map((r) => (
              <div key={r.uploadId} className="bg-muted/15 border border-border/40 rounded-xl overflow-hidden text-xs">

                {/* File Header */}
                <div className="flex items-center justify-between p-3 border-b border-border/20">
                  <div className="flex items-center gap-2 truncate">
                    <FileVideo className="w-4 h-4 text-blue-400 shrink-0" />
                    <span className="font-semibold truncate">{r.fileName}</span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-300 border border-blue-500/30">
                      تفريغ صوتي
                    </span>

                    {r.transcriptStatus === 'done' && (
                      <span className="flex items-center gap-1 text-[10px] text-emerald-400 bg-emerald-400/10 px-2 py-0.5 rounded-full">
                        <CheckCircle2 className="w-3 h-3" /> تم
                      </span>
                    )}
                  </div>
                </div>

                {/* Transcript Body */}
                {r.transcriptStatus === 'done' && r.transcriptText && (
                  <div className="p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-muted-foreground">النص المستخرج</span>
                      <button
                        onClick={() => copyToClipboard(r.transcriptText!, 'تم نسخ النص!')}
                        className="text-[11px] text-primary hover:underline flex items-center gap-1"
                      >
                        <Copy className="w-3 h-3" /> نسخ
                      </button>
                    </div>

                    <textarea
                      className="w-full bg-black/30 border border-border/40 text-xs text-foreground leading-relaxed p-2 rounded-lg resize-y min-h-[90px] max-h-48 overflow-y-auto custom-scrollbar focus:ring-1 focus:ring-primary focus:outline-none"
                      value={r.transcriptText}
                      onChange={(e) => {
                        setResults(prev => prev.map(item =>
                          item.uploadId === r.uploadId ? { ...item, transcriptText: e.target.value } : item
                        ));
                      }}
                    />

                    {/* Timestamp Segments Details */}
                    {r.transcriptSegments && r.transcriptSegments.length > 0 && (
                      <details className="mt-2 text-[11px]">
                        <summary className="text-muted-foreground hover:text-foreground cursor-pointer flex items-center gap-1 font-medium">
                          <ChevronDown className="w-3 h-3" /> التوقيتات المقسمة ({r.transcriptSegments.length})
                        </summary>
                        <div className="mt-1.5 space-y-1 max-h-36 overflow-y-auto custom-scrollbar bg-black/20 p-2 rounded-lg border border-border/20">
                          {r.transcriptSegments.map((seg, i) => (
                            <div key={i} className="flex gap-2 text-[11px] py-1 border-b border-border/10 last:border-0">
                              <span className="text-primary font-mono shrink-0 bg-primary/10 px-1 py-0.5 rounded text-[9px] self-start">
                                {formatTime(seg.start)}–{formatTime(seg.end)}
                              </span>
                              <span className="text-foreground/90">{seg.text}</span>
                            </div>
                          ))}
                        </div>
                      </details>
                    )}

                    {/* Transcript Proofreader & Correction Button */}
                    {(r.transcriptSegments?.length ?? 0) > 0 && (
                      <div className="space-y-2 mt-2.5">
                        <button
                          type="button"
                          onClick={() => handleCorrectTranscript(r)}
                          disabled={correctingUploadId === r.uploadId}
                          className="w-full py-2 px-3 text-xs bg-slate-900/80 hover:bg-slate-850 text-slate-200 border border-slate-700 rounded-lg transition-all font-semibold flex justify-center items-center gap-1.5 shadow-xs disabled:opacity-50 cursor-pointer"
                        >
                          {correctingUploadId === r.uploadId ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />
                              <span>جاري تدقيق وتصحيح التفريغ...</span>
                            </>
                          ) : (
                            <>
                              <CheckCheck className="w-3.5 h-3.5 text-blue-400" />
                              <span>تدقيق لغوي وتصحيح النص</span>
                            </>
                          )}
                        </button>

                        {/* Correction report banner */}
                        {correctionReport[r.uploadId] && (
                          <div className="text-[11px] p-2 bg-emerald-950/40 border border-emerald-500/30 text-emerald-300 rounded-lg flex items-center gap-1.5" dir="rtl">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <span>
                              {correctionReport[r.uploadId].correctedCount > 0
                                ? `تم تصحيح ${correctionReport[r.uploadId].correctedCount} خطأ سمعي/إملائي مع الحفاظ التام على كلام المتحدث الأصلي.`
                                : 'تم فحص التفريغ: النص دقيق ومضبوط بنسبة 100% دون أخطاء.'}
                            </span>
                          </div>
                        )}

                        {/* Timeline Insert Button */}
                        {onAddSubtitles && (
                          <button
                            type="button"
                            onClick={() => handleAddToTimeline(r)}
                            className={`w-full py-2.5 text-xs rounded-lg transition-all font-bold flex justify-center items-center gap-1.5 shadow-md cursor-pointer ${
                              correctionReport[r.uploadId]
                                ? 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white shadow-emerald-950/40'
                                : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                            }`}
                          >
                            <Plus className="w-4 h-4" />
                            {correctionReport[r.uploadId]
                              ? 'إدراج النصوص المصححة في التايم لاين'
                              : 'إدراج كنصوص في التايم لاين'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

              </div>
            ))}
          </div>
        )}

      </div>
    </div>
  );
};

export default TranscriptPanel;
