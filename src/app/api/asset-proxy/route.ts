import { NextRequest, NextResponse } from 'next/server';
import { S3Client, GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';

// Environment variables
const AWS_ACCESS_KEY_ID = process.env.AWS_ACCESS_KEY_ID;
const AWS_SECRET_ACCESS_KEY = process.env.AWS_SECRET_ACCESS_KEY;
const S3_BUCKET_NAME = process.env.AWS_S3_BUCKET_NAME || process.env.S3_BUCKET_NAME;
const AWS_REGION = process.env.AWS_REGION;
const WASABI_ENDPOINT = "https://s3.eu-south-1.wasabisys.com";

function guessMime(u: string) {
    const p = u.split('?')[0].toLowerCase();
    if (p.endsWith('.mp4')) return 'video/mp4';
    if (p.endsWith('.webm')) return 'video/webm';
    if (p.endsWith('.mov')) return 'video/quicktime';
    if (p.endsWith('.m4a')) return 'audio/mp4';
    if (p.endsWith('.mp3')) return 'audio/mpeg';
    if (p.endsWith('.wav')) return 'audio/wav';
    if (p.endsWith('.ogg')) return 'audio/ogg';
    if (p.endsWith('.aac')) return 'audio/aac';
    if (p.endsWith('.png')) return 'image/png';
    if (p.endsWith('.jpg') || p.endsWith('.jpeg')) return 'image/jpeg';
    if (p.endsWith('.webp')) return 'image/webp';
    if (p.endsWith('.gif')) return 'image/gif';
    if (p.endsWith('.svg')) return 'image/svg+xml';
    return 'application/octet-stream';
}

function resolveProxyContentType(s3ContentType: string | undefined, fileUrl: string): string {
    if (s3ContentType && s3ContentType.trim() && s3ContentType !== 'application/octet-stream') {
        return s3ContentType;
    }
    return guessMime(fileUrl);
}

export const dynamic = 'force-dynamic';

/**
 * Trusted external stock media host suffixes (SSRF allowlist)
 */
const ALLOWED_EXTERNAL_HOST_SUFFIXES = [
    'pixabay.com',
    'cdn.pixabay.com',
    'vimeocdn.com',
    'images.unsplash.com',
    'commondatastorage.googleapis.com',
    'sfxmint.com',
    'dl.sfxmint.com',
    'cdn.sfxmint.com',
];

function isAllowedExternalHost(parsedUrl: URL): boolean {
    if (parsedUrl.protocol !== 'https:') return false;
    if (parsedUrl.username || parsedUrl.password) return false;
    const host = parsedUrl.hostname.toLowerCase();

    // Reject internal/private IP ranges (SSRF protection)
    if (
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '::1' ||
        host === '169.254.169.254' ||
        host.startsWith('10.') ||
        host.startsWith('192.168.') ||
        /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host)
    ) {
        return false;
    }

    return ALLOWED_EXTERNAL_HOST_SUFFIXES.some(s => host === s || host.endsWith(`.${s}`));
}

async function handleExternalStream(fileUrl: string, request: NextRequest) {
    const parsedUrl = new URL(fileUrl);
    if (!isAllowedExternalHost(parsedUrl)) {
        console.warn('[asset-proxy] Blocked unallowed external host:', parsedUrl.hostname);
        return NextResponse.json({ error: 'External host not allowed' }, { status: 403 });
    }

    const range = request.headers.get('range');
    let forwardRange = range || undefined;
    const CHUNK_SIZE = 4 * 1024 * 1024; // 4 MB chunk (balances fast seeking with HTTP/2 & browser cache stability)
    if (range && range.startsWith('bytes=')) {
        const rangeSpec = range.replace('bytes=', '').trim();
        const [startStr, endStr] = rangeSpec.split('-');
        const start = parseInt(startStr, 10);
        const end = endStr ? parseInt(endStr, 10) : NaN;

        if (!isNaN(start)) {
            if (isNaN(end) || (end - start + 1) > CHUNK_SIZE) {
                const boundedEnd = start + CHUNK_SIZE - 1;
                forwardRange = `bytes=${start}-${boundedEnd}`;
            }
        }
    }

    const fetchHeaders: HeadersInit = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': '*/*',
    };
    if (forwardRange) {
        fetchHeaders['Range'] = forwardRange;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20000);

    let remoteRes: Response;
    try {
        remoteRes = await fetch(fileUrl, {
            method: request.method === 'HEAD' ? 'HEAD' : 'GET',
            headers: fetchHeaders,
            signal: controller.signal,
            redirect: 'follow',
        });
    } catch (err: any) {
        clearTimeout(timeoutId);
        console.error('[asset-proxy] External fetch failed:', fileUrl, err?.message);
        return NextResponse.json({ error: 'Failed to fetch external asset', details: err?.message }, { status: 502 });
    }
    clearTimeout(timeoutId);

    // Validate redirect destination against host allowlist
    if (remoteRes.url) {
        try {
            const redirectedUrl = new URL(remoteRes.url);
            if (!isAllowedExternalHost(redirectedUrl)) {
                console.error('[asset-proxy] Redirected to unapproved host:', remoteRes.url);
                return NextResponse.json({ error: 'Redirected to unapproved host' }, { status: 403 });
            }
        } catch {
            return NextResponse.json({ error: 'Invalid redirect URL' }, { status: 400 });
        }
    }

    if (!remoteRes.ok && remoteRes.status !== 206 && remoteRes.status !== 304) {
        console.warn(`[asset-proxy] External source returned HTTP ${remoteRes.status} for ${fileUrl}`);
        return NextResponse.json(
            { error: 'External media not available', status: remoteRes.status },
            { status: remoteRes.status === 404 ? 404 : 502 }
        );
    }

    const headers: Record<string, string> = {
        'Access-Control-Allow-Origin': '*',
        'Cross-Origin-Resource-Policy': 'cross-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Content-Type': remoteRes.headers.get('content-type') || guessMime(fileUrl),
        'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
        'Accept-Ranges': 'bytes',
    };

    const contentRange = remoteRes.headers.get('content-range');
    const contentLength = remoteRes.headers.get('content-length');
    const etag = remoteRes.headers.get('etag');

    if (contentRange) headers['Content-Range'] = contentRange;
    if (contentLength) headers['Content-Length'] = contentLength;
    if (etag) headers['ETag'] = etag;

    if (request.method === 'HEAD') {
        return new NextResponse(null, {
            status: remoteRes.status === 206 ? 206 : 200,
            headers: headers as any,
        });
    }

    return new NextResponse(remoteRes.body, {
        status: remoteRes.status === 206 || contentRange ? 206 : 200,
        headers: headers as any,
    });
}

const s3Client = new S3Client({
    region: AWS_REGION,
    endpoint: WASABI_ENDPOINT,
    credentials: {
        accessKeyId: AWS_ACCESS_KEY_ID || '',
        secretAccessKey: AWS_SECRET_ACCESS_KEY || '',
    },
    forcePathStyle: true,
});

export async function GET(request: NextRequest) {
    try {
        const { searchParams } = new URL(request.url);
        const fileUrl = searchParams.get('url');

        if (!fileUrl) {
            return NextResponse.json({ error: 'Missing url parameter' }, { status: 400 });
        }

        // Guard: Handle relative URLs by redirecting to original path
        if (fileUrl.startsWith('/')) {
            return NextResponse.redirect(new URL(fileUrl, request.url));
        }

        // Guard: Reject non-http URLs (UUIDs, Raw Keys)
        if (!fileUrl.startsWith('http://') && !fileUrl.startsWith('https://')) {
            console.error('[asset-proxy] Rejected non-http url:', fileUrl);
            return NextResponse.json({ error: 'Invalid asset URL' }, { status: 400 });
        }

        let parsedUrl: URL;
        try {
            parsedUrl = new URL(fileUrl);
        } catch (e: any) {
            return NextResponse.json({ error: 'Invalid URL format' }, { status: 400 });
        }

        // Branch 1: Approved External Media (Pixabay CDN, Unsplash, Google Storage)
        if (isAllowedExternalHost(parsedUrl)) {
            return await handleExternalStream(fileUrl, request);
        }

        // Branch 2: Wasabi / S3 Storage
        if (!S3_BUCKET_NAME || !AWS_REGION || !AWS_ACCESS_KEY_ID || !AWS_SECRET_ACCESS_KEY) {
            return NextResponse.json({ error: 'Server configuration error' }, { status: 500 });
        }

        // URL parser based extraction for robust S3 / Wasabi parsing
        console.log(
            "[ASSET_PROXY]", 
            fileUrl, 
            "Range:", request.headers.get("range"),
            "Dest:", request.headers.get("sec-fetch-dest"),
            "Ref:", request.headers.get("referer")
        );

        let key = '';
        try {
            const parsedUrl = new URL(fileUrl);
            const pathName = parsedUrl.pathname.replace(/^\/+/, ''); // Remove leading slash

            // Check if subdomain (vhost) contains the bucket name
            if (parsedUrl.host.startsWith(`${S3_BUCKET_NAME}.`)) {
                key = pathName;
            } else {
                // Path-style: e.g. /bucket-name/uploads/...
                const [bucketFromPath, ...rest] = pathName.split('/');
                if (bucketFromPath === S3_BUCKET_NAME) {
                    key = rest.join('/');
                } else {
                    // Fallback assuming everything after the first slash is the key,
                    // If bucket isn't explicitly matched, just take the whole path 
                    // which is what we need if the bucket is hidden behind a CDN proxy.
                    key = pathName;
                }
            }
        } catch (e: any) {
            console.error('[asset-proxy] URL parsing failed for', fileUrl, e.message);
            return NextResponse.json({ error: 'Invalid URL format' }, { status: 400 });
        }

        if (!key) {
            return NextResponse.json({ error: 'Empty file key' }, { status: 400 });
        }

        // Decode URI components in case the key has spaces or special chars
        key = decodeURIComponent(key);

        if (key.includes('..')) {
            return NextResponse.json({ error: 'Invalid file key traversal' }, { status: 400 });
        }

        // Guard: Reject keys that do not match valid storage references (e.g. arbitrary text/scene headlines leaked as keys)
        const cleanKey = key.split('?')[0].split('#')[0];
        const hasValidKeyExtension = /\.(mp4|webm|mov|mkv|avi|m4v|mp3|wav|ogg|m4a|aac|flac|png|jpg|jpeg|webp|gif|svg|json|bin)$/i.test(cleanKey);
        const isUuidKey = /^[a-f0-9-]{36}(\.[a-zA-Z0-9]+)?$/i.test(cleanKey.split('/').pop() || '');
        if (!hasValidKeyExtension && !isUuidKey) {
            console.warn('[asset-proxy] Rejected S3 key without valid media extension or UUID structure:', key);
            return NextResponse.json({ error: 'Invalid asset reference format' }, { status: 400 });
        }

        console.log('[asset-proxy] Extracted key:', key, 'from:', fileUrl);


        const range = request.headers.get('range'); // Capture Client Range Request
        let forwardRange = range || undefined;

        // Smooth Video Streaming Optimization:
        // Limit open-ended or excessively large Range requests to 2.5MB slices.
        // This avoids transferring 30MB+ in a single blocking response, eliminating video stuttering and 8+ second latency.
        const CHUNK_SIZE = 4 * 1024 * 1024; // 4 MB chunk (balances fast seeking with HTTP/2 & browser cache stability)
        if (range && range.startsWith('bytes=')) {
            const rangeSpec = range.replace('bytes=', '').trim();
            const [startStr, endStr] = rangeSpec.split('-');
            const start = parseInt(startStr, 10);
            const end = endStr ? parseInt(endStr, 10) : NaN;

            if (!isNaN(start)) {
                if (isNaN(end) || (end - start + 1) > CHUNK_SIZE) {
                    const boundedEnd = start + CHUNK_SIZE - 1;
                    forwardRange = `bytes=${start}-${boundedEnd}`;
                }
            }
        }

        const command = new GetObjectCommand({
            Bucket: S3_BUCKET_NAME,
            Key: key,
            Range: forwardRange, // Forward bounded chunk to S3
        });

        let response;
        try {
            response = await s3Client.send(command);
        } catch (sendErr: any) {
            const errCode = sendErr?.Code || sendErr?.name;
            if ((errCode === 'InvalidRange' || errCode === 'InvalidRangeRequest') && forwardRange !== range) {
                // If bounded chunk exceeded file size or hit EOF, retry with original range
                const fallbackCommand = new GetObjectCommand({
                    Bucket: S3_BUCKET_NAME,
                    Key: key,
                    Range: range || undefined,
                });
                response = await s3Client.send(fallbackCommand);
            } else {
                throw sendErr;
            }
        }

        if (!response.Body) {
            return NextResponse.json({ error: 'File not found' }, { status: 404 });
        }

        // Convert stream to Web Response safely handling client aborts
        const nodeStream = response.Body as any;
        const stream = new ReadableStream({
            async start(controller) {
                try {
                    for await (const chunk of nodeStream) {
                        controller.enqueue(chunk);
                    }
                    controller.close();
                } catch (e: any) {
                    if (e?.code === 'ERR_INVALID_STATE') {
                        // Client aborted the request, ignore
                        return;
                    }
                    controller.error(e);
                }
            },
            cancel() {
                if (typeof nodeStream.destroy === 'function') {
                    nodeStream.destroy();
                }
            }
        });

        const headers: Record<string, string> = {
            'Access-Control-Allow-Origin': '*',
            'Cross-Origin-Resource-Policy': 'cross-origin', // Required for require-corp COEP
            'Cross-Origin-Embedder-Policy': 'require-corp',
            'Cross-Origin-Opener-Policy': 'same-origin',
            'Content-Type': resolveProxyContentType(response.ContentType, fileUrl),
            'Cache-Control': 'public, max-age=31536000, immutable',
        };

        // Forward Critical Streaming Headers
        if (response.ContentRange) headers['Content-Range'] = response.ContentRange;
        if (response.ContentLength) headers['Content-Length'] = response.ContentLength.toString();
        // Always advertise range support so browsers don't need a prior 200 probe
        headers['Accept-Ranges'] = response.AcceptRanges || 'bytes';
        if (response.ETag) headers['ETag'] = response.ETag;

        return new NextResponse(stream, {
            status: response.ContentRange ? 206 : 200, // Partial or Full
            headers: headers as any
        });

    } catch (error: any) {
        // Classify S3 / Wasabi error codes so clients receive correct HTTP status
        // instead of a blanket 500 that masks the real cause.
        const s3Code: string = error?.Code || error?.name || '';
        const s3Key: string = error?.Key || '';

        if (s3Code === 'NoSuchKey' || s3Code === 'NotFound') {
            console.error(`[asset-proxy] 404 NoSuchKey: key='${s3Key}'`, { requestId: error?.$metadata?.requestId });
            return NextResponse.json(
                { error: 'Asset not found', code: 'NO_SUCH_KEY', key: s3Key },
                { status: 404 }
            );
        }

        if (s3Code === 'NoSuchBucket') {
            console.error(`[asset-proxy] 404 NoSuchBucket`, { requestId: error?.$metadata?.requestId });
            return NextResponse.json(
                { error: 'Storage bucket not found', code: 'NO_SUCH_BUCKET' },
                { status: 404 }
            );
        }

        if (s3Code === 'AccessDenied' || s3Code === 'Forbidden') {
            console.error(`[asset-proxy] 403 AccessDenied: key='${s3Key}'`);
            return NextResponse.json(
                { error: 'Access denied to asset', code: 'ACCESS_DENIED', key: s3Key },
                { status: 403 }
            );
        }

        if (s3Code === 'InvalidRange' || s3Code === 'InvalidRangeRequest') {
            console.error(`[asset-proxy] 416 InvalidRange: key='${s3Key}'`);
            return NextResponse.json(
                { error: 'Invalid range request', code: 'INVALID_RANGE' },
                { status: 416 }
            );
        }

        // Unknown error — log full details for diagnosis, return 500
        console.error("[asset-proxy] Unhandled proxy error:", {
            code: s3Code,
            key: s3Key,
            message: error?.message,
            requestId: error?.$metadata?.requestId,
        });
        return NextResponse.json({ error: 'Failed to fetch file', code: s3Code || 'UNKNOWN' }, { status: 500 });
    }
}

export async function HEAD(request: NextRequest) {
    try {
        const { searchParams } = new URL(request.url);
        const fileUrl = searchParams.get('url');

        if (!fileUrl) {
            return new NextResponse(null, { status: 400 });
        }

        let parsedUrl: URL;
        try {
            parsedUrl = new URL(fileUrl);
        } catch {
            return new NextResponse(null, { status: 400 });
        }

        if (isAllowedExternalHost(parsedUrl)) {
            return await handleExternalStream(fileUrl, request);
        }

        if (!S3_BUCKET_NAME) {
            return new NextResponse(null, { status: 400 });
        }
        const pathName = parsedUrl.pathname.replace(/^\/+/, '');
        let key = pathName;
        if (!parsedUrl.host.startsWith(`${S3_BUCKET_NAME}.`)) {
            const [bucketFromPath, ...rest] = pathName.split('/');
            if (bucketFromPath === S3_BUCKET_NAME) {
                key = rest.join('/');
            }
        }
        key = decodeURIComponent(key);

        const command = new HeadObjectCommand({
            Bucket: S3_BUCKET_NAME,
            Key: key,
        });

        const response = await s3Client.send(command);

        const headers: Record<string, string> = {
            'Access-Control-Allow-Origin': '*',
            'Cross-Origin-Resource-Policy': 'cross-origin',
            'Content-Type': resolveProxyContentType(response.ContentType, fileUrl),
            'Content-Length': response.ContentLength ? response.ContentLength.toString() : '0',
            'Accept-Ranges': 'bytes',
            'Cache-Control': 'public, max-age=31536000, immutable',
        };
        if (response.ETag) headers['ETag'] = response.ETag;

        return new NextResponse(null, { status: 200, headers: headers as any });
    } catch {
        return new NextResponse(null, { status: 404 });
    }
}
