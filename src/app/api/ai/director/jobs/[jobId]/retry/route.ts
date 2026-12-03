import { NextRequest, NextResponse } from 'next/server';
import { verifyProjectOwnership } from '@/lib/project-auth';
import { getCreationJobById } from '@/server/creation-chat/creation-jobs-db';
import { CreationJobRunner } from '@/server/creation-chat/CreationJobRunner';
import { mapCreationJobToAIGenerationJob } from '@/server/ai/director/StudioDirectorProcessor';
import {
  BillingServiceUnavailableError,
  checkStudioDirectorDurableQueueReady,
  InsufficientCreditsForJobError,
} from '@/server/credits/background-job-billing';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface RouteContext {
  params: Promise<{ jobId: string }>;
}

/**
 * POST /api/ai/director/jobs/[jobId]/retry
 * Retries a failed or cancelled Studio AI Director job on the same durable job record,
 * preserving per-scene checkpoints and S3-verified completed scene assets while
 * reserving credits strictly for remaining uncompleted work.
 */
export async function POST(req: NextRequest, context: RouteContext) {
  try {
    const { jobId } = await context.params;
    const existing = await getCreationJobById(jobId);

    if (!existing || existing.jobType !== 'studio_director_generation') {
      return NextResponse.json({ success: false, error: 'Job not found.' }, { status: 404 });
    }

    const ownership = await verifyProjectOwnership(req, existing.projectId);
    if (!ownership.authorized || !ownership.userId) {
      return NextResponse.json(
        { success: false, error: ownership.error || 'Unauthorized' },
        { status: ownership.status || 401 }
      );
    }

    const safety = await checkStudioDirectorDurableQueueReady();
    if (!safety.safeToExecute) {
      throw new BillingServiceUnavailableError(safety.message, safety.reasonCode);
    }

    const apiKey = process.env.DEEPSEEK_API_KEY || '';
    if (!apiKey || apiKey === 'dummy' || !apiKey.startsWith('sk-')) {
      return NextResponse.json(
        {
          success: false,
          error: 'DEEPSEEK_API_KEY is not configured on the server.',
          code: 'PROVIDER_NOT_CONFIGURED',
        },
        { status: 503 }
      );
    }

    if (existing.status !== 'failed' && existing.status !== 'cancelled') {
      return NextResponse.json(
        {
          success: false,
          error: 'Only failed or cancelled jobs can be retried.',
          job: mapCreationJobToAIGenerationJob(existing),
        },
        { status: 409 }
      );
    }

    const retried = await CreationJobRunner.retryJob(jobId);
    if (!retried) {
      return NextResponse.json(
        { success: false, error: 'Could not requeue generation job.' },
        { status: 409 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        job: mapCreationJobToAIGenerationJob(retried),
      },
      { status: 202 }
    );
  } catch (error: any) {
    if (error instanceof InsufficientCreditsForJobError) {
      return NextResponse.json(
        {
          success: false,
          error: 'CREDITS_LIMIT_REACHED',
          code: 'CREDITS_LIMIT_REACHED',
          message: error.message,
          requiredCredits: error.requiredCredits,
          usage: error.walletStatus,
        },
        { status: 429 }
      );
    }
    if (error instanceof BillingServiceUnavailableError) {
      return NextResponse.json(
        {
          success: false,
          error: error.message,
          code: error.code,
          retryable: true,
        },
        { status: 503, headers: { 'Retry-After': '60' } }
      );
    }
    console.error('[API /api/ai/director/jobs/[jobId]/retry] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to retry job.' },
      { status: 500 }
    );
  }
}
