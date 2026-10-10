import { TimelineItem } from '@/lib/types';
import { ViewportInfo } from './getVisibleRange';

/**
 * Finds all visible items for a specific track using Binary Search.
 * Assuming `sortedTrackItems` is sorted by `item.start` ascending.
 * Complexity: O(log n + k) where k is the number of visible items.
 */
export const getVisibleItems = (
    sortedTrackItems: TimelineItem[],
    viewport: ViewportInfo
): TimelineItem[] => {
    if (sortedTrackItems.length === 0) return [];

    let low = 0;
    let high = sortedTrackItems.length - 1;
    let startIndex = 0;

    // 1. Binary Search: Find the first item that starts AFTER or AT the overscanStart
    while (low <= high) {
        const mid = Math.floor((low + high) / 2);
        if (sortedTrackItems[mid].start >= viewport.overscanStart) {
            startIndex = mid;
            high = mid - 1; // Look left to find the earliest one
        } else {
            low = mid + 1; // Look right
        }
    }

    // 2. Walk backwards to catch items that started BEFORE overscanStart but stretch into the viewport.
    // In a single track, clips rarely overlap, so this loop usually runs 0 or 1 time.
    let actualStart = startIndex;
    for (let i = startIndex - 1; i >= 0; i--) {
        const item = sortedTrackItems[i];
        if (item.start + item.duration >= viewport.overscanStart) {
            // It intersects! Include it.
            actualStart = i;
        } else {
            // Since clips are mostly sequential, we can afford a heuristic break.
            // If an item ends before the viewport, earlier items probably do too.
            // But we'll check up to 5 items backwards just in case of layered overlaps within the same track.
            if (startIndex - i > 5) break; 
        }
    }

    // 3. Walk forwards and collect items until they start AFTER the overscanEnd.
    const visible: TimelineItem[] = [];
    for (let i = actualStart; i < sortedTrackItems.length; i++) {
        const item = sortedTrackItems[i];
        
        if (item.start > viewport.overscanEnd) {
            // Safe to break because array is sorted by start!
            break;
        }

        // Include if it intersects
        if (item.start + item.duration >= viewport.overscanStart) {
            visible.push(item);
        }
    }

    return visible;
};
