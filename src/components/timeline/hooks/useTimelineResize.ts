import { useState, useCallback, useRef, useEffect } from 'react';
import { TimelineItem } from '@/lib/types';
import { MIN_CLIP_DURATION, resolveResizeCollision } from '../utils/collisionEngine';
import { MediaClassifier } from '@/lib/media/MediaClassifier';

interface UseTimelineResizeProps {
    zoomLevel: number;
    timelineScrollRef?: React.RefObject<HTMLDivElement | null>;
    scrollLeftRef?: React.MutableRefObject<number>;
    videoTrackItems: TimelineItem[];
    isItemLocked?: (item: TimelineItem) => boolean;
    onResizeUpdate: (item: TimelineItem, newStart: number, newDuration: number, finalOffset: number) => void;
    onResizeStart?: () => void;
    onResizeComplete: () => void;
}

export const useTimelineResize = ({
    zoomLevel,
    timelineScrollRef,
    scrollLeftRef,
    videoTrackItems,
    isItemLocked,
    onResizeUpdate,
    onResizeStart,
    onResizeComplete
}: UseTimelineResizeProps) => {
    const [isResizing, setIsResizing] = useState(false);
    const [resizeItem, setResizeItem] = useState<TimelineItem | null>(null);
    const [resizeHandle, setResizeHandle] = useState<'start' | 'end' | null>(null);
    const [initialMouseX, setInitialMouseX] = useState(0);
    const [initialScrollLeft, setInitialScrollLeft] = useState(0);
    const [initialItemStart, setInitialItemStart] = useState(0);
    const [initialItemDuration, setInitialItemDuration] = useState(0);

    // Keep track of the latest props without triggering re-renders in handleResize
    const stateRef = useRef<{ zoomLevel: number, videoTrackItems: TimelineItem[], isItemLocked?: (item: TimelineItem) => boolean, onResizeUpdate: Function, onResizeComplete: Function, onResizeStart?: Function }>({ zoomLevel, videoTrackItems, isItemLocked, onResizeUpdate, onResizeComplete, onResizeStart });
    stateRef.current = { zoomLevel, videoTrackItems, isItemLocked, onResizeUpdate, onResizeComplete, onResizeStart };

    const handleResizeStart = useCallback((e: React.MouseEvent, item: TimelineItem, handle: 'start' | 'end') => {
        e.preventDefault();
        e.stopPropagation();
        if (stateRef.current.isItemLocked?.(item)) {
            return;
        }
        setIsResizing(true);
        setResizeItem(item);
        setResizeHandle(handle);
        setInitialMouseX(e.clientX);
        setInitialScrollLeft(scrollLeftRef?.current || 0);
        setInitialItemStart(item.start);
        setInitialItemDuration(Number.isFinite(item.duration) && item.duration > 0 ? item.duration : 5);
        stateRef.current.onResizeStart?.();
    }, [scrollLeftRef]);

    const handleResize = useCallback((e: MouseEvent) => {
        if (!isResizing || !resizeItem || !resizeHandle) return;
        if (stateRef.current.isItemLocked?.(resizeItem)) return;

        const { zoomLevel, videoTrackItems, onResizeUpdate } = stateRef.current;
        const currentScrollLeft = scrollLeftRef?.current || 0;
        const scrollDelta = currentScrollLeft - initialScrollLeft;
        const deltaX = (e.clientX - initialMouseX + scrollDelta) / zoomLevel;

        const minDur = MIN_CLIP_DURATION;
        let proposedStart = initialItemStart;
        let proposedDuration = initialItemDuration;
        let proposedOffset = resizeItem.mediaStartOffset ?? 0;

        // Image and text clips have NO source media bounds and can be extended freely!
        const isImageOrText = resizeItem.type === 'image' || resizeItem.type === 'text' || MediaClassifier.isImage(resizeItem);
        const isMedia = resizeItem.type === 'video' || resizeItem.type === 'scene' || resizeItem.type === 'music' || resizeItem.type === 'voice' || resizeItem.type === 'audio' || resizeItem.type === 'sfx';

        const sourceDuration = isImageOrText
            ? Infinity
            : (resizeItem.sourceDuration && resizeItem.sourceDuration > 0 ? resizeItem.sourceDuration : Infinity);
        const initialOffset = resizeItem.mediaStartOffset ?? 0;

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

    }, [isResizing, resizeItem, resizeHandle, initialMouseX, initialScrollLeft, initialItemStart, initialItemDuration, scrollLeftRef]);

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
