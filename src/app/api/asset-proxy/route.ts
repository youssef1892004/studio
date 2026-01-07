import { NextRequest, NextResponse } from 'next/server';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';

// Environment variables
const AWS_ACCESS_KEY_ID = process.env.AWS_ACCESS_KEY_ID;
const AWS_SECRET_ACCESS_KEY = process.env.AWS_SECRET_ACCESS_KEY;
const S3_BUCKET_NAME = process.env.AWS_S3_BUCKET_NAME;
const AWS_REGION = process.env.AWS_REGION;
const WASABI_ENDPOINT = "https://s3.eu-south-1.wasabisys.com";

export async function GET(request: NextRequest) {
    try {
        const { searchParams } = new URL(request.url);
        const fileUrl = searchParams.get('url');

        if (!fileUrl) {
            return NextResponse.json({ error: 'Missing url parameter' }, { status: 400 });
        }

        if (!S3_BUCKET_NAME || !AWS_REGION || !AWS_ACCESS_KEY_ID || !AWS_SECRET_ACCESS_KEY) {
            return NextResponse.json({ error: 'Server configuration error' }, { status: 500 });
        }

        // Guard: Reject non-http URLs (UUIDs, Raw Keys)
        if (!fileUrl.startsWith('http://') && !fileUrl.startsWith('https://')) {
            console.error('[asset-proxy] Rejected non-http url:', fileUrl);
            return NextResponse.json({ error: 'Invalid asset URL' }, { status: 400 });
        }

        // Extract Key from URL
        // URL format: https://s3.eu-south-1.wasabisys.com/BUCKET_NAME/KEY
        // or https://BUCKET_NAME.s3.eu-south-1.wasabisys.com/KEY

        let key = '';
        if (fileUrl.includes(S3_BUCKET_NAME)) {
            // Simple extraction logic
            const parts = fileUrl.split(S3_BUCKET_NAME + '/');
            if (parts.length > 1) {
                key = parts[1];
            } else {
                // Try virtual host style
                const vhostParts = fileUrl.split('.wasabisys.com/');
                if (vhostParts.length > 1) {
                    key = vhostParts[1];
                }
            }
        }

        if (!key) {
            // Fallback: try to extract everything after the last slash if it looks like a simple filename, 
            // but we need the full path (studio-uploads/...).
            // Let's assume the URL structure we generated: .../BUCKET/studio-uploads/...
            const splitByBucket = fileUrl.split(`/${S3_BUCKET_NAME}/`);
            if (splitByBucket.length > 1) {
                key = splitByBucket[1];
            } else {
                return NextResponse.json({ error: 'Invalid file URL format' }, { status: 400 });
            }
        }

        // Decode URI components in case the key has spaces or special chars
        key = decodeURIComponent(key);

        const s3Client = new S3Client({
            region: AWS_REGION,
            endpoint: WASABI_ENDPOINT,
            credentials: {
                accessKeyId: AWS_ACCESS_KEY_ID,
                secretAccessKey: AWS_SECRET_ACCESS_KEY,
            }
        });

        const range = request.headers.get('range'); // Capture Client Range Request

        const command = new GetObjectCommand({
            Bucket: S3_BUCKET_NAME,
            Key: key,
            Range: range || undefined, // Forward to S3
        });

        const response = await s3Client.send(command);

        if (!response.Body) {
            return NextResponse.json({ error: 'File not found' }, { status: 404 });
        }

        // Convert stream to Web Response
        // @ts-ignore
        const stream = response.Body.transformToWebStream();

        const headers: Record<string, string> = {
            'Access-Control-Allow-Origin': '*',
            'Cross-Origin-Resource-Policy': 'cross-origin', // Required for require-corp COEP
            'Content-Type': response.ContentType || 'application/octet-stream',
            'Cache-Control': 'public, max-age=31536000, immutable',
        };

        // Forward Critical Streaming Headers
        if (response.ContentRange) headers['Content-Range'] = response.ContentRange;
        if (response.ContentLength) headers['Content-Length'] = response.ContentLength.toString();
        if (response.AcceptRanges) headers['Accept-Ranges'] = response.AcceptRanges;
        if (response.ETag) headers['ETag'] = response.ETag;

        return new NextResponse(stream, {
            status: response.ContentRange ? 206 : 200, // Partial or Full
            headers: headers as any
        });

    } catch (error: any) {
        console.error("Proxy error:", error);
        return NextResponse.json({ error: 'Failed to fetch file' }, { status: 500 });
    }
}
