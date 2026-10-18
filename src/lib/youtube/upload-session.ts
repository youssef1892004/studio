import { encryptToken, decryptToken, CryptoDecryptionError } from './token-crypto';
import { validateUploadDestination } from './youtube-client-uploader';
import { updatePublishJob } from './youtube-db';

export interface UploadSessionPayload {
  jobId: string;
  userId: string;
  channelId: string;
  uploadUrl: string;
  totalBytes: number;
  createdAt: number;
  expiresAt: number;
}

export class UploadSessionError extends Error {
  public statusCode: number;
  public errorCode: string;

  constructor(message: string, statusCode = 400, errorCode = 'INVALID_SESSION') {
    super(message);
    this.name = 'UploadSessionError';
    this.statusCode = statusCode;
    this.errorCode = errorCode;
  }
}

// Session expires after 24 hours (Google's resumable session TTL)
export const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Creates a tamper-proof AES-256-GCM encrypted session token containing
 * the Google resumable upload URL and associated job metadata.
 */
export function createUploadSessionToken(data: {
  jobId: string;
  userId: string;
  channelId: string;
  uploadUrl: string;
  totalBytes: number;
  keyOverride?: Buffer | string;
}): string {
  if (!validateUploadDestination(data.uploadUrl)) {
    throw new UploadSessionError('Invalid upload destination URL.', 400, 'INVALID_DESTINATION');
  }

  const now = Date.now();
  const payload: UploadSessionPayload = {
    jobId: data.jobId,
    userId: data.userId,
    channelId: data.channelId,
    uploadUrl: data.uploadUrl,
    totalBytes: data.totalBytes,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  };

  return encryptToken(JSON.stringify(payload), data.keyOverride);
}

/**
 * Decrypts and validates an upload session token, enforcing user ownership,
 * expiration, and strict SSRF destination constraints.
 */
export function parseAndValidateUploadSessionToken(
  token: string,
  expectedUserId: string,
  keyOverride?: Buffer | string
): UploadSessionPayload {
  if (!token || typeof token !== 'string') {
    throw new UploadSessionError('Missing upload session token.', 400, 'MISSING_SESSION_TOKEN');
  }

  let rawJson: string;
  try {
    rawJson = decryptToken(token, keyOverride);
  } catch (err: any) {
    throw new UploadSessionError(
      'Upload session token is invalid or corrupted.',
      400,
      'INVALID_SESSION_TOKEN'
    );
  }

  let payload: UploadSessionPayload;
  try {
    payload = JSON.parse(rawJson);
  } catch {
    throw new UploadSessionError('Malformed upload session payload.', 400, 'MALFORMED_SESSION');
  }

  if (payload.userId !== expectedUserId) {
    throw new UploadSessionError(
      'Session token does not belong to the authenticated user.',
      403,
      'FORBIDDEN_SESSION'
    );
  }

  if (Date.now() > payload.expiresAt) {
    throw new UploadSessionError(
      'Upload session token has expired. Please initiate a new upload.',
      410,
      'SESSION_EXPIRED'
    );
  }

  if (!validateUploadDestination(payload.uploadUrl)) {
    throw new UploadSessionError(
      'Session destination is not an approved Google upload endpoint.',
      400,
      'UNAUTHORIZED_DESTINATION'
    );
  }

  return payload;
}

export interface ChunkForwardResult {
  status: 'incomplete' | 'completed' | 'quota_exceeded' | 'expired' | 'error';
  httpStatus: number;
  rangeHeader?: string;
  nextOffset?: number;
  youtubeVideoId?: string;
  videoUrl?: string;
  response?: any;
  error?: string;
}

/**
 * Parses the byte range from Google's Range header (e.g. "bytes=0-5242879")
 * and returns the next starting byte offset.
 */
export function parseNextByteFromRange(rangeHeader?: string | null): number | null {
  if (!rangeHeader) return null;
  const match = rangeHeader.match(/bytes=0-(\d+)/);
  if (match) {
    return parseInt(match[1], 10) + 1;
  }
  return null;
}

/**
 * Forwards a single chunk from Next.js server to Google's resumable session URL.
 * Preserves 256 KiB alignment and content-range headers.
 * Does not buffer entire video — handles only the current chunk.
 */
export async function forwardChunkToGoogle(
  uploadUrl: string,
  contentRange: string,
  chunkBuffer: Buffer | Uint8Array,
  options?: {
    jobId?: string;
    userId?: string;
    totalBytes?: number;
  }
): Promise<ChunkForwardResult> {
  if (!validateUploadDestination(uploadUrl)) {
    throw new UploadSessionError('Invalid upload destination URL.', 400, 'INVALID_DESTINATION');
  }

  try {
    const res = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': 'video/mp4',
        'Content-Range': contentRange,
      },
      body: chunkBuffer as any,
    });

    // 1. Incomplete chunk uploaded (308 Resume Incomplete)
    if (res.status === 308) {
      const rangeHeader = res.headers.get('Range') || res.headers.get('range') || undefined;
      const nextOffset = parseNextByteFromRange(rangeHeader);

      // Asynchronously update job progress if totalBytes is known
      if (options?.jobId && options?.userId && options?.totalBytes && nextOffset !== null) {
        const percentage = Math.min(99, Math.round((nextOffset / options.totalBytes) * 100));
        updatePublishJob(options.jobId, options.userId, {
          uploadProgress: percentage,
        }).catch((err) => console.warn('[UploadSession] Progress update error:', err.message));
      }

      return {
        status: 'incomplete',
        httpStatus: 308,
        rangeHeader,
        nextOffset: nextOffset ?? undefined,
      };
    }

    // 2. Upload completed (200 OK or 201 Created)
    if (res.status === 200 || res.status === 201) {
      const data = await res.json().catch(() => ({}));
      const videoId = data.id;

      if (!videoId) {
        return {
          status: 'error',
          httpStatus: 502,
          error: 'Google confirmed upload completion but omitted video ID.',
        };
      }

      if (options?.jobId && options?.userId) {
        await updatePublishJob(options.jobId, options.userId, {
          status: 'published',
          uploadProgress: 100,
          youtubeVideoId: videoId,
          publishedAt: new Date(),
        }).catch((err) => console.warn('[UploadSession] Completion update error:', err.message));
      }

      return {
        status: 'completed',
        httpStatus: 200,
        youtubeVideoId: videoId,
        videoUrl: `https://www.youtube.com/watch?v=${videoId}`,
        response: data,
      };
    }

    // 3. Quota exceeded (403)
    if (res.status === 403) {
      const errData = await res.json().catch(() => ({}));
      const isQuota = errData.error?.errors?.some((e: any) => e.reason === 'quotaExceeded');
      return {
        status: 'quota_exceeded',
        httpStatus: 403,
        error: isQuota
          ? 'YouTube API daily quota limit exceeded.'
          : errData.error?.message || 'YouTube permission denied.',
      };
    }

    // 4. Session expired or not found (404 / 410)
    if (res.status === 404 || res.status === 410) {
      return {
        status: 'expired',
        httpStatus: 410,
        error: 'Upload session has expired on Google servers.',
      };
    }

    // 5. Other error
    const errText = await res.text().catch(() => '');
    return {
      status: 'error',
      httpStatus: res.status,
      error: `Google upload server responded with HTTP ${res.status}: ${errText.substring(0, 200)}`,
    };
  } catch (err: any) {
    return {
      status: 'error',
      httpStatus: 502,
      error: `Network error communicating with Google upload server: ${err.message}`,
    };
  }
}

/**
 * Queries Google's resumable session for the current byte offset when recovering from interruption.
 */
export async function queryGoogleResumableStatus(
  uploadUrl: string,
  totalBytes: number
): Promise<{ nextOffset: number; isCompleted: boolean; youtubeVideoId?: string }> {
  if (!validateUploadDestination(uploadUrl)) {
    throw new UploadSessionError('Invalid upload destination URL.', 400, 'INVALID_DESTINATION');
  }

  const res = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Range': `bytes */${totalBytes}`,
    },
  });

  if (res.status === 308) {
    const rangeHeader = res.headers.get('Range') || res.headers.get('range');
    const nextOffset = parseNextByteFromRange(rangeHeader) ?? 0;
    return { nextOffset, isCompleted: false };
  }

  if (res.status === 200 || res.status === 201) {
    const data = await res.json().catch(() => ({}));
    return {
      nextOffset: totalBytes,
      isCompleted: true,
      youtubeVideoId: data.id,
    };
  }

  throw new UploadSessionError(`Failed to resume upload session (HTTP ${res.status}).`, res.status);
}
