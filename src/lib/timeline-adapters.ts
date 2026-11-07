import { v4 as uuidv4 } from 'uuid';
import {
    TimelineItem,
    TimelineLayer,
    ProjectDataV2,
    VideoSceneDefinition,
    AssetSlot,
    SharedStyleTokens,
    ProjectAIMetadata,
} from './types';

export interface TimelineMetadataBundle {
    scenes?: VideoSceneDefinition[];
    assetSlots?: Record<string, AssetSlot>;
    styleTokens?: SharedStyleTokens;
    aiMetadata?: ProjectAIMetadata;
    schemaRevision?: string;
}

/**
 * Converts the flat list of TimelineItems (from UI/State) into a structured Layer-based object (V2 / V2.1).
 * Preserves optional scene definitions, asset slots, and style tokens if provided.
 *
 * @param items Flat list of items from the timeline state.
 * @param manualLayerCount The current manually set layer count in the UI.
 * @param activePresetId Canvas ratio preset ID (e.g. 'tiktok', 'youtube').
 * @param existingLayers Optional existing layers to preserve IDs and metadata (locks/visibility).
 * @param metadata Optional V2.1 extensions (scenes, assetSlots, styleTokens, aiMetadata).
 */
export function structureTimelineData(
    items: TimelineItem[],
    manualLayerCount: number,
    activePresetId: string,
    existingLayers: TimelineLayer[] = [],
    metadata?: TimelineMetadataBundle
): ProjectDataV2 {
    const isAudioType = (t: string) => t === 'audio' || t === 'voice' || t === 'music' || t === 'sfx';
    const visualItems = items.filter(i => !isAudioType(i.type));
    const audioItems = items.filter(i => isAudioType(i.type));

    // 1. Group visual and text items by their visual layerIndex
    const visualGroups = new Map<number, TimelineItem[]>();
    for (let i = 0; i < manualLayerCount; i++) {
        visualGroups.set(i, []);
    }
    visualItems.forEach(item => {
        const idx = item.layerIndex ?? 0;
        if (!visualGroups.has(idx)) {
            visualGroups.set(idx, []);
        }
        visualGroups.get(idx)!.push(item);
    });

    const layers: TimelineLayer[] = [];
    const sortedVisualIndices = Array.from(visualGroups.keys()).sort((a, b) => a - b);

    // Existing visual layers (ignore any audio layers)
    const existingVisualLayers = existingLayers.filter(l => l.type !== 'audio');

    sortedVisualIndices.forEach((vIndex) => {
        const groupItems = visualGroups.get(vIndex) || [];
        const existingLayer = existingVisualLayers.find(l => l.order === vIndex);

        const hasTextItems = groupItems.some(i => i.type === 'text' || i.type === 'subtitle');
        const hasVisualItems = groupItems.some(i => i.type === 'video' || i.type === 'image' || i.type === 'scene');
        const layerType: 'text' | 'visual' = (hasTextItems && !hasVisualItems) ? 'text' : 'visual';

        const autoName = layerType === 'text' ? 'Subtitles' : `Layer ${vIndex + 1}`;
        const layerId = existingLayer ? existingLayer.id : `visual-layer-${vIndex}-${uuidv4().slice(0, 8)}`;

        const cleanedClips = groupItems.map(item => ({
            ...item,
            layerId,
            layerIndex: vIndex,
        }));

        layers.push({
            id: layerId,
            type: layerType,
            order: vIndex,
            name: existingLayer?.name || autoName,
            isLocked: existingLayer?.isLocked || false,
            isVisible: existingLayer?.isVisible ?? true,
            clips: cleanedClips
        });
    });

    // 2. Group audio items into dedicated audio layers
    const audioGroups = new Map<number, TimelineItem[]>();
    audioItems.forEach(item => {
        const idx = item.layerIndex ?? 0;
        if (!audioGroups.has(idx)) {
            audioGroups.set(idx, []);
        }
        audioGroups.get(idx)!.push(item);
    });

    const existingAudioLayers = existingLayers.filter(l => l.type === 'audio');
    const sortedAudioIndices = Array.from(audioGroups.keys()).sort((a, b) => a - b);

    sortedAudioIndices.forEach((aIndex) => {
        const groupItems = audioGroups.get(aIndex) || [];
        const existingAudioLayer = existingAudioLayers.find(l => l.order === aIndex) || existingAudioLayers[aIndex];
        const audioLayerId = existingAudioLayer ? existingAudioLayer.id : `audio-layer-${aIndex}-${uuidv4().slice(0, 8)}`;
        const autoName = aIndex === 0 ? 'Voice / Audio' : `Audio / SFX ${aIndex + 1}`;

        const cleanedClips = groupItems.map(item => ({
            ...item,
            layerId: audioLayerId,
            layerIndex: aIndex,
        }));

        layers.push({
            id: audioLayerId,
            type: 'audio',
            order: aIndex,
            name: existingAudioLayer?.name || autoName,
            isLocked: existingAudioLayer?.isLocked || false,
            isVisible: existingAudioLayer?.isVisible ?? true,
            clips: cleanedClips
        });
    });

    const hasExtensions = Boolean(
        metadata?.scenes?.length ||
        (metadata?.assetSlots && Object.keys(metadata.assetSlots).length > 0) ||
        metadata?.styleTokens ||
        metadata?.aiMetadata
    );

    return {
        version: 2,
        kind: "projectData",
        schemaRevision: metadata?.schemaRevision || (hasExtensions ? "2.1" : "2.0"),
        layers,
        settings: { activePresetId },
        scenes: metadata?.scenes && metadata.scenes.length > 0 ? metadata.scenes : undefined,
        assetSlots: metadata?.assetSlots && Object.keys(metadata.assetSlots).length > 0 ? metadata.assetSlots : undefined,
        styleTokens: metadata?.styleTokens,
        aiMetadata: metadata?.aiMetadata,
    };
}

export interface FlattenedTimelineResult {
    items: TimelineItem[];
    layerCount: number;
    layers: TimelineLayer[];
    settings?: { activePresetId?: string };
    scenes?: VideoSceneDefinition[];
    assetSlots?: Record<string, AssetSlot>;
    styleTokens?: SharedStyleTokens;
    aiMetadata?: ProjectAIMetadata;
    schemaRevision?: string;
}

/**
 * Flattens the structured ProjectDataV2 (from DB) into a flat list for the UI.
 * Extracts and preserves any optional V2.1 scene, slot, and style-token metadata.
 *
 * @param data The structured project data.
 */
export function flattenTimelineData(data: ProjectDataV2): FlattenedTimelineResult {
    if (!data || !Array.isArray(data.layers)) {
        return { items: [], layerCount: 2, layers: [] };
    }

    const flatItems: TimelineItem[] = [];

    data.layers.forEach(layer => {
        if (!layer.clips) {
            if ((layer as any).type && (layer as any).start !== undefined) {
                flatItems.push(layer as any);
            }
            return;
        }

        layer.clips.forEach(clip => {
            flatItems.push({
                ...clip,
                layerIndex: clip.layerIndex ?? layer.order ?? 0,
                layerId: layer.id
            });
        });
    });

    const visualLayers = data.layers.filter(l => l.type !== 'audio');
    const maxVisualOrder = visualLayers.length > 0
        ? Math.max(...visualLayers.map(l => l.order ?? 0))
        : 1;

    return {
        items: flatItems,
        layerCount: Math.max(maxVisualOrder + 1, 2),
        layers: data.layers,
        settings: data.settings,
        scenes: Array.isArray(data.scenes) ? data.scenes : undefined,
        assetSlots: data.assetSlots && typeof data.assetSlots === 'object' ? data.assetSlots : undefined,
        styleTokens: data.styleTokens,
        aiMetadata: data.aiMetadata,
        schemaRevision: data.schemaRevision,
    };
}
