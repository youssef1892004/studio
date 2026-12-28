import { NextRequest, NextResponse } from 'next/server';
import { resolveToolsUserId } from '@/server/tools/tools-auth';
import { getToolJobById } from '@/server/tools/tools-ledger-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  const userId = resolveToolsUserId(req);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { jobId } = await context.params;
  const job = getToolJobById(jobId, userId);
  if (!job) {
    return NextResponse.json({ error: 'Job not found' }, { status: 404 });
  }
  return NextResponse.json({ ok: true, job });
}
