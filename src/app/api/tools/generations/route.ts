import { NextRequest, NextResponse } from 'next/server';
import { resolveToolsUserId } from '@/server/tools/tools-auth';
import {
  insertToolGeneration,
  listToolGenerations,
} from '@/server/tools/tool-generations-db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const userId = resolveToolsUserId(req);
  if (!userId) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const { searchParams } = new URL(req.url);
    const toolId = searchParams.get('toolId') || undefined;
    const projectId = searchParams.get('projectId') || undefined;
    const favoritesOnly = searchParams.get('favorites') === 'true';
    const limit = Number(searchParams.get('limit') || 30);
    const offset = Number(searchParams.get('offset') || 0);
    const generations = await listToolGenerations({
      userId,
      toolId,
      projectId,
      favoritesOnly,
      limit,
      offset,
    });
    return NextResponse.json({ ok: true, generations });
  } catch (err: unknown) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const userId = resolveToolsUserId(req);
  if (!userId) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = await req.json().catch(() => ({}));
    const toolId = String(body?.toolId || '').trim();
    if (!toolId) {
      return NextResponse.json({ ok: false, error: 'toolId is required' }, { status: 400 });
    }
    const record = await insertToolGeneration({
      userId,
      projectId: typeof body?.projectId === 'string' ? body.projectId : null,
      toolId,
      title: String(body?.title || toolId),
      status: body?.status || 'completed',
      inputJson: body?.inputJson && typeof body.inputJson === 'object' ? body.inputJson : {},
      outputJson: body?.outputJson && typeof body.outputJson === 'object' ? body.outputJson : {},
      assetUrls: Array.isArray(body?.assetUrls) ? body.assetUrls.map(String) : [],
      creditsUsed: Number(body?.creditsUsed || 0),
      provider: typeof body?.provider === 'string' ? body.provider : null,
      model: typeof body?.model === 'string' ? body.model : null,
    });
    return NextResponse.json({ ok: true, generation: record }, { status: 201 });
  } catch (err: unknown) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
