import { NextRequest, NextResponse } from 'next/server';
import { verifyProjectOwnership } from '@/lib/project-auth';
import { getCreationJobById } from '@/server/creation-chat/creation-jobs-db';
import { CreationJobRunner } from '@/server/creation-chat/CreationJobRunner';
import { mapCreationJobToAIGenerationJob } from '@/server/ai/director/StudioDirectorProcessor';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface RouteContext {
  params: Promise<{ jobId: string }>;
}

/**
 * POST /api/ai/director/jobs/[jobId]/cancel
 * Requests graceful cancellation of an in-flight or queued Studio AI Director job
 * and immediately propagates AbortSignal to any active worker on this replica.
 */
export async function POST(req: NextRequest, context: RouteContext) {
  try {
    const { jobId } = await context.params;
    const record = await getCreationJobById(jobId);

    if (!record || record.jobType !== 'studio_director_generation') {
      return NextResponse.json({ success: false, error: 'Job not found.' }, { status: 404 });
    }

    const ownership = await verifyProjectOwnership(req, record.projectId);
    if (!ownership.authorized) {
      return NextResponse.json(
        { success: false, error: ownership.error },
        { status: ownership.status }
      );
    }

    const cancelled = await CreationJobRunner.cancelJob(jobId);
    const effective = cancelled || record;

    return NextResponse.json({
      success: true,
      message: 'Cancellation requested successfully.',
      job: mapCreationJobToAIGenerationJob(effective),
    });
  } catch (error: any) {
    console.error('[API /api/ai/director/jobs/[jobId]/cancel] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to cancel job.' },
      { status: 500 }
    );
  }
}
