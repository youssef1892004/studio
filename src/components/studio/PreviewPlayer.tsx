'use client';

import React, { useMemo } from 'react';
import { DeterministicPreviewRenderer } from './preview/DeterministicPreviewRenderer';
import { TimelineItem } from '@/lib/types';
import { ZoomPreset } from '@/lib/composition';

export interface PreviewPlayerProps {
  timelineItems?: TimelineItem[];
  // Multi-layer support
  layers?: any[];
  activeId?: string | null;

  // Legacy/Single Item support
  activeMedia?: { id?: string; url: string; type: string; start: number; volume?: number; mediaStartOffset?: number } | null;

  isPlaying?: boolean;
  currentTime?: number;
  onPlayPause?: () => void;
  onSeek?: (time: number) => void;
  onVolumeChange?: (volume: number) => void;
  playbackRate?: number;
  activeTextItems?: { id: string; content: string; style: any; animation?: any; start?: number; duration?: number }[];
  onTextUpdate?: (id: string, newStyle: any) => void;
  aspectRatio?: number;
  activePresetId?: string;
  onPresetChange?: (presetId: string) => void;
  activeTransform?: { scale: number; x: number; y: number; rotation: number; baseWidthPercent?: number; baseHeightPercent?: number };
  onTransformUpdate?: (transform: { scale: number; x: number; y: number; rotation: number; baseWidthPercent?: number; baseHeightPercent?: number }) => void;
  onEditItem?: (id: string | null, type?: 'text' | 'media') => void;
  onMediaMetaUpdate?: (id: string, meta: { w: number; h: number; dur?: number }) => void;
  globalFilter?: string;
  canvasSettings?: { bgColor: string; blur: boolean; safeZone: string; padding: string };
  /** Controlled zoom driven by the header */
  zoomMode?: ZoomPreset;
  onZoomChange?: (mode: ZoomPreset) => void;
  onContainerRef?: (el: HTMLDivElement | null) => void;
  isBuffering?: boolean;
  onBufferingChange?: (isBuffering: boolean) => void;
  // Phase 7D.5: Motion Graphics element level selection & transforms
  selectedMotionElementId?: string | null;
  onSelectMotionElement?: (elementId: string | null) => void;
  onUpdateMotionElement?: (layerId: string, elementId: string, newTransform: any, isCommit?: boolean) => void;
}

export const PreviewPlayer: React.FC<PreviewPlayerProps> = ({
  timelineItems: timelineItemsProp,
  layers = [],
  activeId,
  activeMedia,
  isPlaying = false,
  currentTime = 0,
  onPlayPause,
  onSeek,
  playbackRate = 1.0,
  activeTextItems = [],
  onTextUpdate,
  aspectRatio = 16 / 9,
  activePresetId,
  onPresetChange,
  activeTransform,
  onTransformUpdate,
  onEditItem,
  canvasSettings,
  globalFilter,
  zoomMode,
  onZoomChange,
  onContainerRef,
  isBuffering = false,
  onBufferingChange,
  selectedMotionElementId,
  onSelectMotionElement,
  onUpdateMotionElement,
}) => {
  // Normalize incoming items to standard TimelineItem[]
  const timelineItems: TimelineItem[] = useMemo(() => {
    // 1. Prefer explicitly passed complete timelineItems array
    const sourceItems =
      timelineItemsProp && timelineItemsProp.length > 0
        ? timelineItemsProp
        : layers && layers.length > 0
        ? layers
        : [];

    if (sourceItems.length > 0) {
      const mapped: TimelineItem[] = sourceItems.map((layer, index) => {
        const itemUrl =
          layer.url ||
          layer.source ||
          (layer as any).src ||
          (layer as any).file ||
          (typeof layer.content === 'string' &&
          (layer.content.startsWith('http') ||
            layer.content.startsWith('blob:') ||
            layer.content.startsWith('/') ||
            layer.content.startsWith('data:'))
            ? layer.content
            : undefined);

        return {
          ...layer,
          id: layer.id || `layer-${index}`,
          type: layer.type || 'video',
          start: layer.start ?? 0,
          duration: layer.duration ?? 10,
          content: layer.content || itemUrl || '',
          url: itemUrl,
          layerIndex: layer.layerIndex ?? index,
          mediaStartOffset: layer.mediaStartOffset ?? 0,
          volume: layer.volume ?? 1.0,
          transform:
            layer.id === activeId && activeTransform
              ? { ...(layer.transform || {}), ...activeTransform }
              : layer.transform,
          textStyle: layer.textStyle || (layer as any).style,
          animation: layer.animation,
          visible: layer.visible ?? true,
          hidden: layer.hidden ?? false,
          locked: layer.locked ?? false,
          transition: (layer as any).transition,
          transitionIn: (layer as any).transitionIn,
          transitionOut: (layer as any).transitionOut,
          motionGraphics: layer.motionGraphics,
        };
      });

      // Merge activeTextItems if any are passed separately and not already in mapped
      if (activeTextItems && activeTextItems.length > 0) {
        activeTextItems.forEach((t, idx) => {
          if (!mapped.some((m) => m.id === t.id)) {
            mapped.push({
              id: t.id || `text-${idx}`,
              type: 'text',
              content: t.content,
              start: t.start ?? 0,
              duration: t.duration ?? 1000,
              textStyle: t.style,
            });
          }
        });
      }

      return mapped;
    }

    // 2. Fallback for single activeMedia / activeTextItems
    const fallbackItems: TimelineItem[] = [];
    if (activeMedia) {
      fallbackItems.push({
        id: activeMedia.id || 'active-media',
        type: (activeMedia.type || 'video') as any,
        content: activeMedia.url,
        url: activeMedia.url,
        start: activeMedia.start || 0,
        duration: 1000,
        mediaStartOffset: activeMedia.mediaStartOffset || 0,
        volume: activeMedia.volume ?? 1.0,
        transform: activeTransform,
      });
    }

    if (activeTextItems && activeTextItems.length > 0) {
      activeTextItems.forEach((t, idx) => {
        fallbackItems.push({
          id: t.id || `text-${idx}`,
          type: 'text',
          content: t.content,
          start: t.start ?? 0,
          duration: t.duration ?? 1000,
          textStyle: t.style,
        });
      });
    }

    return fallbackItems;
  }, [timelineItemsProp, layers, activeMedia, activeTransform, activeTextItems, activeId]);

  return (
    <div className="w-full h-full relative select-none">
      <DeterministicPreviewRenderer
        timelineItems={timelineItems}
        currentTime={currentTime}
        isPlaying={isPlaying}
        playbackRate={playbackRate}
        aspectRatio={aspectRatio}
        activePresetId={activePresetId}
        onPresetChange={onPresetChange}
        canvasSettings={canvasSettings}
        activeSafeZone={canvasSettings?.safeZone}
        globalFilter={globalFilter}
        activeId={activeId}
        onSelectLayer={(id) => onEditItem?.(id || null, 'media')}
        onTransformUpdate={onTransformUpdate}
        onTextUpdate={(id, text) => {
          const textItem = activeTextItems.find((t) => t.id === id);
          if (textItem && onTextUpdate) {
            onTextUpdate(id, { ...textItem.style, content: text });
          }
        }}
        onSeek={onSeek}
        onPlayPause={onPlayPause}
        zoomMode={zoomMode}
        onZoomChange={onZoomChange}
        onContainerRef={onContainerRef}
        isBuffering={isBuffering}
        onBufferingChange={onBufferingChange}
        selectedMotionElementId={selectedMotionElementId}
        onSelectMotionElement={onSelectMotionElement}
        onUpdateMotionElement={onUpdateMotionElement}
      />
    </div>
  );
};

export default PreviewPlayer;