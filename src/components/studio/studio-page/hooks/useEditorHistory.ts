import { useCallback } from "react";
import { useStudioHistory } from "@/hooks/useStudioHistory";
import {
  StudioBlock,
  TimelineItem,
  TimelineLayer,
  VideoSceneDefinition,
  AssetSlot,
  SharedStyleTokens,
  AppliedCreativeBrainRecord,
} from "@/lib/types";
import type { CreativePlanContractResult } from "@/lib/creative-plan-contract";
import {
  diffModifiedFields,
  expandProtectedFieldAliases,
  getPendingAiSuggestions,
  markAiElementDeleted,
  stampUserModifiedFields,
  type ProtectableTarget,
} from "@/lib/creative-brain/user-edit-protection";
import type { MotionElement, MotionGraphicsDocument } from "@/lib/motion-graphics/types";
import type { StudioState } from "./useStudioState";

export interface VideoTrackUpdateMeta {
  commit?: boolean;
  silent?: boolean;
  fromAiStream?: boolean;
  skipUserEditStamp?: boolean;
  nextLayers?: TimelineLayer[];
  nextLayerCount?: number;
}

function getResolvedSuggestionFields(
  prevPending: Record<string, { value: unknown }> | undefined,
  nextPending: Record<string, { value: unknown }> | undefined,
  target: ProtectableTarget,
): Set<string> {
  const resolved = new Set<string>();
  if (!prevPending) return resolved;
  for (const key of Object.keys(prevPending)) {
    if (!nextPending || !Object.prototype.hasOwnProperty.call(nextPending, key)) {
      for (const alias of expandProtectedFieldAliases([key], target, false)) {
        resolved.add(alias);
      }
    }
  }
  return resolved;
}

function annotateMotionDocumentUserEdits(
  prevDoc: MotionGraphicsDocument,
  nextDoc: MotionGraphicsDocument,
): MotionGraphicsDocument {
  if (prevDoc === nextDoc) return nextDoc;

  const prevById = new Map<string, MotionElement>();
  for (const el of prevDoc.elements || []) {
    prevById.set(el.id, el);
  }
  const nextIds = new Set<string>((nextDoc.elements || []).map((el) => el.id));

  // 1. Tombstone any elements removed by the user
  const deletedElementIds: string[] = [];
  for (const prevEl of prevDoc.elements || []) {
    if (!nextIds.has(prevEl.id)) {
      deletedElementIds.push(prevEl.id);
    }
  }

  let docWithTombstones = nextDoc;
  if (deletedElementIds.length > 0) {
    docWithTombstones = markAiElementDeleted(nextDoc, deletedElementIds);
  }

  // 2. Stamp property-level userModifiedFields on modified nested elements
  let anyElementAnnotated = false;
  const annotatedElements = (docWithTombstones.elements || []).map((nextEl) => {
    const prevEl = prevById.get(nextEl.id);
    if (!prevEl) {
      if (nextEl.ownership) return nextEl;
      anyElementAnnotated = true;
      return {
        ...nextEl,
        ownership: "user" as const,
      };
    }
    if (prevEl === nextEl) return nextEl;

    const rawChanged = diffModifiedFields(prevEl, nextEl);
    if (rawChanged.length === 0) return nextEl;

    const prevPending = getPendingAiSuggestions(prevEl);
    const nextPending = getPendingAiSuggestions(nextEl);
    const resolvedFields = getResolvedSuggestionFields(prevPending, nextPending, nextEl);
    const userChanged = rawChanged.filter((field) => !resolvedFields.has(field));
    if (userChanged.length === 0) return nextEl;

    anyElementAnnotated = true;
    return stampUserModifiedFields(nextEl, userChanged);
  });

  if (!anyElementAnnotated && deletedElementIds.length === 0) {
    return nextDoc;
  }

  return {
    ...docWithTombstones,
    elements: annotatedElements,
  };
}

/**
 * Pure helper invoked on manual (non-silent, non-AI-stream) timeline updates.
 * Diffs prev vs next TimelineItems & embedded MotionGraphicsDocuments and stamps
 * property-level userModifiedFields + userDeletedElementIds tombstones so
 * background progressive AI streaming never overwrites manual user edits.
 */
export function annotateUserEditedTimelineItems(
  prevItems: TimelineItem[],
  nextItems: TimelineItem[],
): TimelineItem[] {
  const prevById = new Map<string, TimelineItem>();
  for (const item of prevItems) {
    prevById.set(item.id, item);
  }

  return nextItems.map((nextItem) => {
    const prevItem = prevById.get(nextItem.id);
    if (!prevItem) {
      // Newly added or duplicated clip: if it inherited AI draft metadata, promote to user ownership
      if (
        nextItem.metadata &&
        (nextItem.metadata.generationSessionId ||
          nextItem.metadata.source === "creative_brain") &&
        nextItem.metadata.ownership !== "user"
      ) {
        return {
          ...nextItem,
          metadata: {
            ...nextItem.metadata,
            ownership: "user",
          },
        };
      }
      return nextItem;
    }
    if (prevItem === nextItem) return nextItem;

    let workingItem = nextItem;

    // 1. Nested MotionGraphicsDocument element-level edits & deletion tombstones
    if (
      prevItem.motionGraphics &&
      workingItem.motionGraphics &&
      prevItem.motionGraphics !== workingItem.motionGraphics
    ) {
      const annotatedDoc = annotateMotionDocumentUserEdits(
        prevItem.motionGraphics,
        workingItem.motionGraphics,
      );
      if (annotatedDoc !== workingItem.motionGraphics) {
        const docDeletedIds = annotatedDoc.metadata?.userDeletedElementIds;
        workingItem = {
          ...workingItem,
          motionGraphics: annotatedDoc,
          ...(docDeletedIds && docDeletedIds.length > 0
            ? {
                metadata: {
                  ...(workingItem.metadata || {}),
                  userDeletedElementIds: Array.from(
                    new Set([
                      ...(workingItem.metadata?.userDeletedElementIds || []),
                      ...docDeletedIds,
                    ]),
                  ),
                },
              }
            : {}),
        };
      }
    }

    // 2. Top-level clip fields (exclude 'motionGraphics' itself since it is tracked per-element)
    const rawClipChanged = diffModifiedFields(prevItem, workingItem).filter(
      (field) => field !== "motionGraphics",
    );
    if (rawClipChanged.length === 0) return workingItem;

    const prevPending = getPendingAiSuggestions(prevItem);
    const nextPending = getPendingAiSuggestions(workingItem);
    const resolvedClipFields = getResolvedSuggestionFields(
      prevPending,
      nextPending,
      workingItem,
    );
    const userClipChanged = rawClipChanged.filter(
      (field) => !resolvedClipFields.has(field),
    );
    if (userClipChanged.length === 0) return workingItem;

    return stampUserModifiedFields(workingItem, userClipChanged);
  });
}

export interface EditorHistorySnapshotExtra {
  styleTokens?: SharedStyleTokens;
  activePresetId?: string;
  creativePlanContract?: CreativePlanContractResult;
  lastCreativeBrainApplication?: AppliedCreativeBrainRecord | null;
}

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
    setStyleTokens,
    styleTokensRef,
    activePresetId,
    setActivePresetId,
    setAiMetadata,
    aiMetadataRef,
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
    styleTokens?: SharedStyleTokens;
    activePresetId?: string;
    creativePlanContract?: CreativePlanContractResult;
    lastCreativeBrainApplication?: AppliedCreativeBrainRecord | null;
  }>({
    cards: [],
    videoTrackItems: [],
    layersState: [],
    manualLayerCount: 1,
    scenes: [],
    assetSlots: {},
    styleTokens: undefined,
    activePresetId: undefined,
    creativePlanContract: undefined,
    lastCreativeBrainApplication: null,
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
      extra?: EditorHistorySnapshotExtra,
    ) => {
      if (newCards !== undefined) cardsRef.current = newCards;
      if (newItems !== undefined) videoRef.current = newItems;
      if (newLayers !== undefined) layersStateRef.current = newLayers;
      if (newLayerCount !== undefined) manualLayerCountRef.current = newLayerCount;
      if (newScenes !== undefined) scenesRef.current = newScenes;
      if (newAssetSlots !== undefined) assetSlotsRef.current = newAssetSlots;
      if (extra && "styleTokens" in extra) styleTokensRef.current = extra.styleTokens;

      const resolvedStyleTokens =
        extra && "styleTokens" in extra ? extra.styleTokens : styleTokensRef.current;
      const resolvedPresetId =
        extra?.activePresetId ?? activePresetId;
      const resolvedContract =
        extra && "creativePlanContract" in extra
          ? extra.creativePlanContract
          : aiMetadataRef.current?.creativePlanContract;
      const resolvedApplication =
        extra && "lastCreativeBrainApplication" in extra
          ? extra.lastCreativeBrainApplication
          : (aiMetadataRef.current?.lastCreativeBrainApplication ?? null);

      pushState({
        cards: newCards ?? cardsRef.current,
        videoTrackItems: newItems ?? videoRef.current,
        layersState: newLayers ?? layersStateRef.current,
        manualLayerCount: newLayerCount ?? manualLayerCountRef.current,
        scenes: newScenes ?? scenesRef.current,
        assetSlots: newAssetSlots ?? assetSlotsRef.current,
        styleTokens: resolvedStyleTokens,
        activePresetId: resolvedPresetId,
        creativePlanContract: resolvedContract,
        lastCreativeBrainApplication: resolvedApplication,
      });
    },
    [
      pushState,
      cardsRef,
      videoRef,
      layersStateRef,
      manualLayerCountRef,
      scenesRef,
      assetSlotsRef,
      styleTokensRef,
      activePresetId,
      aiMetadataRef,
    ],
  );

  const applyHistorySnapshot = useCallback(
    (historyState: {
      cards: StudioBlock[];
      videoTrackItems: TimelineItem[];
      layersState: TimelineLayer[];
      manualLayerCount: number;
      scenes?: VideoSceneDefinition[];
      assetSlots?: Record<string, AssetSlot>;
      styleTokens?: SharedStyleTokens;
      activePresetId?: string;
      creativePlanContract?: CreativePlanContractResult;
      lastCreativeBrainApplication?: AppliedCreativeBrainRecord | null;
    }) => {
      cardsRef.current = historyState.cards;
      videoRef.current = historyState.videoTrackItems;
      layersStateRef.current = historyState.layersState;
      manualLayerCountRef.current = historyState.manualLayerCount;
      scenesRef.current = historyState.scenes ?? [];
      assetSlotsRef.current = historyState.assetSlots ?? {};

      setCards(historyState.cards);
      setVideoTrackItems(historyState.videoTrackItems);
      setLayersState(historyState.layersState);
      setManualLayerCount(historyState.manualLayerCount);
      setScenes(historyState.scenes ?? []);
      setAssetSlots(historyState.assetSlots ?? {});

      if ("styleTokens" in historyState) {
        styleTokensRef.current = historyState.styleTokens;
        setStyleTokens(historyState.styleTokens);
      }
      if (historyState.activePresetId) {
        setActivePresetId(historyState.activePresetId);
      }
      if ("creativePlanContract" in historyState || "lastCreativeBrainApplication" in historyState) {
        setAiMetadata((prev) => {
          const next = {
            ...(prev || {}),
            creativePlanContract: historyState.creativePlanContract,
            lastCreativeBrainApplication: historyState.lastCreativeBrainApplication ?? null,
          };
          aiMetadataRef.current = next;
          return next;
        });
      }
    },
    [
      cardsRef,
      videoRef,
      layersStateRef,
      manualLayerCountRef,
      scenesRef,
      assetSlotsRef,
      styleTokensRef,
      aiMetadataRef,
      setCards,
      setVideoTrackItems,
      setLayersState,
      setManualLayerCount,
      setScenes,
      setAssetSlots,
      setStyleTokens,
      setActivePresetId,
      setAiMetadata,
    ],
  );

  const handleUndo = useCallback(() => {
    const historyState = undoHistory();
    if (historyState) {
      applyHistorySnapshot(historyState);
    }
  }, [undoHistory, applyHistorySnapshot]);

  const handleRedo = useCallback(() => {
    const historyState = redoHistory();
    if (historyState) {
      applyHistorySnapshot(historyState);
    }
  }, [redoHistory, applyHistorySnapshot]);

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
            styleTokens: styleTokensRef.current,
            activePresetId,
            creativePlanContract: aiMetadataRef.current?.creativePlanContract,
            lastCreativeBrainApplication: aiMetadataRef.current?.lastCreativeBrainApplication ?? null,
          });
        }
        return next;
      });
    },
    [
      pushState,
      cardsRef,
      videoRef,
      layersStateRef,
      manualLayerCountRef,
      scenesRef,
      assetSlotsRef,
      styleTokensRef,
      activePresetId,
      aiMetadataRef,
      setLayersState,
    ],
  );

  // Wrapper for Timeline updates (supports atomic layer updates, silent background patches, and AI stream updates)
  const handleVideoTrackUpdate = useCallback(
    (
      newItems: TimelineItem[] | ((prev: TimelineItem[]) => TimelineItem[]),
      commitOrMeta: boolean | VideoTrackUpdateMeta | any = true,
    ) => {
      const isMetaObj = Boolean(commitOrMeta && typeof commitOrMeta === "object");
      const isSilent = isMetaObj && commitOrMeta.silent === true;
      const fromAiStream = isMetaObj && commitOrMeta.fromAiStream === true;
      const skipUserEditStamp =
        isSilent ||
        fromAiStream ||
        (isMetaObj && commitOrMeta.skipUserEditStamp === true);
      const shouldCommit =
        !isSilent &&
        (commitOrMeta === true ||
          (isMetaObj && commitOrMeta.commit !== false));

      if (isMetaObj) {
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
        const rawNext = typeof newItems === "function" ? newItems(prev) : newItems;
        const next = skipUserEditStamp
          ? rawNext
          : annotateUserEditedTimelineItems(prev, rawNext);
        videoRef.current = next;

        if (isSilent) {
          // Do NOT patch past Undo snapshots during live AI streaming (preserves clean pre-session Undo)
          if (!fromAiStream && typeof newItems === "function") {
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
            styleTokens: styleTokensRef.current,
            activePresetId,
            creativePlanContract: aiMetadataRef.current?.creativePlanContract,
            lastCreativeBrainApplication: aiMetadataRef.current?.lastCreativeBrainApplication ?? null,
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
      styleTokensRef,
      activePresetId,
      aiMetadataRef,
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
            styleTokens: styleTokensRef.current,
            activePresetId,
            creativePlanContract: aiMetadataRef.current?.creativePlanContract,
            lastCreativeBrainApplication: aiMetadataRef.current?.lastCreativeBrainApplication ?? null,
          });
        }
        return next;
      });
    },
    [
      pushState,
      videoRef,
      layersStateRef,
      manualLayerCountRef,
      scenesRef,
      assetSlotsRef,
      styleTokensRef,
      activePresetId,
      aiMetadataRef,
      setCards,
    ],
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
            styleTokens: styleTokensRef.current,
            activePresetId,
            creativePlanContract: aiMetadataRef.current?.creativePlanContract,
            lastCreativeBrainApplication: aiMetadataRef.current?.lastCreativeBrainApplication ?? null,
          });
        }
        return next;
      });
    },
    [
      pushState,
      cardsRef,
      videoRef,
      layersStateRef,
      manualLayerCountRef,
      assetSlotsRef,
      styleTokensRef,
      activePresetId,
      aiMetadataRef,
      setScenes,
    ],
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
            styleTokens: styleTokensRef.current,
            activePresetId,
            creativePlanContract: aiMetadataRef.current?.creativePlanContract,
            lastCreativeBrainApplication: aiMetadataRef.current?.lastCreativeBrainApplication ?? null,
          });
        }
        return next;
      });
    },
    [
      pushState,
      cardsRef,
      videoRef,
      layersStateRef,
      manualLayerCountRef,
      scenesRef,
      styleTokensRef,
      activePresetId,
      aiMetadataRef,
      setAssetSlots,
    ],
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
