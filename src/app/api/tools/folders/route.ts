import { NextRequest, NextResponse } from 'next/server';
import { resolveToolsUserId } from '@/server/tools/tools-auth';
import {
  createProjectFolder,
  listProjectFolders,
} from '@/server/tools/tools-ledger-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const userId = resolveToolsUserId(req);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const folders = listProjectFolders(userId);
  return NextResponse.json({ ok: true, folders });
}

export async function POST(req: NextRequest) {
  const userId = resolveToolsUserId(req);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const name = String(body?.name || '').trim();
  const scope = body?.scope === 'team' ? 'team' : 'private';
  if (!name) {
    return NextResponse.json({ ok: false, error: 'FOLDER_NAME_REQUIRED' }, { status: 400 });
  }
  const folder = createProjectFolder({ userId, name, scope });
  return NextResponse.json({ ok: true, folder }, { status: 201 });
}
