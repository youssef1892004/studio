// src/lib/transcriber.worker.ts
// Whisper-Medium | Quantized (q8) for RAM Stability | Manual Chunking

import { 
  pipeline, 
  env, 
  WhisperForConditionalGeneration, 
  AutoProcessor 
} from '@xenova/transformers';

const _keep = [WhisperForConditionalGeneration, AutoProcessor];

env.allowLocalModels = false;
env.useBrowserCache = true;

// Force single-threaded for stability
(env as any).backends.onnx.wasm.numThreads = 1; 
(env as any).backends.onnx.wasm.proxy = false;

async function detectDevice() {
  if (typeof navigator === 'undefined' || !(navigator as any).gpu) return 'wasm';
  try {
    const adapter = await (navigator as any).gpu.requestAdapter();
    return adapter ? 'webgpu' : 'wasm';
  } catch {
    return 'wasm';
  }
}

class PipelineFactory {
  static task = 'automatic-speech-recognition' as const;
  static model = 'Xenova/whisper-medium';
  static instance: any = null;

  static async getInstance(progress_callback: any = undefined) {
    if (this.instance !== null) return this.instance;
    const device = await detectDevice();
    (self as any).postMessage({ status: 'device', device });
    
    try {
      console.log(`[transcriber.worker] Loading STABLE QUANTIZED ${this.model} on ${device}...`);
      this.instance = await (pipeline as any)(this.task, this.model, {
        progress_callback,
        device: device as any,
        // [PRODUCTION] QUANTIZATION IS REQUIRED for 'medium' in browsers.
        // This reduces RAM usage by 50%+ and prevents 'std::bad_alloc'.
        quantized: true, 
      });
      return this.instance;
    } catch (err: any) {
      console.warn('[transcriber.worker] Pipeline load failed, retrying with WASM fallback...', err);
      this.instance = await (pipeline as any)(this.task, this.model, {
        progress_callback,
        device: 'wasm',
        quantized: true,
      });
      return this.instance;
    }
  }
}

self.addEventListener('message', async (event: any) => {
  let { audioData } = event.data;
  if (!audioData) return;

  try {
    const transcriber = await PipelineFactory.getInstance((data: any) => {
      (self as any).postMessage({ status: 'progress', data });
    });

    (self as any).postMessage({ status: 'processing', message: 'Starting stable sequential transcription...' });

    const SAMPLE_RATE = 16000;
    const CHUNK_SIZE_S = 30;
    const CHUNK_SIZE_SAMPLES = CHUNK_SIZE_S * SAMPLE_RATE;
    const totalSamples = audioData.length;
    
    const aggregatedResults: any[] = [];
    let offset = 0;
    let chunkCount = 0;

    while (offset < totalSamples) {
      chunkCount++;
      const end = Math.min(offset + CHUNK_SIZE_SAMPLES, totalSamples);
      const slice = audioData.slice(offset, end);
      
      (self as any).postMessage({ 
        status: 'chunk-start', 
        message: `Transcribing segment ${chunkCount}...`,
        progress: Math.round((offset / totalSamples) * 100) 
      });

      const result = await (transcriber as any)(slice, {
        return_timestamps: true,
        // Optional: language: 'ar'
      });

      const adjustedChunks = (result.chunks || []).map((c: any) => ({
        ...c,
        timestamp: [c.timestamp[0] + (offset / SAMPLE_RATE), c.timestamp[1] + (offset / SAMPLE_RATE)]
      }));

      aggregatedResults.push({ text: result.text, chunks: adjustedChunks });

      (self as any).postMessage({
        status: 'chunk',
        latestText: result.text,
        chunkIndex: chunkCount,
      });

      // Clear memory
      (slice as any) = null;
      (result as any) = null;
      await new Promise(r => setTimeout(r, 0));

      offset += CHUNK_SIZE_SAMPLES;
    }

    const finalFullText = aggregatedResults.map(r => r.text).join(' ');
    const finalFullChunks = aggregatedResults.flatMap(r => r.chunks);

    (self as any).postMessage({ 
      status: 'complete', 
      result: { text: finalFullText, chunks: finalFullChunks } 
    });

    audioData = null;

  } catch (error: any) {
    console.error('[transcriber.worker] Fatal Error:', error);
    (self as any).postMessage({ status: 'error', message: error?.message ?? String(error) });
  }
});
