import { useState, useCallback } from 'react';
import { TimelineItem } from '../../../lib/types';

export interface SelectionBox {
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
}

export interface TrackLayout {
    id: string;
    layerId?: string;
    type: string;
    top: number;
    bottom: number;
    height: number;
    order?: number;
}

const isAudioClipType = (type?: string) =>
    type === 'music' || type === 'voice' || type === 'audio' || type === 'sfx';

export const useTimelineSelection = () => {
    const [selectionBox, setSelectionBox] = useState<SelectionBox | null>(null);

    const startSelection = useCallback((x: number, y: number) => {
        setSelectionBox({ startX: x, startY: y, currentX: x, currentY: y });
    }, []);

    const updateSelection = useCallback((x: number, y: number) => {
        setSelectionBox(prev => prev ? { ...prev, currentX: x, currentY: y } : null);
    }, []);

    const finishSelection = useCallback((
        items: TimelineItem[],
        trackLayouts: TrackLayout[],
        zoomLevel: number,
        isMultiAdd: boolean,
        currentSelection: string[]
    ) => {
        if (!selectionBox) return currentSelection;
        
        const boxLeft = Math.min(selectionBox.startX, selectionBox.currentX);
        const boxRight = Math.max(selectionBox.startX, selectionBox.currentX);
        const boxTop = Math.min(selectionBox.startY, selectionBox.currentY);
        const boxBottom = Math.max(selectionBox.startY, selectionBox.currentY);

        const startTime = boxLeft / zoomLevel;
        const endTime = boxRight / zoomLevel;

        // Find which tracks intersect the box vertically
        const intersectingTracks = trackLayouts.filter(t => 
            boxBottom >= t.top && boxTop <= t.bottom
        );

        const selectedIds: string[] = [];

        for (const item of items) {
            // Check Time Intersection (Partial intersection)
            const timeIntersects = item.start < endTime && (item.start + (item.duration || 5)) > startTime;
            if (!timeIntersects) continue;

            // Check Layer Intersection (canonical layerId first, order fallback)
            const itemIsAudio = isAudioClipType(item.type);
            const trackMatch = intersectingTracks.some(t => {
                const trackIsAudio = t.type === 'music' || t.type === 'audio';
                if (trackIsAudio !== itemIsAudio) return false;
                if (t.layerId && item.layerId) {
                    return item.layerId === t.layerId;
                }
                return (item.layerIndex ?? 0) === (t.order ?? 0);
            });

            if (trackMatch) {
                selectedIds.push(item.id);
            }
        }

        setSelectionBox(null);

        // If dragging over nothing and not holding Shift, clear selection
        if (selectedIds.length === 0 && !isMultiAdd) {
            return [];
        }

        if (isMultiAdd) {
            return Array.from(new Set([...currentSelection, ...selectedIds]));
        }
        return selectedIds;
    }, [selectionBox]);

    return {
        selectionBox,
        startSelection,
        updateSelection,
        finishSelection
    };
};
