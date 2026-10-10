import { useEffect } from "react";
import { subscribeToBlocks } from "@/lib/graphql";
import toast from "react-hot-toast";
import { mergeServerBlocks } from "../utils/mergeServerBlocks";
import type { StudioState } from "./useStudioState";

/**
 * Live subscription to the project's voice blocks. Merges server blocks into local cards,
 * preferring local state for the active card, and announces finished / failed generations.
 */
export function useBlocksSubscription(state: StudioState) {
  const { setCards, pendingDeletionsRef, projectId, activeCardIdRef } = state;

  useEffect(() => {
    if (!projectId) return;

    const unsubscribe = subscribeToBlocks(
      projectId,
      (serverBlocks) => {
        console.groupCollapsed("🔔 Subscription Update");
        console.log("Server Blocks:", serverBlocks);
        console.log(
          "Server IDs:",
          serverBlocks.map((b) => b.id),
        );

        setCards((currentCards) => {
          const { serverCards, mergedCards } = mergeServerBlocks({
            serverBlocks,
            currentCards,
            activeCardId: activeCardIdRef.current,
            pendingDeletions: pendingDeletionsRef.current,
          });

          console.log(
            "Current Local Cards:",
            currentCards.map((c) => c.id),
          );
          console.log(
            "Merged Cards Result:",
            mergedCards.map((c) => c.id),
          );
          console.groupEnd();

          setTimeout(() => {
            serverCards.forEach((newCard) => {
              const oldCard = currentCards.find((c) => c.id === newCard.id);
              if (oldCard && !oldCard.audioUrl && newCard.audioUrl) {
                toast.success("تم توليد الصوت بنجاح", {
                  id: newCard.id,
                  position: "top-right",
                });
              }
              if (oldCard && !oldCard.error && newCard.error) {
                toast.error(`فشل توليد الصوت: ${newCard.error}`, {
                  id: newCard.id,
                  position: "top-right",
                });
              }
            });
          }, 0);

          return mergedCards;
        });
      },
      (err) => {
        console.error("Subscription Error:", err);
        toast.error(
          "Service disconnected. You may need to refresh if issues persist.",
          { id: "conn-err" },
        );
      },
    );

    return () => {
      if (unsubscribe && typeof unsubscribe.unsubscribe === "function") {
        unsubscribe.unsubscribe();
      }
    };
  }, [projectId]);
}
