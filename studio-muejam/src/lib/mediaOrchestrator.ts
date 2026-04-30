import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile } from '@ffmpeg/util';

/**
 * Task 7 - Part 1
 * Extracts a 16kHz, mono, WAV audio track from a video File using FFmpeg in the browser.
 */
export async function extractAudioFromVideo(
  videoFile: File,
  onStatus?: (status: string) => void
): Promise<Uint8Array> {
  const ffmpeg = new FFmpeg();

  try {
    onStatus?.('Loading FFmpeg core engines...');
    
    await ffmpeg.load({
      coreURL: '/ffmpeg/ffmpeg-core.js',
      wasmURL: '/ffmpeg/ffmpeg-core.wasm',
      workerURL: '/ffmpeg/ffmpeg.worker.js',
    });

    onStatus?.('Loading video file into browser memory...');
    
    const fileExtension = videoFile.name.split('.').pop() || 'mp4';
    const inputName = `input_video.${fileExtension}`;
    const outputName = 'output_audio.wav';

    await ffmpeg.writeFile(inputName, await fetchFile(videoFile));

    onStatus?.('Extracting 16kHz mono audio track...');
    
    await ffmpeg.exec([
      '-i', inputName,
      '-vn',
      '-ac', '1',
      '-ar', '16000',
      '-f', 'wav',
      outputName
    ]);

    onStatus?.('Retrieving processed audio...');
    
    const wavFileData = await ffmpeg.readFile(outputName);

    await ffmpeg.deleteFile(inputName);
    await ffmpeg.deleteFile(outputName);

    onStatus?.('Audio extraction complete.');

    return wavFileData as Uint8Array;
    
  } catch (error) {
    console.error('[extractAudioFromVideo] FFmpeg processing failed:', error);
    throw new Error('An error occurred while extracting audio from the video file.');
  } finally {
    try {
      ffmpeg.terminate();
    } catch (cleanupError) {
      console.warn('Non-fatal error during FFmpeg termination:', cleanupError);
    }
  }
}

/**
 * Task 7 - Part 2
 * Chunks an AudioBuffer into sequential Float32Array segments for Web Worker processing.
 */
export function chunkAudioBuffer(
  audioBuffer: AudioBuffer,
  chunkDurationSeconds: number = 30
): Float32Array[] {
  const channelData = audioBuffer.getChannelData(0);
  const sampleRate = audioBuffer.sampleRate;
  
  const samplesPerChunk = sampleRate * chunkDurationSeconds;
  const chunks: Float32Array[] = [];
  
  for (let i = 0; i < channelData.length; i += samplesPerChunk) {
    const chunk = channelData.slice(i, i + samplesPerChunk);
    chunks.push(chunk);
  }
  
  return chunks;
}

/**
 * Task 7 - Part 3
 * Main master utility to process a video file from start to finish.
 * Orchestrates extraction, decoding, chunking, and worker transcription.
 * 
 * @param videoFile - The local video File object to process
 * @param onStatus - Optional callback to track the pipeline progress
 * @returns A Promise resolving to the final aggregated transcript string
 */
export async function processVideoForTranscription(
  videoFile: File,
  onStatus?: (status: string) => void
): Promise<string> {
  let worker: Worker | null = null;

  try {
    // Step A: Call extractAudioFromVideo to get the WAV data.
    const wavBytes = await extractAudioFromVideo(videoFile, onStatus);

    // Step B: Decode the WAV data into an AudioBuffer using the browser's AudioContext.
    onStatus?.('Decoding audio data into browser context...');
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    const audioContext = new AudioContextClass({ sampleRate: 16000 });
    
    // Slice the buffer before decoding to prevent detaching the original Uint8Array memory
    const audioBuffer = await audioContext.decodeAudioData(wavBytes.buffer.slice(0));

    // Step C: Pass the AudioBuffer to chunkAudioBuffer to get 30-second chunks.
    onStatus?.('Chunking audio into 30-second segments...');
    const audioChunks = chunkAudioBuffer(audioBuffer, 30);

    // Step D: Instantiate the Whisper Web Worker.
    onStatus?.('Booting up Whisper AI Web Worker...');
    worker = new Worker('/transcriber.worker.js');

    let finalTranscript = '';

    // Step E: Sequentially postMessage each chunk to the worker and wait for response.
    for (let i = 0; i < audioChunks.length; i++) {
      onStatus?.(`Transcribing chunk ${i + 1} of ${audioChunks.length}...`);

      const chunkText = await new Promise<string>((resolve, reject) => {
        if (!worker) return reject(new Error('Worker terminated unexpectedly.'));

        // Listen for the specific message from the Web Worker
        worker.onmessage = (event: MessageEvent) => {
          const { success, text, error } = event.data;
          if (success) {
            resolve(text || '');
          } else {
            reject(new Error(error || 'Transcription failed inside the worker thread.'));
          }
        };

        worker.onerror = (errorEvent) => {
          reject(new Error(errorEvent.message || 'Worker encountered a fatal error.'));
        };

        // Send the Float32Array to the worker
        worker.postMessage(audioChunks[i]);
      });

      // Step F: Aggregate the returned text chunks into a single final transcript string.
      finalTranscript += chunkText.trim() + ' ';
    }

    onStatus?.('Transcription fully complete!');
    return finalTranscript.trim();

  } catch (error) {
    console.error('[processVideoForTranscription] Pipeline failed:', error);
    throw error;
  } finally {
    // Step F (continued): Terminate the worker when finished to prevent memory leaks.
    if (worker) {
      worker.terminate();
    }
  }
}
