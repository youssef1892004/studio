import { NextRequest, NextResponse } from 'next/server';
import { resolveToolsUserId } from '@/server/tools/tools-auth';
import { listShellProjectsMetadata } from '@/server/tools/tools-ledger-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const userId = resolveToolsUserId(req);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const metadata = listShellProjectsMetadata(userId);
  return NextResponse.json({ ok: true, ...metadata });
}
