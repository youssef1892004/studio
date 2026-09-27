import { useEffect } from "react";
import toast from "react-hot-toast";
import type { StudioState } from "./useStudioState";

/**
 * Resumes background AI-transcription polling for clips that were still processing when the page was left.
 */
export function useTranscriptRecovery(state: StudioState) {
  const { videoTrackItems, setVideoTrackItems, timelineLoaded } = state;

  // Effect: Resume Background AI Transcription Polling
  useEffect(() => {
    if (!timelineLoaded || !videoTrackItems) return;

    // Find items that were left processing when the user exited the page
    const processingItems = videoTrackItems.filter(
      (i) => i.transcriptStatus === "processing" && i.transcriptJobId,
    );

    processingItems.forEach((item) => {
      const uploadId = item.transcriptJobId;
      if (!uploadId) return;

      console.log(
        `[AI Recovery] Resuming transcript polling for item: ${item.id}`,
      );

      const pollInterval = setInterval(async () => {
        try {
          const pollRes = await fetch(
            `/api/transcript/result/${encodeURIComponent(uploadId)}`,
          );
          if (!pollRes.ok) return;
          const pollData = await pollRes.json();

          if (pollData.status === "done") {
            clearInterval(pollInterval);
            setVideoTrackItems((prev) =>
              prev.map((i) =>
                i.id === item.id
                  ? {
                      ...i,
                      transcript: pollData.text,
                      transcriptSegments: pollData.segments,
                      transcriptStatus: "done",
                    }
                  : i,
              ),
            );
            toast.success("AI Transcript recovered & ready!", { icon: "📝" });
          } else if (pollData.status === "error") {
            clearInterval(pollInterval);
            setVideoTrackItems((prev) =>
              prev.map((i) =>
                i.id === item.id ? { ...i, transcriptStatus: "error" } : i,
              ),
            );
            toast.error("Recovered transcription failed.");
          }
        } catch (err) {
          console.error("Polling recovery error:", err);
        }
      }, 5000);

      setTimeout(() => clearInterval(pollInterval), 5 * 60 * 1000); // 5 min timeout
    });
  }, [timelineLoaded]); // Only run once when timeline natively loads;
}
