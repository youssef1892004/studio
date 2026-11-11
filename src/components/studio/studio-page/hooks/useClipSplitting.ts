import { useCallback, useMemo } from "react";
import toast from "react-hot-toast";
import { StudioBlock, TimelineItem, TimelineLayer } from "@/lib/types";
import { TimelineSplitEngine } from "@/lib/timeline/split-engine";
import type { StudioState } from "./useStudioState";
import type { EditorHistory } from "./useEditorHistory";

const isAudioItemType = (type?: string) =>
  type === "music" || type === "voice" || type === "audio" || type === "sfx";

function isTimelineItemLocked(
  item: TimelineItem,
  layers: TimelineLayer[],
): boolean {
  if (!layers || layers.length === 0) return false;
  if (item.layerId) {
    const byId = layers.find((l) => l.id === item.layerId);
    if (byId) return Boolean(byId.isLocked);
  }
  const itemIsAudio = isAudioItemType(item.type);
  const familyLayers = layers
    .filter((l) => (itemIsAudio ? l.type === "audio" : l.type !== "audio"))
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const idx = item.layerIndex ?? 0;
  const fallbackLayer =
    familyLayers.find((l) => l.order === idx) || familyLayers[idx];
  return Boolean(fallbackLayer?.isLocked);
}

/**
 * Authoritative clip and voice-block splitting hook for Muejam Studio.
 * Uses the canonical TimelineSplitEngine with frame quantization, continuity invariants,
 * locked-track protection, and ref-safe atomic undo/redo history recording.
 */
export function useClipSplitting(state: StudioState, history: EditorHistory) {
  const {
    setCards,
    cardsRef,
    videoRef,
    videoTrackItems,
    setVideoTrackItems,
    layersState,
    layersStateRef,
    currentTime,
    selectedItemIds,
    setSelectedItemIds,
    activeVideoId,
    activeCardId,
    setActiveCardId,
  } = state;
  const { recordHistory } = history;

  /**
   * Split a specific item by ID at splitTime on trackType.
   */
  const handleSplit = useCallback(
    (itemId: string, splitTime: number, trackType?: string) => {
      if (trackType === "voice") {
        setCards((prevCards) => {
          const cardIndex = prevCards.findIndex(
            (c) => c.id === itemId || c.block_index === itemId,
          );
          if (cardIndex === -1) return prevCards;

          const card = prevCards[cardIndex];

          let cardStartTime = 0;
          for (let i = 0; i < cardIndex; i++) {
            cardStartTime += prevCards[i].duration || 0;
          }

          const res = TimelineSplitEngine.splitStudioBlock(card, cardStartTime, splitTime, { fps: 30 });
          if (!res.success || !res.left || !res.right) {
            toast.error(res.message || "Split point invalid.");
            return prevCards;
          }

          const newCards = [...prevCards];
          newCards.splice(cardIndex, 1, res.left, res.right);
          newCards.forEach((c, i) => (c.block_index = i.toString()));

          recordHistory(newCards, undefined);
          setActiveCardId(res.right.id);

          setTimeout(() => toast.success("Audio block split successfully."), 0);
          return newCards;
        });
      } else {
        const currentLayers =
          layersStateRef.current.length > 0 ? layersStateRef.current : layersState;
        const currentItems =
          videoRef.current.length > 0 ? videoRef.current : videoTrackItems;
        const targetItem = currentItems.find((item) => item.id === itemId);
        if (!targetItem) return;

        if (isTimelineItemLocked(targetItem, currentLayers)) {
          toast.error("لا يمكن تقسيم عنصر في مسار مقفل (Track is locked)");
          return;
        }

        const res = TimelineSplitEngine.splitTimelineItem(targetItem, splitTime, { fps: 30 });
        if (!res.success || !res.left || !res.right) {
          toast.error(res.message || "Split point invalid.");
          return;
        }

        const newItems = [...currentItems];
        const itemIndex = newItems.findIndex((item) => item.id === itemId);
        if (itemIndex === -1) return;
        newItems.splice(itemIndex, 1, res.left, res.right);

        videoRef.current = newItems;
        setVideoTrackItems(newItems);
        recordHistory(undefined, newItems);

        const rightId = res.right.id;
        setTimeout(() => setSelectedItemIds([rightId]), 0);

        const typeName =
          targetItem.type === "video"
            ? "Video"
            : isAudioItemType(targetItem.type)
              ? "Audio"
              : "Clip";

        setTimeout(() => toast.success(`${typeName} split successfully at ${res.splitTime?.toFixed(2)}s`), 0);
      }
    },
    [
      recordHistory,
      setActiveCardId,
      setSelectedItemIds,
      setCards,
      setVideoTrackItems,
      videoRef,
      videoTrackItems,
      layersState,
      layersStateRef,
    ],
  );

  /**
   * Evaluates whether there is any valid unlocked clip under the playhead that can be split.
   */
  const canSplitAtPlayhead = useMemo(() => {
    const time = currentTime;
    const items = videoRef.current.length > 0 ? videoRef.current : videoTrackItems;
    const cards = cardsRef.current.length > 0 ? cardsRef.current : [];
    const currentLayers =
      layersStateRef.current.length > 0 ? layersStateRef.current : layersState;

    // Check selected items first
    if (selectedItemIds.length > 0) {
      const selected = items.filter(
        (i) =>
          selectedItemIds.includes(i.id) &&
          !isTimelineItemLocked(i, currentLayers),
      );
      const hasValid = selected.some(
        (i) => time > i.start + 0.1 && time < i.start + i.duration - 0.1,
      );
      if (hasValid) return true;
    }

    // Check active card
    if (activeCardId) {
      let cumulative = 0;
      for (const c of cards) {
        const start = cumulative;
        const dur = c.duration || 0;
        cumulative += dur;
        if (c.id === activeCardId && time > start + 0.1 && time < start + dur - 0.1) {
          return true;
        }
      }
    }

    // Check any unlocked item under playhead
    const hasAnyVideoItem = items.some(
      (i) =>
        !isTimelineItemLocked(i, currentLayers) &&
        time > i.start + 0.1 &&
        time < i.start + i.duration - 0.1,
    );
    if (hasAnyVideoItem) return true;

    let cumulative = 0;
    for (const c of cards) {
      const start = cumulative;
      const dur = c.duration || 0;
      cumulative += dur;
      if (time > start + 0.1 && time < start + dur - 0.1) return true;
    }

    return false;
  }, [
    currentTime,
    selectedItemIds,
    activeCardId,
    videoRef,
    videoTrackItems,
    cardsRef,
    layersState,
    layersStateRef,
  ]);

  /**
   * Canonical split action invoked by button, shortcut (S), context menu, and timelineRef.
   * Performs atomic batch splitting when multiple selected clips span the playhead.
   */
  const handleSplitAtPlayhead = useCallback(
    (targetId?: string) => {
      const time = currentTime;
      const currentItems =
        videoRef.current.length > 0 ? videoRef.current : videoTrackItems;
      const currentCards = cardsRef.current;
      const currentLayers =
        layersStateRef.current.length > 0 ? layersStateRef.current : layersState;

      // 1. Explicit target ID provided
      if (targetId) {
        const videoItem = currentItems.find((i) => i.id === targetId);
        if (videoItem) {
          handleSplit(videoItem.id, time, videoItem.type);
          return;
        }
        const cardItem = currentCards.find((c) => c.id === targetId);
        if (cardItem) {
          handleSplit(cardItem.id, time, "voice");
          return;
        }
      }

      // 2. Check if any selected items enclose playhead (atomic batch split)
      if (selectedItemIds.length > 0) {
        const enclosingSelected = currentItems.filter(
          (i) =>
            selectedItemIds.includes(i.id) &&
            time >= i.start &&
            time <= i.start + i.duration,
        );
        if (enclosingSelected.length > 0) {
          const unlockedTargets = enclosingSelected.filter(
            (i) => !isTimelineItemLocked(i, currentLayers),
          );
          if (unlockedTargets.length === 0) {
            toast.error("لا يمكن تقسيم عنصر في مسار مقفل (Track is locked)");
            return;
          }

          if (unlockedTargets.length === 1) {
            handleSplit(unlockedTargets[0].id, time, unlockedTargets[0].type);
            return;
          }

          const targetIdSet = new Set(unlockedTargets.map((i) => i.id));
          const nextItems: TimelineItem[] = [];
          const newRightIds: string[] = [];
          let splitCount = 0;

          for (const item of currentItems) {
            if (!targetIdSet.has(item.id)) {
              nextItems.push(item);
              continue;
            }
            const res = TimelineSplitEngine.splitTimelineItem(item, time, { fps: 30 });
            if (res.success && res.left && res.right) {
              nextItems.push(res.left, res.right);
              newRightIds.push(res.right.id);
              splitCount++;
            } else {
              nextItems.push(item);
            }
          }

          if (splitCount > 0) {
            videoRef.current = nextItems;
            setVideoTrackItems(nextItems);
            recordHistory(undefined, nextItems);
            setTimeout(() => setSelectedItemIds(newRightIds), 0);
            setTimeout(() => toast.success(`تم تقسيم ${splitCount} عنصر بنجاح`), 0);
          } else {
            toast.error("Split point is too close to the clip boundary");
          }
          return;
        }
      }

      // 3. Check activeCardId
      if (activeCardId) {
        let cumulative = 0;
        for (const c of currentCards) {
          const start = cumulative;
          const dur = c.duration || 0;
          cumulative += dur;
          if (c.id === activeCardId && time >= start && time <= start + dur) {
            handleSplit(c.id, time, "voice");
            return;
          }
        }
      }

      // 4. Check activeVideoId
      if (activeVideoId) {
        const item = currentItems.find((i) => i.id === activeVideoId);
        if (item && time >= item.start && time <= item.start + item.duration) {
          handleSplit(item.id, time, item.type);
          return;
        }
      }

      // 5. Auto-detect top-most unlocked item under playhead
      const candidates = currentItems.filter(
        (i) => time >= i.start && time <= i.start + i.duration,
      );

      if (candidates.length > 0) {
        const unlockedCandidates = candidates.filter(
          (i) => !isTimelineItemLocked(i, currentLayers),
        );
        if (unlockedCandidates.length === 0) {
          toast.error("لا يمكن تقسيم عنصر في مسار مقفل (Track is locked)");
          return;
        }
        const topItem = unlockedCandidates.sort(
          (a, b) => (b.layerIndex || 0) - (a.layerIndex || 0),
        )[0];
        handleSplit(topItem.id, time, topItem.type);
        return;
      }

      // 6. Check voice cards under playhead
      let cumulativeTime = 0;
      for (const card of currentCards) {
        const start = cumulativeTime;
        const dur = card.duration || 0;
        cumulativeTime += dur;
        if (time >= start && time <= start + dur) {
          handleSplit(card.id, time, "voice");
          return;
        }
      }

      toast.error("Playhead is outside any clip.");
    },
    [
      currentTime,
      selectedItemIds,
      activeCardId,
      activeVideoId,
      handleSplit,
      videoRef,
      videoTrackItems,
      cardsRef,
      layersState,
      layersStateRef,
      recordHistory,
      setSelectedItemIds,
      setVideoTrackItems,
    ],
  );

  const handleAutoRemoveSilence = useCallback(() => {
    toast("AI Silence Removal — coming soon!", { icon: "✂️" });
  }, []);

  return {
    handleSplit,
    handleSplitAtPlayhead,
    canSplitAtPlayhead,
    handleAutoRemoveSilence,
  };
}

export type ClipSplitting = ReturnType<typeof useClipSplitting>;
