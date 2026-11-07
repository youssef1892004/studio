'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CodeAuthoredSceneContract } from '@/lib/motion-graphics/code-authored/types';
import { MotionGraphicsDocument, MotionElement } from '@/lib/motion-graphics/types';
import { DeterministicMotionGraphicsCanvasRenderer } from '@/lib/motion-graphics/canvas-renderer';
import { evaluateMotionSceneAtTime } from '@/lib/motion-graphics/evaluator';
import { MotionSceneTimeline } from './MotionSceneTimeline';
import { Code2, Monitor, RotateCw, ChevronDown, ChevronUp, Layers } from 'lucide-react';

export type HandleType =
  | 'drag'
  | 'rotate'
  | 'nw'
  | 'n'
  | 'ne'
  | 'e'
  | 'se'
  | 's'
  | 'sw'
  | 'w';

export interface CodeAuthoredPreviewFrameProps {
  contract: CodeAuthoredSceneContract;
  currentTime?: number;
  isPlaying?: boolean;
  className?: string;
  width?: number;
  height?: number;
  selectedElementId?: string | null;
  onSelectElementId?: (id: string | null) => void;
  onUpdateDocument?: (doc: MotionGraphicsDocument) => void;
  onSeek?: (time: number) => void;
  onTogglePlay?: () => void;
}

export const CodeAuthoredPreviewFrame: React.FC<CodeAuthoredPreviewFrameProps> = ({
  contract,
  currentTime = 0,
  isPlaying = false,
  className = '',
  width = 640,
  height = 360,
  selectedElementId: externalSelectedId,
  onSelectElementId: externalOnSelectId,
  onUpdateDocument,
  onSeek,
  onTogglePlay,
}) => {
  // Mode: 'canvas' (deterministic renderer, GPU export parity) or 'html_iframe' (sandboxed DOM)
  const [renderMode, setRenderMode] = useState<'canvas' | 'html_iframe'>('canvas');
  const [iframeReady, setIframeReady] = useState<boolean>(false);
  const [imageLoadVersion, setImageLoadVersion] = useState<number>(0);
  const [containerSize, setContainerSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [showTimelineDrawer, setShowTimelineDrawer] = useState<boolean>(true);
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(null);

  // Snapping guideline visual indicators
  const [snapX, setSnapX] = useState<boolean>(false);
  const [snapY, setSnapY] = useState<boolean>(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const latestTimeRef = useRef<number>(currentTime);
  latestTimeRef.current = currentTime;
  const containerSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  containerSizeRef.current = containerSize;
  const imageLoadVersionRef = useRef<number>(imageLoadVersion);
  imageLoadVersionRef.current = imageLoadVersion;
  const lastSentMediaVersionRef = useRef<number>(-1);

  const activeSelectedId = externalSelectedId !== undefined ? externalSelectedId : internalSelectedId;
  const handleSelectElement = useCallback(
    (id: string | null) => {
      setInternalSelectedId(id);
      externalOnSelectId?.(id);
    },
    [externalOnSelectId]
  );

  const doc = contract.nativeDocument;
  const docW = doc.width || 1920;
  const docH = doc.height || 1080;

  // Evaluate visible elements at container size for direct hit-testing and manipulation handles
  const evaluatedStates = useMemo(() => {
    if (!doc || containerSize.w <= 0 || containerSize.h <= 0) return [];
    return evaluateMotionSceneAtTime(doc, currentTime, containerSize.w, containerSize.h);
  }, [doc, currentTime, containerSize.w, containerSize.h]);

  const selectedEvaluatedState = useMemo(() => {
    if (!activeSelectedId) return null;
    return evaluatedStates.find((s) => s.element.id === activeSelectedId && !s.isLocked) || null;
  }, [evaluatedStates, activeSelectedId]);

  // Handle direct pointer interaction on canvas overlay
  const handleOverlayPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;

    // Hit-test in reverse zIndex order (top element first)
    const reversed = [...evaluatedStates].reverse();
    const hit = reversed.find((s) => {
      if (!s.isVisible || s.isLocked) return false;
      return (
        clickX >= s.x &&
        clickX <= s.x + s.width &&
        clickY >= s.y &&
        clickY <= s.y + s.height
      );
    });

    if (hit) {
      handleSelectElement(hit.element.id);
    } else {
      handleSelectElement(null);
    }
  };

  // Handle dragging & resizing of the selected element
  const startHandleDrag = (handle: HandleType, downEvent: React.PointerEvent) => {
    downEvent.stopPropagation();
    if (!selectedEvaluatedState || !onUpdateDocument) return;

    const el = selectedEvaluatedState.element;
    const initialEl = { ...el };
    const startX = downEvent.clientX;
    const startY = downEvent.clientY;
    const scaleFactorX = docW / (containerSize.w || 1);
    const scaleFactorY = docH / (containerSize.h || 1);

    const onPointerMove = (me: PointerEvent) => {
      const deltaScreenX = me.clientX - startX;
      const deltaScreenY = me.clientY - startY;
      const deltaDocX = deltaScreenX * scaleFactorX;
      const deltaDocY = deltaScreenY * scaleFactorY;

      let nextX = initialEl.x ?? 0;
      let nextY = initialEl.y ?? 0;
      let nextW = initialEl.width ?? 200;
      let nextH = initialEl.height ?? 100;
      let nextRot = initialEl.rotation ?? 0;

      if (handle === 'drag') {
        nextX += deltaDocX;
        nextY += deltaDocY;

        // Snapping checks (center horizontal & center vertical)
        const centerX = nextX + nextW / 2;
        const centerY = nextY + nextH / 2;
        if (Math.abs(centerX - docW / 2) < 25) {
          nextX = docW / 2 - nextW / 2;
          setSnapX(true);
        } else {
          setSnapX(false);
        }

        if (Math.abs(centerY - docH / 2) < 25) {
          nextY = docH / 2 - nextH / 2;
          setSnapY(true);
        } else {
          setSnapY(false);
        }
      } else if (handle === 'rotate') {
        const boxCenterX = (selectedEvaluatedState.x + selectedEvaluatedState.width / 2);
        const boxCenterY = (selectedEvaluatedState.y + selectedEvaluatedState.height / 2);
        const rect = containerRef.current?.getBoundingClientRect();
        if (rect) {
          const screenCenterX = rect.left + boxCenterX;
          const screenCenterY = rect.top + boxCenterY;
          const rad = Math.atan2(me.clientY - screenCenterY, me.clientX - screenCenterX);
          nextRot = Math.round((rad * 180) / Math.PI) + 90;
        }
      } else {
        // 8-direction resize handles
        if (handle.includes('e')) {
          nextW = Math.max(20, (initialEl.width ?? 200) + deltaDocX);
        }
        if (handle.includes('s')) {
          nextH = Math.max(20, (initialEl.height ?? 100) + deltaDocY);
        }
        if (handle.includes('w')) {
          const maxDeltaW = (initialEl.width ?? 200) - 20;
          const appliedDelta = Math.min(maxDeltaW, -deltaDocX);
          nextW = (initialEl.width ?? 200) - deltaDocX;
          nextX = (initialEl.x ?? 0) + deltaDocX;
        }
        if (handle.includes('n')) {
          const maxDeltaH = (initialEl.height ?? 100) - 20;
          const appliedDelta = Math.min(maxDeltaH, -deltaDocY);
          nextH = (initialEl.height ?? 100) - deltaDocY;
          nextY = (initialEl.y ?? 0) + deltaDocY;
        }
      }

      const updatedDoc: MotionGraphicsDocument = {
        ...doc,
        elements: doc.elements.map((item) =>
          item.id === el.id
            ? {
                ...item,
                x: Math.round(nextX),
                y: Math.round(nextY),
                width: Math.round(nextW),
                height: Math.round(nextH),
                rotation: nextRot,
              }
            : item
        ),
      };

      onUpdateDocument(updatedDoc);
    };

    const onPointerUp = () => {
      setSnapX(false);
      setSnapY(false);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  // Inject runtime host bootstrap into srcDoc
  const iframeSrcDoc = useMemo(() => {
    let rawDoc = contract.source.fullDocument;
    if (typeof window === 'undefined' || !window.location?.origin) {
      return rawDoc;
    }

    const resolvedMediaMap = DeterministicMotionGraphicsCanvasRenderer.getResolvedMediaMap(
      contract.nativeDocument
    );
    const failedUrls = DeterministicMotionGraphicsCanvasRenderer.getFailedMediaUrls(
      contract.nativeDocument
    );

    rawDoc = rawDoc.replace(
      /<img\b([^>]*?)\bsrc="([^"]+)"([^>]*?\bdata-canonical-src="([^"]+)"[^>]*)>/gi,
      (fullMatch, beforeSrc, srcVal, afterSrc, canonicalVal) => {
        const key = canonicalVal || srcVal;
        const resolved = resolvedMediaMap[key];
        if (resolved) {
          return `<img${beforeSrc}src="${resolved}"${afterSrc}>`;
        }
        if (key.startsWith('/') && !failedUrls.includes(key)) {
          return `<img${beforeSrc}${afterSrc}>`;
        }
        return fullMatch;
      }
    );

    const baseTag = `<base href="${window.location.origin}/" />`;
    const bootstrapScript = `<script>window.__AWAIT_HOST_MEDIA = true; window.__INITIAL_TIME = ${
      Number(latestTimeRef.current) || 0
    }; window.__INITIAL_MEDIA_MAP = ${JSON.stringify(
      resolvedMediaMap
    )}; window.__INITIAL_FAILED_URLS = ${JSON.stringify(failedUrls)};</script>`;

    if (rawDoc.includes('<head>')) {
      return rawDoc.replace('<head>', `<head>\n  ${baseTag}\n  ${bootstrapScript}`);
    }
    return `${baseTag}\n${bootstrapScript}\n${rawDoc}`;
  }, [contract.source.fullDocument, contract.nativeDocument]);

  useEffect(() => {
    return DeterministicMotionGraphicsCanvasRenderer.preloadSceneImages(
      contract.nativeDocument,
      () => setImageLoadVersion((v) => v + 1)
    );
  }, [contract.nativeDocument]);

  // Measure the actual preview container size
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const w = Math.round(rect.width);
        const h = Math.round(rect.height);
        setContainerSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
        if (iframeRef.current?.contentWindow) {
          try {
            iframeRef.current.contentWindow.postMessage(
              { type: 'RESIZE', viewportWidth: w, viewportHeight: h },
              '*'
            );
          } catch {}
        }
      }
    };

    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => measure());
      ro.observe(el);
      return () => ro.disconnect();
    }
  }, []);

  const sendMediaToIframe = useCallback(
    (timeSeconds?: number) => {
      const iframe = iframeRef.current;
      if (!iframe || !iframe.contentWindow) return;
      const mediaMap = DeterministicMotionGraphicsCanvasRenderer.getResolvedMediaMap(
        contract.nativeDocument
      );
      const failedUrls = DeterministicMotionGraphicsCanvasRenderer.getFailedMediaUrls(
        contract.nativeDocument
      );
      lastSentMediaVersionRef.current = imageLoadVersionRef.current;
      try {
        iframe.contentWindow.postMessage(
          {
            type: 'UPDATE_MEDIA',
            mediaMap,
            failedUrls,
            time: typeof timeSeconds === 'number' ? timeSeconds : latestTimeRef.current,
          },
          '*'
        );
      } catch {}
    },
    [contract.nativeDocument]
  );

  const sendSeekToIframe = useCallback(
    (timeSeconds: number, includeMedia: boolean = false) => {
      const iframe = iframeRef.current;
      if (!iframe || !iframe.contentWindow) return;
      const rect = containerRef.current?.getBoundingClientRect();
      const vw = rect && rect.width > 0 ? Math.round(rect.width) : containerSizeRef.current.w;
      const vh = rect && rect.height > 0 ? Math.round(rect.height) : containerSizeRef.current.h;
      const shouldSendMedia =
        includeMedia || lastSentMediaVersionRef.current !== imageLoadVersionRef.current;
      const mediaMap = shouldSendMedia
        ? DeterministicMotionGraphicsCanvasRenderer.getResolvedMediaMap(contract.nativeDocument)
        : undefined;
      const failedUrls = shouldSendMedia
        ? DeterministicMotionGraphicsCanvasRenderer.getFailedMediaUrls(contract.nativeDocument)
        : undefined;
      if (shouldSendMedia) {
        lastSentMediaVersionRef.current = imageLoadVersionRef.current;
      }
      try {
        iframe.contentWindow.postMessage(
          {
            type: 'SEEK',
            time: timeSeconds,
            viewportWidth: vw > 0 ? vw : undefined,
            viewportHeight: vh > 0 ? vh : undefined,
            mediaMap,
            failedUrls,
          },
          '*'
        );
      } catch {}
    },
    [contract.nativeDocument]
  );

  useEffect(() => {
    setIframeReady(false);
    lastSentMediaVersionRef.current = -1;
  }, [iframeSrcDoc]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (
        iframeRef.current &&
        event.source === iframeRef.current.contentWindow &&
        event.data &&
        event.data.type === 'MG_READY'
      ) {
        setIframeReady(true);
        sendSeekToIframe(latestTimeRef.current, true);
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [sendSeekToIframe]);

  const handleIframeLoad = useCallback(() => {
    setIframeReady(true);
    sendSeekToIframe(latestTimeRef.current, true);
  }, [sendSeekToIframe]);

  useEffect(() => {
    if (!iframeReady) return;
    sendMediaToIframe(latestTimeRef.current);
  }, [imageLoadVersion, iframeReady, sendMediaToIframe]);

  // Canvas deterministic render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !contract.nativeDocument) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    DeterministicMotionGraphicsCanvasRenderer.renderScene(
      ctx,
      contract.nativeDocument,
      currentTime,
      width,
      height
    );
  }, [contract, currentTime, renderMode, width, height, imageLoadVersion]);

  // Iframe communication via postMessage
  useEffect(() => {
    if (!iframeReady) return;
    sendSeekToIframe(currentTime);
  }, [currentTime, renderMode, iframeReady, sendSeekToIframe]);

  const handleUpdateElement = (id: string, updates: Partial<MotionElement>) => {
    if (!onUpdateDocument) return;
    const updatedDoc: MotionGraphicsDocument = {
      ...doc,
      elements: doc.elements.map((el) => (el.id === id ? { ...el, ...updates } : el)),
    };
    onUpdateDocument(updatedDoc);
  };

  const handleUpdateDoc = (newDoc: MotionGraphicsDocument) => {
    onUpdateDocument?.(newDoc);
  };

  return (
    <div className={`relative flex flex-col bg-[#050A14] rounded-xl overflow-hidden border border-white/10 ${className}`}>
      {/* Top Header Mode Switcher Bar */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-black/60 border-b border-white/10 text-xs">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          <span className="font-bold text-white text-[11px] truncate max-w-[200px]">{contract.name}</span>
          <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#00B4D8]/20 text-[#00B4D8] font-mono border border-[#00B4D8]/30">
            {contract.duration}s • {contract.elements.length} عناصر
          </span>
        </div>

        <div className="flex items-center gap-2">
          {/* Toggle Nested Scene Timeline */}
          <button
            onClick={() => setShowTimelineDrawer((prev) => !prev)}
            className={`px-2 py-0.5 rounded text-[10px] font-bold flex items-center gap-1 transition-all ${
              showTimelineDrawer ? 'bg-white/15 text-[#00B4D8]' : 'text-white/60 hover:text-white'
            }`}
            title="إظهار / إخفاء تايم لاين المشهد الداخلي"
          >
            <Layers className="w-3 h-3" />
            <span>Scene Timeline</span>
            {showTimelineDrawer ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>

          {/* Dual Mode Switcher */}
          <div className="flex items-center gap-1 bg-white/5 p-0.5 rounded-lg border border-white/10">
            <button
              onClick={() => setRenderMode('canvas')}
              className={`px-2 py-0.5 rounded text-[10px] font-bold flex items-center gap-1 transition-all ${
                renderMode === 'canvas'
                  ? 'bg-[#00B4D8] text-black shadow-sm'
                  : 'text-white/60 hover:text-white'
              }`}
              title="معاينة محرك الكانفاس الحتمي (تطابق 100% مع تصدير الفيديو)"
            >
              <Monitor className="w-3 h-3" />
              <span>Canvas / GPU</span>
            </button>

            <button
              onClick={() => {
                sendSeekToIframe(latestTimeRef.current, true);
                setRenderMode('html_iframe');
              }}
              className={`px-2 py-0.5 rounded text-[10px] font-bold flex items-center gap-1 transition-all ${
                renderMode === 'html_iframe'
                  ? 'bg-violet-500 text-white shadow-sm'
                  : 'text-white/60 hover:text-white'
              }`}
              title="معاينة إطار HTML/CSS/JS المعزول داخل Sandbox"
            >
              <Code2 className="w-3 h-3" />
              <span>HTML/CSS/JS</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Preview Container */}
      <div
        ref={containerRef}
        style={{ aspectRatio: '16 / 9' }}
        onPointerDown={handleOverlayPointerDown}
        className="relative w-full aspect-video bg-[#070D18] flex items-center justify-center overflow-hidden cursor-crosshair select-none"
      >
        <canvas
          ref={canvasRef}
          width={width}
          height={height}
          className={`relative w-full h-full block object-contain pointer-events-none transition-opacity duration-75 ${
            renderMode === 'canvas' ? 'opacity-100 z-10' : 'opacity-0 z-0'
          }`}
        />
        <iframe
          ref={iframeRef}
          srcDoc={iframeSrcDoc}
          onLoad={handleIframeLoad}
          sandbox="allow-scripts"
          className={`absolute inset-0 w-full h-full border-none pointer-events-none transition-opacity duration-75 ${
            renderMode === 'html_iframe' ? 'opacity-100 z-10' : 'opacity-0 z-0'
          }`}
          title="Code Authored Motion Scene Sandbox"
        />

        {/* Snapping Guidelines */}
        {snapX && (
          <div className="absolute top-0 bottom-0 left-1/2 w-0.5 bg-[#00B4D8] z-40 pointer-events-none shadow-[0_0_8px_#00B4D8]" />
        )}
        {snapY && (
          <div className="absolute left-0 right-0 top-1/2 h-0.5 bg-[#00B4D8] z-40 pointer-events-none shadow-[0_0_8px_#00B4D8]" />
        )}

        {/* DIRECT VISUAL MANIPULATION OVERLAY */}
        {selectedEvaluatedState && (
          <div
            style={{
              position: 'absolute',
              left: `${selectedEvaluatedState.x}px`,
              top: `${selectedEvaluatedState.y}px`,
              width: `${selectedEvaluatedState.width}px`,
              height: `${selectedEvaluatedState.height}px`,
              transform: `scale(${selectedEvaluatedState.scale ?? 1}) rotate(${selectedEvaluatedState.rotation ?? 0}deg)`,
              transformOrigin: 'center center',
              zIndex: 35,
            }}
            className="pointer-events-none"
          >
            {/* Outer Bounding Box */}
            <div
              onPointerDown={(e) => startHandleDrag('drag', e)}
              className="absolute inset-0 border-2 border-[#00B4D8] bg-[#00B4D8]/5 cursor-move pointer-events-auto"
            />

            {/* Rotation Handle (Top Center) */}
            <div
              onPointerDown={(e) => startHandleDrag('rotate', e)}
              className="absolute -top-7 left-1/2 -translate-x-1/2 flex flex-col items-center cursor-grab active:cursor-grabbing pointer-events-auto"
            >
              <div className="w-5 h-5 rounded-full bg-[#00B4D8] text-black flex items-center justify-center shadow-lg hover:scale-125 transition-transform">
                <RotateCw className="w-3 h-3 stroke-[2.5]" />
              </div>
              <div className="w-0.5 h-2 bg-[#00B4D8]" />
            </div>

            {/* 8 Resize Handles */}
            <div
              onPointerDown={(e) => startHandleDrag('nw', e)}
              className="absolute -top-1.5 -left-1.5 w-3 h-3 bg-white border-2 border-[#00B4D8] rounded-sm cursor-nwse-resize pointer-events-auto shadow hover:scale-125"
            />
            <div
              onPointerDown={(e) => startHandleDrag('n', e)}
              className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-3 h-3 bg-white border-2 border-[#00B4D8] rounded-sm cursor-ns-resize pointer-events-auto shadow hover:scale-125"
            />
            <div
              onPointerDown={(e) => startHandleDrag('ne', e)}
              className="absolute -top-1.5 -right-1.5 w-3 h-3 bg-white border-2 border-[#00B4D8] rounded-sm cursor-nesw-resize pointer-events-auto shadow hover:scale-125"
            />
            <div
              onPointerDown={(e) => startHandleDrag('e', e)}
              className="absolute top-1/2 -right-1.5 -translate-y-1/2 w-3 h-3 bg-white border-2 border-[#00B4D8] rounded-sm cursor-ew-resize pointer-events-auto shadow hover:scale-125"
            />
            <div
              onPointerDown={(e) => startHandleDrag('se', e)}
              className="absolute -bottom-1.5 -right-1.5 w-3 h-3 bg-white border-2 border-[#00B4D8] rounded-sm cursor-nwse-resize pointer-events-auto shadow hover:scale-125"
            />
            <div
              onPointerDown={(e) => startHandleDrag('s', e)}
              className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-3 h-3 bg-white border-2 border-[#00B4D8] rounded-sm cursor-ns-resize pointer-events-auto shadow hover:scale-125"
            />
            <div
              onPointerDown={(e) => startHandleDrag('sw', e)}
              className="absolute -bottom-1.5 -left-1.5 w-3 h-3 bg-white border-2 border-[#00B4D8] rounded-sm cursor-nesw-resize pointer-events-auto shadow hover:scale-125"
            />
            <div
              onPointerDown={(e) => startHandleDrag('w', e)}
              className="absolute top-1/2 -left-1.5 -translate-y-1/2 w-3 h-3 bg-white border-2 border-[#00B4D8] rounded-sm cursor-ew-resize pointer-events-auto shadow hover:scale-125"
            />
          </div>
        )}

        {/* Time Overlay Badge */}
        <div className="absolute bottom-2 left-2 z-20 px-2 py-0.5 rounded bg-black/75 text-[#00B4D8] text-[10px] font-mono border border-white/10 backdrop-blur-sm">
          {currentTime.toFixed(2)}s / {contract.duration.toFixed(1)}s
        </div>
      </div>

      {/* NESTED SCENE TIMELINE DRAWER */}
      {showTimelineDrawer && (
        <MotionSceneTimeline
          doc={doc}
          currentTime={currentTime}
          isPlaying={isPlaying}
          selectedElementId={activeSelectedId}
          onSelectElement={handleSelectElement}
          onUpdateElement={handleUpdateElement}
          onUpdateDoc={handleUpdateDoc}
          onSeek={onSeek || (() => {})}
          onTogglePlay={onTogglePlay}
        />
      )}
    </div>
  );
};
