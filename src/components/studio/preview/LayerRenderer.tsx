'use client';

import React from 'react';
import { CanonicalLayer, EvaluatedVisualLayer } from '@/lib/composition';
import { VideoLayerRenderer } from './VideoLayerRenderer';
import { ImageLayerRenderer } from './ImageLayerRenderer';
import { TextLayerRenderer } from './TextLayerRenderer';

export interface LayerRendererProps {
  readonly layer: CanonicalLayer;
  readonly evaluated: EvaluatedVisualLayer;
  readonly isPlaying: boolean;
  readonly playbackRate: number;
  readonly videoPool: Map<string, HTMLVideoElement>;
  readonly compositionWidth: number;
  readonly compositionHeight: number;
  readonly isSelected: boolean;
  readonly onClick?: (e: React.MouseEvent) => void;
}

export const LayerRenderer: React.FC<LayerRendererProps> = ({
  layer,
  evaluated,
  isPlaying,
  playbackRate,
  videoPool,
  compositionWidth,
  compositionHeight,
  isSelected,
  onClick,
}) => {
  const tf = layer.transform;

  // Canonical CSS Transform in Composition Space
  const anchorXPercent = tf.anchorX * 100;
  const anchorYPercent = tf.anchorY * 100;
  const transformString = `translate(-${anchorXPercent}%, -${anchorYPercent}%) scale(${tf.scaleX}, ${tf.scaleY}) rotate(${tf.rotation}deg)`;

  const containerStyle: React.CSSProperties = {
    position: 'absolute',
    left: `${tf.x}px`,
    top: `${tf.y}px`,
    width: `${tf.width}px`,
    height: `${tf.height}px`,
    transform: transformString,
    transformOrigin: 'center center',
    opacity: evaluated.effectiveOpacity,
    zIndex: layer.zIndex,
  };

  return (
    <div
      id={`canonical-layer-${layer.id}`}
      data-layer-id={layer.id}
      data-layer-type={layer.type}
      className={`absolute select-none cursor-pointer ${
        isSelected ? 'ring-2 ring-[#00B4D8] ring-offset-1 ring-offset-transparent' : ''
      }`}
      style={containerStyle}
      onClick={onClick}
    >
      {/* 1. Video / Scene Layers */}
      {(layer.type === 'video' || layer.type === 'scene') && (
        <VideoLayerRenderer
          layer={layer}
          evaluated={evaluated}
          isPlaying={isPlaying}
          playbackRate={playbackRate}
          videoPool={videoPool}
        />
      )}

      {/* 2. Image Layers */}
      {layer.type === 'image' && (
        <ImageLayerRenderer
          layer={layer}
          evaluated={evaluated}
        />
      )}

      {/* 3. Text / Subtitle Layers */}
      {(layer.type === 'text' || layer.type === 'subtitle') && (
        <TextLayerRenderer
          layer={layer}
          evaluated={evaluated}
          compositionWidth={compositionWidth}
          compositionHeight={compositionHeight}
        />
      )}
    </div>
  );
};
