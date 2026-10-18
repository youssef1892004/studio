import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { updateSessionHeartbeat, checkUserSuspension, ProductType } from '@/server/activity/user-activity.service';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const userId = getUserId(req);
    if (!userId) {
      return NextResponse.json(
        { error: 'Unauthorized: Authentication required', code: 'UNAUTHORIZED' },
        { status: 401 }
      );
    }

    // 1. Verify account status
    const { isSuspended } = await checkUserSuspension(userId);
    if (isSuspended) {
      return NextResponse.json(
        { error: 'Account suspended: Access denied', code: 'ACCOUNT_SUSPENDED' },
        { status: 403 }
      );
    }

    // 2. Parse payload
    const body = await req.json();
    const sessionId = body?.sessionId;
    if (!sessionId) {
      return NextResponse.json(
        { error: 'Bad Request: Missing sessionId', code: 'MISSING_SESSION_ID' },
        { status: 400 }
      );
    }

    const product: ProductType = (body?.product === 'library' || body?.product === 'libaray') ? 'library' : 'studio';

    // 3. Update heartbeat
    const updated = await updateSessionHeartbeat(userId, sessionId, product);
    if (!updated) {
      // Session might have been ended or doesn't belong to this user
      return NextResponse.json(
        { error: 'Session not found or already ended', code: 'SESSION_EXPIRED', requiresNewSession: true },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
    }, { status: 200 });

  } catch (err: any) {
    if (err?.message === 'ACCOUNT_SUSPENDED') {
      return NextResponse.json(
        { error: 'Account suspended: Access denied', code: 'ACCOUNT_SUSPENDED' },
        { status: 403 }
      );
    }

    console.error('[API /api/session/heartbeat] Error:', err);
    return NextResponse.json(
      { error: 'Failed to update heartbeat', detail: err.message },
      { status: 500 }
    );
  }
}
