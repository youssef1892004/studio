import { NextRequest, NextResponse } from 'next/server';
import { verifyProjectOwnership } from '@/lib/project-auth';
import {
  getGenerationJobById,
  updateGenerationJob,
  createGenerationJob,
} from '@/lib/director/ai-generation-jobs-db';
import { AIGenerationWorker } from '@/server/ai/director/AIGenerationWorker';

interface RouteContext {
  params: Promise<{ jobId: string }>;
}

/**
 * POST /api/ai/director/jobs/[jobId]/retry
 * Retries a failed or partial generation job while preserving previous diagnostics.
 */
export async function POST(req: NextRequest, context: RouteContext) {
  try {
    const { jobId } = await context.params;
    const oldJob = await getGenerationJobById(jobId);

    if (!oldJob) {
      return NextResponse.json({ success: false, error: 'Job not found.' }, { status: 404 });
    }

    const ownership = await verifyProjectOwnership(req, oldJob.projectId);
    if (!ownership.authorized) {
      return NextResponse.json({ success: false, error: ownership.error }, { status: ownership.status });
    }

    // Create a new retry job so historical diagnostic details are preserved
    const newJob = await createGenerationJob({
      projectId: oldJob.projectId,
      userId: oldJob.userId,
      prompt: oldJob.prompt,
      configuration: oldJob.configuration,
      initialStageLabel: 'إعادة المحاولة: فهم فكرة الفيديو والأسلوب',
    });

    AIGenerationWorker.enqueue(newJob);
    AIGenerationWorker.processJob(newJob.id).catch((err) => {
      console.error(`[BackgroundJobExecution] Retry error in job ${newJob.id}:`, err);
    });

    return NextResponse.json({
      success: true,
      job: newJob,
    });
  } catch (error: any) {
    console.error('[API /api/ai/director/jobs/[jobId]/retry] Error:', error);
    return NextResponse.json({ success: false, error: error.message || 'Failed to retry job.' }, { status: 500 });
  }
}

