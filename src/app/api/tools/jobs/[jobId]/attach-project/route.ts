import { NextRequest, NextResponse } from 'next/server';
import { resolveToolsUserId } from '@/server/tools/tools-auth';
import { attachJobToProject } from '@/server/tools/tools-ledger-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  const userId = resolveToolsUserId(req);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { jobId } = await context.params;
  const body = await req.json().catch(() => ({}));
  const projectId = String(body?.projectId || '').trim();
  if (!projectId) {
    return NextResponse.json({ error: 'projectId is required' }, { status: 400 });
  }
  try {
    const item = attachJobToProject({
      userId,
      jobId,
      projectId,
      title: typeof body?.title === 'string' ? body.title : undefined,
      summary: typeof body?.summary === 'string' ? body.summary : undefined,
    });
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 404 });
  }
}
