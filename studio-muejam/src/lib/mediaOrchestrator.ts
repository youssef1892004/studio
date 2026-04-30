import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile } from '@ffmpeg/util';

/**
 * Extracts a 16kHz, mono, WAV audio track from a video File using FFmpeg in the browser.
 * 
 * @param videoFile - The local video File object to process
 * @param onStatus - Optional callback to report human-readable status updates
 * @returns A Promise resolving to a Uint8Array containing the extracted WAV audio
 */
export async function extractAudioFromVideo(
  videoFile: File,
  onStatus?: (status: string) => void
): Promise<Uint8Array> {
  const ffmpeg = new FFmpeg();

  try {
    onStatus?.('Loading FFmpeg core engines...');
    
    // Initialize FFmpeg, explicitly pointing to the core files in the public /ffmpeg/ directory
    await ffmpeg.load({
      coreURL: '/ffmpeg/ffmpeg-core.js',
      wasmURL: '/ffmpeg/ffmpeg-core.wasm',
      workerURL: '/ffmpeg/ffmpeg.worker.js',
    });

    onStatus?.('Loading video file into browser memory...');
    
    // Generate safe file names for the virtual file system
    const fileExtension = videoFile.name.split('.').pop() || 'mp4';
    const inputName = `input_video.${fileExtension}`;
    const outputName = 'output_audio.wav';

    // Write the actual File object into FFmpeg's virtual file system
    await ffmpeg.writeFile(inputName, await fetchFile(videoFile));

    onStatus?.('Extracting 16kHz mono audio track...');
    
    // Run the robust FFmpeg command string
    await ffmpeg.exec([
      '-i', inputName,        // Specify the input file
      '-vn',                  // Completely disable the video stream processing
      '-ac', '1',             // Downmix to Mono (1 channel)
      '-ar', '16000',         // Resample audio to 16kHz (Standard for Whisper models)
      '-f', 'wav',            // Force the output format to WAV
      outputName              // Specify the output file name
    ]);

    onStatus?.('Retrieving processed audio...');
    
    // Read the processed WAV file back out of the virtual file system
    const wavFileData = await ffmpeg.readFile(outputName);

    // CRITICAL: Clean up the virtual file system to prevent massive browser memory leaks
    await ffmpeg.deleteFile(inputName);
    await ffmpeg.deleteFile(outputName);

    onStatus?.('Audio extraction complete.');

    // Return the raw byte array
    return wavFileData as Uint8Array;
    
  } catch (error) {
    console.error('[extractAudioFromVideo] FFmpeg processing failed:', error);
    throw new Error('An error occurred while extracting audio from the video file.');
  } finally {
    // Terminate the FFmpeg worker entirely to flush all allocated WASM memory
    try {
      ffmpeg.terminate();
    } catch (cleanupError) {
      console.warn('Non-fatal error during FFmpeg termination:', cleanupError);
    }
  }
}

/**
 * Chunks an AudioBuffer into sequential Float32Array segments for Web Worker processing.
 * 
 * @param audioBuffer - The fully decoded AudioBuffer containing the track data
 * @param chunkDurationSeconds - The exact duration in seconds for each chunk (defaults to 30)
 * @returns An array of Float32Array chunks ready for processing
 */
export function chunkAudioBuffer(
  audioBuffer: AudioBuffer,
  chunkDurationSeconds: number = 30
): Float32Array[] {
  // We explicitly target channel 0 since our FFmpeg extraction forced mono audio
  const channelData = audioBuffer.getChannelData(0);
  const sampleRate = audioBuffer.sampleRate;
  
  // Calculate the precise number of samples that fit into a single chunk
  const samplesPerChunk = sampleRate * chunkDurationSeconds;
  const chunks: Float32Array[] = [];
  
  // Loop through the massive array in chunks
  for (let i = 0; i < channelData.length; i += samplesPerChunk) {
    // .slice() automatically handles cases where (i + samplesPerChunk) exceeds array length,
    // gracefully creating a shorter final array without causing out-of-bounds errors.
    const chunk = channelData.slice(i, i + samplesPerChunk);
    chunks.push(chunk);
  }
  
  return chunks;
}
