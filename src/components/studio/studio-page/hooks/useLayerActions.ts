import { useCallback } from "react";
import { v4 as uuidv4 } from "uuid";
import toast from "react-hot-toast";
import { TimelineLayer, TimelineItem } from "@/lib/types";
import { appendVisualLayer, appendAudioLayer } from "../utils/layers";
import type { StudioState } from "./useStudioState";
import type { EditorHistory } from "./useEditorHistory";

const isAudioItem = (i: TimelineItem) =>
  i.type === "music" ||
  i.type === "audio" ||
  i.type === "voice" ||
  i.type === "sfx";

/**
 * Timeline layer management: add, update, reorder, delete, clear and duplicate layers.
 * Strictly isolates visual and audio track families and records atomic Undo/Redo history snapshots.
 */
export function useLayerActions(state: StudioState, history?: EditorHistory) {
  const {
    setVideoTrackItems,
    videoTrackItems,
    videoRef,
    manualLayerCount,
    setManualLayerCount,
    manualLayerCountRef,
    setLayersState,
    layersState,
    layersStateRef,
    selectedItemIds,
    setSelectedItemIds,
  } = state;

  const handleRequestAddLayer = useCallback(
    (trackType: "visual" | "audio" = "visual") => {
      const newLayerId = uuidv4();
      const currentLayers = layersStateRef.current || layersState;
      const currentItems = videoRef.current || videoTrackItems;

      if (trackType === "audio") {
        let baseLayers = currentLayers;
        const existingAudioLayers = currentLayers.filter((l) => l.type === "audio");
        const hasAudioClips = currentItems.some(isAudioItem);
        // If an audio clip is already on the timeline (A1) but wasn't materialized in layersState yet,
        // materialize A1 first so clicking "+ Add Audio Track" adds A2 below A1.
        if (existingAudioLayers.length === 0 && hasAudioClips) {
          baseLayers = appendAudioLayer(currentLayers, uuidv4());
        }
        const nextLayers = appendAudioLayer(baseLayers, newLayerId);
        layersStateRef.current = nextLayers;
        setLayersState(nextLayers);
        history?.recordHistory(
          undefined,
          currentItems,
          nextLayers,
          manualLayerCountRef.current,
        );
        return;
      }

      const nextLayers = appendVisualLayer(currentLayers, newLayerId, manualLayerCount);
      const visualCount = Math.max(
        1,
        nextLayers.filter((l) => l.type !== "audio").length,
      );
      layersStateRef.current = nextLayers;
      manualLayerCountRef.current = visualCount;
      setLayersState(nextLayers);
      setManualLayerCount(visualCount);
      history?.recordHistory(undefined, currentItems, nextLayers, visualCount);
    },
    [
      manualLayerCount,
      videoTrackItems,
      layersState,
      layersStateRef,
      videoRef,
      manualLayerCountRef,
      setLayersState,
      setManualLayerCount,
      history,
    ],
  );

  const handleRequestAddAudioLayer = useCallback(() => {
    handleRequestAddLayer("audio");
  }, [handleRequestAddLayer]);

  const handleLayerUpdate = useCallback(
    (layerId: string, updates: Partial<TimelineLayer>) => {
      const currentLayers = layersStateRef.current || layersState;
      const exists = currentLayers.some((l) => l.id === layerId);
      let nextLayers: TimelineLayer[];

      if (exists) {
        nextLayers = currentLayers.map((l) =>
          l.id === layerId ? { ...l, ...updates } : l,
        );
      } else {
        // Materialize unpersisted default track (e.g. t-video-0 or t-music-0) when its lock/mute/visibility/name is toggled
        const vMatch = layerId.match(/^t-video-(\d+)$/);
        const mMatch = layerId.match(/^t-music-(\d+)$/);
        if (vMatch) {
          const order = parseInt(vMatch[1], 10);
          nextLayers = [
            ...currentLayers,
            {
              id: `visual-layer-${order}-${uuidv4().slice(0, 8)}`,
              name: updates.name || `Video ${order + 1}`,
              order,
              type: "visual",
              isVisible: updates.isVisible ?? true,
              isLocked: updates.isLocked ?? false,
              isMuted: updates.isMuted,
              clips: [],
            },
          ];
        } else if (mMatch) {
          const order = parseInt(mMatch[1], 10);
          nextLayers = [
            ...currentLayers,
            {
              id: `audio-layer-${order}-${uuidv4().slice(0, 8)}`,
              name: updates.name || `Audio ${order + 1}`,
              order,
              type: "audio",
              isVisible: updates.isVisible ?? true,
              isLocked: updates.isLocked ?? false,
              isMuted: updates.isMuted,
              clips: [],
            },
          ];
        } else {
          return;
        }
      }

      layersStateRef.current = nextLayers;
      setLayersState(nextLayers);
      history?.recordHistory(
        undefined,
        videoRef.current || videoTrackItems,
        nextLayers,
        manualLayerCountRef.current,
      );
    },
    [
      layersState,
      layersStateRef,
      videoRef,
      videoTrackItems,
      manualLayerCountRef,
      setLayersState,
      history,
    ],
  );

  const handleLayerReorder = useCallback(
    (
      fromIndex: number,
      toIndex: number,
      trackFamily: "visual" | "audio" = "visual",
    ) => {
      if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) return;

      const currentLayers = layersStateRef.current || layersState;
      const currentItems = videoRef.current || videoTrackItems;
      const isAudioFamily = trackFamily === "audio";

      const visualLayers = currentLayers
        .filter((l) => l.type !== "audio")
        .slice()
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      const audioLayers = currentLayers
        .filter((l) => l.type === "audio")
        .slice()
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

      const familyList = isAudioFamily ? audioLayers : visualLayers;
      if (fromIndex >= familyList.length || toIndex >= familyList.length) {
        return;
      }

      if (familyList[fromIndex]?.isLocked || familyList[toIndex]?.isLocked) {
        toast.error("لا يمكن إعادة ترتيب مسار مقفل (Track is locked)");
        return;
      }

      const reorderedFamily = [...familyList];
      const [movedLayer] = reorderedFamily.splice(fromIndex, 1);
      reorderedFamily.splice(toIndex, 0, movedLayer);

      const orderMap = new Map<string, number>();
      const normalizedFamily = reorderedFamily.map((l, idx) => {
        orderMap.set(l.id, idx);
        return { ...l, order: idx };
      });

      const shiftOrder = (oldIdx: number): number => {
        if (oldIdx === fromIndex) return toIndex;
        if (fromIndex < toIndex && oldIdx > fromIndex && oldIdx <= toIndex) {
          return oldIdx - 1;
        }
        if (fromIndex > toIndex && oldIdx >= toIndex && oldIdx < fromIndex) {
          return oldIdx + 1;
        }
        return oldIdx;
      };

      const nextItems = currentItems.map((item) => {
        const itemIsAudio = isAudioItem(item);
        // Never touch items belonging to the other track family!
        if (itemIsAudio !== isAudioFamily) {
          return item;
        }
        if (item.layerId && orderMap.has(item.layerId)) {
          return { ...item, layerIndex: orderMap.get(item.layerId)! };
        }
        return { ...item, layerIndex: shiftOrder(item.layerIndex ?? 0) };
      });

      const nextLayers = isAudioFamily
        ? [...visualLayers, ...normalizedFamily]
        : [...normalizedFamily, ...audioLayers];

      layersStateRef.current = nextLayers;
      videoRef.current = nextItems;
      setLayersState(nextLayers);
      setVideoTrackItems(nextItems);
      history?.recordHistory(
        undefined,
        nextItems,
        nextLayers,
        manualLayerCountRef.current,
      );
    },
    [
      layersState,
      videoTrackItems,
      layersStateRef,
      videoRef,
      manualLayerCountRef,
      setLayersState,
      setVideoTrackItems,
      history,
    ],
  );

  const handleDeleteLayer = useCallback(
    (layerId: string, skipConfirm = false) => {
      const currentLayers = layersStateRef.current || layersState;
      const currentItems = videoRef.current || videoTrackItems;

      const vMatch = layerId.match(/^t-video-(\d+)$/);
      const mMatch = layerId.match(/^t-music-(\d+)$/);

      const visualLayers = currentLayers
        .filter((l) => l.type !== "audio")
        .slice()
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      const audioLayers = currentLayers
        .filter((l) => l.type === "audio")
        .slice()
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

      let layer = currentLayers.find((l) => l.id === layerId);
      if (!layer && vMatch) {
        const vOrder = parseInt(vMatch[1], 10);
        layer =
          visualLayers.find((l) => l.order === vOrder) || visualLayers[vOrder];
      } else if (!layer && mMatch) {
        const aOrder = parseInt(mMatch[1], 10);
        layer =
          audioLayers[aOrder] || audioLayers.find((l) => l.order === aOrder);
      }

      if (layer?.isLocked) {
        toast.error("لا يمكن حذف مسار مقفل (Track is locked)");
        return;
      }

      const isAudio = (layer && layer.type === "audio") || Boolean(mMatch);
      const familyLayers = isAudio ? audioLayers : visualLayers;
      const resolvedFamilyIndex = layer
        ? familyLayers.findIndex((l) => l.id === layer!.id)
        : vMatch
          ? parseInt(vMatch[1], 10)
          : mMatch
            ? parseInt(mMatch[1], 10)
            : -1;
      const layerOrder =
        resolvedFamilyIndex !== -1
          ? resolvedFamilyIndex
          : (layer?.order ?? -1);

      if (!layer && !vMatch && !mMatch) return;

      // Filter only matching items (strictly respecting audio vs visual layer types!)
      const isMatchingItem = (i: TimelineItem) => {
        const itemIsAudio = isAudioItem(i);
        if (itemIsAudio !== isAudio) return false;
        if (layer?.id && i.layerId) {
          return i.layerId === layer.id;
        }
        return layerOrder !== -1 && (i.layerIndex ?? 0) === layerOrder;
      };

      const layerItems = currentItems.filter(isMatchingItem);

      if (layerItems.length > 0 && !skipConfirm) {
        const trackTitle =
          layer?.name ||
          (isAudio ? `Audio ${layerOrder + 1}` : `Video ${layerOrder + 1}`);
        if (
          !confirm(
            `المسار "${trackTitle}" يحتوي على ${layerItems.length} عنصر. هل أنت متأكد من الحذف؟`,
          )
        ) {
          return;
        }
      }

      // Revoke any temporary blob URLs for deleted items
      const deletedItemIds = new Set<string>();
      layerItems.forEach((item) => {
        deletedItemIds.add(item.id);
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
      });

      // Remove layer from its family and re-normalize family order (0..N-1)
      const remainingFamily = familyLayers.filter((l, idx) =>
        layer ? l.id !== layer.id : idx !== layerOrder,
      );

      let normalizedVisualLayers = isAudio ? visualLayers : remainingFamily;
      const normalizedAudioLayers = isAudio ? remainingFamily : audioLayers;

      if (normalizedVisualLayers.length === 0) {
        normalizedVisualLayers = [
          {
            id: uuidv4(),
            name: "Video 1",
            order: 0,
            type: "visual",
            isVisible: true,
            isLocked: false,
            clips: [],
          },
        ];
      }

      const finalVisualLayers = normalizedVisualLayers.map((l, idx) => ({
        ...l,
        order: idx,
      }));
      const finalAudioLayers = normalizedAudioLayers.map((l, idx) => ({
        ...l,
        order: idx,
      }));

      const visualIdToOrder = new Map<string, number>();
      finalVisualLayers.forEach((l, idx) => visualIdToOrder.set(l.id, idx));
      const audioIdToOrder = new Map<string, number>();
      finalAudioLayers.forEach((l, idx) => audioIdToOrder.set(l.id, idx));

      // Remove deleted items and re-index remaining items within the affected family
      const nextItems = currentItems
        .filter((i) => !isMatchingItem(i))
        .map((item) => {
          const itemIsAudio = isAudioItem(item);
          if (itemIsAudio !== isAudio) return item;

          if (itemIsAudio) {
            if (item.layerId && audioIdToOrder.has(item.layerId)) {
              return { ...item, layerIndex: audioIdToOrder.get(item.layerId)! };
            }
            const curIdx = item.layerIndex ?? 0;
            const nextIdx =
              layerOrder !== -1 && curIdx > layerOrder ? curIdx - 1 : curIdx;
            const targetLayer = finalAudioLayers[Math.max(0, nextIdx)];
            return {
              ...item,
              layerIndex: Math.max(0, nextIdx),
              layerId: targetLayer?.id || item.layerId,
            };
          } else {
            if (item.layerId && visualIdToOrder.has(item.layerId)) {
              return {
                ...item,
                layerIndex: visualIdToOrder.get(item.layerId)!,
              };
            }
            const curIdx = item.layerIndex ?? 0;
            const nextIdx =
              layerOrder !== -1 && curIdx > layerOrder ? curIdx - 1 : curIdx;
            const targetLayer = finalVisualLayers[Math.max(0, nextIdx)];
            return {
              ...item,
              layerIndex: Math.max(0, nextIdx),
              layerId: targetLayer?.id || item.layerId,
            };
          }
        });

      const nextLayers = [...finalVisualLayers, ...finalAudioLayers];
      const nextVisualCount = Math.max(1, finalVisualLayers.length);

      videoRef.current = nextItems;
      layersStateRef.current = nextLayers;
      manualLayerCountRef.current = nextVisualCount;

      setVideoTrackItems(nextItems);
      setLayersState(nextLayers);
      setManualLayerCount(nextVisualCount);

      if (
        deletedItemIds.size > 0 &&
        selectedItemIds?.some((id) => deletedItemIds.has(id))
      ) {
        setSelectedItemIds(
          selectedItemIds.filter((id) => !deletedItemIds.has(id)),
        );
      }

      // Single atomic Undo/Redo history entry
      history?.recordHistory(
        undefined,
        nextItems,
        nextLayers,
        nextVisualCount,
      );
    },
    [
      layersState,
      videoTrackItems,
      layersStateRef,
      videoRef,
      manualLayerCountRef,
      selectedItemIds,
      setSelectedItemIds,
      setVideoTrackItems,
      setLayersState,
      setManualLayerCount,
      history,
    ],
  );

  const handleClearLayer = useCallback(
    (layerId: string) => {
      const currentLayers = layersStateRef.current || layersState;
      const currentItems = videoRef.current || videoTrackItems;

      const vMatch = layerId.match(/^t-video-(\d+)$/);
      const mMatch = layerId.match(/^t-music-(\d+)$/);
      let layer = currentLayers.find((l) => l.id === layerId);

      const visualLayers = currentLayers
        .filter((l) => l.type !== "audio")
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      const audioLayers = currentLayers
        .filter((l) => l.type === "audio")
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

      if (!layer && vMatch) {
        const order = parseInt(vMatch[1], 10);
        layer = visualLayers.find((l) => l.order === order) || visualLayers[order];
      } else if (!layer && mMatch) {
        const order = parseInt(mMatch[1], 10);
        layer = audioLayers[order] || audioLayers.find((l) => l.order === order);
      }

      if (layer?.isLocked) {
        toast.error("لا يمكن إفراغ مسار مقفل (Track is locked)");
        return;
      }

      const isAudioLayer = (layer && layer.type === "audio") || Boolean(mMatch);
      const familyLayers = isAudioLayer ? audioLayers : visualLayers;
      const familyIdx = layer
        ? familyLayers.findIndex((l) => l.id === layer!.id)
        : vMatch
          ? parseInt(vMatch[1], 10)
          : mMatch
            ? parseInt(mMatch[1], 10)
            : -1;
      const targetOrder = familyIdx !== -1 ? familyIdx : (layer?.order ?? -1);

      const isOnTargetLayer = (i: TimelineItem) => {
        const itemIsAudio = isAudioItem(i);
        // Strictly isolate audio and visual families!
        if (itemIsAudio !== isAudioLayer) return false;
        if (layer?.id && i.layerId) {
          return i.layerId === layer.id;
        }
        return targetOrder !== -1 && (i.layerIndex ?? 0) === targetOrder;
      };

      const itemsToRemove = currentItems.filter(isOnTargetLayer);
      if (itemsToRemove.length === 0) return;

      const trackTitle =
        layer?.name ||
        (isAudioLayer ? `Audio ${targetOrder + 1}` : `Video ${targetOrder + 1}`);
      if (!confirm(`Clear all clips from "${trackTitle}"?`)) {
        return;
      }

      const nextItems = currentItems.filter((i) => !isOnTargetLayer(i));
      videoRef.current = nextItems;
      setVideoTrackItems(nextItems);

      history?.recordHistory(
        undefined,
        nextItems,
        currentLayers,
        manualLayerCountRef.current,
      );
    },
    [
      layersState,
      videoTrackItems,
      layersStateRef,
      videoRef,
      manualLayerCountRef,
      setVideoTrackItems,
      history,
    ],
  );

  const handleDuplicateLayer = useCallback(
    (layerId: string) => {
      const currentLayers = layersStateRef.current || layersState;
      const currentItems = videoRef.current || videoTrackItems;
      const layer = currentLayers.find((l) => l.id === layerId);
      if (!layer) return;

      const isAudioLayer = layer.type === "audio";
      const familyLayers = currentLayers
        .filter((l) => (isAudioLayer ? l.type === "audio" : l.type !== "audio"))
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      const sourceFamilyIndex = familyLayers.findIndex((l) => l.id === layer.id);
      const resolvedSourceOrder =
        sourceFamilyIndex !== -1 ? sourceFamilyIndex : (layer.order ?? 0);

      const newLayerId = uuidv4();
      const newOrder =
        familyLayers.length > 0
          ? Math.max(...familyLayers.map((l, idx) => l.order ?? idx)) + 1
          : 1;

      // Clone Items strictly from the same layer family
      const layerItems = currentItems.filter((i) => {
        const itemIsAudio = isAudioItem(i);
        if (isAudioLayer !== itemIsAudio) return false;
        if (i.layerId) return i.layerId === layerId;
        return (i.layerIndex ?? 0) === resolvedSourceOrder;
      });

      const newItems = layerItems.map((item) => ({
        ...item,
        id: uuidv4(),
        layerId: newLayerId,
        layerIndex: newOrder,
      }));

      const nextLayers: TimelineLayer[] = [
        ...currentLayers,
        {
          ...layer,
          id: newLayerId,
          order: newOrder,
          isLocked: false,
          name: `${layer.name} (Copy)`,
        },
      ];
      const nextItems = [...currentItems, ...newItems];
      const nextVisualCount = isAudioLayer
        ? manualLayerCountRef.current
        : Math.max(
            manualLayerCountRef.current + 1,
            nextLayers.filter((l) => l.type !== "audio").length,
          );

      layersStateRef.current = nextLayers;
      videoRef.current = nextItems;
      manualLayerCountRef.current = nextVisualCount;

      setLayersState(nextLayers);
      setVideoTrackItems(nextItems);
      if (!isAudioLayer) {
        setManualLayerCount(nextVisualCount);
      }

      history?.recordHistory(
        undefined,
        nextItems,
        nextLayers,
        nextVisualCount,
      );
    },
    [
      layersState,
      videoTrackItems,
      layersStateRef,
      videoRef,
      manualLayerCountRef,
      setLayersState,
      setVideoTrackItems,
      setManualLayerCount,
      history,
    ],
  );

  return {
    handleRequestAddLayer,
    handleRequestAddAudioLayer,
    handleLayerUpdate,
    handleLayerReorder,
    handleDeleteLayer,
    handleClearLayer,
    handleDuplicateLayer,
  };
}

export type LayerActions = ReturnType<typeof useLayerActions>;
