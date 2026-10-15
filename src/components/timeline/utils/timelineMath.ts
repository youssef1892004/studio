/**
 * Pure Math utilities for Timeline calculations
 */

export const timeToPixels = (time: number, zoomLevel: number): number => {
    return time * zoomLevel;
};

export const pixelsToTime = (pixels: number, zoomLevel: number): number => {
    return Math.max(0, pixels / zoomLevel);
};

export const clampTime = (time: number, min: number, max: number): number => {
    return Math.min(Math.max(time, min), max);
};

export const quantize = (value: number, step: number): number => {
    return Math.round(value / step) * step;
};

export const normalizeTime = (time: number): number => {
    // Ensures time is a clean float up to 3 decimal places to avoid floating point drift
    return Math.round(time * 1000) / 1000;
};

export const quantizeToFrame = (time: number, fps: number = 30): number => {
    if (!Number.isFinite(time) || time <= 0) return 0;
    return Math.round(time * fps) / fps;
};

export const snapThreshold = (zoomLevel: number, thresholdPx: number = 15): number => {
    return thresholdPx / zoomLevel;
};

export const calculateVisibleRange = (
    scrollLeft: number,
    containerWidth: number,
    zoomLevel: number,
    bufferPx: number = 200
): { visibleStart: number; visibleEnd: number } => {
    const startPx = Math.max(0, scrollLeft - bufferPx);
    const endPx = scrollLeft + containerWidth + bufferPx;
    
    return {
        visibleStart: pixelsToTime(startPx, zoomLevel),
        visibleEnd: pixelsToTime(endPx, zoomLevel)
    };
};

export const calculateViewportTime = (
    clientX: number,
    containerRectLeft: number,
    scrollLeft: number,
    zoomLevel: number
): number => {
    const relativeX = clientX - containerRectLeft;
    const absoluteX = relativeX + scrollLeft;
    return pixelsToTime(absoluteX, zoomLevel);
};
