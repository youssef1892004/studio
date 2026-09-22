import { NextRequest, NextResponse } from 'next/server';
import { validateUrlForSSRF } from '@/lib/ssrf-guard';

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

const MAX_REDIRECTS = 3;

export async function GET(request: NextRequest) {
  const rawUrl = request.nextUrl.searchParams.get('url');
  if (!rawUrl) {
    return NextResponse.json({ error: 'Missing url parameter' }, { status: 400 });
  }

  // Reject relative paths immediately — do not loopback to 127.0.0.1
  if (rawUrl.startsWith('/')) {
    return NextResponse.json({ error: 'Relative URLs are not permitted' }, { status: 400 });
  }

  // Initial SSRF validation
  const validation = await validateUrlForSSRF(rawUrl);
  if (!validation.valid || !validation.url) {
    console.warn('[SSRF Guard] Blocked request to:', rawUrl, 'Reason:', validation.reason);
    return NextResponse.json(
      { error: 'Forbidden URL target', details: validation.reason },
      { status: 400 }
    );
  }

  try {
    let currentUrl = validation.url.toString();
    let redirectCount = 0;
    let upstreamResponse: Response | null = null;

    // Safe fetch loop with manual redirect validation
    while (redirectCount <= MAX_REDIRECTS) {
      // Build safe forward headers: DO NOT forward cookies or authorization to upstream
      const forwardHeaders: Record<string, string> = {};

      const range = request.headers.get('range');
      if (range) forwardHeaders['range'] = range;

      const userAgent = request.headers.get('user-agent');
      if (userAgent) forwardHeaders['user-agent'] = userAgent;

      const accept = request.headers.get('accept');
      if (accept) forwardHeaders['accept'] = accept;

      const res = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual', // Never follow redirects automatically
        headers: forwardHeaders,
      });

      // Handle Redirects safely
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        redirectCount++;
        if (redirectCount > MAX_REDIRECTS) {
          return NextResponse.json({ error: 'Too many redirects' }, { status: 502 });
        }

        const location = res.headers.get('location');
        if (!location) {
          return NextResponse.json({ error: 'Redirect missing Location header' }, { status: 502 });
        }

        // Resolve relative redirect against currentUrl
        const resolvedRedirect = new URL(location, currentUrl).toString();

        // Validate EVERY redirect destination against the exact same SSRF policy
        const redirectValidation = await validateUrlForSSRF(resolvedRedirect);
        if (!redirectValidation.valid || !redirectValidation.url) {
          console.warn(
            '[SSRF Guard] Blocked redirect to:',
            resolvedRedirect,
            'Reason:',
            redirectValidation.reason
          );
          return NextResponse.json(
            { error: 'Redirect destination rejected by security policy', details: redirectValidation.reason },
            { status: 403 }
          );
        }

        currentUrl = redirectValidation.url.toString();
        continue;
      }

      upstreamResponse = res;
      break;
    }

    if (!upstreamResponse) {
      return NextResponse.json({ error: 'Failed to obtain upstream response' }, { status: 502 });
    }

    if (!upstreamResponse.ok) {
      console.error(
        `[Proxy Error] Upstream status ${upstreamResponse.status} ${upstreamResponse.statusText}`,
        { targetUrl: currentUrl }
      );
      return NextResponse.json(
        { error: 'Upstream fetch failed' },
        { status: upstreamResponse.status >= 400 && upstreamResponse.status < 500 ? 502 : upstreamResponse.status }
      );
    }

    const contentType = upstreamResponse.headers.get('content-type') || guessMime(currentUrl);

    const headers = new Headers();
    headers.set('Content-Type', contentType);
    headers.set('Cache-Control', 'public, max-age=31536000, immutable');
    headers.set('X-Content-Type-Options', 'nosniff');

    // Forward streaming headers
    const contentRange = upstreamResponse.headers.get('content-range');
    const acceptRanges = upstreamResponse.headers.get('accept-ranges');
    const contentLength = upstreamResponse.headers.get('content-length');
    if (acceptRanges) headers.set('Accept-Ranges', acceptRanges);
    if (contentRange) headers.set('Content-Range', contentRange);
    if (contentLength) headers.set('Content-Length', contentLength);

    return new NextResponse(upstreamResponse.body, {
      status: upstreamResponse.status,
      headers,
    });
  } catch (err: any) {
    console.error('[Proxy Exception]:', err?.message || err);
    return NextResponse.json({ error: 'Failed to fetch asset securely' }, { status: 500 });
  }
}
