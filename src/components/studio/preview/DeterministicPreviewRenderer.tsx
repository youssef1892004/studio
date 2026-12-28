'use client';

import React, { useRef, useMemo, useState, useCallback, useEffect } from 'react';
import {
  TimelineNormalizer,
  FrameEvaluator,
  FrameTime,
  CanonicalComposition,
  EvaluatedFrame,
  ZoomPreset,
} from '@/lib/composition';
import { TimelineItem, AspectRatioPreset, ASPECT_RATIO_PRESETS } from '@/lib/types';
import { usePreviewTransform } from './usePreviewTransform';
import { CompositionSurface } from './CompositionSurface';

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
  readonly globalFilter?: string;
  readonly activeId?: string | null;
  readonly onSelectLayer?: (layerId: string) => void;
  readonly onTransformUpdate?: (newTransform: any) => void;
  readonly onTextUpdate?: (id: string, text: string) => void;
  readonly onSeek?: (time: number) => void;
  readonly onPlayPause?: () => void;
  // Lifted controls — driven by header
  readonly zoomMode?: ZoomPreset;
  readonly onZoomChange?: (mode: ZoomPreset) => void;
  readonly activeSafeZone?: string;
  readonly onSafeZoneChange?: (zone: string) => void;
  /** Exposes the canvas container ref so the header can request fullscreen on it */
  readonly onContainerRef?: (el: HTMLDivElement | null) => void;
  readonly isBuffering?: boolean;
  readonly onBufferingChange?: (isBuffering: boolean) => void;
  // Phase 7D.5 / 7D.5.1: Motion Graphics element level selection & transforms
  readonly selectedMotionElementId?: string | null;
  readonly onSelectMotionElement?: (elementId: string | null) => void;
  readonly onUpdateMotionElement?: (layerId: string, elementId: string, newTransform: any, isCommit?: boolean) => void;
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
  globalFilter,
  activeId,
  onSelectLayer,
  onTransformUpdate,
  onTextUpdate,
  zoomMode: zoomModeProp,
  onZoomChange: onZoomChangeProp,
  activeSafeZone: activeSafeZoneProp,
  onSafeZoneChange: onSafeZoneChangeProp,
  onContainerRef,
  isBuffering = false,
  onBufferingChange,
  selectedMotionElementId,
  onSelectMotionElement,
  onUpdateMotionElement,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  // Safe zone — prefer lifted prop, sync with canvasSettings.safeZone updates
  const [internalSafeZone, setInternalSafeZone] = useState<string>(canvasSettings?.safeZone || 'none');
  useEffect(() => {
    if (canvasSettings?.safeZone !== undefined) {
      setInternalSafeZone(canvasSettings.safeZone || 'none');
    }
  }, [canvasSettings?.safeZone]);
  const activeSafeZone = activeSafeZoneProp ?? internalSafeZone;
  const setActiveSafeZone = onSafeZoneChangeProp ?? setInternalSafeZone;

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
    zoomMode: internalZoomMode,
    setZoomMode: setInternalZoomMode,
  } = usePreviewTransform({
    containerRef,
    compositionWidth: composition.width,
    compositionHeight: composition.height,
    defaultZoom: zoomModeProp ?? 'fit',
  });

  // Use lifted zoom if provided, otherwise internal
  const zoomMode = zoomModeProp ?? internalZoomMode;
  const setZoomMode = useCallback((mode: ZoomPreset) => {
    setInternalZoomMode(mode);
    onZoomChangeProp?.(mode);
  }, [setInternalZoomMode, onZoomChangeProp]);

  // Expose container ref to parent (for header fullscreen button)
  useEffect(() => {
    onContainerRef?.(containerRef.current);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 4. Evaluate Active Frame Deterministically (clamp to last valid frame [0, durationFrames - 1] at timeline end)
  const currentFrame = useMemo(() => {
    const rawFrame = FrameTime.secondsToFrame(currentTime, composition.fps);
    return composition.durationFrames > 0
      ? Math.min(composition.durationFrames - 1, Math.max(0, rawFrame))
      : rawFrame;
  }, [currentTime, composition.fps, composition.durationFrames]);

  const evaluatedFrame: EvaluatedFrame = useMemo(() => {
    return FrameEvaluator.evaluate(composition, currentFrame);
  }, [composition, currentFrame]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      // keep in sync if fullscreen is triggered from outside
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full flex flex-col items-center justify-center bg-[#07090d] overflow-hidden select-none"
      onClick={() => onSelectLayer?.('')}
    >
      {/* Media Buffering Feedback Indicator */}
      {isBuffering && isPlaying && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/25 pointer-events-none backdrop-blur-[1px] transition-opacity duration-150">
          <div className="flex items-center gap-2.5 px-4 py-2 rounded-full bg-gray-900/85 border border-white/10 text-white shadow-2xl">
            <div className="w-3.5 h-3.5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            <span className="text-xs font-medium tracking-wide">جاري التجهيز...</span>
          </div>
        </div>
      )}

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
          onTransformChange={onTransformUpdate}
          activeSafeZone={activeSafeZone}
          globalFilter={globalFilter}
          selectedMotionElementId={selectedMotionElementId}
          onSelectMotionElement={onSelectMotionElement}
          onUpdateMotionElement={onUpdateMotionElement}
        />
      </div>
    </div>
  );
};
