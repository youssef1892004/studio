import { useCallback } from "react";
import toast from "react-hot-toast";
import { StudioBlock, TimelineItem } from "@/lib/types";
import { v4 as uuidv4 } from "uuid";
import type { StudioState } from "./useStudioState";
import type { EditorHistory } from "./useEditorHistory";

/**
 * Splitting clips and voice blocks at a given time or at the playhead.
 */
export function useClipSplitting(state: StudioState, history: EditorHistory) {
  const {
    setCards,
    cards,
    videoTrackItems,
    setVideoTrackItems,
    currentTime,
    setSelectedItemIds,
    activeVideoId,
  } = state;
  const { recordHistory } = history;

  const handleSplit = useCallback(
    (itemId: string, splitTime: number, trackType: string) => {
      if (trackType === "voice") {
        setCards((prevCards) => {
          const cardIndex = prevCards.findIndex(
            (c) => c.id === itemId || c.block_index === itemId,
          );
          if (cardIndex === -1) return prevCards;

          const card = prevCards[cardIndex];

          let currentStart = 0;
          for (let i = 0; i < cardIndex; i++) {
            currentStart += prevCards[i].duration || 0;
          }

          const splitPointInTimeline = splitTime - currentStart;
          const cardDuration = card.duration || 0;

          if (
            splitPointInTimeline <= 0.1 ||
            splitPointInTimeline >= cardDuration - 0.1
          ) {
            toast.error("Split point too close to edge.");
            return prevCards;
          }

          const playbackRate = card.playbackRate || 1;
          const mediaTimeConsumed = splitPointInTimeline * playbackRate;

          const firstPart: StudioBlock = {
            ...card,
            duration: splitPointInTimeline,
            fadeOut: undefined,
          };

          const secondPart: StudioBlock = {
            ...card,
            id: uuidv4(),
            created_at: new Date().toISOString(),
            duration: cardDuration - splitPointInTimeline,
            trimStart: (card.trimStart || 0) + mediaTimeConsumed,
            fadeIn: undefined,
          };

          const newCards = [...prevCards];
          newCards.splice(cardIndex, 1, firstPart, secondPart);
          newCards.forEach((c, i) => (c.block_index = i.toString()));

          // [FIX] Record history asynchronously or outside if possible, but safely inside setter for now
          setTimeout(() => recordHistory(newCards, videoTrackItems), 0);
          setTimeout(() => toast.success("Audio block split successfully."), 0);

          return newCards;
        });
      } else {
        setVideoTrackItems((prevItems) => {
          const itemIndex = prevItems.findIndex((item) => item.id === itemId);
          if (itemIndex === -1) return prevItems;

          const itemToSplit = prevItems[itemIndex];
          const splitPointInTimeline = splitTime - itemToSplit.start;

          if (
            splitPointInTimeline <= 0.1 ||
            splitPointInTimeline >= itemToSplit.duration - 0.1
          ) {
            toast.error("Split point too close to edge.");
            return prevItems;
          }

          const playbackRate = itemToSplit.playbackRate || 1;
          const mediaTimeConsumed = splitPointInTimeline * playbackRate;

          const firstPart: TimelineItem = {
            ...itemToSplit,
            duration: splitPointInTimeline,
            fadeOut: undefined,
            animation: itemToSplit.animation
              ? {
                  in: itemToSplit.animation.in,
                  out: undefined,
                }
              : undefined,
          };

          const currentOffset =
            typeof itemToSplit.mediaStartOffset === "number"
              ? itemToSplit.mediaStartOffset
              : 0;
          const newOffset = currentOffset + mediaTimeConsumed;

          const secondPart: TimelineItem = {
            ...itemToSplit,
            id: uuidv4(),
            start: splitTime,
            duration: itemToSplit.duration - splitPointInTimeline,
            mediaStartOffset:
              itemToSplit.type === "video" ||
              itemToSplit.type === "audio" ||
              itemToSplit.type === "music"
                ? newOffset
                : undefined,
            layerIndex: itemToSplit.layerIndex ?? 0,
            fadeIn: undefined,
            animation: itemToSplit.animation
              ? {
                  in: undefined,
                  out: itemToSplit.animation.out,
                }
              : undefined,
          };

          console.log(
            `[DEBUG_SPLIT] Split Time: ${splitTime}, Item Start: ${itemToSplit.start}`,
          );
          console.log(`[DEBUG_SPLIT] Part 1: dur=${firstPart.duration}`);
          console.log(
            `[DEBUG_SPLIT] Part 2: start=${secondPart.start}, dur=${secondPart.duration}, offset=${secondPart.mediaStartOffset}`,
          );

          const newItems = [...prevItems];
          newItems.splice(itemIndex, 1, firstPart, secondPart);

          // Clear selection
          setTimeout(() => setSelectedItemIds([]), 0);
          setTimeout(() => recordHistory(cards, newItems), 0);

          if (
            itemToSplit.type === "video" ||
            itemToSplit.type === "audio" ||
            itemToSplit.type === "music"
          ) {
            setTimeout(
              () =>
                toast.success(
                  `Media split correctly. (Offset: ${newOffset.toFixed(2)}s)`,
                ),
              0,
            );
          } else {
            setTimeout(
              () => toast.success(`${itemToSplit.type} element split.`),
              0,
            );
          }

          return newItems;
        });
      }
    },
    [cards, videoTrackItems, recordHistory],
  );

  const handleSplitAtPlayhead = useCallback(() => {
    if (!activeVideoId) {
      toast.error("Select a clip to split.");
      return;
    }
    const item = videoTrackItems.find((i) => i.id === activeVideoId);
    if (!item) return;
    if (
      currentTime <= item.start ||
      currentTime >= item.start + item.duration
    ) {
      toast.error("Playhead is outside the selected clip.");
      return;
    }
    handleSplit(activeVideoId, currentTime, "video");
    toast.success("Clip split at playhead.");
  }, [activeVideoId, videoTrackItems, currentTime, handleSplit]);

  const handleAutoRemoveSilence = useCallback(() => {
    toast("AI Silence Removal — coming soon!", { icon: "✂️" });
  }, []);

  return {
    handleSplit,
    handleSplitAtPlayhead,
    handleAutoRemoveSilence,
  };
}

export type ClipSplitting = ReturnType<typeof useClipSplitting>;
