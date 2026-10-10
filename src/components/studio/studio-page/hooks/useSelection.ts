import { useEffect, useCallback } from "react";
import type { StudioState } from "./useStudioState";

/**
 * Selection handling: clears selection on the `studio:deselect` event and selects clips / voice blocks.
 */
export function useSelection(state: StudioState) {
  const {
    setActiveLeftTool,
    setIsSidebarOpen,
    setSubTool,
    setActiveCardId,
    setSelectedItemIds,
  } = state;

  // Canvas Selection Helper
  useEffect(() => {
    const handleDeselect = () => setSelectedItemIds([]);
    window.addEventListener("studio:deselect", handleDeselect);
    return () => window.removeEventListener("studio:deselect", handleDeselect);
  }, []);

  const handleVideoClick = useCallback((id: string, e?: React.MouseEvent) => {
    if (e?.shiftKey) {
      setSelectedItemIds((prev) => {
        if (prev.includes(id)) {
          return prev.filter((item) => item !== id);
        } else {
          return [...prev, id];
        }
      });
    } else {
      setSelectedItemIds([id]);
    }
    setActiveCardId(null); // Clear card selection when selecting video
  }, []);

  const handleBlockClick = (blockId: string) => {
    setActiveCardId(blockId);
    setSelectedItemIds([]); // Deselect video
    setActiveLeftTool("add");
    setSubTool("voice");
    setIsSidebarOpen(true);
  };

  return {
    handleVideoClick,
    handleBlockClick,
  };
}

export type SelectionHandlers = ReturnType<typeof useSelection>;
