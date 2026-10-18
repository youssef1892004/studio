import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { endUserSession } from '@/server/activity/user-activity.service';

export async function POST(req: NextRequest) {
  try {
    const userId = getUserId(req);
    
    // Attempt to read sessionId and product from request body if present
    let sessionId: string | undefined;
    let product: 'studio' | 'library' = 'studio';

    try {
      const body = await req.json();
      sessionId = body?.sessionId;
      if (body?.product === 'library' || body?.product === 'libaray') {
        product = 'library';
      }
    } catch {
      // Body may be empty in simple logout calls
    }

    if (userId && sessionId) {
      try {
        await endUserSession(userId, sessionId, product);
      } catch (sessionErr) {
        console.error('[Logout] Failed to end session record:', sessionErr);
      }
    }
  } catch (err) {
    console.error('[Logout] Error during session termination:', err);
  }

  const response = NextResponse.json({ success: true, message: 'Logged out successfully' });
  
  response.cookies.set({
    name: 'token',
    value: '',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
    expires: new Date(0),
  });

  return response;
}
