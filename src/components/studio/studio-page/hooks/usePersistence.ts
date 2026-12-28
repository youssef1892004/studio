import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StudioBlock, TimelineItem } from "@/lib/types";
import {
  compactProjectAiMetadataForPersistence,
  hydrateProjectAiMetadataFromPersistence,
} from "@/lib/persistence/creative-metadata-compactor";
import {
  DEFAULT_AUTOSAVE_DEBOUNCE_MS,
  LIVE_STREAM_AUTOSAVE_DEBOUNCE_MS,
  serializeTimelinePersistenceSnapshot,
  TimelineSaveController,
} from "@/lib/persistence/timeline-save-controller";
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
  const lastAutosaveToastAtRef = useRef<number>(0);
  const lastTimelineMutationAtRef = useRef<number>(0);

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

      const hydratedReconciledMeta = hydrateProjectAiMetadataFromPersistence(reconciled.aiMetadata);
      const preservedAiMeta = hydrateProjectAiMetadataFromPersistence({
        ...(hydratedReconciledMeta || {}),
        ...(aiMetadataRef.current?.creativeProductionPlan && !hydratedReconciledMeta?.creativeProductionPlan
          ? { creativeProductionPlan: aiMetadataRef.current.creativeProductionPlan }
          : {}),
        ...(aiMetadataRef.current?.compiledCreativeProject && !hydratedReconciledMeta?.compiledCreativeProject
          ? { compiledCreativeProject: aiMetadataRef.current.compiledCreativeProject }
          : {}),
        ...(aiMetadataRef.current?.creativePlanHistory && !hydratedReconciledMeta?.creativePlanHistory
          ? { creativePlanHistory: aiMetadataRef.current.creativePlanHistory }
          : {}),
      });

      timelineRevisionRef.current = reconciled.timelineRevision;
      const compactedReconciledBaseline = compactProjectAiMetadataForPersistence(hydratedReconciledMeta);
      baselineAiMetadataRef.current = compactedReconciledBaseline
        ? JSON.parse(JSON.stringify(compactedReconciledBaseline))
        : undefined;

      videoRef.current = reconciled.items;
      layersStateRef.current = reconciled.layers;
      manualLayerCountRef.current = reconciled.layerCount;
      scenesRef.current = reconciled.scenes || [];
      assetSlotsRef.current = reconciled.assetSlots || {};
      styleTokensRef.current = reconciled.styleTokens;
      aiMetadataRef.current = preservedAiMeta;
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
      setAiMetadata(preservedAiMeta);
      setSchemaRevision(reconciled.schemaRevision || "2.0");

      lastSavedTimelineState.current = serializeTimelinePersistenceSnapshot({
        items: reconciled.items,
        layers: reconciled.layers || [],
        scenes: reconciled.scenes || [],
        assetSlots: reconciled.assetSlots || {},
        styleTokens: reconciled.styleTokens,
        aiMetadata: hydratedReconciledMeta,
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

  // 2. Timeline Persistence (videoTrackItems -> projects.blocks_json with optimistic CAS & deduplicated queue)
  const activePresetIdRef = useRef(activePresetId);
  activePresetIdRef.current = activePresetId;
  const projectIdRef = useRef(projectId);
  projectIdRef.current = projectId;
  const getAuthTokenRef = useRef(getAuthToken);
  getAuthTokenRef.current = getAuthToken;
  const reconcileRef = useRef(reconcileConflictFromServer);
  reconcileRef.current = reconcileConflictFromServer;

  const saveController = useMemo(
    () =>
      new TimelineSaveController({
        getProjectId: () => projectIdRef.current,
        getActivePresetId: () => activePresetIdRef.current,
        getManualLayerCount: () => manualLayerCountRef.current || 1,
        getAuthToken: () => getAuthTokenRef.current(),
        layersStateRef,
        scenesRef,
        assetSlotsRef,
        styleTokensRef,
        aiMetadataRef,
        schemaRevisionRef,
        timelineRevisionRef,
        baselineAiMetadataRef,
        lastSavedTimelineStateRef: lastSavedTimelineState,
        onSyncLayersState: (nextLayers) => {
          setLayersState(nextLayers);
        },
        onStatusChange: (nextStatus) => {
          setSaveStatus(nextStatus);
        },
        onConflictReconcile: async (conflictData) => {
          await reconcileRef.current(conflictData);
        },
        onSaveError: (err, saveOpts) => {
          console.warn("[Persistence] Timeline save failure:", err?.message || err);
          if (saveOpts?.silent) {
            const now = Date.now();
            if (now - lastAutosaveToastAtRef.current > 8_000) {
              lastAutosaveToastAtRef.current = now;
              toast.error("تعذر الحفظ التلقائي للتايم لاين؛ يرجى الضغط على حفظ لإعادة المحاولة.");
            }
          }
        },
      }),
    [
      layersStateRef,
      manualLayerCountRef,
      scenesRef,
      assetSlotsRef,
      styleTokensRef,
      aiMetadataRef,
      schemaRevisionRef,
      timelineRevisionRef,
      baselineAiMetadataRef,
      lastSavedTimelineState,
      setLayersState,
    ]
  );

  const saveTimeline = useCallback(
    async (itemsToSave: TimelineItem[], opts?: SaveTimelineOptions) => {
      return saveController.saveTimeline(itemsToSave, opts);
    },
    [saveController]
  );

  const flushPendingSave = useCallback(
    async (itemsOverride?: TimelineItem[], opts?: SaveTimelineOptions) => {
      return saveController.flushPendingSave(itemsOverride ?? videoRef.current, opts);
    },
    [saveController, videoRef]
  );

  // Cancel any pending debounced save timer on unmount
  useEffect(() => {
    return () => {
      saveController.cancelPendingSave();
    };
  }, [saveController]);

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

  // Effect: Coalesced Autosave Timeline
  // Uses 1500ms coalescing during active progressive AI Draft streaming / rapid mutation bursts
  // so SSE scene & asset arrivals never trigger 409 CAS storms, and 600ms for normal user edits.
  useEffect(() => {
    if (!timelineLoaded) return; // Guard: Do not save if timeline not loaded (prevents wiping)

    const currentTimelineSnapshot = serializeTimelinePersistenceSnapshot({
      items: videoTrackItems,
      layers: layersState || [],
      scenes: scenes || [],
      assetSlots: assetSlots || {},
      styleTokens: styleTokens,
      aiMetadata: aiMetadata,
    });
    if (currentTimelineSnapshot === lastSavedTimelineState.current) return;

    const now = Date.now();
    const isRapidBurst = now - lastTimelineMutationAtRef.current < 450;
    lastTimelineMutationAtRef.current = now;

    const hasProvisionalAiScene = (scenes || []).some(
      (s) => (s.metadata as any)?.readinessStatus === "provisional"
    );
    const hasActiveAiDraftItems = videoTrackItems.some(
      (it) =>
        (it.metadata as any)?.readinessStatus === "provisional" ||
        (it.metadata as any)?.ownership === "ai_draft"
    );
    const debounceMs =
      hasProvisionalAiScene || (isRapidBurst && hasActiveAiDraftItems)
        ? LIVE_STREAM_AUTOSAVE_DEBOUNCE_MS
        : DEFAULT_AUTOSAVE_DEBOUNCE_MS;

    setSaveStatus("unsaved");
    saveController
      .scheduleCoalescedSave(videoTrackItems, { silent: true, debounceMs })
      .catch((err) => {
        console.warn("[Autosave] Failed to autosave timeline:", err?.message || err);
      });
  }, [
    videoTrackItems,
    layersState,
    scenes,
    assetSlots,
    styleTokens,
    aiMetadata,
    saveController,
    timelineLoaded,
    lastSavedTimelineState,
  ]);

  // Effect: Flush unsaved timeline changes on window reload/close
  useEffect(() => {
    if (!timelineLoaded) return;

    const handleBeforeUnload = () => {
      const currentTimelineSnapshot = serializeTimelinePersistenceSnapshot({
        items: videoTrackItems,
        layers: layersState || [],
        scenes: scenes || [],
        assetSlots: assetSlots || {},
        styleTokens: styleTokens,
        aiMetadata: aiMetadata,
      });
      if (
        currentTimelineSnapshot !== lastSavedTimelineState.current &&
        (videoTrackItems.length > 0 || (scenes && scenes.length > 0))
      ) {
        saveController
          .flushPendingSave(videoTrackItems, { force: true, keepalive: true, silent: true })
          .catch((err) => {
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
    saveController,
    timelineLoaded,
    lastSavedTimelineState,
  ]);

  const handleManualSave = useCallback(async () => {
    const toastId = toast.loading("جاري حفظ المشروع...");
    setSaveStatus("saving");
    try {
      await Promise.all([
        saveVoiceBlocks(cards, { throwOnError: true }),
        saveController.flushPendingSave(videoTrackItems, { force: true }),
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
    saveController,
  ]);

  return {
    saveVoiceBlocks,
    saveTimeline,
    flushPendingSave,
    handleManualSave,
    saveStatus,
  };
}

export type Persistence = ReturnType<typeof usePersistence>;
