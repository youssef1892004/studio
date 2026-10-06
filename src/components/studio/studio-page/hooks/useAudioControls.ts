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
  } = state;
  const { handleVideoTrackUpdate, handleCardsUpdate } = history;

  const handleUpdateVolume = useCallback(
    (vol: number) => {
      // Voice block
      if (activeCardId) {
        handleCardsUpdate((prev: StudioBlock[]) =>
          prev.map((c) => (c.id === activeCardId ? { ...c, volume: vol } : c)),
        );
        return;
      }

      // Visual item (selected or activeMedia fallback)
      const targetId = activeVideoId || activeMedia?.id;
      if (!targetId) return;

      handleVideoTrackUpdate((prev) =>
        prev.map((item) =>
          item.id === targetId ? { ...item, volume: vol } : item,
        ),
      );
    },
    [
      activeCardId,
      activeVideoId,
      activeMedia?.id,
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

    // 1. Mute the original video
    handleVideoTrackUpdate((prev) =>
      prev.map((item) =>
        item.id === targetId ? { ...item, isMuted: true, volume: 0 } : item,
      ),
    );

    // 2. Create a new audio block on the audio track
    const newAudioId = `audio-${Date.now()}`;
    const newAudioItem: TimelineItem = {
      id: newAudioId,
      type: "music",
      url: videoItem.url || videoItem.audioUrl,
      audioUrl: videoItem.url || videoItem.audioUrl,
      content: "Detached Audio",
      start: videoItem.start,
      duration: videoItem.duration,
      volume: 1,
      playbackRate: 1,
    };

    handleVideoTrackUpdate((prev) => [...prev, newAudioItem]);
    toast.success("تم فصل الصوت بنجاح! (Detached Audio)");
  }, [activeVideoId, activeMedia?.id, videoTrackItems, handleVideoTrackUpdate]);

  const handleTrackVolumeChange = useCallback(
    (trackId: string, vol: number) => {
      if (trackId === "t-music") {
        handleVideoTrackUpdate((prev) =>
          prev.map((i) => (i.type === "music" ? { ...i, volume: vol } : i)),
        );
      } else if (trackId.startsWith("t-music-")) {
        const layerIndex = parseInt(trackId.replace("t-music-", ""), 10);
        handleVideoTrackUpdate((prev) =>
          prev.map((i) =>
            i.type === "music" && (i.layerIndex || 0) === layerIndex
              ? { ...i, volume: vol }
              : i,
          ),
        );
      } else if (trackId === "t-voice") {
        handleCardsUpdate((prev) => prev.map((c) => ({ ...c, volume: vol })));
      } else if (trackId.startsWith("t-video-")) {
        const layerIndex = parseInt(trackId.replace("t-video-", ""), 10);
        handleVideoTrackUpdate((prev) =>
          prev.map((i) =>
            i.type !== "music" && (i.layerIndex || 0) === layerIndex
              ? { ...i, volume: vol }
              : i,
          ),
        );
      }
    },
    [handleVideoTrackUpdate, handleCardsUpdate],
  );

  const handleUpdateItemSpeed = useCallback(
    (newSpeed: number) => {
      if (activeCardId) {
        // [Undo/Redo] Update voice card speed
        handleCardsUpdate((prev: StudioBlock[]) =>
          prev.map((c) => {
            if (c.id === activeCardId) {
              return { ...c, playbackRate: newSpeed };
            }
            return c;
          }),
        );
        return;
      }

      const targetId = activeVideoId || activeMedia?.id;
      if (!targetId) return;

      setVideoTrackItems((prev) =>
        prev.map((item) => {
          if (item.id === targetId) {
            // Ensure we have sourceDuration (original duration at 1x)
            const sourceDuration = item.sourceDuration || item.duration;
            // Calculate new duration: duration = source / speed
            const newDuration = sourceDuration / newSpeed;

            return {
              ...item,
              playbackRate: newSpeed,
              sourceDuration: sourceDuration,
              duration: newDuration,
            };
          }
          return item;
        }),
      );
    },
    [activeVideoId, activeMedia, activeCardId, handleCardsUpdate],
  );

  return {
    handleUpdateVolume,
    handleDetachAudio,
    handleTrackVolumeChange,
    handleUpdateItemSpeed,
  };
}

export type AudioControls = ReturnType<typeof useAudioControls>;
