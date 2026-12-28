import { NextRequest, NextResponse } from 'next/server';
import { verifyProjectOwnership } from '@/lib/project-auth';
import type { CreationSessionEvent } from '@/lib/creation-chat/session-events';
import {
  getCreationJobById,
  prepareScopedRetryCreationJob,
  requestCreationJobPause,
  resumePausedCreationJob,
} from '@/server/creation-chat/creation-jobs-db';
import {
  CreationJobRunner,
  creationJobEvents,
} from '@/server/creation-chat/CreationJobRunner';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type JobControlAction = 'pause' | 'resume' | 'cancel' | 'retry_scene' | 'retry_asset';

const ALLOWED_ACTIONS = new Set<JobControlAction>([
  'pause',
  'resume',
  'cancel',
  'retry_scene',
  'retry_asset',
]);

function emitLatestJobAndSessionEvent(job: NonNullable<Awaited<ReturnType<typeof getCreationJobById>>>) {
  creationJobEvents.emit(`job:${job.id}`, job);
  const events: CreationSessionEvent[] = Array.isArray(job.checkpoint?.sessionEvents)
    ? job.checkpoint.sessionEvents
    : [];
  const lastEvent = events.length > 0 ? events[events.length - 1] : null;
  if (lastEvent) {
    creationJobEvents.emit(`job_event:${job.id}`, lastEvent);
  }
}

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

    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || '').trim() as JobControlAction;
    if (!ALLOWED_ACTIONS.has(action)) {
      return NextResponse.json(
        { error: `Invalid action "${action}". Expected pause | resume | cancel | retry_scene | retry_asset.` },
        { status: 400 }
      );
    }

    const sceneId = typeof body?.sceneId === 'string' ? body.sceneId.trim() : undefined;
    const requirementId =
      typeof body?.requirementId === 'string' ? body.requirementId.trim() : undefined;
    const expectedSessionId =
      typeof body?.expectedSessionId === 'string' ? body.expectedSessionId.trim() : undefined;

    const currentSessionId = String(
      job.checkpoint?.generationSessionId || job.inputPayload?.generationSessionId || job.id
    );
    if (expectedSessionId && expectedSessionId !== currentSessionId) {
      return NextResponse.json(
        {
          error: 'SESSION_MISMATCH',
          code: 'SESSION_MISMATCH',
          expectedSessionId,
          currentSessionId,
        },
        { status: 409 }
      );
    }

    if (action === 'cancel') {
      const cancelled = await CreationJobRunner.cancelJob(jobId);
      return NextResponse.json({ job: cancelled, action });
    }

    if (action === 'pause') {
      const paused = await requestCreationJobPause(jobId);
      if (paused) emitLatestJobAndSessionEvent(paused);
      return NextResponse.json({ job: paused, action });
    }

    if (action === 'resume') {
      const resumed = await resumePausedCreationJob(jobId);
      if (!resumed) {
        return NextResponse.json({ error: 'Could not resume creation job' }, { status: 409 });
      }
      emitLatestJobAndSessionEvent(resumed);
      CreationJobRunner.kickJob(resumed.id);
      return NextResponse.json({ job: resumed, action });
    }

    if (action === 'retry_scene' && !sceneId) {
      return NextResponse.json(
        { error: 'sceneId is required for action="retry_scene".' },
        { status: 400 }
      );
    }
    if (action === 'retry_asset' && !requirementId) {
      return NextResponse.json(
        { error: 'requirementId is required for action="retry_asset".' },
        { status: 400 }
      );
    }

    const retried = await prepareScopedRetryCreationJob({
      jobId,
      scope: action === 'retry_scene' ? 'scene' : 'asset',
      sceneId,
      requirementId,
      expectedSessionId,
    });
    if (!retried) {
      return NextResponse.json(
        { error: 'Job cannot accept a scoped retry while actively running without pause.' },
        { status: 409 }
      );
    }

    emitLatestJobAndSessionEvent(retried);
    CreationJobRunner.kickJob(retried.id);
    return NextResponse.json({ job: retried, action, sceneId, requirementId }, { status: 202 });
  } catch (err: any) {
    console.error('[API /creation-chat/jobs/[jobId]/control POST] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to apply job control action' },
      { status: 500 }
    );
  }
}
