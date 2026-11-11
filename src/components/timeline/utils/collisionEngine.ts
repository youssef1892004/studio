import { TimelineItem } from '@/lib/types';

export const MIN_CLIP_DURATION = 0.2;

export const isCollidableVisual = (t: TimelineItem['type']) =>
    t === 'video' || t === 'scene' || t === 'image' || t === 'text' || t === 'subtitle';

export const isAudioItemType = (t: TimelineItem['type']) =>
    t === 'music' || t === 'voice' || t === 'audio' || t === 'sfx';

export const resolveResizeCollision = (
    targetItem: TimelineItem,
    candidateStart: number,
    candidateDuration: number,
    items: TimelineItem[],
    direction: 'start' | 'end'
): { start: number; duration: number } => {
    let newStart = Math.max(0, candidateStart);
    let newDuration = Math.max(MIN_CLIP_DURATION, candidateDuration);
    const candidateEnd = newStart + newDuration;

    const isAudio = isAudioItemType(targetItem.type);
    const layerId = targetItem.layerId;
    const layerIndex = targetItem.layerIndex || 0;

    // Find neighbors on the exact same canonical layer (layerId first, layerIndex fallback) within the same media family
    const potentialCollisions = items.filter(i => {
        if (i.id === targetItem.id) return false;
        const sameFamily = isAudio ? isAudioItemType(i.type) : isCollidableVisual(i.type);
        if (!sameFamily) return false;
        if (layerId && i.layerId) {
            return i.layerId === layerId;
        }
        return (i.layerIndex || 0) === layerIndex;
    });

    if (direction === 'end') {
        // Find nearest static neighbor to the right
        const rightNeighbors = potentialCollisions.filter(i => i.start >= targetItem.start - 0.001);
        if (rightNeighbors.length > 0) {
            const minNeighborStart = Math.min(...rightNeighbors.map(i => i.start));
            if (candidateEnd > minNeighborStart) {
                newDuration = Math.max(MIN_CLIP_DURATION, minNeighborStart - newStart);
            }
        }
    } else if (direction === 'start') {
        // Fixed candidate end
        const fixedEnd = targetItem.start + targetItem.duration;
        // Find nearest static neighbor to the left
        const leftNeighbors = potentialCollisions.filter(i => (i.start + i.duration) <= (targetItem.start + targetItem.duration + 0.001));
        if (leftNeighbors.length > 0) {
            const maxNeighborEnd = Math.max(...leftNeighbors.map(i => i.start + i.duration));
            if (newStart < maxNeighborEnd) {
                newStart = maxNeighborEnd;
                newDuration = Math.max(MIN_CLIP_DURATION, fixedEnd - newStart);
            }
        }
    }

    return { start: newStart, duration: newDuration };
};
