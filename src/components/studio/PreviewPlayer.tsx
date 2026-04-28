import React, { useRef, useEffect, useState } from 'react';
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
    activeTransform?: { scale: number; x: number; y: number; rotation: number; width?: number; height?: number }; // x/y are percentages (0-100), Center=50,50
    onTransformUpdate?: (transform: { scale: number; x: number; y: number; rotation: number; width?: number; height?: number }) => void;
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
        // IMPORTANT: 0 is a valid value now
        x: t?.x ?? 50,
        y: t?.y ?? 50,
        width: t?.width,
        height: t?.height,
    };
};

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
}> = ({ item, currentTime, isPlaying, playbackRate, isActive, isDraggingRef, isBackground, onMeta, currentX = 50, currentY = 50 }) => {
    const videoRef = useRef<HTMLVideoElement>(null);

    // Sync Logic for Video
    useEffect(() => {
        if (item.type === 'video' || item.type === 'scene') {
            const vid = videoRef.current;
            if (!vid) return;

            // Handle play/pause state FIRST
            if (isPlaying && vid.paused) {
                vid.playbackRate = playbackRate;
                vid.play().catch(() => { });
            } else if (!isPlaying && !vid.paused) {
                vid.pause();
            }

            if (isDraggingRef?.current) return;

            // [Fix] Robust offset handling: Calculate offset in real media seconds mapped to timeline duration
            const offset = (typeof item.mediaStartOffset === 'number' && !isNaN(item.mediaStartOffset)) ? item.mediaStartOffset : 0;

            // mediaTimeConsumed on timeline = (timeline playhead relative to start)
            const timelineElapsed = Math.max(0, currentTime - item.start);

            // The video element's actual position should be the offset + (timeline elapsed * speed)
            const rawTargetTime = offset + (timelineElapsed * playbackRate);

            // Phase 8.7: Media Hold Behavior
            let finalTime = rawTargetTime;
            if (item.sourceDuration) {
                const epsilon = 0.04;
                if (finalTime >= item.sourceDuration) {
                    finalTime = Math.max(0, item.sourceDuration - epsilon);
                }
            }
            finalTime = Math.max(0, finalTime);

            // Allow 0.25s of drift before forcing a seek
            if (Math.abs(vid.currentTime - finalTime) > 0.25) {
                vid.currentTime = finalTime;
            }

            if (Math.abs(vid.playbackRate - playbackRate) > 0.01) {
                vid.playbackRate = playbackRate;
            }

            vid.volume = item.volume ?? 1;
        }
    }, [item, currentTime, isPlaying, playbackRate]);

    // Wrapper Style is handled by parent for positioning, but here we enforce 100% filling if BG
    const wrapperStyle: React.CSSProperties = {
        position: 'relative',
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: item.layerIndex || 0,
        opacity: item.type === 'text' ? 1 : (item.opacity ?? 1),
    };

    // [Fix] Background Defaults to Cover
    const fit = item.fit ?? (isBackground ? 'cover' : 'contain');
    const src = item.url || item.source || item.audioUrl;
    const isBlob = src?.startsWith('blob:');

    // Pan Backgrounds using Object Position based on user Transform
    const customPos = isBackground ? `${currentX}% ${currentY}%` : 'center';

    const objectFit = fit === 'native' ? 'none' : (fit === 'contain' ? 'contain' : 'cover');

    const mediaStyle: React.CSSProperties = {
        width: '100%',
        height: '100%',
        objectFit: objectFit as any,
        objectPosition: customPos, // Important for 'native' mode and Background panning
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

    const proxySrc = isBlob
        ? src
        : (src ? `/api/asset-proxy?url=${encodeURIComponent(src)}` : '');

    if (item.type === 'video' || item.type === 'scene') {
        return (
            <div style={wrapperStyle}>
                <video
                    key={`${proxySrc}-${item.id}`} // Force remount on split
                    ref={videoRef}
                    src={proxySrc || undefined}
                    style={mediaStyle}
                    muted={!isPlaying} // Mute when not playing to prevent noise
                    playsInline
                    preload="auto"
                    onLoadedMetadata={(e) => {
                        const v = e.currentTarget;
                        // Still pass dur: v.duration so StudioPageClient knows the TRUE file length for clamping
                        onMeta?.(item.id, { w: v.videoWidth, h: v.videoHeight, dur: v.duration });

                        // [Fix] Enforce initial seek immediately on metadata load
                        const offset = (typeof item.mediaStartOffset === 'number' && !isNaN(item.mediaStartOffset)) ? item.mediaStartOffset : 0;
                        const timelineElapsed = Math.max(0, currentTime - item.start);
                        const initialTime = offset + (timelineElapsed * playbackRate);

                        if (Number.isFinite(initialTime)) {
                            v.currentTime = Math.max(0, initialTime);
                        }
                    }}
                    onCanPlay={(e) => {
                        // [Fix] Double-check seek on 'canplay' to ensure it stuck
                        const v = e.currentTarget;
                        const offset = (typeof item.mediaStartOffset === 'number' && !isNaN(item.mediaStartOffset)) ? item.mediaStartOffset : 0;
                        const timelineElapsed = Math.max(0, currentTime - item.start);
                        const targetTime = offset + (timelineElapsed * playbackRate);

                        if (Math.abs(v.currentTime - targetTime) > 0.1) {
                            v.currentTime = Math.max(0, targetTime);
                        }
                    }}
                />

            </div>
        );
    }

    if (item.type === 'image') {
        return (
            <div style={wrapperStyle} key={proxySrc}>
                <img
                    src={proxySrc}
                    alt="Layer"
                    style={mediaStyle}
                    draggable={false}
                    onLoad={(e) => {
                        const im = e.currentTarget;
                        onMeta?.(item.id, { w: im.naturalWidth, h: im.naturalHeight });
                    }}
                />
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
    const displayLayers = layers.length > 0 ? layers : (activeMedia ? [{
        ...activeMedia,
        id: activeMedia.id || 'temp',
        transform: activeTransform, // Expects 50/50 base now if active
        opacity: 1,
        visible: true
    }] : []);

    useEffect(() => {
        if (activeId) {
            // Give React time to render the ID
            setTimeout(() => {
                const el = document.getElementById(`layer-${activeId}`) as HTMLElement;
                setTarget(el);
            }, 0);
        } else {
            setTarget(null);
        }
    }, [activeId, displayLayers, activeTextItems]);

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
    useEffect(() => {
        if (moveableRef.current) {
            setTimeout(() => {
                moveableRef.current?.updateRect();
            }, 50); // Small delay to allow DOM to settle
        }
    }, [activeTextItems, activeTransform, activeId]);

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
            className="viewer-root flex-1 w-full bg-[#050505] flex items-center justify-center p-4 overflow-hidden relative min-h-[400px]"
            onPointerDown={(e) => {
                // [Fix] Click outside to deselect
                // Only deselect if clicking the direct background buffers
                if (e.target === e.currentTarget || e.target === containerRef.current) {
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
                    className="absolute inset-0 overflow-hidden w-full h-full"
                    style={{ filter: globalFilter !== 'none' ? globalFilter : undefined }}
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
                                // Backgrounds don't translate the wrapper. They only scale and rotate around center.
                                finalWrapperTransform = `scale(${tf.scale}) rotate(${tf.rotation}deg)`;
                            } else {
                                const baseTransform = `translate(-50%, -50%) scale(${tf.scale}) rotate(${tf.rotation}deg)`;
                                finalWrapperTransform = isBeingDragged
                                    ? `translate(${liveDragPos.dx}px, ${liveDragPos.dy}px) ${baseTransform}`
                                    : baseTransform;
                            }

                            // [FIX] Use stable width/height - prefer activeTransform for active layer
                            const effectiveW = isActive ? (activeTransform?.width ?? tf.width ?? layer.width) : (tf.width ?? layer.width);
                            const effectiveH = isActive ? (activeTransform?.height ?? tf.height ?? layer.height) : (tf.height ?? layer.height);

                            const layerStyle: React.CSSProperties = {
                                position: 'absolute',
                                ...(isBg ? {
                                    top: 0,
                                    left: 0,
                                    width: '100%',
                                    height: '100%',
                                    transform: finalWrapperTransform,
                                    transformOrigin: 'center center',
                                } : {
                                    left: `${tf.x}%`,
                                    top: `${tf.y}%`,
                                    width: effectiveW ? `${effectiveW}px` : '320px',
                                    height: effectiveH ? `${effectiveH}px` : '180px',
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
                                    key={layer.id || index}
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
                                    />
                                </div>
                            );
                        })
                    ) : (
                        <div className="flex items-center justify-center h-full pointer-events-none w-full h-full relative">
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
                            key={idx}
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
                                top: `${text.style?.yPosition ?? 50}%`,
                                left: `${text.style?.xPosition ?? 50}%`,
                                transform: textVisualTransform,
                                opacity: (animStyle.opacity !== undefined ? animStyle.opacity : 1) * (text.style?.opacity ?? 1),
                                color: text.style?.color || 'white',
                                fontSize: `${(text.style?.fontSize || 24) * 1.5}px`,
                                fontFamily: text.style?.fontFamily || 'Cairo',
                                fontWeight: text.style?.fontWeight || 'normal',
                                fontStyle: text.style?.fontStyle || 'normal',
                                textDecoration: text.style?.textDecoration || 'none',
                                textAlign: (text.style?.textAlign as any) || 'center',
                                lineHeight: text.style?.lineHeight || 1.4,
                                letterSpacing: text.style?.letterSpacing ? `${text.style.letterSpacing}px` : 'normal',
                                textTransform: (text.style?.textTransform as any) || 'none',
                                direction: (text.style?.direction as any) || 'rtl',
                                // Background
                                backgroundColor: text.style?.backgroundOpacity
                                    ? `${text.style.backgroundColor || '#000000'}${Math.round((text.style.backgroundOpacity) * 255).toString(16).padStart(2, '0')}`
                                    : 'transparent',
                                padding: text.style?.backgroundOpacity ? '4px 10px' : '4px',
                                borderRadius: text.style?.backgroundOpacity ? '4px' : 0,
                                // Shadow
                                textShadow: text.style?.textShadow?.enabled
                                    ? `${text.style.textShadow.x}px ${text.style.textShadow.y}px ${text.style.textShadow.blur}px ${text.style.textShadow.color}`
                                    : 'none',
                                // Stroke
                                WebkitTextStroke: text.style?.textStroke?.enabled
                                    ? `${text.style.textStroke.width}px ${text.style.textStroke.color}`
                                    : 'none',
                                zIndex: 100 + idx,
                                cursor: isTextActive ? (isTextBeingDragged ? 'grabbing' : 'grab') : 'pointer',
                                border: 'none',
                                userSelect: 'none',
                                whiteSpace: 'pre-wrap',
                                maxWidth: '80%',
                                wordBreak: 'break-word',
                                pointerEvents: 'auto',
                            }}
                        >
                            {text.content}
                        </div>
                    );
                })}

                {/* Safe Zone Visual Overlays */}
                {canvasSettings?.safeZone && canvasSettings.safeZone !== 'none' && (
                    <div className="absolute inset-0 z-[120] pointer-events-none opacity-40">
                        {canvasSettings.safeZone === 'tiktok' && (
                            <div className="absolute inset-[15%_16%_25%_6%] border-2 border-dashed border-white rounded-lg flex items-center justify-center bg-white/5">
                                <span className="text-white font-bold tracking-widest text-[10px] drop-shadow-md bg-black/30 px-2 py-1 rounded">TIKTOK SAFE ZONE</span>
                            </div>
                        )}
                        {canvasSettings.safeZone === 'youtube' && (
                            <div className="absolute inset-[10%_8%_15%_8%] border-2 border-dashed border-white rounded-lg flex items-center justify-center bg-white/5">
                                <span className="text-white font-bold tracking-widest text-[10px] drop-shadow-md bg-black/30 px-2 py-1 rounded">SHORTS SAFE ZONE</span>
                            </div>
                        )}
                        {canvasSettings.safeZone === 'instagram' && (
                            <div className="absolute inset-[12%_10%_20%_10%] border-2 border-dashed border-white rounded-lg flex items-center justify-center bg-white/5">
                                <span className="text-white font-bold tracking-widest text-[10px] drop-shadow-md bg-black/30 px-2 py-1 rounded">REELS SAFE ZONE</span>
                            </div>
                        )}
                        {canvasSettings.safeZone === 'all' && (
                            <div className="absolute inset-[15%_16%_25%_10%] border-2 border-dashed border-yellow-400 rounded-lg flex items-center justify-center bg-yellow-400/5">
                                <span className="text-yellow-400 font-bold tracking-widest text-[10px] drop-shadow-md bg-black/50 px-2 py-1 rounded">UNIVERSAL SAFE ZONE</span>
                            </div>
                        )}
                    </div>
                )}

                {/* Moveable Control for Text, Image, and Video */}
                {(() => {
                    // [FIX] Disable resize/rotate for text - text uses scale only
                    const isTextSelected = !!activeId && activeTextItems.some(t => t.id === activeId);
                    return (
                        <Moveable
                            ref={moveableRef}
                            target={target}
                            draggable={false}  // [FIX] Disable Moveable drag - we use native pointer events
                            scalable={!!activeId}  // Scale works for both text and media
                            resizable={!!activeId && !isTextSelected}  // Only for media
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
                                // Maintain base transform strictly
                                const baseState = `translate(-50%, -50%) scale(${normalizedActive.scale}) rotate(${normalizedActive.rotation}deg)`;
                                target.style.transform = baseState;
                            }}
                            onResizeEnd={({ target, lastEvent }) => {
                                if (!lastEvent || !activeId) return;
                                const { width, height } = lastEvent;
                                if (onTransformUpdate && activeTransform) {
                                    onTransformUpdate({
                                        ...activeTransform,
                                        width: width,
                                        height: height
                                    });
                                }
                            }}
                            // NOTE: onDragEnd removed since draggable={false} - we use native pointer events
                            onScaleStart={() => {
                                isDraggingRef.current = true;
                                interactionModeRef.current = 'scale';
                                if (isPlaying) onPlayPause?.();
                            }}
                            onScale={({ target, scale }) => {
                                if (!target || interactionModeRef.current !== 'scale') return;
                                const newScale = normalizedActive.scale * scale[0];
                                const baseState = `translate(-50%, -50%) scale(${newScale}) rotate(${normalizedActive.rotation}deg)`;
                                target.style.transform = baseState;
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
                                const baseState = `translate(-50%, -50%) scale(${normalizedActive.scale}) rotate(${rotation}deg)`;
                                target.style.transform = baseState;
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

                {/* Playback Controls (Floating Overlay) */}
                <div className="absolute bottom-6 left-1/2 -translate-x-1/2 flex items-center gap-4 bg-black/60 backdrop-blur-md px-6 py-3 rounded-full border border-white/10 z-[50] transition-opacity duration-300 opacity-0 group-hover:opacity-100 hover:opacity-100">
                    <button onClick={() => onSeek?.(Math.max(0, currentTime - 5))} className="hover:text-primary transition-colors"><SkipBack className="w-5 h-5 text-white" /></button>
                    <button onClick={onPlayPause} className="hover:scale-110 transition-transform">
                        {isPlaying ? <Pause className="w-6 h-6 text-white fill-white" /> : <Play className="w-6 h-6 text-white fill-white" />}
                    </button>
                    <button onClick={() => onSeek?.(currentTime + 5)} className="hover:text-primary transition-colors"><SkipForward className="w-5 h-5 text-white" /></button>
                    <div className="w-px h-4 bg-white/20 mx-2" />
                    <span className="text-xs font-mono text-white/90 min-w-[40px]">{formatTime(currentTime)}</span>

                    <div className="flex items-center gap-2 ml-2">
                        <Volume2 className="w-4 h-4 text-gray-400" />
                        <input type="range" min="0" max="1" step="0.1"
                            value={activeMedia?.volume ?? 1}
                            onChange={e => onVolumeChange?.(parseFloat(e.target.value))}
                            className="w-16 h-1 accent-primary cursor-pointer"
                        />
                    </div>
                    <button onClick={toggleFullscreen} className="ml-2 hover:text-primary"><Maximize className="w-4 h-4 text-white" /></button>
                </div>

            </div>
        </div>
    );
};

export default PreviewPlayer;
