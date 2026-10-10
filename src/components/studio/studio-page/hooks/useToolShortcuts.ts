import { useEffect } from "react";
import type { StudioState } from "./useStudioState";

/**
 * Keyboard shortcuts for the timeline tools (V = select, C = razor).
 */
export function useToolShortcuts(state: StudioState) {
  const { setActiveTool } = state;

  // Tools Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        (e.target instanceof HTMLDivElement && e.target.isContentEditable)
      )
        return;

      if (e.key.toLowerCase() === "v") setActiveTool("select");
      if (e.key.toLowerCase() === "c") setActiveTool("razor");
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);
}
