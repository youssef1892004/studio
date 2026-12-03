import { useCallback, useEffect, useRef, useState } from "react";
import { StudioBlock, TimelineItem } from "@/lib/types";
import { structureTimelineData } from "@/lib/timeline-adapters";
import { computeAiMetadataDelta } from "@/lib/timeline-revision";
import { getProjectById } from "@/lib/graphql";
import { parseConflictReconciliationState } from "../utils/projectLoading";
import toast from "react-hot-toast";
import type { StudioState } from "./useStudioState";

export type ProjectSaveStatus = "saved" | "saving" | "unsaved" | "error";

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
    setVideoTrackItems,
    videoRef,
    activePresetId,
    setActivePresetId,
    manualLayerCount,
    setManualLayerCount,
    manualLayerCountRef,
    layersState,
    setLayersState,
    projectId,
    timelineLoaded,
    layersStateRef,
    lastSavedCardsState,
    lastSavedTimelineState,
    token,
    scenes,
    setScenes,
    scenesRef,
    assetSlots,
    setAssetSlots,
    assetSlotsRef,
    styleTokens,
    setStyleTokens,
    styleTokensRef,
    aiMetadata,
    setAiMetadata,
    aiMetadataRef,
    setSchemaRevision,
    schemaRevisionRef,
    timelineRevisionRef,
    baselineAiMetadataRef,
  } = state;

  const [saveStatus, setSaveStatus] = useState<ProjectSaveStatus>("saved");
  const timelineSaveQueueRef = useRef<Promise<void>>(Promise.resolve());

  const getAuthToken = useCallback(() => {
    return token || (typeof window !== "undefined" ? localStorage.getItem("token") : null);
  }, [token]);

  // 1. Voice Blocks Persistence (cards -> blocks table)
  const saveVoiceBlocks = useCallback(
    async (blocksToSave: StudioBlock[], opts?: { throwOnError?: boolean }) => {
      try {
        setSaveStatus("saving");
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
          setSaveStatus("error");
          const errData = await res.json().catch(() => ({}));
          console.warn("[Persistence] Voice blocks save warning:", res.status, errData);
          if (opts?.throwOnError) {
            throw new Error(errData.error || `HTTP ${res.status}`);
          }
          return false;
        }

        lastSavedCardsState.current = JSON.stringify(
          blocksToSave.map((c) => ({
            ...c,
            isGenerating: false,
            voiceSelected: c.voiceSelected,
          })),
        );
        setSaveStatus("saved");
        return true;
      } catch (err) {
        setSaveStatus("error");
        console.warn("[Persistence] Voice blocks save transient error:", err);
        if (opts?.throwOnError) {
          throw err;
        }
        return false;
      }
    },
    [projectId, getAuthToken, lastSavedCardsState],
  );

  const reconcileConflictFromServer = useCallback(
    async (conflictBody: { currentRevision?: number; latestBlocksJson?: any }) => {
      let latestBlocksJson = conflictBody?.latestBlocksJson;
      let currentRevision = conflictBody?.currentRevision;

      if (!latestBlocksJson && projectId) {
        const freshProject = await getProjectById(projectId).catch(() => null);
        if (freshProject?.blocks_json) {
          latestBlocksJson = freshProject.blocks_json;
        }
      }

      if (!latestBlocksJson) return;

      const reconciled = parseConflictReconciliationState({
        currentRevision,
        latestBlocksJson,
      });

      timelineRevisionRef.current = reconciled.timelineRevision;
      baselineAiMetadataRef.current = reconciled.aiMetadata
        ? JSON.parse(JSON.stringify(reconciled.aiMetadata))
        : undefined;

      videoRef.current = reconciled.items;
      layersStateRef.current = reconciled.layers;
      manualLayerCountRef.current = reconciled.layerCount;
      scenesRef.current = reconciled.scenes || [];
      assetSlotsRef.current = reconciled.assetSlots || {};
      styleTokensRef.current = reconciled.styleTokens;
      aiMetadataRef.current = reconciled.aiMetadata;
      schemaRevisionRef.current = reconciled.schemaRevision || "2.0";

      if (reconciled.activePresetId) {
        setActivePresetId(reconciled.activePresetId);
      }
      setVideoTrackItems(reconciled.items);
      setLayersState(reconciled.layers);
      setManualLayerCount(reconciled.layerCount);
      setScenes(reconciled.scenes || []);
      setAssetSlots(reconciled.assetSlots || {});
      setStyleTokens(reconciled.styleTokens);
      setAiMetadata(reconciled.aiMetadata);
      setSchemaRevision(reconciled.schemaRevision || "2.0");

      lastSavedTimelineState.current = JSON.stringify({
        items: reconciled.items,
        layers: (reconciled.layers || []).map((l) => ({
          id: l.id,
          name: l.name,
          type: l.type,
          order: l.order,
          isLocked: l.isLocked,
          isVisible: l.isVisible,
          isMuted: l.isMuted,
        })),
        scenes: reconciled.scenes || [],
        assetSlots: reconciled.assetSlots || {},
        styleTokens: reconciled.styleTokens,
        aiMetadata: reconciled.aiMetadata,
      });

      setSaveStatus("saved");
      toast.error(
        "تم تحديث التايم لاين بأحدث نسخة محفوظة على الخادم لمنع الكتابة فوق تعديلات أحدث.",
      );
    },
    [
      projectId,
      timelineRevisionRef,
      baselineAiMetadataRef,
      videoRef,
      layersStateRef,
      manualLayerCountRef,
      scenesRef,
      assetSlotsRef,
      styleTokensRef,
      aiMetadataRef,
      schemaRevisionRef,
      setActivePresetId,
      setVideoTrackItems,
      setLayersState,
      setManualLayerCount,
      setScenes,
      setAssetSlots,
      setStyleTokens,
      setAiMetadata,
      setSchemaRevision,
      lastSavedTimelineState,
    ],
  );

  // 2. Timeline Persistence (videoTrackItems -> projects.blocks_json with optimistic CAS)
  const saveTimeline = useCallback(
    async (
      itemsToSave: TimelineItem[],
      opts?: SaveTimelineOptions,
    ) => {
      const runSingleSave = async () => {
        // [Safety Guard] Prevent Empty Saves (Wipe Protection) unless forced
        const force = !!opts?.force;
        const hasAnalyzedAssets =
          Boolean(aiMetadataRef.current?.assetAnalyses) &&
          Object.keys(aiMetadataRef.current?.assetAnalyses || {}).length > 0;
        const hasCreativeBrainOrChat = Boolean(
          aiMetadataRef.current?.creativeProductionPlan ||
            aiMetadataRef.current?.compiledCreativeProject ||
            aiMetadataRef.current?.classicDirectorPlan ||
            aiMetadataRef.current?.classicDirectorProduction ||
            aiMetadataRef.current?.creationChat,
        );
        if (
          !force &&
          !itemsToSave.length &&
          layersStateRef.current.length === 0 &&
          (!scenesRef.current || scenesRef.current.length === 0) &&
          !hasAnalyzedAssets &&
          !hasCreativeBrainOrChat
        ) {
          console.warn(
            "[Timeline Save] Skipped empty timeline save (Safety Guard)",
          );
          return;
        }

        // V2 / V2.1: Structure Data (omit full aiMetadata; send only changed delta keys)
        const structuredData = structureTimelineData(
          itemsToSave,
          manualLayerCount,
          activePresetId,
          layersStateRef.current,
          {
            scenes: scenesRef.current,
            assetSlots: assetSlotsRef.current,
            styleTokens: styleTokensRef.current,
            schemaRevision: schemaRevisionRef.current,
          },
        );

        // [Safety Guard] Schema Assertion
        if (
          structuredData.kind !== "projectData" ||
          structuredData.version !== 2 ||
          !Array.isArray(structuredData.layers)
        ) {
          setSaveStatus("error");
          console.warn(
            "[Timeline Save] Invalid timeline schema generated. Save aborted.",
            structuredData,
          );
          if (opts?.silent) return;
          throw new Error("Invalid timeline schema assertion failed");
        }

        const expectedRevision = timelineRevisionRef.current;
        const aiMetadataDelta = computeAiMetadataDelta(
          baselineAiMetadataRef.current,
          aiMetadataRef.current,
        );

        console.log(
          `[Persistence] Saving Timeline V2 rev=${expectedRevision} (${structuredData.layers.length} layers, ${itemsToSave.length} clips, ${structuredData.scenes?.length || 0} scenes, ${Object.keys(structuredData.assetSlots || {}).length} slots)`,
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
          expectedRevision,
          ...(aiMetadataDelta ? { aiMetadataDelta } : {}),
        });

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
          setSaveStatus("saving");
          const res = await fetch(`/api/project/save-timeline`, fetchOptions);

          if (res.status === 409) {
            const conflictData = await res.json().catch(() => ({}));
            console.warn(
              "[Persistence] Timeline revision conflict (409) — reconciling with latest server state:",
              conflictData?.currentRevision,
            );
            await reconcileConflictFromServer(conflictData);
            if (opts?.silent) return;
            throw new Error("Timeline updated from newer server version (409 conflict reconciled).");
          }

          if (!res.ok) {
            setSaveStatus("error");
            const errData = await res.json().catch(() => ({}));
            console.warn("[Persistence] Timeline save failed:", res.status, errData);
            if (opts?.silent) return;
            throw new Error(errData.error || `HTTP ${res.status}`);
          }

          const savedBody = await res.json().catch(() => ({}));
          if (typeof savedBody?.revision === "number" && savedBody.revision >= 0) {
            timelineRevisionRef.current = savedBody.revision;
          } else {
            timelineRevisionRef.current = expectedRevision + 1;
          }

          const nextBaselineMeta =
            savedBody?.aiMetadata && typeof savedBody.aiMetadata === "object"
              ? savedBody.aiMetadata
              : aiMetadataRef.current;
          baselineAiMetadataRef.current = nextBaselineMeta
            ? JSON.parse(JSON.stringify(nextBaselineMeta))
            : undefined;

          lastSavedTimelineState.current = JSON.stringify({
            items: itemsToSave,
            layers: structuredData.layers.map((l) => ({
              id: l.id,
              name: l.name,
              type: l.type,
              order: l.order,
              isLocked: l.isLocked,
              isVisible: l.isVisible,
              isMuted: l.isMuted,
            })),
            scenes: scenesRef.current || [],
            assetSlots: assetSlotsRef.current || {},
            styleTokens: styleTokensRef.current,
            aiMetadata: aiMetadataRef.current,
          });
          setSaveStatus("saved");
          console.log(
            `[Persistence] Timeline saved successfully! New rev=${timelineRevisionRef.current}`,
          );
        } catch (err: any) {
          if (!String(err?.message || "").includes("409 conflict reconciled")) {
            setSaveStatus("error");
          }
          console.warn("[Persistence] Timeline save transient failure:", err?.message || err);
          if (opts?.silent) return;
          throw err;
        }
      };

      // Serialize in-flight timeline saves in this tab so sequential edits/Undo/Redo pick up the latest revision
      const queued = timelineSaveQueueRef.current.then(runSingleSave, runSingleSave);
      timelineSaveQueueRef.current = queued.catch(() => {});
      return queued;
    },
    [
      projectId,
      activePresetId,
      manualLayerCount,
      getAuthToken,
      reconcileConflictFromServer,
      lastSavedTimelineState,
      layersStateRef,
      scenesRef,
      assetSlotsRef,
      styleTokensRef,
      aiMetadataRef,
      schemaRevisionRef,
      timelineRevisionRef,
      baselineAiMetadataRef,
      setLayersState,
    ],
  );

  // Effect: Autosave Voice Blocks
  useEffect(() => {
    if (!timelineLoaded) return;

    const currentCardsString = JSON.stringify(
      cards.map((c) => ({
        ...c,
        isGenerating: false,
        voiceSelected: c.voiceSelected,
      })),
    );

    if (currentCardsString === lastSavedCardsState.current) return;

    setSaveStatus("unsaved");
    const handler = setTimeout(() => {
      saveVoiceBlocks(cards);
    }, 1000);
    return () => clearTimeout(handler);
  }, [cards, saveVoiceBlocks, timelineLoaded, lastSavedCardsState]);

  // Effect: Autosave Timeline (Responsive 600ms debounce)
  useEffect(() => {
    if (!timelineLoaded) return; // Guard: Do not save if timeline not loaded (prevents wiping)

    const currentTimelineSnapshot = JSON.stringify({
      items: videoTrackItems,
      layers: (layersState || []).map((l) => ({
        id: l.id,
        name: l.name,
        type: l.type,
        order: l.order,
        isLocked: l.isLocked,
        isVisible: l.isVisible,
        isMuted: l.isMuted,
      })),
      scenes: scenes || [],
      assetSlots: assetSlots || {},
      styleTokens: styleTokens,
      aiMetadata: aiMetadata,
    });
    if (currentTimelineSnapshot === lastSavedTimelineState.current) return;

    setSaveStatus("unsaved");
    const handler = setTimeout(() => {
      saveTimeline(videoTrackItems, { silent: true }).catch((err) => {
        console.warn("[Autosave] Failed to autosave timeline:", err?.message || err);
      });
    }, 600); // 600ms debounce for quick persistence before reload

    return () => clearTimeout(handler);
  }, [
    videoTrackItems,
    layersState,
    scenes,
    assetSlots,
    styleTokens,
    aiMetadata,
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
        layers: (layersState || []).map((l) => ({
          id: l.id,
          name: l.name,
          type: l.type,
          order: l.order,
          isLocked: l.isLocked,
          isVisible: l.isVisible,
          isMuted: l.isMuted,
        })),
        scenes: scenes || [],
        assetSlots: assetSlots || {},
        styleTokens: styleTokens,
        aiMetadata: aiMetadata,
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
    layersState,
    scenes,
    assetSlots,
    styleTokens,
    aiMetadata,
    saveTimeline,
    timelineLoaded,
    lastSavedTimelineState,
  ]);

  const handleManualSave = useCallback(async () => {
    const toastId = toast.loading("جاري حفظ المشروع...");
    setSaveStatus("saving");
    try {
      await Promise.all([
        saveVoiceBlocks(cards, { throwOnError: true }),
        saveTimeline(videoTrackItems, { force: true }),
      ]);
      setSaveStatus("saved");
      toast.success("تم حفظ المشروع والتايم لاين بنجاح! 🎉", { id: toastId });
    } catch (error: any) {
      setSaveStatus("error");
      console.warn("[Persistence] Manual save error:", error);
      toast.error(error.message || "فشل حفظ المشروع", { id: toastId });
    }
  }, [
    cards,
    videoTrackItems,
    saveVoiceBlocks,
    saveTimeline,
  ]);

  return {
    saveVoiceBlocks,
    saveTimeline,
    handleManualSave,
    saveStatus,
  };
}

export type Persistence = ReturnType<typeof usePersistence>;
