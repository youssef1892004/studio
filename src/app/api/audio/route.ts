
import { NextRequest, NextResponse } from 'next/server';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { Readable } from 'stream';

export const runtime = 'nodejs'; // Required for streaming

const AWS_ACCESS_KEY_ID = process.env.AWS_ACCESS_KEY_ID;
const AWS_SECRET_ACCESS_KEY = process.env.AWS_SECRET_ACCESS_KEY;
const S3_BUCKET_NAME = process.env.AWS_S3_BUCKET_NAME || process.env.S3_BUCKET_NAME;
const AWS_REGION = process.env.AWS_REGION;
const WASABI_ENDPOINT = "https://s3.eu-south-1.wasabisys.com";

const s3Client = new S3Client({
    region: AWS_REGION,
    endpoint: WASABI_ENDPOINT,
    credentials: {
        accessKeyId: AWS_ACCESS_KEY_ID!,
        secretAccessKey: AWS_SECRET_ACCESS_KEY!,
    },
    forcePathStyle: true
});

export async function GET(request: NextRequest) {
    const searchParams = request.nextUrl.searchParams;
    const key = searchParams.get('key');

    if (!key || key.includes('..') || key.startsWith('/')) {
        return NextResponse.json({ error: 'Missing or invalid key parameter' }, { status: 400 });
    }

    try {
        const command = new GetObjectCommand({
            Bucket: S3_BUCKET_NAME,
            Key: key,
            Range: request.headers.get('range') || undefined,
        });

        const s3Response = await s3Client.send(command);

        if (!s3Response.Body) {
            return NextResponse.json({ error: 'File not found' }, { status: 404 });
        }

        // For nodejs runtime, we can create a ReadableStream from the node stream
        const nodeStream = s3Response.Body as Readable;

        const iterator = nodeStream[Symbol.asyncIterator]();
        const stream = new ReadableStream({
            async pull(controller) {
                const { value, done } = await iterator.next();
                if (done) {
                    controller.close();
                } else {
                    controller.enqueue(value);
                }
            },
            cancel() {
                if (typeof nodeStream.destroy === 'function') {
                    nodeStream.destroy();
                }
            },
        });

        const headers: Record<string, string> = {
            'Content-Type': s3Response.ContentType || 'audio/mpeg',
            'Cache-Control': 'public, max-age=31536000, immutable',
            'Accept-Ranges': 'bytes',
            'Cross-Origin-Resource-Policy': 'cross-origin',
            'Access-Control-Allow-Origin': '*',
        };

        if (s3Response.ContentLength) {
            headers['Content-Length'] = s3Response.ContentLength.toString();
        }
        if (s3Response.ContentRange) {
            headers['Content-Range'] = s3Response.ContentRange;
        }

        return new NextResponse(stream, {
            status: s3Response.ContentRange ? 206 : 200,
            headers,
        });

    } catch (error: any) {
        console.error('Proxy Error:', error);
        return NextResponse.json({ error: 'Failed to fetch audio' }, { status: 500 });
    }
}
