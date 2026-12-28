import { NextRequest, NextResponse } from 'next/server';
import { resolveToolsUserId } from '@/server/tools/tools-auth';
import { listProjectAddedJobItems } from '@/server/tools/tools-ledger-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ projectId: string }> }
) {
  const userId = resolveToolsUserId(req);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { projectId } = await context.params;
  const items = listProjectAddedJobItems({ projectId, userId });
  return NextResponse.json({ ok: true, projectId, items });
}
