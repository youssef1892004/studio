import {
  SlidersHorizontal,
  LayoutGrid,
  Type,
  Mic,
  Music,
  Filter,
  Sparkles,
  FileText,
  Image as ImageIcon,
  Shuffle,
  Wand2,
  LayoutTemplate,
} from "lucide-react";
import type { StudioController } from "../hooks/useStudioController";

interface LeftPanelTitleProps {
  studio: StudioController;
}

/**
 * Icon + title of the contextual left panel, based on the active tool.
 */
export function LeftPanelTitle({ studio }: LeftPanelTitleProps) {
  const { activeLeftTool, selectedItem } = studio;

  return (
    <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
      {activeLeftTool === "properties" ? (
        <>
          <SlidersHorizontal className="w-4 h-4" />
          <span>
            Properties —{" "}
            {selectedItem
              ? `${selectedItem.type.charAt(0).toUpperCase() + selectedItem.type.slice(1)}: ${(selectedItem as any).name || selectedItem.id.slice(0, 8)}`
              : "Selection"}
          </span>
        </>
      ) : activeLeftTool === "motion" ? (
        <>
          <LayoutTemplate className="w-4 h-4 text-[#00B4D8]" />
          <span>موشن جرافيك (Motion Graphics)</span>
        </>
      ) : activeLeftTool === "transitions" ? (
        <>
          <Shuffle className="w-4 h-4 text-[#00B4D8]" />
          <span>Transitions</span>
        </>
      ) : activeLeftTool === "image" ? (
        <>
          <ImageIcon className="w-4 h-4 text-purple-400" />
          <span>توليد الصور الذكي (AI Images)</span>
        </>
      ) : activeLeftTool === "media" || activeLeftTool === "library" ? (
        <>
          <LayoutGrid className="w-4 h-4" />
          <span>Media</span>
        </>
      ) : activeLeftTool === "text" ? (
        <>
          <Type className="w-4 h-4" />
          <span>Text</span>
        </>
      ) : activeLeftTool === "ai_voice" || activeLeftTool === "add" ? (
        <>
          <Mic className="w-4 h-4" />
          <span>AI Voice</span>
        </>
      ) : activeLeftTool === "audio" ? (
        <>
          <Music className="w-4 h-4" />
          <span>Audio Effects</span>
        </>
      ) : activeLeftTool === "filter" ? (
        <>
          <Filter className="w-4 h-4" />
          <span>Filters</span>
        </>
      ) : activeLeftTool === "ai_assistant" ? (
        <>
          <Sparkles className="w-4 h-4" />
          <span>AI Assistant</span>
        </>
      ) : activeLeftTool === "transcript" ? (
        <>
          <FileText className="w-4 h-4" />
          <span>Transcript</span>
        </>
      ) : activeLeftTool === "ai_audit" ? (
        <>
          <Sparkles className="w-4 h-4 text-[#00A6FB]" />
          <span>AI Audit</span>
        </>
      ) : activeLeftTool === "ai_director" || activeLeftTool === "scenes" ? (
        <>
          <Wand2 className="w-4 h-4 text-purple-400" />
          <span>مخرج الفيديو الذكي (AI Director)</span>
        </>
      ) : (
        <span>Studio</span>
      )}
    </h2>
  );
}
