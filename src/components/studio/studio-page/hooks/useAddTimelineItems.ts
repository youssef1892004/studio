import { useCallback } from "react";
import { TimelineLayer, TimelineItem, ASPECT_RATIO_PRESETS } from "@/lib/types";
import { v4 as uuidv4 } from "uuid";
import toast from "react-hot-toast";
import { MAX_TIMELINE_DURATION } from "@/lib/constants";
import { buildSubtitleSegments } from "@/lib/subtitleSegmentation";
import { resolvePlayableMediaUrl } from "@/components/studio/preview/VideoLayerRenderer";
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
    manualLayerCountRef,
    setLayersState,
    layersState,
    layersStateRef,
    currentTime,
    setSelectedItemIds,
    transcriptVideoStartRef,
  } = state;
  const { recordHistory, handleVideoTrackUpdate } = history;

  const isAudioClipType = (t: string) =>
    t === "audio" || t === "voice" || t === "music" || t === "sfx";

  const resolveTargetLayer = useCallback(
    (
      itemType: "visual" | "audio" | "text",
      layers: TimelineLayer[],
      startTime: number = currentTime,
      duration: number = 5,
      itemsSnapshot: TimelineItem[] = videoTrackItems,
    ) => {
      const EPSILON = 0.005;
      const clipStart = Math.max(0, startTime || 0);
      const clipEnd = clipStart + Math.max(0.1, duration || 5);

      // --- 1. AUDIO TRACK ALLOCATION (Strictly isolated from Visual tracks) ---
      if (itemType === "audio") {
        const audioLayers = layers
          .filter((l) => l.type === "audio")
          .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        const audioItems = itemsSnapshot.filter((i) => isAudioClipType(i.type));

        // Reuse the first unlocked existing audio track with no overlapping clip in [clipStart, clipEnd]
        for (let aIdx = 0; aIdx < audioLayers.length; aIdx++) {
          const candidate = audioLayers[aIdx];
          if (candidate.isLocked) continue;

          const hasOverlap = audioItems.some((item) => {
            const onThisTrack = item.layerId
              ? item.layerId === candidate.id
              : (item.layerIndex ?? 0) === aIdx;
            if (!onThisTrack) return false;
            const iStart = item.start ?? 0;
            const iEnd = iStart + (item.duration || 0.1);
            return clipStart < iEnd - EPSILON && clipEnd > iStart + EPSILON;
          });

          if (!hasOverlap) {
            return { layerId: candidate.id, layerIndex: aIdx };
          }
        }

        // No existing audio track exists or all existing audio tracks collide at [clipStart, clipEnd]:
        // Create exactly ONE demand-based audio track at index = audioLayers.length (0 for A1, 1 for A2, ...)
        const newAudioOrder = audioLayers.length;
        const newLayerId = `audio-layer-${newAudioOrder}-${uuidv4().slice(0, 8)}`;
        const autoName = `Audio ${newAudioOrder + 1}`;

        setLayersState((prev) => {
          if (prev.some((l) => l.id === newLayerId)) return prev;
          const prevAudioCount = prev.filter((l) => l.type === "audio").length;
          const orderToUse = prevAudioCount;
          const next = [
            ...prev,
            {
              id: newLayerId,
              name: `Audio ${orderToUse + 1}`,
              order: orderToUse,
              isVisible: true,
              isLocked: false,
              type: "audio" as const,
              clips: [],
            },
          ];
          layersStateRef.current = next;
          return next;
        });
        // IMPORTANT: Never increment manualLayerCount (visual layer count) for an audio track!
        return { layerId: newLayerId, layerIndex: newAudioOrder };
      }

      // --- 2. VISUAL / TEXT TRACK ALLOCATION (Strictly isolated from Audio tracks) ---
      const visualLayers = layers
        .filter((l) => l.type !== "audio")
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      const visualItems = itemsSnapshot.filter((i) => !isAudioClipType(i.type));

      const hasVisualOverlapOnLayer = (layerId: string | undefined, vOrder: number) =>
        visualItems.some((item) => {
          const onThisLayer =
            layerId && item.layerId
              ? item.layerId === layerId
              : (item.layerIndex ?? 0) === vOrder;
          if (!onThisLayer) return false;
          const iStart = item.start ?? 0;
          const iEnd = iStart + (item.duration || 0.1);
          return clipStart < iEnd - EPSILON && clipEnd > iStart + EPSILON;
        });

      if (itemType === "text") {
        const textLayers = visualLayers.filter((l) => l.type === "text" && !l.isLocked);
        for (const tLayer of textLayers) {
          const vIdx = visualLayers.findIndex((l) => l.id === tLayer.id);
          const resolvedOrder = vIdx >= 0 ? vIdx : (tLayer.order ?? 0);
          if (!hasVisualOverlapOnLayer(tLayer.id, resolvedOrder)) {
            return { layerId: tLayer.id, layerIndex: resolvedOrder };
          }
        }
      } else {
        // itemType === "visual": check existing visual layers in order
        if (visualLayers.length === 0) {
          // Default V1 (order 0) may not be materialized in layersState yet
          const v0Id = `visual-layer-0-${uuidv4().slice(0, 8)}`;
          if (!hasVisualOverlapOnLayer(undefined, 0)) {
            setLayersState((prev) => {
              if (prev.some((l) => l.type !== "audio" && (l.order ?? 0) === 0)) {
                return prev;
              }
              const next = [
                ...prev,
                {
                  id: v0Id,
                  name: "Video 1",
                  order: 0,
                  isVisible: true,
                  isLocked: false,
                  type: "visual" as const,
                  clips: [],
                },
              ];
              layersStateRef.current = next;
              return next;
            });
            return { layerId: v0Id, layerIndex: 0 };
          }
        } else {
          for (let vIdx = 0; vIdx < visualLayers.length; vIdx++) {
            const candidate = visualLayers[vIdx];
            if (candidate.isLocked) continue;
            if (itemType === "visual" && candidate.type === "text") continue;
            const resolvedOrder = typeof candidate.order === "number" ? candidate.order : vIdx;
            if (!hasVisualOverlapOnLayer(candidate.id, resolvedOrder)) {
              return { layerId: candidate.id, layerIndex: resolvedOrder };
            }
          }
        }
      }

      // Create a new visual or text layer only when needed
      const maxVisualOrder =
        visualLayers.length > 0
          ? Math.max(...visualLayers.map((l) => l.order ?? 0))
          : visualItems.length > 0
            ? Math.max(...visualItems.map((i) => i.layerIndex ?? 0))
            : -1;
      const newOrder = maxVisualOrder + 1;
      const newLayerId = `${itemType}-layer-${newOrder}-${uuidv4().slice(0, 8)}`;
      const autoName =
        itemType === "text" ? "Subtitles" : `Video ${newOrder + 1}`;

      setLayersState((prev) => {
        const next: TimelineLayer[] = [...prev];
        // Materialize V1 (order 0) if we are creating order >= 1 and order 0 isn't in state yet
        if (
          newOrder >= 1 &&
          !next.some((l) => l.type !== "audio" && (l.order ?? 0) === 0)
        ) {
          next.push({
            id: `visual-layer-0-${uuidv4().slice(0, 8)}`,
            name: "Video 1",
            order: 0,
            isVisible: true,
            isLocked: false,
            type: "visual",
            clips: [],
          });
        }
        next.push({
          id: newLayerId,
          name: autoName,
          order: newOrder,
          isVisible: true,
          isLocked: false,
          type: itemType,
          clips: [],
        });
        layersStateRef.current = next;
        return next;
      });
      setManualLayerCount((prev) => {
        const nextCount = Math.max(prev, newOrder + 1);
        manualLayerCountRef.current = nextCount;
        return nextCount;
      });
      return { layerId: newLayerId, layerIndex: newOrder };
    },
    [currentTime, videoTrackItems, setLayersState, setManualLayerCount, layersStateRef, manualLayerCountRef],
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

      const { layerId, layerIndex } = resolveTargetLayer(
        "text",
        layersState,
        currentTime,
        3,
        videoTrackItems,
      );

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

      const { layerId, layerIndex } = resolveTargetLayer(
        "audio",
        layersState,
        currentTime,
        assetData.duration,
        videoTrackItems,
      );

      const newItemId = uuidv4();
      const newItem: TimelineItem = {
        id: newItemId,
        type: "voice",
        start: currentTime,
        duration: assetData.duration,
        content: assetData.text || assetData.voiceName || "Voice",
        audioUrl: assetData.url,
        url: assetData.url,
        generationId: assetData.generationId,
        volume: 1,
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
      setSelectedItemIds([newItemId]);
      toast.success(`تمت إضافة الصوت إلى التايم لاين`);
    },
    [currentTime, layersState, recordHistory, resolveTargetLayer, setSelectedItemIds, setVideoTrackItems, videoTrackItems],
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
        "Audio Track";

      const newItemId = uuidv4();

      setVideoTrackItems((prev) => {
        const { layerId, layerIndex } = resolveTargetLayer(
          "audio",
          layersState,
          currentTime,
          dur,
          prev,
        );

        const newItem: TimelineItem = {
          id: newItemId,
          type: "music",
          start: currentTime,
          duration: dur,
          content: clipName,
          audioUrl: assetData.url,
          url: assetData.url,
          volume: 1,
          layerId,
          layerIndex,
          isDurationResolved: assetData.duration > 0,
          sourceDuration: dur,
        };

        const next = [...prev, newItem];
        recordHistory(undefined, next);
        return next;
      });

      setSelectedItemIds([newItemId]);
      toast.success(`تمت إضافة "${clipName}" إلى التايم لاين`);
    },
    [currentTime, layersState, recordHistory, resolveTargetLayer, setSelectedItemIds, setVideoTrackItems],
  );

  const handleAddAsset = useCallback(
    (file: {
      url: string;
      name?: string;
      text?: string;
      width?: number;
      height?: number;
      duration?: number;
      type: string;
      assetId?: string;
      generationId?: string;
      localMediaId?: string;
      storageMode?: "local" | "cloud";
    }) => {
      const rawType = (file.type || "").toLowerCase();
      const isAudio =
        rawType === "audio" ||
        rawType === "voice" ||
        rawType === "music" ||
        rawType.startsWith("audio/");
      const isVideo =
        !isAudio &&
        (rawType === "video" ||
          rawType.startsWith("video/") ||
          /\.(mp4|webm|mov|mkv)(\?|$)/i.test(file.url));

      // --- AUDIO / VOICE ASSET ROUTING ---
      if (isAudio) {
        const hasKnownDuration =
          typeof file.duration === "number" &&
          Number.isFinite(file.duration) &&
          file.duration > 0;
        const initialDur = hasKnownDuration ? file.duration! : 5;

        if (currentTime + initialDur > MAX_TIMELINE_DURATION) {
          toast.error(
            `Cannot add audio here. It would exceed ${MAX_TIMELINE_DURATION}s.`,
          );
          return;
        }

        const newItemId = uuidv4();
        const clipLabel =
          file.name ||
          file.text ||
          decodeURIComponent(file.url.split("/").pop()?.split("?")[0] || "Audio");
        const clipType = rawType === "voice" ? "voice" : "audio";

        setVideoTrackItems((prev) => {
          const { layerId, layerIndex } = resolveTargetLayer(
            "audio",
            layersState,
            currentTime,
            initialDur,
            prev,
          );

          const newItem: TimelineItem = {
            id: newItemId,
            type: clipType,
            start: currentTime,
            duration: initialDur,
            content: clipLabel,
            audioUrl: file.url,
            url: file.url,
            generationId: file.generationId,
            localMediaId: file.localMediaId,
            storageMode: file.storageMode,
            uploadStatus: file.storageMode === "local" ? "local" : undefined,
            volume: 1,
            layerId,
            layerIndex,
            isDurationResolved: hasKnownDuration,
            sourceDuration: initialDur,
          };

          const next = [...prev, newItem];
          recordHistory(undefined, next);
          return next;
        });

        setSelectedItemIds([newItemId]);
        toast.success(`تمت إضافة "${clipLabel}" إلى مسار الصوت`);

        // Resolve real audio duration asynchronously if not provided by caller
        if (!hasKnownDuration && typeof window !== "undefined") {
          const audioEl = new Audio();
          audioEl.preload = "metadata";
          audioEl.src = resolvePlayableMediaUrl(file.url) || file.url;
          audioEl.onloadedmetadata = () => {
            const realDur = audioEl.duration;
            if (Number.isFinite(realDur) && realDur > 0) {
              const clampedDur = Math.min(
                realDur,
                Math.max(0.5, MAX_TIMELINE_DURATION - currentTime),
              );
              handleVideoTrackUpdate(
                (prev) =>
                  prev.map((it) =>
                    it.id === newItemId
                      ? {
                          ...it,
                          duration: !it.isDurationResolved ? clampedDur : it.duration,
                          sourceDuration: realDur,
                          isDurationResolved: true,
                        }
                      : it,
                  ),
                { silent: true },
              );
            }
          };
        }
        return;
      }

      // --- VISUAL (VIDEO / IMAGE) ASSET ROUTING ---
      const assetType = isVideo ? "video" : "image";
      const initialFit: "cover" | "contain" = isVideo ? "cover" : "contain";
      const hasKnownVideoDuration =
        isVideo &&
        typeof file.duration === "number" &&
        Number.isFinite(file.duration) &&
        file.duration > 0;
      const defaultDur = hasKnownVideoDuration
        ? file.duration!
        : isVideo
          ? 10
          : 5;

      // [LIMIT] Check against MAX_TIMELINE_DURATION
      if (currentTime + defaultDur > MAX_TIMELINE_DURATION) {
        toast.error(
          `Cannot add asset here. It would exceed ${MAX_TIMELINE_DURATION}s.`,
        );
        return;
      }

      const newItemId = uuidv4();
      const clipLabel =
        file.name ||
        decodeURIComponent(file.url.split("/").pop()?.split("?")[0] || file.url);

      setVideoTrackItems((prev) => {
        const { layerId, layerIndex } = resolveTargetLayer(
          "visual",
          layersState,
          currentTime,
          defaultDur,
          prev,
        );

        const newItem: TimelineItem = {
          id: newItemId,
          type: assetType,
          start: currentTime,
          duration: defaultDur,
          content: clipLabel,
          url: file.url,
          localMediaId: file.localMediaId,
          storageMode: file.storageMode,
          uploadStatus: file.storageMode === "local" ? "local" : undefined,
          fit: initialFit,
          transform: {
            x: 50,
            y: 50,
            scale: 1,
            rotation: 0,
            fit: initialFit,
          },
          opacity: 1,
          visible: true,
          layerId,
          layerIndex,
          isDurationResolved: isVideo ? hasKnownVideoDuration : true,
          sourceDuration: isVideo ? defaultDur : undefined,
          volume: isVideo ? 1 : undefined,
        };

        const next = [...prev, newItem];
        recordHistory(undefined, next);
        return next;
      });

      setSelectedItemIds([newItemId]);
      toast.success(
        isVideo
          ? `تمت إضافة الفيديو "${clipLabel}" إلى التايم لاين`
          : `تمت إضافة الصورة "${clipLabel}" إلى التايم لاين`,
      );

      // Resolve video metadata asynchronously if duration was not pre-resolved
      if (isVideo && !hasKnownVideoDuration && typeof window !== "undefined") {
        const videoEl = document.createElement("video");
        videoEl.preload = "metadata";
        videoEl.src = resolvePlayableMediaUrl(file.url) || file.url;
        videoEl.onloadedmetadata = () => {
          const realDur = videoEl.duration;
          if (Number.isFinite(realDur) && realDur > 0) {
            const clampedDur = Math.min(
              realDur,
              Math.max(0.5, MAX_TIMELINE_DURATION - currentTime),
            );
            handleVideoTrackUpdate(
              (prev) =>
                prev.map((it) =>
                  it.id === newItemId
                    ? {
                        ...it,
                        duration: !it.isDurationResolved ? clampedDur : it.duration,
                        sourceDuration: realDur,
                        isDurationResolved: true,
                      }
                    : it,
                ),
              { silent: true },
            );
          }
        };
      }
    },
    [
      activePresetId,
      currentTime,
      manualLayerCount,
      cards,
      recordHistory,
      layersState,
      resolveTargetLayer,
      setSelectedItemIds,
      setVideoTrackItems,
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

        const duration = file.duration || 10;
        const { layerId, layerIndex } = resolveTargetLayer(
          "visual",
          layersState,
          currentTime,
          duration,
          prev,
        );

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
          const maxExistingVisualLayer = prev
            .filter((item) => !isAudioClipType(item.type))
            .reduce((max, item) => {
              const li = Number.isFinite(item.layerIndex) ? (item.layerIndex as number) : 0;
              return Math.max(max, li);
            }, 0);
          subtitleLayer = maxExistingVisualLayer > 0 ? maxExistingVisualLayer + 1 : 1;
        }

        const subtitleLayerId = `subtitle-layer-${subtitleLayer}`;

        // Clean out any previous subtitle items from this layer so we replace with the fresh corrected text
        const cleanedPrev = prev.filter(item =>
          !(item.type === 'text' && (item.layerIndex === subtitleLayer || item.layerId === subtitleLayerId))
        );

        // Register the layer in layersState so the Timeline row always exists
        setLayersState((layers) => {
          const alreadyExists = layers.some(
            (l) => l.type !== "audio" && l.order === subtitleLayer,
          );
          if (alreadyExists) return layers;
          const nextLayers = [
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
          layersStateRef.current = nextLayers;
          return nextLayers;
        });

        // Bump manualLayerCount so the Timeline always renders this row
        setManualLayerCount((prevCount) => {
          const nextCount = Math.max(prevCount, subtitleLayer + 1);
          manualLayerCountRef.current = nextCount;
          return nextCount;
        });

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
          const { layerId, layerIndex } = resolveTargetLayer(
            "audio",
            layersState,
            start,
            duration,
            prev,
          );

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
            layersState
              .filter((l) => l.type !== "audio" && l.order >= insertOrder)
              .map((l) => l.id),
          );
          setLayersState((prevLayers) => {
            const nextLayers: TimelineLayer[] = [
              ...prevLayers.map((l) =>
                l.type !== "audio" && l.order >= insertOrder
                  ? { ...l, order: l.order + 1 }
                  : l,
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
            ];
            layersStateRef.current = nextLayers;
            return nextLayers;
          });
          const nextVisualCount =
            layersState.filter((l) => l.type !== "audio").length + 1;
          setManualLayerCount((c) => {
            const nextCount = Math.max(c + 1, nextVisualCount);
            manualLayerCountRef.current = nextCount;
            return nextCount;
          });

          baseItems = prev.map((i) => {
            if (isAudioClipType(i.type)) return i;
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
      const start = currentTime || 0;
      const duration = item.duration || 5.0;
      const { layerId, layerIndex } = resolveTargetLayer(
        "visual",
        layersState,
        start,
        duration,
        videoTrackItems,
      );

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
