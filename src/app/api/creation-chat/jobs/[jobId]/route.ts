import { NextRequest, NextResponse } from 'next/server';
import { verifyProjectOwnership } from '@/lib/project-auth';
import { getCreationJobById } from '@/server/creation-chat/creation-jobs-db';
import { CreationJobRunner } from '@/server/creation-chat/CreationJobRunner';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  try {
    const { jobId } = await context.params;
    const job = await getCreationJobById(jobId);
    if (!job) {
      return NextResponse.json({ error: 'Creation job not found' }, { status: 404 });
    }

    const ownership = await verifyProjectOwnership(req, job.projectId);
    if (!ownership.authorized) {
      return NextResponse.json({ error: ownership.error }, { status: ownership.status });
    }

    CreationJobRunner.ensureStarted();
    return NextResponse.json({ job });
  } catch (err: any) {
    console.error('[API /creation-chat/jobs/[jobId] GET] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to fetch creation job status' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  try {
    const { jobId } = await context.params;
    const job = await getCreationJobById(jobId);
    if (!job) {
      return NextResponse.json({ error: 'Creation job not found' }, { status: 404 });
    }

    const ownership = await verifyProjectOwnership(req, job.projectId);
    if (!ownership.authorized) {
      return NextResponse.json({ error: ownership.error }, { status: ownership.status });
    }

    const cancelled = await CreationJobRunner.cancelJob(jobId);
    return NextResponse.json({ job: cancelled });
  } catch (err: any) {
    console.error('[API /creation-chat/jobs/[jobId] DELETE] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to cancel creation job' },
      { status: 500 }
    );
  }
}
