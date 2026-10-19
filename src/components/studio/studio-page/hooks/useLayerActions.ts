import { useCallback } from "react";
import { v4 as uuidv4 } from "uuid";
import { TimelineLayer, TimelineItem } from "@/lib/types";
import { appendVisualLayer } from "../utils/layers";
import type { StudioState } from "./useStudioState";

import type { EditorHistory } from "./useEditorHistory";

/**
 * Timeline layer management: add, update, reorder, delete, clear and duplicate layers.
 */
export function useLayerActions(state: StudioState, history?: EditorHistory) {
  const {
    setVideoTrackItems,
    videoTrackItems,
    manualLayerCount,
    setManualLayerCount,
    setLayersState,
    layersState,
  } = state;

  const handleRequestAddLayer = useCallback(() => {
    const newLayerId = uuidv4();
    setLayersState((prev) =>
      appendVisualLayer(prev, newLayerId, manualLayerCount),
    );
    setManualLayerCount((prev) => prev + 1);
  }, [manualLayerCount]);

  const handleLayerUpdate = useCallback(
    (layerId: string, updates: Partial<TimelineLayer>) => {
      setLayersState((prev) =>
        prev.map((l) => (l.id === layerId ? { ...l, ...updates } : l)),
      );
    },
    [],
  );

  const handleLayerReorder = useCallback(
    (fromIndex: number, toIndex: number) => {
      setLayersState((prev) => {
        const newLayers = [...prev];
        // Ensure sorted by order before splice (just in case)
        newLayers.sort((a, b) => a.order - b.order);

        // Move layer
        const [movedLayer] = newLayers.splice(fromIndex, 1);
        newLayers.splice(toIndex, 0, movedLayer);

        // Re-normalize 'order' and build map
        // Map: LayerID -> NewOrder
        const orderMap = new Map<string, number>();

        newLayers.forEach((l, index) => {
          l.order = index;
          orderMap.set(l.id, index);
        });

        // Update items to match new layer structure
        setVideoTrackItems((prevItems) => {
          return prevItems.map((item) => {
            // Strategy 1: Direct Link (V2)
            if (item.layerId && orderMap.has(item.layerId)) {
              return { ...item, layerIndex: orderMap.get(item.layerId)! };
            }

            // Strategy 2: Implicit Link (V1 Index Match) - Fallback
            // Find which layer WAS at the item's current layerIndex
            // But 'prev' (layersState) is closed over.
            // Actually, fromIndex/toIndex logic implies we know the permutation.
            // But safely, we can see if we can find the layer that effectively claims this item.
            // Ideally V1 items should be linked or we rely on 'movedLayer'.

            // If simple swap:
            // If item was at `fromIndex`, it moves to `toIndex`.
            // If item was between, it shifts.
            // Actually, if we just track ID...
            // Let's assume V2 Linkage is primary. If missing, we might de-sync slightly but V1->V2 migration happens on save.
            // Let's rely on mapping current items' layerIndex?
            // No, simpler:
            // If item.layerIndex === fromIndex -> toIndex?
            // This is only true for the moved layer.
            // Other layers shifted up/down.

            // Let's implement robust shift logic for fallback:
            let newIndex = item.layerIndex ?? 0;
            if (newIndex === fromIndex) {
              newIndex = toIndex;
            } else if (fromIndex < toIndex) {
              // Moved down (e.g. 0 -> 2). Items at 1, 2 shift to 0, 1. (Index - 1)
              if (newIndex > fromIndex && newIndex <= toIndex) {
                newIndex--;
              }
            } else if (fromIndex > toIndex) {
              // Moved up (e.g. 2 -> 0). Items at 0, 1 shift to 1, 2. (Index + 1)
              if (newIndex >= toIndex && newIndex < fromIndex) {
                newIndex++;
              }
            }
            return { ...item, layerIndex: newIndex };
          });
        });

        return newLayers;
      });
    },
    [],
  );

  const handleDeleteLayer = useCallback(
    (layerId: string) => {
      // 1. Try V2 Layer State First
      const layer = layersState.find((l) => l.id === layerId);

      // V1 Fallback (Regex for t-video-X or t-music-X)
      const vMatch = layerId.match(/^t-video-(\d+)$/);
      const mMatch = layerId.match(/^t-music-(\d+)$/);
      const isAudio = (layer && layer.type === "audio") || !!mMatch;
      const layerIndex = vMatch
        ? parseInt(vMatch[1], 10)
        : mMatch
        ? parseInt(mMatch[1], 10)
        : (layer?.order ?? -1);

      if (!layer && !vMatch && !mMatch) return;

      // Filter only matching items (strictly respecting audio vs visual layer types!)
      const isMatchingItem = (i: TimelineItem) => {
        if (i.layerId && i.layerId === layerId) return true;
        if (layerIndex !== -1 && i.layerIndex === layerIndex) {
          const isItemAudio =
            i.type === "music" ||
            i.type === "audio" ||
            i.type === "voice" ||
            i.type === "sfx";
          return isAudio ? isItemAudio : !isItemAudio;
        }
        return false;
      };

      const layerItems = videoTrackItems.filter(isMatchingItem);

      if (layerItems.length > 0) {
        if (
          !confirm(
            `المسار "${layer?.name || `مسار ${layerIndex + 1}`}" يحتوي على ${layerItems.length} عنصر. هل أنت متأكد من الحذف؟`,
          )
        ) {
          return;
        }
      }

      // Revoke any temporary blob URLs for deleted items
      layerItems.forEach((item) => {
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

      // 1. Remove items
      const nextItems = videoTrackItems.filter((i) => !isMatchingItem(i));
      setVideoTrackItems(nextItems);

      // 2. Remove layer from layersState, but ensure at least one empty visual track exists if all visual tracks deleted
      let nextLayers = layersState.filter((l) => l.id !== layerId);
      const remainingVisual = nextLayers.filter((l) => l.type !== "audio");
      if (remainingVisual.length === 0) {
        nextLayers = [
          ...nextLayers,
          {
            id: uuidv4(),
            name: "Video 1",
            order: 0,
            type: "video" as any,
            isVisible: true,
            isLocked: false,
            clips: [],
          },
        ];
      }
      setLayersState(nextLayers);

      // 3. Record undo/redo history
      if (history?.recordHistory) {
        history.recordHistory(undefined, nextItems);
      }
    },
    [layersState, videoTrackItems, manualLayerCount, history],
  );

  const handleClearLayer = useCallback(
    (layerId: string) => {
      const layer = layersState.find((l) => l.id === layerId);
      if (!layer) return;

      if (confirm(`Clear all clips from "${layer.name}"?`)) {
        setVideoTrackItems((prev) =>
          prev.filter(
            (i) =>
              !(
                i.layerId === layerId ||
                (!i.layerId && i.layerIndex === layer.order)
              ),
          ),
        );
      }
    },
    [layersState],
  );

  const handleDuplicateLayer = useCallback(
    (layerId: string) => {
      const layer = layersState.find((l) => l.id === layerId);
      if (!layer) return;

      const newLayerId = uuidv4();
      // Safe new order avoids collisions with deleted layers
      const newOrder =
        layersState.length > 0
          ? Math.max(...layersState.map((l) => l.order)) + 1
          : 1;

      // Clone Items
      const layerItems = videoTrackItems.filter(
        (i) =>
          i.layerId === layerId || (!i.layerId && i.layerIndex === layer.order),
      );

      const newItems = layerItems.map((item) => ({
        ...item,
        id: uuidv4(),
        layerId: newLayerId,
        layerIndex: newOrder, // Temporary
      }));

      setLayersState((prev) => [
        ...prev,
        {
          ...layer,
          id: newLayerId,
          order: newOrder,
          name: `${layer.name} (Copy)`,
        },
      ]);

      setVideoTrackItems((prev) => [...prev, ...newItems]);
      setManualLayerCount((prev) => prev + 1);
    },
    [layersState, videoTrackItems],
  );

  return {
    handleRequestAddLayer,
    handleLayerUpdate,
    handleLayerReorder,
    handleDeleteLayer,
    handleClearLayer,
    handleDuplicateLayer,
  };
}

export type LayerActions = ReturnType<typeof useLayerActions>;
