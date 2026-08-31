'use client';

import React, { useCallback } from 'react';
import { ZoomPreset, PreviewTransformEngine, FrameTime } from '@/lib/composition';
import {
  Maximize2,
  Minimize2,
  Shield,
  ZoomIn,
  LayoutTemplate,
  Minus,
  Plus,
} from 'lucide-react';
import { ASPECT_RATIO_PRESETS } from '@/lib/types';

export interface PreviewControlsProps {
  // Viewport Presentation Controls
  readonly zoomMode: ZoomPreset;
  readonly onZoomChange: (mode: ZoomPreset) => void;
  readonly isFullscreen: boolean;
  readonly onToggleFullscreen: () => void;

  // Composition Space Controls
  readonly currentFrame: number;
  readonly fps: number;
  readonly compositionWidth: number;
  readonly compositionHeight: number;
  readonly activePresetId?: string;
  readonly onPresetChange?: (presetId: string) => void;

  // Guides
  readonly activeSafeZone?: string;
  readonly onSafeZoneChange?: (zone: string) => void;
}

const ZOOM_STEPS: readonly ZoomPreset[] = [0.25, 0.5, 0.75, 1.0, 1.5, 2.0];

export const PreviewControls: React.FC<PreviewControlsProps> = ({
  zoomMode,
  onZoomChange,
  currentFrame,
  fps,
  compositionWidth,
  compositionHeight,
  isFullscreen,
  onToggleFullscreen,
  activeSafeZone = 'none',
  onSafeZoneChange,
  activePresetId = 'tiktok',
  onPresetChange,
}) => {
  const timecode = FrameTime.toTimecode(currentFrame, fps);

  // Zoom Step Handlers
  const handleZoomOut = useCallback(() => {
    if (zoomMode === 'fit') {
      onZoomChange(0.5);
      return;
    }
    const currentNum = Number(zoomMode);
    const prevStep = [...ZOOM_STEPS].reverse().find((s) => typeof s === 'number' && s < currentNum);
    if (prevStep) {
      onZoomChange(prevStep);
    }
  }, [zoomMode, onZoomChange]);

  const handleZoomIn = useCallback(() => {
    if (zoomMode === 'fit') {
      onZoomChange(1.0);
      return;
    }
    const currentNum = Number(zoomMode);
    const nextStep = ZOOM_STEPS.find((s) => typeof s === 'number' && s > currentNum);
    if (nextStep) {
      onZoomChange(nextStep);
    }
  }, [zoomMode, onZoomChange]);

  return (
    <div className="flex items-center justify-between px-3 py-1.5 bg-[#03101C]/90 backdrop-blur-md border border-[#00B4D8]/20 rounded-lg text-xs text-[#E0E1DD] select-none shadow-xl gap-4">
      {/* GROUP A: COMPOSITION CONTROLS (Project Level) */}
      <div className="flex items-center gap-2.5 flex-wrap">
        {/* 1. Composition Aspect Ratio & Resolution Preset */}
        {onPresetChange ? (
          <div className="flex items-center gap-1.5 bg-[#0A2540]/90 px-2.5 py-1 rounded-md border border-[#00B4D8]/30 shadow-sm hover:border-[#00B4D8]/60 transition-colors">
            <LayoutTemplate className="w-3.5 h-3.5 text-[#00B4D8]" />
            <select
              value={activePresetId}
              onChange={(e) => onPresetChange(e.target.value)}
              className="bg-transparent text-xs text-[#00B4D8] font-bold outline-none cursor-pointer pr-1"
              title="Project Composition & Aspect Ratio"
            >
              {ASPECT_RATIO_PRESETS.map((p) => (
                <option key={p.id} value={p.id} className="bg-[#03131F] text-gray-200">
                  {p.name} ({p.width}×{p.height})
                </option>
              ))}
            </select>
          </div>
        ) : (
          <span className="px-2.5 py-1 rounded-md bg-[#0A2540]/90 text-[#00B4D8] font-mono font-bold border border-[#00B4D8]/30">
            {compositionWidth} × {compositionHeight}
          </span>
        )}

        {/* 2. Master Timecode */}
        <span className="font-mono text-gray-200 font-semibold tracking-wider px-2 py-0.5 rounded bg-white/5 border border-white/10 text-[11px]">
          {timecode}
        </span>

        {/* 3. Platform Guides / Safe Zones */}
        {onSafeZoneChange && (
          <div className="flex items-center gap-1 bg-[#0A2540]/60 px-2 py-1 rounded-md border border-[#00B4D8]/15 hover:border-[#00B4D8]/30 transition-colors">
            <Shield className="w-3.5 h-3.5 text-[#00B4D8]" />
            <select
              value={activeSafeZone}
              onChange={(e) => onSafeZoneChange(e.target.value)}
              className="bg-transparent text-xs text-gray-300 outline-none cursor-pointer pr-1"
              title="Safe Zone Guides Overlay"
            >
              <option value="none" className="bg-[#03131F] text-gray-300">Guides: Off</option>
              <option value="tiktok" className="bg-[#03131F] text-gray-300">TikTok</option>
              <option value="shorts" className="bg-[#03131F] text-gray-300">Shorts</option>
              <option value="reels" className="bg-[#03131F] text-gray-300">Reels</option>
            </select>
          </div>
        )}
      </div>

      {/* SEPARATOR */}
      <div className="h-4 w-px bg-white/15 hidden sm:block" />

      {/* GROUP B: VIEWPORT & PRESENTATION CONTROLS (Display Level) */}
      <div className="flex items-center gap-1.5">
        {/* Step Zoom Out [ - ] */}
        <button
          onClick={handleZoomOut}
          className="p-1 rounded hover:bg-white/10 text-gray-300 hover:text-white transition-colors disabled:opacity-30 disabled:pointer-events-none"
          title="Zoom Out"
          disabled={zoomMode === 0.25}
        >
          <Minus className="w-3.5 h-3.5" />
        </button>

        {/* Zoom Preset Selector [ 100% ▼ ] */}
        <div className="flex items-center gap-1 bg-[#0A2540]/60 px-2 py-1 rounded-md border border-[#00B4D8]/15">
          <ZoomIn className="w-3.5 h-3.5 text-[#00B4D8]" />
          <select
            value={zoomMode}
            onChange={(e) => {
              const val = e.target.value;
              const numeric = Number(val);
              onZoomChange(isNaN(numeric) ? (val as ZoomPreset) : (numeric as ZoomPreset));
            }}
            className="bg-transparent text-xs text-gray-200 outline-none cursor-pointer pr-1 font-mono font-medium"
            title="Viewport Zoom Level"
          >
            {PreviewTransformEngine.ZOOM_PRESETS.map((p) => (
              <option key={String(p.id)} value={p.id} className="bg-[#03131F] text-gray-300">
                {p.label}
              </option>
            ))}
          </select>
        </div>

        {/* Step Zoom In [ + ] */}
        <button
          onClick={handleZoomIn}
          className="p-1 rounded hover:bg-white/10 text-gray-300 hover:text-white transition-colors disabled:opacity-30 disabled:pointer-events-none"
          title="Zoom In"
          disabled={zoomMode === 2.0}
        >
          <Plus className="w-3.5 h-3.5" />
        </button>

        {/* Quick Fit Button [ Fit ] */}
        <button
          onClick={() => onZoomChange('fit')}
          className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors border ${
            zoomMode === 'fit'
              ? 'bg-[#00B4D8]/20 border-[#00B4D8]/50 text-[#00B4D8]'
              : 'bg-white/5 border-white/10 text-gray-400 hover:text-white hover:bg-white/10'
          }`}
          title="Fit to Viewport"
        >
          Fit
        </button>

        {/* Fullscreen Toggle [ ⛶ ] */}
        <button
          onClick={onToggleFullscreen}
          className="p-1.5 rounded hover:bg-[#00B4D8]/20 text-gray-300 hover:text-white transition-colors border border-transparent hover:border-[#00B4D8]/30"
          title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Preview'}
        >
          {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  );
};
