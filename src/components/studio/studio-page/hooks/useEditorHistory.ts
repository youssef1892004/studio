import { useCallback } from "react";
import { useStudioHistory } from "@/hooks/useStudioHistory";
import {
  StudioBlock,
  TimelineItem,
  TimelineLayer,
  VideoSceneDefinition,
  AssetSlot,
} from "@/lib/types";
import type { StudioState } from "./useStudioState";

/**
 * Undo/redo history for cards, timeline items, layers, scenes, and asset slots,
 * plus ref-safe wrappers that record a history snapshot whenever those collections change.
 */
export function useEditorHistory(state: StudioState) {
  const {
    setCards,
    setVideoTrackItems,
    cardsRef,
    videoRef,
    setManualLayerCount,
    setLayersState,
    layersStateRef,
    manualLayerCountRef,
    setScenes,
    scenesRef,
    setAssetSlots,
    assetSlotsRef,
  } = state;

  // Undo/Redo History
  const {
    undo: undoHistory,
    redo: redoHistory,
    pushState,
    patchHistory,
    canUndo,
    canRedo,
    resetHistory,
  } = useStudioHistory<{
    cards: StudioBlock[];
    videoTrackItems: TimelineItem[];
    layersState: TimelineLayer[];
    manualLayerCount: number;
    scenes?: VideoSceneDefinition[];
    assetSlots?: Record<string, AssetSlot>;
  }>({
    cards: [],
    videoTrackItems: [],
    layersState: [],
    manualLayerCount: 1,
    scenes: [],
    assetSlots: {},
  });

  // History Helper (Ref-Safe & Synchronous)
  const recordHistory = useCallback(
    (
      newCards?: StudioBlock[],
      newItems?: TimelineItem[],
      newLayers?: TimelineLayer[],
      newLayerCount?: number,
      newScenes?: VideoSceneDefinition[],
      newAssetSlots?: Record<string, AssetSlot>,
    ) => {
      if (newCards !== undefined) cardsRef.current = newCards;
      if (newItems !== undefined) videoRef.current = newItems;
      if (newLayers !== undefined) layersStateRef.current = newLayers;
      if (newLayerCount !== undefined) manualLayerCountRef.current = newLayerCount;
      if (newScenes !== undefined) scenesRef.current = newScenes;
      if (newAssetSlots !== undefined) assetSlotsRef.current = newAssetSlots;

      pushState({
        cards: newCards ?? cardsRef.current,
        videoTrackItems: newItems ?? videoRef.current,
        layersState: newLayers ?? layersStateRef.current,
        manualLayerCount: newLayerCount ?? manualLayerCountRef.current,
        scenes: newScenes ?? scenesRef.current,
        assetSlots: newAssetSlots ?? assetSlotsRef.current,
      });
    },
    [pushState, cardsRef, videoRef, layersStateRef, manualLayerCountRef, scenesRef, assetSlotsRef],
  );

  const handleUndo = useCallback(() => {
    const historyState = undoHistory();
    if (historyState) {
      cardsRef.current = historyState.cards;
      videoRef.current = historyState.videoTrackItems;
      layersStateRef.current = historyState.layersState;
      manualLayerCountRef.current = historyState.manualLayerCount;
      if (historyState.scenes) scenesRef.current = historyState.scenes;
      if (historyState.assetSlots) assetSlotsRef.current = historyState.assetSlots;

      setCards(historyState.cards);
      setVideoTrackItems(historyState.videoTrackItems);
      setLayersState(historyState.layersState);
      setManualLayerCount(historyState.manualLayerCount);
      if (historyState.scenes) setScenes(historyState.scenes);
      if (historyState.assetSlots) setAssetSlots(historyState.assetSlots);
    }
  }, [
    undoHistory,
    cardsRef,
    videoRef,
    layersStateRef,
    manualLayerCountRef,
    scenesRef,
    assetSlotsRef,
    setCards,
    setVideoTrackItems,
    setLayersState,
    setManualLayerCount,
    setScenes,
    setAssetSlots,
  ]);

  const handleRedo = useCallback(() => {
    const historyState = redoHistory();
    if (historyState) {
      cardsRef.current = historyState.cards;
      videoRef.current = historyState.videoTrackItems;
      layersStateRef.current = historyState.layersState;
      manualLayerCountRef.current = historyState.manualLayerCount;
      if (historyState.scenes) scenesRef.current = historyState.scenes;
      if (historyState.assetSlots) assetSlotsRef.current = historyState.assetSlots;

      setCards(historyState.cards);
      setVideoTrackItems(historyState.videoTrackItems);
      setLayersState(historyState.layersState);
      setManualLayerCount(historyState.manualLayerCount);
      if (historyState.scenes) setScenes(historyState.scenes);
      if (historyState.assetSlots) setAssetSlots(historyState.assetSlots);
    }
  }, [
    redoHistory,
    cardsRef,
    videoRef,
    layersStateRef,
    manualLayerCountRef,
    scenesRef,
    assetSlotsRef,
    setCards,
    setVideoTrackItems,
    setLayersState,
    setManualLayerCount,
    setScenes,
    setAssetSlots,
  ]);

  // Synchronized Layer State updater that keeps layersStateRef in sync immediately
  const handleLayersStateChange = useCallback(
    (
      nextOrUpdater: TimelineLayer[] | ((prev: TimelineLayer[]) => TimelineLayer[]),
      commit = false,
    ) => {
      setLayersState((prev) => {
        const next =
          typeof nextOrUpdater === "function" ? nextOrUpdater(prev) : nextOrUpdater;
        layersStateRef.current = next;
        if (commit) {
          pushState({
            cards: cardsRef.current,
            videoTrackItems: videoRef.current,
            layersState: next,
            manualLayerCount: manualLayerCountRef.current,
            scenes: scenesRef.current,
            assetSlots: assetSlotsRef.current,
          });
        }
        return next;
      });
    },
    [pushState, cardsRef, videoRef, layersStateRef, manualLayerCountRef, scenesRef, assetSlotsRef, setLayersState],
  );

  // Wrapper for Timeline updates (supports atomic layer updates and silent background metadata patches)
  const handleVideoTrackUpdate = useCallback(
    (
      newItems: TimelineItem[] | ((prev: TimelineItem[]) => TimelineItem[]),
      commitOrMeta: any = true,
    ) => {
      const isSilent =
        commitOrMeta && typeof commitOrMeta === "object" && commitOrMeta.silent === true;
      const shouldCommit =
        !isSilent &&
        (commitOrMeta === true ||
          (commitOrMeta &&
            typeof commitOrMeta === "object" &&
            commitOrMeta.commit !== false));

      if (commitOrMeta && typeof commitOrMeta === "object") {
        if (Array.isArray(commitOrMeta.nextLayers)) {
          layersStateRef.current = commitOrMeta.nextLayers;
          setLayersState(commitOrMeta.nextLayers);
        }
        if (typeof commitOrMeta.nextLayerCount === "number") {
          manualLayerCountRef.current = commitOrMeta.nextLayerCount;
          setManualLayerCount(commitOrMeta.nextLayerCount);
        }
      }

      setVideoTrackItems((prev) => {
        const next = typeof newItems === "function" ? newItems(prev) : newItems;
        videoRef.current = next;

        if (isSilent) {
          if (typeof newItems === "function") {
            patchHistory((snapshot) => ({
              ...snapshot,
              videoTrackItems: newItems(snapshot.videoTrackItems),
            }));
          }
          return next;
        }

        if (shouldCommit) {
          pushState({
            cards: cardsRef.current,
            videoTrackItems: next,
            layersState: layersStateRef.current,
            manualLayerCount: manualLayerCountRef.current,
            scenes: scenesRef.current,
            assetSlots: assetSlotsRef.current,
          });
        }
        return next;
      });
    },
    [
      pushState,
      patchHistory,
      cardsRef,
      videoRef,
      layersStateRef,
      manualLayerCountRef,
      scenesRef,
      assetSlotsRef,
      setVideoTrackItems,
      setLayersState,
      setManualLayerCount,
    ],
  );

  // [Undo/Redo] Wrapper for Cards updates (Voice blocks) + history
  const handleCardsUpdate = useCallback(
    (
      nextOrUpdater: StudioBlock[] | ((prev: StudioBlock[]) => StudioBlock[]),
      commit = true,
    ) => {
      setCards((prev) => {
        const next =
          typeof nextOrUpdater === "function"
            ? nextOrUpdater(prev)
            : nextOrUpdater;
        if (commit) {
          console.log(
            `[UndoRedo] CardsUpdate: ${prev.length} -> ${next.length} cards`,
          );
          // Use refs for other states
          pushState({
            cards: next,
            videoTrackItems: videoRef.current,
            layersState: layersStateRef.current,
            manualLayerCount: manualLayerCountRef.current,
            scenes: scenesRef.current,
            assetSlots: assetSlotsRef.current,
          });
        }
        return next;
      });
    },
    [pushState, videoRef, layersStateRef, manualLayerCountRef, scenesRef, assetSlotsRef, setCards],
  );

  // Wrapper for Scenes updates
  const handleScenesUpdate = useCallback(
    (
      nextOrUpdater: VideoSceneDefinition[] | ((prev: VideoSceneDefinition[]) => VideoSceneDefinition[]),
      commit = true,
    ) => {
      setScenes((prev) => {
        const next =
          typeof nextOrUpdater === "function"
            ? nextOrUpdater(prev)
            : nextOrUpdater;
        if (commit) {
          pushState({
            cards: cardsRef.current,
            videoTrackItems: videoRef.current,
            layersState: layersStateRef.current,
            manualLayerCount: manualLayerCountRef.current,
            scenes: next,
            assetSlots: assetSlotsRef.current,
          });
        }
        return next;
      });
    },
    [pushState, cardsRef, videoRef, layersStateRef, manualLayerCountRef, assetSlotsRef, setScenes],
  );

  // Wrapper for Asset Slots updates
  const handleAssetSlotsUpdate = useCallback(
    (
      nextOrUpdater: Record<string, AssetSlot> | ((prev: Record<string, AssetSlot>) => Record<string, AssetSlot>),
      commit = true,
    ) => {
      setAssetSlots((prev) => {
        const next =
          typeof nextOrUpdater === "function"
            ? nextOrUpdater(prev)
            : nextOrUpdater;
        if (commit) {
          pushState({
            cards: cardsRef.current,
            videoTrackItems: videoRef.current,
            layersState: layersStateRef.current,
            manualLayerCount: manualLayerCountRef.current,
            scenes: scenesRef.current,
            assetSlots: next,
          });
        }
        return next;
      });
    },
    [pushState, cardsRef, videoRef, layersStateRef, manualLayerCountRef, scenesRef, setAssetSlots],
  );

  return {
    canUndo,
    canRedo,
    resetHistory,
    recordHistory,
    patchHistory,
    handleUndo,
    handleRedo,
    handleLayersStateChange,
    handleVideoTrackUpdate,
    handleCardsUpdate,
    handleScenesUpdate,
    handleAssetSlotsUpdate,
  };
}

export type EditorHistory = ReturnType<typeof useEditorHistory>;
