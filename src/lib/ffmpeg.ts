import { FFmpeg } from '@ffmpeg/ffmpeg';
import { toBlobURL } from '@ffmpeg/util';
// locally bundled fallback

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
    console.log('[FFmpeg] getFFmpeg() called, loading state:', loading ? 'loading' : 'not loaded');

    if (typeof window === 'undefined') {
        throw new Error('getFFmpeg() must be called in the browser');
    }

    if (ffmpeg) {
        console.log('[FFmpeg] Returning cached instance');
        return ffmpeg;
    }
    if (loading) {
        console.log('[FFmpeg] Waiting for ongoing load...');
        return loading;
    }

    console.log('[FFmpeg] Starting new load process...');
    loading = (async () => {
        const instance = new FFmpeg();

        instance.on('log', ({ message }) => console.log('[ffmpeg]', message));
        instance.on('progress', ({ progress }) =>
            console.log(`[FFmpeg] Loading ${(progress * 100).toFixed(0)}%`)
        );

        const baseURL = '/ffmpeg/st';

        // Add timeout wrapper for loading
        const loadWithTimeout = async () => {
            const timeoutPromise = new Promise((_, reject) => {
                setTimeout(() => reject(new Error('FFmpeg load timed out after 60 seconds. Please restart your dev server or check your memory.')), 60000);
            });
            
            const coreURL = await toBlobURL(`${baseURL}/ffmpeg-core.js?v=0.12.10`, 'text/javascript');
            const wasmURL = await toBlobURL(`${baseURL}/ffmpeg-core.wasm?v=0.12.10`, 'application/wasm');

            const loadPromise = instance.load({ coreURL, wasmURL });
            return Promise.race([loadPromise, timeoutPromise]);
        };

        try {
            await loadWithTimeout();
            ffmpeg = instance;
            return instance;
        } catch (e) {
            loading = null;
            throw e;
        }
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
