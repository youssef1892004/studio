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

    // 1. Group visual and text items by canonical layerId first, then visual layerIndex.
    // Do NOT loop 0..manualLayerCount to fabricate phantom empty tracks on autosave!
    const existingVisualLayers = existingLayers
        .filter(l => l.type !== 'audio')
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

    const visualLayerIdToOrder = new Map<string, number>();
    existingVisualLayers.forEach((l, idx) => {
        const order = typeof l.order === 'number' ? l.order : idx;
        visualLayerIdToOrder.set(l.id, order);
    });

    const visualGroups = new Map<number, TimelineItem[]>();
    // Preserve existing visual layers (including intentionally added empty tracks)
    existingVisualLayers.forEach((l, idx) => {
        const order = typeof l.order === 'number' ? l.order : idx;
        if (!visualGroups.has(order)) {
            visualGroups.set(order, []);
        }
    });

    visualItems.forEach(item => {
        const idx = (item.layerId && visualLayerIdToOrder.has(item.layerId))
            ? visualLayerIdToOrder.get(item.layerId)!
            : (item.layerIndex ?? 0);
        if (!visualGroups.has(idx)) {
            visualGroups.set(idx, []);
        }
        visualGroups.get(idx)!.push(item);
    });

    // Always ensure at least 1 default visual track (V1) exists
    if (visualGroups.size === 0) {
        visualGroups.set(0, []);
    }

    const layers: TimelineLayer[] = [];
    const sortedVisualIndices = Array.from(visualGroups.keys()).sort((a, b) => a - b);

    sortedVisualIndices.forEach((rawOrder, normalizedVIndex) => {
        const groupItems = visualGroups.get(rawOrder) || [];
        const existingLayer =
            existingVisualLayers.find(l => l.order === rawOrder) ||
            existingVisualLayers[normalizedVIndex];

        const hasTextItems = groupItems.some(i => i.type === 'text' || i.type === 'subtitle');
        const hasVisualItems = groupItems.some(i => i.type === 'video' || i.type === 'image' || i.type === 'scene');
        const layerType: 'text' | 'visual' =
            existingLayer?.type === 'text' || (hasTextItems && !hasVisualItems) ? 'text' : 'visual';

        const autoName = layerType === 'text' ? 'Subtitles' : `Video ${normalizedVIndex + 1}`;
        const layerId = existingLayer ? existingLayer.id : `visual-layer-${normalizedVIndex}-${uuidv4().slice(0, 8)}`;

        const cleanedClips = groupItems.map(item => ({
            ...item,
            layerId,
            layerIndex: normalizedVIndex,
        }));

        layers.push({
            id: layerId,
            type: layerType,
            order: normalizedVIndex,
            name: existingLayer?.name || autoName,
            isLocked: existingLayer?.isLocked || false,
            isVisible: existingLayer?.isVisible ?? true,
            isMuted: existingLayer?.isMuted,
            clips: cleanedClips
        });
    });

    // 2. Group audio items into dedicated demand-based audio layers (canonical layerId first, then layerIndex)
    const existingAudioLayers = existingLayers
        .filter(l => l.type === 'audio')
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

    const audioLayerIdToIndex = new Map<string, number>();
    const audioGroups = new Map<number, TimelineItem[]>();

    // Preserve existing audio layers (including intentionally added empty audio tracks A2, A3, etc.)
    existingAudioLayers.forEach((l, idx) => {
        audioLayerIdToIndex.set(l.id, idx);
        if (!audioGroups.has(idx)) {
            audioGroups.set(idx, []);
        }
    });

    audioItems.forEach(item => {
        let idx: number;
        if (item.layerId && audioLayerIdToIndex.has(item.layerId)) {
            idx = audioLayerIdToIndex.get(item.layerId)!;
        } else if (existingAudioLayers.length === 1 && (item.layerIndex ?? 0) > 0) {
            // Heal legacy audio items whose layerIndex was set from global maxOrder (e.g. 1 instead of 0)
            idx = 0;
        } else {
            idx = item.layerIndex ?? 0;
        }
        if (!audioGroups.has(idx)) {
            audioGroups.set(idx, []);
        }
        audioGroups.get(idx)!.push(item);
    });

    const sortedAudioIndices = Array.from(audioGroups.keys()).sort((a, b) => a - b);

    sortedAudioIndices.forEach((rawAIndex, normalizedAIndex) => {
        const groupItems = audioGroups.get(rawAIndex) || [];
        const existingAudioLayer =
            existingAudioLayers[rawAIndex] ||
            existingAudioLayers.find(l => l.order === rawAIndex) ||
            existingAudioLayers[normalizedAIndex];
        const audioLayerId = existingAudioLayer
            ? existingAudioLayer.id
            : `audio-layer-${normalizedAIndex}-${uuidv4().slice(0, 8)}`;
        const autoName = `Audio ${normalizedAIndex + 1}`;
        // Normalize legacy "Audio 2" misnaming when it is actually the first audio track (A1)
        const resolvedName =
            existingAudioLayer?.name &&
            !(normalizedAIndex === 0 && sortedAudioIndices.length === 1 && /^Audio [2-9]\d*$/.test(existingAudioLayer.name))
                ? existingAudioLayer.name
                : autoName;

        const cleanedClips = groupItems.map(item => ({
            ...item,
            layerId: audioLayerId,
            layerIndex: normalizedAIndex,
        }));

        layers.push({
            id: audioLayerId,
            type: 'audio',
            order: normalizedAIndex,
            name: resolvedName,
            isLocked: existingAudioLayer?.isLocked || false,
            isVisible: existingAudioLayer?.isVisible ?? true,
            isMuted: existingAudioLayer?.isMuted,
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
        return { items: [], layerCount: 1, layers: [] };
    }

    const flatItems: TimelineItem[] = [];
    const normalizedLayers: TimelineLayer[] = [];

    // Separate visual and audio layers and prune legacy phantom auto-generated empty layers (e.g. "Layer 2".."Layer 5")
    const rawVisualLayers = data.layers.filter(l => l.type !== 'audio');
    const rawAudioLayers = data.layers.filter(l => l.type === 'audio');

    const keptVisualLayers = rawVisualLayers.filter((layer, idx) => {
        const hasClips = Array.isArray(layer.clips) && layer.clips.length > 0;
        if (hasClips) return true;
        // Always keep the first visual layer
        if (idx === 0 || (layer.order ?? 0) === 0) return true;
        // Prune legacy phantom layers named "Layer 2", "Layer 3", etc. that have 0 clips
        if (/^Layer [2-9]\d*$/.test(layer.name || '')) return false;
        return true;
    });

    const finalVisualLayers = keptVisualLayers.length > 0
        ? keptVisualLayers
        : (rawVisualLayers.length > 0 ? [rawVisualLayers[0]] : []);

    finalVisualLayers.forEach((layer, vIdx) => {
        if (!layer.clips) {
            if ((layer as any).type && (layer as any).start !== undefined) {
                flatItems.push(layer as any);
            }
            return;
        }

        const cleanedClips: TimelineItem[] = layer.clips.map(clip => {
            const item: TimelineItem = {
                ...clip,
                layerIndex: vIdx,
                layerId: layer.id
            };
            flatItems.push(item);
            return item;
        });

        normalizedLayers.push({
            ...layer,
            order: vIdx,
            clips: cleanedClips,
        });
    });

    const keptAudioLayers = rawAudioLayers.filter((layer, idx) => {
        const hasClips = Array.isArray(layer.clips) && layer.clips.length > 0;
        if (hasClips) return true;
        // Keep user-created audio layers (Audio 1, Audio 2, etc.), only pruning legacy unnamed/duplicate phantom rows
        if (layer.id && layer.name) return true;
        return idx === 0;
    });

    keptAudioLayers.forEach((layer, aIdx) => {
        const cleanedClips: TimelineItem[] = (layer.clips || []).map(clip => {
            const item: TimelineItem = {
                ...clip,
                layerIndex: aIdx,
                layerId: layer.id
            };
            flatItems.push(item);
            return item;
        });

        const resolvedName =
            layer.name && !(aIdx === 0 && keptAudioLayers.length === 1 && /^Audio [2-9]\d*$/.test(layer.name))
                ? layer.name
                : `Audio ${aIdx + 1}`;

        normalizedLayers.push({
            ...layer,
            order: aIdx,
            name: resolvedName,
            clips: cleanedClips,
        });
    });

    return {
        items: flatItems,
        layerCount: Math.max(finalVisualLayers.length, 1),
        layers: normalizedLayers,
        settings: data.settings,
        scenes: Array.isArray(data.scenes) ? data.scenes : undefined,
        assetSlots: data.assetSlots && typeof data.assetSlots === 'object' ? data.assetSlots : undefined,
        styleTokens: data.styleTokens,
        aiMetadata: data.aiMetadata,
        schemaRevision: data.schemaRevision,
    };
}
