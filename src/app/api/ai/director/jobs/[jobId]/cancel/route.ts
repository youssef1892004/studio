import { NextRequest, NextResponse } from 'next/server';
import { verifyProjectOwnership } from '@/lib/project-auth';
import { getGenerationJobById } from '@/lib/director/ai-generation-jobs-db';
import { AIGenerationWorker } from '@/server/ai/director/AIGenerationWorker';

interface RouteContext {
  params: Promise<{ jobId: string }>;
}

/**
 * POST /api/ai/director/jobs/[jobId]/cancel
 * Requests cancellation of an in-flight or queued generation job.
 */
export async function POST(req: NextRequest, context: RouteContext) {
  try {
    const { jobId } = await context.params;
    const job = await getGenerationJobById(jobId);

    if (!job) {
      return NextResponse.json({ success: false, error: 'Job not found.' }, { status: 404 });
    }

    const ownership = await verifyProjectOwnership(req, job.projectId);
    if (!ownership.authorized) {
      return NextResponse.json({ success: false, error: ownership.error }, { status: ownership.status });
    }

    await AIGenerationWorker.requestCancel(jobId);

    return NextResponse.json({
      success: true,
      message: 'Cancellation requested successfully.',
    });
  } catch (error: any) {
    console.error('[API /api/ai/director/jobs/[jobId]/cancel] Error:', error);
    return NextResponse.json({ success: false, error: error.message || 'Failed to cancel job.' }, { status: 500 });
  }
}

