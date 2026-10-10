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
    const toastId = toast.loading("Checking GPU hardware acceleration...");

    try {
      const startTime = Date.now();

      // Resolve Settings & Preset
      const currentPreset =
        ASPECT_RATIO_PRESETS.find((p) => p.id === activePresetId) ||
        ASPECT_RATIO_PRESETS[0];
      const ratio = currentPreset.ratio;
      const editorW = currentPreset.width;

      const { width, height } = resolveExportDimensions(
        settings.resolution,
        nativeDimensions,
        ratio,
      );

      // [Fix] Zoom/Scale Rebase: Calculate scale factor from Editor Space -> Export Space
      const scaleFactor = width / editorW;
      console.log(
        `[Export] Rebase Factor: ${scaleFactor.toFixed(3)} (Editor: ${editorW}px -> Export: ${width}px)`,
      );

      // [Fix] Prepare Items for Export (Scale + Layer Order + Visibility)
      const visualItemsForExport = buildVisualItemsForExport(
        videoTrackItems,
        layersStateRef.current,
      );

      // 1. Probe GPU Hardware Acceleration (WebCodecs + WebGPU)
      const { ExportAccelerationDetector } = await import("@/lib/composition/acceleration-detector");
      const capabilities = await ExportAccelerationDetector.detectCapabilities();
      console.log("[Export] Detected Acceleration Capabilities:", capabilities);

      const hasHardwareEncoder =
        capabilities.hasWebCodecs &&
        typeof (window as any).VideoEncoder !== "undefined";

      if (hasHardwareEncoder) {
        console.log("[Export] Selecting GPU-Accelerated Pipeline (WebCodecs + Canvas 2D Compositor + Mediabunny)...");
        toast.loading(`GPU-accelerated rendering (${settings.resolution})...`, {
          id: toastId,
        });

        const { TimelineNormalizer } = await import("@/lib/composition/normalizer");
        const { auditCompositionForGpuExport } = await import("@/lib/composition/export-guardrail");
        const { WebCodecsAcceleratedExporter } = await import("@/lib/composition/webcodecs-exporter");

        const allItemsForComposition = [
          ...visualItemsForExport,
          ...videoTrackItems.filter((i) => i.type === "music" || i.type === "audio"),
        ];

        const targetFps = (settings.presetId && settings.presetId.includes("60")) ? 60 : 30;

        const composition = TimelineNormalizer.normalize({
          projectId: project?.id || "studio-project",
          projectName: projectTitle,
          timelineItems: allItemsForComposition,
          voiceBlocks: cards,
          preset: currentPreset,
          customDimensions: { width, height },
          canvasSettings,
          fps: targetFps,
        });

        const audit = auditCompositionForGpuExport(composition);
        if (!audit.isSupported) {
          console.warn(
            "[Export] Composition unsupported by GPU accelerated pipeline; falling back to CPU FFmpeg WASM:",
            audit.reasons
          );
        } else {
          try {
            const isGpuProfileRequested =
              typeof window !== "undefined" &&
              (new URLSearchParams(window.location.search).get("gpu_profile") === "1" ||
                localStorage?.getItem("gpu_profile") === "1" ||
                (window as any).__GPU_EXPORT_PROFILING__ === true);

            let lastToastTime = 0;
            const exportResult = await WebCodecsAcceleratedExporter.exportComposition(composition, {
              settings: {
                width,
                height,
                fps: targetFps,
                format: "mp4",
              },
              enableProfiling: isGpuProfileRequested,
              onProgress: (ev) => {
                const now = Date.now();
                const isFinal = ev.progressFraction >= 0.999 || ev.stage === "COMPLETED";
                if (isFinal || now - lastToastTime >= 150) {
                  lastToastTime = now;
                  const pct = Math.round(ev.progressFraction * 100);
                  toast.loading(
                    `GPU rendering (${settings.resolution}) ... ${pct}%`,
                    { id: toastId },
                  );
                }
              },
            });

            const endTime = Date.now();
            const durationInSeconds = ((endTime - startTime) / 1000).toFixed(1);

            downloadBlob(
              exportResult.outputBlob,
              `${projectTitle || "video"}_${settings.resolution}.mp4`,
            );

            toast.success(
              `Video exported with GPU acceleration! (Took ${durationInSeconds}s)`,
              { id: toastId },
            );
            return;
          } catch (gpuError: any) {
            console.error("[Export] WebCodecs GPU export encountered runtime error, falling back to FFmpeg WASM:", gpuError);
          }
        }
      }

      // 2. Fallback to CPU FFmpeg WASM if WebCodecs is not available in browser
      console.warn("[Export] WebCodecs GPU acceleration not supported in this browser; falling back to CPU FFmpeg WASM.");
      toast.loading(`Rendering video via CPU fallback (${settings.resolution})...`, {
        id: toastId,
      });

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

      const voiceItems = buildVoiceExportItems(cards);
      const musicItems = videoTrackItems.filter((i) => i.type === "music");
      const allAudioItems = [...voiceItems, ...musicItems];

      const blob = await renderTimelineToVideo(
        visualItemsForExport,
        allAudioItems,
        {
          width,
          height,
          editorWidth: editorW,
          presetId: settings.presetId,
          projectId: project?.id,
          canvasSettings,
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
