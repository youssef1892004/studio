'use client';

import React, { useRef, useState, useCallback, useEffect } from 'react';
import { executeGraphQL, GET_ASSETS } from '@/lib/graphql';
import {
  UploadCloud, FileVideo, Loader2, CheckCircle2, XCircle,
  Copy, Clock, HardDrive, FileText, RefreshCw, AlertCircle,
  ListVideo, Plus, ChevronDown
} from 'lucide-react';
import toast from 'react-hot-toast';

interface Segment {
  start: number;
  end: number;
  text: string;
}

interface TranscriptResult {
  uploadId: string;
  url: string;
  size: number;
  duration: string;
  fileName: string;
  uploadedAt: string;
  transcriptStatus?: 'processing' | 'done' | 'error';
  transcriptText?: string;
  transcriptSegments?: Segment[];
  transcriptError?: string;
}

type UploadStatus = 'idle' | 'uploading' | 'success' | 'error';
type InputMode = 'upload' | 'library';

interface ProjectAsset {
  id: string;
  url: string;
  name?: string;
  type?: string;
  size?: number;
}

interface TranscriptPanelProps {
  projectId?: string;
  projectAssets?: ProjectAsset[];
  onAddVideo?: (file: { url: string; type: string; duration?: number }) => void;
  onAddSubtitles?: (segments: Segment[]) => void;
  videoTrackItems?: any[];
}

const POLL_INTERVAL_MS = 1500; // poll every 1.5s (fallback, usually backend resolves it)
const INITIAL_DELAY_MS = 1000; // 1s delay (backend already waited 45s)
const MAX_POLLS = 150; // 5 minutes

const TranscriptPanel: React.FC<TranscriptPanelProps> = ({
  projectId,
  projectAssets = [],
  onAddVideo,
  onAddSubtitles,
  videoTrackItems = [],
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const elapsedRef = useRef<Record<string, number>>({});

  const [status, setStatus] = useState<UploadStatus>('idle');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [results, setResults] = useState<TranscriptResult[]>([]);
  const [resultsLoaded, setResultsLoaded] = useState(false);
  const [inputMode, setInputMode] = useState<InputMode>('upload');
  const [selectedAsset, setSelectedAsset] = useState<ProjectAsset | null>(null);
  const [fetchedAssets, setFetchedAssets] = useState<ProjectAsset[]>([]);
  const [loadingAssets, setLoadingAssets] = useState(false);
  // Maps uploadId → estimated progress % (0-95)
  const [pollingProgress, setPollingProgress] = useState<Record<string, number>>({});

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
        // Try getting original name or fallback
        fileName: item.url?.split('/').pop()?.split('?')[0] || `video_${item.id.substring(0, 5)}.mp4`,
        uploadedAt: new Date().toISOString(),
        transcriptStatus: item.transcriptStatus || (item.transcript ? 'done' : 'processing'),
        transcriptText: item.transcript,
        transcriptSegments: item.transcriptSegments
      }));

    if (historicalResults.length > 0) {
      setResults(prev => {
        const next = [...prev];
        let hasChanges = false;
        
        historicalResults.forEach(hr => {
          const existingIdx = next.findIndex(r => r.uploadId === hr.uploadId);
          if (existingIdx === -1) {
             // Add it as a historical record uniquely
             next.push(hr);
             hasChanges = true;
          } else if (hr.transcriptStatus === 'done' && next[existingIdx].transcriptStatus !== 'done') {
             // Hard-sync status from timeline if timeline finished it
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
              // Only load completed or errored items. 
              // If it's processing from a previous session, it's stuck and should be cancelled/dropped.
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
    } catch(e) {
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
    } catch(e) {}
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
            // video_url is a jsonb array of full S3 URLs
            let rawUrl = a.video_url;
            if (Array.isArray(rawUrl)) rawUrl = rawUrl[0];
            if (!rawUrl || typeof rawUrl !== 'string' || rawUrl.length === 0) return null;
            // URL is already full HTTP URL from the upload API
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

  // Combined: fetched from DB + passed as props (fallback)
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

  // Recursive polling with estimated progress tracking
  const startPolling = useCallback((uploadId: string, videoUrl?: string, videoType?: string, videoDurationSecs?: number) => {
    let cancelled = false;
    let count = 0;
    elapsedRef.current[uploadId] = 0;

    const poll = async () => {
      if (cancelled || count >= MAX_POLLS) {
        if (count >= MAX_POLLS) {
          setResults(prev => prev.map(r =>
            r.uploadId === uploadId
              ? { ...r, transcriptStatus: 'error', transcriptError: 'Timed out after 5 minutes' }
              : r
          ));
        }
        return;
      }
      count++;
      const elapsedSecs = Math.round((count * POLL_INTERVAL_MS + INITIAL_DELAY_MS) / 1000);
      elapsedRef.current[uploadId] = elapsedSecs;

      try {
        // Start polling status
        const res = await fetch(`/api/transcript/result/${encodeURIComponent(uploadId)}`);
        const data = await res.json();

        if (data.status === 'done') {
          if (!cancelled) {
            setResults(prev => prev.map(r =>
              r.uploadId === uploadId
                ? { ...r, transcriptStatus: 'done', transcriptText: data.text, transcriptSegments: data.segments }
                : r
            ));
            // Clear progress when done
            setPollingProgress(prev => { const n = { ...prev }; delete n[uploadId]; return n; });
            toast.success('Transcript ready! ⚠️ Please review, AI is not 100% accurate.', { duration: 6000 });
          }
          return;
        } else if (data.status === 'error') {
          if (!cancelled) {
            setResults(prev => prev.map(r =>
              r.uploadId === uploadId
                ? { ...r, transcriptStatus: 'error', transcriptError: data.message || 'Transcription failed' }
                : r
            ));
            setPollingProgress(prev => { const n = { ...prev }; delete n[uploadId]; return n; });
          }
          return;
        }
        if (!cancelled) setTimeout(poll, POLL_INTERVAL_MS);
      } catch {
        if (!cancelled) setTimeout(poll, POLL_INTERVAL_MS);
      }
    };

    setTimeout(poll, INITIAL_DELAY_MS);
    return () => { cancelled = true; };
  }, []);

  // Upload new file
  const handleUpload = useCallback(async (file: File) => {
    if (!['video/mp4', 'video/quicktime'].includes(file.type)) {
      toast.error('Only MP4 and MOV files are supported');
      return;
    }
    setStatus('uploading');
    setError(null);

    let prog = 0;
    const progressTimer = setInterval(() => {
      prog = Math.min(prog + 5, 90); // Simple upload progress up to 90%
      setProgress(Math.round(prog));
    }, 400);

    const toastId = toast.loading(`Uploading ${file.name}...`);

    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/transcript', { method: 'POST', body: formData });

      clearInterval(progressTimer);
      setProgress(100);

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Upload failed' }));
        throw new Error(err.error || `Error ${res.status}`);
      }

      const data = await res.json();

      // Add video to timeline instantly after upload if not present
      if (onAddVideo && data.url) {
        const isAlreadyInTimeline = videoTrackItems?.some(item => item.url === data.url);
        if (!isAlreadyInTimeline) {
          onAddVideo({ url: data.url, type: file.type });
        }
      }

      const newResult: TranscriptResult = {
        uploadId: data.uploadId,
        url: data.url,
        size: data.size,
        duration: data.duration,
        fileName: data.fileName,
        uploadedAt: new Date().toISOString(),
        transcriptStatus: data.transcript ? 'done' : 'processing',
        transcriptText: data.transcript || undefined,
        transcriptSegments: data.segments?.length ? data.segments : undefined,
      };

      setResults(prev => [newResult, ...prev]);

      if (data.transcript && data.segments?.length) {
        toast.success('Transcript ready! ⚠️ Please review, AI is not 100% accurate.', { id: toastId, duration: 6000 });
        if (onAddSubtitles) onAddSubtitles(data.segments);
      } else {
        // Pass video duration for estimated progress calculation
        const durSecs = typeof data.duration === 'number' ? data.duration : parseFloat(data.duration) || 15;
        startPolling(data.uploadId, data.url, file.type, durSecs);
        toast.success('Video added — fetching transcript...', { id: toastId });
      }
      setStatus('success');
    } catch (err: any) {
      clearInterval(progressTimer);
      setProgress(0);
      setError(err.message || 'Upload failed');
      setStatus('error');
      toast.error(err.message || 'Upload failed', { id: toastId });
    }
  }, [onAddVideo, onAddSubtitles, startPolling]);

  // Transcribe existing library video
  const handleTranscribeAsset = useCallback(async (asset: ProjectAsset) => {
    if (!asset.url) return;
    setStatus('uploading');
    setError(null);

    // Add video to timeline immediately if not already there
    if (onAddVideo) {
      const isAlreadyInTimeline = videoTrackItems?.some(item => item.url === asset.url);
      if (!isAlreadyInTimeline) {
        onAddVideo({ url: asset.url, type: asset.type || 'video/mp4' });
      }
    }

    const toastId = toast.loading(`Fetching transcript for ${asset.name || 'video'}...`);

    try {
      // Use asset-proxy so Wasabi auth is handled server-side
      const proxyUrl = `/api/asset-proxy?url=${encodeURIComponent(asset.url)}`;
      const videoRes = await fetch(proxyUrl);
      const blob = await videoRes.blob();
      const fileName = asset.name || 'video.mp4';
      const file = new File([blob], fileName, { type: asset.type || 'video/mp4' });

      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/transcript', { method: 'POST', body: formData });

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Failed' }));
        throw new Error(err.error || `Error ${res.status}`);
      }

      const data = await res.json();
      const newResult: TranscriptResult = {
        uploadId: data.uploadId,
        url: asset.url,
        size: data.size,
        duration: data.duration,
        fileName: fileName,
        uploadedAt: new Date().toISOString(),
        transcriptStatus: data.transcript ? 'done' : 'processing',
        transcriptText: data.transcript || undefined,
        transcriptSegments: data.segments?.length ? data.segments : undefined,
      };

      setResults(prev => [newResult, ...prev]);

      if (data.transcript && data.segments?.length) {
        toast.success('Transcript ready! ⚠️ Please review, AI is not 100% accurate.', { id: toastId, duration: 6000 });
        if (onAddSubtitles) onAddSubtitles(data.segments);
      } else {
        startPolling(data.uploadId, asset.url, asset.type);
        toast.success('Processing transcript...', { id: toastId });
      }
      setStatus('success');
    } catch (err: any) {
      setError(err.message);
      setStatus('error');
      toast.error(err.message, { id: toastId });
    }
  }, [onAddVideo, onAddSubtitles, startPolling]);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleUpload(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleUpload(file);
  };

  const copyToClipboard = (text: string, label = 'Copied!') => {
    navigator.clipboard.writeText(text).then(() => toast.success(label));
  };

  const handleAddToTimeline = (r: TranscriptResult) => {
    if (r.transcriptSegments?.length && onAddSubtitles) {
      onAddSubtitles(r.transcriptSegments);
      toast.success('Subtitles added to timeline!');
    }
  };

  const isUploading = status === 'uploading';
  const processingResult = results.find(r => r.transcriptStatus === 'processing');
  const hasActiveOperation = isUploading || !!processingResult;

  return (
    <div className="h-full flex flex-col overflow-hidden">

      {/* Sticky Active Operation Banner — always visible when something is running */}
      {hasActiveOperation && (
        <div className="shrink-0 mx-4 mt-4 mb-0 bg-primary/10 border border-primary/30 rounded-xl p-4">
          {isUploading ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-medium text-primary">
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>جاري رفع الملف للسيرفر...</span>
              </div>
              <div className="w-full bg-muted/50 rounded-full h-2 overflow-hidden">
                <div className="h-full bg-primary transition-all duration-300 rounded-full" style={{ width: `${progress}%` }} />
              </div>
            </div>
          ) : processingResult ? (
            <div className="space-y-3">
              <div className="flex items-center gap-3 text-sm text-yellow-400">
                <RefreshCw className="w-5 h-5 animate-spin" />
                <div className="flex flex-col">
                  <span className="font-bold">جاري تحليل الصوت بالذكاء الاصطناعي...</span>
                  <span className="text-xs text-yellow-500/80">
                    هذه العملية قد تستغرق بضع دقائق حسب طول الفيديو
                  </span>
                </div>
                <span className="ml-auto font-mono text-xs font-bold text-yellow-300 bg-yellow-400/10 px-2 py-1 rounded">
                  {formatTime(elapsedRef.current[processingResult.uploadId] ?? 0)}
                </span>
              </div>
              <div className="w-full bg-muted/50 rounded-full h-1.5 overflow-hidden">
                <div className="h-full w-1/3 bg-yellow-400 rounded-full animate-[pulse_2s_ease-in-out_infinite] translate-x-full" style={{ animation: 'indeterminate 2s infinite ease-in-out' }} />
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* Scrollable Content */}
      <div className="flex-1 flex flex-col space-y-4 overflow-y-auto custom-scrollbar p-4">

      {/* Header */}
      <div>
        {/* <h2 className="text-xl font-bold text-foreground flex items-center gap-2">
          <FileText className="w-5 h-5 text-primary" />
          Transcript
        </h2> */}
        <p className="text-sm text-muted-foreground mt-1">Upload or select a video to transcribe</p>
      </div>

      {/* Mode Toggle */}
      <div className="flex rounded-lg overflow-hidden border border-border/40 text-xs">
        <button
          onClick={() => setInputMode('upload')}
          className={`flex-1 py-2 flex items-center justify-center gap-1.5 transition-colors ${inputMode === 'upload' ? 'bg-primary text-white' : 'text-muted-foreground hover:bg-muted/30'}`}
        >
          <Plus className="w-3 h-3" /> Upload New
        </button>
        <button
          onClick={() => setInputMode('library')}
          className={`flex-1 py-2 flex items-center justify-center gap-1.5 transition-colors ${inputMode === 'library' ? 'bg-primary text-white' : 'text-muted-foreground hover:bg-muted/30'}`}
        >
          <ListVideo className="w-3 h-3" /> From Library
        </button>
      </div>

      {/* Upload Mode */}
      {inputMode === 'upload' && (
        <div
          onDrop={handleDrop}
          onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
          onDragLeave={() => setIsDragging(false)}
          onClick={() => !isUploading && fileInputRef.current?.click()}
          className={`
            border-2 border-dashed rounded-xl p-6 flex flex-col items-center justify-center text-center transition-all cursor-pointer
            ${isDragging ? 'border-primary bg-primary/10' : isUploading ? 'border-muted-foreground/20 cursor-not-allowed' : 'border-muted-foreground/30 hover:border-primary/50 hover:bg-primary/5'}
          `}
        >
          <input ref={fileInputRef} type="file" accept="video/mp4,video/quicktime,.mp4,.mov" className="hidden" onChange={handleFileSelect} disabled={isUploading} />
          {isUploading ? (
            <>
              <Loader2 className="w-8 h-8 text-primary animate-spin mb-2" />
              <p className="text-sm font-medium text-foreground">Uploading...</p>
              <div className="w-full max-w-xs mt-3 bg-muted rounded-full h-1.5 overflow-hidden">
                <div className="h-full bg-primary transition-all duration-300 rounded-full" style={{ width: `${progress}%` }} />
              </div>
              <p className="text-xs text-muted-foreground mt-1">{progress}%</p>
            </>
          ) : (
            <>
              <UploadCloud className="w-8 h-8 text-primary/70 mb-2" />
              <p className="text-sm font-medium text-foreground">{isDragging ? 'Drop here' : 'Click or drag & drop'}</p>
              <p className="text-xs text-muted-foreground">MP4 or MOV · up to 5GB</p>
            </>
          )}
        </div>
      )}

      {/* Library Mode */}
      {inputMode === 'library' && (
        <div className="space-y-2">
      {loadingAssets ? (
            <div className="flex items-center justify-center py-8 text-muted-foreground gap-2 text-sm">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading videos...
            </div>
          ) : videoAssets.length === 0 ? (
            <div className="text-center py-8 text-sm text-muted-foreground">
              <FileVideo className="w-8 h-8 mx-auto mb-2 opacity-40" />
              <p>No video assets in this project</p>
              <button onClick={() => setInputMode('upload')} className="mt-2 text-primary text-xs hover:underline">
                Upload a video instead
              </button>
            </div>
          ) : (
            videoAssets.map(asset => (
              <div key={asset.id} className={`flex items-center gap-3 p-3 rounded-xl border transition-colors cursor-pointer ${selectedAsset?.id === asset.id ? 'border-primary bg-primary/10' : 'border-border/30 hover:border-primary/40 hover:bg-muted/20'}`}
                onClick={() => setSelectedAsset(asset)}
              >
                <FileVideo className="w-5 h-5 text-blue-400 shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-foreground truncate">{asset.name || 'Video'}</p>
                  {asset.size && <p className="text-xs text-muted-foreground">{formatSize(asset.size)}</p>}
                </div>
                {selectedAsset?.id === asset.id && (
                  <div className="w-2 h-2 rounded-full bg-primary shrink-0" />
                )}
              </div>
            ))
          )}

          {selectedAsset && (
            <button
              onClick={() => handleTranscribeAsset(selectedAsset)}
              disabled={isUploading}
              className="w-full py-2.5 bg-primary text-white text-sm font-medium rounded-xl hover:bg-primary/90 disabled:opacity-50 transition-colors mt-2"
            >
              {isUploading ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : '🎬 Transcribe Selected Video'}
            </button>
          )}
        </div>
      )}

      {/* Upload Error */}
      {status === 'error' && error && (
        <div className="flex gap-2 p-3 bg-red-500/10 border border-red-500/30 rounded-lg text-sm">
          <XCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
          <span className="text-red-400">{error}</span>
        </div>
      )}

      {/* Results */}
      {results.length > 0 && (
        <div className="space-y-3 pb-4">
          <h3 className="text-sm font-semibold text-foreground">Results ({results.length})</h3>
          {results.map((r) => (
            <div key={r.uploadId} className="bg-muted/20 border border-border/40 rounded-xl overflow-hidden">
              {/* File Info */}
              <div className="flex items-start gap-3 p-3">
                <FileVideo className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-foreground truncate">{r.fileName}</p>
                  <div className="flex items-center gap-3 text-xs text-muted-foreground mt-0.5">
                    <span className="flex items-center gap-1"><HardDrive className="w-3 h-3" />{formatSize(r.size)}</span>
                    {r.duration && <span className="flex items-center gap-1"><Clock className="w-3 h-3" />{r.duration}</span>}
                  </div>
                </div>
                {/* Status Badge */}
                {r.transcriptStatus === 'processing' && (
                  <span className="flex items-center gap-1 text-[11px] text-yellow-400 bg-yellow-400/10 px-2 py-0.5 rounded-full shrink-0">
                    <RefreshCw className="w-2.5 h-2.5 animate-spin" /> processing
                  </span>
                )}
                {r.transcriptStatus === 'done' && (
                  <span className="flex items-center gap-1 text-[11px] text-emerald-400 bg-emerald-400/10 px-2 py-0.5 rounded-full shrink-0">
                    <CheckCircle2 className="w-2.5 h-2.5" /> done
                  </span>
                )}
                {r.transcriptStatus === 'error' && (
                  <span className="flex items-center gap-1 text-[11px] text-red-400 bg-red-400/10 px-2 py-0.5 rounded-full shrink-0">
                    <AlertCircle className="w-2.5 h-2.5" /> error
                  </span>
                )}
              </div>

              {/* Transcript Text */}
              {r.transcriptStatus === 'done' && r.transcriptText && (
                <div className="border-t border-border/30 p-3">
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-xs font-semibold text-foreground/70 tracking-wide">النص المستخرج (قابل للتعديل)</p>
                    <button onClick={() => copyToClipboard(r.transcriptText!, 'تم نسخ النص!')}
                      className="flex items-center gap-1 text-xs text-primary hover:text-primary/80">
                      <Copy className="w-3 h-3" /> نسخ
                    </button>
                  </div>
                  <textarea 
                    className="w-full bg-black/20 border border-border/50 text-sm text-foreground/90 leading-relaxed p-2 rounded-lg resize-y min-h-[100px] max-h-60 overflow-y-auto custom-scrollbar focus:ring-1 focus:ring-primary focus:outline-none"
                    value={r.transcriptText}
                    onChange={(e) => {
                      setResults(prev => prev.map(item => 
                        item.uploadId === r.uploadId ? { ...item, transcriptText: e.target.value } : item
                      ));
                    }}
                  />

                  {/* Segments with timestamps */}
                  {r.transcriptSegments && r.transcriptSegments.length > 0 && (
                    <details className="mt-3">
                      <summary className="text-xs text-muted-foreground cursor-pointer hover:text-foreground flex items-center gap-1">
                        <ChevronDown className="w-3 h-3" /> التوقيتات ({r.transcriptSegments.length})
                      </summary>
                      <div className="mt-2 space-y-1 max-h-40 overflow-y-auto custom-scrollbar">
                        {r.transcriptSegments.map((seg, i) => (
                          <div key={i} className="flex gap-2 text-xs p-1.5 rounded hover:bg-muted/20 transition-colors border-b border-border/20 last:border-0">
                            <span className="text-primary/70 shrink-0 font-mono bg-primary/10 px-1.5 py-0.5 rounded text-[10px] self-start mt-0.5">
                              {formatTime(seg.start)}–{formatTime(seg.end)}
                            </span>
                            <span className="text-foreground/80 leading-relaxed" dir="auto">{seg.text}</span>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}

                  {/* Add to Timeline Button */}
                  {(r.transcriptSegments?.length ?? 0) > 0 && onAddSubtitles && (
                    <button
                      onClick={() => handleAddToTimeline(r)}
                      className="mt-3 w-full py-2.5 text-xs bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-500 border border-emerald-500/20 rounded-lg transition-colors font-semibold flex justify-center items-center gap-2"
                    >
                      <Plus className="w-4 h-4" /> إدراج كنصوص في التايم لاين
                    </button>
                  )}
                </div>
              )}

              {/* Processing State */}
              {r.transcriptStatus === 'processing' && (
                <div className="border-t border-border/30 px-3 py-2 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground flex items-center gap-1">
                      <RefreshCw className="w-3 h-3 animate-spin text-yellow-400" />
                      AI Processing...
                    </span>
                    <span className="font-semibold text-yellow-300">
                      {pollingProgress[r.uploadId] ?? 0}%
                    </span>
                  </div>
                  <div className="w-full bg-muted/40 rounded-full h-1 overflow-hidden">
                    <div
                      className="h-full bg-yellow-400 rounded-full transition-all duration-500"
                      style={{ width: `${pollingProgress[r.uploadId] ?? 0}%` }}
                    />
                  </div>
                  {(elapsedRef.current[r.uploadId] || 0) > 0 && (
                    <p className="text-[10px] text-muted-foreground/50">
                      {elapsedRef.current[r.uploadId]}s elapsed
                    </p>
                  )}
                </div>
              )}

              {/* Error State */}
              {r.transcriptStatus === 'error' && (
                <div className="border-t border-border/30 px-3 py-2">
                  <p className="text-xs text-red-400">{r.transcriptError || 'Transcription failed'}</p>
                </div>
              )}

              {/* Upload ID */}
              <div className="border-t border-border/20 px-3 py-1.5 flex items-center justify-between">
                <code className="text-[10px] text-muted-foreground/50 truncate max-w-[180px]">{r.uploadId}</code>
                <button onClick={() => copyToClipboard(r.uploadId, 'ID copied!')} className="p-0.5 hover:bg-white/5 rounded">
                  <Copy className="w-2.5 h-2.5 text-muted-foreground/40" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      </div> {/* end scrollable content */}
    </div>
  );
};

export default TranscriptPanel;
