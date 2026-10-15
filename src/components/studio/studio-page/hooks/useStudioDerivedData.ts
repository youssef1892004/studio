import { useMemo } from "react";
import type { StudioState } from "./useStudioState";

/**
 * Values derived from studio state (memoised): current panel tool, selected item, active voice block and visible text items.
 */
export function useStudioDerivedData(state: StudioState) {
  const {
    cards,
    videoTrackItems,
    activeLeftTool,
    subTool,
    librarySubTool,
    activeCardId,
    currentTime,
    activeVideoId,
  } = state;

  // Compute which tool to show in DynamicPanel
  const currentDynamicToolName = useMemo(() => {
    // Legacy mapping
    if (activeLeftTool === "add") return subTool;
    if (activeLeftTool === "library") return librarySubTool;
    // New sidebar IDs pass through directly to DynamicPanel
    return activeLeftTool;
  }, [activeLeftTool, subTool, librarySubTool]);

  // Selection Logic for Properties Panel (New)
  const selectedItem = useMemo(() => {
    if (activeVideoId) {
      const item = videoTrackItems.find((i) => i.id === activeVideoId);
      // Ensure we return the item with its transform property
      return item || null;
    }
    if (activeCardId) {
      const c = cards.find((ca) => ca.id === activeCardId);
      if (c)
        return {
          id: c.id,
          type: "voice" as const,
          volume: c.volume,
          playbackRate: c.playbackRate ?? 1, // [Fix] Use playbackRate for playback, speed for generation
          content: c.content?.blocks?.[0]?.data?.text,
          // [Audio Inspector] Add audio properties
          isMuted: c.isMuted,
          fadeIn: c.fadeIn,
          fadeOut: c.fadeOut,
          trimStart: c.trimStart,
          duration: c.duration,
        };
    }
    return null;
  }, [activeVideoId, activeCardId, videoTrackItems, cards]);

  const activeCard = cards.find((c) => c.id === activeCardId);

  const activeTextItems = useMemo(() => {
    return videoTrackItems
      .filter(
        (item) =>
          (item.type === "text" || item.type === "subtitle") &&
          currentTime >= item.start &&
          currentTime < item.start + item.duration,
      )
      .map((item) => ({
        id: item.id,
        content: item.content,
        style: item.textStyle,
        animation: item.animation,
        start: item.start,
        duration: item.duration,
      }));
  }, [videoTrackItems, currentTime]);

  return {
    currentDynamicToolName,
    selectedItem,
    activeCard,
    activeTextItems,
  };
}

export type StudioDerivedData = ReturnType<typeof useStudioDerivedData>;
