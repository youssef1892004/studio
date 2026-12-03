import { v4 as uuidv4 } from 'uuid';
import {
    WASABI_ENDPOINT,
    DEFAULT_PRESIGN_EXPIRES_SECONDS,
    getDefaultS3BucketName,
    isS3StorageConfigured,
    headS3Object,
    deleteS3Object,
    copyS3ObjectToFinal,
    computeS3ObjectSha256AndHeader,
    isS3PreconditionError,
    S3PreconditionFailedError,
    parseS3Reference,
    createPresignedPutUploadUrl,
    signDirectUploadSession,
    verifyDirectUploadSession,
    type DirectUploadSessionClaims,
} from '@/lib/s3-server';
import {
    mergeProjectAssetRegistryEntryAtomic,
    readProjectBlocksRawSql,
} from '@/server/creation-chat/creation-jobs-db';
import {
    claimUploadCompletionSession,
    readUploadCompletionSession,
    renewAndVerifyUploadLeaseOwnership,
    finalizeUploadCompletionAtomically,
    failUploadLeaseSession,
} from './upload-completion-lease';
import { findMatchingAnalysis } from '@/lib/creation-chat/asset-dedup';
import type { CreationChatAttachmentRole, ProjectAssetRegistryEntry } from '@/lib/types';

export const ALLOWED_MEDIA_MIME_PREFIXES = ['audio/', 'video/', 'image/'];
export const ALLOWED_REFERENCE_MIMES = new Set([
    'application/pdf',
    'text/plain',
    'text/markdown',
    'text/csv',
    'application/json',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);
export const ALLOWED_REFERENCE_EXTENSIONS = new Set([
    'pdf',
    'txt',
    'md',
    'markdown',
    'csv',
    'json',
    'docx',
    'pptx',
]);

export const MAX_AUDIO_SIZE = 50 * 1024 * 1024;               // 50 MB
export const MAX_IMAGE_SIZE = 25 * 1024 * 1024;               // 25 MB
export const MAX_VIDEO_SIZE = 250 * 1024 * 1024;              // 250 MB
export const MAX_REFERENCE_SIZE = 15 * 1024 * 1024;           // 15 MB
export const MAX_CONTROL_JSON_BYTES = 64 * 1024;              // 64 KB metadata-only control requests
export const MAX_FULL_SHA256_VERIFY_BYTES = MAX_VIDEO_SIZE;   // 250 MB — full streaming SHA-256 across all supported sizes

const STAGING_NAMESPACE = 'studio-uploads/_staging/';
const LEASE_HEARTBEAT_INTERVAL_MS = 25_000;
const FOLLOWER_POLL_INTERVAL_MS = 800;
const FOLLOWER_MAX_WAIT_MS = 240_000;

const inFlightCompletions = new Map<string, Promise<DirectUploadServiceResponse>>();

export interface DirectUploadServiceResponse {
    status: number;
    body: Record<string, any>;
}

function isReferenceDocument(fileName: string, fileType: string): boolean {
    const ext = (fileName.split('.').pop() || '').toLowerCase();
    return ALLOWED_REFERENCE_MIMES.has((fileType || '').toLowerCase()) || ALLOWED_REFERENCE_EXTENSIONS.has(ext);
}

function inferMimeByExtension(ext: string): string {
    if (ext === 'png') return 'image/png';
    if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
    if (ext === 'webp') return 'image/webp';
    if (ext === 'gif') return 'image/gif';
    if (ext === 'svg') return 'image/svg+xml';
    if (ext === 'mp4') return 'video/mp4';
    if (ext === 'webm') return 'video/webm';
    if (ext === 'mov') return 'video/quicktime';
    if (ext === 'mp3') return 'audio/mpeg';
    if (ext === 'wav') return 'audio/wav';
    if (ext === 'm4a') return 'audio/mp4';
    if (ext === 'ogg') return 'audio/ogg';
    if (ext === 'aac') return 'audio/aac';
    if (ext === 'flac') return 'audio/flac';
    if (ext === 'opus') return 'audio/opus';
    if (ext === 'txt') return 'text/plain';
    if (ext === 'md' || ext === 'markdown') return 'text/markdown';
    if (ext === 'csv') return 'text/csv';
    if (ext === 'json') return 'application/json';
    if (ext === 'pdf') return 'application/pdf';
    if (ext === 'docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    if (ext === 'pptx') return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    return 'application/octet-stream';
}

function sanitizeAsciiIdentifier(raw: string, fallback: string): string {
    const cleaned = (raw || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    return cleaned || fallback;
}

function sanitizeExtension(fileName: string, fallback: string = 'bin'): string {
    const rawExt = (fileName.split('.').pop() || fallback).toLowerCase().replace(/[^a-z0-9]/g, '');
    return rawExt.slice(0, 10) || fallback;
}

function buildExpectedStagingPrefix(
    flow: DirectUploadSessionClaims['flow'],
    projectId: string | null,
    userId: string
): string {
    const scope = projectId
        ? sanitizeAsciiIdentifier(projectId, 'project')
        : `temp/${sanitizeAsciiIdentifier(userId, 'user')}`;
    return `${STAGING_NAMESPACE}${flow}/${scope}/`;
}

function buildExpectedFinalPrefix(
    flow: DirectUploadSessionClaims['flow'],
    projectId: string | null,
    userId: string
): string {
    if (flow === 'project_audio') {
        const safeProj = sanitizeAsciiIdentifier(projectId || '', 'project');
        return `studio-audio/${safeProj}/`;
    }
    const safePathPrefix = projectId
        ? sanitizeAsciiIdentifier(projectId, 'project')
        : `temp/${sanitizeAsciiIdentifier(userId, 'user')}`;
    return `studio-uploads/${safePathPrefix}/`;
}

function hasIsoBmffBoxSignature(header: Buffer): boolean {
    if (header.length < 8) return false;
    const boxType = header.subarray(4, 8).toString('ascii');
    return (
        boxType === 'ftyp' ||
        boxType === 'styp' ||
        boxType === 'moov' ||
        boxType === 'mdat' ||
        boxType === 'wide' ||
        boxType === 'free' ||
        boxType === 'skip' ||
        boxType === 'pnot' ||
        boxType === 'pdin' ||
        boxType === 'uuid'
    );
}

function hasMpegOrAdtsAudioSyncWithinHeader(header: Buffer): boolean {
    if (header.length < 3) return false;
    if (header.subarray(0, 3).toString('ascii') === 'ID3') {
        return true;
    }
    const scanLimit = Math.min(header.length - 2, 4094);
    for (let i = 0; i <= scanLimit; i++) {
        if (
            header[i] === 0xff &&
            (header[i + 1] & 0xe0) === 0xe0 &&
            (header[i + 1] & 0x18) !== 0x08 &&
            (header[i + 1] & 0x06) !== 0x00 &&
            (header[i + 2] & 0xf0) !== 0xf0
        ) {
            return true;
        }
    }
    return false;
}

/**
 * Verifies that the leading bytes of the uploaded object match a valid file/container
 * signature for the declared media category, rejecting disguised HTML/script/executable payloads.
 */
function verifyContentSignature(
    header: Buffer,
    mediaCategory: DirectUploadSessionClaims['mediaCategory'],
    mimeType: string,
    fileName: string
): boolean {
    if (!header || header.length === 0) return false;
    const lowerMime = (mimeType || '').toLowerCase();
    const ext = (fileName.split('.').pop() || '').toLowerCase();

    if (mediaCategory === 'image') {
        if (
            header.length >= 8 &&
            header[0] === 0x89 &&
            header[1] === 0x50 &&
            header[2] === 0x4e &&
            header[3] === 0x47
        ) {
            return true;
        }
        if (header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
            return true;
        }
        if (header.length >= 6) {
            const gifSig = header.subarray(0, 6).toString('ascii');
            if (gifSig === 'GIF87a' || gifSig === 'GIF89a') return true;
        }
        if (
            header.length >= 12 &&
            header.subarray(0, 4).toString('ascii') === 'RIFF' &&
            header.subarray(8, 12).toString('ascii') === 'WEBP'
        ) {
            return true;
        }
        if (header.length >= 2 && header[0] === 0x42 && header[1] === 0x4d) {
            return true;
        }
        if (
            header.length >= 4 &&
            ((header[0] === 0x00 && header[1] === 0x00 && header[2] === 0x01 && header[3] === 0x00) ||
                (header[0] === 0x49 && header[1] === 0x49 && header[2] === 0x2a && header[3] === 0x00) ||
                (header[0] === 0x4d && header[1] === 0x4d && header[2] === 0x00 && header[3] === 0x2a))
        ) {
            return true;
        }
        if (hasIsoBmffBoxSignature(header)) {
            return true;
        }
        if (lowerMime.includes('svg') || ext === 'svg') {
            const textSample = header.toString('utf8').trimStart().slice(0, 1024).toLowerCase();
            if (
                (textSample.startsWith('<svg') ||
                    textSample.startsWith('<?xml') ||
                    textSample.startsWith('<!doctype svg') ||
                    textSample.includes('<svg')) &&
                !textSample.startsWith('<!doctype html') &&
                !textSample.startsWith('<html') &&
                !textSample.includes('<script')
            ) {
                return true;
            }
        }
        return false;
    }

    if (mediaCategory === 'video') {
        if (hasIsoBmffBoxSignature(header)) return true;
        if (
            header.length >= 4 &&
            header[0] === 0x1a &&
            header[1] === 0x45 &&
            header[2] === 0xdf &&
            header[3] === 0xa3
        ) {
            return true;
        }
        if (
            header.length >= 12 &&
            header.subarray(0, 4).toString('ascii') === 'RIFF' &&
            header.subarray(8, 11).toString('ascii') === 'AVI'
        ) {
            return true;
        }
        if (header.length >= 4 && header.subarray(0, 4).toString('ascii') === 'OggS') {
            return true;
        }
        if (header.length >= 3 && header.subarray(0, 3).toString('ascii') === 'FLV') {
            return true;
        }
        if (
            header.length >= 4 &&
            header[0] === 0x30 &&
            header[1] === 0x26 &&
            header[2] === 0xb2 &&
            header[3] === 0x75
        ) {
            return true;
        }
        if (
            header.length >= 4 &&
            header[0] === 0x00 &&
            header[1] === 0x00 &&
            header[2] === 0x01 &&
            (header[3] === 0xba || header[3] === 0xb3)
        ) {
            return true;
        }
        if (header[0] === 0x47 && (header.length < 189 || header[188] === 0x47)) {
            return true;
        }
        return false;
    }

    if (mediaCategory === 'audio') {
        if (hasMpegOrAdtsAudioSyncWithinHeader(header)) return true;
        if (header.length >= 12 && header.subarray(0, 4).toString('ascii') === 'RIFF') {
            const subFormat = header.subarray(8, 12).toString('ascii');
            if (subFormat === 'WAVE' || subFormat === 'RMMP') return true;
        }
        if (hasIsoBmffBoxSignature(header)) return true;
        if (header.length >= 4 && header.subarray(0, 4).toString('ascii') === 'OggS') return true;
        if (header.length >= 4 && header.subarray(0, 4).toString('ascii') === 'fLaC') return true;
        if (
            header.length >= 4 &&
            header[0] === 0x1a &&
            header[1] === 0x45 &&
            header[2] === 0xdf &&
            header[3] === 0xa3
        ) {
            return true;
        }
        if (
            header.length >= 4 &&
            header[0] === 0x30 &&
            header[1] === 0x26 &&
            header[2] === 0xb2 &&
            header[3] === 0x75
        ) {
            return true;
        }
        if (header.length >= 4 && header.subarray(0, 4).toString('ascii') === 'FORM') return true;
        return false;
    }

    if (lowerMime === 'application/pdf' || ext === 'pdf') {
        return header.subarray(0, 1024).toString('latin1').includes('%PDF-');
    }
    if (ext === 'docx' || ext === 'pptx' || lowerMime.includes('officedocument')) {
        return (
            header.length >= 4 &&
            header[0] === 0x50 &&
            header[1] === 0x4b &&
            header[2] === 0x03 &&
            header[3] === 0x04
        );
    }
    const isUtf16Bom =
        header.length >= 2 &&
        ((header[0] === 0xff && header[1] === 0xfe) || (header[0] === 0xfe && header[1] === 0xff));
    if (!isUtf16Bom) {
        for (let i = 0; i < header.length; i++) {
            if (header[i] === 0x00) return false;
        }
    }
    return true;
}

/**
 * Step 1-4: Validates upload authorization, checks verified project asset deduplication,
 * generates a unique per-session private staging key + distinct final immutable key,
 * and returns a short-lived Wasabi presigned PUT URL targeting ONLY the staging key.
 */
export async function authorizeDirectUpload(params: {
    flow: DirectUploadSessionClaims['flow'];
    userId: string;
    projectId: string | null;
    fileName: string;
    fileType: string;
    fileSize: number;
    role?: string;
    contentHash?: string;
}): Promise<DirectUploadServiceResponse> {
    const { flow, userId, projectId } = params;
    const fileName = typeof params.fileName === 'string' ? params.fileName.trim() : '';
    const rawFileType = typeof params.fileType === 'string' ? params.fileType.trim() : '';
    const fileSize = Number(params.fileSize);

    if (!fileName) {
        return { status: 400, body: { error: 'Missing or invalid fileName.' } };
    }
    if (!Number.isFinite(fileSize) || fileSize <= 0 || !Number.isInteger(fileSize)) {
        return { status: 400, body: { error: 'Missing or invalid fileSize. File must be non-empty.' } };
    }

    if ((flow === 'project_asset' || flow === 'project_audio') && !projectId) {
        return { status: 400, body: { error: 'Missing required parameter: projectId.' } };
    }

    const extension = flow === 'project_audio' ? 'mp3' : sanitizeExtension(fileName, 'bin');
    const resolvedMimeType =
        flow === 'project_audio'
            ? rawFileType && rawFileType.toLowerCase().startsWith('audio/')
                ? rawFileType
                : 'audio/mpeg'
            : rawFileType || inferMimeByExtension(extension);

    const lowerMime = resolvedMimeType.toLowerCase();
    const isMediaMime = ALLOWED_MEDIA_MIME_PREFIXES.some((prefix) => lowerMime.startsWith(prefix));
    const isRefDoc = flow === 'upload' && isReferenceDocument(fileName, lowerMime);

    if (flow === 'project_audio') {
        if (!lowerMime.startsWith('audio/')) {
            return { status: 400, body: { error: 'Unsupported file type. Only audio files are permitted.' } };
        }
    } else if (flow === 'project_asset') {
        if (!isMediaMime) {
            return {
                status: 400,
                body: { error: 'Unsupported file type. Only audio, video, and image files are permitted.' },
            };
        }
    } else {
        if (!isMediaMime && !isRefDoc) {
            return {
                status: 400,
                body: {
                    error: 'Unsupported file type. Only audio, video, image, and reference documents (PDF/TXT/MD/JSON/CSV/DOCX/PPTX) are permitted.',
                },
            };
        }
    }

    let maxAllowedSize = MAX_AUDIO_SIZE;
    if (lowerMime.startsWith('video/')) {
        maxAllowedSize = MAX_VIDEO_SIZE;
    } else if (lowerMime.startsWith('image/')) {
        maxAllowedSize = MAX_IMAGE_SIZE;
    } else if (isRefDoc && !isMediaMime) {
        maxAllowedSize = MAX_REFERENCE_SIZE;
    }

    if (fileSize > maxAllowedSize) {
        return {
            status: 413,
            body: { error: `File exceeds maximum allowed size of ${maxAllowedSize / (1024 * 1024)}MB` },
        };
    }

    const bucketName = getDefaultS3BucketName();
    if (!isS3StorageConfigured() || !bucketName) {
        return { status: 500, body: { error: 'Server configuration error: S3 keys missing.' } };
    }

    const isAudioUpload = lowerMime.startsWith('audio/');
    const isVideoUpload = lowerMime.startsWith('video/');
    const isImageUpload = lowerMime.startsWith('image/');
    const mediaCategory: DirectUploadSessionClaims['mediaCategory'] = isVideoUpload
        ? 'video'
        : isImageUpload
            ? 'image'
            : isAudioUpload
                ? 'audio'
                : 'reference';

    const requestedRole =
        typeof params.role === 'string' && params.role.trim()
            ? (params.role.trim() as CreationChatAttachmentRole)
            : undefined;

    const rawHash = typeof params.contentHash === 'string' ? params.contentHash.trim().toLowerCase() : '';
    const hasClientSha256 =
        fileSize <= MAX_FULL_SHA256_VERIFY_BYTES && /^[a-f0-9]{64}$/.test(rawHash);

    // Deduplicate only against already-finalized, server-verified project registry entries
    if (flow === 'upload' && hasClientSha256 && projectId && projectId !== 'global_effects') {
        try {
            const blocks = await readProjectBlocksRawSql(projectId);
            const aiMeta = blocks?.aiMetadata || {};
            const existingAnalyses = aiMeta.assetAnalyses;
            const existingEntry = aiMeta.projectAssetRegistry?.[rawHash] as ProjectAssetRegistryEntry | undefined;

            if (
                existingEntry?.url &&
                existingEntry?.key &&
                !existingEntry.key.startsWith(STAGING_NAMESPACE)
            ) {
                const head = await headS3Object(existingEntry.key, bucketName);
                if (head.exists && head.contentLength === fileSize) {
                    const canonicalUrl = isAudioUpload
                        ? `/api/audio?key=${existingEntry.key}`
                        : existingEntry.url;
                    const previewUrl = isAudioUpload
                        ? canonicalUrl
                        : isImageUpload || isVideoUpload
                            ? `/api/asset-proxy?url=${encodeURIComponent(existingEntry.url)}`
                            : canonicalUrl;
                    const matchedAnalysis = findMatchingAnalysis({
                        analyses: existingAnalyses,
                        assetId: existingEntry.assetId,
                        assetUrl: existingEntry.url,
                        contentHash: rawHash,
                    });
                    return {
                        status: 200,
                        body: {
                            alreadyUploaded: true,
                            asset: {
                                id: existingEntry.assetId || `reg_${rawHash.slice(0, 16)}`,
                                url: canonicalUrl,
                                previewUrl,
                                key: existingEntry.key,
                                bucket: bucketName,
                                name: existingEntry.name || fileName,
                                type: existingEntry.mimeType || resolvedMimeType,
                                mediaCategory: existingEntry.mediaCategory || mediaCategory,
                                size: existingEntry.sizeBytes || fileSize,
                                created_at: existingEntry.createdAt,
                                contentHash: rawHash,
                                deduplicated: true,
                                reusedFromProjectRegistry: true,
                                existingAnalysis: matchedAnalysis || undefined,
                            },
                        },
                    };
                }
            }

            const matchedLegacyAnalysis = findMatchingAnalysis({
                analyses: existingAnalyses,
                contentHash: rawHash,
            });
            if (matchedLegacyAnalysis?.assetUrl) {
                const parsedS3 = parseS3Reference(matchedLegacyAnalysis.assetUrl);
                if (parsedS3?.key && !parsedS3.key.startsWith(STAGING_NAMESPACE)) {
                    const targetBucket = parsedS3.bucket || bucketName;
                    const head = await headS3Object(parsedS3.key, targetBucket);
                    if (head.exists && head.contentLength === fileSize) {
                        const rawS3Url = `${WASABI_ENDPOINT}/${targetBucket}/${parsedS3.key}`;
                        const canonicalUrl = isAudioUpload ? `/api/audio?key=${parsedS3.key}` : rawS3Url;
                        const previewUrl = isAudioUpload
                            ? canonicalUrl
                            : isImageUpload || isVideoUpload
                                ? `/api/asset-proxy?url=${encodeURIComponent(rawS3Url)}`
                                : canonicalUrl;
                        const backfillEntry: ProjectAssetRegistryEntry = {
                            contentHash: rawHash,
                            assetId: matchedLegacyAnalysis.assetId,
                            name: matchedLegacyAnalysis.assetName || fileName,
                            mimeType: resolvedMimeType,
                            mediaCategory,
                            role: requestedRole,
                            sizeBytes: fileSize,
                            key: parsedS3.key,
                            url: rawS3Url,
                            previewUrl,
                            createdAt: matchedLegacyAnalysis.analyzedAt || new Date().toISOString(),
                            uploadedBy: userId,
                            sourceOrigin: 'new_upload',
                        };
                        await mergeProjectAssetRegistryEntryAtomic({
                            projectId,
                            contentHash: rawHash,
                            entry: backfillEntry,
                        }).catch(() => {});

                        return {
                            status: 200,
                            body: {
                                alreadyUploaded: true,
                                asset: {
                                    id: matchedLegacyAnalysis.assetId,
                                    url: canonicalUrl,
                                    previewUrl,
                                    key: parsedS3.key,
                                    bucket: bucketName,
                                    name: matchedLegacyAnalysis.assetName || fileName,
                                    type: resolvedMimeType,
                                    mediaCategory,
                                    size: fileSize,
                                    created_at: backfillEntry.createdAt,
                                    contentHash: rawHash,
                                    deduplicated: true,
                                    reusedFromProjectRegistry: true,
                                    existingAnalysis: matchedLegacyAnalysis,
                                },
                            },
                        };
                    }
                }
            }
        } catch (lookupErr) {
            console.warn('[DirectUpload] Content-hash deduplication lookup skipped:', lookupErr);
        }
    }

    const sessionId = uuidv4();
    const deterministicAssetId = uuidv4();
    const stagingPrefix = buildExpectedStagingPrefix(flow, projectId, userId);
    const finalPrefix = buildExpectedFinalPrefix(flow, projectId, userId);

    const stagingKey = `${stagingPrefix}${sessionId}.${extension}`;
    const finalKey = `${finalPrefix}${sessionId}.${extension}`;

    const contentHash = hasClientSha256
        ? rawHash
        : `obj_${sessionId.replace(/-/g, '')}`;

    const nonce = uuidv4().replace(/-/g, '');

    // Omit Metadata on presigned PutObjectCommand (Wasabi ignores query-hoisted x-amz-meta-*).
    // stagingKey embeds the unique 128-bit sessionId signed in X-Amz-Signature.
    const presigned = await createPresignedPutUploadUrl({
        key: stagingKey,
        contentType: resolvedMimeType,
        expiresInSeconds: DEFAULT_PRESIGN_EXPIRES_SECONDS,
        bucketName,
        acl: 'private',
    });

    const uploadToken = signDirectUploadSession({
        v: 1,
        sessionId,
        deterministicAssetId,
        flow,
        uid: userId,
        pid: projectId,
        bucket: bucketName,
        stagingKey,
        finalKey,
        nonce,
        fileName,
        mimeType: resolvedMimeType,
        mediaCategory,
        expectedSize: fileSize,
        maxAllowedSize,
        contentHash,
        hasClientSha256,
        role: requestedRole,
        exp: Date.now() + (DEFAULT_PRESIGN_EXPIRES_SECONDS + 300) * 1000,
    });

    return {
        status: 200,
        body: {
            alreadyUploaded: false,
            uploadUrl: presigned.uploadUrl,
            requiredHeaders: presigned.requiredHeaders,
            uploadToken,
            expiresInSeconds: presigned.expiresInSeconds,
        },
    };
}

export function parseVerifiedUploadToken(uploadToken: unknown): DirectUploadSessionClaims | null {
    if (typeof uploadToken !== 'string' || !uploadToken.trim()) return null;
    return verifyDirectUploadSession(uploadToken.trim());
}

/**
 * Waits for another server instance that currently holds the active completion lease.
 * If the active owner's lease expires (e.g., container crash), returns `null` so caller can reclaim.
 */
async function waitForPeerOwnerCompletion(
    idempotencyKey: string
): Promise<DirectUploadServiceResponse | null> {
    const deadline = Date.now() + FOLLOWER_MAX_WAIT_MS;
    while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, FOLLOWER_POLL_INTERVAL_MS));
        const state = await readUploadCompletionSession(idempotencyKey);
        if (!state) return null;

        if (state.status === 'completed' && state.cachedResponse) {
            return state.cachedResponse;
        }
        if (state.status === 'failed') {
            if (state.cachedResponse) {
                return state.cachedResponse;
            }
            return {
                status: 409,
                body: {
                    error: state.errorMessage || 'Concurrent upload finalization failed; please retry.',
                    code: state.errorCode || 'CONCURRENT_FINALIZATION_FAILED',
                },
            };
        }
        if (state.status === 'running' && state.leaseExpired) {
            return null; // Owner lease expired — caller may reclaim ownership
        }
    }

    return {
        status: 504,
        body: {
            error: 'Timed out waiting for in-progress upload finalization.',
            code: 'FINALIZATION_WAIT_TIMEOUT',
        },
    };
}

/**
 * Step 6-7: Cross-process single-owner finalization:
 * 1. Acquires durable PostgreSQL lease (`upload_complete_v1:<sessionId>`) across instances.
 * 2. Captures staging ETag (`HeadObject`) and streams full-file SHA-256 (up to 250MB) with `If-Match`.
 * 3. Promotes stagingKey -> finalKey using conditional `CopySourceIfMatch` bound to verified ETag.
 * 4. Deletes stagingKey and verifies finalKey's full-file SHA-256 matches the verified source digest.
 * 5. Verifies fenced lease ownership before registering ONLY finalKey in Hasura / PostgreSQL.
 */
export async function completeDirectUpload(params: {
    claims: DirectUploadSessionClaims;
    authenticatedUserId: string;
    expectedFlow?: DirectUploadSessionClaims['flow'];
}): Promise<DirectUploadServiceResponse> {
    const { claims, authenticatedUserId, expectedFlow } = params;

    if (expectedFlow && claims.flow !== expectedFlow) {
        return { status: 400, body: { error: 'Upload session flow mismatch.' } };
    }

    if (claims.uid !== authenticatedUserId) {
        return {
            status: 403,
            body: { error: 'Forbidden: Upload session belongs to a different user.' },
        };
    }

    const bucketName = getDefaultS3BucketName();
    if (!isS3StorageConfigured() || !bucketName || claims.bucket !== bucketName) {
        return { status: 500, body: { error: 'Server storage configuration mismatch.' } };
    }

    const expectedStagingPrefix = buildExpectedStagingPrefix(claims.flow, claims.pid, authenticatedUserId);
    const expectedFinalPrefix = buildExpectedFinalPrefix(claims.flow, claims.pid, authenticatedUserId);

    if (
        !claims.sessionId ||
        !claims.stagingKey ||
        !claims.finalKey ||
        claims.stagingKey === claims.finalKey ||
        claims.stagingKey.includes('..') ||
        claims.finalKey.includes('..') ||
        claims.stagingKey.startsWith('/') ||
        claims.finalKey.startsWith('/') ||
        !claims.stagingKey.startsWith(expectedStagingPrefix) ||
        !claims.stagingKey.includes(claims.sessionId) ||
        claims.finalKey.startsWith(STAGING_NAMESPACE) ||
        !claims.finalKey.startsWith(expectedFinalPrefix) ||
        !claims.finalKey.includes(claims.sessionId)
    ) {
        return { status: 400, body: { error: 'Invalid staging or finalized storage key.' } };
    }

    const flightKey = `${claims.flow}:${claims.bucket}:${claims.sessionId}`;
    const existingLocalFlight = inFlightCompletions.get(flightKey);
    if (existingLocalFlight) {
        return existingLocalFlight;
    }

    const completionPromise = (async (): Promise<DirectUploadServiceResponse> => {
        // Cross-process claim loop (at most 2 iterations if waiting on an expiring crashed owner)
        let claim = await claimUploadCompletionSession({
            sessionId: claims.sessionId,
            userId: authenticatedUserId,
            projectId: claims.pid,
        });

        if (!claim.isOwner) {
            if (claim.state.status === 'completed' && claim.state.cachedResponse) {
                // Best-effort cleanup if caller re-uploaded to staging after completion
                await deleteS3Object(claims.stagingKey, claims.bucket);
                return claim.state.cachedResponse;
            }

            const peerResult = await waitForPeerOwnerCompletion(claim.idempotencyKey);
            if (peerResult) {
                return peerResult;
            }

            // Peer's lease expired without completing — attempt atomic reclaim once
            claim = await claimUploadCompletionSession({
                sessionId: claims.sessionId,
                userId: authenticatedUserId,
                projectId: claims.pid,
            });
            if (!claim.isOwner) {
                if (claim.state.status === 'completed' && claim.state.cachedResponse) {
                    return claim.state.cachedResponse;
                }
                return {
                    status: 409,
                    body: {
                        error: 'Upload finalization is already in progress on another server instance.',
                        code: 'FINALIZATION_IN_PROGRESS',
                    },
                };
            }
        }

        const { idempotencyKey, ownerId } = claim;
        let leaseLost = false;
        const heartbeatTimer = setInterval(() => {
            renewAndVerifyUploadLeaseOwnership(idempotencyKey, ownerId)
                .then((stillOwner) => {
                    if (!stillOwner) leaseLost = true;
                })
                .catch(() => {});
        }, LEASE_HEARTBEAT_INTERVAL_MS);

        const failAndReturn = async (
            status: number,
            code: string,
            error: string,
            extra?: Record<string, any>
        ): Promise<DirectUploadServiceResponse> => {
            const body = { error, code, ...(extra || {}) };
            await failUploadLeaseSession({
                idempotencyKey,
                ownerId,
                httpStatus: status,
                errorCode: code,
                errorMessage: error,
                errorBody: body,
            });
            return { status, body };
        };

        try {
            const safeMetaUser = sanitizeAsciiIdentifier(authenticatedUserId, 'user');
            const safeMetaProject = sanitizeAsciiIdentifier(claims.pid || 'temp', 'temp');

            // 1. Recovery path: check if a prior crashed owner already promoted finalKey
            const existingFinal = await headS3Object(claims.finalKey, claims.bucket);
            let verifiedSha256 = '';
            let finalizedAt = new Date().toISOString();

            if (existingFinal.exists) {
                const finalMeta: Record<string, string> = {};
                for (const [k, v] of Object.entries(existingFinal.metadata || {})) {
                    finalMeta[k.toLowerCase()] = String(v);
                }

                if (
                    (finalMeta['finalized-session'] && finalMeta['finalized-session'] !== claims.sessionId) ||
                    (finalMeta['uploaded-by'] && finalMeta['uploaded-by'] !== safeMetaUser) ||
                    existingFinal.contentLength !== claims.expectedSize
                ) {
                    return await failAndReturn(
                        409,
                        'FINALIZED_SESSION_CONFLICT',
                        'Finalized object metadata or size does not match upload session.'
                    );
                }

                // Cryptographically verify the existing final object before registering
                let existingFinalStream: { sha256Hex: string; byteCount: number; header: Buffer };
                try {
                    existingFinalStream = await computeS3ObjectSha256AndHeader({
                        key: claims.finalKey,
                        maxExpectedBytes: claims.expectedSize,
                        bucketName: claims.bucket,
                    });
                } catch (err: any) {
                    return await failAndReturn(
                        502,
                        'FINAL_OBJECT_READ_FAILED',
                        err?.message || 'Failed to verify existing finalized object.'
                    );
                }

                if (
                    existingFinalStream.byteCount !== claims.expectedSize ||
                    !verifyContentSignature(
                        existingFinalStream.header,
                        claims.mediaCategory,
                        claims.mimeType,
                        claims.fileName
                    ) ||
                    (claims.hasClientSha256 && existingFinalStream.sha256Hex !== claims.contentHash) ||
                    (finalMeta['verified-hash'] &&
                        /^[a-f0-9]{64}$/i.test(finalMeta['verified-hash']) &&
                        existingFinalStream.sha256Hex !== finalMeta['verified-hash'])
                ) {
                    await deleteS3Object(claims.finalKey, claims.bucket);
                    await deleteS3Object(claims.stagingKey, claims.bucket);
                    return await failAndReturn(
                        409,
                        'PROMOTED_OBJECT_INTEGRITY_MISMATCH',
                        'Existing finalized object failed SHA-256 or signature verification.'
                    );
                }

                verifiedSha256 = existingFinalStream.sha256Hex;
                if (finalMeta['finalized-at']) {
                    finalizedAt = finalMeta['finalized-at'];
                }
                // Remove any leftover or replayed staging object without modifying finalKey
                await deleteS3Object(claims.stagingKey, claims.bucket);
            } else {
                // 2. Capture exact staging object identity via HeadObject
                const head = await headS3Object(claims.stagingKey, claims.bucket);
                if (!head.exists) {
                    return await failAndReturn(
                        400,
                        'OBJECT_NOT_FOUND_IN_STORAGE',
                        'Upload verification failed: object not found in Wasabi staging storage.'
                    );
                }

                if (typeof head.contentLength !== 'number' || head.contentLength <= 0) {
                    await deleteS3Object(claims.stagingKey, claims.bucket);
                    return await failAndReturn(
                        400,
                        'EMPTY_UPLOADED_OBJECT',
                        'Upload verification failed: uploaded object is empty.'
                    );
                }

                if (head.contentLength > claims.maxAllowedSize) {
                    await deleteS3Object(claims.stagingKey, claims.bucket);
                    return await failAndReturn(
                        413,
                        'UPLOAD_EXCEEDS_MAX_SIZE',
                        `Uploaded object exceeds maximum allowed size of ${claims.maxAllowedSize / (1024 * 1024)}MB.`
                    );
                }

                if (head.contentLength !== claims.expectedSize) {
                    await deleteS3Object(claims.stagingKey, claims.bucket);
                    return await failAndReturn(
                        400,
                        'UPLOAD_SIZE_MISMATCH',
                        `Upload verification failed: expected ${claims.expectedSize} bytes, found ${head.contentLength} bytes.`
                    );
                }

                if (head.contentType) {
                    const actualBaseMime = head.contentType.split(';')[0].trim().toLowerCase();
                    const expectedBaseMime = claims.mimeType.split(';')[0].trim().toLowerCase();
                    if (
                        actualBaseMime &&
                        actualBaseMime !== expectedBaseMime &&
                        actualBaseMime !== 'application/octet-stream' &&
                        actualBaseMime !== 'binary/octet-stream'
                    ) {
                        await deleteS3Object(claims.stagingKey, claims.bucket);
                        return await failAndReturn(
                            400,
                            'UPLOAD_CONTENT_TYPE_MISMATCH',
                            `Upload verification failed: unexpected Content-Type "${actualBaseMime}".`
                        );
                    }
                }

                if (!head.rawEtag) {
                    return await failAndReturn(
                        502,
                        'MISSING_STAGING_ETAG',
                        'Wasabi storage did not return an ETag for conditional staging verification.'
                    );
                }

                // 3. Full-file streaming SHA-256 + magic-byte verification (all supported files up to 250MB),
                //    bound to `head.rawEtag` via HTTP `If-Match`.
                let sourceStream: {
                    sha256Hex: string;
                    byteCount: number;
                    header: Buffer;
                    etag?: string;
                    rawEtag?: string;
                };
                try {
                    sourceStream = await computeS3ObjectSha256AndHeader({
                        key: claims.stagingKey,
                        maxExpectedBytes: claims.expectedSize,
                        ifMatchEtag: head.rawEtag,
                        bucketName: claims.bucket,
                    });
                } catch (streamErr: any) {
                    if (
                        streamErr instanceof S3PreconditionFailedError ||
                        isS3PreconditionError(streamErr)
                    ) {
                        // Do NOT delete stagingKey when a concurrent PUT replaced it mid-read; return retryable 409
                        return await failAndReturn(
                            409,
                            'STAGING_OBJECT_MODIFIED_DURING_VERIFICATION',
                            'Staging object was modified concurrently during verification. Please retry completion.'
                        );
                    }
                    await deleteS3Object(claims.stagingKey, claims.bucket);
                    return await failAndReturn(
                        400,
                        'UPLOAD_STREAM_VERIFY_FAILED',
                        streamErr?.message || 'Failed to stream-verify uploaded staging object.'
                    );
                }

                if (sourceStream.byteCount !== claims.expectedSize) {
                    await deleteS3Object(claims.stagingKey, claims.bucket);
                    return await failAndReturn(
                        400,
                        'UPLOAD_SIZE_MISMATCH',
                        `Upload verification failed: streamed ${sourceStream.byteCount} bytes, expected ${claims.expectedSize} bytes.`
                    );
                }

                if (
                    !verifyContentSignature(
                        sourceStream.header,
                        claims.mediaCategory,
                        claims.mimeType,
                        claims.fileName
                    )
                ) {
                    await deleteS3Object(claims.stagingKey, claims.bucket);
                    return await failAndReturn(
                        400,
                        'UPLOAD_CONTENT_SIGNATURE_MISMATCH',
                        'Upload verification failed: file content signature does not match declared media type.'
                    );
                }

                if (claims.hasClientSha256 && sourceStream.sha256Hex !== claims.contentHash) {
                    await deleteS3Object(claims.stagingKey, claims.bucket);
                    return await failAndReturn(
                        400,
                        'UPLOAD_HASH_MISMATCH',
                        'Upload verification failed: uploaded file SHA-256 does not match declared contentHash.'
                    );
                }

                verifiedSha256 = sourceStream.sha256Hex;
                const verifiedSourceRawEtag = sourceStream.rawEtag || head.rawEtag;

                // Ensure we still hold the active lease before promoting
                if (leaseLost || !(await renewAndVerifyUploadLeaseOwnership(idempotencyKey, ownerId))) {
                    return {
                        status: 409,
                        body: {
                            error: 'Upload finalization lease expired before promotion; please retry.',
                            code: 'FINALIZATION_LEASE_EXPIRED',
                        },
                    };
                }

                // 4. Conditional server-side CopyObject bound to `verifiedSourceRawEtag` (`CopySourceIfMatch`)
                try {
                    await copyS3ObjectToFinal({
                        sourceKey: claims.stagingKey,
                        destinationKey: claims.finalKey,
                        copySourceIfMatch: verifiedSourceRawEtag,
                        contentType: claims.mimeType,
                        bucketName: claims.bucket,
                        metadata: {
                            'finalized-session': claims.sessionId,
                            'finalized-at': finalizedAt,
                            'uploaded-by': safeMetaUser,
                            'project-id': safeMetaProject,
                            'verified-hash': verifiedSha256,
                        },
                    });
                } catch (copyErr: any) {
                    if (
                        copyErr instanceof S3PreconditionFailedError ||
                        isS3PreconditionError(copyErr)
                    ) {
                        return await failAndReturn(
                            409,
                            'STAGING_OBJECT_MODIFIED_DURING_VERIFICATION',
                            'Staging object changed between SHA-256 verification and CopyObject (CopySourceIfMatch rejected). Please retry.'
                        );
                    }
                    return await failAndReturn(
                        502,
                        'FINAL_PROMOTION_COPY_FAILED',
                        copyErr?.message || 'Failed to promote verified staging object to final storage.'
                    );
                }

                // Delete private staging object immediately after promotion
                await deleteS3Object(claims.stagingKey, claims.bucket);

                // 5. Mandatory post-promotion verification of `finalKey` BEFORE any DB registration:
                //    confirms both HeadObject size and full-file SHA-256 match `verifiedSha256`
                //    without relying solely on Wasabi's CopySourceIfMatch implementation.
                const promotedHead = await headS3Object(claims.finalKey, claims.bucket);
                if (!promotedHead.exists || promotedHead.contentLength !== claims.expectedSize) {
                    await deleteS3Object(claims.finalKey, claims.bucket);
                    return await failAndReturn(
                        409,
                        'PROMOTED_OBJECT_VERIFICATION_FAILED',
                        'Promoted final object is missing or has unexpected byte length.'
                    );
                }

                let promotedStream: { sha256Hex: string; byteCount: number };
                try {
                    promotedStream = await computeS3ObjectSha256AndHeader({
                        key: claims.finalKey,
                        maxExpectedBytes: claims.expectedSize,
                        bucketName: claims.bucket,
                    });
                } catch (verifyFinalErr: any) {
                    await deleteS3Object(claims.finalKey, claims.bucket);
                    return await failAndReturn(
                        502,
                        'PROMOTED_OBJECT_READ_FAILED',
                        verifyFinalErr?.message || 'Failed to stream-verify promoted final object.'
                    );
                }

                if (
                    promotedStream.byteCount !== claims.expectedSize ||
                    promotedStream.sha256Hex !== verifiedSha256
                ) {
                    await deleteS3Object(claims.finalKey, claims.bucket);
                    return await failAndReturn(
                        409,
                        'PROMOTED_OBJECT_INTEGRITY_MISMATCH',
                        'Promoted final object SHA-256 did not match verified staging digest; promotion rolled back.'
                    );
                }
            }

            // 6. Single-transaction atomic finalization:
            //    Locks the lease row `FOR UPDATE` (verifying `ownerId` + `status = 'running'` + unexpired lease),
            //    locks the project row, deduplicates/inserts `"Voice_Studio"."Asset"`, merges `projectAssetRegistry`,
            //    and marks the lease `'completed'` inside ONE PostgreSQL statement/transaction.
            if (leaseLost) {
                return {
                    status: 409,
                    body: {
                        error: 'Upload finalization lease expired prior to database registration; please retry.',
                        code: 'FINALIZATION_LEASE_EXPIRED',
                    },
                };
            }

            const projectId = claims.pid;
            const isProjectScopedDb = Boolean(projectId && projectId !== 'global_effects');
            const isAudioUpload = claims.mediaCategory === 'audio';
            const isVideoUpload = claims.mediaCategory === 'video';
            const isImageUpload = claims.mediaCategory === 'image';

            const finalS3Url = `${WASABI_ENDPOINT}/${claims.bucket}/${claims.finalKey}`;
            let effectiveKey = claims.finalKey;
            let effectiveS3Url = finalS3Url;
            let reusedObjectHint = false;
            let reusedAssetIdHint: string | null = null;
            let reusedCreatedAtHint: string | null = null;
            let matchedAnalysis: any = undefined;

            // For >32MB files (where browser skipped pre-upload hashing) or concurrent uploads of identical content,
            // check if an already-verified permanent S3 object for `verifiedSha256` exists in this project.
            if (claims.flow === 'upload' && isProjectScopedDb && projectId) {
                try {
                    const blocks = await readProjectBlocksRawSql(projectId);
                    const existingAnalyses = blocks?.aiMetadata?.assetAnalyses;
                    const existingReg = blocks?.aiMetadata?.projectAssetRegistry?.[verifiedSha256] as
                        | ProjectAssetRegistryEntry
                        | undefined;

                    if (
                        existingReg?.key &&
                        existingReg?.url &&
                        !existingReg.key.startsWith(STAGING_NAMESPACE) &&
                        existingReg.key !== claims.finalKey
                    ) {
                        const existingObjHead = await headS3Object(existingReg.key, claims.bucket);
                        if (existingObjHead.exists && existingObjHead.contentLength === claims.expectedSize) {
                            effectiveKey = existingReg.key;
                            effectiveS3Url = existingReg.url;
                            reusedObjectHint = true;
                            reusedAssetIdHint = existingReg.assetId || null;
                            reusedCreatedAtHint = existingReg.createdAt || null;
                        }
                    }

                    matchedAnalysis = findMatchingAnalysis({
                        analyses: existingAnalyses,
                        assetId: reusedAssetIdHint || undefined,
                        assetUrl: effectiveS3Url,
                        contentHash: verifiedSha256,
                    });
                } catch {
                    // non-fatal pre-read; atomic SQL CTE still deduplicates and merges safely
                }
            }

            const canonicalUrl = isAudioUpload ? `/api/audio?key=${effectiveKey}` : effectiveS3Url;
            const previewUrl = isAudioUpload
                ? canonicalUrl
                : isImageUpload || isVideoUpload
                    ? `/api/asset-proxy?url=${encodeURIComponent(effectiveS3Url)}`
                    : canonicalUrl;

            const fallbackAssetId = claims.deterministicAssetId || uuidv4();

            let templateResponseBody: Record<string, any>;
            if (claims.flow === 'project_audio') {
                templateResponseBody = {
                    persistentAudioUrl: finalS3Url,
                    message: 'Audio uploaded to Wasabi and link saved successfully.',
                };
            } else if (claims.flow === 'project_asset') {
                templateResponseBody = {
                    success: true,
                    asset: {
                        id: fallbackAssetId,
                        url: finalS3Url,
                        name: claims.fileName,
                        type: claims.mimeType,
                        size: claims.expectedSize,
                    },
                    message: 'File uploaded and saved successfully.',
                };
            } else {
                templateResponseBody = {
                    id: fallbackAssetId,
                    uploadSessionId: claims.sessionId,
                    url: canonicalUrl,
                    previewUrl,
                    key: effectiveKey,
                    bucket: claims.bucket,
                    name: claims.fileName,
                    type: claims.mimeType,
                    mediaCategory: claims.mediaCategory,
                    size: claims.expectedSize,
                    created_at: finalizedAt,
                    contentHash: verifiedSha256,
                    deduplicated: false,
                    reusedFromProjectRegistry: false,
                    ...(matchedAnalysis ? { existingAnalysis: matchedAnalysis } : {}),
                };
            }

            let atomicResult;
            try {
                atomicResult = await finalizeUploadCompletionAtomically({
                    idempotencyKey,
                    ownerId,
                    flow: claims.flow,
                    authenticatedUserId,
                    projectId,
                    isProjectScopedDb,
                    mediaCategory: claims.mediaCategory,
                    verifiedSha256,
                    fallbackAssetId,
                    effectiveKey,
                    effectiveS3Url,
                    finalS3Url,
                    previewUrl,
                    fileName: claims.fileName,
                    mimeType: claims.mimeType,
                    expectedSize: claims.expectedSize,
                    role: claims.role,
                    finalizedAt,
                    hasMatchedAnalysis: Boolean(matchedAnalysis),
                    reusedObjectHint,
                    reusedAssetIdHint,
                    reusedCreatedAtHint,
                    templateResponseBody,
                });
            } catch (dbTxErr: any) {
                console.error('[DirectUpload] Atomic DB finalization error:', dbTxErr);
                return await failAndReturn(
                    500,
                    'ATOMIC_DB_FINALIZATION_FAILED',
                    dbTxErr?.message || 'Failed to atomically register uploaded asset in database.'
                );
            }

            if (atomicResult.alreadyCompletedResponse) {
                return atomicResult.alreadyCompletedResponse;
            }

            if (!atomicResult.committed || !atomicResult.responseBody) {
                return {
                    status: 409,
                    body: {
                        error: 'Upload finalization lease expired or transferred before commit; no duplicate asset written.',
                        code: 'FINALIZATION_LEASE_FENCED',
                    },
                };
            }

            // If post-upload deduplication reused an existing permanent project S3 object (e.g., >32MB video),
            // remove the redundant newly promoted `claims.finalKey` copy now that the DB commit points to `effectiveKey`.
            if (reusedObjectHint && effectiveKey !== claims.finalKey) {
                await deleteS3Object(claims.finalKey, claims.bucket);
            }

            return {
                status: 200,
                body: atomicResult.responseBody,
            };
        } finally {
            clearInterval(heartbeatTimer);
        }
    })().finally(() => {
        inFlightCompletions.delete(flightKey);
    });

    inFlightCompletions.set(flightKey, completionPromise);
    return completionPromise;
}
