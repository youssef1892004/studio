import type { StudioBlock, TimelineItem, TimelineLayer } from "@/lib/types";
import { RES_MAP } from "@/lib/export-presets";
import { normalizeTransform } from "./normalizeTransform";

/** Voice blocks laid out back-to-back as audio items (carrying volume, trim, fades and speed). */
export function buildVoiceExportItems(cards: StudioBlock[]): TimelineItem[] {
  let currentAudioStart = 0;
  return cards
    .filter((c) => c.audioUrl)
    .map((c) => {
      const duration = c.duration || 0;
      const item: TimelineItem = {
        id: c.id,
        start: currentAudioStart,
        duration,
        content: "audio",
        type: "voice",
        audioUrl: c.audioUrl,
        // [Fix] Export Correctness: Include audio props
        volume: c.isMuted ? 0 : (c.volume ?? 1),
        mediaStartOffset: c.trimStart ?? 0,
        fadeIn: c.fadeIn ?? 0,
        fadeOut: c.fadeOut ?? 0,
        playbackRate: c.playbackRate ?? 1,
      };
      currentAudioStart += duration;
      return item;
    });
}

/**
 * Output size of the exported video.
 * "native" uses the resolved media size, otherwise the resolution preset is applied to the preset's aspect ratio.
 * Both sides are rounded up to even numbers (required by the encoder).
 */
export function resolveExportDimensions(
  resolution: string,
  nativeDimensions: { width: number; height: number } | undefined,
  ratio: number,
) {
  let width, height;

  if (resolution === "native" && nativeDimensions) {
    // Use Native Dimensions
    width = nativeDimensions.width;
    height = nativeDimensions.height;
  } else {
    // Use Standard Presets
    const resConfig = RES_MAP[resolution as "480p" | "720p" | "1080p" | "2k" | "4k"];
    const baseSize = resConfig?.height || 1080; // Fallback

    if (ratio >= 1) {
      // Landscape or Square: Height is base, Width is derived
      height = baseSize;
      width = Math.round(height * ratio);
    } else {
      // Vertical: Width is base, Height is derived
      width = baseSize;
      height = Math.round(width / ratio);
    }
  }

  // Ensure even numbers
  if (width % 2 !== 0) width++;
  if (height % 2 !== 0) height++;

  return { width, height };
}

/**
 * Visual (non-music, visible) items prepared for rendering: layer index resolved from the V2 layer order
 * (falling back to the V1 index), sorted by layer, then type (text > image > video), then start time.
 */
export function buildVisualItemsForExport(
  videoTrackItems: TimelineItem[],
  layers: TimelineLayer[],
) {
  const layerOrderMap = new Map<string, number>(
    (layers || []).map((l) => [l.id, l.order]),
  );

  const toExportLayerIndex = (item: any) => {
    // If V2 layerId exists, use it
    if (item.layerId && layerOrderMap.has(item.layerId)) {
      return layerOrderMap.get(item.layerId)!;
    }
    // Fallback to layerIndex (V1)
    return Number.isFinite(item.layerIndex) ? item.layerIndex : 0;
  };

  const visualItemsForExport = videoTrackItems
    .filter((i) => i.type !== "music" && i.type !== "audio" && i.type !== "voice" && i.type !== "sfx")
    .filter((i) => i.visible ?? true) // Important: Don't render hidden clips
    .map((i) => {
      const t = normalizeTransform(i.transform);
      return {
        ...i,
        layerIndex: toExportLayerIndex(i),
        transform: {
          ...t,
          // [Fix] Do NOT pre-apply scaleFactor here — ffmpeg-video.ts handles
          // scaling internally via editorWidth. Applying it here caused BG
          // items to be double-scaled (BG already uses W/iw ratio formula).
          scale: t.scale ?? 1,
        },
      };
    })
    .sort((a, b) => {
      // [Fix] Strictly adhere to layer index first
      // Higher layer index = rendered on top (later in array)
      const layerA = a.layerIndex ?? 0;
      const layerB = b.layerIndex ?? 0;
      if (layerA !== layerB) {
        return layerA - layerB;
      }

      // Secondary sort: Type Priority (Text > Image > Video)
      const typePriority = (type: string) => {
        switch (type) {
          case "text":
            return 100;
          case "image":
            return 50;
          case "video":
            return 10;
          default:
            return 0;
        }
      };

      const pA = typePriority(a.type);
      const pB = typePriority(b.type);
      if (pA !== pB) return pA - pB;

      // Tertiary sort: Start time (to avoid z-fighting)
      return a.start - b.start;
    });

  return visualItemsForExport;
}
