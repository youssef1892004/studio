import type { TimelineLayer } from "@/lib/types";

/**
 * Returns `layers` plus a new empty visual layer.
 * When there are no layers yet the new layer takes `manualLayerCount` as its order.
 */
export function appendVisualLayer(
  layers: TimelineLayer[],
  newLayerId: string,
  manualLayerCount: number,
): TimelineLayer[] {
  const newOrder =
    layers.length > 0
      ? Math.max(...layers.map((l) => l.order)) + 1
      : manualLayerCount;
  return [
    ...layers,
    {
      id: newLayerId,
      name: `Layer ${newOrder + 1}`,
      order: newOrder,
      isVisible: true,
      isLocked: false,
      type: "visual",
      clips: [],
    },
  ];
}
