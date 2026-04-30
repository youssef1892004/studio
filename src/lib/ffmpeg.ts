/**
 * FFmpeg WASM loader — bypasses @ffmpeg/ffmpeg's broken module worker
 *
 * Why this custom approach:
 * - @ffmpeg/ffmpeg spawns a MODULE worker → Firefox blocks it from /_next/static/ paths
 * - classWorkerURL still uses type:'module' → importScripts() unavailable → dynamic import hangs
 * - Solution: spawn a CLASSIC worker ourselves, replicate the message protocol
 */

import { toBlobURL } from '@ffmpeg/util';

// Internal state
let ffmpegWorker: Worker | null = null;
let resolves: Record<number, (v: any) => void> = {};
let rejects:  Record<number, (e: any) => void> = {};
let msgId = 0;
let loadResolve: ((v: any) => void) | null = null;
let loadReject:  ((e: any) => void) | null = null;

const ffLogs: string[] = [];
export function getFFmpegLogs() { return ffLogs.slice(); }

// Message types (mirror of @ffmpeg/ffmpeg const.js)
const T = {
    LOAD:       'LOAD',
    EXEC:       'EXEC',
    WRITE_FILE: 'WRITE_FILE',
    READ_FILE:  'READ_FILE',
    DELETE_FILE:'DELETE_FILE',
    RENAME:     'RENAME',
    CREATE_DIR: 'CREATE_DIR',
    LIST_DIR:   'LIST_DIR',
    DELETE_DIR: 'DELETE_DIR',
    ERROR:      'ERROR',
    LOG:        'LOG',
    PROGRESS:   'PROGRESS',
};

function send(type: string, data: any = {}, transfer: Transferable[] = []): Promise<any> {
    if (!ffmpegWorker) throw new Error('FFmpeg worker not started');
    const id = ++msgId;
    return new Promise((res, rej) => {
        resolves[id] = res;
        rejects[id]  = rej;
        ffmpegWorker!.postMessage({ id, type, data }, transfer);
    });
}

// Per-instance log listeners (for execWithProgress real-time parsing)
type LogHandler = (data: { message: string }) => void;
const logListeners = new Set<LogHandler>();

function handleWorkerMessage(e: MessageEvent) {
    const { id, type, data } = e.data;

    if (type === T.LOG) {
        const msg = data?.message ?? String(data);
        ffLogs.push(msg);
        if (ffLogs.length > 400) ffLogs.shift();
        console.log('[ffmpeg]', msg);
        // Dispatch to registered log listeners (for execWithProgress)
        logListeners.forEach(fn => fn({ message: msg }));
        return;
    }
    if (type === T.PROGRESS) {
        console.log(`[FFmpeg] ${((data?.ratio ?? 0) * 100).toFixed(0)}%`);
        return;
    }
    if (type === T.ERROR) {
        if (rejects[id]) { rejects[id](new Error(data?.message ?? 'FFmpeg error')); delete rejects[id]; delete resolves[id]; }
        else console.error('[FFmpeg Worker Error]', data);
        return;
    }
    if (resolves[id]) {
        resolves[id](data);
        delete resolves[id];
        delete rejects[id];
    }
}

// ─── Public FFmpeg API ────────────────────────────────────────────────────────

/** Thin wrapper that replicates @ffmpeg/ffmpeg's FFmpeg class interface */
export class CustomFFmpeg {
    loaded = false;

    constructor(public worker: Worker) {}

    on(event: 'log' | 'progress', handler: any) {
        if (event === 'log') logListeners.add(handler as LogHandler);
    }
    off(event: 'log' | 'progress', handler: any) {
        if (event === 'log') logListeners.delete(handler as LogHandler);
    }

    async exec(args: string[]) {
        const ret = await send(T.EXEC, { args, timeout: -1 });
        return ret as number;
    }
    async writeFile(name: string, data: Uint8Array) {
        await send(T.WRITE_FILE, { path: name, data }, [data.buffer]);
    }
    async readFile(name: string) {
        return await send(T.READ_FILE, { path: name }) as Uint8Array;
    }
    async deleteFile(name: string) {
        await send(T.DELETE_FILE, { path: name });
    }
    async rename(oldPath: string, newPath: string) {
        await send(T.RENAME, { oldPath, newPath });
    }
    async createDir(path: string) {
        await send(T.CREATE_DIR, { path });
    }
    async listDir(path: string) {
        return await send(T.LIST_DIR, { path });
    }
    async deleteDir(path: string) {
        await send(T.DELETE_DIR, { path });
    }
    terminate() {
        this.worker.terminate();
        ffmpegWorker = null;
    }
}

let ffmpegInstance: CustomFFmpeg | null = null;
let loading: Promise<CustomFFmpeg> | null = null;

export async function getFFmpeg(): Promise<CustomFFmpeg> {
    console.log('[FFmpeg] getFFmpeg() called, state:', ffmpegInstance ? 'ready' : loading ? 'loading' : 'cold');

    if (typeof window === 'undefined') throw new Error('Browser only');
    if (ffmpegInstance) return ffmpegInstance;
    if (loading) return loading;

    loading = (async () => {
        // 1. Fetch the classic worker as blob: (bypasses Firefox NS_ERROR_BLOCKED policy)
        console.log('[FFmpeg] Loading classic worker blob...');
        const workerBlobURL = await toBlobURL('/ffmpeg/ffmpeg-classic-worker.js', 'text/javascript');
        console.log('[FFmpeg] Classic worker ready.');

        // 2. Spawn as CLASSIC worker (not module!) → importScripts() available inside
        const worker = new Worker(workerBlobURL);
        ffmpegWorker = worker;
        worker.onmessage = handleWorkerMessage;
        worker.onerror = (e: any) => {
            const errorMsg = e.message || 'Worker initialization failed (check network tab for 404/MIME errors)';
            console.error('[FFmpeg Worker] Uncaught error:', errorMsg);
            if (loadReject) loadReject(new Error(`Worker error: ${errorMsg}`));
        };

        const CDN = 'https://unpkg.com/@ffmpeg/core@0.12.10/dist/umd';

        // 3. Load core JS as blob (UMD — no import.meta, works with importScripts)
        console.log('[FFmpeg] Loading core JS (UMD)...');
        let coreURL: string;
        try {
            const coreRes = await fetch('/ffmpeg/st/ffmpeg-core-umd.js');
            if (!coreRes.ok) throw new Error(`status ${coreRes.status}`);
            const coreBlob = new Blob([await coreRes.arrayBuffer()], { type: 'text/javascript' });
            coreURL = URL.createObjectURL(coreBlob);
            console.log('[FFmpeg] Core JS loaded from local.');
        } catch (e) {
            console.warn('[FFmpeg] Local core JS unavailable, using CDN:', e);
            coreURL = await toBlobURL(`${CDN}/ffmpeg-core.js`, 'text/javascript');
            console.log('[FFmpeg] Core JS loaded from CDN.');
        }

        // 4. Fetch WASM as ArrayBuffer on main thread (local → CDN fallback)
        // [Fix] Use AbortController with 15s timeout so a slow server triggers CDN
        // instead of hanging for 5 minutes until the export timeout fires.
        console.log('[FFmpeg] Fetching WASM binary (~31MB)...');
        let wasmBinary: Uint8Array;
        try {
            const localController = new AbortController();
            const localTimeout = setTimeout(() => {
                localController.abort();
                console.warn('[FFmpeg] Local WASM fetch timed out (15s), aborting...');
            }, 15000);
            const wasmRes = await fetch('/ffmpeg/st/ffmpeg-core-umd.wasm', { signal: localController.signal });
            console.log('[FFmpeg] WASM fetch status:', wasmRes.status, wasmRes.headers.get('content-type'));
            if (!wasmRes.ok) throw new Error(`status ${wasmRes.status}`);
            wasmBinary = new Uint8Array(await wasmRes.arrayBuffer());
            clearTimeout(localTimeout); // [Fix] Only clear timeout AFTER the full 31MB has downloaded
            console.log('[FFmpeg] WASM loaded from local, size:', wasmBinary.byteLength);
        } catch (e) {
            console.warn('[FFmpeg] Local WASM unavailable, falling back to CDN:', (e as Error).message);
            console.log('[FFmpeg] Downloading WASM from CDN (this may take 30-60s on first use)...');
            const wasmRes = await fetch(`${CDN}/ffmpeg-core.wasm`);
            if (!wasmRes.ok) throw new Error(`CDN WASM fetch failed: ${wasmRes.status}`);
            wasmBinary = new Uint8Array(await wasmRes.arrayBuffer());
            console.log('[FFmpeg] WASM loaded from CDN, size:', wasmBinary.byteLength);
        }

        console.log('[FFmpeg] WASM binary ready. Initializing...');

        // 5. Send LOAD message — transfer wasmBinary buffer to avoid copying 31MB
        await send(T.LOAD, { coreURL, wasmBinary }, [wasmBinary.buffer]);



        console.log('[FFmpeg] Instance ready ✓');
        const instance = new CustomFFmpeg(worker);
        instance.loaded = true;
        ffmpegInstance = instance;
        return instance;
    })();

    loading = loading.catch((e) => {
        loading = null;
        ffmpegInstance = null;
        ffmpegWorker = null;
        throw e;
    });

    return loading;
}

export async function resetFFmpeg() {
    try { ffmpegInstance?.terminate(); } catch {}
    ffmpegInstance = null;
    loading = null;
    ffmpegWorker = null;
    resolves = {};
    rejects = {};
    ffLogs.length = 0;
    console.log('[FFmpeg] Instance reset.');
}

export function isFFmpegReady() { return ffmpegInstance !== null; }

export function getFFmpegMTStatus() {
    return {
        available: false,
        crossOriginIsolated: globalThis.crossOriginIsolated === true,
        sharedArrayBuffer: typeof SharedArrayBuffer !== 'undefined'
    };
}
