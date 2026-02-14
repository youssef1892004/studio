import { NextRequest, NextResponse } from 'next/server';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { s3Client } from '@/lib/s3-server';

export async function GET(request: NextRequest) {
    const searchParams = request.nextUrl.searchParams;
    const url = searchParams.get('url');

    if (!url) {
        return NextResponse.json({ error: 'Missing url parameter' }, { status: 400 });
    }

    try {
        // [Universal Fix] Use standard fetch instead of S3 client
        // This supports ANY public URL (S3, Cloudinary, Localhost, etc.)

        let targetUrl = url;

        // Handle relative URLs (e.g. /api/audio?key=...) by resolving against the request origin
        if (url.startsWith('/')) {
            targetUrl = new URL(url, request.url).toString();
        }

        const response = await fetch(targetUrl);

        if (!response.ok) {
            console.error(`Proxy upstream error: ${response.status} ${response.statusText}`);
            return NextResponse.json({ error: 'Upstream file not found' }, { status: response.status });
        }

        // Return the stream directly
        return new NextResponse(response.body, {
            headers: {
                'Content-Type': response.headers.get('Content-Type') || 'audio/mpeg',
                'Cache-Control': 'public, max-age=31536000, immutable',
            },
        });

    } catch (error: any) {
        console.error('Proxy error:', error);
        return NextResponse.json({ error: 'Failed to fetch file' }, { status: 500 });
    }
}
