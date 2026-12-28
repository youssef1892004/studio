import { useCallback } from "react";
import { MAX_TIMELINE_DURATION } from "@/lib/constants";
import toast from "react-hot-toast";
import { v4 as uuidv4 } from "uuid";
import { TimelineItem } from "@/lib/types";
import { saveLocalMedia } from "@/lib/local-media-store";
import type { StudioState } from "./useStudioState";
import type { AddTimelineItems } from "./useAddTimelineItems";

/**
 * Quick upload of a local image/video file straight onto the timeline.
 * Saves media locally in browser IndexedDB by default (no automatic cloud upload).
 * Users can upload individual assets to Wasabi S3 later from the Uploads panel.
 */
export function useQuickUpload(state: StudioState, addItems: AddTimelineItems) {
  const { setVideoTrackItems, fileInputRef, layersState, currentTime } = state;
  const { resolveTargetLayer } = addItems;

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;

      const url = URL.createObjectURL(file);
      const type = file.type.startsWith("video") ? "video" : "image";
      const defaultDur = 5;

      // [LIMIT] Check against MAX_TIMELINE_DURATION
      if (currentTime + defaultDur > MAX_TIMELINE_DURATION) {
        toast.error(
          `Cannot quick upload here. It would exceed ${MAX_TIMELINE_DURATION}s.`,
        );
        return;
      }

      const newItemId = uuidv4();
      const localMediaId = uuidv4();

      // [Fix] Basic creation - Ensure URL is passed for PreviewPlayer
      const newItem: TimelineItem = {
        id: newItemId,
        type: type,
        start: currentTime,
        duration: defaultDur, // Default duration
        content: url,
        url: url, // [Fix] Missing URL property causing black screen
        localMediaId,
        storageMode: "local",
        uploadStatus: "local",
        transform: { x: 50, y: 50, scale: 1, rotation: 0 },
        opacity: 1,
        visible: true,
        ...resolveTargetLayer(
          type === "video" || type === "image" ? "visual" : "audio",
          layersState,
        ),
        sourceDuration: type === "video" ? 10 : undefined,
        volume: type === "video" ? 1 : undefined,
      };

      setVideoTrackItems((prev) => [...prev, newItem]);
      toast.success(
        type === "video"
          ? "تمت إضافة الفيديو محلياً — التعديلات تُحفظ، ويمكنك رفعه للسحابة من قائمة الرفوعات"
          : "تمت إضافة الصورة محلياً — التعديلات تُحفظ، ويمكنك رفعها للسحابة من قائمة الرفوعات",
      );

      // Persist file blob locally in IndexedDB (stays off cloud until user explicitly clicks Upload to Cloud)
      saveLocalMedia(
        {
          id: localMediaId,
          projectId: state.projectId || "temp",
          name: file.name,
          type: file.type || type,
          size: file.size,
          created_at: new Date().toISOString(),
          blob: file,
        },
        { preferredUrl: url },
      ).catch((err) => {
        console.error("[useQuickUpload] Failed to persist local media:", err);
        toast.error(`تعذر حفظ "${file.name}" في ذاكرة المتصفح`);
      });

      // Reset input
      if (fileInputRef.current) fileInputRef.current.value = "";
    },
    [currentTime, layersState, resolveTargetLayer, state.projectId, setVideoTrackItems, fileInputRef],
  );

  return {
    handleFileChange,
  };
}

export type QuickUpload = ReturnType<typeof useQuickUpload>;
