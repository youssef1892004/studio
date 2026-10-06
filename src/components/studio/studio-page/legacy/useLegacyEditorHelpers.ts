import { useState, useRef, useCallback, useMemo } from "react";
import { TEXT_PRESETS } from "@/lib/constants";
import type { StudioState } from "../hooks/useStudioState";

/**
 * LEGACY — kept on purpose, not wired into the page.
 * These members existed in the original StudioPageClient but nothing referenced them.
 * They are preserved (unchanged) for future use; delete this file once you are sure they are not needed.
 */
export function useLegacyEditorHelpers(state: StudioState) {
  const {
    cards,
    videoTrackItems,
    setVideoTrackItems,
    fileInputRef,
    setIsSidebarOpen,
    isSidebarOpen,
    setIsResizingTimeline,
    activeCardId,
    setActiveCardId,
    isPlaying,
    currentTime,
    setSelectedItemIds,
    activeVideoId,
  } = state;

  const [exportSettings, setExportSettings] = useState({
    resolution: "720p",
    fps: 30,
  }); // Moved to Modal logic

  // [Optim] Warmup FFmpeg on hover
  const hasWarmedUp = useRef(false);

  const warmupExportEngine = useCallback(() => {
    if (hasWarmedUp.current) return;
    hasWarmedUp.current = true;

    // Preload FFmpeg WASM on mount to avoid first-export delay
    import("@/lib/ffmpeg")
      .then((m) => {
        console.log("[Studio] Warming up FFmpeg engine...");
        return m.getFFmpeg();
      })
      .catch((err) => {
        console.error("[Studio] FFmpeg warmup failed:", err);
        // If chunk load error (version mismatch), we should probably reload
        if (
          err.name === "ChunkLoadError" ||
          err.message?.includes("Loading chunk")
        ) {
          console.warn(
            "[Studio] Chunk load error during warmup. Reloading to sync version...",
          );
          window.location.reload();
        } else {
          // Reset on failure so export can retry
          import("@/lib/ffmpeg").then((m) => m.resetFFmpeg()).catch(() => {});
          hasWarmedUp.current = false; // Allow retry
        }
      });
  }, []);

  const activeVisualLayers = useMemo(() => {
    const layers = videoTrackItems
      .filter(
        (item) =>
          (item.type === "video" ||
            item.type === "image" ||
            item.type === "scene") &&
          currentTime >= item.start &&
          currentTime < item.start + item.duration &&
          (item.visible ?? true),
      )
      .sort((a, b) => {
        // [Fix] Strictly adhere to layer index first
        const layerA = a.layerIndex ?? 0;
        const layerB = b.layerIndex ?? 0;
        if (layerA !== layerB) return layerA - layerB;

        // Secondary: Type Priority
        const typePriority = (type: string) => {
          switch (type) {
            case "text":
              return 100;
            case "image":
              return 50;
            case "video":
              return 10;
            default:
              return 0;
          }
        };
        return typePriority(a.type) - typePriority(b.type);
      });

    // Strict Fallback: If no layers are playing, showcase the selected item
    if (layers.length === 0 && activeVideoId && !isPlaying) {
      const selected = videoTrackItems.find((i) => i.id === activeVideoId);
      if (
        selected &&
        (selected.type === "video" ||
          selected.type === "image" ||
          selected.type === "scene")
      ) {
        return [selected];
      }
    }
    return layers;
  }, [videoTrackItems, currentTime, activeVideoId, isPlaying]);

  const currentMenuVolume = useMemo(() => {
    if (activeVideoId)
      return videoTrackItems.find((i) => i.id === activeVideoId)?.volume ?? 1;
    if (activeCardId)
      return cards.find((c) => c.id === activeCardId)?.volume ?? 1;
    return 1;
  }, [activeVideoId, activeCardId, videoTrackItems, cards]);

  const handleStartResizeTimeline = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizingTimeline(true);
  }, []);

  const handleVideoSelect = (id: string) => {
    setSelectedItemIds([id]);
    setActiveCardId(null);
  };

  const handleCanvasClick = (e: React.MouseEvent) => {
    // If clicked on canvas background (not on an item)
    // We rely on bubbling being stopped by items.
    // But if we click on "EditorCanvas" wrapper...
    // For now, if this triggers, we deselect.
    setSelectedItemIds([]); // Deselect video
    setActiveCardId(null);
  };

  const toggleSidebar = () => {
    setIsSidebarOpen(!isSidebarOpen);
  };

  // Phase 4: Text Logic
  // --------------------------------------------------------------------------------
  const selectedTextItem = useMemo(() => {
    if (!activeVideoId) return null;
    return (
      videoTrackItems.find(
        (i) => i.id === activeVideoId && i.type === "text",
      ) || null
    );
  }, [activeVideoId, videoTrackItems]);

  const handleApplyPreset = useCallback(
    (presetKey: string) => {
      if (!activeVideoId) return;
      const preset = TEXT_PRESETS[presetKey as keyof typeof TEXT_PRESETS];
      if (!preset) return;

      setVideoTrackItems((prev) =>
        prev.map((item) => {
          if (item.id === activeVideoId && item.type === "text") {
            return {
              ...item,
              textStyle: {
                ...item.textStyle,
                ...preset.textStyle,
              },
              transform: {
                ...item.transform,
                x: preset.layout.x,
                y: preset.layout.y,
                // Preserve scale/rotation
              } as any, // Cast to any to bypass strict type check for now if needed, or ensure type matches
            };
          }
          return item;
        }),
      );
    },
    [activeVideoId],
  );

  const handleUpdateTextStyle = useCallback(
    (newStyle: Partial<any>) => {
      if (!activeVideoId) return;
      setVideoTrackItems((prev) =>
        prev.map((item) => {
          if (item.id === activeVideoId && item.type === "text") {
            return {
              ...item,
              textStyle: {
                ...item.textStyle,
                ...newStyle,
              },
            };
          }
          return item;
        }),
      );
    },
    [activeVideoId],
  );

  // Fast Quick Upload Handlers (Phase 6)
  const handleQuickUpload = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  return {
    exportSettings,
    setExportSettings,
    hasWarmedUp,
    warmupExportEngine,
    activeVisualLayers,
    currentMenuVolume,
    handleStartResizeTimeline,
    handleVideoSelect,
    handleCanvasClick,
    toggleSidebar,
    selectedTextItem,
    handleApplyPreset,
    handleUpdateTextStyle,
    handleQuickUpload,
  };
}
