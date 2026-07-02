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

    const rafRef = useRef<number | null>(null);
    const lastScrollLeftRef = useRef<number>(-1);
    const lastZoomLevelRef = useRef<number>(-1);

    const updateViewport = useCallback(() => {
        if (!timelineScrollRef.current) return;
        
        const scrollLeft = timelineScrollRef.current.scrollLeft;
        const width = timelineScrollRef.current.clientWidth;

        // Skip if nothing changed
        if (scrollLeft === lastScrollLeftRef.current && zoomLevel === lastZoomLevelRef.current) {
            return;
        }

        const newViewport = getVisibleRange(scrollLeft, width, zoomLevel);
        
        // Throttling: If scrolling is super fast, we only update state at screen refresh rate
        // But React 18 batches state updates anyway. Using rAF ensures we don't trigger too many React renders per frame.
        if (rafRef.current !== null) {
            cancelAnimationFrame(rafRef.current);
        }

        rafRef.current = requestAnimationFrame(() => {
            setViewport(newViewport);
            lastScrollLeftRef.current = scrollLeft;
            lastZoomLevelRef.current = zoomLevel;
            rafRef.current = null;
        });

    }, [timelineScrollRef, zoomLevel]);

    // Update viewport when zoomLevel changes
    useEffect(() => {
        updateViewport();
    }, [zoomLevel, updateViewport]);

    // Attach scroll listener
    useEffect(() => {
        const el = timelineScrollRef.current;
        if (!el) return;

        const handleScroll = () => {
            updateViewport();
        };

        el.addEventListener('scroll', handleScroll, { passive: true });
        
        // Initial setup
        updateViewport();

        return () => {
            el.removeEventListener('scroll', handleScroll);
            if (rafRef.current !== null) {
                cancelAnimationFrame(rafRef.current);
            }
        };
    }, [timelineScrollRef, updateViewport]);

    return { viewport };
};
