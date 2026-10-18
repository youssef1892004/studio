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

export type ExportResolutionTier = '720p' | '1080p' | '2k';
export type ExportFpsOption = 24 | 25 | 30 | 50 | 60;
export type ExportQualityProfile = 'fast' | 'balanced' | 'pro';

export interface ExportSettings {
  presetId: ExportPresetId;
  resolution: '720p' | '1080p' | '2k' | '480p' | 'native';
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
    };
  }, [parsedRatio]);

  const activeDimensions = dimensionsMap[resolutionTier];

  // 3. Map Quality Profile to Technical Parameters
  const qualityDetails = useMemo(() => {
    switch (qualityProfile) {
      case 'fast':
        return {
          crf: 30,
          presetName: 'ultrafast',
          label: 'سريع (Fast)',
          description: 'أسرع ترميز للمراجعة السريعة وتوفير المساحة',
          estimatedMbPerMin: 15,
        };
      case 'pro':
        return {
          crf: 18,
          presetName: 'slow',
          label: 'احترافي (Master)',
          description: 'أعلى نقاء بصري بأعلى جودة معالجة بدقة كاملة',
          estimatedMbPerMin: 65,
        };
      case 'balanced':
      default:
        return {
          crf: 23,
          presetName: 'veryfast',
          label: 'متوازن (Recommended ⭐)',
          description: 'المعيار الذهبي لجودة النشر على يوتيوب وشبكات التواصل',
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
    const est = Math.round(minutes * qualityDetails.estimatedMbPerMin * 10) / 10;
    return est < 1 ? '< 1 MB' : `~${est} MB`;
  }, [durationSeconds, qualityDetails]);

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
          className="bg-zinc-950 border border-zinc-800/90 rounded-2xl shadow-2xl w-full max-w-2xl relative z-10 overflow-hidden flex flex-col max-h-[92vh] text-zinc-100 font-sans"
        >
          {/* Header */}
          <div className="flex flex-col border-b border-zinc-800/80 bg-zinc-900/60">
            <div className="flex items-center justify-between px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-primary/15 border border-primary/25 flex items-center justify-center text-primary shadow-sm shrink-0">
                  <Video className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-zinc-100 flex items-center gap-2">
                    {exportStage === 'exporting'
                      ? 'المرحلة 2: جارٍ تصدير الفيديو'
                      : exportStage === 'completed'
                      ? 'المرحلة 3: تم التصدير بنجاح'
                      : exportStage === 'failed'
                      ? 'تعذر تصدير الفيديو'
                      : 'المرحلة 1: إعداد وتصدير الفيديو'}
                  </h2>
                  <p className="text-xs text-zinc-400">
                    {exportStage === 'exporting'
                      ? `${projectName} • ${activeDimensions.width} × ${activeDimensions.height} px • ${selectedFps} FPS`
                      : exportStage === 'completed'
                      ? `${projectName} • جاهز للتحميل والمشاركة على YouTube`
                      : exportStage === 'failed'
                      ? 'حدث خطأ أثناء معالجة المشروع، يرجى إعادة المحاولة'
                      : 'حدد الجودة والأبعاد المطلوبة لمعالجة وتصدير الفيديو النهائي'}
                  </p>
                </div>
              </div>

              {exportStage === 'exporting' ? (
                <div className="px-3 py-1.5 rounded-full bg-primary/15 text-primary border border-primary/25 text-xs font-semibold flex items-center gap-1.5 animate-pulse">
                  <span className="w-2 h-2 rounded-full bg-primary" />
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

            {/* 3-Stage Progress Stepper */}
            <div className="grid grid-cols-3 border-t border-zinc-800/60 bg-zinc-950/40 text-[11px] font-medium text-center">
              <div
                className={`py-2 px-3 border-l border-zinc-800/60 flex items-center justify-center gap-1.5 ${
                  exportStage === 'config'
                    ? 'text-primary font-bold bg-primary/5'
                    : 'text-zinc-400'
                }`}
              >
                <span className="w-4 h-4 rounded-full bg-primary/20 text-primary text-[10px] flex items-center justify-center font-bold">1</span>
                <span>إعداد الجودة</span>
              </div>
              <div
                className={`py-2 px-3 border-l border-zinc-800/60 flex items-center justify-center gap-1.5 ${
                  exportStage === 'exporting'
                    ? 'text-primary font-bold bg-primary/5'
                    : 'text-zinc-400'
                }`}
              >
                <span className="w-4 h-4 rounded-full bg-primary/20 text-primary text-[10px] flex items-center justify-center font-bold">2</span>
                <span>المعالجة والتجميع</span>
              </div>
              <div
                className={`py-2 px-3 flex items-center justify-center gap-1.5 ${
                  exportStage === 'completed'
                    ? 'text-emerald-400 font-bold bg-emerald-500/5'
                    : 'text-zinc-400'
                }`}
              >
                <span className="w-4 h-4 rounded-full bg-emerald-500/20 text-emerald-400 text-[10px] flex items-center justify-center font-bold">3</span>
                <span>التحميل والنشر</span>
              </div>
            </div>
          </div>

          {/* VIEW 1: CONFIGURATION STATE */}
          {exportStage === 'config' && (
            <>
              <div className="p-6 space-y-5 overflow-y-auto flex-1 custom-scrollbar">
                {/* 1. Resolution Selection (Exactly 720p, 1080p, 2K) */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-zinc-400 font-medium">
                    <span className="font-semibold text-zinc-300">أبعاد الدقة (Resolution)</span>
                    <span className="text-primary font-mono text-[11px] font-semibold">
                      {activeDimensions.width} × {activeDimensions.height} px
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {(
                      [
                        {
                          id: '720p',
                          name: '720p HD',
                          desc: 'مناسب لملفات أصغر وتصدير أسرع',
                          isDefault: false,
                        },
                        {
                          id: '1080p',
                          name: '1080p Full HD',
                          desc: 'الخيار الافتراضي الموصى به',
                          isDefault: true,
                        },
                        {
                          id: '2k',
                          name: '2K QHD',
                          desc: 'تصدير عالي الدقة وفائق الوضوح',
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
                          className={`p-3.5 rounded-xl border text-right transition-all flex flex-col justify-between relative group ${
                            isSelected
                              ? 'border-primary bg-primary/10 text-primary shadow-sm shadow-primary/10 ring-1 ring-primary/40'
                              : 'border-zinc-800/90 bg-zinc-900/50 hover:bg-zinc-900 text-zinc-300 hover:border-zinc-700'
                          }`}
                        >
                          <div className="flex items-center justify-between w-full mb-1">
                            <span className="font-bold text-xs text-zinc-100 flex items-center gap-1.5">
                              {card.name}
                              {card.isDefault && (
                                <span className="text-[10px] px-1.5 py-0.2 rounded bg-primary/20 text-primary border border-primary/30 font-medium">
                                  موصى به
                                </span>
                              )}
                            </span>
                            <div
                              className={`w-4 h-4 rounded-full border flex items-center justify-center transition-colors ${
                                isSelected
                                  ? 'border-primary bg-primary text-primary-foreground'
                                  : 'border-zinc-700 bg-zinc-800/60'
                              }`}
                            >
                              {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                            </div>
                          </div>

                          <span className="text-[11px] font-mono text-primary/90 font-medium my-0.5">
                            {dims.width} × {dims.height}
                          </span>

                          <span className="text-[10px] text-zinc-400 mt-1 line-clamp-2">
                            {card.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Frame Rate (FPS) Selector */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-zinc-400 font-medium">
                    <span className="font-semibold text-zinc-300">معدل الإطارات (Frame Rate)</span>
                    <span className="text-zinc-400 font-mono text-[11px]">{selectedFps} FPS</span>
                  </div>
                  <div className="grid grid-cols-5 gap-2">
                    {([24, 25, 30, 50, 60] as const).map((fps) => {
                      const isSelected = selectedFps === fps;
                      return (
                        <button
                          key={fps}
                          type="button"
                          onClick={() => setSelectedFps(fps)}
                          className={`py-2 px-2.5 rounded-xl border text-center transition-all ${
                            isSelected
                              ? 'border-primary bg-primary/15 text-primary font-bold shadow-sm ring-1 ring-primary/40'
                              : 'border-zinc-800/90 bg-zinc-900/50 hover:bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          <span className="text-xs block font-mono font-medium">{fps} FPS</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Quality Profile */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-zinc-400 font-medium">
                    <span className="font-semibold text-zinc-300">جودة الترميز (Quality Profile)</span>
                    <span className="text-zinc-500 font-mono text-[11px]">CRF {qualityDetails.crf}</span>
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
                              ? 'border-primary bg-primary/10 text-primary shadow-sm ring-1 ring-primary/40'
                              : 'border-zinc-800/90 bg-zinc-900/50 hover:bg-zinc-900 text-zinc-400 hover:border-zinc-700'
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
                  <p className="text-[11px] text-zinc-400 px-1">{qualityDetails.description}</p>
                </div>

                {/* 4. Publishing Platforms Section ("منصات النشر") */}
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between text-xs text-zinc-400 font-medium">
                    <span className="font-semibold text-zinc-300">منصات النشر</span>
                    <span className="text-[11px] text-zinc-500">إعدادات مسبقة للمنصات</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    {/* YouTube Destination Card */}
                    <button
                      type="button"
                      onClick={() => handlePlatformClick('YouTube')}
                      className="p-3 rounded-xl border border-zinc-800/90 bg-zinc-900/40 hover:bg-zinc-900 hover:border-red-500/40 text-right transition-all flex items-start gap-3 group"
                    >
                      <div className="w-8 h-8 rounded-lg bg-red-500/10 border border-red-500/20 text-red-500 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                        <YouTubeIcon className="w-4 h-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-xs text-zinc-100">تصدير لليوتيوب</span>
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-red-600/20 text-red-400 border border-red-500/30 font-medium">
                            متاح للنشر
                          </span>
                        </div>
                        <p className="text-[10px] text-zinc-400 mt-0.5 line-clamp-1">
                          إعدادات مخصصة وجودة فيديو مُثلى لمنصة YouTube
                        </p>
                      </div>
                    </button>

                    {/* TikTok Destination Card */}
                    <button
                      type="button"
                      onClick={() => handlePlatformClick('TikTok')}
                      className="p-3 rounded-xl border border-zinc-800/90 bg-zinc-900/40 hover:bg-zinc-900 hover:border-cyan-500/40 text-right transition-all flex items-start gap-3 group"
                    >
                      <div className="w-8 h-8 rounded-lg bg-cyan-500/10 border border-cyan-500/20 text-cyan-400 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                        <TikTokIcon className="w-4 h-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-xs text-zinc-100">تصدير لتيك توك</span>
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-zinc-800 text-zinc-400 border border-zinc-700/50">
                            قريبًا
                          </span>
                        </div>
                        <p className="text-[10px] text-zinc-400 mt-0.5 line-clamp-1">
                          تنسيق رأسي 9:16 محسّن للمقاطع القصيرة وReels
                        </p>
                      </div>
                    </button>
                  </div>
                </div>

                {/* 5. Advanced Options Accordion */}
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
                    <div className="p-4 border-t border-zinc-800/60 grid grid-cols-1 sm:grid-cols-2 gap-4 bg-zinc-950/40 text-xs">
                      <div>
                        <label className="text-zinc-400 block mb-1.5 text-[11px]">ترميز الفيديو (Video Codec)</label>
                        <select
                          value={videoCodec}
                          onChange={(e) => setVideoCodec(e.target.value)}
                          className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-200 text-xs focus:outline-none focus:border-primary"
                        >
                          <option value="libx264">H.264 / AVC (التوافق القياسي الشامل)</option>
                          <option value="libvpx-vp9">VP9 (WebM Optimized)</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-zinc-400 block mb-1.5 text-[11px]">معدل نقل الصوت (Audio Bitrate)</label>
                        <select
                          value={audioBitrate}
                          onChange={(e) => setAudioBitrate(e.target.value)}
                          className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-200 text-xs focus:outline-none focus:border-primary"
                        >
                          <option value="128k">128 kbps (قياسي)</option>
                          <option value="160k">160 kbps (جودة صوت عالية)</option>
                          <option value="192k">192 kbps (استوديو احترافي)</option>
                        </select>
                      </div>
                    </div>
                  )}
                </div>

                {/* 6. Export Summary Card */}
                <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-3.5 grid grid-cols-4 gap-2 text-center text-xs">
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
                    <span className="text-[10px] text-zinc-500 block">الحجم التقديري</span>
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
                    <span>تم التحقق من كافة المسارات والوسائط وجاهزة للتصدير النهائي.</span>
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="p-4 sm:p-5 border-t border-zinc-800/80 bg-zinc-900/60 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={handleModalClose}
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
                      <stop offset="0%" stopColor="#8b5cf6" />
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
                  <span className="text-2xl font-bold text-primary font-mono">%</span>
                </div>

                {/* Current Export Status & Contextual Message */}
                <div className="space-y-1">
                  <h3 className="text-base sm:text-lg font-bold text-zinc-100">
                    جارٍ تصدير الفيديو
                  </h3>
                  <p className="text-xs text-primary font-medium min-h-[1.25rem]">
                    {exportStageMessage || 'جارٍ معالجة وتجميع الإطارات...'}
                  </p>
                </div>

                {/* Resolution, Frame Rate & Quality Metadata Badges */}
                <div className="flex items-center justify-center gap-2 flex-wrap">
                  <span className="text-[11px] px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-300 font-mono font-medium">
                    {activeDimensions.width} × {activeDimensions.height}
                  </span>
                  <span className="text-[11px] px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-300 font-mono font-medium">
                    {selectedFps} FPS
                  </span>
                  <span className="text-[11px] px-2.5 py-1 rounded-full bg-primary/10 border border-primary/20 text-primary font-medium">
                    {qualityProfile === 'pro' ? 'احترافي' : qualityProfile === 'fast' ? 'سريع' : 'متوازن'}
                  </span>
                </div>

                {/* Smooth Linear Progress Bar */}
                <div className="w-72 sm:w-80 h-2 bg-zinc-900 border border-zinc-800/90 rounded-full overflow-hidden mx-auto shadow-inner">
                  <div
                    className="h-full bg-gradient-to-r from-primary via-indigo-400 to-emerald-400 transition-all duration-300 ease-out rounded-full"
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

                {/* Safety Reminder */}
                <p className="text-[11px] text-zinc-500 pt-1">
                  يرجى عدم إغلاق نافذة المتصفح أثناء المعالجة لضمان اكتمال التصدير بنجاح.
                </p>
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
                    className="flex-1 py-3 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-xs shadow-lg shadow-primary/20 transition-all flex items-center justify-center gap-2 hover:scale-[1.01]"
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
                  className="flex-1 py-3 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-xs shadow-lg shadow-primary/20 transition-all flex items-center justify-center gap-2"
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
