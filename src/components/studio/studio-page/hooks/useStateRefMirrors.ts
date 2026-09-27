import { useEffect } from "react";
import type { StudioState } from "./useStudioState";

/**
 * Mirrors selected state into refs so long-lived callbacks (undo/redo, subscriptions, autosave)
 * always read the latest value instead of a stale closure.
 */
export function useStateRefMirrors(state: StudioState) {
  const {
    cards,
    videoTrackItems,
    cardsRef,
    videoRef,
    manualLayerCount,
    layersState,
    activeCardId,
    activeCardIdRef,
    layersStateRef,
    manualLayerCountRef,
  } = state;

  useEffect(() => {
    cardsRef.current = cards;
  }, [cards]);
  useEffect(() => {
    videoRef.current = videoTrackItems;
  }, [videoTrackItems]);

  useEffect(() => {
    activeCardIdRef.current = activeCardId;
  }, [activeCardId]);

  useEffect(() => {
    layersStateRef.current = layersState;
  }, [layersState]);

  useEffect(() => {
    manualLayerCountRef.current = manualLayerCount;
  }, [manualLayerCount]);
}
