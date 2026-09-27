import { v4 as uuidv4 } from "uuid";
import { appendVisualLayer } from "../utils/layers";
import type { StudioState } from "./useStudioState";

/**
 * Actions behind the middle toolbar: timeline zoom and "add layer".
 */
export function useToolbarActions(state: StudioState) {
  const {
    setZoomLevel,
    manualLayerCount,
    setManualLayerCount,
    setLayersState,
  } = state;

  // --- Toolbar Actions ---
  const handleZoomIn = () => setZoomLevel((prev) => Math.min(prev + 10, 200));
  const handleZoomOut = () => setZoomLevel((prev) => Math.max(prev - 10, 10));
  const handleAddLayer = () => {
    const newLayerId = uuidv4();
    setLayersState((prev) =>
      appendVisualLayer(prev, newLayerId, manualLayerCount),
    );
    setManualLayerCount((prev) => prev + 1);
  };

  return {
    handleZoomIn,
    handleZoomOut,
    handleAddLayer,
  };
}

export type ToolbarActions = ReturnType<typeof useToolbarActions>;
