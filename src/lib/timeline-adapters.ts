import { v4 as uuidv4 } from 'uuid';
import { TimelineItem, TimelineLayer, ProjectDataV2 } from './types';

/**
 * Converts the flat list of TimelineItems (from UI/State) into a structured Layer-based object (V2).
 * @param items Flat list of items from the timeline state.
 * @param manualLayerCount The current manually set layer count in the UI.
 * @param existingLayers Optional existing layers to preserve IDs and metadata (locks/visibility).
 */
export function structureTimelineData(
    items: TimelineItem[],
    manualLayerCount: number,
    activePresetId: string,
    existingLayers: TimelineLayer[] = []
): ProjectDataV2 {

    // [FIX] Separate text items from visual items to prevent layer index shifting
    const textItems = items.filter(i => i.type === 'text');
    const visualItems = items.filter(i => i.type !== 'text');

    // 1. Group VISUAL items by layerIndex (ignore -1 for text)
    const layerGroups = new Map<number, TimelineItem[]>();

    // Initialize groups based on manual count to ensure empty layers exist
    for (let i = 0; i < manualLayerCount; i++) {
        layerGroups.set(i, []);
    }

    // Distribute visual items only
    visualItems.forEach(item => {
        const idx = item.layerIndex ?? 0;
        // Expand if item is beyond manual count (safety)
        if (!layerGroups.has(idx)) {
            layerGroups.set(idx, []);
        }
        layerGroups.get(idx)?.push(item);
    });

    // 2. Create Layer Objects for VISUAL layers
    const layers: TimelineLayer[] = [];

    // [FIX] Keep original indices instead of normalizing them
    // This prevents layer 0 from becoming layer 1 after reload
    const sortedIndices = Array.from(layerGroups.keys()).sort((a, b) => a - b);

    sortedIndices.forEach((originalIndex) => {
        const groupItems = layerGroups.get(originalIndex) || [];

        // Try to find existing layer by Order (which equals originalIndex now)
        const existingLayer = existingLayers.find(l => l.order === originalIndex && l.type !== 'text');

        const layerId = existingLayer ? existingLayer.id : uuidv4();

        // Clean up items for storage (add layerId)
        const cleanedClips = groupItems.map(item => ({
            ...item,
            layerId: layerId,
            layerIndex: undefined // Not needed in storage, derived from layer.order on load
        }));

        layers.push({
            id: layerId,
            type: 'visual',
            order: originalIndex, // [FIX] Preserve original index
            name: existingLayer?.name || `Layer ${originalIndex + 1}`,
            isLocked: existingLayer?.isLocked || false,
            isVisible: existingLayer?.isVisible ?? true,
            clips: cleanedClips
        });
    });

    // 3. [FIX] Create separate TEXT layer with type='text' and order=-1
    if (textItems.length > 0) {
        const existingTextLayer = existingLayers.find(l => l.type === 'text');
        const textLayerId = existingTextLayer?.id || uuidv4();

        const cleanedTextClips = textItems.map(item => ({
            ...item,
            layerId: textLayerId,
            layerIndex: undefined
        }));

        layers.push({
            id: textLayerId,
            type: 'text', // [FIX] Special type for text layer
            order: -1,    // [FIX] Preserve -1 for text layer
            name: existingTextLayer?.name || 'Text / Titles',
            isLocked: existingTextLayer?.isLocked || false,
            isVisible: existingTextLayer?.isVisible ?? true,
            clips: cleanedTextClips
        });
    }

    return {
        version: 2,
        kind: "projectData",
        layers,
        settings: { activePresetId }
    };
}

/**
 * Flattens the structured ProjectDataV2 (from DB) into a flat list for the UI.
 * @param data The structured project data.
 */
export function flattenTimelineData(data: ProjectDataV2): { items: TimelineItem[], layerCount: number, layers: TimelineLayer[], settings?: { activePresetId?: string } } {
    if (!data || !Array.isArray(data.layers)) {
        return { items: [], layerCount: 2, layers: [] };
    }

    const flatItems: TimelineItem[] = [];

    // [FIX] Separate visual layers from text layer
    const visualLayers = data.layers.filter(l => l.type !== 'text');
    const textLayers = data.layers.filter(l => l.type === 'text');

    // Sort visual layers by order to ensure consistency
    const sortedVisualLayers = [...visualLayers].sort((a, b) => a.order - b.order);

    // Flatten visual layers
    sortedVisualLayers.forEach(layer => {
        if (!layer.clips) return;

        layer.clips.forEach(clip => {
            flatItems.push({
                ...clip,
                layerIndex: layer.order, // Preserve original layer order
                layerId: layer.id
            });
        });
    });

    // [FIX] Flatten text layers with layerIndex = -1
    textLayers.forEach(layer => {
        if (!layer.clips) return;

        layer.clips.forEach(clip => {
            flatItems.push({
                ...clip,
                layerIndex: -1, // [FIX] Text items always have layerIndex = -1
                layerId: layer.id
            });
        });
    });

    return {
        items: flatItems,
        layerCount: sortedVisualLayers.length || 2, // [FIX] Only count visual layers
        layers: [...sortedVisualLayers, ...textLayers], // Include all layers in return
        settings: data.settings
    };
}
