import { NextRequest, NextResponse } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { verifyProjectOwnership } from '@/lib/project-auth';
import {
  getGenerationJobById,
  listGenerationOutputs,
  deleteGenerationJob,
} from '@/lib/director/ai-generation-jobs-db';

interface RouteContext {
  params: Promise<{ jobId: string }>;
}

/**
 * GET /api/ai/director/jobs/[jobId]
 * Fetches status, current stage, progress, outputs, and result of a specific job.
 */
export async function GET(req: NextRequest, context: RouteContext) {
  try {
    const { jobId } = await context.params;
    const job = await getGenerationJobById(jobId);

    if (!job) {
      return NextResponse.json({ success: false, error: 'Job not found.' }, { status: 404 });
    }

    // Verify ownership of the job's project
    const ownership = await verifyProjectOwnership(req, job.projectId);
    if (!ownership.authorized) {
      return NextResponse.json({ success: false, error: ownership.error }, { status: ownership.status });
    }

    const outputs = await listGenerationOutputs(jobId);

    return NextResponse.json({
      success: true,
      job,
      outputs,
    });
  } catch (error: any) {
    console.error('[API /api/ai/director/jobs/[jobId]] GET Error:', error);
    return NextResponse.json({ success: false, error: error.message || 'Failed to fetch job.' }, { status: 500 });
  }
}

/**
 * DELETE /api/ai/director/jobs/[jobId]
 * Deletes a historical generation job without deleting shared project assets.
 */
export async function DELETE(req: NextRequest, context: RouteContext) {
  try {
    const { jobId } = await context.params;
    const job = await getGenerationJobById(jobId);

    if (!job) {
      return NextResponse.json({ success: false, error: 'Job not found.' }, { status: 404 });
    }

    // Verify ownership of the job's project
    const ownership = await verifyProjectOwnership(req, job.projectId);
    if (!ownership.authorized) {
      return NextResponse.json({ success: false, error: ownership.error }, { status: ownership.status });
    }

    await deleteGenerationJob(jobId, job.projectId);

    return NextResponse.json({
      success: true,
      message: 'Generation job record deleted successfully.',
    });
  } catch (error: any) {
    console.error('[API /api/ai/director/jobs/[jobId]] DELETE Error:', error);
    return NextResponse.json({ success: false, error: error.message || 'Failed to delete job.' }, { status: 500 });
  }
}

