import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { getUserLimits } from '@/server/limits/user-limits.service';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const userId = getUserId(req);

  if (!userId) {
    return NextResponse.json(
      { error: 'Unauthorized: Authentication required' },
      { status: 401 }
    );
  }

  try {
    const limits = await getUserLimits(userId);
    return NextResponse.json({
      success: true,
      limits,
    });
  } catch (err: any) {
    console.error('[API /api/user/limits] Error:', err);
    return NextResponse.json(
      { error: 'Failed to fetch user limits', detail: err.message },
      { status: 500 }
    );
  }
}
