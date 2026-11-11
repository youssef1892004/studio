import { useState, useRef, useCallback, useMemo } from "react";
import { resolveMediaDimensions } from "@/components/Timeline";
import { isActualMediaUrl } from "@/lib/media-streaming";
import { ExportSettings } from "@/components/studio/ExportModal";
import toast from "react-hot-toast";
import { ASPECT_RATIO_PRESETS } from "@/lib/types";
import {
  buildVisualItemsForExport,
  resolveExportDimensions,
} from "../utils/exportPlan";
import { downloadBlob } from "../utils/downloadBlob";
import { BrandIdentityResolver } from "@/lib/director/brand-identity-resolver";
import { BrandConsistencyGuard } from "@/lib/director/brand-consistency-guard";
import type { StudioState } from "./useStudioState";

export type ExportModalStage = 'config' | 'exporting' | 'completed' | 'failed';

/**
 * Video export flow: opens the export modal, manages export lifecycle, 
 * tracks honest progress metrics, and downloads the rendered video.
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

  // Staged Export Lifecycle State
  const [exportStage, setExportStage] = useState<ExportModalStage>('config');
  const [exportProgress, setExportProgress] = useState<number>(0);
  const [exportStageMessage, setExportStageMessage] = useState<string>('');
  const [exportError, setExportError] = useState<string | null>(null);
  const [completedBlob, setCompletedBlob] = useState<Blob | null>(null);
  const [completedFileName, setCompletedFileName] = useState<string>('');
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [estimatedRemainingSeconds, setEstimatedRemainingSeconds] = useState<number | null>(null);
  const [appliedExportSettings, setAppliedExportSettings] = useState<ExportSettings | null>(null);
  const [primaryMediaUrl, setPrimaryMediaUrl] = useState<string | undefined>(undefined);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Compute accurate total timeline duration from placed timeline items only
  const projectDuration = useMemo(() => {
    const trackDur = videoTrackItems.reduce(
      (acc, i) => Math.max(acc, (i.start || 0) + (i.duration || 0)),
      0
    );
    return Math.max(trackDur, 0);
  }, [videoTrackItems]);

  const resetExportState = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setExportStage('config');
    setExportProgress(0);
    setExportStageMessage('');
    setExportError(null);
    setCompletedBlob(null);
    setCompletedFileName('');
    setElapsedSeconds(0);
    setEstimatedRemainingSeconds(null);
  }, []);

  const handleExportClick = () => {
    resetExportState();
    setNativeDimensions(undefined);
    setShowExportModal(true);

    // Detect Primary Asset Thumbnail / Dimensions
    const visualItems = videoTrackItems
      .filter((i) => ["video", "image", "scene"].includes(i.type))
      .sort((a, b) => a.start - b.start);

    if (visualItems.length > 0) {
      const primary = visualItems[0] as any;
      const rawCandidate = primary.url || primary.src;
      const url = isActualMediaUrl(rawCandidate)
        ? rawCandidate
        : isActualMediaUrl(primary.content)
        ? primary.content
        : undefined;
      setPrimaryMediaUrl(url);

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
    } else {
      setPrimaryMediaUrl(undefined);
    }
  };

  const confirmExport = async (settings: ExportSettings) => {
    console.log("[Export] confirmExport called with settings:", settings);

    if (isExporting) {
      console.warn("[Export] Already exporting, ignoring request");
      return;
    }

    setAppliedExportSettings(settings);
    setExportStage('exporting');
    setExportProgress(0);
    setExportStageMessage('جارٍ تجهيز بيئة المعالجة والوسائط...');
    setExportError(null);
    setCompletedBlob(null);
    setElapsedSeconds(0);
    setEstimatedRemainingSeconds(null);
    setIsExporting(true);

    const startTime = Date.now();
    timerRef.current = setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startTime) / 1000));
    }, 1000);

    try {
      // Resolve Settings & Aspect Ratio Preset (Guarantees 9:16 export is never silently overridden to 16:9)
      const detectedRatio = (state as any).aiMetadata?.aspectRatio || (project as any)?.aspectRatio;
      let effectivePresetId = activePresetId;
      if (detectedRatio === '9:16' && effectivePresetId === 'youtube') {
        effectivePresetId = 'tiktok';
      } else if (detectedRatio === '1:1' && effectivePresetId === 'youtube') {
        effectivePresetId = 'square';
      }

      const currentPreset =
        ASPECT_RATIO_PRESETS.find((p) => p.id === effectivePresetId) ||
        ASPECT_RATIO_PRESETS[0];
      const ratio = currentPreset.ratio;
      const editorW = currentPreset.width;

      const { width, height } = resolveExportDimensions(
        settings.resolution,
        nativeDimensions,
        ratio,
      );

      const targetFps = settings.fps || 30;

      const activeLayers = layersStateRef.current || [];
      const audioLayers = activeLayers.filter((l) => l.type === "audio");
      const visualLayers = activeLayers.filter((l) => l.type !== "audio");

      const findParentLayer = (item: any, isAudioTrackItem: boolean) => {
        if (item.layerId) {
          const byId = activeLayers.find((l) => l.id === item.layerId);
          if (byId) return byId;
        }
        const idx = Number.isFinite(item.layerIndex) ? item.layerIndex : 0;
        return isAudioTrackItem
          ? audioLayers[idx] || audioLayers.find((l) => l.order === idx)
          : visualLayers.find((l) => l.order === idx);
      };

      const isParentTrackVisible = (item: any, isAudioTrackItem: boolean): boolean => {
        const parentLayer = findParentLayer(item, isAudioTrackItem);
        if (!parentLayer) return true;
        return parentLayer.isVisible !== false && (parentLayer as any).isHidden !== true;
      };

      const isParentTrackMuted = (item: any, isAudioTrackItem: boolean): boolean => {
        const parentLayer = findParentLayer(item, isAudioTrackItem);
        if (!parentLayer) return false;
        return (parentLayer as any).isMuted === true;
      };

      // Resolve brand identity and enforce strict brand consistency guard before export
      const detectedBrief = (state as any).aiMetadata?.generationPrompt || projectTitle || (project as any)?.name || '';
      const resolvedBrand = BrandIdentityResolver.resolve({
        creativeBrief: detectedBrief,
        brandAssets: (project as any)?.brandAssets,
      });
      const sanitizedExportItems = BrandConsistencyGuard.sanitizeTimelineItems(videoTrackItems, resolvedBrand);

      // Prepare Visual Items for Export (Scale + Layer Order + Visibility + Parent Track Mute)
      const visualItemsForExport = buildVisualItemsForExport(
        sanitizedExportItems,
        activeLayers,
      )
        .filter((i) => (i as any).hidden !== true && isParentTrackVisible(i, false))
        .map((i) =>
          isParentTrackMuted(i, false)
            ? { ...i, isMuted: true, volume: 0 }
            : i
        );

      // Prepare Placed & Enabled Audio Items for Export (Identical for WebCodecs and FFmpeg; excludes unplaced state.cards)
      const enabledAudioItemsForExport = sanitizedExportItems.filter((i) => {
        const isAudioType =
          i.type === "music" ||
          i.type === "audio" ||
          i.type === "voice" ||
          i.type === "sfx";
        if (!isAudioType) return false;
        if (i.visible === false || (i as any).hidden === true) return false;
        if (!isParentTrackVisible(i, true) || isParentTrackMuted(i, true)) return false;
        if (i.isMuted || (i.volume ?? 1) <= 0) return false;
        if ((i.duration ?? 0) <= 0) return false;

        const candidateUrl =
          i.audioUrl ||
          i.url ||
          (typeof i.content === "string" ? i.content : "");
        return Boolean(candidateUrl && isActualMediaUrl(candidateUrl));
      });

      // 1. Probe GPU Hardware Acceleration (WebCodecs + WebGPU)
      const { ExportAccelerationDetector } = await import("@/lib/composition/acceleration-detector");
      const capabilities = await ExportAccelerationDetector.detectCapabilities();
      console.log("[Export] Detected Acceleration Capabilities:", capabilities);

      const hasHardwareEncoder =
        capabilities.hasWebCodecs &&
        typeof (window as any).VideoEncoder !== "undefined";

      if (hasHardwareEncoder) {
        console.log("[Export] Selecting GPU-Accelerated Pipeline (WebCodecs + Canvas 2D Compositor + Mediabunny)...");
        setExportStageMessage(`جارٍ التجهيز للمعالجة الفائقة (${settings.resolution})...`);

        const { TimelineNormalizer } = await import("@/lib/composition/normalizer");
        const { auditCompositionForGpuExport } = await import("@/lib/composition/export-guardrail");
        const { WebCodecsAcceleratedExporter } = await import("@/lib/composition/webcodecs-exporter");

        const allItemsForComposition = [
          ...visualItemsForExport,
          ...enabledAudioItemsForExport,
        ];

        const composition = TimelineNormalizer.normalize({
          projectId: project?.id || "studio-project",
          projectName: projectTitle,
          timelineItems: allItemsForComposition,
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

            const exportResult = await WebCodecsAcceleratedExporter.exportComposition(composition, {
              settings: {
                width,
                height,
                fps: targetFps,
                format: "mp4",
                videoCodec: settings.videoCodec,
                audioBitrate: settings.audioBitrate,
              },
              enableProfiling: isGpuProfileRequested,
              onProgress: (ev) => {
                const pct = Math.min(100, Math.max(0, Math.round(ev.progressFraction * 100)));
                setExportProgress(pct);

                let stageLabel = 'جارٍ تصدير الفيديو...';
                if (ev.stage === 'VALIDATING' || ev.stage === 'RESOLVING_ASSETS' || ev.stage === 'PREPARING_PLANS' || ev.stage === 'CONFIGURING') {
                  stageLabel = 'جارٍ تجهيز الإطارات والوسائط...';
                } else if (ev.stage === 'RENDERING_FRAMES') {
                  stageLabel = ev.totalFrames > 0
                    ? `جارٍ معالجة الإطارات (${ev.currentFrame || 0} من ${ev.totalFrames})`
                    : 'جارٍ معالجة إطارات الفيديو...';
                } else if (ev.stage === 'ENCODING') {
                  stageLabel = 'جارٍ ترميز ومعالجة تدفق الفيديو...';
                } else if (ev.stage === 'VERIFYING_OUTPUT' || ev.stage === 'COMMITTING') {
                  stageLabel = 'جارٍ تجميع ملف الفيديو والصوت...';
                } else if (ev.message) {
                  stageLabel = ev.message;
                }
                setExportStageMessage(stageLabel);

                if (typeof ev.estimatedRemainingMs === 'number' && ev.estimatedRemainingMs > 0) {
                  setEstimatedRemainingSeconds(Math.max(0, Math.round(ev.estimatedRemainingMs / 1000)));
                } else if (ev.progressFraction > 0.05) {
                  const elapsedNow = (Date.now() - startTime) / 1000;
                  const estTotal = elapsedNow / ev.progressFraction;
                  const rem = Math.max(0, Math.round(estTotal - elapsedNow));
                  setEstimatedRemainingSeconds(rem);
                }
              },
            });

            const fileName = `${projectTitle || "video"}_${settings.resolution}.mp4`;
            setCompletedBlob(exportResult.outputBlob);
            setCompletedFileName(fileName);
            setExportProgress(100);
            setExportStage('completed');
            setExportStageMessage('تم تصدير الفيديو بنجاح');

            // Trigger download
            downloadBlob(exportResult.outputBlob, fileName);
            toast.success("تم تصدير الفيديو بنجاح!");
            return;
          } catch (gpuError: any) {
            console.error("[Export] WebCodecs GPU export encountered runtime error, falling back to FFmpeg WASM:", gpuError);
          }
        }
      }

      // 2. Fallback to CPU FFmpeg WASM if WebCodecs is not available or unsupported
      console.warn("[Export] Falling back to CPU FFmpeg WASM pipeline.");
      setExportStageMessage(`جارٍ المعالجة الاحتياطية (${settings.resolution})...`);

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
          toast.error("New version detected! Reloading...");
          setTimeout(() => window.location.reload(), 500);
          return;
        }
        throw err;
      }

      const allAudioItems = enabledAudioItemsForExport;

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
            const pct = Math.min(100, Math.max(0, Math.round(p)));
            setExportProgress(pct);
            if (pct < 85) {
              setExportStageMessage(`جارٍ معالجة الإطارات ... ${pct}%`);
            } else {
              setExportStageMessage('جارٍ تجميع ملف الفيديو النهائي...');
            }
            if (pct > 5) {
              const elapsedNow = (Date.now() - startTime) / 1000;
              const estTotal = elapsedNow / (pct / 100);
              const rem = Math.max(0, Math.round(estTotal - elapsedNow));
              setEstimatedRemainingSeconds(rem);
            }
          },
        },
      );

      const fileName = `${projectTitle || "video"}_${settings.resolution}.mp4`;
      setCompletedBlob(blob);
      setCompletedFileName(fileName);
      setExportProgress(100);
      setExportStage('completed');
      setExportStageMessage('تم تصدير الفيديو بنجاح');

      downloadBlob(blob, fileName);
      toast.success("تم تصدير الفيديو بنجاح!");
    } catch (error: any) {
      console.error("[Export] Export Error:", error);
      setExportStage('failed');
      setExportError(error?.message || "حدث خطأ أثناء معالجة وتصدير الفيديو");
      toast.error(`فشل التصدير: ${error?.message || "خطأ غير معروف"}`);
    } finally {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setIsExporting(false);
    }
  };

  return {
    handleExportClick,
    confirmExport,
    resetExportState,
    exportStage,
    exportProgress,
    exportStageMessage,
    exportError,
    completedBlob,
    completedFileName,
    elapsedSeconds,
    estimatedRemainingSeconds,
    appliedExportSettings,
    primaryMediaUrl,
    projectDuration,
  };
}

export type ExportActions = ReturnType<typeof useExportActions>;
