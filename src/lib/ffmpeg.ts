import { FFmpeg } from '@ffmpeg/ffmpeg';
import { toBlobURL } from '@ffmpeg/util';

let ffmpeg: FFmpeg | null = null;
let loading: Promise<FFmpeg> | null = null;

// Logs ring buffer (keep last 400 lines)
const ffLogs: string[] = [];
export function getFFmpegLogs() { return ffLogs.slice(); }

/**
 * Check if multi-threading is available
 * Requires: SharedArrayBuffer + crossOriginIsolated
 */
function isMultiThreadAvailable(): boolean {
    return typeof SharedArrayBuffer !== 'undefined' &&
        (globalThis.crossOriginIsolated === true);
}

/**
 * Singleton FFmpeg loader with Multi-Threading support.
 * Automatically falls back to single-threaded core if MT is unavailable.
 */
export async function getFFmpeg(): Promise<FFmpeg> {
    if (typeof window === 'undefined') {
        throw new Error('getFFmpeg() must be called in the browser');
    }

    if (ffmpeg) return ffmpeg;
    if (loading) return loading;

    loading = (async () => {
        const instance = new FFmpeg();

        // Attach log listener once
        instance.on('log', ({ message }) => {
            ffLogs.push(message);
            if (ffLogs.length > 400) ffLogs.shift();
            console.log('[ffmpeg]', message);
        });

        const useMT = isMultiThreadAvailable();
        console.log(`[FFmpeg] Multi-threading available: ${useMT}`);
        console.log(`[FFmpeg] crossOriginIsolated: ${globalThis.crossOriginIsolated}`);
        console.log(`[FFmpeg] SharedArrayBuffer: ${typeof SharedArrayBuffer}`);

        if (useMT) {
            // Multi-threaded core (ESM format required for MT)
            // Uses locally hosted files in /public/ffmpeg/mt
            const baseURL = '/ffmpeg/mt';
            console.log('[FFmpeg] Loading multi-threaded core from:', baseURL);

            await instance.load({
                coreURL: `${baseURL}/ffmpeg-core.js`,
                wasmURL: `${baseURL}/ffmpeg-core.wasm`,
                workerURL: `${baseURL}/ffmpeg-core.worker.js`,
            });

            console.log('[FFmpeg] Multi-threaded core loaded successfully ✓');
        } else {
            // Single-threaded fallback (UMD format)
            // Uses locally hosted files in /public/ffmpeg/st
            const baseURL = '/ffmpeg/st';
            console.log('[FFmpeg] Loading single-threaded core from:', baseURL);
            console.warn('[FFmpeg] Multi-threading unavailable. Check COOP/COEP headers for better performance.');

            await instance.load({
                coreURL: `${baseURL}/ffmpeg-core.js`,
                wasmURL: `${baseURL}/ffmpeg-core.wasm`,
                workerURL: `${baseURL}/ffmpeg-core.worker.js`,
            });

            console.log('[FFmpeg] Single-threaded core loaded successfully ✓');
        }

        ffmpeg = instance;
        return instance;
    })();

    return loading;
}

/**
 * Reset FFmpeg instance (useful after FS errors or OOM).
 * Next getFFmpeg() call will reload the WASM.
 */
export async function resetFFmpeg() {
    try {
        ffmpeg?.terminate?.();
    } catch (e) {
        console.warn('[ffmpeg] terminate error:', e);
    }
    ffmpeg = null;
    loading = null;
    ffLogs.length = 0;
    console.log('[ffmpeg] Instance reset.');
}

/**
 * Check if FFmpeg is ready (loaded)
 */
export function isFFmpegReady(): boolean {
    return ffmpeg !== null;
}

/**
 * Get multi-threading status
 */
export function getFFmpegMTStatus(): { available: boolean; crossOriginIsolated: boolean; sharedArrayBuffer: boolean } {
    return {
        available: isMultiThreadAvailable(),
        crossOriginIsolated: globalThis.crossOriginIsolated === true,
        sharedArrayBuffer: typeof SharedArrayBuffer !== 'undefined'
    };
}
