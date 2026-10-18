import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { startUserSession, checkUserSuspension, ProductType } from '@/server/activity/user-activity.service';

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

    // 2. Resolve product parameter
    let product: ProductType = 'studio';
    try {
      const body = await req.json();
      if (body?.product === 'library' || body?.product === 'libaray') {
        product = 'library';
      }
    } catch {
      // Default to studio
    }

    // 3. Start session
    const session = await startUserSession(userId, product);

    return NextResponse.json({
      success: true,
      sessionId: session.sessionId,
      startedAt: session.startedAt,
      product,
    }, { status: 201 });

  } catch (err: any) {
    if (err?.message === 'ACCOUNT_SUSPENDED') {
      return NextResponse.json(
        { error: 'Account suspended: Access denied', code: 'ACCOUNT_SUSPENDED' },
        { status: 403 }
      );
    }

    console.error('[API /api/session/start] Error:', err);
    return NextResponse.json(
      { error: 'Failed to start session', detail: err.message },
      { status: 500 }
    );
  }
}
