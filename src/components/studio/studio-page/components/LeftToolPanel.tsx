import { X } from "lucide-react";
import { ADD_SUB_TOOLS, LIBRARY_SUB_TOOLS } from "../constants";
import type { StudioController } from "../hooks/useStudioController";
import { DynamicToolPanel } from "./DynamicToolPanel";
import { LeftPanelTitle } from "./LeftPanelTitle";
import { PropertiesPanelContainer } from "./PropertiesPanelContainer";
import { SubToolTabs } from "./SubToolTabs";

interface LeftToolPanelProps {
  studio: StudioController;
}

/**
 * Resizable contextual tool panel on the left (properties, media, text, AI voice, ...).
 */
export function LeftToolPanel({ studio }: LeftToolPanelProps) {
  const {
    activeLeftTool,
    currentDynamicToolName,
    dynamicPanelRef,
    handleStartResize,
    isResizing,
    isSidebarOpen,
    leftPanelWidth,
    librarySubTool,
    setIsSidebarOpen,
    setLibrarySubTool,
    setSubTool,
    subTool,
  } = studio;

  const isFullHeight =
    activeLeftTool === "ai_audit" ||
    activeLeftTool === "transcript" ||
    activeLeftTool === "ai_director" ||
    activeLeftTool === "scenes" ||
    activeLeftTool === "motion" ||
    currentDynamicToolName === "ai_audit" ||
    currentDynamicToolName === "transcript" ||
    currentDynamicToolName === "ai_director" ||
    currentDynamicToolName === "scenes" ||
    currentDynamicToolName === "motion";

  const isAiDirector =
    activeLeftTool === "ai_director" ||
    activeLeftTool === "scenes" ||
    currentDynamicToolName === "ai_director" ||
    currentDynamicToolName === "scenes";

  const panelWidthStyle = isAiDirector
    ? {
        width: `clamp(520px, ${leftPanelWidth}px, min(720px, calc(100vw - 380px)))`,
        minWidth: "min(520px, 94vw)",
        maxWidth: "min(720px, 96vw)",
      }
    : {
        width: `${leftPanelWidth}px`,
      };

  return (
    <div
      ref={dynamicPanelRef}
      className={`flex-shrink-0 flex flex-col h-full overflow-hidden transition-[width] duration-75 relative z-10 max-md:!w-[95vw] max-md:!min-w-0 ${!isSidebarOpen ? "hidden" : ""}`}
      style={panelWidthStyle}
    >
      {/* Resize Handle (Right edge in LTR, interactive with visible grip indicator) */}
      <div
        onMouseDown={handleStartResize}
        title="اسحب لتغيير عرض اللوحة (520px – 720px)"
        className={`absolute right-0 top-0 bottom-0 w-2.5 cursor-col-resize z-50 group flex items-center justify-center transition-colors ${
          isResizing
            ? "bg-[#00B4D8]/30"
            : "hover:bg-[#00B4D8]/20"
        }`}
      >
        <div
          className={`w-1 h-12 rounded-full transition-all ${
            isResizing
              ? "bg-[#00B4D8] h-16 shadow-[0_0_8px_#00B4D8]"
              : "bg-white/25 group-hover:bg-[#00B4D8] group-hover:h-14"
          }`}
        />
      </div>

      {/* Panel Header & Container */}
      <div className="h-full flex-1 min-h-0 flex flex-col border border-[#e4ebf04d] m-1 rounded-lg overflow-hidden">
        <div className="h-12 border-b border-border flex items-center px-4 justify-between bg-muted/10 shrink-0">
          <LeftPanelTitle studio={studio} />
          <button
            onClick={() => setIsSidebarOpen(false)}
            className="p-1 hover:bg-studio-accent/20 rounded-md text-studio-text-muted hover:text-studio-text transition-colors cursor-pointer z-50 relative"
            title="Collapse Panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Panel Body */}
        <div
          className={`flex-1 min-h-0 flex flex-col ${isFullHeight ? "overflow-hidden p-0" : "overflow-y-auto custom-scrollbar border-t border-[#e4ebf034] mt-2 pb-16"}`}
        >
          {activeLeftTool === "properties" ? (
            <PropertiesPanelContainer studio={studio} />
          ) : (
            <>
              {/* Sub-Tabs for Add */}
              {activeLeftTool === "add" && (
                <SubToolTabs
                  tabs={ADD_SUB_TOOLS}
                  activeId={subTool}
                  onSelect={setSubTool}
                />
              )}

              {/* Sub-Tabs for Library */}
              {activeLeftTool === "library" && (
                <SubToolTabs
                  tabs={LIBRARY_SUB_TOOLS}
                  activeId={librarySubTool}
                  onSelect={setLibrarySubTool}
                />
              )}

              <DynamicToolPanel studio={studio} isFullHeight={isFullHeight} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
