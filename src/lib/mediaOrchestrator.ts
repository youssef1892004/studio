// src/lib/mediaOrchestrator.ts
// Master orchestrator: FFmpeg audio extraction → Web Worker (Whisper-Medium) → result
// The server is completely out of the transcription loop.
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile } from '@ffmpeg/util';

let ffmpeg: FFmpeg | null = null;

async function getFFmpeg() {
  if (ffmpeg) return ffmpeg;

  ffmpeg = new FFmpeg();

  // Point to the public folder where your Wasm files live
  await ffmpeg.load({
    coreURL: '/ffmpeg/ffmpeg-core.js',
    wasmURL: '/ffmpeg/ffmpeg-core.wasm',
    workerURL: '/ffmpeg/ffmpeg.worker.js',
  });

  return ffmpeg;
}

// ─────────────────────────────────────────────
//  Step 2: Audio Extraction (FFmpeg / WASM)
//  Strips the video track and outputs 16kHz mono PCM WAV — Whisper's required format.
// ─────────────────────────────────────────────
export async function extractAudioFromVideo(videoFile: File): Promise<Uint8Array> {
  const ffmpegInstance = await getFFmpeg();

  const inputName = 'input.mp4';
  const outputName = 'output.wav';

  // Mount the video into FFmpeg's virtual file system
  await ffmpegInstance.writeFile(inputName, await fetchFile(videoFile));

  console.log('[mediaOrchestrator] Starting FFmpeg audio extraction…');
  await ffmpegInstance.exec([
    '-i', inputName,
    '-vn',            // Drop video track entirely
    '-acodec', 'pcm_s16le',
    '-ar', '16000',   // 16kHz sample rate (Whisper requirement)
    '-ac', '1',       // Mono
    outputName,
  ]);
  console.log('[mediaOrchestrator] FFmpeg extraction complete.');

  const fileData = await ffmpegInstance.readFile(outputName);

  // Clean up both files from WASM memory to avoid OOM on large videos
  await ffmpegInstance.deleteFile(inputName);
  await ffmpegInstance.deleteFile(outputName);

  return fileData as Uint8Array;
}

// ─────────────────────────────────────────────
//  Step 2b: Decode WAV → Float32Array
//  AudioContext turns the PCM bytes into raw floats ready for Whisper.
// ─────────────────────────────────────────────
export async function decodeAudioContext(wavBytes: Uint8Array): Promise<Float32Array> {
  const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)({
    sampleRate: 16000, // Force context to 16kHz — matches FFmpeg output
  });

  const audioBuffer = await audioCtx.decodeAudioData(wavBytes.buffer.slice(0) as ArrayBuffer);

  // Whisper only needs the first (mono) channel
  return audioBuffer.getChannelData(0);
}

// ─────────────────────────────────────────────
//  Master Entry Point
//  Called from TranscriptPanel.tsx with the raw File and a progress callback.
//  Returns the full Whisper result: { text: string, chunks: Chunk[] }
// ─────────────────────────────────────────────
export async function processVideoForTranscription(
  videoFile: File,
  onProgress?: (msg: string) => void,
): Promise<any> {

  // Step 1: Extract audio with FFmpeg
  if (onProgress) onProgress('Extracting audio from video…');
  const wavBytes = await extractAudioFromVideo(videoFile);

  // Step 2: Decode PCM bytes → Float32Array
  if (onProgress) onProgress('Decoding audio data…');
  const float32Audio = await decodeAudioContext(wavBytes);

  // Step 3–5: Spin up the worker and let it do the heavy lifting
  return new Promise((resolve, reject) => {
    if (onProgress) onProgress('Detecting hardware (GPU / CPU)…');

    // A fresh worker is spawned per job and terminated when done → no memory leaks
    const worker = new Worker('/transcriber.worker.js', { type: 'module' });

    worker.onmessage = (event) => {
      const { status, data, message, result, device, chunkIndex, latestText } = event.data;

      switch (status) {

        // ── Worker reported which device was chosen ──
        case 'device': {
          const label = device === 'webgpu' ? '⚡ WebGPU (GPU)' : '🖥 CPU (Wasm)';
          if (onProgress) onProgress(`Running on ${label} — loading Whisper-Medium…`);
          break;
        }

        // ── Model file download progress (Hugging Face Hub) ──
        case 'progress': {
          if (!onProgress) break;
          if (data?.status === 'downloading' && data.total > 0) {
            const pct = Math.round((data.loaded / data.total) * 100);
            const mb = (data.total / 1024 / 1024).toFixed(0);
            onProgress(`Downloading Whisper-Medium (${mb} MB, cached after first run): ${pct}%`);
          } else if (data?.status === 'ready') {
            onProgress('Model loaded — preparing to transcribe…');
          } else if (data?.status === 'initiate') {
            onProgress(`Loading model file: ${data.file ?? ''}…`);
          }
          break;
        }

        // ── Worker started the inference pass ──
        case 'processing': {
          if (onProgress) onProgress('Transcribing audio (Whisper-Medium)…');
          break;
        }

        // ── Per-chunk progress (fires as each 30s segment is decoded) ──
        case 'chunk': {
          if (onProgress) {
            const preview = latestText ? ` — "${latestText.trim().slice(0, 40)}…"` : '';
            onProgress(`Transcribing… chunk ${chunkIndex}${preview}`);
          }
          break;
        }

        // ── All done — send the full result up to the UI ──
        case 'complete': {
          worker.terminate();
          resolve(result);
          break;
        }

        // ── Worker-level error ──
        case 'error': {
          worker.terminate();
          reject(new Error(message ?? 'Worker encountered an unknown error'));
          break;
        }
      }
    };

    worker.onerror = (err) => {
      worker.terminate();
      reject(new Error(`Worker crashed: ${err.message}`));
    };

    // Kick off the transcription — transfer the buffer for zero-copy performance
    worker.postMessage({ audioData: float32Audio }, [float32Audio.buffer]);
  });
}
