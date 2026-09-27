import { resolveMediaDimensions } from "@/components/Timeline";
import { ExportSettings } from "@/components/studio/ExportModal";
import toast from "react-hot-toast";
import { ASPECT_RATIO_PRESETS } from "@/lib/types";
import {
  buildVisualItemsForExport,
  buildVoiceExportItems,
  resolveExportDimensions,
} from "../utils/exportPlan";
import { downloadBlob } from "../utils/downloadBlob";
import type { StudioState } from "./useStudioState";

/**
 * Video export flow: opens the export modal, detects the native resolution and renders/downloads the video.
 */
export function useExportActions(state: StudioState) {
  const {
    project,
    projectTitle,
    cards,
    isExporting,
    setIsExporting,
    videoTrackItems,
    setShowExportModal,
    activePresetId,
    setNativeDimensions,
    nativeDimensions,
    canvasSettings,
    layersStateRef,
  } = state;

  const handleExportClick = () => {
    setNativeDimensions(undefined);
    setShowExportModal(true);

    // Detect Native Resolution from Primary Asset
    // Strategy: First visual item (Video/Image) by start time
    const visualItems = videoTrackItems
      .filter((i) => ["video", "image", "scene"].includes(i.type))
      .sort((a, b) => a.start - b.start);

    if (visualItems.length > 0) {
      const primary = visualItems[0];
      const url = (primary as any).url || (primary as any).src; // content or audioUrl? visual usually has url
      // For TimelineItem, video/image usually have 'url' in data or we need to find where it is stored.
      // TimelineItem definition:
      // export interface TimelineItem { ... url?: string ... }
      // Let's assume standard property 'url' or 'file' exists.
      // Based on Timeline.tsx usage: data.url
      if (url) {
        resolveMediaDimensions(
          url,
          primary.type === "video" ? "video" : "image",
        )
          .then((dims) => {
            console.log("[Export] Resolved Native Dims:", dims);
            setNativeDimensions(dims);
          })
          .catch(console.error);
      }
    }
  };

  const confirmExport = async (settings: ExportSettings) => {
    console.log("[Export] confirmExport called with settings:", settings);

    if (isExporting) {
      console.warn("[Export] Already exporting, ignoring");
      return;
    }

    console.log("[Export] Starting export process...");
    setShowExportModal(false);
    setIsExporting(true);
    const toastId = toast.loading("Initializing video export engine (WASM)...");

    try {
      // Dynamic import to load WASM module only on demand
      // [Fix] Handle ChunkLoadError (version mismatch) by forcing reload
      let renderTimelineToVideo;
      try {
        const mod = await import("@/lib/ffmpeg-video");
        renderTimelineToVideo = mod.renderTimelineToVideo;
      } catch (err: any) {
        console.error("[Export] Failed to load export engine:", err);
        if (
          err.name === "ChunkLoadError" ||
          err.message?.includes("Loading chunk")
        ) {
          toast.error("New version detected! Reloading...", { id: toastId });
          setTimeout(() => window.location.reload(), 500);
          return;
        }
        throw err;
      }

      // 1. Prepare Video Items
      // Already compatible: videoTrackItems is TimelineItem[]

      // 2. Prepare Audio Items
      const voiceItems = buildVoiceExportItems(cards);
      const musicItems = videoTrackItems.filter((i) => i.type === "music");
      const allAudioItems = [...voiceItems, ...musicItems];

      // Visual items (exclude music) -> [Changed] Replaced by visualItemsForExport logic below
      // const visualItems = videoTrackItems.filter(i => i.type !== 'music');

      console.log("[Studio] Starting export process...", { settings });
      toast.loading(`Rendering video (${settings.resolution})...`, {
        id: toastId,
      });

      // Resolve Settings & Preset
      const currentPreset =
        ASPECT_RATIO_PRESETS.find((p) => p.id === activePresetId) ||
        ASPECT_RATIO_PRESETS[0];
      const ratio = currentPreset.ratio;
      const editorW = currentPreset.width;
      // const editorH = currentPreset.height;

      const { width, height } = resolveExportDimensions(
        settings.resolution,
        nativeDimensions,
        ratio,
      );

      // [Fix] Zoom/Scale Rebase: Calculate scale factor from Editor Space -> Export Space
      // Both maintain the same Aspect Ratio, so width ratio is sufficient
      const scaleFactor = width / editorW;
      console.log(
        `[Export] Rebase Factor: ${scaleFactor.toFixed(3)} (Editor: ${editorW}px -> Export: ${width}px)`,
      );

      // [Fix] Prepare Items for Export (Scale + Layer Order + Visibility)
      const visualItemsForExport = buildVisualItemsForExport(
        videoTrackItems,
        layersStateRef.current,
      );

      // [Debug] Verify Export Items
      console.log("[Export] Visual Items Table:");
      console.table(
        visualItemsForExport.map((i) => ({
          id: i.id,
          type: i.type,
          start: i.start.toFixed(2),
          dur: i.duration.toFixed(2),
          layer: i.layerIndex,
          scale: i.transform?.scale?.toFixed(2),
          x: i.transform?.x,
          y: i.transform?.y,
        })),
      );

      // 3. Render
      const startTime = Date.now();
      const blob = await renderTimelineToVideo(
        visualItemsForExport,
        allAudioItems,
        {
          width,
          height,
          editorWidth: editorW, // [Fix] Pass editor width so ffmpeg can scale overlays correctly
          presetId: settings.presetId, // New preset system
          projectId: project?.id, // Required for resolving UUID-based asset URLs
          canvasSettings, // Apply global canvas states
          onProgress: (p) => {
            toast.loading(
              `Rendering video (${settings.resolution}) ... ${p}%`,
              { id: toastId },
            );
          },
        },
      );
      const endTime = Date.now();
      const durationInSeconds = ((endTime - startTime) / 1000).toFixed(1);

      // 4. Download
      downloadBlob(
        blob,
        `${projectTitle || "video"}_${settings.resolution}.mp4`,
      );

      toast.success(
        `Video exported successfully! (Took ${durationInSeconds}s)`,
        { id: toastId },
      );
    } catch (error: any) {
      console.error("Export Error:", error);
      toast.error(`Export failed: ${error.message || "Unknown error"}`, {
        id: toastId,
      });
    } finally {
      setIsExporting(false);
    }
  };

  return {
    handleExportClick,
    confirmExport,
  };
}

export type ExportActions = ReturnType<typeof useExportActions>;
