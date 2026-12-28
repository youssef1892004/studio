import fs from "fs";
import os from "os";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { createTranscriptProvider } from "@/server/transcription/TranscriptProviderFactory";
import { AssemblyAIProvider } from "@/server/transcription/AssemblyAIProvider";
import {
  extractAudioFileForProTranscription,
  extractAudioFromUrlForProTranscription,
} from "@/server/transcription/AudioExtractor";
import {
  readBoundedTranscriptJsonBody,
  acquireSyncTranscriptionCapacity,
  isDiskNoSpaceError,
  redactPresignedUrls,
} from "@/server/transcription/transcription-safety";
import { MediaClassifier } from "@/lib/media/MediaClassifier";
import { getUserId } from "@/lib/server-auth";
import { verifyProjectOwnership } from "@/lib/project-auth";
import {
  WASABI_ENDPOINT,
  getDefaultS3BucketName,
  isS3StorageConfigured,
  headS3Object,
  parseS3Reference,
  streamS3ObjectToFile,
  createPresignedGetObjectUrl,
} from "@/lib/s3-server";
import {
  MAX_AUDIO_SIZE,
  MAX_VIDEO_SIZE,
  MAX_CONTROL_JSON_BYTES,
} from "@/server/storage/direct-upload.service";
import {
  readCompletedUploadRecordBySessionId,
  readProjectAssetRowById,
} from "@/server/storage/upload-completion-lease";
import { readProjectBlocksRawSql } from "@/server/creation-chat/creation-jobs-db";
import { calculateTranscriptionCredits } from "@/server/credits/credits.pricing";
import { reserveCredits, settleCredits, releaseCredits } from "@/server/credits/credits.service";
import {
  checkAndReserveTranscription,
  completeTranscription,
  rollbackTranscription,
} from "@/server/limits/user-limits.service";
import type { ProjectAssetRegistryEntry } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 300;

const STAGING_NAMESPACE = "studio-uploads/_staging/";
const ASYNC_PRESIGNED_GET_TTL_SECONDS = Math.min(
  1800,
  Math.max(300, Number(process.env.TRANSCRIPTION_ASYNC_URL_TTL_SECONDS || "900") || 900)
);

interface ResolvedTranscriptionSource {
  key: string;
  bucket: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  mediaKind: "audio" | "video";
  effectiveProjectId: string | null;
  assetId: string | null;
  s3Url: string;
  canonicalUrl: string;
  proxyUrl: string;
  projectBlocks: any | null;
}

function sanitizeAsciiScope(raw: string, fallback: string): string {
  const cleaned = (raw || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  return cleaned || fallback;
}

function sanitizeTempExtension(fileName: string, mediaKind: "audio" | "video"): string {
  const rawExt = path.extname(fileName || "").toLowerCase().replace(/[^.a-z0-9]/g, "");
  if (rawExt && rawExt.startsWith(".") && rawExt.length >= 2 && rawExt.length <= 10) {
    return rawExt;
  }
  return mediaKind === "audio" ? ".mp3" : ".mp4";
}

function inferMimeFromName(fileName: string): string {
  const ext = path.extname(fileName || "").toLowerCase();
  switch (ext) {
    case ".mp4":
      return "video/mp4";
    case ".webm":
      return "video/webm";
    case ".mov":
      return "video/quicktime";
    case ".mp3":
      return "audio/mpeg";
    case ".wav":
      return "audio/wav";
    case ".m4a":
      return "audio/mp4";
    case ".ogg":
      return "audio/ogg";
    case ".aac":
      return "audio/aac";
    case ".flac":
      return "audio/flac";
    case ".opus":
      return "audio/opus";
    default:
      return "application/octet-stream";
  }
}

function collectProjectTimelineItems(blocks: any): any[] {
  if (!blocks) return [];
  if (Array.isArray(blocks)) return blocks;
  const collected: any[] = [];
  if (Array.isArray(blocks.items)) {
    collected.push(...blocks.items);
  }
  if (Array.isArray(blocks.layers)) {
    for (const layer of blocks.layers) {
      if (Array.isArray(layer?.clips)) {
        collected.push(...layer.clips);
      }
    }
  }
  return collected;
}

/**
 * Resolves the target Wasabi object strictly from trusted server-side records:
 *   1. Completed Direct-to-Wasabi upload session (`upload_complete_v1:<uploadSessionId>`), OR
 *   2. Ownership-verified project asset records (`projectAssetRegistry`, `"Voice_Studio"."Asset"`, or persisted project blocks).
 * Never accepts or trusts client-supplied S3 URLs or object keys.
 */
async function resolveTrustedTranscriptionSource(params: {
  req: NextRequest;
  userId: string;
  uploadSessionId?: string;
  requestedProjectId?: string | null;
  assetId?: string;
  contentHash?: string;
}): Promise<
  | { ok: true; source: ResolvedTranscriptionSource }
  | { ok: false; status: number; body: Record<string, any> }
> {
  const { req, userId, uploadSessionId, assetId, contentHash } = params;
  const defaultBucket = getDefaultS3BucketName();
  if (!isS3StorageConfigured() || !defaultBucket) {
    return {
      ok: false,
      status: 500,
      body: { error: "Server storage configuration is unavailable." },
    };
  }

  const normalizedRequestedPid =
    params.requestedProjectId && params.requestedProjectId !== "temp"
      ? params.requestedProjectId.trim()
      : null;

  let effectiveProjectId: string | null = normalizedRequestedPid;
  let verifiedProjectOwnership = false;

  if (effectiveProjectId) {
    const access = await verifyProjectOwnership(req, effectiveProjectId);
    if (!access.authorized) {
      return {
        ok: false,
        status: access.status,
        body: { error: access.error },
      };
    }
    verifiedProjectOwnership = true;
  }

  let resolvedKey = "";
  let resolvedBucket = defaultBucket;
  let resolvedFileName = "";
  let resolvedMimeType = "";
  let resolvedAssetId: string | null = assetId ? assetId.trim() : null;
  let resolvedFromProjectAssetTable = false;
  let projectBlocks: any | null = null;

  // Path A: Authoritative completed Direct-to-Wasabi upload session record
  if (uploadSessionId && uploadSessionId.trim()) {
    const sessionRecord = await readCompletedUploadRecordBySessionId(uploadSessionId.trim());
    if (sessionRecord) {
      if (!sessionRecord.userId || sessionRecord.userId.toLowerCase() !== userId.toLowerCase()) {
        return {
          ok: false,
          status: 403,
          body: { error: "Forbidden: Upload session belongs to a different user." },
        };
      }

      if (sessionRecord.projectId) {
        if (effectiveProjectId && effectiveProjectId !== sessionRecord.projectId) {
          return {
            ok: false,
            status: 403,
            body: { error: "Forbidden: Upload session belongs to a different project." },
          };
        }
        if (!verifiedProjectOwnership) {
          const sessionProjAccess = await verifyProjectOwnership(req, sessionRecord.projectId);
          if (!sessionProjAccess.authorized) {
            return {
              ok: false,
              status: sessionProjAccess.status,
              body: { error: sessionProjAccess.error },
            };
          }
          effectiveProjectId = sessionRecord.projectId;
          verifiedProjectOwnership = true;
        }
      }

      const resp = sessionRecord.responseBody;
      if (resp) {
        const assetPayload = resp.asset && typeof resp.asset === "object" ? resp.asset : resp;
        if (typeof assetPayload.key === "string" && assetPayload.key.trim()) {
          resolvedKey = assetPayload.key.trim();
        } else if (typeof assetPayload.url === "string") {
          const parsed = parseS3Reference(assetPayload.url);
          if (parsed?.key) {
            resolvedKey = parsed.key;
            if (parsed.bucket) resolvedBucket = parsed.bucket;
          }
        } else if (typeof resp.persistentAudioUrl === "string") {
          const parsed = parseS3Reference(resp.persistentAudioUrl);
          if (parsed?.key) {
            resolvedKey = parsed.key;
            if (parsed.bucket) resolvedBucket = parsed.bucket;
          }
        }

        if (typeof assetPayload.bucket === "string" && assetPayload.bucket.trim()) {
          resolvedBucket = assetPayload.bucket.trim();
        }
        if (typeof assetPayload.name === "string" && assetPayload.name.trim()) {
          resolvedFileName = assetPayload.name.trim();
        }
        if (typeof assetPayload.type === "string" && assetPayload.type.trim()) {
          resolvedMimeType = assetPayload.type.trim();
        }
        if (typeof assetPayload.id === "string" && assetPayload.id.trim()) {
          resolvedAssetId = assetPayload.id.trim();
        }
      }
    } else if (!effectiveProjectId || (!assetId && !contentHash)) {
      return {
        ok: false,
        status: 404,
        body: {
          error: "UPLOAD_SESSION_NOT_FOUND",
          message: "Completed upload session was not found. Please upload the media file first.",
        },
      };
    }
  }

  // Load project blocks when project-scoped (used for Path B lookup AND transcript cache check)
  if (effectiveProjectId && verifiedProjectOwnership) {
    try {
      projectBlocks = await readProjectBlocksRawSql(effectiveProjectId);
    } catch {
      projectBlocks = null;
    }
  }

  // Path B: Authoritative project-scoped asset lookup (deduplicated uploads or Project Library selection)
  if (!resolvedKey && effectiveProjectId && verifiedProjectOwnership && (assetId || contentHash)) {
    const cleanHash = typeof contentHash === "string" ? contentHash.trim().toLowerCase() : "";
    const cleanAssetId = typeof assetId === "string" ? assetId.trim() : "";

    const registry: Record<string, ProjectAssetRegistryEntry> | undefined =
      projectBlocks?.aiMetadata?.projectAssetRegistry;

    if (registry && typeof registry === "object") {
      let matchedEntry: ProjectAssetRegistryEntry | undefined = cleanHash
        ? registry[cleanHash]
        : undefined;

      if (!matchedEntry) {
        for (const [hashKey, entry] of Object.entries(registry)) {
          if (!entry || typeof entry !== "object") continue;
          if (
            (cleanAssetId && entry.assetId === cleanAssetId) ||
            (cleanHash && (hashKey.toLowerCase() === cleanHash || entry.contentHash?.toLowerCase() === cleanHash))
          ) {
            matchedEntry = entry;
            break;
          }
        }
      }

      if (matchedEntry) {
        if (matchedEntry.key && !matchedEntry.key.startsWith(STAGING_NAMESPACE)) {
          resolvedKey = matchedEntry.key;
        } else if (matchedEntry.url) {
          const parsed = parseS3Reference(matchedEntry.url);
          if (parsed?.key) {
            resolvedKey = parsed.key;
            if (parsed.bucket) resolvedBucket = parsed.bucket;
          }
        }
        resolvedFileName = matchedEntry.name || resolvedFileName;
        resolvedMimeType = matchedEntry.mimeType || resolvedMimeType;
        resolvedAssetId = matchedEntry.assetId || resolvedAssetId;
      }
    }

    if (!resolvedKey && cleanAssetId) {
      const assetRow = await readProjectAssetRowById(effectiveProjectId, cleanAssetId);
      if (assetRow) {
        const rawUrl = assetRow.videoUrls[0] || assetRow.voiceUrls[0] || "";
        if (rawUrl) {
          const parsed = parseS3Reference(rawUrl);
          if (parsed?.key) {
            resolvedKey = parsed.key;
            if (parsed.bucket) resolvedBucket = parsed.bucket;
            resolvedFromProjectAssetTable = true;
            resolvedFileName = resolvedFileName || path.posix.basename(parsed.key);
            resolvedMimeType =
              resolvedMimeType ||
              (assetRow.videoUrls.length > 0 ? "video/mp4" : "audio/mpeg");
          }
        }
      }
    }

    if (!resolvedKey && cleanAssetId && projectBlocks) {
      const candidates: any[] = [
        ...(Array.isArray(projectBlocks.assets) ? projectBlocks.assets : []),
        ...collectProjectTimelineItems(projectBlocks),
      ];
      const matchedItem = candidates.find(
        (item) => item && (item.id === cleanAssetId || item.assetId === cleanAssetId) && typeof item.url === "string"
      );
      if (matchedItem?.url) {
        const parsed = parseS3Reference(matchedItem.url);
        if (parsed?.key) {
          resolvedKey = parsed.key;
          if (parsed.bucket) resolvedBucket = parsed.bucket;
          resolvedFromProjectAssetTable = true;
          resolvedFileName = resolvedFileName || matchedItem.name || path.posix.basename(parsed.key);
          resolvedMimeType = resolvedMimeType || matchedItem.type || "";
        }
      }
    }
  }

  if (!resolvedKey) {
    return {
      ok: false,
      status: 404,
      body: {
        error: "VERIFIED_ASSET_NOT_FOUND",
        message: "Unable to resolve a verified Wasabi media asset for transcription.",
      },
    };
  }

  const cleanKey = decodeURIComponent(resolvedKey).replace(/^\/+/, "");
  if (
    !cleanKey ||
    cleanKey.includes("..") ||
    cleanKey.startsWith(STAGING_NAMESPACE) ||
    resolvedBucket !== defaultBucket
  ) {
    return {
      ok: false,
      status: 403,
      body: { error: "Forbidden: Invalid or unpromoted storage key." },
    };
  }

  // Enforce strict namespace confinement
  if (effectiveProjectId) {
    const safeProj = sanitizeAsciiScope(effectiveProjectId, "project");
    const matchesProjectScope =
      cleanKey.startsWith(`studio-uploads/${safeProj}/`) ||
      cleanKey.startsWith(`studio-audio/${safeProj}/`) ||
      (resolvedFromProjectAssetTable &&
        (cleanKey.startsWith("studio-uploads/") || cleanKey.startsWith("studio-audio/")));
    if (!matchesProjectScope) {
      return {
        ok: false,
        status: 403,
        body: { error: "Forbidden: Storage key does not match authorized project namespace." },
      };
    }
  } else {
    const safeUser = sanitizeAsciiScope(userId, "user");
    if (!cleanKey.startsWith(`studio-uploads/temp/${safeUser}/`)) {
      return {
        ok: false,
        status: 403,
        body: { error: "Forbidden: Temporary storage key does not match authenticated user namespace." },
      };
    }
  }

  // Verify live object metadata & size in Wasabi BEFORE reserving credits or quota
  const head = await headS3Object(cleanKey, resolvedBucket);
  if (!head.exists || typeof head.contentLength !== "number" || head.contentLength <= 0) {
    return {
      ok: false,
      status: 404,
      body: {
        error: "SOURCE_OBJECT_NOT_FOUND",
        message: "Uploaded media object was not found in Wasabi storage.",
      },
    };
  }

  const effectiveFileName = resolvedFileName || path.posix.basename(cleanKey) || "media.mp4";
  const rawHeadMime = (head.contentType || "").split(";")[0].trim().toLowerCase();
  const effectiveMime =
    resolvedMimeType ||
    (rawHeadMime && rawHeadMime !== "application/octet-stream" && rawHeadMime !== "binary/octet-stream"
      ? rawHeadMime
      : inferMimeFromName(effectiveFileName));

  const classification = MediaClassifier.classify({ type: effectiveMime, url: effectiveFileName });
  const isVideo = classification.type === "video" || effectiveMime.toLowerCase().startsWith("video/");
  const isAudio = classification.type === "audio" || effectiveMime.toLowerCase().startsWith("audio/");

  if (!isVideo && !isAudio) {
    return {
      ok: false,
      status: 415,
      body: { error: `Unsupported file type: ${effectiveMime || effectiveFileName}` },
    };
  }

  const mediaKind: "audio" | "video" = isAudio && !isVideo ? "audio" : "video";
  const maxAllowedBytes = mediaKind === "audio" ? MAX_AUDIO_SIZE : MAX_VIDEO_SIZE;

  if (head.contentLength > maxAllowedBytes) {
    return {
      ok: false,
      status: 413,
      body: {
        error: "MEDIA_FILE_TOO_LARGE",
        message: `Media file exceeds maximum allowed ${mediaKind} size (${Math.round(maxAllowedBytes / (1024 * 1024))}MB).`,
      },
    };
  }

  const s3Url = `${WASABI_ENDPOINT}/${resolvedBucket}/${cleanKey}`;
  const canonicalUrl = mediaKind === "audio" ? `/api/audio?key=${cleanKey}` : s3Url;
  const proxyUrl = `/api/asset-proxy?url=${encodeURIComponent(s3Url)}`;

  return {
    ok: true,
    source: {
      key: cleanKey,
      bucket: resolvedBucket,
      fileName: effectiveFileName,
      mimeType: effectiveMime,
      sizeBytes: head.contentLength,
      mediaKind,
      effectiveProjectId,
      assetId: resolvedAssetId,
      s3Url,
      canonicalUrl,
      proxyUrl,
      projectBlocks,
    },
  };
}

// GET /api/transcript - health check
export async function GET() {
  return NextResponse.json({ status: "ok", message: "Cloud transcription ready" });
}

// POST /api/transcript - Memory-safe transcription from verified Direct-to-Wasabi assets
export async function POST(req: NextRequest) {
  // Fast header rejection for multipart/binary uploads and declared oversized Content-Length
  const contentType = (req.headers.get("content-type") || "").toLowerCase();
  const declaredLength = Number(req.headers.get("content-length") || "0");
  if (
    contentType.includes("multipart/") ||
    contentType.includes("application/octet-stream") ||
    contentType.startsWith("video/") ||
    contentType.startsWith("audio/") ||
    (Number.isFinite(declaredLength) && declaredLength > MAX_CONTROL_JSON_BYTES)
  ) {
    return NextResponse.json(
      {
        error: "DIRECT_UPLOAD_REQUIRED",
        code: "DIRECT_UPLOAD_REQUIRED",
        message:
          "Direct-to-Wasabi upload is required before calling /api/transcript. Multipart and large binary uploads to /api/transcript are disabled to protect container memory.",
      },
      { status: 413 }
    );
  }

  const userId = getUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized: Authentication required" }, { status: 401 });
  }

  // Genuine bounded streaming reader: enforces 64KB limit even when Content-Length is omitted or chunked
  const parsedBody = await readBoundedTranscriptJsonBody(req, MAX_CONTROL_JSON_BYTES);
  if (!parsedBody.ok) {
    return NextResponse.json(parsedBody.body, { status: parsedBody.status });
  }
  const body = parsedBody.data;

  const uploadSessionId = typeof body.uploadSessionId === "string" ? body.uploadSessionId.trim() : "";
  const requestedProjectId = typeof body.projectId === "string" ? body.projectId.trim() : null;
  const assetId = typeof body.assetId === "string" ? body.assetId.trim() : "";
  const contentHash = typeof body.contentHash === "string" ? body.contentHash.trim() : "";

  if (!uploadSessionId && (!requestedProjectId || requestedProjectId === "temp" || (!assetId && !contentHash))) {
    return NextResponse.json(
      {
        error: "MISSING_VERIFIED_ASSET_REFERENCE",
        message:
          "Transcription requires a server-verified uploadSessionId or an owned projectId with assetId/contentHash.",
      },
      { status: 400 }
    );
  }

  let reservationId: string | undefined = undefined;
  let usageId: string | undefined = undefined;
  let releaseSyncCapacity: (() => void) | undefined = undefined;
  let estimatedCredits = 10; // Minimum 1 minute (10 credits) initial reservation

  try {
    // 1. Verify ownership, resolve authoritative Wasabi key, and enforce media/size limits BEFORE billing
    const resolved = await resolveTrustedTranscriptionSource({
      req,
      userId,
      uploadSessionId: uploadSessionId || undefined,
      requestedProjectId,
      assetId: assetId || undefined,
      contentHash: contentHash || undefined,
    });

    if (!resolved.ok) {
      return NextResponse.json(resolved.body, { status: resolved.status });
    }

    const source = resolved.source;

    // 2. Project Transcript Cache Check BEFORE reserving credits, quota, or temp disk capacity
    if (source.effectiveProjectId && source.projectBlocks) {
      try {
        const timelineItems = collectProjectTimelineItems(source.projectBlocks);
        const cachedMatch = timelineItems.find(
          (item: any) =>
            item &&
            (item.url === source.s3Url ||
              item.url === source.canonicalUrl ||
              item.url === source.proxyUrl) &&
            item.transcriptStatus === "done" &&
            Array.isArray(item.transcriptSegments) &&
            item.transcriptSegments.length > 0
        );

        if (cachedMatch) {
          console.log(`[Transcript API] Cache hit for verified asset key=${source.key}`);
          return NextResponse.json(
            {
              success: true,
              jobId: `cached_${source.assetId || uploadSessionId || "asset"}`,
              uploadId: source.assetId || uploadSessionId || null,
              url: source.canonicalUrl,
              size: source.sizeBytes,
              duration: cachedMatch.duration || "Unknown",
              fileName: source.fileName,
              fileType: source.mimeType,
              transcript: cachedMatch.transcript || "",
              segments: cachedMatch.transcriptSegments,
            },
            { status: 201 }
          );
        }
      } catch (cacheErr) {
        console.warn("[Transcript API] Cache check skipped:", cacheErr);
      }
    }

    const durationRaw = body.duration ?? body.durationSeconds ?? 0;
    const durationHint = typeof durationRaw === "number" ? durationRaw : parseFloat(String(durationRaw || "0"));
    if (Number.isFinite(durationHint) && durationHint > 0) {
      estimatedCredits = calculateTranscriptionCredits(durationHint);
    }

    const requestedProvider =
      typeof body.provider === "string" && body.provider.trim()
        ? body.provider.trim().toLowerCase()
        : "runpod";
    const language =
      typeof body.language === "string" && body.language.trim() ? body.language.trim() : undefined;
    const profile =
      typeof body.profile === "string" && body.profile.trim() ? body.profile.trim() : undefined;

    const provider = createTranscriptProvider(requestedProvider);
    const isSyncProvider = Boolean(provider.requiresFileBuffer || provider.providerType === "sync");

    // 3. Enforce per-process concurrency limit and minimum free /tmp disk space BEFORE reserving quota or credits.
    //    We use directStream=true because FFmpeg extracts only the compact 64kbps mono MP3 (~4MB for 8 min) straight
    //    from a presigned Wasabi S3 URL instead of writing the entire raw MP4 to container /tmp.
    if (isSyncProvider) {
      const capacity = await acquireSyncTranscriptionCapacity({
        sourceSizeBytes: source.sizeBytes,
        directStream: true,
      });
      if (!capacity.acquired) {
        return NextResponse.json(capacity.body, {
          status: capacity.status,
          headers: { "Retry-After": String(capacity.retryAfterSeconds) },
        });
      }
      releaseSyncCapacity = capacity.release;
    } else if (!(provider instanceof AssemblyAIProvider)) {
      return NextResponse.json(
        {
          error: "UNSUPPORTED_ASYNC_PROVIDER",
          message: "Async presigned media access is restricted to configured trusted transcription providers.",
        },
        { status: 400 }
      );
    }

    // 4. Database-level User Limit Check (Maximum 3 transcriptions per user)
    const limitReservation = await checkAndReserveTranscription(userId, requestedProvider);
    if (!limitReservation.allowed) {
      return NextResponse.json(
        {
          error: "TRANSCRIPTION_LIMIT_REACHED",
          message:
            "لقد استنفذت الحد الأقصى المسموح به للتفريغ الصوتي (3 مرات). يمكنك الترقية أو التواصل مع الدعم.",
          limits: limitReservation,
        },
        { status: 403 }
      );
    }
    usageId = limitReservation.usage_id;

    // 5. Pre-flight Credit Reservation
    const reservation = await reserveCredits(userId, "transcription", estimatedCredits);
    if (!reservation.allowed) {
      if (usageId) {
        await rollbackTranscription(usageId, "CREDITS_LIMIT_REACHED");
        usageId = undefined;
      }
      return NextResponse.json(
        {
          error: "CREDITS_LIMIT_REACHED",
          message: "You don't have enough credits for transcription.",
          usage: reservation.status,
        },
        { status: 429 }
      );
    }
    reservationId = reservation.reservationId;

    const maxAllowedBytes = source.mediaKind === "audio" ? MAX_AUDIO_SIZE : MAX_VIDEO_SIZE;

    // 6. Direct Synchronous Provider Flow (RunPod GPU for Pro mode) — Zero Full-File RAM Buffering
    if (isSyncProvider) {
      let jobTempDir: string | null = null;
      try {
        // Unique private per-job temp directory in OS tmpdir; zero untrusted filenames in paths
        jobTempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "muejam-transcript-"));
        const safeExt = sanitizeTempExtension(source.fileName, source.mediaKind);
        const inputTempPath = path.join(jobTempDir, `source${safeExt}`);
        const outputTempPath = path.join(jobTempDir, "extracted_16k.mp3");

        // 6a. Preferred: stream audio directly from short-lived presigned Wasabi URL (zero full-video write to /tmp!)
        let audioExtraction: Awaited<ReturnType<typeof extractAudioFileForProTranscription>> | null = null;
        try {
          const presignedStreamUrl = await createPresignedGetObjectUrl(
            source.key,
            600,
            source.bucket
          );
          if (presignedStreamUrl) {
            const streamed = await extractAudioFromUrlForProTranscription({
              sourceUrl: presignedStreamUrl,
              outputFilePath: outputTempPath,
              originalFileName: source.fileName,
              mimeType: source.mimeType,
              sourceSizeBytes: source.sizeBytes,
              signal: req.signal,
            });
            if (streamed.status === "extracted" || streamed.status === "no_audio_stream") {
              audioExtraction = streamed;
            }
          }
        } catch (streamErr: any) {
          if (streamErr?.name === "AbortError" || req.signal?.aborted) {
            throw streamErr;
          }
          console.warn(
            "[Transcript] Presigned URL stream extraction skipped, falling back to temp file:",
            redactPresignedUrls(String(streamErr?.message || streamErr))
          );
        }

        // 6b. Fallback: download source object to /tmp and extract locally (only when streaming could not complete)
        if (!audioExtraction) {
          await streamS3ObjectToFile({
            key: source.key,
            bucketName: source.bucket,
            destinationPath: inputTempPath,
            maxBytes: maxAllowedBytes,
            signal: req.signal,
          });

          audioExtraction = await extractAudioFileForProTranscription({
            inputFilePath: inputTempPath,
            outputFilePath: outputTempPath,
            originalFileName: source.fileName,
            mimeType: source.mimeType,
            sourceSizeBytes: source.sizeBytes,
            signal: req.signal,
          });
        }

        const hasValidAudioPayload =
          (audioExtraction.status === "extracted" || audioExtraction.status === "passthrough_audio") &&
          (audioExtraction.isExtracted || audioExtraction.inputKind === "audio") &&
          audioExtraction.extractedSizeBytes > 0 &&
          Boolean(audioExtraction.audioFilePath) &&
          audioExtraction.mimeType.startsWith("audio/");

        if (!hasValidAudioPayload) {
          const failureCode = audioExtraction.errorCode || "AUDIO_EXTRACTION_FAILED";
          if (usageId) {
            await rollbackTranscription(usageId, failureCode);
            usageId = undefined;
          }
          if (reservationId) {
            await releaseCredits(reservationId, failureCode.toLowerCase());
            reservationId = undefined;
          }

          if (failureCode === "NO_AUDIO_STREAM") {
            return NextResponse.json(
              {
                success: false,
                error: "NO_AUDIO_STREAM",
                code: "NO_AUDIO_STREAM",
                message: "ملف الفيديو المرفوع لا يحتوي على مسار صوتي قابل للتفريغ.",
                detail: audioExtraction.errorMessage || "Confirmed missing audio stream in uploaded media.",
              },
              { status: 422 }
            );
          }

          if (failureCode === "FFMPEG_UNAVAILABLE") {
            return NextResponse.json(
              {
                success: false,
                error: "FFMPEG_UNAVAILABLE",
                code: "FFMPEG_UNAVAILABLE",
                message: "تعذر استخراج الصوت من الفيديو لأن أداة معالجة الصوت غير متاحة حالياً على الخادم.",
                detail: audioExtraction.errorMessage || "FFmpeg audio extractor is unavailable on the server.",
              },
              { status: 503 }
            );
          }

          return NextResponse.json(
            {
              success: false,
              error: "AUDIO_EXTRACTION_FAILED",
              code: "AUDIO_EXTRACTION_FAILED",
              message: "فشل استخراج المسار الصوتي من ملف الفيديو قبل إرساله للتفريغ الصوتي.",
              detail: audioExtraction.errorMessage || "Failed to extract audio from uploaded media.",
            },
            { status: 422 }
          );
        }

        console.log(
          `[Transcript API] Submitting file-backed audio (${(audioExtraction.extractedSizeBytes / (1024 * 1024)).toFixed(2)}MB) to ${provider.constructor.name}...`
        );

        let jobRes;
        try {
          jobRes = await provider.submitJob("", "", {
            filePath: audioExtraction.audioFilePath,
            fileName: audioExtraction.fileName,
            mimeType: audioExtraction.mimeType,
            language,
            profile,
            signal: req.signal,
          });
        } catch (jobErr) {
          if (reservationId) {
            await releaseCredits(reservationId, "transcription_job_failed");
            reservationId = undefined;
          }
          throw jobErr;
        }

        const rawDuration = jobRes.result?.metadata?.duration || 0;
        const actualDurationSec =
          typeof rawDuration === "number" ? rawDuration : parseFloat(String(rawDuration)) || 0;
        const finalCredits = calculateTranscriptionCredits(actualDurationSec);

        if (reservationId) {
          await settleCredits(reservationId, finalCredits, {
            durationSeconds: actualDurationSec,
            provider: provider.constructor.name,
            fileName: source.fileName,
          });
          reservationId = undefined;
        }

        if (usageId) {
          await completeTranscription(usageId, actualDurationSec, jobRes.jobId);
          usageId = undefined;
        }

        return NextResponse.json(
          {
            success: true,
            jobId: jobRes.jobId,
            uploadId: null,
            url: source.canonicalUrl,
            size: source.sizeBytes,
            duration: jobRes.result?.metadata?.duration || "Unknown",
            fileName: source.fileName,
            fileType: source.mimeType,
            transcript: jobRes.result?.text || "",
            segments: jobRes.result?.segments || [],
          },
          { status: 201 }
        );
      } finally {
        if (jobTempDir) {
          await fs.promises.rm(jobTempDir, { recursive: true, force: true }).catch(() => {});
        }
      }
    }

    // 7. Asynchronous URL-Based Provider Flow (AssemblyAI) — Short-Lived Presigned Wasabi GET URL, Zero Buffering
    // Never persisted to DB/logs or returned in public API responses.
    const presignedGetUrl = await createPresignedGetObjectUrl(
      source.key,
      ASYNC_PRESIGNED_GET_TTL_SECONDS,
      source.bucket
    );
    const asyncUploadId = source.assetId || uploadSessionId || `wasabi_${Date.now()}`;

    let jobRes;
    try {
      jobRes = await provider.submitJob(presignedGetUrl, asyncUploadId);
    } catch (asyncErr) {
      if (reservationId) {
        await releaseCredits(reservationId, "transcription_async_job_failed");
        reservationId = undefined;
      }
      throw asyncErr;
    }

    const asyncDurationSec = Number.isFinite(durationHint) && durationHint > 0 ? durationHint : 0;

    if (reservationId) {
      const finalCredits = calculateTranscriptionCredits(asyncDurationSec);
      await settleCredits(reservationId, finalCredits, {
        durationSeconds: asyncDurationSec,
        provider: provider.constructor.name,
        fileName: source.fileName,
      });
      reservationId = undefined;
    }

    if (usageId) {
      await completeTranscription(usageId, asyncDurationSec, jobRes.jobId);
      usageId = undefined;
    }

    return NextResponse.json(
      {
        success: true,
        jobId: jobRes.jobId,
        uploadId: jobRes.jobId || asyncUploadId,
        url: source.canonicalUrl,
        size: source.sizeBytes,
        duration: asyncDurationSec > 0 ? asyncDurationSec : "Unknown",
        fileName: source.fileName,
        fileType: source.mimeType,
        transcript: null,
        segments: [],
      },
      { status: 201 }
    );
  } catch (err: any) {
    const isClientAbort = err?.name === "AbortError" || req.signal?.aborted;
    const isDiskFull = isDiskNoSpaceError(err);
    const safeErrMessage = redactPresignedUrls(String(err?.message || "transcription_failed"));

    if (usageId) {
      await rollbackTranscription(
        usageId,
        isClientAbort
          ? "transcription_cancelled"
          : isDiskFull
            ? "TEMP_STORAGE_FULL"
            : safeErrMessage
      );
      usageId = undefined;
    }
    if (reservationId) {
      await releaseCredits(
        reservationId,
        isClientAbort
          ? "transcription_cancelled"
          : isDiskFull
            ? "temp_storage_full"
            : "transcription_failed"
      );
      reservationId = undefined;
    }
    if (isClientAbort) {
      return NextResponse.json({ error: "Transcription cancelled by client." }, { status: 499 });
    }
    if (isDiskFull) {
      return NextResponse.json(
        {
          success: false,
          error: "TEMP_STORAGE_FULL",
          code: "TEMP_STORAGE_FULL",
          retryable: true,
          message: "نفدت المساحة المؤقتة على الخادم أثناء المعالجة. يرجى المحاولة بعد قليل.",
        },
        { status: 503, headers: { "Retry-After": "30" } }
      );
    }
    console.error("[Transcript API] Error:", safeErrMessage);
    return NextResponse.json(
      { error: "Transcription service error", detail: safeErrMessage },
      { status: 500 }
    );
  } finally {
    releaseSyncCapacity?.();
  }
}
