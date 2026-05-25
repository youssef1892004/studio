'use client';

import { Voice, StudioBlock, TimelineItem, TimelineLayer } from '@/lib/types';
import { MAX_TIMELINE_DURATION } from '@/lib/constants';
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { v4 as uuidv4 } from 'uuid';
import dynamic from 'next/dynamic';
import { Play, Pause, ZoomIn, ZoomOut, Volume2, VolumeX, Eye, EyeOff, Lock, Unlock, Scissors, ChevronRight, ChevronLeft, Settings, SkipBack, SkipForward, Plus, Wand2, Trash2, Undo2, Redo2, MousePointer2, Layers } from 'lucide-react';

// --- Timeline Audio Player Component ---
const TimelineAudioPlayer = React.memo(({ item, currentTime, isPlaying, playbackRate, masterVolume }: any) => {
    const audioRef = useRef<HTMLAudioElement>(null);
    const lastIdRef = useRef<string | null>(null);

    useEffect(() => {
        if (!audioRef.current || !item) return;
        const el = audioRef.current;

        // 1. Resolve URL
        let url = item.audioUrl || item.src || item.url || '';
        
        if (!url) return;
        
        const targetSrc = url.startsWith('http')
            ? `/api/asset-proxy?url=${encodeURIComponent(url)}`
            : url;

        // 2. Set src if changed
        if (lastIdRef.current !== item.id || !el.src) {
            lastIdRef.current = item.id;
            el.src = targetSrc;
            if (isPlaying) el.play().catch(() => {});
        }

        // 3. Sync Time
        const itemOffset = item.mediaStartOffset || 0;
        const trackOffset = Math.max(0, currentTime - item.start + itemOffset);
        if (Math.abs(el.currentTime - trackOffset) > 0.25) {
            el.currentTime = trackOffset;
        }

        // 4. Sync Speed
        const itemSpeed = item.playbackRate ?? 1;
        const finalRate = playbackRate * itemSpeed;
        if (Math.abs(el.playbackRate - finalRate) > 0.01) {
            el.playbackRate = finalRate;
        }

        // 5. Sync Volume
        const tInClip = Math.max(0, currentTime - item.start);
        const clipDur = Math.max(0.001, item.duration);
        const baseVol = item.isMuted ? 0 : (item.volume ?? 1);
        const fadeIn = item.fadeIn ?? 0;
        const fadeOut = item.fadeOut ?? 0;
        
        let multiplier = 1;
        if (tInClip < fadeIn) multiplier = tInClip / fadeIn;
        else if (tInClip > clipDur - fadeOut) multiplier = (clipDur - tInClip) / fadeOut;
        multiplier = Math.max(0, Math.min(1, multiplier));

        const vol = Math.max(0, Math.min(1, baseVol * multiplier * masterVolume));
        if (Math.abs(el.volume - vol) > 0.01) {
            el.volume = vol;
        }

        // 6. Play/Pause
        if (isPlaying && el.paused) {
            el.play().catch(() => {});
        } else if (!isPlaying && !el.paused) {
            el.pause();
        }
    }, [item, currentTime, isPlaying, playbackRate, masterVolume]);

    return <audio ref={audioRef} preload="auto" className="hidden" />;
});
import toast from 'react-hot-toast';
import Button from '@/components/ui/Button';
import { usePerformance } from '@/contexts/PerformanceContext';

// Import WaveformSegment dynamically
// Import WaveformSegment dynamically
const WaveformSegment = dynamic(() => import('./WaveformSegment'), { ssr: false });
const CreatorModeOverlay = dynamic(() => import('./timeline/CreatorModeOverlay'), { ssr: false });

const TRACK_HEIGHT = 80;

// --- Types & Mock Data ---

type TrackType = 'image' | 'video' | 'scene' | 'voice' | 'effect' | 'text' | 'music';

interface Track {
    id: string;
    type: TrackType;
    name: string;
    isMuted?: boolean;
    isHidden?: boolean;
    isLocked?: boolean;
    items: TimelineItem[];
}



// --- Helper Components ---

const toProxiedUrl = (url: string, kind: 'audio' | 'video') => {
    if (!url) return url;

    // blob/local/relative
    if (!url.startsWith('http')) return url;

    return kind === 'audio'
        ? `/api/proxy-audio?url=${encodeURIComponent(url)}`
        : `/api/asset-proxy?url=${encodeURIComponent(url)}`;
};

// [FIX] Normalize cache key to avoid cache misses on proxied vs raw URLs
// Helper to resolve media dimensions
export const resolveMediaDimensions = (url: string, kind: 'video' | 'image'): Promise<{ width: number; height: number }> => {
    return new Promise((resolve, reject) => {
        // Validation
        if (!url || typeof url !== 'string') {
            return resolve({ width: 1920, height: 1080 }); // Default
        }

        // Normalize URL (reuse logic if possible, or simplified)
        let finalUrl = url;
        // Check if it's a proxied URL and extract the actual URL
        if (url.includes('/api/proxy?url=')) {
            try {
                const match = url.match(/url=([^&]*)/);
                if (match && match[1]) {
                    finalUrl = decodeURIComponent(match[1]);
                }
            } catch (e) {
                // Keep original if fail
            }
        }

        // Ensure CORS if needed (though new object shouldn't need it for metadata if just loading)
        // For video
        if (kind === 'video') {
            const video = document.createElement('video');
            video.preload = 'metadata';
            video.muted = true;
            video.playsInline = true;
            video.crossOrigin = 'anonymous'; // Important for CORS

            const onLoadedMetadata = () => {
                if (video.videoWidth && video.videoHeight) {
                    resolve({ width: video.videoWidth, height: video.videoHeight });
                } else {
                    resolve({ width: 1920, height: 1080 });
                }
                cleanup();
            };

            const onError = () => {
                resolve({ width: 1920, height: 1080 });
                cleanup();
            };

            const cleanup = () => {
                video.removeEventListener('loadedmetadata', onLoadedMetadata);
                video.removeEventListener('error', onError);
                video.removeAttribute('src');
                video.load();
            };

            video.addEventListener('loadedmetadata', onLoadedMetadata);
            video.addEventListener('error', onError);

            // Timeout
            setTimeout(() => {
                cleanup();
                resolve({ width: 1920, height: 1080 }); // Fallback on timeout
            }, 5000);

            video.src = finalUrl;
        }
        // For Image
        else {
            const img = new Image();
            img.crossOrigin = 'anonymous';

            const onLoad = () => {
                if (img.naturalWidth && img.naturalHeight) {
                    resolve({ width: img.naturalWidth, height: img.naturalHeight });
                } else {
                    resolve({ width: 1920, height: 1080 });
                }
                cleanup();
            };

            const onError = () => {
                resolve({ width: 1920, height: 1080 });
                cleanup();
            };

            const cleanup = () => {
                img.onload = null;
                img.onerror = null;
            };

            img.onload = onLoad;
            img.onerror = onError;

            // Timeout
            setTimeout(() => {
                cleanup();
                resolve({ width: 1920, height: 1080 });
            }, 5000);

            img.src = finalUrl;
        }
    });
};

const normalizeCacheKey = (url: string) => {
    if (!url) return '';
    try {
        // 1. If it's our proxy, extract inner URL
        if (url.includes('/api/proxy-audio') || url.includes('/api/asset-proxy')) {
            const match = url.match(/[?&]url=([^&]+)/);
            if (match && match[1]) {
                return decodeURIComponent(match[1]).split('?')[0];
            }
        }
        // 2. Otherwise just strip query params
        return url.split('?')[0];
    } catch {
        return url;
    }
};

const resolveMediaDuration = (url: string, kind: 'audio' | 'video'): Promise<number> => {
    return new Promise((resolve, reject) => {
        const el = kind === 'video' ? document.createElement('video') : document.createElement('audio');

        el.preload = 'metadata';
        el.muted = true;
        // @ts-ignore
        el.playsInline = true;

        const cleanup = () => {
            el.onloadedmetadata = null;
            el.onerror = null;
            try {
                el.pause();
            } catch { }
            el.removeAttribute('src');
            el.load();
            el.remove();
        };

        const timer = setTimeout(() => {
            cleanup();
            reject(new Error('Timeout loading metadata'));
        }, 15000);

        el.onloadedmetadata = () => {
            clearTimeout(timer);
            const d = el.duration;
            cleanup();

            // Safari sometimes returns Infinity initially
            if (!Number.isFinite(d) || d <= 0 || d >= 36000) {
                reject(new Error(`Invalid duration: ${d}`));
                return;
            }
            resolve(d);
        };

        el.onerror = () => {
            clearTimeout(timer);
            cleanup();
            reject(new Error('Media load error'));
        };

        // Use proxy for metadata
        el.src = toProxiedUrl(url, kind);
        el.load();
    });
};

/**
 * [Audio Inspector] Apply fade in/out volume modulation
 * @param tInClip - Time offset within the clip (seconds)
 * @param clipDur - Total clip duration (seconds)
 * @param baseVol - Base volume (0-1)
 * @param fadeIn - Fade in duration (seconds)
 * @param fadeOut - Fade out duration (seconds)
 */
const applyFade = (
    tInClip: number,
    clipDur: number,
    baseVol: number,
    fadeIn = 0,
    fadeOut = 0
): number => {
    const dur = Math.max(0.001, clipDur);
    const fi = Math.max(0, Math.min(fadeIn, dur));
    const fo = Math.max(0, Math.min(fadeOut, dur));

    // If fadeIn + fadeOut > duration, scale them proportionally
    const sum = fi + fo;
    let fi2 = fi, fo2 = fo;
    if (sum > dur) {
        const k = dur / sum;
        fi2 = fi * k;
        fo2 = fo * k;
    }

    let v = baseVol;

    // Fade in: ramp up from 0 to baseVol
    if (fi2 > 0 && tInClip < fi2) {
        v *= (tInClip / fi2);
    }

    // Fade out: ramp down to 0
    if (fo2 > 0 && tInClip > dur - fo2) {
        v *= Math.max(0, (dur - tInClip) / fo2);
    }

    return Math.max(0, Math.min(1, v));
};

const TimeRuler = ({
    duration, zoomLevel, currentTime, onSeek, scrollLeft, scrollLeftRef, viewportWidth
}: {
    duration: number,
    zoomLevel: number,
    currentTime: number,
    onSeek: (time: number) => void,
    scrollLeft: number,
    scrollLeftRef?: React.RefObject<number>, // [FIX] Added for accurate click positioning
    viewportWidth: number
}) => {
    const rulerRef = useRef<HTMLDivElement>(null);

    const handleMouseDown = (e: React.MouseEvent) => {
        if (!rulerRef.current) return;
        const rect = rulerRef.current.getBoundingClientRect();
        const x = e.clientX - rect.left;

        // [FIX] Use ref for instant accuracy, fallback to state
        const absoluteX = x + (scrollLeftRef?.current ?? scrollLeft);
        const newTime = absoluteX / zoomLevel;

        onSeek(Math.max(0, Math.min(duration, newTime)));
    };

    // Generate ticks
    const ticks = [];
    const totalWidth = duration * zoomLevel;

    // Adaptive tick density based on zoom
    const step = zoomLevel < 30 ? 5 : zoomLevel < 80 ? 1 : 0.5;

    // [FIX] Virtualized Tick Rendering
    const buffer = 200;
    const startTime = Math.max(0, (scrollLeft - buffer) / zoomLevel);
    const endTime = Math.min(duration, (scrollLeft + viewportWidth + buffer) / zoomLevel);

    // Align to step to avoid floating point stutter
    const first = Math.floor(startTime / step) * step;

    // [FIX] Use integer indices to avoid floating point accumulation
    const startIndex = Math.round(first / step);
    const endIndex = Math.ceil(endTime / step);

    for (let k = startIndex; k <= endIndex; k++) {
        const t = k * step;
        const position = t * zoomLevel;
        // [FIX] Reliable major tick check using modulo
        const isMajor = Math.abs(t % 5) < 1e-6 || Math.abs(t % 5 - 5) < 1e-6;

        ticks.push(
            <div key={k} className="absolute top-0 bottom-0 border-l border-white/20 opacity-50" style={{ left: `${position}px`, height: isMajor ? '100%' : '30%' }}>
                {isMajor && (
                    <span className="absolute top-1 left-1 text-[10px] text-muted-foreground font-mono font-bold select-none">
                        {formatTimeShort(t)}
                    </span>
                )}
            </div>
        );
    }

    return (
        <div
            ref={rulerRef}
            className="h-8 bg-black/40 border-b border-white/10 relative cursor-pointer overflow-hidden backdrop-blur-sm"
            onMouseDown={handleMouseDown}
            style={{ width: `${Math.max(totalWidth, 100)}px` }}
        >
            {ticks}
            {/* Playhead Head */}
            <div
                className="absolute top-0 w-0 h-0 border-l-[6px] border-r-[6px] border-t-[8px] border-l-transparent border-r-transparent border-t-primary z-20 transform -translate-x-1/2 pointer-events-none"
                style={{ left: `${currentTime * zoomLevel}px` }}
            />
        </div>
    );
};

// [FIX] Memoize TimeRuler to prevent rerenders on parent scroll state changes
const MemoTimeRuler = React.memo(TimeRuler);

interface TrackHeaderProps {
    track: Track;
    onToggleMute: () => void;
    onToggleHide: () => void;
    onToggleLock: () => void;
    onDelete: () => void;
    onRename: (name: string) => void;
    onVolumeChange?: (volume: number) => void;
    isActive?: boolean;
}

const TrackHeader: React.FC<TrackHeaderProps> = ({ track, isActive, onToggleMute, onToggleHide, onToggleLock, onDelete, onRename, onVolumeChange }) => {
    const [isEditing, setIsEditing] = useState(false);
    const [editName, setEditName] = useState(track.name);

    useEffect(() => {
        setEditName(track.name);
    }, [track.name]);

    const handleSave = () => {
        const trimmed = editName.trim();
        if (trimmed && trimmed !== track.name) {
            onRename(trimmed);
        } else {
            setEditName(track.name); // Revert
        }
        setIsEditing(false);
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter') handleSave();
        if (e.key === 'Escape') {
            setEditName(track.name);
            setIsEditing(false);
        }
    };

    return (
        <div
            className={`w-48 flex-shrink-0 bg-card/50 backdrop-blur-sm border-r border-white/10 border-b border-white/5 flex items-center justify-between px-3 group hover:bg-white/5 transition-colors ${isActive ? 'bg-primary/10 border-l-2 border-l-primary' : ''}`}
            style={{ height: TRACK_HEIGHT }}
        >
            <div className="flex flex-col flex-1 mr-2">
                {isEditing ? (
                    <input
                        autoFocus
                        className="bg-black/50 text-white text-sm px-1 py-0.5 rounded border border-primary/50 outline-none w-full"
                        value={editName}
                        onChange={e => setEditName(e.target.value)}
                        onBlur={handleSave}
                        onKeyDown={handleKeyDown}
                        // Stop propagation to prevent drag start on input?
                        // Actually parent is draggable.
                        // We must prevent drag start if clicking on input.
                        onMouseDown={e => e.stopPropagation()}
                    />
                ) : (
                    <span
                        className="text-gray-200 font-medium text-sm truncate w-full cursor-text hover:text-white transition-colors select-none"
                        title={track.name}
                        onDoubleClick={() => setIsEditing(true)}
                    >
                        {track.name}
                    </span>
                )}
                <div className="flex items-center justify-between w-full mt-0.5">
                    <span className="text-xs text-muted-foreground capitalize">{track.type}</span>
                    <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity" onClick={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()}>
                        <Volume2 size={10} className="text-gray-500" />
                        <input
                            type="range"
                            min="0"
                            max="2"
                            step="0.01"
                            value={track.items.length > 0 ? (track.items[0] as any).volume ?? 1 : 1}
                            onChange={(e) => onVolumeChange?.(parseFloat(e.target.value))}
                            className="w-12 h-1 accent-primary cursor-pointer outline-none bg-gray-700 rounded-lg appearance-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-2 [&::-webkit-slider-thumb]:h-2 [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:rounded-full"
                            title="Track Volume"
                        />
                    </div>
                </div>
            </div>
            <div className="flex gap-1 flex-col items-end justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                <div className="flex gap-1">
                    <button onClick={onToggleHide} className={`p-1 rounded hover:bg-white/10 ${track.isHidden ? 'text-primary' : 'text-gray-400'}`}>
                        {track.isHidden ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                    <button onClick={onToggleMute} className={`p-1 rounded hover:bg-white/10 ${track.isMuted ? 'text-primary' : 'text-gray-400'}`}>
                        {track.isMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                    </button>
                </div>
                <div className="flex gap-1 mt-0.5">
                    <button onClick={onToggleLock} className={`p-1 rounded hover:bg-white/10 ${track.isLocked ? 'text-primary' : 'text-gray-400'}`}>
                        {track.isLocked ? <Lock size={14} /> : <Unlock size={14} />}
                    </button>
                    <button onClick={(e) => { e.stopPropagation(); onDelete(); }} className="p-1 rounded hover:bg-red-500/20 text-gray-400 hover:text-red-500" title="Delete Layer">
                        <Trash2 size={14} />
                    </button>
                </div>
            </div>
        </div>
    );
};

const formatTimeShort = (time: number) => {
    const minutes = Math.floor(time / 60);
    const seconds = Math.floor(time % 60);
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
};

const formatTimeFull = (time: number) => {
    if (isNaN(time) || time < 0) return '00:00:00:00';
    const totalMilliseconds = Math.floor(time * 1000);
    const frames = Math.floor((totalMilliseconds % 1000) / 33); // Approx 30fps
    const totalSeconds = Math.floor(totalMilliseconds / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = (totalSeconds % 60).toString().padStart(2, '0');
    const hours = Math.floor(minutes / 60).toString().padStart(2, '0');
    return `${hours}:${(minutes % 60).toString().padStart(2, '0')}:${seconds}:${frames.toString().padStart(2, '0')}`;
};

// --- Main Component ---

const isCollidableVisual = (t: TimelineItem['type']) =>
    t === 'video' || t === 'scene' || t === 'image';

const isAddOperation = (data: any) => {
    if (data?.action === 'add') return true;
    const t = String(data?.type || '');
    const hasUrl = typeof data?.url === 'string' && data.url.length > 0;
    if (!hasUrl) return false;

    return (
        t === 'scene' ||
        t.startsWith('video') ||
        t.startsWith('image') ||
        t.startsWith('audio')
    );
};

const resolveCollision = (
    itemsOnLayer: TimelineItem[],
    desiredStart: number,
    duration: number,
    ignoreId: string | null
): number => {
    const sorted = itemsOnLayer
        .filter(i => i.id !== ignoreId)
        .sort((a, b) => a.start - b.start);

    const desiredEnd = desiredStart + duration;

    // Check for overlaps
    for (const item of sorted) {
        const itemEnd = item.start + (item.duration || 0);

        // Check Intersect
        if (desiredStart < itemEnd && desiredEnd > item.start) {
            // Overlap detected
            const myMid = desiredStart + duration / 2;
            const itemMid = item.start + (item.duration || 0) / 2;

            if (myMid < itemMid) {
                // Push Left (to item.start - duration)
                return Math.max(0, item.start - duration);
            } else {
                // Push Right (to itemEnd)
                return itemEnd;
            }
        }
    }

    return desiredStart;
};

// --- Snap Engine Helpers ---

type SnapPoint = {
    time: number;
    type: 'clip-start' | 'clip-end' | 'playhead';
};

const SNAP_THRESHOLD_PX = 15;

const getSnapPoints = (
    items: TimelineItem[],
    draggedItemId: string | null,
    playheadTime: number
): SnapPoint[] => {
    const points: SnapPoint[] = [{ time: playheadTime, type: 'playhead' }];
    items.forEach(item => {
        if (item.id === draggedItemId) return;
        points.push({ time: item.start, type: 'clip-start' });
        // Assuming undefined duration handled elsewhere or defaulting
        points.push({ time: item.start + (item.duration || 0), type: 'clip-end' });
    });
    return points;
};

interface TimelineProps {
    cards: StudioBlock[];
    voices: Voice[];
    onCardsUpdate?: React.Dispatch<React.SetStateAction<StudioBlock[]>>;
    isBlocksProcessing: boolean;
    onBlockClick?: (blockId: string) => void;
    onAddBlock?: () => void;
    onGenerateAll?: () => void;
    videoTrackItems?: TimelineItem[];
    onVideoTrackUpdate?: (items: TimelineItem[] | ((prev: TimelineItem[]) => TimelineItem[]), commit?: boolean) => void;
    activeBlockId?: string | null;
    onActiveMediaChange: (media: { id: string, type: string, url: string, isPlaying?: boolean, start: number, volume?: number, mediaStartOffset?: number } | null) => void;
    onTimeUpdate?: (time: number) => void;
    onLayersChange?: (layers: TimelineLayer[]) => void;
    onTrackVolumeChange?: (trackId: string, volume: number) => void;
    masterVolume?: number;
    onVolumeChange?: (vol: number) => void;
    onIsPlayingChange?: (isPlaying: boolean) => void;
    onPlaybackRateChange?: (rate: number) => void;
    selectedItemIds?: string[];
    onVideoClick?: (id: string, e?: React.MouseEvent) => void;
    activeTool?: 'select' | 'razor';
    onSplit?: (itemId: string, splitTime: number, trackType: TrackType) => void;
    onToolChange?: (tool: 'select' | 'razor') => void;
    onDelete?: () => void;
    onUndo?: () => void;
    onRedo?: () => void;
    canUndo?: boolean;
    canRedo?: boolean;
    // New Props
    zoomLevel?: number;
    manualLayerCount?: number;
    layers?: TimelineLayer[];
    onLayerUpdate?: (layerId: string, updates: Partial<TimelineLayer>) => void;
    onRequestAddLayer?: () => void;
    onLayerReorder?: (fromIndex: number, toIndex: number) => void;
    onDeleteLayer?: (layerId: string) => void;
    onClearLayer?: (layerId: string) => void;
    onDuplicateLayer?: (layerId: string) => void;
    onItemAdded?: (id: string) => void;
    // [CREATOR MODE] Props
    isCreatorMode?: boolean;
    creatorPlatform?: 'tiktok' | 'reels' | 'shorts';
}

export interface TimelineHandle {
    play: () => void;
    pause: () => void;
    seek: (time: number) => void;
    togglePlayPause: () => void;
    split: () => void; // [FIX] Expose split
}

// ... (in useImperativeHandle)


const calculateDropTime = (
    e: React.DragEvent,
    opts: {
        zoom: number;
        scrollLeft: number;
        container: HTMLDivElement;
        items: TimelineItem[];
        draggedId: string | null;
        playhead: number;
        enableSnap?: boolean; // [FIX] Explicit snap control
    }
): { time: number; snapped: boolean } => {
    const rect = opts.container.getBoundingClientRect();
    const rawX = e.clientX - rect.left + opts.scrollLeft;
    const rawTime = Math.max(0, rawX / opts.zoom);

    if (opts.enableSnap === false) {
        return { time: rawTime, snapped: false };
    }

    // 1. Clamp (optional, but good for safety)
    let time = rawTime;
    let snapped = false;

    // 2. Snap
    const threshold = SNAP_THRESHOLD_PX / opts.zoom;
    const points = getSnapPoints(opts.items, opts.draggedId, opts.playhead);

    // [FIX] Nearest-neighbor snap logic
    let best: { time: number; diff: number } | null = null;

    for (const p of points) {
        const diff = Math.abs(p.time - rawTime);
        if (diff < threshold && (!best || diff < best.diff)) {
            best = { time: p.time, diff };
        }
    }

    if (best) {
        time = best.time;
        snapped = true;
    }

    return { time, snapped };
};


const Timeline = React.forwardRef<TimelineHandle, TimelineProps>(({
    cards, voices, onCardsUpdate, isBlocksProcessing, onBlockClick,
    onAddBlock, onGenerateAll, videoTrackItems = [], onVideoTrackUpdate,
    activeBlockId, onActiveMediaChange, onTimeUpdate, onIsPlayingChange, onTrackVolumeChange, masterVolume = 1,
    selectedItemIds = [], onVideoClick, onPlaybackRateChange, activeTool,
    onSplit, onToolChange, onDelete, onUndo, onRedo, canUndo, canRedo,
    zoomLevel = 50, manualLayerCount = 2, layers, onLayerUpdate, onRequestAddLayer, onLayerReorder,
    onDeleteLayer, onClearLayer, onDuplicateLayer, onItemAdded,
    // [CREATOR MODE]
    isCreatorMode = false, creatorPlatform = 'tiktok'
}, ref) => {

    // [FIX] Centralized media URL helper - supports http, blob, relative paths, and UUIDs
    const getMediaUrl = (item: TimelineItem): string | null => {
        const a = typeof item.audioUrl === 'string' && item.audioUrl.trim();
        const u = typeof item.url === 'string' && item.url.trim();
        const c = typeof item.content === 'string' && item.content.trim();
        
        // Prioritize explicit URLs before falling back to content string
        const urlToResolve = a || u || c;
        
        if (!urlToResolve) return null;

        // allow blob, relative, http(s), and relative without leading /
        if (urlToResolve.startsWith('http') || urlToResolve.startsWith('blob:') || urlToResolve.startsWith('/') || urlToResolve.startsWith('uploads/')) return urlToResolve;

        // [FIX] Reconstruct Wasabi S3 URLs for legacy or mobile-dropped assets saved as bare UUIDs
        if (urlToResolve.match(/^[a-f0-9-]{36}(\.[a-zA-Z0-9]+)?$/i)) {
            // Attempt to extract project ID from current URL pathname
            const projectIdMatch = document.location.pathname.match(/\/studio\/([a-f0-9-]+)/i);
            const projectId = projectIdMatch ? projectIdMatch[1] : null;
            if (projectId) {
                const endpoint = process.env.NEXT_PUBLIC_AWS_S3_ENDPOINT || 'https://s3.eu-south-1.wasabisys.com';
                const bucket = process.env.NEXT_PUBLIC_AWS_S3_BUCKET_NAME || 'voicestudio';
                return `${endpoint}/${bucket}/studio-uploads/${projectId}/${urlToResolve}`;
            }
        }

        return urlToResolve;
    };

    // Legacy alias for compatibility
    const getItemUrl = getMediaUrl;


    const getKind = (item: TimelineItem): 'audio' | 'video' => {
        return item.type === 'music' ? 'audio' : 'video';
    };

    const getDurationCached = useCallback(async (url: string | null, kind: 'audio' | 'video'): Promise<number> => {
        if (!url) return 5;
        const key = normalizeCacheKey(url);

        // 1. Check verified cache
        const cached = durationCacheRef.current.get(key);
        if (cached !== undefined && Number.isFinite(cached) && cached > 0 && cached < 36000) {
            return cached;
        }

        // 2. Check pending
        if (pendingResolvesRef.current.has(key)) {
            return pendingResolvesRef.current.get(key)!;
        }

        // 3. Resolve
        const p = resolveMediaDuration(url, kind)
            .then(d => {
                durationCacheRef.current.set(key, d);
                return d;
            })
            .catch(() => 5)
            .finally(() => {
                pendingResolvesRef.current.delete(key);
            });

        pendingResolvesRef.current.set(key, p);
        return p;
    }, []);

    const [isPlaying, setIsPlaying] = useState(false);

    // --- Duration Resolve Stability ---
    const durationCacheRef = useRef<Map<string, number>>(new Map());
    const pendingResolvesRef = useRef<Map<string, Promise<number>>>(new Map());
    const itemResolveTokenRef = useRef<Map<string, string>>(new Map());
    const scrollLeftRef = useRef(0);
    const scrollRafRef = useRef<number | null>(null);

    // [FIX] Cleanup RAF on unmount
    useEffect(() => {
        return () => {
            if (scrollRafRef.current) cancelAnimationFrame(scrollRafRef.current);
        };
    }, []);

    // --- Data Sanitization (Self-Healing) ---
    useEffect(() => {
        if (!videoTrackItems || !onVideoTrackUpdate) return;

        // [FIX] Build batch of sync fixes to avoid N updates
        const patchById = new Map<string, Partial<TimelineItem>>();

        for (const item of videoTrackItems) {
            // [FIX] Only video/scene/music can have resolvable media duration
            const isDurationResolvable =
                item.type === 'video' || item.type === 'scene' || item.type === 'music';

            const brokenDuration =
                !Number.isFinite(item.duration) || (item.duration ?? 0) <= 0 || (item.duration ?? 0) >= 36000;
            const needsResolve =
                item.isDurationResolved !== true ||
                !Number.isFinite(item.sourceDuration) ||
                (item.sourceDuration ?? 0) <= 0;

            // For non-resolvable types: sync patch only
            if (!isDurationResolvable && (brokenDuration || needsResolve)) {
                const safeDur =
                    Number.isFinite(item.duration) && (item.duration ?? 0) > 0 && (item.duration ?? 0) < 36000
                        ? (item.duration as number)
                        : 5;
                patchById.set(item.id, { duration: safeDur, sourceDuration: safeDur, isDurationResolved: true });
                continue;
            }

            // Skip non-resolvable that don't need fixing
            if (!isDurationResolvable) continue;

            const url = getMediaUrl(item);
            const kind = getKind(item);

            // If no url: sync patch only
            if (!url && (brokenDuration || needsResolve)) {
                const safeDur =
                    Number.isFinite(item.duration) && (item.duration ?? 0) > 0 && (item.duration ?? 0) < 36000
                        ? (item.duration as number)
                        : 5;
                patchById.set(item.id, { duration: safeDur, sourceDuration: safeDur, isDurationResolved: true });
                continue;
            }

            if (!url) continue;

            // 1) Use centralized cache helper
            // If already resolved/cached, this returns immediately.
            // If pending, it returns the existing promise.
            // If new, it starts a resolve.
            getDurationCached(url, kind).then((dur) => {
                onVideoTrackUpdate(prev => {
                    const current = prev.find(i => i.id === item.id);
                    if (!current) return prev; // Item removed

                    // Update if duration changed or was not resolved
                    // [Fix] Respect trimmed duration!
                    // If not resolved: set duration = full source duration
                    // If resolved: only update sourceDuration if it changed (don't touch duration)
                    if (!current.isDurationResolved) {
                        return prev.map(i => i.id === item.id ? { ...i, duration: dur, sourceDuration: dur, isDurationResolved: true } : i);
                    } else if (current.sourceDuration !== dur) {
                        return prev.map(i => i.id === item.id ? { ...i, sourceDuration: dur } : i);
                    }
                    return prev;
                });
            });
            // We don't need complex token/url checks here because getDurationCached handles the promise stability
            // and the setState functional update checks if item still exists.
            continue;

        }

        // [FIX] Apply batched sync fixes in one update
        if (patchById.size) {
            onVideoTrackUpdate(prev =>
                prev.map(i => (patchById.has(i.id) ? { ...i, ...patchById.get(i.id)! } : i))
            );
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [videoTrackItems]);

    // --- Layer Context Menu ---
    const [contextMenu, setContextMenu] = useState<{ visible: boolean, x: number, y: number, trackId: string } | null>(null);
    const [snapLineTime, setSnapLineTime] = useState<number | null>(null);
    // [FIX] Ref-based deterministic snap with track awareness
    const lastDragComputedDropRef = useRef<{ time: number; snapped: boolean; trackType?: TrackType } | null>(null);

    useEffect(() => {
        const handleClick = () => setContextMenu(null);
        window.addEventListener('click', handleClick);
        return () => window.removeEventListener('click', handleClick);
    }, []);

    const handleHeaderContextMenu = (e: React.MouseEvent, trackId: string) => {
        e.preventDefault();
        setContextMenu({
            visible: true,
            x: e.clientX,
            y: e.clientY,
            trackId
        });
    };

    const { settings } = usePerformance();
    // Zoom/Layer state lifted to parent
    // const [zoomLevel, setZoomLevel] = useState(50); 
    const [currentTime, setCurrentTime] = useState(0);
    const [totalDuration, setTotalDuration] = useState(0); // Default 0 for visual fit
    const [scrollLeft, setScrollLeft] = useState(0);
    const [playbackRate, setPlaybackRate] = useState(1);

    // Resizing State
    const [isResizing, setIsResizing] = useState(false);
    const [resizeItem, setResizeItem] = useState<TimelineItem | null>(null);
    const [resizeHandle, setResizeHandle] = useState<'start' | 'end' | null>(null);
    const [initialMouseX, setInitialMouseX] = useState(0);
    const [initialItemStart, setInitialItemStart] = useState(0);
    const [initialItemDuration, setInitialItemDuration] = useState(0);

    const [mouseTime, setMouseTime] = useState(0); // For razor cursor

    // --- Refs ---
    const audioRef = useRef<HTMLAudioElement>(null);
    const activeVoiceIdRef = useRef<string | null>(null);
    const activeMusicIdRef = useRef<string | null>(null);
    const timelineScrollRef = useRef<HTMLDivElement>(null);
    // const headersScrollRef = useRef<HTMLDivElement>(null); // No longer needed? Wait, headers sync is usually good.
    const headersScrollRef = useRef<HTMLDivElement>(null);

    const animationFrameRef = useRef<number>();
    const lastActiveItemIdRef = useRef<string | null>(null);
    const lastActiveVolumeRef = useRef<number | undefined>(undefined);
    const lastTimestampRef = useRef<number>(0);



    const [draggingItemId, setDraggingItemId] = useState<string | null>(null);
    const [dragTargetIndex, setDragTargetIndex] = useState<number | null>(null);
    // const [manualLayerCount, setManualLayerCount] = useState(2); // Lifted


    // --- Data Preparation ---

    const voiceTrackItems: TimelineItem[] = useMemo(() => {
        let currentStart = 0;
        return cards
            // .filter(c => c.audioUrl) // Show all cards, even if not generated yet
            .map(card => {
                const duration = card.duration || 5; // Default 5s for ungenerated blocks
                const item: TimelineItem = {
                    id: card.id,
                    start: currentStart,
                    duration: duration,
                    content: (card.content && typeof card.content === 'object' && 'blocks' in card.content && Array.isArray((card.content as any).blocks))
                        ? ((card.content as any).blocks.map((b: any) => b.data?.text || '').join(' ').substring(0, 30) + '...')
                        : (typeof card.content === 'string' ? card.content : 'No content'),
                    type: 'voice',
                    blockId: card.id,
                    audioUrl: card.audioUrl,
                    isGenerating: card.isGenerating, // Map loading state
                    volume: card.volume,
                    playbackRate: card.playbackRate,
                    mediaStartOffset: card.trimStart || 0,
                    // [Audio Inspector] Pass audio properties for playback sync
                    isMuted: card.isMuted,
                    fadeIn: card.fadeIn,
                    fadeOut: card.fadeOut
                };
                currentStart += duration;
                return item;
            });
    }, [cards]);

    // Compute display items with reordering preview
    const displayVoiceItems = useMemo(() => {
        if (!draggingItemId || dragTargetIndex === null) return voiceTrackItems;

        const items = [...voiceTrackItems];
        const draggedIndex = items.findIndex(i => (i.blockId || i.id) === draggingItemId);
        if (draggedIndex === -1) return voiceTrackItems;

        const [draggedItem] = items.splice(draggedIndex, 1);

        let insertIndex = dragTargetIndex;
        if (draggedIndex < insertIndex) {
            insertIndex--;
        }

        insertIndex = Math.max(0, Math.min(insertIndex, items.length));
        items.splice(insertIndex, 0, draggedItem);

        // Recalculate start times
        let currentStart = 0;
        return items.map(item => {
            const newItem = { ...item, start: currentStart };
            currentStart += item.duration;
            return newItem;
        });
    }, [voiceTrackItems, draggingItemId, dragTargetIndex]);

    // Update total duration based on tracks
    // Calculate total duration (Master Source of Truth)
    // Calculate total duration (Master Source of Truth)
    const maxContentTime = useMemo(() => {
        let max = 0;
        const allItems = [...voiceTrackItems, ...videoTrackItems];

        // 🔍 Debug: Identifies corrupted items causing infinite timeline
        // Removed from useMemo to avoid performance hit

        allItems.forEach(item => {
            if (!Number.isFinite(item.start)) return;
            if (!Number.isFinite(item.duration)) return;
            if (item.duration <= 0) return;

            max = Math.max(max, item.start + item.duration);
        });

        return max > 0 ? max + 0.1 : 30;
    }, [voiceTrackItems, videoTrackItems]);

    // Calculate Visual-Only Duration (For Grid & Zoom focus)
    const visualMaxTime = useMemo(() => {
        let max = 0;
        videoTrackItems.forEach(item => {
            if (item.type === 'scene' || item.type === 'video' || item.type === 'image' || item.type === 'text') {
                if (Number.isFinite(item.start) && Number.isFinite(item.duration) && item.duration > 0) {
                    max = Math.max(max, item.start + item.duration);
                }
            }
        });
        return max;
    }, [videoTrackItems]);

    // Sync state for UI
    useEffect(() => {
        const base = visualMaxTime > 0 ? visualMaxTime : maxContentTime;
        // Add 20s buffer so user can drop items after the end
        setTotalDuration(Math.max(base + 20, 20));
    }, [maxContentTime, visualMaxTime]);

    // Tracks configuration
    // Tracks configuration
    const tracks: Track[] = useMemo(() => {
        const visualItems = videoTrackItems.filter(i => i.type === 'image' || i.type === 'scene' || i.type === 'video' || i.type === 'text');

        let maxLayer = 0;
        visualItems.forEach(i => maxLayer = Math.max(maxLayer, i.layerIndex || 0));

        // Ensure at least manual count, or cover all existing items
        const layerCount = Math.max(maxLayer + 1, manualLayerCount);

        const videoTracks: Track[] = [];
        // Loop is 0-indexed. Standard NLE: Track 0 (Top/Bottom depending on UI) = Background?
        // User expects: Layer 2 covers Layer 1. 
        // If Layer 1 is Row 0. Layer 2 is Row 1.
        // We want Row 1 > Row 0.
        // So Row 0 = Index 0. Row 1 = Index 1.
        // Loop from 0 to layerCount - 1.
        for (let i = 0; i < layerCount; i++) {
            // Match layer by order (which equals index)
            const layer = layers?.find(l => l.order === i);
            videoTracks.push({
                id: `t-video-${i}`,
                type: 'video',
                name: layer?.name || `Video ${i + 1}`,
                isLocked: layer?.isLocked,
                isHidden: layer ? !layer.isVisible : false, // UI prop is isHidden, data is isVisible
                items: visualItems.filter(item => (item.layerIndex || 0) === i)
            });
        }

        const musicItems = videoTrackItems.filter(i => i.type === 'music');
        let maxMusicLayer = 0;
        musicItems.forEach(i => maxMusicLayer = Math.max(maxMusicLayer, i.layerIndex || 0));
        
        // Always ensure at least 2 audio tracks for flexibility, plus an extra empty one at the bottom if maxLayer is reached
        const audioLayerCount = Math.max(2, maxMusicLayer + 2);
        
        const musicTracks: Track[] = [];
        for (let i = 0; i < audioLayerCount; i++) {
            musicTracks.push({
                id: `t-music-${i}`,
                type: 'music',
                name: `Audio / SFX ${i + 1}`,
                items: musicItems.filter(item => (item.layerIndex || 0) === i)
            });
        }

        return [
            ...videoTracks,
            {
                id: 't-voice',
                type: 'voice' as const,
                name: 'Voiceover',
                items: displayVoiceItems
            },
            ...musicTracks
        ];
    }, [displayVoiceItems, videoTrackItems, manualLayerCount, layers]);

    // --- Drag and Drop Handlers ---
    // --- Drag and Drop Handlers ---



    const handleDragStart = (e: React.DragEvent, id: string, type: TrackType) => {
        setDraggingItemId(id);
        e.dataTransfer.effectAllowed = 'move';
        const actionType = type === 'voice' ? 'reorder' : 'move-video';
        e.dataTransfer.setData('application/json', JSON.stringify({ type: actionType, id, trackType: type }));
    };

    const getSnapItemsForTrack = (
        trackType: TrackType | undefined,
        allItems: TimelineItem[]
    ): TimelineItem[] => {
        // Voice: No Snap
        if (trackType === 'voice') return [];

        // Music: Snap only to Music
        if (trackType === 'music') {
            return allItems.filter(i => i.type === 'music');
        }

        // Visual Tracks: Video / Image / Scene / Text
        return allItems.filter(i =>
            i.type === 'video' ||
            i.type === 'scene' ||
            i.type === 'image' ||
            i.type === 'text'
        );
    };

    // [FIX] Separate handler for scroll container (no track context)
    const handleDragOverGlobal = (e: React.DragEvent) => {
        // Layer drag -> passthrough but no snap line
        if (e.dataTransfer.types.includes('application/layer-index')) {
            e.preventDefault();
            setSnapLineTime(null);
            setDragTargetIndex(null);
            return;
        }
        e.preventDefault();
        // No track context: disable snap line
        setSnapLineTime(null);
    };

    const handleDragOver = (e: React.DragEvent, trackType?: TrackType) => {
        // 1. Layer Drag -> ignore everything
        if (e.dataTransfer.types.includes('application/layer-index')) {
            e.preventDefault();
            setSnapLineTime(null);
            setDragTargetIndex(null);
            return;
        }

        e.preventDefault();

        // 2. Determine Action Type
        // Internal Move: draggingItemId set
        // External Add: No draggingItemId but 'application/json' OR 'Files' OR 'text/plain'
        const isInternalMove = !!draggingItemId;
        const isExternalAdd = !draggingItemId && (
            e.dataTransfer.types.includes('application/json') ||
            e.dataTransfer.types.includes('Files') ||
            e.dataTransfer.types.includes('text/plain')
        );

        if (!isInternalMove && !isExternalAdd) {
            setSnapLineTime(null);
            setDragTargetIndex(null);
            return;
        }

        e.dataTransfer.dropEffect = isInternalMove ? 'move' : 'copy';
        if (!timelineScrollRef.current) return;

        // --- SNAP (Context Aware) ---
        const snapItems = getSnapItemsForTrack(trackType, videoTrackItems);

        // Voice Track -> No Snap
        if (trackType === 'voice') {
            setSnapLineTime(null);
        } else {
            const result = calculateDropTime(e, {
                zoom: zoomLevel,
                scrollLeft: scrollLeftRef.current, // [FIX] Use ref for instant sync
                container: timelineScrollRef.current,
                items: snapItems,
                draggedId: draggingItemId,
                playhead: currentTime,
                enableSnap: true // [FIX] Disable snap for voice
            });
            const { time, snapped } = result;

            // [FIX] Store in ref with trackType
            lastDragComputedDropRef.current = { ...result, trackType };
            setSnapLineTime(result.snapped ? result.time : null);
        }

        // --- VOICE REORDER (Internal Voice Only) ---
        if (isInternalMove) {
            const isVoiceMove = voiceTrackItems.some(i => i.id === draggingItemId);
            if (isVoiceMove) {
                const rect = timelineScrollRef.current.getBoundingClientRect();
                const x = e.clientX - rect.left + scrollLeftRef.current; // [FIX] Use ref
                const rawTime = Math.max(0, x / zoomLevel);

                let index = voiceTrackItems.length;
                for (let i = 0; i < voiceTrackItems.length; i++) {
                    const item = voiceTrackItems[i];
                    if (rawTime < item.start + item.duration / 2) {
                        index = i;
                        break;
                    }
                }
                setDragTargetIndex(index);
            } else {
                setDragTargetIndex(null);
            }
        } else {
            setDragTargetIndex(null);
        }

    };

    const handleDrop = async (e: React.DragEvent, trackType?: TrackType, trackId?: string) => {
        e.preventDefault();
        e.stopPropagation();
        setSnapLineTime(null);

        if (!timelineScrollRef.current) return;

        // [FIX] Use getSnapItemsForTrack for consistency with handleDragOver
        const snapItems = trackType ? getSnapItemsForTrack(trackType as TrackType, videoTrackItems) : videoTrackItems;
        const cached = lastDragComputedDropRef.current;
        const canUseCached = cached && cached.trackType === trackType;

        const computed = canUseCached
            ? { time: cached.time, snapped: cached.snapped }
            : calculateDropTime(e, {
                zoom: zoomLevel,
                scrollLeft: scrollLeftRef.current, // [FIX] Use ref for instant sync
                container: timelineScrollRef.current,
                items: snapItems,
                draggedId: draggingItemId,
                playhead: currentTime,
                enableSnap: trackType !== 'voice'
            });

        const dropTime = computed.time;


        // In case ref was null, fallback uses raw calculation.
        // Wait, 'fallback' is calculated above but used as rawDrop...
        // Actually, if lastDragComputedDropRef is null, rawDrop from above is fine, 
        // but wait, rawDrop from above calls calculateDropTime which handles snapping internally?
        // calculateDropTime returns {time, snapped}. If ref is null, we use current result.

        lastDragComputedDropRef.current = null;

        // --- 1. Handle OS File Drags ---
        if (!draggingItemId && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            const files = Array.from(e.dataTransfer.files);
            const supportedFiles = files.filter(f => f.type.startsWith('image/') || f.type.startsWith('video/') || f.type.startsWith('audio/'));

            if (supportedFiles.length === 0) {
                toast.error('Unsupported file type');
                return;
            }

            const file = supportedFiles[0];
            const url = URL.createObjectURL(file);
            const type = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : 'audio';

            // Auto-upload the local drop to S3 behind the scenes
            const uploadToS3 = async (tempId: string) => {
                const projectId = document.location.pathname.split('/').pop()?.split('?')[0]; // best effort project id extraction
                if (!projectId) return null;

                const formData = new FormData();
                formData.append('file', file);
                formData.append('project_id', projectId);

                try {
                    const res = await fetch('/api/upload', {
                        method: 'POST',
                        body: formData
                    });
                    if (res.ok) {
                        const data = await res.json();
                        // Update the timeline tracking variable async
                        if (onVideoTrackUpdate && data.url) {
                            onVideoTrackUpdate(prev => prev.map(i => i.id === tempId ? { ...i, audioUrl: data.url } : i));
                        }
                        return data.url;
                    }
                } catch (e) {
                    console.error("Timeline local drop upload failed:", e);
                }
            };

            if (type === 'audio') {
                if (onVideoTrackUpdate) {
                    const newItem: TimelineItem = {
                        id: uuidv4(),
                        start: dropTime,
                        duration: 10,
                        type: 'music',
                        audioUrl: url,
                        content: file.name,
                        volume: 1,
                        isDurationResolved: false,
                        sourceDuration: 0
                    };
                    onVideoTrackUpdate(prev => [...prev, newItem]);
                    getDurationCached(url, 'audio').then(d => {
                        onVideoTrackUpdate(prev => prev.map(i => i.id === newItem.id ? { ...i, duration: d, sourceDuration: d, isDurationResolved: true } : i));
                    });
                    uploadToS3(newItem.id);
                    toast.success('Added and uploading to cloud...');
                }
            } else {
                if (trackType === 'music') {
                    // Smart Convert Video->Music
                    if (onVideoTrackUpdate) {
                        const newItem: TimelineItem = {
                            id: uuidv4(),
                            start: dropTime,
                            duration: 5,
                            type: 'music', // Converted
                            audioUrl: url,
                            content: file.name,
                            volume: 1,
                            isDurationResolved: false,
                            sourceDuration: 0
                        };
                        onVideoTrackUpdate(prev => [...prev, newItem]);
                        getDurationCached(url, 'audio').then(d => {
                            onVideoTrackUpdate(prev => prev.map(i => i.id === newItem.id ? { ...i, duration: d, sourceDuration: d, isDurationResolved: true } : i));
                        });
                        uploadToS3(newItem.id);
                        toast.success('Converted to Audio and uploading...');
                    }
                } else {
                    if (onVideoTrackUpdate) {
                        let targetLayer = 0;
                        if (trackId && trackId.startsWith('t-video-')) {
                            targetLayer = parseInt(trackId.replace('t-video-', ''));
                        }
                        const newItem: TimelineItem = {
                            id: uuidv4(),
                            start: dropTime,
                            duration: 5,
                            type: type as 'video' | 'image',
                            content: file.name,
                            layerIndex: targetLayer,
                            audioUrl: url,
                            volume: 1,
                            isDurationResolved: false
                        };
                        onVideoTrackUpdate(prev => [...prev, newItem]);
                        if (type === 'video') {
                            getDurationCached(url, 'video').then(d => {
                                onVideoTrackUpdate(prev => prev.map(i => i.id === newItem.id ? { ...i, duration: d, sourceDuration: d, isDurationResolved: true } : i));
                            });
                        }
                        uploadToS3(newItem.id);
                        toast.success('Added and uploading to cloud...');
                    }
                }
            }
            return;
        }

        let dataStr = e.dataTransfer.getData('application/json');
        if (!dataStr) {
            dataStr = e.dataTransfer.getData('text/plain');
        }
        console.log('[Timeline] handleDrop dataStr:', dataStr);

        // Finalize Reorder (Voice)
        if (draggingItemId && onCardsUpdate && dragTargetIndex !== null) {
            const items = [...voiceTrackItems];
            const draggedIndex = items.findIndex(i => (i.blockId || i.id) === draggingItemId);

            if (draggedIndex !== -1) {
                onCardsUpdate(prev => {
                    const activeCardIndex = prev.findIndex(c => c.id === draggingItemId);
                    if (activeCardIndex === -1) return prev;

                    const newCards = [...prev];
                    const [removed] = newCards.splice(activeCardIndex, 1);
                    // console.log(activeCardIndex);
                    let insertIndex = dragTargetIndex;
                    if (activeCardIndex < insertIndex) insertIndex--;
                    insertIndex = Math.max(0, Math.min(insertIndex, newCards.length));
                    // console.log(insertIndex);
                    newCards.splice(insertIndex, 0, removed);
                    return newCards.map((c, i) => ({ ...c, block_index: i.toString() }));
                });

                setDraggingItemId(null);
                setDragTargetIndex(null);
                return;
            }
        }

        setDraggingItemId(null);
        setDragTargetIndex(null);

        if (!dataStr) {
            console.warn('[Timeline] No JSON/Text data in drop');
            return;
        }

        let data: any = {};
        try {
            data = JSON.parse(dataStr);
            if (data.payload) data = { ...data, ...data.payload };
            console.log('[Timeline] Parsed drop data:', data);
        } catch (e) {
            console.error("Failed to parse drop data", e);
            return;
        }

        // --- 1. HANDLE ADD ACTION (Unified) ---
        const isInternalMove = data.type === 'move-video' || data.type === 'reorder';
        if (!isInternalMove && isAddOperation(data)) {
            const isVideo = data.type === 'video' || data.type?.startsWith('video/');
            const isImage = data.type === 'image' || data.type?.startsWith('image/');
            const isAudio = data.type === 'audio' || data.type?.startsWith('audio/');
            const isScene = data.type === 'scene';
            const dropAt = dropTime;

            // Resolve target layer
            let targetLayer = 0;
            if (trackId?.startsWith('t-video-')) {
                 targetLayer = parseInt(trackId.replace('t-video-', ''), 10);
            } else if (trackId?.startsWith('t-music-')) {
                 targetLayer = parseInt(trackId.replace('t-music-', ''), 10);
            } else if (layers?.length) {
                 targetLayer = Math.max(...layers.map(l => l.order || 0));
            }

            // [LIMIT] Check against MAX_TIMELINE_DURATION
            // Default duration is 5s for images/scenes, variable for others.
            // We'll assume 10s for video/audio if unknown, or clamp later.
            let estimatedDuration = 5;
            if (isVideo) estimatedDuration = 10;
            if (isAudio) estimatedDuration = 10;

            if (dropAt + estimatedDuration > MAX_TIMELINE_DURATION) {
                toast.error(`Cannot place item beyond ${MAX_TIMELINE_DURATION} seconds.`);
                return;
            }

            // Visual add
            if ((isVideo || isImage || isScene) && onVideoTrackUpdate) {
                const normalizedType: TimelineItem['type'] =
                    isScene ? 'scene' : (isVideo ? 'video' : 'image');

                const newItem: TimelineItem = {
                    id: uuidv4(),
                    start: dropAt,
                    duration: 5,
                    type: normalizedType,
                    layerIndex: targetLayer,
                    mediaStartOffset: 0,
                    isDurationResolved: false,
                    sourceDuration: 0,
                    audioUrl: data.url,
                    content: data.url || data.name || 'New Item',
                    transform: { scale: 1, x: 50, y: 50, rotation: 0 },
                };

                onVideoTrackUpdate(prev => {
                    const isVisual = (it: TimelineItem) => it.type === 'video' || it.type === 'scene' || it.type === 'image';
                    const isVideoLike = (it: TimelineItem) => it.type === 'video' || it.type === 'scene';

                    const hasBg = prev.some(it => isVideoLike(it) && (it as any).isBackground);
                    const isNewVideoLike = normalizedType === 'video' || normalizedType === 'scene';

                    if (isNewVideoLike && !hasBg) {
                        return [...prev, {
                            ...newItem,
                            isBackground: true,
                            fit: 'cover',
                            layerIndex: 0,
                            transform: { x: 50, y: 50, scale: 1, rotation: 0 },
                            width: undefined,
                            height: undefined
                        }];
                    }

                    return [...prev, {
                        ...newItem,
                        isBackground: false,
                        fit: (newItem as any).fit ?? 'contain',
                        layerIndex: (newItem.layerIndex !== undefined) ? newItem.layerIndex : (10 + prev.length),
                        // Default overlay size if width/height not set
                        width: (newItem as any).width ?? 320,
                        height: (newItem as any).height ?? 180
                    }];
                });

                if (onItemAdded) onItemAdded(newItem.id);

                if (data.url && (normalizedType === 'video' || normalizedType === 'scene')) {
                    getDurationCached(data.url, 'video').then(dur => {
                        onVideoTrackUpdate(prev =>
                            prev.map(i => i.id === newItem.id
                                ? { ...i, duration: dur, sourceDuration: dur, isDurationResolved: true }
                                : i
                            )
                        );
                    });
                }
                // If in-flight, sanitizer will batch-apply when resolved
            } // Close Visual Add Block

            // Audio add -> music track (Auto-route if dropped on video/main)
            if (isAudio && trackType !== 'voice' && onVideoTrackUpdate) {
                const newItem: TimelineItem = {
                    id: uuidv4(),
                    start: dropAt,
                    duration: 5,
                    type: 'music',
                    audioUrl: data.url,
                    content: data.url || data.name || 'Audio',
                    volume: 1,
                    layerIndex: targetLayer,
                    isDurationResolved: false,
                    sourceDuration: 0
                };

                onVideoTrackUpdate(prev => [...prev, newItem]);

                if (data.url) {
                    getDurationCached(data.url, 'audio')
                        .then(duration => {
                            onVideoTrackUpdate(prev => prev.map(i =>
                                i.id === newItem.id
                                    ? { ...i, duration, sourceDuration: duration, isDurationResolved: true }
                                    : i
                            ));
                        });
                }
                return;
            }

            // Audio add -> voice track (as a card)
            if (isAudio && trackType === 'voice' && onCardsUpdate) {
                let currentDuration = 0;
                let insertIndex = voiceTrackItems?.length || 0;
                if (voiceTrackItems) {
                    for (let i = 0; i < voiceTrackItems.length; i++) {
                        const itemDuration = voiceTrackItems[i].duration;
                        if (dropTime < currentDuration + itemDuration / 2) {
                            insertIndex = i;
                            break;
                        }
                        currentDuration += itemDuration;
                    }
                }

                const newCard: any = {
                    id: uuidv4(),
                    content: { blocks: [{ type: 'paragraph', data: { text: `Audio: ${data.name}` } }] },
                    voice: 'Imported',
                    provider: 'audio-file',
                    audioUrl: data.url,
                    duration: 5,
                    block_index: insertIndex.toString(),
                    created_at: new Date().toISOString(),
                    isGenerating: false,
                    project_id: 'temp'
                };

                onCardsUpdate(prev => {
                    const newCards = [...prev];
                    newCards.splice(insertIndex, 0, newCard);
                    return newCards.map((c, i) => ({ ...c, block_index: i.toString() }));
                });
                return;
            }
            return;
        } else if (data.type === 'move-video' && onVideoTrackUpdate) {
            const movingItem = videoTrackItems.find(i => i.id === data.id);
            if (movingItem) {
                const isTargetMusic = trackId?.startsWith('t-music-') || trackId === 't-music';
                let targetLayer = movingItem.layerIndex || 0;
                if (trackId?.startsWith('t-video-')) {
                     targetLayer = parseInt(trackId.replace('t-video-', ''), 10);
                } else if (trackId?.startsWith('t-music-')) {
                     targetLayer = parseInt(trackId.replace('t-music-', ''), 10);
                }

                // Use unified dropTime (Already includes Snap calculation)
                const clampedTime = dropTime;

                // [LIMIT] Check against MAX_TIMELINE_DURATION (Move)
                if (clampedTime + movingItem.duration > MAX_TIMELINE_DURATION) {
                    toast.error(`Cannot move item beyond ${MAX_TIMELINE_DURATION} seconds.`);
                    return;
                }

                const layerItems = videoTrackItems.filter(i => {
                    const iLayer = i.layerIndex || 0;
                    const isVisual = isCollidableVisual(i.type); // Relaxed check
                    return isVisual && iLayer === targetLayer && i.id !== movingItem.id;
                });

                // STRICT COLLISION CHECK (Rejection Strategy)
                // Skip collision check if we are moving TO the music track (it becomes music)
                if (!isTargetMusic) {
                    const isMovingCollidable = isCollidableVisual(movingItem.type);
                    const hasOverlap = isMovingCollidable && layerItems.some(item => {
                        const itemEnd = item.start + item.duration;
                        const thisEnd = clampedTime + movingItem.duration;
                        return (clampedTime < itemEnd && thisEnd > item.start);
                    });

                    if (hasOverlap) {
                        toast.error('Cannot overlap clips');
                        return;
                    }
                }

                // [FIX] Check Track Lock
                // Find the layer/track by index to check lock status
                // We know layers map to order: l.order == targetLayer
                if (layers && !isTargetMusic) {
                    const targetTrackLayer = layers.find(l => l.order === targetLayer);
                    if (targetTrackLayer && targetTrackLayer.isLocked) {
                        toast.error('Unique track is locked'); // Or generic message
                        return;
                    }
                }

                const safeTime = clampedTime;

                // [FIX] Use functional update + commit=true for history
                onVideoTrackUpdate(prev => prev.map(item => {
                    if (item.id === data.id) {
                        // If moving to music track, Force Type Conversion
                        const newType = isTargetMusic ? 'music' : item.type;
                        return { ...item, start: safeTime, layerIndex: targetLayer, type: newType };
                    }
                    return item;
                }), true);
            }
        }
    };

    // --- Audio Playback Logic ---



    // --- Master Clock Playback Engine ---

    // 1. Sync Audio to Clock (Replaces old Sync)
    useEffect(() => {
        // --- Sync Voice Track ---
        const activeAudioItem = voiceTrackItems.find(item =>
            currentTime >= item.start && currentTime < (item.start + item.duration)
        );

        const activeVoiceMediaUrl = activeAudioItem ? getMediaUrl(activeAudioItem) : null;
        if (activeAudioItem && activeVoiceMediaUrl) {
            const targetSrc = activeVoiceMediaUrl.startsWith('http')
                ? `/api/asset-proxy?url=${encodeURIComponent(activeVoiceMediaUrl)}`
                : activeVoiceMediaUrl;

            if (audioRef.current) {
                // Switch source if needed (Check ID first for stability)
                if (activeVoiceIdRef.current !== activeAudioItem.id || !audioRef.current.src) {
                    activeVoiceIdRef.current = activeAudioItem.id;
                    audioRef.current.src = targetSrc;
                    if (isPlaying) {
                        audioRef.current.play().catch(() => { });
                    }
                }

                // Sync Time
                const itemOffset = activeAudioItem.mediaStartOffset || 0;
                const trackOffset = Math.max(0, currentTime - activeAudioItem.start + itemOffset);
                // Only seek if drift > 0.25s
                if (Math.abs(audioRef.current.currentTime - trackOffset) > 0.25) {
                    audioRef.current.currentTime = trackOffset;
                }

                // Sync Volume with fade and mute [Audio Inspector]
                const tInClip = Math.max(0, currentTime - activeAudioItem.start);
                const clipDur = Math.max(0.001, activeAudioItem.duration);
                const baseVol = activeAudioItem.isMuted ? 0 : (activeAudioItem.volume ?? 1);
                const fadeIn = activeAudioItem.fadeIn ?? 0;
                const fadeOut = activeAudioItem.fadeOut ?? 0;
                const vol = Math.max(0, Math.min(1, applyFade(tInClip, clipDur, baseVol, fadeIn, fadeOut) * masterVolume));
                if (Math.abs(audioRef.current.volume - vol) > 0.01) {
                    audioRef.current.volume = vol;
                }

                // Sync Speed
                const itemSpeed = activeAudioItem.playbackRate ?? 1;
                const finalRate = playbackRate * itemSpeed;
                if (Math.abs(audioRef.current.playbackRate - finalRate) > 0.01) {
                    audioRef.current.playbackRate = finalRate;
                }

                if (isPlaying && audioRef.current.paused) {
                    audioRef.current.play().catch(e => { });
                } else if (!isPlaying && !audioRef.current.paused) {
                    audioRef.current.pause();
                }
            }
        } else {
            // Gap: Pause audio
            activeVoiceIdRef.current = null;
            if (audioRef.current && !audioRef.current.paused) {
                audioRef.current.pause();
            }
        }

        // --- NEW: Sync Music Track ---
        // DELETED: Handled by individual <TimelineAudioPlayer /> instances now.

    }, [isPlaying, currentTime, voiceTrackItems, videoTrackItems, playbackRate]); // Added videoTrackItems dependency

    // Update loop
    // 2. Master Clock Loop
    useEffect(() => {
        let animationFrame: number;

        const loop = (timestamp: number) => {
            if (!isPlaying) return;

            if (!lastTimestampRef.current) lastTimestampRef.current = timestamp;

            const rawDelta = (timestamp - lastTimestampRef.current) / 1000;
            const delta = rawDelta * playbackRate; // Apply Speed
            const clampedDelta = Math.min(delta, 0.1 * playbackRate); // Scale clamp too?

            lastTimestampRef.current = timestamp;

            setCurrentTime(prev => {
                const newTime = prev + clampedDelta;
                // Stop if we exceed total duration (Audio OR Video)
                const globalMax = Math.max(maxContentTime, visualMaxTime);
                if (newTime >= globalMax) {
                    setIsPlaying(false);
                    // [Fix] User request: Rewind to 0 when reaching the end instead of stopping at the end.
                    if (timelineScrollRef.current) {
                        timelineScrollRef.current.scrollLeft = 0;
                        scrollLeftRef.current = 0;
                    }
                    return 0;
                }

                // Auto Scroll
                if (timelineScrollRef.current) {
                    const currentPos = newTime * zoomLevel;
                    const containerWidth = timelineScrollRef.current.clientWidth;
                    const sl = timelineScrollRef.current.scrollLeft;

                    if (currentPos > sl + containerWidth * 0.85) {
                        const newScroll = currentPos - containerWidth * 0.15;
                        timelineScrollRef.current.scrollLeft = newScroll;
                        scrollLeftRef.current = newScroll; // [FIX] Sync ref
                    }
                }

                return newTime;
            });

            animationFrame = requestAnimationFrame(loop);
        };

        if (isPlaying) {
            lastTimestampRef.current = performance.now();
            animationFrame = requestAnimationFrame(loop);
        }

        return () => {
            if (animationFrame) cancelAnimationFrame(animationFrame);
        };
    }, [isPlaying, maxContentTime, visualMaxTime, zoomLevel, playbackRate]);

    // Notify Rate Change
    useEffect(() => {
        onPlaybackRateChange?.(playbackRate);
    }, [playbackRate, onPlaybackRateChange]);

    // Sync Active Media Item (Image or Video)
    useEffect(() => {
        // [FIX] Find all candidates and pick the one with highest layerIndex (top layer)
        const candidates = videoTrackItems.filter(item =>
            (item.type === 'scene' || item.type === 'video' || item.type === 'image') &&
            currentTime >= item.start && currentTime < (item.start + item.duration)
        );
        const currentVideoItem = candidates.sort((a, b) => (a.layerIndex || 0) - (b.layerIndex || 0)).at(-1);

        // [FIX] Use centralized getMediaUrl helper instead of just audioUrl
        const url = currentVideoItem ? getMediaUrl(currentVideoItem) : null;

        const currentId = currentVideoItem?.id || null;
        const currentVolume = currentVideoItem?.volume;

        // Check ID or Volume change
        const idChanged = currentId !== lastActiveItemIdRef.current;
        const volChanged = Math.abs((currentVolume ?? 1) - (lastActiveVolumeRef.current ?? 1)) > 0.01;

        if (idChanged || volChanged) {
            lastActiveItemIdRef.current = currentId;
            lastActiveVolumeRef.current = currentVolume;
            if (currentVideoItem && url) {
                onActiveMediaChange?.({
                    id: currentVideoItem.id,
                    url,
                    type: currentVideoItem.type === 'image' ? 'image' : 'video',
                    start: currentVideoItem.start,
                    volume: currentVideoItem.volume ?? 1,
                    mediaStartOffset: currentVideoItem.mediaStartOffset
                });
            } else {
                onActiveMediaChange?.(null);
            }
        }

        // Sync Time
        onTimeUpdate?.(currentTime);
    }, [currentTime, videoTrackItems, onActiveMediaChange, onTimeUpdate]);


    // --- Interaction Handlers ---

    // Unified Mouse Move
    const handleMouseMove = useCallback((e: React.MouseEvent) => {
        if (!timelineScrollRef.current) return;
        const rect = timelineScrollRef.current.getBoundingClientRect();
        // Mouse X relative to the visible viewport
        const relativeX = e.clientX - rect.left;
        // Absolute X in the scrollable content
        const absoluteX = relativeX + scrollLeftRef.current; // [FIX] Use ref

        // Update Razor Cursor
        if (activeTool === 'razor') {
            setMouseTime(absoluteX / zoomLevel);
        }
    }, [activeTool, zoomLevel]); // [FIX] Removed scrollLeft - using ref now

    const handleContainerMouseMove = (e: React.MouseEvent) => {
        handleMouseMove(e);
    };

    const handleContainerClick = (e: React.MouseEvent) => {
        if (activeTool === 'razor' && onSplit) {
            if (!timelineScrollRef.current) return;
            const rect = timelineScrollRef.current.getBoundingClientRect();
            const x = e.clientX - rect.left + scrollLeftRef.current; // [FIX] Use ref
            const clickTime = Math.max(0, x / zoomLevel);

            // Find which item was clicked
            for (const track of videoTrackItems ? [...(voiceTrackItems ? [{ id: 'voice', type: 'voice', items: voiceTrackItems }] : []), { id: 'music', type: 'music', items: videoTrackItems.filter(i => i.type === 'music') }, ...layers?.map(l => ({ id: `layer-${l.id}`, type: 'video', items: videoTrackItems.filter(i => i.layerIndex === l.order && i.type !== 'music') })) || []] : []) {
                // @ts-ignore
                for (const item of track.items) {
                    if (clickTime >= item.start && clickTime <= item.start + item.duration) {
                        // Only split if the item is currently selected
                        const isSelected = (track.type === 'voice' && activeBlockId === (item as any).blockId) ||
                            (track.type !== 'voice' && selectedItemIds.includes(item.id));

                        if (isSelected) {
                            onSplit((item as any).blockId || item.id, clickTime, track.type as any);
                            onToolChange?.('select'); // [FIX] Auto-revert to select
                            return;
                        }
                    }
                }
            }
        }
    };

    const handlePlayPause = useCallback(() => {
        setIsPlaying(prev => !prev);
    }, []);

    // Sync Play State
    useEffect(() => {
        onIsPlayingChange?.(isPlaying);
    }, [isPlaying, onIsPlayingChange]);

    const handleSeek = useCallback((time: number) => {
        setCurrentTime(time);

        // Removed setCurrentCardIndex as it was local state and not used
    }, []);


    const handleResizeStart = (e: React.MouseEvent, item: TimelineItem, handle: 'start' | 'end') => {
        e.preventDefault(); // [FIX] Prevent Native Drag Start
        e.stopPropagation();
        setIsResizing(true);
        setResizeItem(item);
        setResizeHandle(handle);
        setInitialMouseX(e.clientX);
        setInitialItemStart(item.start);
        setInitialItemDuration(item.duration);
    };


    // [FIX] Added direction param to avoid unstable comparison against changing targetItem.start
    const resolveResizeCollision = (
        targetItem: TimelineItem,
        candidateStart: number,
        candidateDuration: number,
        items: TimelineItem[],
        direction: 'start' | 'end' // [FIX] Use resizeHandle to determine direction
    ): { start: number; duration: number } => {
        let newStart = candidateStart;
        let newDuration = candidateDuration;
        const candidateEnd = newStart + newDuration;

        // Find neighbors on the same layer
        const layerIndex = targetItem.layerIndex || 0;
        const potentialCollisions = items.filter(i =>
            i.id !== targetItem.id &&
            (i.layerIndex || 0) === layerIndex &&
            isCollidableVisual(i.type) // [Refinement] Use helper to exclude Text
        );

        // Check for overlaps using stable direction
        for (const other of potentialCollisions) {
            const otherEnd = other.start + other.duration;

            // Collision Case 1: Dragging Start (Left Handle)
            if (direction === 'start') {
                // Check if we're overlapping with a clip to the left
                if (otherEnd > candidateStart && other.start < candidateStart) {
                    // We are expanding into `other`. Clamp to `other.end`
                    newStart = otherEnd;
                    newDuration = candidateEnd - newStart;
                }
            }

            // Collision Case 2: Dragging End (Right Handle)
            if (direction === 'end') {
                // Check if we're overlapping with a clip to the right
                if (other.start < candidateEnd && otherEnd > candidateEnd) {
                    // We are expanding into `other`. Clamp to `other.start`
                    newDuration = other.start - newStart;
                }
            }
        }

        return { start: newStart, duration: newDuration };
    };

    const handleResize = useCallback((e: MouseEvent) => {
        if (!isResizing || !resizeItem || !resizeHandle || !onVideoTrackUpdate) return;

        const deltaX = (e.clientX - initialMouseX) / zoomLevel;

        onVideoTrackUpdate(prevItems => prevItems.map(item => {
            if (item.id === resizeItem.id) {
                const minDur = 0.1;

                let newStart = initialItemStart;
                let newDuration = initialItemDuration;
                let newMediaStartOffset = item.mediaStartOffset ?? 0;

                const initialOffset = resizeItem.mediaStartOffset ?? 0;
                // [FIX] Allow infinite resizing for images, text, scenes. Only clamp video/music.
                const isMedia = item.type === 'video' || item.type === 'music';

                let source = Infinity;
                if (isMedia) {
                    if (item.sourceDuration && Number.isFinite(item.sourceDuration)) {
                        source = item.sourceDuration;
                    } else {
                        // If source duration is unknown/loading, clamp to current duration to prevent user from dragging into void
                        // consistently until metadata loads.
                        source = item.duration || 10;
                    }
                }

                if (resizeHandle === 'start') {
                    // Proposed start
                    let proposedStart = Math.max(0, initialItemStart + deltaX);

                    // cannot un-crop beyond 0
                    const earliestStart = Math.max(0, initialItemStart - initialOffset);
                    if (proposedStart < earliestStart) proposedStart = earliestStart;

                    const originalEnd = initialItemStart + initialItemDuration;
                    if (proposedStart > originalEnd - minDur) proposedStart = originalEnd - minDur;

                    // compute offset from shift
                    const shift = proposedStart - initialItemStart;
                    let proposedOffset = initialOffset + shift;
                    if (proposedOffset < 0) proposedOffset = 0;

                    let proposedDur = originalEnd - proposedStart;

                    // clamp duration using source - offset
                    const maxDurAllowed = (source === Infinity) ? Infinity : Math.max(minDur, source - proposedOffset);
                    if (proposedDur > maxDurAllowed) proposedDur = maxDurAllowed;

                    newStart = proposedStart;
                    newDuration = Math.max(minDur, proposedDur);
                    newMediaStartOffset = proposedOffset;
                } else {
                    // end
                    const offset = item.mediaStartOffset ?? 0;
                    const sourceMaxDuration = source === Infinity ? Infinity : Math.max(minDur, source - offset);

                    newDuration = Math.max(minDur, initialItemDuration + deltaX);
                    if (newDuration > sourceMaxDuration) newDuration = sourceMaxDuration;
                    if (newDuration > sourceMaxDuration) newDuration = sourceMaxDuration;
                }


                // [LIMIT] Enforce MAX_TIMELINE_DURATION
                // Only 'end' handle can typically extend beyond limit if start is valid.
                if (newStart + newDuration > MAX_TIMELINE_DURATION) {
                    newDuration = Math.max(minDur, MAX_TIMELINE_DURATION - newStart);
                }

                // ✅ collision for BOTH handles - [FIX] pass direction from resizeHandle
                const safeState = resolveResizeCollision(item, newStart, newDuration, prevItems, resizeHandle);

                // ✅ if collision adjusted start while trimming start, re-derive offset from final start
                if (resizeHandle === 'start') {
                    const finalShift = safeState.start - initialItemStart;
                    let finalOffset = initialOffset + finalShift;
                    if (finalOffset < 0) finalOffset = 0;

                    // keep earliest-start invariant (defensive)
                    const earliestStart = Math.max(0, initialItemStart - initialOffset);
                    if (safeState.start < earliestStart) {
                        // if something pushed us earlier (shouldn't), clamp
                        safeState.start = earliestStart;
                        safeState.duration = (initialItemStart + initialItemDuration) - safeState.start;
                        finalOffset = 0;
                    }

                    newMediaStartOffset = finalOffset;
                }

                return {
                    ...item,
                    start: safeState.start,
                    duration: safeState.duration,
                    mediaStartOffset: newMediaStartOffset,
                };
            }
            return item;
        }), false);
    }, [isResizing, resizeItem, resizeHandle, initialMouseX, initialItemStart, initialItemDuration, zoomLevel, onVideoTrackUpdate]);

    const handleResizeEnd = useCallback(() => {
        setIsResizing(false);
        setResizeItem(null);
        setResizeHandle(null);
        // [FIX] Use prev => prev to commit the latest state, avoiding stale closure
        onVideoTrackUpdate?.(prev => prev, true);
    }, [onVideoTrackUpdate]);

    useEffect(() => {
        if (isResizing) {
            window.addEventListener('mousemove', handleResize);
            window.addEventListener('mouseup', handleResizeEnd);
        } else {
            window.removeEventListener('mousemove', handleResize);
            window.removeEventListener('mouseup', handleResizeEnd);
        }
        return () => {
            window.removeEventListener('mousemove', handleResize);
            window.removeEventListener('mouseup', handleResizeEnd);
        };
    }, [isResizing, handleResize, handleResizeEnd]);

    // 🔍 Debug Logger (Development Only)
    useEffect(() => {
        if (process.env.NODE_ENV !== 'production') {
            console.log("Timeline Debug:", { maxContentTime, totalDuration });
            console.table(videoTrackItems.map(i => ({
                id: i.id,
                type: i.type,
                start: i.start,
                duration: i.duration,
                end: i.start + i.duration,
                sourceDuration: i.sourceDuration,
                isResolved: i.isDurationResolved
            })));
        }
    }, [videoTrackItems, maxContentTime, totalDuration]);

    const handleTrim = useCallback((segmentId: string, startTime: number, endTime: number) => {
        if (!onCardsUpdate) return;
        onCardsUpdate(prevCards => prevCards.map(card => {
            if (card.id === segmentId) {
                const newDuration = endTime - startTime;
                return {
                    ...card,
                    duration: newDuration,
                    trimStart: startTime,
                    trimEnd: endTime
                };
            }
            return card;
        }));
        // setIsPlaying(false); // This state is not defined in this component
        alert(`✅ Trimmed: ${(endTime - startTime).toFixed(2)}s`);
    }, [onCardsUpdate]);

    const handleDelete = useCallback((segmentId: string) => {
        if (!onCardsUpdate) return;
        onCardsUpdate(prevCards => prevCards.filter(card => card.id !== segmentId));
        // setIsPlaying(false); // This state is not defined in this component
        // alert(`🗑️ Deleted segment.`);
    }, [onCardsUpdate]);

    const handleDeleteVideoItem = useCallback((itemId: string) => {
        if (!onVideoTrackUpdate) return;
        if (confirm('Delete this clip?')) {
            const newItems = videoTrackItems.filter(i => i.id !== itemId);
            onVideoTrackUpdate(newItems, true); // [FIX] Commit to history
        }
    }, [videoTrackItems, onVideoTrackUpdate]);

    const handleDurationLoad = useCallback((blockId: string, duration: number) => {
        if (!onCardsUpdate) return;
        onCardsUpdate(prevCards => {
            const index = prevCards.findIndex(c => c.id === blockId);
            if (index === -1) return prevCards;

            const card = prevCards[index];
            const currentDuration = card.duration || 0;

            // Logic: 
            // - If uninitialized (0), align with file duration.
            // - If current > duration (file is shorter than block), snap to file length.
            // - If current < duration (block is shorter than file), assume USER TRIMMED it. Do not extend.

            const shouldUpdate = currentDuration === 0 ||
                (Math.abs(currentDuration - duration) > 0.2 && currentDuration > duration);

            if (shouldUpdate) {
                const newCards = [...prevCards];
                newCards[index] = { ...card, duration: duration };
                return newCards;
            }
            return prevCards;
        });
    }, [onCardsUpdate]);

    // --- Keyboard Shortcuts ---
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            // Ignore if typing in an input
            if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || (e.target as HTMLElement).isContentEditable) {
                return;
            }

            switch (e.code) {
                case 'Space':
                    e.preventDefault();
                    handlePlayPause();
                    break;
                case 'ArrowRight':
                    handleSeek(Math.min(totalDuration, currentTime + 1));
                    break;
                case 'ArrowLeft':
                    handleSeek(Math.max(0, currentTime - 1));
                    break;
                case 'Delete':
                case 'Backspace':
                    // Delete selected items
                    if (selectedItemIds.length > 0) {
                        if (confirm(`Delete ${selectedItemIds.length} items?`)) {
                            const newItems = videoTrackItems.filter(i => !selectedItemIds.includes(i.id));
                            // [FIX] Commit to history
                            onVideoTrackUpdate?.(newItems, true);
                        }
                    }
                    // Handle Active Block (Voice) - Handled separately via onDelete?
                    // actually if activeBlockId is set, we might want to delete it too.
                    if (activeBlockId && onDelete) {
                        onDelete();
                    }
                    break;
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [
        handlePlayPause,
        handleSeek,
        totalDuration,
        currentTime,
        selectedItemIds,
        videoTrackItems,
        activeBlockId,
        onDelete,
        onVideoTrackUpdate
    ]); // [FIX] Added missing deps to prevent stale closures



    const handleToggleLock = (trackId: string) => {
        if (!onLayerUpdate || !layers) return;
        const match = trackId.match(/^t-video-(\d+)$/);
        if (match) {
            const index = parseInt(match[1]);
            const layer = layers.find(l => l.order === index);
            if (layer) {
                onLayerUpdate(layer.id, { isLocked: !layer.isLocked });
            }
        }
    };

    const handleToggleVisibility = (trackId: string) => {
        if (!onLayerUpdate || !layers) return;
        const match = trackId.match(/^t-video-(\d+)$/);
        if (match) {
            const index = parseInt(match[1]);
            const layer = layers.find(l => l.order === index);
            if (layer) {
                onLayerUpdate(layer.id, { isVisible: !layer.isVisible });
            }
        }
    };


    const handleLayerDragStart = (e: React.DragEvent, index: number) => {
        e.dataTransfer.setData('application/layer-index', index.toString());
        e.dataTransfer.effectAllowed = 'move';
    };

    const handleLayerDrop = (e: React.DragEvent, dropIndex: number) => {
        e.preventDefault();
        // [FIX] Guard against invalid local drop index (e.g. non-video track)
        if (dropIndex < 0) return;

        const dragIndexStr = e.dataTransfer.getData('application/layer-index');
        if (!dragIndexStr) return;

        const dragIndex = parseInt(dragIndexStr);
        if (isNaN(dragIndex) || dragIndex === dropIndex) return;

        if (onLayerReorder) {
            onLayerReorder(dragIndex, dropIndex);
        }
    };

    const handleRenameLayer = (trackId: string, newName: string) => {
        if (!onLayerUpdate || !layers) return;
        const match = trackId.match(/^t-video-(\d+)$/);
        if (match) {
            const index = parseInt(match[1]);
            const layer = layers.find(l => l.order === index);
            if (layer) {
                onLayerUpdate(layer.id, { name: newName });
            }
        }
    };

    // --- Render ---

    // [FIX] Moved useImperativeHandle here to access all closured variables
    React.useImperativeHandle(ref, () => ({
        play: () => setIsPlaying(true),
        pause: () => setIsPlaying(false),
        seek: (time) => handleSeek(time),
        togglePlayPause: () => setIsPlaying(prev => !prev),
        split: () => {
            // Logic to split active item at current time
            const time = currentTime;

            // 1. Check Voice Track
            if (activeBlockId) {
                const item = voiceTrackItems.find(i => i.blockId === activeBlockId);
                if (item && time >= item.start && time < item.start + item.duration) {
                    onSplit?.(item.blockId as string, time, 'voice');
                    onToolChange?.('select'); // Auto-revert
                    return;
                }
            }

            // 2. Check Video/Other Tracks
            if (selectedItemIds.length > 0) {
                const id = selectedItemIds[0];
                const item = videoTrackItems.find(i => i.id === id);
                if (item && time >= item.start && time < item.start + item.duration) {
                    onSplit?.(item.id, time, item.type as any);
                    onToolChange?.('select'); // Auto-revert
                    return;
                }
            }
        }
    }));

    // --- Render ---

    return (
        <div className="flex flex-col h-full bg-[var(--timeline-bg)] text-[var(--foreground)] select-none" dir="ltr">
            {/* Hidden Audio Players */}
            <audio ref={audioRef} className="hidden" />
            
            {/* Dynamic Music Players */}
            {videoTrackItems.filter(item => item.type === 'music').map(item => (
                <TimelineAudioPlayer
                    key={item.id}
                    item={item}
                    currentTime={currentTime}
                    isPlaying={isPlaying}
                    playbackRate={playbackRate}
                    masterVolume={masterVolume}
                />
            ))}

            {/* Context Menu */}
            {contextMenu && (
                <div
                    className="fixed z-50 bg-[var(--popover)] border border-[var(--border)] rounded shadow-2xl py-1 min-w-[160px] flex flex-col"
                    style={{ left: contextMenu.x, top: contextMenu.y }}
                    onClick={(e) => e.stopPropagation()}
                >
                    <button
                        className="px-4 py-2 text-left text-sm hover:bg-white/10 text-gray-200 transition-colors"
                        onClick={() => {
                            const match = contextMenu.trackId.match(/^t-video-(\d+)$/);
                            if (match && onLayerUpdate && layers) {
                                const index = parseInt(match[1]);
                                const layer = layers.find(l => l.order === index);
                                if (layer) {
                                    const newName = prompt("Rename Layer", layer.name);
                                    if (newName && newName.trim()) {
                                        onLayerUpdate(layer.id, { name: newName.trim() });
                                    }
                                }
                            }
                            setContextMenu(null);
                        }}
                    >
                        Rename
                    </button>
                    <button
                        className="px-4 py-2 text-left text-sm hover:bg-white/10 text-gray-200 transition-colors"
                        onClick={() => {
                            const match = contextMenu.trackId.match(/^t-video-(\d+)$/);
                            if (match && onDuplicateLayer && layers) {
                                // Need Layer ID
                                const index = parseInt(match[1]);
                                const layer = layers.find(l => l.order === index);
                                if (layer) onDuplicateLayer(layer.id);
                            }
                            setContextMenu(null);
                        }}
                    >
                        Duplicate Layer
                    </button>
                    <div className="h-px bg-white/10 my-1" />
                    <button
                        className="px-4 py-2 text-left text-sm hover:bg-white/10 text-gray-200 transition-colors"
                        onClick={() => {
                            const match = contextMenu.trackId.match(/^t-video-(\d+)$/);
                            if (match && onClearLayer && layers) {
                                const index = parseInt(match[1]);
                                const layer = layers.find(l => l.order === index);
                                if (layer) onClearLayer(layer.id);
                            }
                            setContextMenu(null);
                        }}
                    >
                        Clear Contents
                    </button>
                    <button
                        className="px-4 py-2 text-left text-sm hover:bg-red-500/10 text-red-400 hover:text-red-300 transition-colors"
                        onClick={() => {
                            const match = contextMenu.trackId.match(/^t-video-(\d+)$/);
                            if (match && onDeleteLayer && layers) {
                                const index = parseInt(match[1]);
                                const layer = layers.find(l => l.order === index);
                                if (layer) onDeleteLayer(layer.id);
                            }
                            setContextMenu(null);
                        }}
                    >
                        Delete Layer
                    </button>
                </div>
            )}

            {/* Toolbar Removed (Lifted to Parent) */}


            {/* Timeline Area */}
            <div className="flex-1 flex overflow-hidden relative">
                {/* Left Sidebar (Headers) */}
                <div
                    ref={headersScrollRef}
                    className="w-48 flex-shrink-0 bg-[var(--card)] border-r border-[var(--border)] z-20 flex flex-col pt-8 shadow-xl overflow-hidden"
                >
                    {
                        tracks.map(track => {
                            const match = track.id.match(/^t-video-(\d+)$/);
                            const layerIndex = match ? parseInt(match[1]) : -1;
                            const isActive = track.items.some(i => selectedItemIds.includes(i.id));

                            return (
                                <div
                                    key={track.id}
                                    draggable={layerIndex !== -1}
                                    onDragStart={(e) => handleLayerDragStart(e, layerIndex)}
                                    // Use shared handler for consisten snap/drop support
                                    onDragOver={handleDragOver}
                                    onDrop={(e) => handleLayerDrop(e, layerIndex)}
                                    onContextMenu={(e) => handleHeaderContextMenu(e, track.id)}
                                    className="relative cursor-grab active:cursor-grabbing"
                                >
                                    {/* Drop Indicator Logic could go here (border-top?) */}
                                    <TrackHeader
                                        track={track}
                                        isActive={isActive}
                                        onToggleMute={() => { }}
                                        onToggleHide={() => handleToggleVisibility(track.id)}
                                        onToggleLock={() => handleToggleLock(track.id)}
                                        onRename={(name) => handleRenameLayer(track.id, name)}
                                        onVolumeChange={(volume) => onTrackVolumeChange?.(track.id, volume)}
                                        onDelete={() => {
                                            // [FIX] Use layer.id not track.id
                                            const match = track.id.match(/^t-video-(\d+)$/);
                                            if (!match || !onDeleteLayer || !layers) return;
                                            const index = parseInt(match[1], 10);
                                            const layer = layers.find(l => l.order === index);
                                            if (layer) onDeleteLayer(layer.id);
                                        }}
                                    />
                                </div>
                            );
                        })
                    }
                </div>

                {/* Right Scrollable Area (Tracks) */}
                <div
                    ref={timelineScrollRef}
                    className="flex-1 overflow-auto relative custom-scrollbar bg-background/50"
                    style={{ cursor: activeTool === 'razor' ? 'crosshair' : 'default' }}
                    onScroll={(e) => {
                        const sl = e.currentTarget.scrollLeft;
                        scrollLeftRef.current = sl;

                        if (headersScrollRef.current) {
                            headersScrollRef.current.scrollTop = e.currentTarget.scrollTop;
                        }

                        if (scrollRafRef.current == null) {
                            scrollRafRef.current = requestAnimationFrame(() => {
                                scrollRafRef.current = null;
                                setScrollLeft(scrollLeftRef.current);
                            });
                        }
                    }}
                    onDragOver={handleDragOverGlobal}
                    onDragLeave={() => setSnapLineTime(null)}
                    onDrop={handleDrop}
                    onMouseMove={handleContainerMouseMove}
                    onMouseLeave={() => setMouseTime(-1)}
                    onClick={handleContainerClick}
                >
                    {/* Time Ruler and Overlay Wrapper */}
                    <div className="sticky top-0 z-30 flex" style={{ width: `${Math.max((timelineScrollRef.current?.clientWidth || 1000), totalDuration * zoomLevel + 100)}px` }}>
                        <div className="w-0 flex-shrink-0" /> {/* Spacer removed (using absolute) */}

                        <div className="flex-1 relative">
                            <MemoTimeRuler
                                zoomLevel={zoomLevel}
                                currentTime={currentTime}
                                onSeek={handleSeek}
                                duration={Math.max((timelineScrollRef.current?.clientWidth || 1000) / zoomLevel, totalDuration + 5)}
                                scrollLeft={scrollLeft}
                                scrollLeftRef={scrollLeftRef}
                                viewportWidth={timelineScrollRef.current?.clientWidth ?? 0}
                            />

                            {/* Creator Mode Overlay */}
                            {isCreatorMode && (
                                <CreatorModeOverlay
                                    totalDuration={Math.max(totalDuration, 30)}
                                    zoomLevel={zoomLevel}
                                    height={manualLayerCount * TRACK_HEIGHT + 200}
                                    currentTime={currentTime}
                                    onSeek={handleSeek}
                                    scrollLeftRef={scrollLeftRef}
                                    viewportWidth={timelineScrollRef.current?.clientWidth ?? 0}
                                />
                            )}
                        </div>
                    </div>

                    {/* Tracks Container */}
                    <div
                        className="relative min-h-full"
                        style={{ width: `${Math.max(totalDuration * zoomLevel, 1000)}px`, minWidth: '100%' }}
                        onDragOver={(e) => handleDragOver(e)}
                        onDrop={(e) => handleDrop(e)}
                    >

                        {/* Global Playhead Line */}
                        <div
                            className="absolute top-0 bottom-0 w-px bg-[var(--playhead)] z-30 pointer-events-none shadow-[0_0_10px_rgba(78,86,192,0.5)]"
                            style={{ left: `${currentTime * zoomLevel}px` }}
                        />

                        {/* Snap Guide Line */}
                        {snapLineTime !== null && (
                            <div
                                className="absolute top-0 bottom-0 w-px bg-[var(--snap-line)] z-40 pointer-events-none shadow-[0_0_10px_rgba(255,209,102,0.5)]"
                                style={{ left: `${snapLineTime * zoomLevel}px` }}
                            />
                        )}

                        {/* Razor Cursor */}
                        {
                            activeTool === 'razor' && mouseTime >= 0 && (
                                <div
                                    className="absolute top-0 bottom-0 border-l border-dashed border-red-500/70 pointer-events-none z-50 flex flex-col items-center"
                                    style={{ left: `${mouseTime * zoomLevel}px` }}
                                >
                                    <div className="absolute -top-4 text-red-500 bg-white dark:bg-black rounded-full p-0.5 shadow-sm border border-red-500/20">
                                        <Scissors size={14} />
                                    </div>
                                </div>
                            )
                        }

                        {/* Tracks */}
                        <div className="flex flex-col">
                            {tracks.map(track => (
                                <div
                                    key={track.id}
                                    className={`border-b border-[var(--timeline-grid-strong)] relative bg-[var(--timeline-grid)] hover:bg-[var(--timeline-grid-strong)] transition-colors group overflow-hidden ${activeTool === 'razor' ? 'cursor-crosshair' : ''}`}
                                    style={{ height: TRACK_HEIGHT }}
                                    onDragOver={(e) => handleDragOver(e, track.type)}
                                    onDragLeave={() => setSnapLineTime(null)}
                                    onDrop={(e) => handleDrop(e, track.type, track.id)}
                                >
                                    {/* Grid Lines */}
                                    <div className="absolute inset-0 pointer-events-none opacity-5"
                                        style={{
                                            backgroundImage: 'linear-gradient(to right, var(--timeline-grid-strong) 1px, transparent 1px)',
                                            backgroundSize: `${zoomLevel}px 100%`
                                        }}
                                    />

                                    {/* Items */}
                                    {track.items.map(item => {
                                        const isVisual = item.type === 'video' || item.type === 'scene' || item.type === 'image' || item.type === 'text';
                                        // Standard Width Calculation (Reverted Strict Guard)
                                        const safeDuration = (Number.isFinite(item.duration) && item.duration > 0) ? item.duration : 5;
                                        const width = Math.max(1, safeDuration * zoomLevel);
                                        const left = item.start * zoomLevel;
                                        const isSelected = activeBlockId && item.blockId === activeBlockId;
                                        const isDimmed = track.isHidden; // Visibility dimming

                                        return (
                                            <div
                                                key={item.id}
                                                className={`absolute top-1 bottom-1 group/item z-10 ${isSelected ? 'z-20' : ''} ${isDimmed ? 'opacity-50' : ''} ${track.isLocked ? 'cursor-not-allowed' : (activeTool === 'razor' ? 'cursor-crosshair' : 'cursor-pointer')}`}
                                                style={{ left: `${left}px`, width: `${width}px` }}
                                                // Removed overflow-hidden from parent to allow handles to show
                                                draggable={activeTool !== 'razor' && !track.isLocked} // Disable drag if locked
                                                onDragStart={(e) => activeTool !== 'razor' && !track.isLocked && handleDragStart(e, item.blockId || item.id, track.type)}
                                                onDragEnd={() => {
                                                    // [FIX] Cleanup drag state on end (even if dropped outside)
                                                    setDraggingItemId(null);
                                                    setDragTargetIndex(null);
                                                    setSnapLineTime(null);
                                                }}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    console.log('[RAZOR_DEBUG] Item Clicked', { activeTool, trackType: track.type, itemId: item.id });
                                                    // [Razor Tool]
                                                    if (activeTool === 'razor') {
                                                        if (track.isLocked) {
                                                            console.log('[RAZOR_DEBUG] Track locked');
                                                            return;
                                                        }

                                                        // Ensure we have scroll container reference
                                                        if (!timelineScrollRef.current) {
                                                            console.log('[RAZOR_DEBUG] No timelineScrollRef!');
                                                            return;
                                                        }

                                                        const rect = timelineScrollRef.current.getBoundingClientRect();
                                                        // Calculate time based on global mouse position relative to scroll container
                                                        const x = e.clientX - rect.left + scrollLeftRef.current;
                                                        const clickTime = Math.max(0, x / zoomLevel);
                                                        console.log('[RAZOR_DEBUG] Cutting at time:', clickTime);

                                                        // Call split
                                                        onSplit?.(item.blockId || item.id, clickTime, track.type);
                                                        onToolChange?.('select'); // Auto-revert back to select pointer
                                                    } else {
                                                        // Normal Selection
                                                        if (track.type === 'voice') {
                                                            onBlockClick?.(item.blockId!);
                                                        } else {
                                                            onVideoClick?.(item.id, e);
                                                        }
                                                    }
                                                }}
                                            >
                                                {/* Item Content */}
                                                <div className="h-full w-full relative">
                                                    {/* Delete Button for Video Items */}
                                                    {track.type !== 'voice' && !track.isLocked && (
                                                        <button
                                                            className="absolute top-1 right-1 p-1.5 bg-red-500/80 hover:bg-red-600 text-white rounded-md opacity-0 group-hover/item:opacity-100 transition-all z-30 shadow-sm backdrop-blur-sm"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                handleDeleteVideoItem(item.id);
                                                            }}
                                                            title="Delete Clip"
                                                        >
                                                            <Trash2 size={14} />
                                                        </button>
                                                    )}
                                                    {track.type === 'voice' ? (
                                                        getMediaUrl(item) ? (
                                                            // Voice Waveform
                                                            <WaveformSegment
                                                                audioUrl={getMediaUrl(item)!}
                                                                duration={item.duration}
                                                                isPlaying={isPlaying && currentTime >= item.start && currentTime < item.start + item.duration}
                                                                color={isPlaying && currentTime >= item.start && currentTime < item.start + item.duration ? '#00A6FB' : '#475569'}
                                                                progressColor="#00A6FB"
                                                                zoomLevel={zoomLevel}
                                                                playbackTime={Math.max(0, currentTime - item.start)}
                                                                onSeek={(t) => handleSeek(item.start + t)}
                                                                onTrim={handleTrim}
                                                                onDelete={handleDelete}
                                                                segmentId={item.blockId}
                                                                onClick={() => onBlockClick?.(item.blockId!)}
                                                                onDurationLoaded={(dur) => handleDurationLoad(item.blockId!, dur)}
                                                                quality={settings.waveformQuality}
                                                            />
                                                        ) : (
                                                            // Placeholder for ungenerated voice
                                                            <div
                                                                className="w-full h-full flex items-center justify-center bg-[#706F6F]/50 border-2 border-dashed border-gray-500 rounded-lg cursor-pointer hover:bg-[#706F6F]/70 transition-colors"
                                                                onClick={() => onBlockClick?.(item.blockId!)}
                                                            >
                                                                <span className="text-xs text-gray-300 flex items-center gap-2">
                                                                    {item.isGenerating ? (
                                                                        <>
                                                                            <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                                                            جاري التوليد...
                                                                        </>
                                                                    ) : (
                                                                        'Waiting for generation...'
                                                                    )}
                                                                </span>
                                                            </div>
                                                        )
                                                    ) : track.type === 'music' ? (
                                                        getMediaUrl(item) ? (
                                                            // Music Waveform [FIX: Separate handling for Music]
                                                            <WaveformSegment
                                                                audioUrl={getMediaUrl(item)!}
                                                                duration={item.duration}
                                                                isPlaying={isPlaying && currentTime >= item.start && currentTime < item.start + item.duration}
                                                                color={isPlaying && currentTime >= item.start && currentTime < item.start + item.duration ? '#00A6FB' : '#475569'}
                                                                progressColor="#00A6FB"
                                                                zoomLevel={zoomLevel}
                                                                playbackTime={Math.max(0, currentTime - item.start)}
                                                                onSeek={(t) => handleSeek(item.start + t)}
                                                                onTrim={(id, s, e) => {
                                                                    // Update videoTrackItems for music
                                                                    const newDur = e - s;
                                                                    onVideoTrackUpdate?.(prev =>
                                                                        prev.map(x => x.id === id ? { ...x, duration: newDur, mediaStartOffset: s } : x)
                                                                        , true);
                                                                }}
                                                                onDelete={(id) => onVideoTrackUpdate?.(prev => prev.filter(x => x.id !== id), true)}
                                                                segmentId={item.id} // Use item.id for music
                                                                onClick={() => onVideoClick?.(item.id)}
                                                                onDurationLoaded={(dur) => {
                                                                    onVideoTrackUpdate?.(prev => prev.map(x =>
                                                                        x.id === item.id ? { ...x, duration: dur, sourceDuration: dur, isDurationResolved: true } : x
                                                                    ), true);
                                                                }}
                                                                quality={settings.waveformQuality}
                                                            />
                                                        ) : (
                                                            <div className="animate-pulse bg-white/5 w-full h-full" />
                                                        )
                                                    ) : (track.type === 'image' || track.type === 'video') ? (
                                                        <div className={`w-full h-full flex items-center justify-center overflow-hidden relative rounded-sm ${item.type === 'text' ? 'bg-primary/20 border-primary/50 text-primary-foreground' : 'bg-muted border-white/10'}`}>
                                                            {(() => {
                                                                // [FIX] Use centralized getMediaUrl for consistent URL handling
                                                                const mediaUrl = getMediaUrl(item);

                                                                if (item.type === 'text') {
                                                                    // Text Item Preview
                                                                    return (
                                                                        <div className="w-full h-full flex px-2 items-center overflow-hidden">
                                                                            <div className="flex items-center gap-1.5 min-w-0">
                                                                                <span className="flex-shrink-0 w-4 h-4 rounded bg-primary text-[10px] uppercase font-bold text-white flex items-center justify-center">T</span>
                                                                                <span className="truncate text-xs font-medium text-white/90 drop-shadow-md">
                                                                                    {item.content || 'Text'}
                                                                                </span>
                                                                            </div>
                                                                        </div>
                                                                    );
                                                                }

                                                                if (!mediaUrl) {
                                                                    // Fallback loading indicator
                                                                    return (
                                                                        <div className="w-full h-full flex items-center justify-center">
                                                                            <div className="animate-pulse rounded-full w-6 h-6 bg-white/20" />
                                                                        </div>
                                                                    );
                                                                }

                                                                const isVideo = item.type === 'video' || item.type === 'scene' ||
                                                                    /\.(mp4|mov|webm|m4v|avi|mkv)$/i.test(mediaUrl);

                                                                return (
                                                                    <>
                                                                        {isVideo ? (
                                                                            // Filmstrip for Video
                                                                            <div className="w-full h-full relative overflow-hidden bg-black">
                                                                                <video
                                                                                    src={toProxiedUrl(mediaUrl, 'video')}
                                                                                    crossOrigin="anonymous"
                                                                                    muted
                                                                                    preload="metadata"
                                                                                    className="h-full w-auto max-w-none object-cover opacity-80"
                                                                                    style={{ width: '100%', objectFit: 'cover' }}
                                                                                />
                                                                                {/* Filmstrip Overlay */}
                                                                                <div
                                                                                    className="absolute top-0 bottom-0 left-0 right-0 pointer-events-none opacity-30"
                                                                                    style={{
                                                                                        backgroundImage: 'linear-gradient(90deg, transparent 50%, rgba(0,0,0,0.5) 50%)',
                                                                                        backgroundSize: '80px 100%'
                                                                                    }}
                                                                                />
                                                                            </div>
                                                                        ) : (
                                                                            // Filmstrip for Image
                                                                            <div
                                                                                className="w-full h-full opacity-80"
                                                                                style={{
                                                                                    backgroundImage: `url(${toProxiedUrl(mediaUrl, 'video')})`,
                                                                                    backgroundRepeat: 'repeat-x',
                                                                                    backgroundSize: 'auto 100%',
                                                                                    backgroundPosition: 'left center'
                                                                                }}
                                                                            />
                                                                        )}

                                                                        <div className="absolute bottom-1 left-1 flex flex-col max-w-full pointer-events-none z-10">
                                                                            {item.type === 'scene' && (
                                                                                <span className="text-[9px] bg-blue-600/80 text-white px-1 rounded mb-0.5 w-fit">VIDEO</span>
                                                                            )}
                                                                            <span className="text-[10px] text-white/90 truncate bg-black/50 px-1 rounded">{mediaUrl.split('/').pop()}</span>
                                                                        </div>
                                                                    </>
                                                                );
                                                            })()}
                                                        </div>
                                                    ) : (
                                                        <div className="p-2 text-xs truncate text-gray-300">
                                                            {item.content}
                                                        </div>
                                                    )}

                                                    {/* Loading Overlay for Generating Blocks (Even if they have audioUrl, e.g. re-generating) */}
                                                    {item.isGenerating && item.audioUrl && (
                                                        <div className="absolute inset-0 bg-black/50 flex items-center justify-center backdrop-blur-sm z-20">
                                                            <div className="flex items-center gap-2 text-white text-xs font-bold">
                                                                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                                                <span>جاري التحديث...</span>
                                                            </div>
                                                        </div>
                                                    )}

                                                    {/* Handles (Visual only for non-voice for now) */}
                                                    {track.type !== 'voice' && (
                                                        <>
                                                            {/* Left Handle */}
                                                            <div
                                                                className="absolute -left-2 top-0 bottom-0 w-4 hover:bg-primary/20 cursor-w-resize z-50 group/handle flex items-center justify-center transition-opacity opacity-0 group-hover:opacity-100"
                                                                draggable={false}
                                                                onMouseDown={(e) => { if (track.isLocked) return; handleResizeStart(e, item, 'start'); }}
                                                            >
                                                                <div className="w-1 h-6 bg-white/80 rounded-full shadow-sm pointer-events-none" />
                                                            </div>

                                                            {/* Right Handle */}
                                                            <div
                                                                className="absolute -right-2 top-0 bottom-0 w-4 hover:bg-primary/20 cursor-e-resize z-50 group/handle flex items-center justify-center transition-opacity opacity-0 group-hover:opacity-100"
                                                                draggable={false}
                                                                onMouseDown={(e) => { if (track.isLocked) return; handleResizeStart(e, item, 'end'); }}
                                                            >
                                                                <div className="w-1 h-6 bg-white/80 rounded-full shadow-sm pointer-events-none" />
                                                            </div>
                                                        </>
                                                    )}

                                                </div>
                                            </div>
                                        );
                                    })}

                                    {/* Add Block Button (Only for Voice Track) */}
                                    {track.type === 'voice' && onAddBlock && (
                                        <div
                                            className="absolute top-1/2 -translate-y-1/2 z-10"
                                            style={{
                                                left: `${(track.items.length > 0
                                                    ? (track.items[track.items.length - 1].start + track.items[track.items.length - 1].duration)
                                                    : 0) * zoomLevel + 20}px`
                                            }}
                                        >
                                            <button
                                                onClick={onAddBlock}
                                                className="w-8 h-8 rounded-full bg-primary/20 border border-primary flex items-center justify-center text-primary hover:bg-primary hover:text-white transition-all shadow-lg hover:shadow-primary/50 hover:scale-110"
                                                title="Add Voice Block"
                                            >
                                                <Plus size={18} strokeWidth={3} />
                                            </button>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </div>
        </div >
    );
});

export default Timeline;