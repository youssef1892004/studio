'use client';

/**
 * Muejam Studio — Remotion Web Export Component (Phase 2 POC)
 *
 * Provides complete UI controls for client-side video rendering using @remotion/web-renderer.
 * Displays:
 * - Pre-flight WebCodecs and browser hardware compatibility status
 * - Document & Project Compatibility Analyzer report (visuals, audio, typography, warnings)
 * - Timeline audio synchronization breakdown (Voiceover, Background Music, SFX)
 * - Real-time progress bar (Phase, percentage, encoded frames, ETA)
 * - Notice reminding users to keep the tab active for maximum render throughput
 * - Cancellation with immediate resource cleanup
 * - Instant in-browser preview and download link
 * - Direct fallback to Native FFmpeg Export when incompatible
 */

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import toast from 'react-hot-toast';
import { MotionGraphicsDocument } from '../../lib/motion-graphics/types';
import { TimelineItem } from '../../lib/types';
import {
  BrowserRenderService,
  BrowserRenderProgress,
  BrowserRenderResult,
} from '../../lib/remotion/browser-render.service';
import {
  BrowserRenderCompatibilityAnalyzer,
  CompatibilityAnalysisResult,
} from '../browser-render-compatibility';
import {
  Download,
  Play,
  XCircle,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Cpu,
  Layers,
  Sparkles,
  Info,
  Mic,
  Music,
  Video,
  FileCheck,
  ShieldAlert,
} from 'lucide-react';

const EMPTY_TIMELINE_ITEMS: TimelineItem[] = [];

export interface RemotionWebExportCardProps {
  document?: MotionGraphicsDocument;
  timelineItems?: TimelineItem[];
  title?: string;
  className?: string;
}

export const RemotionWebExportCard: React.FC<RemotionWebExportCardProps> = ({
  document: doc,
  timelineItems = EMPTY_TIMELINE_ITEMS,
  title = 'Muejam Browser Render',
  className = '',
}) => {
  const [browserCompat, setBrowserCompat] = useState<{
    canRender: boolean;
    issues: Array<{ message: string; severity: string }>;
    videoCodec: string | null;
    audioCodec: string | null;
  } | null>(null);

  const [projectCompat, setProjectCompat] = useState<CompatibilityAnalysisResult | null>(null);
  const [probedAssets, setProbedAssets] = useState<Array<{
    url: string;
    accessible: boolean;
    supportsRange: boolean;
    isProxied: boolean;
    status: number;
    error?: string;
  }>>([]);
  const [checkingCompat, setCheckingCompat] = useState(false);
  const [isRendering, setIsRendering] = useState(false);
  const [progress, setProgress] = useState<BrowserRenderProgress | null>(null);
  const [exportResult, setExportResult] = useState<BrowserRenderResult | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [preflightError, setPreflightError] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const runningPreflightFingerprintRef = useRef<string | null>(null);
  const completedPreflightFingerprintRef = useRef<string | null>(null);
  const preflightAbortControllerRef = useRef<AbortController | null>(null);

  const width = doc?.width || 1920;
  const height = doc?.height || 1080;
  const fps = doc?.fps || 30;
  const duration = doc?.duration || 10;

  // Cleanup active export on component unmount to prevent background resource leaks
  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, []);

  // Compute a comprehensive, deterministic fingerprint of the project inputs
  const preflightFingerprint = useMemo(() => {
    const docId = doc?.id || 'no-doc';
    const bgMedia = doc?.backgroundMediaUrl || '';
    const bgColor = doc?.backgroundColor || '';
    const elementsSummary = (doc?.elements || [])
      .map((el) => {
        const elUrl = el.url || (el as any).mediaUrl || (el as any).src || (el.type === 'image' || el.type === 'video' ? el.content : '') || '';
        const elText = el.type === 'text' ? (el.content || '') : '';
        const elBf = (el as any).style?.backdropFilter ? 'bf' : '';
        return `${el.id}:${el.type}:${elUrl}:${elText}:${elBf}`;
      })
      .join(';');
    const itemsSummary = (timelineItems || [])
      .map((it) => {
        const itUrl = it.url || it.audioUrl || (it.type === 'image' || it.type === 'video' || it.type === 'audio' || it.type === 'voice' || it.type === 'music' || it.type === 'sfx' ? it.content : '') || '';
        const itText = it.type === 'text' || it.type === 'subtitle' ? (it.content || '') : '';
        return `${it.id}:${it.type}:${it.start}:${it.duration}:${itUrl}:${itText}:${it.volume ?? 1}:${it.isMuted ? 1 : 0}`;
      })
      .join(';');
    return `${docId}|${bgMedia}|${bgColor}|${width}x${height}@${fps}|${duration}|d[${elementsSummary}]|t[${itemsSummary}]`;
  }, [doc?.id, doc?.backgroundMediaUrl, doc?.backgroundColor, doc?.elements, timelineItems, width, height, fps, duration]);

  // Execute pre-flight compatibility and CORS probes idempotently
  useEffect(() => {
    // Prevent duplicate preflight if already completed or actively in-flight for this exact fingerprint
    if (
      preflightFingerprint === completedPreflightFingerprintRef.current ||
      preflightFingerprint === runningPreflightFingerprintRef.current
    ) {
      return;
    }

    // Cancel any obsolete in-flight preflight
    if (preflightAbortControllerRef.current) {
      preflightAbortControllerRef.current.abort();
    }

    const abortController = new AbortController();
    preflightAbortControllerRef.current = abortController;
    runningPreflightFingerprintRef.current = preflightFingerprint;

    let isMounted = true;
    setCheckingCompat(true);
    setPreflightError(null);

    async function executePreflight() {
      try {
        const bRes = await BrowserRenderService.checkBrowserCapabilities({
          width,
          height,
          container: 'mp4',
          videoCodec: 'h264',
          audioCodec: 'aac',
        });

        if (abortController.signal.aborted || !isMounted) return;

        const pRes = BrowserRenderService.analyzeCompatibility({
          timelineItems,
          motionDoc: doc,
          settings: { width, height, fps, duration },
        });

        if (abortController.signal.aborted || !isMounted) return;

        // Probe active media assets for CORS and Range request validity
        const urlsToProbe = new Set<string>();
        for (const item of timelineItems) {
          const u = item.url || item.audioUrl || (item.type === 'image' || item.type === 'video' || item.type === 'audio' || item.type === 'voice' || item.type === 'music' || item.type === 'sfx' ? item.content : null);
          if (u && typeof u === 'string' && u.length > 2) urlsToProbe.add(u);
        }
        if (doc?.backgroundMediaUrl) {
          urlsToProbe.add(doc.backgroundMediaUrl);
        }
        if (doc?.elements) {
          for (const el of doc.elements) {
            const u = el.url || (el as any).mediaUrl || (el as any).src || (el.type === 'image' || el.type === 'video' ? el.content : null);
            if (u && typeof u === 'string' && u.length > 2) urlsToProbe.add(u);
          }
        }
        if (urlsToProbe.size === 0) urlsToProbe.add('/feature.png');

        const probeResults = await Promise.all(
          Array.from(urlsToProbe).slice(0, 5).map(async (u) => {
            const res = await BrowserRenderCompatibilityAnalyzer.probeAssetAccessibility(u);
            return { url: u, ...res };
          })
        );

        if (abortController.signal.aborted || !isMounted) return;

        setBrowserCompat(bRes);
        setProjectCompat(pRes);
        setProbedAssets(probeResults);
        completedPreflightFingerprintRef.current = preflightFingerprint;
      } catch (err: any) {
        if (!abortController.signal.aborted && isMounted) {
          console.error('[RemotionWebExportCard] Preflight check failed:', err);
          setPreflightError(err?.message || 'فشل فحص التوافق المسبق');
        }
      } finally {
        if (!abortController.signal.aborted && isMounted) {
          runningPreflightFingerprintRef.current = null;
          setCheckingCompat(false);
        }
      }
    }

    executePreflight();

    return () => {
      isMounted = false;
      abortController.abort();
      if (runningPreflightFingerprintRef.current === preflightFingerprint) {
        runningPreflightFingerprintRef.current = null;
      }
    };
  }, [preflightFingerprint, doc, timelineItems, width, height, fps, duration]);

  // Handle export start
  const handleStartExport = async () => {
    // 1. Prevent duplicate invocations
    if (isRendering) return;

    if (!canRender) {
      toast.error('لا يمكن التصدير في المتصفح لوجود عناصر غير متوافقة.');
      return;
    }

    if (checkingCompat) {
      toast('جاري استكمال فحص التوافق...', { icon: '⏳' });
      return;
    }

    // 2. Set immediate loading feedback before async tasks start
    setIsRendering(true);
    setRenderError(null);
    setExportResult(null);
    setProgress({
      phase: 'preparing',
      renderedFrames: 0,
      encodedFrames: 0,
      totalFrames: Math.round((duration || 10) * (fps || 30)),
      progress: 0,
      percent: 0,
      renderEstimatedTime: 0,
    });

    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    console.log('[RemotionExport] Starting client-side export...');

    try {
      const res = await BrowserRenderService.renderProjectToMp4({
        timelineItems,
        motionDoc: doc,
        title,
        settings: { width, height, fps, duration },
        signal: abortController.signal,
        onProgress: (p) => {
          setProgress(p);
        },
      });

      console.log('[RemotionExport] Render succeeded, size:', res.fileSizeBytes, 'bytes');
      setExportResult(res);

      // 3. Automatically trigger MP4 download
      const safeFilename = `${(title || 'muejam-render').replace(/[^a-zA-Z0-9_\u0600-\u06FF-]/g, '_')}.mp4`;
      try {
        BrowserRenderService.triggerDownload(res.blob, safeFilename);
        toast.success('تم تصدير الفيديو بنجاح! بدأ التحميل تلقائياً.');
      } catch (dlErr) {
        console.error('[RemotionExport] Automatic download trigger failed:', dlErr);
        toast.success('تم تصدير الفيديو بنجاح! اضغط على زر التحميل لحفظ الملف.');
      }
    } catch (err: any) {
      console.error('[RemotionExport] Export encountered error:', err);
      if (abortController.signal.aborted) {
        const cancelMsg = 'تم إلغاء عملية الرندرة بناءً على طلبك.';
        setRenderError(cancelMsg);
        toast(cancelMsg, { icon: 'ℹ️' });
      } else {
        const errorMsg = err?.message || 'فشلت عملية الرندرة داخل المتصفح.';
        setRenderError(errorMsg);
        toast.error(`فشل التصدير: ${errorMsg}`);
      }
    } finally {
      setIsRendering(false);
      abortControllerRef.current = null;
    }
  };

  // Handle export cancellation
  const handleCancel = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
  };

  const percent = progress?.percent ?? 0;
  const canRender = browserCompat?.canRender && (projectCompat ? projectCompat.canRenderInBrowser : true);

  return (
    <div
      className={`p-6 rounded-2xl bg-slate-900/90 border border-slate-800 shadow-xl flex flex-col gap-6 text-white ${className}`}
      dir="rtl"
    >
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <div className="flex items-center gap-2 text-cyan-400 font-semibold text-sm mb-1">
            <Sparkles className="w-4 h-4" />
            <span>Remotion Phase 2: Client-Side MP4 Export</span>
          </div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            رندرة وتصدير الفيديو مباشرة داخل المتصفح (@remotion/web-renderer)
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            تصدير الفيديو بصيغة MP4 (H.264 / AAC) محلياً عبر WebCodecs دون الحاجة إلى خادم رندرة سحابي.
          </p>
        </div>

        {/* Engine Status Badges */}
        <div className="flex items-center gap-2 flex-wrap">
          {checkingCompat ? (
            <span className="flex items-center gap-1.5 px-3 py-1 bg-slate-800 text-slate-300 text-xs rounded-full">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
              جاري فحص التوافق...
            </span>
          ) : browserCompat?.canRender ? (
            <span className="flex items-center gap-1.5 px-3 py-1 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-xs rounded-full font-medium">
              <CheckCircle2 className="w-3.5 h-3.5" />
              WebCodecs متاح ({browserCompat.videoCodec?.toUpperCase()} / {browserCompat.audioCodec?.toUpperCase()})
            </span>
          ) : (
            <span className="flex items-center gap-1.5 px-3 py-1 bg-red-500/10 text-red-400 border border-red-500/20 text-xs rounded-full font-medium">
              <AlertTriangle className="w-3.5 h-3.5" />
              WebCodecs غير مدعوم
            </span>
          )}

          <span className="px-3 py-1 bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 text-xs rounded-full font-mono">
            {width}x{height} @ {fps}fps
          </span>
        </div>
      </div>

      {/* Project & Media Inspector Breakdown */}
      {projectCompat && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800/60 flex items-center gap-2.5">
            <Video className="w-4 h-4 text-cyan-400" />
            <div>
              <div className="text-slate-400 font-medium">المسارات المرئية</div>
              <div className="text-white font-semibold mt-0.5">
                {projectCompat.stats.videoClips + projectCompat.stats.imageClips + projectCompat.stats.textClips} مقاطع
              </div>
            </div>
          </div>

          <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800/60 flex items-center gap-2.5">
            <Mic className="w-4 h-4 text-emerald-400" />
            <div>
              <div className="text-slate-400 font-medium">التعليق الصوتي</div>
              <div className="text-white font-semibold mt-0.5">
                {projectCompat.stats.hasVoiceover ? 'متزامن (ElevenLabs)' : 'لا يوجد صوت'}
              </div>
            </div>
          </div>

          <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800/60 flex items-center gap-2.5">
            <Music className="w-4 h-4 text-purple-400" />
            <div>
              <div className="text-slate-400 font-medium">الموسيقى والمؤثرات</div>
              <div className="text-white font-semibold mt-0.5">
                {projectCompat.stats.hasBackgroundMusic ? 'موسيقى خلفية' : 'مؤثرات فقط'}
              </div>
            </div>
          </div>

          <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800/60 flex items-center gap-2.5">
            <FileCheck className="w-4 h-4 text-amber-400" />
            <div>
              <div className="text-slate-400 font-medium">مدة المشروع</div>
              <div className="text-white font-semibold mt-0.5">
                {projectCompat.stats.estimatedDurationSec.toFixed(1)} ثانية
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Real Wasabi & Media CORS Diagnostics */}
      {probedAssets.length > 0 && (
        <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800 text-xs flex flex-col gap-2">
          <div className="font-semibold text-slate-300 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-cyan-400">
              <FileCheck className="w-3.5 h-3.5" />
              فحص وصول أصول الوسائط وسياسة CORS (Wasabi & Storage):
            </span>
            <span className="text-[11px] text-slate-400">
              {probedAssets.filter((a) => a.accessible).length}/{probedAssets.length} وسائط مؤكدة
            </span>
          </div>
          <div className="flex flex-col gap-1.5">
            {probedAssets.map((p, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-900/80 border border-slate-800/80 text-[11px] font-mono"
              >
                <div className="flex items-center gap-2 truncate max-w-[65%]">
                  {p.accessible ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  )}
                  <span className="truncate text-slate-300" title={p.url}>
                    {p.url.split('?')[0].split('/').slice(-2).join('/') || p.url}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {p.isProxied && (
                    <span className="px-1.5 py-0.5 rounded bg-cyan-950 text-cyan-400 border border-cyan-800/50 text-[10px]">
                      Proxied (Safe)
                    </span>
                  )}
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] ${
                      p.accessible
                        ? 'bg-emerald-950 text-emerald-400 border border-emerald-800/50'
                        : 'bg-red-950 text-red-400 border border-red-800/50'
                    }`}
                  >
                    {p.accessible ? (p.supportsRange ? 'CORS / Range 206 OK' : 'CORS 200 OK') : 'Blocked / Offline'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Compatibility Notice / Warning List */}
      {projectCompat && projectCompat.issues.length > 0 && (
        <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 flex flex-col gap-2.5 text-xs">
          <div className="font-semibold text-slate-300 flex items-center gap-2">
            <Info className="w-4 h-4 text-cyan-400" />
            <span>تقرير توافق المستند والعناصر البصرية (Compatibility Analyzer):</span>
          </div>
          <div className="flex flex-col gap-1.5 max-h-36 overflow-y-auto pl-1">
            {projectCompat.issues.map((issue) => (
              <div
                key={issue.id}
                className={`p-2 rounded-lg flex items-start gap-2 ${
                  issue.severity === 'fatal'
                    ? 'bg-red-950/40 border border-red-800/40 text-red-200'
                    : issue.severity === 'warning'
                    ? 'bg-amber-950/30 border border-amber-800/40 text-amber-200'
                    : 'bg-slate-900 border border-slate-800 text-slate-300'
                }`}
              >
                {issue.severity === 'fatal' ? (
                  <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                ) : issue.severity === 'warning' ? (
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                )}
                <div>
                  <span className="font-semibold">{issue.feature}: </span>
                  <span>{issue.messageAr}</span>
                  {issue.recommendedAction && (
                    <span className="block text-[11px] opacity-80 mt-0.5">إجراء: {issue.recommendedAction}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Active Rendering Progress */}
      {isRendering && (
        <div className="p-5 rounded-xl bg-slate-950 border border-cyan-900/50 flex flex-col gap-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-cyan-300 flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
              <span>
                المرحلة:{' '}
                {!progress || progress.phase === 'preparing'
                  ? 'جاري تجهيز المشروع والمحرك...'
                  : progress.phase === 'checking_compat'
                  ? 'فحص توافق الوسائط والمؤثرات...'
                  : progress.phase === 'rendering'
                  ? 'جاري رسم وتشفير الإطارات'
                  : 'جاري إنهاء وتجميع ملف MP4...'}
              </span>
            </span>
            <span className="font-mono text-cyan-400 font-bold text-sm">{percent}%</span>
          </div>

          {/* Progress bar */}
          <div className="w-full h-3 bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-cyan-500 to-blue-600 transition-all duration-200 rounded-full"
              style={{ width: `${Math.max(percent, !progress || progress.phase === 'preparing' ? 5 : 0)}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono">
            <span>
              الإطارات المشفرة: {progress?.encodedFrames ?? 0} / {progress?.totalFrames ?? Math.round((duration || 10) * (fps || 30))}
            </span>
            {progress && progress.renderEstimatedTime > 0 && (
              <span>الوقت المتبقي التقريبي: {Math.round(progress.renderEstimatedTime)} ثانية</span>
            )}
          </div>

          {/* Background tab warning */}
          <div className="p-2.5 rounded-lg bg-cyan-950/30 border border-cyan-800/30 text-[11px] text-cyan-200 flex items-center gap-2">
            <Info className="w-4 h-4 text-cyan-400 shrink-0" />
            <span>نصيحة: إبقاء هذا التبويب نشطاً وفي الواجهة يضمن أقصى سرعة لرندرة WebCodecs داخل المتصفح.</span>
          </div>
        </div>
      )}

      {/* Errors */}
      {(renderError || preflightError) && (
        <div className="p-4 rounded-xl bg-red-950/50 border border-red-800/60 text-red-300 text-xs flex items-center gap-2">
          <XCircle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{renderError || preflightError}</span>
        </div>
      )}

      {/* Completed State */}
      {exportResult && (
        <div className="p-5 rounded-xl bg-emerald-950/40 border border-emerald-800/60 flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0" />
            <div>
              <div className="font-bold text-sm text-white">اكتمل التصدير بنجاح داخل المتصفح!</div>
              <div className="text-xs text-emerald-300 mt-0.5">
                الحجم: {(exportResult.fileSizeBytes / (1024 * 1024)).toFixed(2)} MB | الإطارات: {exportResult.totalFrames} | استغرق: {(exportResult.durationMs / 1000).toFixed(1)} ثانية
              </div>
            </div>
          </div>

          <button
            onClick={() => BrowserRenderService.triggerDownload(exportResult.blob, `${title || 'muejam-render'}.mp4`)}
            className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-2 shadow-lg shadow-emerald-950/50"
          >
            <Download className="w-4 h-4" />
            تحميل ملف MP4
          </button>
        </div>
      )}

      {/* Action Buttons */}
      <div className="flex items-center justify-between gap-4 pt-2">
        <div className="text-xs text-slate-400">
          محرك التصدير: <span className="text-slate-200 font-mono">renderMediaOnWeb()</span> (WebCodecs + Mediabunny)
        </div>

        <div className="flex items-center gap-3">
          {isRendering ? (
            <>
              <button
                type="button"
                disabled
                className="px-6 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 bg-slate-800 text-slate-300 border border-slate-700 cursor-wait shadow-lg"
              >
                <Loader2 className="w-4 h-4 animate-spin text-cyan-400 shrink-0" />
                <span>
                  {!progress || progress.phase === 'preparing' || progress.phase === 'checking_compat'
                    ? 'جاري تجهيز التصدير...'
                    : progress.phase === 'rendering'
                    ? `جاري رندرة وتشفير الإطارات (${percent}%)`
                    : progress.phase === 'finalizing'
                    ? 'جاري إنهاء وتجميع ملف MP4...'
                    : 'جاري التصدير...'}
                </span>
              </button>
              <button
                type="button"
                onClick={handleCancel}
                className="px-4 py-2.5 bg-red-950/80 hover:bg-red-900 text-red-200 border border-red-800/50 rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer shadow-md"
              >
                <XCircle className="w-4 h-4 text-red-400 shrink-0" />
                <span>إلغاء التصدير</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleStartExport}
              disabled={!canRender || checkingCompat}
              className={`px-6 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shadow-lg ${
                checkingCompat
                  ? 'bg-slate-800 text-slate-400 cursor-wait border border-slate-700'
                  : canRender
                  ? 'bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white shadow-cyan-950/50 cursor-pointer active:scale-95'
                  : 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700'
              }`}
            >
              {checkingCompat ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-cyan-400 shrink-0" />
                  <span>جاري فحص التوافق...</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current shrink-0" />
                  <span>تصدير MP4 في المتصفح (Render with Remotion)</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
