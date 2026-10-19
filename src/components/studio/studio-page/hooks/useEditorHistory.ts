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

  // History Helper (Ref-Safe)
  const recordHistory = useCallback(
    (
      newCards?: StudioBlock[],
      newItems?: TimelineItem[],
      newLayers?: TimelineLayer[],
      newLayerCount?: number,
      newScenes?: VideoSceneDefinition[],
      newAssetSlots?: Record<string, AssetSlot>,
    ) => {
      // [Ref-Safe] Use provided value OR fall back to current ref
      // This handles cases where one state is closure-stale (passed as undefined)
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

  const handleUndo = () => {
    const historyState = undoHistory();
    if (historyState) {
      setCards(historyState.cards);
      setVideoTrackItems(historyState.videoTrackItems);
      setLayersState(historyState.layersState);
      setManualLayerCount(historyState.manualLayerCount);
      if (historyState.scenes) setScenes(historyState.scenes);
      if (historyState.assetSlots) setAssetSlots(historyState.assetSlots);
    }
  };

  const handleRedo = () => {
    const historyState = redoHistory();
    if (historyState) {
      setCards(historyState.cards);
      setVideoTrackItems(historyState.videoTrackItems);
      setLayersState(historyState.layersState);
      setManualLayerCount(historyState.manualLayerCount);
      if (historyState.scenes) setScenes(historyState.scenes);
      if (historyState.assetSlots) setAssetSlots(historyState.assetSlots);
    }
  };

  // Wrapper for Timeline updates
  const handleVideoTrackUpdate = useCallback(
    (
      newItems: TimelineItem[] | ((prev: TimelineItem[]) => TimelineItem[]),
      commit: any = true,
    ) => {
      setVideoTrackItems((prev) => {
        const next = typeof newItems === "function" ? newItems(prev) : newItems;
        if (commit) {
          console.log(
            `[UndoRedo] TrackUpdate: ${prev.length} -> ${next.length} items`,
          );
          // Use refs for other states to avoid stale closures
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
    [pushState, cardsRef, layersStateRef, manualLayerCountRef, scenesRef, assetSlotsRef, setVideoTrackItems],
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
    handleUndo,
    handleRedo,
    handleVideoTrackUpdate,
    handleCardsUpdate,
    handleScenesUpdate,
    handleAssetSlotsUpdate,
  };
}

export type EditorHistory = ReturnType<typeof useEditorHistory>;
