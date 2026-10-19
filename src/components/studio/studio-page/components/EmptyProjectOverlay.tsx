import { ASPECT_RATIO_PRESETS } from "@/lib/types";
import { Upload, Wand2 } from "lucide-react";
import type { StudioController } from "../hooks/useStudioController";

interface EmptyProjectOverlayProps {
  studio: StudioController;
}

/**
 * Onboarding overlay for empty projects: aspect-ratio picker + quick upload.
 */
export function EmptyProjectOverlay({ studio }: EmptyProjectOverlayProps) {
  const {
    fileInputRef,
    setActivePresetId,
    activePresetId,
    setHasDismissedEmptyOverlay,
    handleFileChange,
    setActiveLeftTool,
    setIsSidebarOpen,
  } = studio;

  const handleOpenAiDirector = () => {
    setActiveLeftTool("ai_director");
    setIsSidebarOpen(true);
    setHasDismissedEmptyOverlay(true);
  };

  return (
    <div className="absolute inset-0 z-30 flex flex-col items-center justify-center backdrop-blur-md">
      <div className="flex flex-col items-center gap-8">
        {/* Aspect Ratio Selection */}
        <div className="flex gap-5">
          {ASPECT_RATIO_PRESETS.map((preset) => (
            <button
              key={preset.id}
              onClick={() => setActivePresetId(preset.id)}
              className={`flex flex-col items-center gap-2 p-3 rounded-xl border-2 transition-all ${
                activePresetId === preset.id
                  ? "border-studio-accent text-studio-text"
                  : "border-transparent text-studio-text-muted"
              }`}
            >
              <div
                className="border-2 border-current rounded-md"
                style={{
                  width: "32px",
                  height: `${32 / preset.ratio}px`,
                  maxHeight: "32px",
                }}
              />
              <span className="text-xs font-semibold">{preset.name}</span>
            </button>
          ))}
        </div>

        {/* AI Director Trigger */}
        <button
          onClick={handleOpenAiDirector}
          className="w-full mt-1 p-4 rounded-xl bg-gradient-to-r from-purple-900/60 via-indigo-900/60 to-purple-900/60 hover:from-purple-800/80 hover:via-indigo-800/80 hover:to-purple-800/80 border border-purple-500/40 hover:border-purple-400 transition-all cursor-pointer flex items-center justify-between group shadow-lg shadow-purple-950/20"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-purple-500/20 border border-purple-400/30 flex items-center justify-center text-purple-300 group-hover:scale-105 transition-transform">
              <Wand2 className="w-5 h-5 text-purple-300" />
            </div>
            <div className="text-right">
              <div className="text-sm font-semibold text-white flex items-center gap-2">
                <span>توليد فيديو كامل بالذكاء الاصطناعي</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/30 text-purple-200 border border-purple-400/30 font-medium">AI Director</span>
              </div>
              <p className="text-xs text-purple-200/70">حوّل نصك أو فكرتك إلى مشاهد، وسائط، ونصوص جاهزة للتحرير</p>
            </div>
          </div>
          <span className="text-xs font-medium text-purple-300 bg-purple-950/60 border border-purple-500/30 px-3 py-1.5 rounded-lg group-hover:bg-purple-900/80 transition-colors">
            ابدأ الآن ←
          </span>
        </button>

        {/* Upload Trigger */}
        <button
          onClick={() => fileInputRef.current?.click()}
          className="group w-full mt-1 rounded-xl hover:bg-[#7A8286] bg-[#7A8286]/90 transition-all cursor-pointer py-10 flex flex-col items-center justify-center"
        >
          <div className="flex items-center justify-center mb-3 gap-4">
            <h3 className="text-lg font-medium text-[#E5E7EB] mb-1">
              Click to upload
            </h3>
            <Upload className="w-6 h-6 text-[#E5E7EB]" />
          </div>
          <p className="text-sm text-[#D1D5DB]">Or drag and drop here</p>
        </button>
        {/* Hidden Input for Quick Upload */}
        <input
          type="file"
          ref={fileInputRef}
          onChange={handleFileChange}
          className="hidden"
          accept="image/*,video/*"
        />
        <button
          onClick={() => setHasDismissedEmptyOverlay(true)}
          className="mb-9 text-studio-text-muted hover:text-white transition-colors text-sm underline underline-offset-4"
        >
          Start with a blank canvas
        </button>
      </div>
    </div>
  );
}
