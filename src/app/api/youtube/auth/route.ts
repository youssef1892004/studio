import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { createOAuthState, OAUTH_STATE_COOKIE_NAME } from '@/lib/youtube/oauth-state';
import { buildGoogleAuthUrl } from '@/lib/youtube/youtube-api';

export const runtime = 'nodejs';

/**
 * GET /api/youtube/auth
 * Initiates the Google OAuth 2.0 flow for YouTube publishing.
 * Requires user authentication; generates CSRF state and redirects safely.
 */
export async function GET(req: NextRequest) {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return NextResponse.json(
        { error: 'Authentication required to connect YouTube channel.' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(req.url);
    const returnTo = searchParams.get('return_to');

    const { state, cookieValue } = createOAuthState(userId, returnTo);
    const googleAuthUrl = buildGoogleAuthUrl(state);

    const response = NextResponse.redirect(googleAuthUrl);

    // Set secure, SameSite=Lax, HttpOnly state cookie
    // SameSite=Lax is critical so the cookie is sent on the top-level GET callback redirect from accounts.google.com
    response.cookies.set({
      name: OAUTH_STATE_COOKIE_NAME,
      value: cookieValue,
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 600, // 10 minutes
      path: '/',
    });

    return response;
  } catch (err: any) {
    console.error('[/api/youtube/auth] Initiation error:', err.message);
    return NextResponse.json(
      { error: err?.message || 'Failed to initiate YouTube authorization.' },
      { status: 500 }
    );
  }
}
