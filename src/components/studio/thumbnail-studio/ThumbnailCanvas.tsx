import React, { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import {
  ThumbnailScene,
  ThumbnailLayer,
  ThumbnailTextLayer,
  ThumbnailGraphicLayer,
  ThumbnailLightingLayer,
  ThumbnailImageLayer,
} from '@/types/thumbnail-studio';
import { resolvePlayableMediaUrl } from '@/components/studio/preview/VideoLayerRenderer';
import {
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Shield,
  Move,
  RotateCw,
  ZoomIn,
  ZoomOut,
  AlignCenter,
  AlignLeft,
  AlignRight,
  Maximize2,
} from 'lucide-react';
import {
  getLayerSnapping,
  SnapGuideLine,
  CANVAS_WIDTH,
  CANVAS_HEIGHT,
  NEGATIVE_SPACE_LEFT_X,
} from '@/lib/thumbnail-presets';
import {
  ensureFontLoaded,
  getEffectiveFontStack,
  preloadPrimaryFonts,
} from '@/lib/thumbnail-fonts';

interface ThumbnailCanvasProps {
  scene: ThumbnailScene;
  activeLayerId: string | null;
  onSelectLayer: (layerId: string | null) => void;
  onUpdateLayer: (layerId: string, updates: Partial<ThumbnailLayer>) => void;
  zoomLevel: number; // 0.5 to 1.5
  showSafeZoneGuides: boolean;
}

export const ThumbnailCanvas: React.FC<ThumbnailCanvasProps> = ({
  scene,
  activeLayerId,
  onSelectLayer,
  onUpdateLayer,
  zoomLevel,
  showSafeZoneGuides,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);

  // Preload primary and active text layer fonts so glyphs render without delay
  useEffect(() => {
    preloadPrimaryFonts();

    scene.layers.forEach((layer) => {
      if (layer.type === 'text') {
        const textLayer = layer as ThumbnailTextLayer;
        const weight = Number(textLayer.fontWeight) || 800;
        ensureFontLoaded(textLayer.fontFamily || 'Cairo', weight);
      }
    });
  }, [scene.layers]);

  // Dragging state
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState<{ mouseX: number; mouseY: number; initialX: number; initialY: number }>({
    mouseX: 0,
    mouseY: 0,
    initialX: 0,
    initialY: 0,
  });

  // Snapping guides state
  const [activeSnapGuides, setActiveSnapGuides] = useState<SnapGuideLine[]>([]);

  // Resizing state
  const [isResizing, setIsResizing] = useState(false);
  const [resizeHandle, setResizeHandle] = useState<string | null>(null);
  const [resizeStart, setResizeStart] = useState<{
    mouseX: number;
    mouseY: number;
    initialW: number;
    initialH: number;
    initialFontSize?: number;
  }>({
    mouseX: 0,
    mouseY: 0,
    initialW: 0,
    initialH: 0,
  });

  // Active layer object
  const activeLayer = useMemo(() => {
    return scene.layers.find((l) => l.id === activeLayerId) || null;
  }, [scene.layers, activeLayerId]);

  // Compute container scale for 1280x720 base canvas
  const [scale, setScale] = useState(0.65);

  const updateScale = useCallback(() => {
    if (!containerRef.current) return;
    const { clientWidth, clientHeight } = containerRef.current;
    const padding = 48;
    const availableW = Math.max(300, clientWidth - padding);
    const availableH = Math.max(200, clientHeight - padding);

    const fitScale = Math.min(availableW / 1280, availableH / 720);
    setScale(fitScale * zoomLevel);
  }, [zoomLevel]);

  useEffect(() => {
    updateScale();
    window.addEventListener('resize', updateScale);
    return () => window.removeEventListener('resize', updateScale);
  }, [updateScale]);

  // Handle Layer Dragging
  const handleMouseDownOnLayer = (e: React.MouseEvent, layer: ThumbnailLayer) => {
    e.stopPropagation();
    if (layer.locked) return;

    onSelectLayer(layer.id);
    setIsDragging(true);
    setDragStart({
      mouseX: e.clientX,
      mouseY: e.clientY,
      initialX: layer.x,
      initialY: layer.y,
    });
  };

  // Handle Resize Handle MouseDown
  const handleResizeHandleMouseDown = (e: React.MouseEvent, handle: string) => {
    e.stopPropagation();
    if (!activeLayer || activeLayer.locked) return;

    setIsResizing(true);
    setResizeHandle(handle);
    setResizeStart({
      mouseX: e.clientX,
      mouseY: e.clientY,
      initialW: activeLayer.width || 300,
      initialH: activeLayer.height || 150,
      initialFontSize: (activeLayer as ThumbnailTextLayer).fontSize,
    });
  };

  // Global MouseMove and MouseUp during drag/resize
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isDragging && activeLayer && !activeLayer.locked) {
        const deltaX = (e.clientX - dragStart.mouseX) / scale;
        const deltaY = (e.clientY - dragStart.mouseY) / scale;

        const rawX = Math.round(dragStart.initialX + deltaX);
        const rawY = Math.round(dragStart.initialY + deltaY);

        // Magnetic snapping with active guide detection (12px threshold)
        const { snappedX, snappedY, activeGuides } = getLayerSnapping(rawX, rawY, 12);
        setActiveSnapGuides(activeGuides);

        onUpdateLayer(activeLayer.id, { x: snappedX, y: snappedY });
      }

      if (isResizing && activeLayer && !activeLayer.locked) {
        const deltaX = (e.clientX - resizeStart.mouseX) / scale;
        const deltaY = (e.clientY - resizeStart.mouseY) / scale;

        if (activeLayer.type === 'text') {
          const textLayer = activeLayer as ThumbnailTextLayer;
          // Scale font size proportionally from corner drag
          const scaleFactor = 1 + deltaX / (resizeStart.initialW || 300);
          const initialFont = resizeStart.initialFontSize || 64;
          const nextFontSize = Math.max(20, Math.min(180, Math.round(initialFont * scaleFactor)));
          onUpdateLayer(activeLayer.id, { fontSize: nextFontSize });
        } else {
          let nextW = Math.max(40, resizeStart.initialW + deltaX);
          let nextH = Math.max(20, resizeStart.initialH + deltaY);
          onUpdateLayer(activeLayer.id, { width: Math.round(nextW), height: Math.round(nextH) });
        }
      }
    };

    const handleMouseUp = () => {
      setIsDragging(false);
      setIsResizing(false);
      setResizeHandle(null);
      setActiveSnapGuides([]);
    };

    if (isDragging || isResizing) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging, isResizing, dragStart, resizeStart, scale, activeLayer, onUpdateLayer]);

  // Keyboard Nudge & Delete controls
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!activeLayer || activeLayer.locked) return;

      // Ignore if user is typing in an input or textarea
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) {
        return;
      }

      const step = e.shiftKey ? 10 : 2;

      if (e.key === 'ArrowUp') {
        e.preventDefault();
        onUpdateLayer(activeLayer.id, { y: activeLayer.y - step });
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        onUpdateLayer(activeLayer.id, { y: activeLayer.y + step });
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onUpdateLayer(activeLayer.id, { x: activeLayer.x - step });
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        onUpdateLayer(activeLayer.id, { x: activeLayer.x + step });
      } else if (e.key === 'Escape') {
        onSelectLayer(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeLayer, onUpdateLayer, onSelectLayer]);

  // Background style & filters
  const bg = scene.background;
  const resolvedBgUrl = bg?.imageUrl ? resolvePlayableMediaUrl(bg.imageUrl) : '';

  const backgroundFilterStyle = useMemo(() => {
    const brightness = bg?.brightness ?? 100;
    const contrast = bg?.contrast ?? 100;
    const saturation = bg?.saturation ?? 100;
    const blur = bg?.blur ?? 0;
    return `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%) blur(${blur}px)`;
  }, [bg]);

  // Sort layers by zIndex for rendering
  const sortedLayers = useMemo(() => {
    return [...scene.layers].sort((a, b) => a.zIndex - b.zIndex);
  }, [scene.layers]);

  return (
    <div
      ref={containerRef}
      className="flex-1 h-full min-h-0 bg-[#040810] flex items-center justify-center overflow-hidden relative select-none"
      onClick={() => onSelectLayer(null)}
    >
      {/* 16:9 Thumbnail Canvas Surface (1280 x 720 Virtual Space) */}
      <div
        ref={canvasRef}
        style={{
          width: 1280,
          height: 720,
          transform: `scale(${scale})`,
          transformOrigin: 'center center',
        }}
        className="relative bg-[#070E1A] shadow-2xl rounded-sm overflow-hidden border border-white/10 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ── PASS 1: BACKGROUND IMAGE & FILTERS ── */}
        {resolvedBgUrl ? (
          <div
            className="absolute inset-0 pointer-events-none overflow-hidden"
            style={{
              transform: `scale(${bg.zoom ?? 1}) translate(${bg.posX ?? 0}%, ${bg.posY ?? 0}%)`,
              transformOrigin: 'center center',
            }}
          >
            <img
              src={resolvedBgUrl}
              alt="Thumbnail background artwork"
              className="w-full h-full object-cover"
              style={{ filter: backgroundFilterStyle }}
            />
          </div>
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-[#0c182c] via-[#050c18] to-black" />
        )}

        {/* ── PASS 1B: BACKGROUND OVERLAYS ── */}
        {/* Color Overlay */}
        {bg?.colorOverlay && bg.colorOverlay !== 'transparent' && (
          <div
            className="absolute inset-0 pointer-events-none"
            style={{ backgroundColor: bg.colorOverlay }}
          />
        )}

        {/* Gradient Overlay */}
        {bg?.gradientOverlay?.enabled && (
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background: `linear-gradient(${
                bg.gradientOverlay.direction === 'to-right' ? 'to right' : 'to left'
              }, ${bg.gradientOverlay.startColor}, ${bg.gradientOverlay.endColor})`,
            }}
          />
        )}

        {/* Vignette */}
        {bg?.vignette && bg.vignette > 0 ? (
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background: `radial-gradient(circle at center, transparent 40%, rgba(0,0,0,${Math.min(
                1,
                bg.vignette * 0.95
              )}) 100%)`,
            }}
          />
        ) : null}

        {/* Darkening behind headline */}
        {bg?.darkenBehindText && (
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'linear-gradient(to right, rgba(2, 6, 23, 0.90) 0%, rgba(2, 6, 23, 0.60) 40%, rgba(2, 6, 23, 0.15) 55%, transparent 65%)',
            }}
          />
        )}

        {/* ── PASS 2: RENDER EDITABLE LAYERS ── */}
        {sortedLayers.map((layer) => {
          if (!layer.visible) return null;
          const isSelected = layer.id === activeLayerId;

          return (
            <div
              key={layer.id}
              onClick={(e) => {
                e.stopPropagation();
                onSelectLayer(layer.id);
              }}
              onMouseDown={(e) => handleMouseDownOnLayer(e, layer)}
              style={{
                position: 'absolute',
                left: layer.x,
                top: layer.y,
                transform: `translate(-50%, -50%) rotate(${layer.rotation || 0}deg)`,
                zIndex: layer.zIndex,
                cursor: layer.locked ? 'default' : isDragging && isSelected ? 'grabbing' : 'grab',
                opacity: layer.opacity ?? 1,
              }}
              className={`group transition-shadow ${
                isSelected && !layer.locked ? 'ring-2 ring-[#00A6FB] shadow-lg' : 'hover:ring-1 hover:ring-white/30'
              }`}
            >
              {/* Layer Type: TEXT */}
              {layer.type === 'text' && (
                <RenderTextPreview layer={layer as ThumbnailTextLayer} isSelected={isSelected} />
              )}

              {/* Layer Type: GRAPHIC SHAPE */}
              {layer.type === 'graphic' && (
                <RenderGraphicPreview layer={layer as ThumbnailGraphicLayer} />
              )}

              {/* Layer Type: LIGHTING EFFECT */}
              {layer.type === 'lighting' && (
                <RenderLightingPreview layer={layer as ThumbnailLightingLayer} />
              )}

              {/* Layer Type: IMAGE / CUTOUT */}
              {layer.type === 'image' && (
                <RenderImagePreview layer={layer as ThumbnailImageLayer} />
              )}

              {/* Selection & Transform Handles (Only when active and unlocked) */}
              {isSelected && !layer.locked && (
                <>
                  {/* Corner Handles */}
                  <div
                    onMouseDown={(e) => handleResizeHandleMouseDown(e, 'tl')}
                    className="absolute -top-2 -left-2 w-3.5 h-3.5 bg-white border-2 border-[#00A6FB] rounded-sm cursor-nwse-resize shadow-md"
                  />
                  <div
                    onMouseDown={(e) => handleResizeHandleMouseDown(e, 'tr')}
                    className="absolute -top-2 -right-2 w-3.5 h-3.5 bg-white border-2 border-[#00A6FB] rounded-sm cursor-nesw-resize shadow-md"
                  />
                  <div
                    onMouseDown={(e) => handleResizeHandleMouseDown(e, 'bl')}
                    className="absolute -bottom-2 -left-2 w-3.5 h-3.5 bg-white border-2 border-[#00A6FB] rounded-sm cursor-nesw-resize shadow-md"
                  />
                  <div
                    onMouseDown={(e) => handleResizeHandleMouseDown(e, 'br')}
                    className="absolute -bottom-2 -right-2 w-3.5 h-3.5 bg-white border-2 border-[#00A6FB] rounded-sm cursor-nwse-resize shadow-md"
                  />

                  {/* Layer Label Tag */}
                  <div className="absolute -top-7 right-0 px-2 py-0.5 bg-[#00A6FB] text-black text-[11px] font-bold rounded shadow-md pointer-events-none whitespace-nowrap flex items-center gap-1">
                    <Move className="w-2.5 h-2.5" />
                    <span>{layer.name}</span>
                  </div>
                </>
              )}
            </div>
          );
        })}

        {/* ── PASS 2B: ACTIVE MAGNETIC SNAP GUIDES (TELA & THUMBFORGE PATTERN) ── */}
        {activeSnapGuides.length > 0 && (
          <div className="absolute inset-0 pointer-events-none z-40">
            {activeSnapGuides.map((guide, idx) => {
              if (guide.type === 'vertical') {
                return (
                  <div
                    key={`snap_v_${idx}`}
                    className="absolute top-0 bottom-0 pointer-events-none flex flex-col items-center"
                    style={{ left: guide.pos }}
                  >
                    <div className="w-0.5 h-full bg-[#00A6FB] shadow-[0_0_8px_#00A6FB]" />
                    {guide.label && (
                      <span className="absolute top-4 px-2 py-0.5 bg-[#00A6FB] text-black text-[10px] font-extrabold rounded shadow-lg whitespace-nowrap">
                        {guide.label} ({guide.pos}px)
                      </span>
                    )}
                  </div>
                );
              }
              return (
                <div
                  key={`snap_h_${idx}`}
                  className="absolute left-0 right-0 pointer-events-none flex items-center justify-center"
                  style={{ top: guide.pos }}
                >
                  <div className="h-0.5 w-full bg-[#00A6FB] shadow-[0_0_8px_#00A6FB]" />
                  {guide.label && (
                    <span className="absolute right-4 px-2 py-0.5 bg-[#00A6FB] text-black text-[10px] font-extrabold rounded shadow-lg whitespace-nowrap">
                      {guide.label} ({guide.pos}px)
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* ── PASS 3: YOUTUBE UI SAFE ZONE OVERLAY ── */}
        {showSafeZoneGuides && (
          <div className="absolute inset-0 pointer-events-none border border-amber-500/30 z-50">
            {/* Center Grid Guidelines */}
            <div className="absolute left-1/2 top-0 bottom-0 w-px bg-cyan-400/25 -translate-x-1/2" />
            <div className="absolute top-1/2 left-0 right-0 h-px bg-cyan-400/25 -translate-y-1/2" />

            {/* Bottom-right YouTube Timestamp Overlay */}
            <div className="absolute bottom-6 right-6 px-3 py-1.5 bg-black/90 border border-white/20 rounded text-white font-mono text-sm font-bold flex items-center gap-1.5 shadow-2xl">
              <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
              <span>12:45 (منطقة زمن الفيديو)</span>
            </div>

            {/* Safe Margin Warning Guides */}
            <div className="absolute inset-8 border border-dashed border-amber-400/40 rounded pointer-events-none">
              <span className="absolute top-2 left-2 text-[10px] font-bold text-amber-400 bg-black/70 px-1.5 py-0.5 rounded">
                منطقة الأمان (Safe Margin 90%)
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Floating Canvas Controls Toolbar */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-[#0A1424]/90 backdrop-blur-md border border-white/15 px-3 py-1.5 rounded-xl shadow-2xl flex items-center gap-3 text-xs text-gray-300">
        <span className="font-mono text-cyan-400 font-bold">1280 × 720 (16:9)</span>
        <div className="w-px h-3.5 bg-white/15" />
        <span className="font-mono">{Math.round(scale * 100)}%</span>
        <div className="w-px h-3.5 bg-white/15" />
        <div className="flex items-center gap-1">
          <span className="text-[11px] text-gray-400">
            {activeLayer ? `الطبقة المحددة: ${activeLayer.name}` : 'اضغط على أي عنصر لتعديله'}
          </span>
        </div>

        {/* Quick alignment shortcuts when an editable layer is selected */}
        {activeLayer && !activeLayer.locked && (
          <>
            <div className="w-px h-3.5 bg-white/15" />
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => onUpdateLayer(activeLayer.id, { x: NEGATIVE_SPACE_LEFT_X, y: 320 })}
                className="px-2 py-1 bg-white/10 hover:bg-[#00A6FB]/25 hover:text-[#00A6FB] border border-white/10 hover:border-[#00A6FB]/50 rounded text-[11px] font-bold transition-all flex items-center gap-1"
                title="محاذاة لمنطقة النصوص الفارغة (اليسار)"
              >
                <AlignLeft className="w-3 h-3" />
                <span>منطقة النصوص</span>
              </button>
              <button
                onClick={() => onUpdateLayer(activeLayer.id, { x: 640 })}
                className="px-2 py-1 bg-white/10 hover:bg-[#00A6FB]/25 hover:text-[#00A6FB] border border-white/10 hover:border-[#00A6FB]/50 rounded text-[11px] font-bold transition-all flex items-center gap-1"
                title="توسيط أفقي"
              >
                <AlignCenter className="w-3 h-3" />
                <span>توسيط أفقي</span>
              </button>
              <button
                onClick={() => onUpdateLayer(activeLayer.id, { y: 360 })}
                className="px-2 py-1 bg-white/10 hover:bg-[#00A6FB]/25 hover:text-[#00A6FB] border border-white/10 hover:border-[#00A6FB]/50 rounded text-[11px] font-bold transition-all flex items-center gap-1"
                title="توسيط رأسي"
              >
                <span>توسيط رأسي</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

// ── SUB-PREVIEW: TEXT LAYER ──────────────────────────────────────────────────
function RenderTextPreview({
  layer,
  isSelected,
}: {
  layer: ThumbnailTextLayer;
  isSelected: boolean;
}) {
  const fontFamily = layer.fontFamily || 'Cairo';
  const fontSize = layer.fontSize || 64;
  const fontWeight = layer.fontWeight || 800;
  const textAlign = layer.textAlign || 'right';
  const direction = layer.direction || 'rtl';
  const lineHeight = layer.lineHeight || 1.15;

  // Background box styling
  const hasBackground = layer.backgroundColor && layer.backgroundColor !== 'transparent';
  const padX = layer.backgroundPaddingX ?? 20;
  const padY = layer.backgroundPaddingY ?? 10;
  const rad = layer.backgroundRadius ?? 8;

  // Controlled, clean glow & shadow style
  const textShadowParts: string[] = [];
  if (layer.glowColor && layer.glowRadius) {
    const controlledGlow = Math.min(20, layer.glowRadius);
    textShadowParts.push(`0 0 ${controlledGlow}px ${layer.glowColor}`);
  }
  if (layer.shadowColor && (layer.shadowBlur || layer.shadowOffsetY)) {
    const controlledBlur = Math.min(22, layer.shadowBlur || 14);
    textShadowParts.push(
      `${layer.shadowOffsetX || 0}px ${layer.shadowOffsetY || 5}px ${controlledBlur}px ${layer.shadowColor}`
    );
  } else {
    textShadowParts.push('0 4px 14px rgba(0,0,0,0.92)');
  }

  // Stroke outline style via webkit-text-stroke (clamped to prevent glyph distortion)
  const effectiveStrokeWidth = layer.strokeWidth !== undefined ? Math.min(5, Math.max(0, layer.strokeWidth)) : 4;
  const hasStroke = layer.strokeColor && effectiveStrokeWidth > 0;
  const strokeStyle = hasStroke ? `${effectiveStrokeWidth}px ${layer.strokeColor}` : undefined;

  // Fill gradient
  const isGradient = !!layer.gradientFill;
  const gradientStyle = isGradient
    ? `linear-gradient(${layer.gradientFill!.angle || 90}deg, ${layer.gradientFill!.start}, ${layer.gradientFill!.end})`
    : undefined;

  // Safeguard against invisible pure black text on dark background
  let effectiveColor = layer.fillColor || '#FFDE00';
  if (effectiveColor === '#000000' || effectiveColor.toLowerCase() === '#000' || effectiveColor === 'black') {
    effectiveColor = '#FFDE00';
  }

  const effectiveFontStack = getEffectiveFontStack(fontFamily, layer.text);

  return (
    <div
      style={{
        fontFamily: effectiveFontStack,
        fontSize: `${fontSize}px`,
        fontWeight,
        lineHeight,
        textAlign,
        direction,
        unicodeBidi: 'plaintext',
        whiteSpace: 'pre-line',
        maxWidth: layer.width ? `${layer.width}px` : '490px',
        wordBreak: 'break-word',
        overflowWrap: 'break-word',
        backgroundColor: hasBackground ? layer.backgroundColor : 'transparent',
        padding: hasBackground ? `${padY}px ${padX}px` : 0,
        borderRadius: hasBackground ? `${rad}px` : 0,
        textShadow: textShadowParts.join(', ') || undefined,
        WebkitTextStroke: strokeStyle,
        paintOrder: 'stroke fill',
        backgroundImage: gradientStyle,
        WebkitBackgroundClip: isGradient ? 'text' : undefined,
        WebkitTextFillColor: isGradient ? 'transparent' : effectiveColor,
        color: effectiveColor,
      }}
      className="select-none leading-tight font-black"
    >
      {layer.text}
    </div>
  );
}

// ── SUB-PREVIEW: GRAPHIC SHAPE LAYER ─────────────────────────────────────────
function RenderGraphicPreview({ layer }: { layer: ThumbnailGraphicLayer }) {
  const w = layer.width || 120;
  const h = layer.height || 40;
  const r = layer.cornerRadius ?? 8;

  const bgStyle = layer.gradient
    ? `linear-gradient(90deg, ${layer.gradient.start}, ${layer.gradient.end})`
    : layer.fillColor || '#DC2626';

  const shadowStyle = layer.shadowColor
    ? `0 4px ${layer.shadowBlur || 15}px ${layer.shadowColor}`
    : undefined;

  if (layer.shape === 'circle' || layer.shape === 'glow_dot') {
    return (
      <div
        style={{
          width: w,
          height: h,
          borderRadius: '50%',
          background: bgStyle,
          boxShadow: shadowStyle,
          border: layer.strokeWidth ? `${layer.strokeWidth}px solid ${layer.strokeColor}` : undefined,
        }}
      />
    );
  }

  if (layer.shape === 'accent_line') {
    return (
      <div
        style={{
          width: w,
          height: h,
          borderRadius: r,
          background: `linear-gradient(90deg, ${layer.fillColor}, #FFFFFF, ${layer.fillColor})`,
          boxShadow: shadowStyle,
        }}
      />
    );
  }

  return (
    <div
      style={{
        width: w,
        height: h,
        borderRadius: r,
        background: bgStyle,
        boxShadow: shadowStyle,
        border: layer.strokeWidth ? `${layer.strokeWidth}px solid ${layer.strokeColor}` : undefined,
      }}
      className="flex items-center justify-center overflow-hidden"
    >
      {layer.label && (
        <span
          style={{
            color: layer.labelColor || '#FFFFFF',
            fontSize: `${layer.labelSize || 18}px`,
          }}
          className="font-extrabold select-none text-center px-2"
        >
          {layer.label}
        </span>
      )}
    </div>
  );
}

// ── SUB-PREVIEW: LIGHTING EFFECT LAYER ───────────────────────────────────────
function RenderLightingPreview({ layer }: { layer: ThumbnailLightingLayer }) {
  const w = layer.width || 400;
  const h = layer.height || 400;
  const color = layer.color || 'rgba(0, 166, 251, 0.8)';

  if (layer.effectType === 'radial_glow' || layer.effectType === 'bloom') {
    return (
      <div
        style={{
          width: w,
          height: h,
          borderRadius: '50%',
          background: `radial-gradient(circle, ${color} 0%, rgba(0,0,0,0) 70%)`,
          mixBlendMode: (layer.blendMode as any) || 'screen',
        }}
        className="pointer-events-none"
      />
    );
  }

  if (layer.effectType === 'light_beam') {
    return (
      <div
        style={{
          width: w,
          height: h,
          background: `linear-gradient(to bottom, transparent, ${color}, transparent)`,
          mixBlendMode: (layer.blendMode as any) || 'screen',
        }}
        className="pointer-events-none"
      />
    );
  }

  return (
    <div
      style={{
        width: w,
        height: h,
        backgroundColor: color,
        mixBlendMode: (layer.blendMode as any) || 'screen',
      }}
      className="pointer-events-none"
    />
  );
}

// ── SUB-PREVIEW: IMAGE / CUTOUT LAYER ────────────────────────────────────────
function RenderImagePreview({ layer }: { layer: ThumbnailImageLayer }) {
  const resolvedUrl = layer.imageUrl ? resolvePlayableMediaUrl(layer.imageUrl) : '';
  const scale = layer.scale ?? 1;

  return (
    <div
      style={{
        width: (layer.width || 200) * scale,
        height: (layer.height || 200) * scale,
        filter: layer.rimLightColor ? `drop-shadow(0 0 25px ${layer.rimLightColor})` : undefined,
      }}
    >
      {resolvedUrl && (
        <img
          src={resolvedUrl}
          alt={layer.name}
          className="w-full h-full object-contain pointer-events-none"
        />
      )}
    </div>
  );
}
