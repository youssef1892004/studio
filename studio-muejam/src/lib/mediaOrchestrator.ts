/**
 * mediaOrchestrator.ts
 *
 * Ports the pipeline from video_to_text/internal/aggregator (service.go) and
 * cmd/gateway to the browser. Replaces the Go backend with:
 *   1. @ffmpeg/ffmpeg (via the existing getFFmpeg() helper) for audio extraction
 *   2. transcriber.worker.js (whisper.cpp WASM) for per-chunk transcription
 *   3. In-memory aggregation that mirrors the Go FinalTranscript struct
 */

import { getFFmpeg } from '@/lib/ffmpeg';

// ─── Types ────────────────────────────────────────────────────────────────────

/** A single time-stamped transcript segment, mirrors Go's SegmentItem */
export interface TranscriptSegment {
  text: string;
  /** Absolute start time in seconds from the beginning of the source video */
  start: number;
  /** Absolute end time in seconds */
  end: number;
}

/** Final aggregated output, mirrors Go's FinalTranscript */
export interface FinalTranscript {
  segments: TranscriptSegment[];
  fullText: string;
}

export interface OrchestratorOptions {
  /** Chunk duration in seconds. Defaults to 30 (whisper.cpp's sweet-spot). */
  chunkDuration?: number;
  /** ISO-639-1 language code passed to Whisper. 'auto' for auto-detect. */
  language?: string;
  /** Path to the GGUF model file served from public/. Defaults to /ggml-tiny.bin */
  modelPath?: string;
  /** Number of Whisper inference threads. Defaults to 4. */
  threads?: number;
  /** Called after each chunk is transcribed: (completedChunks, totalChunks) */
  onProgress?: (completed: number, total: number) => void;
}

// ─── Whisper sample rate ──────────────────────────────────────────────────────
const WHISPER_SAMPLE_RATE = 16_000;

// ─── MediaOrchestrator ────────────────────────────────────────────────────────

export class MediaOrchestrator {
  private readonly chunkDuration: number;
  private readonly language: string;
  private readonly modelPath: string;
  private readonly threads: number;
  private readonly onProgress?: (completed: number, total: number) => void;

  private transcriberWorker: Worker | null = null;
  private workerReady = false;
  private modelLoaded = false;

  constructor(options: OrchestratorOptions = {}) {
    this.chunkDuration = options.chunkDuration ?? 30;
    this.language      = options.language      ?? 'auto';
    this.modelPath     = options.modelPath      ?? '/ggml-tiny.bin';
    this.threads       = options.threads        ?? 4;
    this.onProgress    = options.onProgress;
  }

  // ─── Main entry-point ───────────────────────────────────────────────────────

  /**
   * Full pipeline: video file → extracted PCM chunks → Whisper → aggregated text.
   * Equivalent to gateway.IngestHandler + aggregator.Process in the old backend.
   */
  async transcribe(file: File): Promise<FinalTranscript> {
    // 1. Boot the transcriber worker and load the model (parallel with FFmpeg init)
    const workerReadyPromise = this.initWorker();

    // 2. Extract raw 16-kHz mono PCM from the video using FFmpeg WASM
    const pcmf32 = await this.extractAudio(file);

    // 3. Split into fixed-duration chunks
    const chunks = this.chunkPCM(pcmf32, this.chunkDuration);

    // 4. Ensure the transcriber worker is ready before we start sending audio
    await workerReadyPromise;
    await this.ensureModelLoaded();

    // 5. Transcribe all chunks sequentially (whisper.cpp is single-context)
    const segments = await this.transcribeChunks(chunks);

    // 6. Aggregate — mirrors the Go FinalTranscript builder
    return this.aggregate(segments);
  }

  /** Release the worker when the component using the orchestrator unmounts. */
  destroy() {
    this.transcriberWorker?.terminate();
    this.transcriberWorker = null;
    this.workerReady = false;
    this.modelLoaded = false;
  }

  // ─── Step 1: Audio Extraction ───────────────────────────────────────────────

  /**
   * Uses the existing getFFmpeg() singleton (backed by ffmpeg-classic-worker.js
   * and ffmpeg-core.wasm in public/ffmpeg/) to decode the video and return a
   * mono 16-kHz Float32Array of PCM samples.
   *
   * FFmpeg command mirrors the Go splitter's approach:
   *   ffmpeg -i input -vn -ar 16000 -ac 1 -f f32le output.pcm
   */
  private async extractAudio(file: File): Promise<Float32Array> {
    const ff = await getFFmpeg();

    const inputName  = `input_${Date.now()}${this.getExtension(file.name)}`;
    const outputName = `audio_${Date.now()}.pcm`;

    try {
      // Write the video file into FFmpeg's virtual FS
      const inputBytes = new Uint8Array(await file.arrayBuffer());
      await ff.writeFile(inputName, inputBytes);

      // Extract audio as raw 32-bit float PCM, mono, 16 kHz
      const exitCode = await ff.exec([
        '-i',       inputName,
        '-vn',                  // no video stream
        '-ar',      String(WHISPER_SAMPLE_RATE),
        '-ac',      '1',        // mono
        '-f',       'f32le',    // raw 32-bit float little-endian
        outputName,
      ]);

      if (exitCode !== 0) {
        throw new Error(`FFmpeg audio extraction failed with exit code ${exitCode}`);
      }

      // Read the raw PCM bytes back out
      const pcmBytes = await ff.readFile(outputName) as Uint8Array;
      return new Float32Array(pcmBytes.buffer, pcmBytes.byteOffset, pcmBytes.byteLength / 4);

    } finally {
      // Clean up the virtual FS to free memory
      try { await ff.deleteFile(inputName); }  catch {}
      try { await ff.deleteFile(outputName); } catch {}
    }
  }

  // ─── Step 2: Chunking ───────────────────────────────────────────────────────

  /**
   * Splits the full PCM array into fixed-duration slices.
   * Mirrors the Go splitter service that emits segment_000.wav, segment_001.wav…
   * Returns { pcm, startSec, endSec } so we can rebuild absolute timestamps later.
   */
  private chunkPCM(
    pcmf32: Float32Array,
    chunkSecs: number,
  ): Array<{ pcm: Float32Array; startSec: number; endSec: number }> {
    const samplesPerChunk = Math.floor(chunkSecs * WHISPER_SAMPLE_RATE);
    const totalDurationSec = pcmf32.length / WHISPER_SAMPLE_RATE;
    const chunks: Array<{ pcm: Float32Array; startSec: number; endSec: number }> = [];

    for (let offset = 0; offset < pcmf32.length; offset += samplesPerChunk) {
      const slice = pcmf32.slice(offset, offset + samplesPerChunk);
      const startSec = offset / WHISPER_SAMPLE_RATE;
      const endSec   = Math.min(startSec + chunkSecs, totalDurationSec);
      chunks.push({ pcm: slice, startSec, endSec });
    }

    return chunks;
  }

  // ─── Step 3: Worker management ─────────────────────────────────────────────

  private initWorker(): Promise<void> {
    if (this.workerReady) return Promise.resolve();

    return new Promise((resolve, reject) => {
      if (typeof window === 'undefined') {
        reject(new Error('MediaOrchestrator must be used in a browser context.'));
        return;
      }

      this.transcriberWorker = new Worker('/transcriber.worker.js');

      this.transcriberWorker.onmessage = (event) => {
        if (event.data?.type === 'READY') {
          this.workerReady = true;
          resolve();
        }
      };

      this.transcriberWorker.onerror = (err) => {
        reject(new Error(`transcriber.worker.js failed to start: ${err.message}`));
      };
    });
  }

  private ensureModelLoaded(): Promise<void> {
    if (this.modelLoaded) return Promise.resolve();

    return new Promise((resolve, reject) => {
      if (!this.transcriberWorker) {
        reject(new Error('Worker not initialized.'));
        return;
      }

      const id = `load_model_${Date.now()}`;

      const handler = (event: MessageEvent) => {
        const { type, id: responseId, error } = event.data;
        if (responseId !== id) return;

        this.transcriberWorker?.removeEventListener('message', handler);

        if (type === 'MODEL_LOADED') {
          this.modelLoaded = true;
          resolve();
        } else if (type === 'ERROR') {
          reject(new Error(error ?? 'Unknown model load error'));
        }
      };

      this.transcriberWorker.addEventListener('message', handler);
      this.transcriberWorker.postMessage({ type: 'LOAD_MODEL', id, modelPath: this.modelPath });
    });
  }

  // ─── Step 4: Transcribe chunks ─────────────────────────────────────────────

  /**
   * Sends each PCM chunk to transcriber.worker.js one at a time.
   * Returns per-chunk segments with absolute timestamps applied — mirrors
   * the Go aggregator's timeOffset logic (service.go lines 101-114, 171-178).
   */
  private async transcribeChunks(
    chunks: Array<{ pcm: Float32Array; startSec: number; endSec: number }>,
  ): Promise<TranscriptSegment[]> {
    const allSegments: TranscriptSegment[] = [];
    const total = chunks.length;

    for (let i = 0; i < chunks.length; i++) {
      const { pcm, startSec, endSec } = chunks[i];

      const chunkSegments = await this.transcribeChunk(pcm, i, startSec, endSec);
      allSegments.push(...chunkSegments);

      this.onProgress?.(i + 1, total);
    }

    return allSegments;
  }

  private transcribeChunk(
    pcm: Float32Array,
    chunkIndex: number,
    startSec: number,
    endSec: number,
  ): Promise<TranscriptSegment[]> {
    return new Promise((resolve, reject) => {
      if (!this.transcriberWorker) {
        reject(new Error('Worker not initialized.'));
        return;
      }

      const id = `chunk_${chunkIndex}_${Date.now()}`;

      const handler = (event: MessageEvent) => {
        const { type, id: responseId, transcript, error } = event.data;
        if (responseId !== id) return;

        this.transcriberWorker?.removeEventListener('message', handler);

        if (type === 'TRANSCRIPT') {
          // Whisper returns the full text for the chunk; treat it as one segment.
          // If whisper's segment-level API is available via full_n_segments(),
          // the worker already concatenates them into a single string.
          resolve([{
            text:  transcript ?? '',
            start: startSec,
            end:   endSec,
          }]);
        } else if (type === 'ERROR') {
          // Mirror Go's partial-failure handling: insert an error placeholder
          // rather than failing the entire transcription (service.go line 117-123).
          console.error(`[MediaOrchestrator] Chunk ${chunkIndex} failed:`, error);
          resolve([{
            text:  `[ERROR: Chunk ${chunkIndex} failed]`,
            start: startSec,
            end:   endSec,
          }]);
        }
      };

      this.transcriberWorker.addEventListener('message', handler);

      // Transfer the PCM buffer to avoid copying (zero-copy via Transferable)
      this.transcriberWorker.postMessage(
        {
          type:     'TRANSCRIBE',
          id,
          audio:    pcm,
          language: this.language,
          threads:  this.threads,
          translate: false,
        },
        [pcm.buffer],
      );
    });
  }

  // ─── Step 5: Aggregation ───────────────────────────────────────────────────

  /**
   * Merges segment arrays into a FinalTranscript.
   * Directly mirrors the Go aggregator's FullText builder (service.go lines 183-189).
   */
  private aggregate(segments: TranscriptSegment[]): FinalTranscript {
    const fullText = segments
      .map(s => s.text.trim())
      .filter(Boolean)
      .join(' ');

    return { segments, fullText };
  }

  // ─── Utilities ─────────────────────────────────────────────────────────────

  private getExtension(filename: string): string {
    const dot = filename.lastIndexOf('.');
    return dot !== -1 ? filename.slice(dot) : '';
  }
}
