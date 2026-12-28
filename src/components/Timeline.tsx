'use client';

import { StudioBlock, TimelineItem, TimelineLayer, TrackType } from '@/lib/types';
import { MAX_TIMELINE_DURATION } from '@/lib/constants';
import React, { useRef, useEffect, useState, useMemo, useCallback } from 'react';
import { MediaClassifier } from '@/lib/media/MediaClassifier';
import { useAssetBuffer, ensureAssetBuffered } from './studio/hooks/useAssetBuffer';
import { resolvePlayableMediaUrl } from './studio/preview/VideoLayerRenderer';
import { isActualMediaUrl } from '@/lib/media-streaming';
import { saveLocalMedia } from '@/lib/local-media-store';
import { useVideoThumbnail } from './studio/hooks/useVideoThumbnail';
import { PerformanceHUD, generateStressTestClips } from './timeline/PerformanceHUD';
import { v4 as uuidv4 } from 'uuid';
import { calculateDropTime, getSnapItemsForTrack } from './timeline/utils/snapEngine';
import { isCollidableVisual, resolveResizeCollision } from './timeline/utils/collisionEngine';
import { placeClipsWithoutCollision } from './studio/studio-page/hooks/useContextActions';
import { useTimelineDrag } from './timeline/hooks/useTimelineDrag';
import { useTimelineResize } from './timeline/hooks/useTimelineResize';
import dynamic from 'next/dynamic';
import { Play, Pause, ZoomIn, ZoomOut, Volume2, VolumeX, Eye, EyeOff, Lock, Unlock, Scissors, ChevronRight, ChevronLeft, Settings, SkipBack, SkipForward, Plus, Wand2, Trash2, Undo2, Redo2, MousePointer2, Layers, Activity, Sparkles } from 'lucide-react';
import { useKeyboardShortcuts } from './timeline/hooks/useKeyboardShortcuts';
import { useViewportEngine } from './timeline/hooks/useViewportEngine';
import { getVisibleItems } from './timeline/utils/viewportEngine';
import { useTimelineSelection, TrackLayout } from './timeline/hooks/useTimelineSelection';
import { usePlaybackClock } from './timeline/hooks/usePlaybackClock';
import { findEligibleBoundaries, applyTransitionToBoundary, removeTransitionFromBoundary, updateTransitionDuration, type TimelineBoundary } from '@/lib/transitions/transition-boundary';
import { TransitionRegistry } from '@/lib/transitions/TransitionRegistry';
import { BUILTIN_MOTION_TEMPLATES } from '@/lib/motion-graphics/templates';
import toast from 'react-hot-toast';
import Button from '@/components/ui/Button';
import { usePerformance } from '@/contexts/PerformanceContext';
import { formatReadableMediaName } from '@/lib/media/media-label';
import { AudioCurveEngine, type DuckingWindow } from '@/lib/composition/audio-curves';
import { applyMediaGainBoost } from '@/lib/audio/media-gain-boost';

// --- Timeline Audio Player Component ---
const TimelineAudioPlayer = React.memo(({ item, currentTime, isPlaying, playbackRate, masterVolume, duckingWindows = [] }: any) => {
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

        const shouldLoop = Boolean(item.type === 'music' || item.loop);
        if (el.loop !== shouldLoop) {
            el.loop = shouldLoop;
        }

        // 3. Sync Time (with seamless loop modulo wrapping matching Export AudioPipeline)
        const itemSpeed: number = item.playbackRate ?? 1;
        const itemOffset: number = item.mediaStartOffset || 0;
        const rawElapsedMedia = Math.max(0, (currentTime - item.start) * itemSpeed + itemOffset);
        const mediaDuration =
            Number.isFinite(el.duration) && el.duration > 0
                ? el.duration
                : (typeof item.sourceDuration === 'number' && item.sourceDuration > 0 ? item.sourceDuration : 0);
        const trackOffset = AudioCurveEngine.evaluateLoopMediaTime(rawElapsedMedia, mediaDuration, shouldLoop);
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
        const finalRate = playbackRate * itemSpeed;
        if (Math.abs(el.playbackRate - finalRate) > 0.01) {
            el.playbackRate = finalRate;
        }

        // 5. Sync Volume — [QUA-003] Shared applyFade() + AudioCurveEngine sidechain ducking parity
        const tInClip = Math.max(0, currentTime - item.start);
        const clipDur = Math.max(0.001, item.duration);
        const baseVol: number = item.isMuted ? 0 : (item.volume ?? 1);
        const duckMultiplier =
            item.type === 'music' && Array.isArray(duckingWindows) && duckingWindows.length > 0
                ? AudioCurveEngine.evaluateDuckingMultiplier(currentTime, duckingWindows as DuckingWindow[])
                : 1.0;
        const vol = Math.max(0, Math.min(3,
            applyFade(tInClip, clipDur, baseVol, item.fadeIn ?? 0, item.fadeOut ?? 0) * duckMultiplier * masterVolume
        ));
        applyMediaGainBoost(el, vol);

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
    }, [item, currentTime, isPlaying, playbackRate, masterVolume, duckingWindows]);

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

const DEFAULT_TRACK_HEIGHT = 56;
type TrackHeightPreset = 'compact' | 'default' | 'large';
const TRACK_HEIGHT_MAP: Record<TrackHeightPreset, number> = {
    compact: 44,
    default: 56,
    large: 72,
};

// --- Types & Mock Data ---

interface Track {
    id: string;
    layerId?: string;
    orderIndex: number;
    type: TrackType;
    name: string;
    isMuted?: boolean;
    isSolo?: boolean;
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

// Global filmstrip cache keyed by `${url}|${trimStart}|${duration}|${frameCount}`
const globalFilmstripCache = new Map<string, string[]>();
const pendingFilmstrips = new Map<string, Promise<string[]>>();

async function extractVideoFilmstrip(
    srcUrl: string,
    trimStart: number,
    clipDuration: number,
    frameCount: number
): Promise<string[]> {
    const key = `${srcUrl}|${trimStart.toFixed(1)}|${clipDuration.toFixed(1)}|${frameCount}`;
    const cached = globalFilmstripCache.get(key);
    if (cached) return cached;
    const inflight = pendingFilmstrips.get(key);
    if (inflight) return inflight;

    const task = new Promise<string[]>((resolve) => {
        const video = document.createElement('video');
        video.crossOrigin = 'anonymous';
        video.muted = true;
        video.playsInline = true;
        video.preload = 'auto';

        const frames: string[] = [];
        let aborted = false;

        const finish = () => {
            if (aborted) return;
            aborted = true;
            pendingFilmstrips.delete(key);
            try {
                video.removeAttribute('src');
                video.load();
                video.remove();
            } catch {}
            if (frames.length > 0) {
                globalFilmstripCache.set(key, frames);
            }
            resolve(frames);
        };

        const timeout = setTimeout(finish, 18000);

        video.addEventListener('error', () => {
            clearTimeout(timeout);
            finish();
        }, { once: true });

        video.addEventListener('loadedmetadata', async () => {
            try {
                const videoDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : clipDuration;
                const safeStart = Math.max(0, Math.min(trimStart, Math.max(0, videoDur - 0.1)));
                const span = Math.max(0.2, Math.min(clipDuration, videoDur - safeStart));
                const aspect = video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 16 / 9;
                const canvas = document.createElement('canvas');
                canvas.width = 144;
                canvas.height = Math.max(48, Math.round(144 / aspect));
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    clearTimeout(timeout);
                    finish();
                    return;
                }

                for (let i = 0; i < frameCount; i++) {
                    if (aborted) break;
                    const ratio = frameCount === 1 ? 0.1 : i / (frameCount - 1);
                    const targetTime = Math.min(
                        Math.max(0, videoDur - 0.05),
                        safeStart + ratio * Math.max(0, span - 0.05)
                    );
                    await new Promise<void>((res) => {
                        const onSeek = () => res();
                        const seekTimer = setTimeout(res, 2500);
                        video.addEventListener('seeked', () => {
                            clearTimeout(seekTimer);
                            onSeek();
                        }, { once: true });
                        try {
                            video.currentTime = targetTime;
                        } catch {
                            clearTimeout(seekTimer);
                            res();
                        }
                    });
                    if (video.readyState >= 2) {
                        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                        frames.push(canvas.toDataURL('image/jpeg', 0.6));
                    }
                }
            } catch {
                // Return whatever frames were captured
            } finally {
                clearTimeout(timeout);
                finish();
            }
        }, { once: true });

        video.src = srcUrl;
        video.load();
    });

    pendingFilmstrips.set(key, task);
    return task;
}

const BufferedTimelineMedia: React.FC<{ mediaUrl: string; isVideo: boolean; item: any }> = ({ mediaUrl, isVideo, item }) => {
    const streamUrl = isVideo ? resolvePlayableMediaUrl(mediaUrl) : (useAssetBuffer(mediaUrl) || mediaUrl);
    const thumbUrl = useVideoThumbnail(isVideo ? streamUrl : undefined);
    const clipDuration = Number.isFinite(item?.duration) && item.duration > 0 ? item.duration : 5;
    const trimStart = Number(item?.mediaStartOffset ?? item?.trimStart ?? 0) || 0;
    const frameCount = Math.max(2, Math.min(10, Math.round(clipDuration / 2.5)));
    const cacheKey = isVideo && streamUrl ? `${streamUrl}|${trimStart.toFixed(1)}|${clipDuration.toFixed(1)}|${frameCount}` : '';
    const [frames, setFrames] = useState<string[]>(() => (cacheKey && globalFilmstripCache.get(cacheKey)) || []);

    useEffect(() => {
        if (!isVideo || !streamUrl) return;
        const cached = globalFilmstripCache.get(cacheKey);
        if (cached && cached.length > 0) {
            setFrames(cached);
            return;
        }
        let cancelled = false;
        extractVideoFilmstrip(streamUrl, trimStart, clipDuration, frameCount).then((extracted) => {
            if (!cancelled && extracted.length > 0) {
                setFrames(extracted);
            }
        });
        return () => { cancelled = true; };
    }, [isVideo, streamUrl, trimStart, clipDuration, frameCount, cacheKey]);

    if (!streamUrl) {
        return (
            <div className="w-full h-full flex items-center justify-center bg-black">
                <div className="animate-pulse rounded-full w-4 h-4 bg-white/20" />
            </div>
        );
    }

    if (isVideo) {
        if (frames.length > 0) {
            return (
                <div className="w-full h-full flex overflow-hidden bg-[#07090d]">
                    {frames.map((frameSrc, idx) => (
                        <img
                            key={idx}
                            src={frameSrc}
                            alt=""
                            draggable={false}
                            className="h-full flex-1 min-w-0 object-cover border-r border-black/35 last:border-r-0 select-none pointer-events-none"
                        />
                    ))}
                </div>
            );
        }
        return (
            <div className="w-full h-full relative overflow-hidden bg-[#07090d] flex items-center justify-center">
                {thumbUrl && (
                    <img
                        src={thumbUrl}
                        alt=""
                        draggable={false}
                        className="w-full h-full object-cover opacity-80 select-none pointer-events-none"
                    />
                )}
                {!thumbUrl && <div className="absolute inset-0 bg-blue-950/30" />}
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
    scrollLeftRef?: React.RefObject<number>,
    viewportWidth: number
}) => {
    const rulerRef = useRef<HTMLDivElement>(null);

    const isDraggingRef = useRef(false);
    const rafIdRef = useRef<number | null>(null);
    const lastMouseXRef = useRef<number | null>(null);
    const lastSeekTimeRef = useRef<number>(currentTime);
    const cleanupDragRef = useRef<(() => void) | null>(null);
    const onSeekRef = useRef(onSeek);
    const durationRef = useRef(duration);
    const zoomLevelRef = useRef(zoomLevel);
    const currentTimePropRef = useRef(currentTime);

    useEffect(() => {
        onSeekRef.current = onSeek;
        durationRef.current = duration;
        zoomLevelRef.current = zoomLevel;
        currentTimePropRef.current = currentTime;
    }, [onSeek, duration, zoomLevel, currentTime]);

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
        const safeZoom = zoomLevelRef.current > 0 ? zoomLevelRef.current : 60;
        const newTime = Math.max(0, Math.min(durationRef.current, x / safeZoom));
        if (!Number.isFinite(newTime)) return;
        if (
            Math.abs(lastSeekTimeRef.current - newTime) < 0.001 &&
            Math.abs(currentTimePropRef.current - newTime) < 0.001
        ) {
            return;
        }
        lastSeekTimeRef.current = newTime;
        onSeekRef.current(newTime);
    }, []);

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

    // [PERF-005] Memoize multi-tier NLE ticks generation (major, medium, minor)
    const ticks = React.useMemo(() => {
        const generatedTicks = [];
        const step = zoomLevel < 25 ? 2 : zoomLevel < 60 ? 1 : zoomLevel < 120 ? 0.5 : 0.25;
        const mediumStep = zoomLevel < 25 ? 10 : zoomLevel < 60 ? 5 : zoomLevel < 120 ? 1 : 0.5;
        const majorStep = zoomLevel < 25 ? 30 : zoomLevel < 60 ? 10 : zoomLevel < 120 ? 5 : 1;
        const buffer = 240;
        const startTime = Math.max(0, (scrollLeft - buffer) / zoomLevel);
        const endTime = Math.min(duration, (scrollLeft + (viewportWidth || 1200) + buffer) / zoomLevel);

        const first = Math.floor(startTime / step) * step;
        const startIndex = Math.round(first / step);
        const endIndex = Math.ceil(endTime / step);

        for (let k = startIndex; k <= endIndex; k++) {
            const t = k * step;
            const position = t * zoomLevel;
            const isMajor = Math.abs(t % majorStep) < 1e-5 || Math.abs((t % majorStep) - majorStep) < 1e-5;
            const isMedium = !isMajor && (Math.abs(t % mediumStep) < 1e-5 || Math.abs((t % mediumStep) - mediumStep) < 1e-5);

            generatedTicks.push(
                <div
                    key={k}
                    className="absolute bottom-0 flex flex-col items-center pointer-events-none"
                    style={{ left: `${position}px`, transform: 'translateX(-50%)' }}
                >
                    {isMajor && (
                        <span className="text-[10px] text-[#94a3b8] font-mono font-medium mb-1 select-none tracking-tight">
                            {zoomLevel >= 120 && t % 1 !== 0
                                ? `${formatTimeShort(Math.floor(t))}:${Math.round((t % 1) * 30).toString().padStart(2, '0')}`
                                : formatTimeShort(t)}
                        </span>
                    )}
                    <div
                        className={`w-px ${isMajor
                                ? 'h-2.5 bg-[#64748b]'
                                : isMedium
                                    ? 'h-1.5 bg-[#475569]/80'
                                    : 'h-1 bg-[#334155]/70'
                            }`}
                    />
                </div>
            );
        }
        return <div className="relative w-full h-full">{generatedTicks}</div>;
    }, [zoomLevel, scrollLeft, viewportWidth, duration]);

    const totalWidth = duration * zoomLevel;

    return (
        <div
            ref={rulerRef}
            data-timeline-ruler="true"
            className="h-8 bg-[#0e1015] border-b border-[#1f242d] relative cursor-pointer overflow-hidden select-none"
            onMouseDown={handleMouseDown}
            style={{ width: `${Math.max(totalWidth, 100)}px` }}
        >
            {ticks}
            {/* Precision NLE Playhead Cap */}
            <div
                id="ruler-playhead"
                className="absolute top-0.5 z-30 transform -translate-x-1/2 pointer-events-none flex flex-col items-center"
                style={{ left: `${currentTime * zoomLevel}px` }}
            >
                <div className="w-3 h-2.5 bg-[#f59e0b] rounded-t-[2px] shadow-sm border border-[#fbbf24]" />
                <div className="w-0 h-0 border-l-[6px] border-r-[6px] border-t-[6px] border-l-transparent border-r-transparent border-t-[#f59e0b]" />
            </div>
        </div>
    );
};

// [FIX] Memoize TimeRuler to prevent rerenders on parent scroll state changes
const MemoTimeRuler = React.memo(TimeRuler);

interface TrackHeaderProps {
    track: Track;
    trackHeight: number;
    onToggleMute: () => void;
    onToggleSolo?: () => void;
    onToggleHide: () => void;
    onToggleLock: () => void;
    onDelete: () => void;
    onRename: (name: string) => void;
    onVolumeChange?: (volume: number) => void;
    isActive?: boolean;
}

const TrackHeader: React.FC<TrackHeaderProps> = ({
    track,
    trackHeight,
    isActive,
    onToggleMute,
    onToggleSolo,
    onToggleHide,
    onToggleLock,
    onDelete,
    onRename,
    onVolumeChange,
}) => {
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
            setEditName(track.name);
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

    const isAudioTrack = track.type === 'music';
    const trackCode = isAudioTrack ? `A${track.orderIndex + 1}` : `V${track.orderIndex + 1}`;
    const isOccupied = track.items.length > 0;
    const trackVolume = isOccupied ? ((track.items[0] as any).volume ?? 1) : 1;

    return (
        <div
            className={`w-52 flex-shrink-0 border-r border-[#1f242d] border-b border-[#181c24] flex items-center justify-between px-2.5 group transition-colors select-none ${isActive
                    ? 'bg-[#182030] border-l-2 border-l-[#3b82f6]'
                    : isOccupied
                        ? 'bg-[#12151c] hover:bg-[#161a23]'
                        : 'bg-[#0e1117]/90 hover:bg-[#131720]'
                } ${track.isHidden ? 'opacity-60' : ''}`}
            style={{ height: trackHeight }}
        >
            {/* Left Track Code Badge + Track Name & Volume */}
            <div className="flex items-center gap-2 flex-1 min-w-0 mr-1">
                <div
                    className={`w-6 h-6 rounded flex items-center justify-center text-[10px] font-mono font-bold shrink-0 border transition-colors ${isAudioTrack
                            ? isOccupied
                                ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35'
                                : 'bg-emerald-500/5 text-emerald-500/50 border-dashed border-emerald-500/25'
                            : isOccupied
                                ? 'bg-blue-500/15 text-blue-400 border-blue-500/35'
                                : 'bg-blue-500/5 text-blue-400/50 border-dashed border-blue-500/25'
                        }`}
                    title={isAudioTrack ? `مسار صوتي (${trackCode})` : `مسار مرئي (${trackCode})`}
                >
                    {trackCode}
                </div>

                <div className="flex flex-col flex-1 min-w-0">
                    {isEditing ? (
                        <input
                            autoFocus
                            className="bg-[#0b0d12] text-white text-xs px-1.5 py-0.5 rounded border border-[#3b82f6] outline-none w-full"
                            value={editName}
                            onChange={e => setEditName(e.target.value)}
                            onBlur={handleSave}
                            onKeyDown={handleKeyDown}
                            onMouseDown={e => e.stopPropagation()}
                        />
                    ) : (
                        <div className="flex items-center gap-1 min-w-0">
                            <span
                                className={`font-medium text-[11px] truncate cursor-text transition-colors ${isOccupied ? 'text-[#e2e8f0] hover:text-white' : 'text-[#8b95a5] hover:text-[#cbd5e1]'
                                    }`}
                                title={`${track.name} (انقر مرتين لإعادة التسمية)`}
                                onDoubleClick={() => setIsEditing(true)}
                            >
                                {track.name}
                            </span>
                            {isOccupied ? (
                                <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-[#1d2330] text-[#cbd5e1] border border-white/5 shrink-0">
                                    {track.items.length}
                                </span>
                            ) : (
                                <span className="text-[8px] px-1 py-0.2 rounded bg-[#151922] text-[#64748b] border border-dashed border-[#252c3b] shrink-0">
                                    فارغ
                                </span>
                            )}
                        </div>
                    )}

                    <div
                        className="flex items-center gap-1 w-full mt-1 opacity-80 group-hover:opacity-100 transition-opacity"
                        onClick={e => e.stopPropagation()}
                        onMouseDown={e => e.stopPropagation()}
                    >
                        <Volume2 size={10} className={trackVolume > 1 ? "text-[#3b82f6] shrink-0" : "text-[#64748b] shrink-0"} />
                        <input
                            type="range"
                            min="0"
                            max="3"
                            step="0.05"
                            value={trackVolume}
                            onChange={(e) => onVolumeChange?.(parseFloat(e.target.value))}
                            className="w-14 h-1 accent-[#3b82f6] cursor-pointer outline-none bg-[#252b38] rounded-lg appearance-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-2 [&::-webkit-slider-thumb]:h-2 [&::-webkit-slider-thumb]:bg-[#cbd5e1] [&::-webkit-slider-thumb]:rounded-full"
                            title={`مستوى صوت المسار: ${Math.round(trackVolume * 100)}% (حتى 300%)`}
                        />
                        <span className={`text-[9px] font-mono shrink-0 ${trackVolume > 1 ? 'text-[#3b82f6] font-bold' : 'text-[#64748b]'}`}>
                            {Math.round(trackVolume * 100)}%
                        </span>
                    </div>
                </div>
            </div>

            {/* Right NLE Track Controls: Mute (M), Solo (S) / Hide (Eye), Lock, Delete */}
            <div className="flex items-center gap-0.5 shrink-0" onMouseDown={e => e.stopPropagation()}>
                {/* Mute Button (M) */}
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        onToggleMute();
                    }}
                    className={`w-5 h-5 rounded text-[10px] font-mono font-bold flex items-center justify-center transition-colors ${track.isMuted
                            ? 'bg-rose-500/25 text-rose-300 border border-rose-500/50'
                            : 'text-[#64748b] hover:text-[#e2e8f0] hover:bg-[#1f2532]'
                        }`}
                    title={track.isMuted ? 'إلغاء كتم المسار (Unmute Track)' : 'كتم صوت المسار (Mute Track) [M]'}
                >
                    M
                </button>

                {/* Solo Button (S) for Audio Tracks OR Visibility (Eye) for Visual Tracks */}
                {isAudioTrack ? (
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            onToggleSolo?.();
                        }}
                        className={`w-5 h-5 rounded text-[10px] font-mono font-bold flex items-center justify-center transition-colors ${track.isSolo
                                ? 'bg-amber-500/25 text-amber-300 border border-amber-500/50'
                                : 'text-[#64748b] hover:text-[#e2e8f0] hover:bg-[#1f2532]'
                            }`}
                        title={track.isSolo ? 'إلغاء العزل المنفرد (Unsolo Track)' : 'عزل المسار منفرداً (Solo Track) [S]'}
                    >
                        S
                    </button>
                ) : (
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            onToggleHide();
                        }}
                        className={`w-5 h-5 rounded flex items-center justify-center transition-colors ${track.isHidden
                                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                : 'text-[#64748b] hover:text-[#e2e8f0] hover:bg-[#1f2532]'
                            }`}
                        title={track.isHidden ? 'إظهار المسار (Show Track)' : 'إخفاء المسار (Hide Track)'}
                    >
                        {track.isHidden ? <EyeOff size={12} /> : <Eye size={12} />}
                    </button>
                )}

                {/* Lock Button */}
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        onToggleLock();
                    }}
                    className={`w-5 h-5 rounded flex items-center justify-center transition-colors ${track.isLocked
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                            : 'text-[#64748b] hover:text-[#e2e8f0] hover:bg-[#1f2532]'
                        }`}
                    title={track.isLocked ? 'إلغاء قفل المسار (Unlock Track)' : 'قفل المسار (Lock Track)'}
                >
                    {track.isLocked ? <Lock size={12} /> : <Unlock size={12} />}
                </button>

                {/* Delete Track Button */}
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        onDelete();
                    }}
                    className="w-5 h-5 rounded hidden group-hover:flex items-center justify-center text-[#64748b] hover:text-rose-400 hover:bg-rose-500/15 transition-all"
                    title="حذف المسار (Delete Track)"
                >
                    <Trash2 size={12} />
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
    onVideoTrackUpdate?: (items: TimelineItem[] | ((prev: TimelineItem[]) => TimelineItem[]), historyData?: any) => void;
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
    onRequestAddLayer?: (trackType?: 'visual' | 'audio') => void;
    onRequestAddAudioLayer?: () => void;
    onLayerReorder?: (fromIndex: number, toIndex: number, trackFamily?: 'visual' | 'audio') => void;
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
    getViewportWidth: () => number;
    scrollToStart: () => void;
}

const Timeline = React.forwardRef<TimelineHandle, TimelineProps>(({
    cards, onCardsUpdate, isBlocksProcessing, onBlockClick,
    onAddBlock, videoTrackItems = [], onVideoTrackUpdate,
    activeBlockId, onActiveMediaChange, onTimeUpdate, onIsPlayingChange, onTrackVolumeChange, masterVolume = 1,
    selectedItemIds = [], onVideoClick, onMultiSelect, onPlaybackRateChange, activeTool,
    onSplit, onSplitAtPlayhead, onToolChange, onDelete, onUndo, onRedo, canUndo, canRedo,
    zoomLevel = 50, manualLayerCount = 1, layers, onLayersChange, onLayerUpdate, onRequestAddLayer, onRequestAddAudioLayer, onLayerReorder,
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
                }, { silent: true });
            }).catch(() => {
                resolvingDurationsRef.current.delete(item.id);
            });
        }

        if (patchById.size > 0) {
            onVideoTrackUpdate(
                prev => prev.map(i => (patchById.has(i.id) ? { ...i, ...patchById.get(i.id)! } : i)),
                { silent: true }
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
        const handleClick = () => {
            setContextMenu(null);
            setIsSidebarAddMenuOpen(false);
        };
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
    const [waveformStyle, setWaveformStyle] = useState<'bars' | 'smooth' | 'cyber'>('bars');
    const [trackHeightPreset, setTrackHeightPreset] = useState<TrackHeightPreset>('default');
    const [mutedTrackIds, setMutedTrackIds] = useState<Set<string>>(new Set());
    const [soloTrackIds, setSoloTrackIds] = useState<Set<string>>(new Set());
    const trackHeight = TRACK_HEIGHT_MAP[trackHeightPreset] || DEFAULT_TRACK_HEIGHT;

    useEffect(() => {
        if (typeof window !== 'undefined') {
            const saved = localStorage.getItem('muejam_waveform_style') as any;
            if (saved && (saved === 'bars' || saved === 'smooth' || saved === 'cyber')) {
                setWaveformStyle(saved);
            }
            const savedHeight = localStorage.getItem('muejam_track_height') as TrackHeightPreset | null;
            if (savedHeight && (savedHeight === 'compact' || savedHeight === 'default' || savedHeight === 'large')) {
                setTrackHeightPreset(savedHeight);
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
            if (item.type === 'scene' || item.type === 'video' || item.type === 'image' || item.type === 'text' || item.type === 'subtitle') {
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

    // Tracks configuration using canonical layerId first, with layerIndex fallback
    const tracks: Track[] = useMemo(() => {
        const visualItems = videoTrackItems.filter(i =>
            i.type === 'image' || i.type === 'scene' || i.type === 'video' || i.type === 'text' || i.type === 'subtitle'
        );

        const visualLayers = (layers?.filter(l => l.type !== 'audio') || [])
            .slice()
            .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

        const visualLayerIdToIndex = new Map<string, number>();
        const visualOrderToIndex = new Map<number, number>();
        visualLayers.forEach((l, idx) => {
            visualLayerIdToIndex.set(l.id, idx);
            if (typeof l.order === 'number') {
                visualOrderToIndex.set(l.order, idx);
            }
        });

        const visualByLayer = new Map<number, TimelineItem[]>();
        for (const item of visualItems) {
            let resolvedIndex: number;
            if (item.layerId && visualLayerIdToIndex.has(item.layerId)) {
                resolvedIndex = visualLayerIdToIndex.get(item.layerId)!;
            } else if (typeof item.layerIndex === 'number' && visualOrderToIndex.has(item.layerIndex)) {
                resolvedIndex = visualOrderToIndex.get(item.layerIndex)!;
            } else {
                resolvedIndex = item.layerIndex ?? 0;
            }
            if (!visualByLayer.has(resolvedIndex)) visualByLayer.set(resolvedIndex, []);
            visualByLayer.get(resolvedIndex)!.push(item);
        }

        const maxResolvedVisualLayer = visualByLayer.size > 0
            ? Math.max(...Array.from(visualByLayer.keys()))
            : -1;
        const layerCount = Math.max(maxResolvedVisualLayer + 1, visualLayers.length, 1);

        const audioItems = videoTrackItems.filter(i =>
            i.type === 'music' || i.type === 'audio' || i.type === 'voice' || i.type === 'sfx'
        );
        const audioLayers = (layers?.filter(l => l.type === 'audio') || [])
            .slice()
            .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

        const audioLayerIdToIndex = new Map<string, number>();
        audioLayers.forEach((l, idx) => {
            audioLayerIdToIndex.set(l.id, idx);
        });

        const rawAudioByLayer = new Map<number, TimelineItem[]>();
        for (const item of audioItems) {
            let resolvedIndex: number;
            if (item.layerId && audioLayerIdToIndex.has(item.layerId)) {
                resolvedIndex = audioLayerIdToIndex.get(item.layerId)!;
            } else if (audioLayers.length === 1 && (item.layerIndex ?? 0) > 0) {
                // Heal legacy audio items whose layerIndex was inflated by visual layer order
                resolvedIndex = 0;
            } else {
                resolvedIndex = item.layerIndex ?? 0;
            }
            if (!rawAudioByLayer.has(resolvedIndex)) rawAudioByLayer.set(resolvedIndex, []);
            rawAudioByLayer.get(resolvedIndex)!.push(item);
        }

        // If audioLayers isn't populated yet, compact sparse indices so 1 clip never creates 2 audio tracks
        const audioByLayer = new Map<number, TimelineItem[]>();
        if (audioLayers.length === 0 && rawAudioByLayer.size > 0) {
            const sortedKeys = Array.from(rawAudioByLayer.keys()).sort((a, b) => a - b);
            sortedKeys.forEach((k, compactIdx) => {
                audioByLayer.set(compactIdx, rawAudioByLayer.get(k)!);
            });
        } else {
            rawAudioByLayer.forEach((items, k) => audioByLayer.set(k, items));
        }

        const maxResolvedAudioLayer = audioByLayer.size > 0
            ? Math.max(...Array.from(audioByLayer.keys()))
            : -1;
        const audioLayerCount = Math.max(
            maxResolvedAudioLayer + 1,
            audioLayers.length
        );

        const videoTracks: Track[] = [];
        for (let i = 0; i < layerCount; i++) {
            const layer = visualLayers[i] || visualLayers.find(l => l.order === i);
            const trackId = `t-video-${i}`;
            const itemsForTrack = (visualByLayer.get(i) ?? [])
                .slice()
                .sort((a, b) => a.start - b.start);
            const isMuted = Boolean(
                layer?.isMuted ||
                mutedTrackIds.has(trackId) ||
                (itemsForTrack.length > 0 && itemsForTrack.every(it => it.isMuted))
            );
            videoTracks.push({
                id: trackId,
                layerId: layer?.id,
                orderIndex: i,
                type: 'video' as TrackType,
                name: layer?.name || `Video ${i + 1}`,
                isMuted,
                isSolo: soloTrackIds.has(trackId),
                isLocked: layer?.isLocked,
                isHidden: layer ? !layer.isVisible : false,
                items: itemsForTrack
            });
        }

        const musicTracks: Track[] = [];
        for (let i = 0; i < audioLayerCount; i++) {
            const audioLayer = audioLayers[i];
            const trackId = `t-music-${i}`;
            const itemsForTrack = (audioByLayer.get(i) ?? [])
                .slice()
                .sort((a, b) => a.start - b.start);
            const isMuted = Boolean(
                audioLayer?.isMuted ||
                mutedTrackIds.has(trackId) ||
                (itemsForTrack.length > 0 && itemsForTrack.every(it => it.isMuted))
            );
            // Fix legacy "Audio 2" misnaming when it is the first and only audio track
            const rawName = audioLayer?.name;
            const cleanAudioName =
                rawName && !(i === 0 && audioLayerCount === 1 && /^Audio [2-9]\d*$/.test(rawName))
                    ? rawName
                    : `Audio ${i + 1}`;

            musicTracks.push({
                id: trackId,
                layerId: audioLayer?.id,
                orderIndex: i,
                type: 'music',
                name: cleanAudioName,
                isMuted,
                isSolo: soloTrackIds.has(trackId),
                isLocked: audioLayer?.isLocked,
                isHidden: audioLayer ? !audioLayer.isVisible : false,
                items: itemsForTrack
            });
        }

        return [
            ...videoTracks,
            ...musicTracks
        ];
    }, [videoTrackItems, layers, mutedTrackIds, soloTrackIds]);

    const handleCloseGapsOnTrack = useCallback((trackId: string) => {
        if (!onVideoTrackUpdate) return;
        const targetTrack = tracks.find(t => t.id === trackId);
        if (!targetTrack) return;
        if (targetTrack.isLocked) {
            toast.error('لا يمكن إغلاق المسافات في مسار مقفل (Track is locked)');
            return;
        }

        const trackItems = targetTrack.items;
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
    }, [tracks, videoTrackItems, onVideoTrackUpdate]);

    const boundariesWithTransitions = useMemo(() => {
        const boundaries = findEligibleBoundaries(videoTrackItems);
        return boundaries.filter(b => !!b.existingTransition);
    }, [videoTrackItems]);

    const transitionsByTrack = useMemo(() => {
        const visualLayers = (layers?.filter(l => l.type !== 'audio') || [])
            .slice()
            .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        const visualLayerIdToIndex = new Map<string, number>();
        const visualOrderToIndex = new Map<number, number>();
        visualLayers.forEach((l, idx) => {
            visualLayerIdToIndex.set(l.id, idx);
            if (typeof l.order === 'number') {
                visualOrderToIndex.set(l.order, idx);
            }
        });

        const itemById = new Map(videoTrackItems.map((it) => [it.id, it]));
        const map = new Map<string, TimelineBoundary[]>();
        boundariesWithTransitions.forEach(b => {
            const refItem = itemById.get(b.fromClip?.id) || itemById.get(b.toClip?.id);
            let resolvedIdx: number;
            if (refItem?.layerId && visualLayerIdToIndex.has(refItem.layerId)) {
                resolvedIdx = visualLayerIdToIndex.get(refItem.layerId)!;
            } else if (visualOrderToIndex.has(b.layerIndex)) {
                resolvedIdx = visualOrderToIndex.get(b.layerIndex)!;
            } else {
                resolvedIdx = b.layerIndex;
            }
            const trackId = `t-video-${resolvedIdx}`;
            if (!map.has(trackId)) map.set(trackId, []);
            map.get(trackId)!.push(b);
        });
        return map;
    }, [boundariesWithTransitions, layers, videoTrackItems]);

    // --- Ripple Close Gap Helpers (keeps video, audio, and captions synced) ---
    const isItemOnLockedLayer = useCallback((item: TimelineItem): boolean => {
        if (!item.layerId || !layers) return false;
        const l = layers.find(layer => layer.id === item.layerId);
        return Boolean(l?.isLocked);
    }, [layers]);

    const gapsByTrack = useMemo(() => {
        const map = new Map<string, Array<{ id: string; start: number; end: number; duration: number }>>();
        tracks.forEach(track => {
            if (track.type === 'music' || track.isLocked) return;
            const sorted = [...track.items].sort((a, b) => (a.start ?? 0) - (b.start ?? 0));
            const gaps: Array<{ id: string; start: number; end: number; duration: number }> = [];
            let cursorEnd = 0;
            sorted.forEach((item, idx) => {
                const start = item.start ?? 0;
                const dur = Number.isFinite(item.duration) && item.duration > 0 ? item.duration : 0;
                if (idx > 0 && start - cursorEnd >= 0.2) {
                    gaps.push({
                        id: `${track.id}-gap-${cursorEnd.toFixed(2)}-${start.toFixed(2)}`,
                        start: cursorEnd,
                        end: start,
                        duration: start - cursorEnd,
                    });
                }
                if (start + dur > cursorEnd) cursorEnd = start + dur;
            });
            if (gaps.length > 0) map.set(track.id, gaps);
        });
        return map;
    }, [tracks]);

    const totalDetectedGaps = useMemo(() => {
        let count = 0;
        gapsByTrack.forEach(list => { count += list.length; });
        return count;
    }, [gapsByTrack]);

    const handleCloseSingleGap = useCallback((gapStart: number, gapEnd: number) => {
        const shift = gapEnd - gapStart;
        if (!onVideoTrackUpdate || shift < 0.05) return;
        const before = { videoTrackItems };
        onVideoTrackUpdate(
            prev => prev.map(item => {
                if (isItemOnLockedLayer(item)) return item;
                if ((item.start ?? 0) >= gapEnd - 0.05) {
                    return {
                        ...item,
                        start: Math.max(0, Number(((item.start ?? 0) - shift).toFixed(3))),
                    };
                }
                return item;
            }),
            { action: 'CLOSE_GAP', before }
        );
        toast.success(`تم قفل الفراغ (-${shift.toFixed(1)}s) ونقل كل العناصر المتزامنة`);
    }, [onVideoTrackUpdate, videoTrackItems, isItemOnLockedLayer]);

    const handleCloseAllGaps = useCallback(() => {
        if (!onVideoTrackUpdate || totalDetectedGaps === 0) return;
        // Pick the visual track with the most clips (primary timeline track)
        const visualTracksWithGaps = tracks
            .filter(t => t.type !== 'music' && !t.isLocked && (gapsByTrack.get(t.id)?.length || 0) > 0)
            .sort((a, b) => b.items.length - a.items.length);
        const targetTrack = visualTracksWithGaps[0];
        if (!targetTrack) return;
        const gaps = (gapsByTrack.get(targetTrack.id) || []).slice().sort((a, b) => a.start - b.start);
        if (gaps.length === 0) return;

        const before = { videoTrackItems };
        const totalShifted = gaps.reduce((acc, g) => acc + g.duration, 0);

        onVideoTrackUpdate(
            prev => prev.map(item => {
                if (isItemOnLockedLayer(item)) return item;
                const itemStart = item.start ?? 0;
                let cumulativeShift = 0;
                for (const g of gaps) {
                    if (itemStart >= g.end - 0.05) {
                        cumulativeShift += g.duration;
                    }
                }
                if (cumulativeShift <= 0) return item;
                return {
                    ...item,
                    start: Math.max(0, Number((itemStart - cumulativeShift).toFixed(3))),
                };
            }),
            { action: 'CLOSE_ALL_GAPS', before }
        );
        toast.success(`تم ضم ${gaps.length} فراغ (-${totalShifted.toFixed(1)}s) ونقل كل المقاطع والكابشن معاً`);
    }, [onVideoTrackUpdate, totalDetectedGaps, tracks, gapsByTrack, videoTrackItems, isItemOnLockedLayer]);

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
            const localMediaId = uuidv4();

            // Local-first: persist file blob in browser IndexedDB instead of auto-uploading to Wasabi S3.
            // Users can upload any asset to Cloud later from the Uploads panel.
            const persistLocalDrop = () => {
                const projectId = document.location.pathname.split('/').pop()?.split('?')[0] || 'temp';
                saveLocalMedia(
                    {
                        id: localMediaId,
                        projectId,
                        name: file.name,
                        type: file.type || type,
                        size: file.size,
                        created_at: new Date().toISOString(),
                        blob: file,
                    },
                    { preferredUrl: url }
                ).catch((err) => {
                    console.error('[Timeline] Failed to persist local media:', err);
                    toast.error(`تعذر حفظ "${file.name}" محلياً في المتصفح`);
                });
            };

            const sortedVisualLayers = (layers?.filter(l => l.type !== 'audio') || [])
                .slice()
                .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
            const sortedAudioLayers = (layers?.filter(l => l.type === 'audio') || [])
                .slice()
                .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

            if (type === 'audio') {
                if (onVideoTrackUpdate) {
                    const EPSILON = 0.005;
                    const estDur = 10;
                    const audioItems = videoTrackItems.filter(i =>
                        i.type === 'music' || i.type === 'voice' || i.type === 'audio' || i.type === 'sfx'
                    );

                    const hasAudioOverlap = (aIdx: number, layerId?: string) =>
                        audioItems.some(it => {
                            const onTrack = layerId && it.layerId ? it.layerId === layerId : (it.layerIndex ?? 0) === aIdx;
                            if (!onTrack) return false;
                            return dropTime < (it.start + (it.duration || 0.1) - EPSILON) &&
                                (dropTime + estDur) > (it.start + EPSILON);
                        });

                    let resolvedAudioIdx = 0;
                    let resolvedAudioLayerId: string | undefined;

                    if (trackId?.startsWith('t-music-')) {
                        const reqIdx = parseInt(trackId.replace('t-music-', ''), 10);
                        const reqLayer = sortedAudioLayers[reqIdx];
                        if (!reqLayer?.isLocked && !hasAudioOverlap(reqIdx, reqLayer?.id)) {
                            resolvedAudioIdx = reqIdx;
                            resolvedAudioLayerId = reqLayer?.id;
                        }
                    }

                    if (!resolvedAudioLayerId) {
                        for (let aIdx = 0; aIdx < sortedAudioLayers.length; aIdx++) {
                            const candidate = sortedAudioLayers[aIdx];
                            if (candidate.isLocked) continue;
                            if (!hasAudioOverlap(aIdx, candidate.id)) {
                                resolvedAudioIdx = aIdx;
                                resolvedAudioLayerId = candidate.id;
                                break;
                            }
                        }
                    }

                    let nextLayersForAudioDrop: TimelineLayer[] | undefined;
                    if (!resolvedAudioLayerId) {
                        resolvedAudioIdx = sortedAudioLayers.length;
                        resolvedAudioLayerId = `audio-layer-${resolvedAudioIdx}-${uuidv4().slice(0, 8)}`;
                        nextLayersForAudioDrop = [
                            ...(layers || []),
                            {
                                id: resolvedAudioLayerId,
                                name: `Audio ${resolvedAudioIdx + 1}`,
                                order: resolvedAudioIdx,
                                isVisible: true,
                                isLocked: false,
                                type: 'audio',
                                clips: [],
                            },
                        ];
                        onLayersChange?.(nextLayersForAudioDrop);
                    }

                    const newItem: TimelineItem = {
                        id: uuidv4(),
                        start: dropTime,
                        duration: estDur,
                        type: 'music',
                        audioUrl: url,
                        url: url,
                        content: file.name,
                        volume: 1,
                        layerIndex: resolvedAudioIdx,
                        layerId: resolvedAudioLayerId,
                        localMediaId,
                        storageMode: 'local',
                        uploadStatus: 'local',
                        isDurationResolved: false,
                        sourceDuration: 0
                    };
                    onVideoTrackUpdate(
                        prev => [...prev, newItem],
                        { action: 'ADD_ITEMS', nextLayers: nextLayersForAudioDrop }
                    );
                    if (onItemAdded) onItemAdded(newItem.id);
                    getDurationCached(url, 'audio').then(d => {
                        onVideoTrackUpdate(
                            prev => prev.map(i =>
                                i.id === newItem.id
                                    ? {
                                        ...i,
                                        duration: !i.isDurationResolved ? d : i.duration,
                                        sourceDuration: d,
                                        isDurationResolved: true,
                                    }
                                    : i
                            ),
                            { silent: true }
                        );
                    });
                    persistLocalDrop();
                    if (trackId?.startsWith('t-video-')) {
                        toast.success(`تم توجيه الملف الصوتي محلياً إلى المسار الصوتي A${resolvedAudioIdx + 1}`);
                    } else {
                        toast.success('تمت إضافة الملف الصوتي وجارٍ الرفع...');
                    }
                }
            } else {
                // Visual file (video / image) — NEVER convert video/image into audio when dropped over an audio track
                if (onVideoTrackUpdate) {
                    const EPSILON = 0.005;
                    const estDur = type === 'video' ? 10 : 5;
                    const visualItems = videoTrackItems.filter(i =>
                        i.type === 'video' || i.type === 'image' || i.type === 'scene'
                    );

                    const hasVisualOverlap = (vIdx: number, layerId?: string) =>
                        visualItems.some(it => {
                            const onTrack = layerId && it.layerId ? it.layerId === layerId : (it.layerIndex ?? 0) === vIdx;
                            if (!onTrack) return false;
                            return dropTime < (it.start + (it.duration || 0.1) - EPSILON) &&
                                (dropTime + estDur) > (it.start + EPSILON);
                        });

                    let targetLayer = 0;
                    let targetLayerId: string | undefined;
                    let foundSlot = false;

                    if (trackId && trackId.startsWith('t-video-')) {
                        const reqIdx = parseInt(trackId.replace('t-video-', ''), 10);
                        const reqLayer = sortedVisualLayers[reqIdx] || sortedVisualLayers.find(l => l.order === reqIdx);
                        if (!reqLayer?.isLocked && !hasVisualOverlap(reqIdx, reqLayer?.id)) {
                            targetLayer = reqIdx;
                            targetLayerId = reqLayer?.id;
                            foundSlot = true;
                        }
                    }

                    if (!foundSlot) {
                        for (let vIdx = 0; vIdx < sortedVisualLayers.length; vIdx++) {
                            const candidate = sortedVisualLayers[vIdx];
                            if (candidate.isLocked) continue;
                            if (!hasVisualOverlap(vIdx, candidate.id)) {
                                targetLayer = vIdx;
                                targetLayerId = candidate.id;
                                foundSlot = true;
                                break;
                            }
                        }
                    }

                    let nextLayersForVisualDrop: TimelineLayer[] | undefined;
                    if (!foundSlot) {
                        if (sortedVisualLayers.length === 0 && !hasVisualOverlap(0, undefined)) {
                            targetLayer = 0;
                            targetLayerId = `visual-layer-0-${uuidv4().slice(0, 8)}`;
                            nextLayersForVisualDrop = [
                                ...(layers || []),
                                {
                                    id: targetLayerId,
                                    name: 'Video 1',
                                    order: 0,
                                    isVisible: true,
                                    isLocked: false,
                                    type: 'visual',
                                    clips: [],
                                },
                            ];
                            onLayersChange?.(nextLayersForVisualDrop);
                        } else {
                            targetLayer = Math.max(sortedVisualLayers.length, 1);
                            targetLayerId = `visual-layer-${targetLayer}-${uuidv4().slice(0, 8)}`;
                            nextLayersForVisualDrop = [
                                ...(layers || []),
                                {
                                    id: targetLayerId,
                                    name: `Video ${targetLayer + 1}`,
                                    order: targetLayer,
                                    isVisible: true,
                                    isLocked: false,
                                    type: 'visual',
                                    clips: [],
                                },
                            ];
                            onLayersChange?.(nextLayersForVisualDrop);
                        }
                    }

                    const newItem: TimelineItem = {
                        id: uuidv4(),
                        start: dropTime,
                        duration: estDur,
                        type: type as 'video' | 'image',
                        content: file.name || url,
                        url: url,
                        fit: 'cover',
                        transform: {
                            x: 50,
                            y: 50,
                            scale: 1,
                            rotation: 0,
                        },
                        layerIndex: targetLayer,
                        layerId: targetLayerId,
                        localMediaId,
                        storageMode: 'local',
                        uploadStatus: 'local',
                        audioUrl: type === 'video' ? url : undefined,
                        volume: 1,
                        isDurationResolved: type === 'image'
                    };
                    onVideoTrackUpdate(
                        prev => [...prev, newItem],
                        { action: 'ADD_ITEMS', nextLayers: nextLayersForVisualDrop }
                    );
                    if (onItemAdded) onItemAdded(newItem.id);
                    if (type === 'video') {
                        getDurationCached(url, 'video').then(d => {
                            onVideoTrackUpdate(
                                prev => prev.map(i =>
                                    i.id === newItem.id
                                        ? {
                                            ...i,
                                            duration: !i.isDurationResolved ? d : i.duration,
                                            sourceDuration: d,
                                            isDurationResolved: true,
                                        }
                                        : i
                                ),
                                { silent: true }
                            );
                        });
                    }
                    persistLocalDrop();
                    if (trackType === 'music' || trackId?.startsWith('t-music-')) {
                        toast.success(`تم وضع الملف المرئي محلياً في المسار المرئي المتوافق (V${targetLayer + 1})`);
                    } else {
                        toast.success('تمت الإضافة محلياً — التعديلات تُحفظ، ويمكنك رفعه للسحابة من قائمة الرفوعات');
                    }
                }
            }
            return;
        }

        if (process.env.NODE_ENV !== 'production') {
            console.log('[Timeline] handleDrop dataStr:', dataStr);
        }

        setDragTargetIndex(null);

        if (!dataStr) {
            console.warn('[Timeline] No JSON/Text data in drop');
            return;
        }

        let data: any = {};
        try {
            data = JSON.parse(dataStr);
            if (data.payload) data = { ...data, ...data.payload };
            if (process.env.NODE_ENV !== 'production') {
                console.log('[Timeline] Parsed drop data:', data);
            }
        } catch (err) {
            console.error('Failed to parse drop data', err);
            return;
        }

        // [SEC-002] Sanitize URL fields from external drag-drop payloads
        const sanitizeExternalUrl = (url: unknown): string => {
            if (typeof url !== 'string' || !url) return '';
            if (url.startsWith('/')) return url;
            try {
                const { protocol } = new URL(url);
                if (!['http:', 'https:', 'blob:'].includes(protocol)) return '';
                return url;
            } catch {
                return '';
            }
        };
        if (data.url) data.url = sanitizeExternalUrl(data.url);
        if (data.name && typeof data.name === 'string') data.name = data.name.slice(0, 200);

        const sortedVisualLayers = (layers?.filter(l => l.type !== 'audio') || [])
            .slice()
            .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        const sortedAudioLayers = (layers?.filter(l => l.type === 'audio') || [])
            .slice()
            .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

        // --- 0. HANDLE TRANSITION DRAG & DROP ONTO ANY CUT BOUNDARY ---
        if (data.type === 'transition' || data.action === 'add-transition') {
            TransitionRegistry.initialize();
            const template = TransitionRegistry.get(data.transitionId);
            if (!template) {
                toast.error('الانتقال غير معروف');
                return;
            }
            const boundaries = findEligibleBoundaries(videoTrackItems);
            if (boundaries.length === 0) {
                toast.error('لا توجد نقاط قطع (Cuts) متجاورة على المسارات المرئية');
                return;
            }
            // Prefer boundaries on the dropped visual track, falling back to any visual track
            const hoveredLayer =
                trackId?.startsWith('t-video-')
                    ? (layers?.filter(l => l.type !== 'audio') || []).sort((a, b) => (a.order ?? 0) - (b.order ?? 0))[parseInt(trackId.replace('t-video-', ''), 10)]
                    : undefined;
            const sameTrackBoundaries = hoveredLayer
                ? boundaries.filter(b => {
                    const fromItem = videoTrackItems.find(it => it.id === b.fromClip.id);
                    const toItem = videoTrackItems.find(it => it.id === b.toClip.id);
                    return fromItem?.layerId === hoveredLayer.id || toItem?.layerId === hoveredLayer.id;
                })
                : [];
            const candidates = sameTrackBoundaries.length > 0 ? sameTrackBoundaries : boundaries;
            const dropAtTime = Math.max(0, dropTime);
            let nearest = candidates[0];
            let minDiff = Math.abs(nearest.boundaryTime - dropAtTime);
            for (const b of candidates) {
                const diff = Math.abs(b.boundaryTime - dropAtTime);
                if (diff < minDiff) {
                    minDiff = diff;
                    nearest = b;
                }
            }
            try {
                const before = { videoTrackItems };
                const { updatedItems, transitionData } = applyTransitionToBoundary(
                    videoTrackItems,
                    nearest.id,
                    template,
                    typeof data.duration === 'number' ? data.duration : template.duration,
                    data.parameters || template.defaultParameters || {},
                    data.direction || template.supportedDirections?.[0] || 'left'
                );
                onVideoTrackUpdate?.(updatedItems, { action: 'APPLY_TRANSITION', before });
                setSelectedTransitionId(nearest.id);
                toast.success(`تم تطبيق "${template.name}" (${transitionData.duration.toFixed(2)}s) عند الثانية ${nearest.boundaryTime.toFixed(1)}s`);
            } catch (err: any) {
                toast.error(err?.message || 'تعذر تطبيق الانتقال على نقطة القطع هذه');
            }
            return;
        }

        // --- 0b. HANDLE MOTION GRAPHICS TEMPLATE DRAG & DROP ---
        if (data.action === 'add-motion' && data.templateId) {
            const tmpl = BUILTIN_MOTION_TEMPLATES.find((t) => t.id === data.templateId);
            if (!tmpl) {
                toast.error('قالب الموشن غير موجود');
                return;
            }
            const docCopy = JSON.parse(JSON.stringify(tmpl.defaultDoc));
            docCopy.id = uuidv4();
            const dur = docCopy.duration || tmpl.duration || 5;
            const dropAtTime = Math.max(0, Math.min(MAX_TIMELINE_DURATION - dur, dropTime));
            const visualList = (layers?.filter(l => l.type !== 'audio') || []).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
            const requestedIdx = trackId?.startsWith('t-video-') ? parseInt(trackId.replace('t-video-', ''), 10) : 0;
            const preferredLayer = visualList[requestedIdx] || visualList[0];

            const newMotionItem: TimelineItem = {
                id: uuidv4(),
                type: 'scene',
                start: dropAtTime,
                duration: dur,
                content: docCopy.name || tmpl.name,
                motionGraphics: docCopy,
                visible: true,
                layerId: preferredLayer?.id,
                layerIndex: preferredLayer?.order ?? requestedIdx,
                transform: {
                    x: (docCopy.width || 1920) / 2,
                    y: (docCopy.height || 1080) / 2,
                    scale: 1,
                    rotation: 0,
                },
            };

            const currentLayers = layers || [];
            const placement = placeClipsWithoutCollision(
                [newMotionItem],
                videoTrackItems,
                currentLayers,
                manualLayerCount
            );
            const layersChanged = placement.nextLayers.length !== currentLayers.length;
            if (layersChanged) {
                onLayersChange?.(placement.nextLayers);
            }
            const before = { videoTrackItems, layers };
            onVideoTrackUpdate?.(prev => [...prev, ...placement.placedItems], {
                action: 'ADD_ITEMS',
                before,
                nextLayers: layersChanged ? placement.nextLayers : undefined,
                nextLayerCount: layersChanged ? placement.nextLayerCount : undefined,
            });
            if (placement.placedItems[0] && onItemAdded) {
                onItemAdded(placement.placedItems[0].id);
            }
            toast.success(`تم إضافة مشهد "${tmpl.name}" عند الثانية ${dropAtTime.toFixed(1)}s`);
            return;
        }

        // --- 1. HANDLE ADD ACTION (Unified) ---
        const isInternalMove = data.type === 'move-video' || data.type === 'reorder';
        if (!isInternalMove && isAddOperation(data)) {
            const isVideo = data.type === 'video' || data.type?.startsWith('video/');
            const isImage = data.type === 'image' || data.type?.startsWith('image/');
            const isAudio = data.type === 'audio' || data.type?.startsWith('audio/') || data.type === 'voice' || data.type === 'music' || data.type === 'sfx';
            const isScene = data.type === 'scene';
            const dropAt = Math.max(0, dropTime);

            const cachedDur = data.url ? durationCacheRef.current.get(normalizeCacheKey(data.url)) : undefined;
            const resolvedDataDur =
                typeof data.duration === 'number' && Number.isFinite(data.duration) && data.duration > 0
                    ? data.duration
                    : cachedDur && Number.isFinite(cachedDur) && cachedDur > 0 && cachedDur < 36000
                        ? cachedDur
                        : undefined;

            let estimatedDuration = 5;
            if (isVideo) estimatedDuration = resolvedDataDur ?? 10;
            else if (isImage || isScene) estimatedDuration = resolvedDataDur ?? 5;
            else if (isAudio) estimatedDuration = resolvedDataDur ?? 10;

            if (dropAt + estimatedDuration > MAX_TIMELINE_DURATION) {
                toast.error(`Cannot place item beyond ${MAX_TIMELINE_DURATION} seconds.`);
                return;
            }

            // Visual add (routes to a compatible non-colliding visual track even if dropped on an audio track)
            if ((isVideo || isImage || isScene) && onVideoTrackUpdate) {
                const EPSILON = 0.005;
                const normalizedType: TimelineItem['type'] =
                    isScene ? 'scene' : (isVideo ? 'video' : 'image');

                const initialVisualDur = estimatedDuration;
                const hasKnownVisualDur = Boolean(resolvedDataDur) || isImage;

                const visualItems = videoTrackItems.filter(it =>
                    it.type === 'video' || it.type === 'scene' || it.type === 'image' || it.type === 'text' || it.type === 'subtitle'
                );
                const hasVisualOverlap = (vIdx: number, layerId?: string) =>
                    visualItems.some(it => {
                        const onTrack = layerId && it.layerId ? it.layerId === layerId : (it.layerIndex ?? 0) === vIdx;
                        if (!onTrack) return false;
                        return dropAt < (it.start + (it.duration || 0.1) - EPSILON) &&
                            (dropAt + initialVisualDur) > (it.start + EPSILON);
                    });

                let targetLayer = 0;
                let targetLayerId: string | undefined;
                let resolvedVisualSlot = false;

                if (trackId?.startsWith('t-video-')) {
                    const reqIdx = parseInt(trackId.replace('t-video-', ''), 10);
                    const reqLayer = sortedVisualLayers[reqIdx] || sortedVisualLayers.find(l => l.order === reqIdx);
                    if (!reqLayer?.isLocked && !hasVisualOverlap(reqIdx, reqLayer?.id)) {
                        targetLayer = reqIdx;
                        targetLayerId = reqLayer?.id;
                        resolvedVisualSlot = true;
                    }
                }

                if (!resolvedVisualSlot) {
                    for (let vIdx = 0; vIdx < sortedVisualLayers.length; vIdx++) {
                        const candidate = sortedVisualLayers[vIdx];
                        if (candidate.isLocked) continue;
                        if (!hasVisualOverlap(vIdx, candidate.id)) {
                            targetLayer = vIdx;
                            targetLayerId = candidate.id;
                            resolvedVisualSlot = true;
                            break;
                        }
                    }
                }

                let nextLayersForVisualAdd: TimelineLayer[] | undefined;
                if (!resolvedVisualSlot) {
                    if (sortedVisualLayers.length === 0 && !hasVisualOverlap(0, undefined)) {
                        targetLayer = 0;
                        targetLayerId = `visual-layer-0-${uuidv4().slice(0, 8)}`;
                        nextLayersForVisualAdd = [
                            ...(layers || []),
                            {
                                id: targetLayerId,
                                name: 'Video 1',
                                order: 0,
                                isVisible: true,
                                isLocked: false,
                                type: 'visual',
                                clips: [],
                            },
                        ];
                        onLayersChange?.(nextLayersForVisualAdd);
                    } else {
                        targetLayer = Math.max(sortedVisualLayers.length, 1);
                        targetLayerId = `visual-layer-${targetLayer}-${uuidv4().slice(0, 8)}`;
                        nextLayersForVisualAdd = [
                            ...(layers || []),
                            {
                                id: targetLayerId,
                                name: `Video ${targetLayer + 1}`,
                                order: targetLayer,
                                isVisible: true,
                                isLocked: false,
                                type: 'visual',
                                clips: [],
                            },
                        ];
                        onLayersChange?.(nextLayersForVisualAdd);
                    }
                }

                const initialFit: 'cover' | 'contain' = isVideo ? 'cover' : 'contain';

                const newItem: TimelineItem = {
                    id: uuidv4(),
                    start: dropAt,
                    duration: initialVisualDur,
                    type: normalizedType,
                    layerIndex: targetLayer,
                    layerId: targetLayerId,
                    mediaStartOffset: 0,
                    isDurationResolved: hasKnownVisualDur,
                    sourceDuration: isVideo ? initialVisualDur : 0,
                    url: data.url,
                    audioUrl: isVideo ? data.url : undefined,
                    volume: isVideo ? 1 : undefined,
                    content: data.name || data.url || 'New Item',
                    fit: initialFit,
                    opacity: 1,
                    visible: true,
                    transform: {
                        scale: 1,
                        x: 50,
                        y: 50,
                        rotation: 0,
                        fit: initialFit,
                    },
                };

                const before = { videoTrackItems };
                onVideoTrackUpdate(
                    prev => [
                        ...prev,
                        {
                            ...newItem,
                            fit: newItem.fit ?? initialFit,
                            layerIndex: targetLayer,
                        }
                    ],
                    { action: 'ADD_ITEMS', before, nextLayers: nextLayersForVisualAdd }
                );

                if (onItemAdded) onItemAdded(newItem.id);
                if (trackId?.startsWith('t-music-')) {
                    toast('تم وضع العنصر المرئي في المسار المرئي المتوافق (V' + (targetLayer + 1) + ')', { icon: '🎬' });
                }

                if (data.url && (normalizedType === 'video' || normalizedType === 'scene')) {
                    getDurationCached(data.url, 'video').then(dur => {
                        onVideoTrackUpdate(
                            prev => prev.map(i =>
                                i.id === newItem.id
                                    ? {
                                        ...i,
                                        duration: !i.isDurationResolved ? dur : i.duration,
                                        sourceDuration: dur,
                                        isDurationResolved: true,
                                    }
                                    : i
                            ),
                            { silent: true }
                        );
                    });
                }
            } // Close Visual Add Block

            // Audio add -> compatible non-colliding audio track (Auto-routes cleanly if dropped on visual track)
            if (isAudio && onVideoTrackUpdate) {
                const EPSILON = 0.005;
                const soundName = data.name || (data.url ? decodeURIComponent(data.url.split('/').pop()?.split('?')[0] || '') : 'Audio') || 'Audio';
                const audioDur = resolvedDataDur ?? (estimatedDuration || 5);
                const soundType: TimelineItem['type'] =
                    data.type === 'voice' ? 'voice' : (data.type === 'sfx' ? 'sfx' : (data.type === 'audio' ? 'audio' : 'music'));

                const audioItems = videoTrackItems.filter(it =>
                    it.type === 'music' || it.type === 'voice' || it.type === 'audio' || it.type === 'sfx'
                );
                const hasAudioOverlap = (aIdx: number, layerId?: string) =>
                    audioItems.some(it => {
                        const onTrack = layerId && it.layerId ? it.layerId === layerId : (it.layerIndex ?? 0) === aIdx;
                        if (!onTrack) return false;
                        return dropAt < (it.start + (it.duration || 0.1) - EPSILON) &&
                            (dropAt + audioDur) > (it.start + EPSILON);
                    });

                let safeAudioLayer = 0;
                let safeAudioLayerId: string | undefined;
                let foundAudioSlot = false;

                if (trackId?.startsWith('t-music-')) {
                    const reqIdx = parseInt(trackId.replace('t-music-', ''), 10);
                    const reqLayer = sortedAudioLayers[reqIdx];
                    if (!reqLayer?.isLocked && !hasAudioOverlap(reqIdx, reqLayer?.id)) {
                        safeAudioLayer = reqIdx;
                        safeAudioLayerId = reqLayer?.id;
                        foundAudioSlot = true;
                    }
                }

                if (!foundAudioSlot) {
                    for (let aIdx = 0; aIdx < sortedAudioLayers.length; aIdx++) {
                        const candidate = sortedAudioLayers[aIdx];
                        if (candidate.isLocked) continue;
                        if (!hasAudioOverlap(aIdx, candidate.id)) {
                            safeAudioLayer = aIdx;
                            safeAudioLayerId = candidate.id;
                            foundAudioSlot = true;
                            break;
                        }
                    }
                }

                let nextLayersForAudioAdd: TimelineLayer[] | undefined;
                if (!foundAudioSlot) {
                    safeAudioLayer = sortedAudioLayers.length;
                    safeAudioLayerId = `audio-layer-${safeAudioLayer}-${uuidv4().slice(0, 8)}`;
                    nextLayersForAudioAdd = [
                        ...(layers || []),
                        {
                            id: safeAudioLayerId,
                            name: `Audio ${safeAudioLayer + 1}`,
                            order: safeAudioLayer,
                            isVisible: true,
                            isLocked: false,
                            type: 'audio',
                            clips: [],
                        },
                    ];
                    onLayersChange?.(nextLayersForAudioAdd);
                }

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
                    layerId: safeAudioLayerId,
                    isDurationResolved: Boolean(resolvedDataDur),
                    sourceDuration: audioDur
                };
                const before = { videoTrackItems };
                onVideoTrackUpdate(
                    prev => [...prev, newItem],
                    { action: 'ADD_ITEMS', before, nextLayers: nextLayersForAudioAdd }
                );
                if (onItemAdded) onItemAdded(newItem.id);

                if (trackId?.startsWith('t-video-')) {
                    toast(`تم توجيه المقطع الصوتي إلى المسار الصوتي المتوافق (A${safeAudioLayer + 1})`, { icon: '🎵' });
                }

                if (data.url) {
                    getDurationCached(data.url, 'audio')
                        .then(duration => {
                            onVideoTrackUpdate(
                                prev => prev.map(i =>
                                    i.id === newItem.id
                                        ? {
                                            ...i,
                                            duration: !i.isDurationResolved ? duration : i.duration,
                                            sourceDuration: duration,
                                            isDurationResolved: true,
                                        }
                                        : i
                                ),
                                { silent: true }
                            );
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

                // Enforce locked source track protection before moving any items
                const isSourceItemLocked = (item: TimelineItem): boolean => {
                    if (item.layerId && layers) {
                        const byId = layers.find(l => l.id === item.layerId);
                        if (byId) return Boolean(byId.isLocked);
                    }
                    const aud = isItemAudio(item);
                    const familyList = aud ? sortedAudioLayers : sortedVisualLayers;
                    const idx = item.layerIndex ?? 0;
                    const fallback = familyList.find(l => l.order === idx) || familyList[idx];
                    return Boolean(fallback?.isLocked);
                };

                if (movingItems.some(isSourceItemLocked)) {
                    toast.error('لا يمكن تحريك عنصر من مسار مقفل (Track is locked)');
                    return;
                }

                const EPSILON = 0.005;
                const isPrimaryAudio = isItemAudio(primaryItem);
                const isTargetMusic = Boolean(trackId?.startsWith('t-music-') || trackId === 't-music' || trackType === 'music');
                const isTargetVideo = Boolean(trackId?.startsWith('t-video-') || trackType === 'video' || trackType === 'image');

                // Calculate time offset based on primary item
                const timeOffset = dropTime - primaryItem.start;

                // Bounds Check for all moving items
                const isOutOfBounds = movingItems.some(item => {
                    const newStart = item.start + timeOffset;
                    return newStart < -EPSILON || (newStart + item.duration) > MAX_TIMELINE_DURATION + EPSILON;
                });

                if (isOutOfBounds) {
                    toast.error('لا يمكن تحريك العنصر خارج حدود التايم لاين');
                    return;
                }

                // =========================================================================
                // CASE A: Moving Audio Clip(s) (Voiceover / Music / SFX)
                // =========================================================================
                if (isPrimaryAudio) {
                    const audioLayerIdToIndex = new Map<string, number>();
                    sortedAudioLayers.forEach((l, idx) => audioLayerIdToIndex.set(l.id, idx));

                    const getItemAudioTrackIndex = (it: TimelineItem): number => {
                        if (it.layerId && audioLayerIdToIndex.has(it.layerId)) {
                            return audioLayerIdToIndex.get(it.layerId)!;
                        }
                        if (sortedAudioLayers.length === 1 && (it.layerIndex ?? 0) > 0) {
                            return 0;
                        }
                        return it.layerIndex ?? 0;
                    };

                    const primaryCurrentAudioIdx = getItemAudioTrackIndex(primaryItem);
                    const staticAudioItems = videoTrackItems.filter(
                        i => isItemAudio(i) && !movingIdsSet.has(i.id)
                    );

                    const hasAudioCollisionWithLayerOffset = (candidateLayerOffset: number): boolean => {
                        for (const mItem of movingItems) {
                            if (!isItemAudio(mItem)) continue;
                            const newStart = Math.max(0, mItem.start + timeOffset);
                            const newEnd = newStart + (mItem.duration || 0.1);
                            const newAudioIdx = Math.max(0, getItemAudioTrackIndex(mItem) + candidateLayerOffset);
                            const targetLayerObj = sortedAudioLayers[newAudioIdx];

                            if (targetLayerObj?.isLocked) return true;

                            const collides = staticAudioItems.some(sItem => {
                                const sIdx = getItemAudioTrackIndex(sItem);
                                if (sIdx !== newAudioIdx) return false;
                                const sStart = sItem.start;
                                const sEnd = sStart + (sItem.duration || 0.1);
                                return newStart < (sEnd - EPSILON) && newEnd > (sStart + EPSILON);
                            });
                            if (collides) return true;
                        }
                        return false;
                    };

                    let resolvedAudioIdx = primaryCurrentAudioIdx;
                    let resolvedAudioLayerId: string | undefined =
                        sortedAudioLayers[primaryCurrentAudioIdx]?.id || primaryItem.layerId;
                    let autoRoutedFromVisual = false;
                    let nextLayersForAudioMove: TimelineLayer[] | undefined;

                    if (isTargetMusic && trackId?.startsWith('t-music-')) {
                        const requestedIdx = parseInt(trackId.replace('t-music-', ''), 10);
                        const safeReqIdx = isNaN(requestedIdx) || requestedIdx < 0 ? 0 : requestedIdx;
                        const reqLayer = sortedAudioLayers[safeReqIdx];

                        if (reqLayer?.isLocked) {
                            toast.error('لا يمكن النقل إلى مسار صوتي مقفل');
                            return;
                        }

                        const reqOffset = safeReqIdx - primaryCurrentAudioIdx;
                        if (!hasAudioCollisionWithLayerOffset(reqOffset)) {
                            resolvedAudioIdx = safeReqIdx;
                            resolvedAudioLayerId = reqLayer?.id || primaryItem.layerId;
                        } else {
                            toast.error('لا يمكن وضع مقاطع صوتية متداخلة في نفس المسار الصوتي');
                            return;
                        }
                    } else {
                        // Dropped over a visual track (e.g. cursor drifted vertically while dragging horizontally in time)
                        // or over the general timeline container: route to nearest compatible non-colliding audio track!
                        autoRoutedFromVisual = isTargetVideo;

                        if (!hasAudioCollisionWithLayerOffset(0)) {
                            resolvedAudioIdx = primaryCurrentAudioIdx;
                            resolvedAudioLayerId =
                                sortedAudioLayers[primaryCurrentAudioIdx]?.id || primaryItem.layerId;
                        } else {
                            let foundFreeExisting = false;
                            const totalAudioTracks = Math.max(sortedAudioLayers.length, 1);
                            for (let aIdx = 0; aIdx < totalAudioTracks; aIdx++) {
                                if (sortedAudioLayers[aIdx]?.isLocked) continue;
                                const candidateOffset = aIdx - primaryCurrentAudioIdx;
                                if (!hasAudioCollisionWithLayerOffset(candidateOffset)) {
                                    resolvedAudioIdx = aIdx;
                                    resolvedAudioLayerId = sortedAudioLayers[aIdx]?.id;
                                    foundFreeExisting = true;
                                    break;
                                }
                            }

                            if (!foundFreeExisting) {
                                // All existing audio tracks have an overlapping clip at dropTime -> create 1 new audio track
                                const newAudioIdx = Math.max(sortedAudioLayers.length, 1);
                                const newAudioLayerId = `audio-layer-${newAudioIdx}-${uuidv4().slice(0, 8)}`;
                                nextLayersForAudioMove = [
                                    ...(layers || []),
                                    {
                                        id: newAudioLayerId,
                                        name: `Audio ${newAudioIdx + 1}`,
                                        order: newAudioIdx,
                                        isVisible: true,
                                        isLocked: false,
                                        type: 'audio',
                                        clips: [],
                                    },
                                ];
                                onLayersChange?.(nextLayersForAudioMove);
                                resolvedAudioIdx = newAudioIdx;
                                resolvedAudioLayerId = newAudioLayerId;
                            }
                        }
                    }

                    const audioLayerOffset = resolvedAudioIdx - primaryCurrentAudioIdx;

                    onVideoTrackUpdate(
                        prev => prev.map(i => {
                            if (!movingIdsSet.has(i.id)) return i;
                            const itemCurrentIdx = getItemAudioTrackIndex(i);
                            const nextIdx = Math.max(0, itemCurrentIdx + audioLayerOffset);
                            const nextLayerId =
                                nextIdx === resolvedAudioIdx && resolvedAudioLayerId
                                    ? resolvedAudioLayerId
                                    : (sortedAudioLayers[nextIdx]?.id || i.layerId);

                            return {
                                ...i,
                                start: Math.max(0, i.start + timeOffset),
                                layerIndex: nextIdx,
                                layerId: nextLayerId,
                                type: i.type, // Strictly preserve semantic media type ('voice' | 'music' | 'sfx' | 'audio')
                            };
                        }),
                        {
                            action: 'MOVE_ITEMS',
                            before: beforeSnapshotRef.current,
                            nextLayers: nextLayersForAudioMove,
                        }
                    );

                    if (autoRoutedFromVisual) {
                        toast(`تم توجيه المقطع الصوتي تلقائياً إلى المسار الصوتي المتوافق (A${resolvedAudioIdx + 1})`, {
                            icon: '🎵',
                        });
                    }
                    return;
                }

                // =========================================================================
                // CASE B: Moving Visual / Text Clip(s) (Video / Image / Motion Scene / Text)
                // =========================================================================
                const visualLayerIdToIndex = new Map<string, number>();
                sortedVisualLayers.forEach((l, idx) => visualLayerIdToIndex.set(l.id, idx));

                const getItemVisualTrackIndex = (it: TimelineItem): number => {
                    if (it.layerId && visualLayerIdToIndex.has(it.layerId)) {
                        return visualLayerIdToIndex.get(it.layerId)!;
                    }
                    return it.layerIndex ?? 0;
                };

                const primaryCurrentVisualIdx = getItemVisualTrackIndex(primaryItem);
                const staticVisualItems = videoTrackItems.filter(
                    i => !isItemAudio(i) && isCollidableVisual(i.type) && !movingIdsSet.has(i.id)
                );

                const hasVisualCollisionWithOffset = (candidateLayerOffset: number): { collides: boolean; locked: boolean } => {
                    for (const mItem of movingItems) {
                        const newStart = Math.max(0, mItem.start + timeOffset);
                        const newEnd = newStart + (mItem.duration || 0.1);
                        const newVisIdx = Math.max(0, getItemVisualTrackIndex(mItem) + candidateLayerOffset);
                        const targetLayerObj =
                            sortedVisualLayers[newVisIdx] ||
                            sortedVisualLayers.find(l => l.order === newVisIdx);

                        if (targetLayerObj?.isLocked) {
                            return { collides: false, locked: true };
                        }

                        if (!isCollidableVisual(mItem.type)) continue;

                        const collides = staticVisualItems.some(sItem => {
                            const sIdx = getItemVisualTrackIndex(sItem);
                            if (sIdx !== newVisIdx) return false;
                            const sStart = sItem.start;
                            const sEnd = sStart + (sItem.duration || 0.1);
                            return newStart < (sEnd - EPSILON) && newEnd > (sStart + EPSILON);
                        });
                        if (collides) {
                            return { collides: true, locked: false };
                        }
                    }
                    return { collides: false, locked: false };
                };

                let resolvedVisualIdx = primaryCurrentVisualIdx;
                let resolvedVisualLayerId: string | undefined;
                let nextLayersForVisualMove: TimelineLayer[] | undefined;
                let autoRoutedFromAudio = false;

                if (isTargetVideo && trackId?.startsWith('t-video-')) {
                    const reqIdx = parseInt(trackId.replace('t-video-', ''), 10);
                    resolvedVisualIdx = isNaN(reqIdx) || reqIdx < 0 ? 0 : reqIdx;
                } else if (isTargetMusic) {
                    // Visual clip dropped onto an audio track: route back to compatible visual track at dropTime
                    autoRoutedFromAudio = true;
                    const stayCheck = hasVisualCollisionWithOffset(0);
                    if (!stayCheck.locked && !stayCheck.collides) {
                        resolvedVisualIdx = primaryCurrentVisualIdx;
                    } else {
                        let foundFreeVisual = false;
                        const totalVisualTracks = Math.max(sortedVisualLayers.length, 1);
                        for (let vIdx = 0; vIdx < totalVisualTracks; vIdx++) {
                            const check = hasVisualCollisionWithOffset(vIdx - primaryCurrentVisualIdx);
                            if (!check.locked && !check.collides) {
                                resolvedVisualIdx = vIdx;
                                foundFreeVisual = true;
                                break;
                            }
                        }
                        if (!foundFreeVisual) {
                            const newVisIdx = Math.max(sortedVisualLayers.length, 1);
                            const newVisLayerId = `visual-layer-${newVisIdx}-${uuidv4().slice(0, 8)}`;
                            nextLayersForVisualMove = [
                                ...(layers || []),
                                {
                                    id: newVisLayerId,
                                    name: `Video ${newVisIdx + 1}`,
                                    order: newVisIdx,
                                    isVisible: true,
                                    isLocked: false,
                                    type: 'visual',
                                    clips: [],
                                },
                            ];
                            onLayersChange?.(nextLayersForVisualMove);
                            resolvedVisualIdx = newVisIdx;
                            resolvedVisualLayerId = newVisLayerId;
                        }
                    }
                }

                const visualLayerOffset = resolvedVisualIdx - primaryCurrentVisualIdx;
                const finalVisualCheck = hasVisualCollisionWithOffset(visualLayerOffset);

                if (finalVisualCheck.locked) {
                    toast.error('لا يمكن النقل إلى مسار مقفل (Track is locked)');
                    return;
                }

                if (finalVisualCheck.collides) {
                    toast.error('لا يمكن وضع مقاطع مرئية متداخلة في نفس المسار');
                    return;
                }

                onVideoTrackUpdate(
                    prev => prev.map(i => {
                        if (!movingIdsSet.has(i.id)) return i;
                        const itemCurrentIdx = getItemVisualTrackIndex(i);
                        const nextIdx = Math.max(0, itemCurrentIdx + visualLayerOffset);
                        const nextLayer =
                            sortedVisualLayers[nextIdx] ||
                            sortedVisualLayers.find(l => l.order === nextIdx);

                        return {
                            ...i,
                            start: Math.max(0, i.start + timeOffset),
                            layerIndex: nextIdx,
                            layerId:
                                (nextIdx === resolvedVisualIdx && resolvedVisualLayerId)
                                    ? resolvedVisualLayerId
                                    : (nextLayer?.id || i.layerId),
                            type: i.type, // Strictly preserve semantic media type!
                        };
                    }),
                    {
                        action: 'MOVE_ITEMS',
                        before: beforeSnapshotRef.current,
                        nextLayers: nextLayersForVisualMove,
                    }
                );

                if (autoRoutedFromAudio) {
                    toast(`تم توجيه العنصر المرئي إلى المسار المرئي المتوافق (V${resolvedVisualIdx + 1})`, {
                        icon: '🎬',
                    });
                }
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

    const {
        draggingItemId,
        snapLineTime,
        dragOverTrackId,
        draggedMediaKind,
        handleDragStart,
        handleDragOverGlobal,
        handleDragOver,
        handleDrop,
        resetDragState
    } = useTimelineDrag({
        zoomLevel,
        timelineScrollRef,
        scrollLeftRef,
        currentTimeRef,
        videoTrackItems,
        selectedItemIds,
        onDragStart: handleBeforeSnapshot,
        onValidDrop: handleValidDrop
    });

    const isTimelineItemLocked = useCallback((item: TimelineItem | undefined | null): boolean => {
        if (!item) return false;
        if (item.layerId && layers && layers.length > 0) {
            const byId = layers.find(l => l.id === item.layerId);
            if (byId) return Boolean(byId.isLocked);
        }
        const isAudio = item.type === 'music' || item.type === 'voice' || item.type === 'audio' || item.type === 'sfx';
        if (layers && layers.length > 0) {
            const familyLayers = layers
                .filter(l => isAudio ? l.type === 'audio' : l.type !== 'audio')
                .sort((a, b) => a.order - b.order);
            const byOrder = familyLayers.find(l => l.order === (item.layerIndex ?? 0)) || familyLayers[item.layerIndex ?? 0];
            if (byOrder) return Boolean(byOrder.isLocked);
        }
        const parentTrack = tracks.find(t => t.items.some(i => i.id === item.id));
        return Boolean(parentTrack?.isLocked);
    }, [layers, tracks]);

    const { isResizing, handleResizeStart, handleResize, handleResizeEnd } = useTimelineResize({
        zoomLevel,
        timelineScrollRef,
        scrollLeftRef,
        videoTrackItems,
        isItemLocked: isTimelineItemLocked,
        onResizeStart: handleBeforeSnapshot,
        onResizeUpdate: (item, newStart, newDuration, finalOffset) => {
            if (isTimelineItemLocked(item)) return;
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

    // Sync Active Media Item (Image or Video) respecting track visibility and mute state
    useEffect(() => {
        const hiddenTrackLayerIds = new Set(tracks.filter(t => t.isHidden && t.layerId).map(t => t.layerId!));
        const hiddenVideoIndices = new Set(tracks.filter(t => t.isHidden && t.type === 'video').map(t => t.orderIndex));

        const candidates = latestVideoTrackItems.current.filter(item => {
            if (item.type !== 'scene' && item.type !== 'video' && item.type !== 'image') return false;
            if (item.layerId && hiddenTrackLayerIds.has(item.layerId)) return false;
            if (!item.layerId && hiddenVideoIndices.has(item.layerIndex ?? 0)) return false;
            return currentTime >= item.start && currentTime < (item.start + item.duration);
        });
        const currentVideoItem = candidates.sort((a, b) => (a.layerIndex || 0) - (b.layerIndex || 0)).at(-1);

        const url = currentVideoItem ? getMediaUrl(currentVideoItem) : null;

        const currentTrack = currentVideoItem
            ? tracks.find(t => t.items.some(i => i.id === currentVideoItem.id))
            : undefined;
        const isTrackMuted = Boolean(currentTrack?.isMuted || currentVideoItem?.isMuted);

        const currentId = currentVideoItem?.id || null;
        const currentVolume = isTrackMuted ? 0 : (currentVideoItem?.volume ?? 1);

        const idChanged = currentId !== lastActiveItemIdRef.current;
        const volChanged = Math.abs(currentVolume - (lastActiveVolumeRef.current ?? 1)) > 0.01;

        if (idChanged || volChanged) {
            lastActiveItemIdRef.current = currentId;
            lastActiveVolumeRef.current = currentVolume;
            if (currentVideoItem && url) {
                onActiveMediaChange?.({
                    id: currentVideoItem.id,
                    url,
                    type: currentVideoItem.type === 'image' ? 'image' : 'video',
                    start: currentVideoItem.start,
                    volume: currentVolume,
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
    }, [currentTime, tracks]);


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
    const lastSyncedIsPlayingRef = useRef<boolean | null>(null);
    useEffect(() => {
        if (lastSyncedIsPlayingRef.current === isPlaying) return;
        lastSyncedIsPlayingRef.current = isPlaying;
        onIsPlayingChange?.(isPlaying);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isPlaying]);

    const handleSeek = useCallback((time: number) => {
        if (!Number.isFinite(time)) return;
        const clamped = Math.max(0, time);
        setIsPlaying(prev => (prev ? false : prev));
        setCurrentTime(clamped);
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
        if (!item) return;
        if (isTimelineItemLocked(item)) {
            toast.error('لا يمكن حذف عنصر في مسار مقفل');
            return;
        }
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
    }, [onVideoTrackUpdate, videoTrackItems, onMultiSelect, selectedItemIds, isTimelineItemLocked]);

    const handleDurationLoad = useCallback((blockId: string, duration: number) => {
        if (!onCardsUpdate) return;
        onCardsUpdate(prevCards => {
            const index = prevCards.findIndex(c => c.id === blockId);
            if (index === -1) return prevCards;

            const card = prevCards[index];
            const currentDuration = card.duration || 0;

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

    // --- Keyboard Shortcuts & Copy / Paste / Duplicate Engine ---
    const clipboardRef = useRef<TimelineItem[]>([]);

    const handleCopy = useCallback(() => {
        if (selectedItemIds.length === 0) return;
        clipboardRef.current = videoTrackItems.filter(i => selectedItemIds.includes(i.id));
        toast.success(`تم نسخ ${clipboardRef.current.length} عنصر`);
    }, [selectedItemIds, videoTrackItems]);

    const handlePaste = useCallback(() => {
        if (!clipboardRef.current || clipboardRef.current.length === 0) return;

        const copiedItems = clipboardRef.current;
        const earliestItem = copiedItems.reduce((prev, curr) => prev.start < curr.start ? prev : curr);
        const pasteOffset = currentTimeRef.current - earliestItem.start;

        const rawNewItems = copiedItems.map(item => {
            const dur = Number.isFinite(item.duration) && item.duration > 0 ? item.duration : 5;
            const newStart = Math.max(0, Math.min(MAX_TIMELINE_DURATION - dur, item.start + pasteOffset));
            return {
                ...item,
                id: uuidv4(),
                blockId: uuidv4(),
                start: newStart
            };
        });

        const currentLayers = layers || [];
        const placement = placeClipsWithoutCollision(
            rawNewItems,
            videoTrackItems,
            currentLayers,
            manualLayerCount
        );
        const layersChanged = placement.nextLayers.length !== currentLayers.length;
        if (layersChanged) {
            onLayersChange?.(placement.nextLayers);
        }

        const before = { videoTrackItems, layers };
        onVideoTrackUpdate?.(prev => [...prev, ...placement.placedItems], {
            action: 'PASTE_ITEMS',
            before,
            nextLayers: layersChanged ? placement.nextLayers : undefined,
            nextLayerCount: layersChanged ? placement.nextLayerCount : undefined,
        });
        onMultiSelect?.(placement.placedItems.map(i => i.id));
        toast.success(`تم لصق ${placement.placedItems.length} عنصر`);
    }, [currentTimeRef, onVideoTrackUpdate, onMultiSelect, videoTrackItems, layers, manualLayerCount, onLayersChange]);

    const handleDuplicateSelected = useCallback(() => {
        if (!onVideoTrackUpdate || selectedItemIds.length === 0) return;
        const selectedItems = videoTrackItems.filter(i => selectedItemIds.includes(i.id));
        if (selectedItems.length === 0) return;

        const unlockedItems = selectedItems.filter(i => !isTimelineItemLocked(i));
        if (unlockedItems.length === 0) {
            toast.error('لا يمكن تكرار عناصر في مسار مقفل');
            return;
        }

        const minStart = Math.min(...unlockedItems.map(i => i.start));
        const maxEnd = Math.max(...unlockedItems.map(i => i.start + i.duration));
        const span = Math.max(0.1, maxEnd - minStart);

        const rawDuplicated = unlockedItems.map(item => {
            const dur = Number.isFinite(item.duration) && item.duration > 0 ? item.duration : 5;
            return {
                ...item,
                id: uuidv4(),
                blockId: uuidv4(),
                start: Math.max(0, Math.min(MAX_TIMELINE_DURATION - dur, item.start + span)),
            };
        });

        const currentLayers = layers || [];
        const placement = placeClipsWithoutCollision(
            rawDuplicated,
            videoTrackItems,
            currentLayers,
            manualLayerCount
        );
        const layersChanged = placement.nextLayers.length !== currentLayers.length;
        if (layersChanged) {
            onLayersChange?.(placement.nextLayers);
        }

        const before = { videoTrackItems, layers };
        onVideoTrackUpdate(prev => [...prev, ...placement.placedItems], {
            action: 'PASTE_ITEMS',
            before,
            nextLayers: layersChanged ? placement.nextLayers : undefined,
            nextLayerCount: layersChanged ? placement.nextLayerCount : undefined,
        });
        onMultiSelect?.(placement.placedItems.map(i => i.id));
        toast.success(`تم تكرار ${placement.placedItems.length} عنصر`);
    }, [onVideoTrackUpdate, selectedItemIds, videoTrackItems, onMultiSelect, isTimelineItemLocked, layers, manualLayerCount, onLayersChange]);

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

        const deletableIds = selectedItemIds.filter(id => {
            const item = videoTrackItems.find(i => i.id === id);
            return item ? !isTimelineItemLocked(item) : false;
        });

        if (deletableIds.length === 0) {
            toast.error('لا يمكن حذف عناصر في مسار مقفل');
            return;
        }

        const before = { videoTrackItems };
        const deletableSet = new Set(deletableIds);

        // Revoke any temporary blob URLs for deleted items
        videoTrackItems.forEach(item => {
            if (deletableSet.has(item.id)) {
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

        onVideoTrackUpdate?.(prev => prev.filter(i => !deletableSet.has(i.id)), { action: 'DELETE_ITEMS', before });
        onMultiSelect?.(selectedItemIds.filter(id => !deletableSet.has(id)));
        toast.success(`تم حذف ${deletableIds.length} عنصر`);
    }, [selectedTransitionId, selectedItemIds, onVideoTrackUpdate, videoTrackItems, onMultiSelect, handleDeleteTransition, isTimelineItemLocked]);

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
        onDelete: handleDeleteMultiple,
        onDeleteMultiple: handleDeleteMultiple,
        onSelectAll: () => onMultiSelect?.(videoTrackItems.filter(i => !isTimelineItemLocked(i)).map(i => i.id)),
        onCopy: handleCopy,
        onPaste: handlePaste,
        onDuplicate: handleDuplicateSelected,
        onToolChange,
        onUndo,
        onRedo,
        onSplit: onSplitAtPlayhead
    });

    // Helper: Resolve canonical TimelineLayer for any track (visual or audio) by layerId first, then order fallback
    const resolveLayerForTrack = useCallback((trackId: string): TimelineLayer | undefined => {
        if (!layers) return undefined;
        const trackObj = tracks.find(t => t.id === trackId);
        if (trackObj?.layerId) {
            const byId = layers.find(l => l.id === trackObj.layerId);
            if (byId) return byId;
        }
        const vMatch = trackId.match(/^t-video-(\d+)$/);
        if (vMatch) {
            const index = parseInt(vMatch[1], 10);
            const visualLayers = layers.filter(l => l.type !== 'audio');
            return visualLayers.find(l => l.order === index) || visualLayers[index];
        }
        const mMatch = trackId.match(/^t-music-(\d+)$/);
        if (mMatch) {
            const index = parseInt(mMatch[1], 10);
            const audioLayers = layers.filter(l => l.type === 'audio');
            return audioLayers[index] || audioLayers.find(l => l.order === index);
        }
        return undefined;
    }, [layers, tracks]);

    const handleToggleMute = useCallback((trackId: string) => {
        const trackObj = tracks.find(t => t.id === trackId);
        const layer = resolveLayerForTrack(trackId);
        const nextMuted = !(trackObj?.isMuted ?? false);

        setMutedTrackIds(prev => {
            const next = new Set(prev);
            if (nextMuted) next.add(trackId);
            else next.delete(trackId);
            return next;
        });

        if (layer && onLayerUpdate) {
            onLayerUpdate(layer.id, { isMuted: nextMuted });
        }

        if (trackObj && trackObj.items.length > 0 && onVideoTrackUpdate) {
            const itemIds = new Set(trackObj.items.map(i => i.id));
            onVideoTrackUpdate(
                prev => prev.map(i => itemIds.has(i.id) ? { ...i, isMuted: nextMuted } : i),
                { silent: true }
            );
        }
    }, [tracks, resolveLayerForTrack, onLayerUpdate, onVideoTrackUpdate]);

    const handleToggleSolo = useCallback((trackId: string) => {
        setSoloTrackIds(prev => {
            const next = new Set(prev);
            if (next.has(trackId)) next.delete(trackId);
            else next.add(trackId);
            return next;
        });
    }, []);

    const handleToggleLock = useCallback((trackId: string) => {
        const layer = resolveLayerForTrack(trackId);
        if (layer && onLayerUpdate) {
            onLayerUpdate(layer.id, { isLocked: !layer.isLocked });
        }
    }, [resolveLayerForTrack, onLayerUpdate]);

    const handleToggleVisibility = useCallback((trackId: string) => {
        const layer = resolveLayerForTrack(trackId);
        if (layer && onLayerUpdate) {
            onLayerUpdate(layer.id, { isVisible: !layer.isVisible });
        }
    }, [resolveLayerForTrack, onLayerUpdate]);

    const handleLayerDragStart = (
        e: React.DragEvent,
        index: number,
        family: 'visual' | 'audio' = 'visual',
        isLocked = false
    ) => {
        if (isLocked || index < 0) {
            e.preventDefault();
            return;
        }
        e.dataTransfer.setData('application/layer-index', index.toString());
        e.dataTransfer.setData('application/layer-family', family);
        e.dataTransfer.effectAllowed = 'move';
    };

    const handleLayerDrop = (
        e: React.DragEvent,
        dropIndex: number,
        targetFamily: 'visual' | 'audio' = 'visual',
        isTargetLocked = false
    ) => {
        e.preventDefault();
        if (dropIndex < 0) return;

        const dragIndexStr = e.dataTransfer.getData('application/layer-index');
        if (!dragIndexStr) return;

        const dragFamily = (e.dataTransfer.getData('application/layer-family') || 'visual') as 'visual' | 'audio';
        if (dragFamily !== targetFamily) {
            toast.error('لا يمكن نقل مسار مرئي إلى قسم الصوت أو العكس');
            return;
        }

        if (isTargetLocked) {
            toast.error('لا يمكن إعادة ترتيب مسار مقفل');
            return;
        }

        const dragIndex = parseInt(dragIndexStr, 10);
        if (isNaN(dragIndex) || dragIndex === dropIndex) return;

        if (onLayerReorder) {
            onLayerReorder(dragIndex, dropIndex, targetFamily);
        }
    };

    const handleRenameLayer = useCallback((trackId: string, newName: string) => {
        const layer = resolveLayerForTrack(trackId);
        if (layer && onLayerUpdate) {
            onLayerUpdate(layer.id, { name: newName });
        }
    }, [resolveLayerForTrack, onLayerUpdate]);

    // --- Render ---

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
                if (item && !isTimelineItemLocked(item) && time >= item.start && time < item.start + item.duration) {
                    onSplit?.(item.id, time, item.type as any);
                    onToolChange?.('select');
                    return;
                }
            }
        },
        getViewportWidth: () => timelineScrollRef.current?.clientWidth || viewportWidth,
        scrollToStart: () => {
            if (timelineScrollRef.current) {
                timelineScrollRef.current.scrollLeft = 0;
                scrollLeftRef.current = 0;
                setScrollLeft(0);
            }
        },
    }));

    const { viewport, viewportWidth } = useViewportEngine({ timelineScrollRef, zoomLevel });
    const visibleClipsCount = tracks.reduce((sum, t) => sum + getVisibleItems(t.items, viewport).length, 0);

    const AUDIO_DIVIDER_HEIGHT = 26;
    const [isSidebarAddMenuOpen, setIsSidebarAddMenuOpen] = useState(false);

    const handleTriggerAddAudioTrack = useCallback(() => {
        if (onRequestAddAudioLayer) {
            onRequestAddAudioLayer();
        } else if (onRequestAddLayer) {
            onRequestAddLayer('audio');
        }
    }, [onRequestAddAudioLayer, onRequestAddLayer]);

    const trackLayouts = useMemo<TrackLayout[]>(() => {
        let currentY = 0;
        return tracks.map(track => {
            if (track.type === 'music' && track.orderIndex === 0) {
                currentY += AUDIO_DIVIDER_HEIGHT;
            }
            const height = track.isHidden ? 0 : trackHeight;
            const layout: TrackLayout = {
                id: track.id,
                layerId: track.layerId,
                type: track.type,
                top: currentY,
                bottom: currentY + height,
                height,
                order: track.orderIndex
            };
            currentY += height;
            return layout;
        });
    }, [tracks, trackHeight]);

    const { selectionBox, startSelection, updateSelection, finishSelection } = useTimelineSelection();

    const handleCleanEmptyTracks = useCallback(() => {
        if (!onDeleteLayer || !layers || layers.length <= 1) return;
        const visualLayers = layers.filter(l => l.type !== 'audio');
        const audioLayers = layers.filter(l => l.type === 'audio');

        const emptyVisual = visualLayers.filter(l => {
            if (l.isLocked) return false;
            return !videoTrackItems.some(item =>
                (item.type === 'video' || item.type === 'image' || item.type === 'scene' || item.type === 'text' || item.type === 'subtitle') &&
                (item.layerId ? item.layerId === l.id : item.layerIndex === l.order)
            );
        });

        const emptyAudio = audioLayers.filter((l, idx) => {
            if (l.isLocked) return false;
            return !videoTrackItems.some(item =>
                (item.type === 'music' || item.type === 'voice' || item.type === 'audio' || item.type === 'sfx') &&
                (item.layerId ? item.layerId === l.id : item.layerIndex === idx)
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

    const cycleTrackHeight = useCallback(() => {
        const next: TrackHeightPreset =
            trackHeightPreset === 'compact'
                ? 'default'
                : trackHeightPreset === 'default'
                    ? 'large'
                    : 'compact';
        setTrackHeightPreset(next);
        if (typeof window !== 'undefined') {
            localStorage.setItem('muejam_track_height', next);
        }
    }, [trackHeightPreset]);

    // Authoritative non-conflicting Timeline navigation:
    useEffect(() => {
        const el = timelineScrollRef.current;
        if (!el) return;

        const handleWheel = (e: WheelEvent) => {
            if (e.ctrlKey || e.metaKey) return;

            const target = e.target as HTMLElement | null;
            const isOverRuler = !!target?.closest?.('.sticky') || !!target?.closest?.('[data-timeline-ruler]');

            if (e.shiftKey && e.deltaY !== 0) {
                e.preventDefault();
                el.scrollLeft += e.deltaY;
                return;
            }

            if (isOverRuler && e.deltaY !== 0 && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                e.preventDefault();
                el.scrollLeft += e.deltaY;
                return;
            }

            if (e.altKey && e.deltaY !== 0) {
                e.preventDefault();
                el.scrollLeft += e.deltaY;
                return;
            }
        };

        el.addEventListener('wheel', handleWheel, { passive: false });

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
        <div className="flex flex-col h-full bg-[#0d0f14] text-[#e2e8f0] select-none" dir="ltr">
            {/* Hidden Audio Players */}
            <audio ref={audioRef} className="hidden" />

            {/* Dynamic Audio Players (respecting Track Mute, Solo & Voiceover Sidechain Ducking) */}
            {(() => {
                const isSoloActive = soloTrackIds.size > 0;
                const activeVoiceDuckingWindows: DuckingWindow[] = videoTrackItems
                    .filter(item => item.type === 'voice' && !item.isMuted && (item.volume ?? 1) > 0 && (item.duration ?? 0) > 0)
                    .filter(item => {
                        const parentTrack = tracks.find(t => t.items.some(i => i.id === item.id));
                        const trackId = parentTrack?.id;
                        return !parentTrack?.isMuted && (!isSoloActive || (trackId && soloTrackIds.has(trackId)));
                    })
                    .map(item => ({
                        startSec: Math.max(0, item.start || 0),
                        endSec: Math.max(0, (item.start || 0) + (item.duration || 0)),
                        targetGainMultiplier: AudioCurveEngine.DEFAULT_DUCK_MULTIPLIER,
                        attackSec: AudioCurveEngine.DEFAULT_DUCK_ATTACK_SEC,
                        releaseSec: AudioCurveEngine.DEFAULT_DUCK_RELEASE_SEC,
                    }));

                return videoTrackItems
                    .filter(item => item.type === 'music' || item.type === 'voice' || item.type === 'audio' || item.type === 'sfx')
                    .filter(item => {
                        const viewportDuration = viewport.visibleEnd - viewport.visibleStart;
                        const preloadWindow = Math.max(10, viewportDuration * 0.5);
                        return item.start <= currentTime + preloadWindow && (item.start + item.duration) >= currentTime - (preloadWindow / 2);
                    })
                    .map(item => {
                        const parentTrack = tracks.find(t => t.items.some(i => i.id === item.id));
                        const trackId = parentTrack?.id;
                        const isAudioSilenced = Boolean(
                            parentTrack?.isMuted ||
                            (isSoloActive && (!trackId || !soloTrackIds.has(trackId)))
                        );
                        return (
                            <TimelineAudioPlayer
                                key={item.id}
                                item={item}
                                currentTime={currentTime}
                                isPlaying={isPlaying}
                                playbackRate={playbackRate}
                                masterVolume={isAudioSilenced ? 0 : masterVolume}
                                duckingWindows={item.type === 'music' ? activeVoiceDuckingWindows : undefined}
                            />
                        );
                    });
            })()}

            {/* Inline Layer Rename Modal */}
            {renamingLayer && (
                <div
                    className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 backdrop-blur-sm"
                    onClick={() => setRenamingLayer(null)}
                >
                    <div
                        className="bg-[#151821] border border-[#262c3a] rounded-lg shadow-2xl p-4 w-72 flex flex-col gap-3"
                        onClick={e => e.stopPropagation()}
                    >
                        <h3 className="text-sm font-semibold text-white">إعادة تسمية المسار</h3>
                        <input
                            autoFocus
                            className="bg-[#0b0d12] text-white text-sm px-3 py-1.5 rounded border border-[#2e3646] outline-none focus:border-[#3b82f6] transition-colors"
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
                                className="px-3 py-1 text-xs rounded bg-[#202632] hover:bg-[#2a3140] text-gray-300 transition-colors"
                                onClick={() => setRenamingLayer(null)}
                            >إلغاء</button>
                            <button
                                className="px-3 py-1 text-xs rounded bg-[#2563eb] hover:bg-[#3b82f6] text-white transition-colors"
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

            {/* Track Context Menu (Supports both Visual and Audio Tracks via canonical layerId) */}
            {contextMenu && (
                <div
                    className="fixed z-50 bg-[#151821] border border-[#262c3a] rounded-md shadow-2xl py-1 min-w-[215px] flex flex-col"
                    style={{ left: contextMenu.x, top: contextMenu.y }}
                    onClick={(e) => e.stopPropagation()}
                >
                    <button
                        className="px-3.5 py-2 text-left text-xs hover:bg-emerald-500/15 text-emerald-400 hover:text-emerald-300 font-medium transition-colors flex items-center justify-between gap-3"
                        onClick={() => {
                            handleCloseGapsOnTrack(contextMenu.trackId);
                            setContextMenu(null);
                        }}
                    >
                        <span>إغلاق المسافات في المسار</span>
                        <span className="text-[10px] text-[#64748b] font-mono">Close Gaps</span>
                    </button>
                    <div className="h-px bg-[#232834] my-1" />
                    <button
                        className="px-3.5 py-1.5 text-left text-xs hover:bg-[#202632] text-[#e2e8f0] transition-colors flex items-center justify-between"
                        onClick={() => {
                            const layer = resolveLayerForTrack(contextMenu.trackId);
                            if (layer && layer.id) {
                                const currentName = layer.name || '';
                                setRenamingLayer({ layerId: layer.id, currentName });
                                setRenameValue(currentName);
                            }
                            setContextMenu(null);
                        }}
                    >
                        <span>إعادة تسمية المسار</span>
                        <span className="text-[10px] text-[#64748b] font-mono">Rename</span>
                    </button>
                    <button
                        className="px-3.5 py-1.5 text-left text-xs hover:bg-[#202632] text-[#e2e8f0] transition-colors flex items-center justify-between"
                        onClick={() => {
                            handleToggleMute(contextMenu.trackId);
                            setContextMenu(null);
                        }}
                    >
                        <span>كتم / تشغيل صوت المسار</span>
                        <span className="text-[10px] text-[#64748b] font-mono">Mute (M)</span>
                    </button>
                    <button
                        className="px-3.5 py-1.5 text-left text-xs hover:bg-[#202632] text-[#e2e8f0] transition-colors flex items-center justify-between"
                        onClick={() => {
                            const layer = resolveLayerForTrack(contextMenu.trackId);
                            if (layer && onDuplicateLayer) {
                                onDuplicateLayer(layer.id);
                            }
                            setContextMenu(null);
                        }}
                    >
                        <span>تكرار المسار بالكامل</span>
                        <span className="text-[10px] text-[#64748b] font-mono">Duplicate</span>
                    </button>
                    <div className="h-px bg-[#232834] my-1" />
                    <button
                        className="px-3.5 py-1.5 text-left text-xs hover:bg-[#202632] text-[#e2e8f0] transition-colors flex items-center justify-between"
                        onClick={() => {
                            const layer = resolveLayerForTrack(contextMenu.trackId);
                            if (layer && onClearLayer) {
                                onClearLayer(layer.id);
                            } else {
                                const targetTrack = tracks.find(t => t.id === contextMenu.trackId);
                                if (targetTrack && targetTrack.items.length > 0 && onVideoTrackUpdate) {
                                    const ids = new Set(targetTrack.items.map(i => i.id));
                                    onVideoTrackUpdate(prev => prev.filter(i => !ids.has(i.id)), { action: 'DELETE_TRACK_ITEMS', before: { videoTrackItems } });
                                }
                            }
                            setContextMenu(null);
                        }}
                    >
                        <span>إفراغ محتويات المسار</span>
                        <span className="text-[10px] text-[#64748b] font-mono">Clear</span>
                    </button>
                    <button
                        className="px-3.5 py-1.5 text-left text-xs hover:bg-rose-500/15 text-rose-400 hover:text-rose-300 transition-colors flex items-center justify-between"
                        onClick={() => {
                            const layer = resolveLayerForTrack(contextMenu.trackId);
                            if (layer && onDeleteLayer) {
                                onDeleteLayer(layer.id);
                            }
                            setContextMenu(null);
                        }}
                    >
                        <span>حذف المسار</span>
                        <span className="text-[10px] text-rose-400/70 font-mono">Delete</span>
                    </button>
                </div>
            )}

            {/* Timeline Area */}
            <div className="flex-1 flex overflow-hidden relative">
                {/* Left Sidebar (Pinned Header Bar + Vertically Scrollable Track Headers) */}
                <div className="w-52 flex-shrink-0 bg-[#12151c] border-r border-[#1f242d] z-40 flex flex-col shadow-xl relative">
                    {/* Pinned Non-Scrolling Header Top Bar aligned with TimeRuler (h-8) */}
                    <div className="h-8 bg-[#0e1015] border-b border-[#1f242d] flex items-center justify-between px-2.5 shrink-0 z-50 relative">
                        <div className="flex items-center gap-1.5">
                            <Layers size={12} className="text-[#64748b]" />
                            <span className="text-[11px] font-semibold text-[#cbd5e1]">المسارات</span>
                            <span className="text-[9px] font-mono px-1 rounded bg-[#1b202b] text-[#8b95a5]">
                                {tracks.length}
                            </span>
                        </div>
                        <div className="flex items-center gap-1">
                            <button
                                type="button"
                                onClick={cycleTrackHeight}
                                className="px-1.5 py-0.5 rounded bg-[#181c26] hover:bg-[#232938] text-[9px] font-mono text-[#94a3b8] hover:text-white border border-[#252c3b] transition-colors"
                                title={`ارتفاع المسارات: ${trackHeightPreset} (انقر للتبديل بين Compact / Default / Large)`}
                            >
                                {trackHeightPreset === 'compact' ? 'S' : trackHeightPreset === 'default' ? 'M' : 'L'}
                            </button>
                            {totalDetectedGaps > 0 && (
                                <button
                                    type="button"
                                    onClick={handleCloseAllGaps}
                                    className="px-1.5 py-0.5 rounded bg-[#00B4D8]/15 hover:bg-[#00B4D8]/30 text-[9px] font-semibold text-[#38bdf8] border border-[#00B4D8]/40 transition-colors whitespace-nowrap"
                                    title={`قفل ${totalDetectedGaps} فراغ وضم كل المقاطع والكابشن معاً`}
                                >
                                    ضم ({totalDetectedGaps})
                                </button>
                            )}
                            {onDeleteLayer && layers && layers.length > 1 && (
                                <button
                                    type="button"
                                    onClick={handleCleanEmptyTracks}
                                    className="p-1 rounded bg-[#181c26] hover:bg-rose-500/20 text-[#8b95a5] hover:text-rose-300 border border-[#252c3b] transition-colors"
                                    title="تنظيف المسارات الفارغة (Clean Empty Tracks)"
                                >
                                    <Trash2 size={11} />
                                </button>
                            )}
                            {onRequestAddLayer && (
                                <div className="relative" onClick={(e) => e.stopPropagation()}>
                                    <button
                                        type="button"
                                        onClick={() => setIsSidebarAddMenuOpen(prev => !prev)}
                                        className="p-1 rounded bg-[#181c26] hover:bg-[#2563eb] text-[#94a3b8] hover:text-white border border-[#252c3b] transition-colors"
                                        title="إضافة مسار جديد (Add Track)"
                                    >
                                        <Plus size={11} />
                                    </button>
                                    {isSidebarAddMenuOpen && (
                                        <div className="absolute left-0 top-full mt-1 w-48 bg-[#151821] border border-[#2e384d] rounded-md shadow-[0_12px_32px_rgba(0,0,0,0.75)] py-1 z-[120] flex flex-col">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    onRequestAddLayer('visual');
                                                    setIsSidebarAddMenuOpen(false);
                                                }}
                                                className="px-2.5 py-1.5 text-left text-[11px] hover:bg-[#202632] text-[#e2e8f0] hover:text-white transition-colors flex items-center justify-between"
                                            >
                                                <span>مسار فيديو / مرئي</span>
                                                <span className="text-[9px] font-mono text-blue-400">V+</span>
                                            </button>
                                            <div className="h-px bg-[#232834] my-0.5" />
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    handleTriggerAddAudioTrack();
                                                    setIsSidebarAddMenuOpen(false);
                                                }}
                                                className="px-2.5 py-1.5 text-left text-[11px] hover:bg-emerald-500/15 text-[#e2e8f0] hover:text-emerald-300 transition-colors flex items-center justify-between"
                                            >
                                                <span>مسار صوتي</span>
                                                <span className="text-[9px] font-mono text-emerald-400">A+</span>
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Vertically Synced Track Headers List */}
                    <div
                        ref={headersScrollRef}
                        className="flex-1 overflow-hidden flex flex-col"
                    >
                        {tracks.map(track => {
                            const trackFamily: 'visual' | 'audio' = track.type === 'music' ? 'audio' : 'visual';
                            const layerIndex = track.orderIndex;
                            const isActive = track.items.some(i => selectedItemIds.includes(i.id));
                            const isFirstAudioTrack = track.type === 'music' && track.orderIndex === 0;

                            return (
                                <React.Fragment key={track.id}>
                                    {isFirstAudioTrack && (
                                        <div
                                            className="w-52 flex-shrink-0 bg-[#0b0d12] border-r border-b border-[#1f242d] px-2 flex items-center justify-between select-none"
                                            style={{ height: AUDIO_DIVIDER_HEIGHT }}
                                        >
                                            <span className="text-[9px] font-mono font-semibold uppercase tracking-wider text-emerald-400/85">
                                                AUDIO TRACKS
                                            </span>
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleTriggerAddAudioTrack();
                                                }}
                                                className="px-1.5 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 hover:text-emerald-200 border border-emerald-500/35 text-[9px] font-semibold transition-colors flex items-center gap-0.5 cursor-pointer"
                                                title="إضافة مسار صوتي جديد (+ Add Audio Track)"
                                            >
                                                <span>+ إضافة مسار صوتي</span>
                                            </button>
                                        </div>
                                    )}
                                    <div
                                        draggable={layerIndex >= 0 && !track.isLocked}
                                        onDragStart={(e) => handleLayerDragStart(e, layerIndex, trackFamily, Boolean(track.isLocked))}
                                        onDragOver={handleDragOver}
                                        onDrop={(e) => handleLayerDrop(e, layerIndex, trackFamily, Boolean(track.isLocked))}
                                        onContextMenu={(e) => handleHeaderContextMenu(e, track.id)}
                                        className={`relative ${track.isLocked ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'}`}
                                    >
                                        <TrackHeader
                                            track={track}
                                            trackHeight={trackHeight}
                                            isActive={isActive}
                                            onToggleMute={() => handleToggleMute(track.id)}
                                            onToggleSolo={() => handleToggleSolo(track.id)}
                                            onToggleHide={() => handleToggleVisibility(track.id)}
                                            onToggleLock={() => handleToggleLock(track.id)}
                                            onRename={(name) => handleRenameLayer(track.id, name)}
                                            onVolumeChange={(volume) => onTrackVolumeChange?.(track.id, volume)}
                                            onDelete={() => {
                                                if (track.isLocked) {
                                                    toast.error('لا يمكن حذف مسار مقفل');
                                                    return;
                                                }
                                                const layer = resolveLayerForTrack(track.id);
                                                if (layer && onDeleteLayer) {
                                                    onDeleteLayer(layer.id);
                                                }
                                            }}
                                        />
                                    </div>
                                </React.Fragment>
                            );
                        })}

                        {/* Always show AUDIO TRACKS header bar when no audio tracks exist yet so "+ إضافة مسار صوتي" is always discoverable */}
                        {!tracks.some(t => t.type === 'music') && (
                            <div
                                className="w-52 flex-shrink-0 bg-[#0b0d12] border-r border-b border-[#1f242d] px-2 flex items-center justify-between select-none"
                                style={{ height: AUDIO_DIVIDER_HEIGHT }}
                            >
                                <span className="text-[9px] font-mono font-semibold uppercase tracking-wider text-emerald-400/85">
                                    AUDIO TRACKS
                                </span>
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        handleTriggerAddAudioTrack();
                                    }}
                                    className="px-1.5 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 hover:text-emerald-200 border border-emerald-500/35 text-[9px] font-semibold transition-colors flex items-center gap-0.5 cursor-pointer"
                                    title="إضافة مسار صوتي جديد (+ Add Audio Track)"
                                >
                                    <span>+ إضافة مسار صوتي</span>
                                </button>
                            </div>
                        )}
                    </div>
                </div>

                {/* Right Scrollable Area (Tracks) */}
                <div
                    ref={timelineScrollRef}
                    className="flex-1 overflow-auto relative custom-scrollbar bg-[#0d0f14]"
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
                    onDragLeave={(e) => {
                        const nextTarget = e.relatedTarget as Node | null;
                        if (!nextTarget || !e.currentTarget.contains(nextTarget)) {
                            resetDragState(true);
                        }
                    }}
                    onDrop={handleDrop}
                    onMouseMove={handleContainerMouseMove}
                    onMouseLeave={() => setMouseTime(-1)}
                    onClick={handleContainerClick}
                >
                    {/* Time Ruler and Overlay Wrapper */}
                    <div className="sticky top-0 z-30 flex" style={{ width: `${Math.max(viewportWidth, totalDuration * zoomLevel + 100)}px` }}>
                        <div className="w-0 flex-shrink-0" />

                        <div className="flex-1 relative">
                            <MemoTimeRuler
                                zoomLevel={zoomLevel}
                                currentTime={currentTime}
                                onSeek={handleSeek}
                                duration={Math.max(viewportWidth / zoomLevel, totalDuration + 5)}
                                scrollLeft={scrollLeft}
                                scrollLeftRef={scrollLeftRef}
                                viewportWidth={viewportWidth}
                            />

                            {/* Creator Mode Overlay */}
                            {isCreatorMode && (
                                <CreatorModeOverlay
                                    totalDuration={Math.max(totalDuration, 30)}
                                    zoomLevel={zoomLevel}
                                    height={manualLayerCount * trackHeight + 200}
                                    currentTime={currentTime}
                                    onSeek={handleSeek}
                                    scrollLeftRef={scrollLeftRef}
                                    viewportWidth={viewportWidth}
                                />
                            )}
                        </div>
                    </div>

                    {/* Tracks Container */}
                    <div
                        className="relative min-h-full"
                        style={{ width: `${Math.max(viewportWidth, totalDuration * zoomLevel + 100)}px`, minWidth: '100%' }}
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
                            const rawSelection = finishSelection(videoTrackItems, trackLayouts, zoomLevel, isMultiAdd, selectedItemIds);
                            const unlockedSelection = rawSelection.filter(id => {
                                const clip = videoTrackItems.find(i => i.id === id);
                                return clip ? !isTimelineItemLocked(clip) : false;
                            });
                            if (onMultiSelect) {
                                onMultiSelect(unlockedSelection);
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
                            className="absolute top-0 bottom-0 w-px bg-[#f59e0b] z-30 pointer-events-none shadow-[0_0_8px_rgba(245,158,11,0.45)]"
                            style={{ left: `${currentTime * zoomLevel}px` }}
                        />

                        {/* Snap Guide Line */}
                        {snapLineTime !== null && (
                            <div
                                className="absolute top-0 bottom-0 w-px bg-[#38bdf8] z-40 pointer-events-none shadow-[0_0_8px_rgba(56,189,248,0.6)]"
                                style={{ left: `${snapLineTime * zoomLevel}px` }}
                            />
                        )}

                        {/* Razor Cursor */}
                        {
                            activeTool === 'razor' && mouseTime >= 0 && (
                                <div
                                    className="absolute top-0 bottom-0 border-l border-dashed border-amber-400/80 pointer-events-none z-50 flex flex-col items-center"
                                    style={{ left: `${mouseTime * zoomLevel}px` }}
                                >
                                    <div className="absolute -top-4 text-black bg-amber-400 rounded-full p-0.5 shadow-sm">
                                        <Scissors size={12} />
                                    </div>
                                </div>
                            )
                        }

                        {/* Tracks */}
                        <div className="flex flex-col">
                            {tracks.map(track => {
                                const isFirstAudioTrack = track.type === 'music' && track.orderIndex === 0;
                                const isOccupied = track.items.length > 0;

                                return (
                                    <React.Fragment key={track.id}>
                                        {isFirstAudioTrack && (
                                            <div
                                                className="w-full bg-[#0b0d12] border-b border-[#1f242d] relative pointer-events-none flex items-center px-3"
                                                style={{ height: AUDIO_DIVIDER_HEIGHT }}
                                            >
                                                <div className="w-full h-px bg-gradient-to-r from-emerald-500/25 via-[#1f242d] to-transparent" />
                                            </div>
                                        )}
                                        <div
                                            className={`border-b border-[#1a1f29] relative transition-colors group overflow-hidden ${dragOverTrackId === track.id
                                                    ? track.isLocked
                                                        ? 'bg-red-500/[0.08] ring-1 ring-inset ring-red-500/50'
                                                        : (draggedMediaKind === 'visual' && track.type === 'music') ||
                                                            (draggedMediaKind === 'audio' && track.type === 'video')
                                                            ? 'bg-amber-500/[0.06] ring-1 ring-inset ring-amber-500/45'
                                                            : track.type === 'music'
                                                                ? 'bg-emerald-500/[0.08] ring-1 ring-inset ring-emerald-500/55'
                                                                : 'bg-blue-500/[0.08] ring-1 ring-inset ring-blue-500/55'
                                                    : isOccupied
                                                        ? 'bg-[#101319] hover:bg-[#131720]'
                                                        : 'bg-[#0c0e13] hover:bg-[#11151d]'
                                                } ${activeTool === 'razor' ? 'cursor-crosshair' : ''} ${track.isLocked ? 'bg-[#0e1015]' : ''}`}
                                            style={{ height: trackHeight }}
                                            onContextMenu={(e) => handleHeaderContextMenu(e, track.id)}
                                            onDragOver={(e) => {
                                                handleDragOver(e, track.type, track.id);
                                            }}
                                            onDrop={(e) => {
                                                handleDrop(e, track.type, track.id);
                                            }}
                                        >
                                            {/* Drag-Over Track Compatibility Feedback Badge */}
                                            {dragOverTrackId === track.id && (
                                                <div className="sticky left-3 top-1.5 z-40 inline-flex items-center pointer-events-none select-none">
                                                    {track.isLocked ? (
                                                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-red-500/20 border border-red-500/40 text-red-300 shadow-sm">
                                                            مسار مقفل — سيتم التوجيه لمسار متاح
                                                        </span>
                                                    ) : draggedMediaKind === 'visual' && track.type === 'music' ? (
                                                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 shadow-sm">
                                                            ملف مرئي — سيتم وضعه تلقائياً في مسار الفيديو المتوافق (V)
                                                        </span>
                                                    ) : draggedMediaKind === 'audio' && track.type === 'video' ? (
                                                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 shadow-sm">
                                                            ملف صوتي — سيتم وضعه تلقائياً في مسار الصوت المتوافق (A)
                                                        </span>
                                                    ) : (
                                                        <span
                                                            className={`text-[10px] font-semibold px-2 py-0.5 rounded border shadow-sm ${track.type === 'music'
                                                                    ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                                                                    : 'bg-blue-500/20 border-blue-500/40 text-blue-300'
                                                                }`}
                                                        >
                                                            {track.type === 'music'
                                                                ? `أفلت للإضافة إلى المسار الصوتي A${track.orderIndex + 1}`
                                                                : `أفلت للإضافة إلى المسار المرئي V${track.orderIndex + 1}`}
                                                        </span>
                                                    )}
                                                </div>
                                            )}
                                            {/* Subtle Time Grid Lines */}
                                            <div
                                                className="absolute inset-0 pointer-events-none opacity-[0.04]"
                                                style={{
                                                    backgroundImage: 'linear-gradient(to right, #94a3b8 1px, transparent 1px)',
                                                    backgroundSize: `${zoomLevel}px 100%`
                                                }}
                                            />

                                            {/* Empty Track Drop-Target Guidance */}
                                            {!isOccupied && !track.isLocked && (
                                                <div
                                                    className="sticky left-3 h-full inline-flex items-center gap-2 pointer-events-none select-none opacity-45 group-hover:opacity-75 transition-opacity"
                                                >
                                                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-dashed border-[#262f40] text-[#64748b] bg-[#11151e]/70">
                                                        {track.type === 'music'
                                                            ? `A${track.orderIndex + 1} • مسار صوتي متاح (تعليق صوتي • موسيقى • مؤثرات)`
                                                            : `V${track.orderIndex + 1} • مسار مرئي متاح (فيديو • صور • موشن • نصوص)`}
                                                    </span>
                                                </div>
                                            )}

                                            {/* Locked Track Hatch Overlay */}
                                            {track.isLocked && (
                                                <div
                                                    className="absolute inset-0 pointer-events-none opacity-[0.04] z-30"
                                                    style={{
                                                        backgroundImage: 'repeating-linear-gradient(45deg, #ffffff 0, #ffffff 1px, transparent 0, transparent 10px)',
                                                    }}
                                                />
                                            )}

                                            {/* Inline Ripple Close-Gap Pills (click to snap gap shut & pull synced clips left) */}
                                            {(gapsByTrack.get(track.id) || []).map(gap => {
                                                const gapLeft = gap.start * zoomLevel;
                                                const gapWidth = gap.duration * zoomLevel;
                                                if (gapWidth < 28) return null;
                                                return (
                                                    <button
                                                        key={gap.id}
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleCloseSingleGap(gap.start, gap.end);
                                                        }}
                                                        style={{ left: `${gapLeft}px`, width: `${gapWidth}px` }}
                                                        className="absolute top-1.5 bottom-1.5 z-10 flex items-center justify-center rounded border border-dashed border-[#00B4D8]/45 bg-[#00B4D8]/[0.07] hover:bg-[#00B4D8]/20 hover:border-[#00B4D8] text-[#38bdf8] transition-all cursor-pointer group/gap overflow-hidden"
                                                        title={`اضغط لقفل الفراغ (-${gap.duration.toFixed(1)}s) ونقل الفيديو والصوت والكابشن معاً`}
                                                    >
                                                        {gapWidth >= 95 ? (
                                                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-[#03131F]/85 border border-[#00B4D8]/40 whitespace-nowrap shadow">
                                                                ⇆ قفل الفراغ (-{gap.duration.toFixed(1)}s)
                                                            </span>
                                                        ) : (
                                                            <span className="text-[10px] font-mono font-bold">⇆</span>
                                                        )}
                                                    </button>
                                                );
                                            })}

                                            {/* Items */}
                                            {getVisibleItems(track.items, viewport).map(item => {
                                                const safeDuration = (Number.isFinite(item.duration) && item.duration > 0) ? item.duration : 5;
                                                const width = Math.max(2, safeDuration * zoomLevel);
                                                const left = item.start * zoomLevel;
                                                const isSelected = (activeBlockId && item.blockId === activeBlockId) || selectedItemIds.includes(item.id);
                                                const isSoloMuted = track.type === 'music' && soloTrackIds.size > 0 && !track.isSolo;
                                                const isClipMuted = Boolean(item.isMuted || track.isMuted || isSoloMuted);
                                                const isDimmed = Boolean(track.isHidden || isClipMuted);

                                                return (
                                                    <div
                                                        key={item.id}
                                                        className={`absolute top-1 bottom-1 group/item z-10 ${isSelected ? 'z-20' : ''} ${isDimmed ? 'opacity-55' : ''} ${track.isLocked ? 'cursor-not-allowed' : (activeTool === 'razor' ? 'cursor-crosshair' : 'cursor-pointer')}`}
                                                        style={{ left: `${left}px`, width: `${width}px` }}
                                                        draggable={activeTool !== 'razor' && !track.isLocked}
                                                        onDragStart={(e) => {
                                                            if (activeTool !== 'razor' && !track.isLocked) {
                                                                handleDragStart(e, item.id, track.type, item.start);
                                                            }
                                                        }}
                                                        onDragEnd={() => {
                                                            setDragTargetIndex(null);
                                                            resetDragState();
                                                        }}
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            if (activeTool === 'razor') {
                                                                if (track.isLocked) return;
                                                                if (!timelineScrollRef.current) return;
                                                                const rect = timelineScrollRef.current.getBoundingClientRect();
                                                                const x = e.clientX - rect.left + scrollLeftRef.current;
                                                                const clickTime = Math.max(0, x / zoomLevel);
                                                                onSplit?.(item.id, clickTime, track.type);
                                                                onToolChange?.('select');
                                                            } else {
                                                                onVideoClick?.(item.id, e);
                                                            }
                                                        }}
                                                    >
                                                        {/* Item Content */}
                                                        <div className="h-full w-full relative overflow-hidden rounded-[4px]">
                                                            {/* Hover Delete Action */}
                                                            {!track.isLocked && (
                                                                <button
                                                                    className="absolute top-1 right-2.5 p-1 bg-[#0b0d12]/85 hover:bg-rose-600 text-[#cbd5e1] hover:text-white rounded opacity-0 group-hover/item:opacity-100 transition-all z-30 border border-white/10"
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        handleDeleteVideoItem(item.id);
                                                                    }}
                                                                    title="حذف العنصر (Delete Clip)"
                                                                >
                                                                    <Trash2 size={11} />
                                                                </button>
                                                            )}

                                                            {track.type === 'music' ? (
                                                                (() => {
                                                                    const isVoice = item.type === 'voice';
                                                                    const isSfx = item.type === 'sfx' || item.type === 'audio';
                                                                    const audioTheme = isVoice
                                                                        ? {
                                                                            badge: 'VOICE',
                                                                            bg: 'bg-[#10231f]',
                                                                            border: isSelected ? 'border-[#10b981] ring-1 ring-[#10b981]' : 'border-[#193b33] hover:border-[#10b981]/60',
                                                                            badgeBg: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35',
                                                                            waveColor: '#10b981',
                                                                            waveProgress: '#34d399',
                                                                        }
                                                                        : isSfx
                                                                            ? {
                                                                                badge: 'SFX',
                                                                                bg: 'bg-[#23131b]',
                                                                                border: isSelected ? 'border-[#f43f5e] ring-1 ring-[#f43f5e]' : 'border-[#3d1d2b] hover:border-[#f43f5e]/60',
                                                                                badgeBg: 'bg-rose-500/20 text-rose-300 border-rose-500/35',
                                                                                waveColor: '#f43f5e',
                                                                                waveProgress: '#fb7185',
                                                                            }
                                                                            : {
                                                                                badge: 'MUSIC',
                                                                                bg: 'bg-[#101d2c]',
                                                                                border: isSelected ? 'border-[#0ea5e9] ring-1 ring-[#0ea5e9]' : 'border-[#1c324a] hover:border-[#0ea5e9]/60',
                                                                                badgeBg: 'bg-sky-500/20 text-sky-300 border-sky-500/35',
                                                                                waveColor: '#0ea5e9',
                                                                                waveProgress: '#38bdf8',
                                                                            };

                                                                    const mediaUrl = getMediaUrl(item);

                                                                    return (
                                                                        <div className={`w-full h-full rounded-[4px] border flex flex-col justify-between overflow-hidden relative select-none transition-colors ${audioTheme.bg} ${audioTheme.border}`}>
                                                                            {/* Top Metadata Bar */}
                                                                            <div className="flex items-center justify-between px-2 pt-1 pb-0.5 z-10 w-full shrink-0 bg-black/25 border-b border-white/5">
                                                                                <div className="flex items-center gap-1.5 min-w-0 pr-1">
                                                                                    <span className={`px-1 py-0.2 rounded text-[8px] font-mono font-bold border shrink-0 ${audioTheme.badgeBg}`}>
                                                                                        {audioTheme.badge}
                                                                                    </span>
                                                                                    {isClipMuted ? (
                                                                                        <VolumeX size={10} className="text-rose-400 shrink-0" />
                                                                                    ) : (
                                                                                        <Volume2 size={10} className="text-[#94a3b8] shrink-0" />
                                                                                    )}
                                                                                    <span
                                                                                        className="text-[11px] font-medium text-[#f1f5f9] truncate max-w-[160px]"
                                                                                        title={getAudioDisplayName(item)}
                                                                                    >
                                                                                        {getAudioDisplayName(item)}
                                                                                    </span>
                                                                                </div>
                                                                                <div className="flex items-center gap-1 shrink-0 pr-5">
                                                                                    {width >= 120 && (
                                                                                        <button
                                                                                            type="button"
                                                                                            onClick={(e) => {
                                                                                                e.stopPropagation();
                                                                                                const next = waveformStyle === 'bars' ? 'smooth' : waveformStyle === 'smooth' ? 'cyber' : 'bars';
                                                                                                setWaveformStyle(next);
                                                                                                if (typeof window !== 'undefined') localStorage.setItem('muejam_waveform_style', next);
                                                                                            }}
                                                                                            className="px-1 py-0.2 rounded bg-black/35 hover:bg-white/10 text-[8px] font-mono text-[#cbd5e1] border border-white/5 transition-colors flex items-center gap-0.5 select-none"
                                                                                            title={`نمط الموجة: ${waveformStyle}`}
                                                                                        >
                                                                                            <Activity size={8} />
                                                                                            <span className="capitalize">{waveformStyle}</span>
                                                                                        </button>
                                                                                    )}
                                                                                    <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-black/45 text-[#cbd5e1]">
                                                                                        {safeDuration.toFixed(1)}s
                                                                                    </span>
                                                                                </div>
                                                                            </div>

                                                                            {/* Waveform Body */}
                                                                            <div className="w-full flex-1 min-h-0 relative px-1 pb-0.5 flex items-center">
                                                                                {mediaUrl ? (
                                                                                    <WaveformSegment
                                                                                        audioUrl={mediaUrl}
                                                                                        duration={item.duration}
                                                                                        isPlaying={isPlaying && currentTime >= item.start && currentTime < item.start + item.duration}
                                                                                        color={audioTheme.waveColor}
                                                                                        progressColor={audioTheme.waveProgress}
                                                                                        zoomLevel={zoomLevel}
                                                                                        playbackTime={Math.max(0, currentTime - item.start)}
                                                                                        waveformStyle={waveformStyle}
                                                                                        onSeek={(t) => handleSeek(item.start + t)}
                                                                                        onTrim={(id, s, e) => {
                                                                                            if (track.isLocked) {
                                                                                                toast.error('لا يمكن تعديل عنصر في مسار مقفل');
                                                                                                return;
                                                                                            }
                                                                                            const newDur = Math.max(0.2, e - s);
                                                                                            const before = { videoTrackItems };
                                                                                            onVideoTrackUpdate?.(prev =>
                                                                                                prev.map(x => x.id === id ? { ...x, duration: newDur, mediaStartOffset: s } : x)
                                                                                                , { action: 'TRIM_ITEMS', before });
                                                                                        }}
                                                                                        onDelete={(id) => {
                                                                                            if (track.isLocked) {
                                                                                                toast.error('لا يمكن حذف عنصر في مسار مقفل');
                                                                                                return;
                                                                                            }
                                                                                            const before = { videoTrackItems };
                                                                                            onVideoTrackUpdate?.(prev => prev.filter(x => x.id !== id), { action: 'DELETE_ITEMS', before });
                                                                                            onMultiSelect?.((selectedItemIds || []).filter(x => x !== id));
                                                                                        }}
                                                                                        segmentId={item.id}
                                                                                        onClick={(e) => onVideoClick?.(item.id, e)}
                                                                                        onDurationLoaded={(dur) => {
                                                                                            if (!Number.isFinite(dur) || dur <= 0) return;
                                                                                            onVideoTrackUpdate?.(prev => {
                                                                                                const target = prev.find(x => x.id === item.id);
                                                                                                if (!target || target.isDurationResolved) return prev;
                                                                                                return prev.map(x =>
                                                                                                    x.id === item.id ? { ...x, duration: dur, sourceDuration: dur, isDurationResolved: true } : x
                                                                                                );
                                                                                            }, { silent: true });
                                                                                        }}
                                                                                        quality={settings.waveformQuality}
                                                                                    />
                                                                                ) : (
                                                                                    <div className="w-full h-px bg-white/15" />
                                                                                )}
                                                                            </div>
                                                                        </div>
                                                                    );
                                                                })()
                                                            ) : (track.type === 'image' || track.type === 'video') ? (
                                                                (() => {
                                                                    // 1. Text / Subtitle Clip Card
                                                                    if (item.type === 'text' || item.type === 'subtitle') {
                                                                        return (
                                                                            <div
                                                                                className={`w-full h-full rounded-[4px] border flex flex-col justify-between overflow-hidden relative bg-[#1c162b] ${isSelected
                                                                                        ? 'border-[#8b5cf6] ring-1 ring-[#8b5cf6]'
                                                                                        : 'border-[#33264f] hover:border-[#8b5cf6]/60'
                                                                                    }`}
                                                                            >
                                                                                <div className="flex items-center justify-between px-2 py-1 bg-black/25 border-b border-white/5">
                                                                                    <div className="flex items-center gap-1.5 min-w-0">
                                                                                        <span className="px-1 py-0.2 rounded bg-violet-500/20 text-violet-300 border border-violet-500/35 text-[8px] font-mono font-bold shrink-0">
                                                                                            TEXT
                                                                                        </span>
                                                                                        <span className="truncate text-[11px] font-medium text-[#f1f5f9]">
                                                                                            {item.content || 'نص'}
                                                                                        </span>
                                                                                    </div>
                                                                                    <span className="text-[9px] font-mono px-1 rounded bg-black/45 text-[#cbd5e1] shrink-0 mr-4">
                                                                                        {safeDuration.toFixed(1)}s
                                                                                    </span>
                                                                                </div>
                                                                                <div className="flex-1 flex items-center px-2 text-[10px] text-violet-200/75 truncate">
                                                                                    {item.content || 'Text Layer'}
                                                                                </div>
                                                                            </div>
                                                                        );
                                                                    }

                                                                    // 2. Audio Item on Visual Track Fallback
                                                                    if (item.type === 'voice' || item.type === 'audio' || item.type === 'sfx' || item.type === 'music') {
                                                                        return (
                                                                            <div
                                                                                className={`w-full h-full rounded-[4px] border flex items-center justify-between px-2 overflow-hidden bg-[#10231f] ${isSelected ? 'border-[#10b981] ring-1 ring-[#10b981]' : 'border-[#193b33]'
                                                                                    }`}
                                                                            >
                                                                                <div className="flex items-center gap-1.5 min-w-0">
                                                                                    <span className="px-1 py-0.2 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 text-[8px] font-mono font-bold shrink-0">
                                                                                        AUDIO
                                                                                    </span>
                                                                                    <span className="truncate text-xs font-medium text-white/90">
                                                                                        {item.content || 'Audio Clip'}
                                                                                    </span>
                                                                                </div>
                                                                                <span className="text-[9px] font-mono px-1 rounded bg-black/45 text-[#cbd5e1] shrink-0 mr-4">
                                                                                    {safeDuration.toFixed(1)}s
                                                                                </span>
                                                                            </div>
                                                                        );
                                                                    }

                                                                    // 3. Motion Graphics / Remotion Scene Card (Distinct Warm Amber/Gold NLE Card)
                                                                    if (item.motionGraphics || (item as any).remotionScene) {
                                                                        const mgDoc = item.motionGraphics;
                                                                        const sceneTitle = mgDoc?.name || item.name || item.content || 'Motion Scene';
                                                                        const elementCount = Array.isArray(mgDoc?.elements) ? mgDoc.elements.length : 0;
                                                                        const sceneElements = Array.isArray(mgDoc?.elements) ? mgDoc.elements.slice(0, 4) : [];

                                                                        return (
                                                                            <div
                                                                                className={`w-full h-full rounded-[4px] border flex flex-col justify-between overflow-hidden relative bg-[#21190f] ${isSelected
                                                                                        ? 'border-[#f59e0b] ring-1 ring-[#f59e0b]'
                                                                                        : 'border-[#453218] hover:border-[#f59e0b]/60'
                                                                                    }`}
                                                                            >
                                                                                {/* Top Metadata Strip */}
                                                                                <div className="flex items-center justify-between px-2 py-1 bg-black/30 border-b border-amber-500/15 z-10">
                                                                                    <div className="flex items-center gap-1.5 min-w-0">
                                                                                        <span className="px-1 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[8px] font-mono font-bold uppercase shrink-0">
                                                                                            {(item as any).remotionScene ? 'REMOTION' : 'SCENE'}
                                                                                        </span>
                                                                                        <span
                                                                                            className="truncate text-[11px] font-semibold text-amber-100"
                                                                                            title={sceneTitle}
                                                                                        >
                                                                                            {sceneTitle}
                                                                                        </span>
                                                                                    </div>
                                                                                    <div className="flex items-center gap-1 shrink-0 mr-4">
                                                                                        {elementCount > 0 && width >= 150 && (
                                                                                            <span
                                                                                                className="text-[9px] font-mono px-1 py-0.2 rounded bg-amber-500/15 text-amber-200 border border-amber-500/25"
                                                                                                title={`مشهد مركب يحتوي على ${elementCount} عناصر قابلة للتحرير`}
                                                                                            >
                                                                                                {elementCount} عناصر
                                                                                            </span>
                                                                                        )}
                                                                                        <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-black/50 text-amber-100/90">
                                                                                            {safeDuration.toFixed(1)}s
                                                                                        </span>
                                                                                    </div>
                                                                                </div>

                                                                                {/* Nested Elements Micro-Timeline Preview */}
                                                                                <div className="flex-1 flex flex-col justify-center gap-0.5 px-2 py-1 relative">
                                                                                    {sceneElements.length > 0 ? (
                                                                                        sceneElements.map((el: any, idx: number) => {
                                                                                            const elStartPct = Math.max(0, Math.min(95, ((el.startTime || 0) / safeDuration) * 100));
                                                                                            const elDurPct = Math.max(5, Math.min(100 - elStartPct, ((el.duration || safeDuration) / safeDuration) * 100));
                                                                                            return (
                                                                                                <div key={el.id || idx} className="w-full h-1 bg-black/30 rounded-full overflow-hidden relative">
                                                                                                    <div
                                                                                                        className="absolute top-0 bottom-0 bg-amber-400/55 rounded-full"
                                                                                                        style={{ left: `${elStartPct}%`, width: `${elDurPct}%` }}
                                                                                                    />
                                                                                                </div>
                                                                                            );
                                                                                        })
                                                                                    ) : (
                                                                                        <span className="text-[9px] text-amber-200/60 font-mono truncate">
                                                                                            Interactive Motion Scene
                                                                                        </span>
                                                                                    )}
                                                                                </div>
                                                                            </div>
                                                                        );
                                                                    }

                                                                    // 4. Video & Image Media Clips
                                                                    const mediaUrl = getMediaUrl(item);
                                                                    const isImageClip = item.type === 'image' || (mediaUrl ? MediaClassifier.isImage(mediaUrl) : false);
                                                                    const isVideoClip = !isImageClip;
                                                                    const rawClipTitle = item.name || (mediaUrl ? decodeURIComponent(mediaUrl.split('/').pop()?.split('?')[0] || '') : '') || (isImageClip ? 'Image' : 'Video');

                                                                    return (
                                                                        <div
                                                                            className={`w-full h-full rounded-[4px] border overflow-hidden relative flex flex-col justify-between ${isImageClip ? 'bg-[#112226]' : 'bg-[#131c2b]'
                                                                                } ${isSelected
                                                                                    ? isImageClip
                                                                                        ? 'border-[#14b8a6] ring-1 ring-[#14b8a6]'
                                                                                        : 'border-[#3b82f6] ring-1 ring-[#3b82f6]'
                                                                                    : isImageClip
                                                                                        ? 'border-[#1e3f46] hover:border-[#14b8a6]/60'
                                                                                        : 'border-[#233554] hover:border-[#3b82f6]/60'
                                                                                }`}
                                                                        >
                                                                            {/* Filmstrip / Thumbnail Background */}
                                                                            {mediaUrl && (
                                                                                <div className="absolute inset-0 z-0 opacity-65">
                                                                                    <BufferedTimelineMedia mediaUrl={mediaUrl} isVideo={isVideoClip} item={item} />
                                                                                </div>
                                                                            )}

                                                                            {/* Top Metadata Strip */}
                                                                            <div className="relative z-10 flex items-center justify-between px-2 py-1 bg-gradient-to-b from-black/75 via-black/45 to-transparent">
                                                                                <div className="flex items-center gap-1.5 min-w-0">
                                                                                    <span
                                                                                        className={`px-1 py-0.2 rounded text-[8px] font-mono font-bold uppercase border shrink-0 ${isImageClip
                                                                                                ? 'bg-teal-500/25 text-teal-200 border-teal-500/40'
                                                                                                : 'bg-blue-500/25 text-blue-200 border-blue-500/40'
                                                                                            }`}
                                                                                    >
                                                                                        {isImageClip ? 'IMG' : 'VID'}
                                                                                    </span>
                                                                                    {isVideoClip && isClipMuted && (
                                                                                        <VolumeX size={10} className="text-rose-400 shrink-0" />
                                                                                    )}
                                                                                    <span
                                                                                        className="text-[11px] font-medium text-white/95 truncate drop-shadow-sm"
                                                                                        title={rawClipTitle}
                                                                                    >
                                                                                        {formatReadableMediaName(rawClipTitle, {
                                                                                            kind: isImageClip ? 'image' : 'video',
                                                                                        })}
                                                                                    </span>
                                                                                </div>
                                                                                <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-black/60 text-white/90 shrink-0 mr-4">
                                                                                    {safeDuration.toFixed(1)}s
                                                                                </span>
                                                                            </div>
                                                                        </div>
                                                                    );
                                                                })()
                                                            ) : (
                                                                <div className="p-2 text-xs truncate text-gray-300">
                                                                    {item.content}
                                                                </div>
                                                            )}

                                                            {/* Entrance Animation Region */}
                                                            {item.animation?.in && item.animation.in.type && item.animation.in.type !== 'none' && (
                                                                <div
                                                                    className="absolute left-0 top-0 bottom-0 z-20 flex items-center px-1.5 bg-gradient-to-r from-emerald-500/45 via-emerald-500/15 to-transparent border-l-2 border-emerald-400 cursor-pointer group/anim hover:brightness-125 transition-all select-none"
                                                                    style={{
                                                                        width: `${Math.min(Math.max((item.animation.in.duration || 0.5) * zoomLevel, 16), Math.max(item.duration * zoomLevel * 0.4, 16))}px`,
                                                                    }}
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        onVideoClick?.(item.id, e);
                                                                    }}
                                                                    title={`حركة الدخول: ${item.animation.in.type} (${item.animation.in.duration}s${item.animation.in.direction ? ` - ${item.animation.in.direction}` : ''})`}
                                                                >
                                                                    {item.duration * zoomLevel >= 120 && (
                                                                        <span className="text-[9px] font-bold text-emerald-200 flex items-center gap-0.5 drop-shadow-sm font-mono truncate pointer-events-none">
                                                                            <span>IN:</span>
                                                                            <span className="capitalize">{item.animation.in.type}</span>
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            )}

                                                            {/* Exit Animation Region */}
                                                            {item.animation?.out && item.animation.out.type && item.animation.out.type !== 'none' && (
                                                                <div
                                                                    className="absolute right-0 top-0 bottom-0 z-20 flex items-center justify-end px-1.5 bg-gradient-to-l from-amber-500/45 via-amber-500/15 to-transparent border-r-2 border-amber-400 cursor-pointer group/anim hover:brightness-125 transition-all select-none"
                                                                    style={{
                                                                        width: `${Math.min(Math.max((item.animation.out.duration || 0.5) * zoomLevel, 16), Math.max(item.duration * zoomLevel * 0.4, 16))}px`,
                                                                    }}
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        onVideoClick?.(item.id, e);
                                                                    }}
                                                                    title={`حركة الخروج: ${item.animation.out.type} (${item.animation.out.duration}s${item.animation.out.direction ? ` - ${item.animation.out.direction}` : ''})`}
                                                                >
                                                                    {item.duration * zoomLevel >= 120 && (
                                                                        <span className="text-[9px] font-bold text-amber-200 flex items-center gap-0.5 drop-shadow-sm font-mono truncate pointer-events-none">
                                                                            <span className="capitalize">{item.animation.out.type}</span>
                                                                            <span>:OUT</span>
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            )}

                                                            {/* Loading Overlay for Generating Blocks */}
                                                            {item.isGenerating && item.audioUrl && (
                                                                <div className="absolute inset-0 bg-black/50 flex items-center justify-center backdrop-blur-sm z-20">
                                                                    <div className="flex items-center gap-2 text-white text-xs font-bold">
                                                                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                                                        <span>جاري التحديث...</span>
                                                                    </div>
                                                                </div>
                                                            )}

                                                            {/* Flush Interior NLE Trim Handles (No Overlap Between Adjacent Clips) */}
                                                            <div
                                                                className={`absolute left-0 top-0 bottom-0 w-2.5 hover:bg-white/20 cursor-ew-resize z-40 group/handle flex items-center justify-center transition-opacity opacity-0 group-hover/item:opacity-100 ${isSelected ? '!opacity-95' : ''}`}
                                                                draggable={false}
                                                                onPointerDown={(e) => e.stopPropagation()}
                                                                onMouseDown={(e) => { e.stopPropagation(); if (track.isLocked) return; handleResizeStart(e, item, 'start'); }}
                                                                title="سحب لتعديل بداية المقطع (Trim In)"
                                                            >
                                                                <div className="w-0.5 h-5 bg-white/85 rounded-full pointer-events-none" />
                                                            </div>

                                                            <div
                                                                className={`absolute right-0 top-0 bottom-0 w-2.5 hover:bg-white/20 cursor-ew-resize z-40 group/handle flex items-center justify-center transition-opacity opacity-0 group-hover/item:opacity-100 ${isSelected ? '!opacity-95' : ''}`}
                                                                draggable={false}
                                                                onPointerDown={(e) => e.stopPropagation()}
                                                                onMouseDown={(e) => { e.stopPropagation(); if (track.isLocked) return; handleResizeStart(e, item, 'end'); }}
                                                                title="سحب لتعديل نهاية المقطع (Trim Out)"
                                                            >
                                                                <div className="w-0.5 h-5 bg-white/85 rounded-full pointer-events-none" />
                                                            </div>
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
                                                        className={`absolute top-2 bottom-2 z-30 flex items-center justify-between rounded px-1.5 cursor-pointer select-none group/trans transition-all ${isSelected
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
                                    </React.Fragment>
                                );
                            })}
                            {!tracks.some(t => t.type === 'music') && (
                                <div
                                    className="w-full bg-[#0b0d12] border-b border-[#1f242d] relative pointer-events-none flex items-center px-3"
                                    style={{ height: AUDIO_DIVIDER_HEIGHT }}
                                >
                                    <div className="w-full h-px bg-gradient-to-r from-emerald-500/25 via-[#1f242d] to-transparent" />
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </div >
    );
});

export default Timeline;