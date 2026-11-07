'use client';

import React, { useState, useEffect, useRef } from 'react';
import { RemotionSceneDocument } from '@/lib/remotion/types';
import { RemotionVideoContext } from '@/lib/remotion/core';
import { SaaSPromotionComposition } from '@/lib/remotion/compositions/SaaSPromotionComposition';
import { Play, Pause, RotateCcw, Volume2 } from 'lucide-react';

export interface RemotionPlayerProps {
  document: RemotionSceneDocument;
  initialFrame?: number;
  autoPlay?: boolean;
  className?: string;
  onFrameChange?: (frame: number) => void;
}

export const RemotionPlayer: React.FC<RemotionPlayerProps> = ({
  document: doc,
  initialFrame = 0,
  autoPlay = false,
  className = '',
  onFrameChange,
}) => {
  const [currentFrame, setCurrentFrame] = useState(initialFrame);
  const [isPlaying, setIsPlaying] = useState(autoPlay);
  const animRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number | null>(null);

  const fps = doc.fps || 30;
  const durationInFrames = doc.durationInFrames || 240;

  // Frame update notification
  useEffect(() => {
    onFrameChange?.(currentFrame);
  }, [currentFrame, onFrameChange]);

  // Deterministic playback loop
  useEffect(() => {
    if (!isPlaying) {
      if (animRef.current) cancelAnimationFrame(animRef.current);
      lastTimeRef.current = null;
      return;
    }

    const frameDurationMs = 1000 / fps;

    const tick = (now: number) => {
      if (lastTimeRef.current === null) {
        lastTimeRef.current = now;
      }

      const elapsed = now - lastTimeRef.current;

      if (elapsed >= frameDurationMs) {
        const framesToAdvance = Math.floor(elapsed / frameDurationMs);
        lastTimeRef.current = now - (elapsed % frameDurationMs);

        setCurrentFrame((prev) => {
          const next = prev + framesToAdvance;
          if (next >= durationInFrames) {
            return 0; // Loop playback
          }
          return next;
        });
      }

      animRef.current = requestAnimationFrame(tick);
    };

    animRef.current = requestAnimationFrame(tick);

    return () => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
    };
  }, [isPlaying, fps, durationInFrames]);

  const togglePlay = () => setIsPlaying(!isPlaying);

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setIsPlaying(false);
    const newFrame = parseInt(e.target.value, 10);
    setCurrentFrame(newFrame);
  };

  const handleReset = () => {
    setIsPlaying(false);
    setCurrentFrame(0);
  };

  const currentTimeSeconds = (currentFrame / fps).toFixed(2);
  const totalTimeSeconds = (durationInFrames / fps).toFixed(2);

  return (
    <div className={`flex flex-col bg-[#050A14] rounded-2xl overflow-hidden border border-white/10 shadow-2xl ${className}`}>
      {/* 1. Video Canvas Frame */}
      <div className="relative w-full aspect-video bg-black overflow-hidden flex items-center justify-center">
        <RemotionVideoContext.Provider
          value={{
            currentFrame,
            config: {
              width: doc.width || 1920,
              height: doc.height || 1080,
              fps,
              durationInFrames,
            },
          }}
        >
          {doc.compositionId === 'saas_promotion' && (
            <SaaSPromotionComposition {...doc.props} />
          )}
        </RemotionVideoContext.Provider>

        {/* Live indicator tag */}
        <div className="absolute top-3 left-3 px-2 py-0.5 rounded-full bg-black/60 backdrop-blur-md border border-white/10 text-[10px] font-mono text-[#00B4D8] pointer-events-none flex items-center gap-1.5">
          <span className={`w-1.5 h-1.5 rounded-full ${isPlaying ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
          <span>F: {currentFrame} / {durationInFrames}</span>
        </div>
      </div>

      {/* 2. Interactive Scrubbing & Playback Bar */}
      <div className="p-3 bg-[#0A1220] border-t border-white/10 flex flex-col gap-2 select-none" dir="ltr">
        {/* Scrub Slider */}
        <div className="flex items-center gap-2">
          <input
            type="range"
            min={0}
            max={durationInFrames - 1}
            value={currentFrame}
            onChange={handleSliderChange}
            className="w-full h-1.5 bg-white/20 rounded-lg appearance-none cursor-pointer accent-[#00B4D8] hover:accent-[#00F5D4]"
          />
        </div>

        {/* Control Buttons & Timestamp */}
        <div className="flex items-center justify-between text-xs text-white/70">
          <div className="flex items-center gap-2">
            <button
              onClick={togglePlay}
              className="p-1.5 rounded-lg bg-white/10 hover:bg-[#00B4D8] hover:text-black text-white transition-all cursor-pointer"
              title={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
            </button>

            <button
              onClick={handleReset}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-white/80 transition-all cursor-pointer"
              title="Reset to 0s"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            <span className="font-mono text-[11px] text-white/90 ml-1">
              {currentTimeSeconds}s <span className="text-white/40">/ {totalTimeSeconds}s</span>
            </span>
          </div>

          <div className="flex items-center gap-3 text-[10px] text-white/50 font-mono">
            <span>FPS: {fps}</span>
            <span>{doc.width}x{doc.height}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
