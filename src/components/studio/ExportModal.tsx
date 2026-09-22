'use client';

import React, { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Video,
  Zap,
  Gauge,
  Crown,
  CheckCircle2,
  AlertTriangle,
  Sliders,
  ChevronDown,
  ChevronUp,
  Film,
  Music,
  Clock,
  Sparkles,
} from 'lucide-react';
import { ExportPresetId, DEFAULT_PRESET } from '@/lib/export-presets';

export type ExportResolutionTier = '4k' | '1080p' | '720p' | '480p' | 'native';
export type ExportFpsOption = 24 | 25 | 30 | 50 | 60;
export type ExportQualityProfile = 'fast' | 'balanced' | 'pro';

export interface ExportSettings {
  presetId: ExportPresetId;
  resolution: '480p' | '720p' | '1080p' | 'native';
  format: 'mp4';
  exportEngine?: 'auto' | 'accelerated' | 'compatibility';
  width?: number;
  height?: number;
  fps?: number;
  qualityProfile?: ExportQualityProfile;
  crf?: number;
  videoCodec?: string;
  audioCodec?: string;
  audioBitrate?: string;
}

export interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onExport: (settings: ExportSettings) => void;
  isExporting: boolean;
  nativeDimensions?: { width: number; height: number };
  aspectRatio?: string | number;
  durationSeconds?: number;
  projectName?: string;
  hasMissingAssets?: boolean;
}

export default function ExportModal({
  isOpen,
  onClose,
  onExport,
  isExporting,
  nativeDimensions,
  aspectRatio = '16:9',
  durationSeconds = 10,
  projectName = 'مشروع بدون عنوان',
  hasMissingAssets = false,
}: ExportModalProps) {
  const [exportEngine, setExportEngine] = useState<'auto' | 'accelerated' | 'compatibility'>('auto');
  const [resolutionTier, setResolutionTier] = useState<ExportResolutionTier>('1080p');
  const [selectedFps, setSelectedFps] = useState<ExportFpsOption>(30);
  const [qualityProfile, setQualityProfile] = useState<ExportQualityProfile>('balanced');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [videoCodec, setVideoCodec] = useState('libx264');
  const [audioBitrate, setAudioBitrate] = useState('160k');

  // 1. Parse numeric aspect ratio
  const parsedRatio = useMemo(() => {
    if (typeof aspectRatio === 'number') return aspectRatio;
    const parts = aspectRatio.split(':').map(Number);
    if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1]) && parts[1] !== 0) {
      return parts[0] / parts[1];
    }
    return 16 / 9;
  }, [aspectRatio]);

  // 2. Derive Exact Composition-Aware Dimensions for Each Tier
  const dimensionsMap = useMemo(() => {
    const isPortrait = parsedRatio < 1;

    const computeDims = (baseShortSide: number, baseLongSide: number) => {
      if (isPortrait) {
        // Constrain width to baseShortSide, height = baseShortSide / ratio
        const w = baseShortSide;
        const h = Math.round((baseShortSide / parsedRatio) / 2) * 2;
        return { width: w, height: h };
      } else {
        // Constrain height to baseShortSide, width = baseShortSide * ratio
        const h = baseShortSide;
        const w = Math.round((baseShortSide * parsedRatio) / 2) * 2;
        return { width: w, height: h };
      }
    };

    return {
      '4k': computeDims(2160, 3840),
      '1080p': computeDims(1080, 1920),
      '720p': computeDims(720, 1280),
      '480p': computeDims(480, 854),
      native: nativeDimensions || computeDims(1080, 1920),
    };
  }, [parsedRatio, nativeDimensions]);

  const activeDimensions = dimensionsMap[resolutionTier];

  // 3. Map Quality Profile to Technical Parameters
  const qualityDetails = useMemo(() => {
    switch (qualityProfile) {
      case 'fast':
        return {
          crf: 30,
          presetName: 'ultrafast',
          label: 'سريع (Fast)',
          description: 'أسرع ترميز للمراجعة السريعة بحجم ملف أصغر',
          estimatedMbPerMin: 15,
        };
      case 'pro':
        return {
          crf: 18,
          presetName: 'slow',
          label: 'احترافي (Master)',
          description: 'أعلى دقة نقاء بصري بأعلى جودة معالجة',
          estimatedMbPerMin: 65,
        };
      case 'balanced':
      default:
        return {
          crf: 23,
          presetName: 'veryfast',
          label: 'متوازن (Recommended ⭐)',
          description: 'المعيار الذهبي لجودة النشر على منصات الفيديو وشبكات التواصل',
          estimatedMbPerMin: 30,
        };
    }
  }, [qualityProfile]);

  // 4. Format Duration & Estimated File Size
  const formattedDuration = useMemo(() => {
    const totalSec = Math.max(0, Math.round(durationSeconds));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }, [durationSeconds]);

  const estimatedSizeMb = useMemo(() => {
    const minutes = Math.max(0.1, durationSeconds / 60);
    const est = Math.round(minutes * qualityDetails.estimatedMbPerMin * 10) / 10;
    return est < 1 ? '< 1 MB' : `~${est} MB`;
  }, [durationSeconds, qualityDetails]);

  // 5. Build Preset ID for backward compatibility
  const computedPresetId: ExportPresetId = useMemo(() => {
    const prefix = qualityProfile === 'pro' ? 'pro' : qualityProfile === 'fast' ? 'fast' : 'balanced';
    const suffix = selectedFps === 60 ? '60' : '30';
    return `${prefix}_${suffix}` as ExportPresetId;
  }, [qualityProfile, selectedFps]);

  const handleExportClick = () => {
    onExport({
      presetId: computedPresetId,
      resolution: resolutionTier === '4k' ? '1080p' : resolutionTier,
      format: 'mp4',
      exportEngine,
      width: activeDimensions.width,
      height: activeDimensions.height,
      fps: selectedFps,
      qualityProfile,
      crf: qualityDetails.crf,
      videoCodec,
      audioCodec: 'aac',
      audioBitrate,
    });
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
        {/* Backdrop */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="absolute inset-0 bg-black/80 backdrop-blur-md"
        />

        {/* Modal Window */}
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 15 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          className="bg-zinc-950 border border-zinc-800/90 rounded-2xl shadow-2xl w-full max-w-2xl relative z-10 overflow-hidden flex flex-col max-h-[92vh] text-zinc-100 font-sans"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800/80 bg-zinc-900/60">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-primary/15 border border-primary/25 flex items-center justify-center text-primary shadow-sm">
                <Video className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-zinc-100 flex items-center gap-2">
                  تصدير الفيديو النهائي
                  <span className="text-xs px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-400 font-normal border border-zinc-700/50">
                    WASM Studio Engine
                  </span>
                </h2>
                <p className="text-xs text-zinc-400">
                  {projectName} • {formattedDuration}
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              disabled={isExporting}
              className="p-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/80 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Modal Body */}
          <div className="p-6 space-y-5 overflow-y-auto flex-1 custom-scrollbar">
            {/* Export Engine Selection */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-zinc-400 font-medium">
                <span>محرك المعالجة والتصدير (Export Engine)</span>
                <span className="text-emerald-400 font-mono text-[11px] flex items-center gap-1">
                  <Sparkles className="w-3 h-3" />
                  {exportEngine === 'accelerated'
                    ? 'تسريع عتادي (GPU)'
                    : exportEngine === 'compatibility'
                    ? 'FFmpeg WASM'
                    : 'تلقائي ذكي (Auto)'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[
                  {
                    id: 'auto',
                    label: 'تلقائي ذكي (Auto)',
                    desc: 'المسار الأسرع تلقائياً ⭐',
                    icon: Sparkles,
                  },
                  {
                    id: 'accelerated',
                    label: 'تسريع عتادي',
                    desc: 'WebGPU + WebCodecs ⚡',
                    icon: Zap,
                  },
                  {
                    id: 'compatibility',
                    label: 'توافقية شاملة',
                    desc: 'FFmpeg / WASM 🛡️',
                    icon: Gauge,
                  },
                ].map((engine) => {
                  const Icon = engine.icon;
                  const isSelected = exportEngine === engine.id;
                  return (
                    <button
                      key={engine.id}
                      type="button"
                      onClick={() => setExportEngine(engine.id as any)}
                      className={`p-3 rounded-xl border text-right transition-all flex flex-col justify-between ${
                        isSelected
                          ? 'border-primary bg-primary/10 text-primary shadow-sm shadow-primary/10'
                          : 'border-zinc-800 bg-zinc-900/50 hover:bg-zinc-900 text-zinc-300 hover:border-zinc-700'
                      }`}
                    >
                      <div className="flex items-center justify-between w-full mb-1">
                        <span className="font-semibold text-xs text-zinc-100 block">{engine.label}</span>
                        <Icon className={`w-3.5 h-3.5 ${isSelected ? 'text-primary' : 'text-zinc-400'}`} />
                      </div>
                      <span className="text-[10px] text-zinc-400 block">{engine.desc}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Resolution Selector */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-zinc-400 font-medium">
                <span>أبعاد الدقة (Resolution)</span>
                <span className="text-primary/90 font-mono text-[11px]">
                  {activeDimensions.width} × {activeDimensions.height} px
                </span>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {(
                  [
                    { id: '1080p', label: '1080p (FHD)', desc: 'Full HD' },
                    { id: '720p', label: '720p (HD)', desc: 'HD' },
                    { id: '480p', label: '480p (SD)', desc: 'SD' },
                    { id: '4k', label: '4K (UHD)', desc: 'Ultra HD' },
                  ] as const
                ).map((res) => {
                  const dims = dimensionsMap[res.id];
                  const isSelected = resolutionTier === res.id;
                  return (
                    <button
                      key={res.id}
                      type="button"
                      onClick={() => setResolutionTier(res.id)}
                      className={`p-3 rounded-xl border text-right transition-all flex flex-col justify-between ${
                        isSelected
                          ? 'border-primary bg-primary/10 text-primary shadow-sm shadow-primary/10'
                          : 'border-zinc-800 bg-zinc-900/50 hover:bg-zinc-900 text-zinc-300 hover:border-zinc-700'
                      }`}
                    >
                      <span className="font-semibold text-xs text-zinc-100 block">{res.label}</span>
                      <span className="text-[10px] text-zinc-400 font-mono mt-1 block">
                        {dims.width}×{dims.height}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Frame Rate (FPS) Selector */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-zinc-400 font-medium">
                <span>معدل الإطارات (Frame Rate)</span>
                <span className="text-zinc-400 text-[11px]">{selectedFps} FPS</span>
              </div>
              <div className="grid grid-cols-5 gap-2">
                {([24, 25, 30, 50, 60] as const).map((fps) => {
                  const isSelected = selectedFps === fps;
                  return (
                    <button
                      key={fps}
                      type="button"
                      onClick={() => setSelectedFps(fps)}
                      className={`py-2 px-3 rounded-xl border text-center transition-all ${
                        isSelected
                          ? 'border-primary bg-primary/15 text-primary font-bold'
                          : 'border-zinc-800 bg-zinc-900/50 hover:bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <span className="text-xs block">{fps} FPS</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Quality Preset */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-zinc-400 font-medium">
                <span>جودة وسرعة الترميز (Quality Profile)</span>
                <span className="text-zinc-500 text-[11px]">CRF {qualityDetails.crf}</span>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                {(
                  [
                    { id: 'fast', title: 'سريع', icon: Zap, sub: 'معاينة سريعة' },
                    { id: 'balanced', title: 'متوازن ⭐', icon: Gauge, sub: 'أفضل توازن' },
                    { id: 'pro', title: 'احترافي', icon: Crown, sub: 'أعلى دقة' },
                  ] as const
                ).map((q) => {
                  const isSelected = qualityProfile === q.id;
                  const Icon = q.icon;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setQualityProfile(q.id)}
                      className={`p-3 rounded-xl border text-right transition-all flex items-start gap-2.5 ${
                        isSelected
                          ? 'border-primary bg-primary/10 text-primary shadow-sm'
                          : 'border-zinc-800 bg-zinc-900/50 hover:bg-zinc-900 text-zinc-400 hover:border-zinc-700'
                      }`}
                    >
                      <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${isSelected ? 'text-primary' : 'text-zinc-500'}`} />
                      <div>
                        <span className="font-bold text-xs text-zinc-100 block">{q.title}</span>
                        <span className="text-[10px] text-zinc-400 block mt-0.5">{q.sub}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-zinc-500 px-1">{qualityDetails.description}</p>
            </div>

            {/* Advanced Options Accordion */}
            <div className="border border-zinc-800/80 rounded-xl overflow-hidden bg-zinc-900/30">
              <button
                type="button"
                onClick={() => setShowAdvanced(!showAdvanced)}
                className="w-full flex items-center justify-between px-4 py-2.5 text-xs text-zinc-400 hover:text-zinc-200 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <Sliders className="w-3.5 h-3.5" />
                  <span>إعدادات متقدمة (Advanced Codec & Audio)</span>
                </div>
                {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>

              {showAdvanced && (
                <div className="p-4 border-t border-zinc-800/60 grid grid-cols-2 gap-4 bg-zinc-950/40 text-xs">
                  <div>
                    <label className="text-zinc-400 block mb-1.5 text-[11px]">ترميز الفيديو (Video Codec)</label>
                    <select
                      value={videoCodec}
                      onChange={(e) => setVideoCodec(e.target.value)}
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-200 text-xs focus:outline-none focus:border-primary"
                    >
                      <option value="libx264">H.264 / AVC (Most Compatible)</option>
                      <option value="libvpx-vp9">VP9 (WebM Optimized)</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-zinc-400 block mb-1.5 text-[11px]">جودة الصوت (Audio Bitrate)</label>
                    <select
                      value={audioBitrate}
                      onChange={(e) => setAudioBitrate(e.target.value)}
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-200 text-xs focus:outline-none focus:border-primary"
                    >
                      <option value="128k">128 kbps (Standard)</option>
                      <option value="160k">160 kbps (High Quality)</option>
                      <option value="192k">192 kbps (Studio Quality)</option>
                    </select>
                  </div>
                </div>
              )}
            </div>

            {/* Export Summary Card */}
            <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-3.5 grid grid-cols-4 gap-3 text-center text-xs">
              <div className="space-y-1">
                <span className="text-[10px] text-zinc-500 block">الأبعاد</span>
                <span className="font-mono font-medium text-zinc-200 text-xs">
                  {activeDimensions.width}×{activeDimensions.height}
                </span>
              </div>
              <div className="space-y-1">
                <span className="text-[10px] text-zinc-500 block">الإطارات</span>
                <span className="font-mono font-medium text-zinc-200 text-xs">{selectedFps} FPS</span>
              </div>
              <div className="space-y-1">
                <span className="text-[10px] text-zinc-500 block">المدة</span>
                <span className="font-mono font-medium text-zinc-200 text-xs">{formattedDuration}</span>
              </div>
              <div className="space-y-1">
                <span className="text-[10px] text-zinc-500 block">الحجم التقريبي</span>
                <span className="font-mono font-medium text-primary text-xs">{estimatedSizeMb}</span>
              </div>
            </div>

            {/* Pre-Flight Health Alert */}
            {hasMissingAssets ? (
              <div className="flex items-center gap-2 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>تحذير: يحتوي المشروع على وسائط مفقودة أو غير مكتملة، يرجى مراجعتها قبل التصدير.</span>
              </div>
            ) : (
              <div className="flex items-center gap-2 px-1 text-[11px] text-emerald-400/90">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>تم التحقق من كافة الوسائط والإطارات وجاهزة للتصدير بدقة 100%.</span>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="p-5 border-t border-zinc-800/80 bg-zinc-900/60 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isExporting}
              className="px-5 py-2.5 rounded-xl border border-zinc-800 hover:bg-zinc-800 text-zinc-300 text-xs font-medium transition-colors"
            >
              إلغاء
            </button>

            <button
              type="button"
              onClick={handleExportClick}
              disabled={isExporting || hasMissingAssets}
              className={`px-7 py-2.5 rounded-xl text-xs font-bold transition-all shadow-lg flex items-center gap-2 ${
                isExporting || hasMissingAssets
                  ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                  : 'bg-primary hover:bg-primary/90 text-primary-foreground shadow-primary/20 hover:scale-[1.01]'
              }`}
            >
              <Sparkles className="w-4 h-4" />
              {isExporting ? 'جارٍ تصدير الفيديو...' : 'تصدير الفيديو الآن'}
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
