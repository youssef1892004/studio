import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { getUserPublishJobs } from '@/lib/youtube/youtube-db';

export const runtime = 'nodejs';

/**
 * GET /api/youtube/jobs
 * Returns recent YouTube publish jobs for the authenticated user.
 * Strictly checks user authentication to prevent cross-tenant data leakage.
 */
export async function GET(req: NextRequest) {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const url = new URL(req.url);
    const limitParam = url.searchParams.get('limit');
    const limit = limitParam ? Math.min(100, Math.max(1, parseInt(limitParam, 10))) : 20;

    const jobs = await getUserPublishJobs(userId, limit);

    return NextResponse.json({ jobs });
  } catch (err: any) {
    console.error('[/api/youtube/jobs] Error:', err.message);
    return NextResponse.json(
      { error: err?.message || 'Failed to retrieve publication records.' },
      { status: 500 }
    );
  }
}
