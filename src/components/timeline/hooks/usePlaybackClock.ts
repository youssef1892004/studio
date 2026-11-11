import { useEffect, useRef, useState, useCallback } from 'react';

interface UsePlaybackClockProps {
    isPlaying: boolean;
    playbackRate: number;
    maxTime: number;
    onEnd: () => void;
    onTick: (time: number) => void;
    isBuffering?: boolean;
}

export const usePlaybackClock = ({
    isPlaying,
    playbackRate,
    maxTime,
    onEnd,
    onTick,
}: UsePlaybackClockProps) => {
    // We maintain a local React state for UI updates
    const [currentTime, setCurrentTime] = useState(0);
    // Ref for high-precision 60fps tracking
    const currentTimeRef = useRef(0);
    const lastTimestampRef = useRef<number>(0);
    const lastRenderTimeRef = useRef<number>(0);

    const setTime = useCallback((time: number) => {
        if (!Number.isFinite(time)) return;
        const clamped = Math.max(0, time);
        lastRenderTimeRef.current = performance.now();
        if (Math.abs(currentTimeRef.current - clamped) < 0.001) {
            setCurrentTime(prev => (Math.abs(prev - clamped) < 0.001 ? prev : clamped));
            return;
        }
        currentTimeRef.current = clamped;
        setCurrentTime(prev => (Math.abs(prev - clamped) < 0.001 ? prev : clamped));
    }, []);

    useEffect(() => {
        let animationFrame: number;

        const loop = (timestamp: number) => {
            if (!isPlaying) return;

            if (!lastTimestampRef.current) lastTimestampRef.current = timestamp;

            const rawDelta = (timestamp - lastTimestampRef.current) / 1000;
            const delta = rawDelta * playbackRate;
            const clampedDelta = Math.min(delta, 0.1 * playbackRate);

            lastTimestampRef.current = timestamp;

            const prevTime = currentTimeRef.current;
            const newTime = prevTime + clampedDelta;
            
            if (maxTime > 0 && newTime >= maxTime) {
                currentTimeRef.current = 0;
                setCurrentTime(0);
                onTick(0);
                onEnd();
                return;
            }

            currentTimeRef.current = newTime;

            // Fire external 60fps listeners (auto-scroll)
            onTick(newTime);

            // Update React state at ~30fps (every 32ms) to ensure smooth preview video cadence without UI jank
            if (timestamp - lastRenderTimeRef.current >= 32) {
                setCurrentTime(newTime);
                lastRenderTimeRef.current = timestamp;
            }

            animationFrame = requestAnimationFrame(loop);
        };

        if (isPlaying) {
            lastTimestampRef.current = performance.now();
            animationFrame = requestAnimationFrame(loop);
        }

        return () => {
            if (animationFrame) cancelAnimationFrame(animationFrame);
        };
    }, [isPlaying, playbackRate, maxTime, onTick, onEnd]);

    return {
        currentTime,
        currentTimeRef,
        setTime
    };
};
