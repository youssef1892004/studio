import React, { useEffect, useState, useRef } from 'react';
import { TimelineItem } from '@/lib/types';
import { v4 as uuidv4 } from 'uuid';

interface PerformanceHUDProps {
    totalClips: number;
    visibleClips: number;
    lastCommitTime: number; // passed from React.Profiler
    onGenerateStressTest: (clipsCount: number) => void;
}

export const PerformanceHUD: React.FC<PerformanceHUDProps> = ({
    totalClips,
    visibleClips,
    lastCommitTime,
    onGenerateStressTest
}) => {
    const [fps, setFps] = useState(0);
    const [memory, setMemory] = useState(0); // MB
    const framesRef = useRef(0);
    const lastTimeRef = useRef(performance.now());

    useEffect(() => {
        let animationFrameId: number;
        
        const loop = () => {
            framesRef.current++;
            const now = performance.now();
            
            if (now - lastTimeRef.current >= 1000) {
                setFps(framesRef.current);
                framesRef.current = 0;
                lastTimeRef.current = now;
                
                // Track memory
                const mem = (performance as any).memory;
                if (mem) {
                    setMemory(Math.round(mem.usedJSHeapSize / 1024 / 1024));
                }
            }
            animationFrameId = requestAnimationFrame(loop);
        };
        
        animationFrameId = requestAnimationFrame(loop);
        return () => cancelAnimationFrame(animationFrameId);
    }, []);

    const virtualizedPercent = totalClips > 0 
        ? (((totalClips - visibleClips) / totalClips) * 100).toFixed(2) 
        : "0.00";

    return (
        <div className="absolute top-4 right-4 z-50 bg-black/80 backdrop-blur border border-white/10 rounded p-3 text-xs text-white shadow-xl flex flex-col gap-3 min-w-[200px] pointer-events-auto">
            <div className="font-bold text-blue-400 mb-1 border-b border-white/10 pb-1">Performance HUD</div>
            
            <div className="grid grid-cols-2 gap-2">
                <div className="text-gray-400">FPS:</div>
                <div className={`text-right font-mono font-bold ${fps < 30 ? 'text-red-400' : fps < 50 ? 'text-yellow-400' : 'text-green-400'}`}>{fps}</div>
                
                <div className="text-gray-400">JS Heap:</div>
                <div className="text-right font-mono">{memory > 0 ? `${memory} MB` : 'N/A'}</div>
                
                <div className="text-gray-400">Commit Time:</div>
                <div className={`text-right font-mono ${lastCommitTime > 16 ? 'text-red-400' : 'text-green-400'}`}>
                    {lastCommitTime.toFixed(1)} ms
                </div>
            </div>

            <div className="border-t border-white/10 my-1 pt-2">
                <div className="grid grid-cols-2 gap-2">
                    <div className="text-gray-400">Total Clips:</div>
                    <div className="text-right font-mono">{totalClips}</div>
                    
                    <div className="text-gray-400">Visible Clips:</div>
                    <div className="text-right font-mono text-blue-400">{visibleClips}</div>
                    
                    <div className="text-gray-400">Virtualized:</div>
                    <div className="text-right font-mono text-purple-400">{virtualizedPercent}%</div>
                </div>
            </div>

            <div className="border-t border-white/10 pt-2 mt-1">
                <div className="text-gray-400 mb-2">Stress Test (Dev Only)</div>
                <div className="flex flex-wrap gap-1">
                    {[100, 1000, 5000, 10000].map(count => (
                        <button
                            key={count}
                            onClick={() => onGenerateStressTest(count)}
                            className="bg-white/10 hover:bg-white/20 px-2 py-1 rounded text-[10px] font-mono transition-colors"
                        >
                            {count}
                        </button>
                    ))}
                </div>
            </div>
        </div>
    );
};

export const generateStressTestClips = (count: number): TimelineItem[] => {
    const items: TimelineItem[] = [];
    const MAX_TRACKS = 20; // 10 Video, 10 Music
    const AVG_DURATION = 5; // seconds
    const TIMELINE_DURATION = (count / MAX_TRACKS) * (AVG_DURATION + 1); 

    for (let i = 0; i < count; i++) {
        const isMusic = i % 2 === 0;
        const layerIndex = Math.floor(Math.random() * 10);
        
        // Distribute randomly across the timeline
        const start = Math.random() * TIMELINE_DURATION;
        const duration = 2 + Math.random() * 8; // 2s to 10s
        
        items.push({
            id: uuidv4(),
            blockId: uuidv4(),
            type: isMusic ? 'music' : 'video',
            start,
            duration,
            sourceDuration: duration,
            layerIndex,
            // dummy media for render isolation
            audioUrl: '', 
            url: '', 
            content: '',
            isDurationResolved: true
        });
    }

    // Must sort by start to satisfy Binary Search virtualization
    return items.sort((a, b) => a.start - b.start);
};
