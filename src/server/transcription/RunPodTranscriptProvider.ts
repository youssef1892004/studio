import {
  ITranscriptProvider,
  JobSubmissionResult,
  JobStatusResult,
  TranscriptResult,
  TranscribeOptions,
  Segment,
  TranscriptWord,
} from './ITranscriptProvider';
import crypto from 'crypto';
import fs from 'fs';

const MAX_PROVIDER_AUDIO_BYTES = 50 * 1024 * 1024; // 50MB hard limit for audio sent to RunPod

function combineTimeoutAndCallerSignal(
  timeoutMs: number,
  callerSignal?: AbortSignal
): { signal: AbortSignal; cleanup: () => void } {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!callerSignal) {
    return { signal: timeoutSignal, cleanup: () => {} };
  }
  if (typeof (AbortSignal as any).any === 'function') {
    return {
      signal: (AbortSignal as any).any([callerSignal, timeoutSignal]),
      cleanup: () => {},
    };
  }
  const controller = new AbortController();
  const onCallerAbort = () => controller.abort(callerSignal.reason);
  const onTimeoutAbort = () => controller.abort(timeoutSignal.reason);
  if (callerSignal.aborted) {
    controller.abort(callerSignal.reason);
  } else if (timeoutSignal.aborted) {
    controller.abort(timeoutSignal.reason);
  } else {
    callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    timeoutSignal.addEventListener('abort', onTimeoutAbort, { once: true });
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      callerSignal.removeEventListener('abort', onCallerAbort);
      timeoutSignal.removeEventListener('abort', onTimeoutAbort);
    },
  };
}

async function resolveAudioBlobForUpload(
  options: TranscribeOptions,
  mimeType: string
): Promise<Blob> {
  if (options.filePath) {
    const stat = await fs.promises.stat(options.filePath);
    if (!stat.isFile() || stat.size <= 0) {
      throw new Error('Extracted audio file is empty or missing.');
    }
    if (stat.size > MAX_PROVIDER_AUDIO_BYTES) {
      throw new Error('Audio payload exceeds maximum 50MB transcription provider limit.');
    }
    if (typeof (fs as any).openAsBlob === 'function') {
      // Node.js 20+ file-backed Blob: streams directly from OS file descriptor during fetch()
      // without allocating the file in V8 heap memory.
      return await (fs as any).openAsBlob(options.filePath, { type: mimeType });
    }
    const boundedBuf = await fs.promises.readFile(options.filePath);
    return new Blob([new Uint8Array(boundedBuf)], { type: mimeType });
  }

  if (options.fileBuffer && options.fileBuffer.length > 0) {
    if (options.fileBuffer.length > MAX_PROVIDER_AUDIO_BYTES) {
      throw new Error('Audio buffer exceeds maximum 50MB transcription provider limit.');
    }
    return new Blob([new Uint8Array(options.fileBuffer)], { type: mimeType });
  }

  throw new Error('RunPod transcription requires an extracted audio filePath or fileBuffer.');
}

export class RunPodTranscriptProvider implements ITranscriptProvider {
  readonly providerType = 'sync' as const;
  readonly requiresFileBuffer = true as const;

  private get apiKey(): string {
    const key = process.env.RUNPOD_API_KEY;
    if (!key || key.trim() === '') {
      throw new Error("Missing or empty RUNPOD_API_KEY environment variable.");
    }
    return key.trim();
  }

  private get endpointUrl(): string {
    const url = process.env.RUNPOD_ENDPOINT_URL;
    if (!url || url.trim() === '') {
      throw new Error("Missing or empty RUNPOD_ENDPOINT_URL environment variable.");
    }
    return url.trim();
  }

  private get timeoutMs(): number {
    const val = process.env.RUNPOD_TIMEOUT_MS;
    if (val && !isNaN(Number(val))) {
      return Math.max(1000, Number(val));
    }
    return 300000; // 5-minute default timeout for Pro mode
  }

  private get maxRetries(): number {
    const val = process.env.RUNPOD_MAX_RETRIES;
    if (val && !isNaN(Number(val))) {
      return Math.max(0, Number(val));
    }
    return 2; // Default 2 retries (3 attempts total)
  }

  async submitJob(
    _videoUrl: string,
    _uploadId?: string,
    options?: TranscribeOptions
  ): Promise<JobSubmissionResult> {
    const hasFilePath = Boolean(options?.filePath && options.filePath.trim().length > 0);
    const hasFileBuffer = Boolean(options?.fileBuffer && options.fileBuffer.length > 0);
    if (!options || (!hasFilePath && !hasFileBuffer)) {
      throw new Error("RunPod transcription requires filePath or fileBuffer.");
    }

    const mimeType = (options.mimeType || 'audio/mp3').trim();
    if (!mimeType.toLowerCase().startsWith('audio/')) {
      throw new Error(`Refusing to submit non-audio media ("${mimeType}") to RunPod transcription provider.`);
    }

    const apiKey = this.apiKey;
    const endpointUrl = this.endpointUrl;
    const timeoutMs = this.timeoutMs;
    const maxRetries = this.maxRetries;
    const maxAttempts = 1 + maxRetries;

    const correlationJobId = `runpod_${crypto.randomUUID()}`;
    const startTime = Date.now();

    let lastError: Error = new Error("Transcription failed. Please try again.");

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (options.signal?.aborted) {
        const abortErr = new Error("Transcription request cancelled by client.");
        abortErr.name = 'AbortError';
        throw abortErr;
      }

      console.log(`[RunPod] job=${correlationJobId} attempt=${attempt}/${maxAttempts} started`);

      const formData = new FormData();
      const fileName = options.fileName || 'audio_16k.mp3';

      const blob = await resolveAudioBlobForUpload(options, mimeType);
      formData.append('media_file', blob, fileName);

      if (options.language) {
        formData.append('language', options.language);
      }
      if (options.profile) {
        formData.append('profile', options.profile);
      }

      let response: Response | null = null;
      let isTransient = false;
      const { signal: combinedSignal, cleanup: cleanupSignal } = combineTimeoutAndCallerSignal(
        timeoutMs,
        options.signal
      );

      try {
        response = await fetch(endpointUrl, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${apiKey}`,
          },
          body: formData,
          signal: combinedSignal,
        });
      } catch (err: any) {
        if (options.signal?.aborted) {
          const abortErr = new Error("Transcription request cancelled by client.");
          abortErr.name = 'AbortError';
          throw abortErr;
        }

        const isTimeout = err.name === 'AbortError' || err.name === 'TimeoutError' || String(err.message).toLowerCase().includes('timeout');
        
        if (isTimeout) {
          lastError = new Error("Transcription service timed out. Please try again.");
          isTransient = false; // Non-retryable error: fail fast on single attempt to prevent 6-minute cascade
          console.warn(`[RunPod] job=${correlationJobId} attempt=${attempt} timed out after ${timeoutMs}ms (no retry)`);
          throw lastError;
        } else {
          lastError = new Error("Unable to reach the transcription service. Please try again.");
          isTransient = true;
          console.warn(`[RunPod] job=${correlationJobId} attempt=${attempt} network error: ${err.message || 'Connection failed'}`);
        }
      } finally {
        cleanupSignal();
      }

      if (response) {
        if (response.ok) {
          try {
            const data = await response.json();
            const validatedResult = this.validateAndNormalizeResponse(data);

            const durationSec = ((Date.now() - startTime) / 1000).toFixed(1);
            console.log(`[RunPod] job=${correlationJobId} completed duration=${durationSec}s`);

            return {
              jobId: correlationJobId,
              status: 'COMPLETED',
              result: validatedResult,
            };
          } catch (jsonErr: any) {
            console.warn(`[RunPod] job=${correlationJobId} attempt=${attempt} JSON validation error: ${jsonErr.message}`);
            throw new Error("Invalid response format received from transcription service.");
          }
        }

        // Handle Non-200 Status Codes cleanly (never dump raw HTML or secrets)
        const status = response.status;
        console.warn(`[RunPod] job=${correlationJobId} attempt=${attempt} HTTP status=${status}`);

        if (status === 401) {
          throw new Error("Transcription service authentication failed.");
        }
        if (status === 403) {
          throw new Error("Transcription service access was denied.");
        }
        if (status === 413) {
          throw new Error("The selected media file is too large.");
        }
        if (status === 429) {
          throw new Error("Transcription service is temporarily rate limited. Please try again shortly.");
        }
        if (status === 400) {
          throw new Error("Invalid transcription request. Please check the media file format.");
        }

        // Transient Server Errors (502, 503, 504) -> retry candidate
        if (status === 502 || status === 503 || status === 504) {
          lastError = new Error("Transcription service is temporarily unavailable. Please try again.");
          isTransient = true;
        } else {
          throw new Error(`Transcription service error (HTTP ${status}). Please try again.`);
        }
      }

      // Backoff delay for transient gateway/server errors (5s after attempt 1, 10s after attempt 2)
      if (isTransient && attempt < maxAttempts) {
        const delayMs = attempt === 1 ? 5000 : 10000;
        console.log(`[RunPod] job=${correlationJobId} retrying attempt=${attempt + 1}/${maxAttempts} in ${delayMs}ms...`);
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }

    throw lastError;
  }

  /**
   * Deep Response Validation
   */
  private validateAndNormalizeResponse(data: any): TranscriptResult {
    if (!data || typeof data !== 'object') {
      throw new Error("Response payload is not a valid JSON object");
    }

    const text = typeof data.text === 'string' ? data.text : '';
    if (typeof data.text !== 'string') {
      throw new Error("Missing or invalid 'text' field in transcription response");
    }

    if (!Array.isArray(data.segments)) {
      throw new Error("Missing or invalid 'segments' array in transcription response");
    }

    const segments: Segment[] = data.segments.map((seg: any, idx: number) => {
      if (!seg || typeof seg !== 'object') {
        throw new Error(`Segment at index ${idx} is not an object`);
      }

      const start = Number(seg.start);
      const end = Number(seg.end);
      const segText = String(seg.text || '').trim();

      if (isNaN(start) || isNaN(end)) {
        throw new Error(`Segment at index ${idx} has invalid start/end timestamps`);
      }

      const words: TranscriptWord[] = Array.isArray(seg.words)
        ? seg.words.map((w: any, wIdx: number) => {
            if (!w || typeof w !== 'object') {
              throw new Error(`Word at segment ${idx}, index ${wIdx} is not an object`);
            }
            const wStart = Number(w.start);
            const wEnd = Number(w.end);
            if (isNaN(wStart) || isNaN(wEnd)) {
              throw new Error(`Word at segment ${idx}, index ${wIdx} has invalid timestamps`);
            }
            return {
              word: String(w.word || ''),
              start: wStart,
              end: wEnd,
              probability: typeof w.probability === 'number' ? w.probability : undefined,
            };
          })
        : [];

      return {
        start,
        end,
        text: segText,
        ...(words.length > 0 ? { words } : {}),
      };
    });

    return {
      text,
      segments,
      metadata: {
        language: data.language ? String(data.language) : undefined,
        duration: typeof data.duration === 'number' ? data.duration : undefined,
        processingTime: typeof data.processing_time === 'number' ? data.processing_time : undefined,
        provider: data.provider ? String(data.provider) : 'runpod-faster-whisper',
        model: data.model ? String(data.model) : 'large-v3-turbo',
        profile: data.profile ? String(data.profile) : undefined,
        device: data.device ? String(data.device) : undefined,
      },
    };
  }

  async getJobStatus(_jobId: string): Promise<JobStatusResult> {
    throw new Error("RunPod is a synchronous provider; status polling is not supported.");
  }

  async getJobResult(_jobId: string): Promise<TranscriptResult> {
    throw new Error("RunPod is a synchronous provider; status polling is not supported.");
  }
}
