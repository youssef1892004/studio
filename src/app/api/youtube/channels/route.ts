import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { getUserChannels } from '@/lib/youtube/youtube-db';

export const runtime = 'nodejs';

/**
 * GET /api/youtube/channels
 * Returns connected YouTube channels for the authenticated user.
 * Tokens are strictly excluded from the response payload.
 */
export async function GET(req: NextRequest) {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const channels = await getUserChannels(userId);

    return NextResponse.json({ channels });
  } catch (err: any) {
    console.error('[/api/youtube/channels] Error:', err.message);
    return NextResponse.json(
      { error: err?.message || 'Failed to retrieve connected channels.' },
      { status: 500 }
    );
  }
}
