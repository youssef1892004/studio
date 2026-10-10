import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { getCreditHistory } from '@/server/credits/credits.service';

export async function GET(req: NextRequest) {
  const userId = getUserId(req);

  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const history = await getCreditHistory(userId, 50);
    return NextResponse.json({ success: true, history });
  } catch (error: any) {
    console.error("[API GET /api/usage/history Error]:", error);
    return NextResponse.json(
      { error: error.message || 'Failed to fetch credit history' },
      { status: 500 }
    );
  }
}
