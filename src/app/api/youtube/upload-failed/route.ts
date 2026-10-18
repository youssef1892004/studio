import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { getPublishJob, updatePublishJob } from '@/lib/youtube/youtube-db';

export const runtime = 'nodejs';

/**
 * POST /api/youtube/upload-failed
 * Records upload failure state for a publish job.
 */
export async function POST(req: NextRequest) {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { jobId, errorCode, errorMessage } = body || {};

    if (!jobId || typeof jobId !== 'string') {
      return NextResponse.json({ error: 'jobId is required.' }, { status: 400 });
    }

    const job = await getPublishJob(jobId, userId);
    if (!job) {
      return NextResponse.json({ error: 'Publish job not found or unauthorized.' }, { status: 404 });
    }

    await updatePublishJob(jobId, userId, {
      status: 'failed',
      errorCode: typeof errorCode === 'string' ? errorCode : 'UPLOAD_FAILED',
      errorMessage: typeof errorMessage === 'string' ? errorMessage : 'Upload failed',
    });

    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error('[/api/youtube/upload-failed] Error:', err.message);
    return NextResponse.json(
      { error: err?.message || 'Failed to update job failure.' },
      { status: 500 }
    );
  }
}
