import { useCallback, useEffect, useRef } from "react";
import type { StudioState } from "./useStudioState";

const AI_DIRECTOR_WIDTH_STORAGE_KEY = "muejam_ai_director_panel_width_v2";
const STANDARD_PANEL_WIDTH_STORAGE_KEY = "muejam_standard_panel_width_v1";

/**
 * Drag-to-resize behaviour for the left tool panel and the timeline.
 * Supports wider AI Director workspace (default 600px, min 520px, max 720px on desktop),
 * RTL/LTR drag direction, and localStorage persistence.
 */
export function usePanelResize(state: StudioState) {
  const {
    activeLeftTool,
    setLeftPanelWidth,
    setIsResizing,
    isResizing,
    setTimelineHeight,
    isResizingTimeline,
    setIsResizingTimeline,
    dynamicPanelRef,
  } = state;

  const isAiDirectorActive =
    activeLeftTool === "ai_director" || activeLeftTool === "scenes";
  const isAiDirectorActiveRef = useRef(isAiDirectorActive);
  isAiDirectorActiveRef.current = isAiDirectorActive;

  // Restore saved width when switching between AI Director and standard panels
  useEffect(() => {
    if (typeof window === "undefined") return;
    const vw = window.innerWidth || 1440;
    if (isAiDirectorActive) {
      let preferred = 600;
      try {
        const saved = window.localStorage.getItem(AI_DIRECTOR_WIDTH_STORAGE_KEY);
        if (saved) {
          const parsed = Number(saved);
          if (Number.isFinite(parsed) && parsed >= 520 && parsed <= 720) {
            preferred = parsed;
          }
        }
      } catch {
        // Ignore storage read errors
      }
      const maxAllowed = Math.min(720, Math.max(520, vw - 420));
      const minAllowed = Math.min(520, Math.floor(vw * 0.92));
      setLeftPanelWidth(Math.max(minAllowed, Math.min(maxAllowed, preferred)));
    } else {
      let preferred = 360;
      try {
        const saved = window.localStorage.getItem(STANDARD_PANEL_WIDTH_STORAGE_KEY);
        if (saved) {
          const parsed = Number(saved);
          if (Number.isFinite(parsed) && parsed >= 260 && parsed <= 520) {
            preferred = parsed;
          }
        }
      } catch {
        // Ignore
      }
      setLeftPanelWidth(preferred);
    }
  }, [isAiDirectorActive, setLeftPanelWidth]);

  // Resizing Handlers
  const handleStartResize = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsResizing(true);
    },
    [setIsResizing],
  );

  useEffect(() => {
    if (isResizing) {
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    } else if (isResizingTimeline) {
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
    if (!isResizing && !isResizingTimeline) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (isResizing) {
        const vw = window.innerWidth || 1440;
        const rect = dynamicPanelRef.current?.getBoundingClientRect();
        let rawWidth: number;
        if (rect) {
          // Support both LTR (panel on left, dragging right edge) and RTL (panel on right, dragging left edge)
          const isPanelOnRightSide = rect.left > vw / 2;
          rawWidth = isPanelOnRightSide
            ? rect.right - e.clientX
            : e.clientX - rect.left;
        } else {
          rawWidth = e.clientX - 74;
        }

        if (isAiDirectorActiveRef.current) {
          const minW = Math.min(520, Math.floor(vw * 0.92));
          const maxW = Math.min(720, Math.max(minW, vw - 400));
          const clamped = Math.round(Math.max(minW, Math.min(maxW, rawWidth)));
          setLeftPanelWidth((prev) => (Math.abs(prev - clamped) < 1 ? prev : clamped));
          try {
            window.localStorage.setItem(AI_DIRECTOR_WIDTH_STORAGE_KEY, String(clamped));
          } catch {}
        } else {
          const minW = 260;
          const maxW = Math.min(560, Math.floor(vw * 0.5));
          const clamped = Math.round(Math.max(minW, Math.min(maxW, rawWidth)));
          setLeftPanelWidth((prev) => (Math.abs(prev - clamped) < 1 ? prev : clamped));
          try {
            window.localStorage.setItem(STANDARD_PANEL_WIDTH_STORAGE_KEY, String(clamped));
          } catch {}
        }
      }

      if (isResizingTimeline) {
        const windowHeight = window.innerHeight || 900;
        const minTimelineHeight = 150;
        const maxTimelineHeight = windowHeight * 0.7;
        const newHeight = Math.round(
          Math.max(
            minTimelineHeight,
            Math.min(maxTimelineHeight, windowHeight - e.clientY),
          ),
        );
        setTimelineHeight((prev) => (Math.abs(prev - newHeight) < 1 ? prev : newHeight));
      }
    };

    const handleMouseUp = () => {
      setIsResizing(false);
      setIsResizingTimeline(false);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);

    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      document.body.style.userSelect = "";
    };
  }, [
    isResizing,
    isResizingTimeline,
    dynamicPanelRef,
    setLeftPanelWidth,
    setTimelineHeight,
    setIsResizing,
    setIsResizingTimeline,
  ]);

  return {
    handleStartResize,
  };
}

export type PanelResize = ReturnType<typeof usePanelResize>;
