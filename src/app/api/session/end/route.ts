import { NextRequest, NextResponse } from 'next/server';
import { getUserId, verifyToken } from '@/lib/server-auth';
import { endUserSession, ProductType } from '@/server/activity/user-activity.service';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    let body: any = null;
    const contentType = req.headers.get('content-type') || '';

    if (contentType.includes('application/json')) {
      try {
        body = await req.json();
      } catch {
        body = null;
      }
    } else {
      try {
        const rawText = await req.text();
        if (rawText) {
          body = JSON.parse(rawText);
        }
      } catch {
        body = null;
      }
    }

    let userId = getUserId(req);
    if (!userId && body?.token && typeof body.token === 'string') {
      userId = verifyToken(body.token);
    }

    if (!userId) {
      return NextResponse.json(
        { error: 'Unauthorized: Authentication required', code: 'UNAUTHORIZED' },
        { status: 401 }
      );
    }

    const sessionId = body?.sessionId;
    if (!sessionId) {
      return NextResponse.json(
        { error: 'Bad Request: Missing sessionId', code: 'MISSING_SESSION_ID' },
        { status: 400 }
      );
    }

    const product: ProductType = (body?.product === 'library' || body?.product === 'libaray') ? 'library' : 'studio';

    const ended = await endUserSession(userId, sessionId, product);

    return NextResponse.json({
      success: true,
      ended,
      endedAt: new Date().toISOString(),
    }, { status: 200 });

  } catch (err: any) {
    console.error('[API /api/session/end] Error:', err);
    return NextResponse.json(
      { error: 'Failed to end session', detail: err.message },
      { status: 500 }
    );
  }
}
