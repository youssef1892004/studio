import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { getValidAccessToken, createPublishJob } from '@/lib/youtube/youtube-db';
import { initiateYouTubeResumableUpload, YouTubeQuotaExceededError, YouTubeAuthRevokedError } from '@/lib/youtube/youtube-api';
import { createUploadSessionToken } from '@/lib/youtube/upload-session';

export const runtime = 'nodejs';

/**
 * POST /api/youtube/upload-init
 * Initiates an official YouTube resumable upload session on the server.
 * Returns uploadChunkUrl and a tamper-proof AES-256-GCM sessionToken.
 * Sensitive OAuth tokens are strictly NEVER exposed to the client.
 */
export async function POST(req: NextRequest) {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const {
      channelId,
      title,
      description,
      tags,
      privacyStatus = 'private',
      fileSize,
      projectId,
    } = body || {};

    if (!channelId || typeof channelId !== 'string') {
      return NextResponse.json({ error: 'channelId is required.' }, { status: 400 });
    }

    if (!title || typeof title !== 'string' || title.trim() === '') {
      return NextResponse.json({ error: 'Video title is required.' }, { status: 400 });
    }

    const numericFileSize = Number(fileSize);
    if (isNaN(numericFileSize) || numericFileSize <= 0) {
      return NextResponse.json({ error: 'Valid video fileSize in bytes is required.' }, { status: 400 });
    }

    const allowedPrivacy = ['private', 'unlisted', 'public'];
    const sanitizedPrivacy = allowedPrivacy.includes(privacyStatus) ? privacyStatus : 'private';

    // 1. Retrieve a valid decrypted access token (refreshes server-side if expired)
    const { accessToken } = await getValidAccessToken(userId, channelId);

    // 2. Call Google to initiate official resumable upload session
    const { uploadUrl } = await initiateYouTubeResumableUpload(accessToken, {
      title: title.trim(),
      description: typeof description === 'string' ? description.trim() : '',
      tags: Array.isArray(tags) ? tags : [],
      privacyStatus: sanitizedPrivacy,
      fileSize: numericFileSize,
    });

    // 3. Create publish job in database
    const jobId = await createPublishJob({
      userId,
      projectId: typeof projectId === 'string' ? projectId : undefined,
      channelId,
      title: title.trim(),
      description: typeof description === 'string' ? description.trim() : undefined,
      tags: Array.isArray(tags) ? tags : undefined,
      privacyStatus: sanitizedPrivacy,
    });

    // 4. Generate encrypted session token for secure server-mediated chunk forwarding
    const sessionToken = createUploadSessionToken({
      jobId,
      userId,
      channelId,
      uploadUrl,
      totalBytes: numericFileSize,
    });

    return NextResponse.json({
      uploadUrl: '/api/youtube/upload-chunk',
      uploadChunkUrl: '/api/youtube/upload-chunk',
      sessionToken,
      jobId,
    });
  } catch (err: any) {
    console.error('[/api/youtube/upload-init] Error:', err.message);

    if (err instanceof YouTubeQuotaExceededError) {
      return NextResponse.json(
        {
          error: 'تم تجاوز الحصة اليومية لـ YouTube API (Quota Exceeded). يرجى إعادة المحاولة لاحقاً.',
          errorCode: 'QUOTA_EXCEEDED',
        },
        { status: 403 }
      );
    }

    if (err instanceof YouTubeAuthRevokedError) {
      return NextResponse.json(
        {
          error: 'انتهت صلاحية الربط مع YouTube أو تم إلغاؤها. يرجى إعادة ربط القناة.',
          errorCode: 'AUTH_REVOKED',
        },
        { status: 401 }
      );
    }

    return NextResponse.json(
      {
        error: err?.message || 'Failed to initiate YouTube upload session.',
        errorCode: err?.errorCode || 'INITIATION_FAILED',
      },
      { status: 500 }
    );
  }
}
