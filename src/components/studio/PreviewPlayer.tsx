import React, { useEffect, useRef, useState, useMemo } from 'react';
import { useAssetBuffer } from './hooks/useAssetBuffer';
import { MediaClassifier } from '@/lib/media/MediaClassifier';
import { detectTextDirection, formatSubtitleLines } from '@/lib/subtitleSegmentation';
import { calculateResponsiveFontSize } from '@/lib/subtitleLayout';
import { Play, Pause, SkipBack, SkipForward, Maximize, Volume2 } from 'lucide-react';
import Moveable from 'react-moveable';

interface PreviewPlayerProps {
    // Multi-layer support
    layers?: any[];
    activeId?: string | null;

    // Legacy/Single Item support
    activeMedia?: { id?: string; url: string; type: string; start: number; volume?: number; mediaStartOffset?: number } | null;

    isPlaying?: boolean;
    currentTime?: number;
    onPlayPause?: () => void;
    onSeek?: (time: number) => void;
    onVolumeChange?: (volume: number) => void;
    playbackRate?: number;
    activeTextItems?: { id: string; content: string; style: any; animation?: any; start?: number; duration?: number }[];
    onTextUpdate?: (id: string, newStyle: any) => void;
    aspectRatio?: number;
    activeTransform?: { scale: number; x: number; y: number; rotation: number; baseWidthPercent?: number; baseHeightPercent?: number }; // x/y are percentages (0-100), Center=50,50
    onTransformUpdate?: (transform: { scale: number; x: number; y: number; rotation: number; baseWidthPercent?: number; baseHeightPercent?: number }) => void;
    onEditItem?: (id: string | null, type?: 'text' | 'media') => void;
    onMediaMetaUpdate?: (id: string, meta: { w: number; h: number; dur?: number }) => void;
    globalFilter?: string;
    canvasSettings?: { bgColor: string; blur: boolean; safeZone: string; padding: string };
}

// Helper to normalize transform (Fix Legacy 0,0 -> 50,50)
const normalizeTransform = (t?: any) => {
    return {
        scale: t?.scale ?? 1,
        rotation: t?.rotation ?? 0,
        x: t?.x ?? 50,
        y: t?.y ?? 50,
        baseWidthPercent: t?.baseWidthPercent,
        baseHeightPercent: t?.baseHeightPercent,
    };
};

const globalVideoPool = new Map<string, HTMLVideoElement>();

const MediaLayer: React.FC<{
    item: any;
    currentTime: number;
    isPlaying: boolean;
    playbackRate: number;
    isActive: boolean;
    isBackground?: boolean;
    onMeta?: (id: string, meta: { w: number; h: number; dur?: number }) => void;
    isDraggingRef?: React.MutableRefObject<boolean>;
    currentX?: number;
    currentY?: number;
    videoPoolKey?: string;
}> = ({ item, currentTime, isPlaying, playbackRate, isActive, isDraggingRef, isBackground, onMeta, currentX = 50, currentY = 50, videoPoolKey }) => {
    
    // [DIAGNOSTIC] Log Component Mount/Unmount and Video Audit
    useEffect(() => {
        console.log("[MediaLayer] MOUNT COMPONENT", item.id, "poolKey:", videoPoolKey);
        const videos = document.querySelectorAll("video");
        console.log(
            "[VIDEO AUDIT]",
            [...videos].map(v => ({
                src: v.currentSrc,
                preload: v.preload
            }))
        );

        return () => {
            console.log("[MediaLayer] UNMOUNT COMPONENT", item.id, "poolKey:", videoPoolKey);
        };
    }, []); // Empty dependency array to only log true mounts/unmounts

    const videoRef = useRef<HTMLVideoElement | null>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const lastSourceRef = useRef<string>();

    const fit = item.fit ?? (isBackground ? 'cover' : 'contain');
    const src = item.url || item.source || item.audioUrl;
    const isBlob = src?.startsWith('blob:');
    const bufferedUrl = useAssetBuffer(isBlob ? undefined : src);
    const finalSrc = isBlob ? src : (bufferedUrl || '');

    const customPos = isBackground ? `${currentX}% ${currentY}%` : 'center';
    const objectFit = fit === 'native' ? 'none' : (fit === 'contain' ? 'contain' : 'cover');

    const mediaStyle: React.CSSProperties = {
        width: '100%',
        height: '100%',
        objectFit: objectFit as any,
        objectPosition: customPos,
        pointerEvents: 'none',
        userSelect: 'none',
        filter: item.adjustments
            ? [
                `brightness(${item.adjustments.brightness ?? 1})`,
                `contrast(${item.adjustments.contrast ?? 1})`,
                `saturate(${item.adjustments.saturation ?? 1})`,
                `blur(${item.adjustments.blur ?? 0}px)`
            ].join(' ')
            : undefined,
    };

    const wrapperStyle: React.CSSProperties = {
        position: 'relative',
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: item.layerIndex || 0,
        opacity: item.type === 'text' ? 1 : (item.opacity ?? 1),
    };

    const isGraphicImage = MediaClassifier.isImage(item) || MediaClassifier.isImage(finalSrc) || MediaClassifier.isImage(src);

    // Video Pool Management and Sync Logic
    useEffect(() => {
        if ((item.type === 'video' || item.type === 'scene') && !isGraphicImage) {
            if (!videoPoolKey || !containerRef.current) return;

            let video = globalVideoPool.get(videoPoolKey);
            if (!video) {
                video = document.createElement('video');
                video.playsInline = true;
                video.preload = "auto";
                
                // Add event listener once to update meta
                video.addEventListener('loadedmetadata', (e) => {
                    const v = e.currentTarget as HTMLVideoElement;
                    onMeta?.(item.id, { w: v.videoWidth, h: v.videoHeight, dur: v.duration });
                });
                
                globalVideoPool.set(videoPoolKey, video);
            }

            // Sync Source
            if (finalSrc && lastSourceRef.current !== finalSrc) {
                video.src = finalSrc;
                lastSourceRef.current = finalSrc;
                console.log("[MediaLayer] VIDEO SRC SET TO:", finalSrc);
            }
            
            // Periodically log the source to prove it's a blob
            if (!video.dataset.loggedSrc) {
                video.dataset.loggedSrc = "true";
                setTimeout(() => {
                    console.log("[MediaLayer] VIDEO CURRENT SRC AFTER 5 SEC:", video.currentSrc);
                }, 5000);
            }

            // Sync Styles
            Object.assign(video.style, mediaStyle);
            video.muted = !isPlaying;

            // Handle play/pause state FIRST
            if (isPlaying && video.paused) {
                video.playbackRate = playbackRate;
                video.play().catch(() => { });
            } else if (!isPlaying && !video.paused) {
                video.pause();
            }

            if (isDraggingRef?.current) return;

            // Sync Timeline Position
            const offset = (typeof item.mediaStartOffset === 'number' && !isNaN(item.mediaStartOffset)) ? item.mediaStartOffset : 0;
            const timelineElapsed = Math.max(0, currentTime - item.start);
            const rawTargetTime = offset + (timelineElapsed * playbackRate);

            let finalTime = rawTargetTime;
            if (item.sourceDuration) {
                const epsilon = 0.04;
                if (finalTime >= item.sourceDuration) {
                    finalTime = Math.max(0, item.sourceDuration - epsilon);
                }
            }
            finalTime = Math.max(0, finalTime);

            const driftThreshold = isPlaying ? 0.2 : 0.03;
            
            if (Math.abs(video.currentTime - finalTime) > driftThreshold) {
                const now = performance.now();
                if (!isPlaying) {
                    // @ts-ignore
                    if (now - (video._lastScrubTime || 0) < 32) {
                        return;
                    }
                    // @ts-ignore
                    video._lastScrubTime = now;
                }
                video.currentTime = finalTime;
            }

            if (Math.abs(video.playbackRate - playbackRate) > 0.01) {
                video.playbackRate = playbackRate;
            }

            let currentVolume = item.volume ?? 1;
            if (item.fadeIn && timelineElapsed < item.fadeIn) {
                currentVolume *= (timelineElapsed / item.fadeIn);
            } else if (item.fadeOut && timelineElapsed > item.duration - item.fadeOut) {
                const fadeOutElapsed = timelineElapsed - (item.duration - item.fadeOut);
                currentVolume *= (1 - (fadeOutElapsed / item.fadeOut));
            }
            if (item.isMuted) currentVolume = 0;
            video.volume = Math.max(0, Math.min(1, currentVolume));

            // Ensure video is in DOM
            if (video.parentElement !== containerRef.current) {
                containerRef.current.appendChild(video);
            }
            videoRef.current = video;
        }
    }, [item, currentTime, isPlaying, playbackRate, videoPoolKey, finalSrc, isGraphicImage, JSON.stringify(mediaStyle)]);

    if (isGraphicImage || item.type === 'image') {
        return (
            <div style={wrapperStyle} key={item.id || finalSrc || 'empty'}>
                {finalSrc ? (
                    <img
                        src={finalSrc}
                        alt="Layer"
                        style={mediaStyle}
                        draggable={false}
                        onLoad={(e) => {
                            const im = e.currentTarget;
                            onMeta?.(item.id, { w: im.naturalWidth, h: im.naturalHeight });
                        }}
                    />
                ) : null}
            </div>
        );
    }

    if (item.type === 'video' || item.type === 'scene') {
        return (
            <div style={wrapperStyle} ref={containerRef}>
                {/* Video injected dynamically */}
            </div>
        );
    }

    return null;
};

/**
 * PreviewPlayer – Core Rendering Engine
 * Coordinate system is % based, centered at 50/50.
 * Drag visual = inner, state commit = outer.
 * DO NOT change without full understanding.
 */
const PreviewPlayer: React.FC<PreviewPlayerProps> = ({
    activeMedia,
    layers = [],
    activeId,
    isPlaying = false,
    currentTime = 0,
    onPlayPause,
    onSeek,
    onVolumeChange,
    playbackRate = 1,
    activeTextItems = [],
    onTextUpdate,
    onMediaMetaUpdate, // [Fix] Destructure new prop,
    aspectRatio = 16 / 9,
    activeTransform = { scale: 1, x: 50, y: 50, rotation: 0 },
    onTransformUpdate,
    onEditItem,
    globalFilter,
    canvasSettings
}) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const moveableRef = useRef<any>(null); // Ref for Moveable to force updateRect
    const isDraggingRef = useRef(false); // Ref to track dragging state without re-renders
    const dragStartRef = useRef<{ x: number; y: number; scale: number; rotation: number; isText: boolean } | null>(null);
    const dragMouseStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 }); // Manual Mouse Tracking
    const dragSnapRef = useRef<{ x: number; y: number } | null>(null); // Store snapped final position
    const interactionModeRef = useRef<'none' | 'drag' | 'scale' | 'rotate'>('none'); // Track current interaction mode

    const prevLayersRef = useRef<any[]>(layers);
    useEffect(() => {
        if (layers !== prevLayersRef.current && process.env.NODE_ENV === 'development') {
            prevLayersRef.current = layers;
        }
    }, [layers]);

    // [rAF THROTTLE] Single scheduled frame pattern with pending coords
    const rafRef = useRef<number | null>(null);
    const pendingMoveRef = useRef<{ x: number; y: number } | null>(null);

    // [Global Filter]
    const activeGlobalFilter = layers.find(l => false) ? 'none' : (globalFilter || 'none');

    // [ROTATION-AWARE SNAPPING] Store edge snap points computed at dragStart using element boundingClientRect
    const dragEdgeSnapRef = useRef<{ halfWPct: number; halfHPct: number } | null>(null);

    // [DRAG LAYER ID] Track which layer is being dragged
    const dragLayerIdRef = useRef<string | null>(null);

    // [GUARD] Store activeId at drag start to prevent issues if selection changes mid-drag
    const dragActiveAtStartRef = useRef<string | null>(null);

    const [target, setTarget] = useState<HTMLElement | SVGElement | null>(null);

    // [SOLUTION B] STATE for visual drag offset in pixels - triggers React re-renders
    const [liveDragPos, setLiveDragPos] = useState<{ id: string; dx: number; dy: number; rawX?: number; rawY?: number } | null>(null);

    // [Meta]
    const [metaMap, setMetaMap] = useState<Record<string, { w: number; h: number; dur?: number }>>({});
    const handleMeta = (id: string, meta: { w: number; h: number; dur?: number }) => {
        setMetaMap(prev => ({ ...prev, [id]: meta }));
        // [Fix] Bubble up
        onMediaMetaUpdate?.(id, meta);
    };

    // Normalized activeTransform to prevent legacy x=0 issues
    const normalizedActive = normalizeTransform(activeTransform);

    // Backward compatibility: If no layers passed but activeMedia exists, create a temp layer
    const displayLayers = useMemo(() => {
        return layers.length > 0 ? layers : (activeMedia ? [{
            ...activeMedia,
            id: activeMedia.id || 'temp',
            transform: activeTransform, // Expects 50/50 base now if active
            opacity: 1,
            visible: true
        }] : []);
    }, [layers, activeMedia, activeTransform]);

    useEffect(() => {
        if (activeId) {
            // Give React time to render the ID
            const timer = setTimeout(() => {
                const el = document.getElementById(`layer-${activeId}`) as HTMLElement;
                setTarget(el);
            }, 0);
            return () => clearTimeout(timer);
        } else {
            setTarget(null);
        }
    }, [activeId]);

    // [UNMOUNT CLEANUP] Cancel any pending rAF when component unmounts
    useEffect(() => {
        return () => {
            if (rafRef.current) {
                cancelAnimationFrame(rafRef.current);
                rafRef.current = null;
            }
        };
    }, []);

    // Force Moveable to recalculate rect when items change (especially texts)
    const textItemsIds = useMemo(() => activeTextItems.map(t => t.id).join(','), [activeTextItems]);
    useEffect(() => {
        if (moveableRef.current) {
            const timer = setTimeout(() => {
                moveableRef.current?.updateRect();
            }, 50); // Small delay to allow DOM to settle
            return () => clearTimeout(timer);
        }
    }, [
        textItemsIds,
        activeTransform?.scale,
        activeTransform?.x,
        activeTransform?.y,
        activeTransform?.rotation,
        activeTransform?.baseWidthPercent,
        activeTransform?.baseHeightPercent,
        activeId
    ]);

    const toggleFullscreen = () => {
        if (!document.fullscreenElement) containerRef.current?.requestFullscreen();
        else document.exitFullscreen();
    };

    const formatTime = (seconds: number) => {
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    };

    const handleWheel = (e: React.WheelEvent) => {
        if (!onTransformUpdate) return;
        if (isDraggingRef.current) return; // ✅ prevent accidental scale changes during drag
        e.stopPropagation();
        const delta = -e.deltaY * 0.001;
        const newScale = Math.max(0.1, Math.min(5, activeTransform.scale + delta));
        onTransformUpdate({ ...activeTransform, scale: newScale });
    };

    // [Background Logic] Find lowest index video/scene layer
    const minLayerIndex = displayLayers.length > 0 ? Math.min(...displayLayers.map(l => l.layerIndex ?? 0)) : 0;

    return (
        <div
            className="viewer-root flex-1 w-full bg-[#03131F] flex items-center justify-center p-4 overflow-hidden relative min-h-[400px]"
            onPointerDown={(e) => {
                // [Fix] Click outside to deselect
                // Only deselect if clicking the direct background buffers
                if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains('viewer-canvas')) {
                    onEditItem?.(null);
                }
            }}
        >
            {/* Canvas Container: The Single Source of Truth for Dimensions */}
            <div
                ref={containerRef}
                className="viewer-canvas relative shadow-2xl shadow-black/50 select-none group border-2 border-[#0A2D47] mx-auto rounded-xl overflow-hidden"
                style={{
                    backgroundColor: canvasSettings?.bgColor || '#000000',
                    aspectRatio: aspectRatio,
                    height: '100%',
                    maxHeight: '85vh',
                    width: 'auto',
                    maxWidth: '100%',
                    position: 'relative',
                    touchAction: 'none', // [MOBILE FIX] Prevent page scroll/zoom during drag
                    boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)'
                }}
                onWheel={handleWheel}
            >
                {/* Meta Badge */}
                {activeId && metaMap[activeId] && (
                    <div className="absolute top-3 left-3 z-[60] px-3 py-1 rounded-full bg-black/60 backdrop-blur text-white text-xs border border-white/10 pointer-events-none select-none">
                        {metaMap[activeId].w}×{metaMap[activeId].h}
                        {metaMap[activeId].dur ? ` • ${metaMap[activeId].dur!.toFixed(2)}s` : ''}
                    </div>
                )}

                {/* Safe Area / Content Wrapper */}
                <div
                    className="absolute inset-0 w-full h-full"
                    style={{ filter: globalFilter !== 'none' ? globalFilter : undefined }}
                    onPointerDown={(e) => {
                        if (e.target === e.currentTarget) {
                            onEditItem?.(null);
                        }
                    }}
                >
                    {/* Blurred Background Layer (if enabled) */}
                    {canvasSettings?.blur && (() => {
                        const bgItem = displayLayers.find(layer => !!layer.isBackground || ((layer.type === 'video' || layer.type === 'scene') && (layer.layerIndex ?? 0) === minLayerIndex));
                        if (!bgItem) return null;

                        return (
                            <div className="absolute inset-0 w-full h-full overflow-hidden" style={{ zIndex: -10 }}>
                                <MediaLayer
                                    item={{ ...bgItem, fit: 'cover' }} 
                                    currentTime={currentTime}
                                    isPlaying={isPlaying}
                                    playbackRate={bgItem.playbackRate || playbackRate}
                                    isActive={false}
                                    isBackground={true}
                                />
                                <div className="absolute inset-0 backdrop-blur-[40px] bg-black/10" />
                            </div>
                        );
                    })()}

                    {displayLayers.length > 0 ? (
                        displayLayers.map((layer, index) => {
                            const isActive = activeId && layer.id === activeId;
                            
                            // [FIX] Separate Video Pool Key and React Key
                            // Video Pool Key groups identical sources + layers so they share the HTMLVideoElement
                            const videoPoolKey = `${layer.url}-${layer.layerIndex ?? index}`;
                            
                            // Use layer.id as the React key to ensure unique keys and prevent duplicate React key errors
                            const stableKey = layer.id || `${videoPoolKey}-${index}`;

                            // Apply normalization to Fix Legacy 0,0 -> 50,50
                            const tf = normalizeTransform(
                                isActive ? activeTransform : layer.transform
                            );

                            // [SOLUTION B] Check if THIS layer is currently being dragged
                            const isBeingDragged = liveDragPos && liveDragPos.id === layer.id;
                            const currentX = (isBeingDragged && liveDragPos.rawX !== undefined) ? liveDragPos.rawX : tf.x;
                            const currentY = (isBeingDragged && liveDragPos.rawY !== undefined) ? liveDragPos.rawY : tf.y;

                            const isMedia = layer.type === 'video' || layer.type === 'scene' || layer.type === 'image';
                            const isBg = !!layer.isBackground || (
                                isMedia &&
                                (layer.layerIndex ?? 0) === minLayerIndex &&
                                (layer.type === 'video' || layer.type === 'scene')
                            );

                            let finalWrapperTransform = '';
                            if (isBg) {
                                const translateX = tf.x - 50;
                                const translateY = tf.y - 50;
                                const baseTransform = `translate(${translateX}%, ${translateY}%) scale(${tf.scale}) rotate(${tf.rotation}deg)`;
                                finalWrapperTransform = isBeingDragged
                                    ? `translate(${liveDragPos.dx}px, ${liveDragPos.dy}px) ${baseTransform}`
                                    : baseTransform;
                            } else {
                                const baseTransform = `translate(-50%, -50%) scale(${tf.scale}) rotate(${tf.rotation}deg)`;
                                finalWrapperTransform = isBeingDragged
                                    ? `translate(${liveDragPos.dx}px, ${liveDragPos.dy}px) ${baseTransform}`
                                    : baseTransform;
                            }

                            // [FIX] Use stable base width/height in percentages
                            const effectiveWPct = isActive ? (activeTransform?.baseWidthPercent ?? tf.baseWidthPercent) : tf.baseWidthPercent;
                            const effectiveHPct = isActive ? (activeTransform?.baseHeightPercent ?? tf.baseHeightPercent) : tf.baseHeightPercent;

                            const paddingVal = canvasSettings?.padding || 'none';
                            const bgPaddingStyles = {
                                top: ['top', 'center'].includes(paddingVal) ? '15%' : 0,
                                bottom: ['bottom', 'center'].includes(paddingVal) ? '25%' : 0,
                                left: ['left', 'center'].includes(paddingVal) ? '10%' : 0,
                                right: ['right', 'center'].includes(paddingVal) ? '10%' : 0,
                            };

                            const layerStyle: React.CSSProperties = {
                                position: 'absolute',
                                ...(isBg ? {
                                    top: bgPaddingStyles.top,
                                    bottom: bgPaddingStyles.bottom,
                                    left: bgPaddingStyles.left,
                                    right: bgPaddingStyles.right,
                                    width: 'auto',
                                    height: 'auto',
                                    transform: finalWrapperTransform,
                                    transformOrigin: 'center center',
                                } : {
                                    left: `${tf.x}%`,
                                    top: `${tf.y}%`,
                                    width: effectiveWPct !== undefined ? `${effectiveWPct}%` : '50%',
                                    height: effectiveHPct !== undefined ? `${effectiveHPct}%` : 'auto',
                                    transform: finalWrapperTransform,
                                }),
                                maxWidth: '100%',
                                maxHeight: '100%',
                                zIndex: layer.layerIndex ?? (index + 10),
                                visibility: (layer.visible === false) ? 'hidden' : 'visible',
                                opacity: layer.opacity ?? 1,
                                cursor: isActive ? (isBeingDragged ? 'grabbing' : 'grab') : 'pointer',
                                pointerEvents: isActive ? 'auto' : 'auto', // Always allow selection
                            };

                            // NOTE: Edge snap points are computed at dragStart using boundingClientRect (rotation-aware)

                            return (
                                <div
                                    key={stableKey}
                                    id={`layer-${layer.id}`}
                                    style={layerStyle}
                                    onPointerDown={(e) => {
                                        if (!containerRef.current) return;
                                        if (isBg && !isActive) {
                                            // For BG, click selects it?
                                            e.preventDefault();
                                            e.stopPropagation();
                                            onEditItem?.(layer.id, layer.type || 'media');
                                            return;
                                        }

                                        // [TOUCH FIX] Select layer if not active (works on mobile where onMouseDown may not fire)
                                        if (!isActive) {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            onEditItem?.(layer.id, layer.type || 'media');
                                            return;
                                        }

                                        e.preventDefault();
                                        e.stopPropagation();
                                        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);

                                        isDraggingRef.current = true;
                                        interactionModeRef.current = 'drag';
                                        dragLayerIdRef.current = layer.id;
                                        dragActiveAtStartRef.current = activeId ?? null; // [GUARD] Store activeId at start
                                        dragMouseStartRef.current = { x: e.clientX, y: e.clientY };
                                        dragStartRef.current = {
                                            x: tf.x,
                                            y: tf.y,
                                            scale: tf.scale,
                                            rotation: tf.rotation,
                                            isText: false,
                                        };

                                        // [ROTATION-AWARE SNAPPING] Compute edge snap points from element boundingClientRect
                                        const elRect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                                        const canvasRect = containerRef.current.getBoundingClientRect();
                                        const halfWPct = Math.min(50, Math.max(0, (elRect.width / 2 / canvasRect.width) * 100));
                                        const halfHPct = Math.min(50, Math.max(0, (elRect.height / 2 / canvasRect.height) * 100));
                                        dragEdgeSnapRef.current = { halfWPct, halfHPct };

                                        setLiveDragPos({ id: layer.id, dx: 0, dy: 0, rawX: tf.x, rawY: tf.y });

                                        if (isPlaying) onPlayPause?.();
                                    }}
                                    onPointerMove={(e) => {
                                        if (!isDraggingRef.current || !containerRef.current) return;
                                        if (dragLayerIdRef.current !== layer.id) return; // only the dragged layer handles move
                                        if (interactionModeRef.current !== 'drag') return;
                                        // [GUARD] Check activeId didn't change mid-drag (skip updates, let pointerup cleanup)
                                        if (dragActiveAtStartRef.current !== activeId) return;

                                        const start = dragStartRef.current;
                                        const edgeSnap = dragEdgeSnapRef.current;
                                        if (!start || !edgeSnap) return;

                                        // [SAFE rAF] Store latest coords in ref BEFORE scheduling (avoid using event inside async callback)
                                        pendingMoveRef.current = { x: e.clientX, y: e.clientY };

                                        // [SINGLE SCHEDULED] Only create new rAF if none pending
                                        if (rafRef.current != null) return;

                                        rafRef.current = requestAnimationFrame(() => {
                                            rafRef.current = null;
                                            if (!containerRef.current || !pendingMoveRef.current) return;

                                            const { x: clientX, y: clientY } = pendingMoveRef.current;

                                            const dxPx = clientX - dragMouseStartRef.current.x;
                                            const dyPx = clientY - dragMouseStartRef.current.y;

                                            const canvasRect = containerRef.current.getBoundingClientRect();
                                            const dxPct = (dxPx / canvasRect.width) * 100;
                                            const dyPct = (dyPx / canvasRect.height) * 100;

                                            const rawX = start.x + dxPct;
                                            const rawY = start.y + dyPct;

                                            // [PIXEL-BASED SNAP] Consistent feel across canvas sizes
                                            const SNAP_PX = 12;
                                            const snapThresholdX = (SNAP_PX / canvasRect.width) * 100;
                                            const snapThresholdY = (SNAP_PX / canvasRect.height) * 100;
                                            let snappedX = rawX;
                                            let snappedY = rawY;

                                            // Center snap
                                            if (Math.abs(rawX - 50) < snapThresholdX) snappedX = 50;
                                            if (Math.abs(rawY - 50) < snapThresholdY) snappedY = 50;

                                            // Edge snaps using rotation-aware values
                                            const { halfWPct, halfHPct } = edgeSnap;
                                            if (Math.abs(rawX - halfWPct) < snapThresholdX) snappedX = halfWPct;
                                            if (Math.abs(rawX - (100 - halfWPct)) < snapThresholdX) snappedX = 100 - halfWPct;
                                            if (Math.abs(rawY - halfHPct) < snapThresholdY) snappedY = halfHPct;
                                            if (Math.abs(rawY - (100 - halfHPct)) < snapThresholdY) snappedY = 100 - halfHPct;

                                            dragSnapRef.current = { x: snappedX, y: snappedY };

                                            // Calculate visual pixel offset from snapped position
                                            const visualDx = ((snappedX - start.x) / 100) * canvasRect.width;
                                            const visualDy = ((snappedY - start.y) / 100) * canvasRect.height;

                                            // [SAFE] Guards against setState after cleanup (race condition)
                                            const id = dragLayerIdRef.current;
                                            if (!id) return;
                                            if (!isDraggingRef.current) return;
                                            setLiveDragPos({ id, dx: visualDx, dy: visualDy, rawX: snappedX, rawY: snappedY });
                                        });
                                    }}
                                    onPointerUp={(e) => {
                                        if (!isDraggingRef.current) return;
                                        if (dragLayerIdRef.current !== layer.id) return; // only the dragged layer cleans up

                                        const el = e.currentTarget as HTMLElement;

                                        // [rAF CLEANUP] Cancel pending frame - ALWAYS do this
                                        if (rafRef.current) {
                                            cancelAnimationFrame(rafRef.current);
                                            rafRef.current = null;
                                        }

                                        // [POINTER ROBUSTNESS] Release pointer capture - ALWAYS do this
                                        if (el.hasPointerCapture(e.pointerId)) {
                                            el.releasePointerCapture(e.pointerId);
                                        }

                                        // [GUARD] If selection changed mid-drag: cleanup only, no commit
                                        if (dragActiveAtStartRef.current !== activeId) {
                                            isDraggingRef.current = false;
                                            interactionModeRef.current = 'none';
                                            dragStartRef.current = null;
                                            dragSnapRef.current = null;
                                            dragLayerIdRef.current = null;
                                            dragEdgeSnapRef.current = null;
                                            dragActiveAtStartRef.current = null;
                                            pendingMoveRef.current = null;
                                            setLiveDragPos(null);
                                            return;
                                        }

                                        isDraggingRef.current = false;
                                        interactionModeRef.current = 'none';

                                        const start = dragStartRef.current;
                                        const snapped = dragSnapRef.current;

                                        if (start && snapped && onTransformUpdate && activeTransform) {
                                            const clamp = (v: number) => Math.max(0, Math.min(100, v));
                                            onTransformUpdate({
                                                ...activeTransform,
                                                x: clamp(snapped.x),
                                                y: clamp(snapped.y),
                                                scale: start.scale,
                                                rotation: start.rotation,
                                            });
                                        }

                                        dragStartRef.current = null;
                                        dragSnapRef.current = null;
                                        dragLayerIdRef.current = null;
                                        dragEdgeSnapRef.current = null;
                                        dragActiveAtStartRef.current = null;
                                        pendingMoveRef.current = null;
                                        setLiveDragPos(null);

                                        setTimeout(() => moveableRef.current?.updateRect?.(), 0);
                                    }}
                                    onPointerCancel={(e) => {
                                        if (!isDraggingRef.current) return;
                                        if (dragLayerIdRef.current !== layer.id) return; // only the dragged layer cleans up

                                        const el = e.currentTarget as HTMLElement;

                                        // Cancel pending rAF - ALWAYS
                                        if (rafRef.current) {
                                            cancelAnimationFrame(rafRef.current);
                                            rafRef.current = null;
                                        }

                                        // Release pointer capture - ALWAYS
                                        if (el.hasPointerCapture(e.pointerId)) {
                                            el.releasePointerCapture(e.pointerId);
                                        }

                                        isDraggingRef.current = false;
                                        interactionModeRef.current = 'none';
                                        dragStartRef.current = null;
                                        dragSnapRef.current = null;
                                        dragLayerIdRef.current = null;
                                        dragEdgeSnapRef.current = null;
                                        dragActiveAtStartRef.current = null;
                                        pendingMoveRef.current = null;
                                        setLiveDragPos(null);
                                    }}
                                >
                                    <MediaLayer
                                        item={layer}
                                        currentTime={currentTime}
                                        isPlaying={isPlaying}
                                        playbackRate={layer.playbackRate || playbackRate}
                                        isActive={!!isActive}
                                        isDraggingRef={isDraggingRef}
                                        isBackground={isBg}
                                        onMeta={handleMeta}
                                        currentX={currentX}
                                        currentY={currentY}
                                        videoPoolKey={videoPoolKey}
                                    />
                                </div>
                            );
                        })
                    ) : (
                        <div className="flex items-center justify-center h-full pointer-events-none w-full relative">
                            <div className="text-center opacity-50 absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
                                <Play className="w-12 h-12 mx-auto mb-2 text-primary" />
                                <p>No media selected</p>
                            </div>
                        </div>
                    )}
                </div>

                {/* Text Layer */}
                {activeTextItems?.map((text, idx) => {
                    const getAnimationStyle = () => {
                        if (!text.animation || text.start == null || !text.duration) return {};
                        const localTime = currentTime - text.start;
                        const { in: animIn, out: animOut } = text.animation;
                        let transform = '';
                        let opacity = 1;

                        if (animIn && animIn.type !== 'none') {
                            const duration = animIn.duration || 0.5;
                            if (localTime < duration) {
                                const t = Math.max(0, Math.min(1, localTime / duration));
                                const eased = 1 - (1 - t) * (1 - t);
                                if (animIn.type === 'fade') opacity = eased;
                                else if (animIn.type === 'slide') {
                                    const offset = 50 * (1 - eased);
                                    if (animIn.direction === 'up') transform += ` translateY(${offset}px)`;
                                    if (animIn.direction === 'down') transform += ` translateY(-${offset}px)`;
                                    if (animIn.direction === 'left') transform += ` translateX(${offset}px)`;
                                    if (animIn.direction === 'right') transform += ` translateX(-${offset}px)`;
                                    opacity = eased;
                                } else if (animIn.type === 'scale') { transform += ` scale(${eased})`; opacity = eased; }
                                else if (animIn.type === 'pop') {
                                    const pop = t < 0.8 ? t * 1.1 : 1.1 - (t - 0.8) * 0.5;
                                    transform += ` scale(${pop})`; opacity = eased;
                                }
                            }
                        }
                        if (animOut && animOut.type !== 'none') {
                            const duration = animOut.duration || 0.5;
                            const endTime = text.duration;
                            if (localTime > endTime - duration) {
                                const t = Math.max(0, Math.min(1, (localTime - (endTime - duration)) / duration));
                                const eased = t * t;
                                if (animOut.type === 'fade') opacity = 1 - eased;
                                else if (animOut.type === 'slide') {
                                    const offset = 50 * eased;
                                    if (animOut.direction === 'up') transform += ` translateY(-${offset}px)`;
                                    if (animOut.direction === 'down') transform += ` translateY(${offset}px)`;
                                    if (animOut.direction === 'left') transform += ` translateX(-${offset}px)`;
                                    if (animOut.direction === 'right') transform += ` translateX(${offset}px)`;
                                    opacity = 1 - eased;
                                } else if (animOut.type === 'scale') { transform += ` scale(${1 - eased})`; opacity = 1 - eased; }
                                else if (animOut.type === 'pop') { transform += ` scale(${1 + eased * 0.2})`; opacity = 1 - eased; }
                            }
                        }
                        return { opacity, transform };
                    };
                    const animStyle = getAnimationStyle();


                    const containerH = containerRef.current?.clientHeight || (aspectRatio < 1 ? 650 : 450);
                    const calculatedFontSize = calculateResponsiveFontSize(containerH, text.style?.fontSize, aspectRatio);
                    const displayContent = text.content;

                    // [Fix] Option B: Remove declarative drag logic
                    const baseTextTransform = `translate(-50%, -50%) ${animStyle.transform || ''}`;

                    // Check if this text item is being dragged
                    const isTextBeingDragged = liveDragPos?.id === text.id;
                    const textVisualTransform = isTextBeingDragged
                        ? `translate(${liveDragPos.dx}px, ${liveDragPos.dy}px) ${baseTextTransform}`
                        : baseTextTransform;

                    const isTextActive = activeId === text.id;

                    return (
                        <div
                            key={text.id || `text-${idx}`}
                            id={`layer-${text.id}`}
                            onDoubleClick={(e) => {
                                e.stopPropagation();
                                onEditItem?.(text.id, 'text');
                            }}
                            onPointerDown={(e) => {
                                if (!containerRef.current) return;

                                // [TOUCH FIX] Select text if not active (works on mobile where onMouseDown may not fire)
                                if (!isTextActive) {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    onEditItem?.(text.id, 'text');
                                    return;
                                }

                                e.preventDefault();
                                e.stopPropagation();
                                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);

                                isDraggingRef.current = true;
                                interactionModeRef.current = 'drag';
                                dragLayerIdRef.current = text.id;
                                dragActiveAtStartRef.current = activeId ?? null;
                                dragMouseStartRef.current = { x: e.clientX, y: e.clientY };
                                dragStartRef.current = {
                                    x: text.style?.xPosition ?? 50,
                                    y: text.style?.yPosition ?? 50,
                                    scale: 1,
                                    rotation: 0,
                                    isText: true,
                                };

                                // [ROTATION-AWARE SNAPPING] Compute edge snap points from element boundingClientRect
                                const elRect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                                const canvasRect = containerRef.current.getBoundingClientRect();
                                const halfWPct = Math.min(50, Math.max(0, (elRect.width / 2 / canvasRect.width) * 100));
                                const halfHPct = Math.min(50, Math.max(0, (elRect.height / 2 / canvasRect.height) * 100));
                                dragEdgeSnapRef.current = { halfWPct, halfHPct };

                                setLiveDragPos({ id: text.id, dx: 0, dy: 0, rawX: text.style?.xPosition ?? 50, rawY: text.style?.yPosition ?? 50 });

                                if (isPlaying) onPlayPause?.();
                            }}
                            onPointerMove={(e) => {
                                if (!isDraggingRef.current || !containerRef.current) return;
                                if (dragLayerIdRef.current !== text.id) return;
                                if (interactionModeRef.current !== 'drag') return;
                                if (dragActiveAtStartRef.current !== activeId) return;

                                const start = dragStartRef.current;
                                const edgeSnap = dragEdgeSnapRef.current;
                                if (!start || !edgeSnap) return;

                                pendingMoveRef.current = { x: e.clientX, y: e.clientY };

                                if (rafRef.current != null) return;

                                rafRef.current = requestAnimationFrame(() => {
                                    rafRef.current = null;
                                    if (!containerRef.current || !pendingMoveRef.current) return;

                                    const { x: clientX, y: clientY } = pendingMoveRef.current;

                                    const dxPx = clientX - dragMouseStartRef.current.x;
                                    const dyPx = clientY - dragMouseStartRef.current.y;

                                    const canvasRect = containerRef.current.getBoundingClientRect();
                                    const dxPct = (dxPx / canvasRect.width) * 100;
                                    const dyPct = (dyPx / canvasRect.height) * 100;

                                    const rawX = start.x + dxPct;
                                    const rawY = start.y + dyPct;

                                    const SNAP_PX = 12;
                                    const snapThresholdX = (SNAP_PX / canvasRect.width) * 100;
                                    const snapThresholdY = (SNAP_PX / canvasRect.height) * 100;
                                    let snappedX = rawX;
                                    let snappedY = rawY;

                                    if (Math.abs(rawX - 50) < snapThresholdX) snappedX = 50;
                                    if (Math.abs(rawY - 50) < snapThresholdY) snappedY = 50;

                                    const { halfWPct, halfHPct } = edgeSnap;
                                    if (Math.abs(rawX - halfWPct) < snapThresholdX) snappedX = halfWPct;
                                    if (Math.abs(rawX - (100 - halfWPct)) < snapThresholdX) snappedX = 100 - halfWPct;
                                    if (Math.abs(rawY - halfHPct) < snapThresholdY) snappedY = halfHPct;
                                    if (Math.abs(rawY - (100 - halfHPct)) < snapThresholdY) snappedY = 100 - halfHPct;

                                    dragSnapRef.current = { x: snappedX, y: snappedY };

                                    const visualDx = ((snappedX - start.x) / 100) * canvasRect.width;
                                    const visualDy = ((snappedY - start.y) / 100) * canvasRect.height;

                                    // [SAFE] Guards against setState after cleanup (race condition)
                                    const id = dragLayerIdRef.current;
                                    if (!id) return;
                                    if (!isDraggingRef.current) return;
                                    setLiveDragPos({ id, dx: visualDx, dy: visualDy, rawX: snappedX, rawY: snappedY });
                                });
                            }}
                            onPointerUp={(e) => {
                                if (!isDraggingRef.current) return;
                                if (dragLayerIdRef.current !== text.id) return;

                                const el = e.currentTarget as HTMLElement;

                                if (rafRef.current) {
                                    cancelAnimationFrame(rafRef.current);
                                    rafRef.current = null;
                                }

                                if (el.hasPointerCapture(e.pointerId)) {
                                    el.releasePointerCapture(e.pointerId);
                                }

                                if (dragActiveAtStartRef.current !== activeId) {
                                    isDraggingRef.current = false;
                                    interactionModeRef.current = 'none';
                                    dragStartRef.current = null;
                                    dragSnapRef.current = null;
                                    dragLayerIdRef.current = null;
                                    dragEdgeSnapRef.current = null;
                                    dragActiveAtStartRef.current = null;
                                    pendingMoveRef.current = null;
                                    setLiveDragPos(null);
                                    return;
                                }

                                isDraggingRef.current = false;
                                interactionModeRef.current = 'none';

                                const start = dragStartRef.current;
                                const snapped = dragSnapRef.current;

                                if (start && snapped && onTextUpdate) {
                                    const clamp = (v: number) => Math.max(0, Math.min(100, v));
                                    onTextUpdate(text.id, {
                                        ...text.style,
                                        xPosition: clamp(snapped.x),
                                        yPosition: clamp(snapped.y),
                                    });
                                }

                                dragStartRef.current = null;
                                dragSnapRef.current = null;
                                dragLayerIdRef.current = null;
                                dragEdgeSnapRef.current = null;
                                dragActiveAtStartRef.current = null;
                                pendingMoveRef.current = null;
                                setLiveDragPos(null);

                                setTimeout(() => moveableRef.current?.updateRect?.(), 0);
                            }}
                            onPointerCancel={(e) => {
                                if (!isDraggingRef.current) return;
                                if (dragLayerIdRef.current !== text.id) return;

                                const el = e.currentTarget as HTMLElement;

                                if (rafRef.current) {
                                    cancelAnimationFrame(rafRef.current);
                                    rafRef.current = null;
                                }

                                if (el.hasPointerCapture(e.pointerId)) {
                                    el.releasePointerCapture(e.pointerId);
                                }

                                isDraggingRef.current = false;
                                interactionModeRef.current = 'none';
                                dragStartRef.current = null;
                                dragSnapRef.current = null;
                                dragLayerIdRef.current = null;
                                dragEdgeSnapRef.current = null;
                                dragActiveAtStartRef.current = null;
                                pendingMoveRef.current = null;
                                setLiveDragPos(null);
                            }}
                            style={{
                                position: 'absolute',
                                top: `${text.style?.yPosition ?? 82}%`,
                                left: `${text.style?.xPosition ?? 50}%`,
                                transform: textVisualTransform,
                                opacity: (animStyle.opacity !== undefined ? animStyle.opacity : 1) * (text.style?.opacity ?? 1),
                                color: text.style?.color || '#FFFFFF',
                                fontSize: `${calculatedFontSize}px`,
                                fontFamily: text.style?.fontFamily || 'Cairo',
                                fontWeight: text.style?.fontWeight || 700,
                                fontStyle: text.style?.fontStyle || 'normal',
                                textDecoration: text.style?.textDecoration || 'none',
                                textAlign: (text.style?.textAlign as any) || 'center',
                                lineHeight: text.style?.lineHeight || 1.25,
                                letterSpacing: text.style?.letterSpacing ? `${text.style.letterSpacing}px` : 'normal',
                                textTransform: (text.style?.textTransform as any) || 'none',
                                direction: (text.style?.direction as any) || detectTextDirection(text.content),
                                unicodeBidi: 'plaintext',
                                // Sleek TikTok/Reels translucent container
                                backgroundColor: text.style?.backgroundOpacity !== undefined
                                    ? `${text.style.backgroundColor || '#000000'}${Math.round((text.style.backgroundOpacity) * 255).toString(16).padStart(2, '0')}`
                                    : 'rgba(0, 0, 0, 0.55)',
                                padding: '8px 16px',
                                borderRadius: '10px',
                                boxShadow: '0 2px 8px rgba(0, 0, 0, 0.35)',
                                // Shadow
                                textShadow: text.style?.textShadow?.enabled
                                    ? `${text.style.textShadow.x}px ${text.style.textShadow.y}px ${text.style.textShadow.blur}px ${text.style.textShadow.color}`
                                    : '0px 2px 6px rgba(0, 0, 0, 0.6)',
                                // Stroke
                                WebkitTextStroke: text.style?.textStroke?.enabled
                                    ? `${text.style.textStroke.width}px ${text.style.textStroke.color}`
                                    : 'none',
                                zIndex: 100 + idx,
                                cursor: isTextActive ? (isTextBeingDragged ? 'grabbing' : 'grab') : 'pointer',
                                border: 'none',
                                userSelect: 'none',
                                whiteSpace: 'pre-wrap',
                                maxWidth: '85%',
                                width: 'fit-content',
                                display: 'inline-block',
                                wordBreak: 'normal',
                                overflowWrap: 'break-word',
                                pointerEvents: 'auto',
                            }}
                        >
                            {displayContent}
                        </div>
                    );
                })}

                {/* Safe Zone Visual Overlays */}
                {canvasSettings?.safeZone && canvasSettings.safeZone !== 'none' && (
                    <div className="absolute inset-0 z-[120] pointer-events-none opacity-40">
                        {canvasSettings.safeZone === 'tiktok' && (
                            <div className="absolute inset-0 z-[120] pointer-events-none">
                                {/* Top Mask - Composed of 3 blocks to form the notch */}
                                <div className="absolute top-0 left-0 right-0 h-[8%] bg-black/60 flex items-center justify-center pt-2">
                                    <div className="flex gap-2 items-center px-4 py-1.5 border-2 border-white/20 rounded-md">
                                        <div className="w-8 h-3 rounded-full bg-white/30" />
                                        <div className="w-8 h-3 rounded-full bg-white/30" />
                                    </div>
                                </div>
                                <div className="absolute top-[8%] left-0 w-[20%] h-[6%] bg-black/60" />
                                <div className="absolute top-[8%] right-0 w-[20%] h-[6%] bg-black/60" />

                                {/* Bottom Mask */}
                                <div className="absolute bottom-0 left-0 right-0 h-[22%] bg-black/60 p-4 flex items-end justify-between">
                                    <div className="w-[80%] flex flex-col gap-2.5">
                                        <div className="w-full h-3.5 rounded-full bg-white/30" />
                                        <div className="w-[90%] h-3.5 rounded-full bg-white/30" />
                                        <div className="w-[85%] h-3.5 rounded-full bg-white/30" />
                                        <div className="w-[80%] h-3.5 rounded-full bg-white/30" />
                                        <div className="w-[35%] h-3.5 rounded-full bg-white/30 mt-1" />
                                    </div>
                                    <div className="w-10 h-10 rounded-full bg-white/30 flex-shrink-0" />
                                </div>

                                {/* Left Margin Mask */}
                                <div className="absolute top-[14%] bottom-[22%] left-0 w-[5%] bg-black/60" />

                                {/* Right Thin Margin (Top Half) */}
                                <div className="absolute top-[14%] bottom-[60%] right-0 w-[5%] bg-black/60" />

                                {/* Right Interaction Mask (Bottom Half) */}
                                <div className="absolute top-[40%] bottom-[22%] right-0 w-[16%] bg-black/60 flex flex-col items-center justify-end pb-4 gap-4">
                                    <div className="w-10 h-10 rounded-full bg-white/30" />
                                    <div className="w-10 h-10 rounded-full bg-white/30" />
                                    <div className="w-10 h-10 rounded-full bg-white/30" />
                                </div>
                                
                                <div className="absolute top-[15%] left-[6%] bg-cyan-400/80 text-black text-[10px] font-bold px-2 py-0.5 rounded-br-md">TIKTOK SAFE ZONE</div>
                            </div>
                        )}
                        {canvasSettings.safeZone === 'youtube' && (
                            <div className="absolute inset-0 z-[120] pointer-events-none">
                                {/* Top Bar */}
                                <div className="absolute top-0 left-0 right-0 h-[6%] bg-black/60" />
                                
                                {/* Top Left Corner */}
                                <div className="absolute top-[6%] left-0 w-[15%] h-[10%] bg-black/60 flex items-center justify-center">
                                    <div className="w-8 h-8 rounded-full bg-white/30" />
                                </div>
                                
                                {/* Top Right Corner */}
                                <div className="absolute top-[6%] right-0 w-[15%] h-[10%] bg-black/60 flex items-center justify-center">
                                    <div className="w-8 h-8 rounded-full bg-white/30" />
                                </div>

                                {/* Bottom Mask */}
                                <div className="absolute bottom-0 left-0 right-0 h-[22%] bg-black/60 px-4 pb-4 flex items-end justify-between">
                                    <div className="w-[75%] flex flex-col gap-2.5">
                                        <div className="w-full h-3.5 rounded-full bg-white/30" />
                                        <div className="w-[95%] h-3.5 rounded-full bg-white/30" />
                                        <div className="w-[90%] h-3.5 rounded-full bg-white/30" />
                                        <div className="w-[45%] h-3.5 rounded-full bg-white/30" />
                                    </div>
                                    <div className="w-10 h-10 rounded-md bg-white/30 flex-shrink-0 mr-1" />
                                </div>

                                {/* Left Margin */}
                                <div className="absolute top-[16%] bottom-[22%] left-0 w-[5%] bg-black/60" />

                                {/* Right Thin Margin (Top Half) */}
                                <div className="absolute top-[16%] bottom-[60%] right-0 w-[5%] bg-black/60" />

                                {/* Right Interaction Mask (Bottom Half) */}
                                <div className="absolute top-[35%] bottom-[22%] right-0 w-[16%] bg-black/60 flex flex-col items-center justify-end pb-2 gap-4">
                                    <div className="w-10 h-10 rounded-full bg-white/30" />
                                    <div className="w-10 h-10 rounded-full bg-white/30" />
                                    <div className="w-10 h-10 rounded-full bg-white/30" />
                                    <div className="w-10 h-10 rounded-full bg-white/30" />
                                    <div className="w-10 h-10 rounded-full bg-white/30" />
                                </div>
                                
                                <div className="absolute top-[16%] left-[5%] bg-red-500/80 text-white text-[10px] font-bold px-2 py-0.5 rounded-br-md">YOUTUBE SHORTS SAFE ZONE</div>
                            </div>
                        )}
                        {canvasSettings.safeZone === 'instagram' && (
                            <div className="absolute inset-0 z-[120] pointer-events-none">
                                {/* Top Bar */}
                                <div className="absolute top-0 left-0 right-0 h-[6%] bg-black/60" />
                                
                                {/* Top Left Corner */}
                                <div className="absolute top-[6%] left-0 w-[25%] h-[8%] bg-black/60 flex flex-col items-center justify-center gap-2 pl-2">
                                    <div className="w-[80%] h-3.5 rounded-full bg-white/30" />
                                    <div className="w-[80%] h-3.5 rounded-full bg-white/30" />
                                </div>
                                
                                {/* Top Right Corner */}
                                <div className="absolute top-[6%] right-0 w-[15%] h-[8%] bg-black/60 flex items-center justify-center">
                                    <div className="w-8 h-8 rounded-full bg-white/30" />
                                </div>

                                {/* Bottom Mask */}
                                <div className="absolute bottom-0 left-0 right-0 h-[25%] bg-black/60 px-4 pb-4 flex items-end justify-between">
                                    <div className="w-[80%] flex flex-col gap-2.5">
                                        <div className="w-full h-3.5 rounded-full bg-white/30" />
                                        <div className="w-[95%] h-3.5 rounded-full bg-white/30" />
                                        <div className="w-[90%] h-3.5 rounded-full bg-white/30" />
                                        <div className="w-[45%] h-3.5 rounded-full bg-white/30" />
                                    </div>
                                    <div className="w-10 h-10 rounded-md bg-white/30 flex-shrink-0 mr-1" />
                                </div>

                                {/* Left Margin */}
                                <div className="absolute top-[14%] bottom-[25%] left-0 w-[5%] bg-black/60" />

                                {/* Right Thin Margin (Top Half) */}
                                <div className="absolute top-[14%] bottom-[40%] right-0 w-[5%] bg-black/60" />

                                {/* Right Interaction Mask (Bottom Half) */}
                                <div className="absolute top-[60%] bottom-[25%] right-0 w-[16%] bg-black/60 flex flex-col items-center justify-end pb-4 gap-4">
                                    <div className="w-10 h-10 rounded-full bg-white/30" />
                                    <div className="w-10 h-10 rounded-full bg-white/30" />
                                    <div className="w-10 h-10 rounded-full bg-white/30" />
                                </div>
                                
                                <div className="absolute top-[15%] left-[5%] bg-pink-500/80 text-white text-[10px] font-bold px-2 py-0.5 rounded-br-md">IG REELS SAFE ZONE</div>
                            </div>
                        )}
                        {canvasSettings.safeZone === 'linkedin' && (
                            <div className="absolute inset-0 z-[120] pointer-events-none">
                                {/* Top Bar */}
                                <div className="absolute top-0 left-0 right-0 h-[6%] bg-black/60" />
                                
                                {/* Top Right Corner */}
                                <div className="absolute top-[6%] right-0 w-[15%] h-[10%] bg-black/60 flex items-center justify-center">
                                    <div className="w-8 h-8 rounded-full bg-white/30" />
                                </div>

                                {/* Bottom Mask */}
                                <div className="absolute bottom-0 left-0 right-[15%] h-[22%] bg-black/60 px-4 pb-4 flex flex-col justify-end gap-3">
                                    <div className="flex items-center gap-3 mb-1">
                                        <div className="w-10 h-10 rounded-full bg-white/30" />
                                        <div className="w-[40%] h-3.5 rounded-full bg-white/30" />
                                    </div>
                                    <div className="w-full h-3.5 rounded-full bg-white/30" />
                                    <div className="w-[90%] h-3.5 rounded-full bg-white/30" />
                                    <div className="w-full h-3.5 rounded-full bg-white/30" />
                                </div>

                                {/* Left Margin */}
                                <div className="absolute top-[6%] bottom-[22%] left-0 w-[5%] bg-black/60" />

                                {/* Right Thin Margin (Top Half) */}
                                <div className="absolute top-[16%] bottom-[45%] right-0 w-[5%] bg-black/60" />

                                {/* Right Interaction Mask (Bottom Half) */}
                                <div className="absolute top-[55%] bottom-0 right-0 w-[15%] bg-black/60 flex flex-col items-center justify-end pb-4 gap-4">
                                    <div className="w-10 h-10 rounded-full bg-white/30" />
                                    <div className="w-10 h-10 rounded-full bg-white/30" />
                                    <div className="w-10 h-10 rounded-full bg-white/30" />
                                    <div className="w-10 h-10 rounded-full bg-white/30" />
                                </div>
                                
                                <div className="absolute top-[6%] left-[5%] bg-blue-600/80 text-white text-[10px] font-bold px-2 py-0.5 rounded-br-md">LINKEDIN SAFE ZONE</div>
                            </div>
                        )}
                        {canvasSettings.safeZone === 'x' && (
                            <div className="absolute inset-0 z-[120] pointer-events-none">
                                {/* Top Bar */}
                                <div className="absolute top-0 left-0 right-0 h-[10%] bg-black/60" />

                                {/* Bottom Mask */}
                                <div className="absolute bottom-0 left-0 right-0 h-[30%] bg-black/60 px-4 pb-4 flex flex-col justify-end gap-2.5">
                                    <div className="flex justify-between items-center mb-1">
                                        <div className="w-16 h-4 rounded-md bg-white/30" />
                                        <div className="flex gap-2">
                                            <div className="w-8 h-8 rounded-full bg-white/30" />
                                            <div className="w-8 h-8 rounded-full bg-white/30" />
                                            <div className="w-8 h-8 rounded-full bg-white/30" />
                                            <div className="w-8 h-8 rounded-full bg-white/30" />
                                        </div>
                                    </div>
                                    
                                    <div className="w-[95%] h-3.5 rounded-full bg-white/30 mb-1" />
                                    
                                    <div className="flex items-center gap-3">
                                        <div className="w-10 h-10 rounded-full bg-white/30" />
                                        <div className="flex flex-col gap-1.5 w-full">
                                            <div className="w-[80%] h-3 rounded-full bg-white/30" />
                                            <div className="w-[40%] h-3 rounded-full bg-white/30" />
                                        </div>
                                    </div>
                                    
                                    <div className="flex flex-col gap-1.5 mt-1">
                                        <div className="w-[95%] h-3 rounded-full bg-white/30" />
                                        <div className="w-[95%] h-3 rounded-full bg-white/30" />
                                        <div className="w-[95%] h-3 rounded-full bg-white/30" />
                                    </div>
                                </div>

                                {/* Left Margin */}
                                <div className="absolute top-[10%] bottom-[30%] left-0 w-[3%] bg-black/60" />

                                {/* Right Margin */}
                                <div className="absolute top-[10%] bottom-[30%] right-0 w-[3%] bg-black/60" />

                                <div className="absolute top-[10%] left-[3%] bg-black/80 text-white text-[10px] font-bold px-2 py-0.5 rounded-br-md border border-white/20">X SAFE ZONE</div>
                            </div>
                        )}
                        {canvasSettings.safeZone === 'all' && (
                            <div className="absolute inset-0 z-[120] pointer-events-none">
                                {/* Top Mask */}
                                <div className="absolute top-0 left-0 right-0 h-[15%] bg-black/60 flex items-center justify-between px-[6%]">
                                    <div className="flex gap-2 items-center">
                                        <div className="w-8 h-8 rounded-full bg-white/30" />
                                        <div className="flex flex-col gap-1.5">
                                            <div className="w-10 h-3 rounded-full bg-white/30" />
                                            <div className="w-14 h-3 rounded-full bg-white/30" />
                                        </div>
                                    </div>
                                    <div className="flex gap-2 items-center px-4 py-2 border-2 border-white/20 rounded-md">
                                        <div className="w-10 h-4 rounded-full bg-white/30" />
                                        <div className="w-10 h-4 rounded-full bg-white/30" />
                                    </div>
                                    <div className="w-8 h-8 rounded-full bg-white/30" />
                                </div>

                                {/* Bottom Mask */}
                                <div className="absolute bottom-0 left-0 right-0 h-[28%] bg-black/60 px-[6%] pb-[6%] flex items-end justify-between">
                                    <div className="w-full flex flex-col gap-3">
                                        <div className="flex items-center gap-3">
                                            <div className="w-20 h-5 rounded-full bg-white/30" />
                                            <div className="w-8 h-8 rounded-full bg-white/30 ml-auto" />
                                            <div className="w-8 h-8 rounded-full bg-white/30" />
                                            <div className="w-8 h-8 rounded-full bg-white/30" />
                                        </div>
                                        <div className="w-[90%] h-4 rounded-full bg-white/30" />
                                        <div className="w-[85%] h-4 rounded-full bg-white/30" />
                                        <div className="w-[80%] h-4 rounded-full bg-white/30" />
                                        <div className="w-[40%] h-4 rounded-full bg-white/30 mt-2" />
                                    </div>
                                    <div className="w-12 h-12 rounded-lg bg-white/30 flex-shrink-0 ml-4 mb-2" />
                                </div>

                                {/* Left Margin Mask */}
                                <div className="absolute top-[15%] bottom-[28%] left-0 w-[6%] bg-black/60" />

                                {/* Right Margin Mask (Top Half) */}
                                <div className="absolute top-[15%] bottom-[55%] right-0 w-[6%] bg-black/60" />

                                {/* Right Interaction Mask (Bottom Half) */}
                                <div className="absolute top-[45%] bottom-[28%] right-0 w-[18%] bg-black/60 flex flex-col items-center justify-end pb-4 gap-5">
                                    <div className="w-10 h-10 rounded-full bg-white/30" />
                                    <div className="w-10 h-10 rounded-full bg-white/30" />
                                    <div className="w-10 h-10 rounded-full bg-white/30" />
                                    <div className="w-10 h-10 rounded-full bg-white/30" />
                                    <div className="w-10 h-10 rounded-full bg-white/30" />
                                </div>
                                
                                {/* Inner Safe Zone Dashed Border (Optional visual aid) */}
                                <div className="absolute top-[15%] bottom-[28%] left-[6%] right-[6%] border border-dashed border-yellow-400/50 pointer-events-none" style={{ clipPath: 'polygon(0 0, 100% 0, 100% 41.6%, 86% 41.6%, 86% 100%, 0 100%)' }} />
                                <div className="absolute top-[15%] left-[6%] bg-yellow-400/80 text-black text-[10px] font-bold px-2 py-0.5 rounded-br-md">ALL PLATFORMS SAFE ZONE</div>
                            </div>
                        )}
                    </div>
                )}

                {/* Moveable Control for Text, Image, and Video */}
                {(() => {
                    const isTextSelected = !!activeId && activeTextItems.some(t => t.id === activeId);
                    
                    const activeLayer = displayLayers.find(l => l.id === activeId);
                    const isMediaSelected = activeLayer && (activeLayer.type === 'video' || activeLayer.type === 'scene' || activeLayer.type === 'image');
                    const isBgSelected = activeLayer && (
                        !!activeLayer.isBackground || (
                            isMediaSelected && 
                            (activeLayer.layerIndex ?? 0) === minLayerIndex && 
                            (activeLayer.type === 'video' || activeLayer.type === 'scene')
                        )
                    );

                    const getBaseState = (scale: number, rotation: number) => {
                        if (isBgSelected) {
                            const translateX = normalizedActive.x - 50;
                            const translateY = normalizedActive.y - 50;
                            return `translate(${translateX}%, ${translateY}%) scale(${scale}) rotate(${rotation}deg)`;
                        }
                        return `translate(-50%, -50%) scale(${scale}) rotate(${rotation}deg)`;
                    };

                    return (
                        <Moveable
                            ref={moveableRef}
                            target={target}
                            draggable={false}  // [FIX] Disable Moveable drag - we use native pointer events
                            scalable={!!activeId}  // Scale works for both text and media
                            resizable={!!activeId && !isTextSelected && !isBgSelected}  // Disable resize for BG to prevent width override
                            rotatable={!!activeId && !isTextSelected}  // Only for media
                            throttleDrag={0}
                            throttleResize={0}
                            throttleRotate={0}
                            keepRatio={true}
                            renderDirections={["nw", "ne", "sw", "se"]}
                            padding={{ left: 0, top: 0, right: 0, bottom: 0 }}
                            origin={false}
                            onResizeStart={() => {
                                if (isPlaying) onPlayPause?.();
                            }}
                            onResize={({ target, width, height }) => {
                                if (!target) return;
                                target.style.width = `${width}px`;
                                target.style.height = `${height}px`;
                                target.style.transform = getBaseState(normalizedActive.scale, normalizedActive.rotation);
                            }}
                            onResizeEnd={({ target, lastEvent }) => {
                                if (!lastEvent || !activeId) return;
                                const { width, height } = lastEvent;
                                
                                // Calculate percentages based on container's client dimensions (avoids border/scrollbars)
                                let baseWidthPercent = undefined;
                                let baseHeightPercent = undefined;
                                if (containerRef.current) {
                                    const cw = containerRef.current.clientWidth;
                                    const ch = containerRef.current.clientHeight;
                                    if (cw > 0 && ch > 0) {
                                        baseWidthPercent = (width / cw) * 100;
                                        baseHeightPercent = (height / ch) * 100;
                                    }
                                }

                                if (onTransformUpdate && activeTransform) {
                                    onTransformUpdate({
                                        ...activeTransform,
                                        baseWidthPercent,
                                        baseHeightPercent
                                    });
                                }
                            }}
                            onScaleStart={() => {
                                isDraggingRef.current = true;
                                interactionModeRef.current = 'scale';
                                if (isPlaying) onPlayPause?.();
                            }}
                            onScale={({ target, scale }) => {
                                if (!target || interactionModeRef.current !== 'scale') return;
                                const newScale = normalizedActive.scale * scale[0];
                                target.style.transform = getBaseState(newScale, normalizedActive.rotation);
                            }}
                            onScaleEnd={({ lastEvent, target }) => {
                                isDraggingRef.current = false;
                                if (!lastEvent || !target || !activeId) return;
                                const isText = activeTextItems.some(t => t.id === activeId);
                                const scaleFactor = lastEvent.scale[0];

                                if (isText && onTextUpdate) {
                                    const textItem = activeTextItems.find(t => t.id === activeId);
                                    if (textItem) {
                                        const currentSize = textItem.style?.fontSize || 24;
                                        const newSize = currentSize * scaleFactor;
                                        if (target) {
                                            target.style.fontSize = `${newSize * 1.5}px`;
                                            target.style.transform = "translate(-50%, -50%)";
                                        }
                                        onTextUpdate(activeId, { ...textItem.style, fontSize: newSize });
                                    }
                                } else if (onTransformUpdate && activeTransform) {
                                    onTransformUpdate({
                                        ...activeTransform,
                                        scale: normalizedActive.scale * scaleFactor
                                    });
                                }
                                interactionModeRef.current = 'none';
                            }}
                            onRotateStart={() => {
                                if (isPlaying) onPlayPause?.();
                                interactionModeRef.current = 'rotate';
                            }}
                            onRotate={({ target, rotation }) => {
                                if (!target || interactionModeRef.current !== 'rotate') return;
                                target.style.transform = getBaseState(normalizedActive.scale, rotation);
                            }}
                            onRotateEnd={({ lastEvent }) => {
                                if (!lastEvent || !activeId) return;
                                const isText = activeTextItems.some(t => t.id === activeId);

                                if (!isText && onTransformUpdate && activeTransform) {
                                    onTransformUpdate({
                                        ...activeTransform,
                                        rotation: lastEvent.rotation
                                    });
                                }
                                interactionModeRef.current = 'none';
                            }}
                        />
                    );
                })()}



            </div>
        </div>
    );
};

export default PreviewPlayer;
