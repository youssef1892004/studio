'use client';

import React, { useRef, useMemo, useState, useCallback, useEffect } from 'react';
import {
  TimelineNormalizer,
  FrameEvaluator,
  FrameTime,
  CanonicalComposition,
  EvaluatedFrame,
} from '@/lib/composition';
import { TimelineItem, AspectRatioPreset, ASPECT_RATIO_PRESETS } from '@/lib/types';
import { usePreviewTransform } from './usePreviewTransform';
import { CompositionSurface } from './CompositionSurface';
import { PreviewControls } from './PreviewControls';

export interface DeterministicPreviewRendererProps {
  readonly timelineItems: readonly TimelineItem[];
  readonly currentTime: number;
  readonly isPlaying: boolean;
  readonly playbackRate?: number;
  readonly activePresetId?: string;
  readonly onPresetChange?: (presetId: string) => void;
  readonly aspectRatio?: number;
  readonly canvasSettings?: {
    readonly bgColor?: string;
    readonly blur?: boolean;
    readonly padding?: string;
    readonly safeZone?: string;
  };
  readonly activeId?: string | null;
  readonly onSelectLayer?: (layerId: string) => void;
  readonly onTransformUpdate?: (newTransform: any) => void;
  readonly onTextUpdate?: (id: string, text: string) => void;
  readonly onSeek?: (time: number) => void;
  readonly onPlayPause?: () => void;
}

// Module-level video pool to preserve hardware decoders across timeline changes
const globalVideoPool = new Map<string, HTMLVideoElement>();

export const DeterministicPreviewRenderer: React.FC<DeterministicPreviewRendererProps> = ({
  timelineItems,
  currentTime,
  isPlaying,
  playbackRate = 1.0,
  activePresetId = 'youtube',
  onPresetChange,
  aspectRatio = 16 / 9,
  canvasSettings,
  activeId,
  onSelectLayer,
  onTransformUpdate,
  onTextUpdate,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [activeSafeZone, setActiveSafeZone] = useState<string>(canvasSettings?.safeZone || 'none');

  // 1. Resolve Active Preset & Composition Dimensions
  const currentPreset: AspectRatioPreset = useMemo(() => {
    const found = ASPECT_RATIO_PRESETS.find((p) => p.id === activePresetId);
    if (found) return found;

    // Derive dimensions from numeric aspect ratio
    if (aspectRatio >= 1) {
      return {
        id: 'custom',
        name: 'Custom Landscape',
        width: Math.round(1080 * aspectRatio / 2) * 2,
        height: 1080,
        ratio: aspectRatio,
        description: 'Custom',
      };
    } else {
      return {
        id: 'custom',
        name: 'Custom Portrait',
        width: 720,
        height: Math.round((720 / aspectRatio) / 2) * 2,
        ratio: aspectRatio,
        description: 'Custom',
      };
    }
  }, [activePresetId, aspectRatio]);

  // 2. Normalize Timeline State -> Immutable Canonical Composition Snapshot
  const composition: CanonicalComposition = useMemo(() => {
    return TimelineNormalizer.normalize({
      projectId: 'preview-session',
      timelineItems: timelineItems as TimelineItem[],
      preset: currentPreset,
      canvasSettings,
      fps: 30,
    });
  }, [timelineItems, currentPreset, canvasSettings]);

  // 3. Compute Viewport Transform & Zoom
  const {
    transform: transformState,
    zoomMode,
    setZoomMode,
    resetView,
  } = usePreviewTransform({
    containerRef,
    compositionWidth: composition.width,
    compositionHeight: composition.height,
    defaultZoom: 'fit',
  });

  // 4. Evaluate Active Frame Deterministically
  const currentFrame = useMemo(() => {
    return FrameTime.secondsToFrame(currentTime, composition.fps);
  }, [currentTime, composition.fps]);

  const evaluatedFrame: EvaluatedFrame = useMemo(() => {
    return FrameEvaluator.evaluate(composition, currentFrame);
  }, [composition, currentFrame]);

  // 5. Fullscreen Toggle Handler
  const handleToggleFullscreen = useCallback(() => {
    if (!containerRef.current) return;

    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
    }
  }, []);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full flex flex-col items-center justify-center bg-[#03131F] overflow-hidden select-none"
      onClick={() => onSelectLayer?.('')}
    >
      {/* Top Floating Controls Bar */}
      <div className="absolute top-3 left-3 right-3 z-30 pointer-events-auto">
        <PreviewControls
          zoomMode={zoomMode}
          onZoomChange={setZoomMode}
          currentFrame={currentFrame}
          fps={composition.fps}
          compositionWidth={composition.width}
          compositionHeight={composition.height}
          isFullscreen={isFullscreen}
          onToggleFullscreen={handleToggleFullscreen}
          activeSafeZone={activeSafeZone}
          onSafeZoneChange={setActiveSafeZone}
          activePresetId={activePresetId}
          onPresetChange={onPresetChange}
        />
      </div>

      {/* Main Canonical Composition Viewport Surface */}
      <div className="relative w-full h-full flex items-center justify-center pointer-events-auto">
        <CompositionSurface
          composition={composition}
          evaluatedFrame={evaluatedFrame}
          transformState={transformState}
          isPlaying={isPlaying}
          playbackRate={playbackRate}
          videoPool={globalVideoPool}
          selectedLayerId={activeId || undefined}
          onSelectLayer={onSelectLayer}
          onTransformCommit={onTransformUpdate}
          activeSafeZone={activeSafeZone}
        />
      </div>
    </div>
  );
};
