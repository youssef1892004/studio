import { TimelineItem } from '@/lib/types';
import { ViewportInfo } from './getVisibleRange';

/**
 * Finds all visible items for a specific track using Binary Search.
 * Defensively ensures ascending `start` order if items arrive out of chronological order
 * (e.g. parallel AI streaming scenes or multi-clip drops), preventing early-break clip loss.
 */
export const getVisibleItems = (
    sortedTrackItems: TimelineItem[],
    viewport: ViewportInfo
): TimelineItem[] => {
    if (sortedTrackItems.length === 0) return [];

    // Check monotonic `start` order in one linear scan; sort copy only if out-of-order.
    let isSorted = true;
    for (let i = 1; i < sortedTrackItems.length; i++) {
        if (sortedTrackItems[i].start < sortedTrackItems[i - 1].start) {
            isSorted = false;
            break;
        }
    }
    const items = isSorted
        ? sortedTrackItems
        : sortedTrackItems.slice().sort((a, b) => a.start - b.start);

    let low = 0;
    let high = items.length - 1;
    let startIndex = 0;

    // 1. Binary Search: Find the first item that starts AFTER or AT the overscanStart
    while (low <= high) {
        const mid = Math.floor((low + high) / 2);
        if (items[mid].start >= viewport.overscanStart) {
            startIndex = mid;
            high = mid - 1; // Look left to find the earliest one
        } else {
            low = mid + 1; // Look right
        }
    }

    // 2. Walk backwards to catch items that started BEFORE overscanStart but stretch into the viewport.
    let actualStart = startIndex;
    for (let i = startIndex - 1; i >= 0; i--) {
        const item = items[i];
        if (item.start + item.duration >= viewport.overscanStart) {
            // It intersects! Include it.
            actualStart = i;
        } else if (startIndex - i > 8) {
            // Check backwards window for overlapping clips in the same track
            break;
        }
    }

    // 3. Walk forwards and collect items until they start AFTER the overscanEnd.
    const visible: TimelineItem[] = [];
    for (let i = actualStart; i < items.length; i++) {
        const item = items[i];
        
        if (item.start > viewport.overscanEnd) {
            break;
        }

        // Include if it intersects
        if (item.start + item.duration >= viewport.overscanStart) {
            visible.push(item);
        }
    }

    return visible;
};
