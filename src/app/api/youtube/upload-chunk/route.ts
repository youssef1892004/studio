import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import {
  parseAndValidateUploadSessionToken,
  forwardChunkToGoogle,
  queryGoogleResumableStatus,
  UploadSessionError,
} from '@/lib/youtube/upload-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleChunkUpload(req: NextRequest) {
  try {
    const userId = getUserId(req);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const sessionToken =
      req.headers.get('x-session-token') ||
      req.headers.get('session-token') ||
      searchParams.get('sessionToken') ||
      '';

    const jobId =
      req.headers.get('x-job-id') ||
      searchParams.get('jobId') ||
      '';

    if (!sessionToken) {
      return NextResponse.json(
        { error: 'Missing session token in x-session-token header.', errorCode: 'MISSING_SESSION_TOKEN' },
        { status: 400 }
      );
    }

    // 1. Decrypt, validate ownership, expiration, and SSRF destination
    const session = parseAndValidateUploadSessionToken(sessionToken, userId);

    if (jobId && session.jobId !== jobId) {
      return NextResponse.json(
        { error: 'Session token does not match the requested publish job ID.', errorCode: 'JOB_MISMATCH' },
        { status: 400 }
      );
    }

    const contentRange = req.headers.get('content-range') || req.headers.get('Content-Range');
    if (!contentRange) {
      return NextResponse.json(
        { error: 'Missing Content-Range header for resumable upload.', errorCode: 'MISSING_CONTENT_RANGE' },
        { status: 400 }
      );
    }

    // 2. Handle Resumable Offset Probe (bytes */totalBytes)
    if (contentRange.startsWith('bytes */')) {
      const probeResult = await queryGoogleResumableStatus(session.uploadUrl, session.totalBytes);
      if (probeResult.isCompleted) {
        return NextResponse.json({
          status: 'completed',
          youtubeVideoId: probeResult.youtubeVideoId,
          nextOffset: session.totalBytes,
        });
      }

      const resHeaders = new Headers();
      const rangeVal = probeResult.nextOffset > 0 ? `bytes=0-${probeResult.nextOffset - 1}` : 'bytes=0-0';
      resHeaders.set('Range', rangeVal);

      return NextResponse.json(
        {
          status: 'incomplete',
          range: rangeVal,
          nextOffset: probeResult.nextOffset,
        },
        { status: 308, headers: resHeaders }
      );
    }

    // 3. Handle Binary Chunk Upload
    const chunkBuffer = Buffer.from(await req.arrayBuffer());

    if (chunkBuffer.length === 0) {
      return NextResponse.json(
        { error: 'Upload chunk body is empty.', errorCode: 'EMPTY_CHUNK' },
        { status: 400 }
      );
    }

    // Forward chunk to Google server-to-server (immune to browser CORS)
    const result = await forwardChunkToGoogle(
      session.uploadUrl,
      contentRange,
      chunkBuffer,
      {
        jobId: session.jobId,
        userId,
        totalBytes: session.totalBytes,
      }
    );

    if (result.status === 'incomplete') {
      const resHeaders = new Headers();
      if (result.rangeHeader) {
        resHeaders.set('Range', result.rangeHeader);
      }

      return NextResponse.json(
        {
          status: 'incomplete',
          range: result.rangeHeader,
          nextOffset: result.nextOffset,
        },
        { status: 308, headers: resHeaders }
      );
    }

    if (result.status === 'completed') {
      return NextResponse.json(
        {
          status: 'completed',
          youtubeVideoId: result.youtubeVideoId,
          videoUrl: result.videoUrl,
          response: result.response,
        },
        { status: 200 }
      );
    }

    if (result.status === 'quota_exceeded') {
      return NextResponse.json(
        {
          error: result.error || 'YouTube API daily quota exceeded.',
          errorCode: 'QUOTA_EXCEEDED',
        },
        { status: 403 }
      );
    }

    if (result.status === 'expired') {
      return NextResponse.json(
        {
          error: result.error || 'Upload session expired.',
          errorCode: 'SESSION_EXPIRED',
        },
        { status: 410 }
      );
    }

    return NextResponse.json(
      {
        error: result.error || 'Failed to forward chunk to Google.',
        errorCode: 'CHUNK_FORWARD_ERROR',
      },
      { status: result.httpStatus || 500 }
    );
  } catch (err: any) {
    if (err instanceof UploadSessionError) {
      return NextResponse.json(
        { error: err.message, errorCode: err.errorCode },
        { status: err.statusCode }
      );
    }

    console.error('[/api/youtube/upload-chunk] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Server error processing chunk upload.' },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  return handleChunkUpload(req);
}

export async function POST(req: NextRequest) {
  return handleChunkUpload(req);
}
