import { useCallback } from "react";
import { StudioBlock, TimelineItem } from "@/lib/types";
import toast from "react-hot-toast";
import type { StudioState } from "./useStudioState";
import type { EditorHistory } from "./useEditorHistory";

/**
 * Audio related controls: volume, speed, per-track volume and "detach audio from video".
 */
export function useAudioControls(state: StudioState, history: EditorHistory) {
  const {
    videoTrackItems,
    setVideoTrackItems,
    activeCardId,
    activeMedia,
    activeVideoId,
    selectedItemIds,
    layersState,
    setLayersState,
  } = state;
  const { handleVideoTrackUpdate, handleCardsUpdate } = history;

  const isItemLayerLocked = useCallback(
    (layerId?: string) => {
      if (!layerId) return false;
      const layer = layersState.find((l) => l.id === layerId);
      return Boolean(layer?.isLocked);
    },
    [layersState],
  );

  const isAudioItem = (i: TimelineItem) =>
    i.type === "music" ||
    i.type === "voice" ||
    i.type === "audio" ||
    i.type === "sfx";

  const handleUpdateVolume = useCallback(
    (vol: number, isCommit: boolean = true) => {
      // Voice block
      if (activeCardId) {
        handleCardsUpdate(
          (prev: StudioBlock[]) =>
            prev.map((c) => (c.id === activeCardId ? { ...c, volume: vol } : c)),
          isCommit,
        );
        return;
      }

      const targetIds =
        selectedItemIds && selectedItemIds.length > 1
          ? new Set(selectedItemIds)
          : activeVideoId || activeMedia?.id
            ? new Set([activeVideoId || activeMedia!.id])
            : null;
      if (!targetIds || targetIds.size === 0) return;

      handleVideoTrackUpdate(
        (prev) =>
          prev.map((item) =>
            targetIds.has(item.id) && !isItemLayerLocked(item.layerId)
              ? { ...item, volume: vol }
              : item,
          ),
        isCommit,
      );
    },
    [
      activeCardId,
      activeVideoId,
      activeMedia,
      selectedItemIds,
      isItemLayerLocked,
      handleCardsUpdate,
      handleVideoTrackUpdate,
    ],
  );

  const handleDetachAudio = useCallback(() => {
    const targetId = activeVideoId || activeMedia?.id;
    if (!targetId) return;

    const videoItem = videoTrackItems.find((i) => i.id === targetId);
    if (!videoItem || videoItem.type !== "video" || !videoItem.url) {
      toast.error("Can only detach audio from videos.");
      return;
    }

    if (isItemLayerLocked(videoItem.layerId)) {
      toast.error("لا يمكن فصل الصوت من مسار مقفل (Track is locked)");
      return;
    }

    // Allocate or reuse a non-colliding audio track (canonical layerId + layerIndex)
    const audioLayers = layersState
      .filter((l) => l.type === "audio")
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const audioItems = videoTrackItems.filter(isAudioItem);
    const clipStart = videoItem.start;
    const clipEnd = videoItem.start + (videoItem.duration || 5);
    const EPSILON = 0.005;

    let targetLayerId: string | undefined;
    let targetLayerIndex = 0;

    for (let aIdx = 0; aIdx < audioLayers.length; aIdx++) {
      const candidate = audioLayers[aIdx];
      if (candidate.isLocked) continue;
      const collides = audioItems.some((item) => {
        const onLayer = item.layerId
          ? item.layerId === candidate.id
          : (item.layerIndex ?? 0) === aIdx;
        if (!onLayer) return false;
        const iStart = item.start ?? 0;
        const iEnd = iStart + (item.duration || 0.1);
        return clipStart < iEnd - EPSILON && clipEnd > iStart + EPSILON;
      });
      if (!collides) {
        targetLayerId = candidate.id;
        targetLayerIndex = aIdx;
        break;
      }
    }

    let nextLayers: typeof layersState | undefined;
    if (!targetLayerId) {
      targetLayerIndex = audioLayers.length;
      targetLayerId = `audio-layer-${targetLayerIndex}-${Date.now().toString(36)}`;
      nextLayers = [
        ...layersState,
        {
          id: targetLayerId,
          name: `Audio ${targetLayerIndex + 1}`,
          order: targetLayerIndex,
          isVisible: true,
          isLocked: false,
          type: "audio",
          clips: [],
        },
      ];
    }

    const newAudioId = `audio-${Date.now()}`;
    const newAudioItem: TimelineItem = {
      id: newAudioId,
      type: "music",
      url: videoItem.url || videoItem.audioUrl,
      audioUrl: videoItem.url || videoItem.audioUrl,
      content: "Detached Audio",
      start: videoItem.start,
      duration: videoItem.duration,
      sourceDuration: videoItem.sourceDuration || videoItem.duration,
      mediaStartOffset: videoItem.mediaStartOffset,
      isDurationResolved: true,
      volume: 1,
      playbackRate: videoItem.playbackRate || 1,
      layerId: targetLayerId,
      layerIndex: targetLayerIndex,
    };

    // Single atomic history update for muting source video + adding detached audio + optional new audio layer
    handleVideoTrackUpdate(
      (prev) => [
        ...prev.map((item) =>
          item.id === targetId ? { ...item, isMuted: true, volume: 0 } : item,
        ),
        newAudioItem,
      ],
      nextLayers ? { commit: true, nextLayers } : true,
    );
    toast.success("تم فصل الصوت بنجاح! (Detached Audio)");
  }, [
    activeVideoId,
    activeMedia?.id,
    videoTrackItems,
    layersState,
    setLayersState,
    handleVideoTrackUpdate,
  ]);

  const handleTrackVolumeChange = useCallback(
    (trackId: string, vol: number) => {
      if (trackId === "t-music") {
        handleVideoTrackUpdate((prev) =>
          prev.map((i) => (isAudioItem(i) ? { ...i, volume: vol } : i)),
        );
      } else if (trackId.startsWith("t-music-")) {
        const layerIndex = parseInt(trackId.replace("t-music-", ""), 10);
        const audioLayers = layersState
          .filter((l) => l.type === "audio")
          .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        const targetAudioLayerId = audioLayers[layerIndex]?.id;
        handleVideoTrackUpdate((prev) =>
          prev.map((i) => {
            if (!isAudioItem(i)) return i;
            const matches =
              targetAudioLayerId && i.layerId
                ? i.layerId === targetAudioLayerId
                : (i.layerIndex || 0) === layerIndex;
            return matches ? { ...i, volume: vol } : i;
          }),
        );
      } else if (trackId === "t-voice") {
        handleCardsUpdate((prev) => prev.map((c) => ({ ...c, volume: vol })));
      } else if (trackId.startsWith("t-video-")) {
        const layerIndex = parseInt(trackId.replace("t-video-", ""), 10);
        const visualLayers = layersState
          .filter((l) => l.type !== "audio")
          .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        const targetVisualLayerId =
          visualLayers.find((l) => l.order === layerIndex)?.id ||
          visualLayers[layerIndex]?.id;
        handleVideoTrackUpdate((prev) =>
          prev.map((i) => {
            if (isAudioItem(i)) return i;
            const matches =
              targetVisualLayerId && i.layerId
                ? i.layerId === targetVisualLayerId
                : (i.layerIndex || 0) === layerIndex;
            return matches ? { ...i, volume: vol } : i;
          }),
        );
      }
    },
    [handleVideoTrackUpdate, handleCardsUpdate, layersState],
  );

  const handleUpdateItemSpeed = useCallback(
    (newSpeed: number, isCommit: boolean = true) => {
      const clampedSpeed = Math.max(0.25, Math.min(4, newSpeed));
      if (activeCardId) {
        // [Undo/Redo] Update voice card speed
        handleCardsUpdate(
          (prev: StudioBlock[]) =>
            prev.map((c) => {
              if (c.id === activeCardId) {
                return { ...c, playbackRate: clampedSpeed };
              }
              return c;
            }),
          isCommit,
        );
        return;
      }

      const targetIds =
        selectedItemIds && selectedItemIds.length > 1
          ? new Set(selectedItemIds)
          : activeVideoId || activeMedia?.id
            ? new Set([activeVideoId || activeMedia!.id])
            : null;
      if (!targetIds || targetIds.size === 0) return;

      handleVideoTrackUpdate(
        (prev) =>
          prev.map((item) => {
            if (targetIds.has(item.id) && !isItemLayerLocked(item.layerId)) {
              // Ensure we have sourceDuration (original duration at 1x)
              const sourceDuration = item.sourceDuration || item.duration;
              // Calculate new duration: duration = source / speed
              const newDuration = Number((sourceDuration / clampedSpeed).toFixed(2));

              return {
                ...item,
                playbackRate: clampedSpeed,
                sourceDuration: sourceDuration,
                duration: newDuration,
              };
            }
            return item;
          }),
        isCommit,
      );
    },
    [
      activeVideoId,
      activeMedia,
      activeCardId,
      selectedItemIds,
      isItemLayerLocked,
      handleCardsUpdate,
      handleVideoTrackUpdate,
    ],
  );

  const handleApplyVolumeToTrack = useCallback(
    (vol: number) => {
      const clampedVol = Math.max(0, Math.min(3, vol));
      const targetId = activeVideoId || activeMedia?.id;
      const sourceItem = videoTrackItems.find((i) => i.id === targetId);
      if (!sourceItem) {
        if (activeCardId) {
          handleCardsUpdate((prev: StudioBlock[]) =>
            prev.map((c) => ({ ...c, volume: clampedVol })),
          );
          toast.success(`تم تطبيق مستوى الصوت (${Math.round(clampedVol * 100)}%) على كل مسار الصوت`);
        }
        return;
      }

      const sourceIsAudio = isAudioItem(sourceItem);
      const targetLayerId = sourceItem.layerId;
      const targetLayerIndex = sourceItem.layerIndex ?? 0;
      let updatedCount = 0;

      handleVideoTrackUpdate(
        (prev) =>
          prev.map((item) => {
            if (isAudioItem(item) !== sourceIsAudio) return item;
            if (isItemLayerLocked(item.layerId)) return item;
            const sameTrack = targetLayerId
              ? item.layerId === targetLayerId
              : (item.layerIndex ?? 0) === targetLayerIndex;
            if (!sameTrack) return item;
            updatedCount += 1;
            return { ...item, volume: clampedVol, isMuted: clampedVol === 0 ? true : false };
          }),
        true,
      );

      toast.success(
        `تم تطبيق الصوت (${Math.round(clampedVol * 100)}%) على ${updatedCount} عنصر في نفس المسار`,
      );
    },
    [
      activeVideoId,
      activeMedia,
      activeCardId,
      videoTrackItems,
      isItemLayerLocked,
      handleCardsUpdate,
      handleVideoTrackUpdate,
    ],
  );

  return {
    handleUpdateVolume,
    handleApplyVolumeToTrack,
    handleDetachAudio,
    handleTrackVolumeChange,
    handleUpdateItemSpeed,
  };
}

export type AudioControls = ReturnType<typeof useAudioControls>;
