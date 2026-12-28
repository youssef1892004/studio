import type {
  ProjectDataV2,
  StudioBlock,
  TimelineLayer,
  VideoSceneDefinition,
  AssetSlot,
  SharedStyleTokens,
  ProjectAIMetadata,
} from "@/lib/types";
import { flattenTimelineData } from "@/lib/timeline-adapters";
import { extractTimelineRevision } from "@/lib/timeline-revision";
import { hydrateProjectAiMetadataFromPersistence } from "@/lib/persistence/creative-metadata-compactor";
import { normalizeTransform } from "./normalizeTransform";

export interface LoadedTimeline {
  items: any[];
  layers: TimelineLayer[];
  layerCount: number;
  timelineRevision?: number;
  activePresetId?: string;
  scenes?: VideoSceneDefinition[];
  assetSlots?: Record<string, AssetSlot>;
  styleTokens?: SharedStyleTokens;
  aiMetadata?: ProjectAIMetadata;
  schemaRevision?: string;
}

/**
 * Reads the timeline stored in a project's `blocks_json`.
 *
 * - V2 / V2.1 (`kind: "projectData"`): layer-based data, flattened via `flattenTimelineData`.
 *   Preserves optional scenes, assetSlots, styleTokens, and aiMetadata.
 * - V1 (flat array): legacy items; the "settings" pseudo-item is extracted (and removed from the array in place),
 *   items are sanitised and the layer count is derived from their layer indexes.
 */
export function parseTimelineFromBlocksJson(blocksJson: any): LoadedTimeline {
  let loadedItems: any[] = [];
  let loadedLayers: TimelineLayer[] = [];
  let layerCount = 1;
  let activePresetId: string | undefined;
  let scenes: VideoSceneDefinition[] | undefined = undefined;
  let assetSlots: Record<string, AssetSlot> | undefined = undefined;
  let styleTokens: SharedStyleTokens | undefined = undefined;
  let aiMetadata: ProjectAIMetadata | undefined = undefined;
  let schemaRevision: string | undefined = undefined;

  let parsed = blocksJson;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed);
    } catch (e) {
      console.error("[Persistence] Failed to parse blocks_json string", e);
    }
  }

  // V2: Layer-Based Architecture
  if (
    parsed &&
    typeof parsed === "object" &&
    !Array.isArray(parsed) &&
    (parsed.kind === "projectData" || Array.isArray(parsed.layers))
  ) {
    console.log("[Persistence] Loading V2/V2.1 Project Data");
    const projectDataV2 = parsed as ProjectDataV2;
    const flattened = flattenTimelineData(projectDataV2);

    // Normalize transforms during V2 load
    loadedItems = flattened.items.map((item) => ({
      ...item,
      transform: normalizeTransform(item.transform),
    }));
    layerCount = flattened.layerCount;
    loadedLayers = flattened.layers;
    if (flattened.settings?.activePresetId) {
      activePresetId = flattened.settings.activePresetId;
    }
    scenes = flattened.scenes;
    assetSlots = flattened.assetSlots;
    styleTokens = flattened.styleTokens;
    aiMetadata = hydrateProjectAiMetadataFromPersistence(flattened.aiMetadata);
    schemaRevision = flattened.schemaRevision;
  }
  // V1: Legacy Flat Array
  else if (Array.isArray(parsed)) {
    console.log("[Persistence] Loading V1 Legacy Data");
    loadedItems = blocksJson;

    // Extract Settings (Legacy Piggyback)
    const settingsItemIndex = loadedItems.findIndex(
      (i: any) => i.type === "settings",
    );
    if (settingsItemIndex !== -1) {
      try {
        const s = JSON.parse(loadedItems[settingsItemIndex].content);
        if (s.activePresetId) activePresetId = s.activePresetId;
      } catch (e) {
        console.error("[Persistence] Failed to parse settings", e);
      }
      loadedItems.splice(settingsItemIndex, 1);
    }

    // Sanitize Items logic (same as before)
    loadedItems = loadedItems.map((item: any) => ({
      ...item,
      transform: normalizeTransform(item.transform),
      start: Number(item.start) || 0,
      duration: Number(item.duration) || 5,
      layerIndex:
        item.layerIndex !== undefined && item.layerIndex !== null
          ? Number(item.layerIndex)
          : 0,
    }));

    // Calculate Max Visual Layer
    loadedItems.forEach((item: any) => {
      const isAudio =
        item.type === "music" ||
        item.type === "audio" ||
        item.type === "voice" ||
        item.type === "sfx";
      if (!isAudio && item.layerIndex !== undefined) {
        layerCount = Math.max(layerCount, item.layerIndex + 1);
      }
    });
  }

  const timelineRevision = extractTimelineRevision(parsed);

  return {
    items: loadedItems,
    layers: loadedLayers,
    layerCount,
    timelineRevision,
    activePresetId,
    scenes,
    assetSlots,
    styleTokens,
    aiMetadata,
    schemaRevision,
  };
}

/**
 * Reconciles a 409 TIMELINE_REVISION_CONFLICT response (or freshly fetched server `blocks_json`)
 * into normalized Studio timeline state + authoritative server `timelineRevision`.
 */
export function parseConflictReconciliationState(conflictPayload: {
  currentRevision?: number;
  latestBlocksJson?: any;
}): LoadedTimeline & { timelineRevision: number } {
  const parsed = parseTimelineFromBlocksJson(conflictPayload.latestBlocksJson || {});
  const explicitRev =
    typeof conflictPayload.currentRevision === "number" &&
    Number.isInteger(conflictPayload.currentRevision) &&
    conflictPayload.currentRevision >= 0
      ? conflictPayload.currentRevision
      : (parsed.timelineRevision ?? 0);

  return {
    ...parsed,
    timelineRevision: explicitRev,
  };
}

/**
 * Turns the raw block records of a project into studio cards:
 * drops merge/record artefacts and pre-merged audio files, parses stringified content and normalises durations
 * (values above 100 are treated as milliseconds).
 */
export function buildCardsFromRecords(records: any): StudioBlock[] {
  return records
    .filter((b: any) => {
      if (
        b.id === "merge" ||
        b.block_index === "merge" ||
        b.block_index === "record" ||
        b.block_index === "merged_blocks"
      )
        return false;
      if (
        b.s3_url &&
        typeof b.s3_url === "string" &&
        (b.s3_url.includes("_block") || b.s3_url.includes("_final"))
      )
        return false;
      return true;
    })
    .map((card: StudioBlock) => {
      let parsedContent = card.content;
      if (typeof parsedContent === "string") {
        try {
          parsedContent = JSON.parse(parsedContent);
        } catch (e) {
          console.error("Failed to parse card content:", e);
          parsedContent = { blocks: [] };
        }
      }
      if (!parsedContent || !parsedContent.blocks) {
        parsedContent = {
          blocks: [],
          time: Date.now(),
          version: "2.28.2",
        };
      }

      return {
        ...card,
        content: parsedContent,
        audioUrl: card.s3_url || card.audioUrl,
        duration: card.duration
          ? card.duration > 100
            ? card.duration / 1000
            : card.duration
          : card.duration,
        isGenerating: false,
      };
    });
}
