// src/lib/mediaOrchestrator.ts
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile } from '@ffmpeg/util';

let ffmpeg: FFmpeg | null = null;

async function getFFmpeg() {
  if (ffmpeg) return ffmpeg;

  ffmpeg = new FFmpeg();
  
  // Important: Point to the public folder where your Wasm files live
  await ffmpeg.load({
    coreURL: '/ffmpeg/ffmpeg-core.js',
    wasmURL: '/ffmpeg/ffmpeg-core.wasm',
    workerURL: '/ffmpeg/ffmpeg.worker.js',
  });

  return ffmpeg;
}

export async function extractAudioFromVideo(videoFile: File): Promise<Uint8Array> {
  const ffmpegInstance = await getFFmpeg();
  
  const inputName = 'input.mp4';
  const outputName = 'output.wav';

  // 1. Write the file to FFmpeg's virtual file system
  await ffmpegInstance.writeFile(inputName, await fetchFile(videoFile));

  // 2. Run the FFmpeg command
  // Extract audio, convert to 16kHz, mono, 16-bit PCM WAV (Whisper's required format)
  console.log("Starting FFmpeg audio extraction...");
  await ffmpegInstance.exec([
    '-i', inputName,
    '-vn', // No video
    '-acodec', 'pcm_s16le',
    '-ar', '16000', // 16kHz sample rate
    '-ac', '1',     // Mono channel
    outputName
  ]);
  console.log("FFmpeg extraction complete.");

  // 3. Read the result
  const fileData = await ffmpegInstance.readFile(outputName);
  
  // 4. Cleanup virtual Wasm memory
  await ffmpegInstance.deleteFile(inputName);
  await ffmpegInstance.deleteFile(outputName);

  return fileData as Uint8Array;
}

export async function decodeAudioContext(wavBytes: Uint8Array): Promise<Float32Array> {
    // Create an AudioContext to decode the WAV bytes into a raw Float32Array
    const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)({
        sampleRate: 16000 // Force context to 16kHz
    });
    
    // We need to copy the bytes because decodeAudioData takes an ArrayBuffer
    const audioBuffer = await audioCtx.decodeAudioData(wavBytes.buffer.slice(0) as ArrayBuffer);
    
    // Whisper only cares about the raw channel data
    return audioBuffer.getChannelData(0);
}

// The master function to call from your UI
export async function processVideoForTranscription(
    videoFile: File, 
    onProgress?: (msg: string) => void
): Promise<any> {
  
  if (onProgress) onProgress("Extracting audio from video...");
  const wavBytes = await extractAudioFromVideo(videoFile);
  
  if (onProgress) onProgress("Decoding audio data...");
  const float32Audio = await decodeAudioContext(wavBytes);

  return new Promise((resolve, reject) => {
      if (onProgress) onProgress("Initializing AI Model...");
      
      const worker = new Worker('/transcriber.worker.js', { type: 'module' });

      worker.onmessage = (event) => {
          const { status, data, message, result } = event.data;

          if (status === 'progress' && onProgress) {
              // Hugging Face reports download progress
              if (data.status === 'downloading') {
                  // e.g., "Downloading model... 45%"
                  const percent = Math.round((data.loaded / data.total) * 100);
                  onProgress(`Downloading AI Model (${data.file}): ${percent}%`);
              } else if (data.status === 'ready') {
                  onProgress("Model loaded. Preparing to transcribe...");
              }
          }

          if (status === 'processing' && onProgress) {
              onProgress("Transcribing audio (this may take a moment)...");
          }

          if (status === 'complete') {
              worker.terminate();
              resolve(result); // This result contains the full text AND timestamps!
          }

          if (status === 'error') {
              worker.terminate();
              reject(new Error(message));
          }
      };

      // Send the raw audio data to the worker to start the process
      worker.postMessage({ audioData: float32Audio });
  });
}
