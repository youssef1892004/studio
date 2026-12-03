import { NextRequest, NextResponse } from 'next/server';
import { verifyProjectOwnership } from '@/lib/project-auth';
import { getCreationJobById } from '@/server/creation-chat/creation-jobs-db';
import {
  CreationJobRunner,
  creationJobEvents,
} from '@/server/creation-chat/CreationJobRunner';
import type { CreationProductionJobRecord } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TERMINAL_STATUSES = new Set(['completed', 'failed', 'cancelled']);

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

  const encoder = new TextEncoder();
  let cleanupListeners: (() => void) | null = null;

  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      let eventSeq = 1;

      const sendEvent = (eventName: string, payload: unknown) => {
        if (closed) return;
        try {
          const idLine = `id: ${eventSeq++}\n`;
          const evtLine = `event: ${eventName}\n`;
          const dataLine = `data: ${JSON.stringify(payload)}\n\n`;
          controller.enqueue(encoder.encode(idLine + evtLine + dataLine));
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

      const onJobUpdate = (job: CreationProductionJobRecord) => {
        sendEvent('job', { job });
        if (TERMINAL_STATUSES.has(job.status)) {
          sendEvent('done', { status: job.status, jobId: job.id });
          closeStream();
        }
      };

      // Always send immediate DB snapshot first
      sendEvent('snapshot', { job: initialJob });
      if (TERMINAL_STATUSES.has(initialJob.status)) {
        sendEvent('done', { status: initialJob.status, jobId: initialJob.id });
        closeStream();
        return;
      }

      creationJobEvents.on(`job:${jobId}`, onJobUpdate);

      // Periodic DB resync + keepalive comment so proxy/CDN timeouts never drop SSE silently
      const heartbeat = setInterval(async () => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`: keepalive ${Date.now()}\n\n`));
          const latest = await getCreationJobById(jobId);
          if (latest) {
            sendEvent('job', { job: latest });
            if (TERMINAL_STATUSES.has(latest.status)) {
              sendEvent('done', { status: latest.status, jobId: latest.id });
              closeStream();
            }
          }
        } catch {
          // Wait for next beat or client disconnect
        }
      }, 10_000);

      cleanupListeners = () => {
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
