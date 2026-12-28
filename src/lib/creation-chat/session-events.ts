/**
 * Muejam Studio — Replayable Creation Session Events, Scene Slot States & Telemetry
 *
 * Pure isomorphic contract shared between CreationJobRunner, PostgreSQL checkpoint persistence,
 * SSE reconnection (`/api/creation-chat/jobs/[jobId]/events`), and live Studio UI hydration.
 */

export const MAX_RETAINED_SESSION_EVENTS = 150;

export type CreationSessionEventType =
  | 'generation_started'
  | 'brief_analyzed'
  | 'storyboard_ready'
  | 'scene_slots_created'
  | 'scene_planning_started'
  | 'scene_plan_ready'
  | 'scene_materialized'
  | 'asset_resolution_started'
  | 'asset_resolved'
  | 'asset_rejected'
  | 'scene_updated'
  | 'scene_ready'
  | 'generation_paused'
  | 'generation_resumed'
  | 'generation_cancelled'
  | 'generation_completed'
  | 'generation_failed'
  | 'telemetry';

export type SceneSlotStatus =
  | 'PLANNED'
  | 'COMPOSING'
  | 'ASSET_PENDING'
  | 'PREVIEWABLE'
  | 'READY'
  | 'DEGRADED_OPTIONAL'
  | 'BLOCKED_REQUIRED'
  | 'FAILED';

export interface CreationSessionEvent {
  readonly seq: number;
  readonly generationSessionId: string;
  readonly jobId: string;
  readonly projectId: string;
  readonly type: CreationSessionEventType;
  readonly sceneId?: string;
  readonly requirementId?: string;
  readonly ts: string;
  readonly payload: Record<string, any>;
}

export type CreationSessionEventInput = Omit<CreationSessionEvent, 'seq' | 'ts'> & {
  readonly ts?: string;
};

export interface SessionPerformanceTelemetry {
  readonly generationSessionId: string;
  readonly startedAtMs: number;
  readonly ttfsMs?: number | null;
  readonly ttfpMs?: number | null;
  readonly totalElapsedMs?: number | null;
  readonly stageLatenciesMs: Record<string, number>;
  readonly duplicateStockQueries: number;
  readonly duplicateVisionAudits: number;
  readonly cacheHits?: {
    readonly planCacheHit?: boolean;
    readonly s3AssetsReused?: number;
    readonly sfxCooldownFastPaths?: number;
  };
  readonly costAccounting?: Record<string, any>;
}

export interface SessionEventBufferState {
  readonly events: CreationSessionEvent[];
  readonly oldestRetainedSeq: number;
  readonly latestSeq: number;
}

export interface ReplaySessionEventsResult {
  readonly events: CreationSessionEvent[];
  readonly historyTruncated: boolean;
  readonly authoritativeSnapshotRequired: boolean;
  readonly oldestSeq: number;
  readonly latestSeq: number;
}

export function createEmptySessionTelemetry(
  generationSessionId: string,
  startedAtMs = Date.now()
): SessionPerformanceTelemetry {
  return {
    generationSessionId,
    startedAtMs,
    ttfsMs: null,
    ttfpMs: null,
    totalElapsedMs: null,
    stageLatenciesMs: {},
    duplicateStockQueries: 0,
    duplicateVisionAudits: 0,
    cacheHits: {
      planCacheHit: false,
      s3AssetsReused: 0,
      sfxCooldownFastPaths: 0,
    },
  };
}

/**
 * Deterministically appends a session event with strictly monotonic `seq` numbering
 * while capping retained buffer length at `maxRetained` (default 150).
 */
export function appendSessionEventBuffered(
  state: Partial<SessionEventBufferState> | null | undefined,
  eventWithoutSeq: CreationSessionEventInput,
  maxRetained = MAX_RETAINED_SESSION_EVENTS
): {
  event: CreationSessionEvent;
  nextState: SessionEventBufferState;
  oldestRetainedSeq: number;
  latestSeq: number;
} {
  const safeCap = Math.max(1, Math.floor(maxRetained));
  const prevEvents = Array.isArray(state?.events) ? state!.events : [];
  const prevLatestFromArr = prevEvents.length > 0 ? prevEvents[prevEvents.length - 1]?.seq || 0 : 0;
  const prevLatest = Math.max(Number(state?.latestSeq) || 0, prevLatestFromArr);
  const nextSeq = prevLatest + 1;

  const event: CreationSessionEvent = {
    seq: nextSeq,
    generationSessionId: eventWithoutSeq.generationSessionId,
    jobId: eventWithoutSeq.jobId,
    projectId: eventWithoutSeq.projectId,
    type: eventWithoutSeq.type,
    ...(eventWithoutSeq.sceneId ? { sceneId: eventWithoutSeq.sceneId } : {}),
    ...(eventWithoutSeq.requirementId ? { requirementId: eventWithoutSeq.requirementId } : {}),
    ts: eventWithoutSeq.ts || new Date().toISOString(),
    payload:
      eventWithoutSeq.payload && typeof eventWithoutSeq.payload === 'object'
        ? eventWithoutSeq.payload
        : {},
  };

  const combined = [...prevEvents, event];
  const nextEvents =
    combined.length > safeCap ? combined.slice(combined.length - safeCap) : combined;
  const oldestRetainedSeq =
    nextEvents.length > 0
      ? nextEvents[0].seq
      : Math.max(1, nextSeq);

  const nextState: SessionEventBufferState = {
    events: nextEvents,
    oldestRetainedSeq,
    latestSeq: nextSeq,
  };

  return {
    event,
    nextState,
    oldestRetainedSeq,
    latestSeq: nextSeq,
  };
}

/**
 * Computes replay events since a client's `Last-Event-ID` / `sinceSeq`, explicitly flagging
 * `historyTruncated` when the ring buffer has evicted events after `sinceSeq`.
 */
export function replayEventsSince(
  buffer: readonly CreationSessionEvent[] | null | undefined,
  sinceSeq: number | null | undefined,
  oldestRetainedSeq?: number | null,
  latestSeq?: number | null
): ReplaySessionEventsResult {
  const safeBuffer = Array.isArray(buffer) ? buffer : [];
  const normalizedSince =
    typeof sinceSeq === 'number' && Number.isFinite(sinceSeq) && sinceSeq > 0
      ? Math.floor(sinceSeq)
      : 0;

  const bufferOldest = safeBuffer.length > 0 ? safeBuffer[0].seq : 0;
  const bufferLatest = safeBuffer.length > 0 ? safeBuffer[safeBuffer.length - 1].seq : 0;

  const effectiveOldest =
    typeof oldestRetainedSeq === 'number' && oldestRetainedSeq > 0
      ? oldestRetainedSeq
      : bufferOldest;
  const effectiveLatest =
    typeof latestSeq === 'number' && latestSeq > 0
      ? Math.max(latestSeq, bufferLatest)
      : bufferLatest;

  const historyTruncated =
    normalizedSince > 0 &&
    ((effectiveOldest > 0 && normalizedSince < effectiveOldest - 1) ||
      (safeBuffer.length === 0 && effectiveLatest > normalizedSince));

  const events = historyTruncated
    ? []
    : safeBuffer.filter((ev) => ev && typeof ev.seq === 'number' && ev.seq > normalizedSince);

  const authoritativeSnapshotRequired = normalizedSince === 0 || historyTruncated;

  return {
    events,
    historyTruncated,
    authoritativeSnapshotRequired,
    oldestSeq: effectiveOldest,
    latestSeq: effectiveLatest,
  };
}

/** Formats a standard SSE wire frame with optional `id` and `retry`. */
export function serializeSseFrame(
  id: string | number | null | undefined,
  event: string,
  data: unknown
): string {
  const idPart = id !== null && id !== undefined ? `id: ${id}\n` : '';
  return `${idPart}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}
