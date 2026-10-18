import { NextRequest, NextResponse } from 'next/server';
import { checkIsAdmin } from '@/lib/admin-auth';
import { updateUserAccountStatus, AccountStatus } from '@/server/activity/user-activity.service';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    if (!checkIsAdmin(req)) {
      return NextResponse.json(
        { error: 'Unauthorized: Admin access required', code: 'FORBIDDEN' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const userId = body?.userId;
    const status = body?.status as AccountStatus;

    if (!userId || typeof userId !== 'string') {
      return NextResponse.json(
        { error: 'Bad Request: Missing or invalid userId', code: 'INVALID_USER_ID' },
        { status: 400 }
      );
    }

    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
      return NextResponse.json(
        { error: 'Bad Request: userId must be a valid UUID', code: 'INVALID_UUID' },
        { status: 400 }
      );
    }

    if (status !== 'active' && status !== 'inactive' && status !== 'suspended') {
      return NextResponse.json(
        { error: "Bad Request: status must be 'active', 'inactive', or 'suspended'", code: 'INVALID_STATUS' },
        { status: 400 }
      );
    }

    await updateUserAccountStatus(userId, status);

    return NextResponse.json({
      success: true,
      userId,
      status,
      message: `User account status updated to '${status}'.${status === 'suspended' ? ' All active sessions were terminated.' : ''}`,
    }, { status: 200 });

  } catch (err: any) {
    console.error('[API /api/admin/user-status] Error:', err);
    return NextResponse.json(
      { error: 'Failed to update user account status', detail: err.message },
      { status: 500 }
    );
  }
}
