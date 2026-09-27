import { useCallback } from "react";
import type { StudioState } from "./useStudioState";

/**
 * Editing of the selected text clip: content, style, animation and "apply style to all text".
 */
export function useTextClipActions(state: StudioState) {
  const { setVideoTrackItems, setSelectedItemIds, activeVideoId } = state;

  const handleTextUpdate = useCallback((id: string, newStyle: any) => {
    setVideoTrackItems((prev) => {
      return prev.map((item) =>
        item.id === id ? { ...item, textStyle: newStyle } : item,
      );
    });
    setSelectedItemIds([id]);
  }, []);

  const handleUpdateText = useCallback(
    (content: string, style: any) => {
      if (!activeVideoId) return;

      setVideoTrackItems((prev) => {
        return prev.map((item) =>
          item.id === activeVideoId && item.type === "text"
            ? { ...item, content: content, textStyle: style }
            : item,
        );
      });
    },
    [activeVideoId],
  );

  const handleApplyStyleToAllText = useCallback(() => {
    if (!activeVideoId) return;
    setVideoTrackItems((prev) => {
      const activeItem = prev.find(
        (item) => item.id === activeVideoId && item.type === "text",
      );
      if (!activeItem || !activeItem.textStyle) return prev;

      return prev.map((item) => {
        if (item.type === "text") {
          return {
            ...item,
            textStyle: {
              ...item.textStyle,
              ...activeItem.textStyle,
            },
          };
        }
        return item;
      });
    });
  }, [activeVideoId]);

  const handleUpdateAnimation = useCallback(
    (newAnimation: any) => {
      if (!activeVideoId) return;
      setVideoTrackItems((prev) =>
        prev.map((item) => {
          if (item.id === activeVideoId && item.type === "text") {
            return {
              ...item,
              animation: newAnimation,
            };
          }
          return item;
        }),
      );
    },
    [activeVideoId],
  );

  return {
    handleTextUpdate,
    handleUpdateText,
    handleApplyStyleToAllText,
    handleUpdateAnimation,
  };
}

export type TextClipActions = ReturnType<typeof useTextClipActions>;
