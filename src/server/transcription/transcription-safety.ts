import fs from "fs";
import os from "os";

export const DEFAULT_MAX_TRANSCRIPT_BODY_BYTES = 64 * 1024; // 64 KB
export const DEFAULT_MAX_CONCURRENT_SYNC_TRANSCRIPTIONS = 2;
export const MIN_FREE_DISK_HEADROOM_BYTES = 64 * 1024 * 1024; // 64 MB OS/container safety buffer
export const MIN_ABSOLUTE_FREE_DISK_BYTES = 96 * 1024 * 1024; // 96 MB absolute floor

export type BoundedJsonBodyResult =
  | { ok: true; data: Record<string, any>; bytesRead: number }
  | { ok: false; status: number; body: Record<string, any> };

/**
 * Genuine streaming request-body reader that enforces `maxBytes` (64KB) independently of
 * `Content-Length` (protecting against omitted `Content-Length`, chunked transfer encoding,
 * and oversized JSON bodies) without calling `req.json()` or `req.text()`.
 */
export async function readBoundedTranscriptJsonBody(
  req: Request,
  maxBytes: number = DEFAULT_MAX_TRANSCRIPT_BODY_BYTES
): Promise<BoundedJsonBodyResult> {
  const contentType = (req.headers.get("content-type") || "").toLowerCase();

  if (
    contentType.includes("multipart/") ||
    contentType.includes("application/octet-stream") ||
    contentType.startsWith("video/") ||
    contentType.startsWith("audio/")
  ) {
    return {
      ok: false,
      status: 413,
      body: {
        error: "DIRECT_UPLOAD_REQUIRED",
        code: "DIRECT_UPLOAD_REQUIRED",
        message:
          "Direct-to-Wasabi upload is required before calling /api/transcript. Multipart and binary uploads to /api/transcript are disabled to protect container memory.",
      },
    };
  }

  const rawContentLength = req.headers.get("content-length");
  if (rawContentLength !== null && rawContentLength.trim() !== "") {
    const parsedLength = Number(rawContentLength);
    if (!Number.isFinite(parsedLength) || parsedLength < 0) {
      return {
        ok: false,
        status: 400,
        body: { error: "Invalid Content-Length header." },
      };
    }
    if (parsedLength > maxBytes) {
      return {
        ok: false,
        status: 413,
        body: {
          error: "PAYLOAD_TOO_LARGE",
          code: "PAYLOAD_TOO_LARGE",
          message: `Control request payload exceeds ${Math.round(maxBytes / 1024)}KB limit; upload media via Direct-to-Wasabi first.`,
        },
      };
    }
  }

  if (!req.body) {
    return { ok: true, data: {}, bytesRead: 0 };
  }

  const reader = req.body.getReader();
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel("Request body exceeded maximum 64KB control limit.").catch(() => {});
        return {
          ok: false,
          status: 413,
          body: {
            error: "PAYLOAD_TOO_LARGE",
            code: "PAYLOAD_TOO_LARGE",
            message: `Control request payload exceeds ${Math.round(maxBytes / 1024)}KB limit; upload media via Direct-to-Wasabi first.`,
          },
        };
      }

      chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
    }
  } catch {
    return {
      ok: false,
      status: 400,
      body: { error: "Failed to read request body stream." },
    };
  } finally {
    try {
      reader.releaseLock();
    } catch {}
  }

  if (totalBytes === 0) {
    return { ok: true, data: {}, bytesRead: 0 };
  }

  const rawText = Buffer.concat(chunks, totalBytes).toString("utf8");
  try {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {
        ok: false,
        status: 400,
        body: { error: "JSON request body must be an object." },
      };
    }
    return { ok: true, data: parsed as Record<string, any>, bytesRead: totalBytes };
  } catch {
    return {
      ok: false,
      status: 400,
      body: { error: "Invalid JSON request body." },
    };
  }
}

interface SyncTranscriptionLimiterState {
  activeJobs: number;
  reservedBytes: number;
}

const globalForTranscription = globalThis as unknown as {
  __muejamSyncTranscriptionLimiter?: SyncTranscriptionLimiterState;
};

function getLimiterState(): SyncTranscriptionLimiterState {
  if (!globalForTranscription.__muejamSyncTranscriptionLimiter) {
    globalForTranscription.__muejamSyncTranscriptionLimiter = {
      activeJobs: 0,
      reservedBytes: 0,
    };
  }
  return globalForTranscription.__muejamSyncTranscriptionLimiter;
}

export function getConfiguredMaxConcurrentSyncTranscriptions(): number {
  const raw = Number(process.env.TRANSCRIPTION_MAX_CONCURRENT_JOBS || "");
  if (Number.isFinite(raw) && raw >= 1) {
    return Math.min(4, Math.floor(raw));
  }
  return DEFAULT_MAX_CONCURRENT_SYNC_TRANSCRIPTIONS;
}

export function estimateJobTempDiskFootprintBytes(
  sourceSizeBytes: number,
  options?: { directStream?: boolean }
): number {
  const safeSource = Math.max(0, Math.floor(sourceSizeBytes));
  const estimatedExtractedAudio = Math.min(
    50 * 1024 * 1024,
    Math.max(12 * 1024 * 1024, Math.ceil(safeSource * 0.12))
  );
  // Direct HTTP streaming from presigned Wasabi URL writes ONLY the small 64kbps mono MP3 to /tmp
  if (options?.directStream) {
    return estimatedExtractedAudio;
  }
  return safeSource + estimatedExtractedAudio;
}

export function getSyncTranscriptionLimiterSnapshot(): {
  activeJobs: number;
  reservedBytes: number;
  maxConcurrent: number;
} {
  const state = getLimiterState();
  return {
    activeJobs: state.activeJobs,
    reservedBytes: state.reservedBytes,
    maxConcurrent: getConfiguredMaxConcurrentSyncTranscriptions(),
  };
}

export type SyncCapacityLeaseResult =
  | {
      acquired: true;
      reservedBytes: number;
      availableBytes: number | null;
      release: () => void;
    }
  | {
      acquired: false;
      status: 503;
      retryAfterSeconds: number;
      body: Record<string, any>;
    };

/**
 * Acquires an in-process concurrency slot and verifies sufficient free space on `os.tmpdir()`
 * BEFORE downloading source media or reserving paid transcription credits/quota.
 */
export async function acquireSyncTranscriptionCapacity(params: {
  sourceSizeBytes: number;
  directStream?: boolean;
  tmpDir?: string;
  maxConcurrentOverride?: number;
  headroomBytesOverride?: number;
  statfsImpl?: typeof fs.promises.statfs;
}): Promise<SyncCapacityLeaseResult> {
  const state = getLimiterState();
  const maxConcurrent =
    typeof params.maxConcurrentOverride === "number" && params.maxConcurrentOverride >= 1
      ? Math.floor(params.maxConcurrentOverride)
      : getConfiguredMaxConcurrentSyncTranscriptions();

  if (state.activeJobs >= maxConcurrent) {
    return {
      acquired: false,
      status: 503,
      retryAfterSeconds: 15,
      body: {
        success: false,
        error: "TRANSCRIPTION_CAPACITY_BUSY",
        code: "TRANSCRIPTION_CAPACITY_BUSY",
        retryable: true,
        message: "خدمة التفريغ مشغولة حالياً بمعالجة ملفات أخرى. يرجى المحاولة بعد ثوانٍ.",
      },
    };
  }

  const jobFootprintBytes = estimateJobTempDiskFootprintBytes(params.sourceSizeBytes, {
    directStream: params.directStream,
  });
  const headroomBytes =
    typeof params.headroomBytesOverride === "number" && params.headroomBytesOverride >= 0
      ? Math.floor(params.headroomBytesOverride)
      : MIN_FREE_DISK_HEADROOM_BYTES;

  // Reserve slot and disk footprint synchronously first so concurrent arrivals cannot race past the check
  state.activeJobs += 1;
  state.reservedBytes += jobFootprintBytes;

  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    state.activeJobs = Math.max(0, state.activeJobs - 1);
    state.reservedBytes = Math.max(0, state.reservedBytes - jobFootprintBytes);
  };

  const statfsFn = params.statfsImpl ?? (fs.promises as any).statfs;
  let availableBytes: number | null = null;

  if (typeof statfsFn === "function") {
    try {
      const targetDir = params.tmpDir || os.tmpdir();
      const stats = await statfsFn.call(fs.promises, targetDir);
      const freeBigInt = BigInt(stats.bavail) * BigInt(stats.bsize);
      const requiredBigInt = BigInt(
        Math.max(MIN_ABSOLUTE_FREE_DISK_BYTES, state.reservedBytes + headroomBytes)
      );

      availableBytes =
        freeBigInt > BigInt(Number.MAX_SAFE_INTEGER)
          ? Number.MAX_SAFE_INTEGER
          : Number(freeBigInt);

      if (freeBigInt < requiredBigInt) {
        release();
        return {
          acquired: false,
          status: 503,
          retryAfterSeconds: 30,
          body: {
            success: false,
            error: "TEMP_STORAGE_INSUFFICIENT",
            code: "TEMP_STORAGE_INSUFFICIENT",
            retryable: true,
            message: "مساحة التخزين المؤقت على الخادم غير كافية حالياً. يرجى المحاولة بعد قليل.",
          },
        };
      }
    } catch (err: any) {
      // Non-fatal if an exotic virtual filesystem does not implement statfs (ENOSYS)
      console.warn("[Transcript Capacity] statfs free-space check unavailable:", err?.code || err?.message);
    }
  }

  return {
    acquired: true,
    reservedBytes: jobFootprintBytes,
    availableBytes,
    release,
  };
}

export function isDiskNoSpaceError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = String((err as any).code || "").toUpperCase();
  const msg = String((err as any).message || "");
  return code === "ENOSPC" || /ENOSPC|no space left on device/i.test(msg);
}

/**
 * Redacts query strings containing presigned S3 credentials/signatures (`X-Amz-*`) from log text.
 */
export function redactPresignedUrls(input: string): string {
  if (!input) return input;
  return input.replace(/https?:\/\/[^\s"'<>]+/gi, (matchedUrl) => {
    if (/x-amz-(signature|credential|security-token|algorithm)/i.test(matchedUrl)) {
      const qIdx = matchedUrl.indexOf("?");
      return qIdx >= 0 ? `${matchedUrl.slice(0, qIdx)}?[REDACTED_PRESIGNED_QUERY]` : matchedUrl;
    }
    return matchedUrl;
  });
}
