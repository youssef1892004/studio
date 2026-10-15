import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ALLOWED_HOSTS = ['sfxmint.com', 'dl.sfxmint.com', 'cdn.sfxmint.com'];

/**
 * GET /api/ai/editing/preview-sfx?url=...
 * 
 * Proxies SFX audio previews same-origin to safely satisfy:
 * 1. Content Security Policy (media-src 'self')
 * 2. Cross-Origin-Embedder-Policy (require-corp) by injecting Cross-Origin-Resource-Policy: cross-origin
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const audioUrl = searchParams.get('url');

    if (!audioUrl) {
      return new NextResponse('Missing url parameter', { status: 400 });
    }

    let parsed: URL;
    try {
      parsed = new URL(audioUrl);
    } catch {
      return new NextResponse('Invalid URL', { status: 400 });
    }

    const host = parsed.hostname.toLowerCase();
    const isAllowed = ALLOWED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));

    if (!isAllowed) {
      return new NextResponse('Host not permitted', { status: 403 });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);

    const upstreamRes = await fetch(audioUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Muejam-Studio-SFX-Preview-Proxy/1.0',
      },
    }).finally(() => clearTimeout(timeout));

    if (!upstreamRes.ok) {
      return new NextResponse(`Upstream returned HTTP ${upstreamRes.status}`, {
        status: upstreamRes.status,
      });
    }

    let contentType = upstreamRes.headers.get('content-type') || 'audio/mpeg';
    if (!contentType.startsWith('audio/')) {
      if (parsed.pathname.endsWith('.wav')) contentType = 'audio/wav';
      else if (parsed.pathname.endsWith('.ogg')) contentType = 'audio/ogg';
      else contentType = 'audio/mpeg';
    }

    const arrayBuffer = await upstreamRes.arrayBuffer();

    return new NextResponse(arrayBuffer, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(arrayBuffer.byteLength),
        'Cross-Origin-Resource-Policy': 'cross-origin',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=86400, immutable',
      },
    });
  } catch (err: any) {
    console.error('[/api/ai/editing/preview-sfx] Error:', err);
    return new NextResponse(err?.message || 'Proxy error', { status: 500 });
  }
}
