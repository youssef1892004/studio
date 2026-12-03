import crypto from 'crypto';
import fs from 'fs';
import { once } from 'events';
import {
    S3Client,
    PutObjectCommand,
    GetObjectCommand,
    HeadObjectCommand,
    DeleteObjectCommand,
    CopyObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { v4 as uuidv4 } from 'uuid';

const AWS_ACCESS_KEY_ID = process.env.AWS_ACCESS_KEY_ID;
const AWS_SECRET_ACCESS_KEY = process.env.AWS_SECRET_ACCESS_KEY;
const S3_BUCKET_NAME = process.env.AWS_S3_BUCKET_NAME || process.env.S3_BUCKET_NAME;
const AWS_REGION = process.env.AWS_REGION;
export const WASABI_ENDPOINT = process.env.AWS_S3_ENDPOINT || "https://s3.eu-south-1.wasabisys.com";
export const DEFAULT_PRESIGN_EXPIRES_SECONDS = 600; // 10 minutes

if (!AWS_ACCESS_KEY_ID || !AWS_SECRET_ACCESS_KEY || !S3_BUCKET_NAME || !AWS_REGION) {
    console.warn("S3 environment variables are missing. Uploads will fail.");
}

export const s3Client = new S3Client({
    region: AWS_REGION,
    endpoint: WASABI_ENDPOINT,
    credentials: {
        accessKeyId: AWS_ACCESS_KEY_ID || '',
        secretAccessKey: AWS_SECRET_ACCESS_KEY || '',
    },
    forcePathStyle: true,
    // Prevent AWS SDK v3 flexible checksums from attaching empty-body CRC32 checksums
    // to presigned browser PUT URLs against Wasabi S3.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
});

export function getDefaultS3BucketName(): string {
    if (s3TestOverrides?.getBucketName) {
        return s3TestOverrides.getBucketName();
    }
    return S3_BUCKET_NAME || '';
}

export interface S3ServerTestOverrides {
    isConfigured?: () => boolean;
    getBucketName?: () => string;
    headS3Object?: typeof headS3Object;
    uploadDeterministicToS3?: typeof uploadDeterministicToS3;
    uploadToS3?: typeof uploadToS3;
    downloadFromS3?: typeof downloadFromS3;
}

let s3TestOverrides: S3ServerTestOverrides | null = null;

export function setS3ServerOverridesForTests(overrides: S3ServerTestOverrides | null): void {
    s3TestOverrides = overrides;
}

export function isS3StorageConfigured(): boolean {
    if (s3TestOverrides?.isConfigured) {
        return s3TestOverrides.isConfigured();
    }
    return Boolean(S3_BUCKET_NAME && AWS_ACCESS_KEY_ID && AWS_SECRET_ACCESS_KEY && AWS_REGION);
}

export async function uploadToS3(
    buffer: Buffer,
    contentType: string,
    projectId: string,
    extension: string = 'mp3',
    signal?: AbortSignal
): Promise<string> {
    if (signal?.aborted) {
        const abortErr = new Error('JOB_CANCELLED');
        abortErr.name = 'AbortError';
        throw abortErr;
    }
    if (s3TestOverrides?.uploadToS3) {
        return s3TestOverrides.uploadToS3(buffer, contentType, projectId, extension, signal);
    }
    if (!S3_BUCKET_NAME) throw new Error("S3_BUCKET_NAME is not defined");

    const objectKey = `studio-uploads/${projectId}/${uuidv4()}.${extension}`;

    const uploadParams = {
        Bucket: S3_BUCKET_NAME,
        Key: objectKey,
        Body: buffer,
        ContentType: contentType,
        ACL: 'public-read' as any,
    };

    await s3Client.send(
        new PutObjectCommand(uploadParams),
        signal ? { abortSignal: signal } : undefined
    );
    return `${WASABI_ENDPOINT}/${S3_BUCKET_NAME}/${objectKey}`;
}

/**
 * Parses an S3/Wasabi URL or storage reference into bucket and key
 */
export function parseS3Reference(inputUrl: string): { bucket: string; key: string } | null {
    if (!inputUrl || typeof inputUrl !== 'string') return null;
    const trimmed = inputUrl.trim();
    const defaultBucket = S3_BUCKET_NAME || '';

    // Direct key reference
    if (trimmed.startsWith('studio-uploads/')) {
        return { bucket: defaultBucket, key: decodeURIComponent(trimmed) };
    }

    // Asset proxy or relative URL
    if (trimmed.includes('/api/asset-proxy') || trimmed.includes('/api/audio')) {
        try {
            const u = new URL(trimmed, 'http://localhost');
            const fileParam = u.searchParams.get('url') || u.searchParams.get('file') || u.searchParams.get('key');
            if (fileParam) {
                return parseS3Reference(fileParam);
            }
        } catch { }
    }

    try {
        const parsed = new URL(trimmed);
        const host = parsed.hostname.toLowerCase();
        const isS3Host =
            host.includes('wasabisys.com') ||
            host.includes('amazonaws.com') ||
            (defaultBucket && host.includes(defaultBucket.toLowerCase()));

        if (isS3Host) {
            const pathName = parsed.pathname.replace(/^\/+/, '');
            // Virtual-hosted style: bucket.s3...
            if (defaultBucket && host.startsWith(`${defaultBucket.toLowerCase()}.`)) {
                return { bucket: defaultBucket, key: decodeURIComponent(pathName) };
            }

            const segments = pathName.split('/');
            const [firstSegment, ...rest] = segments;

            // Path-style: s3.../bucket-name/key...
            if (defaultBucket && firstSegment.toLowerCase() === defaultBucket.toLowerCase()) {
                return { bucket: defaultBucket, key: decodeURIComponent(rest.join('/')) };
            }

            // Fallback: look for studio-uploads prefix in pathname
            const studioIndex = pathName.indexOf('studio-uploads/');
            if (studioIndex !== -1) {
                return {
                    bucket: defaultBucket || firstSegment,
                    key: decodeURIComponent(pathName.slice(studioIndex)),
                };
            }

            return { bucket: firstSegment || defaultBucket, key: decodeURIComponent(rest.join('/')) };
        }
    } catch {
        if (trimmed.includes('studio-uploads/')) {
            const idx = trimmed.indexOf('studio-uploads/');
            return { bucket: defaultBucket, key: decodeURIComponent(trimmed.slice(idx)) };
        }
    }

    return null;
}

/**
 * Securely downloads an object directly from Wasabi/S3 storage using server credentials
 */
export async function downloadFromS3(
    key: string,
    bucketName: string = S3_BUCKET_NAME || '',
    signal?: AbortSignal
): Promise<{ buffer: Buffer; contentType?: string }> {
    if (signal?.aborted) {
        const abortErr = new Error('JOB_CANCELLED');
        abortErr.name = 'AbortError';
        throw abortErr;
    }
    if (s3TestOverrides?.downloadFromS3) {
        return s3TestOverrides.downloadFromS3(key, bucketName, signal);
    }
    if (!bucketName) {
        throw new Error('S3_BUCKET_NAME is not configured on the server.');
    }
    if (!AWS_ACCESS_KEY_ID || !AWS_SECRET_ACCESS_KEY) {
        throw new Error('S3 credentials (AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY) are not configured.');
    }

    const cleanKey = decodeURIComponent(key).replace(/^\/+/, '');
    const command = new GetObjectCommand({
        Bucket: bucketName,
        Key: cleanKey,
    });

    const res = await s3Client.send(
        command,
        signal ? { abortSignal: signal } : undefined
    );
    if (!res.Body) {
        throw new Error(`الملف المطلوب غير موجود في وحدة التخزين السحابية (Key: ${cleanKey})`);
    }

    const stream = res.Body as any;
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
        if (signal?.aborted) {
            const abortErr = new Error('JOB_CANCELLED');
            abortErr.name = 'AbortError';
            throw abortErr;
        }
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }

    return {
        buffer: Buffer.concat(chunks),
        contentType: res.ContentType,
    };
}

/**
 * Checks if an object already exists in Wasabi S3 by key (for deterministic asset deduplication).
 */
export class S3PreconditionFailedError extends Error {
    public readonly code = 'S3_PRECONDITION_FAILED';
    constructor(message: string = 'S3 conditional precondition failed (source object changed).') {
        super(message);
        this.name = 'S3PreconditionFailedError';
    }
}

export function isS3PreconditionError(err: any): boolean {
    const httpStatus = err?.$metadata?.httpStatusCode;
    const errName = String(err?.name || err?.Code || err?.code || '');
    return httpStatus === 412 || errName === 'PreconditionFailed' || errName === 'S3_PRECONDITION_FAILED';
}

export function formatQuotedEtag(etag: string): string {
    const clean = String(etag || '').replace(/^"+|"+$/g, '').trim();
    if (!clean) {
        throw new Error('Missing S3 ETag for conditional operation.');
    }
    return `"${clean}"`;
}

export async function headS3Object(
    key: string,
    bucketName: string = S3_BUCKET_NAME || '',
    signal?: AbortSignal
): Promise<{
    exists: boolean;
    contentLength?: number;
    contentType?: string;
    etag?: string;
    rawEtag?: string;
    metadata?: Record<string, string>;
}> {
    if (signal?.aborted) {
        const abortErr = new Error('JOB_CANCELLED');
        abortErr.name = 'AbortError';
        throw abortErr;
    }
    if (s3TestOverrides?.headS3Object) {
        return s3TestOverrides.headS3Object(key, bucketName, signal);
    }
    if (!bucketName || !AWS_ACCESS_KEY_ID || !AWS_SECRET_ACCESS_KEY) {
        return { exists: false };
    }
    const cleanKey = decodeURIComponent(key).replace(/^\/+/, '');
    try {
        const res = await s3Client.send(
            new HeadObjectCommand({
                Bucket: bucketName,
                Key: cleanKey,
            }),
            signal ? { abortSignal: signal } : undefined
        );
        const cleanEtag = res.ETag ? res.ETag.replace(/^"+|"+$/g, '').trim() : undefined;
        return {
            exists: true,
            contentLength: res.ContentLength,
            contentType: res.ContentType,
            etag: cleanEtag,
            rawEtag: cleanEtag ? `"${cleanEtag}"` : undefined,
            metadata: res.Metadata,
        };
    } catch (err: any) {
        if (signal?.aborted || err?.name === 'AbortError' || err?.message === 'JOB_CANCELLED') {
            const abortErr = new Error('JOB_CANCELLED');
            abortErr.name = 'AbortError';
            throw abortErr;
        }
        return { exists: false };
    }
}

/**
 * Uploads an object to Wasabi S3 at an explicit deterministic key (skips upload if already present).
 */
export async function uploadDeterministicToS3(params: {
    key: string;
    buffer: Buffer;
    contentType: string;
    metadata?: Record<string, string>;
    bucketName?: string;
    signal?: AbortSignal;
}): Promise<{ url: string; key: string; reused: boolean }> {
    if (params.signal?.aborted) {
        const abortErr = new Error('JOB_CANCELLED');
        abortErr.name = 'AbortError';
        throw abortErr;
    }
    if (s3TestOverrides?.uploadDeterministicToS3) {
        return s3TestOverrides.uploadDeterministicToS3(params);
    }
    const bucket = params.bucketName || getDefaultS3BucketName();
    if (!bucket) throw new Error('S3_BUCKET_NAME is not defined');

    const cleanKey = params.key.replace(/^\/+/, '');
    const head = await headS3Object(cleanKey, bucket, params.signal);
    if (head.exists && (head.contentLength ?? 1) > 0) {
        return {
            url: `${WASABI_ENDPOINT}/${bucket}/${cleanKey}`,
            key: cleanKey,
            reused: true,
        };
    }

    await s3Client.send(
        new PutObjectCommand({
            Bucket: bucket,
            Key: cleanKey,
            Body: params.buffer,
            ContentType: params.contentType,
            ACL: 'public-read' as any,
            Metadata: params.metadata,
        }),
        params.signal ? { abortSignal: params.signal } : undefined
    );

    return {
        url: `${WASABI_ENDPOINT}/${bucket}/${cleanKey}`,
        key: cleanKey,
        reused: false,
    };
}

/**
 * Deletes an object from Wasabi S3 (used to clean up invalid/mismatched uploads failing verification).
 */
export async function deleteS3Object(
    key: string,
    bucketName: string = S3_BUCKET_NAME || ''
): Promise<void> {
    if (!bucketName || !AWS_ACCESS_KEY_ID || !AWS_SECRET_ACCESS_KEY) return;
    const cleanKey = decodeURIComponent(key).replace(/^\/+/, '');
    try {
        await s3Client.send(
            new DeleteObjectCommand({
                Bucket: bucketName,
                Key: cleanKey,
            })
        );
    } catch (err) {
        console.warn(`[S3] Failed to delete object ${cleanKey}:`, err);
    }
}

/**
 * Promotes a verified private staging object into a distinct immutable final key server-side.
 * Enforces `CopySourceIfMatch` (`x-amz-copy-source-if-match`) bound to the verified source ETag
 * so any modification to the staging object between verification and copy aborts with 412.
 */
export async function copyS3ObjectToFinal(params: {
    sourceKey: string;
    destinationKey: string;
    copySourceIfMatch: string;
    contentType: string;
    metadata?: Record<string, string>;
    bucketName?: string;
}): Promise<{ url: string; key: string; copyEtag?: string }> {
    const bucket = params.bucketName || S3_BUCKET_NAME;
    if (!bucket || !AWS_ACCESS_KEY_ID || !AWS_SECRET_ACCESS_KEY || !AWS_REGION) {
        throw new Error('Server configuration error: S3 keys or region missing.');
    }

    const expectedQuotedEtag = formatQuotedEtag(params.copySourceIfMatch);
    const cleanSource = decodeURIComponent(params.sourceKey).replace(/^\/+/, '');
    const cleanDest = decodeURIComponent(params.destinationKey).replace(/^\/+/, '');
    const encodedCopySource = `${bucket}/${cleanSource
        .split('/')
        .map((segment) => encodeURIComponent(segment))
        .join('/')}`;

    try {
        const res = await s3Client.send(
            new CopyObjectCommand({
                Bucket: bucket,
                Key: cleanDest,
                CopySource: encodedCopySource,
                CopySourceIfMatch: expectedQuotedEtag,
                ContentType: params.contentType,
                ACL: 'public-read' as any,
                MetadataDirective: 'REPLACE',
                Metadata: params.metadata,
            })
        );

        const copyEtag = res.CopyObjectResult?.ETag
            ? res.CopyObjectResult.ETag.replace(/^"+|"+$/g, '').trim()
            : undefined;

        return {
            url: `${WASABI_ENDPOINT}/${bucket}/${cleanDest}`,
            key: cleanDest,
            copyEtag,
        };
    } catch (err: any) {
        if (isS3PreconditionError(err)) {
            throw new S3PreconditionFailedError(
                'Staging object changed between verification and CopyObject (CopySourceIfMatch rejected).'
            );
        }
        throw err;
    }
}

/**
 * Streams an S3 object (up to 250MB) in ~16-64KB chunks through SHA-256 without buffering the file
 * in Node.js memory, capturing only the leading header bytes for format magic-byte verification.
 * Optionally enforces `IfMatch` (`If-Match` HTTP header) against the expected source ETag.
 */
export async function computeS3ObjectSha256AndHeader(params: {
    key: string;
    maxExpectedBytes: number;
    ifMatchEtag?: string;
    headerBytes?: number;
    inactivityTimeoutMs?: number;
    bucketName?: string;
    onChunkProgress?: (bytesRead: number) => void;
}): Promise<{ sha256Hex: string; byteCount: number; header: Buffer; etag?: string; rawEtag?: string }> {
    const bucket = params.bucketName || S3_BUCKET_NAME || '';
    if (!bucket || !AWS_ACCESS_KEY_ID || !AWS_SECRET_ACCESS_KEY) {
        throw new Error('S3 configuration missing.');
    }

    const cleanKey = decodeURIComponent(params.key).replace(/^\/+/, '');
    const headerLimit = params.headerBytes ?? 4096;
    const inactivityMs = params.inactivityTimeoutMs ?? 45_000;
    const expectedIfMatch = params.ifMatchEtag ? formatQuotedEtag(params.ifMatchEtag) : undefined;

    let res;
    try {
        res = await s3Client.send(
            new GetObjectCommand({
                Bucket: bucket,
                Key: cleanKey,
                ...(expectedIfMatch ? { IfMatch: expectedIfMatch } : {}),
            })
        );
    } catch (err: any) {
        if (isS3PreconditionError(err)) {
            throw new S3PreconditionFailedError(
                'Staging object changed before SHA-256 stream verification (If-Match rejected).'
            );
        }
        throw err;
    }

    if (!res.Body) {
        throw new Error('S3 object body is empty.');
    }

    const cleanResEtag = res.ETag ? res.ETag.replace(/^"+|"+$/g, '').trim() : undefined;
    if (expectedIfMatch && cleanResEtag && `"${cleanResEtag}"` !== expectedIfMatch) {
        if (typeof (res.Body as any).destroy === 'function') {
            (res.Body as any).destroy();
        }
        throw new S3PreconditionFailedError(
            'Staging object ETag changed before SHA-256 stream verification.'
        );
    }

    const hash = crypto.createHash('sha256');
    const headerChunks: Buffer[] = [];
    let headerCaptured = 0;
    let byteCount = 0;
    const stream = res.Body as any;

    let idleTimer: ReturnType<typeof setTimeout> | undefined;
    const resetIdleTimer = () => {
        if (idleTimer) clearTimeout(idleTimer);
        idleTimer = setTimeout(() => {
            if (typeof stream.destroy === 'function') {
                stream.destroy(new Error(`S3 stream stalled for more than ${inactivityMs}ms.`));
            }
        }, inactivityMs);
    };

    resetIdleTimer();
    try {
        for await (const chunk of stream) {
            resetIdleTimer();
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            byteCount += buf.length;
            if (byteCount > params.maxExpectedBytes) {
                if (typeof stream.destroy === 'function') stream.destroy();
                throw new Error(`Object stream exceeded expected size (${params.maxExpectedBytes} bytes).`);
            }
            hash.update(buf);
            if (headerCaptured < headerLimit) {
                const need = headerLimit - headerCaptured;
                const slice = buf.length <= need ? buf : buf.subarray(0, need);
                headerChunks.push(Buffer.from(slice));
                headerCaptured += slice.length;
            }
            params.onChunkProgress?.(byteCount);
        }
    } finally {
        if (idleTimer) clearTimeout(idleTimer);
    }

    return {
        sha256Hex: hash.digest('hex'),
        byteCount,
        header: Buffer.concat(headerChunks),
        etag: cleanResEtag,
        rawEtag: cleanResEtag ? `"${cleanResEtag}"` : undefined,
    };
}

/**
 * Streams a verified Wasabi S3 object directly to a local file descriptor in bounded ~16-64KB chunks
 * without buffering the object in Node.js V8 heap. Enforces `maxBytes`, `AbortSignal`, backpressure,
 * and an inactivity watchdog; removes any partial destination file on failure.
 */
export async function streamS3ObjectToFile(params: {
    key: string;
    destinationPath: string;
    maxBytes: number;
    bucketName?: string;
    signal?: AbortSignal;
    inactivityTimeoutMs?: number;
}): Promise<{ bytesWritten: number; contentType?: string }> {
    const bucket = params.bucketName || S3_BUCKET_NAME || '';
    if (!bucket || !AWS_ACCESS_KEY_ID || !AWS_SECRET_ACCESS_KEY) {
        throw new Error('S3 configuration missing.');
    }
    if (params.signal?.aborted) {
        const abortErr = new Error('Transcription source stream aborted.');
        abortErr.name = 'AbortError';
        throw abortErr;
    }

    const cleanKey = decodeURIComponent(params.key).replace(/^\/+/, '');
    const inactivityMs = params.inactivityTimeoutMs ?? 45_000;

    const res = await s3Client.send(
        new GetObjectCommand({
            Bucket: bucket,
            Key: cleanKey,
        }),
        params.signal ? { abortSignal: params.signal } : undefined
    );

    if (!res.Body) {
        throw new Error('S3 object body is empty.');
    }

    if (typeof res.ContentLength === 'number' && res.ContentLength > params.maxBytes) {
        if (typeof (res.Body as any).destroy === 'function') {
            (res.Body as any).destroy();
        }
        throw new Error(`Source media exceeds maximum allowed size (${params.maxBytes} bytes).`);
    }

    const bodyStream = res.Body as any;
    const writeStream = fs.createWriteStream(params.destinationPath, { mode: 0o600 });
    let bytesWritten = 0;
    let streamError: Error | null = null;

    writeStream.on('error', (err) => {
        streamError = err;
    });

    const onAbort = () => {
        const abortErr = new Error('Transcription source stream aborted.');
        abortErr.name = 'AbortError';
        if (typeof bodyStream.destroy === 'function') {
            bodyStream.destroy(abortErr);
        }
        writeStream.destroy(abortErr);
    };
    if (params.signal) {
        params.signal.addEventListener('abort', onAbort, { once: true });
    }

    let idleTimer: ReturnType<typeof setTimeout> | undefined;
    const resetIdleTimer = () => {
        if (idleTimer) clearTimeout(idleTimer);
        idleTimer = setTimeout(() => {
            if (typeof bodyStream.destroy === 'function') {
                bodyStream.destroy(new Error(`S3 download stream stalled for more than ${inactivityMs}ms.`));
            }
        }, inactivityMs);
    };

    resetIdleTimer();
    try {
        for await (const chunk of bodyStream) {
            resetIdleTimer();
            if (streamError) throw streamError;
            if (params.signal?.aborted) {
                const abortErr = new Error('Transcription source stream aborted.');
                abortErr.name = 'AbortError';
                throw abortErr;
            }

            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            bytesWritten += buf.length;
            if (bytesWritten > params.maxBytes) {
                if (typeof bodyStream.destroy === 'function') bodyStream.destroy();
                throw new Error(`Source media stream exceeded maximum allowed size (${params.maxBytes} bytes).`);
            }

            if (!writeStream.write(buf)) {
                await once(writeStream, 'drain');
            }
        }

        if (streamError) throw streamError;

        await new Promise<void>((resolve, reject) => {
            writeStream.once('finish', () => resolve());
            writeStream.once('error', (err) => reject(err));
            writeStream.end();
        });

        if (bytesWritten <= 0) {
            throw new Error('Downloaded S3 media object is empty.');
        }

        return {
            bytesWritten,
            contentType: res.ContentType,
        };
    } catch (err) {
        writeStream.destroy();
        await fs.promises.unlink(params.destinationPath).catch(() => {});
        throw err;
    } finally {
        if (idleTimer) clearTimeout(idleTimer);
        if (params.signal) {
            params.signal.removeEventListener('abort', onAbort);
        }
    }
}

/**
 * Generates a short-lived presigned GET URL for server-verified S3 objects (e.g. async transcription providers).
 */
export async function createPresignedGetObjectUrl(
    key: string,
    expiresInSeconds: number = 3600,
    bucketName?: string
): Promise<string> {
    const bucket = bucketName || S3_BUCKET_NAME;
    if (!bucket || !AWS_ACCESS_KEY_ID || !AWS_SECRET_ACCESS_KEY || !AWS_REGION) {
        throw new Error('Server configuration error: S3 keys or region missing.');
    }
    const cleanKey = decodeURIComponent(key).replace(/^\/+/, '');
    const clampedExpires = Math.min(Math.max(60, expiresInSeconds), 7200);
    return getSignedUrl(
        s3Client,
        new GetObjectCommand({
            Bucket: bucket,
            Key: cleanKey,
        }),
        { expiresIn: clampedExpires }
    );
}

/**
 * Generates a short-lived Wasabi presigned PUT URL for direct browser-to-Wasabi staging upload.
 * Staging objects default to private ACL; public-read is applied only after server-side promotion.
 */
export async function createPresignedPutUploadUrl(params: {
    key: string;
    contentType: string;
    metadata?: Record<string, string>;
    expiresInSeconds?: number;
    bucketName?: string;
    acl?: 'private' | 'public-read';
}): Promise<{
    uploadUrl: string;
    requiredHeaders: Record<string, string>;
    bucket: string;
    key: string;
    publicUrl: string;
    expiresInSeconds: number;
}> {
    const bucket = params.bucketName || S3_BUCKET_NAME;
    if (!bucket || !AWS_ACCESS_KEY_ID || !AWS_SECRET_ACCESS_KEY || !AWS_REGION) {
        throw new Error('Server configuration error: S3 keys or region missing.');
    }

    const cleanKey = params.key.replace(/^\/+/, '');
    const expiresInSeconds = Math.min(
        Math.max(60, params.expiresInSeconds ?? DEFAULT_PRESIGN_EXPIRES_SECONDS),
        900
    );
    const effectiveAcl = params.acl ?? 'private';

    const command = new PutObjectCommand({
        Bucket: bucket,
        Key: cleanKey,
        ContentType: params.contentType,
        ...(effectiveAcl === 'public-read' ? { ACL: 'public-read' as any } : {}),
        Metadata: params.metadata,
    });

    const uploadUrl = await getSignedUrl(s3Client, command, {
        expiresIn: expiresInSeconds,
    });

    const requiredHeaders: Record<string, string> = {
        'Content-Type': params.contentType,
    };

    try {
        const signedHeadersParam = new URL(uploadUrl).searchParams.get('X-Amz-SignedHeaders') || '';
        const signedHeaderSet = new Set(
            signedHeadersParam
                .split(';')
                .map((h) => h.trim().toLowerCase())
                .filter(Boolean)
        );
        if (effectiveAcl === 'public-read' && signedHeaderSet.has('x-amz-acl')) {
            requiredHeaders['x-amz-acl'] = 'public-read';
        }
        if (params.metadata) {
            for (const [metaKey, metaVal] of Object.entries(params.metadata)) {
                const headerName = `x-amz-meta-${metaKey.toLowerCase()}`;
                if (signedHeaderSet.has(headerName)) {
                    requiredHeaders[headerName] = metaVal;
                }
            }
        }
    } catch {
        // URL parsing fallback: Content-Type is always sent
    }

    return {
        uploadUrl,
        requiredHeaders,
        bucket,
        key: cleanKey,
        publicUrl: `${WASABI_ENDPOINT}/${bucket}/${cleanKey}`,
        expiresInSeconds,
    };
}

export interface DirectUploadSessionClaims {
    v: 1;
    sessionId: string;
    deterministicAssetId: string;
    flow: 'upload' | 'project_asset' | 'project_audio';
    uid: string;
    pid: string | null;
    bucket: string;
    stagingKey: string;
    finalKey: string;
    nonce: string;
    fileName: string;
    mimeType: string;
    mediaCategory: 'image' | 'video' | 'audio' | 'reference';
    expectedSize: number;
    maxAllowedSize: number;
    contentHash: string;
    hasClientSha256: boolean;
    role?: string;
    exp: number;
}

function getUploadSigningSecret(): string {
    const jwtSecret = process.env.HASURA_GRAPHQL_JWT_SECRET || '';
    const s3Secret = process.env.AWS_SECRET_ACCESS_KEY || '';
    const combined = `${jwtSecret}:${s3Secret}`;
    if (!jwtSecret && !s3Secret) {
        throw new Error('Server signing secret is not configured.');
    }
    return combined;
}

export function signDirectUploadSession(claims: DirectUploadSessionClaims): string {
    const payloadB64 = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
    const sigB64 = crypto
        .createHmac('sha256', getUploadSigningSecret())
        .update(payloadB64)
        .digest('base64url');
    return `${payloadB64}.${sigB64}`;
}

export function verifyDirectUploadSession(token: string): DirectUploadSessionClaims | null {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payloadB64, sigB64] = parts;
    if (!payloadB64 || !sigB64) return null;

    try {
        const expectedSig = crypto
            .createHmac('sha256', getUploadSigningSecret())
            .update(payloadB64)
            .digest();
        const actualSig = Buffer.from(sigB64, 'base64url');
        if (expectedSig.length !== actualSig.length || !crypto.timingSafeEqual(expectedSig, actualSig)) {
            return null;
        }

        const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as DirectUploadSessionClaims;
        if (!parsed || parsed.v !== 1 || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
            return null;
        }
        return parsed;
    } catch {
        return null;
    }
}
