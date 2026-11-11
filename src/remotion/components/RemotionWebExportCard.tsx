'use client';

/**
 * Muejam Studio — Remotion Web Export Component
 *
 * Provides full UI controls for client-side video rendering using @remotion/web-renderer.
 * Displays:
 * - Pre-flight compatibility status
 * - Export initiation (MP4, H.264, AAC)
 * - Live progress bar, frame indicators, and cancellation
 * - Instant download link once completed
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { MotionGraphicsDocument } from '../../lib/motion-graphics/types';
import {
  RemotionWebRendererService,
  WebExportResult,
} from '../services/RemotionWebRendererService';
import {
  CanRenderMediaOnWebResult,
  RenderMediaOnWebProgress,
} from '@remotion/web-renderer';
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
} from 'lucide-react';

export interface RemotionWebExportCardProps {
  document: MotionGraphicsDocument;
  className?: string;
}

export const RemotionWebExportCard: React.FC<RemotionWebExportCardProps> = ({
  document: doc,
  className = '',
}) => {
  const [compatResult, setCompatResult] = useState<CanRenderMediaOnWebResult | null>(null);
  const [checkingCompat, setCheckingCompat] = useState(false);
  const [isRendering, setIsRendering] = useState(false);
  const [progress, setProgress] = useState<RenderMediaOnWebProgress | null>(null);
  const [exportResult, setExportResult] = useState<WebExportResult | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);

  // Run initial pre-flight compatibility check on mount
  const runCompatibilityCheck = useCallback(async () => {
    setCheckingCompat(true);
    try {
      const res = await RemotionWebRendererService.checkCompatibility({
        width: doc.width || 1920,
        height: doc.height || 1080,
        container: 'mp4',
        videoCodec: 'h264',
        audioCodec: 'aac',
      });
      setCompatResult(res);
    } catch (err: any) {
      console.error('[RemotionWebExportCard] Compatibility check failed:', err);
    } finally {
      setCheckingCompat(false);
    }
  }, [doc.width, doc.height]);

  useEffect(() => {
    runCompatibilityCheck();
  }, [runCompatibilityCheck]);

  // Handle export start
  const handleStartExport = async () => {
    setIsRendering(true);
    setRenderError(null);
    setExportResult(null);
    setProgress(null);

    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    try {
      const res = await RemotionWebRendererService.renderVideo({
        document: doc,
        container: 'mp4',
        videoCodec: 'h264',
        audioCodec: 'aac',
        signal: abortController.signal,
        onProgress: (p) => {
          setProgress(p);
        },
      });
      setExportResult(res);
    } catch (err: any) {
      if (err.name === 'AbortError' || err.message?.includes('aborted')) {
        setRenderError('تم إلغاء عملية الرندر بنجاح.');
      } else {
        setRenderError(err?.message || 'حدث خطأ أثناء رندرة الفيديو.');
      }
    } finally {
      setIsRendering(false);
      abortControllerRef.current = null;
    }
  };

  // Handle cancellation
  const handleCancel = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
  };

  // Handle download
  const handleDownload = () => {
    if (exportResult?.url) {
      RemotionWebRendererService.triggerDownload(
        exportResult.url,
        `muejam-remotion-${doc.id || 'export'}.mp4`
      );
    }
  };

  const percent = Math.round((progress?.progress || 0) * 100);
  const canRender = compatResult?.canRender ?? true;
  const issues = compatResult?.issues || [];

  return (
    <div
      className={`rounded-2xl bg-slate-900/90 border border-slate-800 p-6 flex flex-col gap-5 shadow-xl text-right ${className}`}
      dir="rtl"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
            <Cpu className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <span>رندر الفيديو في المتصفح</span>
              <span className="text-[11px] font-mono font-medium px-2 py-0.5 rounded-full bg-cyan-950/80 text-cyan-300 border border-cyan-800/40">
                @remotion/web-renderer v4.0.542
              </span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              تصدير مباشر بصيغة MP4 (H.264 / AAC) مع دعم فحص التوافق والإلغاء وتتبع التقدم
            </p>
          </div>
        </div>

        {/* Compatibility Badge */}
        <div className="flex items-center gap-2">
          {checkingCompat ? (
            <span className="flex items-center gap-1.5 text-xs text-slate-400 bg-slate-800 px-3 py-1.5 rounded-lg border border-slate-700">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              فحص التوافق...
            </span>
          ) : canRender ? (
            <span className="flex items-center gap-1.5 text-xs text-emerald-400 bg-emerald-950/50 px-3 py-1.5 rounded-lg border border-emerald-800/40 font-medium">
              <CheckCircle2 className="w-4 h-4" />
              المتصفح متوافق (H.264 + AAC)
            </span>
          ) : (
            <span className="flex items-center gap-1.5 text-xs text-amber-400 bg-amber-950/50 px-3 py-1.5 rounded-lg border border-amber-800/40 font-medium">
              <AlertTriangle className="w-4 h-4" />
              هناك ملاحظات على التوافق
            </span>
          )}
        </div>
      </div>

      {/* Advisory Notice */}
      <div className="bg-slate-950/60 rounded-xl p-3 border border-slate-800/80 flex items-start gap-2.5 text-xs text-slate-400">
        <Info className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
        <div className="leading-relaxed">
          <strong className="text-slate-200">تنبيه هندسي للرندر في المتصفح:</strong> الرندر عبر WebCodecs يعمل أحادي الخيط داخل المتصفح وقد يصبح أبطأ في حال تصغير التبويب. يُنصح دائمًا بتجربته على مقاطع قصيرة (5 إلى 15 ثانية) كخطوة أولى قبل المشروعات الكاملة.
        </div>
      </div>

      {/* Issues Display if any */}
      {issues.length > 0 && (
        <div className="space-y-1.5">
          {issues.map((issue, idx) => (
            <div
              key={idx}
              className={`p-2.5 rounded-lg text-xs flex items-center gap-2 ${
                issue.severity === 'error'
                  ? 'bg-rose-950/40 border border-rose-800/50 text-rose-300'
                  : 'bg-amber-950/40 border border-amber-800/50 text-amber-300'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{issue.message}</span>
            </div>
          ))}
        </div>
      )}

      {/* Active Rendering Progress */}
      {isRendering && (
        <div className="p-4 rounded-xl bg-slate-950/90 border border-cyan-800/40 flex flex-col gap-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-cyan-400 font-bold flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
              جارٍ رندرة الإطارات وترميز الفيديو...
            </span>
            <span className="font-mono text-white text-sm font-extrabold">{percent}%</span>
          </div>

          {/* Progress Bar */}
          <div className="w-full h-2.5 bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-cyan-500 to-emerald-400 transition-all duration-150 rounded-full"
              style={{ width: `${percent}%` }}
            />
          </div>

          {/* Detailed Counters */}
          <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono">
            <span>
              إطارات مرمّزة: <strong className="text-white">{progress?.encodedFrames || 0}</strong>
            </span>
            {progress?.renderEstimatedTime ? (
              <span>
                الوقت التقديري المتبقي:{' '}
                <strong className="text-white">
                  {(progress.renderEstimatedTime / 1000).toFixed(1)}s
                </strong>
              </span>
            ) : null}
          </div>
        </div>
      )}

      {/* Render Error */}
      {renderError && !isRendering && (
        <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-800/50 text-xs text-rose-300 flex items-center gap-2">
          <XCircle className="w-4 h-4 shrink-0" />
          <span>{renderError}</span>
        </div>
      )}

      {/* Success Banner */}
      {exportResult && !isRendering && (
        <div className="p-4 rounded-xl bg-emerald-950/40 border border-emerald-800/50 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs text-emerald-300">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            <span>
              اكتمل الرندر بنجاح! ({exportResult.totalFrames} إطار خلال{' '}
              {(exportResult.durationMs / 1000).toFixed(1)} ثانية).
            </span>
          </div>
          <button
            onClick={handleDownload}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors shadow-lg shadow-emerald-600/20"
          >
            <Download className="w-3.5 h-3.5" />
            تحميل ملف MP4
          </button>
        </div>
      )}

      {/* Action Controls */}
      <div className="flex items-center justify-between pt-2">
        <div className="text-xs text-slate-400 flex items-center gap-2">
          <Layers className="w-4 h-4 text-slate-500" />
          <span>الأبعاد: {doc.width || 1920}x{doc.height || 1080} @ {doc.fps || 30} FPS</span>
        </div>

        <div className="flex items-center gap-3">
          {isRendering ? (
            <button
              onClick={handleCancel}
              className="px-5 py-2.5 rounded-xl bg-rose-600/80 hover:bg-rose-500 text-white text-xs font-bold transition-colors flex items-center gap-1.5"
            >
              <XCircle className="w-4 h-4" />
              إلغاء العملية
            </button>
          ) : (
            <button
              onClick={handleStartExport}
              disabled={!canRender}
              className="px-6 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:bg-slate-800 disabled:text-slate-600 text-slate-950 text-xs font-extrabold transition-colors flex items-center gap-2 shadow-lg shadow-cyan-500/20"
            >
              <Sparkles className="w-4 h-4" />
              بدء رندر تجريبي (MP4)
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
