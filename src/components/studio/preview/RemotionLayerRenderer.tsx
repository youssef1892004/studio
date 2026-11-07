'use client';

import React from 'react';
import { CanonicalLayer, EvaluatedVisualLayer } from '@/lib/composition';
import { RemotionSceneDocument } from '@/lib/remotion/types';
import { RemotionVideoContext } from '@/lib/remotion/core';
import { SaaSPromotionComposition } from '@/lib/remotion/compositions/SaaSPromotionComposition';

export interface RemotionLayerRendererProps {
  layer: CanonicalLayer;
  evaluated: EvaluatedVisualLayer;
  isPlaying: boolean;
  compositionWidth: number;
  compositionHeight: number;
}

export const RemotionLayerRenderer: React.FC<RemotionLayerRendererProps> = ({
  layer,
  evaluated,
  isPlaying,
  compositionWidth,
  compositionHeight,
}) => {
  const doc = (layer as any).remotionScene as RemotionSceneDocument | undefined;
  if (!doc) return null;

  const fps = doc.fps || 30;

  // Frame calculation directly aligned with Studio's playhead
  const localFrame = evaluated.localFrame !== undefined
    ? evaluated.localFrame
    : Math.floor((evaluated.localTimeSeconds ?? 0) * fps);

  // Clamp within scene duration
  const boundedFrame = Math.max(0, Math.min(localFrame, (doc.durationInFrames || 240) - 1));

  return (
    <div className="w-full h-full relative overflow-hidden pointer-events-none select-none">
      <RemotionVideoContext.Provider
        value={{
          currentFrame: boundedFrame,
          config: {
            width: compositionWidth,
            height: compositionHeight,
            fps,
            durationInFrames: doc.durationInFrames || 240,
          },
        }}
      >
        {doc.compositionId === 'saas_promotion' && (
          <SaaSPromotionComposition {...doc.props} />
        )}
      </RemotionVideoContext.Provider>
    </div>
  );
};
