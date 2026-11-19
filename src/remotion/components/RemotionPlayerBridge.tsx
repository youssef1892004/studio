'use client';

/**
 * Muejam Studio — Official Remotion Player Integration (Phase 1 POC)
 *
 * Integrates the official @remotion/player package directly into Muejam Studio.
 * Renders MotionGraphicsRemotionComposition frame-by-frame with native controls,
 * hardware acceleration, full seeking, scrubbing, and zero flicker.
 */

import React, { useRef, useMemo, useEffect, useState, useCallback } from 'react';
import { Player, PlayerRef } from '@remotion/player';
import { MotionGraphicsDocument } from '../../lib/motion-graphics/types';
import type { TimelineItem } from '../../lib/types';
import { MotionGraphicsToRemotionAdapter } from '../adapters/MotionGraphicsToRemotionAdapter';
import { ProjectToRemotionAdapter } from '../adapters/ProjectToRemotionAdapter';
import { MotionGraphicsRemotionComposition, MotionGraphicsRemotionCompositionProps } from '../compositions/MotionGraphicsRemotionComposition';
import { MuejamRemotionComposition } from '../compositions/MuejamRemotionComposition';
import type { RemotionProjectCompositionProps } from '../types/project-render.types';
import { Monitor, CheckCircle, AlertCircle, Play, Pause, RotateCcw } from 'lucide-react';

export interface RemotionPlayerBridgeProps {
  document: MotionGraphicsDocument;
  timelineItems?: TimelineItem[];
  autoPlay?: boolean;
  className?: string;
  showCustomControls?: boolean;
  uiLocale?: 'ar' | 'en';
  onFrameUpdate?: (frame: number, timeSec: number) => void;
}

export const RemotionPlayerBridge: React.FC<RemotionPlayerBridgeProps> = ({
  document: doc,
  timelineItems,
  autoPlay = false,
  className = '',
  showCustomControls = true,
  uiLocale = 'ar',
  onFrameUpdate,
}) => {
  const isAr = uiLocale === 'ar';
  const playerRef = useRef<PlayerRef>(null);

  // Adapt canonical document deterministically
  const adapterResult = useMemo(() => {
    return MotionGraphicsToRemotionAdapter.adapt(doc);
  }, [doc]);

  const useUnifiedProjectComp = Boolean(timelineItems && timelineItems.length > 0);
  const projectProps: RemotionProjectCompositionProps | null = useMemo(() => {
    if (!useUnifiedProjectComp) return null;
    return ProjectToRemotionAdapter.adapt({
      projectId: doc.id,
      title: doc.name,
      timelineItems: timelineItems || [],
      motionDoc: doc,
      settings: {
        width: doc.width,
        height: doc.height,
        fps: doc.fps,
        duration: doc.duration,
        background: doc.backgroundGradient || doc.backgroundColor,
      },
    });
  }, [useUnifiedProjectComp, timelineItems, doc]);

  const { props: remotionProps, config } = adapterResult;
  const { fps, durationInFrames: docDurationFrames, width, height } = config;
  const durationInFrames = projectProps?.durationInFrames || docDurationFrames;

  const [currentFrame, setCurrentFrame] = useState(0);
  const [isPlaying, setIsPlaying] = useState(autoPlay);

  // Stable ref for onFrameUpdate to prevent listener churn and parent loop cycles
  const onFrameUpdateRef = useRef(onFrameUpdate);
  useEffect(() => {
    onFrameUpdateRef.current = onFrameUpdate;
  }, [onFrameUpdate]);

  // Track the last notified frame to deduplicate parent callbacks
  const lastNotifiedFrameRef = useRef<number>(-1);

  // Synchronize player frame events without infinite render loops
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;

    // Send initial frame notification if not yet notified
    const initialFrame = player.getCurrentFrame();
    if (lastNotifiedFrameRef.current === -1) {
      lastNotifiedFrameRef.current = initialFrame;
      onFrameUpdateRef.current?.(initialFrame, initialFrame / fps);
    }

    const onFrame = (e?: { detail?: { frame?: number } }) => {
      const frame = typeof e?.detail?.frame === 'number' ? e.detail.frame : player.getCurrentFrame();

      // Deduplicate state update: only update when the frame actually differs
      setCurrentFrame((prev) => (prev === frame ? prev : frame));

      // Deduplicate parent notifications to prevent triggering parent re-render loops
      if (lastNotifiedFrameRef.current !== frame) {
        lastNotifiedFrameRef.current = frame;
        onFrameUpdateRef.current?.(frame, frame / fps);
      }
    };

    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);

    player.addEventListener('frameupdate', onFrame);
    player.addEventListener('timeupdate', onFrame);
    player.addEventListener('seeked', onFrame);
    player.addEventListener('play', onPlay);
    player.addEventListener('pause', onPause);

    return () => {
      player.removeEventListener('frameupdate', onFrame);
      player.removeEventListener('timeupdate', onFrame);
      player.removeEventListener('seeked', onFrame);
      player.removeEventListener('play', onPlay);
      player.removeEventListener('pause', onPause);
    };
  }, [fps, doc.id]);

  // Reset player when document identity changes
  useEffect(() => {
    const player = playerRef.current;
    if (player) {
      player.seekTo(0);
      setCurrentFrame(0);
      lastNotifiedFrameRef.current = 0;
      onFrameUpdateRef.current?.(0, 0);
    }
  }, [doc.id]);

  // Clamp currentFrame if composition durationInFrames shortens
  useEffect(() => {
    if (currentFrame >= durationInFrames && durationInFrames > 0) {
      const clamped = Math.max(0, durationInFrames - 1);
      playerRef.current?.seekTo(clamped);
      setCurrentFrame(clamped);
      if (lastNotifiedFrameRef.current !== clamped) {
        lastNotifiedFrameRef.current = clamped;
        onFrameUpdateRef.current?.(clamped, clamped / fps);
      }
    }
  }, [durationInFrames, fps, currentFrame]);

  const handleTogglePlay = useCallback(() => {
    const player = playerRef.current;
    if (!player) return;
    if (player.isPlaying()) {
      player.pause();
    } else {
      player.play();
    }
  }, []);

  const handleRestart = useCallback(() => {
    const player = playerRef.current;
    if (!player) return;
    player.seekTo(0);
    setCurrentFrame((prev) => (prev === 0 ? prev : 0));
    if (lastNotifiedFrameRef.current !== 0) {
      lastNotifiedFrameRef.current = 0;
      onFrameUpdateRef.current?.(0, 0);
    }
    player.play();
  }, []);

  const handleSeek = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const targetFrame = parseInt(e.target.value, 10);
      playerRef.current?.seekTo(targetFrame);
      setCurrentFrame((prev) => (prev === targetFrame ? prev : targetFrame));
      if (lastNotifiedFrameRef.current !== targetFrame) {
        lastNotifiedFrameRef.current = targetFrame;
        onFrameUpdateRef.current?.(targetFrame, targetFrame / fps);
      }
    },
    [fps]
  );

  const currentTimeSec = (currentFrame / fps).toFixed(2);
  const totalTimeSec = (durationInFrames / fps).toFixed(2);

  return (
    <div className={`flex flex-col bg-[#070D18] rounded-xl border border-slate-800 overflow-hidden shadow-2xl ${className}`}>
      {/* Header / Engine Status */}
      <div
        dir={isAr ? 'rtl' : 'ltr'}
        className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-900/90 border-b border-slate-800 text-xs text-slate-300"
      >
        <div className="flex items-center gap-2">
          <Monitor className="w-4 h-4 text-cyan-400" />
          <span className="font-semibold text-white">
            {isAr ? 'مشغّل Remotion الرسمي' : 'Official Remotion Player'}
          </span>
          <span
            dir="ltr"
            className="bg-cyan-950/60 text-cyan-300 px-2 py-0.5 rounded border border-cyan-800/50 font-mono text-[11px]"
          >
            {width}x{height} @ {fps}fps
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1 text-emerald-400 font-medium">
            <CheckCircle className="w-3.5 h-3.5" />
            {isAr
              ? `معاينة ذكية: ${adapterResult.elementCount} عنصر`
              : `Deterministic Adapter: ${adapterResult.elementCount} Elements`}
          </span>
          {adapterResult.unsupportedFeatures.length > 0 && (
            <span
              className="flex items-center gap-1 text-amber-400 font-medium cursor-help"
              title={adapterResult.unsupportedFeatures.join('\n')}
            >
              <AlertCircle className="w-3.5 h-3.5" />
              {isAr
                ? `${adapterResult.unsupportedFeatures.length} تنبيهات`
                : `${adapterResult.unsupportedFeatures.length} Notices`}
            </span>
          )}
        </div>
      </div>

      {/* Official Remotion Player Container (Strictly LTR Design Coordinate Stage) */}
      <div
        className="relative w-full aspect-video flex items-center justify-center bg-black overflow-hidden"
        dir="ltr"
        style={{ direction: 'ltr' }}
      >
        {useUnifiedProjectComp && projectProps ? (
          <Player<any, RemotionProjectCompositionProps>
            key={`${doc.id}_proj_${projectProps.audioItems.length}`}
            ref={playerRef}
            component={MuejamRemotionComposition}
            inputProps={projectProps}
            durationInFrames={durationInFrames}
            compositionWidth={width}
            compositionHeight={height}
            fps={fps}
            style={{
              width: '100%',
              aspectRatio: `${width} / ${height}`,
              maxHeight: '100%',
              direction: 'ltr',
            }}
            controls={false}
            autoPlay={autoPlay}
            loop
            spaceKeyToPlayOrPause
            clickToPlay
          />
        ) : (
          <Player<any, MotionGraphicsRemotionCompositionProps>
            key={doc.id}
            ref={playerRef}
            component={MotionGraphicsRemotionComposition}
            inputProps={remotionProps}
            durationInFrames={durationInFrames}
            compositionWidth={width}
            compositionHeight={height}
            fps={fps}
            style={{
              width: '100%',
              aspectRatio: `${width} / ${height}`,
              maxHeight: '100%',
              direction: 'ltr',
            }}
            controls={false}
            autoPlay={autoPlay}
            loop
            spaceKeyToPlayOrPause
            clickToPlay
          />
        )}
      </div>

      {/* Player Controls */}
      {showCustomControls && (
        <div className="p-3 bg-slate-900/95 border-t border-slate-800 flex flex-col gap-2">
          {/* Scrubber */}
          <div className="flex items-center gap-3">
            <span className="text-xs font-mono text-cyan-400 min-w-[50px]">{currentTimeSec}s</span>
            <input
              type="range"
              min={0}
              max={durationInFrames - 1}
              value={currentFrame}
              onChange={handleSeek}
              className="flex-1 h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-cyan-400"
            />
            <span className="text-xs font-mono text-slate-400 min-w-[50px] text-right">{totalTimeSec}s</span>
          </div>

          {/* Action Buttons */}
          <div dir={isAr ? 'rtl' : 'ltr'} className="flex items-center justify-between pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleTogglePlay}
                className="p-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold transition-colors flex items-center gap-1 text-xs px-3 shadow-md shadow-cyan-500/20 cursor-pointer"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{isPlaying ? (isAr ? 'إيقاف' : 'Pause') : isAr ? 'تشغيل' : 'Play'}</span>
              </button>
              <button
                type="button"
                onClick={handleRestart}
                className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors text-xs flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isAr ? 'إعادة البدء' : 'Restart'}</span>
              </button>
            </div>

            <div dir="ltr" className="text-xs font-mono text-slate-400 flex items-center gap-2">
              <span>{isAr ? 'إطار:' : 'Frame:'}</span>
              <span className="text-white font-semibold bg-slate-800 px-2 py-0.5 rounded border border-slate-700">
                {currentFrame}
              </span>
              <span>/ {durationInFrames}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
