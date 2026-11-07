// src/components/studio/ProjectHeader.tsx
"use client";

import React, { useCallback, useState, useEffect, useRef } from "react";
import {
  ArrowLeft,
  Download,
  Save,
  Sparkles,
  Zap,
  ZoomIn,
  Minus,
  Plus,
  Maximize2,
  Minimize2,
  Shield,
  LayoutTemplate,
  Layers,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { Subscription, ASPECT_RATIO_PRESETS } from "@/lib/types";
import SubscriptionStatus from "@/components/SubscriptionStatus";
import { useCredits } from "@/hooks/useCredits";
import { ZoomPreset, PreviewTransformEngine, FrameTime } from "@/lib/composition";

// ── Credit badge ──────────────────────────────────────────────────────────────
function CreditIndicatorBadge() {
  const { remainingCredits, warning, percentageUsed } = useCredits();
  const router = useRouter();

  return (
    <button
      onClick={() => router.push("/subscription")}
      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition-all cursor-pointer hover:scale-105 active:scale-95 ${
        percentageUsed >= 100
          ? "bg-red-500/10 text-red-400 border-red-500/30 hover:bg-red-500/20"
          : warning
            ? "bg-amber-500/10 text-amber-400 border-amber-500/30 hover:bg-amber-500/20"
            : "bg-[#8B5CF6]/10 text-[#8B5CF6] border-[#8B5CF6]/30 hover:bg-[#8B5CF6]/20"
      }`}
      title={`${remainingCredits} Credits remaining - Click to manage subscription`}
    >
      <Zap className="w-3.5 h-3.5 fill-current" />
      <span>⚡ {remainingCredits.toLocaleString()} Credits</span>
    </button>
  );
}

// ── Zoom steps (mirrors PreviewControls) ──────────────────────────────────────
const ZOOM_STEPS: readonly ZoomPreset[] = [0.25, 0.5, 0.75, 1.0, 1.5, 2.0];

// ── Props ─────────────────────────────────────────────────────────────────────
export interface ProjectHeaderProps {
  // Project
  projectTitle: string;
  setProjectTitle: (title: string) => void;
  projectDescription: string;
  setProjectDescription: (description: string) => void;
  isGenerating: boolean;
  isGenerateDisabled?: boolean;
  handleDownloadAll: () => void;
  handleSave?: () => void;
  subscription: Subscription | null;
  activePresetId: string;
  setActivePresetId: (id: string) => void;
  onToggleAssistant?: () => void;
  isAssistantOpen?: boolean;
  onOpenThumbnailStudio?: () => void;
  onSaveAsTemplate?: () => void;
  onOpenAssetSlots?: () => void;
  assetSlotsCount?: number;

  // Preview controls (optional — only shown when passed)
  currentTime?: number;
  fps?: number;
  compositionWidth?: number;
  compositionHeight?: number;
  /** If provided, renders the aspect-ratio picker */
  onPresetChange?: (presetId: string) => void;
  /** If provided, renders the safe-zone selector */
  activeSafeZone?: string;
  onSafeZoneChange?: (zone: string) => void;
  /** Controlled zoom — delegate to DeterministicPreviewRenderer */
  zoomMode?: ZoomPreset;
  onZoomChange?: (mode: ZoomPreset) => void;
  /** Fullscreen target ref — caller owns the element to fullscreen */
  fullscreenRef?: React.RefObject<HTMLElement>;
}

// ── Component ─────────────────────────────────────────────────────────────────
export default function ProjectHeader({
  projectTitle,
  setProjectTitle,
  projectDescription,
  setProjectDescription,
  isGenerating,
  isGenerateDisabled,
  handleDownloadAll,
  handleSave,
  subscription,
  activePresetId,
  setActivePresetId,
  onToggleAssistant,
  isAssistantOpen,
  onOpenThumbnailStudio,
  onSaveAsTemplate,
  onOpenAssetSlots,
  assetSlotsCount,
  // Preview controls
  currentTime = 0,
  fps = 30,
  compositionWidth,
  compositionHeight,
  onPresetChange,
  activeSafeZone = "none",
  onSafeZoneChange,
  zoomMode: zoomModeProp,
  onZoomChange: onZoomChangeProp,
  fullscreenRef,
}: ProjectHeaderProps) {
  const router = useRouter();

  // ── Internal zoom state (used when caller doesn't pass controlled zoom) ──
  const [internalZoom, setInternalZoom] = useState<ZoomPreset>("fit");
  const zoomMode = zoomModeProp ?? internalZoom;
  const setZoom = useCallback(
    (mode: ZoomPreset) => {
      if (onZoomChangeProp) onZoomChangeProp(mode);
      else setInternalZoom(mode);
    },
    [onZoomChangeProp],
  );

  // ── Fullscreen ──
  const [isFullscreen, setIsFullscreen] = useState(false);
  useEffect(() => {
    const handler = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", handler);
    return () => document.removeEventListener("fullscreenchange", handler);
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    const el = fullscreenRef?.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  }, [fullscreenRef]);

  // ── Zoom step handlers ──
  const handleZoomOut = useCallback(() => {
    if (zoomMode === "fit") { setZoom(0.5); return; }
    const cur = Number(zoomMode);
    const prev = [...ZOOM_STEPS].reverse().find((s) => typeof s === "number" && s < cur);
    if (prev) setZoom(prev);
  }, [zoomMode, setZoom]);

  const handleZoomIn = useCallback(() => {
    if (zoomMode === "fit") { setZoom(1.0); return; }
    const cur = Number(zoomMode);
    const next = ZOOM_STEPS.find((s) => typeof s === "number" && s > cur);
    if (next) setZoom(next);
  }, [zoomMode, setZoom]);

  // ── Timecode ──
  const timecode = FrameTime.toTimecode(
    FrameTime.secondsToFrame(currentTime, fps),
    fps,
  );

  // ── Has preview props? ──
  const hasPreview = !!(onPresetChange || onSafeZoneChange || onZoomChangeProp || compositionWidth);

  return (
    <div className="flex items-center justify-between px-4 h-full w-full gap-3 overflow-x-auto">

      {/* ── LEFT: Back + Title ── */}
      <div className="flex items-center gap-4 whitespace-nowrap shrink-0">
        <button
          onClick={() => router.push("/projects")}
          className="p-2 hover:bg-white/5 rounded-lg transition-colors"
          title="Back to projects"
        >
          <ArrowLeft className="w-5 h-5 text-studio-text" />
        </button>
        <input
          type="text"
          value={projectTitle}
          onChange={(e) => setProjectTitle(e.target.value)}
          className="text-lg font-semibold bg-transparent focus:outline-none focus:ring-0 border-0 p-0 text-studio-text w-40 truncate"
          placeholder="Project name"
        />
      </div>

      {/* ── CENTER: Preview Controls ── */}
      {hasPreview && (
        <div className="flex items-center gap-2 flex-1 justify-center min-w-0">
          {/* Floating pill wrapper */}
          <div className="flex items-center gap-2.5 px-3 py-1.5 bg-[#03101C]/90 backdrop-blur-md border border-[#00B4D8]/20 rounded-lg text-xs text-[#E0E1DD] select-none shadow-lg flex-wrap">

            {/* A: Aspect ratio preset picker */}
            {onPresetChange && (
              <div className="flex items-center gap-1.5 bg-[#0A2540]/90 px-2.5 py-1 rounded-md border border-[#00B4D8]/30 hover:border-[#00B4D8]/60 transition-colors">
                <LayoutTemplate className="w-3.5 h-3.5 text-[#00B4D8] shrink-0" />
                <select
                  value={activePresetId}
                  onChange={(e) => { setActivePresetId(e.target.value); onPresetChange(e.target.value); }}
                  className="bg-transparent text-xs text-[#00B4D8] font-bold outline-none cursor-pointer pr-1"
                  title="Project Composition & Aspect Ratio"
                >
                  {ASPECT_RATIO_PRESETS.map((p) => (
                    <option key={p.id} value={p.id} className="bg-[#03131F] text-gray-200">
                      {p.name} ({p.width}×{p.height})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Resolution badge (when no picker) */}
            {!onPresetChange && compositionWidth && compositionHeight && (
              <span className="px-2 py-0.5 rounded-md bg-[#0A2540]/90 text-[#00B4D8] font-mono font-bold border border-[#00B4D8]/30 text-[11px]">
                {compositionWidth}×{compositionHeight}
              </span>
            )}

            {/* Timecode */}
            <span className="font-mono text-gray-200 font-semibold tracking-wider px-2 py-0.5 rounded bg-white/5 border border-white/10 text-[11px]">
              {timecode}
            </span>

            {/* Safe zone */}
            {onSafeZoneChange && (
              <div className="flex items-center gap-1 bg-[#0A2540]/60 px-2 py-1 rounded-md border border-[#00B4D8]/15 hover:border-[#00B4D8]/30 transition-colors">
                <Shield className="w-3.5 h-3.5 text-[#00B4D8] shrink-0" />
                <select
                  value={activeSafeZone}
                  onChange={(e) => onSafeZoneChange(e.target.value)}
                  className="bg-transparent text-xs text-gray-300 outline-none cursor-pointer pr-1"
                  title="Safe Zone Guides Overlay"
                >
                  <option value="none" className="bg-[#03131F] text-gray-300">Guides: Off</option>
                  <option value="tiktok" className="bg-[#03131F] text-gray-300">TikTok</option>
                  <option value="shorts" className="bg-[#03131F] text-gray-300">Shorts</option>
                  <option value="reels" className="bg-[#03131F] text-gray-300">Reels</option>
                </select>
              </div>
            )}

            {/* Separator */}
            <div className="h-4 w-px bg-white/15" />

            {/* B: Zoom controls */}
            <div className="flex items-center gap-1">
              <button
                onClick={handleZoomOut}
                disabled={zoomMode === 0.25}
                className="p-1 rounded hover:bg-white/10 text-gray-300 hover:text-white transition-colors disabled:opacity-30 disabled:pointer-events-none"
                title="Zoom Out"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>

              <div className="flex items-center gap-1 bg-[#0A2540]/60 px-2 py-0.5 rounded-md border border-[#00B4D8]/15">
                <ZoomIn className="w-3.5 h-3.5 text-[#00B4D8]" />
                <select
                  value={zoomMode}
                  onChange={(e) => {
                    const val = e.target.value;
                    const num = Number(val);
                    setZoom(isNaN(num) ? (val as ZoomPreset) : (num as ZoomPreset));
                  }}
                  className="bg-transparent text-xs text-gray-200 outline-none cursor-pointer pr-1 font-mono font-medium"
                  title="Viewport Zoom Level"
                >
                  {PreviewTransformEngine.ZOOM_PRESETS.map((p) => (
                    <option key={String(p.id)} value={p.id} className="bg-[#03131F] text-gray-300">
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              <button
                onClick={handleZoomIn}
                disabled={zoomMode === 2.0}
                className="p-1 rounded hover:bg-white/10 text-gray-300 hover:text-white transition-colors disabled:opacity-30 disabled:pointer-events-none"
                title="Zoom In"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>

              <button
                onClick={() => setZoom("fit")}
                className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors border ${
                  zoomMode === "fit"
                    ? "bg-[#00B4D8]/20 border-[#00B4D8]/50 text-[#00B4D8]"
                    : "bg-white/5 border-white/10 text-gray-400 hover:text-white hover:bg-white/10"
                }`}
                title="Fit to Viewport"
              >
                Fit
              </button>

              <button
                onClick={handleToggleFullscreen}
                className="p-1.5 rounded hover:bg-[#00B4D8]/20 text-gray-300 hover:text-white transition-colors border border-transparent hover:border-[#00B4D8]/30"
                title={isFullscreen ? "Exit Fullscreen" : "Fullscreen Preview"}
              >
                {isFullscreen ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── RIGHT: Action Buttons ── */}
      <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
        {subscription && <SubscriptionStatus subscription={subscription} />}

        <CreditIndicatorBadge />

        {handleSave && (
          <button
            onClick={handleSave}
            className="p-2 bg-studio-panel hover:bg-studio-panel/80 rounded-lg transition-colors border border-studio-border"
            title="Save Project"
          >
            <Save className="w-5 h-5 text-studio-text" />
          </button>
        )}

        {onOpenAssetSlots && (
          <button
            onClick={onOpenAssetSlots}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-purple-500/10 hover:bg-purple-500/20 border border-purple-500/30 hover:border-purple-500/60 text-purple-300 hover:text-white rounded-lg transition-all text-xs font-semibold shadow-sm hover:scale-105 active:scale-95"
            title="استبدال أصول القالب الذكية (Asset Slots)"
          >
            <Layers className="w-3.5 h-3.5 text-purple-400" />
            <span>خانات الاستبدال{assetSlotsCount ? ` (${assetSlotsCount})` : ''}</span>
          </button>
        )}

        {onSaveAsTemplate && (
          <button
            onClick={onSaveAsTemplate}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-gradient-to-r from-[#00A6FB]/20 to-blue-600/20 hover:from-[#00A6FB]/30 hover:to-blue-600/30 border border-[#00A6FB]/50 hover:border-[#00A6FB] text-cyan-300 hover:text-white rounded-lg transition-all text-xs font-bold shadow-sm hover:scale-105 active:scale-95"
            title="حفظ المشروع كقالب شخصي قابل لإعادة الاستخدام (Save as Template)"
          >
            <LayoutTemplate className="w-3.5 h-3.5 text-[#00A6FB]" />
            <span>حفظ كقالب</span>
          </button>
        )}

        {onToggleAssistant && (
          <button
            onClick={onToggleAssistant}
            className={`p-2 rounded-lg transition-colors border flex items-center gap-2 ${
              isAssistantOpen
                ? "bg-purple-900/30 border-purple-500/50 text-purple-400"
                : "bg-studio-panel hover:bg-studio-panel/80 border-studio-border text-studio-text"
            }`}
            title="Toggle AI Assistant"
          >
            <Sparkles className="w-5 h-5" />
            <span className="text-sm font-bold">AI Assistant</span>
          </button>
        )}

        {onOpenThumbnailStudio && (
          <button
            onClick={onOpenThumbnailStudio}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-gradient-to-r from-[#00A6FB]/20 via-purple-600/20 to-[#00A6FB]/20 hover:from-[#00A6FB]/30 hover:to-purple-600/30 border border-[#00A6FB]/50 hover:border-[#00A6FB] text-cyan-300 hover:text-white rounded-lg transition-all cursor-pointer font-extrabold text-xs shadow-md hover:scale-105 active:scale-95"
            title="فتح استوديو الصور المصغرة بالذكاء الاصطناعي (AI Thumbnail Studio)"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#00A6FB] fill-[#00A6FB]/30 animate-pulse" />
            <span>صورة مصغرة AI</span>
          </button>
        )}

        <button
          onClick={handleDownloadAll}
          className="p-2 bg-studio-panel hover:bg-studio-panel/80 rounded-lg transition-colors border border-studio-border"
          title="Download All"
        >
          <Download className="w-5 h-5 text-studio-text" />
        </button>
      </div>
    </div>
  );
}
