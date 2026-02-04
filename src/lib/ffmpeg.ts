import { FFmpeg } from '@ffmpeg/ffmpeg';
// toBlobURL removed - we load everything locally, no unpkg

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

        // Attach log listener once
        instance.on('log', ({ message }) => {
            ffLogs.push(message);
            if (ffLogs.length > 400) ffLogs.shift();
            console.log('[ffmpeg]', message);
        });

        // Track loading progress
        instance.on('progress', ({ progress, time }) => {
            console.log(`[FFmpeg] Loading progress: ${(progress * 100).toFixed(0)}%`, time);
        });

        // FORCE Single-Threaded to avoid CORS/COEP issues in dev
        // MT requires crossOriginIsolated which needs complex headers
        const useMT = false; // Disabled: isMultiThreadAvailable();
        console.log(`[FFmpeg] Forcing Single-Threaded mode (ST) to avoid CORS issues`);
        console.log(`[FFmpeg] crossOriginIsolated: ${globalThis.crossOriginIsolated}`);
        console.log(`[FFmpeg] SharedArrayBuffer: ${typeof SharedArrayBuffer}`);

        // Timeout wrapper with cleanup
        const loadWithTimeout = (p: Promise<any>, timeoutMs: number = 60000) => {
            let timeoutId: NodeJS.Timeout;
            const timeoutPromise = new Promise((_, reject) => {
                timeoutId = setTimeout(() => {
                    console.error(`[FFmpeg] Timeout after ${timeoutMs}ms`);
                    reject(new Error(`FFmpeg load timeout (${timeoutMs / 1000}s)`));
                }, timeoutMs);
            });

            return Promise.race([p, timeoutPromise]).finally(() => {
                clearTimeout(timeoutId);
            });
        };

        try {
            // Use LOCAL ST version from public/ffmpeg/st
            // CRITICAL: For ST mode, do NOT pass workerURL (that's for MT core worker)
            // Instead, use classWorkerURL for the FFmpeg class worker
            const tryLoadFFmpeg = async (): Promise<void> => {
                const origin = window.location.origin;

                // Class worker = the FFmpeg.js internal worker (required)
                const classWorkerURL = `${origin}/ffmpeg/ffmpeg.worker.js?v=1`;

                // Core files (ST - no core worker needed)
                const coreURL = `${origin}/ffmpeg/st/ffmpeg-core.js?v=0.12.10`;
                const wasmURL = `${origin}/ffmpeg/st/ffmpeg-core.wasm?v=0.12.10`;

                console.log('[FFmpeg] Loading ST core from LOCAL with classWorkerURL');
                console.log('[FFmpeg] classWorkerURL:', classWorkerURL);
                console.log('[FFmpeg] coreURL:', coreURL);
                console.log('[FFmpeg] wasmURL:', wasmURL);

                // ST mode: classWorkerURL + coreURL + wasmURL (NO workerURL!)
                await instance.load({
                    classWorkerURL,
                    coreURL,
                    wasmURL,
                    // ❌ Do NOT set workerURL for ST mode
                });

                console.log('[FFmpeg] Single-threaded core loaded successfully ✓');
            };

            // Load with 90s timeout
            console.log('[FFmpeg] Attempting ST LOCAL load (90s timeout)...');
            await loadWithTimeout(tryLoadFFmpeg(), 90000);

            ffmpeg = instance;
            console.log('[FFmpeg] ✅ Instance ready!');
            return instance;
        } catch (e) {
            console.error('[FFmpeg] ❌ Loading failed:', e);
            console.error('[FFmpeg] This usually means:');
            console.error('  1. Browser cached old code (Ctrl+Shift+R to fix)');
            console.error('  2. CORS blocking CDN worker files');
            console.error('  3. Browser doesn\'t support SharedArrayBuffer');

            try { instance.terminate?.(); } catch { }
            loading = null;
            ffmpeg = null;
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
