import { useState, useCallback, useRef, useEffect } from 'react';
import { TimelineItem } from '@/lib/types';
import { resolveResizeCollision } from '../utils/collisionEngine';

interface UseTimelineResizeProps {
    zoomLevel: number;
    videoTrackItems: TimelineItem[];
    onResizeUpdate: (item: TimelineItem, newStart: number, newDuration: number, finalOffset: number) => void;
    onResizeStart?: () => void;
    onResizeComplete: () => void;
}

export const useTimelineResize = ({
    zoomLevel,
    videoTrackItems,
    onResizeUpdate,
    onResizeStart,
    onResizeComplete
}: UseTimelineResizeProps) => {
    const [isResizing, setIsResizing] = useState(false);
    const [resizeItem, setResizeItem] = useState<TimelineItem | null>(null);
    const [resizeHandle, setResizeHandle] = useState<'start' | 'end' | null>(null);
    const [initialMouseX, setInitialMouseX] = useState(0);
    const [initialItemStart, setInitialItemStart] = useState(0);
    const [initialItemDuration, setInitialItemDuration] = useState(0);

    // Keep track of the latest props without triggering re-renders in handleResize
    const stateRef = useRef<{ zoomLevel: number, videoTrackItems: TimelineItem[], onResizeUpdate: Function, onResizeComplete: Function, onResizeStart?: Function }>({ zoomLevel, videoTrackItems, onResizeUpdate, onResizeComplete, onResizeStart });
    stateRef.current = { zoomLevel, videoTrackItems, onResizeUpdate, onResizeComplete, onResizeStart };

    const handleResizeStart = useCallback((e: React.MouseEvent, item: TimelineItem, handle: 'start' | 'end') => {
        e.preventDefault();
        e.stopPropagation();
        setIsResizing(true);
        setResizeItem(item);
        setResizeHandle(handle);
        setInitialMouseX(e.clientX);
        setInitialItemStart(item.start);
        setInitialItemDuration(item.duration || 0);
        stateRef.current.onResizeStart?.();
    }, []);

    const handleResize = useCallback((e: MouseEvent) => {
        if (!isResizing || !resizeItem || !resizeHandle) return;

        const { zoomLevel, videoTrackItems, onResizeUpdate } = stateRef.current;
        const deltaX = (e.clientX - initialMouseX) / zoomLevel;

        const minDur = 0.1;
        let proposedStart = initialItemStart;
        let proposedDuration = initialItemDuration;
        let proposedOffset = resizeItem.mediaStartOffset ?? 0;

        const sourceDuration = resizeItem.sourceDuration ?? Infinity;
        const initialOffset = resizeItem.mediaStartOffset ?? 0;
        const isMedia = resizeItem.type === 'video' || resizeItem.type === 'music';

        if (resizeHandle === 'start') {
            proposedStart = initialItemStart + deltaX;
            proposedDuration = initialItemDuration - deltaX;
            if (isMedia) {
                proposedOffset = initialOffset + deltaX;
            }

            if (proposedDuration < minDur) {
                proposedStart = initialItemStart + (initialItemDuration - minDur);
                proposedDuration = minDur;
                proposedOffset = initialOffset + (initialItemDuration - minDur);
            }

            if (isMedia && proposedOffset < 0) {
                const shift = proposedStart - initialItemStart;
                proposedOffset = 0;
                proposedStart = initialItemStart - initialOffset;
                proposedDuration = initialItemDuration + initialOffset;
            }

            const maxDurAllowed = (sourceDuration === Infinity) ? Infinity : Math.max(minDur, sourceDuration - proposedOffset);
            if (proposedDuration > maxDurAllowed) {
                proposedStart = initialItemStart - (maxDurAllowed - initialItemDuration);
                proposedDuration = maxDurAllowed;
                proposedOffset = 0;
            }

            if (proposedStart < 0) {
                proposedDuration = proposedDuration + proposedStart;
                proposedOffset = proposedOffset + proposedStart;
                proposedStart = 0;
            }
        } else {
            proposedDuration = initialItemDuration + deltaX;
            if (proposedDuration < minDur) {
                proposedDuration = minDur;
            }
            const offset = resizeItem.mediaStartOffset ?? 0;
            const sourceMaxDuration = sourceDuration === Infinity ? Infinity : Math.max(minDur, sourceDuration - offset);
            
            if (proposedDuration > sourceMaxDuration) {
                proposedDuration = sourceMaxDuration;
            }
        }

        const safeState = resolveResizeCollision(resizeItem, proposedStart, proposedDuration, videoTrackItems, resizeHandle);
        
        let finalOffset = proposedOffset;
        if (resizeHandle === 'start') {
            const finalShift = safeState.start - initialItemStart;
            if (isMedia) {
                finalOffset = initialOffset + finalShift;
            }
            if (finalOffset < 0) finalOffset = 0;
        }

        onResizeUpdate(resizeItem, safeState.start, safeState.duration, finalOffset);

    }, [isResizing, resizeItem, resizeHandle, initialMouseX, initialItemStart, initialItemDuration]);

    const handleResizeEnd = useCallback(() => {
        setIsResizing(false);
        setResizeItem(null);
        setResizeHandle(null);
        stateRef.current.onResizeComplete();
    }, []);

    useEffect(() => {
        if (isResizing) {
            window.addEventListener('mousemove', handleResize);
            window.addEventListener('mouseup', handleResizeEnd);
            return () => {
                window.removeEventListener('mousemove', handleResize);
                window.removeEventListener('mouseup', handleResizeEnd);
            };
        }
    }, [isResizing, handleResize, handleResizeEnd]);

    return {
        isResizing,
        handleResizeStart,
        handleResize,
        handleResizeEnd
    };
};
