'use client';

import { useState, useEffect, useCallback, useMemo, RefObject } from 'react';
import {
  PreviewTransformEngine,
  PreviewTransformState,
  ZoomPreset,
  ViewportDimensions,
  CompositionDimensions,
} from '@/lib/composition';

export interface UsePreviewTransformOptions {
  readonly containerRef: RefObject<HTMLElement | null>;
  readonly compositionWidth: number;
  readonly compositionHeight: number;
  readonly defaultZoom?: ZoomPreset;
}

export interface UsePreviewTransformReturn {
  readonly transform: PreviewTransformState;
  readonly zoomMode: ZoomPreset;
  readonly setZoomMode: (mode: ZoomPreset) => void;
  readonly pan: { readonly x: number; readonly y: number };
  readonly setPan: (pan: { readonly x: number; readonly y: number }) => void;
  readonly resetView: () => void;
  readonly viewportDimensions: ViewportDimensions;
}

export function usePreviewTransform({
  containerRef,
  compositionWidth,
  compositionHeight,
  defaultZoom = 'fit',
}: UsePreviewTransformOptions): UsePreviewTransformReturn {
  const [viewportDimensions, setViewportDimensions] = useState<ViewportDimensions>({
    width: 800,
    height: 450,
  });

  const [zoomMode, setZoomMode] = useState<ZoomPreset>(defaultZoom);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  // 1. Observe container resize with ResizeObserver
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    // Initial measure
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setViewportDimensions({
        width: Math.floor(rect.width),
        height: Math.floor(rect.height),
      });
    }

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          setViewportDimensions({
            width: Math.floor(width),
            height: Math.floor(height),
          });
        }
      }
    });

    observer.observe(el);

    return () => {
      observer.disconnect();
    };
  }, [containerRef]);

  // 2. Reset pan when zoom is set to 'fit'
  const handleSetZoomMode = useCallback((mode: ZoomPreset) => {
    setZoomMode(mode);
    if (mode === 'fit') {
      setPan({ x: 0, y: 0 });
    }
  }, []);

  const resetView = useCallback(() => {
    setZoomMode('fit');
    setPan({ x: 0, y: 0 });
  }, []);

  // 3. Compute deterministic transform
  const composition: CompositionDimensions = useMemo(
    () => ({
      width: compositionWidth,
      height: compositionHeight,
    }),
    [compositionWidth, compositionHeight]
  );

  const transform = useMemo(() => {
    return PreviewTransformEngine.calculateTransform(
      composition,
      viewportDimensions,
      zoomMode,
      pan
    );
  }, [composition, viewportDimensions, zoomMode, pan]);

  return {
    transform,
    zoomMode,
    setZoomMode: handleSetZoomMode,
    pan,
    setPan,
    resetView,
    viewportDimensions,
  };
}
