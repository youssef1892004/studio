import { useCallback } from "react";
import { useStudioHistory } from "@/hooks/useStudioHistory";
import { StudioBlock, TimelineItem, TimelineLayer } from "@/lib/types";
import type { StudioState } from "./useStudioState";

/**
 * Undo/redo history for cards, timeline items and layers, plus the ref-safe wrappers
 * that record a history snapshot whenever those collections change.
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
  }>({ cards: [], videoTrackItems: [], layersState: [], manualLayerCount: 1 });

  // History Helper (Ref-Safe)
  const recordHistory = useCallback(
    (
      newCards?: StudioBlock[],
      newItems?: TimelineItem[],
      newLayers?: TimelineLayer[],
      newLayerCount?: number,
    ) => {
      // [Ref-Safe] Use provided value OR fall back to current ref
      // This handles cases where one state is closure-stale (passed as undefined)
      pushState({
        cards: newCards ?? cardsRef.current,
        videoTrackItems: newItems ?? videoRef.current,
        layersState: newLayers ?? layersStateRef.current,
        manualLayerCount: newLayerCount ?? manualLayerCountRef.current,
      });
    },
    [pushState],
  );

  const handleUndo = () => {
    const state = undoHistory();
    if (state) {
      setCards(state.cards);
      setVideoTrackItems(state.videoTrackItems);
      setLayersState(state.layersState);
      setManualLayerCount(state.manualLayerCount);
    }
  };

  const handleRedo = () => {
    const state = redoHistory();
    if (state) {
      setCards(state.cards);
      setVideoTrackItems(state.videoTrackItems);
      setLayersState(state.layersState);
      setManualLayerCount(state.manualLayerCount);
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
          // Use cardsRef.current for latest cards state
          pushState({
            cards: cardsRef.current,
            videoTrackItems: next,
            layersState: layersStateRef.current,
            manualLayerCount: manualLayerCountRef.current,
          });
        }
        return next;
      });
    },
    [pushState],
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
          // Use videoRef.current for latest timeline state
          pushState({
            cards: next,
            videoTrackItems: videoRef.current,
            layersState: layersStateRef.current,
            manualLayerCount: manualLayerCountRef.current,
          });
        }
        return next;
      });
    },
    [pushState],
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
  };
}

export type EditorHistory = ReturnType<typeof useEditorHistory>;
