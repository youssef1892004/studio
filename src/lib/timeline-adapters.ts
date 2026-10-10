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

    // [FIX] Group ALL items (including text) by their real layerIndex.
    // Previous code moved all text items to a single order=-1 layer, destroying
    // their individual layerIndex values and making them invisible after reload.
    const layerGroups = new Map<number, TimelineItem[]>();

    // Initialize groups based on manual count to ensure empty layers exist
    for (let i = 0; i < manualLayerCount; i++) {
        layerGroups.set(i, []);
    }

    // Distribute ALL items by their real layerIndex
    items.forEach(item => {
        const idx = item.layerIndex ?? 0;
        if (!layerGroups.has(idx)) {
            layerGroups.set(idx, []);
        }
        layerGroups.get(idx)?.push(item);
    });

    // Create Layer Objects
    const layers: TimelineLayer[] = [];
    const sortedIndices = Array.from(layerGroups.keys()).sort((a, b) => a - b);

    sortedIndices.forEach((originalIndex) => {
        const groupItems = layerGroups.get(originalIndex) || [];

        // Try to find existing layer by Order
        const existingLayer = existingLayers.find(l => l.order === originalIndex);

        // Auto-name: subtitle layers get "Subtitles", others get "Layer N"
        const hasTextItems = groupItems.some(i => i.type === 'text');
        const hasAudioItems = groupItems.some(i => i.type === 'audio' || i.type === 'voice' || i.type === 'music');
        
        let layerType: 'text' | 'visual' | 'audio' = 'visual';
        if (hasTextItems) layerType = 'text';
        else if (hasAudioItems && !groupItems.some(i => i.type === 'video' || i.type === 'image' || i.type === 'scene')) {
            layerType = 'audio';
        }

        const autoName = hasTextItems ? 'Subtitles' : (layerType === 'audio' ? `Audio ${originalIndex + 1}` : `Layer ${originalIndex + 1}`);

        const layerId = existingLayer ? existingLayer.id : `layer-${originalIndex}-${uuidv4().slice(0, 8)}`;

        // Clean up items for storage — KEEP layerIndex so we can restore exactly on load
        const cleanedClips = groupItems.map(item => ({
            ...item,
            layerId: layerId,
            // [CRITICAL] Keep layerIndex in storage so flattenTimelineData can restore it
            layerIndex: originalIndex,
        }));

        layers.push({
            id: layerId,
            type: layerType,
            order: originalIndex, // Preserve original index
            name: existingLayer?.name || autoName,
            isLocked: existingLayer?.isLocked || false,
            isVisible: existingLayer?.isVisible ?? true,
            clips: cleanedClips
        });
    });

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

    // Sort all layers by order
    const sortedLayers = [...data.layers].sort((a, b) => a.order - b.order);

    sortedLayers.forEach(layer => {
        if (!layer.clips) return;

        layer.clips.forEach(clip => {
            flatItems.push({
                ...clip,
                // [CRITICAL FIX] Restore layerIndex from the stored value in the clip.
                // If clip has a stored layerIndex, use it. Otherwise fall back to layer.order.
                // This preserves subtitle clips on their correct rows (e.g. layer 2, 3...).
                layerIndex: clip.layerIndex ?? layer.order,
                layerId: layer.id
            });
        });
    });

    // Count only layers with non-negative order for manualLayerCount
    const nonNegativeLayers = sortedLayers.filter(l => l.order >= 0);
    const maxOrder = nonNegativeLayers.length > 0
        ? Math.max(...nonNegativeLayers.map(l => l.order))
        : 1;

    return {
        items: flatItems,
        layerCount: Math.max(maxOrder + 1, 2), // Ensure at least 2 layers
        layers: sortedLayers,
        settings: data.settings
    };
}
