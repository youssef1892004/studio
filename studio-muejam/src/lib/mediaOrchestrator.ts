import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile } from '@ffmpeg/util';

export class MediaOrchestrator {
  private ffmpeg: FFmpeg;
  private worker: Worker | null = null;
  private readonly targetSampleRate = 16000;
  private readonly chunkDurationSec = 30;

  constructor() {
    this.ffmpeg = new FFmpeg();
  }

  /**
   * Main entry point: Process a local video file from start to finish.
   */
  public async processVideo(videoFile: File, onProgress?: (status: string) => void): Promise<string> {
    try {
      // Step A: Extract 16kHz mono WAV using FFmpeg in browser memory
      onProgress?.('Loading FFmpeg engine...');
      
      // Assume ffmpeg-core files are hosted in the public directory as requested
      if (!this.ffmpeg.loaded) {
        await this.ffmpeg.load({
          coreURL: '/ffmpeg/ffmpeg-core.js',
          wasmURL: '/ffmpeg/ffmpeg-core.wasm',
        });
      }

      onProgress?.('Extracting audio track from video...');
      const inputName = `input_video${this.getFileExtension(videoFile.name)}`;
      const outputName = 'output_audio.wav';

      // Load the video file into the FFmpeg virtual file system
      await this.ffmpeg.writeFile(inputName, await fetchFile(videoFile));

      // Execute FFmpeg to extract standard audio (16kHz, mono, WAV)
      await this.ffmpeg.exec([
        '-i', inputName,
        '-vn',                                // Disable video processing entirely
        '-ar', this.targetSampleRate.toString(), // Resample to 16kHz
        '-ac', '1',                           // Downmix to 1 channel (mono)
        '-f', 'wav',                          // Force WAV format
        outputName
      ]);

      onProgress?.('Decoding extracted audio...');
      
      // Read the processed WAV file back from the virtual file system
      const wavFileData = await this.ffmpeg.readFile(outputName);
      
      // Clean up FFmpeg memory immediately
      await this.ffmpeg.deleteFile(inputName);
      await this.ffmpeg.deleteFile(outputName);

      // Convert the raw WAV bytes into a Float32Array using the Web Audio API
      const float32Audio = await this.decodeAudioData(wavFileData as Uint8Array);

      // Step B: Chunk the audio into 30-second Float32Array segments
      onProgress?.('Chunking audio for WebAssembly...');
      const chunks = this.chunkAudio(float32Audio, this.targetSampleRate, this.chunkDurationSec);

      // Step C & D: Transcribe chunks sequentially and aggregate the results
      onProgress?.(`Starting transcription for ${chunks.length} segments...`);
      const finalTranscript = await this.transcribeChunksSequentially(chunks, onProgress);

      return finalTranscript;
    } catch (error) {
      console.error('[MediaOrchestrator] Orchestration failed:', error);
      throw error;
    } finally {
      // Ensure the worker is safely terminated when completely finished or on error
      this.terminateWorker();
    }
  }

  /**
   * Helper to safely extract the file extension
   */
  private getFileExtension(filename: string): string {
    const ext = filename.split('.').pop();
    return ext ? `.${ext}` : '.mp4';
  }

  /**
   * Decodes standard WAV bytes into a raw PCM Float32Array using AudioContext
   */
  private async decodeAudioData(wavBytes: Uint8Array): Promise<Float32Array> {
    // Initialize Web Audio API Context (Safari fallback included)
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    const audioContext = new AudioContextClass({
      sampleRate: this.targetSampleRate
    });
    
    // Decode the audio data. We slice the buffer to avoid detaching the original Uint8Array buffer
    const audioBuffer = await audioContext.decodeAudioData(wavBytes.buffer.slice(0));
    
    // Since we forced FFmpeg to output mono (1 channel), we can safely grab channel 0
    return audioBuffer.getChannelData(0);
  }

  /**
   * Splits a large Float32Array into smaller Float32Array chunks based on max duration
   */
  private chunkAudio(audioData: Float32Array, sampleRate: number, durationSec: number): Float32Array[] {
    const samplesPerChunk = sampleRate * durationSec;
    const chunks: Float32Array[] = [];
    
    for (let i = 0; i < audioData.length; i += samplesPerChunk) {
      // Create a copy of the slice so it can be safely transferred to the Web Worker
      const chunk = audioData.slice(i, i + samplesPerChunk);
      chunks.push(chunk);
    }
    
    return chunks;
  }

  /**
   * Feeds chunks to the Web Worker one by one and aggregates the text
   */
  private async transcribeChunksSequentially(chunks: Float32Array[], onProgress?: (status: string) => void): Promise<string> {
    if (!this.worker) {
      this.worker = new Worker('/transcriber.worker.js');
    }

    let fullTranscript = '';

    for (let i = 0; i < chunks.length; i++) {
      onProgress?.(`Transcribing chunk ${i + 1} of ${chunks.length}...`);
      
      const chunkText = await new Promise<string>((resolve, reject) => {
        if (!this.worker) return reject(new Error('Worker was unexpectedly terminated.'));

        // Set up one-time listener for this specific chunk
        this.worker.onmessage = (event: MessageEvent) => {
          const { success, text, error } = event.data;
          if (success) {
            resolve(text || '');
          } else {
            reject(new Error(error || 'Transcription failed inside the Web Worker.'));
          }
        };

        this.worker.onerror = (error) => {
          reject(error);
        };

        // Post the Float32Array chunk to the transcriber worker
        this.worker.postMessage(chunks[i]);
      });

      // Append the text block, adding a space to separate chunks properly
      fullTranscript += chunkText.trim() + ' ';
    }

    return fullTranscript.trim();
  }

  /**
   * Safely kills the background worker
   */
  public terminateWorker() {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }
}
