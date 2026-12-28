'use client';

import React, { useRef, useEffect, useState } from 'react';
import { CanonicalLayer, EvaluatedVisualLayer } from '@/lib/composition';
import { DeterministicMotionGraphicsCanvasRenderer } from '@/lib/motion-graphics/canvas-renderer';
import { ensureMotionDocumentFontsLoaded } from '@/lib/motion-graphics/font-preflight';

export interface MotionGraphicsLayerRendererProps {
  layer: CanonicalLayer;
  evaluated: EvaluatedVisualLayer;
  isPlaying: boolean;
  compositionWidth: number;
  compositionHeight: number;
}

export const MotionGraphicsLayerRenderer: React.FC<MotionGraphicsLayerRendererProps> = ({
  layer,
  evaluated,
  isPlaying,
  compositionWidth,
  compositionHeight,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const doc = layer.motionGraphics;
  const [imageLoadVersion, setImageLoadVersion] = useState(0);
  const [fontLoadVersion, setFontLoadVersion] = useState(0);

  // Local timeline seconds within the scene clip
  const localTime = evaluated.localTimeSeconds ?? (evaluated.localFrame / 30);

  // Preload any embedded images (e.g. user screenshots, logos) directly into domImageCache to trigger immediate re-render
  useEffect(() => {
    return DeterministicMotionGraphicsCanvasRenderer.preloadSceneImages(
      doc,
      () => setImageLoadVersion((v) => v + 1)
    );
  }, [doc]);

  // Preload referenced fonts (Arabic Cairo/IBM Plex + Latin Inter/Mono) and repaint once ready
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

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !doc) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    DeterministicMotionGraphicsCanvasRenderer.renderScene(
      ctx,
      doc,
      localTime,
      compositionWidth,
      compositionHeight,
      undefined,
      { layerId: layer.id }
    );
  }, [doc, layer.id, localTime, compositionWidth, compositionHeight, imageLoadVersion, fontLoadVersion]);

  if (!doc) return null;

  return (
    <div className="w-full h-full relative overflow-hidden pointer-events-none select-none">
      <canvas
        ref={canvasRef}
        width={compositionWidth}
        height={compositionHeight}
        className="block pointer-events-none select-none"
        style={{
          width: `${compositionWidth}px`,
          height: `${compositionHeight}px`,
        }}
      />
    </div>
  );
};
export default MotionGraphicsLayerRenderer;
