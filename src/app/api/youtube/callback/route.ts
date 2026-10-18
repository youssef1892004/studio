import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import {
  validateOAuthState,
  OAUTH_STATE_COOKIE_NAME,
  sanitizeReturnTo,
} from '@/lib/youtube/oauth-state';
import {
  exchangeAuthCodeForTokens,
  getYouTubeChannelProfile,
} from '@/lib/youtube/youtube-api';
import { encryptToken } from '@/lib/youtube/token-crypto';
import { saveYouTubeChannel } from '@/lib/youtube/youtube-db';

export const runtime = 'nodejs';

function getBaseUrl(req: NextRequest): string {
  const forwardedHost = req.headers.get('x-forwarded-host');
  const forwardedProto = req.headers.get('x-forwarded-proto') || 'https';
  if (forwardedHost) {
    return `${forwardedProto}://${forwardedHost}`;
  }
  if (process.env.NEXT_PUBLIC_BASE_URL) {
    return process.env.NEXT_PUBLIC_BASE_URL.replace(/\/$/, '');
  }
  if (process.env.GOOGLE_REDIRECT_URI) {
    try {
      return new URL(process.env.GOOGLE_REDIRECT_URI).origin;
    } catch {}
  }
  const url = new URL(req.url);
  if (url.hostname === '0.0.0.0' || url.hostname === 'localhost') {
    return 'https://studio.muejam.com';
  }
  return url.origin;
}

function createRedirectUrl(path: string, req: NextRequest, params?: Record<string, string>): URL {
  const base = getBaseUrl(req);
  const url = new URL(path, base);
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value);
    }
  }
  return url;
}

/**
 * GET /api/youtube/callback
 * Handles OAuth callback from Google.
 * Validates CSRF state, exchanges authorization code on server,
 * encrypts tokens, persists channel record, and redirects safely.
 */
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  const returnedState = url.searchParams.get('state');
  const googleError = url.searchParams.get('error');

  const cookieValue = req.cookies.get(OAUTH_STATE_COOKIE_NAME)?.value;
  const currentUserId = getUserId(req);

  // If user is not authenticated at all during callback
  if (!currentUserId) {
    const loginUrl = createRedirectUrl('/ar/login', req, { error: 'session_expired' });
    const res = NextResponse.redirect(loginUrl);
    res.cookies.delete(OAUTH_STATE_COOKIE_NAME);
    return res;
  }

  // Handle user cancellation / denied consent from Google
  if (googleError) {
    const returnTo = sanitizeReturnTo('/ar/studio');
    const redirectUrl = createRedirectUrl(returnTo, req, {
      youtube_error: googleError === 'access_denied' ? 'cancelled' : googleError,
    });

    const res = NextResponse.redirect(redirectUrl);
    res.cookies.delete(OAUTH_STATE_COOKIE_NAME);
    return res;
  }

  // Validate OAuth State
  const validation = validateOAuthState(returnedState, cookieValue, currentUserId);

  if (!validation.isValid) {
    console.error('[/api/youtube/callback] State validation failed:', validation.error);
    const redirectUrl = createRedirectUrl(validation.returnTo, req, {
      youtube_error: 'invalid_state',
    });

    const res = NextResponse.redirect(redirectUrl);
    res.cookies.delete(OAUTH_STATE_COOKIE_NAME);
    return res;
  }

  const safeReturnTo = validation.returnTo;

  if (!code) {
    const redirectUrl = createRedirectUrl(safeReturnTo, req, {
      youtube_error: 'missing_code',
    });
    const res = NextResponse.redirect(redirectUrl);
    res.cookies.delete(OAUTH_STATE_COOKIE_NAME);
    return res;
  }

  try {
    // 1. Exchange code for OAuth tokens
    const tokens = await exchangeAuthCodeForTokens(code);

    // 2. Fetch authenticated YouTube channel details
    const channelProfile = await getYouTubeChannelProfile(tokens.accessToken);

    // 3. Encrypt sensitive tokens using AES-256-GCM
    const encryptedRefreshToken = encryptToken(tokens.refreshToken);
    const encryptedAccessToken = tokens.accessToken ? encryptToken(tokens.accessToken) : undefined;
    const tokenExpiry = new Date(Date.now() + (tokens.expiresIn - 60) * 1000);

    // 4. Persist to database (Voice_Studio.youtube_channels)
    await saveYouTubeChannel({
      userId: currentUserId,
      channelId: channelProfile.channelId,
      channelTitle: channelProfile.channelTitle,
      thumbnailUrl: channelProfile.thumbnailUrl,
      encryptedRefreshToken,
      encryptedAccessToken,
      tokenExpiry,
      scope: tokens.scope,
    });

    // 5. Construct safe success redirect
    const successUrl = createRedirectUrl(safeReturnTo, req, {
      youtube_connected: 'true',
      channel_id: channelProfile.channelId,
      channel_title: channelProfile.channelTitle,
    });

    const response = NextResponse.redirect(successUrl);
    // Invalidate state cookie (single use / replay prevention)
    response.cookies.delete(OAUTH_STATE_COOKIE_NAME);

    return response;
  } catch (err: any) {
    console.error('[/api/youtube/callback] Error processing authorization:', err.message);

    const errorCode = err?.errorCode || 'oauth_failed';
    const redirectUrl = createRedirectUrl(safeReturnTo, req, {
      youtube_error: errorCode,
    });

    const response = NextResponse.redirect(redirectUrl);
    response.cookies.delete(OAUTH_STATE_COOKIE_NAME);
    return response;
  }
}
