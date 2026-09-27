import { ASPECT_RATIO_PRESETS } from "@/lib/types";
import { Upload } from "lucide-react";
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
  } = studio;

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

        {/* Upload Trigger */}
        <button
          onClick={() => fileInputRef.current?.click()}
          className="group w-full mt-3 rounded-xl hover:bg-[#7A8286] bg-[#7A8286]/90 transition-all cursor-pointer py-10 flex flex-col items-center justify-center"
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
