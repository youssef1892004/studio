'use client';

import React, { useEffect, useRef, useState } from 'react';
import { MotionGraphicsDocument } from '@/lib/motion-graphics/types';
import { DeterministicMotionGraphicsCanvasRenderer } from '@/lib/motion-graphics/canvas-renderer';
import { ensureMotionDocumentFontsLoaded } from '@/lib/motion-graphics/font-preflight';

export interface MotionGraphicsPreviewFrameProps {
  document: MotionGraphicsDocument;
  currentTime?: number;
  isPlaying?: boolean;
  /** When true, currentTime is driven by an external authoritative playback clock */
  externalClock?: boolean;
  playbackRate?: number;
  width?: number;
  height?: number;
  className?: string;
  style?: React.CSSProperties;
}

export const MotionGraphicsPreviewFrame: React.FC<MotionGraphicsPreviewFrameProps> = ({
  document: doc,
  currentTime = 0,
  isPlaying = false,
  externalClock = false,
  playbackRate = 1.0,
  width,
  height,
  className = '',
  style = {},
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [containerDim, setContainerDim] = useState<{ w: number; h: number }>({
    w: width || 0,
    h: height || 0,
  });
  const [imageLoadVersion, setImageLoadVersion] = useState<number>(0);
  const [fontLoadVersion, setFontLoadVersion] = useState<number>(0);

  // Preload scene images into domImageCache so paused previews repaint immediately on decode
  useEffect(() => {
    return DeterministicMotionGraphicsCanvasRenderer.preloadSceneImages(
      doc,
      () => setImageLoadVersion((v) => v + 1)
    );
  }, [doc]);

  // Preload referenced fonts and trigger a clean redraw once loaded
  useEffect(() => {
    let cancelled = false;
    if (!doc) return;
    ensureMotionDocumentFontsLoaded(doc).then(() => {
      if (!cancelled) {
        setFontLoadVersion((v) => v + 1);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [doc]);

  // Observe container size when width/height are not explicitly provided
  useEffect(() => {
    if (width && height) {
      setContainerDim({ w: width, h: height });
      return;
    }

    const container = containerRef.current;
    if (!container) return;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setContainerDim({ w: Math.round(rect.width), h: Math.round(rect.height) });
      }
    };

    updateSize();

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0 && entry.contentRect.height > 0) {
          setContainerDim({
            w: Math.round(entry.contentRect.width),
            h: Math.round(entry.contentRect.height),
          });
        }
      }
    });

    ro.observe(container);
    return () => ro.disconnect();
  }, [width, height]);

  const targetW = width || (containerDim.w > 0 ? containerDim.w : 640);
  const targetH = height || (containerDim.h > 0 ? containerDim.h : 360);

  // Render loop: deterministic at currentTime when paused or driven by an external clock;
  // autonomous rAF loop only for self-running thumbnail previews without an external clock.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !doc) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!isPlaying || externalClock) {
      DeterministicMotionGraphicsCanvasRenderer.renderScene(
        ctx,
        doc,
        currentTime,
        targetW,
        targetH
      );
      return;
    }

    let animId: number;
    const startRealTime = performance.now();
    const duration = doc.duration || 5.0;
    const startSceneTime = currentTime >= duration ? 0 : currentTime;

    const tick = (now: number) => {
      const elapsedSec = ((now - startRealTime) / 1000) * playbackRate;
      const currentT = (startSceneTime + elapsedSec) % duration;

      DeterministicMotionGraphicsCanvasRenderer.renderScene(
        ctx,
        doc,
        currentT,
        targetW,
        targetH
      );

      animId = requestAnimationFrame(tick);
    };

    animId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animId);
  }, [doc, currentTime, isPlaying, externalClock, playbackRate, targetW, targetH, imageLoadVersion, fontLoadVersion]);

  if (!doc) return null;

  return (
    <div
      ref={containerRef}
      className={`relative overflow-hidden flex items-center justify-center ${className}`}
      style={{
        width: width ? `${width}px` : '100%',
        height: height ? `${height}px` : '100%',
        ...style,
      }}
    >
      <canvas
        ref={canvasRef}
        width={targetW}
        height={targetH}
        className="w-full h-full object-contain pointer-events-none select-none"
      />
    </div>
  );
};
