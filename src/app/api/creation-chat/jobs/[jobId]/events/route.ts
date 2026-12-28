import { NextRequest, NextResponse } from 'next/server';
import { verifyProjectOwnership } from '@/lib/project-auth';
import {
  replayEventsSince,
  serializeSseFrame,
  type CreationSessionEvent,
} from '@/lib/creation-chat/session-events';
import { getCreationJobById } from '@/server/creation-chat/creation-jobs-db';
import {
  CreationJobRunner,
  creationJobEvents,
} from '@/server/creation-chat/CreationJobRunner';
import type { CreationProductionJobRecord } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TERMINAL_STATUSES = new Set(['completed', 'failed', 'cancelled']);

function parseSinceSeq(req: NextRequest): number {
  const queryVal = req.nextUrl.searchParams.get('sinceSeq');
  const headerVal = req.headers.get('last-event-id');
  const raw = queryVal !== null ? queryVal : headerVal;
  if (!raw) return 0;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
}

function buildAuthoritativeSnapshotPayload(
  job: CreationProductionJobRecord,
  replayInfo: ReturnType<typeof replayEventsSince>
) {
  const cp = (job.checkpoint || {}) as Record<string, any>;
  const generationSessionId = String(
    cp.generationSessionId || job.inputPayload?.generationSessionId || job.id
  );
  const plan = cp.completedPlan || job.inputPayload?.plan || null;
  const rawCompiled =
    cp.completedProduction?.compiledProject?.scenes ||
    (Array.isArray(cp.provisionalCompiledScenes) && cp.provisionalCompiledScenes.length > 0
      ? cp.provisionalCompiledScenes
      : null) ||
    cp.compiledScenes ||
    [];
  const compiledScenes = Array.isArray(rawCompiled)
    ? rawCompiled
    : typeof rawCompiled === 'object' && rawCompiled !== null
      ? Object.values(rawCompiled).sort(
          (a: any, b: any) => (Number(a?.sceneNumber) || 0) - (Number(b?.sceneNumber) || 0)
        )
      : [];
  const sceneStatuses = cp.sceneStatuses || {};
  const telemetry = job.resultSummary?.telemetry || cp.sessionTelemetry || null;

  return {
    job,
    generationSessionId,
    historyTruncated: replayInfo.historyTruncated,
    authoritativeSnapshotRequired: replayInfo.authoritativeSnapshotRequired,
    oldestRetainedSeq: replayInfo.oldestSeq,
    latestSeq: replayInfo.latestSeq,
    plan,
    compiledScenes,
    sceneStatuses,
    telemetry,
  };
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  const { jobId } = await context.params;
  const initialJob = await getCreationJobById(jobId);

  if (!initialJob) {
    return NextResponse.json({ error: 'Creation job not found' }, { status: 404 });
  }

  const ownership = await verifyProjectOwnership(req, initialJob.projectId);
  if (!ownership.authorized) {
    return NextResponse.json({ error: ownership.error }, { status: ownership.status });
  }

  CreationJobRunner.ensureStarted();

  const sinceSeq = parseSinceSeq(req);
  const encoder = new TextEncoder();
  let cleanupListeners: (() => void) | null = null;

  const stream = new ReadableStream({
    start(controller) {
      let closed = false;

      const cp = (initialJob.checkpoint || {}) as Record<string, any>;
      const initialBuffer: CreationSessionEvent[] = Array.isArray(cp.sessionEvents)
        ? cp.sessionEvents
        : [];
      const replayInfo = replayEventsSince(
        initialBuffer,
        sinceSeq,
        Number(cp.oldestRetainedSeq || 0),
        Number(cp.latestEventSeq || 0)
      );
      let lastSentSeq = sinceSeq;

      const sendRawFrame = (
        id: string | number | null | undefined,
        eventName: string,
        payload: unknown
      ) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(serializeSseFrame(id, eventName, payload)));
        } catch {
          closeStream();
        }
      };

      const closeStream = () => {
        if (closed) return;
        closed = true;
        if (cleanupListeners) {
          cleanupListeners();
          cleanupListeners = null;
        }
        try {
          controller.close();
        } catch {}
      };

      const onSessionEvent = (ev: CreationSessionEvent) => {
        if (!ev || typeof ev.seq !== 'number') return;
        if (ev.seq <= lastSentSeq) return;
        lastSentSeq = ev.seq;
        sendRawFrame(ev.seq, ev.type, ev);
      };

      const onJobUpdate = (job: CreationProductionJobRecord) => {
        // Keep `id` null on coarse job frames so EventSource Last-Event-ID strictly tracks persisted session seq
        sendRawFrame(null, 'job', { job });
        if (TERMINAL_STATUSES.has(job.status)) {
          sendRawFrame(null, 'done', {
            status: job.status,
            jobId: job.id,
            latestSeq: lastSentSeq,
          });
          closeStream();
        }
      };

      // 1. Send authoritative snapshot first (including historyTruncated flag + current compiled state)
      sendRawFrame(null, 'snapshot', buildAuthoritativeSnapshotPayload(initialJob, replayInfo));

      // 2. Replay missed session events with persisted monotonic seq IDs
      for (const missed of replayInfo.events) {
        onSessionEvent(missed);
      }
      if (replayInfo.historyTruncated && replayInfo.latestSeq > lastSentSeq) {
        lastSentSeq = replayInfo.latestSeq;
      }

      if (TERMINAL_STATUSES.has(initialJob.status)) {
        sendRawFrame(null, 'done', {
          status: initialJob.status,
          jobId: initialJob.id,
          latestSeq: lastSentSeq,
        });
        closeStream();
        return;
      }

      // 3. Subscribe to live session events & job snapshot updates
      creationJobEvents.on(`job_event:${jobId}`, onSessionEvent);
      creationJobEvents.on(`job:${jobId}`, onJobUpdate);

      // 4. Periodic DB resync + keepalive comment so proxy/CDN timeouts never drop SSE silently
      const heartbeat = setInterval(async () => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`: keepalive ${Date.now()}\n\n`));
          const latest = await getCreationJobById(jobId);
          if (latest) {
            const latestCp = (latest.checkpoint || {}) as Record<string, any>;
            const missedCheck = replayEventsSince(
              Array.isArray(latestCp.sessionEvents) ? latestCp.sessionEvents : [],
              lastSentSeq,
              Number(latestCp.oldestRetainedSeq || 0),
              Number(latestCp.latestEventSeq || 0)
            );
            for (const ev of missedCheck.events) {
              onSessionEvent(ev);
            }
            sendRawFrame(null, 'job', { job: latest });
            if (TERMINAL_STATUSES.has(latest.status)) {
              sendRawFrame(null, 'done', {
                status: latest.status,
                jobId: latest.id,
                latestSeq: lastSentSeq,
              });
              closeStream();
            }
          }
        } catch {
          // Wait for next beat or client disconnect
        }
      }, 10_000);

      cleanupListeners = () => {
        creationJobEvents.off(`job_event:${jobId}`, onSessionEvent);
        creationJobEvents.off(`job:${jobId}`, onJobUpdate);
        clearInterval(heartbeat);
      };

      req.signal.addEventListener('abort', () => {
        closeStream();
      });
    },
    cancel() {
      if (cleanupListeners) {
        cleanupListeners();
        cleanupListeners = null;
      }
    },
  });

  return new NextResponse(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
