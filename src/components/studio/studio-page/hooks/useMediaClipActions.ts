import { useCallback } from "react";
import type { StudioState } from "./useStudioState";
import type { EditorHistory } from "./useEditorHistory";

/**
 * Media clip updates: project asset list, clip adjustments, crop, and duration metadata coming from the preview player.
 */
export function useMediaClipActions(state: StudioState, history?: EditorHistory) {
  const { project, setProject, setVideoTrackItems, activeVideoId, selectedItemIds, layersState } = state;

  const isItemLayerLocked = useCallback(
    (layerId?: string) => {
      if (!layerId) return false;
      const layer = layersState.find((l) => l.id === layerId);
      return Boolean(layer?.isLocked);
    },
    [layersState],
  );

  const handleAssetsUpdated = (newAssets: any[]) => {
    if (!project) return;
    setProject((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        image_url: newAssets,
      };
    });
  };

  const handleUpdateAdjustments = useCallback(
    (newAdjustments: any, isCommit: boolean = true) => {
      const targetIds =
        selectedItemIds && selectedItemIds.length > 1
          ? new Set(selectedItemIds)
          : activeVideoId
            ? new Set([activeVideoId])
            : null;
      if (!targetIds || targetIds.size === 0) return;

      const updater = (prev: any[]) =>
        prev.map((item) => {
          if (!targetIds.has(item.id)) return item;
          if (isItemLayerLocked(item.layerId)) return item;
          const mergedAdjustments = {
            ...(item.adjustments || {}),
            ...newAdjustments,
          };
          return {
            ...item,
            adjustments: mergedAdjustments,
            opacity:
              mergedAdjustments.opacity !== undefined
                ? mergedAdjustments.opacity
                : item.opacity, // Sync top-level opacity for PreviewPlayer
          };
        });

      if (history?.handleVideoTrackUpdate) {
        history.handleVideoTrackUpdate(updater, isCommit);
      } else {
        setVideoTrackItems(updater);
      }
    },
    [activeVideoId, selectedItemIds, isItemLayerLocked, history, setVideoTrackItems],
  );

  const handleUpdateCrop = useCallback(
    (newCrop: any, isCommit: boolean = true) => {
      const targetIds =
        selectedItemIds && selectedItemIds.length > 1
          ? new Set(selectedItemIds)
          : activeVideoId
            ? new Set([activeVideoId])
            : null;
      if (!targetIds || targetIds.size === 0) return;

      const updater = (prev: any[]) =>
        prev.map((item) => {
          if (!targetIds.has(item.id)) return item;
          if (isItemLayerLocked(item.layerId)) return item;
          return { ...item, crop: newCrop };
        });

      if (history?.handleVideoTrackUpdate) {
        history.handleVideoTrackUpdate(updater, isCommit);
      } else {
        setVideoTrackItems(updater);
      }
    },
    [activeVideoId, selectedItemIds, isItemLayerLocked, history, setVideoTrackItems],
  );

  // [Fix] Handle Metadata Update from PreviewPlayer (Duration Fix)
  const handleMediaMetaUpdate = useCallback(
    (id: string, meta: { w: number; h: number; dur?: number }) => {
      setVideoTrackItems((prev) =>
        prev.map((item) => {
          if (item.id === id) {
            // If duration from video is available
            if (meta.dur) {
              const currentDur = item.duration || 0;

              // Logic:
              // 1. ALWAYS update sourceDuration so boundaries/clamps work
              // 2. Only update the actual timeline `duration` if it's currently 0 (uninitialized)
              // 3. Do NOT update `duration` if it's already smaller than `meta.dur` (means user trimmed or split it)

              const shouldUpdateTimelineDuration =
                currentDur === 0 ||
                (Math.abs(currentDur - meta.dur) > 0.2 &&
                  currentDur > meta.dur); // Only shrink if file is actually shorter

              console.log(
                `[DEBUG_META] ID: ${id}, Type: ${item.type}, currentDur: ${currentDur}, meta.dur: ${meta.dur}, shouldUpdate: ${shouldUpdateTimelineDuration}`,
              );

              if (shouldUpdateTimelineDuration) {
                console.log(
                  `[DEBUG_META] -> Action: OVERWRITE duration to ${meta.dur}`,
                );
                return {
                  ...item,
                  duration: meta.dur,
                  sourceDuration: meta.dur,
                };
              } else {
                // Just update source knowledge, leave the trimmed timeline duration alone
                console.log(
                  `[DEBUG_META] -> Action: PRESERVE duration as ${currentDur}`,
                );
                return { ...item, sourceDuration: meta.dur };
              }
            }
          }
          return item;
        }),
      );
    },
    [],
  );

  return {
    handleAssetsUpdated,
    handleUpdateAdjustments,
    handleUpdateCrop,
    handleMediaMetaUpdate,
  };
}

export type MediaClipActions = ReturnType<typeof useMediaClipActions>;
