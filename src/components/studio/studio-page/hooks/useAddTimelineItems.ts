import { useCallback } from "react";
import { TimelineLayer, TimelineItem, ASPECT_RATIO_PRESETS } from "@/lib/types";
import { v4 as uuidv4 } from "uuid";
import toast from "react-hot-toast";
import { MAX_TIMELINE_DURATION } from "@/lib/constants";
import { buildSubtitleSegments } from "@/lib/subtitleSegmentation";
import type { StudioState } from "./useStudioState";
import type { EditorHistory } from "./useEditorHistory";

/**
 * Adds new clips to the timeline: text, voice, image/video assets, transcript videos and generated subtitles.
 */
export function useAddTimelineItems(
  state: StudioState,
  history: EditorHistory,
) {
  const {
    cards,
    videoTrackItems,
    setVideoTrackItems,
    activePresetId,
    setManualLayerCount,
    manualLayerCount,
    setLayersState,
    layersState,
    currentTime,
    setSelectedItemIds,
    transcriptVideoStartRef,
  } = state;
  const { recordHistory } = history;

  const resolveTargetLayer = useCallback(
    (itemType: "visual" | "audio" | "text", layers: TimelineLayer[]) => {
      const matchingLayers = layers.filter((l) => l.type === itemType);
      if (matchingLayers.length > 0) {
        const target = matchingLayers.sort((a, b) => a.order - b.order).at(-1);
        return { layerId: target!.id, layerIndex: target!.order };
      }
      const maxOrder = layers.reduce((max, l) => Math.max(max, l.order), 0);
      const newOrder = layers.length > 0 ? maxOrder + 1 : 0;
      const newLayerId = `${itemType}-layer-${newOrder}-${uuidv4().slice(0, 5)}`;
      const autoName =
        itemType === "text"
          ? "Subtitles"
          : itemType === "audio"
            ? `Audio ${newOrder + 1}`
            : `Layer ${newOrder + 1}`;
      setLayersState((prev) => [
        ...prev,
        {
          id: newLayerId,
          name: autoName,
          order: newOrder,
          isVisible: true,
          isLocked: false,
          type: itemType,
          clips: [],
        },
      ]);
      setManualLayerCount((prev) => Math.max(prev, newOrder + 1));
      return { layerId: newLayerId, layerIndex: newOrder };
    },
    [],
  );

  const handleAddText = useCallback(
    (
      type: "heading" | "subheading" | "body" | string,
      customStyle?: any,
      customContent?: string,
    ) => {
      let textContent = customContent || "New Text";
      let style = customStyle || {
        fontSize: 24,
        fontWeight: "normal",
        color: "#ffffff",
        backgroundColor: "transparent",
        textAlign: "center",
      };

      if (!customStyle) {
        if (type === "heading") {
          textContent = "Heading";
          style = {
            ...style,
            fontSize: 48,
            fontWeight: "bold",
            color: "#ffffff",
          };
        } else if (type === "subheading") {
          textContent = "Subheading";
          style = {
            ...style,
            fontSize: 32,
            fontWeight: "bold",
            color: "#e0e0e0",
          };
        } else if (type === "body") {
          textContent = "Body Text";
          style = { ...style, fontSize: 24, color: "#cccccc" };
        }
      }

      const { layerId, layerIndex } = resolveTargetLayer("text", layersState);

      const newItem: TimelineItem = {
        id: uuidv4(),
        type: "text",
        start: currentTime, // Add at current playhead
        duration: 3,
        content: textContent,
        textStyle: {
          xPosition: 50,
          yPosition: 50,
          ...style,
        } as any,
        transform: {
          x: 50,
          y: 50,
          scale: 1,
          rotation: 0,
        },
        layerId,
        layerIndex,
      };

      setVideoTrackItems((prev) => {
        const next = [...prev, newItem];
        recordHistory(undefined, next); // Use ref for cards, pass new items
        return next;
      });
      toast.success(`Text added`);
    },
    [
      currentTime,
      manualLayerCount,
      recordHistory,
      layersState,
      resolveTargetLayer,
    ],
  );

  const handleAddVoice = useCallback(
    (assetData: {
      assetId: string;
      generationId: string;
      url: string;
      text: string;
      duration: number;
      voiceName?: string;
    }) => {
      // [LIMIT] Check against MAX_TIMELINE_DURATION
      if (currentTime + assetData.duration > MAX_TIMELINE_DURATION) {
        toast.error(
          `Cannot add voice here. It would exceed ${MAX_TIMELINE_DURATION}s.`,
        );
        return;
      }

      const { layerId, layerIndex } = resolveTargetLayer("audio", layersState);

      const newItem: TimelineItem = {
        id: uuidv4(),
        type: "voice",
        start: currentTime,
        duration: assetData.duration,
        content: assetData.text || assetData.voiceName || "Voice",
        audioUrl: assetData.url,
        generationId: assetData.generationId,
        layerId,
        layerIndex,
        isDurationResolved: true,
        sourceDuration: assetData.duration,
      };

      setVideoTrackItems((prev) => {
        const next = [...prev, newItem];
        recordHistory(undefined, next);
        return next;
      });
      toast.success(`Voice added to timeline`);
    },
    [currentTime, layersState, recordHistory, resolveTargetLayer],
  );

  const handleAddAudio = useCallback(
    (assetData: {
      assetId?: string;
      generationId?: string;
      url: string;
      name?: string;
      text?: string;
      duration: number;
      voiceName?: string;
    }) => {
      const dur = assetData.duration > 0 ? assetData.duration : 5;
      if (currentTime + dur > MAX_TIMELINE_DURATION) {
        toast.error(
          `Cannot add audio here. It would exceed ${MAX_TIMELINE_DURATION}s.`,
        );
        return;
      }

      const clipName =
        assetData.name ||
        assetData.text ||
        assetData.voiceName ||
        "Audio Effect";

      setVideoTrackItems((prev) => {
        // Find existing audio/music items
        const musicItems = prev.filter(
          (i) => i.type === "music" || i.type === "audio",
        );

        // Smart non-collision track allocation:
        // Find first available audio layerIndex (0, 1, 2...) where [currentTime, currentTime + dur] doesn't collide
        let targetLayerIndex = 0;
        while (true) {
          const hasCollision = musicItems.some((item) => {
            const itemLayer = item.layerIndex ?? 0;
            if (itemLayer !== targetLayerIndex) return false;
            const itemStart = item.start;
            const itemEnd = item.start + (item.duration || 1);
            const newStart = currentTime;
            const newEnd = currentTime + dur;
            // Check overlap
            return newStart < itemEnd && newEnd > itemStart;
          });

          if (!hasCollision) {
            break;
          }
          targetLayerIndex++;
        }

        const newItem: TimelineItem = {
          id: uuidv4(),
          type: "music",
          start: currentTime,
          duration: dur,
          content: clipName,
          audioUrl: assetData.url,
          url: assetData.url,
          volume: 1,
          layerIndex: targetLayerIndex,
          isDurationResolved: true,
          sourceDuration: dur,
        };

        const next = [...prev, newItem];
        recordHistory(undefined, next);
        return next;
      });

      toast.success(`تمت إضافة "${clipName}" إلى التيم لاين`);
    },
    [currentTime, recordHistory, setVideoTrackItems],
  );

  const handleAddAsset = useCallback(
    (file: { url: string; width?: number; height?: number; type: string }) => {
      const ASSET_W = file.width || 1000;
      const ASSET_H = file.height || 1000;

      const CANVAS_W =
        ASPECT_RATIO_PRESETS.find((p) => p.id === activePresetId)?.width ||
        1920;
      const CANVAS_H =
        ASPECT_RATIO_PRESETS.find((p) => p.id === activePresetId)?.height ||
        1080;

      const scaleX = (CANVAS_W * 0.8) / ASSET_W;
      const scaleY = (CANVAS_H * 0.8) / ASSET_H;
      let autoFitScale = Math.min(scaleX, scaleY);
      if (autoFitScale > 1) autoFitScale = 1;

      const isVideo = file.type?.startsWith("video/");
      const assetType = isVideo ? "video" : "image";
      const defaultDur = isVideo ? 10 : 5;

      // [LIMIT] Check against MAX_TIMELINE_DURATION
      if (currentTime + defaultDur > MAX_TIMELINE_DURATION) {
        toast.error(
          `Cannot add asset here. It would exceed ${MAX_TIMELINE_DURATION}s.`,
        );
        return;
      }

      const newItemId = uuidv4();

      setVideoTrackItems((prev) => {
        const itemType =
          assetType === "video" || assetType === "image" ? "visual" : "audio";
        const { layerId, layerIndex } = resolveTargetLayer(
          itemType,
          layersState,
        );

        const newItem: TimelineItem = {
          id: newItemId,
          type: assetType, // Dynamic Type
          start: currentTime,
          duration: defaultDur, // Default video duration longer
          content: file.url,
          url: file.url, // Explicitly provide URL for PreviewPlayer
          transform: {
            x: 50,
            y: 50,
            scale: autoFitScale,
            rotation: 0,
            width: ASSET_W,
            height: ASSET_H,
          },
          opacity: 1,
          visible: true,
          layerId,
          layerIndex,
          // Video specific props
          sourceDuration: isVideo ? defaultDur : undefined,
          volume: isVideo ? 1 : undefined,
        };

        const next = [...prev, newItem];
        recordHistory(undefined, next);
        return next;
      });
      setSelectedItemIds([newItemId]);
      toast.success(
        isVideo ? "Video added to timeline" : "Image added to timeline",
      );
    },
    [
      currentTime,
      manualLayerCount,
      cards,
      recordHistory,
      layersState,
      resolveTargetLayer,
    ],
  );

  // Handler for TranscriptPanel: add video to timeline
  const handleAddTranscriptVideo = useCallback(
    (file: { url: string; type: string; duration?: number }) => {
      // External transcript API videos are at uploads/ prefix in S3 - outside our Wasabi credentials scope.
      // Add directly to timeline using the public URL (no asset-proxy needed).
      setVideoTrackItems((prev) => {
        // Deduplication: check if video already exists on the timeline
        const existingVideo = prev.find(
          (item) =>
            item.url === file.url ||
            item.content === file.url ||
            ((file as any).assetId &&
              (item as any).assetId === (file as any).assetId) ||
            ((file as any).uploadId && item.id === (file as any).uploadId),
        );

        if (existingVideo) {
          // Only set the start time reference so subtitles map correctly to existing video
          transcriptVideoStartRef.current = existingVideo.start;
          return prev;
        }

        const { layerId, layerIndex } = resolveTargetLayer(
          "visual",
          layersState,
        );

        const duration = file.duration || 10;
        const videoStart = currentTime; // capture current position for subtitle sync
        transcriptVideoStartRef.current = videoStart;

        const newItem: TimelineItem = {
          id: uuidv4(),
          type: "video",
          start: videoStart,
          duration,
          content: file.url,
          url: file.url, // use direct public URL, not proxied
          transform: {
            x: 50,
            y: 50,
            scale: 1,
            rotation: 0,
            width: 1920,
            height: 1080,
          },
          opacity: 1,
          visible: true,
          layerId,
          layerIndex,
          sourceDuration: duration,
          volume: 1,
        };

        const next = [...prev, newItem];
        recordHistory(undefined, next);
        return next;
      });
      // NOTE: Toast is shown by TranscriptPanel's own toast flow — no duplicate needed here
    },
    [
      currentTime,
      manualLayerCount,
      recordHistory,
      layersState,
      resolveTargetLayer,
    ],
  );

  // Handler for TranscriptPanel: inject transcript segments as subtitle text items
  const handleAddSubtitles = useCallback(
    (
      segments: { text: string; start: number; end: number; words?: any[] }[],
    ) => {
      if (!segments.length) return;

      let offset = transcriptVideoStartRef.current;
      if (!offset) {
        const mainVideo = videoTrackItems.find((i: TimelineItem) => i.type === 'video');
        if (mainVideo) offset = mainVideo.start;
      }

      const subtitleChunks = buildSubtitleSegments(segments, {
        minWordsPerSegment: 4,
        maxWordsPerSegment: 8,
        maxPauseSec: 0.55,
        maxCharsPerLine: 32,
      });

      if (!subtitleChunks.length) {
        toast.error('لم يتم العثور على مقاطع صالحة لإدراجها في التايم لاين');
        return;
      }

      setVideoTrackItems((prev) => {
        // Find existing subtitle text layer if one exists, otherwise place right above highest layer
        const existingSubtitleItem = prev.find(item => 
          item.type === 'text' && (item.layerId?.includes('subtitle') || item.layerIndex === 1)
        );
        
        let subtitleLayer: number;
        if (existingSubtitleItem && Number.isFinite(existingSubtitleItem.layerIndex)) {
          subtitleLayer = existingSubtitleItem.layerIndex!;
        } else {
          const maxExistingLayer = prev.reduce((max, item) => {
            const li = Number.isFinite(item.layerIndex) ? (item.layerIndex as number) : 0;
            return Math.max(max, li);
          }, 0);
          subtitleLayer = maxExistingLayer > 0 ? maxExistingLayer + 1 : 1;
        }

        const subtitleLayerId = `subtitle-layer-${subtitleLayer}`;

        // Clean out any previous subtitle items from this layer so we replace with the fresh corrected text
        const cleanedPrev = prev.filter(item => 
          !(item.type === 'text' && (item.layerIndex === subtitleLayer || item.layerId === subtitleLayerId))
        );

        // Register the layer in layersState so the Timeline row always exists
        setLayersState((layers) => {
          const alreadyExists = layers.some((l) => l.order === subtitleLayer);
          if (alreadyExists) return layers;
          return [
            ...layers,
            {
              id: subtitleLayerId,
              name: `Subtitles`,
              order: subtitleLayer,
              isVisible: true,
              isLocked: false,
              type: "text" as const,
              clips: [],
            },
          ];
        });

        // Bump manualLayerCount so the Timeline always renders this row
        setManualLayerCount((prevCount) => Math.max(prevCount, subtitleLayer + 1));

        const subtitleItems: TimelineItem[] = subtitleChunks.map((seg) => ({
          id: uuidv4(),
          type: "text" as const,
          start: offset + seg.start,
          duration: Math.max(0.5, seg.end - seg.start),
          content: seg.lines.join("\n"),
          url: "",
          layerId: subtitleLayerId,
          transform: {
            x: 50,
            y: 82,
            scale: 1,
            rotation: 0,
            width: 900,
            height: 80,
          },
          opacity: 1,
          visible: true,
          layerIndex: subtitleLayer,
          words: seg.words,
          textStyle: {
            xPosition: 50,
            yPosition: 82,
            fontSize: 22,
            fontFamily: "Cairo",
            color: "#FFFFFF",
            direction: seg.direction,
            textAlign: "center",
            fontWeight: "bold",
            lineHeight: 1.25,
            textShadow: {
              enabled: true,
              color: "rgba(0,0,0,0.8)",
              blur: 6,
              x: 0,
              y: 2,
            },
            backgroundColor: "#000000",
            backgroundOpacity: 0.5,
            words: seg.words,
          },
        }));

        const next = [...cleanedPrev, ...subtitleItems];
        recordHistory(undefined, next);
        return next;
      });

      toast.success(
        `تم إدراج ${subtitleChunks.length} مقطع كابشن مصحح في التايم لاين بنجاح! 🎉`,
      );
    },
    [recordHistory],
  );

  /**
   * AI Director: insert a persisted stock clip (Pixabay -> Wasabi) at the exact
   * time/placement the AI suggested. The clip is placed on a visual layer that sits
   * directly ABOVE the main video and does not collide in time with other clips.
   * If no such layer exists, a dedicated "AI B-Roll" layer is inserted right above the
   * main video, and higher layers (e.g. subtitles) are shifted up so they stay on top.
   */
  const handleInsertAIStockClip = useCallback(
    (clip: {
      url: string;
      mediaType: "image" | "video" | "audio";
      start: number;
      duration: number;
      name?: string;
      transform?: NonNullable<TimelineItem["transform"]> & { fit?: string };
      fit?: string;
      sourceDuration?: number;
      assetId?: string | null;
      volume?: number;
      meta?: Record<string, any>;
    }): string | null => {
      const start = Math.max(0, Number(clip.start) || 0);
      const duration = Math.max(0.1, Number(clip.duration) || 4);
      if (start + duration > MAX_TIMELINE_DURATION) {
        toast.error(`Cannot add clip here. It would exceed ${MAX_TIMELINE_DURATION}s.`);
        return null;
      }

      const newItemId = uuidv4();
      const end = start + duration;

      // Handle Audio SFX insertion separately from Visual B-Roll
      if (clip.mediaType === "audio") {
        setVideoTrackItems((prev) => {
          const { layerId, layerIndex } = resolveTargetLayer("audio", layersState);

          const newItem: TimelineItem = {
            id: newItemId,
            type: "audio",
            start,
            duration,
            content: clip.name || "Sound Effect",
            url: clip.url,
            audioUrl: clip.url,
            layerId,
            layerIndex,
            volume: typeof clip.volume === "number" ? clip.volume : 0.25,
            sourceDuration: clip.sourceDuration || duration,
            isDurationResolved: true,
            visible: true,
            ...({
              name: clip.name || "Sound Effect",
              assetId: clip.assetId || undefined,
              aiGenerated: true,
              aiMeta: clip.meta,
            } as any),
          };

          const next = [...prev, newItem];
          recordHistory(undefined, next);
          return next;
        });

        setSelectedItemIds([newItemId]);
        return newItemId;
      }

      setVideoTrackItems((prev) => {
        // 1. Determine the main video layer order (bottom-most video/scene clip)
        const mainVideoOrders = prev
          .filter((i) => i.type === "video" || i.type === "scene")
          .map((i) => i.layerIndex ?? 0);
        const mainOrder = mainVideoOrders.length > 0 ? Math.min(...mainVideoOrders) : -1;

        const overlaps = (layerId: string, order: number) =>
          prev.some((i) => {
            const onLayer = i.layerId ? i.layerId === layerId : (i.layerIndex ?? 0) === order;
            if (!onLayer) return false;
            const iStart = i.start ?? 0;
            const iEnd = iStart + (i.duration ?? 0);
            return start < iEnd && end > iStart;
          });

        // 2. Try an existing visual layer above the main video with a free time slot
        const freeLayer = [...layersState]
          .filter((l) => l.type === "visual" && l.order > mainOrder && !l.isLocked)
          .sort((a, b) => a.order - b.order)
          .find((l) => !overlaps(l.id, l.order));

        let layerId: string;
        let layerIndex: number;
        let baseItems = prev;

        if (freeLayer) {
          layerId = freeLayer.id;
          layerIndex = freeLayer.order;
        } else {
          // 3. Insert a dedicated B-roll layer directly above the main video
          const insertOrder = mainOrder + 1;
          layerId = `visual-layer-ai-broll-${uuidv4().slice(0, 6)}`;
          layerIndex = insertOrder;

          const shiftedIds = new Set(
            layersState.filter((l) => l.order >= insertOrder).map((l) => l.id),
          );
          setLayersState((prevLayers) => [
            ...prevLayers.map((l) =>
              l.order >= insertOrder ? { ...l, order: l.order + 1 } : l,
            ),
            {
              id: layerId,
              name: "AI B-Roll",
              order: insertOrder,
              isVisible: true,
              isLocked: false,
              type: "visual",
              clips: [],
            },
          ]);
          setManualLayerCount((c) => Math.max(c + 1, layersState.length + 1));

          baseItems = prev.map((i) => {
            const shouldShift = i.layerId
              ? shiftedIds.has(i.layerId)
              : (i.layerIndex ?? 0) >= insertOrder;
            return shouldShift ? { ...i, layerIndex: (i.layerIndex ?? 0) + 1 } : i;
          });
        }

        const isVideo = clip.mediaType === "video";
        const newItem: TimelineItem = {
          id: newItemId,
          type: clip.mediaType,
          start,
          duration,
          content: clip.url,
          url: clip.url,
          transform: clip.transform ? { ...clip.transform } : { x: 50, y: 50, scale: 1, rotation: 0 },
          opacity: 1,
          layerId,
          layerIndex,
          sourceDuration: isVideo ? (clip.sourceDuration || duration) : undefined,
          isDurationResolved: isVideo ? !!clip.sourceDuration : undefined,
          volume: isVideo ? 0 : undefined,
          isMuted: isVideo ? true : undefined,
          ...({
            name: clip.name,
            fit: clip.fit || clip.transform?.fit,
            visible: true,
            assetId: clip.assetId || undefined,
            aiGenerated: true,
            aiMeta: clip.meta,
          } as any),
        };

        const next = [...baseItems, newItem];
        recordHistory(undefined, next);
        return next;
      });

      setSelectedItemIds([newItemId]);
      return newItemId;
    },
    [layersState, recordHistory, resolveTargetLayer],
  );

  /** Removes an AI-inserted clip from the timeline (used by AI Director Undo). */
  const handleRemoveAIClip = useCallback(
    (itemId: string) => {
      setVideoTrackItems((prev) => {
        if (!prev.some((i) => i.id === itemId)) return prev;
        const next = prev.filter((i) => i.id !== itemId);
        recordHistory(undefined, next);
        return next;
      });
      setSelectedItemIds((ids) => ids.filter((id) => id !== itemId));
    },
    [recordHistory],
  );

  /** Inserts a generated Motion Graphics Scene into the visual track. */
  const handleAddMotionGraphicsScene = useCallback(
    (item: TimelineItem) => {
      const { layerId, layerIndex } = resolveTargetLayer("visual", layersState);
      const start = currentTime || 0;
      const duration = item.duration || 5.0;

      const preparedItem: TimelineItem = {
        ...item,
        id: item.id || uuidv4(),
        layerId,
        layerIndex,
        start,
        duration,
        type: 'scene',
      };

      setVideoTrackItems((prev) => {
        const next = [...prev, preparedItem];
        recordHistory(undefined, next);
        return next;
      });

      setSelectedItemIds([preparedItem.id]);
      toast.success("تمت إضافة مشهد الموشن جرافيك للتايم لاين");
      return preparedItem.id;
    },
    [currentTime, layersState, recordHistory, resolveTargetLayer, setSelectedItemIds, setVideoTrackItems],
  );

  return {
    resolveTargetLayer,
    handleAddText,
    handleAddVoice,
    handleAddAudio,
    handleAddAsset,
    handleAddTranscriptVideo,
    handleAddSubtitles,
    handleInsertAIStockClip,
    handleRemoveAIClip,
    handleAddMotionGraphicsScene,
  };
}

export type AddTimelineItems = ReturnType<typeof useAddTimelineItems>;
