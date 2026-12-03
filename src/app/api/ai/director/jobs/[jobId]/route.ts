import { NextRequest, NextResponse } from 'next/server';
import { verifyProjectOwnership } from '@/lib/project-auth';
import {
  deleteStudioDirectorCreationJob,
  getCreationJobById,
  markStudioDirectorJobAppliedToTimeline,
  persistClassicDirectorProjectBlocksAtomic,
} from '@/server/creation-chat/creation-jobs-db';
import { CreationJobRunner } from '@/server/creation-chat/CreationJobRunner';
import {
  extractAIGenerationOutputsFromCreationJob,
  mapCreationJobToAIGenerationJob,
} from '@/server/ai/director/StudioDirectorProcessor';
import { DirectorProjectBuilder } from '@/lib/director/director-project-builder';
import { reconcileCreationJobBillingOnce } from '@/server/credits/background-job-billing';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface RouteContext {
  params: Promise<{ jobId: string }>;
}

/**
 * GET /api/ai/director/jobs/[jobId]
 * Fetches authoritative status, stage, progress, outputs, and result of a Studio AI Director job.
 */
export async function GET(req: NextRequest, context: RouteContext) {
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

    CreationJobRunner.ensureStarted();
    const job = mapCreationJobToAIGenerationJob(record);
    const outputs = extractAIGenerationOutputsFromCreationJob(record);

    return NextResponse.json({
      success: true,
      job,
      outputs,
    });
  } catch (error: any) {
    console.error('[API /api/ai/director/jobs/[jobId]] GET Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to fetch job.' },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/ai/director/jobs/[jobId]
 * Applies a completed Studio AI Director job's timeline bundle onto the project timeline
 * and records `appliedAt` on the durable job record.
 */
export async function PATCH(req: NextRequest, context: RouteContext) {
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

    if (record.status !== 'completed') {
      return NextResponse.json(
        { success: false, error: 'Only completed generation jobs can be applied to the timeline.' },
        { status: 409 }
      );
    }

    let body: Record<string, any> = {};
    try {
      body = (await req.json()) || {};
    } catch {
      body = {};
    }

    const mode: 'replace' | 'append' = body.mode === 'append' ? 'append' : 'replace';
    const persistToProject = body.persistToProject !== false;

    const mapped = mapCreationJobToAIGenerationJob(record);
    const plan = mapped.result?.plan;
    if (!plan || !Array.isArray(plan.scenes) || plan.scenes.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Completed job does not contain a valid scene plan.' },
        { status: 422 }
      );
    }

    const targetPresetId =
      mapped.configuration.aspectRatio === '9:16'
        ? 'tiktok'
        : mapped.configuration.aspectRatio === '1:1'
          ? 'square'
          : 'youtube';

    const timelineBundle =
      mode === 'replace' && mapped.result?.timelineBundle?.timelineItems?.length
        ? mapped.result.timelineBundle
        : DirectorProjectBuilder.buildProject({
            plan,
            projectId: record.projectId,
            activePresetId: targetPresetId,
            mode,
          });

    if (persistToProject) {
      await persistClassicDirectorProjectBlocksAtomic({
        projectId: record.projectId,
        builtProject: timelineBundle,
        aiMetadataPatch: timelineBundle.aiMetadata || {},
      });
    }

    const appliedAt = new Date().toISOString();
    const updatedRecord =
      (await markStudioDirectorJobAppliedToTimeline({
        jobId: record.id,
        projectId: record.projectId,
        appliedAt,
        mode,
      })) || record;

    return NextResponse.json({
      success: true,
      job: mapCreationJobToAIGenerationJob(updatedRecord),
      timelineBundle,
      appliedAt,
    });
  } catch (error: any) {
    console.error('[API /api/ai/director/jobs/[jobId]] PATCH Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to apply generation job to timeline.' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/ai/director/jobs/[jobId]
 * Deletes a terminal historical generation job record without deleting shared project S3 assets
 * or orphaning unsettled reservations.
 */
export async function DELETE(req: NextRequest, context: RouteContext) {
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

    if (
      record.status === 'completed' ||
      record.status === 'failed' ||
      record.status === 'cancelled'
    ) {
      const billingStatus = record.inputPayload?.billing?.billingStatus;
      if (billingStatus === 'reserved' || billingStatus === 'finalizing') {
        await reconcileCreationJobBillingOnce(record.id);
      }
    }

    const outcome = await deleteStudioDirectorCreationJob(jobId, record.projectId);
    if (outcome === 'active_conflict') {
      return NextResponse.json(
        {
          success: false,
          error: 'Cannot delete an active generation job. Cancel it first.',
        },
        { status: 409 }
      );
    }
    if (outcome === 'not_found') {
      return NextResponse.json({ success: false, error: 'Job not found.' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      message: 'Generation job record deleted successfully.',
    });
  } catch (error: any) {
    console.error('[API /api/ai/director/jobs/[jobId]] DELETE Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to delete job.' },
      { status: 500 }
    );
  }
}
