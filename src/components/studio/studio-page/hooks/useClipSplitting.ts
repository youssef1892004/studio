import { useCallback, useMemo } from "react";
import toast from "react-hot-toast";
import { StudioBlock, TimelineItem } from "@/lib/types";
import { TimelineSplitEngine } from "@/lib/timeline/split-engine";
import type { StudioState } from "./useStudioState";
import type { EditorHistory } from "./useEditorHistory";

/**
 * Authoritative clip and voice-block splitting hook for Muejam Studio.
 * Uses the canonical TimelineSplitEngine with frame quantization, continuity invariants,
 * and ref-safe undo/redo history recording.
 */
export function useClipSplitting(state: StudioState, history: EditorHistory) {
  const {
    setCards,
    cardsRef,
    videoRef,
    setVideoTrackItems,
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

          // Ref-safe history recording: pass undefined for items so recordHistory reads videoRef.current
          recordHistory(newCards, undefined);
          setActiveCardId(res.right.id);

          setTimeout(() => toast.success("Audio block split successfully."), 0);
          return newCards;
        });
      } else {
        setVideoTrackItems((prevItems) => {
          const itemIndex = prevItems.findIndex((item) => item.id === itemId);
          if (itemIndex === -1) return prevItems;

          const itemToSplit = prevItems[itemIndex];
          const res = TimelineSplitEngine.splitTimelineItem(itemToSplit, splitTime, { fps: 30 });

          if (!res.success || !res.left || !res.right) {
            toast.error(res.message || "Split point invalid.");
            return prevItems;
          }

          const newItems = [...prevItems];
          newItems.splice(itemIndex, 1, res.left, res.right);

          // Ref-safe history recording: pass undefined for cards so recordHistory reads cardsRef.current
          recordHistory(undefined, newItems);

          // Select the newly created right-hand clip for immediate visual feedback and continuity
          const rightId = res.right.id;
          setTimeout(() => setSelectedItemIds([rightId]), 0);

          const typeName =
            itemToSplit.type === "video"
              ? "Video"
              : itemToSplit.type === "audio" || itemToSplit.type === "music"
              ? "Audio"
              : "Clip";

          setTimeout(() => toast.success(`${typeName} split successfully at ${res.splitTime?.toFixed(2)}s`), 0);
          return newItems;
        });
      }
    },
    [recordHistory, setActiveCardId, setSelectedItemIds, setCards, setVideoTrackItems],
  );

  /**
   * Evaluates whether there is any valid clip under the playhead that can be split.
   */
  const canSplitAtPlayhead = useMemo(() => {
    const time = currentTime;
    const items = videoRef.current.length > 0 ? videoRef.current : [];
    const cards = cardsRef.current.length > 0 ? cardsRef.current : [];

    // Check selected items first
    if (selectedItemIds.length > 0) {
      const selected = items.filter((i) => selectedItemIds.includes(i.id));
      const hasValid = selected.some((i) => time > i.start + 0.1 && time < i.start + i.duration - 0.1);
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

    // Check any item under playhead
    const hasAnyVideoItem = items.some(
      (i) => time > i.start + 0.1 && time < i.start + i.duration - 0.1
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
  }, [currentTime, selectedItemIds, activeCardId, videoRef, cardsRef]);

  /**
   * Canonical split action invoked by button, shortcut (S), context menu, and timelineRef.
   */
  const handleSplitAtPlayhead = useCallback(
    (targetId?: string) => {
      const time = currentTime;
      const currentItems = videoRef.current;
      const currentCards = cardsRef.current;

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

      // 2. Check if any selected items enclose playhead
      if (selectedItemIds.length > 0) {
        const enclosingSelected = currentItems.filter(
          (i) => selectedItemIds.includes(i.id) && time >= i.start && time <= i.start + i.duration
        );
        if (enclosingSelected.length > 0) {
          enclosingSelected.forEach((item) => {
            handleSplit(item.id, time, item.type);
          });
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

      // 5. Auto-detect top-most item under playhead
      const candidates = currentItems.filter(
        (i) => time >= i.start && time <= i.start + i.duration
      );

      if (candidates.length > 0) {
        // Sort by visual priority (top layer has highest layerIndex)
        const topItem = candidates.sort((a, b) => (b.layerIndex || 0) - (a.layerIndex || 0))[0];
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
    [currentTime, selectedItemIds, activeCardId, activeVideoId, handleSplit, videoRef, cardsRef],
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
