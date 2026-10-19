import { TimelineItem, TrackType } from '@/lib/types';

export type SnapPoint = {
    time: number;
    type: 'clip-start' | 'clip-end' | 'playhead';
};

export const SNAP_THRESHOLD_PX = 15;

export const getSnapPoints = (
    items: TimelineItem[],
    draggedItemId: string | null,
    playheadTime: number
): SnapPoint[] => {
    const points: SnapPoint[] = [{ time: playheadTime, type: 'playhead' }];
    items.forEach(item => {
        if (item.id === draggedItemId) return;
        points.push({ time: item.start, type: 'clip-start' });
        points.push({ time: item.start + (item.duration || 0), type: 'clip-end' });
    });
    return points;
};

export const calculateDropTime = (
    e: React.DragEvent,
    opts: {
        zoom: number;
        scrollLeft: number;
        container: HTMLDivElement;
        items: TimelineItem[];
        draggedId: string | null;
        playhead: number;
        enableSnap?: boolean;
        dragOffset?: number;
        draggedDuration?: number;
    }
): { time: number; snapped: boolean } => {
    const rect = opts.container.getBoundingClientRect();
    const rawX = e.clientX - rect.left + opts.scrollLeft;
    const rawTime = Math.max(0, rawX / opts.zoom);

    const dragOffset = opts.dragOffset || 0;
    const duration = opts.draggedDuration || 0;
    
    const clipStartRaw = Math.max(0, rawTime - dragOffset);
    const clipEndRaw = clipStartRaw + duration;

    if (opts.enableSnap === false) {
        return { time: clipStartRaw, snapped: false };
    }

    let time = clipStartRaw;
    let snapped = false;

    const threshold = SNAP_THRESHOLD_PX / opts.zoom;
    const points = getSnapPoints(opts.items, opts.draggedId, opts.playhead);

    let best: { time: number; diff: number; target: 'start' | 'end' } | null = null;

    for (const p of points) {
        // Check snap to clip start
        const diffStart = Math.abs(p.time - clipStartRaw);
        if (diffStart < threshold && (!best || diffStart < best.diff)) {
            best = { time: p.time, diff: diffStart, target: 'start' };
        }
        
        // Check snap to clip end
        if (duration > 0) {
            const diffEnd = Math.abs(p.time - clipEndRaw);
            if (diffEnd < threshold && (!best || diffEnd < best.diff)) {
                best = { time: p.time, diff: diffEnd, target: 'end' };
            }
        }
    }

    if (best) {
        if (best.target === 'start') {
            time = best.time;
        } else {
            time = Math.max(0, best.time - duration);
        }
        snapped = true;
    }

    return { time, snapped };
};

export const getSnapItemsForTrack = (
    trackType: TrackType | undefined,
    videoTrackItems: TimelineItem[]
): TimelineItem[] => {
    return videoTrackItems.filter(item => {
        if (trackType === 'video') return item.type === 'video' || item.type === 'scene' || item.type === 'image' || item.type === 'text';
        // Music/Audio tracks snap to audio/music/voice/sfx items
        if (trackType === 'music') return item.type === 'audio' || item.type === 'music' || item.type === 'voice' || item.type === 'sfx';
        if (trackType === 'text') return item.type === 'text';
        return false;
    });
};
