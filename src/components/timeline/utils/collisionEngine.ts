import { TimelineItem } from '@/lib/types';

export const isCollidableVisual = (t: TimelineItem['type']) =>
    t === 'video' || t === 'scene' || t === 'image';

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
    let newDuration = Math.max(0.1, candidateDuration);
    const candidateEnd = newStart + newDuration;

    const isAudio = isAudioItemType(targetItem.type);
    const layerIndex = targetItem.layerIndex || 0;

    // Find neighbors on the exact same layer within the same media family (audio vs visual)
    const potentialCollisions = items.filter(i =>
        i.id !== targetItem.id &&
        (i.layerIndex || 0) === layerIndex &&
        (isAudio ? isAudioItemType(i.type) : isCollidableVisual(i.type))
    );

    if (direction === 'end') {
        // Find nearest static neighbor to the right
        const rightNeighbors = potentialCollisions.filter(i => i.start >= targetItem.start - 0.001);
        if (rightNeighbors.length > 0) {
            const minNeighborStart = Math.min(...rightNeighbors.map(i => i.start));
            if (candidateEnd > minNeighborStart) {
                newDuration = Math.max(0.1, minNeighborStart - newStart);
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
                newDuration = Math.max(0.1, fixedEnd - newStart);
            }
        }
    }

    return { start: newStart, duration: newDuration };
};
