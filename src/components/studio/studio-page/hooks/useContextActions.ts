import { deleteBlock } from "@/lib/graphql";
import toast from "react-hot-toast";
import { v4 as uuidv4 } from "uuid";
import { MAX_TIMELINE_DURATION } from "@/lib/constants";
import { TimelineItem, TimelineLayer } from "@/lib/types";
import type { StudioState } from "./useStudioState";
import type { EditorHistory } from "./useEditorHistory";

const isAudioItemType = (type?: string) =>
  type === "music" || type === "voice" || type === "audio" || type === "sfx";

function resolveItemLayer(
  item: TimelineItem,
  layers: TimelineLayer[],
): TimelineLayer | undefined {
  if (!layers || layers.length === 0) return undefined;
  if (item.layerId) {
    const byId = layers.find((l) => l.id === item.layerId);
    if (byId) return byId;
  }
  const itemIsAudio = isAudioItemType(item.type);
  const familyLayers = layers
    .filter((l) => (itemIsAudio ? l.type === "audio" : l.type !== "audio"))
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const idx = item.layerIndex ?? 0;
  return familyLayers.find((l) => l.order === idx) || familyLayers[idx];
}

function isItemLockedOnLayers(
  item: TimelineItem,
  layers: TimelineLayer[],
): boolean {
  return Boolean(resolveItemLayer(item, layers)?.isLocked);
}

/**
 * Places a batch of cloned clips (from Paste or Duplicate) onto unlocked, non-colliding tracks
 * within each clip's media family, creating a new compatible track only when necessary.
 */
export function placeClipsWithoutCollision(
  candidateClips: TimelineItem[],
  existingItems: TimelineItem[],
  existingLayers: TimelineLayer[],
  currentManualLayerCount: number,
): {
  placedItems: TimelineItem[];
  nextLayers: TimelineLayer[];
  nextLayerCount: number;
} {
  const EPSILON = 0.005;
  const nextLayers = [...existingLayers];
  const allItems = [...existingItems];
  const placedItems: TimelineItem[] = [];
  let nextLayerCount = currentManualLayerCount;

  const hasOverlapOnTrack = (
    isAudio: boolean,
    layerId: string | undefined,
    orderIdx: number,
    start: number,
    end: number,
  ): boolean => {
    return allItems.some((it) => {
      if (isAudioItemType(it.type) !== isAudio) return false;
      const onTrack =
        layerId && it.layerId
          ? it.layerId === layerId
          : (it.layerIndex ?? 0) === orderIdx;
      if (!onTrack) return false;
      const itStart = it.start ?? 0;
      const itEnd = itStart + (it.duration || 0.2);
      return start < itEnd - EPSILON && end > itStart + EPSILON;
    });
  };

  for (const clip of candidateClips) {
    const isAudio = isAudioItemType(clip.type);
    const dur = Math.max(0.2, clip.duration || 5);
    const clampedStart = Math.max(
      0,
      Math.min(MAX_TIMELINE_DURATION - dur, clip.start || 0),
    );
    const clipEnd = clampedStart + dur;

    const familyLayers = nextLayers
      .filter((l) => (isAudio ? l.type === "audio" : l.type !== "audio"))
      .slice()
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

    let assignedLayerId: string | undefined;
    let assignedOrder = clip.layerIndex ?? 0;
    let placedStart = clampedStart;
    let foundTrack = false;

    // 1. Prefer the clip's own track. If it collides at clampedStart (e.g., Ctrl+C/Ctrl+V
    //    while playhead is still on the source clip), snap right next to the overlapping clip
    //    on the SAME track so pasted/duplicated clips stay side-by-side instead of jumping below.
    const preferredLayer =
      (clip.layerId && familyLayers.find((l) => l.id === clip.layerId)) ||
      familyLayers.find((l) => l.order === assignedOrder) ||
      familyLayers[assignedOrder];

    if (preferredLayer && !preferredLayer.isLocked) {
      const prefOrder = familyLayers.findIndex((l) => l.id === preferredLayer.id);
      const resolvedOrder = prefOrder !== -1 ? prefOrder : (preferredLayer.order ?? 0);
      if (
        !hasOverlapOnTrack(
          isAudio,
          preferredLayer.id,
          resolvedOrder,
          placedStart,
          placedStart + dur,
        )
      ) {
        assignedLayerId = preferredLayer.id;
        assignedOrder = resolvedOrder;
        foundTrack = true;
      } else {
        // Find the first free slot immediately after the overlapping clip on this SAME track
        const sameTrackItems = allItems
          .filter((it) => {
            if (isAudioItemType(it.type) !== isAudio) return false;
            return preferredLayer.id && it.layerId
              ? it.layerId === preferredLayer.id
              : (it.layerIndex ?? 0) === resolvedOrder;
          })
          .sort((a, b) => (a.start ?? 0) - (b.start ?? 0));

        let candidateStart = placedStart;
        for (const existing of sameTrackItems) {
          const exStart = existing.start ?? 0;
          const exEnd = exStart + (existing.duration || 0.2);
          if (candidateStart < exEnd - EPSILON && candidateStart + dur > exStart + EPSILON) {
            candidateStart = exEnd;
          }
        }
        if (candidateStart + dur <= MAX_TIMELINE_DURATION) {
          placedStart = candidateStart;
          assignedLayerId = preferredLayer.id;
          assignedOrder = resolvedOrder;
          foundTrack = true;
        }
      }
    } else if (
      !preferredLayer &&
      familyLayers.length === 0 &&
      !hasOverlapOnTrack(isAudio, undefined, 0, placedStart, placedStart + dur)
    ) {
      assignedOrder = 0;
      assignedLayerId = isAudio
        ? `audio-layer-0-${uuidv4().slice(0, 8)}`
        : `visual-layer-0-${uuidv4().slice(0, 8)}`;
      nextLayers.push({
        id: assignedLayerId,
        name: isAudio ? "Audio 1" : "Video 1",
        order: 0,
        isVisible: true,
        isLocked: false,
        type: isAudio ? "audio" : "visual",
        clips: [],
      });
      foundTrack = true;
    }

    // 2. Otherwise search any unlocked existing track in the same family
    if (!foundTrack) {
      for (let idx = 0; idx < familyLayers.length; idx++) {
        const candidateLayer = familyLayers[idx];
        if (candidateLayer.isLocked) continue;
        const resolvedOrder =
          typeof candidateLayer.order === "number" ? candidateLayer.order : idx;
        if (
          !hasOverlapOnTrack(
            isAudio,
            candidateLayer.id,
            resolvedOrder,
            clampedStart,
            clipEnd,
          )
        ) {
          assignedLayerId = candidateLayer.id;
          assignedOrder = resolvedOrder;
          foundTrack = true;
          break;
        }
      }
    }

    // 3. If all existing tracks in the family are locked or occupied at [clampedStart, clipEnd], allocate a new track
    if (!foundTrack) {
      const newOrder =
        familyLayers.length > 0
          ? Math.max(...familyLayers.map((l, idx) => l.order ?? idx)) + 1
          : 1;
      // Materialize order 0 if missing before adding order 1
      if (newOrder >= 1 && familyLayers.length === 0) {
        nextLayers.push({
          id: isAudio
            ? `audio-layer-0-${uuidv4().slice(0, 8)}`
            : `visual-layer-0-${uuidv4().slice(0, 8)}`,
          name: isAudio ? "Audio 1" : "Video 1",
          order: 0,
          isVisible: true,
          isLocked: false,
          type: isAudio ? "audio" : "visual",
          clips: [],
        });
      }
      assignedOrder = newOrder;
      assignedLayerId = isAudio
        ? `audio-layer-${newOrder}-${uuidv4().slice(0, 8)}`
        : `visual-layer-${newOrder}-${uuidv4().slice(0, 8)}`;
      nextLayers.push({
        id: assignedLayerId,
        name: isAudio ? `Audio ${newOrder + 1}` : `Video ${newOrder + 1}`,
        order: newOrder,
        isVisible: true,
        isLocked: false,
        type: isAudio ? "audio" : clip.type === "text" ? "text" : "visual",
        clips: [],
      });
      if (!isAudio) {
        nextLayerCount = Math.max(nextLayerCount, newOrder + 1);
      }
    }

    const placed: TimelineItem = {
      ...clip,
      id: clip.id || uuidv4(),
      blockId: uuidv4(),
      start: placedStart,
      duration: dur,
      layerId: assignedLayerId,
      layerIndex: assignedOrder,
    };
    placedItems.push(placed);
    allItems.push(placed);
  }

  return { placedItems, nextLayers, nextLayerCount };
}

/**
 * Delete / copy / cut / paste / duplicate / info actions used by the context menu and delete shortcuts.
 */
export function useContextActions(
  state: StudioState,
  history: EditorHistory,
  onSplitAtPlayhead?: (id?: string) => void,
) {
  const {
    projectTitle,
    setCards,
    cards,
    setVideoTrackItems,
    videoTrackItems,
    videoRef,
    layersState,
    layersStateRef,
    manualLayerCount,
    manualLayerCountRef,
    setLayersState,
    setManualLayerCount,
    pendingDeletionsRef,
    activeCardId,
    setActiveCardId,
    currentTime,
    selectedItemIds,
    setSelectedItemIds,
    activeVideoId,
    setStudioClipboard,
    studioClipboard,
  } = state;
  const { recordHistory } = history;

  const handleDeleteSelection = () => {
    handleContextAction("delete");
  };

  const handleContextAction = (action: string, value?: any) => {
    const currentLayers =
      layersStateRef.current.length > 0 ? layersStateRef.current : layersState;
    const currentItems =
      videoRef.current.length > 0 ? videoRef.current : videoTrackItems;

    switch (action) {
      case "split-playhead":
      case "split":
        if (onSplitAtPlayhead) {
          if (activeVideoId) {
            onSplitAtPlayhead(activeVideoId);
          } else if (activeCardId) {
            onSplitAtPlayhead(activeCardId);
          } else {
            onSplitAtPlayhead();
          }
        }
        break;
      case "volume":
        if (typeof value === "number") {
          if (activeVideoId) {
            const target = currentItems.find((i) => i.id === activeVideoId);
            if (target && isItemLockedOnLayers(target, currentLayers)) {
              toast.error("المسار مقفل (Track is locked)");
              return;
            }
            setVideoTrackItems((prev) =>
              prev.map((item) =>
                item.id === activeVideoId ? { ...item, volume: value } : item,
              ),
            );
          } else if (activeCardId) {
            setCards((prev) =>
              prev.map((c) =>
                c.id === activeCardId ? { ...c, volume: value } : c,
              ),
            );
          }
        }
        break;
      case "delete":
        if (selectedItemIds.length > 0 || activeVideoId) {
          const requestedIds =
            selectedItemIds.length > 0
              ? selectedItemIds
              : activeVideoId
                ? [activeVideoId]
                : [];
          const requestedItems = currentItems.filter((i) =>
            requestedIds.includes(i.id),
          );
          const unlockedItems = requestedItems.filter(
            (i) => !isItemLockedOnLayers(i, currentLayers),
          );

          if (unlockedItems.length === 0) {
            toast.error("لا يمكن حذف عنصر في مسار مقفل (Track is locked)");
            return;
          }

          const idsToDelete = new Set(unlockedItems.map((i) => i.id));
          unlockedItems.forEach((item) => {
            if (item.audioUrl?.startsWith("blob:")) {
              try {
                URL.revokeObjectURL(item.audioUrl);
              } catch {}
            }
            if (item.url?.startsWith("blob:")) {
              try {
                URL.revokeObjectURL(item.url);
              } catch {}
            }
            if (
              typeof item.content === "string" &&
              item.content.startsWith("blob:")
            ) {
              try {
                URL.revokeObjectURL(item.content);
              } catch {}
            }
          });

          const nextItems = currentItems.filter((i) => !idsToDelete.has(i.id));
          videoRef.current = nextItems;
          setVideoTrackItems(nextItems);
          recordHistory(cards, nextItems);
          setSelectedItemIds(
            selectedItemIds.filter((id) => !idsToDelete.has(id)),
          );
          toast.success(
            unlockedItems.length === 1
              ? "تم حذف العنصر"
              : `تم حذف ${unlockedItems.length} عنصر`,
          );
        } else if (activeCardId) {
          const idToDelete = activeCardId;

          setCards((prev) => {
            const next = prev.filter((c) => c.id !== idToDelete);
            recordHistory(next, currentItems);
            return next;
          });

          pendingDeletionsRef.current.add(idToDelete);
          setActiveCardId(null);

          deleteBlock(idToDelete)
            .then(() => {
              pendingDeletionsRef.current.delete(idToDelete);
              toast.success("تم الحذف");
            })
            .catch((err) => {
              console.error("Failed to delete block", err);
              pendingDeletionsRef.current.delete(idToDelete);
              toast.error("فشل الحذف");
            });
        }
        break;
      case "copy":
        if (selectedItemIds.length > 0 || activeVideoId) {
          const targetIds =
            selectedItemIds.length > 0
              ? selectedItemIds
              : activeVideoId
                ? [activeVideoId]
                : [];
          const itemsToCopy = currentItems.filter((i) =>
            targetIds.includes(i.id),
          );
          if (itemsToCopy.length > 0) {
            setStudioClipboard({ type: "video-items", data: itemsToCopy });
            toast.success(
              itemsToCopy.length === 1
                ? "تم نسخ العنصر"
                : `تم نسخ ${itemsToCopy.length} عنصر`,
            );
          }
        } else if (activeCardId) {
          const card = cards.find((c) => c.id === activeCardId);
          if (card) {
            setStudioClipboard({ type: "block", data: card });
            toast.success("تم النسخ");
          }
        } else {
          toast("لم يتم تحديد عنصر");
        }
        break;
      case "cut":
        if (selectedItemIds.length > 0 || activeVideoId) {
          const targetIds =
            selectedItemIds.length > 0
              ? selectedItemIds
              : activeVideoId
                ? [activeVideoId]
                : [];
          const targetItems = currentItems.filter((i) =>
            targetIds.includes(i.id),
          );
          const unlockedItems = targetItems.filter(
            (i) => !isItemLockedOnLayers(i, currentLayers),
          );
          if (unlockedItems.length === 0) {
            toast.error("لا يمكن قص عنصر في مسار مقفل (Track is locked)");
            return;
          }
          setStudioClipboard({ type: "video-items", data: unlockedItems });
          const cutIdSet = new Set(unlockedItems.map((i) => i.id));
          const nextItems = currentItems.filter((i) => !cutIdSet.has(i.id));
          videoRef.current = nextItems;
          setVideoTrackItems(nextItems);
          recordHistory(cards, nextItems);
          setSelectedItemIds(selectedItemIds.filter((id) => !cutIdSet.has(id)));
          toast.success(
            unlockedItems.length === 1
              ? "تم قص العنصر"
              : `تم قص ${unlockedItems.length} عنصر`,
          );
        } else if (activeCardId) {
          const card = cards.find((c) => c.id === activeCardId);
          if (card) {
            setStudioClipboard({ type: "block", data: card });
            setCards((prev) => {
              const next = prev.filter((c) => c.id !== activeCardId);
              recordHistory(next, currentItems);
              return next;
            });
            setActiveCardId(null);
            toast.success("تم القص");
          }
        }
        break;
      case "paste":
        if (studioClipboard) {
          if (studioClipboard.type === "block") {
            const newId = uuidv4();
            const newBlock = { ...studioClipboard.data, id: newId };
            setCards((prev) => {
              const next = [...prev, newBlock];
              recordHistory(next, currentItems);
              return next;
            });
            toast.success("تم اللصق");
          } else if (
            studioClipboard.type === "video-items" ||
            studioClipboard.type === "video"
          ) {
            const sourceList: TimelineItem[] = Array.isArray(
              studioClipboard.data,
            )
              ? studioClipboard.data
              : [studioClipboard.data];
            if (sourceList.length === 0) return;

            const minStart = Math.min(...sourceList.map((i) => i.start || 0));
            const pasteOffset = currentTime - minStart;

            if (
              sourceList.some(
                (i) =>
                  Math.max(0, (i.start || 0) + pasteOffset) +
                    (i.duration || 5) >
                  MAX_TIMELINE_DURATION,
              )
            ) {
              toast.error(
                `لا يمكن اللصق خارج حدود التايم لاين (${MAX_TIMELINE_DURATION}s)`,
              );
              return;
            }

            const candidateClips = sourceList.map((item) => ({
              ...item,
              id: uuidv4(),
              blockId: uuidv4(),
              start: Math.max(0, (item.start || 0) + pasteOffset),
            }));

            const { placedItems, nextLayers, nextLayerCount } =
              placeClipsWithoutCollision(
                candidateClips,
                currentItems,
                currentLayers,
                manualLayerCountRef.current || manualLayerCount,
              );

            const nextItems = [...currentItems, ...placedItems];
            videoRef.current = nextItems;
            layersStateRef.current = nextLayers;
            manualLayerCountRef.current = nextLayerCount;
            setVideoTrackItems(nextItems);
            setLayersState(nextLayers);
            setManualLayerCount(nextLayerCount);
            recordHistory(cards, nextItems, nextLayers, nextLayerCount);
            setSelectedItemIds(placedItems.map((i) => i.id));
            toast.success(
              placedItems.length === 1
                ? "تم لصق العنصر"
                : `تم لصق ${placedItems.length} عنصر`,
            );
          }
        } else {
          toast("الحافظة فارغة");
        }
        break;
      case "duplicate":
        if (selectedItemIds.length > 0 || activeVideoId) {
          const targetIds =
            selectedItemIds.length > 0
              ? selectedItemIds
              : activeVideoId
                ? [activeVideoId]
                : [];
          const sourceItems = currentItems.filter((i) =>
            targetIds.includes(i.id),
          );
          if (sourceItems.length === 0) return;

          const unlockedSource = sourceItems.filter(
            (i) => !isItemLockedOnLayers(i, currentLayers),
          );
          if (unlockedSource.length === 0) {
            toast.error("لا يمكن تكرار عنصر في مسار مقفل (Track is locked)");
            return;
          }

          const minStart = Math.min(...unlockedSource.map((i) => i.start));
          const maxEnd = Math.max(
            ...unlockedSource.map((i) => i.start + (i.duration || 5)),
          );
          const span = Math.max(0.2, maxEnd - minStart);

          if (
            unlockedSource.some(
              (i) => i.start + span + (i.duration || 5) > MAX_TIMELINE_DURATION,
            )
          ) {
            toast.error(
              `لا يمكن التكرار خارج حدود التايم لاين (${MAX_TIMELINE_DURATION}s)`,
            );
            return;
          }

          const candidateClips = unlockedSource.map((item) => ({
            ...item,
            id: uuidv4(),
            blockId: uuidv4(),
            start: item.start + span,
          }));

          const { placedItems, nextLayers, nextLayerCount } =
            placeClipsWithoutCollision(
              candidateClips,
              currentItems,
              currentLayers,
              manualLayerCountRef.current || manualLayerCount,
            );

          const nextItems = [...currentItems, ...placedItems];
          videoRef.current = nextItems;
          layersStateRef.current = nextLayers;
          manualLayerCountRef.current = nextLayerCount;
          setVideoTrackItems(nextItems);
          setLayersState(nextLayers);
          setManualLayerCount(nextLayerCount);
          recordHistory(cards, nextItems, nextLayers, nextLayerCount);
          setSelectedItemIds(placedItems.map((i) => i.id));
          toast.success(
            placedItems.length === 1
              ? "تم تكرار العنصر"
              : `تم تكرار ${placedItems.length} عنصر`,
          );
        } else if (activeCardId) {
          const card = cards.find((c) => c.id === activeCardId);
          if (card) {
            const newId = uuidv4();
            const newBlock = { ...card, id: newId };
            const index = cards.findIndex((c) => c.id === activeCardId);
            setCards((prev) => {
              const newCards = [...prev];
              newCards.splice(index + 1, 0, newBlock);
              recordHistory(newCards, currentItems);
              return newCards;
            });
            toast.success("تم التكرار");
          }
        }
        break;
      case "info":
        if (activeCardId) {
          const card = cards.find((c) => c.id === activeCardId);
          toast(`Block ID: ${card?.id}\nVoice: ${card?.voice}`);
        } else if (activeVideoId) {
          const item = currentItems.find((i) => i.id === activeVideoId);
          toast(
            `Type: ${item?.type}\nContent: ${item?.content}\nDuration: ${item?.duration}s`,
          );
        } else {
          toast(
            `Project: ${projectTitle}\nBlocks: ${cards.length}\nDuration: ${currentItems.length > 0 ? "..." : "0s"}`,
          );
        }
        break;
    }
  };

  return {
    handleDeleteSelection,
  };
}

export type ContextActions = ReturnType<typeof useContextActions>;
