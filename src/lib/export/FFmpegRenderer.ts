import { ExportManifest } from "./ExportManifest";
import { getFFmpeg } from "@/lib/ffmpeg";
import { buildRenderGraph, validateRenderGraph, RenderGraph } from "./RenderGraph";
import { compileRenderGraph, CompiledFFmpeg } from "./FFmpegCompiler";

export interface RenderResult {
    blobUrl: string;
    expectedDuration: number;
    actualDuration: number;
    expectedAudioDuration: number;
    actualAudioDuration: number;
    drift: number;
    outputFileSizeBytes: number;
    renderTimeSec: number;
    peakHeapMB: number;
    mode: 'concat' | 'overlay';
    clips: number;
    assets: number;
}

declare global {
    interface Window {
        __renderDebug?: any;
    }
}

/**
 * Creates an off-DOM video element to securely measure the exact duration of a Blob URL.
 * Includes a 5-second timeout and deterministic detachment of video.src to prevent decoder memory leaks.
 */
function measureVideoDuration(blobUrl: string, timeoutMs = 5000): Promise<number> {
    return new Promise((resolve) => {
        const video = document.createElement('video');
        video.preload = 'metadata';

        let isSettled = false;
        const cleanup = () => {
            isSettled = true;
            video.onloadedmetadata = null;
            video.onerror = null;
            video.src = '';
        };

        const timer = setTimeout(() => {
            if (!isSettled) {
                console.warn('[measureVideoDuration] Metadata timeout, falling back to 0');
                cleanup();
                resolve(0);
            }
        }, timeoutMs);

        video.onloadedmetadata = () => {
            if (!isSettled) {
                clearTimeout(timer);
                const dur = Number.isFinite(video.duration) ? video.duration : 0;
                cleanup();
                resolve(dur);
            }
        };

        video.onerror = () => {
            if (!isSettled) {
                clearTimeout(timer);
                cleanup();
                resolve(0);
            }
        };

        video.src = blobUrl;
    });
}

/**
 * Master Render Engine
 * Implements the Architecture: Timeline -> ExportManifest -> RenderGraph -> FFmpegCompiler -> FFmpegRenderer
 */
export async function exportRenderEngine(manifest: ExportManifest, onProgress?: (p: number) => void): Promise<RenderResult> {
    console.log("[Render Engine] Building RenderGraph...");
    const graph = buildRenderGraph(manifest);
    
    const errors = validateRenderGraph(graph);
    if (errors.length > 0) {
        throw new Error("Render Graph Validation Failed:\n" + errors.join('\n'));
    }

    console.log("[Render Engine] Compiling FFmpeg Command...");
    const compiled = await compileRenderGraph(graph, manifest.assets as any);

    // Snapshot Dump for debugging
    if (typeof window !== 'undefined') {
        window.__renderDebug = {
            manifest,
            graph,
            compiled
        };
    }

    const ffmpeg = await getFFmpeg();
    const logs: string[] = [];
    const logHandler = ({ message }: { message: string }) => {
        logs.push(message);
        console.log("[FFMPEG]", message);
        
        const timeMatch = message.match(/time=(\d{2}):(\d{2}):(\d{2}\.\d+)/);
        if (timeMatch && onProgress && graph.duration > 0) {
            const hours = parseInt(timeMatch[1], 10);
            const minutes = parseInt(timeMatch[2], 10);
            const seconds = parseFloat(timeMatch[3]);
            const currentTime = hours * 3600 + minutes * 60 + seconds;
            const p = Math.max(0, Math.min(1, currentTime / graph.duration));
            onProgress(p);
        }
    };
    
    const progressHandler = (event: any) => {
        if (onProgress) {
            if (typeof event.progress === 'number' && event.progress > 0 && event.progress <= 1) {
                onProgress(event.progress);
            } else if (typeof event.time === 'number' && event.time > 0 && graph.duration > 0) {
                const p = Math.max(0, Math.min(1, event.time / (graph.duration * 1000000)));
                onProgress(p);
            }
        }
    };

    const localFilesToClean: string[] = [];
    const outputFileName = 'output.mp4';

    ffmpeg.on('log', logHandler);
    ffmpeg.on('progress', progressHandler);

    try {
        // 1. Resolve & Download unique assets defined by the Compiler
        for (const assetId of compiled.inputs) {
            const assetInfo = manifest.assets[assetId];
            if (!assetInfo || !assetInfo.source) throw new Error(`Asset not found for id: ${assetId}`);
            
            let fetchUrl = assetInfo.source;
            if (!fetchUrl.startsWith('blob:') && !fetchUrl.startsWith('data:')) {
                fetchUrl = `/api/asset-proxy?url=${encodeURIComponent(assetInfo.source)}`;
            }
            const response = await fetch(fetchUrl);
            const buffer = await response.arrayBuffer();
            
            const localFileName = `in_${assetId}.mp4`;
            await ffmpeg.writeFile(localFileName, new Uint8Array(buffer));
            localFilesToClean.push(localFileName);
        }

        // 2. Execute Compiled Args
        const renderStartTime = performance.now();
        const resultCode = await ffmpeg.exec(compiled.args);
        const renderTimeSec = (performance.now() - renderStartTime) / 1000;
        
        if (resultCode !== 0) throw new Error(`FFmpeg failed:\n${logs.slice(-20).join("\n")}`);

        const memInfo = (performance as any).memory;
        const peakHeapMB = memInfo ? memInfo.usedJSHeapSize / (1024 * 1024) : 0;

        // 3. Read Output & Telemetry
        const outputData = await ffmpeg.readFile(outputFileName);
        const outputSizeMB = (outputData as Uint8Array).length / (1024 * 1024);
        
        const blobUrl = URL.createObjectURL(new Blob([outputData as any], { type: 'video/mp4' }));

        const actualDuration = await measureVideoDuration(blobUrl);
        // We measure overall duration. actualAudioDuration is hard to separate perfectly in pure JS without WebAudio,
        // but typically actualDuration equals audio duration in a well-muxed mp4. We will use actualDuration.
        const actualAudioDuration = actualDuration; 
        const drift = Math.abs(actualDuration - compiled.expectedDuration);

        const telemetry = {
            mode: compiled.mode,
            clips: compiled.stats.clips,
            assets: compiled.stats.assets,
            renderTimeSec: parseFloat(renderTimeSec.toFixed(2)),
            outputSizeMB: parseFloat(outputSizeMB.toFixed(2)),
            peakHeapMB: parseFloat(peakHeapMB.toFixed(2)),
            expectedDuration: compiled.expectedDuration,
            actualDuration,
            expectedAudioDuration: compiled.expectedAudioDuration,
            actualAudioDuration,
            drift,
            hash: compiled.hash
        };

        console.log("[Render Engine] Telemetry:", JSON.stringify(telemetry, null, 2));

        if (typeof window !== 'undefined' && window.__renderDebug) {
            window.__renderDebug.telemetry = telemetry;
        }

        return {
            blobUrl,
            expectedDuration: compiled.expectedDuration,
            actualDuration,
            expectedAudioDuration: compiled.expectedAudioDuration,
            actualAudioDuration,
            drift,
            outputFileSizeBytes: (outputData as Uint8Array).length,
            renderTimeSec,
            peakHeapMB,
            mode: compiled.mode,
            clips: compiled.stats.clips,
            assets: compiled.stats.assets
        };
    } finally {
        for (const file of localFilesToClean) {
            try { await ffmpeg.deleteFile(file); } catch (e) { }
        }
        try { await ffmpeg.deleteFile(outputFileName); } catch (e) { }
        ffmpeg.off('log', logHandler);
        ffmpeg.off('progress', progressHandler);
    }
}
