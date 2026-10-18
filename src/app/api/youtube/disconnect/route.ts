import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import {
  getChannelWithCredentials,
  disconnectUserChannel,
} from '@/lib/youtube/youtube-db';
import { decryptToken } from '@/lib/youtube/token-crypto';
import { revokeGoogleToken } from '@/lib/youtube/youtube-api';

export const runtime = 'nodejs';

/**
 * POST /api/youtube/disconnect
 * Disconnects a channel for the authenticated user, revoking credentials.
 */
export async function POST(req: NextRequest) {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { channelId } = body || {};

    if (!channelId || typeof channelId !== 'string') {
      return NextResponse.json({ error: 'channelId is required.' }, { status: 400 });
    }

    // Verify channel ownership
    const channel = await getChannelWithCredentials(userId, channelId);
    if (!channel) {
      return NextResponse.json(
        { error: 'Channel not found or does not belong to the user.' },
        { status: 404 }
      );
    }

    // Attempt token revocation at Google
    try {
      const refreshToken = decryptToken(channel.encryptedRefreshToken);
      await revokeGoogleToken(refreshToken);
    } catch (e) {
      console.warn('[/api/youtube/disconnect] Failed to revoke Google token:', e);
    }

    // Deactivate in database
    await disconnectUserChannel(userId, channelId);

    return NextResponse.json({ success: true, message: 'Channel successfully disconnected.' });
  } catch (err: any) {
    console.error('[/api/youtube/disconnect] Error:', err.message);
    return NextResponse.json(
      { error: err?.message || 'Failed to disconnect channel.' },
      { status: 500 }
    );
  }
}
