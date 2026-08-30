import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { getUserWalletStatus } from '@/server/credits/credits.service';

export async function GET(req: NextRequest) {
  const userId = getUserId(req);

  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const status = await getUserWalletStatus(userId);
    return NextResponse.json(status);
  } catch (error: any) {
    console.error("[API GET /api/usage Error]:", error);
    return NextResponse.json(
      { error: error.message || 'Failed to fetch credit usage' },
      { status: 500 }
    );
  }
}
