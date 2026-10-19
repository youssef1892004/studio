import { deleteBlock } from "@/lib/graphql";
import toast from "react-hot-toast";
import { v4 as uuidv4 } from "uuid";
import type { StudioState } from "./useStudioState";
import type { EditorHistory } from "./useEditorHistory";

/**
 * Delete / copy / cut / paste / duplicate / info actions used by the context menu and delete shortcuts.
 */
export function useContextActions(
  state: StudioState,
  history: EditorHistory,
  onSplitAtPlayhead?: (id?: string) => void,
) {
  const {
    projectTitle,
    setCards,
    cards,
    setVideoTrackItems,
    videoTrackItems,
    pendingDeletionsRef,
    activeCardId,
    setActiveCardId,
    currentTime,
    selectedItemIds,
    setSelectedItemIds,
    activeVideoId,
    setStudioClipboard,
    studioClipboard,
  } = state;
  const { recordHistory } = history;

  const handleDeleteSelection = () => {
    handleContextAction("delete");
  };

  const handleContextAction = (action: string, value?: any) => {
    switch (action) {
      case "split-playhead":
      case "split":
        if (onSplitAtPlayhead) {
          if (activeVideoId) {
            onSplitAtPlayhead(activeVideoId);
          } else if (activeCardId) {
            onSplitAtPlayhead(activeCardId);
          } else {
            onSplitAtPlayhead();
          }
        }
        break;
      case "volume":
        if (typeof value === "number") {
          if (activeVideoId) {
            setVideoTrackItems((prev) =>
              prev.map((item) =>
                item.id === activeVideoId ? { ...item, volume: value } : item,
              ),
            );
          } else if (activeCardId) {
            setCards((prev) =>
              prev.map((c) =>
                c.id === activeCardId ? { ...c, volume: value } : c,
              ),
            );
          }
        }
        break;
      case "delete":
        if (selectedItemIds.length > 0) {
          const idsToDelete = new Set(selectedItemIds);
          // Revoke any temporary blob URLs for deleted items
          selectedItemIds.forEach((id) => {
            const item = videoTrackItems.find((i) => i.id === id);
            if (item?.audioUrl?.startsWith("blob:")) {
              try { URL.revokeObjectURL(item.audioUrl); } catch {}
            }
            if (item?.url?.startsWith("blob:")) {
              try { URL.revokeObjectURL(item.url); } catch {}
            }
            if (typeof item?.content === "string" && item.content.startsWith("blob:")) {
              try { URL.revokeObjectURL(item.content); } catch {}
            }
          });
          setVideoTrackItems((prev) => {
            const next = prev.filter((i) => !idsToDelete.has(i.id));
            recordHistory(cards, next);
            return next;
          });
          setSelectedItemIds([]);
          toast.success(`تم حذف ${selectedItemIds.length} عنصر`);
        } else if (activeVideoId) {
          const item = videoTrackItems.find((i) => i.id === activeVideoId);
          if (item?.audioUrl?.startsWith("blob:")) {
            try { URL.revokeObjectURL(item.audioUrl); } catch {}
          }
          if (item?.url?.startsWith("blob:")) {
            try { URL.revokeObjectURL(item.url); } catch {}
          }
          if (typeof item?.content === "string" && item.content.startsWith("blob:")) {
            try { URL.revokeObjectURL(item.content); } catch {}
          }
          setVideoTrackItems((prev) => {
            const next = prev.filter((i) => i.id !== activeVideoId);
            recordHistory(cards, next);
            return next;
          });
          setSelectedItemIds([]);
          toast.success("تم حذف العنصر");
        } else if (activeCardId) {
          const idToDelete = activeCardId;

          // Optimistic UI Update
          setCards((prev) => {
            const next = prev.filter((c) => c.id !== idToDelete);
            recordHistory(next, videoTrackItems);
            return next;
          });

          // Prevent reappearance from subscription
          pendingDeletionsRef.current.add(idToDelete);
          setActiveCardId(null);

          // API Call
          deleteBlock(idToDelete)
            .then(() => {
              pendingDeletionsRef.current.delete(idToDelete);
              toast.success("تم الحذف");
            })
            .catch((err) => {
              console.error("Failed to delete block", err);
              pendingDeletionsRef.current.delete(idToDelete);
              toast.error("فشل الحذف");
              // Ideally revert UI here, but complex with history
            });
        }
        break;
      case "copy":
        if (activeCardId) {
          const card = cards.find((c) => c.id === activeCardId);
          if (card) {
            setStudioClipboard({ type: "block", data: card });
            toast.success("تم النسخ");
          }
        } else if (activeVideoId) {
          const item = videoTrackItems.find((i) => i.id === activeVideoId);
          if (item) {
            setStudioClipboard({ type: "video", data: item });
            toast.success("تم نسخ العنصر");
          }
        } else {
          toast("لم يتم تحديد عنصر");
        }
        break;
      case "cut":
        if (activeCardId) {
          const card = cards.find((c) => c.id === activeCardId);
          if (card) {
            setStudioClipboard({ type: "block", data: card });
            setCards((prev) => {
              const next = prev.filter((c) => c.id !== activeCardId);
              recordHistory(next, videoTrackItems);
              return next;
            });
            setActiveCardId(null);
            toast.success("تم القص");
          }
        } else if (activeVideoId) {
          const item = videoTrackItems.find((i) => i.id === activeVideoId);
          if (item) {
            setStudioClipboard({ type: "video", data: item });
            setVideoTrackItems((prev) => {
              const next = prev.filter((i) => i.id !== activeVideoId);
              recordHistory(cards, next);
              return next;
            });
            setSelectedItemIds([]);
            toast.success("تم قص العنصر");
          }
        }
        break;
      case "paste":
        if (studioClipboard) {
          if (studioClipboard.type === "block") {
            const newId = uuidv4();
            const newBlock = { ...studioClipboard.data, id: newId };
            setCards((prev) => {
              const next = [...prev, newBlock];
              recordHistory(next, videoTrackItems);
              return next;
            });
            toast.success("تم اللصق");
          } else if (studioClipboard.type === "video") {
            const newId = uuidv4();
            const newItem = {
              ...studioClipboard.data,
              id: newId,
              start: currentTime, // Paste at Playhead
            };
            setVideoTrackItems((prev) => {
              const next = [...prev, newItem];
              recordHistory(cards, next);
              return next;
            });
            toast.success("تم لصق العنصر");
          }
        } else {
          toast("الحافظة فارغة");
        }
        break;
      case "duplicate":
        if (activeCardId) {
          const card = cards.find((c) => c.id === activeCardId);
          if (card) {
            const newId = uuidv4();
            const newBlock = { ...card, id: newId };
            // Insert after current
            const index = cards.findIndex((c) => c.id === activeCardId);
            setCards((prev) => {
              const newCards = [...prev];
              newCards.splice(index + 1, 0, newBlock);
              recordHistory(newCards, videoTrackItems);
              return newCards;
            });
            toast.success("تم التكرار");
          }
        } else if (activeVideoId) {
          const item = videoTrackItems.find((i) => i.id === activeVideoId);
          if (item) {
            const newId = uuidv4();
            const newItem = {
              ...item,
              id: newId,
              start: item.start + item.duration,
            };
            setVideoTrackItems((prev) => {
              const next = [...prev, newItem];
              recordHistory(cards, next);
              return next;
            });
            toast.success("تم تكرار العنصر");
          }
        }
        break;
      case "info":
        if (activeCardId) {
          const card = cards.find((c) => c.id === activeCardId);
          toast(`Block ID: ${card?.id}\nVoice: ${card?.voice}`);
        } else if (activeVideoId) {
          const item = videoTrackItems.find((i) => i.id === activeVideoId);
          toast(
            `Type: ${item?.type}\nContent: ${item?.content}\nDuration: ${item?.duration}s`,
          );
        } else {
          toast(
            `Project: ${projectTitle}\nBlocks: ${cards.length}\nDuration: ${videoTrackItems.length > 0 ? "..." : "0s"}`,
          );
        }
        break;
    }
  };

  return {
    handleDeleteSelection,
  };
}

export type ContextActions = ReturnType<typeof useContextActions>;
