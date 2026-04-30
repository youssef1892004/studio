import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile } from '@ffmpeg/util';

export async function extractAudioFromVideo(videoFile: File): Promise<Uint8Array> {
  // Initialize the @ffmpeg/ffmpeg instance
  const ffmpeg = new FFmpeg();

  // Explicitly set the coreURL and wasmURL to point to the core files in the public directory
  await ffmpeg.load({
    coreURL: '/ffmpeg/ffmpeg-core.js',
    wasmURL: '/ffmpeg/ffmpeg-core.wasm',
  });

  // Use fetchFile to load the videoFile into the FFmpeg virtual file system as 'input.mp4'
  await ffmpeg.writeFile('input.mp4', await fetchFile(videoFile));

  // Run the exact FFmpeg command to extract 16kHz, mono audio
  await ffmpeg.exec([
    '-i', 'input.mp4',
    '-vn',
    '-acodec', 'pcm_s16le',
    '-ar', '16000',
    '-ac', '1',
    'output.wav'
  ]);

  // Read 'output.wav' from the virtual file system
  const outputData = await ffmpeg.readFile('output.wav');

  // Delete both 'input.mp4' and 'output.wav' from the virtual file system to free up memory
  await ffmpeg.deleteFile('input.mp4');
  await ffmpeg.deleteFile('output.wav');

  // Return the Uint8Array of the WAV file
  return outputData as Uint8Array;
}

export async function decodeAudio(wavBytes: Uint8Array): Promise<AudioBuffer> {
  // Use the browser's AudioContext to decode the bytes (with Safari fallback)
  const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
  const audioContext = new AudioContextClass();
  
  // We slice the underlying ArrayBuffer to ensure we don't detach the original Uint8Array
  return await audioContext.decodeAudioData(wavBytes.buffer.slice(0));
}

export function chunkAudio(audioBuffer: AudioBuffer, durationSeconds: number = 30): Float32Array[] {
  // Extract the channel data using audioBuffer.getChannelData(0)
  const channelData = audioBuffer.getChannelData(0);
  
  // Calculate the chunk size based on audioBuffer.sampleRate * durationSeconds
  const chunkSize = audioBuffer.sampleRate * durationSeconds;
  
  const chunks: Float32Array[] = [];
  
  // Use a for loop to slice the Float32Array into chunks and push them to an array
  for (let i = 0; i < channelData.length; i += chunkSize) {
    // JavaScript's .slice() safely handles out-of-bounds indices, 
    // guaranteeing the final chunk is cut correctly even if it's shorter than the duration
    chunks.push(channelData.slice(i, i + chunkSize));
  }
  
  return chunks;
}

export async function processVideo(videoFile: File): Promise<string> {
  let worker: Worker | null = null;
  
  try {
    // Await extractAudioFromVideo
    const wavBytes = await extractAudioFromVideo(videoFile);
    
    // Await decodeAudio
    const audioBuffer = await decodeAudio(wavBytes);
    
    // Call chunkAudio
    const chunks = chunkAudio(audioBuffer, 30);
    
    // Instantiate new Worker
    worker = new Worker('/transcriber.worker.js');
    
    let fullTranscript = '';

    // Loop through the chunks
    for (let i = 0; i < chunks.length; i++) {
      // For each chunk, use a Promise to postMessage the chunk to the worker
      const chunkText = await new Promise<string>((resolve, reject) => {
        if (!worker) return reject(new Error('Worker instance is unavailable.'));

        // Resolve when the worker triggers onmessage with the transcript
        worker.onmessage = (event: MessageEvent) => {
          const { success, text, error } = event.data;
          if (success) {
            resolve(text || '');
          } else {
            reject(new Error(error || 'Worker reported transcription failure.'));
          }
        };

        worker.onerror = (err) => reject(new Error(err.message || 'Fatal worker error.'));

        // Transcriber worker expects an object with { audioData: Float32Array }
        worker.postMessage({ audioData: chunks[i] });
      });

      // Append each returned string to a master fullTranscript variable
      fullTranscript += chunkText.trim() + ' ';
    }

    // Return the fullTranscript
    return fullTranscript.trim();

  } catch (error) {
    console.error('[processVideo] Critical Orchestration Error:', error);
    throw error;
  } finally {
    // Call worker.terminate() when all chunks are done (or if an error occurs)
    if (worker) {
      worker.terminate();
    }
  }
}
