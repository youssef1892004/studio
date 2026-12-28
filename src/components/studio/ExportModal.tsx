'use client';

import React, { useState, useMemo, useEffect } from 'react';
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
  Clock,
  Sparkles,
  Download,
  RotateCcw,
  Film,
  Check,
  Share2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { ExportPresetId } from '@/lib/export-presets';
import { useVideoThumbnail } from './hooks/useVideoThumbnail';
import { YouTubePublishDialog } from './youtube/YouTubePublishDialog';

export type ExportResolutionTier = '720p' | '1080p' | '2k' | '4k';
export type ExportFpsOption = 24 | 25 | 30 | 50 | 60;
export type ExportQualityProfile = 'fast' | 'balanced' | 'pro';

export interface ExportSettings {
  presetId: ExportPresetId;
  resolution: '720p' | '1080p' | '2k' | '4k' | '480p' | 'native';
  format: 'mp4';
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
  exportStage?: 'config' | 'exporting' | 'completed' | 'failed';
  exportProgress?: number;
  exportStageMessage?: string;
  exportError?: string | null;
  completedBlob?: Blob | null;
  completedFileName?: string;
  elapsedSeconds?: number;
  estimatedRemainingSeconds?: number | null;
  onResetState?: () => void;
  onCancelExport?: () => void;
  nativeDimensions?: { width: number; height: number };
  aspectRatio?: string | number;
  durationSeconds?: number;
  projectName?: string;
  hasMissingAssets?: boolean;
  primaryMediaUrl?: string;
  onOpenThumbnailStudio?: () => void;
  projectId?: string;
}

function YouTubeIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
    </svg>
  );
}

function TikTokIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.24 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"/>
    </svg>
  );
}

export default function ExportModal({
  isOpen,
  onClose,
  onExport,
  isExporting,
  exportStage = 'config',
  exportProgress = 0,
  exportStageMessage = '',
  exportError = null,
  completedBlob = null,
  completedFileName = '',
  elapsedSeconds = 0,
  estimatedRemainingSeconds = null,
  onResetState,
  onCancelExport,
  nativeDimensions,
  aspectRatio = '16:9',
  durationSeconds = 10,
  projectName = 'مشروع بدون عنوان',
  hasMissingAssets = false,
  primaryMediaUrl,
  onOpenThumbnailStudio,
  projectId,
}: ExportModalProps) {
  const [resolutionTier, setResolutionTier] = useState<ExportResolutionTier>('1080p');
  const [selectedFps, setSelectedFps] = useState<ExportFpsOption>(30);
  const [qualityProfile, setQualityProfile] = useState<ExportQualityProfile>('balanced');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [videoCodec, setVideoCodec] = useState('libx264');
  const [audioBitrate, setAudioBitrate] = useState('160k');
  const [isYouTubePublishOpen, setIsYouTubePublishOpen] = useState(false);

  // Detect OAuth redirect return and feedback
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('youtube_connected') === 'true') {
      const channelTitle = params.get('channel_title');
      toast.success(
        channelTitle ? `تم ربط قناة YouTube (${channelTitle}) بنجاح!` : 'تم ربط قناة YouTube بنجاح!'
      );
      params.delete('youtube_connected');
      params.delete('channel_id');
      params.delete('channel_title');
      const newQuery = params.toString() ? `?${params.toString()}` : '';
      window.history.replaceState(null, '', `${window.location.pathname}${newQuery}`);

      if (completedBlob) {
        setIsYouTubePublishOpen(true);
      }
    } else if (params.get('youtube_error')) {
      const err = params.get('youtube_error');
      const msg =
        err === 'cancelled'
          ? 'تم إلغاء عملية ربط YouTube'
          : err === 'access_denied'
          ? 'تم رفض صلاحيات الوصول إلى YouTube'
          : 'تعذر إتمام ربط حساب YouTube';
      toast.error(msg);
      params.delete('youtube_error');
      const newQuery = params.toString() ? `?${params.toString()}` : '';
      window.history.replaceState(null, '', `${window.location.pathname}${newQuery}`);
    }
  }, [completedBlob]);

  // Video Thumbnail Extraction
  const generatedThumbnail = useVideoThumbnail(primaryMediaUrl, 0);
  const isImageFile = primaryMediaUrl && /\.(png|jpe?g|webp|gif|svg)($|\?)/i.test(primaryMediaUrl);
  const resolvedThumbnailUrl = isImageFile ? primaryMediaUrl : (generatedThumbnail || primaryMediaUrl);

  // 1. Parse numeric aspect ratio
  const parsedRatio = useMemo(() => {
    if (typeof aspectRatio === 'number') return aspectRatio;
    const parts = aspectRatio.split(':').map(Number);
    if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1]) && parts[1] !== 0) {
      return parts[0] / parts[1];
    }
    return 16 / 9;
  }, [aspectRatio]);

  // 2. Derive Exact Composition-Aware Dimensions for 720p, 1080p, and 2K
  const dimensionsMap = useMemo(() => {
    const isPortrait = parsedRatio < 1;

    const computeDims = (baseShortSide: number) => {
      if (isPortrait) {
        const w = baseShortSide;
        const h = Math.round((baseShortSide / parsedRatio) / 2) * 2;
        return { width: w, height: h };
      } else {
        const h = baseShortSide;
        const w = Math.round((baseShortSide * parsedRatio) / 2) * 2;
        return { width: w, height: h };
      }
    };

    return {
      '720p': computeDims(720),
      '1080p': computeDims(1080),
      '2k': computeDims(1440),
      '4k': computeDims(2160),
    };
  }, [parsedRatio]);

  const activeDimensions = dimensionsMap[resolutionTier];

  // 3. Map Quality Profile to Technical Parameters (VBR perceptual calibration)
  const qualityDetails = useMemo(() => {
    switch (qualityProfile) {
      case 'fast':
        return {
          crf: 30,
          presetName: 'ultrafast',
          label: 'سريع (Fast)',
          description: 'أسرع ترميز وأصغر حجم للمراجعة السريعة',
          estimatedMbPerMin: 16,
        };
      case 'pro':
        return {
          crf: 18,
          presetName: 'slow',
          label: 'احترافي (Master)',
          description: 'أعلى نقاء بصري بضغط VBR ذكي يقلل الحجم بدون فقدان الجودة',
          estimatedMbPerMin: 48,
        };
      case 'balanced':
      default:
        return {
          crf: 23,
          presetName: 'veryfast',
          label: 'متوازن (Recommended ⭐)',
          description: 'المعيار الذهبي لجودة النشر وحجم مثالي على يوتيوب وشبكات التواصل',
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

  const formatSeconds = (totalSec: number) => {
    const s = Math.max(0, Math.floor(totalSec));
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const estimatedSizeMb = useMemo(() => {
    const minutes = Math.max(0.05, durationSeconds / 60);
    const areaRatio = (activeDimensions.width * activeDimensions.height) / (1920 * 1080);
    const resScale = Math.max(0.45, Math.min(3.5, Math.pow(areaRatio, 0.78)));
    const fpsScale = selectedFps > 45 ? 1.25 : 1.0;
    const codecScale = videoCodec === 'hevc' ? 0.62 : 1.0;
    const est = Math.round(minutes * qualityDetails.estimatedMbPerMin * resScale * fpsScale * codecScale * 10) / 10;
    return est < 1 ? '< 1 MB' : `~${est} MB`;
  }, [durationSeconds, qualityDetails, activeDimensions, selectedFps, videoCodec]);

  // 5. Build Preset ID for backward compatibility
  const computedPresetId: ExportPresetId = useMemo(() => {
    const prefix = qualityProfile === 'pro' ? 'pro' : qualityProfile === 'fast' ? 'fast' : 'balanced';
    const suffix = selectedFps >= 50 ? '60' : '30';
    return `${prefix}_${suffix}` as ExportPresetId;
  }, [qualityProfile, selectedFps]);

  const handleExportClick = () => {
    onExport({
      presetId: computedPresetId,
      resolution: resolutionTier,
      format: 'mp4',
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

  const handlePlatformClick = (platformName: string) => {
    if (platformName === 'YouTube') {
      if (completedBlob || exportStage === 'completed') {
        setIsYouTubePublishOpen(true);
        return;
      }
      setResolutionTier('1080p');
      setSelectedFps(30);
      setQualityProfile('pro');
      setVideoCodec('libx264');
      setAudioBitrate('192k');
      toast.success('تم تفعيل إعدادات YouTube المُثلى (1080p Pro H.264). اضغط "بدء تصدير الفيديو"، ثم ستتمكن من النشر بنقرة واحدة!', {
        icon: '🎬',
        duration: 4000,
      });
      return;
    }

    toast(`ستتوفر هذه الميزة قريبًا (${platformName})`, {
      icon: '✨',
      style: {
        background: '#18181b',
        color: '#f4f4f5',
        border: '1px solid #27272a',
        borderRadius: '12px',
        fontSize: '13px',
      },
    });
  };

  const handleDownloadCompleted = () => {
    if (completedBlob) {
      const url = URL.createObjectURL(completedBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = completedFileName || `${projectName || 'video'}.mp4`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }
  };

  const handleModalClose = () => {
    if (isExporting) return;
    if (onResetState) onResetState();
    onClose();
  };

  if (!isOpen) return null;

  // SVG Circular Progress Ring metrics
  // Container: 176x176, Center: 88, 88, Radius: 80
  const ringRadius = 80;
  const ringCircumference = 2 * Math.PI * ringRadius; // ~502.65
  const safeProgress = Math.min(100, Math.max(0, exportProgress));
  const strokeDashoffset = ringCircumference - (safeProgress / 100) * ringCircumference;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[100] flex items-center justify-center p-4" dir="rtl">
        {/* Backdrop */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={handleModalClose}
          className="absolute inset-0 bg-black/80 backdrop-blur-md"
        />

        {/* Modal Dialog Window */}
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 12 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          className="bg-[#0d1016] border border-white/10 rounded-2xl shadow-[0_32px_80px_rgba(0,0,0,0.75)] w-full max-w-3xl relative z-10 overflow-hidden flex flex-col max-h-[92vh] text-zinc-100 font-sans"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-white/8 bg-[#12161f]">
            <div className="flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-400 shadow-inner shrink-0">
                <Video className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2 leading-tight">
                  {exportStage === 'exporting'
                    ? 'جارٍ تصدير الفيديو'
                    : exportStage === 'completed'
                    ? 'تم تصدير الفيديو بنجاح'
                    : exportStage === 'failed'
                    ? 'تعذر تصدير الفيديو'
                    : 'تصدير الفيديو النهائي'}
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  {exportStage === 'exporting' ? (
                    <>
                      <span>{projectName}</span>
                      <span className="mx-1.5 text-zinc-600">•</span>
                      <span dir="ltr" className="font-mono inline-block text-zinc-300">
                        {activeDimensions.width} × {activeDimensions.height} px • {selectedFps} FPS
                      </span>
                    </>
                  ) : exportStage === 'completed'
                    ? `${projectName} • جاهز للتحميل والمشاركة`
                    : exportStage === 'failed'
                    ? 'حدث خطأ أثناء معالجة المشروع، يرجى إعادة المحاولة'
                    : 'اختر الدقة ومعدل الإطارات والجودة لتصدير ملف MP4 جاهز للنشر'}
                </p>
              </div>
            </div>

            {exportStage === 'exporting' ? (
              <div className="px-3 py-1.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-400/35 text-xs font-semibold flex items-center gap-1.5 animate-pulse">
                <span className="w-2 h-2 rounded-full bg-sky-400" />
                جارٍ التصدير
              </div>
            ) : (
              <button
                type="button"
                onClick={handleModalClose}
                disabled={isExporting}
                className="p-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/80 transition-colors"
                title="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* VIEW 1: CONFIGURATION STATE */}
          {exportStage === 'config' && (
            <>
              <div className="p-6 space-y-5 overflow-y-auto flex-1 custom-scrollbar">
                {/* 1. Resolution Selection (Spacious 2x2 Grid — Zero Overlap) */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-zinc-200">أبعاد الدقة (Resolution)</span>
                    <span
                      dir="ltr"
                      className="text-sky-400 font-mono text-[11px] font-semibold bg-sky-500/10 border border-sky-400/20 px-2 py-0.5 rounded-md"
                    >
                      {activeDimensions.width} × {activeDimensions.height} px
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {(
                      [
                        {
                          id: '720p',
                          name: '720p HD',
                          desc: 'ملف خفيف وأسرع تصدير للمشاركة السريعة',
                          isDefault: false,
                        },
                        {
                          id: '1080p',
                          name: '1080p Full HD',
                          desc: 'الخيار المثالي والمتوازن ليوتيوب والسوشيال',
                          isDefault: true,
                        },
                        {
                          id: '2k',
                          name: '2K QHD',
                          desc: 'وضوح عالي جداً للشاشات الكبيرة',
                          isDefault: false,
                        },
                        {
                          id: '4k',
                          name: '4K UHD',
                          desc: 'أقصى دقة احترافية (يُنصح بكارت شاشة قوي)',
                          isDefault: false,
                        },
                      ] as const
                    ).map((card) => {
                      const dims = dimensionsMap[card.id];
                      const isSelected = resolutionTier === card.id;
                      return (
                        <button
                          key={card.id}
                          type="button"
                          onClick={() => setResolutionTier(card.id)}
                          className={`p-3.5 rounded-xl border text-right transition-all flex items-start justify-between gap-3 group ${
                            isSelected
                              ? 'border-sky-400/80 bg-sky-500/10 shadow-[0_0_0_1px_rgba(56,189,248,0.35)]'
                              : 'border-white/8 bg-[#131720] hover:bg-[#171c27] hover:border-white/15'
                          }`}
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center gap-2 flex-nowrap">
                              <span dir="ltr" className="font-bold text-sm text-white whitespace-nowrap">
                                {card.name}
                              </span>
                              {card.isDefault && (
                                <span className="text-[10px] px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-400/30 font-semibold whitespace-nowrap shrink-0">
                                  موصى به
                                </span>
                              )}
                            </div>
                            <span
                              dir="ltr"
                              className={`text-xs font-mono font-medium inline-block ${
                                isSelected ? 'text-sky-300' : 'text-zinc-400'
                              }`}
                            >
                              {dims.width} × {dims.height} px
                            </span>
                            <p className="text-[11px] text-zinc-400 leading-snug">
                              {card.desc}
                            </p>
                          </div>

                          <div
                            className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                              isSelected
                                ? 'border-sky-400 bg-sky-400 text-[#07131e]'
                                : 'border-zinc-600 bg-zinc-900/70'
                            }`}
                          >
                            {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Frame Rate (FPS) Selector */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-zinc-200">معدل الإطارات (Frame Rate)</span>
                    <span dir="ltr" className="text-zinc-300 font-mono text-[11px] font-medium">
                      {selectedFps} FPS
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5 p-1 rounded-xl bg-[#131720] border border-white/8">
                    {([24, 25, 30, 50, 60] as const).map((fps) => {
                      const isSelected = selectedFps === fps;
                      return (
                        <button
                          key={fps}
                          type="button"
                          onClick={() => setSelectedFps(fps)}
                          className={`py-2 px-2 rounded-lg text-center transition-all ${
                            isSelected
                              ? 'bg-sky-500/20 text-sky-300 border border-sky-400/50 font-bold shadow-sm'
                              : 'border border-transparent text-zinc-400 hover:text-white hover:bg-white/5'
                          }`}
                        >
                          <span dir="ltr" className="text-xs inline-block font-mono">
                            {fps} FPS
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Quality Profile */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-zinc-200">جودة الترميز (Quality Profile)</span>
                    <span dir="ltr" className="text-zinc-400 font-mono text-[11px]">
                      CRF {qualityDetails.crf}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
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
                          className={`p-3 rounded-xl border text-right transition-all flex items-center gap-3 ${
                            isSelected
                              ? 'border-sky-400/80 bg-sky-500/10 shadow-[0_0_0_1px_rgba(56,189,248,0.3)]'
                              : 'border-white/8 bg-[#131720] hover:bg-[#171c27] hover:border-white/15'
                          }`}
                        >
                          <div
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                              isSelected
                                ? 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
                                : 'bg-white/5 text-zinc-400 border border-white/5'
                            }`}
                          >
                            <Icon className="w-4 h-4" />
                          </div>
                          <div>
                            <span className="font-bold text-xs text-white block">{q.title}</span>
                            <span className="text-[11px] text-zinc-400 block mt-0.5">{q.sub}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-zinc-400 px-1">{qualityDetails.description}</p>
                </div>

                {/* 4. Publishing Platforms Section */}
                <div className="space-y-2 pt-0.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-zinc-200">منصات النشر</span>
                    <span className="text-[11px] text-zinc-500">إعدادات مسبقة جاهزة</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => handlePlatformClick('YouTube')}
                      className="p-3.5 rounded-xl border border-white/8 bg-[#131720] hover:bg-[#171c27] hover:border-red-500/40 text-right transition-all flex items-center gap-3 group"
                    >
                      <div className="w-9 h-9 rounded-lg bg-red-500/15 border border-red-500/25 text-red-400 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                        <YouTubeIcon className="w-4 h-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-xs text-white">تصدير لليوتيوب</span>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-red-500/15 text-red-300 border border-red-500/30 font-medium whitespace-nowrap">
                            متاح للنشر
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-400 mt-0.5">
                          إعدادات مخصصة وجودة مثلى لمنصة YouTube
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handlePlatformClick('TikTok')}
                      className="p-3.5 rounded-xl border border-white/8 bg-[#131720] hover:bg-[#171c27] hover:border-cyan-500/40 text-right transition-all flex items-center gap-3 group"
                    >
                      <div className="w-9 h-9 rounded-lg bg-cyan-500/15 border border-cyan-500/25 text-cyan-300 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                        <TikTokIcon className="w-4 h-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-xs text-white">تصدير لتيك توك</span>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 border border-zinc-700 font-medium whitespace-nowrap">
                            قريبًا
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-400 mt-0.5">
                          تنسيق رأسي 9:16 للمقاطع القصيرة وReels
                        </p>
                      </div>
                    </button>
                  </div>
                </div>

                {/* 5. Advanced Options Accordion */}
                <div className="border border-white/8 rounded-xl overflow-hidden bg-[#131720]">
                  <button
                    type="button"
                    onClick={() => setShowAdvanced(!showAdvanced)}
                    className="w-full flex items-center justify-between px-4 py-3 text-xs text-zinc-300 hover:text-white transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <Sliders className="w-3.5 h-3.5 text-sky-400" />
                      <span>إعدادات متقدمة (الترميز والصوت)</span>
                    </div>
                    {showAdvanced ? <ChevronUp className="w-4 h-4 text-zinc-400" /> : <ChevronDown className="w-4 h-4 text-zinc-400" />}
                  </button>

                  {showAdvanced && (
                    <div className="p-4 border-t border-white/8 grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#0b0e14] text-xs">
                      <div>
                        <label className="text-zinc-300 block mb-1.5 text-[11px] font-medium">ترميز الفيديو (Video Codec)</label>
                        <select
                          value={videoCodec}
                          onChange={(e) => setVideoCodec(e.target.value)}
                          className="w-full bg-[#151a24] border border-white/10 rounded-lg px-3 py-2 text-zinc-100 text-xs focus:outline-none focus:border-sky-400"
                        >
                          <option value="libx264">H.264 / AVC (التوافق القياسي الشامل)</option>
                          <option value="hevc">H.265 / HEVC (حجم أصغر ~38% — Fallback تلقائي لـ H.264)</option>
                          <option value="libvpx-vp9">VP9 (WebM Optimized)</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-zinc-300 block mb-1.5 text-[11px] font-medium">معدل نقل الصوت (Audio Bitrate)</label>
                        <select
                          value={audioBitrate}
                          onChange={(e) => setAudioBitrate(e.target.value)}
                          className="w-full bg-[#151a24] border border-white/10 rounded-lg px-3 py-2 text-zinc-100 text-xs focus:outline-none focus:border-sky-400"
                        >
                          <option value="128k">128 kbps (قياسي)</option>
                          <option value="160k">160 kbps (جودة صوت عالية)</option>
                          <option value="192k">192 kbps (استوديو احترافي)</option>
                        </select>
                      </div>
                    </div>
                  )}
                </div>

                {/* 6. Export Summary Strip */}
                <div className="bg-[#131720] border border-white/8 rounded-xl p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-center divide-x divide-x-reverse divide-white/8">
                  <div className="space-y-1">
                    <span className="text-[11px] text-zinc-400 block">الأبعاد</span>
                    <span dir="ltr" className="font-mono font-bold text-white text-xs inline-block">
                      {activeDimensions.width} × {activeDimensions.height}
                    </span>
                  </div>
                  <div className="space-y-1">
                    <span className="text-[11px] text-zinc-400 block">الإطارات</span>
                    <span dir="ltr" className="font-mono font-bold text-white text-xs inline-block">
                      {selectedFps} FPS
                    </span>
                  </div>
                  <div className="space-y-1">
                    <span className="text-[11px] text-zinc-400 block">المدة</span>
                    <span dir="ltr" className="font-mono font-bold text-white text-xs inline-block">
                      {formattedDuration}
                    </span>
                  </div>
                  <div className="space-y-1">
                    <span className="text-[11px] text-zinc-400 block">الحجم التقديري</span>
                    <span dir="ltr" className="font-mono font-bold text-sky-400 text-xs inline-block">
                      {estimatedSizeMb}
                    </span>
                  </div>
                </div>

                {/* Pre-Flight Health Alert */}
                {hasMissingAssets ? (
                  <div className="flex items-center gap-2.5 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>تحذير: يحتوي المشروع على وسائط مفقودة أو غير مكتملة، يرجى مراجعتها قبل التصدير.</span>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 px-1 text-xs text-emerald-400">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>تم التحقق من كافة المسارات والوسائط وجاهزة للتصدير النهائي.</span>
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="px-6 py-4 border-t border-white/8 bg-[#12161f] flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={handleModalClose}
                  disabled={isExporting}
                  className="px-5 py-2.5 rounded-xl border border-white/10 hover:bg-white/5 text-zinc-300 hover:text-white text-xs font-medium transition-colors"
                >
                  إلغاء
                </button>

                <button
                  type="button"
                  onClick={handleExportClick}
                  disabled={isExporting || hasMissingAssets}
                  className={`px-8 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                    isExporting || hasMissingAssets
                      ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                      : 'bg-gradient-to-l from-sky-500 to-cyan-500 hover:from-sky-400 hover:to-cyan-400 text-[#04121d] shadow-lg shadow-sky-500/25 hover:scale-[1.015]'
                  }`}
                >
                  <Sparkles className="w-4 h-4" />
                  تصدير الفيديو
                </button>
              </div>
            </>
          )}

          {/* VIEW 2: DEDICATED EXPORTING STATE */}
          {exportStage === 'exporting' && (
            <div className="py-7 px-6 sm:px-8 flex flex-col items-center justify-center text-center space-y-5 flex-1">
              {/* 1. Miniature Preview Surrounded by Progress Ring */}
              <div className="relative w-44 h-44 flex items-center justify-center mx-auto">
                {/* SVG Circular Progress Ring */}
                <svg
                  className="w-full h-full transform -rotate-90 origin-center absolute inset-0 pointer-events-none"
                  viewBox="0 0 176 176"
                >
                  <defs>
                    <linearGradient id="exportRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#00A6FB" />
                      <stop offset="100%" stopColor="#10b981" />
                    </linearGradient>
                  </defs>
                  {/* Subtle Background Circle */}
                  <circle
                    cx="88"
                    cy="88"
                    r={ringRadius}
                    stroke="rgba(255, 255, 255, 0.08)"
                    strokeWidth="5"
                    fill="transparent"
                  />
                  {/* Active Progress Circle */}
                  <circle
                    cx="88"
                    cy="88"
                    r={ringRadius}
                    stroke="url(#exportRingGrad)"
                    strokeWidth="5"
                    fill="transparent"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={strokeDashoffset}
                    strokeLinecap="round"
                    className="transition-all duration-300 ease-out"
                  />
                </svg>

                {/* Centered Miniature Preview Card - Clean & Unobstructed */}
                <div className="w-28 h-28 rounded-2xl overflow-hidden border border-zinc-700/80 bg-zinc-900 shadow-2xl relative flex items-center justify-center">
                  {resolvedThumbnailUrl ? (
                    <img
                      src={resolvedThumbnailUrl}
                      alt="Project Preview"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-zinc-900 text-zinc-500">
                      <Film className="w-7 h-7 mb-1 opacity-50" />
                      <span className="text-[10px] font-medium text-zinc-400">Muejam</span>
                    </div>
                  )}
                </div>
              </div>

              {/* 2. Export Information Outside the Ring */}
              <div className="space-y-4 max-w-sm w-full mx-auto">
                {/* Large, Readable Export Percentage */}
                <div className="flex items-baseline justify-center gap-1">
                  <span className="text-4xl sm:text-5xl font-black text-white font-mono tracking-tight drop-shadow-sm">
                    {safeProgress}
                  </span>
                  <span className="text-2xl font-bold text-sky-400 font-mono">%</span>
                </div>

                {/* Current Export Status & Contextual Message */}
                <div className="space-y-1">
                  <h3 className="text-base sm:text-lg font-bold text-zinc-100">
                    جارٍ تصدير الفيديو
                  </h3>
                  <p className="text-xs text-sky-300 font-medium min-h-[1.25rem] bg-transparent">
                    {exportStageMessage || 'جارٍ معالجة وتجميع الإطارات...'}
                  </p>
                </div>

                {/* Resolution, Frame Rate & Quality Metadata Badges */}
                <div className="flex items-center justify-center gap-2 flex-wrap">
                  <span dir="ltr" className="text-[11px] px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-700 text-zinc-200 font-mono font-medium">
                    {activeDimensions.width} × {activeDimensions.height}
                  </span>
                  <span dir="ltr" className="text-[11px] px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-700 text-zinc-200 font-mono font-medium">
                    {selectedFps} FPS
                  </span>
                  <span className="text-[11px] px-2.5 py-1 rounded-full bg-sky-500/15 border border-sky-400/35 text-sky-300 font-medium">
                    {qualityProfile === 'pro' ? 'احترافي' : qualityProfile === 'fast' ? 'سريع' : 'متوازن'}
                  </span>
                </div>

                {/* Smooth Linear Progress Bar */}
                <div className="w-72 sm:w-80 h-2 bg-zinc-900 border border-zinc-800/90 rounded-full overflow-hidden mx-auto shadow-inner">
                  <div
                    className="h-full bg-gradient-to-r from-sky-400 via-cyan-400 to-emerald-400 transition-all duration-300 ease-out rounded-full"
                    style={{ width: `${safeProgress}%` }}
                  />
                </div>

                {/* Telemetry Row with Isolated LTR for Numbers */}
                <div className="flex items-center justify-center gap-6 text-xs text-zinc-400 pt-1">
                  <div className="flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                    <span className="text-zinc-400">المنقضي:</span>
                    <span dir="ltr" className="font-mono text-zinc-200 font-semibold">
                      {formatSeconds(elapsedSeconds)}
                    </span>
                  </div>

                  <span className="text-zinc-700 font-bold">•</span>

                  <div className="flex items-center gap-1.5">
                    <span className="text-zinc-400">المتبقي:</span>
                    <span dir="ltr" className="font-mono text-zinc-200 font-semibold">
                      {estimatedRemainingSeconds !== null && estimatedRemainingSeconds > 0
                        ? `~${formatSeconds(estimatedRemainingSeconds)}`
                        : 'جارٍ الحساب...'}
                    </span>
                  </div>
                </div>

                {/* Safety Reminder & Cancel Action */}
                <p className="text-[11px] text-zinc-500 pt-1">
                  يرجى عدم إغلاق نافذة المتصفح أثناء المعالجة لضمان اكتمال التصدير بنجاح.
                </p>
                {onCancelExport && (
                  <button
                    type="button"
                    onClick={onCancelExport}
                    className="mt-2 px-4 py-1.5 rounded-lg border border-zinc-700/80 hover:border-rose-500/50 hover:bg-rose-500/10 text-xs text-zinc-300 hover:text-rose-300 transition-colors"
                  >
                    إلغاء التصدير
                  </button>
                )}
              </div>
            </div>
          )}

          {/* VIEW 3: EXPORT COMPLETION STATE */}
          {exportStage === 'completed' && (
            <div className="p-8 sm:p-10 flex flex-col items-center justify-center text-center space-y-6 flex-1">
              <div className="w-16 h-16 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shadow-lg shadow-emerald-500/10">
                <CheckCircle2 className="w-9 h-9 stroke-[2.2]" />
              </div>

              <div className="space-y-1.5">
                <h3 className="text-xl font-bold text-zinc-100">تم تصدير الفيديو بنجاح!</h3>
                <p className="text-xs text-zinc-400">
                  تمت معالجة الفيديو بجودة عالية وجاهز الآن للمشاهدة والتحميل.
                </p>
              </div>

              {/* Output Info Card */}
              <div className="bg-zinc-900/80 border border-zinc-800/90 rounded-2xl p-4 w-full max-w-md grid grid-cols-3 gap-3 text-center text-xs">
                <div className="space-y-1">
                  <span className="text-[10px] text-zinc-500 block">الدقة</span>
                  <span className="font-mono font-bold text-zinc-200 block">
                    {activeDimensions.width}×{activeDimensions.height}
                  </span>
                </div>
                <div className="space-y-1">
                  <span className="text-[10px] text-zinc-500 block">معدل الإطارات</span>
                  <span className="font-mono font-bold text-zinc-200 block">{selectedFps} FPS</span>
                </div>
                <div className="space-y-1">
                  <span className="text-[10px] text-zinc-500 block">حجم الملف</span>
                  <span className="font-mono font-bold text-emerald-400 block">
                    {completedBlob ? `${(completedBlob.size / (1024 * 1024)).toFixed(1)} MB` : estimatedSizeMb}
                  </span>
                </div>
              </div>

              {/* Actions */}
              <div className="flex flex-col gap-2.5 w-full max-w-md pt-2">
                {/* Direct YouTube Publishing Action */}
                <button
                  type="button"
                  onClick={() => setIsYouTubePublishOpen(true)}
                  className="w-full py-3 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-xs shadow-lg shadow-red-600/25 transition-all flex items-center justify-center gap-2 cursor-pointer hover:scale-[1.01]"
                >
                  <YouTubeIcon className="w-4 h-4" />
                  <span>نشر على YouTube مباشرة</span>
                </button>

                <div className="flex items-center gap-3 w-full">
                  <button
                    type="button"
                    onClick={handleDownloadCompleted}
                    className="flex-1 py-3 rounded-xl bg-gradient-to-l from-sky-500 to-cyan-500 hover:from-sky-400 hover:to-cyan-400 text-[#04121d] font-bold text-xs shadow-lg shadow-sky-500/25 transition-all flex items-center justify-center gap-2 hover:scale-[1.01]"
                  >
                    <Download className="w-4 h-4" />
                    تحميل الفيديو
                  </button>

                  <button
                    type="button"
                    onClick={handleModalClose}
                    className="px-6 py-3 rounded-xl border border-zinc-800 hover:bg-zinc-800 text-zinc-300 font-medium text-xs transition-colors"
                  >
                    تم
                  </button>
                </div>

                {onOpenThumbnailStudio && (
                  <button
                    type="button"
                    onClick={() => {
                      handleModalClose();
                      onOpenThumbnailStudio();
                    }}
                    className="w-full py-2.5 rounded-xl bg-[#00A6FB]/10 hover:bg-[#00A6FB]/20 border border-[#00A6FB]/30 hover:border-[#00A6FB]/50 text-[#00A6FB] font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4 text-[#00A6FB]" />
                    <span>تصميم صورة مصغرة بالذكاء الاصطناعي (AI Thumbnail)</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* VIEW 4: EXPORT ERROR STATE */}
          {exportStage === 'failed' && (
            <div className="p-8 sm:p-10 flex flex-col items-center justify-center text-center space-y-6 flex-1">
              <div className="w-16 h-16 rounded-2xl bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400 shadow-lg shadow-red-500/10">
                <AlertTriangle className="w-9 h-9 stroke-[2.2]" />
              </div>

              <div className="space-y-1.5 max-w-md">
                <h3 className="text-xl font-bold text-zinc-100">تعذر تصدير الفيديو</h3>
                <p className="text-xs text-zinc-400">
                  حدث خطأ غير متوقع أثناء المعالجة، يمكنك مراجعة تفاصيل الخطأ وإعادة المحاولة.
                </p>
              </div>

              {/* Error Details */}
              <div className="bg-red-950/30 border border-red-800/40 rounded-xl p-3.5 text-xs text-red-300 w-full max-w-md font-mono text-right break-words max-h-32 overflow-y-auto">
                {exportError || 'خطأ غير معروف في مرحلة التشفير'}
              </div>

              {/* Actions */}
              <div className="flex items-center gap-3 w-full max-w-md pt-2">
                <button
                  type="button"
                  onClick={() => {
                    if (onResetState) onResetState();
                  }}
                  className="flex-1 py-3 rounded-xl bg-gradient-to-l from-sky-500 to-cyan-500 hover:from-sky-400 hover:to-cyan-400 text-[#04121d] font-bold text-xs shadow-lg shadow-sky-500/25 transition-all flex items-center justify-center gap-2"
                >
                  <RotateCcw className="w-4 h-4" />
                  إعادة المحاولة
                </button>

                <button
                  type="button"
                  onClick={handleModalClose}
                  className="px-6 py-3 rounded-xl border border-zinc-800 hover:bg-zinc-800 text-zinc-300 font-medium text-xs transition-colors"
                >
                  إغلاق
                </button>
              </div>
            </div>
          )}
        </motion.div>

        {/* YouTube Publishing Dialog */}
        <YouTubePublishDialog
          isOpen={isYouTubePublishOpen}
          onClose={() => setIsYouTubePublishOpen(false)}
          completedBlob={completedBlob}
          completedFileName={completedFileName}
          projectName={projectName}
          projectId={projectId}
        />
      </div>
    </AnimatePresence>
  );
}
