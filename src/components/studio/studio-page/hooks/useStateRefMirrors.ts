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
    scenes,
    scenesRef,
    assetSlots,
    assetSlotsRef,
    styleTokens,
    styleTokensRef,
    aiMetadata,
    aiMetadataRef,
    schemaRevision,
    schemaRevisionRef,
    isBuffering,
    isBufferingRef,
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

  useEffect(() => {
    scenesRef.current = scenes;
  }, [scenes]);

  useEffect(() => {
    assetSlotsRef.current = assetSlots;
  }, [assetSlots]);

  useEffect(() => {
    styleTokensRef.current = styleTokens;
  }, [styleTokens]);

  useEffect(() => {
    aiMetadataRef.current = aiMetadata;
  }, [aiMetadata]);

  useEffect(() => {
    schemaRevisionRef.current = schemaRevision;
  }, [schemaRevision]);

  useEffect(() => {
    isBufferingRef.current = isBuffering;
  }, [isBuffering]);
}
