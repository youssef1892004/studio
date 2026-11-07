'use client';

import { StudioBlock, TimelineItem, TimelineLayer, TrackType } from '@/lib/types';
import { MAX_TIMELINE_DURATION } from '@/lib/constants';
import React, { useRef, useEffect, useState, useMemo, useCallback } from 'react';
import { MediaClassifier } from '@/lib/media/MediaClassifier';
import { useAssetBuffer, ensureAssetBuffered } from './studio/hooks/useAssetBuffer';
import { resolvePlayableMediaUrl } from './studio/preview/VideoLayerRenderer';
import { isActualMediaUrl } from '@/lib/media-streaming';
import { useVideoThumbnail } from './studio/hooks/useVideoThumbnail';
import { PerformanceHUD, generateStressTestClips } from './timeline/PerformanceHUD';
import { v4 as uuidv4 } from 'uuid';
import { calculateDropTime, getSnapItemsForTrack } from './timeline/utils/snapEngine';
import { isCollidableVisual, resolveResizeCollision } from './timeline/utils/collisionEngine';
import { useTimelineDrag } from './timeline/hooks/useTimelineDrag';
import { useTimelineResize } from './timeline/hooks/useTimelineResize';
import dynamic from 'next/dynamic';
import { Play, Pause, ZoomIn, ZoomOut, Volume2, VolumeX, Eye, EyeOff, Lock, Unlock, Scissors, ChevronRight, ChevronLeft, Settings, SkipBack, SkipForward, Plus, Wand2, Trash2, Undo2, Redo2, MousePointer2, Layers, Activity, Sparkles } from 'lucide-react';
import { useKeyboardShortcuts } from './timeline/hooks/useKeyboardShortcuts';
import { useViewportEngine } from './timeline/hooks/useViewportEngine';
import { getVisibleItems } from './timeline/utils/viewportEngine';
import { useTimelineSelection, TrackLayout } from './timeline/hooks/useTimelineSelection';
import { usePlaybackClock } from './timeline/hooks/usePlaybackClock';
import { findEligibleBoundaries, removeTransitionFromBoundary, updateTransitionDuration, type TimelineBoundary } from '@/lib/transitions/transition-boundary';
import toast from 'react-hot-toast';
import Button from '@/components/ui/Button';
import { usePerformance } from '@/contexts/PerformanceContext';

// --- Timeline Audio Player Component ---
const TimelineAudioPlayer = React.memo(({ item, currentTime, isPlaying, playbackRate, masterVolume }: any) => {
    const audioRef = useRef<HTMLAudioElement>(null);
    const lastIdRef = useRef<string | null>(null);

    // Unmount cleanup: ensure audio element pauses when unmounted or filtered out
    useEffect(() => {
        return () => {
            if (audioRef.current) {
                try {
                    audioRef.current.pause();
                } catch {
                    // ignore
                }
            }
        };
    }, []);

    useEffect(() => {
        if (!audioRef.current || !item) return;
        const el = audioRef.current;

        // 1. Resolve URL
        const url: string = item.audioUrl || item.src || item.url || '';
        if (!url) return;

        const targetSrc = url.startsWith('http')
            ? `/api/asset-proxy?url=${encodeURIComponent(url)}`
            : url;

        // 2. Set src if changed (do NOT eagerly play here — wait for shouldPlay check in Step 6)
        if (lastIdRef.current !== item.id || !el.src) {
            lastIdRef.current = item.id;
            el.src = targetSrc;
        }

        // 3. Sync Time
        const itemOffset: number = item.mediaStartOffset || 0;
        const trackOffset = Math.max(0, currentTime - item.start + itemOffset);
        const drift = Math.abs(el.currentTime - trackOffset);

        const isActive = currentTime >= item.start && currentTime <= (item.start + item.duration);
        const shouldPlay = isPlaying && isActive;

        if (!el.seeking) {
            if (el.paused) {
                // When paused or stopped, maintain accurate playhead alignment
                if (drift > 0.04) {
                    el.currentTime = trackOffset;
                }
            } else if (shouldPlay) {
                // While actively playing, NEVER seek for minor or moderate timing differences.
                // Seeking a playing HTMLAudioElement flushes decoded PCM buffers and creates audible clicks/ticks.
                // Only seek if a genuine scrub or timeline jump occurred (drift > 0.8s).
                if (drift > 0.8) {
                    el.currentTime = trackOffset;
                }
            }
        }

        // 4. Sync Speed
        const itemSpeed: number = item.playbackRate ?? 1;
        const finalRate = playbackRate * itemSpeed;
        if (Math.abs(el.playbackRate - finalRate) > 0.01) {
            el.playbackRate = finalRate;
        }

        // 5. Sync Volume — [QUA-003] Use shared applyFade() instead of inline re-implementation
        const tInClip = Math.max(0, currentTime - item.start);
        const clipDur = Math.max(0.001, item.duration);
        const baseVol: number = item.isMuted ? 0 : (item.volume ?? 1);
        const vol = Math.max(0, Math.min(1,
            applyFade(tInClip, clipDur, baseVol, item.fadeIn ?? 0, item.fadeOut ?? 0) * masterVolume
        ));
        if (Math.abs(el.volume - vol) > 0.01) {
            el.volume = vol;
        }

        // 6. Play/Pause
        if (shouldPlay && el.paused) {
            // Align time before triggering playback if needed
            if (drift > 0.04 && !el.seeking) {
                el.currentTime = trackOffset;
            }
            el.play().catch(() => { });
        } else if (!shouldPlay && !el.paused) {
            el.pause();
        }
    }, [item, currentTime, isPlaying, playbackRate, masterVolume]);

    return <audio ref={audioRef} preload="auto" className="hidden" />;
});

// Dynamically loaded heavy components — loading fallbacks prevent silent blank renders on chunk load failure
const WaveformSegment = dynamic(() => import('./WaveformSegment'), {
    ssr: false,
    loading: () => <div className="animate-pulse bg-white/10 w-full h-full rounded" />,
});
const CreatorModeOverlay = dynamic(() => import('./timeline/CreatorModeOverlay'), {
    ssr: false,
    loading: () => <div className="animate-pulse bg-white/5 w-full h-full" />,
});

// [SEC-001] URL allowlist — only proxy URLs from trusted domains to prevent SSRF attacks
// Add your CDN / storage domains here.
const ALLOWED_PROXY_DOMAINS: string[] = [
    's3.eu-south-1.wasabisys.com',
    's3.amazonaws.com',
    'pixabay.com',
    'cdn.pixabay.com',
    'vimeocdn.com',
    'images.unsplash.com',
    'commondatastorage.googleapis.com',
    ...(process.env.NEXT_PUBLIC_ALLOWED_MEDIA_DOMAINS?.split(',').map(d => d.trim()) ?? []),
];

const isAllowedUrl = (url: string): boolean => {
    try {
        const { hostname, protocol } = new URL(url);
        if (!['http:', 'https:'].includes(protocol)) return false;
        return ALLOWED_PROXY_DOMAINS.some(d => hostname === d || hostname.endsWith('.' + d));
    } catch {
        return false;
    }
};

const TRACK_HEIGHT = 48;

// --- Types & Mock Data ---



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

const toProxiedUrl = (url: string, kind: 'audio' | 'video'): string => {
    if (!url) return url;

    // blob/local/relative — pass through directly
    if (!url.startsWith('http')) return url;

    // [SEC-001] Allowlist check — block SSRF attempts (e.g. 169.254.169.254 IMDS)
    if (!isAllowedUrl(url)) {
        console.warn('[Timeline][Security] Blocked non-allowlisted URL from proxy:', url);
        return '';
    }

    return `/api/asset-proxy?url=${encodeURIComponent(url)}`;
};

const BufferedTimelineMedia: React.FC<{ mediaUrl: string; isVideo: boolean; item: any }> = ({ mediaUrl, isVideo, item }) => {
    const streamUrl = isVideo ? resolvePlayableMediaUrl(mediaUrl) : (useAssetBuffer(mediaUrl) || mediaUrl);
    const thumbUrl = useVideoThumbnail(isVideo ? streamUrl : undefined);

    if (!streamUrl) {
        return (
            <div className="w-full h-full flex items-center justify-center bg-black">
                <div className="animate-pulse rounded-full w-4 h-4 bg-white/20" />
            </div>
        );
    }

    if (isVideo) {
        return (
            <div className="w-full h-full relative overflow-hidden bg-black flex items-center justify-center">
                {thumbUrl && (
                    <div 
                        className="absolute inset-0 bg-cover bg-center opacity-70"
                        style={{ backgroundImage: `url(${thumbUrl})` }}
                    />
                )}
                {!thumbUrl && <div className="absolute inset-0 bg-blue-900/20" />}
                <div
                    className="absolute top-0 bottom-0 left-0 right-0 pointer-events-none opacity-30"
                    style={{
                        backgroundImage: 'linear-gradient(90deg, transparent 50%, rgba(0,0,0,0.5) 50%)',
                        backgroundSize: '80px 100%'
                    }}
                />
            </div>
        );
    } else {
        return (
            <div
                className="w-full h-full opacity-80"
                style={{
                    backgroundImage: `url(${streamUrl})`,
                    backgroundRepeat: 'repeat-x',
                    backgroundSize: 'auto 100%',
                    backgroundPosition: 'left center'
                }}
            />
        );
    }
};

export const resolveMediaDimensions = async (url: string, kind: 'video' | 'image'): Promise<{ width: number; height: number }> => {
    // Validation
    if (!url || typeof url !== 'string') {
        return { width: 1920, height: 1080 }; // Default
    }

    // Use streaming Range URL for fast metadata probing without downloading the entire file into RAM
    const finalUrl = resolvePlayableMediaUrl(url);

    return new Promise((resolve, reject) => {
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
                video.remove();
            };

            video.addEventListener('loadedmetadata', onLoadedMetadata);
            video.addEventListener('error', onError);

            // Timeout
            setTimeout(() => {
                cleanup();
                resolve({ width: 1920, height: 1080 }); // Fallback on timeout
            }, 10000);

            video.src = finalUrl;
        }
        // For Image
        else {
            const img = new Image();
            img.crossOrigin = 'anonymous';

            const cleanup = () => {
                img.onload = null;
                img.onerror = null;
            };

            img.onload = () => {
                resolve({ width: img.naturalWidth || 1920, height: img.naturalHeight || 1080 });
                cleanup();
            };

            img.onerror = () => {
                resolve({ width: 1920, height: 1080 });
                cleanup();
            };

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

const resolveMediaDuration = async (url: string, kind: 'audio' | 'video'): Promise<number> => {
    if (!url) return 5;
    if (MediaClassifier.isImage(url)) {
        return 5;
    }
    let finalUrl = url;
    try {
        if (kind === 'video') {
            finalUrl = resolvePlayableMediaUrl(url);
        } else {
            finalUrl = await ensureAssetBuffered(url);
        }
    } catch (e) {
        console.error("Failed to buffer asset for duration", e);
    }

    return new Promise((resolve, reject) => {
        const el = kind === 'video' ? document.createElement('video') : document.createElement('audio');

        el.preload = 'metadata';
        el.muted = true;
        // @ts-ignore
        el.playsInline = true;

        // [CONC-003] Guard against double-cleanup (onloadedmetadata vs timeout race)
        let cleaned = false;
        const cleanup = () => {
            if (cleaned) return;
            cleaned = true;
            el.onloadedmetadata = null;
            el.onerror = null;
            try { el.pause(); } catch { }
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

        // Use cached blob
        el.src = finalUrl;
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

    const isDraggingRef = useRef(false);
    const rafIdRef = useRef<number | null>(null);
    const lastMouseXRef = useRef<number | null>(null);
    const lastSeekTimeRef = useRef<number>(-1);
    const cleanupDragRef = useRef<(() => void) | null>(null);

    useEffect(() => {
        return () => {
            if (rafIdRef.current !== null) {
                cancelAnimationFrame(rafIdRef.current);
                rafIdRef.current = null;
            }
            cleanupDragRef.current?.();
        };
    }, []);

    const handleSeekAtMouse = useCallback((clientX: number) => {
        if (!rulerRef.current) return;
        const rect = rulerRef.current.getBoundingClientRect();
        const x = clientX - rect.left;
        const newTime = Math.max(0, Math.min(duration, x / zoomLevel));
        if (Math.abs(lastSeekTimeRef.current - newTime) < 0.001) return;
        lastSeekTimeRef.current = newTime;
        onSeek(newTime);
    }, [zoomLevel, duration, onSeek]);

    const handleMouseDown = (e: React.MouseEvent) => {
        cleanupDragRef.current?.();
        isDraggingRef.current = true;
        handleSeekAtMouse(e.clientX);

        const handleMouseMove = (ev: MouseEvent) => {
            if (!isDraggingRef.current) return;
            lastMouseXRef.current = ev.clientX;
            if (rafIdRef.current === null) {
                rafIdRef.current = requestAnimationFrame(() => {
                    rafIdRef.current = null;
                    if (isDraggingRef.current && lastMouseXRef.current !== null) {
                        handleSeekAtMouse(lastMouseXRef.current);
                    }
                });
            }
        };
        const handleMouseUp = () => {
            isDraggingRef.current = false;
            if (rafIdRef.current !== null) {
                cancelAnimationFrame(rafIdRef.current);
                rafIdRef.current = null;
            }
            cleanupDragRef.current?.();
        };

        window.addEventListener('mousemove', handleMouseMove);
        window.addEventListener('mouseup', handleMouseUp);
        cleanupDragRef.current = () => {
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);
            cleanupDragRef.current = null;
        };
    };

    // [PERF-005] Memoize ticks generation
    const ticks = React.useMemo(() => {
        const generatedTicks = [];
        const step = zoomLevel < 30 ? 5 : zoomLevel < 80 ? 1 : 0.5;
        const majorStep = zoomLevel < 30 ? 30 : zoomLevel < 80 ? 10 : 5;
        const buffer = 200;
        const startTime = Math.max(0, (scrollLeft - buffer) / zoomLevel);
        const endTime = Math.min(duration, (scrollLeft + viewportWidth + buffer) / zoomLevel);

        const first = Math.floor(startTime / step) * step;
        const startIndex = Math.round(first / step);
        const endIndex = Math.ceil(endTime / step);

        for (let k = startIndex; k <= endIndex; k++) {
            const t = k * step;
            const position = t * zoomLevel;
            const isMajor = Math.abs(t % majorStep) < 1e-6 || Math.abs(t % majorStep - majorStep) < 1e-6;

            generatedTicks.push(
                <div key={k} className="absolute top-0 flex flex-col items-center pointer-events-none" style={{ left: `${position}px`, transform: 'translateX(-50%)' }}>
                    <div className={`w-px bg-[#a0aab5] ${isMajor ? 'h-3' : 'h-1.5'}`} />
                    {isMajor && (
                        <span className="text-[10px] text-[#a0aab5] font-mono mt-1 select-none">
                            {formatTimeShort(t)}
                        </span>
                    )}
                </div>
            );
        }
        return (
            <div className="relative w-full h-full">
                <div className="absolute top-0 left-0 right-0 h-px bg-[#a0aab5]" />
                {generatedTicks}
            </div>
        );
    }, [zoomLevel, scrollLeft, viewportWidth, duration]);

    const totalWidth = duration * zoomLevel;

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
                id="ruler-playhead"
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
            className={`w-48 flex-shrink-0 bg-card/50 backdrop-blur-sm border-r border-white/10 border-b border-white/5 flex items-center justify-between px-2.5 group hover:bg-white/5 transition-colors ${isActive ? 'bg-primary/10 border-l-2 border-l-primary' : ''}`}
            style={{ height: TRACK_HEIGHT }}
        >
            <div className="flex flex-col flex-1 mr-2 min-w-0">
                {isEditing ? (
                    <input
                        autoFocus
                        className="bg-black/50 text-white text-xs px-1 py-0.5 rounded border border-primary/50 outline-none w-full"
                        value={editName}
                        onChange={e => setEditName(e.target.value)}
                        onBlur={handleSave}
                        onKeyDown={handleKeyDown}
                        onMouseDown={e => e.stopPropagation()}
                    />
                ) : (
                    <span
                        className="text-gray-200 font-medium text-xs truncate w-full cursor-text hover:text-white transition-colors select-none"
                        title={track.name}
                        onDoubleClick={() => setIsEditing(true)}
                    >
                        {track.name}
                    </span>
                )}
                <div className="flex items-center justify-between w-full mt-0.5">
                    <span className="text-[10px] text-muted-foreground capitalize truncate">
                        {track.type === 'music' ? 'Audio / SFX' : (track.name.toLowerCase().includes('audio') || track.name.toLowerCase().includes('sfx') ? 'Audio' : track.type)}
                    </span>
                    <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity" onClick={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()}>
                        <Volume2 size={9} className="text-gray-500" />
                        <input
                            type="range"
                            min="0"
                            max="2"
                            step="0.01"
                            value={track.items.length > 0 ? (track.items[0] as any).volume ?? 1 : 1}
                            onChange={(e) => onVolumeChange?.(parseFloat(e.target.value))}
                            className="w-10 h-1 accent-primary cursor-pointer outline-none bg-gray-700 rounded-lg appearance-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-2 [&::-webkit-slider-thumb]:h-2 [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:rounded-full"
                            title="مستوى صوت المسار"
                        />
                    </div>
                </div>
            </div>
            <div className="flex gap-0.5 items-center justify-end opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                <button onClick={onToggleHide} className={`p-1 rounded hover:bg-white/10 ${track.isHidden ? 'text-primary' : 'text-gray-400'}`} title={track.isHidden ? "إظهار المسار" : "إخفاء المسار"}>
                    {track.isHidden ? <EyeOff size={13} /> : <Eye size={13} />}
                </button>
                <button onClick={onToggleLock} className={`p-1 rounded hover:bg-white/10 ${track.isLocked ? 'text-primary' : 'text-gray-400'}`} title={track.isLocked ? "إلغاء القفل" : "قفل المسار"}>
                    {track.isLocked ? <Lock size={13} /> : <Unlock size={13} />}
                </button>
                <button onClick={(e) => { e.stopPropagation(); onDelete(); }} className="p-1 rounded hover:bg-red-500/20 text-gray-400 hover:text-red-500" title="حذف المسار">
                    <Trash2 size={13} />
                </button>
            </div>
        </div>
    );
};

const formatTimeShort = (time: number) => {
    const minutes = Math.floor(time / 60);
    const seconds = Math.floor(time % 60);
    return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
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

// [LOG-005] resolveCollision was dead code — it was never called anywhere.
// Collision detection is handled inline in handleDrop. Removed to prevent false confidence.

// Snap Engine Helpers moved to snapEngine.ts


interface TimelineProps {
    cards: StudioBlock[];
    onCardsUpdate?: (cards: StudioBlock[] | ((prev: StudioBlock[]) => StudioBlock[]), historyData?: { action: any; before: any }) => void;
    isBlocksProcessing: boolean;
    onBlockClick?: (blockId: string) => void;
    onAddBlock?: () => void;
    videoTrackItems?: TimelineItem[];
    onVideoTrackUpdate?: (items: TimelineItem[] | ((prev: TimelineItem[]) => TimelineItem[]), historyData?: { action: any; before: any }) => void;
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
    onVideoClick?: (id: string, e?: React.MouseEvent | React.PointerEvent) => void;
    onMultiSelect?: (ids: string[]) => void;
    activeTool?: 'select' | 'razor';
    onSplit?: (itemId: string, splitTime: number, trackType: TrackType) => void;
    onSplitAtPlayhead?: () => void;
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
    isCreatorMode?: boolean;
    creatorPlatform?: 'tiktok' | 'reels' | 'shorts';
    showDebugTools?: boolean;
    isBuffering?: boolean;
}

export interface TimelineHandle {
    play: () => void;
    pause: () => void;
    seek: (time: number) => void;
    togglePlayPause: () => void;
    split: () => void; // [FIX] Expose split
}

const Timeline = React.forwardRef<TimelineHandle, TimelineProps>(({
    cards, onCardsUpdate, isBlocksProcessing, onBlockClick,
    onAddBlock, videoTrackItems = [], onVideoTrackUpdate,
    activeBlockId, onActiveMediaChange, onTimeUpdate, onIsPlayingChange, onTrackVolumeChange, masterVolume = 1,
    selectedItemIds = [], onVideoClick, onMultiSelect, onPlaybackRateChange, activeTool,
    onSplit, onSplitAtPlayhead, onToolChange, onDelete, onUndo, onRedo, canUndo, canRedo,
    zoomLevel = 50, manualLayerCount = 2, layers, onLayerUpdate, onRequestAddLayer, onLayerReorder,
    onDeleteLayer, onClearLayer, onDuplicateLayer, onItemAdded,
    // [CREATOR MODE]
    isCreatorMode = false, creatorPlatform = 'tiktok',
    showDebugTools = false,
    isBuffering = false,
}, ref) => {

    // [FIX] Centralized media URL helper - strictly validates media URLs and never returns plain text headlines or keys
    const getMediaUrl = (item: TimelineItem): string | null => {
        if (!item) return null;

        // Native text clips never have media URLs
        if (item.type === 'text' || item.type === 'subtitle') {
            return null;
        }

        const a = typeof item.audioUrl === 'string' && item.audioUrl.trim();
        const u = typeof item.url === 'string' && item.url.trim();

        if (a && isActualMediaUrl(a)) return a;
        if (u && isActualMediaUrl(u)) return u;

        // Native programmatic motion graphics or remotion scenes do not require external media URLs
        if (item.type === 'scene' && (item.motionGraphics || (item as any).remotionScene)) {
            return null;
        }

        // Only fall back to content if it is strictly an actual media reference or URL, NEVER text/headlines
        const c = typeof item.content === 'string' && item.content.trim();
        if (c && isActualMediaUrl(c)) {
            // [FIX] Reconstruct Wasabi S3 URLs for legacy or mobile-dropped assets saved as bare UUIDs
            if (c.match(/^[a-f0-9-]{36}(\.[a-zA-Z0-9]+)?$/i)) {
                const projectIdMatch = typeof document !== 'undefined' ? document.location.pathname.match(/\/studio\/([a-f0-9-]+)/i) : null;
                const projectId = projectIdMatch ? projectIdMatch[1] : null;
                const endpoint = process.env.NEXT_PUBLIC_AWS_S3_ENDPOINT;
                const bucket = process.env.NEXT_PUBLIC_AWS_S3_BUCKET_NAME;
                if (projectId && endpoint && bucket) {
                    return `${endpoint}/${bucket}/studio-uploads/${projectId}/${c}`;
                }
            }
            return c;
        }

        return null;
    };

    // Helper to resolve clean display name for audio clips
    const getAudioDisplayName = (item: TimelineItem): string => {
        if ((item as any).name && typeof (item as any).name === 'string') return (item as any).name;
        if ((item as any).voiceName && typeof (item as any).voiceName === 'string') return (item as any).voiceName;
        if (item.content && typeof item.content === 'string') {
            if (!item.content.startsWith('http') && !item.content.startsWith('blob:') && !item.content.startsWith('/') && !item.content.startsWith('uploads/')) {
                return item.content;
            }
        }
        const url = getMediaUrl(item);
        if (url) {
            try {
                const filename = url.split('/').pop()?.split('?')[0] || '';
                const clean = decodeURIComponent(filename).replace(/\.[^/.]+$/, "");
                if (clean && clean.length > 0) return clean;
            } catch {
                // ignore
            }
        }
        return 'Audio Effect';
    };

    // [LOG-009] getItemUrl was a dead alias — removed. Use getMediaUrl directly.


    const getKind = (item: TimelineItem): 'audio' | 'video' => {
        const mediaType = MediaClassifier.getMediaType(item);
        return (mediaType === 'audio' || item.type === 'music' || item.type === 'voice' || item.type === 'audio') ? 'audio' : 'video';
    };

    const getDurationCached = useCallback(async (url: string | null, kind: 'audio' | 'video'): Promise<number> => {
        if (!url) return 5;
        const key = normalizeCacheKey(url);

        // 1. Check verified cache
        const cache = durationCacheRef.current;
        const cached = cache.get(key);
        if (cached !== undefined && Number.isFinite(cached) && cached > 0 && cached < 36000) {
            // [PERF-006] Push to most recently used
            cache.delete(key);
            cache.set(key, cached);
            return cached;
        }

        // 2. Check pending
        if (pendingResolvesRef.current.has(key)) {
            return pendingResolvesRef.current.get(key)!;
        }

        // 3. Resolve
        const p = resolveMediaDuration(url, kind)
            .then(d => {
                const cache = durationCacheRef.current;
                if (cache.has(key)) cache.delete(key);
                cache.set(key, d);
                // [PERF-006] LRU cache eviction to prevent OOM
                if (cache.size > 200) {
                    cache.delete(cache.keys().next().value!);
                }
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

    // [LOG-001] Track all blob URLs created from OS file drops for cleanup on unmount
    const blobUrlsRef = useRef<Set<string>>(new Set());

    // Cleanup: revoke all blob URLs and cancel scroll RAF on unmount
    useEffect(() => {
        return () => {
            if (scrollRafRef.current) cancelAnimationFrame(scrollRafRef.current);
            // Revoke all tracked blob URLs to free memory
            blobUrlsRef.current.forEach(blobUrl => {
                try { URL.revokeObjectURL(blobUrl); } catch { }
            });
            blobUrlsRef.current.clear();
        };
    }, []);

    // --- Data Sanitization (Self-Healing) & Stability Engine ---
    const durationCheckCacheRef = useRef<Map<string, string>>(new Map());
    const resolvingDurationsRef = useRef<Set<string>>(new Set());

    useEffect(() => {
        if (!videoTrackItems || !onVideoTrackUpdate) return;

        const patchById = new Map<string, Partial<TimelineItem>>();

        for (const item of videoTrackItems) {
            const isProgrammatic = Boolean(item.motionGraphics || (item as any).remotionScene);
            const isDurationResolvable =
                !isProgrammatic &&
                (item.type === 'video' || item.type === 'scene' || item.type === 'music' || item.type === 'voice' || item.type === 'audio') &&
                !MediaClassifier.isImage(item);

            const brokenDuration =
                !Number.isFinite(item.duration) || (item.duration ?? 0) <= 0 || (item.duration ?? 0) >= 36000;
            const needsResolve =
                item.isDurationResolved !== true ||
                !Number.isFinite(item.sourceDuration) ||
                (item.sourceDuration ?? 0) <= 0;

            const url = getMediaUrl(item);

            // Compute stability signature
            const itemSig = `${item.id}:${url || ''}:${item.duration}:${item.sourceDuration}:${item.isDurationResolved}`;
            if (durationCheckCacheRef.current.get(item.id) === itemSig) {
                continue;
            }

            // For non-resolvable types: sync patch only
            if (!isDurationResolvable && (brokenDuration || needsResolve)) {
                durationCheckCacheRef.current.set(item.id, itemSig);
                const safeDur =
                    Number.isFinite(item.duration) && (item.duration ?? 0) > 0 && (item.duration ?? 0) < 36000
                        ? (item.duration as number)
                        : 5;
                patchById.set(item.id, { duration: safeDur, sourceDuration: safeDur, isDurationResolved: true });
                continue;
            }

            if (!isDurationResolvable) {
                durationCheckCacheRef.current.set(item.id, itemSig);
                continue;
            }

            // If no url: sync patch only
            if (!url && (brokenDuration || needsResolve)) {
                durationCheckCacheRef.current.set(item.id, itemSig);
                const safeDur =
                    Number.isFinite(item.duration) && (item.duration ?? 0) > 0 && (item.duration ?? 0) < 36000
                        ? (item.duration as number)
                        : 5;
                patchById.set(item.id, { duration: safeDur, sourceDuration: safeDur, isDurationResolved: true });
                continue;
            }

            if (!url) {
                durationCheckCacheRef.current.set(item.id, itemSig);
                continue;
            }

            // If already resolved and duration is valid, cache signature and continue
            if (item.isDurationResolved && !brokenDuration && Number.isFinite(item.sourceDuration) && (item.sourceDuration ?? 0) > 0) {
                durationCheckCacheRef.current.set(item.id, itemSig);
                continue;
            }

            if (resolvingDurationsRef.current.has(item.id)) {
                continue;
            }

            resolvingDurationsRef.current.add(item.id);
            durationCheckCacheRef.current.set(item.id, itemSig);

            const kind = getKind(item);
            getDurationCached(url, kind).then((resolvedDur) => {
                resolvingDurationsRef.current.delete(item.id);
                const validDur = Number.isFinite(resolvedDur) && resolvedDur > 0 ? resolvedDur : (item.duration || 5);

                onVideoTrackUpdate(prev => {
                    const current = prev.find(i => i.id === item.id);
                    if (!current) return prev;

                    if (!current.isDurationResolved) {
                        return prev.map(i => i.id === item.id ? { ...i, duration: validDur, sourceDuration: validDur, isDurationResolved: true } : i);
                    } else if (current.sourceDuration !== validDur) {
                        return prev.map(i => i.id === item.id ? { ...i, sourceDuration: validDur } : i);
                    }
                    return prev;
                });
            }).catch(() => {
                resolvingDurationsRef.current.delete(item.id);
            });
        }

        if (patchById.size > 0) {
            onVideoTrackUpdate(prev =>
                prev.map(i => (patchById.has(i.id) ? { ...i, ...patchById.get(i.id)! } : i))
            );
        }
    }, [videoTrackItems]);

    // --- Layer Context Menu ---
    const [contextMenu, setContextMenu] = useState<{ visible: boolean, x: number, y: number, trackId: string } | null>(null);
    // [LOG-004] Inline rename state — replaces blocking prompt()
    const [renamingLayer, setRenamingLayer] = useState<{ layerId: string; currentName: string } | null>(null);
    const [dragTargetIndex, setDragTargetIndex] = useState<number | null>(null);
    const [renameValue, setRenameValue] = useState('');
    // [FIX] Ref-based deterministic snap with track awareness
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

    const handleCloseGapsOnTrack = useCallback((trackId: string) => {
        if (!onVideoTrackUpdate) return;
        const isVideo = trackId.startsWith('t-video-');
        const isMusic = trackId.startsWith('t-music-');
        if (!isVideo && !isMusic) return;

        const layerIndex = parseInt(trackId.replace(isVideo ? 't-video-' : 't-music-', ''), 10);
        if (isNaN(layerIndex)) return;

        const trackItems = videoTrackItems.filter(i => {
            const itemLayer = i.layerIndex ?? 0;
            if (itemLayer !== layerIndex) return false;
            if (isVideo) return i.type === 'image' || i.type === 'scene' || i.type === 'video' || i.type === 'text';
            if (isMusic) return i.type === 'music' || i.type === 'audio' || i.type === 'voice';
            return false;
        });

        if (trackItems.length <= 1) {
            toast('لا توجد مسافات كافية لإغلاقها في هذا المسار', { icon: 'ℹ️' });
            return;
        }

        const sorted = [...trackItems].sort((a, b) => a.start - b.start);
        let currentPosition = sorted[0].start;
        const newStarts = new Map<string, number>();
        let hasGaps = false;

        for (let idx = 0; idx < sorted.length; idx++) {
            const item = sorted[idx];
            if (idx > 0) {
                if (Math.abs(item.start - currentPosition) > 0.005) {
                    hasGaps = true;
                }
                newStarts.set(item.id, currentPosition);
                currentPosition += item.duration;
            } else {
                newStarts.set(item.id, item.start);
                currentPosition = item.start + item.duration;
            }
        }

        if (!hasGaps) {
            toast('لا توجد مسافات بين العناصر في هذا المسار', { icon: 'ℹ️' });
            return;
        }

        const before = { videoTrackItems };
        onVideoTrackUpdate(prev => prev.map(item => {
            if (newStarts.has(item.id)) {
                return { ...item, start: newStarts.get(item.id)! };
            }
            return item;
        }), { action: 'MOVE_ITEMS', before });

        toast.success('تم إغلاق جميع المسافات بين العناصر بنجاح');
    }, [videoTrackItems, onVideoTrackUpdate]);

    const { settings } = usePerformance();
    const [waveformStyle, setWaveformStyle] = useState<'bars' | 'smooth' | 'cyber'>('bars');

    useEffect(() => {
        if (typeof window !== 'undefined') {
            const saved = localStorage.getItem('muejam_waveform_style') as any;
            if (saved && (saved === 'bars' || saved === 'smooth' || saved === 'cyber')) {
                setWaveformStyle(saved);
            }
        }
    }, []);

    // Zoom/Layer state lifted to parent
    // const [zoomLevel, setZoomLevel] = useState(50); 
    // currentTime moved to usePlaybackClock
    const [totalDuration, setTotalDuration] = useState(0); // Default 0 for visual fit
    const [scrollLeft, setScrollLeft] = useState(0);
    const [playbackRate, setPlaybackRate] = useState(1);

    // Resizing State
    const [mouseTime, setMouseTime] = useState(0); // For razor cursor
    const [selectedTransitionId, setSelectedTransitionId] = useState<string | null>(null);
    const [resizingTransition, setResizingTransition] = useState<{ id: string; edge: 'start' | 'end'; initialDuration: number; initialX: number; maxDuration: number } | null>(null);

    // --- State & Refs ---
    const beforeSnapshotRef = useRef<any>(null);

    const handleBeforeSnapshot = useCallback(() => {
        beforeSnapshotRef.current = { videoTrackItems };
    }, [videoTrackItems]);

    // --- Refs ---
    const audioRef = useRef<HTMLAudioElement>(null);
    const activeVoiceIdRef = useRef<string | null>(null);
    const activeMusicIdRef = useRef<string | null>(null);
    const timelineScrollRef = useRef<HTMLDivElement>(null);
    // const headersScrollRef = useRef<HTMLDivElement>(null); // No longer needed? Wait, headers sync is usually good.
    const headersScrollRef = useRef<HTMLDivElement>(null);

    // [LOG-008] animationFrameRef was declared but never written — RAF ID is managed locally in the clock effect.
    const lastActiveItemIdRef = useRef<string | null>(null);
    const lastActiveVolumeRef = useRef<number | undefined>(undefined);
    const lastTimestampRef = useRef<number>(0);
    const lastSyncedTimeRef = useRef<number>(-1);

    // [CONC-001] Avoid stale closures — handled internally by usePlaybackClock
    // const [manualLayerCount, setManualLayerCount] = useState(2); // Lifted


    // --- Data Preparation ---

    // Update total duration based on tracks
    // Calculate total duration (Master Source of Truth)
    const maxContentTime = useMemo(() => {
        let max = 0;
        const allItems = [...videoTrackItems];

        allItems.forEach(item => {
            if (!Number.isFinite(item.start)) return;
            if (!Number.isFinite(item.duration)) return;
            if (item.duration <= 0) return;

            max = Math.max(max, item.start + item.duration);
        });

        return max > 0 ? max + 0.1 : 30;
    }, [videoTrackItems]);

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
        // [PERF-001] Strict media classification
        const visualItems = videoTrackItems.filter(i =>
            i.type === 'image' || i.type === 'scene' || i.type === 'video' || i.type === 'text'
        );

        let maxVisualLayer = -1;
        visualItems.forEach(i => maxVisualLayer = Math.max(maxVisualLayer, i.layerIndex || 0));

        // Use only visual layers from layersState
        const visualLayers = layers?.filter(l => l.type !== 'audio') || [];
        const layerCount = Math.max(maxVisualLayer + 1, visualLayers.length, 1);

        const visualByLayer = new Map<number, TimelineItem[]>();
        for (const item of visualItems) {
            const l = item.layerIndex ?? 0;
            if (!visualByLayer.has(l)) visualByLayer.set(l, []);
            visualByLayer.get(l)!.push(item);
        }

        // Audio items: SFX (audio/sfx), voiceover (voice), music (music)
        const audioItems = videoTrackItems.filter(i =>
            i.type === 'music' || i.type === 'audio' || i.type === 'voice' || i.type === 'sfx'
        );
        const audioByLayer = new Map<number, TimelineItem[]>();
        for (const item of audioItems) {
            const l = item.layerIndex ?? 0;
            if (!audioByLayer.has(l)) audioByLayer.set(l, []);
            audioByLayer.get(l)!.push(item);
        }

        let maxAudioLayer = -1;
        audioItems.forEach(i => maxAudioLayer = Math.max(maxAudioLayer, i.layerIndex || 0));
        const audioLayers = layers?.filter(l => l.type === 'audio') || [];
        const audioLayerCount = Math.max(audioItems.length > 0 ? maxAudioLayer + 1 : 0, audioLayers.length, audioItems.length > 0 ? 1 : (audioLayers.length > 0 ? 1 : 0));

        const videoTracks: Track[] = [];
        for (let i = 0; i < layerCount; i++) {
            const layer = visualLayers.find(l => l.order === i);
            videoTracks.push({
                id: `t-video-${i}`,
                type: 'video' as TrackType,
                name: layer?.name || `Video ${i + 1}`,
                isLocked: layer?.isLocked,
                isHidden: layer ? !layer.isVisible : false,
                items: visualByLayer.get(i) ?? []
            });
        }

        const musicTracks: Track[] = [];
        for (let i = 0; i < audioLayerCount; i++) {
            const audioLayer = audioLayers[i];
            musicTracks.push({
                id: `t-music-${i}`,
                type: 'music',
                name: audioLayer?.name || (i === 0 ? 'Voice / Audio' : `Audio / SFX ${i + 1}`),
                isLocked: audioLayer?.isLocked,
                isHidden: audioLayer ? !audioLayer.isVisible : false,
                items: audioByLayer.get(i) ?? []
            });
        }

        return [
            ...videoTracks,
            ...musicTracks
        ];
    }, [videoTrackItems, layers]);

    const boundariesWithTransitions = useMemo(() => {
        const boundaries = findEligibleBoundaries(videoTrackItems);
        return boundaries.filter(b => !!b.existingTransition);
    }, [videoTrackItems]);

    const transitionsByTrack = useMemo(() => {
        const map = new Map<string, TimelineBoundary[]>();
        boundariesWithTransitions.forEach(b => {
            const trackId = `t-video-${b.layerIndex}`;
            if (!map.has(trackId)) map.set(trackId, []);
            map.get(trackId)!.push(b);
        });
        return map;
    }, [boundariesWithTransitions]);

    // --- Drag and Drop Handlers ---
    // --- Drag and Drop Handlers ---



    const handleValidDrop = async (dataStr: string, files: FileList | null, dropTime: number, trackType?: TrackType, trackId?: string) => {
        console.log('[Timeline] handleValidDrop TRIGGERED', { dataStr, hasFiles: files?.length, dropTime, trackType, trackId });
        
        let parsedData: any = null;
        if (dataStr) {
            try {
                parsedData = JSON.parse(dataStr);
            } catch (e) {
                console.error("Failed to parse drop data", e);
            }
        }

        // --- 1. Handle OS File Drags (Only if no valid internal payload) ---
        if (!draggingItemId && files && files.length > 0 && !parsedData) {
            const fileArray = Array.from(files);

            // [SEC-005] Validate file type AND size before creating blob URLs
            const MAX_FILE_SIZE = 500 * 1024 * 1024; // 500 MB
            const supportedFiles = fileArray.filter(f => {
                if (!f.type.startsWith('image/') && !f.type.startsWith('video/') && !f.type.startsWith('audio/')) return false;
                if (f.size > MAX_FILE_SIZE) {
                    toast.error(`"${f.name}" يتجاوز الحد الأقصى 500 ميجا`);
                    return false;
                }
                return true;
            });

            if (supportedFiles.length === 0) {
                toast.error('نوع الملف غير مدعوم');
                return;
            }

            const file = supportedFiles[0];
            // [LOG-001] Track blob URL for cleanup on unmount
            const url = URL.createObjectURL(file);
            blobUrlsRef.current.add(url);
            const type = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : 'audio';

            // Auto-upload the local drop to S3 behind the scenes with user feedback
            const uploadToS3 = async (tempId: string) => {
                const projectId = document.location.pathname.split('/').pop()?.split('?')[0];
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
                        const resData = await res.json();
                        if (onVideoTrackUpdate && resData.url) {
                            // Replace blob URL with persistent S3 URL for all media types, then revoke blob
                            onVideoTrackUpdate(prev => prev.map(i => {
                                if (i.id !== tempId) return i;
                                const isAudio = i.type === 'music' || i.type === 'voice' || i.type === 'audio' || i.type === 'sfx';
                                return {
                                    ...i,
                                    url: resData.url,
                                    content: resData.url,
                                    audioUrl: (isAudio || i.type === 'video') ? resData.url : i.audioUrl,
                                    uploadStatus: 'done'
                                };
                            }));
                            // [LOG-001] Revoke blob URL now that we have the S3 URL
                            URL.revokeObjectURL(url);
                            blobUrlsRef.current.delete(url);
                        }
                        return resData.url;
                    } else {
                        // [REL-002] Notify user of upload failure
                        onVideoTrackUpdate?.(prev => prev.map(i =>
                            i.id === tempId ? { ...i, uploadStatus: 'error' } : i
                        ));
                        toast.error(`فشل رفع "${file.name}" — الملف لن يُحفظ عند إعادة التحميل`);
                    }
                } catch (err) {
                    console.error('[Timeline] Upload failed:', err);
                    onVideoTrackUpdate?.(prev => prev.map(i =>
                        i.id === tempId ? { ...i, uploadStatus: 'error' } : i
                    ));
                    toast.error(`فشل رفع "${file.name}" — تحقق من الاتصال`);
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
                        layerIndex: 0,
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
                            layerIndex: 0,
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
                        let targetLayerId: string | undefined;

                        if (trackId && trackId.startsWith('t-video-')) {
                            targetLayer = parseInt(trackId.replace('t-video-', ''), 10);
                            targetLayerId = layers?.find(l => l.order === targetLayer)?.id;
                        } else if (layers?.length) {
                            targetLayer = Math.max(...layers.map(l => l.order || 0));
                            targetLayerId = layers.find(l => l.order === targetLayer)?.id;
                        }

                        const newItem: TimelineItem = {
                            id: uuidv4(),
                            start: dropTime,
                            duration: 5,
                            type: type as 'video' | 'image',
                            content: url,
                            url: url,
                            layerIndex: targetLayer,
                            layerId: targetLayerId,
                            audioUrl: type === 'video' ? url : undefined,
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

        if (!dataStr) {

        }
        // [LOG-010] Guard debug log — was unconditional
        if (process.env.NODE_ENV !== 'production') {
            console.log('[Timeline] handleDrop dataStr:', dataStr);
        }

        // Remove Finalize Reorder (Voice)


        setDragTargetIndex(null);

        if (!dataStr) {
            console.warn('[Timeline] No JSON/Text data in drop');
            return;
        }

        let data: any = {};
        try {
            data = JSON.parse(dataStr);
            if (data.payload) data = { ...data, ...data.payload };
            // [LOG-010] Guard debug log
            if (process.env.NODE_ENV !== 'production') {
                console.log('[Timeline] Parsed drop data:', data);
            }
        } catch (err) {
            console.error('Failed to parse drop data', err);
            return;
        }

        // [SEC-002] Sanitize URL fields from external drag-drop payloads
        // Prevents XSS and SSRF via maliciously crafted drag sources
        const sanitizeExternalUrl = (url: unknown): string => {
            if (typeof url !== 'string' || !url) return '';
            if (url.startsWith('/')) return url; // Allow relative URLs
            try {
                const { protocol } = new URL(url);
                // Only allow safe protocols; blob: is fine for internal items
                if (!['http:', 'https:', 'blob:'].includes(protocol)) return '';
                return url;
            } catch {
                return '';
            }
        };
        if (data.url) data.url = sanitizeExternalUrl(data.url);
        if (data.name && typeof data.name === 'string') data.name = data.name.slice(0, 200);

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
            let targetLayerId: string | undefined;

            if (trackId?.startsWith('t-video-')) {
                targetLayer = parseInt(trackId.replace('t-video-', ''), 10);
                targetLayerId = layers?.find(l => l.order === targetLayer)?.id;
            } else if (trackId?.startsWith('t-music-')) {
                targetLayer = parseInt(trackId.replace('t-music-', ''), 10);
            } else if (layers?.length) {
                targetLayer = Math.max(...layers.map(l => l.order || 0));
                targetLayerId = layers.find(l => l.order === targetLayer)?.id;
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
                    layerId: targetLayerId,
                    mediaStartOffset: 0,
                    isDurationResolved: false,
                    sourceDuration: 0,
                    audioUrl: data.url,
                    content: data.url || data.name || 'New Item',
                    transform: { scale: 1, x: 50, y: 50, rotation: 0 },
                };

                console.log("NEW ITEM CREATED", {
                    id: newItem.id,
                    type: newItem.type,
                    layerId: newItem.layerId,
                    layerIndex: newItem.layerIndex
                });

                const before = { videoTrackItems };
                onVideoTrackUpdate(prev => {
                    const isVisual = (it: TimelineItem) => it.type === 'video' || it.type === 'scene' || it.type === 'image';
                    const isVideoLike = (it: TimelineItem) => it.type === 'video' || it.type === 'scene';

                    const hasBg = prev.some(it => isVideoLike(it) && (it as any).isBackground);
                    const isNewVideoLike = normalizedType === 'video' || normalizedType === 'scene';

                    return [...prev, {
                        ...newItem,
                        isBackground: false,
                        fit: (newItem as any).fit ?? 'contain',
                        layerIndex: (newItem.layerIndex !== undefined) ? newItem.layerIndex : (10 + prev.length),
                        // Default overlay size if width/height not set
                        width: (newItem as any).width ?? 320,
                        height: (newItem as any).height ?? 180
                    }];
                }, { action: 'ADD_ITEMS', before });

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
            if (isAudio && onVideoTrackUpdate) {
                const soundName = data.name || (data.url ? decodeURIComponent(data.url.split('/').pop()?.split('?')[0] || '') : 'Audio') || 'Audio';
                const audioDur = (data.duration && data.duration > 0) ? data.duration : (estimatedDuration || 5);
                const soundType: TimelineItem['type'] = data.type === 'voice' ? 'voice' : (data.type === 'audio' ? 'audio' : 'music');
                const targetAudioLayer = trackId?.startsWith('t-music-') ? parseInt(trackId.replace('t-music-', ''), 10) : 0;
                const safeAudioLayer = isNaN(targetAudioLayer) || targetAudioLayer < 0 ? 0 : targetAudioLayer;

                const newItem: TimelineItem = {
                    id: uuidv4(),
                    start: dropAt,
                    duration: audioDur,
                    type: soundType,
                    audioUrl: data.url,
                    url: data.url,
                    content: soundName,
                    volume: typeof data.volume === 'number' ? data.volume : 1,
                    layerIndex: safeAudioLayer,
                    isDurationResolved: !!data.duration,
                    sourceDuration: audioDur
                };
                const before = { videoTrackItems };
                onVideoTrackUpdate(prev => [...prev, newItem], { action: 'ADD_ITEMS', before });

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
        } else if (data.type === 'move-video' && onVideoTrackUpdate) {
            const primaryId = data.id;
            const movingIds = data.ids || [primaryId];
            const movingIdsSet = new Set(movingIds);

            const movingItems = videoTrackItems.filter(i => movingIdsSet.has(i.id));
            const primaryItem = movingItems.find(i => i.id === primaryId);

            if (primaryItem && movingItems.length > 0) {
                const isItemAudio = (item: TimelineItem) => {
                    return (
                        item.type === 'audio' ||
                        item.type === 'voice' ||
                        item.type === 'music' ||
                        item.type === 'sfx' ||
                        MediaClassifier.isAudio(item) ||
                        (!!(item as any).audioUrl && item.type !== 'video' && item.type !== 'image' && item.type !== 'scene' && item.type !== 'text' && item.type !== 'subtitle')
                    );
                };

                const isPrimaryAudio = isItemAudio(primaryItem);
                const isTargetMusic = trackId?.startsWith('t-music-') || trackId === 't-music' || trackType === 'music';
                const isTargetVideo = trackId?.startsWith('t-video-') || trackType === 'video' || trackType === 'image';

                // Enforce strict media-to-track compatibility
                if (isTargetVideo && movingItems.some(i => isItemAudio(i))) {
                    toast.error('لا يمكن نقل عنصر صوتي إلى مسار مرئي / Cannot move audio to a visual track');
                    return;
                }
                if (isTargetMusic && movingItems.some(i => !isItemAudio(i))) {
                    toast.error('لا يمكن نقل عنصر مرئي أو نص إلى مسار صوتي / Cannot move visual or text to an audio track');
                    return;
                }

                let targetLayer = primaryItem.layerIndex || 0;
                let targetLayerId = primaryItem.layerId;

                if (isTargetVideo && trackId) {
                    targetLayer = parseInt(trackId.replace('t-video-', ''), 10);
                    if (isNaN(targetLayer) || targetLayer < 0) targetLayer = 0;
                    targetLayerId = layers?.find(l => l.order === targetLayer && l.type !== 'audio')?.id;
                } else if (isTargetMusic && trackId) {
                    targetLayer = parseInt(trackId.replace('t-music-', ''), 10);
                    if (isNaN(targetLayer) || targetLayer < 0) targetLayer = 0;
                    const audioLayers = layers?.filter(l => l.type === 'audio') || [];
                    targetLayerId = audioLayers[targetLayer]?.id || layers?.find(l => l.order === targetLayer && l.type === 'audio')?.id || primaryItem.layerId;
                }

                // Calculate offsets based on primary item
                const timeOffset = dropTime - primaryItem.start;
                const layerOffset = targetLayer - (primaryItem.layerIndex || 0);

                // Bounds Check for all items
                const isOutOfBounds = movingItems.some(item => {
                    const newStart = item.start + timeOffset;
                    return newStart < 0 || (newStart + item.duration) > MAX_TIMELINE_DURATION;
                });

                if (isOutOfBounds) {
                    toast.error(`Cannot move items outside timeline bounds.`);
                    return;
                }

                // Strict Collective Collision Check (visual items only)
                if (!isPrimaryAudio) {
                    let hasCollision = false;

                    for (const item of movingItems) {
                        if (!isCollidableVisual(item.type)) continue;

                        const newStart = item.start + timeOffset;
                        const newLayer = (item.layerIndex || 0) + layerOffset;

                        // Get non-moving visual items on the target layer
                        const layerItems = videoTrackItems.filter(i => {
                            const iLayer = i.layerIndex || 0;
                            return isCollidableVisual(i.type) && iLayer === newLayer && !movingIdsSet.has(i.id);
                        });

                        // Check overlap with 5ms epsilon tolerance so abutting/snapped clips don't collide
                        const EPSILON = 0.005;
                        const collides = layerItems.some(staticItem => {
                            const staticEnd = staticItem.start + staticItem.duration;
                            const thisEnd = newStart + item.duration;
                            return (newStart < (staticEnd - EPSILON) && thisEnd > (staticItem.start + EPSILON));
                        });

                        if (collides) {
                            hasCollision = true;
                            break;
                        }

                        // Track Lock Check
                        if (layers) {
                            const targetTrackLayer = layers.find(l => l.order === newLayer && l.type !== 'audio');
                            if (targetTrackLayer && targetTrackLayer.isLocked) {
                                toast.error('Cannot move items to a locked track');
                                return;
                            }
                        }
                    }

                    if (hasCollision) {
                        toast.error('Cannot overlap clips. Move rejected.');
                        return;
                    }
                } else {
                    // Audio track lock check
                    if (layers) {
                        const audioLayers = layers.filter(l => l.type === 'audio');
                        const targetTrackLayer = audioLayers[targetLayer] || layers.find(l => l.order === targetLayer && l.type === 'audio');
                        if (targetTrackLayer && targetTrackLayer.isLocked) {
                            toast.error('Cannot move items to a locked track');
                            return;
                        }
                    }
                }

                // Apply Updates via functional update with History, preserving semantic types
                onVideoTrackUpdate(prev => prev.map(i => {
                    if (movingIdsSet.has(i.id)) {
                        const newLayerIndex = Math.max(0, (i.layerIndex || 0) + layerOffset);
                        const isAudio = isItemAudio(i);
                        const audioLayers = layers?.filter(l => l.type === 'audio') || [];
                        const newLayerId = isAudio
                            ? (audioLayers[newLayerIndex]?.id || layers?.find(l => l.order === newLayerIndex && l.type === 'audio')?.id || i.layerId)
                            : (layers?.find(l => l.order === newLayerIndex && l.type !== 'audio')?.id || targetLayerId || i.layerId);

                        return {
                            ...i,
                            start: Math.max(0, i.start + timeOffset),
                            layerIndex: newLayerIndex,
                            layerId: newLayerId,
                            type: i.type // Strictly preserve semantic media type!
                        };
                    }
                    return i;
                }), { action: 'MOVE_ITEMS', before: beforeSnapshotRef.current });
            }
        }
    };

    // --- Audio Playback Logic ---



    // --- Master Clock Playback Engine ---

    // 2. Master Clock Loop (Extracted to usePlaybackClock)
    const globalMax = Math.max(maxContentTime, visualMaxTime);

    const handlePlaybackEnd = useCallback(() => {
        setIsPlaying(false);
        if (timelineScrollRef.current) {
            timelineScrollRef.current.scrollLeft = 0;
            scrollLeftRef.current = 0;
        }
    }, [setIsPlaying]);

    const handleTick = useCallback((newTime: number) => {
        if (timelineScrollRef.current) {
            const currentPos = newTime * zoomLevel;
            const containerWidth = timelineScrollRef.current.clientWidth;
            const sl = timelineScrollRef.current.scrollLeft;

            if (currentPos > sl + containerWidth * 0.85) {
                const newScroll = currentPos - containerWidth * 0.15;
                timelineScrollRef.current.scrollLeft = newScroll;
                scrollLeftRef.current = newScroll; // [FIX] Sync ref
            }

            // High-performance playhead DOM update (60fps)
            const mainPlayhead = document.getElementById('main-playhead');
            if (mainPlayhead) mainPlayhead.style.left = `${currentPos}px`;

            const rulerPlayhead = document.getElementById('ruler-playhead');
            if (rulerPlayhead) rulerPlayhead.style.left = `${currentPos}px`;
        }
    }, [zoomLevel]);


    const { currentTime, currentTimeRef, setTime: setCurrentTime } = usePlaybackClock({
        isPlaying,
        playbackRate,
        maxTime: globalMax,
        onEnd: handlePlaybackEnd,
        onTick: handleTick,
    });

    const commitTimeRef = useRef(0);
    const handleStressTest = useCallback((count: number) => {
        if (!onVideoTrackUpdate) return;
        // Generate stress clips
        const dummyClips = generateStressTestClips(count);
        onVideoTrackUpdate(() => dummyClips);
    }, [onVideoTrackUpdate]);

    const { draggingItemId, snapLineTime, handleDragStart, handleDragOverGlobal, handleDragOver, handleDrop, resetDragState } = useTimelineDrag({
        zoomLevel,
        timelineScrollRef,
        scrollLeftRef,
        currentTimeRef,
        videoTrackItems,
        selectedItemIds,
        onDragStart: handleBeforeSnapshot,
        onValidDrop: handleValidDrop
    });

    const { isResizing, handleResizeStart, handleResize, handleResizeEnd } = useTimelineResize({
        zoomLevel,
        timelineScrollRef,
        scrollLeftRef,
        videoTrackItems,
        onResizeStart: handleBeforeSnapshot,
        onResizeUpdate: (item, newStart, newDuration, finalOffset) => {
            (onVideoTrackUpdate as any)?.((prev: TimelineItem[]) => prev.map((i: TimelineItem) => i.id === item.id ? { ...i, start: newStart, duration: newDuration, mediaStartOffset: finalOffset } : i), false);
        },
        onResizeComplete: () => {
            // Commit to history when resize ends
            onVideoTrackUpdate?.(prev => [...prev], { action: 'RESIZE_ITEMS', before: beforeSnapshotRef.current });
        }
    });



    // Sync Playback State Removed (Handled implicitly or by Audio Players)

    // Update loop moved up

    // Notify Rate Change
    useEffect(() => {
        onPlaybackRateChange?.(playbackRate);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [playbackRate]);

    const latestVideoTrackItems = useRef(videoTrackItems);
    useEffect(() => {
        latestVideoTrackItems.current = videoTrackItems;
    }, [videoTrackItems]);

    // Sync Active Media Item (Image or Video)
    useEffect(() => {
        // [FIX] Find all candidates and pick the one with highest layerIndex (top layer)
        const candidates = latestVideoTrackItems.current.filter(item =>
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

        // Sync Time (throttle minor fluctuations to prevent parent update cascades)
        if (Math.abs(lastSyncedTimeRef.current - currentTime) >= 0.016) {
            lastSyncedTimeRef.current = currentTime;
            onTimeUpdate?.(currentTime);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentTime]);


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
        // Clicking on an empty timeline area deselects clips if select tool is active
        if (activeTool === 'select') {
            onMultiSelect?.([]);
        }
    };

    const handlePlayPause = useCallback(() => {
        setIsPlaying(prev => !prev);
    }, []);

    // Sync Play State
    useEffect(() => {
        onIsPlayingChange?.(isPlaying);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isPlaying]);

    const handleSeek = useCallback((time: number) => {
        setIsPlaying(false);
        setCurrentTime(time);

        // Removed setCurrentCardIndex as it was local state and not used
    }, [setCurrentTime]);


    const handleTrim = useCallback((segmentId: string, startTime: number, endTime: number) => {
        if (!onCardsUpdate) return;
        const before = { cards };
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
        }), { action: 'TRIM_ITEMS', before });
        // setIsPlaying(false);
        // [LOG-002] Replaced blocking alert() with non-blocking toast
        toast.success(`✅ تم القص: ${(endTime - startTime).toFixed(2)}ث`);
    }, [onCardsUpdate]);

    const handleDelete = useCallback((segmentId: string) => {
        if (!onCardsUpdate) return;
        const before = { cards };
        onCardsUpdate(prevCards => prevCards.filter(card => card.id !== segmentId), { action: 'DELETE_ITEMS', before });
        // setIsPlaying(false); // This state is not defined in this component
        // alert(`🗑️ Deleted segment.`);
    }, [onCardsUpdate]);

    const handleDeleteVideoItem = useCallback((itemId: string) => {
        if (!onVideoTrackUpdate) return;

        const item = videoTrackItems?.find(i => i.id === itemId);
        if (item?.audioUrl && item.audioUrl.startsWith('blob:')) {
            try { URL.revokeObjectURL(item.audioUrl); } catch { }
            blobUrlsRef.current.delete(item.audioUrl);
        }
        if (item?.url && item.url.startsWith('blob:')) {
            try { URL.revokeObjectURL(item.url); } catch { }
            blobUrlsRef.current.delete(item.url);
        }
        if (typeof item?.content === 'string' && item.content.startsWith('blob:')) {
            try { URL.revokeObjectURL(item.content); } catch { }
            blobUrlsRef.current.delete(item.content);
        }

        onVideoTrackUpdate(prev => prev.filter(i => i.id !== itemId), { action: 'DELETE_ITEMS', before: { videoTrackItems } });
        onMultiSelect?.((selectedItemIds || []).filter(id => id !== itemId));
    }, [onVideoTrackUpdate, videoTrackItems, onMultiSelect, selectedItemIds]);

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
    // --- Copy / Paste Engine ---
    const clipboardRef = useRef<TimelineItem[]>([]);

    const handleCopy = useCallback(() => {
        if (selectedItemIds.length === 0) return;
        clipboardRef.current = videoTrackItems.filter(i => selectedItemIds.includes(i.id));
        toast.success(`Copied ${clipboardRef.current.length} clips`);
    }, [selectedItemIds, videoTrackItems]);

    const handlePaste = useCallback(() => {
        if (!clipboardRef.current || clipboardRef.current.length === 0) return;

        const copiedItems = clipboardRef.current;
        const earliestItem = copiedItems.reduce((prev, curr) => prev.start < curr.start ? prev : curr);
        const pasteOffset = currentTimeRef.current - earliestItem.start;

        const newItems = copiedItems.map(item => {
            // Safety bound check
            const newStart = Math.max(0, item.start + pasteOffset);
            return {
                ...item,
                id: uuidv4(),
                blockId: uuidv4(), // Prevent shared property linking
                start: newStart
            };
        });

        const before = { videoTrackItems };
        onVideoTrackUpdate?.(prev => [...prev, ...newItems], { action: 'PASTE_ITEMS', before });
        onMultiSelect?.(newItems.map(i => i.id));
        toast.success(`Pasted ${newItems.length} clips`);
    }, [currentTimeRef, onVideoTrackUpdate, onMultiSelect, videoTrackItems]);

    const handleDeleteTransition = useCallback((boundaryId: string) => {
        const before = { videoTrackItems };
        const updated = removeTransitionFromBoundary(videoTrackItems, boundaryId);
        onVideoTrackUpdate?.(updated, { action: 'DELETE_ITEMS', before });
        if (selectedTransitionId === boundaryId) {
            setSelectedTransitionId(null);
        }
        toast.success('Transition removed');
    }, [videoTrackItems, onVideoTrackUpdate, selectedTransitionId]);

    const handleDeleteMultiple = useCallback(() => {
        if (selectedTransitionId) {
            handleDeleteTransition(selectedTransitionId);
            return;
        }
        if (selectedItemIds.length === 0) return;
        const before = { videoTrackItems };
        const selectedSet = new Set(selectedItemIds);

        // Revoke any temporary blob URLs for deleted items
        videoTrackItems.forEach(item => {
            if (selectedSet.has(item.id)) {
                if (item.audioUrl?.startsWith('blob:')) {
                    try { URL.revokeObjectURL(item.audioUrl); } catch { }
                    blobUrlsRef.current.delete(item.audioUrl);
                }
                if (item.url?.startsWith('blob:')) {
                    try { URL.revokeObjectURL(item.url); } catch { }
                    blobUrlsRef.current.delete(item.url);
                }
                if (typeof item.content === 'string' && item.content.startsWith('blob:')) {
                    try { URL.revokeObjectURL(item.content); } catch { }
                    blobUrlsRef.current.delete(item.content);
                }
            }
        });

        onVideoTrackUpdate?.(prev => prev.filter(i => !selectedSet.has(i.id)), { action: 'DELETE_ITEMS', before });
        onMultiSelect?.([]);
        toast.success(`تم حذف ${selectedItemIds.length} عنصر`);
    }, [selectedTransitionId, selectedItemIds, onVideoTrackUpdate, videoTrackItems, onMultiSelect, handleDeleteTransition]);

    const handleTransitionResizeStart = useCallback((e: React.MouseEvent, boundary: TimelineBoundary, edge: 'start' | 'end') => {
        e.stopPropagation();
        e.preventDefault();
        if (!boundary.existingTransition) return;
        setResizingTransition({
            id: boundary.existingTransition.id || boundary.id,
            edge,
            initialDuration: boundary.existingTransition.duration || 0.5,
            initialX: e.clientX,
            maxDuration: boundary.maxSafeDuration || 2.5,
        });
    }, []);

    useEffect(() => {
        if (!resizingTransition) return;

        const handleMouseMove = (e: MouseEvent) => {
            const dx = (e.clientX - resizingTransition.initialX) / zoomLevel;
            const deltaDuration = resizingTransition.edge === 'end' ? dx * 2 : -dx * 2;
            const newDuration = Math.max(0.1, Math.min(resizingTransition.maxDuration, resizingTransition.initialDuration + deltaDuration));
            onVideoTrackUpdate?.(prev => updateTransitionDuration(prev, resizingTransition.id, newDuration));
        };

        const handleMouseUp = (e: MouseEvent) => {
            const dx = (e.clientX - resizingTransition.initialX) / zoomLevel;
            const deltaDuration = resizingTransition.edge === 'end' ? dx * 2 : -dx * 2;
            const newDuration = Math.max(0.1, Math.min(resizingTransition.maxDuration, resizingTransition.initialDuration + deltaDuration));
            const before = { videoTrackItems };
            const updated = updateTransitionDuration(videoTrackItems, resizingTransition.id, newDuration);
            onVideoTrackUpdate?.(updated, { action: 'TRIM_ITEMS', before });
            setResizingTransition(null);
        };

        window.addEventListener('mousemove', handleMouseMove);
        window.addEventListener('mouseup', handleMouseUp);
        return () => {
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);
        };
    }, [resizingTransition, zoomLevel, videoTrackItems, onVideoTrackUpdate]);

    useKeyboardShortcuts({
        handlePlayPause,
        handleSeek,
        totalDuration,
        currentTimeRef,
        selectedItemIds,
        activeBlockId,
        onDelete: onDelete,
        onDeleteMultiple: handleDeleteMultiple,
        onSelectAll: () => onMultiSelect?.(videoTrackItems.map(i => i.id)),
        onCopy: handleCopy,
        onPaste: handlePaste,
        onUndo,
        onRedo,
        onSplit: onSplitAtPlayhead
    });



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
            if (onSplitAtPlayhead) {
                onSplitAtPlayhead();
                onToolChange?.('select');
                return;
            }
            const time = currentTimeRef.current;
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
    const { viewport } = useViewportEngine({ timelineScrollRef, zoomLevel });
    const visibleClipsCount = tracks.reduce((sum, t) => sum + getVisibleItems(t.items, viewport).length, 0);

    const trackLayouts = useMemo<TrackLayout[]>(() => {
        let currentY = 0;
        return tracks.map(track => {
            const height = track.isHidden ? 0 : TRACK_HEIGHT;
            const match = track.id.match(/^t-video-(\d+)$/);
            const order = match ? parseInt(match[1], 10) : undefined;
            const layout = { id: track.id, type: track.type, top: currentY, bottom: currentY + height, height, order };
            currentY += height;
            return layout;
        });
    }, [tracks]);

    const { selectionBox, startSelection, updateSelection, finishSelection } = useTimelineSelection();

    const handleCleanEmptyTracks = useCallback(() => {
        if (!onDeleteLayer || !layers || layers.length <= 1) return;
        const visualLayers = layers.filter(l => l.type !== 'audio');
        const audioLayers = layers.filter(l => l.type === 'audio');

        const emptyVisual = visualLayers.filter(l => {
            return !videoTrackItems.some(item =>
                (item.type === 'video' || item.type === 'image' || item.type === 'scene' || item.type === 'text') &&
                item.layerIndex === l.order
            );
        });

        const emptyAudio = audioLayers.filter(l => {
            return !videoTrackItems.some(item =>
                (item.type === 'music' || item.type === 'voice' || item.type === 'audio' || item.type === 'sfx') &&
                item.layerIndex === l.order
            );
        });

        let deletedCount = 0;
        if (visualLayers.length > 1) {
            const toDeleteVisual = emptyVisual.slice(0, visualLayers.length - 1);
            toDeleteVisual.forEach(l => {
                onDeleteLayer(l.id);
                deletedCount++;
            });
        }
        if (audioLayers.length > 0) {
            emptyAudio.forEach(l => {
                onDeleteLayer(l.id);
                deletedCount++;
            });
        }

        if (deletedCount > 0) {
            toast.success(`تم إزالة ${deletedCount} مسار فارغ`);
        } else {
            toast('لا توجد مسارات فارغة إضافية للإزالة', { icon: 'ℹ️' });
        }
    }, [onDeleteLayer, layers, videoTrackItems]);

    // Authoritative non-conflicting Timeline navigation:
    // - Shift + wheel: moves horizontally through time
    // - Wheel over Time Ruler: moves horizontally through time
    // - Alt + wheel: moves horizontally through time
    // - Normal vertical wheel over track lanes: scrolls vertically through tracks (so audio/SFX are fully accessible)
    // - Horizontal trackpad gestures (deltaX): moves horizontally through time natively
    // - Ctrl/Cmd + wheel: preserved for zoom interactions
    useEffect(() => {
        const el = timelineScrollRef.current;
        if (!el) return;

        const handleWheel = (e: WheelEvent) => {
            if (e.ctrlKey || e.metaKey) return; // Allow pinch-zoom / Ctrl+wheel zoom

            const target = e.target as HTMLElement | null;
            const isOverRuler = !!target?.closest?.('.sticky') || !!target?.closest?.('[data-timeline-ruler]');

            // 1. Shift + vertical wheel -> horizontal time navigation
            if (e.shiftKey && e.deltaY !== 0) {
                e.preventDefault();
                el.scrollLeft += e.deltaY;
                return;
            }

            // 2. Wheel over Time Ruler -> horizontal time navigation
            if (isOverRuler && e.deltaY !== 0 && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                e.preventDefault();
                el.scrollLeft += e.deltaY;
                return;
            }

            // 3. Alt + vertical wheel -> explicit horizontal time navigation helper
            if (e.altKey && e.deltaY !== 0) {
                e.preventDefault();
                el.scrollLeft += e.deltaY;
                return;
            }

            // 4. Normal vertical wheel over track lanes:
            // Do NOT touch el.scrollLeft! Browser natively scrolls el.scrollTop so the user
            // can reach all lower audio, voiceover, and SFX tracks reliably.
        };

        el.addEventListener('wheel', handleWheel, { passive: false });

        // Forward wheel over track headers to scroll timeline tracks vertically
        const headersEl = headersScrollRef.current;
        const handleHeadersWheel = (e: WheelEvent) => {
            if (e.ctrlKey || e.metaKey) return;
            if (el && e.deltaY !== 0) {
                el.scrollTop += e.deltaY;
            }
        };
        if (headersEl) {
            headersEl.addEventListener('wheel', handleHeadersWheel, { passive: true });
        }

        return () => {
            el.removeEventListener('wheel', handleWheel);
            if (headersEl) {
                headersEl.removeEventListener('wheel', handleHeadersWheel);
            }
        };
    }, []);

    return (
        <div className="flex flex-col h-full bg-[var(--timeline-bg)] text-[var(--foreground)] select-none" dir="ltr">
            {/* Hidden Audio Players */}
            <audio ref={audioRef} className="hidden" />

            {/* Dynamic Music Players */}
            {videoTrackItems
                .filter(item => item.type === 'music' || item.type === 'voice' || item.type === 'audio' || item.type === 'sfx')
                .filter(item => {
                    const viewportDuration = viewport.visibleEnd - viewport.visibleStart;
                    const preloadWindow = Math.max(10, viewportDuration * 0.5);
                    return item.start <= currentTime + preloadWindow && (item.start + item.duration) >= currentTime - (preloadWindow / 2);
                })
                .map(item => (
                    <TimelineAudioPlayer
                        key={item.id}
                        item={item}
                        currentTime={currentTime}
                        isPlaying={isPlaying}
                        playbackRate={playbackRate}
                        masterVolume={masterVolume}
                    />
                ))}

            {/* [LOG-004] Inline Layer Rename Modal — replaces blocking prompt() */}
            {renamingLayer && (
                <div
                    className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-sm"
                    onClick={() => setRenamingLayer(null)}
                >
                    <div
                        className="bg-[var(--card)] border border-[var(--border)] rounded-lg shadow-2xl p-4 w-72 flex flex-col gap-3"
                        onClick={e => e.stopPropagation()}
                    >
                        <h3 className="text-sm font-semibold text-white">إعادة تسمية الطبقة</h3>
                        <input
                            autoFocus
                            className="bg-black/40 text-white text-sm px-3 py-1.5 rounded border border-white/20 outline-none focus:border-primary/70 transition-colors"
                            value={renameValue}
                            onChange={e => setRenameValue(e.target.value)}
                            onKeyDown={e => {
                                if (e.key === 'Enter') {
                                    const name = renameValue.trim();
                                    if (name && onLayerUpdate) {
                                        onLayerUpdate(renamingLayer.layerId, { name });
                                    }
                                    setRenamingLayer(null);
                                }
                                if (e.key === 'Escape') setRenamingLayer(null);
                            }}
                        />
                        <div className="flex gap-2 justify-end">
                            <button
                                className="px-3 py-1 text-xs rounded bg-white/10 hover:bg-white/20 text-gray-300 transition-colors"
                                onClick={() => setRenamingLayer(null)}
                            >إلغاء</button>
                            <button
                                className="px-3 py-1 text-xs rounded bg-primary hover:bg-primary/80 text-white transition-colors"
                                onClick={() => {
                                    const name = renameValue.trim();
                                    if (name && onLayerUpdate) {
                                        onLayerUpdate(renamingLayer.layerId, { name });
                                    }
                                    setRenamingLayer(null);
                                }}
                            >حفظ</button>
                        </div>
                    </div>
                </div>
            )}

            {/* Context Menu */}
            {contextMenu && (
                <div
                    className="fixed z-50 bg-[var(--popover)] border border-[var(--border)] rounded shadow-2xl py-1 min-w-[200px] flex flex-col"
                    style={{ left: contextMenu.x, top: contextMenu.y }}
                    onClick={(e) => e.stopPropagation()}
                >
                    <button
                        className="px-4 py-2 text-left text-sm hover:bg-emerald-500/20 text-emerald-400 hover:text-emerald-300 font-medium transition-colors flex items-center justify-between gap-3"
                        onClick={() => {
                            handleCloseGapsOnTrack(contextMenu.trackId);
                            setContextMenu(null);
                        }}
                    >
                        <span>إغلاق المسافات (حذف الفراغات)</span>
                        <span className="text-[11px] text-muted-foreground opacity-75">Close Gaps</span>
                    </button>
                    <div className="h-px bg-white/10 my-1" />
                    <button
                        className="px-4 py-2 text-left text-sm hover:bg-white/10 text-gray-200 transition-colors"
                        onClick={() => {
                            const match = contextMenu.trackId.match(/^t-video-(\d+)$/);
                            if (match && onLayerUpdate && layers) {
                                const index = parseInt(match[1]);
                                const layer = layers.find(l => l.order === index);
                                if (layer && layer.id && typeof layer.name === 'string') {
                                    // [LOG-004] Use inline rename instead of blocking prompt()
                                    setRenamingLayer({ layerId: layer.id, currentName: layer.name });
                                    setRenameValue(layer.name);
                                }
                            }
                            setContextMenu(null);
                        }}
                    >
                        إعادة تسمية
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
                    className="w-48 flex-shrink-0 bg-[var(--card)] border-r border-[var(--border)] z-20 flex flex-col pt-8 shadow-xl overflow-hidden relative"
                >
                    {/* Header top bar with track actions */}
                    <div className="absolute top-0 left-0 right-0 h-8 bg-black/40 border-b border-white/10 flex items-center justify-between px-2.5 z-30">
                        <span className="text-[11px] font-semibold text-gray-300">المسارات</span>
                        <div className="flex items-center gap-1">
                            {onDeleteLayer && layers && layers.length > 1 && (
                                <button
                                    type="button"
                                    onClick={handleCleanEmptyTracks}
                                    className="p-1 rounded bg-white/5 hover:bg-red-500/20 text-gray-400 hover:text-red-300 transition-colors"
                                    title="حذف المسارات الفارغة (Clean Empty Tracks)"
                                >
                                    <Trash2 size={12} />
                                </button>
                            )}
                            {onRequestAddLayer && (
                                <button
                                    type="button"
                                    onClick={onRequestAddLayer}
                                    className="p-1 rounded bg-white/5 hover:bg-white/15 text-gray-400 hover:text-white transition-colors"
                                    title="إضافة مسار فيديو جديد"
                                >
                                    <Plus size={12} />
                                </button>
                            )}
                        </div>
                    </div>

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
                                            // Handle Universal Track Deletion (Populated or Empty, Visual or Audio)
                                            if (track.items.length > 0) {
                                                const confirmed = window.confirm(
                                                    `حذف المسار "${track.name}" وجميع العناصر بداخله (${track.items.length} عنصر)؟`
                                                );
                                                if (!confirmed) return;
                                            }

                                            // 1. Remove all items belonging to this track from videoTrackItems
                                            const itemIdsToDelete = new Set(track.items.map(i => i.id));
                                            if (itemIdsToDelete.size > 0 && onVideoTrackUpdate) {
                                                track.items.forEach(item => {
                                                    if (item.audioUrl?.startsWith('blob:')) {
                                                        try { URL.revokeObjectURL(item.audioUrl); } catch { }
                                                        blobUrlsRef.current.delete(item.audioUrl);
                                                    }
                                                    if (item.url?.startsWith('blob:')) {
                                                        try { URL.revokeObjectURL(item.url); } catch { }
                                                        blobUrlsRef.current.delete(item.url);
                                                    }
                                                    if (typeof item.content === 'string' && item.content.startsWith('blob:')) {
                                                        try { URL.revokeObjectURL(item.content); } catch { }
                                                        blobUrlsRef.current.delete(item.content);
                                                    }
                                                });
                                                onVideoTrackUpdate(
                                                    prev => prev.filter(i => !itemIdsToDelete.has(i.id)),
                                                    { action: 'DELETE_TRACK_ITEMS', before: { videoTrackItems } }
                                                );
                                                if (onMultiSelect && selectedItemIds.some(id => itemIdsToDelete.has(id))) {
                                                    onMultiSelect(selectedItemIds.filter(id => !itemIdsToDelete.has(id)));
                                                }
                                            }

                                            // 2. Remove the track layer if it exists in layers state
                                            const vMatch = track.id.match(/^t-video-(\d+)$/);
                                            const mMatch = track.id.match(/^t-music-(\d+)$/);
                                            if (vMatch && onDeleteLayer && layers) {
                                                const index = parseInt(vMatch[1], 10);
                                                const visualLayers = layers.filter(l => l.type !== 'audio');
                                                const layer = visualLayers.find(l => l.order === index) || layers.find(l => l.id === track.id || l.order === index);
                                                if (layer) {
                                                    onDeleteLayer(layer.id);
                                                    return;
                                                }
                                            } else if (mMatch && onDeleteLayer && layers) {
                                                const audioIndex = parseInt(mMatch[1], 10);
                                                const audioLayers = layers.filter(l => l.type === 'audio');
                                                const layer = audioLayers[audioIndex] || layers.find(l => l.id === track.id);
                                                if (layer) {
                                                    onDeleteLayer(layer.id);
                                                    return;
                                                }
                                            }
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
                    onDragLeave={() => resetDragState()}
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
                        onPointerDown={(e) => {
                            if (activeTool === 'razor') return;
                            const target = e.target as HTMLElement;
                            if (target.closest('.group\\/handle')) return;

                            // Let individual clip clicks pass through to onVideoClick
                            if (target.closest('.cursor-pointer') || target.closest('[draggable="true"]')) return;

                            e.currentTarget.setPointerCapture(e.pointerId);
                            const rect = e.currentTarget.getBoundingClientRect();
                            const x = e.clientX - rect.left;
                            const y = e.clientY - rect.top;
                            startSelection(x, y);
                        }}
                        onPointerMove={(e) => {
                            if (!selectionBox) return;
                            const rect = e.currentTarget.getBoundingClientRect();
                            const x = e.clientX - rect.left;
                            const y = Math.max(0, e.clientY - rect.top);
                            updateSelection(x, y);
                        }}
                        onPointerUp={(e) => {
                            if (!selectionBox) return;
                            e.currentTarget.releasePointerCapture(e.pointerId);
                            const isMultiAdd = e.shiftKey || e.ctrlKey || e.metaKey;
                            const newSelection = finishSelection(videoTrackItems, trackLayouts, zoomLevel, isMultiAdd, selectedItemIds);
                            if (onMultiSelect) {
                                onMultiSelect(newSelection);
                            }
                        }}
                    >
                        {/* Selection Box Render */}
                        {selectionBox && (
                            <div
                                className="absolute bg-primary/20 border border-primary z-[100] pointer-events-none"
                                style={{
                                    left: Math.min(selectionBox.startX, selectionBox.currentX),
                                    top: Math.min(selectionBox.startY, selectionBox.currentY),
                                    width: Math.abs(selectionBox.currentX - selectionBox.startX),
                                    height: Math.abs(selectionBox.currentY - selectionBox.startY)
                                }}
                            />
                        )}

                        {/* Global Playhead Line */}
                        <div
                            id="main-playhead"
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
                                    onContextMenu={(e) => handleHeaderContextMenu(e, track.id)}
                                    onDragEnter={() => console.log("[DROP ZONE] onDragEnter", track.id)}
                                    onDragOver={(e) => {
                                        if (Math.random() < 0.05) {
                                            console.log("[DROP ZONE] DRAGOVER", {
                                                target: (e.target as Element).className,
                                                currentTarget: (e.currentTarget as Element).className
                                            });
                                        }
                                        handleDragOver(e, track.type);
                                    }}
                                    onDragLeave={() => {
                                        console.log("[DROP ZONE] onDragLeave", track.id);
                                        resetDragState();
                                    }}
                                    onDrop={(e) => {
                                        console.log("[DROP ZONE] onDrop FIRED", track.id);
                                        handleDrop(e, track.type, track.id);
                                    }}
                                >
                                    {/* Grid Lines */}
                                    <div className="absolute inset-0 pointer-events-none opacity-5"
                                        style={{
                                            backgroundImage: 'linear-gradient(to right, var(--timeline-grid-strong) 1px, transparent 1px)',
                                            backgroundSize: `${zoomLevel}px 100%`
                                        }}
                                    />

                                    {/* Items */}
                                    {getVisibleItems(track.items, viewport).map(item => {
                                        const isVisual = item.type === 'video' || item.type === 'scene' || item.type === 'image' || item.type === 'text';
                                        // Standard Width Calculation (Reverted Strict Guard)
                                        const safeDuration = (Number.isFinite(item.duration) && item.duration > 0) ? item.duration : 5;
                                        const width = Math.max(1, safeDuration * zoomLevel);
                                        const left = item.start * zoomLevel;
                                        const isSelected = (activeBlockId && item.blockId === activeBlockId) || selectedItemIds.includes(item.id);
                                        const isDimmed = track.isHidden; // Visibility dimming

                                        return (
                                            <div
                                                key={item.id}
                                                className={`absolute top-1 bottom-1 group/item z-10 ${isSelected ? 'z-20' : ''} ${isDimmed ? 'opacity-50' : ''} ${track.isLocked ? 'cursor-not-allowed' : (activeTool === 'razor' ? 'cursor-crosshair' : 'cursor-pointer')}`}
                                                style={{ left: `${left}px`, width: `${width}px` }}
                                                // Removed overflow-hidden from parent to allow handles to show
                                                draggable={activeTool !== 'razor' && !track.isLocked} // Disable drag if locked
                                                onDragStart={(e) => {
                                                    console.log('[TimelineItem] DRAGSTART', { itemId: item.id });
                                                    if (activeTool !== 'razor' && !track.isLocked) {
                                                        handleDragStart(e, item.id, track.type, item.start);
                                                    }
                                                }}
                                                onDragEnd={(e) => {
                                                    console.log('[TimelineItem] onDragEnd FIRED - Drag Cancelled or Finished', { itemId: item.id, dropEffect: e.dataTransfer.dropEffect });
                                                    // [FIX] Cleanup drag state on end (even if dropped outside)
                                                    setDragTargetIndex(null);
                                                    resetDragState();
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
                                                        onSplit?.(item.id, clickTime, track.type);
                                                        onToolChange?.('select'); // Auto-revert back to select pointer
                                                    } else {
                                                        // Normal Selection
                                                        onVideoClick?.(item.id, e);
                                                    }
                                                }}
                                            >
                                                {/* Item Content */}
                                                <div className="h-full w-full relative">
                                                    {/* Delete Button for Timeline Items - always accessible even if track locked */}
                                                    <button
                                                        className="absolute top-1 right-1 p-1.5 bg-red-500/80 hover:bg-red-600 text-white rounded-md opacity-0 group-hover/item:opacity-100 transition-all z-30 shadow-sm backdrop-blur-sm"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleDeleteVideoItem(item.id);
                                                        }}
                                                        title={track.isLocked ? "حذف العنصر (المسار مقفل)" : "حذف العنصر (Delete Clip)"}
                                                    >
                                                        <Trash2 size={14} />
                                                    </button>
                                                    {track.type === 'music' ? (
                                                        getMediaUrl(item) ? (
                                                            // Polished modern DAW / NLE Audio Card
                                                            <div className={`w-full h-full rounded-md border flex flex-col justify-between overflow-hidden relative shadow-sm select-none transition-all ${
                                                                isSelected
                                                                    ? 'bg-gradient-to-b from-[#00A6FB]/25 to-[#00A6FB]/10 border-[#00A6FB] ring-2 ring-[#00A6FB] shadow-md shadow-[#00A6FB]/20'
                                                                    : 'bg-gradient-to-b from-[#0e1726]/95 to-[#070d18]/95 border-[#1e293b] hover:border-[#00A6FB]/50'
                                                            }`}>
                                                                {/* Top Bar: Icon + Clip Name + Duration */}
                                                                <div className="flex items-center justify-between px-2 pt-1.5 pb-0.5 z-10 w-full shrink-0">
                                                                    <div className="flex items-center gap-1.5 min-w-0 pr-1">
                                                                        <span className="flex-shrink-0 w-4 h-4 rounded bg-[#00A6FB]/20 border border-[#00A6FB]/40 flex items-center justify-center text-[#00A6FB]">
                                                                            <Volume2 size={11} />
                                                                        </span>
                                                                        <span 
                                                                            className="text-[11px] font-semibold text-white/95 truncate max-w-[150px] drop-shadow-sm" 
                                                                            title={getAudioDisplayName(item)}
                                                                        >
                                                                            {getAudioDisplayName(item)}
                                                                        </span>
                                                                    </div>
                                                                    <div className="flex items-center gap-1.5 shrink-0">
                                                                        <button
                                                                            type="button"
                                                                            onClick={(e) => {
                                                                                e.stopPropagation();
                                                                                const next = waveformStyle === 'bars' ? 'smooth' : waveformStyle === 'smooth' ? 'cyber' : 'bars';
                                                                                setWaveformStyle(next);
                                                                                if (typeof window !== 'undefined') localStorage.setItem('muejam_waveform_style', next);
                                                                            }}
                                                                            className="px-1.5 py-0.5 rounded bg-black/40 hover:bg-[#00A6FB]/25 text-[9px] font-mono text-sky-300 hover:text-white border border-white/5 transition-all flex items-center gap-1 select-none"
                                                                            title={`نمط الموجة: ${waveformStyle} (انقر للتبديل بين Bars / Smooth / Cyber)`}
                                                                        >
                                                                            <Activity size={9} className="text-[#00A6FB]" />
                                                                            <span className="capitalize">{waveformStyle}</span>
                                                                        </button>
                                                                        <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-black/60 text-sky-200/90 border border-white/5">
                                                                            {safeDuration.toFixed(1)}s
                                                                        </span>
                                                                    </div>
                                                                </div>

                                                                {/* Embedded Waveform Visualizer */}
                                                                <div className="w-full flex-1 min-h-0 relative px-1 pb-1 flex items-center">
                                                                    <WaveformSegment
                                                                        audioUrl={getMediaUrl(item)!}
                                                                        duration={item.duration}
                                                                        isPlaying={isPlaying && currentTime >= item.start && currentTime < item.start + item.duration}
                                                                        color={isPlaying && currentTime >= item.start && currentTime < item.start + item.duration ? '#00A6FB' : '#38BDF8'}
                                                                        progressColor="#00E5FF"
                                                                        zoomLevel={zoomLevel}
                                                                        playbackTime={Math.max(0, currentTime - item.start)}
                                                                        waveformStyle={waveformStyle}
                                                                        onSeek={(t) => handleSeek(item.start + t)}
                                                                        onTrim={(id, s, e) => {
                                                                            // Update videoTrackItems for music
                                                                            const newDur = e - s;
                                                                            const before = { videoTrackItems };
                                                                            onVideoTrackUpdate?.(prev =>
                                                                                prev.map(x => x.id === id ? { ...x, duration: newDur, mediaStartOffset: s } : x)
                                                                                , { action: 'TRIM_ITEMS', before });
                                                                        }}
                                                                        onDelete={(id) => {
                                                                            const before = { videoTrackItems };
                                                                            onVideoTrackUpdate?.(prev => prev.filter(x => x.id !== id), { action: 'DELETE_ITEMS', before });
                                                                            onMultiSelect?.((selectedItemIds || []).filter(x => x !== id));
                                                                        }}
                                                                        segmentId={item.id} // Use item.id for music
                                                                        onClick={(e) => onVideoClick?.(item.id, e)}
                                                                        onDurationLoaded={(dur) => {
                                                                            onVideoTrackUpdate?.(prev => prev.map(x =>
                                                                                x.id === item.id ? { ...x, duration: dur, sourceDuration: dur, isDurationResolved: true } : x
                                                                            ));
                                                                        }}
                                                                        quality={settings.waveformQuality}
                                                                    />
                                                                </div>
                                                            </div>
                                                        ) : (
                                                            <div className="w-full h-full rounded-md border flex items-center justify-center p-2 bg-[#0e1726]/95 border-[#1e293b] text-gray-400 text-xs">
                                                                <span className="truncate">{getAudioDisplayName(item)}</span>
                                                            </div>
                                                        )
                                                    ) : (track.type === 'image' || track.type === 'video') ? (
                                                            <div className={`w-full h-full flex items-center justify-center overflow-hidden relative rounded-sm ${isSelected ? 'ring-2 ring-primary ring-inset shadow-md' : ''} ${item.type === 'text' ? 'bg-primary/20 border-primary/50 text-primary-foreground' : 'bg-muted border-white/10'}`}>
                                                                {(() => {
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

                                                                    if (item.type === 'voice' || item.type === 'audio' || item.type === 'sfx' || item.type === 'music') {
                                                                        return (
                                                                            <div className="w-full h-full flex px-2 items-center overflow-hidden bg-indigo-600/20 border-t border-b border-indigo-500/30">
                                                                                <div className="flex items-center gap-1.5 min-w-0">
                                                                                    <span className="flex-shrink-0 w-4 h-4 rounded bg-indigo-500 text-[10px] uppercase font-bold text-white flex items-center justify-center">🎤</span>
                                                                                    <span className="truncate text-xs font-medium text-white/90 drop-shadow-md">
                                                                                        {item.content || 'Voice Audio'}
                                                                                    </span>
                                                                                </div>
                                                                            </div>
                                                                        );
                                                                    }

                                                                    if (item.motionGraphics || (item as any).remotionScene) {
                                                                        const sceneTitle = item.motionGraphics?.name || item.name || item.content || 'Motion Scene';
                                                                        return (
                                                                            <div className="w-full h-full flex items-center px-2 bg-gradient-to-r from-amber-500/20 via-orange-500/15 to-transparent border border-amber-500/30 overflow-hidden">
                                                                                <div className="flex items-center gap-1.5 min-w-0">
                                                                                    <span className="flex-shrink-0 px-1 py-0.5 rounded bg-amber-500 text-[9px] font-bold text-black uppercase">
                                                                                        {(item as any).remotionScene ? 'REMOTION' : 'MOTION'}
                                                                                    </span>
                                                                                    <span className="truncate text-xs font-semibold text-amber-200 drop-shadow-sm">
                                                                                        {sceneTitle}
                                                                                    </span>
                                                                                </div>
                                                                            </div>
                                                                        );
                                                                    }

                                                                    // [FIX] Use centralized getMediaUrl for consistent URL handling
                                                                    const mediaUrl = getMediaUrl(item);

                                                                    if (!mediaUrl) {
                                                                        // Fallback unresolved asset indicator
                                                                        return (
                                                                            <div className="w-full h-full flex items-center justify-center bg-gray-950/70 border border-gray-800 text-gray-400 px-2">
                                                                                <span className="text-[10px] font-mono truncate text-gray-400">
                                                                                    {item.name || (item.type === 'image' ? 'Image' : 'Video')}
                                                                                </span>
                                                                            </div>
                                                                        );
                                                                    }

                                                                    const isVideo = item.type === 'video' || item.type === 'scene' ||
                                                                        /\.(mp4|mov|webm|m4v|avi|mkv)$/i.test(mediaUrl);

                                                                    return (
                                                                        <>
                                                                            <BufferedTimelineMedia mediaUrl={mediaUrl} isVideo={isVideo} item={item} />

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

                                                    {/* Entrance Animation Region (Phase 3) */}
                                                    {item.animation?.in && item.animation.in.type && item.animation.in.type !== 'none' && (
                                                        <div
                                                            className="absolute left-0 top-0 bottom-0 z-20 flex items-center px-1.5 bg-gradient-to-r from-emerald-500/50 via-emerald-500/20 to-transparent border-l-2 border-emerald-400 cursor-pointer group/anim hover:brightness-125 transition-all select-none"
                                                            style={{
                                                                width: `${Math.min(Math.max((item.animation.in.duration || 0.5) * zoomLevel, 24), Math.max(item.duration * zoomLevel * 0.45, 24))}px`,
                                                            }}
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                onVideoClick?.(item.id, e);
                                                            }}
                                                            title={`حركة الدخول: ${item.animation.in.type} (${item.animation.in.duration}s${item.animation.in.direction ? ` - ${item.animation.in.direction}` : ''}) - انقر لفتح لوحة التعديل`}
                                                        >
                                                            <span className="text-[9px] font-bold text-emerald-200 flex items-center gap-0.5 drop-shadow-sm font-mono truncate pointer-events-none">
                                                                <span>IN:</span>
                                                                <span className="capitalize">{item.animation.in.type}</span>
                                                                {item.animation.in.direction && (
                                                                    <span>
                                                                        {item.animation.in.direction === 'up' ? '↑' : item.animation.in.direction === 'down' ? '↓' : item.animation.in.direction === 'left' ? '←' : '→'}
                                                                    </span>
                                                                )}
                                                            </span>
                                                        </div>
                                                    )}

                                                    {/* Exit Animation Region (Phase 3) */}
                                                    {item.animation?.out && item.animation.out.type && item.animation.out.type !== 'none' && (
                                                        <div
                                                            className="absolute right-0 top-0 bottom-0 z-20 flex items-center justify-end px-1.5 bg-gradient-to-l from-amber-500/50 via-amber-500/20 to-transparent border-r-2 border-amber-400 cursor-pointer group/anim hover:brightness-125 transition-all select-none"
                                                            style={{
                                                                width: `${Math.min(Math.max((item.animation.out.duration || 0.5) * zoomLevel, 24), Math.max(item.duration * zoomLevel * 0.45, 24))}px`,
                                                            }}
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                onVideoClick?.(item.id, e);
                                                            }}
                                                            title={`حركة الخروج: ${item.animation.out.type} (${item.animation.out.duration}s${item.animation.out.direction ? ` - ${item.animation.out.direction}` : ''}) - انقر لفتح لوحة التعديل`}
                                                        >
                                                            <span className="text-[9px] font-bold text-amber-200 flex items-center gap-0.5 drop-shadow-sm font-mono truncate pointer-events-none">
                                                                {item.animation.out.direction && (
                                                                    <span>
                                                                        {item.animation.out.direction === 'up' ? '↑' : item.animation.out.direction === 'down' ? '↓' : item.animation.out.direction === 'left' ? '←' : '→'}
                                                                    </span>
                                                                )}
                                                                <span className="capitalize">{item.animation.out.type}</span>
                                                                <span>:OUT</span>
                                                            </span>
                                                        </div>
                                                    )}

                                                    {/* Subtle Animation shortcut when selected without animation */}
                                                    {isSelected && (!item.animation?.in || item.animation.in.type === 'none') && (!item.animation?.out || item.animation.out.type === 'none') && (
                                                        <div
                                                            className="absolute top-1 left-1 z-20 opacity-0 group-hover/item:opacity-80 hover:!opacity-100 transition-opacity bg-black/60 px-1 py-0.5 rounded text-[8px] text-gray-400 hover:text-white flex items-center gap-0.5 cursor-pointer"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                onVideoClick?.(item.id, e);
                                                            }}
                                                            title="إضافة حركة (Animations)"
                                                        >
                                                            <Sparkles size={10} className="text-primary" />
                                                            <span>حركة</span>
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

                                                    {true && (
                                                        <>
                                                            {/* Left Handle */}
                                                            <div
                                                                className={`absolute -left-2.5 top-0 bottom-0 w-5 hover:bg-primary/20 cursor-w-resize z-50 group/handle flex items-center justify-center transition-opacity opacity-0 group-hover/item:opacity-100 ${isSelected ? '!opacity-90' : ''}`}
                                                                draggable={false}
                                                                onPointerDown={(e) => e.stopPropagation()}
                                                                onMouseDown={(e) => { e.stopPropagation(); if (track.isLocked) return; handleResizeStart(e, item, 'start'); }}
                                                            >
                                                                <div className="w-1.5 h-6 bg-white/90 rounded-full shadow-md pointer-events-none border border-black/20" />
                                                            </div>

                                                            {/* Right Handle */}
                                                            <div
                                                                className={`absolute -right-2.5 top-0 bottom-0 w-5 hover:bg-primary/20 cursor-e-resize z-50 group/handle flex items-center justify-center transition-opacity opacity-0 group-hover/item:opacity-100 ${isSelected ? '!opacity-90' : ''}`}
                                                                draggable={false}
                                                                onPointerDown={(e) => e.stopPropagation()}
                                                                onMouseDown={(e) => { e.stopPropagation(); if (track.isLocked) return; handleResizeStart(e, item, 'end'); }}
                                                            >
                                                                <div className="w-1.5 h-6 bg-white/90 rounded-full shadow-md pointer-events-none border border-black/20" />
                                                            </div>
                                                        </>
                                                    )}

                                                </div>
                                            </div>
                                        );
                                    })}

                                    {/* Visible Transition Blocks */}
                                    {transitionsByTrack.get(track.id)?.map(boundary => {
                                        const trans = boundary.existingTransition;
                                        if (!trans) return null;
                                        const duration = trans.duration || 0.5;
                                        const startTime = Math.max(0, boundary.boundaryTime - duration / 2);
                                        const left = startTime * zoomLevel;
                                        const width = Math.max(24, duration * zoomLevel);
                                        const isSelected = selectedTransitionId === (trans.id || boundary.id);
                                        const presetName = trans.presetId?.replace(/_/g, ' ') || 'Transition';

                                        return (
                                            <div
                                                key={`trans-${boundary.id}`}
                                                className={`absolute top-2 bottom-2 z-30 flex items-center justify-between rounded px-1.5 cursor-pointer select-none group/trans transition-all ${
                                                    isSelected
                                                        ? 'ring-2 ring-amber-400 bg-amber-500/40 border border-amber-300 shadow-lg shadow-amber-500/30'
                                                        : 'bg-gradient-to-r from-amber-600/30 via-amber-500/40 to-amber-600/30 border border-amber-400/50 hover:border-amber-300 hover:bg-amber-500/35 shadow-sm'
                                                }`}
                                                style={{ left: `${left}px`, width: `${width}px` }}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setSelectedTransitionId(trans.id || boundary.id);
                                                    onMultiSelect?.([]);
                                                }}
                                                title={`${presetName} (${duration.toFixed(2)}s)`}
                                            >
                                                {/* Left Drag Resize Handle */}
                                                <div
                                                    className="absolute -left-1 top-0 bottom-0 w-3 cursor-ew-resize hover:bg-amber-300/50 flex items-center justify-center opacity-0 group-hover/trans:opacity-100 transition-opacity z-40"
                                                    onMouseDown={(e) => handleTransitionResizeStart(e, boundary, 'start')}
                                                    title="Drag to resize transition duration"
                                                >
                                                    <div className="w-1 h-3 bg-white/80 rounded-full pointer-events-none" />
                                                </div>

                                                {/* Transition Visual Label */}
                                                <div className="flex items-center gap-1 min-w-0 overflow-hidden pointer-events-none mx-auto">
                                                    <Sparkles size={11} className="text-amber-300 shrink-0" />
                                                    {width >= 65 && (
                                                        <span className="text-[10px] font-medium text-amber-100 truncate capitalize">
                                                            {presetName}
                                                        </span>
                                                    )}
                                                    {width >= 105 && (
                                                        <span className="text-[9px] font-mono text-amber-200/80 shrink-0">
                                                            {duration.toFixed(1)}s
                                                        </span>
                                                    )}
                                                </div>

                                                {/* Delete Button */}
                                                <button
                                                    type="button"
                                                    className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-red-600 hover:bg-red-500 text-white flex items-center justify-center opacity-0 group-hover/trans:opacity-100 transition-opacity z-40 shadow pointer-events-auto"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        handleDeleteTransition(boundary.id);
                                                    }}
                                                    title="Delete Transition"
                                                >
                                                    <Trash2 size={9} />
                                                </button>

                                                {/* Right Drag Resize Handle */}
                                                <div
                                                    className="absolute -right-1 top-0 bottom-0 w-3 cursor-ew-resize hover:bg-amber-300/50 flex items-center justify-center opacity-0 group-hover/trans:opacity-100 transition-opacity z-40"
                                                    onMouseDown={(e) => handleTransitionResizeStart(e, boundary, 'end')}
                                                    title="Drag to resize transition duration"
                                                >
                                                    <div className="w-1 h-3 bg-white/80 rounded-full pointer-events-none" />
                                                </div>
                                            </div>
                                        );
                                    })}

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