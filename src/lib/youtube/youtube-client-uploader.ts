/**
 * src/lib/youtube/youtube-client-uploader.ts
 * Resumable Uploader for YouTube Data API v3 (Server-Mediated & Browser Resumable)
 * 
 * Streams MP4 chunks from browser memory through our secure, authenticated
 * server-mediated upload endpoint (/api/youtube/upload-chunk) directly to Google,
 * completely eliminating browser CORS blocks while preserving chunk alignment,
 * progress tracking, resume recovery, and server memory safety.
 */

// Chunk size MUST be a multiple of 256 KiB (262,144 bytes)
// 5 MiB = 5 * 1024 * 1024 = 5,242,880 bytes = 20 * 256 KiB
export const DEFAULT_CHUNK_SIZE_BYTES = 5 * 1024 * 1024;
const MAX_CHUNK_RETRIES = 3;

export interface UploadProgressInfo {
  percentage: number;
  uploadedBytes: number;
  totalBytes: number;
}

export interface DirectUploadOptions {
  uploadUrl?: string;
  uploadChunkUrl?: string;
  sessionToken?: string;
  jobId?: string;
  blob: Blob;
  chunkSize?: number;
  onProgress?: (progress: UploadProgressInfo) => void;
  signal?: AbortSignal;
}

export interface DirectUploadResult {
  youtubeVideoId: string;
  channelTitle?: string;
  response: any;
}

export class DirectUploadError extends Error {
  public code?: string;
  public retryable: boolean;

  constructor(message: string, code?: string, retryable = false) {
    super(message);
    this.name = 'DirectUploadError';
    this.code = code;
    this.retryable = retryable;
  }
}

/**
 * Validates that the resumable upload destination is strictly an official
 * Google/YouTube endpoint or our trusted internal server-mediated chunk endpoint.
 */
export function validateUploadDestination(uploadUrl: string): boolean {
  if (!uploadUrl || typeof uploadUrl !== 'string') return false;

  // Local/Internal server-mediated endpoint
  if (uploadUrl.startsWith('/') && uploadUrl.includes('/api/youtube/upload-chunk')) {
    return true;
  }

  try {
    const parsed = new URL(uploadUrl, 'https://studio.muejam.com');
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;

    // Allow relative internal upload-chunk route on production origin
    if (parsed.pathname.includes('/api/youtube/upload-chunk')) {
      return true;
    }

    // Allow localhost/127.0.0.1 only in test mode for mock integration testing
    if (process.env.NODE_ENV === 'test' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')) {
      return true;
    }

    if (parsed.protocol !== 'https:') return false;

    const allowedHosts = [
      'www.googleapis.com',
      'youtube.googleapis.com',
      'upload.youtube.com',
    ];

    if (!allowedHosts.includes(parsed.hostname)) return false;
    if (!parsed.pathname.startsWith('/upload/youtube/')) return false;

    return true;
  } catch {
    return false;
  }
}

/**
 * Queries the upload endpoint for the current byte offset when a network hiccup occurs.
 */
async function queryResumableStatus(
  targetUrl: string,
  totalBytes: number,
  headers: Record<string, string>
): Promise<number> {
  const res = await fetch(targetUrl, {
    method: 'PUT',
    headers: {
      ...headers,
      'Content-Range': `bytes */${totalBytes}`,
    },
  });

  if (res.status === 308) {
    const rangeHeader = res.headers.get('Range') || res.headers.get('range');
    if (rangeHeader) {
      const match = rangeHeader.match(/bytes=0-(\d+)/);
      if (match) {
        return parseInt(match[1], 10) + 1;
      }
    }

    try {
      const data = await res.json();
      if (typeof data.nextOffset === 'number') {
        return data.nextOffset;
      }
    } catch {}

    return 0;
  }

  if (res.status === 200 || res.status === 201) {
    try {
      const data = await res.json();
      if (data.status === 'incomplete' && typeof data.nextOffset === 'number') {
        return data.nextOffset;
      }
    } catch {}
    // Finished
    return totalBytes;
  }

  throw new DirectUploadError(`Failed to resume upload session (HTTP ${res.status}).`, 'RESUME_FAILED', false);
}

/**
 * Executes resumable chunk upload to the server-mediated endpoint or Google.
 */
export async function uploadVideoDirectToYouTube(
  options: DirectUploadOptions
): Promise<DirectUploadResult> {
  const { blob, onProgress, signal } = options;
  const chunkSize = options.chunkSize || DEFAULT_CHUNK_SIZE_BYTES;

  // Determine target chunk URL (server-mediated /api/youtube/upload-chunk takes precedence)
  const targetUrl =
    options.uploadChunkUrl ||
    (options.uploadUrl?.includes('/api/youtube/upload-chunk')
      ? options.uploadUrl
      : options.sessionToken
      ? '/api/youtube/upload-chunk'
      : options.uploadUrl || '/api/youtube/upload-chunk');

  if (!validateUploadDestination(targetUrl)) {
    throw new DirectUploadError(
      'Target upload session URL is not an approved endpoint.',
      'INVALID_DESTINATION',
      false
    );
  }

  const totalBytes = blob.size;
  if (totalBytes <= 0) {
    throw new DirectUploadError('Cannot upload empty video blob.', 'EMPTY_BLOB', false);
  }

  const extraHeaders: Record<string, string> = {};
  if (options.sessionToken) {
    extraHeaders['x-session-token'] = options.sessionToken;
  }
  if (options.jobId) {
    extraHeaders['x-job-id'] = options.jobId;
  }

  let startByte = 0;

  while (startByte < totalBytes) {
    if (signal?.aborted) {
      throw new DirectUploadError('Upload cancelled by user.', 'UPLOAD_CANCELLED', false);
    }

    const endByte = Math.min(startByte + chunkSize, totalBytes);
    const chunk = blob.slice(startByte, endByte);
    const contentRange = `bytes ${startByte}-${endByte - 1}/${totalBytes}`;

    let chunkUploaded = false;
    let attempt = 0;

    while (!chunkUploaded && attempt < MAX_CHUNK_RETRIES) {
      attempt++;
      if (signal?.aborted) {
        throw new DirectUploadError('Upload cancelled by user.', 'UPLOAD_CANCELLED', false);
      }

      try {
        const response = await fetch(targetUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': 'video/mp4',
            'Content-Range': contentRange,
            ...extraHeaders,
          },
          body: chunk,
          signal,
        });

        // 308 Resume Incomplete is the standard response for non-final chunks
        if (response.status === 308) {
          let nextByte: number | null = null;
          const rangeHeader = response.headers.get('Range') || response.headers.get('range');
          if (rangeHeader) {
            const match = rangeHeader.match(/bytes=0-(\d+)/);
            if (match) {
              nextByte = parseInt(match[1], 10) + 1;
            }
          }

          if (nextByte === null) {
            try {
              const data = await response.json();
              if (typeof data.nextOffset === 'number') {
                nextByte = data.nextOffset;
              }
            } catch {}
          }

          startByte = nextByte ?? endByte;
          chunkUploaded = true;

          const percentage = Math.min(99, Math.round((startByte / totalBytes) * 100));
          onProgress?.({
            percentage,
            uploadedBytes: startByte,
            totalBytes,
          });
          break;
        }

        // 200 OK or 201 Created signifies completion (or incomplete wrapper)
        if (response.status === 200 || response.status === 201) {
          const responseData = await response.json().catch(() => ({}));

          // Check if server-mediated wrapper returned incomplete status as 200
          if (responseData.status === 'incomplete' && typeof responseData.nextOffset === 'number') {
            startByte = responseData.nextOffset;
            chunkUploaded = true;
            const percentage = Math.min(99, Math.round((startByte / totalBytes) * 100));
            onProgress?.({
              percentage,
              uploadedBytes: startByte,
              totalBytes,
            });
            break;
          }

          // Completed
          const videoId = responseData.youtubeVideoId || responseData.id;

          if (!videoId) {
            throw new DirectUploadError(
              'YouTube confirmed upload completion but omitted video ID.',
              'MISSING_VIDEO_ID',
              false
            );
          }

          onProgress?.({
            percentage: 100,
            uploadedBytes: totalBytes,
            totalBytes,
          });

          return {
            youtubeVideoId: videoId,
            channelTitle: responseData.snippet?.channelTitle || responseData.response?.snippet?.channelTitle,
            response: responseData,
          };
        }

        // Check for Quota or Auth errors
        if (response.status === 403) {
          let errorBody: any = {};
          try {
            errorBody = await response.json();
          } catch {}
          const isQuota =
            errorBody.errorCode === 'QUOTA_EXCEEDED' ||
            errorBody.error?.errors?.some((e: any) => e.reason === 'quotaExceeded') ||
            /quota/i.test(errorBody.error || '');

          if (isQuota) {
            throw new DirectUploadError(
              'YouTube API daily quota exceeded. Please try again tomorrow.',
              'QUOTA_EXCEEDED',
              false
            );
          }
          throw new DirectUploadError(
            `YouTube access denied: ${errorBody.error || response.statusText}`,
            'ACCESS_DENIED',
            false
          );
        }

        if (response.status === 404 || response.status === 410) {
          throw new DirectUploadError(
            'Upload session expired or invalid. Please initiate a new upload.',
            'SESSION_EXPIRED',
            false
          );
        }

        // Other HTTP status: attempt session offset reconciliation
        console.warn(`[YouTube Uploader] Chunk response HTTP ${response.status}. Attempting session query...`);
        const remoteOffset = await queryResumableStatus(targetUrl, totalBytes, extraHeaders);
        if (remoteOffset === totalBytes) {
          return {
            youtubeVideoId: 'unknown',
            response: {},
          };
        }
        startByte = remoteOffset;
        chunkUploaded = true;
      } catch (err: any) {
        if (err.name === 'AbortError' || signal?.aborted) {
          throw new DirectUploadError('Upload cancelled by user.', 'UPLOAD_CANCELLED', false);
        }

        if (err instanceof DirectUploadError && !err.retryable) {
          throw err;
        }

        if (attempt >= MAX_CHUNK_RETRIES) {
          throw new DirectUploadError(
            `Failed to upload video chunk after ${MAX_CHUNK_RETRIES} attempts: ${err.message}`,
            'CHUNK_UPLOAD_FAILED',
            true
          );
        }

        // Exponential backoff before retry
        const delayMs = attempt * 1500;
        await new Promise((r) => setTimeout(r, delayMs));

        try {
          const recoveredOffset = await queryResumableStatus(targetUrl, totalBytes, extraHeaders);
          startByte = recoveredOffset;
          break;
        } catch {
          // Continue retry
        }
      }
    }
  }

  throw new DirectUploadError(
    'Upload reached unexpected termination state without video confirmation.',
    'UNKNOWN_OUTCOME',
    false
  );
}
