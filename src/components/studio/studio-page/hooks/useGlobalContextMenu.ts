import { useEffect } from "react";
import type { StudioState } from "./useStudioState";

/**
 * Global right-click / click handlers for the studio context menu.
 * NOTE: the effect deliberately binds once (`[]`) — it reads the values captured on the first render.
 */
export function useGlobalContextMenu(state: StudioState) {
  const { activeCardId, activeVideoId, selectedItemIds, setContextMenu, contextMenu } = state;

  // Global Context Menu Handler
  useEffect(() => {
    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault(); // This effectively disables "Inspect" via right click

      let menuType: "general" | "item" | "block" = "general";
      if ((selectedItemIds && selectedItemIds.length > 0) || activeVideoId) menuType = "item";
      else if (activeCardId) menuType = "block";

      setContextMenu({
        visible: true,
        x: e.clientX,
        y: e.clientY,
        type: menuType,
      });
    };

    const handleClick = () => {
      if (contextMenu.visible)
        setContextMenu((prev) => ({ ...prev, visible: false }));
    };

    const container = document.getElementById("studio-main-container");
    if (container) {
      container.addEventListener("contextmenu", handleContextMenu);
    }
    window.addEventListener("click", handleClick);
    return () => {
      if (container) {
        container.removeEventListener("contextmenu", handleContextMenu);
      }
      window.removeEventListener("click", handleClick);
    };
  }, [activeCardId, activeVideoId, selectedItemIds, contextMenu.visible, setContextMenu]);
}
