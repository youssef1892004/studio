// src/lib/mediaOrchestrator.ts
//
// Master orchestrator:
//   File → FFmpeg (audio extract) → AudioContext (decode) →
//   30-second chunks → Transcriber Worker (one at a time) → full transcript
//
// KEY DESIGN DECISIONS vs the original:
//
// 1. WORKER SINGLETON
//    One Worker is shared across all calls.  Spawning a new Worker per call
//    means the old worker (with the ~700 MB model in its WASM heap) stays alive
//    while the new one loads another copy → instant double-OOM on retry.
//
// 2. MAIN-THREAD CHUNKING  (critical for long videos)
//    The full Float32Array is kept in regular JS heap on the main thread
//    (230 MB for 1 hr — fine).  Only a single 30-second slice (~1.9 MB) is
//    transferred into the WASM heap at a time.  The previous chunk's buffer
//    is freed before the next inference starts.
//    Old approach: entire audio sent to worker at once → for a 1-hour video
//    the WASM heap needs to hold 230 MB audio + 700 MB model + activations
//    before a single word is transcribed.
//
// 3. SEQUENTIAL CHUNK DISPATCH
//    Main thread awaits each chunk_done reply before sending the next chunk.
//    This serialises ONNX OrtRun calls and keeps peak heap pressure at:
//      model_weights (~700 MB) + one_chunk_activations (~400 MB) ≈ 1.1 GB
//    regardless of video length.

import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile } from '@ffmpeg/util';

// ─── FFmpeg Singleton ─────────────────────────────────────────────────────────
let ffmpegInstance: FFmpeg | null = null;

async function getFFmpegInstance(): Promise<FFmpeg> {
  if (ffmpegInstance) return ffmpegInstance;

  console.log('[mediaOrchestrator] Initializing FFmpeg...');
  const ff = new FFmpeg();
  try {
    await ff.load({
      coreURL: '/ffmpeg/ffmpeg-core.js',
      wasmURL: '/ffmpeg/ffmpeg-core.wasm',
      workerURL: '/ffmpeg/ffmpeg.worker.js',
    });
    ffmpegInstance = ff;
    console.log('[mediaOrchestrator] FFmpeg ready.');
    return ff;
  } catch (err) {
    console.error('[mediaOrchestrator] FFmpeg load failed:', err);
    throw err;
  }
}

// ─── Transcriber Worker Singleton ────────────────────────────────────────────
let transcriberWorker: Worker | null = null;
let workerReady = false;  // model has been loaded at least once
let workerBusy = false;  // an inference call is in progress

function getWorker(): Worker {
  if (!transcriberWorker) {
    console.log('[mediaOrchestrator] Spawning transcriber worker...');
    transcriberWorker = new Worker(
      new URL('./transcriber.worker.ts', import.meta.url),
      { type: 'module' },
    );
    workerReady = false;
    workerBusy = false;
  }
  return transcriberWorker;
}

function killWorker() {
  if (transcriberWorker) {
    try { transcriberWorker.terminate(); } catch (_) { }
  }
  transcriberWorker = null;
  workerReady = false;
  workerBusy = false;
  console.log('[mediaOrchestrator] Transcriber worker terminated.');
}

// ─── Model pre-warm (optional, call on sidebar open) ─────────────────────────
// Calling this early hides the ~30-60 s first-download latency from the user.
export function warmUpTranscriber(): void {
  if (workerReady || workerBusy) return;
  const worker = getWorker();

  worker.onmessage = (e: MessageEvent) => {
    if (e.data.status === 'ready') {
      workerReady = true;
      console.log('[mediaOrchestrator] Transcriber warmed up.');
      worker.onmessage = null;
    }
    if (e.data.status === 'error') {
      console.warn('[mediaOrchestrator] Warm-up error:', e.data.message);
      killWorker();
      worker.onmessage = null;
    }
  };
  worker.postMessage({ type: 'load' });
}

// ─── Step 1: Extract audio with FFmpeg ───────────────────────────────────────
// Output: 16 kHz mono PCM WAV — exactly what Whisper expects.
export async function extractAudioFromVideo(videoFile: File): Promise<Uint8Array> {
  const ff = await getFFmpegInstance();
  console.log(`[mediaOrchestrator] Extracting audio: ${videoFile.name}`);

  const inputName = `input_${Date.now()}.mp4`;
  const outputName = `output_${Date.now()}.wav`;

  try {
    await ff.writeFile(inputName, await fetchFile(videoFile));
    await ff.exec([
      '-i', inputName,
      '-vn',                  // drop video stream
      '-acodec', 'pcm_s16le', // 16-bit PCM
      '-ar', '16000',         // 16 kHz
      '-ac', '1',             // mono
      outputName,
    ]);
    const wav = await ff.readFile(outputName);
    return wav as Uint8Array;
  } finally {
    try { await ff.deleteFile(inputName); } catch (_) { }
    try { await ff.deleteFile(outputName); } catch (_) { }
  }
}

// ─── Step 2: Decode WAV bytes → Float32Array ─────────────────────────────────
export async function decodeAudioToFloat32(wavBytes: Uint8Array): Promise<Float32Array> {
  const ctx = new (window.AudioContext || (window as any).webkitAudioContext)({
    sampleRate: 16000,
  });
  try {
    const buffer = await ctx.decodeAudioData(wavBytes.buffer.slice(0) as ArrayBuffer);
    return buffer.getChannelData(0); // mono → channel 0
  } finally {
    if (ctx.state !== 'closed') await ctx.close();
  }
}

// ─── Step 3: Stream chunks to worker, one at a time ──────────────────────────
const SAMPLE_RATE = 16_000;
const CHUNK_SECONDS = 30;
const CHUNK_SAMPLES = CHUNK_SECONDS * SAMPLE_RATE; // 480 000 floats = 1.83 MB

function sendChunksSequentially(
  audio: Float32Array,
  onProgress: (msg: string) => void,
  language?: string,
  task?: string
): Promise<{ text: string; chunks: any[] }> {
  return new Promise((resolve, reject) => {
    if (workerBusy) {
      reject(new Error('Transcription already in progress. Please wait.'));
      return;
    }

    let worker = getWorker();
    workerBusy = true;

    const totalChunks = Math.ceil(audio.length / CHUNK_SAMPLES);
    const results: { text: string; chunks: any[] }[] = new Array(totalChunks);
    
    let pendingIndices = Array.from({ length: totalChunks }, (_, i) => i);
    let failedIndices: number[] = [];
    let isCpuPass = false;

    function attachWorkerListeners() {
      worker.onmessage = (e: MessageEvent) => {
        const { status, data, message, index, text, chunks, progressPct, device } = e.data;

        switch (status) {
          // ── model loading events ──
          case 'device': {
            const label = device === 'webgpu' ? '⚡ WebGPU' : '🖥 CPU (Wasm)';
            onProgress(`Running on ${label} — loading Whisper-Medium…`);
            break;
          }
          case 'progress': {
            if (data?.status === 'downloading' && data.total > 0) {
              const pct = Math.round((data.loaded / data.total) * 100);
              const mb = (data.total / 1_048_576).toFixed(0);
              onProgress(`Downloading Whisper-Medium (${mb} MB): ${pct}%`);
            } else if (data?.status === 'ready') {
              workerReady = true;
              onProgress('Model loaded — starting transcription…');
            } else if (data?.status === 'initiate') {
              onProgress(`Loading model shard: ${data.file ?? ''}…`);
            }
            break;
          }
          case 'ready': {
            workerReady = true;
            break;
          }

          // ── chunk progress ──
          case 'chunk_start': {
            const overall = progressPct ?? Math.round((index / totalChunks) * 100);
            const passLabel = isCpuPass ? '[CPU Fallback] ' : '';
            onProgress(`${passLabel}Transcribing segment ${index + 1} of ${totalChunks} (${overall}%)…`);
            break;
          }

          case 'chunk_done': {
            results[index] = { text: text ?? '', chunks: chunks ?? [] };
            onProgress(`Segment ${index + 1}/${totalChunks} done.`);
            sendNext();
            break;
          }

          case 'error': {
            console.warn(`[mediaOrchestrator] Worker error on segment ${index + 1}: ${message}`);
            if (index !== undefined) {
              failedIndices.push(index);
              onProgress(`Segment ${index + 1} failed. Skipping for now.`);
            } else {
              // Fatal error without an index (e.g. initial load failed)
              cleanup(false);
              reject(new Error(message ?? 'Worker load error'));
              return;
            }
            // GPU crash likely corrupted the worker state. We must restart it before the next chunk.
            killWorker();
            worker = getWorker();
            attachWorkerListeners();
            sendNext();
            break;
          }
        }
      };

      worker.onerror = (err: ErrorEvent) => {
        console.error('[mediaOrchestrator] Worker crashed hard:', err);
        // We don't have the current index from an unhandled ErrorEvent easily, 
        // but we know the current pending chunk is the one that was just shifted out.
        // To be safe, if we get a hard crash, we reject.
        cleanup(false);
        reject(new Error(`Worker crashed: ${err.message}`));
      };
    }

    function sendNext() {
      if (pendingIndices.length === 0) {
        if (!isCpuPass && failedIndices.length > 0) {
          // ── Pass 1 finished, start Pass 2 (CPU Fallback) ──
          onProgress(`GPU pass finished. Retrying ${failedIndices.length} failed segments on CPU...`);
          isCpuPass = true;
          pendingIndices = [...failedIndices];
          failedIndices = [];
          
          killWorker(); // Ensure fresh state for CPU
          worker = getWorker();
          attachWorkerListeners();
          
          sendNext(); // Kick off the first CPU chunk
        } else if (failedIndices.length > 0) {
          // ── Pass 2 also failed on some chunks ──
          cleanup(false);
          reject(new Error(`Transcription failed permanently on segments: ${failedIndices.map(i => i + 1).join(', ')}`));
        } else {
          // ── All chunks successfully completed ──
          const finalText = results.map((r) => r?.text || '').join(' ').trim();
          const finalChunks = results.flatMap((r) => r?.chunks || []);
          cleanup(true); // keep worker alive: model stays in WASM heap
          resolve({ text: finalText, chunks: finalChunks });
        }
        return;
      }

      const i = pendingIndices.shift()!;
      const start = i * CHUNK_SAMPLES;
      const end = Math.min(start + CHUNK_SAMPLES, audio.length);
      const offsetSec = start / SAMPLE_RATE;

      // slice() → a detached copy that we can transfer without affecting `audio`
      const slice = audio.slice(start, end);

      worker.postMessage(
        { 
          type: 'chunk', 
          audioData: slice, 
          index: i, 
          offsetSeconds: offsetSec, 
          total: totalChunks,
          forceDevice: isCpuPass ? 'wasm' : undefined,
          language,
          task
        },
        [slice.buffer], // ← transfer ownership (zero-copy)
      );
    }

    function cleanup(keepWorker: boolean) {
      workerBusy = false;
      worker.onmessage = null;
      worker.onerror = null;
      if (!keepWorker) killWorker();
    }

    // Initialize listeners and kick off the first chunk
    attachWorkerListeners();
    sendNext();
  });
}

// ─── Public entry point ───────────────────────────────────────────────────────
export async function processVideoForTranscription(
  videoFile: File,
  onProgress?: (msg: string) => void,
  language?: string,
  task?: string
): Promise<{ text: string; chunks: { text: string; timestamp: [number, number] }[] }> {
  const progress = onProgress ?? (() => { });

  try {
    progress('Extracting audio from video…');
    const wavBytes = await extractAudioFromVideo(videoFile);

    progress('Decoding audio…');
    const float32Audio = await decodeAudioToFloat32(wavBytes);

    const durationMin = (float32Audio.length / SAMPLE_RATE / 60).toFixed(1);
    const totalChunks = Math.ceil(float32Audio.length / CHUNK_SAMPLES);
    progress(`Audio ready (${durationMin} min, ${totalChunks} chunks). Starting Whisper…`);

    // float32Audio stays in main-thread JS heap.
    // Only 30-second slices (~1.9 MB each) are transferred into WASM.
    return await sendChunksSequentially(float32Audio, progress, language, task);

  } catch (err) {
    console.error('[mediaOrchestrator] Pipeline exception:', err);
    throw err;
  }
}