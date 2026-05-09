import { NextRequest, NextResponse } from 'next/server';

function guessMime(u: string) {
    const p = u.split('?')[0].toLowerCase();
    if (p.endsWith('.wav')) return 'audio/wav';
    if (p.endsWith('.mp3')) return 'audio/mpeg';
    if (p.endsWith('.m4a')) return 'audio/mp4';
    if (p.endsWith('.mp4')) return 'video/mp4';
    if (p.endsWith('.webm')) return 'video/webm';
    if (p.endsWith('.mov')) return 'video/quicktime';
    if (p.endsWith('.png')) return 'image/png';
    if (p.endsWith('.jpg') || p.endsWith('.jpeg')) return 'image/jpeg';
    if (p.endsWith('.webp')) return 'image/webp';
    if (p.endsWith('.gif')) return 'image/gif';
    return 'application/octet-stream';
}

export async function GET(request: NextRequest) {
    const url = request.nextUrl.searchParams.get('url');
    if (!url) return NextResponse.json({ error: 'Missing url parameter' }, { status: 400 });

    try {
        let targetUrl = url;

        // ✅ relative -> internal HTTP (fix SSL wrong version)
        if (url.startsWith('/')) {
            const port = process.env.PORT || 3000;
            targetUrl = `http://127.0.0.1:${port}${url}`;
        }

        const parsed = new URL(targetUrl);
        if (!['http:', 'https:'].includes(parsed.protocol)) {
            return NextResponse.json({ error: 'Invalid url protocol' }, { status: 400 });
        }

        const range = request.headers.get('range') || undefined;

        // ✅ forward auth context if needed (only for our own backend)
        const headersToUpstream: Record<string, string> = {};
        
        // Do NOT send our app's cookies/auth to S3, it will cause 403 Forbidden
        const isS3 = parsed.hostname.includes('amazonaws.com') || parsed.hostname.includes('wasabisys.com');
        if (!isS3) {
            const cookie = request.headers.get('cookie');
            if (cookie) headersToUpstream.cookie = cookie;
            const auth = request.headers.get('authorization');
            if (auth) headersToUpstream.authorization = auth;
        }

        // Always forward User-Agent and Referer to bypass hotlink protection on S3
        const userAgent = request.headers.get('user-agent');
        if (userAgent) headersToUpstream['user-agent'] = userAgent;
        
        const referer = request.headers.get('referer');
        if (referer) headersToUpstream.referer = referer;

        if (range) headersToUpstream.range = range;

        const upstream = await fetch(targetUrl, {
            redirect: 'follow',
            headers: Object.keys(headersToUpstream).length ? headersToUpstream : undefined,
        });

        if (!upstream.ok) {
            console.error(`Proxy upstream error: ${upstream.status} ${upstream.statusText}`, { targetUrl });
            return NextResponse.json({ error: 'Upstream fetch failed' }, { status: upstream.status });
        }

        const ct = upstream.headers.get('content-type') || guessMime(targetUrl);

        const headers = new Headers();
        headers.set('Content-Type', ct);
        headers.set('Cache-Control', 'public, max-age=31536000, immutable');

        // forward streaming headers (useful for waveform/seek)
        const contentRange = upstream.headers.get('content-range');
        const acceptRanges = upstream.headers.get('accept-ranges');
        const contentLength = upstream.headers.get('content-length');
        if (acceptRanges) headers.set('Accept-Ranges', acceptRanges);
        if (contentRange) headers.set('Content-Range', contentRange);
        if (contentLength) headers.set('Content-Length', contentLength);

        return new NextResponse(upstream.body, {
            status: upstream.status,
            headers,
        });
    } catch (err: any) {
        console.error('Proxy error:', err);
        return NextResponse.json({ error: 'Failed to fetch file' }, { status: 500 });
    }
}
