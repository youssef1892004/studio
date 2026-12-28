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
    activeLeftTool === "audio" ||
    activeLeftTool === "templates" ||
    currentDynamicToolName === "ai_audit" ||
    currentDynamicToolName === "transcript" ||
    currentDynamicToolName === "ai_director" ||
    currentDynamicToolName === "scenes" ||
    currentDynamicToolName === "motion" ||
    currentDynamicToolName === "audio" ||
    currentDynamicToolName === "templates";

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
      {/* Resize Handle */}
      <div
        onMouseDown={handleStartResize}
        title={isAiDirector ? "اسحب لتغيير عرض اللوحة (520px – 720px)" : "اسحب لتغيير عرض اللوحة (260px – 560px)"}
        className={`absolute right-0 top-0 bottom-0 w-2.5 cursor-col-resize z-50 group flex items-center justify-center transition-colors ${
          isResizing
            ? "bg-[#2563eb]/30"
            : "hover:bg-[#2563eb]/20"
        }`}
      >
        <div
          className={`w-1 h-12 rounded-full transition-all ${
            isResizing
              ? "bg-[#3b82f6] h-16 shadow-[0_0_8px_#2563eb]"
              : "bg-white/20 group-hover:bg-[#3b82f6] group-hover:h-14"
          }`}
        />
      </div>

      {/* Panel Header & Container */}
      <div className="h-full flex-1 min-h-0 flex flex-col bg-[#12151c] border-r border-[#1f242d] overflow-hidden">
        <div className="h-12 border-b border-[#1f242d] flex items-center px-4 justify-between bg-[#0e1015] shrink-0">
          <LeftPanelTitle studio={studio} />
          <button
            onClick={() => setIsSidebarOpen(false)}
            className="p-1 hover:bg-studio-accent/20 rounded-md text-studio-text-muted hover:text-studio-text transition-colors cursor-pointer z-50 relative"
            title="Collapse Panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Panel Body: keep DynamicToolPanel (incl. AIDirectorPanel) mounted via display:none during Properties so live SSE streaming & edits survive */}
        <div
          className="flex-1 min-h-0 flex flex-col overflow-hidden p-0"
        >
          {activeLeftTool === "properties" && (
            <div className="flex-1 min-h-0 flex flex-col overflow-y-auto custom-scrollbar">
              <PropertiesPanelContainer studio={studio} />
            </div>
          )}
          <div
            style={{ display: activeLeftTool === "properties" ? "none" : "flex" }}
            className="flex-1 min-h-0 flex flex-col"
          >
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
          </div>
        </div>
      </div>
    </div>
  );
}
