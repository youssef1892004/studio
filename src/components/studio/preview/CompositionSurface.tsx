import React from 'react';
import {
  CanonicalComposition,
  EvaluatedFrame,
  PreviewTransformState,
} from '@/lib/composition';
import { LayerRenderer } from './LayerRenderer';
import { PreviewTransformHandles } from './PreviewTransformHandles';
import { usePreviewInteraction } from './usePreviewInteraction';
import { AdaptiveViewportEngine } from '@/lib/composition/adaptive-viewport';

export interface CompositionSurfaceProps {
  readonly composition: CanonicalComposition;
  readonly evaluatedFrame: EvaluatedFrame;
  readonly transformState: PreviewTransformState;
  readonly isPlaying: boolean;
  readonly playbackRate: number;
  readonly videoPool: Map<string, HTMLVideoElement>;
  readonly selectedLayerId?: string;
  readonly onSelectLayer?: (layerId: string) => void;
  readonly onTransformCommit?: (transform: any) => void;
  readonly onTransformChange?: (transform: any) => void;
  readonly activeSafeZone?: string;
  readonly upcomingVisualLayers?: readonly any[];
  readonly onBufferingChange?: (layerId: string, isBuffering: boolean) => void;
}

export const CompositionSurface: React.FC<CompositionSurfaceProps> = ({
  composition,
  evaluatedFrame,
  transformState,
  isPlaying,
  playbackRate,
  videoPool,
  selectedLayerId,
  onSelectLayer,
  onTransformCommit,
  onTransformChange,
  activeSafeZone = 'none',
}) => {
  const compW = composition.width;
  const compH = composition.height;

  const selectedVisual = evaluatedFrame.activeVisualLayers.find(
    (l) => l.layer.id === selectedLayerId
  );

  const viewportState = AdaptiveViewportEngine.calculateAdaptiveViewport({
    composition: { width: compW, height: compH },
    viewport: { width: transformState.renderWidth, height: transformState.renderHeight },
  });

  const { startInteraction } = usePreviewInteraction({
    selectedTransform: selectedVisual?.layer.transform,
    compositionWidth: compW,
    compositionHeight: compH,
    viewportState,
    onTransformCommit,
    onTransformChange,
  });

  // Viewport mapping transform
  const surfaceStyle: React.CSSProperties = {
    position: 'absolute',
    left: 0,
    top: 0,
    width: `${compW}px`,
    height: `${compH}px`,
    transform: `translate(${transformState.offsetX}px, ${transformState.offsetY}px) scale(${transformState.effectiveScale})`,
    transformOrigin: '0 0',
    backgroundColor: composition.background.color || '#000000',
    overflow: 'hidden', // Strict composition clipping boundary
    boxShadow: '0 20px 50px rgba(0, 0, 0, 0.6)',
  };

  return (
    <div id="composition-surface" style={surfaceStyle} className="select-none">
      {/* 1. Canvas Layers */}
      {evaluatedFrame.activeVisualLayers.map((evaluated) => {
        const layer = evaluated.layer;
        const isSelected = selectedLayerId === layer.id;

        return (
          <LayerRenderer
            key={layer.id}
            layer={layer}
            evaluated={evaluated}
            isPlaying={isPlaying}
            playbackRate={playbackRate}
            videoPool={videoPool}
            compositionWidth={compW}
            compositionHeight={compH}
            isSelected={isSelected}
            onClick={(e) => {
              e.stopPropagation();
              onSelectLayer?.(layer.id);
            }}
          />
        );
      })}

      {/* 2. Platform Safe Zone Overlays (Strictly scaled to Composition Space) */}
      {activeSafeZone === 'tiktok' && (
        <div className="absolute inset-0 pointer-events-none border-2 border-[#00B4D8]/30">
          {/* Top header safe zone */}
          <div className="absolute top-0 left-0 right-0 h-[15%] bg-red-500/10 border-b border-red-500/30 flex items-center justify-center text-red-300 text-xs font-mono">
            TikTok Top UI (15%)
          </div>
          {/* Right actions safe zone */}
          <div className="absolute top-[15%] right-0 bottom-[25%] w-[18%] bg-red-500/10 border-l border-red-500/30 flex items-center justify-center text-red-300 text-[10px] font-mono [writing-mode:vertical-rl]">
            Action Icons (18%)
          </div>
          {/* Bottom caption safe zone */}
          <div className="absolute bottom-0 left-0 right-0 h-[25%] bg-red-500/10 border-t border-red-500/30 flex items-center justify-center text-red-300 text-xs font-mono">
            Caption & Audio Safe Zone (25%)
          </div>
        </div>
      )}

      {activeSafeZone === 'shorts' && (
        <div className="absolute inset-0 pointer-events-none border-2 border-red-500/30">
          <div className="absolute top-0 left-0 right-0 h-[10%] bg-red-500/10 border-b border-red-500/30 flex items-center justify-center text-red-300 text-xs font-mono">
            YouTube Shorts Top Header
          </div>
          <div className="absolute bottom-0 left-0 right-0 h-[20%] bg-red-500/10 border-t border-red-500/30 flex items-center justify-center text-red-300 text-xs font-mono">
            Shorts Channel Info & Audio
          </div>
        </div>
      )}

      {activeSafeZone === 'reels' && (
        <div className="absolute inset-0 pointer-events-none border-2 border-pink-500/30">
          <div className="absolute top-0 left-0 right-0 h-[12%] bg-pink-500/10 border-b border-pink-500/30 flex items-center justify-center text-pink-300 text-xs font-mono">
            Instagram Reels Top Header
          </div>
          <div className="absolute bottom-0 left-0 right-0 h-[22%] bg-pink-500/10 border-t border-pink-500/30 flex items-center justify-center text-pink-300 text-xs font-mono">
            Reels Bottom Info
          </div>
        </div>
      )}

      {/* 3. Interactive Transform Handles for Selected Visual Layer */}
      {selectedVisual && (
        <PreviewTransformHandles
          transform={selectedVisual.layer.transform}
          onHandlePointerDown={startInteraction}
        />
      )}
    </div>
  );
};
