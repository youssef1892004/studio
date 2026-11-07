import { useCallback, useEffect } from "react";
import { StudioBlock, TimelineItem } from "@/lib/types";
import { structureTimelineData } from "@/lib/timeline-adapters";
import toast from "react-hot-toast";
import type { StudioState } from "./useStudioState";

export interface SaveTimelineOptions {
  force?: boolean;
  keepalive?: boolean;
  silent?: boolean;
}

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
    projectId,
    timelineLoaded,
    layersStateRef,
    lastSavedCardsState,
    lastSavedTimelineState,
    token,
    scenes,
    scenesRef,
    assetSlots,
    assetSlotsRef,
    styleTokens,
    styleTokensRef,
    aiMetadataRef,
    schemaRevisionRef,
  } = state;

  const getAuthToken = useCallback(() => {
    return token || (typeof window !== "undefined" ? localStorage.getItem("token") : null);
  }, [token]);

  // 1. Voice Blocks Persistence (cards -> blocks table)
  const saveVoiceBlocks = useCallback(
    async (blocksToSave: StudioBlock[]) => {
      try {
        const payload = JSON.stringify({
          projectId: projectId,
          blocksJson: blocksToSave,
        });
        const currentToken = getAuthToken();

        const res = await fetch(`/api/project/save-editor-blocks`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(currentToken ? { Authorization: `Bearer ${currentToken}` } : {}),
          },
          body: payload,
        });

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          console.warn("[Persistence] Voice blocks save warning:", res.status, errData);
        }
      } catch (err) {
        console.warn("[Persistence] Voice blocks save transient error:", err);
      }
    },
    [projectId, getAuthToken],
  );

  // 2. Timeline Persistence (videoTrackItems -> projects.blocks_json)
  const saveTimeline = useCallback(
    async (
      itemsToSave: TimelineItem[],
      opts?: SaveTimelineOptions,
    ) => {
      // [Safety Guard] Prevent Empty Saves (Wipe Protection) unless forced
      const force = !!opts?.force;
      if (
        !force &&
        !itemsToSave.length &&
        layersStateRef.current.length === 0 &&
        (!scenesRef.current || scenesRef.current.length === 0)
      ) {
        console.warn(
          "[Timeline Save] Skipped empty timeline save (Safety Guard)",
        );
        return;
      }

      // V2 / V2.1: Structure Data
      const structuredData = structureTimelineData(
        itemsToSave,
        manualLayerCount,
        activePresetId,
        layersStateRef.current,
        {
          scenes: scenesRef.current,
          assetSlots: assetSlotsRef.current,
          styleTokens: styleTokensRef.current,
          aiMetadata: aiMetadataRef.current,
          schemaRevision: schemaRevisionRef.current,
        },
      );

      // [Safety Guard] Schema Assertion
      if (
        structuredData.kind !== "projectData" ||
        structuredData.version !== 2 ||
        !Array.isArray(structuredData.layers)
      ) {
        console.warn(
          "[Timeline Save] Invalid timeline schema generated. Save aborted.",
          structuredData,
        );
        if (opts?.silent) return;
        throw new Error("Invalid timeline schema assertion failed");
      }

      console.log(
        `[Persistence] Saving Timeline V2 (${structuredData.layers.length} layers, ${itemsToSave.length} clips, ${structuredData.scenes?.length || 0} scenes, ${Object.keys(structuredData.assetSlots || {}).length} slots)`,
      );

      // Sync back generated IDs/Layers to state so we permit them next time
      const hasChanges =
        structuredData.layers.length !== layersStateRef.current.length ||
        structuredData.layers.some(
          (l, i) => l.id !== layersStateRef.current[i]?.id,
        );

      if (hasChanges) {
        setTimeout(() => setLayersState(structuredData.layers), 0);
      }

      const currentToken = getAuthToken();
      const payloadString = JSON.stringify({
        projectId: projectId,
        blocksJson: structuredData,
      });

      // Browsers impose a strict 64KB limit on fetch requests with keepalive: true.
      // If the payload exceeds 64KB, fetch immediately throws "TypeError: Failed to fetch".
      // Therefore, keepalive is ONLY enabled when explicitly requested during unload AND payload <= 60KB.
      const shouldKeepalive = Boolean(opts?.keepalive && payloadString.length < 60_000);

      const fetchOptions: RequestInit = {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(currentToken ? { Authorization: `Bearer ${currentToken}` } : {}),
        },
        body: payloadString,
      };

      if (shouldKeepalive) {
        fetchOptions.keepalive = true;
      }

      try {
        const res = await fetch(`/api/project/save-timeline`, fetchOptions);

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          console.warn("[Persistence] Timeline save failed:", res.status, errData);
          if (opts?.silent) return;
          throw new Error(errData.error || `HTTP ${res.status}`);
        } else {
          lastSavedTimelineState.current = JSON.stringify({
            items: itemsToSave,
            scenes: scenesRef.current || [],
            assetSlots: assetSlotsRef.current || {},
            styleTokens: styleTokensRef.current,
          });
          console.log("[Persistence] Timeline saved successfully!");
        }
      } catch (err: any) {
        console.warn("[Persistence] Timeline save transient failure:", err?.message || err);
        if (opts?.silent) return;
        throw err;
      }
    },
    [
      projectId,
      activePresetId,
      manualLayerCount,
      getAuthToken,
      lastSavedTimelineState,
      layersStateRef,
      scenesRef,
      assetSlotsRef,
      styleTokensRef,
      aiMetadataRef,
      schemaRevisionRef,
      setLayersState,
    ],
  );

  // Effect: Autosave Voice Blocks
  useEffect(() => {
    if (!timelineLoaded) return;

    const handler = setTimeout(() => {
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
    }, 1000);
    return () => clearTimeout(handler);
  }, [cards, saveVoiceBlocks, timelineLoaded, lastSavedCardsState]);

  // Effect: Autosave Timeline (Responsive 600ms debounce)
  useEffect(() => {
    if (!timelineLoaded) return; // Guard: Do not save if timeline not loaded (prevents wiping)

    const currentTimelineSnapshot = JSON.stringify({
      items: videoTrackItems,
      scenes: scenes || [],
      assetSlots: assetSlots || {},
      styleTokens: styleTokens,
    });
    if (currentTimelineSnapshot === lastSavedTimelineState.current) return;

    const handler = setTimeout(() => {
      saveTimeline(videoTrackItems, { silent: true }).catch((err) => {
        console.warn("[Autosave] Failed to autosave timeline:", err?.message || err);
      });
    }, 600); // 600ms debounce for quick persistence before reload

    return () => clearTimeout(handler);
  }, [
    videoTrackItems,
    scenes,
    assetSlots,
    styleTokens,
    saveTimeline,
    timelineLoaded,
    lastSavedTimelineState,
  ]);

  // Effect: Flush unsaved timeline changes on window reload/close
  useEffect(() => {
    if (!timelineLoaded) return;

    const handleBeforeUnload = () => {
      const currentTimelineSnapshot = JSON.stringify({
        items: videoTrackItems,
        scenes: scenes || [],
        assetSlots: assetSlots || {},
        styleTokens: styleTokens,
      });
      if (
        currentTimelineSnapshot !== lastSavedTimelineState.current &&
        (videoTrackItems.length > 0 || (scenes && scenes.length > 0))
      ) {
        saveTimeline(videoTrackItems, { force: true, keepalive: true, silent: true }).catch((err) => {
          console.warn("[Persistence] Unload timeline save error:", err);
        });
      }
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [
    videoTrackItems,
    scenes,
    assetSlots,
    styleTokens,
    saveTimeline,
    timelineLoaded,
    lastSavedTimelineState,
  ]);

  const handleManualSave = useCallback(async () => {
    const toastId = toast.loading("جاري حفظ المشروع...");
    try {
      await Promise.all([
        saveVoiceBlocks(cards),
        saveTimeline(videoTrackItems, { force: true }),
      ]);
      lastSavedTimelineState.current = JSON.stringify({
        items: videoTrackItems,
        scenes: scenesRef.current || [],
        assetSlots: assetSlotsRef.current || {},
        styleTokens: styleTokensRef.current,
      });
      toast.success("تم حفظ المشروع والتايم لاين بنجاح! 🎉", { id: toastId });
    } catch (error: any) {
      console.warn("[Persistence] Manual save error:", error);
      toast.error(error.message || "فشل حفظ المشروع", { id: toastId });
    }
  }, [
    cards,
    videoTrackItems,
    saveVoiceBlocks,
    saveTimeline,
    lastSavedTimelineState,
    scenesRef,
    assetSlotsRef,
    styleTokensRef,
  ]);

  return {
    saveVoiceBlocks,
    saveTimeline,
    handleManualSave,
  };
}

export type Persistence = ReturnType<typeof usePersistence>;
