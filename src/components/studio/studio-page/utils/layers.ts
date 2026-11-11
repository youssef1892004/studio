import type { TimelineLayer } from "@/lib/types";

/**
 * Returns `layers` plus a new empty visual layer.
 * Visual layer `order` is tracked independently of audio layers.
 * If no visual layer exists in `layers` yet (e.g., before first autosave),
 * materializes the default `Video 1` (order 0) alongside the newly added `Video 2` (order 1).
 */
export function appendVisualLayer(
  layers: TimelineLayer[],
  newLayerId: string,
  _manualLayerCount?: number,
): TimelineLayer[] {
  const visualLayers = layers.filter((l) => l.type !== "audio");

  if (visualLayers.length === 0) {
    return [
      ...layers,
      {
        id: `visual-layer-0-${newLayerId.slice(0, 8)}`,
        name: "Video 1",
        order: 0,
        isVisible: true,
        isLocked: false,
        type: "visual",
        clips: [],
      },
      {
        id: newLayerId,
        name: "Video 2",
        order: 1,
        isVisible: true,
        isLocked: false,
        type: "visual",
        clips: [],
      },
    ];
  }

  const newOrder = Math.max(...visualLayers.map((l) => l.order ?? 0)) + 1;
  return [
    ...layers,
    {
      id: newLayerId,
      name: `Video ${newOrder + 1}`,
      order: newOrder,
      isVisible: true,
      isLocked: false,
      type: "visual",
      clips: [],
    },
  ];
}

/**
 * Returns `layers` plus a single new empty audio layer (`Audio 1`, `Audio 2`, etc.).
 * Audio layer `order` (0, 1, 2...) is tracked independently of visual layers.
 */
export function appendAudioLayer(
  layers: TimelineLayer[],
  newLayerId: string,
): TimelineLayer[] {
  const audioLayers = layers.filter((l) => l.type === "audio");
  const newOrder =
    audioLayers.length > 0
      ? Math.max(...audioLayers.map((l, idx) => (typeof l.order === "number" ? l.order : idx))) + 1
      : 0;
  const canonicalId = newLayerId.startsWith("audio-layer-")
    ? newLayerId
    : `audio-layer-${newOrder}-${newLayerId.slice(0, 8)}`;

  if (layers.some((l) => l.id === canonicalId)) {
    return layers;
  }

  return [
    ...layers,
    {
      id: canonicalId,
      name: `Audio ${audioLayers.length + 1}`,
      order: newOrder,
      isVisible: true,
      isLocked: false,
      type: "audio",
      clips: [],
    },
  ];
}
