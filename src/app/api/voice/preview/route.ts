import { NextRequest, NextResponse } from 'next/server';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { parseS3Reference, s3Client } from '@/lib/s3-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const S3_BUCKET_NAME = process.env.AWS_S3_BUCKET_NAME || process.env.S3_BUCKET_NAME || '';

function isApprovedVoicePreviewUrl(parsedUrl: URL): { allowed: boolean; kind: 'external' | 'wasabi' } {
  if (parsedUrl.protocol !== 'https:' || parsedUrl.username || parsedUrl.password) {
    return { allowed: false, kind: 'external' };
  }
  const host = parsedUrl.hostname.toLowerCase();
  const path = parsedUrl.pathname;

  if (host === 'storage.googleapis.com' && path.startsWith('/eleven-public-prod/')) {
    return { allowed: true, kind: 'external' };
  }

  if (
    (host === 'api.us.elevenlabs.io' || host === 'api.elevenlabs.io') &&
    /^\/v1\/voices\/[^/]+\/previews\/audio/.test(path)
  ) {
    return { allowed: true, kind: 'external' };
  }

  if (
    host.includes('wasabisys.com') ||
    (S3_BUCKET_NAME && host.includes(S3_BUCKET_NAME.toLowerCase()))
  ) {
    return { allowed: true, kind: 'wasabi' };
  }

  return { allowed: false, kind: 'external' };
}

/**
 * GET /api/voice/preview?url=...
 *
 * SSRF-safe audio preview streaming proxy:
 * - Always issues GET (api.us.elevenlabs.io preview URLs reject HEAD with 405).
 * - Normalizes Content-Type to audio/mpeg (GCS previews sometimes return text/plain).
 * - Supports HTTP Range requests and streams Wasabi cached auditions directly via server S3 creds.
 */
export async function GET(request: NextRequest) {
  try {
    const fileUrl = request.nextUrl.searchParams.get('url');
    if (!fileUrl) {
      return NextResponse.json({ error: 'Missing url parameter' }, { status: 400 });
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(fileUrl);
    } catch {
      return NextResponse.json({ error: 'Invalid preview URL' }, { status: 400 });
    }

    const check = isApprovedVoicePreviewUrl(parsedUrl);
    if (!check.allowed) {
      return NextResponse.json({ error: 'Preview host/path not permitted' }, { status: 403 });
    }

    const range = request.headers.get('range') || undefined;

    if (check.kind === 'wasabi') {
      const ref = parseS3Reference(fileUrl);
      if (!ref?.key || !ref?.bucket) {
        return NextResponse.json({ error: 'Invalid storage preview reference' }, { status: 400 });
      }
      const s3Res = await s3Client.send(
        new GetObjectCommand({
          Bucket: ref.bucket,
          Key: ref.key,
          Range: range,
        })
      );
      if (!s3Res.Body) {
        return NextResponse.json({ error: 'Preview audio not found' }, { status: 404 });
      }
      const nodeStream = s3Res.Body as any;
      const stream = new ReadableStream({
        async start(controller) {
          try {
            for await (const chunk of nodeStream) controller.enqueue(chunk);
            controller.close();
          } catch (err: any) {
            if (err?.code === 'ERR_INVALID_STATE') return;
            controller.error(err);
          }
        },
        cancel() {
          if (typeof nodeStream.destroy === 'function') nodeStream.destroy();
        },
      });
      const headers: Record<string, string> = {
        'Content-Type': 'audio/mpeg',
        'Accept-Ranges': s3Res.AcceptRanges || 'bytes',
        'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
        'Cross-Origin-Resource-Policy': 'cross-origin',
      };
      if (s3Res.ContentRange) headers['Content-Range'] = s3Res.ContentRange;
      if (s3Res.ContentLength) headers['Content-Length'] = s3Res.ContentLength.toString();
      return new NextResponse(stream, {
        status: s3Res.ContentRange ? 206 : 200,
        headers,
      });
    }

    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 15000);
    let remoteRes: Response;
    try {
      remoteRes = await fetch(fileUrl, {
        method: 'GET',
        headers: {
          Accept: 'audio/mpeg, audio/*;q=0.9, */*;q=0.8',
          ...(range ? { Range: range } : {}),
        },
        signal: controller.signal,
        redirect: 'follow',
      });
    } finally {
      clearTimeout(tid);
    }

    if (remoteRes.url) {
      try {
        const finalUrl = new URL(remoteRes.url);
        const finalCheck = isApprovedVoicePreviewUrl(finalUrl);
        if (!finalCheck.allowed) {
          return NextResponse.json({ error: 'Redirect target not permitted' }, { status: 403 });
        }
      } catch {
        return NextResponse.json({ error: 'Invalid redirect URL' }, { status: 400 });
      }
    }

    if (!remoteRes.ok && remoteRes.status !== 206) {
      return NextResponse.json(
        { error: 'Preview audio unavailable', status: remoteRes.status },
        { status: remoteRes.status === 404 ? 404 : 502 }
      );
    }

    const headers: Record<string, string> = {
      'Content-Type': 'audio/mpeg',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
      'Cross-Origin-Resource-Policy': 'cross-origin',
    };
    const cr = remoteRes.headers.get('content-range');
    const cl = remoteRes.headers.get('content-length');
    if (cr) headers['Content-Range'] = cr;
    if (cl) headers['Content-Length'] = cl;

    return new NextResponse(remoteRes.body, {
      status: remoteRes.status === 206 || cr ? 206 : 200,
      headers,
    });
  } catch (err: any) {
    console.error('[API /api/voice/preview] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to stream preview audio' },
      { status: 500 }
    );
  }
}
