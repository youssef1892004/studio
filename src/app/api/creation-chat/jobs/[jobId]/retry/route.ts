import { NextRequest, NextResponse } from 'next/server';
import { verifyProjectOwnership } from '@/lib/project-auth';
import { getCreationJobById } from '@/server/creation-chat/creation-jobs-db';
import { CreationJobRunner } from '@/server/creation-chat/CreationJobRunner';
import {
  BillingServiceUnavailableError,
  InsufficientCreditsForJobError,
} from '@/server/credits/background-job-billing';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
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

    if (job.status !== 'failed' && job.status !== 'cancelled') {
      return NextResponse.json({ job, message: 'Job is already active or completed' });
    }

    const retried = await CreationJobRunner.retryJob(jobId);
    if (!retried) {
      return NextResponse.json({ error: 'Could not requeue creation job' }, { status: 409 });
    }

    return NextResponse.json({ job: retried }, { status: 202 });
  } catch (err: any) {
    if (err instanceof InsufficientCreditsForJobError) {
      return NextResponse.json(
        {
          error: 'CREDITS_LIMIT_REACHED',
          code: 'CREDITS_LIMIT_REACHED',
          message: err.message,
          requiredCredits: err.requiredCredits,
          usage: err.walletStatus,
        },
        { status: 429 }
      );
    }
    if (err instanceof BillingServiceUnavailableError) {
      return NextResponse.json(
        {
          error: err.message,
          code: err.code,
          retryable: true,
        },
        { status: 503, headers: { 'Retry-After': '30' } }
      );
    }
    console.error('[API /creation-chat/jobs/[jobId]/retry POST] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to retry creation job' },
      { status: 500 }
    );
  }
}
