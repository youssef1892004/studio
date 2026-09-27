import type { StudioController } from "../hooks/useStudioController";
import { LeftToolPanel } from "./LeftToolPanel";
import { PreviewArea } from "./PreviewArea";
import { StudioAssistantSidebar } from "./StudioAssistantSidebar";
import { StudioNavSidebar } from "./StudioNavSidebar";
import { StudioTopHeader } from "./StudioTopHeader";
import { TimelineArea } from "./TimelineArea";

interface StudioLayoutProps {
  studio: StudioController;
}

/**
 * Page skeleton: nav rail | (header / (tool panel | (preview + assistant + timeline))).
 */
export function StudioLayout({ studio }: StudioLayoutProps) {
  const { isResizing } = studio;

  return (
    <div className="flex h-screen font-sans overflow-hidden flex-row">
      {/* 1. Sidebar (Full Height, Leftmost) */}
      <StudioNavSidebar studio={studio} />

      {/* 2. Main Area (Everything else to the right) */}
      <div className="flex flex-col flex-1 h-full overflow-hidden min-w-0">
        {/* 2a. Top Header */}
        <StudioTopHeader studio={studio} />

        {/* 2b. Content Area (Below Header) */}
        <div
          className="flex flex-1 overflow-hidden relative"
          style={{ cursor: isResizing ? "col-resize" : "default" }}
        >
          {/* 2b-1. Left Panel (Contextual Tools) */}
          <LeftToolPanel studio={studio} />

          {/* 2b-2. Right Area (Preview Top, Timeline Bottom) */}
          <div className="flex flex-col flex-1 h-full min-w-[600px]">
            <PreviewArea studio={studio} />

            {/* 3. Right Assistant Sidebar (Overlaying Preview Only) */}
            <StudioAssistantSidebar studio={studio} />

            {/* Timeline Section - Attached to bottom of Right Area */}
            <TimelineArea studio={studio} />
          </div>
        </div>
      </div>
    </div>
  );
}
