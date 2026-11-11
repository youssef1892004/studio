import React, { useState, useRef, useEffect } from "react";
import {
  Play,
  Pause,
  ZoomIn,
  ZoomOut,
  Scissors,
  MousePointer2,
  Trash2,
  Undo2,
  Redo2,
  Plus,
  SkipBack,
  LayoutTemplate,
  Maximize,
  Minimize2,
  Volume2,
  Film,
  Music,
  ChevronDown,
} from "lucide-react";

interface StudioToolbarProps {
  isPlaying: boolean;
  onPlayPause: () => void;
  onSeekStart: () => void;

  // Zoom
  zoomLevel: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomChange: (level: number) => void;
  onFitToTimeline?: () => void;

  // Tools
  activeTool: "select" | "razor";
  onToolChange: (tool: "select" | "razor") => void;

  // Edit Actions
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onDelete: () => void;
  onSplit: () => void; // Trigger split action (if cursor is set)
  canSplit?: boolean;

  // Layers
  onAddLayer: (trackType?: "visual" | "audio") => void;

  // Time Display
  currentTime: number;
  totalDuration?: number;

  // [CREATOR MODE]
  isCreatorMode?: boolean;
  onToggleCreatorMode?: () => void;
  creatorPlatform?: "tiktok" | "reels" | "shorts";
  onPlatformChange?: (platform: "tiktok" | "reels" | "shorts") => void;

  // Media Controls
  onToggleFullscreen?: () => void;
  activeVolume?: number;
  onVolumeChange?: (vol: number) => void;
}

const formatTimecode = (time: number, includeHours = false) => {
  if (isNaN(time) || time < 0) return includeHours ? "00:00:00:00" : "00:00:00";
  const totalFrames = Math.round(time * 30);
  const frames = (totalFrames % 30).toString().padStart(2, "0");
  const totalSeconds = Math.floor(totalFrames / 30);
  const seconds = (totalSeconds % 60).toString().padStart(2, "0");
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = (totalMinutes % 60).toString().padStart(2, "0");
  const hours = Math.floor(totalMinutes / 60);

  if (includeHours || hours > 0) {
    return `${hours.toString().padStart(2, "0")}:${minutes}:${seconds}:${frames}`;
  }
  return `${minutes}:${seconds}:${frames}`;
};

const StudioToolbar: React.FC<StudioToolbarProps> = ({
  isPlaying,
  onPlayPause,
  onSeekStart,
  zoomLevel,
  onZoomIn,
  onZoomOut,
  onZoomChange,
  onFitToTimeline,
  activeTool,
  onToolChange,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  onDelete,
  onSplit,
  canSplit,
  onAddLayer,
  currentTime,
  totalDuration,

  // Creator Mode
  isCreatorMode,
  onToggleCreatorMode,
  creatorPlatform,
  onPlatformChange,

  // Media
  onToggleFullscreen,
  activeVolume = 1,
  onVolumeChange,
}) => {
  const [isAddTrackMenuOpen, setIsAddTrackMenuOpen] = useState(false);
  const addTrackMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isAddTrackMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        addTrackMenuRef.current &&
        !addTrackMenuRef.current.contains(e.target as Node)
      ) {
        setIsAddTrackMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsAddTrackMenuOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isAddTrackMenuOpen]);

  return (
    <div
      className="h-11 bg-[#111318] border-t border-b border-[#1f242d] flex items-center justify-between px-3 z-50 select-none relative"
      dir="ltr"
    >
      {/* LEFT: History, Tool Switcher & Clip Actions */}
      <div className="flex items-center gap-1.5">
        {/* Undo / Redo */}
        <div className="flex items-center bg-[#171a21] rounded-md p-0.5 border border-[#252b36]">
          <button
            onClick={onUndo}
            disabled={!canUndo}
            className="p-1.5 text-[#a0aab8] hover:text-white hover:bg-[#232834] rounded disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
            title="تراجع (Undo) [Ctrl+Z]"
          >
            <Undo2 size={15} />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            className="p-1.5 text-[#a0aab8] hover:text-white hover:bg-[#232834] rounded disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
            title="إعادة (Redo) [Ctrl+Y]"
          >
            <Redo2 size={15} />
          </button>
        </div>

        <div className="w-px h-5 bg-[#232834] mx-0.5" />

        {/* Tool Switcher: Select (V) / Razor (C) */}
        <div className="flex items-center bg-[#171a21] rounded-md p-0.5 border border-[#252b36]">
          <button
            onClick={() => onToolChange("select")}
            className={`px-2 py-1 rounded flex items-center gap-1 text-[11px] font-medium transition-colors ${
              activeTool === "select"
                ? "bg-[#2b3548] text-white shadow-sm border border-[#3e4c66]"
                : "text-[#8b95a5] hover:text-white hover:bg-[#202530]"
            }`}
            title="أداة التحديد والتحريك (Selection Tool) [V]"
          >
            <MousePointer2 size={13} />
            <span className="hidden md:inline">تحديد</span>
          </button>
          <button
            onClick={() => onToolChange("razor")}
            className={`px-2 py-1 rounded flex items-center gap-1 text-[11px] font-medium transition-colors ${
              activeTool === "razor"
                ? "bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-sm"
                : "text-[#8b95a5] hover:text-white hover:bg-[#202530]"
            }`}
            title="أداة الشفرة للتقسيم المباشر (Razor Tool) [C]"
          >
            <Scissors size={13} />
            <span className="hidden md:inline">شفرة</span>
          </button>
        </div>

        <div className="w-px h-5 bg-[#232834] mx-0.5" />

        {/* Clip Actions: Split at Playhead (S) & Delete (Del) */}
        <div className="flex items-center bg-[#171a21] rounded-md p-0.5 border border-[#252b36]">
          <button
            onClick={onSplit}
            disabled={canSplit !== undefined ? !canSplit : false}
            className="px-2 py-1 text-[#a0aab8] hover:text-white hover:bg-[#232834] rounded flex items-center gap-1 text-[11px] font-medium transition-colors disabled:opacity-30 disabled:hover:bg-transparent disabled:cursor-not-allowed"
            title={
              canSplit === false
                ? "حدد عنصراً أو ضع المؤشر فوق العنصر للتقسيم"
                : "تقسيم عند مؤشر التشغيل (Split at Playhead) [S]"
            }
          >
            <Scissors size={14} />
            <span className="hidden lg:inline">تقسيم</span>
          </button>
          <button
            onClick={onDelete}
            className="p-1.5 text-[#a0aab8] hover:text-rose-400 hover:bg-rose-500/10 rounded transition-colors"
            title="حذف العنصر المحدد (Delete) [Del]"
          >
            <Trash2 size={14} />
          </button>
        </div>

        <div className="w-px h-5 bg-[#232834] mx-0.5" />

        {/* Add Track Menu Button (+ مسار جديد) */}
        <div ref={addTrackMenuRef} className="relative">
          <button
            type="button"
            onClick={() => setIsAddTrackMenuOpen((prev) => !prev)}
            className="flex items-center gap-1.5 px-2.5 py-1 bg-[#1b2230] hover:bg-[#242e42] text-[#d0d7e2] hover:text-white border border-[#2e3a52] rounded-md text-xs font-semibold transition-colors"
            title="إضافة مسار جديد (Add Track)"
          >
            <Plus size={14} />
            <span className="hidden sm:inline">مسار جديد</span>
            <ChevronDown
              size={12}
              className={`text-[#8b95a5] transition-transform ${
                isAddTrackMenuOpen ? "rotate-180" : ""
              }`}
            />
          </button>

          {isAddTrackMenuOpen && (
            <div className="absolute left-0 top-full mt-1.5 w-56 bg-[#151821] border border-[#2e384d] rounded-lg shadow-[0_12px_32px_rgba(0,0,0,0.75)] py-1.5 z-[120] flex flex-col">
              <button
                type="button"
                onClick={() => {
                  onAddLayer("visual");
                  setIsAddTrackMenuOpen(false);
                }}
                className="px-3 py-2 text-left text-xs hover:bg-[#202632] text-[#e2e8f0] hover:text-white transition-colors flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded bg-blue-500/15 text-blue-400 border border-blue-500/30 flex items-center justify-center shrink-0">
                    <Film size={11} />
                  </span>
                  <div className="flex flex-col">
                    <span className="font-semibold text-[11px]">مسار فيديو / مرئي</span>
                    <span className="text-[9px] text-[#64748b]">Video / Visual Track</span>
                  </div>
                </div>
                <span className="text-[9px] font-mono px-1 py-0.5 rounded bg-blue-500/10 text-blue-400">
                  V+
                </span>
              </button>

              <div className="h-px bg-[#232834] my-0.5" />

              <button
                type="button"
                onClick={() => {
                  onAddLayer("audio");
                  setIsAddTrackMenuOpen(false);
                }}
                className="px-3 py-2 text-left text-xs hover:bg-emerald-500/10 text-[#e2e8f0] hover:text-emerald-300 transition-colors flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 flex items-center justify-center shrink-0">
                    <Music size={11} />
                  </span>
                  <div className="flex flex-col">
                    <span className="font-semibold text-[11px]">مسار صوتي</span>
                    <span className="text-[9px] text-[#64748b]">Audio Track</span>
                  </div>
                </div>
                <span className="text-[9px] font-mono px-1 py-0.5 rounded bg-emerald-500/10 text-emerald-400">
                  A+
                </span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* CENTER: Transport & Precision Timecode */}
      <div className="flex items-center gap-2">
        <div className="flex items-center bg-[#171a21] border border-[#252b36] rounded-md p-0.5">
          <button
            onClick={onSeekStart}
            className="p-1.5 text-[#a0aab8] hover:text-white hover:bg-[#232834] rounded transition-colors"
            title="العودة للبداية (Go to Start) [Home]"
          >
            <SkipBack size={14} />
          </button>
          <button
            onClick={onPlayPause}
            className={`px-2.5 py-1 rounded flex items-center justify-center transition-colors ${
              isPlaying
                ? "bg-amber-500 text-black hover:bg-amber-400"
                : "bg-[#2563eb] text-white hover:bg-[#3b82f6]"
            }`}
            title={isPlaying ? "إيقاف مؤقت (Pause) [Space]" : "تشغيل (Play) [Space]"}
          >
            {isPlaying ? (
              <Pause size={14} fill="currentColor" />
            ) : (
              <Play size={14} fill="currentColor" className="ml-0.5" />
            )}
          </button>
        </div>

        {/* Timecode Display (MM:SS:FF / Total) */}
        <div
          className="flex items-center gap-1.5 bg-[#0c0e12] border border-[#232834] px-3 py-1 rounded-md shadow-inner"
          title="التوقيت الحالي / إجمالي مدة المشروع (MM:SS:FF @ 30fps)"
        >
          <span className="font-mono text-xs font-bold tracking-wider text-[#e2e8f0] tabular-nums">
            {formatTimecode(currentTime)}
          </span>
          {typeof totalDuration === "number" && totalDuration > 0 && (
            <>
              <span className="text-[#4b5563] font-mono text-xs">/</span>
              <span className="font-mono text-[11px] font-medium tracking-wider text-[#64748b] tabular-nums">
                {formatTimecode(totalDuration)}
              </span>
            </>
          )}
        </div>
      </div>

      {/* RIGHT: Timeline Zoom, Fit & View Controls */}
      <div className="flex items-center gap-2">
        {/* Zoom Controls */}
        <div className="flex items-center gap-1.5 bg-[#171a21] px-2 py-1 rounded-md border border-[#252b36]">
          <button
            onClick={onZoomOut}
            className="p-1 text-[#8b95a5] hover:text-white hover:bg-[#232834] rounded transition-colors"
            title="تصغير التايم لاين (Zoom Out)"
          >
            <ZoomOut size={13} />
          </button>
          <input
            type="range"
            min="10"
            max="200"
            step="5"
            value={zoomLevel}
            onChange={(e) => onZoomChange(Number(e.target.value))}
            className="w-24 h-1 bg-[#262c3a] rounded-lg appearance-none cursor-pointer accent-[#3b82f6]"
            title={`مستوى التكبير: ${Math.round(zoomLevel)}px/s`}
          />
          <button
            onClick={onZoomIn}
            className="p-1 text-[#8b95a5] hover:text-white hover:bg-[#232834] rounded transition-colors"
            title="تكبير التايم لاين (Zoom In)"
          >
            <ZoomIn size={13} />
          </button>
          {onFitToTimeline && (
            <button
              onClick={onFitToTimeline}
              className="ml-0.5 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-[#94a3b8] hover:text-white bg-[#202632] hover:bg-[#2b3344] rounded border border-[#2e3646] transition-colors flex items-center gap-1"
              title="ملاءمة المشروع بالكامل في التايم لاين (Fit Timeline to Project)"
            >
              <Minimize2 size={10} />
              <span>FIT</span>
            </button>
          )}
        </div>

        {/* Volume Slider */}
        {onVolumeChange && (
          <div className="hidden xl:flex items-center gap-1.5 bg-[#171a21] px-2.5 py-1 rounded-md border border-[#252b36] w-28">
            <Volume2 size={13} className="text-[#8b95a5]" />
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={activeVolume}
              onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
              className="w-full h-1 bg-[#262c3a] rounded-lg appearance-none cursor-pointer accent-[#3b82f6]"
            />
          </div>
        )}

        {/* Fullscreen Toggle */}
        {onToggleFullscreen && (
          <button
            onClick={onToggleFullscreen}
            className="p-1.5 bg-[#171a21] border border-[#252b36] text-[#8b95a5] hover:text-white hover:bg-[#232834] rounded-md transition-colors"
            title="ملء الشاشة (Fullscreen Preview)"
          >
            <Maximize size={14} />
          </button>
        )}

        {/* [CREATOR MODE] Toggle */}
        {onToggleCreatorMode && (
          <div className="flex items-center gap-1 bg-[#171a21] p-0.5 rounded-md border border-[#252b36]">
            <button
              onClick={onToggleCreatorMode}
              className={`p-1.5 rounded transition-colors flex items-center justify-center ${
                isCreatorMode
                  ? "bg-amber-500 text-black font-semibold"
                  : "text-[#8b95a5] hover:text-white hover:bg-[#232834]"
              }`}
              title="وضع صناع المحتوى (Creator Safe Zones)"
            >
              <LayoutTemplate size={14} />
            </button>

            {isCreatorMode && (
              <select
                className="bg-transparent text-[11px] font-semibold text-white border-none px-1.5 py-0.5 outline-none cursor-pointer"
                value={creatorPlatform}
                onChange={(e) => onPlatformChange?.(e.target.value as any)}
              >
                <option value="tiktok" className="text-black">
                  TikTok
                </option>
                <option value="reels" className="text-black">
                  Reels
                </option>
                <option value="shorts" className="text-black">
                  Shorts
                </option>
              </select>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default StudioToolbar;
