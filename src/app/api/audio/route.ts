
import { NextRequest, NextResponse } from 'next/server';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { Readable } from 'stream';

export const runtime = 'nodejs'; // Required for streaming

const AWS_ACCESS_KEY_ID = process.env.AWS_ACCESS_KEY_ID;
const AWS_SECRET_ACCESS_KEY = process.env.AWS_SECRET_ACCESS_KEY;
const S3_BUCKET_NAME = process.env.S3_BUCKET_NAME || process.env.AWS_S3_BUCKET_NAME;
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

    if (!key) {
        return NextResponse.json({ error: 'Missing key parameter' }, { status: 400 });
    }

    try {
        const command = new GetObjectCommand({
            Bucket: S3_BUCKET_NAME,
            Key: key,
        });

        const s3Response = await s3Client.send(command);

        if (!s3Response.Body) {
            return NextResponse.json({ error: 'File not found' }, { status: 404 });
        }

        // Convert the S3 stream to a Web Stream or Node Stream compatible with NextResponse
        // in Next.js 13+ with App Router (Node runtime), we can pass the stream directly if it's compatible
        // S3 .Body is a specialized stream. Often explicitly converting to web stream or using 'stream' helpers is safer.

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
        });

        return new NextResponse(stream, {
            headers: {
                'Content-Type': s3Response.ContentType || 'audio/mpeg',
                'Content-Length': s3Response.ContentLength?.toString() || '',
                'Cache-Control': 'public, max-age=31536000, immutable',
            },
        });

    } catch (error: any) {
        console.error('Proxy Error:', error);
        return NextResponse.json({ error: 'Failed to fetch audio' }, { status: 500 });
    }
}
