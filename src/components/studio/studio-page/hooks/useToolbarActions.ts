import { v4 as uuidv4 } from "uuid";
import { appendVisualLayer, appendAudioLayer } from "../utils/layers";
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
    videoTrackItems,
  } = state;

  // --- Toolbar Actions ---
  const handleZoomIn = () => setZoomLevel((prev) => Math.min(prev + 10, 200));
  const handleZoomOut = () => setZoomLevel((prev) => Math.max(prev - 10, 10));
  const handleAddLayer = (trackType: "visual" | "audio" = "visual") => {
    const newLayerId = uuidv4();
    if (trackType === "audio") {
      setLayersState((prev) => {
        let baseLayers = prev;
        const existingAudioLayers = prev.filter((l) => l.type === "audio");
        const hasAudioClips = videoTrackItems.some(
          (i) =>
            i.type === "music" ||
            i.type === "voice" ||
            i.type === "audio" ||
            i.type === "sfx",
        );
        if (existingAudioLayers.length === 0 && hasAudioClips) {
          baseLayers = appendAudioLayer(prev, uuidv4());
        }
        return appendAudioLayer(baseLayers, newLayerId);
      });
      return;
    }

    setLayersState((prev) => {
      const next = appendVisualLayer(prev, newLayerId, manualLayerCount);
      const visualCount = next.filter((l) => l.type !== "audio").length;
      setManualLayerCount(Math.max(1, visualCount));
      return next;
    });
  };

  return {
    handleZoomIn,
    handleZoomOut,
    handleAddLayer,
  };
}

export type ToolbarActions = ReturnType<typeof useToolbarActions>;
