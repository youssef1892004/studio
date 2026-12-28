export class YouTubeApiError extends Error {
  public statusCode?: number;
  public errorCode?: string;

  constructor(message: string, statusCode?: number, errorCode?: string) {
    super(message);
    this.name = 'YouTubeApiError';
    this.statusCode = statusCode;
    this.errorCode = errorCode;
  }
}

export class YouTubeQuotaExceededError extends YouTubeApiError {
  constructor(message = 'YouTube API daily quota limit exceeded.') {
    super(message, 403, 'QUOTA_EXCEEDED');
    this.name = 'YouTubeQuotaExceededError';
  }
}

export class YouTubeAuthRevokedError extends YouTubeApiError {
  constructor(message = 'YouTube authorization was revoked or expired. Please reconnect.') {
    super(message, 401, 'AUTH_REVOKED');
    this.name = 'YouTubeAuthRevokedError';
  }
}

export class YouTubeNoChannelError extends YouTubeApiError {
  constructor(message = 'No YouTube channel found for the authenticated Google account.') {
    super(message, 404, 'NO_CHANNEL_FOUND');
    this.name = 'YouTubeNoChannelError';
  }
}

export class YouTubeConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'YouTubeConfigError';
  }
}

export interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export function getOAuthConfig(): GoogleOAuthConfig {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI || process.env.YOUTUBE_REDIRECT_URI;

  if (!clientId || !clientSecret || !redirectUri) {
    throw new YouTubeConfigError(
      'Missing required Google OAuth environment variables. Ensure GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REDIRECT_URI (or YOUTUBE_REDIRECT_URI) are set.'
    );
  }

  return { clientId, clientSecret, redirectUri };
}

// Minimal scopes: video upload + read-only channel metadata to fetch channel ID, title, and avatar
export const YOUTUBE_OAUTH_SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly',
];

/**
 * Builds Google OAuth 2.0 authorization URL.
 */
export function buildGoogleAuthUrl(state: string, config?: GoogleOAuthConfig): string {
  const { clientId, redirectUri } = config || getOAuthConfig();

  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', YOUTUBE_OAUTH_SCOPES.join(' '));
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent'); // Force consent to guarantee refresh_token
  url.searchParams.set('state', state);

  return url.toString();
}

export interface TokenExchangeResponse {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  scope: string;
}

/**
 * Server-only exchange of authorization code for access and refresh tokens.
 */
export async function exchangeAuthCodeForTokens(
  code: string,
  config?: GoogleOAuthConfig
): Promise<TokenExchangeResponse> {
  const { clientId, clientSecret, redirectUri } = config || getOAuthConfig();

  const params = new URLSearchParams({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  });

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });

  const data = await res.json();

  if (!res.ok || data.error) {
    const errorDesc = data.error_description || data.error || 'Token exchange failed';
    throw new YouTubeApiError(`Failed to exchange authorization code: ${errorDesc}`, res.status, data.error);
  }

  if (!data.access_token) {
    throw new YouTubeApiError('Google response did not contain an access_token', 500);
  }

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || '',
    expiresIn: data.expires_in || 3600,
    scope: data.scope || '',
  };
}

export interface TokenRefreshResponse {
  accessToken: string;
  expiresIn: number;
  scope?: string;
}

/**
 * Refreshes an expired access token using the stored refresh token.
 */
export async function refreshGoogleAccessToken(
  refreshToken: string,
  config?: GoogleOAuthConfig
): Promise<TokenRefreshResponse> {
  if (!refreshToken) {
    throw new YouTubeAuthRevokedError('Cannot refresh token: refresh token is missing.');
  }

  const { clientId, clientSecret } = config || getOAuthConfig();

  const params = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });

  const data = await res.json();

  if (!res.ok || data.error) {
    if (data.error === 'invalid_grant' || data.error === 'unauthorized_client') {
      throw new YouTubeAuthRevokedError(
        'YouTube authorization has been revoked or expired. Please reconnect your YouTube account.'
      );
    }
    throw new YouTubeApiError(
      `Failed to refresh YouTube access token: ${data.error_description || data.error}`,
      res.status,
      data.error
    );
  }

  return {
    accessToken: data.access_token,
    expiresIn: data.expires_in || 3600,
    scope: data.scope,
  };
}

export interface ChannelProfile {
  channelId: string;
  channelTitle: string;
  thumbnailUrl?: string;
}

/**
 * Fetches the authenticated user's YouTube channel snippet (ID, title, thumbnail).
 */
export async function getYouTubeChannelProfile(accessToken: string): Promise<ChannelProfile> {
  const url = 'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true';

  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
  });

  const data = await res.json();

  if (!res.ok || data.error) {
    if (res.status === 403 && data.error?.errors?.some((e: any) => e.reason === 'quotaExceeded')) {
      throw new YouTubeQuotaExceededError();
    }
    throw new YouTubeApiError(
      `Failed to retrieve YouTube channel profile: ${data.error?.message || res.statusText}`,
      res.status,
      data.error?.errors?.[0]?.reason
    );
  }

  const items = data.items;
  if (!items || !Array.isArray(items) || items.length === 0) {
    throw new YouTubeNoChannelError('No YouTube channel found for this Google account.');
  }

  const firstChannel = items[0];
  const snippet = firstChannel.snippet || {};
  const thumbnail =
    snippet.thumbnails?.medium?.url ||
    snippet.thumbnails?.default?.url ||
    snippet.thumbnails?.high?.url;

  return {
    channelId: firstChannel.id,
    channelTitle: snippet.title || 'YouTube Channel',
    thumbnailUrl: thumbnail,
  };
}

/**
 * Revokes an OAuth token when a user disconnects their channel.
 */
export async function revokeGoogleToken(token: string): Promise<boolean> {
  if (!token) return true;

  try {
    const res = await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    return res.ok;
  } catch (err) {
    console.warn('[YouTube API] Token revocation warning:', err);
    return false;
  }
}

export interface ResumableSessionRequest {
  title: string;
  description?: string;
  tags?: string[];
  privacyStatus: 'private' | 'unlisted' | 'public';
  fileSize: number;
}

/**
 * Initiates an official YouTube resumable upload session on the server.
 * Returns the resumable upload URL (Location header) directly from Google.
 * Sensitive OAuth tokens are NEVER sent to the client.
 */
export async function initiateYouTubeResumableUpload(
  accessToken: string,
  metadata: ResumableSessionRequest
): Promise<{ uploadUrl: string }> {
  if (!metadata.fileSize || metadata.fileSize <= 0) {
    throw new YouTubeApiError('Invalid file size for video upload.', 400, 'INVALID_FILE_SIZE');
  }

  if (!metadata.title || metadata.title.trim() === '') {
    throw new YouTubeApiError('Video title is required.', 400, 'MISSING_TITLE');
  }

  // Force default privacy to private if not explicitly set
  const privacyStatus = ['private', 'unlisted', 'public'].includes(metadata.privacyStatus)
    ? metadata.privacyStatus
    : 'private';

  const initiationUrl = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status';

  const bodyPayload = {
    snippet: {
      title: metadata.title.trim().substring(0, 100), // Max 100 chars
      description: (metadata.description || '').substring(0, 5000), // Max 5000 chars
      tags: Array.isArray(metadata.tags) ? metadata.tags.slice(0, 50) : [],
      categoryId: '22', // People & Blogs default
    },
    status: {
      privacyStatus,
      selfDeclaredMadeForKids: false,
      embeddable: true,
    },
  };

  const res = await fetch(initiationUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Length': String(metadata.fileSize),
      'X-Upload-Content-Type': 'video/mp4',
    },
    body: JSON.stringify(bodyPayload),
  });

  if (!res.ok) {
    let errorData: any = {};
    try {
      errorData = await res.json();
    } catch {}

    const isQuota =
      res.status === 403 &&
      errorData.error?.errors?.some((e: any) => e.reason === 'quotaExceeded');

    if (isQuota) {
      throw new YouTubeQuotaExceededError();
    }

    const message = errorData.error?.message || `YouTube upload initiation failed with status ${res.status}`;
    const reason = errorData.error?.errors?.[0]?.reason || 'INITIATION_FAILED';

    throw new YouTubeApiError(message, res.status, reason);
  }

  const uploadUrl = res.headers.get('Location') || res.headers.get('location');

  if (!uploadUrl) {
    throw new YouTubeApiError('Google did not return a resumable upload Location header.', 502, 'MISSING_LOCATION');
  }

  // Security validation: verify that the returned URL is genuinely a Google upload endpoint
  try {
    const parsed = new URL(uploadUrl);
    const isGoogleUploadHost =
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'www.googleapis.com' || parsed.hostname === 'youtube.googleapis.com');

    if (!isGoogleUploadHost) {
      throw new YouTubeApiError('Returned resumable session host is not an authorized Google endpoint.', 502);
    }
  } catch (err: any) {
    throw new YouTubeApiError(`Invalid resumable upload URL: ${err.message}`, 502);
  }

  return { uploadUrl };
}
