import { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import { v4 as uuidv4 } from 'uuid';

const AWS_ACCESS_KEY_ID = process.env.AWS_ACCESS_KEY_ID;
const AWS_SECRET_ACCESS_KEY = process.env.AWS_SECRET_ACCESS_KEY;
const S3_BUCKET_NAME = process.env.AWS_S3_BUCKET_NAME || process.env.S3_BUCKET_NAME;
const AWS_REGION = process.env.AWS_REGION;
const WASABI_ENDPOINT = "https://s3.eu-south-1.wasabisys.com";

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
});

export async function uploadToS3(buffer: Buffer, contentType: string, projectId: string, extension: string = 'mp3'): Promise<string> {
    if (!S3_BUCKET_NAME) throw new Error("S3_BUCKET_NAME is not defined");

    const objectKey = `studio-uploads/${projectId}/${uuidv4()}.${extension}`;

    const uploadParams = {
        Bucket: S3_BUCKET_NAME,
        Key: objectKey,
        Body: buffer,
        ContentType: contentType,
        ACL: 'public-read' as any,
    };

    await s3Client.send(new PutObjectCommand(uploadParams));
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
    bucketName: string = S3_BUCKET_NAME || ''
): Promise<{ buffer: Buffer; contentType?: string }> {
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

    const res = await s3Client.send(command);
    if (!res.Body) {
        throw new Error(`الملف المطلوب غير موجود في وحدة التخزين السحابية (Key: ${cleanKey})`);
    }

    const stream = res.Body as any;
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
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
export async function headS3Object(
    key: string,
    bucketName: string = S3_BUCKET_NAME || ''
): Promise<{ exists: boolean; contentLength?: number; contentType?: string }> {
    if (!bucketName || !AWS_ACCESS_KEY_ID || !AWS_SECRET_ACCESS_KEY) {
        return { exists: false };
    }
    const cleanKey = decodeURIComponent(key).replace(/^\/+/, '');
    try {
        const res = await s3Client.send(
            new HeadObjectCommand({
                Bucket: bucketName,
                Key: cleanKey,
            })
        );
        return {
            exists: true,
            contentLength: res.ContentLength,
            contentType: res.ContentType,
        };
    } catch {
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
}): Promise<{ url: string; key: string; reused: boolean }> {
    const bucket = params.bucketName || S3_BUCKET_NAME;
    if (!bucket) throw new Error('S3_BUCKET_NAME is not defined');

    const cleanKey = params.key.replace(/^\/+/, '');
    const head = await headS3Object(cleanKey, bucket);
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
        })
    );

    return {
        url: `${WASABI_ENDPOINT}/${bucket}/${cleanKey}`,
        key: cleanKey,
        reused: false,
    };
}
