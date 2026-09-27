import { useCallback, useEffect } from "react";
import type { StudioState } from "./useStudioState";

/**
 * Drag-to-resize behaviour for the left tool panel and the timeline.
 */
export function usePanelResize(state: StudioState) {
  const {
    setLeftPanelWidth,
    setIsResizing,
    isResizing,
    setTimelineHeight,
    isResizingTimeline,
    setIsResizingTimeline,
  } = state;

  const minLeftPanelWidth = 260;
  const maxLeftPanelWidth =
    typeof window !== "undefined" ? window.innerWidth * 0.5 : 600; // Max 50% screen width

  const minTimelineHeight = 150;
  const maxTimelineHeight =
    typeof window !== "undefined" ? window.innerHeight * 0.7 : 800;

  // Resizing Handlers
  const handleStartResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizing(true);
  }, []);

  useEffect(() => {
    if (isResizingTimeline) {
      document.body.style.cursor = "ns-resize";
      document.body.style.userSelect = "none";
    }

    return () => {
      document.body.style.cursor = "default";
      document.body.style.userSelect = "auto";
    };
  }, [isResizing, isResizingTimeline]);

  // Handle Resize Move
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isResizing) {
        const newWidth = e.clientX - 74;
        if (newWidth >= minLeftPanelWidth && newWidth <= maxLeftPanelWidth) {
          setLeftPanelWidth(newWidth);
        }
      }
      if (isResizingTimeline) {
        const windowHeight = window.innerHeight;
        const newHeight = Math.max(
          minTimelineHeight,
          Math.min(maxTimelineHeight, windowHeight - e.clientY),
        );
        setTimelineHeight(newHeight);
      }
    };

    const handleMouseUp = () => {
      setIsResizing(false);
      setIsResizingTimeline(false);
    };

    if (isResizing || isResizingTimeline) {
      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp);
    }

    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      document.body.style.userSelect = "";
    };
  }, [isResizing, isResizingTimeline, maxLeftPanelWidth, minLeftPanelWidth]);

  return {
    handleStartResize,
  };
}

export type PanelResize = ReturnType<typeof usePanelResize>;
