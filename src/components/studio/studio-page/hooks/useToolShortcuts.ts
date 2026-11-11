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
    const isEditableTarget = (target: EventTarget | null): boolean => {
      if (!target || !(target instanceof HTMLElement)) return false;
      return (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target.isContentEditable ||
        Boolean(target.closest('[contenteditable="true"]'))
      );
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) {
        return; // Allow native field undo/typing inside text inputs
      }

      // 1. Authoritative Undo / Redo Shortcuts (Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z)
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const code = e.code;
        const key = e.key.toLowerCase();
        if ((code === "KeyZ" || key === "z") && !e.shiftKey) {
          e.preventDefault();
          if (history?.canUndo) {
            history.handleUndo();
          }
          return;
        }

        if (
          ((code === "KeyY" || key === "y") && !e.shiftKey) ||
          ((code === "KeyZ" || key === "z") && e.shiftKey)
        ) {
          e.preventDefault();
          if (history?.canRedo) {
            history.handleRedo();
          }
          return;
        }
        return;
      }

      // 2. Authoritative Timeline Tool Shortcuts (V = select, C = razor when no modifiers held)
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        if (e.code === "KeyV" || e.key.toLowerCase() === "v") {
          e.preventDefault();
          setActiveTool("select");
        } else if (e.code === "KeyC" || e.key.toLowerCase() === "c") {
          e.preventDefault();
          setActiveTool("razor");
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [history, setActiveTool]);
}
