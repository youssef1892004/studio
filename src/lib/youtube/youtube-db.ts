import { decryptToken, encryptToken } from './token-crypto';
import { refreshGoogleAccessToken } from './youtube-api';

export interface SafeYouTubeChannel {
  id: string;
  userId: string;
  channelId: string;
  channelTitle: string;
  thumbnailUrl?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface YouTubeChannelRecord extends SafeYouTubeChannel {
  encryptedRefreshToken: string;
  encryptedAccessToken?: string;
  tokenExpiry?: string;
  scope?: string;
}

export interface YouTubePublishJob {
  id: string;
  projectId?: string;
  userId: string;
  channelId: string;
  youtubeVideoId?: string;
  title: string;
  description?: string;
  tags?: string[];
  privacyStatus: 'private' | 'unlisted' | 'public';
  status: 'pending' | 'uploading' | 'processing' | 'published' | 'failed';
  uploadProgress: number;
  errorCode?: string;
  errorMessage?: string;
  createdAt: string;
  updatedAt: string;
  publishedAt?: string;
}

// In-memory mock store for unit/integration tests when live Hasura is not connected
const mockChannelsStore = new Map<string, YouTubeChannelRecord>();
const mockJobsStore = new Map<string, YouTubePublishJob>();

export function _resetMockDb() {
  mockChannelsStore.clear();
  mockJobsStore.clear();
}

function getHasuraConfig() {
  const url = process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL;
  const adminSecret = process.env.HASURA_ADMIN_SECRET || process.env.NEXT_PUBLIC_HASURA_ADMIN_SECRET;
  return { url, adminSecret };
}

async function executeHasuraGraphQL<T>(query: string, variables: Record<string, any> = {}): Promise<T> {
  const { url, adminSecret } = getHasuraConfig();

  if (!url || !adminSecret) {
    throw new Error('HASURA_GRAPHQL_URL and HASURA_ADMIN_SECRET must be configured.');
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-hasura-admin-secret': adminSecret,
    },
    body: JSON.stringify({ query, variables }),
  });

  const body = await res.json();
  if (body.errors && body.errors.length > 0) {
    throw new Error(`Hasura GraphQL Error: ${body.errors.map((e: any) => e.message).join(', ')}`);
  }

  return body.data as T;
}

/**
 * Saves or updates a connected YouTube channel with encrypted tokens.
 */
export async function saveYouTubeChannel(data: {
  userId: string;
  channelId: string;
  channelTitle: string;
  thumbnailUrl?: string;
  encryptedRefreshToken: string;
  encryptedAccessToken?: string;
  tokenExpiry?: Date;
  scope?: string;
}): Promise<void> {
  const { url, adminSecret } = getHasuraConfig();

  // Test / fallback mock mode
  if (!url || !adminSecret || process.env.NODE_ENV === 'test') {
    const key = `${data.userId}:${data.channelId}`;
    const now = new Date().toISOString();
    mockChannelsStore.set(key, {
      id: key,
      userId: data.userId,
      channelId: data.channelId,
      channelTitle: data.channelTitle,
      thumbnailUrl: data.thumbnailUrl,
      encryptedRefreshToken: data.encryptedRefreshToken,
      encryptedAccessToken: data.encryptedAccessToken,
      tokenExpiry: data.tokenExpiry?.toISOString(),
      scope: data.scope,
      isActive: true,
      createdAt: mockChannelsStore.get(key)?.createdAt || now,
      updatedAt: now,
    });
    return;
  }

  const MUTATION = `
    mutation UpsertYouTubeChannel($object: Voice_Studio_youtube_channels_insert_input!) {
      insert_Voice_Studio_youtube_channels_one(
        object: $object,
        on_conflict: {
          constraint: uq_youtube_channels_user_channel,
          update_columns: [
            channel_title,
            thumbnail_url,
            encrypted_refresh_token,
            encrypted_access_token,
            token_expiry,
            scope,
            is_active,
            updated_at
          ]
        }
      ) {
        id
      }
    }
  `;

  await executeHasuraGraphQL(MUTATION, {
    object: {
      user_id: data.userId,
      channel_id: data.channelId,
      channel_title: data.channelTitle,
      thumbnail_url: data.thumbnailUrl,
      encrypted_refresh_token: data.encryptedRefreshToken,
      encrypted_access_token: data.encryptedAccessToken,
      token_expiry: data.tokenExpiry?.toISOString(),
      scope: data.scope,
      is_active: true,
      updated_at: new Date().toISOString(),
    },
  });
}

/**
 * Retrieves safe channel metadata for the authenticated user (no tokens).
 */
export async function getUserChannels(userId: string): Promise<SafeYouTubeChannel[]> {
  const { url, adminSecret } = getHasuraConfig();

  if (!url || !adminSecret || process.env.NODE_ENV === 'test') {
    const channels: SafeYouTubeChannel[] = [];
    for (const ch of mockChannelsStore.values()) {
      if (ch.userId === userId && ch.isActive) {
        channels.push({
          id: ch.id,
          userId: ch.userId,
          channelId: ch.channelId,
          channelTitle: ch.channelTitle,
          thumbnailUrl: ch.thumbnailUrl,
          isActive: ch.isActive,
          createdAt: ch.createdAt,
          updatedAt: ch.updatedAt,
        });
      }
    }
    return channels;
  }

  const QUERY = `
    query GetUserYouTubeChannels($userId: uuid!) {
      Voice_Studio_youtube_channels(
        where: { user_id: { _eq: $userId }, is_active: { _eq: true } },
        order_by: { created_at: desc }
      ) {
        id
        user_id
        channel_id
        channel_title
        thumbnail_url
        is_active
        created_at
        updated_at
      }
    }
  `;

  const data = await executeHasuraGraphQL<{ Voice_Studio_youtube_channels: any[] }>(QUERY, { userId });
  return (data.Voice_Studio_youtube_channels || []).map((ch) => ({
    id: ch.id,
    userId: ch.user_id,
    channelId: ch.channel_id,
    channelTitle: ch.channel_title,
    thumbnailUrl: ch.thumbnail_url,
    isActive: ch.is_active,
    createdAt: ch.created_at,
    updatedAt: ch.updated_at,
  }));
}

/**
 * Server-only method: gets channel with encrypted tokens, verifying user ownership.
 */
export async function getChannelWithCredentials(
  userId: string,
  channelId: string
): Promise<YouTubeChannelRecord | null> {
  const { url, adminSecret } = getHasuraConfig();

  if (!url || !adminSecret || process.env.NODE_ENV === 'test') {
    const key = `${userId}:${channelId}`;
    const ch = mockChannelsStore.get(key);
    if (!ch || !ch.isActive || ch.userId !== userId) return null;
    return ch;
  }

  const QUERY = `
    query GetChannelCredentials($userId: uuid!, $channelId: String!) {
      Voice_Studio_youtube_channels(
        where: { user_id: { _eq: $userId }, channel_id: { _eq: $channelId }, is_active: { _eq: true } },
        limit: 1
      ) {
        id
        user_id
        channel_id
        channel_title
        thumbnail_url
        encrypted_refresh_token
        encrypted_access_token
        token_expiry
        scope
        is_active
        created_at
        updated_at
      }
    }
  `;

  const data = await executeHasuraGraphQL<{ Voice_Studio_youtube_channels: any[] }>(QUERY, {
    userId,
    channelId,
  });

  const ch = data.Voice_Studio_youtube_channels?.[0];
  if (!ch) return null;

  return {
    id: ch.id,
    userId: ch.user_id,
    channelId: ch.channel_id,
    channelTitle: ch.channel_title,
    thumbnailUrl: ch.thumbnail_url,
    encryptedRefreshToken: ch.encrypted_refresh_token,
    encryptedAccessToken: ch.encrypted_access_token,
    tokenExpiry: ch.token_expiry,
    scope: ch.scope,
    isActive: ch.is_active,
    createdAt: ch.created_at,
    updatedAt: ch.updated_at,
  };
}

/**
 * Returns a valid decrypted access token for the channel, refreshing it if expired.
 */
export async function getValidAccessToken(
  userId: string,
  channelId: string
): Promise<{ accessToken: string; channelTitle: string }> {
  const channel = await getChannelWithCredentials(userId, channelId);
  if (!channel) {
    throw new Error('Connected YouTube channel not found or unauthorized.');
  }

  const decryptedRefreshToken = decryptToken(channel.encryptedRefreshToken);

  let currentAccessToken: string | null = null;
  const isExpiringSoon =
    !channel.tokenExpiry ||
    new Date(channel.tokenExpiry).getTime() - Date.now() < 5 * 60 * 1000; // less than 5 min

  if (channel.encryptedAccessToken && !isExpiringSoon) {
    try {
      currentAccessToken = decryptToken(channel.encryptedAccessToken);
    } catch {
      currentAccessToken = null;
    }
  }

  if (currentAccessToken && !isExpiringSoon) {
    return { accessToken: currentAccessToken, channelTitle: channel.channelTitle };
  }

  // Refresh token
  const refreshed = await refreshGoogleAccessToken(decryptedRefreshToken);
  const newEncryptedAccess = encryptToken(refreshed.accessToken);
  const newExpiry = new Date(Date.now() + (refreshed.expiresIn - 60) * 1000);

  // Update in database
  await updateChannelAccessToken(userId, channelId, newEncryptedAccess, newExpiry);

  return { accessToken: refreshed.accessToken, channelTitle: channel.channelTitle };
}

/**
 * Updates channel access token cache.
 */
export async function updateChannelAccessToken(
  userId: string,
  channelId: string,
  encryptedAccessToken: string,
  tokenExpiry: Date
): Promise<void> {
  const { url, adminSecret } = getHasuraConfig();

  if (!url || !adminSecret || process.env.NODE_ENV === 'test') {
    const key = `${userId}:${channelId}`;
    const ch = mockChannelsStore.get(key);
    if (ch) {
      ch.encryptedAccessToken = encryptedAccessToken;
      ch.tokenExpiry = tokenExpiry.toISOString();
      ch.updatedAt = new Date().toISOString();
    }
    return;
  }

  const MUTATION = `
    mutation UpdateChannelToken($userId: uuid!, $channelId: String!, $token: String!, $expiry: timestamptz!) {
      update_Voice_Studio_youtube_channels(
        where: { user_id: { _eq: $userId }, channel_id: { _eq: $channelId } },
        _set: {
          encrypted_access_token: $token,
          token_expiry: $expiry,
          updated_at: "now()"
        }
      ) {
        affected_rows
      }
    }
  `;

  await executeHasuraGraphQL(MUTATION, {
    userId,
    channelId,
    token: encryptedAccessToken,
    expiry: tokenExpiry.toISOString(),
  });
}

/**
 * Disconnects a channel for a user (deactivates credentials).
 */
export async function disconnectUserChannel(userId: string, channelId: string): Promise<boolean> {
  const { url, adminSecret } = getHasuraConfig();

  if (!url || !adminSecret || process.env.NODE_ENV === 'test') {
    const key = `${userId}:${channelId}`;
    const ch = mockChannelsStore.get(key);
    if (!ch) return false;
    ch.isActive = false;
    ch.updatedAt = new Date().toISOString();
    return true;
  }

  const MUTATION = `
    mutation DisconnectChannel($userId: uuid!, $channelId: String!) {
      update_Voice_Studio_youtube_channels(
        where: { user_id: { _eq: $userId }, channel_id: { _eq: $channelId } },
        _set: {
          is_active: false,
          updated_at: "now()"
        }
      ) {
        affected_rows
      }
    }
  `;

  const res = await executeHasuraGraphQL<{ update_Voice_Studio_youtube_channels: { affected_rows: number } }>(
    MUTATION,
    { userId, channelId }
  );

  return (res.update_Voice_Studio_youtube_channels?.affected_rows || 0) > 0;
}

/**
 * Creates a new publish job record.
 */
export async function createPublishJob(data: {
  userId: string;
  projectId?: string;
  channelId: string;
  title: string;
  description?: string;
  tags?: string[];
  privacyStatus: 'private' | 'unlisted' | 'public';
}): Promise<string> {
  const { url, adminSecret } = getHasuraConfig();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  if (!url || !adminSecret || process.env.NODE_ENV === 'test') {
    mockJobsStore.set(id, {
      id,
      userId: data.userId,
      projectId: data.projectId,
      channelId: data.channelId,
      title: data.title,
      description: data.description,
      tags: data.tags,
      privacyStatus: data.privacyStatus,
      status: 'uploading',
      uploadProgress: 0,
      createdAt: now,
      updatedAt: now,
    });
    return id;
  }

  const MUTATION = `
    mutation CreatePublishJob($object: Voice_Studio_youtube_publish_jobs_insert_input!) {
      insert_Voice_Studio_youtube_publish_jobs_one(object: $object) {
        id
      }
    }
  `;

  const res = await executeHasuraGraphQL<{ insert_Voice_Studio_youtube_publish_jobs_one: { id: string } }>(
    MUTATION,
    {
      object: {
        id,
        user_id: data.userId,
        project_id: data.projectId || null,
        channel_id: data.channelId,
        title: data.title,
        description: data.description,
        tags: data.tags,
        privacy_status: data.privacyStatus,
        status: 'uploading',
        upload_progress: 0,
      },
    }
  );

  return res.insert_Voice_Studio_youtube_publish_jobs_one.id;
}

/**
 * Updates status and progress of a publish job, strictly checking userId.
 */
export async function updatePublishJob(
  jobId: string,
  userId: string,
  update: {
    status?: 'pending' | 'uploading' | 'processing' | 'published' | 'failed';
    uploadProgress?: number;
    youtubeVideoId?: string;
    errorCode?: string;
    errorMessage?: string;
    publishedAt?: Date;
  }
): Promise<void> {
  const { url, adminSecret } = getHasuraConfig();

  if (!url || !adminSecret || process.env.NODE_ENV === 'test') {
    const job = mockJobsStore.get(jobId);
    if (!job || job.userId !== userId) return;
    if (update.status) job.status = update.status;
    if (update.uploadProgress !== undefined) job.uploadProgress = update.uploadProgress;
    if (update.youtubeVideoId) job.youtubeVideoId = update.youtubeVideoId;
    if (update.errorCode) job.errorCode = update.errorCode;
    if (update.errorMessage) job.errorMessage = update.errorMessage;
    if (update.publishedAt) job.publishedAt = update.publishedAt.toISOString();
    job.updatedAt = new Date().toISOString();
    return;
  }

  const MUTATION = `
    mutation UpdatePublishJob(
      $jobId: uuid!,
      $userId: uuid!,
      $set: Voice_Studio_youtube_publish_jobs_set_input!
    ) {
      update_Voice_Studio_youtube_publish_jobs(
        where: { id: { _eq: $jobId }, user_id: { _eq: $userId } },
        _set: $set
      ) {
        affected_rows
      }
    }
  `;

  const setPayload: Record<string, any> = {
    updated_at: 'now()',
  };

  if (update.status) setPayload.status = update.status;
  if (update.uploadProgress !== undefined) setPayload.upload_progress = update.uploadProgress;
  if (update.youtubeVideoId) setPayload.youtube_video_id = update.youtubeVideoId;
  if (update.errorCode) setPayload.error_code = update.errorCode;
  if (update.errorMessage) setPayload.error_message = update.errorMessage;
  if (update.publishedAt) setPayload.published_at = update.publishedAt.toISOString();

  await executeHasuraGraphQL(MUTATION, {
    jobId,
    userId,
    set: setPayload,
  });
}

/**
 * Retrieves publish job details, enforcing ownership by userId.
 */
export async function getPublishJob(jobId: string, userId: string): Promise<YouTubePublishJob | null> {
  const { url, adminSecret } = getHasuraConfig();

  if (!url || !adminSecret || process.env.NODE_ENV === 'test') {
    const job = mockJobsStore.get(jobId);
    if (!job || job.userId !== userId) return null;
    return job;
  }

  const QUERY = `
    query GetPublishJob($jobId: uuid!, $userId: uuid!) {
      Voice_Studio_youtube_publish_jobs(
        where: { id: { _eq: $jobId }, user_id: { _eq: $userId } },
        limit: 1
      ) {
        id
        project_id
        user_id
        channel_id
        youtube_video_id
        title
        description
        tags
        privacy_status
        status
        upload_progress
        error_code
        error_message
        created_at
        updated_at
        published_at
      }
    }
  `;

  const data = await executeHasuraGraphQL<{ Voice_Studio_youtube_publish_jobs: any[] }>(QUERY, {
    jobId,
    userId,
  });

  const job = data.Voice_Studio_youtube_publish_jobs?.[0];
  if (!job) return null;

  return {
    id: job.id,
    projectId: job.project_id,
    userId: job.user_id,
    channelId: job.channel_id,
    youtubeVideoId: job.youtube_video_id,
    title: job.title,
    description: job.description,
    tags: job.tags,
    privacyStatus: job.privacy_status,
    status: job.status,
    uploadProgress: Number(job.upload_progress || 0),
    errorCode: job.error_code,
    errorMessage: job.error_message,
    createdAt: job.created_at,
    updatedAt: job.updated_at,
    publishedAt: job.published_at,
  };
}

/**
 * Retrieves all publish jobs for a user, ordered by creation date desc.
 * Strictly filters by userId to ensure complete tenant isolation.
 */
export async function getUserPublishJobs(
  userId: string,
  limit = 20
): Promise<YouTubePublishJob[]> {
  const { url, adminSecret } = getHasuraConfig();

  if (!url || !adminSecret || process.env.NODE_ENV === 'test') {
    return Array.from(mockJobsStore.values())
      .filter((j) => j.userId === userId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, limit);
  }

  const QUERY = `
    query GetUserPublishJobs($userId: uuid!, $limit: Int!) {
      Voice_Studio_youtube_publish_jobs(
        where: { user_id: { _eq: $userId } },
        order_by: { created_at: desc },
        limit: $limit
      ) {
        id
        project_id
        user_id
        channel_id
        youtube_video_id
        title
        description
        tags
        privacy_status
        status
        upload_progress
        error_code
        error_message
        created_at
        updated_at
        published_at
      }
    }
  `;

  const data = await executeHasuraGraphQL<{ Voice_Studio_youtube_publish_jobs: any[] }>(QUERY, {
    userId,
    limit,
  });

  return (data.Voice_Studio_youtube_publish_jobs || []).map((job) => ({
    id: job.id,
    projectId: job.project_id,
    userId: job.user_id,
    channelId: job.channel_id,
    youtubeVideoId: job.youtube_video_id,
    title: job.title,
    description: job.description,
    tags: job.tags,
    privacyStatus: job.privacy_status,
    status: job.status,
    uploadProgress: Number(job.upload_progress || 0),
    errorCode: job.error_code,
    errorMessage: job.error_message,
    createdAt: job.created_at,
    updatedAt: job.updated_at,
    publishedAt: job.published_at,
  }));
}
