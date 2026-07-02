export const getOverscan = (viewportWidth: number): number => {
    // overscan = max(viewportWidth * 0.25, 300)
    return Math.max(viewportWidth * 0.25, 300);
};
