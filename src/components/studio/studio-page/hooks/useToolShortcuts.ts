import { useEffect } from "react";
import type { StudioState } from "./useStudioState";

export interface ToolShortcutsHistory {
  handleUndo: () => void;
  handleRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}

/**
 * Keyboard shortcuts for the timeline tools (V = select, C = razor) and Undo/Redo (Ctrl+Z / Ctrl+Y).
 */
export function useToolShortcuts(
  state: StudioState,
  history?: ToolShortcutsHistory,
) {
  const { setActiveTool } = state;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // 1. Undo / Redo Shortcuts (Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z)
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === "z" && !e.shiftKey) {
          if (
            e.target instanceof HTMLInputElement ||
            e.target instanceof HTMLTextAreaElement ||
            (e.target instanceof HTMLDivElement && e.target.isContentEditable)
          ) {
            return; // Allow native field undo inside text inputs
          }
          e.preventDefault();
          if (history?.canUndo) {
            history.handleUndo();
          }
          return;
        }

        if ((key === "y" && !e.shiftKey) || (key === "z" && e.shiftKey)) {
          if (
            e.target instanceof HTMLInputElement ||
            e.target instanceof HTMLTextAreaElement ||
            (e.target instanceof HTMLDivElement && e.target.isContentEditable)
          ) {
            return;
          }
          e.preventDefault();
          if (history?.canRedo) {
            history.handleRedo();
          }
          return;
        }
      }

      // 2. Timeline Tool Shortcuts (ignore if user is typing in any input)
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        (e.target instanceof HTMLDivElement && e.target.isContentEditable)
      ) {
        return;
      }

      if (e.key.toLowerCase() === "v") setActiveTool("select");
      if (e.key.toLowerCase() === "c") setActiveTool("razor");
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [history, setActiveTool]);
}
