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
    activeLeftTool === "ai_assistant" ||
    activeLeftTool === "ai_audit" ||
    activeLeftTool === "transcript" ||
    activeLeftTool === "ai_director" ||
    activeLeftTool === "scenes" ||
    activeLeftTool === "motion" ||
    currentDynamicToolName === "ai_assistant" ||
    currentDynamicToolName === "ai_audit" ||
    currentDynamicToolName === "transcript" ||
    currentDynamicToolName === "ai_director" ||
    currentDynamicToolName === "scenes" ||
    currentDynamicToolName === "motion";

  return (
    <div
      ref={dynamicPanelRef}
      className={`flex-shrink-0 flex flex-col h-full overflow-hidden transition-all duration-75 relative z-10 ${!isSidebarOpen ? "hidden" : ""}`}
      style={{ width: `${leftPanelWidth}px` }}
    >
      {/* Resize Handle */}
      <div
        onMouseDown={handleStartResize}
        className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-studio-accent/50 z-50 group"
      >
        <div
          className={`absolute top-1/2 -translate-y-1/2 right-1/2 translate-x-1/2 w-1 h-8 rounded-full bg-studio-border transition-colors ${isResizing ? "bg-studio-accent" : "group-hover:bg-studio-accent"}`}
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
