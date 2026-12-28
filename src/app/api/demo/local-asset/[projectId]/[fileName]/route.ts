import { NextRequest, NextResponse } from 'next/server';
import {
  getHandoffAssetStore,
  validateHandoffPathSegment,
} from '@/server/voice-led-demo/handoff-asset-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function buildStreamingHeaders(params: {
  contentType: string;
  contentLength?: number;
  contentRange?: string;
  etag?: string;
}): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Origin': '*',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'Cross-Origin-Embedder-Policy': 'require-corp',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Content-Type': params.contentType,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=3600',
  };
  if (typeof params.contentLength === 'number') {
    headers['Content-Length'] = String(params.contentLength);
  }
  if (params.contentRange) {
    headers['Content-Range'] = params.contentRange;
  }
  if (params.etag) {
    headers['ETag'] = params.etag;
  }
  return headers;
}

export async function HEAD(
  _req: NextRequest,
  context: { params: Promise<{ projectId: string; fileName: string }> }
) {
  const { projectId, fileName } = await context.params;
  if (!validateHandoffPathSegment(projectId, fileName)) {
    return new NextResponse(null, { status: 400 });
  }
  try {
    const store = getHandoffAssetStore();
    const stat = await store.statAsset({ projectId, fileName });
    if (!stat.exists) {
      return new NextResponse(null, { status: 404 });
    }
    return new NextResponse(null, {
      status: 200,
      headers: buildStreamingHeaders({
        contentType: stat.contentType || 'application/octet-stream',
        contentLength: stat.contentLength,
        etag: stat.etag,
      }),
    });
  } catch (err: any) {
    console.error('[HEAD /api/demo/local-asset] Error:', err?.message || err);
    return new NextResponse(null, { status: 500 });
  }
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ projectId: string; fileName: string }> }
) {
  const { projectId, fileName } = await context.params;
  if (!validateHandoffPathSegment(projectId, fileName)) {
    return NextResponse.json({ error: 'Invalid asset path' }, { status: 400 });
  }

  try {
    const store = getHandoffAssetStore();
    const rangeHeader = req.headers.get('range');
    const result = await store.openAssetStream({
      projectId,
      fileName,
      rangeHeader,
    });
    if (!result) {
      return NextResponse.json({ error: 'Demo project asset not found' }, { status: 404 });
    }

    return new NextResponse(result.stream, {
      status: result.status,
      headers: buildStreamingHeaders({
        contentType: result.contentType,
        contentLength: result.contentLength,
        contentRange: result.contentRange,
        etag: result.etag,
      }),
    });
  } catch (err: any) {
    if (err instanceof RangeError || err?.Code === 'InvalidRange' || err?.name === 'InvalidRange') {
      return NextResponse.json({ error: 'Requested range not satisfiable' }, { status: 416 });
    }
    console.error('[GET /api/demo/local-asset] Error streaming asset:', err?.message || err);
    return NextResponse.json({ error: 'Failed to stream project asset' }, { status: 500 });
  }
}
