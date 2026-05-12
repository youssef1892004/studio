// src/lib/transcriber.worker.ts
//
// Whisper-Medium (quantized q8) — chunk-at-a-time protocol
//
// PROTOCOL
// ────────
// Main → Worker messages:
//   { type: 'load' }
//     Warm-up: fetch & init the model before the user hits "Transcribe".
//     Fires progress events. Worker replies with { status: 'ready' }.
//
//   { type: 'chunk', audioData: Float32Array, index: number,
//                    offsetSeconds: number, total: number }
//     Process one 30-second audio slice.
//     The buffer is TRANSFERRED (zero-copy). Worker owns it during inference
//     then it is GC'd — it never accumulates across chunks.
//     Worker replies with { status: 'chunk_done', index, text, chunks }.
//
// Worker → Main messages:
//   { status: 'device',      device }
//   { status: 'progress',    data }       ← model download %
//   { status: 'ready' }                   ← model loaded, accepting chunks
//   { status: 'chunk_start', index, total, progressPct }
//   { status: 'chunk_done',  index, text, chunks }
//   { status: 'error',       message }

// @ts-expect-error — install with: npm install @huggingface/transformers
import { pipeline, env } from '@huggingface/transformers';

// ── ONNX / Transformers.js settings ──────────────────────────────────────────
env.allowLocalModels = false;
env.useBrowserCache = true;   // Cache model files after first download

// Single-threaded WASM baseline.  When COI headers are present (see
// next.config.js snippet) ONNX will automatically use SharedArrayBuffer
// for multi-threaded execution — no code change needed here.
(env as any).backends.onnx.wasm.numThreads = 1;
(env as any).backends.onnx.wasm.proxy = false;

// ── Why these inference settings prevent the OOM ─────────────────────────────
//
// | Setting        | Default    | Here | RAM saved                           |
// |----------------|------------|------|-------------------------------------|
// | num_beams      | 4          | 1    | 4× less decoder KV-cache (~1.5 GB) |
// | max_new_tokens | no limit   | 448  | Caps decoder loop → no runaway     |
// | temperature    | 1          | 0    | Greedy, no sampling tensor alloc   |
//
// With num_beams=1, whisper-medium peak inference RAM drops from ~4-6 GB
// (which causes std::bad_alloc / ORT error 6) to ~1.2-1.5 GB.

const MEDIUM_MODEL = 'Xenova/whisper-medium';
const SMALL_MODEL = 'Xenova/whisper-small';

const INFERENCE_OPTS = {
    return_timestamps: true as const,
    num_beams: 1,    // ← THE critical OOM fix
    max_new_tokens: 448,  // max output tokens per 30 s chunk
    temperature: 0,    // deterministic, no sampling overhead
};

// ── Singleton pipeline ────────────────────────────────────────────────────────
// One model load per worker lifetime. The worker is kept alive between chunks
// so the model stays in the WASM heap — no re-init cost on subsequent chunks.
let transcriber: any = null;

async function getTranscriber(onProgress: (d: any) => void, forceDevice?: 'wasm' | 'webgpu') {
    if (transcriber) return transcriber;

    const device = forceDevice ?? await detectDevice();
    self.postMessage({ status: 'device', device });

    // Hybrid fallback logic: 
    // If orchestrator forces 'wasm', this is the CPU Fallback pass.
    // Switch to whisper-small (fp16) to avoid the 2GB Wasm memory limit.
    const isCpuFallback = forceDevice === 'wasm';
    const activeModel = isCpuFallback ? SMALL_MODEL : MEDIUM_MODEL;
    const activeDtype = isCpuFallback ? 'fp32' : 'q4'; // fp32 is safer than fp16 for general Wasm compatibility

    try {
        console.log(`[worker] Loading ${activeModel} on ${device} (dtype: ${activeDtype})...`);
        transcriber = await (pipeline as any)(
            'automatic-speech-recognition',
            activeModel,
            {
                progress_callback: onProgress,
                device: device,
                dtype: activeDtype
            },
        );
    } catch (err: any) {
        console.warn(`[worker] Primary load failed, falling back to wasm:`, err.message);
        transcriber = await (pipeline as any)(
            'automatic-speech-recognition',
            activeModel,
            {
                progress_callback: onProgress,
                device: 'wasm',
                dtype: activeDtype
            },
        );
    }

    return transcriber;
}

async function detectDevice(): Promise<'webgpu' | 'wasm'> {
    if (typeof navigator === 'undefined' || !(navigator as any).gpu) return 'wasm';
    try {
        // Force Windows/Chrome to route to the RTX 3050 Ti instead of integrated graphics
        const adapter = await (navigator as any).gpu.requestAdapter({
            powerPreference: 'high-performance'
        });
        return adapter ? 'webgpu' : 'wasm';
    } catch {
        return 'wasm';
    }
}

// ── Message handler ───────────────────────────────────────────────────────────
self.addEventListener('message', async (event: any) => {
    const { type, audioData, index, offsetSeconds, total, forceDevice, language, task } = event.data;

    // ── LOAD: warm-up the model ─────────────────────────────────────────────
    if (type === 'load') {
        try {
            await getTranscriber((data: any) => {
                self.postMessage({ status: 'progress', data });
            }, forceDevice);
            self.postMessage({ status: 'ready' });
        } catch (err: any) {
            transcriber = null;
            self.postMessage({ status: 'error', message: err?.message ?? String(err) });
        }
        return;
    }

    // ── CHUNK: process one 30-second audio slice ────────────────────────────
    if (type === 'chunk') {
        if (!audioData) {
            self.postMessage({ status: 'error', message: 'chunk message missing audioData' });
            return;
        }

        try {
            const model = await getTranscriber((data: any) => {
                self.postMessage({ status: 'progress', data });
            }, forceDevice);

            const progressPct = total > 0 ? Math.round((index / total) * 100) : 0;
            self.postMessage({ status: 'chunk_start', index, total, progressPct });

            // Inference on this slice only.
            // audioData lives in WASM heap during OrtRun, then is freed.
            // Because each chunk is sent and awaited one-at-a-time, peak heap
            // pressure is always: model_weights + one_chunk_activations ≈ 1.5 GB.
            const chunkInferenceOpts: any = {
                ...INFERENCE_OPTS,
                // Reduce max tokens on CPU fallback to prevent std::bad_alloc memory spikes
                max_new_tokens: forceDevice === 'wasm' ? 256 : INFERENCE_OPTS.max_new_tokens
            };

            if (language && language !== 'auto') {
                chunkInferenceOpts.language = language;
            }
            if (task) {
                chunkInferenceOpts.task = task;
            }

            const result = await model(audioData, chunkInferenceOpts);

            // Shift timestamps to their position in the full audio timeline
            const chunks = (result.chunks ?? []).map((c: any) => ({
                ...c,
                timestamp: [
                    (c.timestamp[0] ?? 0) + offsetSeconds,
                    (c.timestamp[1] ?? (c.timestamp[0] ?? 0) + 5) + offsetSeconds,
                ],
            }));

            self.postMessage({ status: 'chunk_done', index, text: result.text ?? '', chunks });

        } catch (err: any) {
            console.error('[worker] Chunk inference failed:', err);
            // After OOM the ONNX context may be corrupted — reset so the next
            // job gets a fresh pipeline (model re-loaded from browser cache).
            transcriber = null;
            self.postMessage({ status: 'error', message: err?.message ?? String(err), index });
        }

        // Yield 50 ms: lets WASM GC run and browser accounting catch up
        // before the next chunk arrives from the main thread.
        await new Promise<void>((r) => setTimeout(r, 50));
        return;
    }

    self.postMessage({ status: 'error', message: `Unknown message type: ${type}` });
});