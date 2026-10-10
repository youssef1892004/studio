import { useEffect, useRef, useState, useCallback } from 'react';

interface UsePlaybackClockProps {
    isPlaying: boolean;
    playbackRate: number;
    maxTime: number;
    onEnd: () => void;
    onTick: (time: number) => void;
}

export const usePlaybackClock = ({
    isPlaying,
    playbackRate,
    maxTime,
    onEnd,
    onTick
}: UsePlaybackClockProps) => {
    // We maintain a local React state for 10-15fps UI updates
    const [currentTime, setCurrentTime] = useState(0);
    // Ref for high-precision 60fps tracking
    const currentTimeRef = useRef(0);
    const lastTimestampRef = useRef<number>(0);
    const lastRenderTimeRef = useRef<number>(0);

    const setTime = useCallback((time: number) => {
        currentTimeRef.current = time;
        setCurrentTime(time);
        lastRenderTimeRef.current = performance.now();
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
            
            if (newTime >= maxTime) {
                currentTimeRef.current = maxTime;
                setCurrentTime(maxTime);
                onTick(maxTime);
                return; // Let the other effect handle the 'end' event
            }

            currentTimeRef.current = newTime;

            // Fire external 60fps listeners (auto-scroll)
            onTick(newTime);

            // Throttle React renders to ~15fps (every 66ms) to prevent UI jank
            if (timestamp - lastRenderTimeRef.current > 66) {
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
    }, [isPlaying, playbackRate, maxTime, onTick]);

    // Handle end of playback
    useEffect(() => {
        if (isPlaying && currentTime >= maxTime && maxTime > 0) {
            onEnd();
            setTime(0);
        }
    }, [currentTime, isPlaying, maxTime, onEnd, setTime]);

    return {
        currentTime,
        currentTimeRef,
        setTime
    };
};
