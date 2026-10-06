import { useCallback, useEffect } from "react";
import { StudioBlock, TimelineItem } from "@/lib/types";
import { structureTimelineData } from "@/lib/timeline-adapters";
import toast from "react-hot-toast";
import type { StudioState } from "./useStudioState";

/**
 * Persistence of voice blocks and the V2 timeline: the save functions, both debounced autosave effects
 * and the manual "Save" action.
 * NOTE: the cards autosave effect must run before the timeline effect (the latter flips `isInitialLoad`).
 */
export function usePersistence(state: StudioState) {
  const {
    cards,
    videoTrackItems,
    activePresetId,
    manualLayerCount,
    setLayersState,
    isInitialLoad,
    projectId,
    timelineLoaded,
    layersStateRef,
    lastSavedCardsState,
    lastSavedTimelineState,
  } = state;

  // 1. Voice Blocks Persistence (cards -> blocks table)
  const saveVoiceBlocks = useCallback(
    async (blocksToSave: StudioBlock[]) => {
      // console.log("Saving voice blocks...", blocksToSave.length);
      try {
        const payload = JSON.stringify({
          projectId: projectId,
          blocksJson: blocksToSave,
        });
        console.log(
          `[Persistence] Saving blocks. Payload size: ${payload.length} chars`,
        );

        await fetch(`/api/project/save-editor-blocks`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payload,
        });
      } catch (err) {
        console.error("Voice blocks save failed:", err);
      }
    },
    [projectId],
  );

  // 2. Timeline Persistence (videoTrackItems -> projects.blocks_json)
  const saveTimeline = useCallback(
    async (itemsToSave: TimelineItem[], opts?: { force?: boolean }) => {
      // [Safety Guard] Prevent Empty Saves (Wipe Protection) unless forced
      const force = !!opts?.force;
      if (
        !force &&
        !itemsToSave.length &&
        layersStateRef.current.length === 0
      ) {
        console.warn(
          "[Timeline Save] Skipped empty timeline save (Safety Guard)",
        );
        return;
      }

      // V2: Structure Data
      const structuredData = structureTimelineData(
        itemsToSave,
        manualLayerCount,
        activePresetId,
        layersStateRef.current,
      );

      // [Safety Guard] Schema Assertion
      if (
        structuredData.kind !== "projectData" ||
        structuredData.version !== 2 ||
        !Array.isArray(structuredData.layers)
      ) {
        console.error(
          "[Timeline Save] Invalid timeline schema generated. Save aborted.",
          structuredData,
        );
        throw new Error("Invalid timeline schema assertion failed");
      }

      console.log(
        `[Persistence] Saving Timeline V2 (${structuredData.layers.length} layers, ${itemsToSave.length} clips)`,
      );

      // Sync back generated IDs/Layers to state so we permit them next time
      // Only update if IDs changed or new layers added to avoid loops
      const hasChanges =
        structuredData.layers.length !== layersStateRef.current.length ||
        structuredData.layers.some(
          (l, i) => l.id !== layersStateRef.current[i]?.id,
        );

      if (hasChanges) {
        console.log("[Persistence] Updating Layer State with new IDs");
        // We need to defer this to avoid "cannot update while rendering" if triggered synchronously
        setTimeout(() => setLayersState(structuredData.layers), 0);
      }

      try {
        await fetch(`/api/project/save-timeline`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            projectId: projectId,
            blocksJson: structuredData,
          }),
        });
      } catch (err: any) {
        console.error("Timeline save failed:", err);
      }
    },
    [projectId, activePresetId, manualLayerCount],
  );

  // Effect: Autosave Voice Blocks
  useEffect(() => {
    if (isInitialLoad.current) return;

    const handler = setTimeout(() => {
      // [Guard] Only save if not initial load (allow empty voice saves)
      if (!isInitialLoad.current) {
        const currentCardsString = JSON.stringify(
          cards.map((c) => ({
            ...c,
            isGenerating: false,
            voiceSelected: c.voiceSelected,
          })),
        );

        if (currentCardsString !== lastSavedCardsState.current) {
          saveVoiceBlocks(cards);
          lastSavedCardsState.current = currentCardsString;
        }
      }
    }, 1500);
    return () => clearTimeout(handler);
  }, [cards, saveVoiceBlocks]);

  // Effect: Autosave Timeline
  useEffect(() => {
    if (isInitialLoad.current) {
      isInitialLoad.current = false;
      return;
    }
    if (!timelineLoaded) return; // Guard: Do not save if timeline not loaded (prevents wiping)

    const handler = setTimeout(() => {
      // [Perf] Minimal signature for autosave detection
      const currentItemsString = JSON.stringify(videoTrackItems);

      if (currentItemsString !== lastSavedTimelineState.current) {
        saveTimeline(videoTrackItems);
        lastSavedTimelineState.current = currentItemsString;
      }
    }, 3000); // Wait 3 seconds of settling

    return () => clearTimeout(handler);
  }, [videoTrackItems, saveTimeline, timelineLoaded]);

  const handleManualSave = useCallback(async () => {
    const toastId = toast.loading("Saving project...");
    try {
      await Promise.all([
        saveVoiceBlocks(cards),
        saveTimeline(videoTrackItems),
      ]);
      toast.success("Project saved successfully!", { id: toastId });
    } catch (error) {
      console.error(error);
      toast.error("Failed to save project", { id: toastId });
    }
  }, [cards, videoTrackItems, saveVoiceBlocks, saveTimeline]);

  return {
    saveVoiceBlocks,
    saveTimeline,
    handleManualSave,
  };
}

export type Persistence = ReturnType<typeof usePersistence>;
