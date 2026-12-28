import { useState, useRef, useCallback } from 'react';
import { TimelineItem, TrackType } from '@/lib/types';
import { calculateDropTime, getSnapItemsForTrack } from '../utils/snapEngine';

interface UseTimelineDragProps {
    zoomLevel: number;
    timelineScrollRef: React.RefObject<HTMLDivElement | null>;
    scrollLeftRef: React.MutableRefObject<number>;
    currentTimeRef: React.MutableRefObject<number>;
    videoTrackItems: TimelineItem[];
    selectedItemIds: string[];
    onDragStart?: () => void;
    onValidDrop: (
        dataStr: string,
        files: FileList | null,
        dropTime: number,
        trackType?: TrackType,
        trackId?: string
    ) => void;
}

export const useTimelineDrag = ({
    zoomLevel,
    timelineScrollRef,
    scrollLeftRef,
    currentTimeRef,
    videoTrackItems,
    selectedItemIds,
    onDragStart,
    onValidDrop
}: UseTimelineDragProps) => {
    const [draggingItemId, setDraggingItemId] = useState<string | null>(null);
    const [dragOffsetTime, setDragOffsetTime] = useState<number>(0);
    const [snapLineTime, setSnapLineTime] = useState<number | null>(null);
    const [dragOverTrackId, setDragOverTrackId] = useState<string | null>(null);
    const [draggedMediaKind, setDraggedMediaKind] = useState<'visual' | 'audio' | 'unknown' | null>(null);
    const lastDragComputedDropRef = useRef<{ time: number; snapped: boolean; trackType?: TrackType } | null>(null);

    const detectDraggedMediaKind = useCallback(
        (e: React.DragEvent): 'visual' | 'audio' | 'unknown' | null => {
            const types = Array.from(e.dataTransfer?.types || []);
            if (types.includes('application/x-muejam-media-audio')) return 'audio';
            if (
                types.includes('application/x-muejam-media-video') ||
                types.includes('application/x-muejam-media-image')
            ) {
                return 'visual';
            }
            if (draggingItemId) {
                const dragged = videoTrackItems.find((i) => i.id === draggingItemId);
                if (dragged) {
                    const isAud =
                        dragged.type === 'audio' ||
                        dragged.type === 'voice' ||
                        dragged.type === 'music' ||
                        dragged.type === 'sfx';
                    return isAud ? 'audio' : 'visual';
                }
            }
            if (
                types.includes('application/json') ||
                types.includes('Files') ||
                types.includes('text/plain')
            ) {
                return 'unknown';
            }
            return null;
        },
        [draggingItemId, videoTrackItems]
    );

    const handleDragStart = useCallback((e: React.DragEvent, id: string, type: TrackType, itemStart?: number) => {
        setDraggingItemId(id);
        e.dataTransfer.effectAllowed = 'move';
        const actionType = 'move-video';
        const isSelected = selectedItemIds.includes(id);
        const idsToMove = isSelected ? selectedItemIds : [id];

        let dragOffset = 0;
        if (itemStart !== undefined && timelineScrollRef.current) {
            const rect = timelineScrollRef.current.getBoundingClientRect();
            const rawX = e.clientX - rect.left + scrollLeftRef.current;
            const mouseTime = Math.max(0, rawX / zoomLevel);
            dragOffset = mouseTime - itemStart;
        }
        setDragOffsetTime(dragOffset);

        const dragged = videoTrackItems.find((i) => i.id === id);
        const isAud =
            type === 'music' ||
            dragged?.type === 'audio' ||
            dragged?.type === 'voice' ||
            dragged?.type === 'music' ||
            dragged?.type === 'sfx';
        setDraggedMediaKind(isAud ? 'audio' : 'visual');

        e.dataTransfer.setData('application/json', JSON.stringify({ type: actionType, id, ids: idsToMove, trackType: type, dragOffset }));
        e.dataTransfer.setData('application/x-studo-internal-move', 'true');
        e.dataTransfer.setData(
            isAud ? 'application/x-muejam-media-audio' : 'application/x-muejam-media-video',
            'true'
        );
        onDragStart?.();
    }, [selectedItemIds, videoTrackItems, onDragStart, timelineScrollRef, scrollLeftRef, zoomLevel]);

    const handleDragOverGlobal = useCallback((e: React.DragEvent) => {
        // [DEBUG]
        if (Math.random() < 0.05) console.log('[useTimelineDrag] handleDragOverGlobal');

        if (e.dataTransfer.types.includes('application/layer-index')) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            setSnapLineTime(null);
            return;
        }
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setSnapLineTime(null);
    }, []);

    const handleDragOver = useCallback((e: React.DragEvent, trackType?: TrackType, trackId?: string) => {
        if (e.dataTransfer.types.includes('application/layer-index')) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            setSnapLineTime(null);
            return;
        }

        e.preventDefault();
        // [CRITICAL FIX] Prevent event from bubbling to parent container which overrides dropEffect to 'copy'
        e.stopPropagation();

        e.dataTransfer.dropEffect = draggingItemId ? 'move' : 'copy';

        // [FIX] Synchronous check for internal move using dataTransfer type (bypasses async React state delay)
        const isInternalMove = !!draggingItemId || e.dataTransfer.types.includes('application/x-studo-internal-move');
        const isExternalAdd = !isInternalMove && (
            e.dataTransfer.types.includes('application/json') ||
            e.dataTransfer.types.includes('Files') ||
            e.dataTransfer.types.includes('text/plain') ||
            e.dataTransfer.types.includes('application/x-muejam-media-video') ||
            e.dataTransfer.types.includes('application/x-muejam-media-image') ||
            e.dataTransfer.types.includes('application/x-muejam-media-audio')
        );

        if (!isInternalMove && !isExternalAdd) {
            setSnapLineTime(null);
            setDragOverTrackId(null);
            setDraggedMediaKind(null);
            return;
        }

        const kind = detectDraggedMediaKind(e);
        setDraggedMediaKind(kind);
        setDragOverTrackId(trackId || null);

        e.dataTransfer.dropEffect = isInternalMove ? 'move' : 'copy';
        if (!timelineScrollRef.current) return;

        const snapItems = getSnapItemsForTrack(trackType as TrackType, videoTrackItems);

        const draggedItem = videoTrackItems.find(i => i.id === draggingItemId);

        const result = calculateDropTime(e, {
            zoom: zoomLevel,
            scrollLeft: scrollLeftRef.current,
            container: timelineScrollRef.current,
            items: snapItems,
            draggedId: draggingItemId,
            playhead: currentTimeRef.current,
            enableSnap: true,
            dragOffset: dragOffsetTime,
            draggedDuration: draggedItem?.duration
        });

        lastDragComputedDropRef.current = { ...result, trackType };
        setSnapLineTime(result.snapped ? result.time : null);
    }, [draggingItemId, zoomLevel, timelineScrollRef, scrollLeftRef, currentTimeRef, videoTrackItems, detectDraggedMediaKind, dragOffsetTime]);

    const handleDrop = useCallback((e: React.DragEvent, trackType?: TrackType, trackId?: string) => {
        try {
            e.preventDefault();
            e.stopPropagation();
            setSnapLineTime(null);
            setDragOverTrackId(null);
            setDraggedMediaKind(null);

            if (!timelineScrollRef.current) {
                return;
            }

            const snapItems = trackType ? getSnapItemsForTrack(trackType, videoTrackItems) : videoTrackItems;
            const cached = lastDragComputedDropRef.current;
            const canUseCached = cached && cached.trackType === trackType;

            const draggedItem = videoTrackItems.find(i => i.id === draggingItemId);

            const computed = canUseCached
                ? { time: cached.time, snapped: cached.snapped }
                : calculateDropTime(e, {
                    zoom: zoomLevel,
                    scrollLeft: scrollLeftRef.current,
                    container: timelineScrollRef.current,
                    items: snapItems,
                    draggedId: draggingItemId,
                    playhead: currentTimeRef.current,
                    enableSnap: true,
                    dragOffset: dragOffsetTime,
                    draggedDuration: draggedItem?.duration
                });

            const dropTime = computed.time;
            lastDragComputedDropRef.current = null;

            let dataStr = e.dataTransfer.getData('application/json');
            if (!dataStr) dataStr = e.dataTransfer.getData('text/plain');

            onValidDrop(dataStr, e.dataTransfer.files, dropTime, trackType, trackId);
            setDraggingItemId(null);
        } catch (err) {
            setDraggingItemId(null);
            console.error('[useTimelineDrag] handleDrop THREW ERROR:', err);
        }
    }, [draggingItemId, zoomLevel, timelineScrollRef, scrollLeftRef, currentTimeRef, videoTrackItems, onValidDrop, dragOffsetTime]);

    const resetDragState = useCallback((preserveActiveDrag = false) => {
        setSnapLineTime(null);
        setDragOverTrackId(null);
        if (!preserveActiveDrag) {
            setDraggingItemId(null);
            setDraggedMediaKind(null);
        }
    }, []);

    return {
        draggingItemId,
        snapLineTime,
        dragOverTrackId,
        draggedMediaKind,
        handleDragStart,
        handleDragOverGlobal,
        handleDragOver,
        handleDrop,
        resetDragState
    };
};
