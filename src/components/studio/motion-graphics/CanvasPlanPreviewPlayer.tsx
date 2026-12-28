'use client';

/**
 * Muejam Studio — Canvas Single-Source-of-Truth Plan Preview Player
 *
 * Renders a compiled `MotionGraphicsDocument` using the exact same
 * `DeterministicMotionGraphicsCanvasRenderer` (via `MotionGraphicsPreviewFrame`)
 * that drives Live Studio Preview and WebCodecs MP4 Export, guaranteeing
 * 100% visual parity before and after applying to the Native Editable Timeline.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Monitor, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { AudioCurveEngine, type DuckingWindow } from '@/lib/composition/audio-curves';
import type { MotionGraphicsDocument } from '@/lib/motion-graphics/types';
import type { TimelineItem } from '@/lib/types';
import { MotionGraphicsPreviewFrame } from './MotionGraphicsPreviewFrame';

export interface CanvasPlanPreviewPlayerProps {
  document: MotionGraphicsDocument;
  timelineItems?: TimelineItem[];
  autoPlay?: boolean;
  className?: string;
  showCustomControls?: boolean;
  uiLocale?: 'ar' | 'en';
  onFrameUpdate?: (frame: number, timeSec: number) => void;
}

function formatTimeMMSS(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe - Math.floor(safe)) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function isAudioTimelineItem(item: TimelineItem): boolean {
  return (
    (item.type === 'voice' || item.type === 'music' || item.type === 'sfx' || item.type === 'audio') &&
    Boolean(item.audioUrl || item.url) &&
    item.visible !== false &&
    !item.isMuted
  );
}

export const CanvasPlanPreviewPlayer: React.FC<CanvasPlanPreviewPlayerProps> = ({
  document: doc,
  timelineItems = [],
  autoPlay = false,
  className = '',
  showCustomControls = true,
  uiLocale = 'ar',
  onFrameUpdate,
}) => {
  const isAr = uiLocale === 'ar';
  const docW = Math.max(16, doc.width || 1920);
  const docH = Math.max(16, doc.height || 1080);
  const fps = Math.max(1, Math.round(doc.fps || 30));
  const duration = Math.max(0.1, Number(doc.duration) || 5.0);
  const totalFrames = Math.max(1, Math.round(duration * fps));
  const isPortrait = docH > docW;

  const [currentTime, setCurrentTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(autoPlay);
  const [isMuted, setIsMuted] = useState<boolean>(false);

  const currentTimeRef = useRef<number>(0);
  const durationRef = useRef<number>(duration);
  const prevDocIdRef = useRef<string | null>(null);
  const onFrameUpdateRef = useRef(onFrameUpdate);
  const lastNotifiedFrameRef = useRef<number>(-1);
  const audioMapRef = useRef<Map<string, HTMLAudioElement>>(new Map());

  useEffect(() => {
    durationRef.current = duration;
  }, [duration]);

  useEffect(() => {
    onFrameUpdateRef.current = onFrameUpdate;
  }, [onFrameUpdate]);

  // Reset clock ONLY when switching to a different document identity;
  // progressive asset swaps or growing durations on the same doc.id preserve playhead position.
  useEffect(() => {
    if (prevDocIdRef.current !== doc.id) {
      prevDocIdRef.current = doc.id;
      currentTimeRef.current = 0;
      setCurrentTime(0);
      setIsPlaying(autoPlay);
      lastNotifiedFrameRef.current = -1;
      return;
    }
    if (currentTimeRef.current > duration) {
      currentTimeRef.current = duration;
      setCurrentTime(duration);
    }
  }, [doc.id, duration, autoPlay]);

  const audioItems = useMemo(
    () => (timelineItems || []).filter(isAudioTimelineItem),
    [timelineItems]
  );

  const duckingWindows: DuckingWindow[] = useMemo(
    () =>
      audioItems
        .filter((it) => it.type === 'voice')
        .map((it) => ({
          startSec: Math.max(0, Number(it.start) || 0),
          endSec: Math.max(0, (Number(it.start) || 0) + Math.max(0.05, Number(it.duration) || 0)),
        })),
    [audioItems]
  );

  // Stop & release any HTMLAudioElements on unmount or audio item change
  const pauseAllAudio = useCallback(() => {
    for (const audio of audioMapRef.current.values()) {
      try {
        if (!audio.paused) audio.pause();
      } catch {}
    }
  }, []);

  useEffect(() => {
    const activeIds = new Set(audioItems.map((i) => i.id));
    for (const [id, audio] of audioMapRef.current.entries()) {
      if (!activeIds.has(id)) {
        try {
          audio.pause();
          audio.src = '';
        } catch {}
        audioMapRef.current.delete(id);
      }
    }
    return () => {
      for (const audio of audioMapRef.current.values()) {
        try {
          audio.pause();
          audio.src = '';
        } catch {}
      }
      audioMapRef.current.clear();
    };
  }, [audioItems]);

  // Non-blocking audio track sync during browser playback (VO + SFX + ducked/looped Music)
  const syncAudioAtTime = useCallback(
    (timeSec: number, playing: boolean) => {
      if (typeof window === 'undefined' || typeof Audio === 'undefined') return;
      if (!playing || isMuted || audioItems.length === 0) {
        pauseAllAudio();
        return;
      }

      const duckMult = AudioCurveEngine.evaluateDuckingMultiplier(timeSec, duckingWindows);

      for (const item of audioItems) {
        const src = String(item.audioUrl || item.url || '').trim();
        if (!src) continue;

        const clipStart = Math.max(0, Number(item.start) || 0);
        const clipDur = Math.max(0.05, Number(item.duration) || duration);
        const clipEnd = clipStart + clipDur;
        const isActive = timeSec >= clipStart && timeSec < clipEnd;

        let audio = audioMapRef.current.get(item.id);
        if (!isActive) {
          if (audio && !audio.paused) {
            try {
              audio.pause();
            } catch {}
          }
          continue;
        }

        if (!audio) {
          try {
            audio = new Audio(src);
            audio.preload = 'auto';
            audioMapRef.current.set(item.id, audio);
          } catch {
            continue;
          }
        }

        const rate = Number(item.playbackRate) > 0 ? Number(item.playbackRate) : 1.0;
        if (Math.abs(audio.playbackRate - rate) > 0.01) {
          try {
            audio.playbackRate = rate;
          } catch {}
        }

        const baseVol = Math.max(0, Math.min(1, typeof item.volume === 'number' ? item.volume : 1.0));
        const targetVol = item.type === 'music' ? Math.max(0, Math.min(1, baseVol * duckMult)) : baseVol;
        try {
          audio.volume = targetVol;
        } catch {}

        const elapsedMediaSec = (timeSec - clipStart) * rate + Math.max(0, Number(item.trimStart) || 0);
        const sourceDur =
          Number.isFinite(audio.duration) && audio.duration > 0
            ? audio.duration
            : Number(item.sourceDuration) || clipDur;
        const targetMediaTime = AudioCurveEngine.evaluateLoopMediaTime(
          elapsedMediaSec,
          sourceDur,
          item.type === 'music'
        );

        if (Math.abs((audio.currentTime || 0) - targetMediaTime) > 0.25) {
          try {
            audio.currentTime = targetMediaTime;
          } catch {}
        }

        if (audio.paused) {
          try {
            const p = audio.play();
            if (p && typeof p.catch === 'function') {
              p.catch(() => {});
            }
          } catch {}
        }
      }
    },
    [audioItems, duckingWindows, duration, isMuted, pauseAllAudio]
  );

  // Notify parent of frame changes without infinite loops
  useEffect(() => {
    const frame = Math.min(totalFrames, Math.max(0, Math.round(currentTime * fps)));
    if (frame !== lastNotifiedFrameRef.current) {
      lastNotifiedFrameRef.current = frame;
      onFrameUpdateRef.current?.(frame, currentTime);
    }
  }, [currentTime, fps, totalFrames]);

  // Deterministic requestAnimationFrame playback loop
  useEffect(() => {
    if (!isPlaying) {
      pauseAllAudio();
      return;
    }

    let rafId: number | null = null;
    let lastNow = performance.now();

    const tick = (now: number) => {
      const dtSec = Math.min(0.1, Math.max(0, (now - lastNow) / 1000));
      lastNow = now;

      const activeDuration = durationRef.current;
      const nextTime = currentTimeRef.current + dtSec;
      if (nextTime >= activeDuration) {
        currentTimeRef.current = activeDuration;
        setCurrentTime(activeDuration);
        setIsPlaying(false);
        pauseAllAudio();
        return;
      }

      currentTimeRef.current = nextTime;
      setCurrentTime(nextTime);
      syncAudioAtTime(nextTime, true);
      rafId = requestAnimationFrame(tick);
    };

    syncAudioAtTime(currentTimeRef.current, true);
    rafId = requestAnimationFrame(tick);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      pauseAllAudio();
    };
  }, [isPlaying, pauseAllAudio, syncAudioAtTime]);

  const handleTogglePlay = useCallback(() => {
    setIsPlaying((prev) => {
      if (!prev && currentTimeRef.current >= duration - 0.02) {
        currentTimeRef.current = 0;
        setCurrentTime(0);
      }
      return !prev;
    });
  }, [duration]);

  const handleReset = useCallback(() => {
    setIsPlaying(false);
    pauseAllAudio();
    currentTimeRef.current = 0;
    setCurrentTime(0);
  }, [pauseAllAudio]);

  const handleScrub = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const next = Math.max(0, Math.min(duration, Number(e.target.value) || 0));
      currentTimeRef.current = next;
      setCurrentTime(next);
      syncAudioAtTime(next, isPlaying);
    },
    [duration, isPlaying, syncAudioAtTime]
  );

  const currentFrame = Math.min(totalFrames, Math.max(0, Math.round(currentTime * fps)));

  return (
    <div
      data-testid="canvas-plan-preview-player"
      data-renderer="canvas"
      className={`rounded-xl bg-[#070B14] border border-cyan-500/25 overflow-hidden ${className}`}
    >
      {/* Header badge */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-white/[0.03] border-b border-white/10 text-[10px]">
        <div className="flex items-center gap-1.5 text-cyan-200 font-semibold">
          <Monitor className="w-3.5 h-3.5 text-cyan-400" />
          <span>{isAr ? 'معاينة Canvas الموحّدة' : 'Unified Canvas Preview'}</span>
        </div>
        <span className="font-mono text-gray-400">
          {docW}x{docH} • {fps}fps • f{currentFrame}/{totalFrames}
        </span>
      </div>

      {/* Aspect-Ratio Locked Canvas Stage */}
      <div className="w-full flex items-center justify-center bg-black/70 p-2">
        <div
          className="relative w-full overflow-hidden rounded-lg border border-white/10 shadow-lg bg-black"
          style={{
            aspectRatio: `${docW} / ${docH}`,
            maxHeight: isPortrait ? '420px' : '340px',
            maxWidth: isPortrait ? `${Math.round((420 * docW) / docH)}px` : '100%',
          }}
        >
          <MotionGraphicsPreviewFrame
            document={doc}
            currentTime={currentTime}
            isPlaying={isPlaying}
            externalClock={true}
            className="w-full h-full"
          />
        </div>
      </div>

      {/* Interactive Transport & Scrubber Controls */}
      {showCustomControls && (
        <div
          dir="ltr"
          className="flex items-center gap-2 px-3 py-2 bg-white/[0.03] border-t border-white/10"
        >
          <button
            type="button"
            data-testid="canvas-preview-play-toggle"
            aria-label={isPlaying ? (isAr ? 'إيقاف مؤقت' : 'Pause') : isAr ? 'تشغيل' : 'Play'}
            onClick={handleTogglePlay}
            className="w-7 h-7 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-400/40 text-cyan-200 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            data-testid="canvas-preview-reset"
            aria-label={isAr ? 'إعادة للبداية' : 'Reset to start'}
            onClick={handleReset}
            className="w-7 h-7 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <input
            type="range"
            data-testid="canvas-preview-scrubber"
            aria-label={isAr ? 'شريط التمرير الزمني' : 'Timeline scrubber'}
            min={0}
            max={duration}
            step={Number((1 / fps).toFixed(4))}
            value={currentTime}
            onChange={handleScrub}
            className="flex-1 h-1.5 accent-cyan-400 cursor-pointer"
          />

          <span className="text-[10px] font-mono text-gray-300 tabular-nums shrink-0">
            {formatTimeMMSS(currentTime)} / {formatTimeMMSS(duration)}
          </span>

          {audioItems.length > 0 && (
            <button
              type="button"
              data-testid="canvas-preview-mute-toggle"
              aria-label={isMuted ? (isAr ? 'تفعيل الصوت' : 'Unmute') : isAr ? 'كتم الصوت' : 'Mute'}
              onClick={() => setIsMuted((m) => !m)}
              className="w-7 h-7 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
            >
              {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default CanvasPlanPreviewPlayer;
