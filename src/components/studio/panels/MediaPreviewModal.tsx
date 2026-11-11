"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import { createPortal } from "react-dom";
import {
  X,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Plus,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Film,
  Image as ImageIcon,
  Music,
  Mic,
  AlertCircle,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { resolvePlayableMediaUrl } from "@/components/studio/preview/VideoLayerRenderer";

export interface PreviewableMediaAsset {
  id: string;
  url: string;
  localUrl?: string;
  name: string;
  type: "video" | "image" | "audio" | "voice";
  size?: number;
  duration?: number;
  width?: number;
  height?: number;
  text?: string;
  voiceName?: string;
  generationId?: string;
}

export interface RememberedAssetMeta {
  name?: string;
  size?: number;
  width?: number;
  height?: number;
  duration?: number;
  localUrl?: string;
}

const ASSET_META_STORAGE_KEY = "muejam_studio_uploaded_asset_meta_v1";
const memoryAssetMetaMap = new Map<string, RememberedAssetMeta>();

function normalizeMetaLookupKey(raw?: string): string {
  if (!raw || typeof raw !== "string") return "";
  const trimmed = raw.trim().split("?")[0];
  return trimmed;
}

function extractFilenameKey(rawUrl?: string): string {
  const clean = normalizeMetaLookupKey(rawUrl);
  if (!clean) return "";
  return clean.split("/").pop() || "";
}

export function isUuidLikeFilename(name?: string): boolean {
  if (!name || typeof name !== "string") return true;
  const trimmed = name.trim();
  if (!trimmed || trimmed === "Asset") return true;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.[a-z0-9]+)?$/i.test(
    trimmed,
  );
}

export function rememberUploadedAssetMeta(
  keys: { id?: string; url?: string },
  meta: RememberedAssetMeta,
): void {
  const candidateKeys = [
    normalizeMetaLookupKey(keys.id),
    normalizeMetaLookupKey(keys.url),
    extractFilenameKey(keys.url),
  ].filter(Boolean);

  if (candidateKeys.length === 0) return;

  for (const key of candidateKeys) {
    const prev = memoryAssetMetaMap.get(key) || {};
    const merged: RememberedAssetMeta = {
      ...prev,
      ...Object.fromEntries(
        Object.entries(meta).filter(([, v]) => v !== undefined && v !== ""),
      ),
      name:
        meta.name && !isUuidLikeFilename(meta.name)
          ? meta.name
          : prev.name || meta.name,
    };
    memoryAssetMetaMap.set(key, merged);
  }

  if (typeof window !== "undefined") {
    try {
      const raw = window.sessionStorage.getItem(ASSET_META_STORAGE_KEY);
      const parsed: Record<string, RememberedAssetMeta> = raw
        ? JSON.parse(raw)
        : {};
      for (const key of candidateKeys) {
        const current = memoryAssetMetaMap.get(key);
        if (current) {
          // Do not persist ephemeral blob URLs across page reloads
          const { localUrl: _omitLocal, ...serializable } = current;
          parsed[key] = serializable;
        }
      }
      window.sessionStorage.setItem(
        ASSET_META_STORAGE_KEY,
        JSON.stringify(parsed),
      );
    } catch {
      // ignore storage quota errors
    }
  }
}

export function getRememberedAssetMeta(keys: {
  id?: string;
  url?: string;
}): RememberedAssetMeta | undefined {
  const candidateKeys = [
    normalizeMetaLookupKey(keys.id),
    normalizeMetaLookupKey(keys.url),
    extractFilenameKey(keys.url),
  ].filter(Boolean);

  for (const key of candidateKeys) {
    const inMem = memoryAssetMetaMap.get(key);
    if (inMem) return inMem;
  }

  if (typeof window !== "undefined") {
    try {
      const raw = window.sessionStorage.getItem(ASSET_META_STORAGE_KEY);
      if (raw) {
        const parsed: Record<string, RememberedAssetMeta> = JSON.parse(raw);
        for (const key of candidateKeys) {
          if (parsed[key]) {
            memoryAssetMetaMap.set(key, parsed[key]);
            return parsed[key];
          }
        }
      }
    } catch {
      // ignore
    }
  }

  return undefined;
}

interface MediaPreviewModalProps {
  asset: PreviewableMediaAsset | null;
  onClose: () => void;
  onAddToTimeline: (asset: PreviewableMediaAsset) => void;
  onPauseTimeline?: () => void;
}

function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds % 1) * 10);
  return `${mins}:${secs.toString().padStart(2, "0")}.${tenths}`;
}

function formatFileSize(bytes?: number): string | null {
  if (!bytes || bytes <= 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function MediaPreviewModal({
  asset,
  onClose,
  onAddToTimeline,
  onPauseTimeline,
}: MediaPreviewModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState<number>(asset?.duration || 0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(
    asset?.width && asset?.height ? { width: asset.width, height: asset.height } : null,
  );
  const [imageZoomMode, setImageZoomMode] = useState<"fit" | 1 | 1.5 | 2>("fit");
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [preferRemoteOnly, setPreferRemoteOnly] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  const stopMediaPlayback = useCallback(() => {
    if (videoRef.current) {
      try {
        videoRef.current.pause();
        videoRef.current.currentTime = 0;
      } catch {
        // ignore
      }
    }
    if (audioRef.current) {
      try {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      } catch {
        // ignore
      }
    }
    setIsPlaying(false);
  }, []);

  // Reset state whenever selected asset changes, and pause main studio timeline
  useEffect(() => {
    if (!asset) return;
    onPauseTimeline?.();
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(asset.duration || 0);
    setDimensions(
      asset.width && asset.height ? { width: asset.width, height: asset.height } : null,
    );
    setImageZoomMode("fit");
    setIsLoading(true);
    setErrorMessage(null);
    setPreferRemoteOnly(false);
    setRetryCount(0);

    return () => {
      stopMediaPlayback();
    };
  }, [asset, onPauseTimeline, stopMediaPlayback]);

  // Close on Escape
  useEffect(() => {
    if (!asset) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        stopMediaPlayback();
        onClose();
      } else if (e.key === " " && (asset.type === "video" || asset.type === "audio" || asset.type === "voice")) {
        e.preventDefault();
        togglePlayPause();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  });

  if (!asset || typeof document === "undefined") return null;

  const isVideo = asset.type === "video";
  const isImage = asset.type === "image";
  const isAudioOrVoice = asset.type === "audio" || asset.type === "voice";

  // Unified media URL resolution across Images, Videos, and Audio/Voice:
  // Uses the same canonical asset-proxy & blob resolution path as the Timeline Canvas renderer.
  const basePlayableUrl =
    resolvePlayableMediaUrl(
      asset.url,
      preferRemoteOnly ? undefined : asset.localUrl,
    ) ||
    (asset.url && asset.url.startsWith("http")
      ? `/api/asset-proxy?url=${encodeURIComponent(asset.url)}`
      : asset.url);

  const resolvedMediaSrc =
    retryCount > 0 &&
    basePlayableUrl &&
    !basePlayableUrl.startsWith("blob:") &&
    !basePlayableUrl.startsWith("data:")
      ? `${basePlayableUrl}${basePlayableUrl.includes("?") ? "&" : "?"}_retry=${retryCount}`
      : basePlayableUrl;

  const handleRetryLoad = () => {
    setErrorMessage(null);
    setIsLoading(true);
    setPreferRemoteOnly(true);
    setRetryCount((c) => c + 1);
  };

  const handleMediaLoadError = (fallbackArabicMsg: string) => {
    // If we tried a local blob URL first and it failed (e.g. revoked), transparently fall back to the proxied remote URL
    if (!preferRemoteOnly && asset.localUrl && asset.url && asset.url !== asset.localUrl) {
      setPreferRemoteOnly(true);
      setIsLoading(true);
      return;
    }
    setIsLoading(false);
    setErrorMessage(fallbackArabicMsg);
  };

  const togglePlayPause = () => {
    const mediaEl = isVideo ? videoRef.current : audioRef.current;
    if (!mediaEl) return;

    if (mediaEl.paused) {
      onPauseTimeline?.();
      mediaEl
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => {
          setErrorMessage("تعذر تشغيل الوسائط. تحقق من صلاحية الرابط أو الصيغة.");
          setIsPlaying(false);
        });
    } else {
      mediaEl.pause();
      setIsPlaying(false);
    }
  };

  const handleSeek = (nextTime: number) => {
    const mediaEl = isVideo ? videoRef.current : audioRef.current;
    const clamped = Math.max(0, Math.min(duration || 0, nextTime));
    setCurrentTime(clamped);
    if (mediaEl) {
      mediaEl.currentTime = clamped;
    }
  };

  const handleVolumeChange = (nextVol: number) => {
    const clamped = Math.max(0, Math.min(1, nextVol));
    setVolume(clamped);
    setIsMuted(clamped === 0);
    const mediaEl = isVideo ? videoRef.current : audioRef.current;
    if (mediaEl) {
      mediaEl.volume = clamped;
      mediaEl.muted = clamped === 0;
    }
  };

  const toggleMute = () => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    const mediaEl = isVideo ? videoRef.current : audioRef.current;
    if (mediaEl) {
      mediaEl.muted = nextMuted;
    }
  };

  const handleAddClick = () => {
    stopMediaPlayback();
    onAddToTimeline({
      ...asset,
      duration: duration > 0 ? duration : asset.duration,
      width: dimensions?.width || asset.width,
      height: dimensions?.height || asset.height,
    });
    onClose();
  };

  const sizeLabel = formatFileSize(asset.size);

  const typeBadge = isVideo
    ? { label: "فيديو • Video", icon: Film, color: "text-blue-400 bg-blue-500/15 border-blue-500/30" }
    : isImage
      ? { label: "صورة • Image", icon: ImageIcon, color: "text-emerald-400 bg-emerald-500/15 border-emerald-500/30" }
      : asset.type === "voice"
        ? { label: "تعليق صوتي • Voice", icon: Mic, color: "text-purple-400 bg-purple-500/15 border-purple-500/30" }
        : { label: "ملف صوتي • Audio", icon: Music, color: "text-amber-400 bg-amber-500/15 border-amber-500/30" };

  const TypeIcon = typeBadge.icon;

  // Deterministic pseudo-waveform bars for audio/voice preview
  const waveformBars = Array.from({ length: 42 }, (_, idx) => {
    const seed = (asset.name.charCodeAt(idx % Math.max(1, asset.name.length)) || 50) + idx * 17;
    const heightPct = 22 + ((seed * 37) % 72);
    const progressPct = duration > 0 ? (currentTime / duration) * 100 : 0;
    const barPct = (idx / 42) * 100;
    const isPlayed = barPct <= progressPct;
    return { heightPct, isPlayed, idx };
  });

  return createPortal(
    <div
      className="fixed inset-0 z-[10000] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-150"
      onClick={() => {
        stopMediaPlayback();
        onClose();
      }}
      dir="rtl"
    >
      <div
        className="relative w-full max-w-3xl bg-[#11131a] border border-white/10 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-white/[0.08] bg-[#161922]">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border shrink-0 ${typeBadge.color}`}
            >
              <TypeIcon size={13} />
              {typeBadge.label}
            </span>
            <h3
              className="text-sm font-bold text-white truncate"
              title={asset.name}
            >
              {asset.name}
            </h3>
          </div>

          <button
            type="button"
            onClick={() => {
              stopMediaPlayback();
              onClose();
            }}
            className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white flex items-center justify-center transition-colors shrink-0"
            title="إغلاق المعاينة (Esc)"
          >
            <X size={16} />
          </button>
        </div>

        {/* Media Viewport */}
        <div className="relative flex-1 min-h-[280px] max-h-[62vh] bg-[#0a0c10] flex items-center justify-center overflow-auto select-none">
          {isLoading && !errorMessage && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#0a0c10]/80 z-10">
              <Loader2 size={28} className="text-blue-400 animate-spin" />
              <span className="text-xs text-gray-400">جاري تحميل المعاينة...</span>
            </div>
          )}

          {errorMessage && (
            <div className="flex flex-col items-center justify-center gap-3 p-8 text-center">
              <div className="w-12 h-12 rounded-full bg-red-500/10 border border-red-500/20 flex items-center justify-center text-red-400">
                <AlertCircle size={24} />
              </div>
              <p className="text-sm font-semibold text-red-300">{errorMessage}</p>
              <p className="text-xs text-gray-500 max-w-md break-all">{asset.name}</p>
              <button
                type="button"
                onClick={handleRetryLoad}
                className="mt-1 px-3.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-medium text-white flex items-center gap-1.5 transition-colors"
              >
                <RefreshCw size={13} />
                <span>إعادة المحاولة</span>
              </button>
            </div>
          )}

          {/* VIDEO VIEWPORT */}
          {isVideo && !errorMessage && (
            <video
              key={`video-${resolvedMediaSrc}-${retryCount}`}
              ref={videoRef}
              src={resolvedMediaSrc}
              className="max-w-full max-h-[58vh] object-contain rounded-lg cursor-pointer"
              playsInline
              preload="metadata"
              onClick={togglePlayPause}
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                setIsLoading(false);
                const nextDur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : undefined;
                if (nextDur) {
                  setDuration(nextDur);
                }
                if (v.videoWidth && v.videoHeight) {
                  setDimensions({ width: v.videoWidth, height: v.videoHeight });
                }
                rememberUploadedAssetMeta(
                  { id: asset.id, url: asset.url },
                  {
                    name: asset.name,
                    width: v.videoWidth || undefined,
                    height: v.videoHeight || undefined,
                    duration: nextDur,
                  },
                );
              }}
              onCanPlay={() => setIsLoading(false)}
              onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
              onPlay={() => {
                onPauseTimeline?.();
                setIsPlaying(true);
              }}
              onPause={() => setIsPlaying(false)}
              onEnded={() => setIsPlaying(false)}
              onError={() => {
                handleMediaLoadError("تعذر تحميل ملف الفيديو للمعاينة.");
              }}
            />
          )}

          {/* IMAGE VIEWPORT */}
          {isImage && !errorMessage && (
            <div className="w-full h-full flex items-center justify-center p-4 overflow-auto">
              <img
                key={`img-${resolvedMediaSrc}-${retryCount}`}
                src={resolvedMediaSrc}
                alt={asset.name}
                style={
                  imageZoomMode === "fit"
                    ? { maxWidth: "100%", maxHeight: "55vh", objectFit: "contain" }
                    : {
                        transform: `scale(${imageZoomMode})`,
                        transformOrigin: "center center",
                        transition: "transform 150ms ease",
                      }
                }
                className="rounded-lg shadow-lg"
                onLoad={(e) => {
                  const img = e.currentTarget;
                  setIsLoading(false);
                  if (img.naturalWidth && img.naturalHeight) {
                    setDimensions({
                      width: img.naturalWidth,
                      height: img.naturalHeight,
                    });
                    rememberUploadedAssetMeta(
                      { id: asset.id, url: asset.url },
                      {
                        name: asset.name,
                        width: img.naturalWidth,
                        height: img.naturalHeight,
                      },
                    );
                  }
                }}
                onError={() => {
                  handleMediaLoadError("تعذر تحميل الصورة للمعاينة.");
                }}
              />
            </div>
          )}

          {/* AUDIO / LEGACY VOICE VIEWPORT */}
          {isAudioOrVoice && !errorMessage && (
            <div className="w-full max-w-xl px-6 py-8 flex flex-col items-center gap-5">
              <audio
                key={`audio-${resolvedMediaSrc}-${retryCount}`}
                ref={audioRef}
                src={resolvedMediaSrc}
                preload="metadata"
                onLoadedMetadata={(e) => {
                  const a = e.currentTarget;
                  setIsLoading(false);
                  if (Number.isFinite(a.duration) && a.duration > 0) {
                    setDuration(a.duration);
                    rememberUploadedAssetMeta(
                      { id: asset.id, url: asset.url },
                      {
                        name: asset.name,
                        duration: a.duration,
                      },
                    );
                  }
                }}
                onCanPlay={() => setIsLoading(false)}
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                onPlay={() => {
                  onPauseTimeline?.();
                  setIsPlaying(true);
                }}
                onPause={() => setIsPlaying(false)}
                onEnded={() => setIsPlaying(false)}
                onError={() => {
                  handleMediaLoadError("تعذر تحميل الملف الصوتي للمعاينة.");
                }}
              />

              <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-purple-500/20 to-blue-500/20 border border-white/10 flex items-center justify-center text-purple-300 shadow-inner">
                {asset.type === "voice" ? <Mic size={30} /> : <Music size={30} />}
              </div>

              {asset.text && (
                <div className="w-full bg-white/[0.03] border border-white/[0.07] rounded-xl px-4 py-3 text-center">
                  <p className="text-xs text-gray-300 leading-relaxed line-clamp-3">
                    &ldquo;{asset.text}&rdquo;
                  </p>
                </div>
              )}

              {/* Interactive Waveform Bars */}
              <div
                className="w-full h-16 flex items-center justify-between gap-1 px-2 cursor-pointer"
                onClick={(e) => {
                  if (!duration) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const isRtl = document.dir === "rtl" || e.currentTarget.closest("[dir='rtl']");
                  const ratio = isRtl
                    ? (rect.right - e.clientX) / rect.width
                    : (e.clientX - rect.left) / rect.width;
                  handleSeek(Math.max(0, Math.min(1, ratio)) * duration);
                }}
                title="انقر للانتقال إلى موضع زمني"
              >
                {waveformBars.map((bar) => (
                  <div
                    key={bar.idx}
                    style={{ height: `${bar.heightPct}%` }}
                    className={`flex-1 rounded-full transition-colors duration-150 ${
                      bar.isPlayed
                        ? "bg-gradient-to-t from-blue-500 to-purple-400"
                        : "bg-white/15 hover:bg-white/25"
                    }`}
                  />
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Transport / Zoom Controls Bar */}
        {(isVideo || isAudioOrVoice) && !errorMessage && (
          <div className="px-5 py-3 bg-[#141720] border-t border-white/[0.06] flex items-center gap-3" dir="ltr">
            <button
              type="button"
              onClick={togglePlayPause}
              className="w-9 h-9 rounded-xl bg-blue-600 hover:bg-blue-500 text-white flex items-center justify-center transition-colors shrink-0 shadow-md shadow-blue-600/20"
              title={isPlaying ? "إيقاف مؤقت (Space)" : "تشغيل المعاينة (Space)"}
            >
              {isPlaying ? <Pause size={16} /> : <Play size={16} className="ml-0.5" />}
            </button>

            <span className="text-[11px] font-mono text-gray-300 w-12 text-right shrink-0">
              {formatTimecode(currentTime)}
            </span>

            <input
              type="range"
              min={0}
              max={duration > 0 ? duration : 1}
              step={0.05}
              value={Math.min(currentTime, duration > 0 ? duration : 1)}
              onChange={(e) => handleSeek(parseFloat(e.target.value))}
              className="flex-1 h-1.5 bg-white/15 rounded-lg appearance-none cursor-pointer accent-blue-500"
            />

            <span className="text-[11px] font-mono text-gray-400 w-12 shrink-0">
              {formatTimecode(duration)}
            </span>

            {/* Volume Control */}
            <div className="flex items-center gap-1.5 pl-2 border-l border-white/10">
              <button
                type="button"
                onClick={toggleMute}
                className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/5 transition-colors"
                title={isMuted ? "إلغاء كتم الصوت" : "كتم الصوت"}
              >
                {isMuted || volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={isMuted ? 0 : volume}
                onChange={(e) => handleVolumeChange(parseFloat(e.target.value))}
                className="w-16 h-1 bg-white/15 rounded-lg appearance-none cursor-pointer accent-blue-400"
              />
            </div>
          </div>
        )}

        {/* Image Zoom Controls Bar */}
        {isImage && !errorMessage && (
          <div className="px-5 py-2.5 bg-[#141720] border-t border-white/[0.06] flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setImageZoomMode("fit")}
              className={`px-3 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors ${
                imageZoomMode === "fit"
                  ? "bg-blue-600/20 text-blue-300 border border-blue-500/30"
                  : "bg-white/5 text-gray-400 hover:text-white"
              }`}
            >
              <Maximize2 size={13} />
              ملاءمة (Fit)
            </button>
            <button
              type="button"
              onClick={() => setImageZoomMode(1)}
              className={`px-3 py-1 rounded-lg text-xs font-mono transition-colors ${
                imageZoomMode === 1
                  ? "bg-blue-600/20 text-blue-300 border border-blue-500/30"
                  : "bg-white/5 text-gray-400 hover:text-white"
              }`}
            >
              100%
            </button>
            <button
              type="button"
              onClick={() => setImageZoomMode(1.5)}
              className={`px-3 py-1 rounded-lg text-xs font-mono flex items-center gap-1 transition-colors ${
                imageZoomMode === 1.5
                  ? "bg-blue-600/20 text-blue-300 border border-blue-500/30"
                  : "bg-white/5 text-gray-400 hover:text-white"
              }`}
            >
              <ZoomIn size={13} />
              150%
            </button>
            <button
              type="button"
              onClick={() => setImageZoomMode(2)}
              className={`px-3 py-1 rounded-lg text-xs font-mono flex items-center gap-1 transition-colors ${
                imageZoomMode === 2
                  ? "bg-blue-600/20 text-blue-300 border border-blue-500/30"
                  : "bg-white/5 text-gray-400 hover:text-white"
              }`}
            >
              <ZoomOut size={13} />
              200%
            </button>
          </div>
        )}

        {/* Footer: Metadata Badges + Explicit Add to Timeline CTA */}
        <div className="px-5 py-3.5 bg-[#161922] border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-400">
            {dimensions && (
              <span className="px-2.5 py-1 rounded-md bg-white/[0.04] border border-white/[0.07] font-mono text-gray-300">
                {dimensions.width} × {dimensions.height} px
              </span>
            )}
            {duration > 0 && (
              <span className="px-2.5 py-1 rounded-md bg-white/[0.04] border border-white/[0.07] font-mono text-gray-300">
                المدة: {formatTimecode(duration)}s
              </span>
            )}
            {sizeLabel && (
              <span className="px-2.5 py-1 rounded-md bg-white/[0.04] border border-white/[0.07] font-mono text-gray-300">
                {sizeLabel}
              </span>
            )}
            {asset.voiceName && (
              <span className="px-2.5 py-1 rounded-md bg-purple-500/10 border border-purple-500/20 text-purple-300">
                الصوت: {asset.voiceName}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                stopMediaPlayback();
                onClose();
              }}
              className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 text-xs font-medium transition-colors"
            >
              إغلاق
            </button>
            <button
              type="button"
              onClick={handleAddClick}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-lg shadow-blue-600/25 transition-all"
            >
              <Plus size={15} />
              <span>إضافة إلى التايم لاين</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

