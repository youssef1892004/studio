import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { getPublishJob, updatePublishJob } from '@/lib/youtube/youtube-db';

export const runtime = 'nodejs';

/**
 * POST /api/youtube/upload-complete
 * Marks publish job as completed after confirmation from YouTube.
 * Stores the final YouTube video ID and returns the shareable video URL.
 */
export async function POST(req: NextRequest) {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { jobId, youtubeVideoId } = body || {};

    if (!jobId || typeof jobId !== 'string') {
      return NextResponse.json({ error: 'jobId is required.' }, { status: 400 });
    }

    if (!youtubeVideoId || typeof youtubeVideoId !== 'string') {
      return NextResponse.json({ error: 'youtubeVideoId is required.' }, { status: 400 });
    }

    // Verify ownership of the job
    const job = await getPublishJob(jobId, userId);
    if (!job) {
      return NextResponse.json({ error: 'Publish job not found or unauthorized.' }, { status: 404 });
    }

    // Update job status to published
    await updatePublishJob(jobId, userId, {
      status: 'published',
      uploadProgress: 100,
      youtubeVideoId,
      publishedAt: new Date(),
    });

    const videoUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(youtubeVideoId)}`;

    return NextResponse.json({
      success: true,
      jobId,
      youtubeVideoId,
      videoUrl,
    });
  } catch (err: any) {
    console.error('[/api/youtube/upload-complete] Error:', err.message);
    return NextResponse.json(
      { error: err?.message || 'Failed to complete publish job.' },
      { status: 500 }
    );
  }
}
