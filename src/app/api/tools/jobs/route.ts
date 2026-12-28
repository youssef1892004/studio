import { NextRequest, NextResponse } from 'next/server';
import { getToolById } from '@/lib/tools/registry';
import type { ToolJob } from '@/lib/tools/types';
import { resolveToolsUserId } from '@/server/tools/tools-auth';
import { createToolJobId, listToolJobs, saveToolJob } from '@/server/tools/tools-ledger-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const userId = resolveToolsUserId(req);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { searchParams } = new URL(req.url);
  const toolId = searchParams.get('toolId') || undefined;
  const projectId = searchParams.get('projectId') || undefined;
  const jobs = listToolJobs({ userId, toolId, projectId });
  return NextResponse.json({ ok: true, userId, jobs });
}

export async function POST(req: NextRequest) {
  const userId = resolveToolsUserId(req);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const tool = getToolById(String(body?.toolId || ''));
  if (!tool) {
    return NextResponse.json({ error: `Unknown toolId: ${body?.toolId || ''}` }, { status: 400 });
  }
  const job: ToolJob = {
    id: createToolJobId(),
    userId,
    ...(body?.projectId ? { projectId: String(body.projectId) } : {}),
    toolId: tool.id,
    status: 'queued',
    input: body?.input && typeof body.input === 'object' ? body.input : {},
    output: null,
    estimatedCredits: Number(body?.estimatedCredits ?? tool.estimatedCredits),
    chargedCredits: 0,
    providerCalls: [],
    createdAt: new Date().toISOString(),
  };
  saveToolJob(job);
  return NextResponse.json({ ok: true, job }, { status: 201 });
}
