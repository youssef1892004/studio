import { useState, useEffect, useRef, useCallback } from 'react';
import { getVisibleRange, ViewportInfo } from '../utils/viewportEngine';

interface UseViewportEngineProps {
    timelineScrollRef: React.RefObject<HTMLDivElement | null>;
    zoomLevel: number;
}

export const useViewportEngine = ({ timelineScrollRef, zoomLevel }: UseViewportEngineProps) => {
    const [viewport, setViewport] = useState<ViewportInfo>({
        visibleStart: 0,
        visibleEnd: 10, // Safe default
        overscanStart: 0,
        overscanEnd: 10,
        pixelsPerSecond: zoomLevel
    });

    const [viewportWidth, setViewportWidth] = useState<number>(1000);
    const rafRef = useRef<number | null>(null);
    const lastScrollLeftRef = useRef<number>(-1);
    const lastZoomLevelRef = useRef<number>(-1);
    const lastWidthRef = useRef<number>(-1);

    const updateViewport = useCallback(() => {
        if (!timelineScrollRef.current) return;
        
        const scrollLeft = timelineScrollRef.current.scrollLeft;
        const width = timelineScrollRef.current.clientWidth;

        // Skip if nothing changed
        if (
            scrollLeft === lastScrollLeftRef.current &&
            zoomLevel === lastZoomLevelRef.current &&
            width === lastWidthRef.current
        ) {
            return;
        }

        const newViewport = getVisibleRange(scrollLeft, width, zoomLevel);
        
        if (rafRef.current !== null) {
            cancelAnimationFrame(rafRef.current);
        }

        rafRef.current = requestAnimationFrame(() => {
            setViewport(newViewport);
            setViewportWidth(width || 1000);
            lastScrollLeftRef.current = scrollLeft;
            lastZoomLevelRef.current = zoomLevel;
            lastWidthRef.current = width;
            rafRef.current = null;
        });

    }, [timelineScrollRef, zoomLevel]);

    // Update viewport when zoomLevel changes
    useEffect(() => {
        updateViewport();
    }, [zoomLevel, updateViewport]);

    // Attach scroll + resize listeners so panel opens/resizes immediately refresh visible items
    useEffect(() => {
        const el = timelineScrollRef.current;
        if (!el) return;

        const handleScrollOrResize = () => {
            updateViewport();
        };

        el.addEventListener('scroll', handleScrollOrResize, { passive: true });
        let ro: ResizeObserver | null = null;
        if (typeof ResizeObserver !== 'undefined') {
            ro = new ResizeObserver(handleScrollOrResize);
            ro.observe(el);
        } else if (typeof window !== 'undefined') {
            window.addEventListener('resize', handleScrollOrResize);
        }
        
        // Initial setup
        updateViewport();

        return () => {
            el.removeEventListener('scroll', handleScrollOrResize);
            if (ro) ro.disconnect();
            else if (typeof window !== 'undefined') {
                window.removeEventListener('resize', handleScrollOrResize);
            }
            if (rafRef.current !== null) {
                cancelAnimationFrame(rafRef.current);
            }
        };
    }, [timelineScrollRef, updateViewport]);

    return { viewport, viewportWidth };
};
