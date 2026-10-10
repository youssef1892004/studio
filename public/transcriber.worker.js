// public/transcriber.worker.js
// Whisper-Medium | WebGPU + Wasm fallback | Multilingual | Chunk-level progress

import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.0.0';

// Always pull from the Hugging Face Hub (uses OPFS browser cache after first download)
env.allowLocalModels = false;

// ─────────────────────────────────────────────
//  Hardware Detection
//  Returns 'webgpu' if a real GPU adapter is available, otherwise 'wasm'.
// ─────────────────────────────────────────────
async function detectDevice() {
  if (typeof navigator === 'undefined' || !navigator.gpu) {
    return 'wasm'; // WebGPU API not present in this browser
  }
  try {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) {
      // API present but no physical GPU found (e.g. software rasteriser)
      return 'wasm';
    }
    return 'webgpu';
  } catch {
    return 'wasm';
  }
}

// ─────────────────────────────────────────────
//  Pipeline Singleton
//  Loaded once per worker lifetime; subsequent calls reuse the cached instance.
// ─────────────────────────────────────────────
class PipelineFactory {
  static task = 'automatic-speech-recognition';
  static model = 'Xenova/whisper-medium'; // Multilingual, ~1.5 GB (browser-cached after first run)
  static instance = null;
  static deviceUsed = null;

  static async getInstance(progress_callback = null) {
    if (this.instance !== null) return this.instance;

    // 1. Detect hardware
    const device = await detectDevice();
    this.deviceUsed = device;
    console.log(`[transcriber.worker] Hardware detected: ${device}`);

    // 2. Post the device decision back to the main thread so the UI can show it
    self.postMessage({ status: 'device', device });

    // 3. Load the pipeline on the chosen device
    console.log('[transcriber.worker] Loading pipeline (Xenova/whisper-medium)...');
    this.instance = await pipeline(this.task, this.model, {
      progress_callback,
      device,
    });
    console.log('[transcriber.worker] Pipeline ready.');

    return this.instance;
  }
}

// ─────────────────────────────────────────────
//  Message Handler
// ─────────────────────────────────────────────
self.addEventListener('message', async (event) => {
  const { audioData } = event.data;

  if (!audioData) {
    console.error('[transcriber.worker] Error: No audio data received.');
    self.postMessage({ status: 'error', message: 'No audio data received by worker.' });
    return;
  }

  console.log(`[transcriber.worker] Received audio data: ${audioData.length} samples.`);
  const startTime = performance.now();

  try {
    // Load (or reuse) the model — fires progress_callback for each file downloaded
    const transcriber = await PipelineFactory.getInstance((data) => {
      self.postMessage({ status: 'progress', data });
    });

    self.postMessage({ status: 'processing', message: 'Transcription started…' });

    let chunkIndex = 0;

    // Run Whisper-Medium with timestamps and per-chunk streaming
    const result = await transcriber(audioData, {
      chunk_length_s: 30,       // Process in 30-second windows
      stride_length_s: 5,        // 5-second overlap to preserve sentence continuity
      return_timestamps: true,   // Returns { text, chunks: [{ text, timestamp: [start, end] }] }
      // Fires after every decoded chunk so the UI can show live progress
      callback_function: (partial) => {
        chunkIndex += 1;
        // partial.chunks is the array of segments decoded so far
        const latestChunk = partial.chunks?.[partial.chunks.length - 1];
        console.log(`[transcriber.worker] Decoded chunk ${chunkIndex}: "${latestChunk?.text?.trim()?.slice(0, 30)}..."`);
        self.postMessage({
          status: 'chunk',
          chunkIndex,
          totalChunksSoFar: partial.chunks?.length ?? chunkIndex,
          latestText: latestChunk?.text ?? '',
          timestamp: latestChunk?.timestamp ?? [0, 0],
        });
      },
    });

    const endTime = performance.now();
    console.log(`[transcriber.worker] Inference COMPLETE. Time taken: ${((endTime - startTime) / 1000).toFixed(2)}s`);

    // Final result — send everything back to the orchestrator
    self.postMessage({ status: 'complete', result });

  } catch (error) {
    console.error('[transcriber.worker] Fatal error:', error);
    self.postMessage({ status: 'error', message: error?.message ?? String(error) });
  }
});
