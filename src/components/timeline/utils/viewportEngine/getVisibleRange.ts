import { getOverscan } from './getOverscan';

export interface ViewportInfo {
    visibleStart: number;
    visibleEnd: number;
    overscanStart: number;
    overscanEnd: number;
    pixelsPerSecond: number;
}

export const getVisibleRange = (
    scrollLeft: number,
    viewportWidth: number,
    zoomLevel: number // zoomLevel is pixelsPerSecond
): ViewportInfo => {
    const overscanPx = getOverscan(viewportWidth);
    
    // Exact visible range
    const visibleStart = Math.max(0, scrollLeft / zoomLevel);
    const visibleEnd = (scrollLeft + viewportWidth) / zoomLevel;
    
    // Overscan range (buffered)
    const overscanStart = Math.max(0, (scrollLeft - overscanPx) / zoomLevel);
    const overscanEnd = (scrollLeft + viewportWidth + overscanPx) / zoomLevel;

    return {
        visibleStart,
        visibleEnd,
        overscanStart,
        overscanEnd,
        pixelsPerSecond: zoomLevel
    };
};
