// src/components/studio/ProjectHeader.tsx
"use client";

import React, { useCallback, useState, useEffect, useRef } from "react";
import {
  ArrowLeft,
  Download,
  Save,
  Zap,
  Minus,
  Plus,
  Maximize2,
  Minimize2,
  Shield,
  LayoutTemplate,
  Layers,
  Check,
  Loader2,
  AlertCircle,
  ChevronDown,
  SlidersHorizontal,
  Crown,
  Image as ImageIcon,
  ExternalLink,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { Subscription, ASPECT_RATIO_PRESETS } from "@/lib/types";
import { useCredits } from "@/hooks/useCredits";
import { ZoomPreset, PreviewTransformEngine, FrameTime } from "@/lib/composition";
import type { ProjectSaveStatus } from "./studio-page/hooks/usePersistence";
import type { AIGenerationCenterController } from "./ai-generation-center/useAIGenerationCenter";
import PersistentTaskIndicator from "./ai-generation-center/PersistentTaskIndicator";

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
  saveStatus?: ProjectSaveStatus;
  subscription: Subscription | null;
  activePresetId: string;
  setActivePresetId: (id: string) => void;
  onOpenThumbnailStudio?: () => void;
  onSaveAsTemplate?: () => void;
  onOpenAssetSlots?: () => void;
  assetSlotsCount?: number;
  aiGenerationCenter?: AIGenerationCenterController;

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
  saveStatus = "saved",
  subscription,
  activePresetId,
  setActivePresetId,
  onOpenThumbnailStudio,
  onSaveAsTemplate,
  onOpenAssetSlots,
  assetSlotsCount = 0,
  aiGenerationCenter,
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
  const {
    remainingCredits,
    monthlyCredits,
    percentageUsed,
    warning: creditWarning,
    plan: creditPlan,
    unlimited: creditsUnlimited,
  } = useCredits();

  // ── Popover states ──
  const [isProjectMenuOpen, setIsProjectMenuOpen] = useState(false);
  const [isUsageMenuOpen, setIsUsageMenuOpen] = useState(false);
  const projectMenuRef = useRef<HTMLDivElement>(null);
  const usageMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        projectMenuRef.current &&
        !projectMenuRef.current.contains(e.target as Node)
      ) {
        setIsProjectMenuOpen(false);
      }
      if (
        usageMenuRef.current &&
        !usageMenuRef.current.contains(e.target as Node)
      ) {
        setIsUsageMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsProjectMenuOpen(false);
        setIsUsageMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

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
    if (zoomMode === "fit") {
      setZoom(0.5);
      return;
    }
    const cur = Number(zoomMode);
    const prev = [...ZOOM_STEPS]
      .reverse()
      .find((s) => typeof s === "number" && s < cur);
    if (prev) setZoom(prev);
  }, [zoomMode, setZoom]);

  const handleZoomIn = useCallback(() => {
    if (zoomMode === "fit") {
      setZoom(1.0);
      return;
    }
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
  const hasPreview = !!(
    onPresetChange ||
    onSafeZoneChange ||
    onZoomChangeProp ||
    compositionWidth
  );

  const isCreditsDepleted = !creditsUnlimited && percentageUsed >= 100;
  const charRemaining = subscription?.remaining_chars ?? 0;
  const charMax = subscription?.plan?.max_chars ?? 0;
  const charPercentRemaining =
    charMax > 0 ? Math.max(0, Math.min(100, (charRemaining / charMax) * 100)) : 0;

  return (
    <div className="flex items-center justify-between h-full w-full px-3 gap-2 bg-[#0b0e14] text-slate-200">
      {/* ══════════════════════════════════════════════════════════════════════
          REGION A: PROJECT HEADER (Navigation, Title, Save Status, Undo/Redo, Settings)
          ══════════════════════════════════════════════════════════════════════ */}
      <div className="flex items-center gap-1.5 min-w-0 flex-1">
        {/* Back to Projects */}
        <button
          onClick={() => router.push(`/${typeof window !== "undefined" && window.location.pathname.startsWith("/en") ? "en" : "ar"}/projects`)}
          className="h-8 w-8 flex items-center justify-center rounded-md bg-[#111620] hover:bg-[#182030] border border-[#1e2636] hover:border-[#2c384e] text-slate-300 hover:text-white transition-colors shrink-0"
          title="العودة إلى المشاريع (Back to Projects)"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>

        {/* Project Name Input */}
        <div className="relative flex items-center min-w-0">
          <input
            type="text"
            value={projectTitle}
            onChange={(e) => setProjectTitle(e.target.value)}
            className="h-8 px-2.5 rounded-md bg-transparent hover:bg-[#111620] focus:bg-[#111620] border border-transparent hover:border-[#1e2636] focus:border-[#0096c7]/60 text-[13px] font-semibold text-slate-100 placeholder:text-slate-500 focus:outline-none w-[115px] xl:w-[165px] 2xl:w-[215px] truncate transition-colors"
            placeholder="اسم المشروع..."
            title={projectTitle || "اسم المشروع"}
          />
        </div>

        {/* Save Status Indicator (Display-Only: Saving, Saved, Unsaved Changes, Error) */}
        <div
          role="status"
          aria-live="polite"
          className={`h-7 px-2 rounded-md flex items-center gap-1.5 text-[11px] font-medium border select-none shrink-0 ${
            saveStatus === "error"
              ? "bg-red-500/10 border-red-500/30 text-red-300"
              : saveStatus === "unsaved"
                ? "bg-amber-500/10 border-amber-500/25 text-amber-300"
                : "border-transparent text-slate-400"
          }`}
          title={
            saveStatus === "saving"
              ? "جاري حفظ التغييرات تلقائياً... (Saving...)"
              : saveStatus === "error"
                ? "تعذر الحفظ التلقائي — اضغط على زر حفظ لإعادة المحاولة (Save Error)"
                : saveStatus === "unsaved"
                  ? "تغييرات غير محفوظة (Unsaved Changes)"
                  : "تم تأكيد حفظ جميع التغييرات (Saved)"
          }
        >
          {saveStatus === "saving" ? (
            <>
              <Loader2 className="w-3 h-3 text-sky-400 animate-spin shrink-0" />
              <span className="hidden 2xl:inline text-sky-300">جاري الحفظ...</span>
            </>
          ) : saveStatus === "error" ? (
            <>
              <AlertCircle className="w-3 h-3 text-red-400 shrink-0" />
              <span className="hidden xl:inline text-red-300">خطأ في الحفظ</span>
            </>
          ) : saveStatus === "unsaved" ? (
            <>
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
              <span className="hidden 2xl:inline text-amber-300">غير محفوظ</span>
            </>
          ) : (
            <>
              <Check className="w-3 h-3 text-emerald-400 shrink-0" />
              <span className="hidden 2xl:inline text-slate-400">محفوظ</span>
            </>
          )}
        </div>

        {/* Project Settings / Template Menu */}
        <div className="relative shrink-0" ref={projectMenuRef}>
          <button
            type="button"
            onClick={() => {
              setIsUsageMenuOpen(false);
              setIsProjectMenuOpen((prev) => !prev);
            }}
            className={`h-8 px-2 rounded-md border flex items-center gap-1 text-xs font-medium transition-colors ${
              isProjectMenuOpen
                ? "bg-[#182030] border-[#2e3b52] text-white"
                : "bg-[#111620] hover:bg-[#182030] border-[#1e2636] hover:border-[#2c384e] text-slate-300"
            }`}
            title="إعدادات المشروع والقوالب (Project Settings & Templates)"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
            <span className="hidden 2xl:inline">إعدادات</span>
            {assetSlotsCount > 0 && (
              <span className="px-1 py-0.2 rounded bg-sky-500/20 text-sky-300 border border-sky-500/30 text-[10px] font-mono">
                {assetSlotsCount}
              </span>
            )}
            <ChevronDown className="w-3 h-3 text-slate-500" />
          </button>

          {isProjectMenuOpen && (
            <div className="absolute start-0 top-full mt-1.5 w-72 rounded-lg bg-[#111620] border border-[#242f42] shadow-2xl p-3 z-[120] text-xs space-y-3">
              <div className="space-y-1.5">
                <label className="block text-[11px] font-semibold text-slate-400">
                  وصف المشروع
                </label>
                <textarea
                  value={projectDescription}
                  onChange={(e) => setProjectDescription(e.target.value)}
                  rows={2}
                  className="w-full p-2 rounded-md bg-[#0b0e14] border border-[#1e2636] focus:border-[#0096c7] text-xs text-slate-200 focus:outline-none resize-none"
                  placeholder="وصف مختصر للمشروع..."
                />
              </div>

              {(onSaveAsTemplate || onOpenAssetSlots) && (
                <div className="pt-2 border-t border-[#1e2636] space-y-1">
                  {onSaveAsTemplate && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsProjectMenuOpen(false);
                        onSaveAsTemplate();
                      }}
                      className="w-full h-8 px-2.5 rounded-md hover:bg-[#182030] text-slate-200 flex items-center justify-between transition-colors"
                    >
                      <span className="flex items-center gap-2">
                        <LayoutTemplate className="w-3.5 h-3.5 text-sky-400" />
                        <span>حفظ المشروع كقالب</span>
                      </span>
                      <span className="text-[10px] text-slate-500">Template</span>
                    </button>
                  )}

                  {onOpenAssetSlots && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsProjectMenuOpen(false);
                        onOpenAssetSlots();
                      }}
                      className="w-full h-8 px-2.5 rounded-md hover:bg-[#182030] text-slate-200 flex items-center justify-between transition-colors"
                    >
                      <span className="flex items-center gap-2">
                        <Layers className="w-3.5 h-3.5 text-sky-400" />
                        <span>خانات الاستبدال الذكية</span>
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-sky-300 font-mono text-[10px]">
                        {assetSlotsCount}
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ══════════════════════════════════════════════════════════════════════
          REGION B: PREVIEW & CANVAS CONTROLS (Aspect Ratio, Timecode, Guides, Zoom, Fit, Fullscreen)
          ══════════════════════════════════════════════════════════════════════ */}
      {hasPreview && (
        <div className="flex items-center justify-center shrink-0">
          <div className="h-8 px-1.5 bg-[#111620] border border-[#1e2636] rounded-md flex items-center gap-1 text-xs">
            {/* 1. Composition Resolution & Aspect Ratio */}
            {onPresetChange && (
              <div className="h-6 px-2 rounded bg-[#161d2a] border border-[#242f42] hover:border-[#33415c] flex items-center gap-1.5 transition-colors">
                <LayoutTemplate className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <select
                  dir="ltr"
                  value={activePresetId}
                  onChange={(e) => {
                    setActivePresetId(e.target.value);
                    onPresetChange(e.target.value);
                  }}
                  className="bg-transparent text-[11px] font-medium text-slate-200 outline-none cursor-pointer max-w-[130px] xl:max-w-[175px] truncate"
                  title="أبعاد ودقة المشروع (Composition Resolution & Aspect Ratio)"
                >
                  {ASPECT_RATIO_PRESETS.map((p) => (
                    <option
                      key={p.id}
                      value={p.id}
                      className="bg-[#0b0e14] text-slate-200"
                    >
                      {p.name} ({p.width}×{p.height})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {!onPresetChange && compositionWidth && compositionHeight && (
              <span
                dir="ltr"
                className="h-6 px-2 rounded bg-[#161d2a] text-sky-300 font-mono font-semibold border border-[#242f42] text-[11px] flex items-center"
              >
                {compositionWidth}×{compositionHeight}
              </span>
            )}

            {/* 2. Frame-Accurate Timecode */}
            <span
              dir="ltr"
              className="h-6 px-2 rounded bg-[#0b0e14] border border-[#1c2331] font-mono tabular-nums text-[11px] font-semibold text-slate-200 tracking-tight flex items-center"
              title="التوقيت الزمني الدقيق (Timecode)"
            >
              {timecode}
            </span>

            {/* 3. Guides / Safe-Zone Toggle */}
            {onSafeZoneChange && (
              <div
                className={`h-6 px-1.5 rounded border flex items-center gap-1 transition-colors ${
                  activeSafeZone !== "none"
                    ? "bg-sky-500/15 border-sky-500/40 text-sky-300"
                    : "bg-[#0b0e14] border-[#1c2331] hover:border-[#2c384e] text-slate-300"
                }`}
              >
                <Shield
                  className={`w-3.5 h-3.5 shrink-0 ${
                    activeSafeZone !== "none" ? "text-sky-400" : "text-slate-400"
                  }`}
                />
                <select
                  dir="ltr"
                  value={activeSafeZone}
                  onChange={(e) => onSafeZoneChange(e.target.value)}
                  className="bg-transparent text-[11px] font-medium outline-none cursor-pointer"
                  title="خطوط الإرشاد والمناطق الآمنة (Safe Zone Guides)"
                >
                  <option value="none" className="bg-[#0b0e14] text-slate-300">
                    Guides: Off
                  </option>
                  <option value="tiktok" className="bg-[#0b0e14] text-slate-200">
                    TikTok
                  </option>
                  <option value="shorts" className="bg-[#0b0e14] text-slate-200">
                    Shorts
                  </option>
                  <option value="reels" className="bg-[#0b0e14] text-slate-200">
                    Reels
                  </option>
                </select>
              </div>
            )}

            <div className="h-4 w-px bg-[#1e2636] mx-0.5" />

            {/* 4. Canvas Zoom & Fit Controls */}
            <div className="flex items-center gap-0.5" dir="ltr">
              <button
                type="button"
                onClick={handleZoomOut}
                disabled={zoomMode === 0.25}
                className="h-6 w-6 flex items-center justify-center rounded hover:bg-[#182030] text-slate-400 hover:text-white transition-colors disabled:opacity-30 disabled:pointer-events-none"
                title="تصغير المعاينة (Zoom Out)"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>

              <div className="h-6 px-1.5 rounded bg-[#0b0e14] border border-[#1c2331] flex items-center">
                <select
                  value={zoomMode}
                  onChange={(e) => {
                    const val = e.target.value;
                    const num = Number(val);
                    setZoom(
                      isNaN(num) ? (val as ZoomPreset) : (num as ZoomPreset),
                    );
                  }}
                  className="bg-transparent text-[11px] text-slate-200 outline-none cursor-pointer font-mono font-medium"
                  title="مستوى تكبير المعاينة (Canvas Zoom)"
                >
                  {PreviewTransformEngine.ZOOM_PRESETS.map((p) => (
                    <option
                      key={String(p.id)}
                      value={p.id}
                      className="bg-[#0b0e14] text-slate-200"
                    >
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={handleZoomIn}
                disabled={zoomMode === 2.0}
                className="h-6 w-6 flex items-center justify-center rounded hover:bg-[#182030] text-slate-400 hover:text-white transition-colors disabled:opacity-30 disabled:pointer-events-none"
                title="تكبير المعاينة (Zoom In)"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setZoom("fit")}
                className={`h-6 px-2 rounded text-[11px] font-medium transition-colors border ${
                  zoomMode === "fit"
                    ? "bg-sky-500/15 border-sky-500/40 text-sky-300"
                    : "bg-[#0b0e14] border-[#1c2331] text-slate-400 hover:text-white hover:bg-[#182030]"
                }`}
                title="ملائمة حجم شاشة المعاينة (Fit to Canvas)"
              >
                Fit
              </button>

              {/* 5. Fullscreen Preview */}
              <button
                type="button"
                onClick={handleToggleFullscreen}
                className="h-6 w-6 flex items-center justify-center rounded hover:bg-[#182030] text-slate-400 hover:text-white transition-colors"
                title={
                  isFullscreen
                    ? "إنهاء ملء الشاشة (Exit Fullscreen)"
                    : "معاينة بملء الشاشة (Fullscreen Preview)"
                }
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

      {/* ══════════════════════════════════════════════════════════════════════
          REGION C: PRIMARY ACTION AREA (Usage Menu, AI Tools, Save, Prominent Export)
          ══════════════════════════════════════════════════════════════════════ */}
      <div className="flex items-center justify-end gap-1.5 min-w-0 flex-1">
        {/* 1. Compact Account / Usage / Quotas Menu */}
        <div className="relative shrink-0" ref={usageMenuRef}>
          <button
            type="button"
            onClick={() => {
              setIsProjectMenuOpen(false);
              setIsUsageMenuOpen((prev) => !prev);
            }}
            className={`h-8 px-2.5 rounded-md border flex items-center gap-1.5 text-xs font-medium transition-colors ${
              isCreditsDepleted
                ? "bg-red-500/10 border-red-500/30 text-red-300 hover:bg-red-500/15"
                : creditWarning
                  ? "bg-amber-500/10 border-amber-500/30 text-amber-300 hover:bg-amber-500/15"
                  : isUsageMenuOpen
                    ? "bg-[#182030] border-[#2e3b52] text-white"
                    : "bg-[#111620] hover:bg-[#182030] border-[#1e2636] hover:border-[#2c384e] text-slate-200"
            }`}
            title="الرصيد وحالة الاشتراك (Credits & Subscription Usage)"
          >
            <Zap
              className={`w-3.5 h-3.5 shrink-0 ${
                isCreditsDepleted
                  ? "text-red-400"
                  : creditWarning
                    ? "text-amber-400"
                    : "text-amber-400"
              }`}
            />
            <span dir="ltr" className="font-mono text-[11px] font-semibold">
              {creditsUnlimited ? "∞" : remainingCredits.toLocaleString()}
            </span>
            <ChevronDown className="w-3 h-3 text-slate-500" />
          </button>

          {isUsageMenuOpen && (
            <div className="absolute end-0 top-full mt-1.5 w-72 rounded-lg bg-[#111620] border border-[#242f42] shadow-2xl p-3.5 z-[120] text-xs space-y-3">
              {/* Credits Wallet */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 font-semibold text-slate-200">
                    <Zap className="w-3.5 h-3.5 text-amber-400" />
                    <span>رصيد الذكاء الاصطناعي</span>
                  </span>
                  <span className="text-[11px] text-slate-400 font-medium">
                    {creditPlan?.displayName || "الباقة الحالية"}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono" dir="ltr">
                  <span>{creditsUnlimited ? "Unlimited" : `${remainingCredits.toLocaleString()} left`}</span>
                  {!creditsUnlimited && <span>/ {monthlyCredits.toLocaleString()}</span>}
                </div>
                <div className="w-full h-1.5 bg-[#0b0e14] rounded-full overflow-hidden border border-[#1e2636]">
                  <div
                    className={`h-full rounded-full transition-all ${
                      isCreditsDepleted
                        ? "bg-red-500"
                        : creditWarning
                          ? "bg-amber-400"
                          : "bg-sky-500"
                    }`}
                    style={{
                      width: `${creditsUnlimited ? 100 : Math.max(0, Math.min(100, 100 - percentageUsed))}%`,
                    }}
                  />
                </div>
              </div>

              {/* Subscription Character Quota */}
              {subscription && (
                <div className="pt-2.5 border-t border-[#1e2636] space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 font-semibold text-slate-200">
                      <Crown className="w-3.5 h-3.5 text-amber-400" />
                      <span>رصيد الأحرف الصوتية</span>
                    </span>
                    <span className="text-[11px] text-sky-400 font-semibold">
                      {subscription.plan.name}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>متبقي {charRemaining.toLocaleString("en-US")} حرف</span>
                    <span dir="ltr" className="font-mono">
                      {Math.round(charPercentRemaining)}%
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-[#0b0e14] rounded-full overflow-hidden border border-[#1e2636]">
                    <div
                      className="h-full bg-emerald-500 rounded-full transition-all"
                      style={{ width: `${charPercentRemaining}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Read-Only Asset Usage Counter (when template slots exist) */}
              {assetSlotsCount > 0 && (
                <div className="pt-2.5 border-t border-[#1e2636] flex items-center justify-between text-[11px] text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-sky-400" />
                    <span>خانات أصول القالب النشطة</span>
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-sky-300 font-mono text-[10px]">
                    {assetSlotsCount}
                  </span>
                </div>
              )}

              {/* Manage Subscription Link */}
              <div className="pt-2 border-t border-[#1e2636]">
                <button
                  type="button"
                  onClick={() => {
                    setIsUsageMenuOpen(false);
                    router.push(`/${typeof window !== "undefined" && window.location.pathname.startsWith("/en") ? "en" : "ar"}/subscription`);
                  }}
                  className="w-full h-8 px-2.5 rounded-md bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 text-sky-300 flex items-center justify-between font-medium transition-colors"
                >
                  <span>إدارة الباقة والاشتراك</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 1b. Persistent AI Generation Center Indicator */}
        {aiGenerationCenter && (
          <PersistentTaskIndicator controller={aiGenerationCenter} />
        )}

        {/* 2. AI Image / Thumbnail Generation */}
        {onOpenThumbnailStudio && (
          <button
            type="button"
            onClick={onOpenThumbnailStudio}
            className="h-8 px-2.5 rounded-md bg-[#111620] hover:bg-[#182030] border border-[#1e2636] hover:border-[#2c384e] text-slate-200 hover:text-white text-xs font-medium flex items-center gap-1.5 transition-colors shrink-0"
            title="استوديو الصور المصغرة وتوليد الصور بالذكاء الاصطناعي (AI Image & Thumbnail Studio)"
          >
            <ImageIcon className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span className="hidden 2xl:inline">صورة مصغرة AI</span>
            <span className="hidden xl:inline 2xl:hidden">صورة AI</span>
          </button>
        )}

        {/* 3. Save Project */}
        {handleSave && (
          <button
            type="button"
            onClick={handleSave}
            disabled={saveStatus === "saving"}
            className="h-8 px-2.5 rounded-md bg-[#111620] hover:bg-[#182030] border border-[#1e2636] hover:border-[#2c384e] text-slate-200 hover:text-white text-xs font-medium flex items-center gap-1.5 transition-colors disabled:opacity-50 disabled:pointer-events-none shrink-0"
            title="حفظ المشروع (Save Project)"
          >
            {saveStatus === "saving" ? (
              <Loader2 className="w-3.5 h-3.5 text-sky-400 animate-spin shrink-0" />
            ) : (
              <Save className="w-3.5 h-3.5 text-slate-300 shrink-0" />
            )}
            <span className="hidden xl:inline">حفظ</span>
          </button>
        )}

        {/* 4. Export (Visually Prominent Primary CTA) */}
        <button
          type="button"
          onClick={handleDownloadAll}
          disabled={isGenerateDisabled || isGenerating}
          className="h-8 px-3.5 rounded-md bg-[#2563eb] hover:bg-[#3b82f6] active:bg-[#1d4ed8] text-white border border-blue-400/25 text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-colors disabled:opacity-50 disabled:pointer-events-none shrink-0"
          title="تصدير الفيديو (Export Video)"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>تصدير</span>
        </button>
      </div>
    </div>
  );
}
