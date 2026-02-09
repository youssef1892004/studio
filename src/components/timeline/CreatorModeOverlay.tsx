'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { MAX_TIMELINE_DURATION } from '@/lib/constants';

interface CreatorSegment {
    id: 'hook' | 'value' | 'cta';
    label: string;
    color: string;
    startTime: number;
    duration: number;
}

interface CreatorModeOverlayProps {
    totalDuration: number;
    zoomLevel: number;
    // [UPDATED] Props for better sync
    currentTime?: number;
    onSeek?: (time: number) => void;
    scrollLeftRef?: React.RefObject<number>;
    viewportWidth?: number;
    height: number;
    onSegmentsChange?: (segments: CreatorSegment[]) => void;
}

const DEFAULT_SEGMENTS: CreatorSegment[] = [
    { id: 'hook', label: 'Hook', color: 'rgba(249, 115, 22, 0.2)', startTime: 0, duration: 3 },    // Orange
    { id: 'value', label: 'Value', color: 'rgba(59, 130, 246, 0.2)', startTime: 3, duration: 17 }, // Blue
    { id: 'cta', label: 'CTA', color: 'rgba(34, 197, 94, 0.2)', startTime: 20, duration: 5 }       // Green
];

export default function CreatorModeOverlay({
    totalDuration,
    zoomLevel,
    // Destructure new props
    currentTime,
    onSeek,
    scrollLeftRef,
    viewportWidth,
    height,
    onSegmentsChange
}: CreatorModeOverlayProps) {
    const [segments, setSegments] = useState<CreatorSegment[]>(DEFAULT_SEGMENTS);
    const [isDragging, setIsDragging] = useState<string | null>(null); // 'hook-value' or 'value-cta'
    const containerRef = useRef<HTMLDivElement>(null);

    // Sync segments change
    useEffect(() => {
        onSegmentsChange?.(segments);
    }, [segments, onSegmentsChange]);

    const handleMouseDown = (e: React.MouseEvent, handleId: string) => {
        e.stopPropagation();
        e.preventDefault();
        setIsDragging(handleId);
    };

    const handleMouseMove = useCallback((e: MouseEvent) => {
        if (!isDragging || !containerRef.current) return;

        const rect = containerRef.current.getBoundingClientRect();
        // Use ref for fresher scroll value if available
        const currentScroll = scrollLeftRef?.current ?? 0;
        const offsetX = e.clientX - rect.left + currentScroll;
        const timeAtCursor = Math.max(0, offsetX / zoomLevel);

        setSegments(prev => {
            const newSegments = [...prev];
            const hook = newSegments[0];
            const value = newSegments[1];
            const cta = newSegments[2];

            if (isDragging === 'hook-value') {
                // Dragging boundary between Hook and Value
                // Constraints: Hook min 1s, Value min 1s
                let newHookDuration = timeAtCursor;
                if (newHookDuration < 1) newHookDuration = 1;
                if (newHookDuration > (cta.startTime - 1)) newHookDuration = cta.startTime - 1;

                hook.duration = newHookDuration;
                value.startTime = newHookDuration;
                value.duration = cta.startTime - newHookDuration;
            } else if (isDragging === 'value-cta') {
                // Dragging boundary between Value and CTA
                // Constraints: Value min 1s, CTA min 1s
                let newCtaStartTime = timeAtCursor;
                if (newCtaStartTime < (hook.duration + 1)) newCtaStartTime = hook.duration + 1;
                // CTA end is implicitly fixed or flexible? Let's assume CTA end moves with it if needed, or total length is fixed?
                // The prompt says "visually divided", implies they might span the whole relevant content or be fixed blocks.
                // Let's keep CTA duration fixed for now, or just move start time?
                // If we move Value-CTA boundary, Value duration changes.

                value.duration = newCtaStartTime - value.startTime;
                cta.startTime = newCtaStartTime;
                // cta.duration remains same (pushes out)? or shrinks? 
                // Let's say CTA duration is preserved, so it shifts.
            }

            return newSegments;
        });

    }, [isDragging, scrollLeftRef, zoomLevel]);

    const handleMouseUp = useCallback(() => {
        setIsDragging(null);
    }, []);

    useEffect(() => {
        if (isDragging) {
            window.addEventListener('mousemove', handleMouseMove);
            window.addEventListener('mouseup', handleMouseUp);
        } else {
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);
        }
        return () => {
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);
        };
    }, [isDragging, handleMouseMove, handleMouseUp]);


    return (
        <div
            ref={containerRef}
            className="absolute top-0 left-0 pointer-events-none z-10"
            style={{
                width: Math.max(viewportWidth || 0, (totalDuration + 10) * zoomLevel), // Ensure full width coverage
                height: height
            }}
        >
            {segments.map((segment, index) => {
                const left = segment.startTime * zoomLevel;
                const width = segment.duration * zoomLevel;
                const isHook = segment.id === 'hook';

                // Check constraints for warnings
                const showWarning = isHook && segment.duration > 3;

                return (
                    <div
                        key={segment.id}
                        className="absolute top-0 h-full border-r border-white/10 flex flex-col justify-between group"
                        style={{
                            left: left,
                            width: width,
                            backgroundColor: segment.color,
                            // Pointer events auto only on handles, otherwise pass through?
                            // Actually we want the whole zone to be pass-through mostly, except handles.
                            pointerEvents: 'none'
                        }}
                    >
                        {/* Label Badge */}
                        <div className="bg-black/50 text-white text-[10px] px-2 py-0.5 rounded-br w-fit backdrop-blur-sm border-b border-r border-white/10 select-none">
                            {segment.label} ({segment.duration.toFixed(1)}s)
                            {showWarning && <span className="text-red-400 ml-1">⚠️ Long</span>}
                        </div>

                        {/* Handle (Except for last one) */}
                        {index < segments.length - 1 && (
                            <div
                                className="absolute right-0 top-0 w-4 h-full cursor-col-resize flex items-center justify-center hover:bg-white/10 transition-colors pointer-events-auto z-50 transform translate-x-1/2"
                                onMouseDown={(e) => handleMouseDown(e, `${segment.id}-${segments[index + 1].id}`)}
                            >
                                <div className="w-0.5 h-8 bg-white/50 rounded-full" />
                            </div>
                        )}
                    </div>
                );
            })}
        </div>
    );
}
