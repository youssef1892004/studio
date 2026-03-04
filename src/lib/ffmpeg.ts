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

        // FORCE Single-Threaded to avoid WASM indirect call signature mismatch crashing.
        // MT currently throws RuntimeError: indirect call signature mismatch 2 in Pthreads.
        const useMT = false; // isMultiThreadAvailable();
        console.log(`[FFmpeg] Multithreading (MT) enabled: ${useMT}`);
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
            const tryLoadFFmpeg = async (): Promise<void> => {
                const origin = window.location.origin;

                // Class worker
                const classWorkerURL = `${origin}/ffmpeg/ffmpeg.worker.js?v=2`;

                // Core files (MT vs ST)
                const corePath = useMT ? '/ffmpeg/mt' : '/ffmpeg/st';
                const coreURL = `${origin}${corePath}/ffmpeg-core.js?v=0.12.10`;
                const wasmURL = `${origin}${corePath}/ffmpeg-core.wasm?v=0.12.10`;
                const workerURL = useMT ? `${origin}${corePath}/ffmpeg-core.worker.js?v=0.12.10` : undefined;

                console.log(`[FFmpeg] Loading ${useMT ? 'MT' : 'ST'} core`);
                console.log("coreURL", coreURL, "wasmURL", wasmURL, "classWorkerURL", classWorkerURL);
                if (workerURL) console.log("workerURL", workerURL);

                await instance.load({
                    classWorkerURL,
                    coreURL,
                    wasmURL,
                    ...(workerURL && { workerURL }),
                });

                console.log('[FFmpeg] Single-threaded core loaded successfully ✓');
            };

            // Load with 180s timeout (increased for slower networks since WASM is large)
            console.log('[FFmpeg] Attempting ST LOCAL load (180s timeout)...');
            await loadWithTimeout(tryLoadFFmpeg(), 180000);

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
