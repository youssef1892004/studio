'use client';

import React, { createContext, useContext, useState, useEffect } from 'react';
import { runMicroBenchmark, BenchmarkResult } from '../lib/render-engine/benchmark';

type PerformanceMode = 'efficiency' | 'balanced' | 'quality';

interface PerformanceMetrics {
    lastExportTime: number | null;
    memoryWarning: boolean;
    fps: number;
}

interface PerformanceContextType {
    mode: PerformanceMode;
    setMode: (mode: PerformanceMode) => void;
    metrics: PerformanceMetrics;
    updateMetrics: (newMetrics: Partial<PerformanceMetrics>) => void;
    settings: {
        waveformQuality: 'low' | 'high';
        useProxy: boolean;
        parallelRendering: boolean;
    };
    renderEngine: 'client' | 'server' | 'detecting';
    benchmarkResult: BenchmarkResult | null;
}

const PerformanceContext = createContext<PerformanceContextType | undefined>(undefined);

export function PerformanceProvider({ children }: { children: React.ReactNode }) {
    const [mode, setMode] = useState<PerformanceMode>('balanced');
    const [metrics, setMetrics] = useState<PerformanceMetrics>({
        lastExportTime: null,
        memoryWarning: false,
        fps: 0,
    });

    const [renderEngine, setRenderEngine] = useState<'client' | 'server' | 'detecting'>('detecting');
    const [benchmarkResult, setBenchmarkResult] = useState<BenchmarkResult | null>(null);

    // Derived settings based on mode
    const settings = {
        waveformQuality: mode === 'efficiency' ? 'low' : 'high' as 'low' | 'high',
        useProxy: true,
        parallelRendering: mode !== 'quality', // Quality mode might strictly enforce sequential for stability
    };

    const updateMetrics = (newMetrics: Partial<PerformanceMetrics>) => {
        setMetrics(prev => ({ ...prev, ...newMetrics }));
    };

    // Auto-detect low-end devices and run WebCodecs diagnostic benchmark
    useEffect(() => {
        let isMounted = true;
        
        // Step 1: Basic hardware concurrency check
        if (typeof navigator !== 'undefined' && 'hardwareConcurrency' in navigator) {
            const cores = navigator.hardwareConcurrency;
            if (cores <= 4) setMode('efficiency');
        }

        // Step 2: Advanced WebCodecs Micro-Benchmark (V3 Architecture)
        const initBenchmark = async () => {
            try {
                console.log("🚀 Starting Render Engine Capabilities Benchmark...");
                const result = await runMicroBenchmark();
                
                if (isMounted) {
                    setBenchmarkResult(result);
                    console.log("✅ Benchmark Results:", result);

                    if (result.isClientCapable) {
                        setRenderEngine('client');
                        console.log("⚙️ Adaptive Decision: Client Pipeline Enabled.");
                    } else {
                        setRenderEngine('server');
                        setMode('efficiency'); // Force efficiency mode due to fallback
                        console.log("📡 Adaptive Decision: Server Fallback Enabled.", result.errorReason);
                    }
                }
            } catch (err) {
                console.error("❌ Benchmark failed critically:", err);
                if (isMounted) {
                    setRenderEngine('server');
                    setMode('efficiency');
                }
            }
        };

        // Delay slightly to not block initial UI render
        const timer = setTimeout(initBenchmark, 1000);

        return () => {
            isMounted = false;
            clearTimeout(timer);
        };
    }, []);

    return (
        <PerformanceContext.Provider value={{ mode, setMode, metrics, updateMetrics, settings, renderEngine, benchmarkResult }}>
            {children}
        </PerformanceContext.Provider>
    );
}

export function usePerformance() {
    const context = useContext(PerformanceContext);
    if (context === undefined) {
        throw new Error('usePerformance must be used within a PerformanceProvider');
    }
    return context;
}
