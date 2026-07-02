import { TimelineItem } from '@/lib/types';

export const isCollidableVisual = (t: TimelineItem['type']) =>
    t === 'video' || t === 'scene' || t === 'image';

export const resolveResizeCollision = (
    targetItem: TimelineItem,
    candidateStart: number,
    candidateDuration: number,
    items: TimelineItem[],
    direction: 'start' | 'end'
): { start: number; duration: number } => {
    let newStart = candidateStart;
    let newDuration = candidateDuration;
    const candidateEnd = newStart + newDuration;

    // Find neighbors on the same layer
    const layerIndex = targetItem.layerIndex || 0;
    const potentialCollisions = items.filter(i =>
        i.id !== targetItem.id &&
        (i.layerIndex || 0) === layerIndex &&
        isCollidableVisual(i.type)
    );

    // Check for overlaps using stable direction
    for (const other of potentialCollisions) {
        const otherEnd = other.start + other.duration;

        // Collision Case 1: Dragging Start (Left Handle)
        if (direction === 'start') {
            // Check if we're overlapping with a clip to the left
            if (otherEnd > candidateStart && other.start < candidateStart) {
                // We are expanding into `other`. Clamp to `other.end`
                newStart = otherEnd;
                newDuration = candidateEnd - newStart;
            }
        }

        // Collision Case 2: Dragging End (Right Handle)
        if (direction === 'end') {
            // Check if we're overlapping with a clip to the right
            if (other.start < candidateEnd && otherEnd > candidateEnd) {
                // We are expanding into `other`. Clamp to `other.start`
                newDuration = other.start - newStart;
            }
        }
    }

    return { start: newStart, duration: newDuration };
};
