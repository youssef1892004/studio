import { useCallback } from "react";
import { MAX_TIMELINE_DURATION } from "@/lib/constants";
import toast from "react-hot-toast";
import { v4 as uuidv4 } from "uuid";
import { TimelineItem } from "@/lib/types";
import type { StudioState } from "./useStudioState";
import type { AddTimelineItems } from "./useAddTimelineItems";

/**
 * Quick upload of a local image/video file straight onto the timeline (with background AI transcription for videos).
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

      // [Fix] Basic creation - Ensure URL is passed for PreviewPlayer
      const newItem: TimelineItem = {
        id: newItemId,
        type: type,
        start: currentTime,
        duration: defaultDur, // Default duration
        content: url,
        url: url, // [Fix] Missing URL property causing black screen
        transform: { x: 50, y: 50, scale: 1, rotation: 0 },
        opacity: 1,
        visible: true,
        ...resolveTargetLayer(
          type === "video" || type === "image" ? "visual" : "audio",
          layersState,
        ),
        sourceDuration: type === "video" ? 10 : undefined,
        volume: type === "video" ? 1 : undefined,
        transcriptStatus: type === "video" ? "processing" : undefined,
      };

      setVideoTrackItems((prev) => [...prev, newItem]);
      toast.success(
        `${type === "video" ? "Video" : "Image"} added to timeline`,
      );

      // Auto-upload to Wasabi S3 to ensure persistence across reloads
      (async () => {
        try {
          const uploadFormData = new FormData();
          uploadFormData.append("file", file);
          if (state.projectId) {
            uploadFormData.append("project_id", state.projectId);
          }
          const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
          const uploadRes = await fetch("/api/upload", {
            method: "POST",
            headers: token ? { Authorization: `Bearer ${token}` } : {},
            body: uploadFormData,
          });
          if (uploadRes.ok) {
            const data = await uploadRes.json();
            if (data.url) {
              setVideoTrackItems((prev) =>
                prev.map((item) =>
                  item.id === newItemId
                    ? {
                        ...item,
                        content: data.url,
                        url: data.url,
                        uploadStatus: "done",
                      }
                    : item,
                ),
              );
              try { URL.revokeObjectURL(url); } catch {}
            }
          } else {
            setVideoTrackItems((prev) =>
              prev.map((item) =>
                item.id === newItemId
                  ? { ...item, uploadStatus: "error" }
                  : item,
              ),
            );
            toast.error(`فشل حفظ "${file.name}" في السحابة — لن يبقى بعد إعادة التحميل`);
          }
        } catch (uploadErr) {
          console.error("[useQuickUpload] S3 upload error:", uploadErr);
          setVideoTrackItems((prev) =>
            prev.map((item) =>
              item.id === newItemId
                ? { ...item, uploadStatus: "error" }
                : item,
            ),
          );
        }
      })();

      // If it's a video, kick off transcription in the background!
      if (type === "video") {
        const formData = new FormData();
        formData.append("file", file);

        toast("AI Transcription started in background...", { icon: "🤖" });

        // Launch background async task without blocking UI
        (async () => {
          try {
            const uploadRes = await fetch("/api/transcript", {
              method: "POST",
              body: formData,
            });

            if (!uploadRes.ok) throw new Error("Upload to API failed");
            const uploadData = await uploadRes.json();

            // Sometimes it's instant:
            if (uploadData.transcript) {
              setVideoTrackItems((prev) =>
                prev.map((item) =>
                  item.id === newItemId
                    ? {
                        ...item,
                        transcript: uploadData.transcript,
                        transcriptSegments: uploadData.segments,
                        transcriptStatus: "done",
                      }
                    : item,
                ),
              );
              toast.success("AI Transcript is ready!", { icon: "📝" });
              return;
            }

            const uploadId = uploadData.uploadId;
            if (!uploadId) throw new Error("No upload ID returned");

            // Save the ID so it persists across refreshes
            setVideoTrackItems((prev) =>
              prev.map((item) =>
                item.id === newItemId
                  ? {
                      ...item,
                      transcriptJobId: uploadId,
                    }
                  : item,
              ),
            );

            // Polling loop
            const pollInterval = setInterval(async () => {
              try {
                const pollRes = await fetch(
                  `/api/transcript/result/${encodeURIComponent(uploadId)}`,
                );
                if (!pollRes.ok) return; // Keep trying if 404/500 temporarily
                const pollData = await pollRes.json();

                if (pollData.status === "done") {
                  clearInterval(pollInterval);
                  setVideoTrackItems((prev) =>
                    prev.map((item) =>
                      item.id === newItemId
                        ? {
                            ...item,
                            transcript: pollData.text,
                            transcriptSegments: pollData.segments,
                            transcriptStatus: "done",
                          }
                        : item,
                    ),
                  );
                  toast.success("AI Transcript is ready!", { icon: "📝" });
                } else if (pollData.status === "error") {
                  clearInterval(pollInterval);
                  setVideoTrackItems((prev) =>
                    prev.map((item) =>
                      item.id === newItemId
                        ? { ...item, transcriptStatus: "error" }
                        : item,
                    ),
                  );
                  toast.error("Transcription failed.");
                }
              } catch (err) {
                console.error("Polling error:", err);
              }
            }, 5000); // Check every 5 seconds

            // Stop polling after 5 minutes to prevent infinite loops
            setTimeout(() => clearInterval(pollInterval), 5 * 60 * 1000);
          } catch (err) {
            console.error("Transcription background task error:", err);
            setVideoTrackItems((prev) =>
              prev.map((item) =>
                item.id === newItemId
                  ? { ...item, transcriptStatus: "error" }
                  : item,
              ),
            );
          }
        })();
      }

      // Reset input
      if (fileInputRef.current) fileInputRef.current.value = "";
    },
    [currentTime, layersState, resolveTargetLayer],
  );

  return {
    handleFileChange,
  };
}

export type QuickUpload = ReturnType<typeof useQuickUpload>;
